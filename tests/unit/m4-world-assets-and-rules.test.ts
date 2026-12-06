import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  CRYPT_MODULE_LOD_BUDGETS,
  GATE_LOD_BUDGETS,
  SHRINE_LOD_BUDGETS,
  createCryptChunkBuilder,
  createHubChunkBuilder,
  getEnvModuleBudgetStats,
} from '../../src/assets/generators/env/hub-and-crypt';
import {
  MODULAR_ENV_BUDGETS,
  getModularEnvBudgetStats,
} from '../../src/assets/generators/env/modular-env-props';
import {
  createChapelChunkBuilder,
  createVillageChunkBuilder,
  createWoodsChunkBuilder,
} from '../../src/assets/generators/env/surface-subzones';
import {
  NPC_LOD_TRIANGLE_BUDGETS,
  getNpcBudgetStats,
} from '../../src/assets/generators/npcs/hub-npcs';
import { createEventQueue } from '../../src/core/events/game-events';
import type { PhysicsMovementPort } from '../../src/core/physics/physics-port';
import { createCancellationToken } from '../../src/core/world/chunk-port';
import { loadValidatedData } from '../../src/data';
import { SHRINE_INTERACT_RADIUS_M, createShrineController } from '../../src/game/world/shrines';
import { createShortcutController } from '../../src/game/world/shortcuts';
import { createHeadlessPhysicsRuntime } from '../../src/render/engine/babylon-engine';
import { createHavokPhysicsAdapter } from '../../src/render/physics/havok-physics-adapter';
import { createChunkManager } from '../../src/render/world/chunk-manager';

const HAVOK_WASM_PATH = resolve(
  process.cwd(),
  'node_modules/@babylonjs/havok/lib/esm/HavokPhysics.wasm',
);
const HAVOK_WASM_BINARY = new Uint8Array(readFileSync(HAVOK_WASM_PATH));
const dataPkg = loadValidatedData();
const bundle = dataPkg.bundle;
const manifest = dataPkg.manifest;

function expectManifestBudgets(assetId: string, expected: readonly [number, number, number]): void {
  const entry = manifest.assets.find((a) => a.id === assetId);
  expect(entry).toBeDefined();
  expect(entry!.triangleBudgets.lod0).toBe(expected[0]);
  expect(entry!.triangleBudgets.lod1).toBe(expected[1]);
  expect(entry!.triangleBudgets.lod2).toBe(expected[2]);
}

