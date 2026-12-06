import { createHeroFullPoseEvaluator } from '../../assets/generators/animations/hero-combat-clips';
import {
  HUMANOID_RIG_DEF,
  type BabylonHumanoidRig,
  type PoseEvaluator,
} from '../../assets/generators/rigs/humanoid-rig';
import type { WeaponSweepQuery, WeaponSweepSamplerPort } from '../../core/animation/pose-port';
import { FIXED_DT_SEC } from '../../core/clock/simulation-clock';
import type { Vec3 } from '../../core/physics/physics-port';
import { loadValidatedData, type CombatTuningCatalog } from '../../data';
import type { CombatActorSnapshot } from '../../game/combat/combat-port';
import type { LocomotionGait } from '../../game/player/locomotion';

export interface CombatAnimatorOptions {
  readonly entityId: string;
  readonly rig?: BabylonHumanoidRig;
  readonly evaluator?: PoseEvaluator;
  readonly tuning?: CombatTuningCatalog;
  readonly locomotionCrossBlendMs?: number;
  readonly combatCrossBlendMs?: number;
  readonly defaultWeaponId?: string;
  readonly defaultSweepRadiusM?: number;
}

export interface CombatAnimatorStepInput {
  readonly snapshot: CombatActorSnapshot;
  readonly gait?: LocomotionGait;
  readonly speedMps?: number;
  readonly position: Vec3;
  readonly yawRad?: number;
  readonly dtSec?: number;
  readonly frozenByHitStop?: boolean;
}

export interface CombatAnimatorState {
  readonly activeClip: string;
  readonly normalizedTime: number;
  readonly isBlending: boolean;
  readonly frozenByHitStop: boolean;
  readonly attackInstanceId: string | null;
}

export interface CombatAnimator extends WeaponSweepSamplerPort {
  readonly evaluator: PoseEvaluator;
  step(input: CombatAnimatorStepInput): CombatAnimatorState;
  sampleActiveWeaponSweep(
    entityId: string,
    attackInstanceId: string,
    prevSnapshot: CombatActorSnapshot | null,
    currSnapshot: CombatActorSnapshot,
    worldPos: Vec3,
    yawRad: number,
    weaponId?: string,
    radiusM?: number,
  ): WeaponSweepQuery | null;
  getState(): CombatAnimatorState;
}

const DEFAULT_LOCOMOTION_BLEND_MS = 140;
const MIN_LOCOMOTION_BLEND_MS = 100;
const MAX_LOCOMOTION_BLEND_MS = 180;

const DEFAULT_COMBAT_BLEND_MS = 80;
const MIN_COMBAT_BLEND_MS = 60;
const MAX_COMBAT_BLEND_MS = 100;

const DEFAULT_WEAPON_ID = 'sword-ashen';
const DEFAULT_SWEEP_RADIUS_M = HUMANOID_RIG_DEF.sockets.weaponRight.defaultRadiusM;

const ATTACK_ID_TO_CLIP: Readonly<Record<string, string>> = {
  'player-light-1': 'hero-light-1',
  'player-light-2': 'hero-light-2',
  'player-light-3': 'hero-light-3',
  'player-heavy': 'hero-heavy',
  'player-riposte': 'hero-riposte',
  'player-ashen-strike': 'hero-ashen-strike',
  'player-ember-shield': 'hero-ember-shield',
};

function isCombatActionClip(clipId: string): boolean {
  return (
    clipId.startsWith('hero-light') ||
    clipId === 'hero-heavy' ||
    clipId === 'hero-riposte' ||
    clipId === 'hero-ashen-strike' ||
    clipId === 'hero-ember-shield' ||
    clipId === 'hero-dodge' ||
    clipId === 'hero-parry' ||
    clipId === 'hero-stagger' ||
    clipId === 'hero-heal' ||
    clipId === 'hero-death'
  );
}

