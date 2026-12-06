import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it, vi } from 'vitest';
import {
  BOSS_HEIGHT_M,
  createHollowGuardAsset,
  getBossBudgetStats,
} from '../../src/assets/generators/boss/hollow-guard-mesh';
import { createAshHoundMesh } from '../../src/assets/generators/enemies/ash-hound-mesh';
import {
  createFallenKnightAsset,
  createHollowSoldierAsset,
} from '../../src/assets/generators/enemies/soldier-elite-mesh';
import {
  CRYPT_MODULE_LOD_BUDGETS,
  GATE_LOD_BUDGETS,
  SHRINE_LOD_BUDGETS,
  getEnvModuleBudgetStats,
} from '../../src/assets/generators/env/hub-and-crypt';
import {
  MODULAR_ENV_BUDGETS,
  getModularEnvBudgetStats,
} from '../../src/assets/generators/env/modular-env-props';
import { createRuinedLaneEnvironment } from '../../src/assets/generators/env/ruined-lane';
import { createAshenKnightMesh } from '../../src/assets/generators/hero/ashen-knight-mesh';
import {
  NPC_LOD_TRIANGLE_BUDGETS,
  getNpcBudgetStats,
} from '../../src/assets/generators/npcs/hub-npcs';
import {
  createAshenLongsword,
  createIronHeaterShield,
} from '../../src/assets/generators/weapons/hero-weapons';
import { createHeroMaterialSet } from '../../src/assets/materials/procedural-pbr';
import { FIXED_DT_SEC } from '../../src/core/clock/simulation-clock';
import type { PhysicsMovementPort } from '../../src/core/physics/physics-port';
import { loadValidatedData } from '../../src/data';
import { createThirdPersonCamera } from '../../src/render/camera/third-person-camera';

const dataPkg = loadValidatedData();
const manifest = dataPkg.manifest;
const tuning = dataPkg.bundle.combatTuning;

function getManifestEntry(assetId: string) {
  const entry = manifest.assets.find((a) => a.id === assetId);
  expect(entry).toBeDefined();
  return entry!;
}

