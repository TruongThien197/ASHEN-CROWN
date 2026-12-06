import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import { createLocomotionPoseEvaluator } from '../../src/assets/generators/animations/hero-locomotion-clips';
import {
  HUMANOID_BONE_INDEX,
  MAX_CAPE_ANGLE_RAD,
} from '../../src/assets/generators/rigs/humanoid-rig';
import { FIXED_DT_SEC } from '../../src/core/clock/simulation-clock';
import type {
  EnvironmentRaycastResult,
  PhysicsMovementPort,
  Vec3,
} from '../../src/core/physics/physics-port';
import { createLockOnController, type LockOnTargetCandidate } from '../../src/game/player/lock-on';
import { createThirdPersonCamera } from '../../src/render/camera/third-person-camera';

function createMockPhysicsPort(
  raycastHandler?: (origin: Vec3, dir: Vec3, maxDistM: number) => EnvironmentRaycastResult,
): PhysicsMovementPort {
  return {
    registerChunkColliders(): void {},
    unregisterChunkColliders(): void {},
    setGateColliderState(): void {},
    createCharacter(): void {},
    teleportCharacter(): void {},
    removeCharacter(): void {},
    getCharacterPosition(): Vec3 | null {
      return { x: 0, y: 0, z: 0 };
    },
    setCharacterCollisionFilter(): void {},
    moveCharacter(req) {
      return {
        position: { x: 0, y: 0, z: 0 },
        velocity: req.desiredVelocity,
        grounded: true,
        collidedWall: false,
      };
    },
    sweptSphereCast(_o, _d, maxDistM) {
      return { hit: false, distanceM: maxDistM };
    },
    stepWorld(): void {},
    getWorldStepCount(): number {
      return 0;
    },
    raycastEnvironment(origin, dir, maxDistM): EnvironmentRaycastResult {
      if (raycastHandler) {
        return raycastHandler(origin, dir, maxDistM);
      }
      return { hit: false, distanceM: maxDistM };
    },
    dispose(): void {},
  };
}

