import { createLocomotionPoseEvaluator } from '../../assets/generators/animations/hero-locomotion-clips';
import {
  HUMANOID_BONE_INDEX,
  type BabylonHumanoidRig,
  type HumanoidBoneName,
  type PoseEvaluator,
} from '../../assets/generators/rigs/humanoid-rig';
import type { Vec3 } from '../../core/physics/physics-port';
import { loadValidatedData, type CombatTuningCatalog } from '../../data';
import type { LocomotionGait } from '../../game/player/locomotion';

export interface LocomotionAnimatorOptions {
  readonly entityId: string;
  readonly rig: BabylonHumanoidRig;
  readonly evaluator?: PoseEvaluator;
  readonly tuning?: CombatTuningCatalog;
  readonly crossBlendMs?: number;
}

export interface LocomotionAnimatorUpdateInput {
  readonly gait: LocomotionGait;
  readonly speedMps: number;
  readonly position: Vec3;
  readonly yawRad: number;
  readonly dtSec: number;
  readonly frozenByHitStop?: boolean;
}

export interface LocomotionAnimatorState {
  readonly activeClip: LocomotionGait;
  readonly normalizedTime: number;
  readonly isBlending: boolean;
  readonly maxFootSlideM: number;
}

export interface LocomotionAnimator {
  readonly evaluator: PoseEvaluator;
  step(input: LocomotionAnimatorUpdateInput): LocomotionAnimatorState;
  resetFootSlideTracker(): void;
  getState(): LocomotionAnimatorState;
}

const DEFAULT_CROSS_BLEND_MS = 140;
const MIN_CROSS_BLEND_MS = 100;
const MAX_CROSS_BLEND_MS = 180;

export function createLocomotionAnimator(options: LocomotionAnimatorOptions): LocomotionAnimator {
  const tuning = options.tuning ?? loadValidatedData().bundle.combatTuning;
  const heroTuning = tuning.hero;
  const evaluator = options.evaluator ?? createLocomotionPoseEvaluator();
  const crossBlendSec =
    Math.max(
      MIN_CROSS_BLEND_MS,
      Math.min(MAX_CROSS_BLEND_MS, options.crossBlendMs ?? DEFAULT_CROSS_BLEND_MS),
    ) / 1000;

  let activeClip: LocomotionGait = 'idle';
  let normalizedTime = 0;
  let blendRemainingSec = 0;
  let maxFootSlideM = 0;
  let activePlantedMarkerIdx = -1;
  let plantedFootAnchorWorld: { x: number; z: number } | null = null;

  const referenceSpeedForGait = (gait: LocomotionGait): number => {
    switch (gait) {
      case 'walk':
        return heroTuning.walkSpeedMps;
      case 'run':
        return heroTuning.runSpeedMps;
      case 'sprint':
        return heroTuning.sprintSpeedMps;
      case 'idle':
        return 1;
    }
  };

  const resetFootSlideTracker = (): void => {
    activePlantedMarkerIdx = -1;
    plantedFootAnchorWorld = null;
  };

  return {
    evaluator,

    step(input: LocomotionAnimatorUpdateInput): LocomotionAnimatorState {
      const safeDt = Number.isFinite(input.dtSec) && input.dtSec > 0 ? input.dtSec : 0;
      const targetClip: LocomotionGait = input.gait;

      if (targetClip !== activeClip) {
        activeClip = targetClip;
        blendRemainingSec = crossBlendSec;
        resetFootSlideTracker();
      }

      const clip = evaluator.getClip(activeClip);
      const clipDurationSec = clip ? Math.max(0.05, clip.durationSec) : 1.0;

      if (!input.frozenByHitStop && safeDt > 0) {
        let playbackScale = 1.0;
        if (activeClip !== 'idle') {
          const refSpeed = Math.max(0.1, referenceSpeedForGait(activeClip));
          playbackScale = Math.max(0.45, Math.min(1.4, input.speedMps / refSpeed));
        }
        normalizedTime = (normalizedTime + (safeDt * playbackScale) / clipDurationSec) % 1;
      }

      let blendWeight = 1.0;
      if (blendRemainingSec > 0 && safeDt > 0) {
        blendWeight = Math.min(1, safeDt / blendRemainingSec);
        blendRemainingSec = Math.max(0, blendRemainingSec - safeDt);
        if (blendRemainingSec <= 1e-6) {
          blendRemainingSec = 0;
        }
      }

      evaluator.setEntityWorldTransform(options.entityId, input.position, input.yawRad);
      evaluator.stepEntityPose({
        entityId: options.entityId,
        clipId: activeClip,
        normalizedTime,
        blendWeight,
        frozenByHitStop: Boolean(input.frozenByHitStop),
      });
      options.rig.applyPose(evaluator.getEvaluatedPose(options.entityId));

      // Track world-space planted-foot drift when fully settled in a locomotion cycle
      if (
        blendRemainingSec === 0 &&
        activeClip !== 'idle' &&
        clip &&
        clip.footPlantMarkers.length > 0
      ) {
        const markerIdx = clip.footPlantMarkers.findIndex(
          (m) => normalizedTime >= m.startNormalized && normalizedTime < m.endNormalized,
        );
        const marker = markerIdx >= 0 ? clip.footPlantMarkers[markerIdx] : undefined;
        if (marker) {
          const boneName: HumanoidBoneName = marker.foot;
          const pose = evaluator.getEvaluatedPose(options.entityId);
          const localFoot = pose.characterBonePositions[HUMANOID_BONE_INDEX[boneName]];
          if (localFoot) {
            const cosY = Math.cos(input.yawRad);
            const sinY = Math.sin(input.yawRad);
            const worldFootX = input.position.x + localFoot.x * cosY + localFoot.z * sinY;
            const worldFootZ = input.position.z - localFoot.x * sinY + localFoot.z * cosY;

            if (markerIdx !== activePlantedMarkerIdx || !plantedFootAnchorWorld) {
              activePlantedMarkerIdx = markerIdx;
              plantedFootAnchorWorld = { x: worldFootX, z: worldFootZ };
            } else {
              const driftM = Math.hypot(
                worldFootX - plantedFootAnchorWorld.x,
                worldFootZ - plantedFootAnchorWorld.z,
              );
              if (driftM > maxFootSlideM) {
                maxFootSlideM = driftM;
              }
            }
          }
        } else {
          resetFootSlideTracker();
        }
      } else if (activeClip === 'idle') {
        resetFootSlideTracker();
      }

      return {
        activeClip,
        normalizedTime,
        isBlending: blendRemainingSec > 0,
        maxFootSlideM,
      };
    },

    resetFootSlideTracker,

    getState(): LocomotionAnimatorState {
      return {
        activeClip,
        normalizedTime,
        isBlending: blendRemainingSec > 0,
        maxFootSlideM,
      };
    },
  };
}