describe('M7-01 Asset Manifest Audit, Dynamic Boss/Entity/Env Budgets & Camera Override', () => {
  it('validates all 25/25 manifest.json entries have status=validated, non-planned hashes, and rightsStatus=original-internal', () => {
    expect(manifest.assets).toHaveLength(25);

    for (const entry of manifest.assets) {
      expect(entry.status).toBe('validated');
      expect(entry.rightsStatus).toBe('original-internal');
      expect(entry.hash.length).toBeGreaterThan(8);
      expect(entry.hash.startsWith('planned:')).toBe(false);
      expect(entry.hash.startsWith('pending:')).toBe(false);
      expect(entry.hash.startsWith('generated:')).toBe(true);
      expect(entry.provenance.source).toBe('original-procedural');

      if (entry.lods.length > 0) {
        expect(entry.triangleBudgets.lod0).toBeGreaterThan(0);
        expect(entry.triangleBudgets.lod0).toBeGreaterThanOrEqual(entry.triangleBudgets.lod1);
        expect(entry.triangleBudgets.lod1).toBeGreaterThanOrEqual(entry.triangleBudgets.lod2);
      }
    }
  });

  it('verifies getBossBudgetStats() dynamically matches createHollowGuardAsset and all builders obey manifest.json LOD0/1/2 budgets with zero placeholders', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    try {
      const heroMats = createHeroMaterialSet(scene, { textureSize: 128 });
      const hero = createAshenKnightMesh(scene, heroMats);
      const sword = createAshenLongsword(scene, heroMats);
      const shield = createIronHeaterShield(scene, heroMats);
      const soldier = createHollowSoldierAsset(scene, { textureSize: 128 });
      const elite = createFallenKnightAsset(scene, { textureSize: 128 });
      const hound = createAshHoundMesh(scene, { textureSize: 128 });
      const boss = createHollowGuardAsset(scene, { textureSize: 128 });
      const bossStats = getBossBudgetStats();

      // Dynamic match between getBossBudgetStats() and built createHollowGuardAsset
      expect(bossStats.assetId).toBe('AC-BOSS-01');
      expect(bossStats.heightM).toBe(BOSS_HEIGHT_M);
      expect(bossStats.withinBudget).toBe(true);
      expect(bossStats.triangleCounts).toEqual([...boss.triangleCounts]);
      expect(bossStats.weaponTriangleCounts).toEqual([...boss.weaponTriangleCounts]);
      expect(bossStats.shieldTriangleCounts).toEqual([...boss.shieldTriangleCounts]);
      expect(bossStats.jointCount).toBe(boss.rigDef.joints.length);
      expect(bossStats.jointCount).toBeLessThanOrEqual(bossStats.maxJoints);

      // Verify character, weapon, enemy, and boss triangle counts against manifest.json budgets
      const triCheckedPairs = [
        { manifestId: 'AC-HERO-01', counts: hero.triangleCounts },
        { manifestId: 'AC-WPN-SWORD', counts: sword.triangleCounts },
        { manifestId: 'AC-WPN-SHIELD', counts: shield.triangleCounts },
        { manifestId: 'AC-EN-SOLDIER', counts: soldier.triangleCounts },
        { manifestId: 'AC-EN-ELITE', counts: elite.triangleCounts },
        { manifestId: 'AC-EN-HOUND', counts: hound.triangleCounts },
        { manifestId: 'AC-BOSS-01', counts: boss.triangleCounts },
      ] as const;

      for (const pair of triCheckedPairs) {
        const entry = getManifestEntry(pair.manifestId);
        expect(pair.counts[0]).toBeGreaterThan(0);
        expect(pair.counts[0]).toBeLessThanOrEqual(entry.triangleBudgets.lod0);
        expect(pair.counts[1]).toBeLessThanOrEqual(entry.triangleBudgets.lod1);
        expect(pair.counts[2]).toBeLessThanOrEqual(entry.triangleBudgets.lod2);
        expect(pair.counts[0]).toBeGreaterThan(pair.counts[1]);
        expect(pair.counts[1]).toBeGreaterThan(pair.counts[2]);
      }

      // Zero placeholder/primitive mesh names on characters/enemies/boss
      for (const mesh of scene.meshes) {
        const lower = mesh.name.toLowerCase();
        expect(lower).not.toContain('capsule');
        expect(lower).not.toContain('sphere');
        expect(lower).not.toContain('placeholder');
      }

      // Verify NPC & modular environment & crypt budgets match manifest.json
      const npcStats = getNpcBudgetStats();
      for (const npc of npcStats) {
        expect(npc.withinBudget).toBe(true);
        const entry = getManifestEntry(npc.assetId);
        expect(entry.triangleBudgets.lod0).toBe(NPC_LOD_TRIANGLE_BUDGETS[0]);
        expect(npc.triangleCounts[0]).toBeLessThanOrEqual(entry.triangleBudgets.lod0);
        expect(npc.triangleCounts[1]).toBeLessThanOrEqual(entry.triangleBudgets.lod1);
        expect(npc.triangleCounts[2]).toBeLessThanOrEqual(entry.triangleBudgets.lod2);
      }

      const modStats = getModularEnvBudgetStats();
      expect(modStats.allWithinBudget).toBe(true);
      expect(getManifestEntry('AC-ENV-HOUSE').triangleBudgets).toEqual({
        lod0: MODULAR_ENV_BUDGETS.house[0],
        lod1: MODULAR_ENV_BUDGETS.house[1],
        lod2: MODULAR_ENV_BUDGETS.house[2],
      });
      expect(getManifestEntry('AC-ENV-TREE').triangleBudgets).toEqual({
        lod0: MODULAR_ENV_BUDGETS.tree[0],
        lod1: MODULAR_ENV_BUDGETS.tree[1],
        lod2: MODULAR_ENV_BUDGETS.tree[2],
      });
      expect(getManifestEntry('AC-ENV-GROUND').triangleBudgets).toEqual({
        lod0: MODULAR_ENV_BUDGETS.ground[0],
        lod1: MODULAR_ENV_BUDGETS.ground[1],
        lod2: MODULAR_ENV_BUDGETS.ground[2],
      });

      const envModuleStats = getEnvModuleBudgetStats();
      for (const mod of envModuleStats) {
        expect(mod.withinBudget).toBe(true);
      }
      expect(getManifestEntry('AC-ENV-SHRINE').triangleBudgets).toEqual({
        lod0: SHRINE_LOD_BUDGETS[0],
        lod1: SHRINE_LOD_BUDGETS[1],
        lod2: SHRINE_LOD_BUDGETS[2],
      });
      expect(getManifestEntry('AC-ENV-GATES').triangleBudgets).toEqual({
        lod0: GATE_LOD_BUDGETS[0],
        lod1: GATE_LOD_BUDGETS[1],
        lod2: GATE_LOD_BUDGETS[2],
      });
      expect(getManifestEntry('AC-ENV-CRYPT').triangleBudgets).toEqual({
        lod0: CRYPT_MODULE_LOD_BUDGETS[0],
        lod1: CRYPT_MODULE_LOD_BUDGETS[1],
        lod2: CRYPT_MODULE_LOD_BUDGETS[2],
      });

      // Verify Ruined Lane sample produces positive non-placeholder terrain & architecture geometry
      const lane = createRuinedLaneEnvironment(scene, { textureSize: 128 });
      const laneMetrics = lane.getMetrics();
      expect(laneMetrics.terrainTriangles).toBeGreaterThan(0);
      expect(laneMetrics.architectureTriangles).toBeGreaterThan(0);

      lane.dispose();
      boss.dispose();
      hound.dispose();
      elite.dispose();
      soldier.dispose();
      shield.dispose();
      sword.dispose();
      hero.dispose();
      heroMats.dispose();

      expect(scene.meshes).toHaveLength(0);
      expect(scene.materials).toHaveLength(0);
      expect(scene.skeletons).toHaveLength(0);
    } finally {
      scene.dispose();
      engine.dispose();
    }
  });

  it('widens ThirdPersonCamera smoothly to 4.2m on setFollowDistanceOverride(4.2) and resets to 3.6m on null', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const mockPhysics = {
      raycastEnvironment: vi.fn(() => ({ hit: false, distanceM: 0 })),
    } as unknown as PhysicsMovementPort;

    try {
      const cam = createThirdPersonCamera(scene, mockPhysics, {
        tuning,
        initialHeroPos: { x: 0, y: 0, z: 0 },
        initialYawRad: 0,
        initialPitchDeg: 14,
      });

      expect(cam.getState().distanceM).toBeCloseTo(3.6, 4);

      cam.setFollowDistanceOverride(4.2);
      let prevDist = cam.getState().distanceM;
      for (let i = 0; i < 90; i += 1) {
        const state = cam.update(
          {
            heroPosition: { x: 0, y: 0, z: 0 },
            lookDeltaYawRad: 0,
            lookDeltaPitchRad: 0,
            lockOnTargetPos: null,
          },
          FIXED_DT_SEC,
        );
        expect(state.distanceM).toBeGreaterThanOrEqual(prevDist - 1e-6);
        prevDist = state.distanceM;
      }
      expect(cam.getState().distanceM).toBeGreaterThan(4.15);
      expect(cam.getState().distanceM).toBeLessThanOrEqual(4.2001);

      cam.setFollowDistanceOverride(null);
      prevDist = cam.getState().distanceM;
      for (let i = 0; i < 120; i += 1) {
        const state = cam.update(
          {
            heroPosition: { x: 0, y: 0, z: 0 },
            lookDeltaYawRad: 0,
            lookDeltaPitchRad: 0,
            lockOnTargetPos: null,
          },
          FIXED_DT_SEC,
        );
        expect(state.distanceM).toBeLessThanOrEqual(prevDist + 1e-6);
        prevDist = state.distanceM;
      }
      expect(cam.getState().distanceM).toBeGreaterThanOrEqual(3.599);
      expect(cam.getState().distanceM).toBeLessThan(3.65);

      cam.dispose();
    } finally {
      scene.dispose();
      engine.dispose();
    }
  });
});