function resolveGaitFromSnapshot(
  snapshot: CombatActorSnapshot,
  gait?: LocomotionGait,
): LocomotionGait {
  if (gait) {
    return gait;
  }
  if (snapshot.state === 'sprint') return 'sprint';
  if (snapshot.state === 'move') return 'run';
  return 'idle';
}

function computeAttackClipTime(
  evaluator: PoseEvaluator,
  clipId: string,
  snapshot: CombatActorSnapshot,
): number {
  const clip = evaluator.getClip(clipId);
  const startMarker = clip?.markers.find((m) => m.id === 'activeStart');
  const endMarker = clip?.markers.find((m) => m.id === 'activeEnd');
  const activeStart = startMarker?.normalizedTime ?? 0.32;
  const activeEnd = endMarker?.normalizedTime ?? 0.55;

  const phaseFrac =
    snapshot.stateTotalTicks > 0
      ? Math.max(0, Math.min(1, snapshot.stateTick / snapshot.stateTotalTicks))
      : Math.max(0, Math.min(1, snapshot.normalizedActionTime));

  if (snapshot.state === 'attack_startup') {
    return phaseFrac * activeStart;
  }
  if (snapshot.state === 'attack_active') {
    return activeStart + phaseFrac * (activeEnd - activeStart);
  }
  return activeEnd + phaseFrac * (1 - activeEnd);
}

function resolveTargetClipAndTime(
  evaluator: PoseEvaluator,
  snapshot: CombatActorSnapshot,
  gait: LocomotionGait | undefined,
  prevClip: string,
  prevLoopTime: number,
  prevDeathTime: number,
  speedMps: number,
  dtSec: number,
  frozen: boolean,
  referenceSpeedForGait: (g: LocomotionGait) => number,
): {
  readonly clipId: string;
  readonly normalizedTime: number;
  readonly nextLoopTime: number;
  readonly nextDeathTime: number;
} {
  if (snapshot.state === 'dead') {
    const clip = evaluator.getClip('hero-death');
    const duration = clip ? Math.max(0.1, clip.durationSec) : 1.4;
    const nextDeath = frozen ? prevDeathTime : Math.min(1, prevDeathTime + dtSec / duration);
    return {
      clipId: 'hero-death',
      normalizedTime: nextDeath,
      nextLoopTime: 0,
      nextDeathTime: nextDeath,
    };
  }

  if (
    snapshot.state === 'attack_startup' ||
    snapshot.state === 'attack_active' ||
    snapshot.state === 'attack_recovery'
  ) {
    const clipId =
      (snapshot.activeAttackId && ATTACK_ID_TO_CLIP[snapshot.activeAttackId]) ?? 'hero-light-1';
    const time = computeAttackClipTime(evaluator, clipId, snapshot);
    return {
      clipId,
      normalizedTime: time,
      nextLoopTime: 0,
      nextDeathTime: 0,
    };
  }

  if (snapshot.state === 'dodge') {
    return {
      clipId: 'hero-dodge',
      normalizedTime: Math.max(0, Math.min(1, snapshot.normalizedActionTime)),
      nextLoopTime: 0,
      nextDeathTime: 0,
    };
  }

  if (snapshot.state === 'parry') {
    return {
      clipId: 'hero-parry',
      normalizedTime: Math.max(0, Math.min(1, snapshot.normalizedActionTime)),
      nextLoopTime: 0,
      nextDeathTime: 0,
    };
  }

  if (snapshot.state === 'stagger') {
    return {
      clipId: 'hero-stagger',
      normalizedTime: Math.max(0, Math.min(1, snapshot.normalizedActionTime)),
      nextLoopTime: 0,
      nextDeathTime: 0,
    };
  }

  if (snapshot.state === 'interact' && snapshot.stateTotalTicks > 1) {
    return {
      clipId: 'hero-heal',
      normalizedTime: Math.max(0, Math.min(1, snapshot.normalizedActionTime)),
      nextLoopTime: 0,
      nextDeathTime: 0,
    };
  }

  const clipId =
    snapshot.state === 'guard' ? 'hero-guard' : resolveGaitFromSnapshot(snapshot, gait);
  const clip = evaluator.getClip(clipId);
  const duration = clip ? Math.max(0.05, clip.durationSec) : 1.0;

  let nextLoop = clipId === prevClip ? prevLoopTime : 0;
  if (!frozen && dtSec > 0) {
    let scale = 1.0;
    if (clipId === 'walk' || clipId === 'run' || clipId === 'sprint') {
      const refSpeed = Math.max(0.1, referenceSpeedForGait(clipId));
      scale = Math.max(0.45, Math.min(1.4, speedMps / refSpeed));
    }
    nextLoop = (nextLoop + (dtSec * scale) / duration) % 1;
  }

  return {
    clipId,
    normalizedTime: nextLoop,
    nextLoopTime: nextLoop,
    nextDeathTime: 0,
  };
}

