import { FIXED_DT_SEC, msToTicks } from '../../core/clock/simulation-clock';
import type { Vec3 } from '../../core/physics/physics-port';
import { loadValidatedData, type AttackDefinition, type CombatTuningCatalog } from '../../data';

export type IncomingHitOutcome =
  'evaded' | 'perfect-parry' | 'normal-parry' | 'blocked' | 'guard-break' | 'hit';

export interface DodgeWindowTicks {
  readonly startupTicks: number;
  readonly activeIframeTicks: number;
  readonly recoveryTicks: number;
  readonly iframeStartTick: number;
  readonly iframeEndTick: number;
  readonly totalTicks: number;
}

export interface ParryWindowTicks {
  readonly startupTicks: number;
  readonly activeTicks: number;
  readonly recoveryTicks: number;
  readonly activeStartTick: number;
  readonly activeEndTick: number;
  readonly perfectStartTick: number;
  readonly perfectEndTick: number;
  readonly normalCounterWindowTicks: number;
  readonly perfectCounterWindowTicks: number;
  readonly totalTicks: number;
}

export interface ResolveIncomingHitParams {
  readonly attack: Pick<AttackDefinition, 'parryable' | 'blockable' | 'unblockable'>;
  readonly incomingDamage: number;
  readonly incomingPoiseDamage: number;
  readonly defenderState:
    | 'idle'
    | 'move'
    | 'sprint'
    | 'guard'
    | 'attack_startup'
    | 'attack_active'
    | 'attack_recovery'
    | 'dodge'
    | 'parry'
    | 'stagger'
    | 'dead'
    | 'interact';
  readonly defenderStateTick: number;
  readonly defenderGuarding: boolean;
  readonly defenderStamina: number;
  readonly defenderPosition: Vec3;
  readonly defenderFacingYawRad: number;
  readonly attackerPosition: Vec3;
  readonly guardStaminaCostReductionPct?: number;
  readonly parryResonanceBonus?: number;
  readonly emberShieldAbsorbRemaining?: number;
  readonly tuning?: CombatTuningCatalog;
}

export interface ResolveIncomingHitResult {
  readonly outcome: IncomingHitOutcome;
  readonly damageApplied: number;
  readonly poiseDamageApplied: number;
  readonly staminaDrained: number;
  readonly resonanceGained: number;
  readonly counterWindowTicks: number;
  readonly hitStopMs: number;
  readonly guardBroken: boolean;
  readonly staggerTriggered: boolean;
  readonly staggerDurationMs: number;
  readonly emberShieldAbsorbConsumed: number;
}

let cachedDefaultTuning: CombatTuningCatalog | null = null;

function resolveTuning(explicit?: CombatTuningCatalog): CombatTuningCatalog {
  if (explicit) {
    return explicit;
  }
  if (!cachedDefaultTuning) {
    cachedDefaultTuning = loadValidatedData().bundle.combatTuning;
  }
  return cachedDefaultTuning;
}

export function getDodgeWindowTicks(tuning?: CombatTuningCatalog): DodgeWindowTicks {
  const combat = resolveTuning(tuning).combat;
  const startupTicks = Math.max(1, msToTicks(combat.dodge.startupMs));
  const activeIframeTicks = Math.max(1, msToTicks(combat.dodge.activeIframeMs));
  const recoveryTicks = Math.max(1, msToTicks(combat.dodge.recoveryMs));
  const iframeStartTick = startupTicks + 1;
  const iframeEndTick = startupTicks + activeIframeTicks;
  return {
    startupTicks,
    activeIframeTicks,
    recoveryTicks,
    iframeStartTick,
    iframeEndTick,
    totalTicks: startupTicks + activeIframeTicks + recoveryTicks,
  };
}

export function getParryWindowTicks(tuning?: CombatTuningCatalog): ParryWindowTicks {
  const combat = resolveTuning(tuning).combat;
  const startupTicks = Math.max(1, msToTicks(combat.parry.startupMs));
  const activeTicks = Math.max(1, msToTicks(combat.parry.activeMs));
  const recoveryTicks = Math.max(1, msToTicks(combat.parry.recoveryMs));
  const activeStartTick = startupTicks + 1;
  const activeEndTick = startupTicks + activeTicks;

  const perfectOffsetStart = Math.max(1, msToTicks(combat.parry.perfectWindowStartMs));
  const perfectDurationTicks = Math.max(
    1,
    msToTicks(combat.parry.perfectWindowEndMs - combat.parry.perfectWindowStartMs),
  );
  const perfectStartTick = Math.min(activeEndTick, startupTicks + perfectOffsetStart);
  const perfectEndTick = Math.min(activeEndTick, perfectStartTick + perfectDurationTicks - 1);

  return {
    startupTicks,
    activeTicks,
    recoveryTicks,
    activeStartTick,
    activeEndTick,
    perfectStartTick,
    perfectEndTick,
    normalCounterWindowTicks: msToTicks(combat.parry.normalCounterWindowMs),
    perfectCounterWindowTicks: msToTicks(combat.parry.perfectCounterWindowMs),
    totalTicks: startupTicks + activeTicks + recoveryTicks,
  };
}

