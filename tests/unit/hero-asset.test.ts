import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import {
  HERO_SAMPLE_CLIPS,
  createHeroPoseEvaluator,
} from '../../src/assets/generators/animations/hero-sample-clips';
import { createAshenKnightMesh } from '../../src/assets/generators/hero/ashen-knight-mesh';
import {
  HUMANOID_BONE_INDEX,
  HUMANOID_MAX_JOINTS,
  HUMANOID_RIG_DEF,
  MAX_CAPE_ANGLE_RAD,
  createBabylonHumanoidRig,
  validateSkinWeights,
} from '../../src/assets/generators/rigs/humanoid-rig';
import {
  createAshenLongsword,
  createIronHeaterShield,
} from '../../src/assets/generators/weapons/hero-weapons';
import { createHeroMaterialSet } from '../../src/assets/materials/procedural-pbr';
import { FIXED_DT_SEC } from '../../src/core/clock/simulation-clock';

describe('M0-04 Hero, Weapons, Rig & Sample Pose Clips', () => {
  it('builds AC-HERO-01, AC-WPN-SWORD, and AC-WPN-SHIELD within triangle budgets and with zero primitive placeholders', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    try {
      const materials = createHeroMaterialSet(scene, { textureSize: 128 });
      const hero = createAshenKnightMesh(scene, materials);
      const sword = createAshenLongsword(scene, materials);
      const shield = createIronHeaterShield(scene, materials);

      expect(hero.id).toBe('AC-HERO-01');
      expect(hero.heightM).toBe(1.85);
      expect(hero.triangleCounts[0]).toBeGreaterThan(0);
      expect(hero.triangleCounts[0]).toBeLessThanOrEqual(35_000);
      expect(hero.triangleCounts[1]).toBeLessThanOrEqual(16_000);
      expect(hero.triangleCounts[2]).toBeLessThanOrEqual(6_000);
      expect(hero.triangleCounts[0]).toBeGreaterThan(hero.triangleCounts[1]);
      expect(hero.triangleCounts[1]).toBeGreaterThan(hero.triangleCounts[2]);

      for (const validation of hero.weightValidations) {
        expect(validation.valid).toBe(true);
        expect(validation.maxWeightSumError).toBeLessThanOrEqual(1e-4);
        expect(validation.issues).toEqual([]);
      }

      // Check hero height from L0 bounding box (~1.85m)
      hero.lods[0].computeWorldMatrix(true);
      const bounds = hero.lods[0].getBoundingInfo().boundingBox;
      const measuredHeight = bounds.maximum.y - bounds.minimum.y;
      expect(measuredHeight).toBeGreaterThanOrEqual(1.8);
      expect(measuredHeight).toBeLessThanOrEqual(1.9);

      // Zero primitive placeholder names (capsule/sphere/box/cylinder)
      for (const mesh of scene.meshes) {
        const lower = mesh.name.toLowerCase();
        expect(lower).not.toContain('capsule');
        expect(lower).not.toContain('sphere');
        expect(lower).not.toContain('placeholder');
      }

      // Weapons <= 4,000 tris across all LODs
      expect(sword.id).toBe('AC-WPN-SWORD');
      expect(sword.triangleCounts[0]).toBeGreaterThan(0);
      expect(sword.triangleCounts[0]).toBeLessThanOrEqual(4_000);
      expect(sword.triangleCounts[1]).toBeLessThanOrEqual(4_000);
      expect(sword.triangleCounts[2]).toBeLessThanOrEqual(4_000);
      expect(sword.triangleCounts[0]).toBeGreaterThan(sword.triangleCounts[1]);

      expect(shield.id).toBe('AC-WPN-SHIELD');
      expect(shield.triangleCounts[0]).toBeGreaterThan(0);
      expect(shield.triangleCounts[0]).toBeLessThanOrEqual(4_000);
      expect(shield.triangleCounts[1]).toBeLessThanOrEqual(4_000);
      expect(shield.triangleCounts[2]).toBeLessThanOrEqual(4_000);
      expect(shield.triangleCounts[0]).toBeGreaterThan(shield.triangleCounts[1]);

      shield.dispose();
      sword.dispose();
      hero.dispose();
      materials.dispose();
    } finally {
      scene.dispose();
      engine.dispose();
    }
  });

  it('defines a 24-bone AC-RIG-HUMAN rig (<=32) with valid skin weights and Babylon skeleton attachment', () => {
    expect(HUMANOID_RIG_DEF.id).toBe('AC-RIG-HUMAN');
    expect(HUMANOID_MAX_JOINTS).toBe(32);
    expect(HUMANOID_RIG_DEF.joints.length).toBe(24);
    expect(HUMANOID_RIG_DEF.joints.length).toBeLessThanOrEqual(HUMANOID_MAX_JOINTS);

    const validRes = validateSkinWeights([0, 1, 0, 0], [0.6, 0.4, 0, 0], 24, 1);
    expect(validRes.valid).toBe(true);
    expect(validRes.maxWeightSumError).toBeLessThanOrEqual(1e-4);

    const badSumRes = validateSkinWeights([0, 1, 0, 0], [0.5, 0.2, 0, 0], 24, 1);
    expect(badSumRes.valid).toBe(false);

    const badBoneRes = validateSkinWeights([99, 0, 0, 0], [1, 0, 0, 0], 24, 1);
    expect(badBoneRes.valid).toBe(false);

    const engine = new NullEngine();
    const scene = new Scene(engine);
    try {
      const materials = createHeroMaterialSet(scene, { textureSize: 128 });
      const hero = createAshenKnightMesh(scene, materials);
      const rig = createBabylonHumanoidRig(scene);

      expect(rig.skeleton.bones).toHaveLength(24);
      hero.lods[0].skeleton = rig.skeleton;
      rig.attachSocketsToMesh(hero.lods[0]);

      const evaluator = createHeroPoseEvaluator();
      const idlePose = evaluator.evaluateClipPose('idle', 0);
      rig.applyPose(idlePose);
      expect(rig.weaponSocket.parent).not.toBeNull();
      expect(rig.shieldSocket.parent).not.toBeNull();

      rig.dispose();
      hero.dispose();
      materials.dispose();
    } finally {
      scene.dispose();
      engine.dispose();
    }
  });

  it('evaluates idle/walk/light_01 clips, enforces <=0.12m 10-step foot slide, hit-stop freeze, and weapon sweep', () => {
    expect(HERO_SAMPLE_CLIPS).toHaveLength(3);
    const evaluator = createHeroPoseEvaluator();
    const entityId = 'hero-unit-test';

    // 10-step walk foot-slide check at 60 Hz over 3.50s (210 ticks) at 2.0 m/s
    const walkClip = evaluator.getClip('walk');
    expect(walkClip).toBeDefined();
    expect(walkClip?.footPlantMarkers).toHaveLength(10);

    let maxFootSlideM = 0;
    let activeMarkerIdx = -1;
    let plantedAnchor: { x: number; z: number } | null = null;
    const walkDurationSec = walkClip!.durationSec;
    const totalTicks = Math.round(walkDurationSec / FIXED_DT_SEC);

    for (let tick = 0; tick <= totalTicks; tick += 1) {
      const elapsedSec = tick * FIXED_DT_SEC;
      const normalizedTime = Math.min(0.9999, elapsedSec / walkDurationSec);
      const worldZ = elapsedSec * 2.0;

      evaluator.setEntityWorldTransform(entityId, { x: 0, y: 0, z: worldZ }, 0);
      evaluator.stepEntityPose({
        entityId,
        clipId: 'walk',
        normalizedTime,
        blendWeight: 1.0,
        frozenByHitStop: false,
      });

      const pose = evaluator.getEvaluatedPose(entityId);
      // Verify cape rotation clamp <= 25 deg
      for (const capeBone of ['cape_01', 'cape_02', 'cape_03'] as const) {
        const rot = pose.localRotations[HUMANOID_BONE_INDEX[capeBone]]!;
        const angle = 2 * Math.acos(Math.min(1, Math.abs(rot.w)));
        expect(angle).toBeLessThanOrEqual(MAX_CAPE_ANGLE_RAD + 1e-5);
      }

      const markerIdx = walkClip!.footPlantMarkers.findIndex(
        (m) => normalizedTime >= m.startNormalized && normalizedTime < m.endNormalized,
      );
      const marker = markerIdx >= 0 ? walkClip!.footPlantMarkers[markerIdx] : undefined;
      if (marker) {
        const localFoot = pose.characterBonePositions[HUMANOID_BONE_INDEX[marker.foot]]!;
        const worldFootX = localFoot.x;
        const worldFootZ = worldZ + localFoot.z;
        if (markerIdx !== activeMarkerIdx || !plantedAnchor) {
          activeMarkerIdx = markerIdx;
          plantedAnchor = { x: worldFootX, z: worldFootZ };
        } else {
          const drift = Math.hypot(worldFootX - plantedAnchor.x, worldFootZ - plantedAnchor.z);
          if (drift > maxFootSlideM) {
            maxFootSlideM = drift;
          }
        }
      }
    }

    expect(maxFootSlideM).toBeLessThanOrEqual(0.12);

    // Light attack weapon sweep & hit-stop freeze verification
    evaluator.setEntityWorldTransform(entityId, { x: 1, y: 0, z: 2 }, 0);
    evaluator.stepEntityPose({
      entityId,
      clipId: 'light_01',
      normalizedTime: 0.35,
      blendWeight: 1.0,
      frozenByHitStop: false,
    });
    const beforeAdvanceSocket = evaluator.sampleWeaponSocket(entityId, 'sword-ashen');

    evaluator.stepEntityPose({
      entityId,
      clipId: 'light_01',
      normalizedTime: 0.45,
      blendWeight: 1.0,
      frozenByHitStop: false,
    });
    const sweep = evaluator.sampleTickSweep('atk-1', entityId, 'sword-ashen', 0.12);
    expect(sweep.attackInstanceId).toBe('atk-1');
    expect(sweep.attackerId).toBe(entityId);
    expect(sweep.radiusM).toBe(0.12);
    expect(sweep.prevTip).toEqual(beforeAdvanceSocket.tip);
    const tipTravel = Math.hypot(
      sweep.currTip.x - sweep.prevTip.x,
      sweep.currTip.y - sweep.prevTip.y,
      sweep.currTip.z - sweep.prevTip.z,
    );
    expect(tipTravel).toBeGreaterThan(0.05);

    // Frozen by hit-stop must NOT advance pose or current weapon socket
    const frozenSocketBefore = evaluator.sampleWeaponSocket(entityId, 'sword-ashen');
    evaluator.stepEntityPose({
      entityId,
      clipId: 'light_01',
      normalizedTime: 0.8,
      blendWeight: 1.0,
      frozenByHitStop: true,
    });
    const frozenSocketAfter = evaluator.sampleWeaponSocket(entityId, 'sword-ashen');
    expect(frozenSocketAfter).toEqual(frozenSocketBefore);
  });
});