export function createCombatAnimator(options: CombatAnimatorOptions): CombatAnimator {
  const tuning = options.tuning ?? loadValidatedData().bundle.combatTuning;
  const heroTuning = tuning.hero;
  const evaluator = options.evaluator ?? createHeroFullPoseEvaluator();
  const sweepScratchEvaluator = createHeroFullPoseEvaluator();

  const locomotionBlendSec =
    Math.max(
      MIN_LOCOMOTION_BLEND_MS,
      Math.min(
        MAX_LOCOMOTION_BLEND_MS,
        options.locomotionCrossBlendMs ?? DEFAULT_LOCOMOTION_BLEND_MS,
      ),
    ) / 1000;

  const combatBlendSec =
    Math.max(
      MIN_COMBAT_BLEND_MS,
      Math.min(MAX_COMBAT_BLEND_MS, options.combatCrossBlendMs ?? DEFAULT_COMBAT_BLEND_MS),
    ) / 1000;

  const defaultWeaponId = options.defaultWeaponId ?? DEFAULT_WEAPON_ID;
  const defaultSweepRadiusM = options.defaultSweepRadiusM ?? DEFAULT_SWEEP_RADIUS_M;

  let activeClip = 'idle';
  let normalizedTime = 0;
  let loopTime = 0;
  let deathTime = 0;
  let blendRemainingSec = 0;
  let activeAttackInstanceId: string | null = null;
  let lastFrozenByHitStop = false;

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

  return {
    evaluator,

    step(input: CombatAnimatorStepInput): CombatAnimatorState {
      const safeDt =
        input.dtSec !== undefined && Number.isFinite(input.dtSec) && input.dtSec >= 0
          ? input.dtSec
          : FIXED_DT_SEC;
      const frozen = Boolean(input.frozenByHitStop || input.snapshot.hitStopTicksRemaining > 0);
      const yawRad = input.yawRad ?? input.snapshot.facingYawRad;
      const speedMps =
        input.speedMps ??
        referenceSpeedForGait(resolveGaitFromSnapshot(input.snapshot, input.gait));

      const resolved = resolveTargetClipAndTime(
        evaluator,
        input.snapshot,
        input.gait,
        activeClip,
        loopTime,
        deathTime,
        speedMps,
        safeDt,
        frozen,
        referenceSpeedForGait,
      );

      const sameAttackInstance =
        input.snapshot.attackInstanceId !== null &&
        input.snapshot.attackInstanceId === activeAttackInstanceId;

      if (
        resolved.clipId !== activeClip ||
        (input.snapshot.attackInstanceId !== null && !sameAttackInstance)
      ) {
        activeClip = resolved.clipId;
        blendRemainingSec = isCombatActionClip(resolved.clipId)
          ? combatBlendSec
          : locomotionBlendSec;
      }

      activeAttackInstanceId = input.snapshot.attackInstanceId;
      normalizedTime = resolved.normalizedTime;
      loopTime = resolved.nextLoopTime;
      deathTime = resolved.nextDeathTime;
      lastFrozenByHitStop = frozen;

      let blendWeight = 1.0;
      if (blendRemainingSec > 0 && !frozen && safeDt > 0) {
        blendWeight = Math.min(1, safeDt / blendRemainingSec);
        blendRemainingSec = Math.max(0, blendRemainingSec - safeDt);
        if (blendRemainingSec <= 1e-6) {
          blendRemainingSec = 0;
        }
      }

      evaluator.setEntityWorldTransform(options.entityId, input.position, yawRad);
      evaluator.stepEntityPose({
        entityId: options.entityId,
        clipId: activeClip,
        normalizedTime,
        blendWeight,
        frozenByHitStop: frozen,
      });

      if (options.rig) {
        options.rig.applyPose(evaluator.getEvaluatedPose(options.entityId));
      }

      return {
        activeClip,
        normalizedTime,
        isBlending: blendRemainingSec > 0,
        frozenByHitStop: frozen,
        attackInstanceId: activeAttackInstanceId,
      };
    },

    sampleTickSweep(
      attackInstanceId: string,
      attackerId: string,
      weaponId: string,
      radiusM: number,
    ): WeaponSweepQuery {
      return evaluator.sampleTickSweep(attackInstanceId, attackerId, weaponId, radiusM);
    },

    sampleActiveWeaponSweep(
      entityId: string,
      attackInstanceId: string,
      prevSnapshot: CombatActorSnapshot | null,
      currSnapshot: CombatActorSnapshot,
      worldPos: Vec3,
      yawRad: number,
      weaponId = defaultWeaponId,
      radiusM = defaultSweepRadiusM,
    ): WeaponSweepQuery | null {
      if (currSnapshot.state !== 'attack_active') {
        return null;
      }
      if (
        currSnapshot.attackInstanceId !== null &&
        currSnapshot.attackInstanceId !== attackInstanceId
      ) {
        return null;
      }

      const currClipId =
        (currSnapshot.activeAttackId && ATTACK_ID_TO_CLIP[currSnapshot.activeAttackId]) ??
        'hero-light-1';
      const currTime = computeAttackClipTime(sweepScratchEvaluator, currClipId, currSnapshot);

      const hasMatchingPrevAttack =
        prevSnapshot !== null &&
        prevSnapshot.attackInstanceId === attackInstanceId &&
        (prevSnapshot.state === 'attack_startup' ||
          prevSnapshot.state === 'attack_active' ||
          prevSnapshot.state === 'attack_recovery');

      const prevClipId =
        hasMatchingPrevAttack && prevSnapshot.activeAttackId
          ? (ATTACK_ID_TO_CLIP[prevSnapshot.activeAttackId] ?? currClipId)
          : currClipId;
      const prevTime = hasMatchingPrevAttack
        ? computeAttackClipTime(sweepScratchEvaluator, prevClipId, prevSnapshot)
        : currTime;

      sweepScratchEvaluator.setEntityWorldTransform(entityId, worldPos, yawRad);
      sweepScratchEvaluator.stepEntityPose({
        entityId,
        clipId: prevClipId,
        normalizedTime: prevTime,
        blendWeight: 1.0,
        frozenByHitStop: false,
      });
      sweepScratchEvaluator.stepEntityPose({
        entityId,
        clipId: currClipId,
        normalizedTime: currTime,
        blendWeight: 1.0,
        frozenByHitStop: currSnapshot.hitStopTicksRemaining > 0,
      });

      return sweepScratchEvaluator.sampleTickSweep(attackInstanceId, entityId, weaponId, radiusM);
    },

    getState(): CombatAnimatorState {
      return {
        activeClip,
        normalizedTime,
        isBlending: blendRemainingSec > 0,
        frozenByHitStop: lastFrozenByHitStop,
        attackInstanceId: activeAttackInstanceId,
      };
    },
  };
}