describe('M1-03 Lock-On, Locomotion Clips & Third-Person Camera', () => {
  describe('createLockOnController', () => {
    it('enforces 14m acquire, 18m break, 1.5s LOS occlusion break, dead target break, center priority, and left/right cycling', () => {
      let occludeLos = false;
      const physics = createMockPhysicsPort((_origin, _dir, maxDistM) => {
        if (occludeLos) {
          return {
            hit: true,
            distanceM: Math.min(2.0, maxDistM * 0.4),
            point: { x: 0, y: 1.45, z: 2.0 },
          };
        }
        return { hit: false, distanceM: maxDistM };
      });

      const lockOn = createLockOnController(physics);
      const playerPos: Vec3 = { x: 0, y: 0, z: 0 };
      const camForward: Vec3 = { x: 0, y: 0, z: 1 };
      const camRight: Vec3 = { x: 1, y: 0, z: 0 };

      // Target beyond 14m acquire range cannot be acquired
      const tooFar: LockOnTargetCandidate[] = [
        { id: 'far-target', position: { x: 0, y: 0, z: 14.4 }, alive: true },
      ];
      expect(lockOn.toggleLockOn(playerPos, camForward, tooFar).locked).toBe(false);

      // Center priority: selects target closest to camForward among 3 eligible targets <= 14m
      const candidates: LockOnTargetCandidate[] = [
        { id: 'left-target', position: { x: -4.0, y: 0, z: 8.0 }, alive: true },
        { id: 'center-target', position: { x: 0.2, y: 0, z: 10.0 }, alive: true },
        { id: 'right-target', position: { x: 4.5, y: 0, z: 7.5 }, alive: true },
      ];
      const acquired = lockOn.toggleLockOn(playerPos, camForward, candidates);
      expect(acquired.locked).toBe(true);
      expect(acquired.targetId).toBe('center-target');

      // Cycle left and right
      const cycledLeft = lockOn.cycleTarget('left', playerPos, camRight, candidates);
      expect(cycledLeft.targetId).toBe('left-target');
      const cycledRight = lockOn.cycleTarget('right', playerPos, camRight, candidates);
      expect(cycledRight.targetId).toBe('center-target');
      const cycledRightAgain = lockOn.cycleTarget('right', playerPos, camRight, candidates);
      expect(cycledRightAgain.targetId).toBe('right-target');

      // 18m break distance check
      const within18m: LockOnTargetCandidate[] = [
        { id: 'right-target', position: { x: 0, y: 0, z: 17.5 }, alive: true },
      ];
      expect(lockOn.update(0.1, playerPos, within18m).locked).toBe(true);

      const beyond18m: LockOnTargetCandidate[] = [
        { id: 'right-target', position: { x: 0, y: 0, z: 18.2 }, alive: true },
      ];
      const brokenByDist = lockOn.update(0.1, playerPos, beyond18m);
      expect(brokenByDist.locked).toBe(false);
      expect(brokenByDist.targetId).toBeNull();

      // Re-acquire and verify 1.5s LOS occlusion break grace
      const reacquired = lockOn.toggleLockOn(playerPos, camForward, candidates);
      expect(reacquired.locked).toBe(true);
      occludeLos = true;

      const occ1 = lockOn.update(1.4, playerPos, candidates);
      expect(occ1.locked).toBe(true);
      expect(occ1.losOccludedSec).toBeCloseTo(1.4, 5);

      // Brief LOS restoration resets occlusion timer
      occludeLos = false;
      const restored = lockOn.update(0.1, playerPos, candidates);
      expect(restored.locked).toBe(true);
      expect(restored.losOccludedSec).toBe(0);

      // Occlusion > 1.5s breaks lock
      occludeLos = true;
      expect(lockOn.update(0.8, playerPos, candidates).locked).toBe(true);
      const brokenByLos = lockOn.update(0.8, playerPos, candidates);
      expect(brokenByLos.locked).toBe(false);
      expect(brokenByLos.targetId).toBeNull();

      // Dead target breaks lock immediately
      occludeLos = false;
      expect(lockOn.toggleLockOn(playerPos, camForward, candidates).locked).toBe(true);
      const deadCandidates = candidates.map((c) =>
        c.id === 'center-target' ? { ...c, alive: false } : c,
      );
      const brokenByDeath = lockOn.update(FIXED_DT_SEC, playerPos, deadCandidates);
      expect(brokenByDeath.locked).toBe(false);
    });
  });

  describe('createLocomotionPoseEvaluator', () => {
    it('evaluates run (4.2 m/s) and sprint (6.0 m/s) 10-step clips with <= 0.12m foot slide and <= 25deg cape clamp', () => {
      const evaluator = createLocomotionPoseEvaluator();

      for (const spec of [
        { clipId: 'run', speedMps: 4.2, entityId: 'hero-run-test' },
        { clipId: 'sprint', speedMps: 6.0, entityId: 'hero-sprint-test' },
      ] as const) {
        const clip = evaluator.getClip(spec.clipId);
        expect(clip).toBeDefined();
        expect(clip?.footPlantMarkers).toHaveLength(10);

        let maxFootSlideM = 0;
        let activeMarkerIdx = -1;
        let plantedAnchor: { x: number; z: number } | null = null;
        const durationSec = clip!.durationSec;
        const totalTicks = Math.round(durationSec / FIXED_DT_SEC);

        for (let tick = 0; tick <= totalTicks; tick += 1) {
          const elapsedSec = tick * FIXED_DT_SEC;
          const normalizedTime = Math.min(0.9999, elapsedSec / durationSec);
          const worldZ = elapsedSec * spec.speedMps;

          evaluator.setEntityWorldTransform(spec.entityId, { x: 0, y: 0, z: worldZ }, 0);
          evaluator.stepEntityPose({
            entityId: spec.entityId,
            clipId: spec.clipId,
            normalizedTime,
            blendWeight: 1.0,
            frozenByHitStop: false,
          });

          const pose = evaluator.getEvaluatedPose(spec.entityId);
          for (const capeBone of ['cape_01', 'cape_02', 'cape_03'] as const) {
            const rot = pose.localRotations[HUMANOID_BONE_INDEX[capeBone]]!;
            const angle = 2 * Math.acos(Math.min(1, Math.abs(rot.w)));
            expect(angle).toBeLessThanOrEqual(MAX_CAPE_ANGLE_RAD + 1e-5);
          }

          const markerIdx = clip!.footPlantMarkers.findIndex(
            (m) => normalizedTime >= m.startNormalized && normalizedTime < m.endNormalized,
          );
          const marker = markerIdx >= 0 ? clip!.footPlantMarkers[markerIdx] : undefined;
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
      }
    });
  });

  describe('createThirdPersonCamera', () => {
    it('enforces FOV/distance/shoulder ranges, [-35deg,+50deg] pitch clamp without flips, and 20 obstacle sweeps with >=0.45m hero clearance', () => {
      const engine = new NullEngine();
      const scene = new Scene(engine);

      let simulatedWallDistM: number | null = null;
      const physics = createMockPhysicsPort((_origin, _dir, maxDistM) => {
        if (simulatedWallDistM !== null && simulatedWallDistM < maxDistM) {
          return { hit: true, distanceM: simulatedWallDistM };
        }
        return { hit: false, distanceM: maxDistM };
      });

      try {
        const heroPos: Vec3 = { x: 0, y: 0, z: 2.0 };
        const cam = createThirdPersonCamera(scene, physics, {
          initialHeroPos: heroPos,
          initialYawRad: 0,
          initialPitchDeg: 12,
        });

        const initState = cam.getState();
        expect(initState.fovDeg).toBeGreaterThanOrEqual(55);
        expect(initState.fovDeg).toBeLessThanOrEqual(60);
        expect(initState.distanceM).toBeGreaterThanOrEqual(3.2);
        expect(initState.distanceM).toBeLessThanOrEqual(4.2);

        // Shoulder offset check in [0.25m, 0.40m]
        const shoulderOffsetActual = Math.hypot(
          initState.pivot.x - heroPos.x,
          initState.pivot.z - heroPos.z,
        );
        expect(shoulderOffsetActual).toBeGreaterThanOrEqual(0.25);
        expect(shoulderOffsetActual).toBeLessThanOrEqual(0.4);

        // Pitch clamp [-35deg, +50deg] without flips under extreme look deltas
        for (let i = 0; i < 40; i += 1) {
          cam.update(
            {
              heroPosition: heroPos,
              lookDeltaYawRad: 0,
              lookDeltaPitchRad: 0.4,
            },
            FIXED_DT_SEC,
          );
        }
        const maxPitchState = cam.getState();
        expect(maxPitchState.pitchDeg).toBeLessThanOrEqual(50.001);
        expect(maxPitchState.pitchDeg).toBeGreaterThanOrEqual(49.0);

        for (let i = 0; i < 60; i += 1) {
          cam.update(
            {
              heroPosition: heroPos,
              lookDeltaYawRad: 0,
              lookDeltaPitchRad: -0.4,
            },
            FIXED_DT_SEC,
          );
        }
        const minPitchState = cam.getState();
        expect(minPitchState.pitchDeg).toBeGreaterThanOrEqual(-35.001);
        expect(minPitchState.pitchDeg).toBeLessThanOrEqual(-34.0);

        // Boss arena follow distance stays within [3.2m, 4.2m]
        for (let i = 0; i < 90; i += 1) {
          cam.update(
            {
              heroPosition: heroPos,
              lookDeltaYawRad: 0,
              lookDeltaPitchRad: 0,
              bossArenaActive: true,
            },
            FIXED_DT_SEC,
          );
        }
        const bossState = cam.getState();
        expect(bossState.distanceM).toBeGreaterThanOrEqual(3.2);
        expect(bossState.distanceM).toBeLessThanOrEqual(4.2);

        // 20 obstacle sweeps across varied yaw angles and wall distances
        const heroPivotY = heroPos.y + 1.45;
        for (let i = 0; i < 20; i += 1) {
          const yaw = (i / 20) * Math.PI * 2;
          const pitchDeg = -15 + (i % 5) * 12;
          const wallDist = 0.8 + (i % 6) * 0.4; // 0.8m .. 2.8m
          simulatedWallDistM = wallDist;

          cam.setAngles(yaw, pitchDeg);
          const state = cam.update(
            {
              heroPosition: heroPos,
              lookDeltaYawRad: 0,
              lookDeltaPitchRad: 0,
            },
            FIXED_DT_SEC,
          );

          expect(state.occluded).toBe(true);
          expect(state.distanceM).toBeGreaterThanOrEqual(0.45);
          expect(state.distanceM).toBeLessThanOrEqual(4.2);

          const distFromHeroCenter = Math.hypot(
            state.position.x - heroPos.x,
            state.position.y - heroPivotY,
            state.position.z - heroPos.z,
          );
          expect(distFromHeroCenter).toBeGreaterThanOrEqual(0.45);
          expect(distFromHeroCenter).toBeLessThanOrEqual(wallDist + 0.05);
        }

        cam.dispose();
      } finally {
        scene.dispose();
        engine.dispose();
      }
    });
  });
});
