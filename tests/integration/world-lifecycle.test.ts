import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createCryptChunkBuilder,
  createHubChunkBuilder,
} from '../../src/assets/generators/env/hub-and-crypt';
import {
  createChapelChunkBuilder,
  createVillageChunkBuilder,
  createWoodsChunkBuilder,
} from '../../src/assets/generators/env/surface-subzones';
import { createEventQueue } from '../../src/core/events/game-events';
import { loadValidatedData } from '../../src/data';
import { createEncounterDirector } from '../../src/game/world/encounter-director';
import {
  createRegionGraph,
  createRegionStreamingCoordinator,
} from '../../src/game/world/region-graph';
import { createHeadlessPhysicsRuntime } from '../../src/render/engine/babylon-engine';
import { createHavokPhysicsAdapter } from '../../src/render/physics/havok-physics-adapter';
import { createChunkManager } from '../../src/render/world/chunk-manager';

const HAVOK_WASM_PATH = resolve(
  process.cwd(),
  'node_modules/@babylonjs/havok/lib/esm/HavokPhysics.wasm',
);
const HAVOK_WASM_BINARY = new Uint8Array(readFileSync(HAVOK_WASM_PATH));
const bundle = loadValidatedData().bundle;

async function waitStreamingIdle(
  streaming: ReturnType<typeof createRegionStreamingCoordinator>,
  maxWaitLoops = 100,
): Promise<void> {
  for (let i = 0; i < maxWaitLoops; i += 1) {
    if (streaming.getSnapshot().inFlightChunkIds.length === 0) {
      return;
    }
    await new Promise<void>((r) => setTimeout(r, 10));
  }
}

interface ResourceCounts {
  readonly meshes: number;
  readonly materials: number;
  readonly textures: number;
  readonly lights: number;
  readonly particleSystems: number;
  readonly colliders: number;
}

function assertWithinFivePercent(
  label: string,
  cycle5: ResourceCounts,
  cycle1: ResourceCounts,
): void {
  const keys: readonly (keyof ResourceCounts)[] = [
    'meshes',
    'materials',
    'textures',
    'lights',
    'particleSystems',
    'colliders',
  ];
  for (const key of keys) {
    const base = cycle1[key];
    const curr = cycle5[key];
    if (base === 0) {
      expect(curr, `${label}.${key} expected 0`).toBe(0);
    } else {
      const deltaPct = Math.abs(curr - base) / base;
      expect(deltaPct, `${label}.${key} delta ${curr} vs ${base}`).toBeLessThanOrEqual(0.05);
    }
  }
}