export function isWithinGuardArc(
  defenderPosition: Vec3,
  defenderFacingYawRad: number,
  attackerPosition: Vec3,
  arcHalfAngleDeg: number,
): boolean {
  const dx = attackerPosition.x - defenderPosition.x;
  const dz = attackerPosition.z - defenderPosition.z;
  const dist = Math.hypot(dx, dz);
  if (dist <= 1e-6) {
    return true;
  }
  const toAttackerX = dx / dist;
  const toAttackerZ = dz / dist;
  // Babylon left-handed XZ forward vector: (sin(yaw), 0, cos(yaw))
  const forwardX = Math.sin(defenderFacingYawRad);
  const forwardZ = Math.cos(defenderFacingYawRad);
  const dot = forwardX * toAttackerX + forwardZ * toAttackerZ;
  const minDot = Math.cos((arcHalfAngleDeg * Math.PI) / 180) - 1e-6;
  return dot >= minDot;
}

function applyEmberShieldAbsorb(
  rawDamage: number,
  absorbRemaining: number,
): { readonly damageApplied: number; readonly absorbConsumed: number } {
  const safeRaw = Math.max(0, rawDamage);
  const safeAbsorb = Math.max(0, absorbRemaining);
  if (safeAbsorb <= 0 || safeRaw <= 0) {
    return { damageApplied: safeRaw, absorbConsumed: 0 };
  }
  const consumed = Math.min(safeAbsorb, safeRaw);
  return {
    damageApplied: safeRaw - consumed,
    absorbConsumed: consumed,
  };
}