describe('M4-02 & M4-03 Shrines, Shortcuts, Environment/NPC Budgets & Chunk Builders', () => {
  it('enforces shrine unlocking, <=2.6m proximity, resting checkpoint/restore, fast travel combat lock, and save round-trip', () => {
    const events = createEventQueue(32);
    const shrines = createShrineController({ region: bundle.region, eventQueue: events });

    expect(shrines.getAllShrines()).toHaveLength(4);
    expect(shrines.isUnlocked('shrine-village')).toBe(true);
    expect(shrines.isUnlocked('shrine-hearth')).toBe(false);
    expect(shrines.isUnlocked('shrine-chapel')).toBe(false);
    expect(shrines.isUnlocked('shrine-crypt')).toBe(false);
    expect(shrines.getActiveCheckpointId()).toBe('shrine-village');

    // Proximity radius (<= 2.6m)
    expect(SHRINE_INTERACT_RADIUS_M).toBe(2.6);
    expect(shrines.findInteractableShrine({ x: 1.8, y: 0, z: 0 })?.id).toBe('shrine-hearth');
    expect(shrines.findInteractableShrine({ x: 3.1, y: 0, z: 0 })).toBeNull();

    const outOfRange = shrines.restAtShrine('shrine-hearth', 10, { x: 3.5, y: 0, z: 0 });
    expect(outOfRange).toEqual({ ok: false, reason: 'out-of-range', shrineId: 'shrine-hearth' });

    // Rest at shrine-hearth unlocks, sets checkpoint, emits ShrineRested & restores resources
    const restHearth = shrines.restAtShrine('shrine-hearth', 12, { x: 1.5, y: 0, z: 0 });
    expect(restHearth).toEqual({
      ok: true,
      shrineId: 'shrine-hearth',
      newlyUnlocked: true,
      activeCheckpointId: 'shrine-hearth',
      restoredHp: true,
      restoredStamina: true,
      restoredFlaskCharges: true,
      resetResonance: true,
      respawnNonBossEnemies: true,
      spawnPosition: { x: 0, y: 0, z: 0 },
      spawnFacingRad: 0,
      chunkId: 'hub-last-hearth',
    });
    expect(shrines.isUnlocked('shrine-hearth')).toBe(true);
    expect(shrines.getActiveCheckpointId()).toBe('shrine-hearth');
    expect(events.drain()).toEqual([{ type: 'ShrineRested', tick: 12, shrineId: 'shrine-hearth' }]);

    // Fast travel targets & combat/boss lock enforcement
    expect(shrines.getFastTravelTargets('shrine-hearth', false).map((s) => s.id)).toEqual([
      'shrine-village',
    ]);
    expect(shrines.getFastTravelTargets('shrine-hearth', true)).toEqual([]);

    expect(
      shrines.fastTravelTo('shrine-village', {
        fromShrineId: 'shrine-hearth',
        combatLocked: true,
      }),
    ).toEqual({
      ok: false,
      reason: 'blocked-by-combat-or-boss',
      shrineId: 'shrine-village',
    });
    expect(
      shrines.fastTravelTo('shrine-village', {
        fromShrineId: 'shrine-hearth',
        bossEncounterActive: true,
      }),
    ).toEqual({
      ok: false,
      reason: 'blocked-by-combat-or-boss',
      shrineId: 'shrine-village',
    });
    expect(shrines.fastTravelTo('shrine-chapel', { fromShrineId: 'shrine-hearth' })).toEqual({
      ok: false,
      reason: 'shrine-locked',
      shrineId: 'shrine-chapel',
    });

    const travelOk = shrines.fastTravelTo('shrine-village', { fromShrineId: 'shrine-hearth' });
    expect(travelOk).toEqual({
      ok: true,
      shrineId: 'shrine-village',
      chunkId: 'subzone-village',
      spawnPosition: { x: 20, y: 0, z: -14 },
      spawnFacingRad: 0.4,
    });

    // Export / restore round-trip
    const saved = shrines.exportState();
    const restored = createShrineController({ region: bundle.region });
    restored.restoreState(saved);
    expect(restored.exportState()).toEqual(saved);
    expect(restored.isUnlocked('shrine-hearth')).toBe(true);
    expect(restored.isUnlocked('shrine-village')).toBe(true);
    expect(restored.isUnlocked('shrine-chapel')).toBe(false);
    expect(restored.getActiveCheckpointId()).toBe('shrine-village');
  });

  it('enforces directional unlockFromSide for all 3 shortcuts, syncGateColliders, ShortcutOpened event & save round-trip', () => {
    const events = createEventQueue(32);
    const shortcuts = createShortcutController({ region: bundle.region, eventQueue: events });
    const setGateMock = vi.fn();
    const mockPhysics = {
      setGateColliderState: setGateMock,
    } as unknown as PhysicsMovementPort;

    expect(shortcuts.getAllShortcuts().map((s) => s.id)).toEqual([
      'shortcut-village-gate',
      'shortcut-chapel-bridge',
      'shortcut-crypt-lift',
    ]);

    shortcuts.syncGateColliders(mockPhysics);
    expect(setGateMock).toHaveBeenCalledWith('shortcut-village-gate', true);
    expect(setGateMock).toHaveBeenCalledWith('shortcut-chapel-bridge', true);
    expect(setGateMock).toHaveBeenCalledWith('shortcut-crypt-lift', true);
    setGateMock.mockClear();

    const directionalCases = [
      {
        id: 'shortcut-village-gate',
        wrongSide: { x: 14.8, y: 0, z: 2 },
        validSide: { x: 17.2, y: 0, z: 2 },
        outOfRange: { x: 22.0, y: 0, z: 2 },
      },
      {
        id: 'shortcut-chapel-bridge',
        wrongSide: { x: 76, y: 0, z: 28.8 },
        validSide: { x: 76, y: 0, z: 31.2 },
        outOfRange: { x: 76, y: 0, z: 36.0 },
      },
      {
        id: 'shortcut-crypt-lift',
        wrongSide: { x: 8, y: -4, z: 18.8 },
        validSide: { x: 8, y: -4, z: 21.2 },
        outOfRange: { x: 8, y: -4, z: 25.0 },
      },
    ] as const;

    for (let i = 0; i < directionalCases.length; i += 1) {
      const c = directionalCases[i]!;
      expect(shortcuts.tryUnlockShortcut(c.id, c.outOfRange, 10 + i, mockPhysics)).toEqual({
        ok: false,
        reason: 'out-of-range',
        shortcutId: c.id,
      });
      expect(shortcuts.tryUnlockShortcut(c.id, c.wrongSide, 20 + i, mockPhysics)).toEqual({
        ok: false,
        reason: 'locked-from-this-side',
        shortcutId: c.id,
      });
      expect(shortcuts.isShortcutOpen(c.id)).toBe(false);

      expect(shortcuts.tryUnlockShortcut(c.id, c.validSide, 30 + i, mockPhysics)).toEqual({
        ok: true,
        reason: 'unlocked',
        shortcutId: c.id,
      });
      expect(shortcuts.isShortcutOpen(c.id)).toBe(true);
      expect(setGateMock).toHaveBeenCalledWith(c.id, false);
      expect(shortcuts.tryUnlockShortcut(c.id, c.validSide, 40 + i, mockPhysics)).toEqual({
        ok: false,
        reason: 'already-open',
        shortcutId: c.id,
      });
    }

    expect(events.drain()).toEqual([
      { type: 'ShortcutOpened', tick: 30, shortcutId: 'shortcut-village-gate' },
      { type: 'ShortcutOpened', tick: 31, shortcutId: 'shortcut-chapel-bridge' },
      { type: 'ShortcutOpened', tick: 32, shortcutId: 'shortcut-crypt-lift' },
    ]);

    // Round-trip save/restore + collider sync
    const saved = shortcuts.exportState();
    expect(saved.openedShortcutIds).toEqual([
      'shortcut-village-gate',
      'shortcut-chapel-bridge',
      'shortcut-crypt-lift',
    ]);
    setGateMock.mockClear();

    const restored = createShortcutController({ region: bundle.region });
    restored.restoreState({ openedShortcutIds: ['shortcut-village-gate'] }, mockPhysics);
    expect(restored.isShortcutOpen('shortcut-village-gate')).toBe(true);
    expect(restored.isShortcutOpen('shortcut-chapel-bridge')).toBe(false);
    expect(setGateMock).toHaveBeenCalledWith('shortcut-village-gate', false);
    expect(setGateMock).toHaveBeenCalledWith('shortcut-chapel-bridge', true);
    expect(setGateMock).toHaveBeenCalledWith('shortcut-crypt-lift', true);
  });

  it('verifies NPC, modular environment, shrine, gate, and crypt triangle budgets against manifest.json', () => {
    // 1. Exact 3 NPCs within 12000/5000/2000 tris
    expect(bundle.npcs.npcs).toHaveLength(3);
    const npcStats = getNpcBudgetStats();
    expect(npcStats.map((n) => n.npcId)).toEqual(['npc-keeper', 'npc-smith', 'npc-archivist']);
    expect(NPC_LOD_TRIANGLE_BUDGETS).toEqual([12000, 5000, 2000]);
    for (const entry of npcStats) {
      expect(entry.withinBudget).toBe(true);
      expect(entry.triangleCounts[0]).toBeLessThanOrEqual(12000);
      expect(entry.triangleCounts[1]).toBeLessThanOrEqual(5000);
      expect(entry.triangleCounts[2]).toBeLessThanOrEqual(2000);
      expectManifestBudgets(entry.assetId, [12000, 5000, 2000]);
    }

    // 2. Modular env: AC-ENV-HOUSE, AC-ENV-TREE (3 profiles), AC-ENV-GROUND (5 archetypes)
    const modStats = getModularEnvBudgetStats();
    expect(modStats.allWithinBudget).toBe(true);
    expect(modStats.entries.filter((e) => e.assetId === 'AC-ENV-HOUSE')).toHaveLength(2);
    expect(modStats.entries.filter((e) => e.assetId === 'AC-ENV-TREE')).toHaveLength(3);
    expect(modStats.entries.filter((e) => e.assetId === 'AC-ENV-GROUND')).toHaveLength(5);
    expectManifestBudgets('AC-ENV-HOUSE', MODULAR_ENV_BUDGETS.house);
    expectManifestBudgets('AC-ENV-TREE', MODULAR_ENV_BUDGETS.tree);
    expectManifestBudgets('AC-ENV-GROUND', MODULAR_ENV_BUDGETS.ground);

    // 3. AC-ENV-SHRINE, AC-ENV-GATES, AC-ENV-CRYPT
    expect(SHRINE_LOD_BUDGETS).toEqual([3200, 1500, 600]);
    expect(GATE_LOD_BUDGETS).toEqual([3500, 1600, 600]);
    expect(CRYPT_MODULE_LOD_BUDGETS).toEqual([5000, 2400, 900]);
    expectManifestBudgets('AC-ENV-SHRINE', SHRINE_LOD_BUDGETS);
    expectManifestBudgets('AC-ENV-GATES', GATE_LOD_BUDGETS);
    expectManifestBudgets('AC-ENV-CRYPT', CRYPT_MODULE_LOD_BUDGETS);

    const moduleStats = getEnvModuleBudgetStats();
    expect(moduleStats.map((m) => m.assetId)).toEqual([
      'AC-ENV-SHRINE',
      'AC-ENV-GATES',
      'AC-ENV-CRYPT',
    ]);
    for (const mod of moduleStats) {
      expect(mod.withinBudget).toBe(true);
    }
  });

  it('loads all 5 world chunk builders via real NullEngine + Havok ChunkManager, verifies NPCs/shrines/shortcuts, and unloads with 0 resource leaks', async () => {
    const runtime = await createHeadlessPhysicsRuntime({ wasmBinary: HAVOK_WASM_BINARY });
    const adapter = createHavokPhysicsAdapter(runtime.scene);
    const chunkManager = createChunkManager({
      scene: runtime.scene,
      physics: adapter,
      region: bundle.region,
      createBaselineVisuals: false,
    });

    try {
      const baselineMeshes = runtime.scene.meshes.length;
      const baselineMaterials = runtime.scene.materials.length;
      const baselineLights = runtime.scene.lights.length;
      const baselineParticles = runtime.scene.particleSystems.length;

      chunkManager.setChunkBuilder('hub-last-hearth', createHubChunkBuilder());
      chunkManager.setChunkBuilder(
        'subzone-village',
        createVillageChunkBuilder({ textureSize: 128 }),
      );
      chunkManager.setChunkBuilder('subzone-woods', createWoodsChunkBuilder({ textureSize: 128 }));
      chunkManager.setChunkBuilder(
        'subzone-chapel',
        createChapelChunkBuilder({ textureSize: 128 }),
      );
      chunkManager.setChunkBuilder('dungeon-crypt', createCryptChunkBuilder());

      for (const chunk of bundle.region.chunks) {
        await chunkManager.requestLoad(chunk.id, createCancellationToken());
        expect(chunkManager.getStatus(chunk.id)).toBe('ready');
      }

      const loadedIds = chunkManager.getLoadedChunkIds();
      expect(loadedIds).toHaveLength(5);

      const meshNames = new Set(runtime.scene.meshes.map((m) => m.name));
      // 3 NPCs
      for (const npcId of ['npc-keeper', 'npc-smith', 'npc-archivist'] as const) {
        expect(meshNames.has(`${npcId}-lod0`)).toBe(true);
      }
      // 4 Shrines
      for (const shrineId of [
        'shrine-hearth',
        'shrine-village',
        'shrine-chapel',
        'shrine-crypt',
      ] as const) {
        expect(meshNames.has(`${shrineId}-stone-lod0`)).toBe(true);
      }
      // 3 Shortcuts
      for (const shortcutId of [
        'shortcut-village-gate',
        'shortcut-chapel-bridge',
        'shortcut-crypt-lift',
      ] as const) {
        expect(meshNames.has(`${shortcutId}-frame-lod0`)).toBe(true);
      }

      // Unload all 5 chunks -> zero leaked meshes, materials, textures, lights, particle systems, or colliders
      for (const chunk of bundle.region.chunks) {
        chunkManager.unload(chunk.id);
        expect(chunkManager.getStatus(chunk.id)).toBe('unloaded');
      }

      const postStats = chunkManager.getChunkResourceStats();
      expect(postStats.loadedChunkCount).toBe(0);
      expect(postStats.totalMeshes).toBe(0);
      expect(postStats.totalMaterials).toBe(0);
      expect(postStats.totalTextures).toBe(0);
      expect(postStats.totalLights).toBe(0);
      expect(postStats.totalParticleSystems).toBe(0);
      expect(postStats.totalColliders).toBe(0);

      expect(runtime.scene.meshes.length).toBe(baselineMeshes);
      expect(runtime.scene.materials.length).toBe(baselineMaterials);
      expect(
        runtime.scene.textures.filter((t) => !t.name.startsWith('data:EnvironmentBRDFTexture')),
      ).toEqual([]);
      expect(runtime.scene.lights.length).toBe(baselineLights);
      expect(runtime.scene.particleSystems.length).toBe(baselineParticles);
    } finally {
      chunkManager.dispose();
      adapter.dispose();
      runtime.dispose();
    }
  }, 15_000);
});