describe('M4-04 World Lifecycle, 5-Cycle Streaming Leak Proof & Rapid Cancellation', () => {
  it('completes 5 full region traversal cycles with <= 5% resource delta between Cycle 1 and Cycle 5', async () => {
    const runtime = await createHeadlessPhysicsRuntime({ wasmBinary: HAVOK_WASM_BINARY });
    const adapter = createHavokPhysicsAdapter(runtime.scene);
    const eventQueue = createEventQueue(256);
    const regionGraph = createRegionGraph(bundle.region);

    const chunkManager = createChunkManager({
      scene: runtime.scene,
      physics: adapter,
      region: bundle.region,
      createBaselineVisuals: false,
    });
    chunkManager.setChunkBuilder('hub-last-hearth', createHubChunkBuilder());
    chunkManager.setChunkBuilder(
      'subzone-village',
      createVillageChunkBuilder({ textureSize: 128 }),
    );
    chunkManager.setChunkBuilder('subzone-woods', createWoodsChunkBuilder({ textureSize: 128 }));
    chunkManager.setChunkBuilder('subzone-chapel', createChapelChunkBuilder({ textureSize: 128 }));
    chunkManager.setChunkBuilder('dungeon-crypt', createCryptChunkBuilder());

    const streaming = createRegionStreamingCoordinator({
      graph: regionGraph,
      chunkPort: chunkManager,
      eventQueue,
      initialChunkId: 'hub-last-hearth',
    });

    const encounterDirector = createEncounterDirector({
      region: bundle.region,
      enemies: bundle.enemies,
      attacks: bundle.attacks,
      tuning: bundle.combatTuning,
    });

    try {
      const measureCounts = (): ResourceCounts => {
        const stats = chunkManager.getChunkResourceStats();
        return {
          meshes: runtime.scene.meshes.length,
          materials: runtime.scene.materials.length,
          textures: runtime.scene.textures.filter(
            (t) => !t.name.startsWith('data:EnvironmentBRDFTexture'),
          ).length,
          lights: runtime.scene.lights.length,
          particleSystems: runtime.scene.particleSystems.length,
          colliders: stats.totalColliders,
        };
      };

      const route = [
        'hub-last-hearth',
        'subzone-village',
        'subzone-woods',
        'subzone-chapel',
        'dungeon-crypt',
        'hub-last-hearth',
      ] as const;

      let cycle1Counts: ResourceCounts | null = null;
      let cycle5Counts: ResourceCounts | null = null;
      let tick = 1;

      for (let cycle = 1; cycle <= 5; cycle += 1) {
        for (const chunkId of route) {
          streaming.setActiveChunk(chunkId, tick);
          tick += 1;
          await waitStreamingIdle(streaming);
          encounterDirector.syncResidentChunks(chunkManager.getLoadedChunkIds());
        }
        const counts = measureCounts();
        if (cycle === 1) {
          cycle1Counts = counts;
        } else if (cycle === 5) {
          cycle5Counts = counts;
        }
      }

      expect(cycle1Counts).not.toBeNull();
      expect(cycle5Counts).not.toBeNull();
      assertWithinFivePercent('5-cycle', cycle5Counts!, cycle1Counts!);
      expect([...chunkManager.getLoadedChunkIds()].sort()).toEqual([
        'dungeon-crypt',
        'hub-last-hearth',
        'subzone-village',
        'subzone-woods',
      ]);
    } finally {
      encounterDirector.dispose();
      streaming.dispose();
      chunkManager.dispose();
      adapter.dispose();
      runtime.dispose();
    }
  }, 60_000);

  it('handles rapid mid-async-load cancellations (hub <-> crypt) with 0 errors, 0 leaked colliders, and clean final ready state', async () => {
    const runtime = await createHeadlessPhysicsRuntime({ wasmBinary: HAVOK_WASM_BINARY });
    const adapter = createHavokPhysicsAdapter(runtime.scene);
    const eventQueue = createEventQueue(256);
    const regionGraph = createRegionGraph(bundle.region);

    const chunkManager = createChunkManager({
      scene: runtime.scene,
      physics: adapter,
      region: bundle.region,
      asyncYieldMs: 20,
      createBaselineVisuals: false,
    });
    chunkManager.setChunkBuilder('hub-last-hearth', createHubChunkBuilder());
    chunkManager.setChunkBuilder(
      'subzone-village',
      createVillageChunkBuilder({ textureSize: 128 }),
    );
    chunkManager.setChunkBuilder('subzone-woods', createWoodsChunkBuilder({ textureSize: 128 }));
    chunkManager.setChunkBuilder('subzone-chapel', createChapelChunkBuilder({ textureSize: 128 }));
    chunkManager.setChunkBuilder('dungeon-crypt', createCryptChunkBuilder());

    const streaming = createRegionStreamingCoordinator({
      graph: regionGraph,
      chunkPort: chunkManager,
      eventQueue,
      initialChunkId: 'hub-last-hearth',
    });

    try {
      const flipSequence = [
        'subzone-chapel',
        'hub-last-hearth',
        'subzone-chapel',
        'dungeon-crypt',
        'subzone-village',
        'hub-last-hearth',
      ] as const;

      for (let i = 0; i < flipSequence.length; i += 1) {
        streaming.setActiveChunk(flipSequence[i]!, i + 1);
        await new Promise<void>((r) => setTimeout(r, 5));
      }

      await waitStreamingIdle(streaming, 200);
      await new Promise<void>((r) => setTimeout(r, 40));

      const events = eventQueue.drain();
      expect(events.some((e) => e.type === 'ChunkLoadFailed')).toBe(false);

      // Final resident chunks for hub-last-hearth are ready; subzone-chapel is unloaded with 0 colliders
      expect(chunkManager.getStatus('hub-last-hearth')).toBe('ready');
      expect(chunkManager.getStatus('subzone-village')).toBe('ready');
      expect(chunkManager.getStatus('subzone-woods')).toBe('ready');
      expect(chunkManager.getStatus('dungeon-crypt')).toBe('ready');
      expect(chunkManager.getStatus('subzone-chapel')).toBe('unloaded');
      expect(chunkManager.getChunkResourceStatsFor('subzone-chapel')).toBeNull();
    } finally {
      streaming.dispose();
      chunkManager.dispose();
      adapter.dispose();
      runtime.dispose();
    }
  }, 30_000);
});
