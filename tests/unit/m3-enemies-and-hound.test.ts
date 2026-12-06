import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import {
  ENEMY_HUMANOID_CLIPS,
  createEnemyHumanoidPoseEvaluator,
} from '../../src/assets/generators/animations/enemy-humanoid-clips';
import {
  HOUND_CLIPS,
  createHoundPoseEvaluator,
} from '../../src/assets/generators/animations/hound-clips';
import { createAshHoundMesh } from '../../src/assets/generators/enemies/ash-hound-mesh';
import {
  createFallenKnightAsset,
  createHollowSoldierAsset,
} from '../../src/assets/generators/enemies/soldier-elite-mesh';
import {
  HOUND_BONE_INDEX,
  HOUND_MAX_JOINTS,
  HOUND_RIG_DEF,
  HOUND_SHOULDER_HEIGHT_M,
  createBabylonHoundRig,
} from '../../src/assets/generators/rigs/hound-rig';
import { FIXED_DT_SEC, msToTicks } from '../../src/core/clock/simulation-clock';
import { CollisionMask } from '../../src/core/physics/physics-port';
import { loadValidatedData } from '../../src/data';
import {
  computePlayerHitAgainstEnemyGuard,
  createEnemyProfileDriver,
  getEnemyProfileSpec,
  stepHoundPounceMotion,
} from '../../src/game/ai/profiles/enemy-profiles';
import { createHeadlessPhysicsRuntime } from '../../src/render/engine/babylon-engine';
import { createHavokPhysicsAdapter } from '../../src/render/physics/havok-physics-adapter';

const HAVOK_WASM_PATH = resolve(
  process.cwd(),
  'node_modules/@babylonjs/havok/lib/esm/HavokPhysics.wasm',
);
const HAVOK_WASM_BINARY = new Uint8Array(readFileSync(HAVOK_WASM_PATH));
const bundle = loadValidatedData().bundle;