export function resolveIncomingHit(params: ResolveIncomingHitParams): ResolveIncomingHitResult {
  const tuning = resolveTuning(params.tuning);
  const combat = tuning.combat;

  const preBlockDamage = Math.max(0, Math.round(params.incomingDamage));
  const preBlockPoise = Math.max(0, Math.round(params.incomingPoiseDamage));
  const absorbRemaining = Math.max(0, params.emberShieldAbsorbRemaining ?? 0);

  // 1. Dodge I-Frames (strictly inside [startupTicks + 1 .. startupTicks + activeIframeTicks])
  if (params.defenderState === 'dodge') {
    const dodgeWin = getDodgeWindowTicks(tuning);
    if (
      params.defenderStateTick >= dodgeWin.iframeStartTick &&
      params.defenderStateTick <= dodgeWin.iframeEndTick
    ) {
      return {
        outcome: 'evaded',
        damageApplied: 0,
        poiseDamageApplied: 0,
        staminaDrained: 0,
        resonanceGained: 0,
        counterWindowTicks: 0,
        hitStopMs: 0,
        guardBroken: false,
        staggerTriggered: false,
        staggerDurationMs: 0,
        emberShieldAbsorbConsumed: 0,
      };
    }
  }

  // 2. Parry (only parryable & non-unblockable attacks, strictly inside active parry ticks)
  if (params.defenderState === 'parry') {
    const parryWin = getParryWindowTicks(tuning);
    const inActiveParry =
      params.defenderStateTick >= parryWin.activeStartTick &&
      params.defenderStateTick <= parryWin.activeEndTick;

    if (inActiveParry && params.attack.parryable && !params.attack.unblockable) {
      const inPerfectWindow =
        params.defenderStateTick >= parryWin.perfectStartTick &&
        params.defenderStateTick <= parryWin.perfectEndTick;

      if (inPerfectWindow) {
        const resonanceGain =
          combat.parry.perfectResonanceGain + Math.max(0, params.parryResonanceBonus ?? 0);
        return {
          outcome: 'perfect-parry',
          damageApplied: 0,
          poiseDamageApplied: 0,
          staminaDrained: 0,
          resonanceGained: resonanceGain,
          counterWindowTicks: parryWin.perfectCounterWindowTicks,
          hitStopMs: combat.hitStop.perfectParryMs,
          guardBroken: false,
          staggerTriggered: false,
          staggerDurationMs: 0,
          emberShieldAbsorbConsumed: 0,
        };
      }

      return {
        outcome: 'normal-parry',
        damageApplied: 0,
        poiseDamageApplied: 0,
        staminaDrained: 0,
        resonanceGained: 0,
        counterWindowTicks: parryWin.normalCounterWindowTicks,
        hitStopMs: 0,
        guardBroken: false,
        staggerTriggered: false,
        staggerDurationMs: 0,
        emberShieldAbsorbConsumed: 0,
      };
    }
  }

  // 3. Directional Guard (only blockable & non-unblockable attacks within +/- 60 deg arc)
  const isGuarding = params.defenderGuarding || params.defenderState === 'guard';
  if (isGuarding && params.attack.blockable && !params.attack.unblockable) {
    const inFrontArc = isWithinGuardArc(
      params.defenderPosition,
      params.defenderFacingYawRad,
      params.attackerPosition,
      combat.guard.arcHalfAngleDeg,
    );

    if (inFrontArc) {
      const rawDrain = Math.max(
        combat.guard.minStaminaDrain,
        Math.ceil(preBlockDamage * combat.guard.staminaDrainFactor),
      );
      const reductionPct = Math.max(0, Math.min(100, params.guardStaminaCostReductionPct ?? 0));
      const staminaCost = rawDrain * (1 - reductionPct / 100);

      if (params.defenderStamina >= staminaCost - 1e-6) {
        const reducedDamage = Math.round(preBlockDamage * (1 - combat.guard.damageReductionRatio));
        const absorbed = applyEmberShieldAbsorb(reducedDamage, absorbRemaining);
        return {
          outcome: 'blocked',
          damageApplied: absorbed.damageApplied,
          poiseDamageApplied: 0,
          staminaDrained: staminaCost,
          resonanceGained: 0,
          counterWindowTicks: 0,
          hitStopMs: 0,
          guardBroken: false,
          staggerTriggered: false,
          staggerDurationMs: 0,
          emberShieldAbsorbConsumed: absorbed.absorbConsumed,
        };
      }

      // Insufficient stamina -> Guard Break (full incoming damage, drains stamina to 0, 700ms stagger)
      const absorbed = applyEmberShieldAbsorb(preBlockDamage, absorbRemaining);
      return {
        outcome: 'guard-break',
        damageApplied: absorbed.damageApplied,
        poiseDamageApplied: 0,
        staminaDrained: Math.max(0, params.defenderStamina),
        resonanceGained: 0,
        counterWindowTicks: 0,
        hitStopMs: 0,
        guardBroken: true,
        staggerTriggered: true,
        staggerDurationMs: combat.guard.guardBreakStaggerMs,
        emberShieldAbsorbConsumed: absorbed.absorbConsumed,
      };
    }
  }

  // 4. Unmitigated Hit
  const absorbed = applyEmberShieldAbsorb(preBlockDamage, absorbRemaining);
  return {
    outcome: 'hit',
    damageApplied: absorbed.damageApplied,
    poiseDamageApplied: preBlockPoise,
    staminaDrained: 0,
    resonanceGained: 0,
    counterWindowTicks: 0,
    hitStopMs: 0,
    guardBroken: false,
    staggerTriggered: false,
    staggerDurationMs: 0,
    emberShieldAbsorbConsumed: absorbed.absorbConsumed,
  };
}

export interface PoiseApplyResult {
  readonly staggerTriggered: boolean;
  readonly staggerDurationMs: number;
  readonly staggerDurationTicks: number;
  readonly accumulatedPoiseDamage: number;
  readonly maxPoise: number;
  readonly resetDueToTimeout: boolean;
  readonly blockedByCooldown: boolean;
}

export interface PoiseTrackerState {
  readonly accumulatedPoiseDamage: number;
  readonly maxPoise: number;
  readonly staggerDurationMs: number;
  readonly lastHitTick: number | null;
  readonly staggerEndTick: number;
  readonly cooldownUntilTick: number;
}

export interface PoiseTracker {
  applyPoiseDamage(amount: number, tick: number): PoiseApplyResult;
  reset(): void;
  getState(): PoiseTrackerState;
}

