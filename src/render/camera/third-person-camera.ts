import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { PhysicsMovementPort, Vec3 } from '../../core/physics/physics-port';
import { loadValidatedData, type CombatTuningCatalog } from '../../data';

export interface ThirdPersonCameraOptions {
  readonly name?: string;
  readonly tuning?: CombatTuningCatalog;
  readonly initialHeroPos?: Vec3;
  readonly initialYawRad?: number;
  readonly initialPitchDeg?: number;
  readonly minClearanceFromHeroM?: number;
  readonly wallPaddingM?: number;
  readonly reducedMotion?: boolean;
}

export interface ThirdPersonCameraUpdateInput {
  readonly heroPosition: Vec3;
  readonly lookDeltaYawRad: number;
  readonly lookDeltaPitchRad: number;
  readonly lockOnTargetPos?: Vec3 | null;
  readonly bossArenaActive?: boolean;
}

export interface ThirdPersonCameraState {
  readonly position: Vec3;
  readonly pivot: Vec3;
  readonly yawRad: number;
  readonly pitchDeg: number;
  readonly fovDeg: number;
  readonly distanceM: number;
  readonly occluded: boolean;
  readonly shakeTranslationM: number;
  readonly shakeRotationDeg: number;
  readonly reducedMotion: boolean;
}

export interface ThirdPersonCameraController {
  readonly camera: FreeCamera;
  update(input: ThirdPersonCameraUpdateInput, dtSec: number): ThirdPersonCameraState;
  setAngles(yawRad: number, pitchDeg: number): void;
  setFollowDistanceOverride(distanceM: number | null): void;
  reset(heroPosition: Vec3, yawRad?: number, pitchDeg?: number): ThirdPersonCameraState;
  triggerShake(translationM: number, rotationDeg: number, decayMs?: number): void;
  setReducedMotion(enabled: boolean): void;
  getLastShakeAmplitudeM(): number;
  isReducedMotion(): boolean;
  getForwardXZ(): Vec3;
  getRightXZ(): Vec3;
  getState(): ThirdPersonCameraState;
  dispose(): void;
}

const DEFAULT_MIN_HERO_CLEARANCE_M = 0.45;
const DEFAULT_WALL_PADDING_M = 0.22;
const DEFAULT_INITIAL_PITCH_DEG = 12;

