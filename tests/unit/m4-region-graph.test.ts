import { describe, expect, it } from 'vitest';
import { createEventQueue } from '../../src/core/events/game-events';
import {
  type CancellationToken,
  type ChunkLoadPort,
  type ChunkLoadStatus,
} from '../../src/core/world/chunk-port';
import { loadValidatedData, type RegionCatalog } from '../../src/data';
import {
  MAX_REPROMPTS_PER_ENCOUNTER,
  ONBOARDING_MOVE_THRESHOLD_M,
  createOnboardingPromptStateMachine,
} from '../../src/game/world/onboarding-prompts';
import {
  SAFE_BORDER_INSET_M,
  SEAM_HYSTERESIS_M,
  createRegionGraph,
  createRegionStreamingCoordinator,
  validateRegionConnectivity,
} from '../../src/game/world/region-graph';

const bundle = loadValidatedData().bundle;

describe('M4-01 Region Graph, Streaming Coordinator & Onboarding Prompt State Machine', () => {
  it('validates region.json connectivity across 5 chunks, 4 shrines, 3 shortcuts, 16 spawns, boss arena, symmetric adjacency, seams & reachability', () => {
    expect(bundle.region.chunks).toHaveLength(5);
    expect(bundle.region.shrines).toHaveLength(4);
    expect(bundle.region.shortcuts).toHaveLength(3);
    expect(bundle.region.spawns).toHaveLength(16);

    const report = validateRegionConnectivity(bundle.region);
    expect(report.issues).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.physicalSeams.length).toBeGreaterThanOrEqual(5);

    const graph = createRegionGraph(bundle.region);
    const crypt = graph.getChunk('dungeon-crypt');
    expect(crypt?.bossArena).toBeDefined();
    expect(graph.areChunksAdjacent('hub-last-hearth', 'subzone-village')).toBe(true);
    expect(graph.areChunksAdjacent('subzone-chapel', 'dungeon-crypt')).toBe(true);
    expect(graph.areChunksAdjacent('hub-last-hearth', 'subzone-chapel')).toBe(false);

    // Negative check: broken reverse link is caught
    const brokenRegion: RegionCatalog = {
      ...bundle.region,
      chunks: bundle.region.chunks.map((c) =>
        c.id === 'subzone-village'
          ? {
              ...c,
              connectedChunkIds: c.connectedChunkIds.filter((id) => id !== 'hub-last-hearth'),
            }
          : c,
      ),
    };
    const brokenReport = validateRegionConnectivity(brokenRegion);
    expect(brokenReport.ok).toBe(false);
    expect(brokenReport.issues.some((msg) => msg.includes('Asymmetric chunk connection'))).toBe(
      true,
    );
  });

  it('enforces resolveChunkAtPosition seam hysteresis, 1-hop desired resident chunks, and evaluateSafeBoundary clamping', () => {
    const graph = createRegionGraph(bundle.region);

    // Seam between hub-last-hearth (x<=16) and subzone-village (x>=16)
    expect(SEAM_HYSTERESIS_M).toBe(1.0);
    expect(graph.resolveChunkAtPosition({ x: 16.6, y: 0, z: 2 }, 'hub-last-hearth')).toBe(
      'hub-last-hearth',
    );
    expect(graph.resolveChunkAtPosition({ x: 17.2, y: 0, z: 2 }, 'hub-last-hearth')).toBe(
      'subzone-village',
    );
    // Hysteresis holds subzone-village until moving > 1.0m back into hub-last-hearth
    expect(graph.resolveChunkAtPosition({ x: 15.4, y: 0, z: 2 }, 'subzone-village')).toBe(
      'subzone-village',
    );
    expect(graph.resolveChunkAtPosition({ x: 14.8, y: 0, z: 2 }, 'subzone-village')).toBe(
      'hub-last-hearth',
    );
    // Surface vs underground crypt overlap disambiguation
    expect(graph.resolveChunkAtPosition({ x: 30, y: 0, z: 20 }, null)).toBe('subzone-village');
    expect(graph.resolveChunkAtPosition({ x: 30, y: -4, z: 20 }, null)).toBe('dungeon-crypt');

    // Desired resident set = active + 1-hop connected neighbors
    expect(graph.getDesiredResidentChunkIds('hub-last-hearth')).toEqual([
      'hub-last-hearth',
      'subzone-village',
      'subzone-woods',
      'dungeon-crypt',
    ]);
    expect(graph.getDesiredResidentChunkIds('subzone-chapel')).toEqual([
      'subzone-chapel',
      'subzone-woods',
      'dungeon-crypt',
    ]);

    // Safe boundary clamping when target chunk is failed / loading / unloaded vs ready
    for (const badStatus of [
      'failed',
      'loading',
      'unloaded',
    ] as const satisfies ChunkLoadStatus[]) {
      const res = graph.evaluateSafeBoundary('hub-last-hearth', { x: 16.5, y: 0, z: 2 }, (id) =>
        id === 'hub-last-hearth' ? 'ready' : badStatus,
      );
      expect(res.blocked).toBe(true);
      expect(res.targetChunkId).toBe('subzone-village');
      expect(res.reason).toBe(badStatus === 'failed' ? 'chunk-failed' : 'chunk-not-ready');
      expect(res.clampedPos.x).toBeLessThanOrEqual(16 - SAFE_BORDER_INSET_M + 1e-6);
    }

    const readyRes = graph.evaluateSafeBoundary(
      'hub-last-hearth',
      { x: 16.5, y: 0, z: 2 },
      () => 'ready',
    );
    expect(readyRes.blocked).toBe(false);
    expect(readyRes.reason).toBe('ok');
    expect(readyRes.clampedPos).toEqual({ x: 16.5, y: 0, z: 2 });
  });

  it('preloads neighbors, aborts evicted loads with CancellationToken (suppressing late ChunkLoaded), and recovers via retryChunk', async () => {
    const graph = createRegionGraph(bundle.region);
    const eventQueue = createEventQueue(64);

    const statuses = new Map<string, ChunkLoadStatus>();
    const pendingLoads = new Map<
      string,
      {
        readonly token: CancellationToken;
        resolve: () => void;
        reject: (err: Error) => void;
      }
    >();
    const failNext = new Set<string>(['subzone-woods']);
    const unloadedIds: string[] = [];

    const mockPort: ChunkLoadPort = {
      requestLoad(chunkId: string, token: CancellationToken): Promise<void> {
        statuses.set(chunkId, 'loading');
        return new Promise<void>((resolve, reject) => {
          if (failNext.has(chunkId)) {
            failNext.delete(chunkId);
            statuses.set(chunkId, 'failed');
            reject(new Error(`Simulated failure for ${chunkId}`));
            return;
          }
          pendingLoads.set(chunkId, {
            token,
            resolve: () => {
              if (!token.cancelled) {
                statuses.set(chunkId, 'ready');
              }
              resolve();
            },
            reject,
          });
        });
      },
      unload(chunkId: string): void {
        unloadedIds.push(chunkId);
        statuses.set(chunkId, 'unloaded');
      },
      getStatus(chunkId: string): ChunkLoadStatus {
        return statuses.get(chunkId) ?? 'unloaded';
      },
    };

    const coordinator = createRegionStreamingCoordinator({
      graph,
      chunkPort: mockPort,
      eventQueue,
      initialChunkId: 'hub-last-hearth',
    });

    // Wait for async rejection event to flush
    await new Promise((r) => setTimeout(r, 0));
    const initialSnap = coordinator.getSnapshot();
    expect(initialSnap.activeChunkId).toBe('hub-last-hearth');
    expect(initialSnap.desiredResidentChunkIds).toEqual([
      'hub-last-hearth',
      'subzone-village',
      'subzone-woods',
      'dungeon-crypt',
    ]);
    expect(initialSnap.failedChunkIds).toContain('subzone-woods');

    const failEvents = eventQueue.drain();
    expect(failEvents).toEqual([
      {
        type: 'ChunkLoadFailed',
        tick: 0,
        chunkId: 'subzone-woods',
        reason: 'Simulated failure for subzone-woods',
      },
    ]);

    // Retry subzone-woods -> recovers & emits ChunkLoaded
    expect(coordinator.retryChunk('subzone-woods', 5)).toBe(true);
    pendingLoads.get('subzone-woods')!.resolve();
    await new Promise((r) => setTimeout(r, 0));
    expect(eventQueue.drain()).toEqual([
      { type: 'ChunkLoaded', tick: 5, chunkId: 'subzone-woods' },
    ]);

    // Keep subzone-village in flight, then jump active chunk to subzone-chapel (evicts hub-last-hearth & subzone-village)
    const villagePending = pendingLoads.get('subzone-village')!;
    expect(villagePending.token.cancelled).toBe(false);

    coordinator.setActiveChunk('subzone-chapel', 12);
    expect(villagePending.token.cancelled).toBe(true);
    expect(unloadedIds).toContain('hub-last-hearth');
    expect(unloadedIds).toContain('subzone-village');

    // Late completion after cancellation must NOT emit ChunkLoaded
    villagePending.resolve();
    await new Promise((r) => setTimeout(r, 0));
    const postEvictEvents = eventQueue.drain();
    expect(
      postEvictEvents.some((e) => e.type === 'ChunkLoaded' && e.chunkId === 'subzone-village'),
    ).toBe(false);

    coordinator.dispose();
  });

  it('emits ChunkLoadFailed (not ChunkLoaded) when a ChunkLoadPort resolves with failed status and recovers via retryChunk', async () => {
    const graph = createRegionGraph(bundle.region);
    const eventQueue = createEventQueue(64);
    const statuses = new Map<string, ChunkLoadStatus>();
    let failCryptNext = true;

    const resolvedFailurePort: ChunkLoadPort = {
      requestLoad(chunkId: string, token: CancellationToken): Promise<void> {
        if (token.cancelled) {
          return Promise.resolve();
        }
        if (chunkId === 'dungeon-crypt' && failCryptNext) {
          failCryptNext = false;
          statuses.set(chunkId, 'failed');
          return Promise.resolve();
        }
        statuses.set(chunkId, 'ready');
        return Promise.resolve();
      },
      unload(chunkId: string): void {
        statuses.set(chunkId, 'unloaded');
      },
      getStatus(chunkId: string): ChunkLoadStatus {
        return statuses.get(chunkId) ?? 'unloaded';
      },
    };

    const coordinator = createRegionStreamingCoordinator({
      graph,
      chunkPort: resolvedFailurePort,
      eventQueue,
      initialChunkId: 'hub-last-hearth',
    });

    await new Promise((r) => setTimeout(r, 0));
    const events = eventQueue.drain();
    const cryptFailed = events.filter(
      (e) => e.type === 'ChunkLoadFailed' && e.chunkId === 'dungeon-crypt',
    );
    const cryptLoaded = events.filter(
      (e) => e.type === 'ChunkLoaded' && e.chunkId === 'dungeon-crypt',
    );
    expect(cryptFailed).toHaveLength(1);
    expect(cryptLoaded).toHaveLength(0);
    expect(coordinator.getSnapshot().failedChunkIds).toContain('dungeon-crypt');

    expect(coordinator.retryChunk('dungeon-crypt', 15)).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(eventQueue.drain()).toEqual([
      { type: 'ChunkLoaded', tick: 15, chunkId: 'dungeon-crypt' },
    ]);
    expect(coordinator.getSnapshot().failedChunkIds).not.toContain('dungeon-crypt');

    coordinator.dispose();
  });

  it('progresses onboarding prompts across 5 non-blocking stages, supports dismissCurrent, <=1 repromptOnFailure per encounter, and snapshot round-trip', () => {
    const fsm = createOnboardingPromptStateMachine();
    let snap = fsm.exportSnapshot();
    expect(snap.stage).toBe('move');
    expect(snap.blocking).toBe(false);
    expect(snap.visible).toBe(true);

    // Stage 1: move -> light-heavy
    snap = fsm.observe({ dtSec: 0.5, movedDistanceM: ONBOARDING_MOVE_THRESHOLD_M });
    expect(snap.stage).toBe('light-heavy');
    expect(snap.blocking).toBe(false);

    // Reprompt limit: <= 1 per encounter
    expect(MAX_REPROMPTS_PER_ENCOUNTER).toBe(1);
    expect(fsm.repromptOnFailure()).toBe(true);
    expect(fsm.repromptOnFailure()).toBe(false);

    // Snapshot round-trip preserves stage, completedStages & repromptCount
    const saved = fsm.exportSnapshot();
    const restoredFsm = createOnboardingPromptStateMachine();
    restoredFsm.restoreSnapshot(saved);
    expect(restoredFsm.exportSnapshot()).toEqual(saved);

    // Stage 2: light-heavy -> dodge-block
    snap = restoredFsm.observe({ lightAttackPerformed: true });
    expect(snap.stage).toBe('dodge-block');

    // Stage 3: dodge-block -> parry-riposte
    snap = restoredFsm.observe({ dodgePerformed: true });
    expect(snap.stage).toBe('parry-riposte');

    // dismissCurrent skips parry-riposte without marking it completed
    snap = restoredFsm.dismissCurrent();
    expect(snap.stage).toBe('shrine-heal');
    expect(snap.dismissedCount).toBe(1);
    expect(snap.completedStages).not.toContain('parry-riposte');

    // Stage 5: shrine-heal -> completed
    snap = restoredFsm.observe({ shrineRested: true });
    expect(snap.stage).toBe('completed');
    expect(snap.visible).toBe(false);
    expect(snap.prompt).toBeNull();
    expect(snap.completedStages).toContain('shrine-heal');
  });
});