export function createPoiseTracker(
  maxPoise: number,
  staggerDurationMs: number,
  resetAfterMs?: number,
  cooldownMs?: number,
  tuning?: CombatTuningCatalog,
): PoiseTracker {
  const poiseConfig = resolveTuning(tuning).combat.poise;
  const safeMaxPoise = Math.max(1, maxPoise);
  const safeStaggerMs = Math.max(1, staggerDurationMs);
  const staggerDurationTicks = msToTicks(safeStaggerMs);
  const resetAfterTicks = msToTicks(resetAfterMs ?? poiseConfig.resetDelayMs);
  const cooldownTicks = msToTicks(cooldownMs ?? poiseConfig.staggerCooldownMs);

  let accumulatedPoiseDamage = 0;
  let lastHitTick: number | null = null;
  let staggerEndTick = Number.NEGATIVE_INFINITY;
  let cooldownUntilTick = Number.NEGATIVE_INFINITY;

  return {
    applyPoiseDamage(amount: number, tick: number): PoiseApplyResult {
      const safeAmount = Number.isFinite(amount) && amount > 0 ? amount : 0;
      const safeTick = Number.isFinite(tick) ? Math.floor(tick) : 0;

      let resetDueToTimeout = false;
      if (lastHitTick !== null && safeTick - lastHitTick >= resetAfterTicks) {
        accumulatedPoiseDamage = 0;
        resetDueToTimeout = true;
      }

      if (safeAmount > 0) {
        lastHitTick = safeTick;
      }

      const inStaggerOrCooldown = safeTick < cooldownUntilTick;
      if (inStaggerOrCooldown) {
        return {
          staggerTriggered: false,
          staggerDurationMs: 0,
          staggerDurationTicks: 0,
          accumulatedPoiseDamage,
          maxPoise: safeMaxPoise,
          resetDueToTimeout,
          blockedByCooldown: true,
        };
      }

      accumulatedPoiseDamage += safeAmount;
      if (accumulatedPoiseDamage >= safeMaxPoise) {
        accumulatedPoiseDamage = 0;
        staggerEndTick = safeTick + staggerDurationTicks;
        cooldownUntilTick = staggerEndTick + cooldownTicks;
        return {
          staggerTriggered: true,
          staggerDurationMs: safeStaggerMs,
          staggerDurationTicks,
          accumulatedPoiseDamage: 0,
          maxPoise: safeMaxPoise,
          resetDueToTimeout,
          blockedByCooldown: false,
        };
      }

      return {
        staggerTriggered: false,
        staggerDurationMs: 0,
        staggerDurationTicks: 0,
        accumulatedPoiseDamage,
        maxPoise: safeMaxPoise,
        resetDueToTimeout,
        blockedByCooldown: false,
      };
    },

    reset(): void {
      accumulatedPoiseDamage = 0;
      lastHitTick = null;
      staggerEndTick = Number.NEGATIVE_INFINITY;
      cooldownUntilTick = Number.NEGATIVE_INFINITY;
    },

    getState(): PoiseTrackerState {
      return {
        accumulatedPoiseDamage,
        maxPoise: safeMaxPoise,
        staggerDurationMs: safeStaggerMs,
        lastHitTick,
        staggerEndTick,
        cooldownUntilTick,
      };
    },
  };
}

export function isRiposteEligible(
  isStaggered: boolean,
  isBoss: boolean,
  counterWindowRemainingTicks: number,
): boolean {
  return (!isBoss && isStaggered) || counterWindowRemainingTicks > 0;
}

export function computeDodgeVelocity(
  facingOrMoveYawRad: number,
  distanceM?: number,
  activeAndStartupDurationSec?: number,
  tuning?: CombatTuningCatalog,
): Vec3 {
  const dodgeCfg = resolveTuning(tuning).combat.dodge;
  const targetDist = distanceM ?? dodgeCfg.displacementM;
  const defaultTicks =
    Math.max(1, msToTicks(dodgeCfg.startupMs)) + Math.max(1, msToTicks(dodgeCfg.activeIframeMs));
  const durationSec =
    activeAndStartupDurationSec !== undefined &&
    Number.isFinite(activeAndStartupDurationSec) &&
    activeAndStartupDurationSec > 0
      ? activeAndStartupDurationSec
      : defaultTicks * FIXED_DT_SEC;

  const speedMps = targetDist / durationSec;
  return {
    x: Math.sin(facingOrMoveYawRad) * speedMps,
    y: 0,
    z: Math.cos(facingOrMoveYawRad) * speedMps,
  };
}