function normalizeAngleRad(rad: number): number {
  let angle = rad;
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

function expSmoothingAlpha(dtSec: number, smoothingMs: number): number {
  if (dtSec <= 0) {
    return 0;
  }
  if (smoothingMs <= 0) {
    return 1;
  }
  const tauSec = smoothingMs / 1000;
  return 1 - Math.exp(-dtSec / tauSec);
}

export function createThirdPersonCamera(
  scene: Scene,
  physics: PhysicsMovementPort,
  options: ThirdPersonCameraOptions = {},
): ThirdPersonCameraController {
  const tuning = options.tuning ?? loadValidatedData().bundle.combatTuning;
  const camTuning = tuning.camera;

  const minPitchRad = (camTuning.minPitchDeg * Math.PI) / 180;
  const maxPitchRad = (camTuning.maxPitchDeg * Math.PI) / 180;
  const minClearanceM = Math.max(
    DEFAULT_MIN_HERO_CLEARANCE_M,
    options.minClearanceFromHeroM ?? DEFAULT_MIN_HERO_CLEARANCE_M,
  );
  const wallPaddingM = options.wallPaddingM ?? DEFAULT_WALL_PADDING_M;

  const clampPitchRad = (rad: number): number => Math.max(minPitchRad, Math.min(maxPitchRad, rad));

  let desiredYawRad = normalizeAngleRad(options.initialYawRad ?? 0);
  let desiredPitchRad = clampPitchRad(
    ((options.initialPitchDeg ?? DEFAULT_INITIAL_PITCH_DEG) * Math.PI) / 180,
  );
  let smoothedYawRad = desiredYawRad;
  let smoothedPitchRad = desiredPitchRad;

  const initialHero = options.initialHeroPos ?? { x: 0, y: 0, z: 0 };
  let smoothedPivotX = initialHero.x + Math.cos(smoothedYawRad) * camTuning.shoulderOffsetM;
  let smoothedPivotY = initialHero.y + camTuning.pivotHeightM;
  let smoothedPivotZ = initialHero.z - Math.sin(smoothedYawRad) * camTuning.shoulderOffsetM;

  let currentDistanceM = camTuning.followDistanceM;
  let followDistanceOverrideM: number | null = null;
  let lastOccluded = false;
  let reducedMotion = Boolean(options.reducedMotion);
  let shakePeakTranslationM = 0;
  let shakePeakRotationDeg = 0;
  let shakeCurrentTranslationM = 0;
  let shakeCurrentRotationDeg = 0;
  let shakeDecayMs = camTuning.shakeDecayMs;
  let shakeElapsedSec = 0;
  let disposed = false;

  const camera = new FreeCamera(
    options.name ?? 'ac-third-person-camera',
    new Vector3(smoothedPivotX, smoothedPivotY, smoothedPivotZ - currentDistanceM),
    scene,
  );
  camera.fov = (camTuning.fovDeg * Math.PI) / 180;
  camera.minZ = 0.12;
  camera.maxZ = 160;
  scene.activeCamera = camera;

  const applyCameraTransform = (
    pivotX: number,
    pivotY: number,
    pivotZ: number,
    yawRad: number,
    pitchRad: number,
    distanceM: number,
    lookTargetOverride?: Vec3 | null,
    shakeTransM = 0,
    shakeRotDeg = 0,
    shakePhaseSec = 0,
  ): Vec3 => {
    const cosP = Math.cos(pitchRad);
    const sinP = Math.sin(pitchRad);
    const sinY = Math.sin(yawRad);
    const cosY = Math.cos(yawRad);

    const fwdX = sinY * cosP;
    const fwdY = -sinP;
    const fwdZ = cosY * cosP;

    const rightX = cosY;
    const rightZ = -sinY;

    const oscA = Math.sin(shakePhaseSec * 53);
    const oscB = Math.cos(shakePhaseSec * 71);
    const shakeLateralM = shakeTransM * oscA * 0.7;
    const shakeVertM = shakeTransM * oscB * 0.7;

    const camX = pivotX - fwdX * distanceM + rightX * shakeLateralM;
    const camY = pivotY - fwdY * distanceM + shakeVertM;
    const camZ = pivotZ - fwdZ * distanceM + rightZ * shakeLateralM;

    camera.position.set(camX, camY, camZ);
    const lookDist = 3.0;
    const rotRad = (shakeRotDeg * Math.PI) / 180;
    const rotOffset = Math.tan(rotRad) * lookDist;
    const targetJitterX = rightX * rotOffset * oscB;
    const targetJitterY = rotOffset * oscA;
    const targetJitterZ = rightZ * rotOffset * oscB;

    if (lookTargetOverride) {
      camera.setTarget(
        new Vector3(
          pivotX * 0.55 + lookTargetOverride.x * 0.45 + targetJitterX,
          pivotY * 0.65 + lookTargetOverride.y * 0.35 + targetJitterY,
          pivotZ * 0.55 + lookTargetOverride.z * 0.45 + targetJitterZ,
        ),
      );
    } else {
      camera.setTarget(
        new Vector3(
          pivotX + fwdX * lookDist + targetJitterX,
          pivotY + fwdY * lookDist + targetJitterY,
          pivotZ + fwdZ * lookDist + targetJitterZ,
        ),
      );
    }
    return { x: camX, y: camY, z: camZ };
  };

  let lastCamPos = applyCameraTransform(
    smoothedPivotX,
    smoothedPivotY,
    smoothedPivotZ,
    smoothedYawRad,
    smoothedPitchRad,
    currentDistanceM,
    null,
  );

  const buildState = (): ThirdPersonCameraState => ({
    position: lastCamPos,
    pivot: { x: smoothedPivotX, y: smoothedPivotY, z: smoothedPivotZ },
    yawRad: smoothedYawRad,
    pitchDeg: (smoothedPitchRad * 180) / Math.PI,
    fovDeg: camTuning.fovDeg,
    distanceM: currentDistanceM,
    occluded: lastOccluded,
    shakeTranslationM: shakeCurrentTranslationM,
    shakeRotationDeg: shakeCurrentRotationDeg,
    reducedMotion,
  });

  return {
    camera,

    update(input: ThirdPersonCameraUpdateInput, dtSec: number): ThirdPersonCameraState {
      if (disposed) {
        return buildState();
      }
      const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? dtSec : 0;

      if (input.lockOnTargetPos) {
        const dx = input.lockOnTargetPos.x - input.heroPosition.x;
        const dz = input.lockOnTargetPos.z - input.heroPosition.z;
        const horizDist = Math.hypot(dx, dz);
        if (horizDist > 0.15) {
          desiredYawRad = Math.atan2(dx, dz);
          const dy = input.lockOnTargetPos.y - (input.heroPosition.y + camTuning.pivotHeightM);
          const targetElevAngle = Math.atan2(dy, horizDist);
          // Slight downward over-shoulder framing plus target elevation tracking
          const idealLockPitch = (11 * Math.PI) / 180 - targetElevAngle * 0.5;
          desiredPitchRad = clampPitchRad(idealLockPitch);
        }
      } else {
        if (Number.isFinite(input.lookDeltaYawRad)) {
          desiredYawRad = normalizeAngleRad(desiredYawRad + input.lookDeltaYawRad);
        }
        if (Number.isFinite(input.lookDeltaPitchRad)) {
          desiredPitchRad = clampPitchRad(desiredPitchRad + input.lookDeltaPitchRad);
        }
      }

      const rotAlpha = expSmoothingAlpha(safeDt, camTuning.rotationSmoothingMs);
      const yawDelta = normalizeAngleRad(desiredYawRad - smoothedYawRad);
      smoothedYawRad = normalizeAngleRad(smoothedYawRad + yawDelta * rotAlpha);
      smoothedPitchRad = clampPitchRad(
        smoothedPitchRad + (desiredPitchRad - smoothedPitchRad) * rotAlpha,
      );

      // Desired shoulder-offset pivot around hero
      const rightX = Math.cos(smoothedYawRad);
      const rightZ = -Math.sin(smoothedYawRad);
      const targetPivotX = input.heroPosition.x + rightX * camTuning.shoulderOffsetM;
      const targetPivotY = input.heroPosition.y + camTuning.pivotHeightM;
      const targetPivotZ = input.heroPosition.z + rightZ * camTuning.shoulderOffsetM;

      const followAlpha = expSmoothingAlpha(safeDt, camTuning.followSmoothingMs);
      smoothedPivotX += (targetPivotX - smoothedPivotX) * followAlpha;
      smoothedPivotY += (targetPivotY - smoothedPivotY) * followAlpha;
      smoothedPivotZ += (targetPivotZ - smoothedPivotZ) * followAlpha;

      const baseDistanceM =
        followDistanceOverrideM !== null
          ? followDistanceOverrideM
          : input.bossArenaActive
            ? camTuning.bossFollowDistanceM
            : camTuning.followDistanceM;

      // Desired unobstructed camera point behind smoothed pivot
      const cosP = Math.cos(smoothedPitchRad);
      const sinP = Math.sin(smoothedPitchRad);
      const sinY = Math.sin(smoothedYawRad);
      const cosY = Math.cos(smoothedYawRad);
      const fwdX = sinY * cosP;
      const fwdY = -sinP;
      const fwdZ = cosY * cosP;

      const heroCenterX = input.heroPosition.x;
      const heroCenterY = input.heroPosition.y + camTuning.pivotHeightM;
      const heroCenterZ = input.heroPosition.z;

      const desiredCamX = smoothedPivotX - fwdX * baseDistanceM;
      const desiredCamY = smoothedPivotY - fwdY * baseDistanceM;
      const desiredCamZ = smoothedPivotZ - fwdZ * baseDistanceM;

      // Cast from hero head/pivot center toward desired camera position against ENVIRONMENT only
      const rayDx = desiredCamX - heroCenterX;
      const rayDy = desiredCamY - heroCenterY;
      const rayDz = desiredCamZ - heroCenterZ;
      const rayDist = Math.hypot(rayDx, rayDy, rayDz);

      let targetDistanceM = baseDistanceM;
      let maxSafeDistanceM = baseDistanceM;
      lastOccluded = false;

      if (rayDist > 1e-4) {
        const hit = physics.raycastEnvironment(
          { x: heroCenterX, y: heroCenterY, z: heroCenterZ },
          { x: rayDx / rayDist, y: rayDy / rayDist, z: rayDz / rayDist },
          rayDist,
        );
        if (hit.hit) {
          lastOccluded = true;
          const distRatio = baseDistanceM / rayDist;
          const safeDist = Math.max(minClearanceM, (hit.distanceM - wallPaddingM) * distRatio);
          targetDistanceM = Math.min(baseDistanceM, safeDist);
          maxSafeDistanceM = Math.min(
            baseDistanceM,
            Math.max(minClearanceM, (hit.distanceM - 0.08) * distRatio),
          );
        }
      }

      if (targetDistanceM < currentDistanceM) {
        const inwardAlpha = expSmoothingAlpha(safeDt, camTuning.occlusionInwardMs);
        currentDistanceM += (targetDistanceM - currentDistanceM) * inwardAlpha;
        // Never allow camera behind a detected wall surface
        if (currentDistanceM > maxSafeDistanceM) {
          currentDistanceM = maxSafeDistanceM;
        }
      } else {
        const outwardAlpha = expSmoothingAlpha(safeDt, camTuning.occlusionOutwardMs);
        currentDistanceM += (targetDistanceM - currentDistanceM) * outwardAlpha;
      }
      currentDistanceM = Math.max(minClearanceM, Math.min(baseDistanceM, currentDistanceM));

      if (reducedMotion || shakePeakTranslationM <= 0) {
        shakeCurrentTranslationM = 0;
        shakeCurrentRotationDeg = 0;
      } else {
        shakeElapsedSec += safeDt;
        const tauSec = Math.max(0.01, shakeDecayMs / 1000);
        const decay = Math.exp(-shakeElapsedSec / tauSec);
        shakeCurrentTranslationM = shakePeakTranslationM * decay;
        shakeCurrentRotationDeg = shakePeakRotationDeg * decay;
        if (shakeCurrentTranslationM < 1e-4 && shakeCurrentRotationDeg < 1e-3) {
          shakePeakTranslationM = 0;
          shakePeakRotationDeg = 0;
          shakeCurrentTranslationM = 0;
          shakeCurrentRotationDeg = 0;
        }
      }

      lastCamPos = applyCameraTransform(
        smoothedPivotX,
        smoothedPivotY,
        smoothedPivotZ,
        smoothedYawRad,
        smoothedPitchRad,
        currentDistanceM,
        input.lockOnTargetPos ?? null,
        shakeCurrentTranslationM,
        shakeCurrentRotationDeg,
        shakeElapsedSec,
      );

      return buildState();
    },

    triggerShake(translationM: number, rotationDeg: number, decayMs?: number): void {
      if (reducedMotion) {
        shakePeakTranslationM = 0;
        shakePeakRotationDeg = 0;
        shakeCurrentTranslationM = 0;
        shakeCurrentRotationDeg = 0;
        return;
      }
      const clampedTrans = Math.max(
        0,
        Math.min(camTuning.shakeMaxTranslationM, Number.isFinite(translationM) ? translationM : 0),
      );
      const clampedRot = Math.max(
        0,
        Math.min(camTuning.shakeMaxRotationDeg, Number.isFinite(rotationDeg) ? rotationDeg : 0),
      );
      const safeDecay =
        decayMs !== undefined && Number.isFinite(decayMs) && decayMs > 0
          ? decayMs
          : camTuning.shakeDecayMs;

      shakePeakTranslationM = Math.max(shakeCurrentTranslationM, clampedTrans);
      shakePeakRotationDeg = Math.max(shakeCurrentRotationDeg, clampedRot);
      shakeCurrentTranslationM = shakePeakTranslationM;
      shakeCurrentRotationDeg = shakePeakRotationDeg;
      shakeDecayMs = safeDecay;
      shakeElapsedSec = 0;
    },

    setReducedMotion(enabled: boolean): void {
      reducedMotion = Boolean(enabled);
      if (reducedMotion) {
        shakePeakTranslationM = 0;
        shakePeakRotationDeg = 0;
        shakeCurrentTranslationM = 0;
        shakeCurrentRotationDeg = 0;
      }
    },

    getLastShakeAmplitudeM(): number {
      return reducedMotion ? 0 : shakeCurrentTranslationM;
    },

    isReducedMotion(): boolean {
      return reducedMotion;
    },

    setAngles(yawRad: number, pitchDeg: number): void {
      if (Number.isFinite(yawRad)) {
        desiredYawRad = normalizeAngleRad(yawRad);
        smoothedYawRad = desiredYawRad;
      }
      if (Number.isFinite(pitchDeg)) {
        desiredPitchRad = clampPitchRad((pitchDeg * Math.PI) / 180);
        smoothedPitchRad = desiredPitchRad;
      }
    },

    setFollowDistanceOverride(distanceM: number | null): void {
      if (distanceM === null) {
        followDistanceOverrideM = null;
        return;
      }
      if (Number.isFinite(distanceM)) {
        followDistanceOverrideM = Math.max(minClearanceM, distanceM);
      }
    },

    reset(heroPosition: Vec3, yawRad?: number, pitchDeg?: number): ThirdPersonCameraState {
      if (yawRad !== undefined && Number.isFinite(yawRad)) {
        desiredYawRad = normalizeAngleRad(yawRad);
        smoothedYawRad = desiredYawRad;
      }
      if (pitchDeg !== undefined && Number.isFinite(pitchDeg)) {
        desiredPitchRad = clampPitchRad((pitchDeg * Math.PI) / 180);
        smoothedPitchRad = desiredPitchRad;
      }
      smoothedPivotX = heroPosition.x + Math.cos(smoothedYawRad) * camTuning.shoulderOffsetM;
      smoothedPivotY = heroPosition.y + camTuning.pivotHeightM;
      smoothedPivotZ = heroPosition.z - Math.sin(smoothedYawRad) * camTuning.shoulderOffsetM;
      currentDistanceM = followDistanceOverrideM ?? camTuning.followDistanceM;
      lastOccluded = false;
      lastCamPos = applyCameraTransform(
        smoothedPivotX,
        smoothedPivotY,
        smoothedPivotZ,
        smoothedYawRad,
        smoothedPitchRad,
        currentDistanceM,
        null,
      );
      return buildState();
    },

    getForwardXZ(): Vec3 {
      return {
        x: Math.sin(smoothedYawRad),
        y: 0,
        z: Math.cos(smoothedYawRad),
      };
    },

    getRightXZ(): Vec3 {
      return {
        x: Math.cos(smoothedYawRad),
        y: 0,
        z: -Math.sin(smoothedYawRad),
      };
    },

    getState(): ThirdPersonCameraState {
      return buildState();
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      camera.dispose();
    },
  };
}