describe('M3-02 & M3-03 Enemy Meshes, Hound Rig/Clips, Profiles & Anti-Tunneling Pounce', () => {
  it('builds AC-EN-SOLDIER, AC-EN-ELITE, and AC-EN-HOUND within budgets, valid skin weights, and zero primitive silhouettes', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    try {
      const soldier = createHollowSoldierAsset(scene, { textureSize: 128 });
      const elite = createFallenKnightAsset(scene, { textureSize: 128 });
      const hound = createAshHoundMesh(scene, { textureSize: 128 });
      const houndRig = createBabylonHoundRig(scene, 'test-hound-rig', HOUND_RIG_DEF);
      houndRig.attachSocketsToMesh(hound.lods[0]);

      // AC-EN-SOLDIER: 1.80m, <= 18k/8k/3k
      expect(soldier.id).toBe('AC-EN-SOLDIER');
      expect(soldier.heightM).toBe(1.8);
      expect(soldier.rigDef.joints.length).toBeLessThanOrEqual(24);
      expect(soldier.triangleCounts[0]).toBeGreaterThan(0);
      expect(soldier.triangleCounts[0]).toBeLessThanOrEqual(18_000);
      expect(soldier.triangleCounts[1]).toBeLessThanOrEqual(8_000);
      expect(soldier.triangleCounts[2]).toBeLessThanOrEqual(3_000);
      expect(soldier.triangleCounts[0]).toBeGreaterThan(soldier.triangleCounts[1]);
      expect(soldier.triangleCounts[1]).toBeGreaterThan(soldier.triangleCounts[2]);
      expect(soldier.weaponTriangleCounts[0]).toBeLessThanOrEqual(4_000);
      expect(soldier.shieldTriangleCounts[0]).toBeLessThanOrEqual(4_000);
      soldier.lods[0].computeWorldMatrix(true);
      const soldierBounds = soldier.lods[0].getBoundingInfo().boundingBox;
      const soldierHeight = soldierBounds.maximum.y - soldierBounds.minimum.y;
      expect(soldierHeight).toBeGreaterThanOrEqual(1.74);
      expect(soldierHeight).toBeLessThanOrEqual(1.86);
      for (const v of soldier.weightValidations) {
        expect(v.valid).toBe(true);
        expect(v.maxWeightSumError).toBeLessThanOrEqual(1e-4);
        expect(v.issues).toEqual([]);
      }

      // AC-EN-ELITE: 2.05m, <= 25k/12k/5k
      expect(elite.id).toBe('AC-EN-ELITE');
      expect(elite.heightM).toBe(2.05);
      expect(elite.rigDef.joints.length).toBeLessThanOrEqual(24);
      expect(elite.triangleCounts[0]).toBeGreaterThan(0);
      expect(elite.triangleCounts[0]).toBeLessThanOrEqual(25_000);
      expect(elite.triangleCounts[1]).toBeLessThanOrEqual(12_000);
      expect(elite.triangleCounts[2]).toBeLessThanOrEqual(5_000);
      expect(elite.triangleCounts[0]).toBeGreaterThan(elite.triangleCounts[1]);
      expect(elite.triangleCounts[1]).toBeGreaterThan(elite.triangleCounts[2]);
      expect(elite.weaponTriangleCounts[0]).toBeLessThanOrEqual(4_000);
      expect(elite.shieldTriangleCounts[0]).toBeLessThanOrEqual(4_000);
      elite.lods[0].computeWorldMatrix(true);
      const eliteBounds = elite.lods[0].getBoundingInfo().boundingBox;
      const eliteHeight = eliteBounds.maximum.y - eliteBounds.minimum.y;
      expect(eliteHeight).toBeGreaterThanOrEqual(1.98);
      expect(eliteHeight).toBeLessThanOrEqual(2.12);
      for (const v of elite.weightValidations) {
        expect(v.valid).toBe(true);
        expect(v.maxWeightSumError).toBeLessThanOrEqual(1e-4);
        expect(v.issues).toEqual([]);
      }

      // AC-EN-HOUND & AC-RIG-HOUND: 1.10m shoulder, <= 18k/8k/3k, 22 <= 24 joints
      expect(hound.id).toBe('AC-EN-HOUND');
      expect(hound.shoulderHeightM).toBe(HOUND_SHOULDER_HEIGHT_M);
      expect(HOUND_RIG_DEF.joints.length).toBe(22);
      expect(HOUND_RIG_DEF.joints.length).toBeLessThanOrEqual(HOUND_MAX_JOINTS);
      expect(hound.triangleCounts[0]).toBeGreaterThan(0);
      expect(hound.triangleCounts[0]).toBeLessThanOrEqual(18_000);
      expect(hound.triangleCounts[1]).toBeLessThanOrEqual(8_000);
      expect(hound.triangleCounts[2]).toBeLessThanOrEqual(3_000);
      expect(hound.triangleCounts[0]).toBeGreaterThan(hound.triangleCounts[1]);
      expect(hound.triangleCounts[1]).toBeGreaterThan(hound.triangleCounts[2]);
      for (const v of hound.weightValidations) {
        expect(v.valid).toBe(true);
        expect(v.maxWeightSumError).toBeLessThanOrEqual(1e-4);
        expect(v.issues).toEqual([]);
      }

      // Zero primitive capsule/sphere/placeholder silhouettes
      for (const mesh of scene.meshes) {
        const lower = mesh.name.toLowerCase();
        expect(lower).not.toContain('capsule');
        expect(lower).not.toContain('sphere');
        expect(lower).not.toContain('placeholder');
      }

      houndRig.dispose();
      hound.dispose();
      elite.dispose();
      soldier.dispose();
    } finally {
      scene.dispose();
      engine.dispose();
    }
  });

  it('validates enemy-humanoid-clips anticipation/markers (+/-1 tick) and hound-clips diagonal gait (<= 0.12m paw slide) + 400/120/600ms pounce', () => {
    expect(ENEMY_HUMANOID_CLIPS).toHaveLength(10);
    const humanoidEval = createEnemyHumanoidPoseEvaluator();

    const mappings = [
      { attackId: 'soldier-slash', clipId: 'enemy-soldier-slash', minAnticipationMs: 350 },
      { attackId: 'elite-sweep', clipId: 'enemy-elite-sweep', minAnticipationMs: 450 },
      { attackId: 'elite-overhead', clipId: 'enemy-elite-overhead', minAnticipationMs: 450 },
    ] as const;

    for (const m of mappings) {
      const atkDef = bundle.attacks.attacks.find((a) => a.id === m.attackId)!;
      expect(atkDef.startupMs).toBeGreaterThanOrEqual(m.minAnticipationMs);

      const clip = humanoidEval.getClip(m.clipId)!;
      expect(clip).toBeDefined();

      const startupTicks = Math.max(1, msToTicks(atkDef.startupMs));
      const activeTicks = Math.max(1, msToTicks(atkDef.activeMs));
      const recoveryTicks = Math.max(1, msToTicks(atkDef.recoveryMs));
      const totalTicks = startupTicks + activeTicks + recoveryTicks;

      expect(Math.round(clip.durationSec * 60)).toBe(totalTicks);

      const startupEnd = clip.markers?.find((mk) => mk.id === 'startupEnd');
      const activeStart = clip.markers?.find((mk) => mk.id === 'activeStart');
      const activeEnd = clip.markers?.find((mk) => mk.id === 'activeEnd');
      const recoveryEnd = clip.markers?.find((mk) => mk.id === 'recoveryEnd');

      expect(startupEnd).toBeDefined();
      expect(activeStart).toBeDefined();
      expect(activeEnd).toBeDefined();
      expect(recoveryEnd).toBeDefined();

      expect(
        Math.abs(Math.round(startupEnd!.normalizedTime * totalTicks) - startupTicks),
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(Math.round(activeStart!.normalizedTime * totalTicks) - startupTicks),
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(Math.round(activeEnd!.normalizedTime * totalTicks) - (startupTicks + activeTicks)),
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(Math.round(recoveryEnd!.normalizedTime * totalTicks) - totalTicks),
      ).toBeLessThanOrEqual(1);
    }

    // Hound clips: alternating diagonal gait FL+BR / FR+BL with <= 0.12m paw slide
    expect(HOUND_CLIPS).toHaveLength(7);
    const houndEval = createHoundPoseEvaluator();

    const gaitSpecs = [
      { clipId: 'hound-patrol', speedMps: 2.0 },
      { clipId: 'hound-chase', speedMps: 0.64 / 0.14 },
    ] as const;

    for (const spec of gaitSpecs) {
      const clip = houndEval.getClip(spec.clipId)!;
      expect(clip).toBeDefined();
      expect(clip.pawPlantMarkers).toHaveLength(4);
      expect(clip.pawPlantMarkers.some((p) => p.diagonalPair === 'FL+BR')).toBe(true);
      expect(clip.pawPlantMarkers.some((p) => p.diagonalPair === 'FR+BL')).toBe(true);

      const durationSec = clip.durationSec;
      const totalTicks = Math.round(durationSec / FIXED_DT_SEC);

      for (const marker of clip.pawPlantMarkers) {
        let maxSlideM = 0;
        let anchor: { x: number; z: number } | null = null;
        for (let tick = 0; tick <= totalTicks; tick += 1) {
          const elapsedSec = tick * FIXED_DT_SEC;
          const normT = Math.min(0.9999, elapsedSec / durationSec);
          if (normT < marker.startNormalized || normT >= marker.endNormalized) {
            continue;
          }
          const worldZ = elapsedSec * spec.speedMps;
          const pose = houndEval.evaluateClipPose(spec.clipId, normT);
          const pawPos = pose.characterBonePositions[HOUND_BONE_INDEX[marker.paw]]!;
          const worldX = pawPos.x;
          const worldPawZ = worldZ + pawPos.z;
          if (!anchor) {
            anchor = { x: worldX, z: worldPawZ };
          } else {
            const drift = Math.hypot(worldX - anchor.x, worldPawZ - anchor.z);
            if (drift > maxSlideM) {
              maxSlideM = drift;
            }
          }
        }
        expect(maxSlideM).toBeLessThanOrEqual(0.12);
      }
    }

    // Hound pounce: 400ms crouch telegraph / 120ms active / 600ms recover = 1120ms
    const pounceClip = houndEval.getClip('hound-pounce')!;
    expect(pounceClip).toBeDefined();
    expect(pounceClip.durationSec).toBeCloseTo(1.12, 4);
    const activeLungeMarker = pounceClip.markers?.find((mk) => mk.id === 'pounce-lunge-active');
    const biteSnapMarker = pounceClip.markers?.find((mk) => mk.id === 'pounce-bite-snap');
    expect(activeLungeMarker).toBeDefined();
    expect(biteSnapMarker).toBeDefined();
    expect(activeLungeMarker!.normalizedTime * 1120).toBeCloseTo(400, 1);
    expect(biteSnapMarker!.normalizedTime * 1120).toBeCloseTo(520, 1);
  });

  it('validates enemy-profiles stats, deterministic weighted attack selector (no 3x repeat on Elite), and Soldier/Elite guard arcs', () => {
    const soldierSpec = getEnemyProfileSpec('hollow-soldier');
    expect(soldierSpec.definition.hp).toBe(65);
    expect(soldierSpec.definition.defense).toBe(10);
    expect(soldierSpec.definition.baseDamage).toBe(18);
    expect(soldierSpec.definition.poise).toBe(35);
    expect(soldierSpec.definition.rewardCinders).toBe(18);

    const houndSpec = getEnemyProfileSpec('ash-hound');
    expect(houndSpec.definition.hp).toBe(42);
    expect(houndSpec.definition.defense).toBe(0);
    expect(houndSpec.definition.baseDamage).toBe(14);
    expect(houndSpec.definition.poise).toBe(22);
    expect(houndSpec.definition.rewardCinders).toBe(14);

    const eliteSpec = getEnemyProfileSpec('fallen-knight');
    expect(eliteSpec.definition.hp).toBe(150);
    expect(eliteSpec.definition.defense).toBe(25);
    expect(eliteSpec.definition.baseDamage).toBe(28);
    expect(eliteSpec.definition.poise).toBe(75);
    expect(eliteSpec.definition.rewardCinders).toBe(60);

    // Deterministic weighted attack selector & no 3x consecutive repeat on Fallen Knight
    const driverA = createEnemyProfileDriver('fallen-knight', 2026);
    const driverB = createEnemyProfileDriver('fallen-knight', 2026);
    const seqA: string[] = [];
    const seqB: string[] = [];

    for (let i = 0; i < 40; i += 1) {
      seqA.push(driverA.selectNextAttack(2.2).id);
      seqB.push(driverB.selectNextAttack(2.2).id);
      expect(driverA.getConsecutiveRepeatCount()).toBeLessThanOrEqual(2);
    }
    expect(seqA).toEqual(seqB);
    expect(seqA).toContain('elite-sweep');
    expect(seqA).toContain('elite-overhead');

    // Soldier & Elite front guard (+-60deg) vs rear bypass, and Hound never guards
    const houndDriver = createEnemyProfileDriver('ash-hound', 1337);
    expect(houndDriver.shouldRaiseGuard('strafe', 2.5, false)).toBe(false);

    for (const enemyId of ['hollow-soldier', 'fallen-knight'] as const) {
      for (const deg of [0, 55, -55]) {
        const rad = (deg * Math.PI) / 180;
        const blocked = computePlayerHitAgainstEnemyGuard({
          enemyId,
          enemyGuarding: true,
          enemyPosition: { x: 0, y: 0, z: 0 },
          enemyFacingYawRad: 0,
          playerPosition: { x: Math.sin(rad) * 1.5, y: 0, z: Math.cos(rad) * 1.5 },
          incomingDamage: 30,
          incomingPoiseDamage: 15,
        });
        expect(blocked.outcome).toBe('blocked');
        expect(blocked.damageApplied).toBe(Math.round(30 * (1 - 0.8)));
      }

      for (const deg of [75, -75, 180]) {
        const rad = (deg * Math.PI) / 180;
        const bypassed = computePlayerHitAgainstEnemyGuard({
          enemyId,
          enemyGuarding: true,
          enemyPosition: { x: 0, y: 0, z: 0 },
          enemyFacingYawRad: 0,
          playerPosition: { x: Math.sin(rad) * 1.5, y: 0, z: Math.cos(rad) * 1.5 },
          incomingDamage: 30,
          incomingPoiseDamage: 15,
        });
        expect(bypassed.outcome).toBe('hit');
        expect(bypassed.damageApplied).toBe(30);
      }
    }
  });

  it('runs 20 Hound pounce anti-tunneling trials against thin 0.3m walls and player capsules with zero tunneling', async () => {
    const runtime = await createHeadlessPhysicsRuntime({ wasmBinary: HAVOK_WASM_BINARY });
    const adapter = createHavokPhysicsAdapter(runtime.scene);

    try {
      const houndDef = getEnemyProfileSpec('ash-hound').definition;
      const wallZ = 4.0;
      const wallHalfThicknessZ = 0.15; // 0.3m thin wall

      adapter.registerChunkColliders('pounce-arena', [
        {
          id: 'arena-floor',
          kind: 'box',
          center: { x: 0, y: -0.5, z: 0 },
          halfExtents: { x: 30, y: 0.5, z: 30 },
          mask: CollisionMask.ENVIRONMENT,
        },
        {
          id: 'thin-wall',
          kind: 'box',
          center: { x: 0, y: 1.5, z: wallZ },
          halfExtents: { x: 10, y: 1.5, z: wallHalfThicknessZ },
          mask: CollisionMask.ENVIRONMENT,
        },
      ]);

      // 10 trials against thin 0.3m wall at varying speeds (14..24 m/s) and angles (-25..+25 deg)
      adapter.createCharacter(
        'test-hound',
        { x: 0, y: 0.05, z: 2.5 },
        houndDef.radiusM,
        houndDef.heightM,
        'enemy',
        CollisionMask.ENVIRONMENT | CollisionMask.PLAYER,
      );

      for (let trial = 0; trial < 10; trial += 1) {
        const startZ = 2.4 + (trial % 4) * 0.25;
        const speedMps = 14 + (trial % 5) * 2.5;
        const angleDeg = -25 + trial * 5.5;
        const yawRad = (angleDeg * Math.PI) / 180;

        adapter.teleportCharacter('test-hound', { x: 0, y: 0.05, z: startZ });
        adapter.stepWorld(FIXED_DT_SEC);

        let curPos = adapter.getCharacterPosition('test-hound')!;
        for (let tick = 0; tick < 10; tick += 1) {
          const res = stepHoundPounceMotion({
            entityId: 'test-hound',
            physics: adapter,
            currentPosition: curPos,
            facingYawRad: yawRad,
            dtSec: FIXED_DT_SEC,
            pounceSpeedMps: speedMps,
            substeps: 6,
          });
          adapter.stepWorld(FIXED_DT_SEC);
          curPos = res.moveResult.position;
          // Zero tunneling past the 0.3m thin wall center/back
          expect(curPos.z).toBeLessThan(wallZ + wallHalfThicknessZ);
        }
      }

      // 10 trials against a player capsule positioned in front of the wall (z = 2.4)
      adapter.removeCharacter('test-hound');
      adapter.createCharacter(
        'test-player',
        { x: 0, y: 0.05, z: 1.5 },
        0.4,
        1.85,
        'player',
        CollisionMask.ENVIRONMENT | CollisionMask.ENEMY,
      );
      adapter.createCharacter(
        'test-hound',
        { x: 0, y: 0.05, z: -0.5 },
        houndDef.radiusM,
        houndDef.heightM,
        'enemy',
        CollisionMask.ENVIRONMENT | CollisionMask.PLAYER,
      );

      const playerTargetPos = { x: 0, y: 0.05, z: 1.5 };
      for (let trial = 0; trial < 10; trial += 1) {
        const startZ = -0.8 + (trial % 3) * 0.3;
        const speedMps = 14 + (trial % 5) * 2.0;
        const xOffset = trial % 3 === 0 ? 0 : trial % 2 === 0 ? 0.12 : -0.12;
        const startPos = { x: xOffset, y: 0.05, z: startZ };

        adapter.teleportCharacter('test-player', playerTargetPos);
        adapter.teleportCharacter('test-hound', startPos);
        adapter.stepWorld(FIXED_DT_SEC);

        let curPos = adapter.getCharacterPosition('test-hound')!;
        let sweptHitPlayer = false;
        for (let tick = 0; tick < 10; tick += 1) {
          const res = stepHoundPounceMotion({
            entityId: 'test-hound',
            physics: adapter,
            currentPosition: curPos,
            facingYawRad: 0,
            dtSec: FIXED_DT_SEC,
            pounceSpeedMps: speedMps,
            substeps: 6,
          });
          if (res.hitPlayer) {
            sweptHitPlayer = true;
          }
          adapter.stepWorld(FIXED_DT_SEC);
          curPos = res.moveResult.position;
          // Hound must not tunnel straight through the player capsule's rear side
          expect(curPos.z).toBeLessThanOrEqual(playerTargetPos.z + 0.15);
        }
        expect(sweptHitPlayer).toBe(true);
      }
    } finally {
      adapter.dispose();
      runtime.dispose();
    }
  });
});
