import { FIXED_DT_MS, msToTicks } from '../../core/clock/simulation-clock';
import type { EventQueue } from '../../core/events/game-events';
import type { Vec3 } from '../../core/physics/physics-port';
import { createSeededRng, type SeededRng } from '../../core/rng/seeded-rng';
import {
  loadValidatedData,
  type AttackDefinition,
  type AttacksCatalog,
  type BossPhaseAttackWeight,
  type BossPhaseDefinition,
  type CombatTuningCatalog,
  type EnemiesCatalog,
  type EnemyDefinition,
  type RegionCatalog,
} from '../../data';
import {
  createPoiseTracker,
  isRiposteEligible,
  resolveIncomingHit,
  type IncomingHitOutcome,
  type ResolveIncomingHitParams,
} from '../combat/defense-system';

export const HOLLOW_GUARD_BOSS_ID = 'hollow-guard';
export const BOSS_ARENA_CHUNK_ID = 'dungeon-crypt';
export const DEFAULT_BOSS_SEED = 602;
export const MAX_CONSECUTIVE_SAME_BOSS_ATTACK = 2;
export const BOSS_CHASE_SPEED_MPS = 3.2;
export const BOSS_STRAFE_SPEED_MPS = 2.1;
export const BOSS_LUNGE_FALLBACK_SPEED_MPS = 12.0;
export const BOSS_POST_RECOVER_COOLDOWN_MS = 500;
export const BOSS_TELEGRAPH_TRACKING_RATIO = 0.65;
export const BOSS_COMBO_GAP_TRACKING_RATIO = 0.45;
export const BOSS_MELEE_RANGE_SLACK_M = 0.25;
export const BOSS_ARENA_FALLBACK_RADIUS_M = 11;
export const BOSS_FALLBACK_REWARD_CINDERS = 150;

export type BossPhaseNumber = 1 | 2 | 3;

export type BossAiState =
  | 'dormant'
  | 'chase'
  | 'strafe'
  | 'telegraph'
  | 'active'
  | 'combo-gap'
  | 'recover'
  | 'stagger'
  | 'phase-transition'
  | 'dead';

export interface BossAttackIntent {
  readonly attacking: boolean;
  readonly attackId: string | null;
  readonly attackInstanceId: string | null;
  readonly phase: 'telegraph' | 'active' | 'combo-gap' | 'recover' | null;
  readonly comboSegmentIndex: number;
  readonly totalComboSegments: number;
  readonly unblockable: boolean;
  readonly parryable: boolean;
  readonly blockable: boolean;
  readonly rangeM: number;
  readonly safeOutsideRadiusM: number | null;
  readonly damage: number;
  readonly poiseDamage: number;
}

export interface BossStepContext {
  readonly tick: number;
  readonly playerPosition: Vec3;
  readonly playerAlive: boolean;
  readonly currentPosition?: Vec3;
  readonly strafeDirectionSign?: 1 | -1;
}

export interface BossDamageReport {
  readonly damageApplied: number;
  readonly remainingHp: number;
  readonly killed: boolean;
  readonly staggerTriggered: boolean;
  readonly staggerDurationMs: number;
  readonly phaseChanged: boolean;
  readonly newPhase: BossPhaseNumber;
  readonly clampedForPhaseTransition: boolean;
  readonly invulnerableIgnored: boolean;
}

export interface BossAttackHitEvalParams {
  readonly tick: number;
  readonly playerPosition: Vec3;
  readonly playerFacingYawRad?: number;
  readonly playerState?: ResolveIncomingHitParams['defenderState'];
  readonly playerStateTick?: number;
  readonly playerGuarding?: boolean;
  readonly playerStamina?: number;
  readonly guardStaminaCostReductionPct?: number;
  readonly parryResonanceBonus?: number;
  readonly emberShieldAbsorbRemaining?: number;
  readonly targetId?: string;
}

export interface BossAttackHitEvalResult {
  readonly hit: boolean;
  readonly reason:
    'not-active' | 'already-hit-this-segment' | 'outside-safe-ring' | 'out-of-range' | 'resolved';
  readonly attackId: string | null;
  readonly attackInstanceId: string | null;
  readonly outcome: IncomingHitOutcome | null;
  readonly damageApplied: number;
  readonly poiseDamageApplied: number;
  readonly staminaDrained: number;
  readonly resonanceGained: number;
  readonly counterWindowTicks: number;
  readonly guardBroken: boolean;
  readonly staggerTriggered: boolean;
  readonly emberShieldAbsorbConsumed: number;
}

export interface BossSnapshot {
  readonly bossId: string;
  readonly name: string;
  readonly state: BossAiState;
  readonly phase: BossPhaseNumber;
  readonly phaseLabel: string;
  readonly armorBroken: boolean;
  readonly hp: number;
  readonly maxHp: number;
  readonly hpRatio: number;
  readonly defense: number;
  readonly poiseAccumulated: number;
  readonly maxPoise: number;
  readonly position: Vec3;
  readonly arenaCenter: Vec3;
  readonly arenaRadiusM: number;
  readonly distanceToPlayerM: number;
  readonly distanceFromArenaCenterM: number;
  readonly facingYawRad: number;
  readonly desiredVelocity: Vec3;
  readonly invulnerable: boolean;
  readonly riposteEligible: boolean;
  readonly defeated: boolean;
  readonly rewardClaimed: boolean;
  readonly rewardCinders: number;
  readonly attackIntent: BossAttackIntent;
  readonly stateTick: number;
  readonly stateTotalTicks: number;
  readonly lastSelectedAttackId: string | null;
  readonly consecutiveAttackCount: number;
}

export interface BossAttackHistory {
  lastAttackId: string | null;
  consecutiveCount: number;
}

export interface BossStateMachineOptions {
  readonly enemies?: EnemiesCatalog;
  readonly attacks?: AttacksCatalog;
  readonly region?: RegionCatalog;
  readonly tuning?: CombatTuningCatalog;
  readonly eventQueue?: EventQueue;
  readonly seed?: number;
  readonly arenaCenter?: Vec3;
  readonly arenaRadiusM?: number;
  readonly dormantUntilArenaEntry?: boolean;
}

export interface BossStateMachine {
  readonly bossId: string;
  activateEncounter(): void;
  step(ctx: BossStepContext): BossSnapshot;
  getSnapshot(): BossSnapshot;
  applyIncomingDamage(damage: number, poiseDamage: number, tick: number): BossDamageReport;
  triggerParryStaggered(counterWindowMs: number, tick: number): boolean;
  recordHitTarget(targetId: string): boolean;
  evaluateAttackHit(params: BossAttackHitEvalParams): BossAttackHitEvalResult;
  selectPhaseAttack(distM: number, tick?: number): AttackDefinition;
  getCooldownRemainingTicks(attackId: string, tick: number): number;
  claimCindersReward(): number;
  resetForRetry(): void;
  restoreDefeated(alreadyClaimed?: boolean): void;
}

let cachedBundle: {
  readonly enemies: EnemiesCatalog;
  readonly attacks: AttacksCatalog;
  readonly region: RegionCatalog;
  readonly tuning: CombatTuningCatalog;
} | null = null;

function resolveDefaults(options: BossStateMachineOptions) {
  if (options.enemies && options.attacks && options.region && options.tuning) {
    return {
      enemies: options.enemies,
      attacks: options.attacks,
      region: options.region,
      tuning: options.tuning,
    };
  }
  if (!cachedBundle) {
    const bundle = loadValidatedData().bundle;
    cachedBundle = {
      enemies: bundle.enemies,
      attacks: bundle.attacks,
      region: bundle.region,
      tuning: bundle.combatTuning,
    };
  }
  return {
    enemies: options.enemies ?? cachedBundle.enemies,
    attacks: options.attacks ?? cachedBundle.attacks,
    region: options.region ?? cachedBundle.region,
    tuning: options.tuning ?? cachedBundle.tuning,
  };
}

function normalizeAngleRad(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function yawBetween(from: Vec3, to: Vec3, fallback: number): number {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  if (Math.hypot(dx, dz) <= 1e-4) {
    return fallback;
  }
  return normalizeAngleRad(Math.atan2(dx, dz));
}

function distXZ(a: Vec3, b: Vec3): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

function clampToArena(pos: Vec3, arenaCenter: Vec3, maxRadiusFromCenterM: number): Vec3 {
  const dx = pos.x - arenaCenter.x;
  const dz = pos.z - arenaCenter.z;
  const d = Math.hypot(dx, dz);
  if (d <= maxRadiusFromCenterM || d <= 1e-6) {
    return { x: pos.x, y: arenaCenter.y, z: pos.z };
  }
  const scale = maxRadiusFromCenterM / d;
  return {
    x: arenaCenter.x + dx * scale,
    y: arenaCenter.y,
    z: arenaCenter.z + dz * scale,
  };
}

/**
 * Deterministic phase-weighted boss attack selector enforcing per-attack cooldowns
 * and preventing >= 3 consecutive identical attacks.
 */
export function selectBossWeightedAttack(
  phaseDef: BossPhaseDefinition,
  attackById: ReadonlyMap<string, AttackDefinition>,
  distM: number,
  rng: SeededRng,
  history: BossAttackHistory,
  cooldownUntilTick: ReadonlyMap<string, number>,
  currentTick: number,
  allowCooldownFallback = true,
): AttackDefinition | null {
  const validWeights: readonly BossPhaseAttackWeight[] = phaseDef.attackWeights.filter((w) =>
    attackById.has(w.attackId),
  );
  if (validWeights.length === 0) {
    return null;
  }

  // 1. Hard no-3x-consecutive-repeat filter
  let nonRepeat = validWeights.filter(
    (w) =>
      !(
        history.lastAttackId === w.attackId &&
        history.consecutiveCount >= MAX_CONSECUTIVE_SAME_BOSS_ATTACK
      ),
  );
  if (nonRepeat.length === 0) {
    nonRepeat = [...validWeights];
  }

  // 2. Respect per-attack cooldowns
  const offCooldown = nonRepeat.filter(
    (w) => currentTick >= (cooldownUntilTick.get(w.attackId) ?? Number.NEGATIVE_INFINITY),
  );

  if (offCooldown.length === 0 && !allowCooldownFallback) {
    return null;
  }

  const readyPool = offCooldown.length > 0 ? offCooldown : nonRepeat;

  // 3. Prefer in-range attacks when available
  const inRange = readyPool.filter((w) => {
    const atk = attackById.get(w.attackId)!;
    return distM <= atk.rangeM + BOSS_MELEE_RANGE_SLACK_M;
  });
  const pool = inRange.length > 0 ? inRange : readyPool;

  const totalWeight = pool.reduce((sum, w) => sum + Math.max(1, w.weight), 0);
  let roll = rng.nextRange(0, totalWeight);
  let chosenWeight = pool[0]!;

  for (let i = 0; i < pool.length; i += 1) {
    const item = pool[i]!;
    const w = Math.max(1, item.weight);
    if (roll <= w || i === pool.length - 1) {
      chosenWeight = item;
      break;
    }
    roll -= w;
  }

  const chosenAtk = attackById.get(chosenWeight.attackId)!;
  history.consecutiveCount =
    history.lastAttackId === chosenAtk.id ? history.consecutiveCount + 1 : 1;
  history.lastAttackId = chosenAtk.id;
  return chosenAtk;
}

export function createBossStateMachine(options: BossStateMachineOptions = {}): BossStateMachine {
  const { enemies, attacks, region, tuning } = resolveDefaults(options);
  const eventQueue = options.eventQueue;

  const bossDef: EnemyDefinition | undefined = enemies.enemies.find(
    (e) => e.id === HOLLOW_GUARD_BOSS_ID,
  );
  if (!bossDef) {
    throw new Error(`Missing "${HOLLOW_GUARD_BOSS_ID}" definition in enemies.json.`);
  }
  if (!bossDef.bossPhases || bossDef.bossPhases.length !== 3) {
    throw new Error(`Boss "${HOLLOW_GUARD_BOSS_ID}" must define exactly 3 bossPhases.`);
  }

  const phase1Def = bossDef.bossPhases.find((p) => p.phase === 1)!;
  const phase2Def = bossDef.bossPhases.find((p) => p.phase === 2)!;
  const phase3Def = bossDef.bossPhases.find((p) => p.phase === 3)!;

  const attackById = new Map<string, AttackDefinition>();
  for (const atkId of bossDef.attackIds) {
    const atk = attacks.attacks.find((a) => a.id === atkId);
    if (!atk) {
      throw new Error(`Missing boss attack "${atkId}" in attacks.json.`);
    }
    attackById.set(atk.id, atk);
  }

  const cryptChunk = region.chunks.find((c) => c.id === BOSS_ARENA_CHUNK_ID);
  const arenaCenter: Vec3 = options.arenaCenter
    ? { ...options.arenaCenter }
    : cryptChunk?.bossArena
      ? { ...cryptChunk.bossArena.center }
      : { x: 16, y: -6, z: 58 };
  const arenaRadiusM =
    options.arenaRadiusM ?? cryptChunk?.bossArena?.radiusM ?? BOSS_ARENA_FALLBACK_RADIUS_M;
  const maxBossOffsetFromCenterM = Math.max(0.5, arenaRadiusM - bossDef.radiusM);

  const maxHp = bossDef.hp;
  const phase2ClampHp = Math.max(1, Math.floor(maxHp * phase1Def.minHpRatioExclusive));
  const phase3ClampHp = Math.max(1, Math.floor(maxHp * phase2Def.minHpRatioExclusive));
  const rewardCinders = bossDef.rewardCinders || BOSS_FALLBACK_REWARD_CINDERS;

  const rng = createSeededRng(options.seed ?? DEFAULT_BOSS_SEED);
  const poiseTracker = createPoiseTracker(
    bossDef.poise,
    bossDef.staggerDurationMs,
    tuning.combat.poise.resetDelayMs,
    tuning.combat.poise.staggerCooldownMs,
    tuning,
  );

  const postRecoverCooldownTicksTarget = Math.max(1, msToTicks(BOSS_POST_RECOVER_COOLDOWN_MS));

  let state: BossAiState = options.dormantUntilArenaEntry ? 'dormant' : 'chase';
  let phase: BossPhaseNumber = 1;
  let armorBroken = phase1Def.armorBroken;
  let hp = maxHp;
  let position: Vec3 = { ...arenaCenter };
  let facingYawRad = 0;
  let desiredVelocity: Vec3 = { x: 0, y: 0, z: 0 };
  let distanceToPlayerM = 0;

  let stateTick = 0;
  let stateTotalTicks = 0;
  let postRecoverCooldownTicks = 0;
  let riposteEligible = false;
  let counterWindowTicks = 0;

  let defeated = false;
  let bossDefeatedEventEmitted = false;
  let rewardClaimed = false;

  let activeAttack: AttackDefinition | null = null;
  let pendingAttack: AttackDefinition | null = null;
  let attackInstanceCounter = 0;
  let comboSegmentIndex = 0;
  let totalComboSegments = 1;
  let activeAttackBaseInstanceId: string | null = null;
  let activeSegmentInstanceId: string | null = null;
  let attackStartupTicks = 0;
  let attackActiveTicks = 0;
  let attackGapTicks = 0;
  let attackSecondActiveTicks = 0;
  let attackRecoveryTicks = 0;
  const hitTargetIds = new Set<string>();

  const attackHistory: BossAttackHistory = {
    lastAttackId: null,
    consecutiveCount: 0,
  };
  const cooldownUntilTick = new Map<string, number>();

  function getPhaseDefinition(targetPhase: BossPhaseNumber): BossPhaseDefinition {
    if (targetPhase === 1) return phase1Def;
    if (targetPhase === 2) return phase2Def;
    return phase3Def;
  }

  function clearAttackState(): void {
    activeAttack = null;
    pendingAttack = null;
    activeAttackBaseInstanceId = null;
    activeSegmentInstanceId = null;
    comboSegmentIndex = 0;
    totalComboSegments = 1;
    attackStartupTicks = 0;
    attackActiveTicks = 0;
    attackGapTicks = 0;
    attackSecondActiveTicks = 0;
    attackRecoveryTicks = 0;
    hitTargetIds.clear();
  }

  function enterState(nextState: BossAiState, totalTicks = 0): void {
    state = nextState;
    stateTick = nextState === 'dead' || nextState === 'dormant' ? 0 : 1;
    stateTotalTicks = totalTicks;
    if (nextState !== 'stagger') {
      riposteEligible = false;
      counterWindowTicks = 0;
    }
  }

  function recordAttackCooldown(attackId: string, tick: number): void {
    const phaseDef = getPhaseDefinition(phase);
    const weightSpec = phaseDef.attackWeights.find((w) => w.attackId === attackId);
    const cooldownMs = weightSpec?.cooldownMs ?? BOSS_POST_RECOVER_COOLDOWN_MS;
    cooldownUntilTick.set(attackId, tick + Math.max(1, msToTicks(cooldownMs)));
  }

  function startAttackTelegraph(attack: AttackDefinition, tick: number): void {
    attackInstanceCounter += 1;
    activeAttack = attack;
    pendingAttack = null;
    activeAttackBaseInstanceId = `${HOLLOW_GUARD_BOSS_ID}-atk-${attackInstanceCounter}`;
    const firstComboSeg = attack.comboSegments?.[0];
    totalComboSegments = firstComboSeg ? 2 : 1;
    comboSegmentIndex = 1;
    activeSegmentInstanceId =
      totalComboSegments > 1 ? `${activeAttackBaseInstanceId}-seg1` : activeAttackBaseInstanceId;

    attackStartupTicks = Math.max(1, msToTicks(attack.startupMs));
    attackActiveTicks = Math.max(1, msToTicks(attack.activeMs));
    attackGapTicks = firstComboSeg ? Math.max(1, msToTicks(firstComboSeg.gapMs)) : 0;
    attackSecondActiveTicks = firstComboSeg ? Math.max(1, msToTicks(firstComboSeg.activeMs)) : 0;
    attackRecoveryTicks = Math.max(1, msToTicks(attack.recoveryMs));
    hitTargetIds.clear();

    recordAttackCooldown(attack.id, tick);
    desiredVelocity = { x: 0, y: 0, z: 0 };
    enterState('telegraph', attackStartupTicks);
  }

  function computeSteppedPosition(pos: Vec3, vel: Vec3): Vec3 {
    const dtSec = FIXED_DT_MS / 1000;
    const raw: Vec3 = {
      x: pos.x + vel.x * dtSec,
      y: arenaCenter.y,
      z: pos.z + vel.z * dtSec,
    };
    return clampToArena(raw, arenaCenter, maxBossOffsetFromCenterM);
  }

  function buildAttackIntent(): BossAttackIntent {
    if (!activeAttack) {
      return {
        attacking: false,
        attackId: null,
        attackInstanceId: null,
        phase: null,
        comboSegmentIndex: 0,
        totalComboSegments: 0,
        unblockable: false,
        parryable: false,
        blockable: false,
        rangeM: 0,
        safeOutsideRadiusM: null,
        damage: 0,
        poiseDamage: 0,
      };
    }

    const attackPhase =
      state === 'telegraph'
        ? 'telegraph'
        : state === 'active'
          ? 'active'
          : state === 'combo-gap'
            ? 'combo-gap'
            : state === 'recover'
              ? 'recover'
              : null;

    return {
      attacking: attackPhase !== null,
      attackId: activeAttack.id,
      attackInstanceId: activeSegmentInstanceId,
      phase: attackPhase,
      comboSegmentIndex,
      totalComboSegments,
      unblockable: activeAttack.unblockable,
      parryable: activeAttack.parryable,
      blockable: activeAttack.blockable,
      rangeM: activeAttack.rangeM,
      safeOutsideRadiusM: activeAttack.safeOutsideRadiusM ?? null,
      damage: Math.max(1, Math.round(bossDef!.baseDamage * activeAttack.damageMultiplier)),
      poiseDamage: activeAttack.poiseDamage,
    };
  }

  function buildSnapshot(): BossSnapshot {
    const phaseDef = getPhaseDefinition(phase);
    const poiseState = poiseTracker.getState();
    return {
      bossId: bossDef!.id,
      name: bossDef!.name,
      state,
      phase,
      phaseLabel: phaseDef.label,
      armorBroken,
      hp,
      maxHp,
      hpRatio: maxHp > 0 ? hp / maxHp : 0,
      defense: bossDef!.defense,
      poiseAccumulated: poiseState.accumulatedPoiseDamage,
      maxPoise: poiseState.maxPoise,
      position: { ...position },
      arenaCenter: { ...arenaCenter },
      arenaRadiusM,
      distanceToPlayerM,
      distanceFromArenaCenterM: distXZ(position, arenaCenter),
      facingYawRad,
      desiredVelocity: { ...desiredVelocity },
      invulnerable: state === 'dead' || state === 'phase-transition',
      riposteEligible,
      defeated,
      rewardClaimed,
      rewardCinders,
      attackIntent: buildAttackIntent(),
      stateTick,
      stateTotalTicks,
      lastSelectedAttackId: attackHistory.lastAttackId,
      consecutiveAttackCount: attackHistory.consecutiveCount,
    };
  }

  return {
    bossId: bossDef.id,

    activateEncounter(): void {
      if (state === 'dormant' && !defeated) {
        enterState('chase', 0);
      }
    },

    step(ctx: BossStepContext): BossSnapshot {
      if (ctx.currentPosition) {
        position = clampToArena(ctx.currentPosition, arenaCenter, maxBossOffsetFromCenterM);
      } else {
        position = clampToArena(position, arenaCenter, maxBossOffsetFromCenterM);
      }
      distanceToPlayerM = distXZ(position, ctx.playerPosition);

      if (state === 'dead') {
        desiredVelocity = { x: 0, y: 0, z: 0 };
        clearAttackState();
        return buildSnapshot();
      }

      if (postRecoverCooldownTicks > 0) {
        postRecoverCooldownTicks -= 1;
      }

      if (state === 'dormant') {
        desiredVelocity = { x: 0, y: 0, z: 0 };
        if (ctx.playerAlive && distXZ(ctx.playerPosition, arenaCenter) <= arenaRadiusM) {
          enterState('chase', 0);
        }
        return buildSnapshot();
      }

      if (state === 'phase-transition') {
        desiredVelocity = { x: 0, y: 0, z: 0 };
        facingYawRad = yawBetween(position, ctx.playerPosition, facingYawRad);
        if (stateTick >= stateTotalTicks) {
          enterState('chase', 0);
        } else {
          stateTick += 1;
        }
        return buildSnapshot();
      }

      if (state === 'stagger') {
        desiredVelocity = { x: 0, y: 0, z: 0 };
        if (counterWindowTicks > 0) {
          counterWindowTicks -= 1;
          riposteEligible = isRiposteEligible(true, true, counterWindowTicks);
        } else {
          riposteEligible = false;
        }
        if (stateTick >= stateTotalTicks) {
          riposteEligible = false;
          enterState('chase', 0);
        } else {
          stateTick += 1;
        }
        return buildSnapshot();
      }

      if (state === 'telegraph' && activeAttack) {
        if (stateTick <= Math.floor(attackStartupTicks * BOSS_TELEGRAPH_TRACKING_RATIO)) {
          facingYawRad = yawBetween(position, ctx.playerPosition, facingYawRad);
        }
        desiredVelocity = { x: 0, y: 0, z: 0 };
        if (stateTick >= attackStartupTicks) {
          hitTargetIds.clear();
          enterState('active', attackActiveTicks);
        } else {
          stateTick += 1;
        }
        return buildSnapshot();
      }

      if (state === 'active' && activeAttack) {
        if (activeAttack.hitShape === 'lunge-capsule') {
          const lungeDurationSec = (attackActiveTicks * FIXED_DT_MS) / 1000;
          const lungeSpeed =
            lungeDurationSec > 0
              ? Math.max(BOSS_LUNGE_FALLBACK_SPEED_MPS, activeAttack.rangeM / lungeDurationSec)
              : BOSS_LUNGE_FALLBACK_SPEED_MPS;
          desiredVelocity = {
            x: Math.sin(facingYawRad) * lungeSpeed,
            y: 0,
            z: Math.cos(facingYawRad) * lungeSpeed,
          };
          if (!ctx.currentPosition) {
            position = computeSteppedPosition(position, desiredVelocity);
          }
        } else {
          desiredVelocity = { x: 0, y: 0, z: 0 };
        }

        if (stateTick >= stateTotalTicks) {
          desiredVelocity = { x: 0, y: 0, z: 0 };
          if (comboSegmentIndex === 1 && totalComboSegments === 2 && attackGapTicks > 0) {
            hitTargetIds.clear();
            enterState('combo-gap', attackGapTicks);
          } else {
            enterState('recover', attackRecoveryTicks);
          }
        } else {
          stateTick += 1;
        }
        return buildSnapshot();
      }

      if (state === 'combo-gap' && activeAttack) {
        if (stateTick <= Math.floor(attackGapTicks * BOSS_COMBO_GAP_TRACKING_RATIO)) {
          facingYawRad = yawBetween(position, ctx.playerPosition, facingYawRad);
        }
        desiredVelocity = { x: 0, y: 0, z: 0 };
        if (stateTick >= attackGapTicks) {
          comboSegmentIndex = 2;
          activeSegmentInstanceId = `${activeAttackBaseInstanceId}-seg2`;
          hitTargetIds.clear();
          enterState('active', attackSecondActiveTicks);
        } else {
          stateTick += 1;
        }
        return buildSnapshot();
      }

      if (state === 'recover' && activeAttack) {
        desiredVelocity = { x: 0, y: 0, z: 0 };
        if (stateTick >= attackRecoveryTicks) {
          clearAttackState();
          postRecoverCooldownTicks = postRecoverCooldownTicksTarget;
          enterState('chase', 0);
        } else {
          stateTick += 1;
        }
        return buildSnapshot();
      }

      if (!ctx.playerAlive) {
        desiredVelocity = { x: 0, y: 0, z: 0 };
        enterState('strafe', 0);
        return buildSnapshot();
      }

      // Chase / Strafe: select and cache off-cooldown attack once per decision cycle
      const phaseDef = getPhaseDefinition(phase);
      let readyAttack: AttackDefinition | null = null;

      if (postRecoverCooldownTicks === 0) {
        if (
          pendingAttack &&
          ctx.tick >= (cooldownUntilTick.get(pendingAttack.id) ?? Number.NEGATIVE_INFINITY) &&
          phaseDef.attackWeights.some((w) => w.attackId === pendingAttack!.id)
        ) {
          readyAttack = pendingAttack;
        } else {
          pendingAttack = selectBossWeightedAttack(
            phaseDef,
            attackById,
            distanceToPlayerM,
            rng,
            attackHistory,
            cooldownUntilTick,
            ctx.tick,
            false,
          );
          readyAttack = pendingAttack;
        }
      }

      if (readyAttack && distanceToPlayerM <= readyAttack.rangeM) {
        facingYawRad = yawBetween(position, ctx.playerPosition, facingYawRad);
        startAttackTelegraph(readyAttack, ctx.tick);
        return buildSnapshot();
      }

      // Advance toward player (clamped inside arena) or strafe if waiting on cooldown
      const toPlayerX = ctx.playerPosition.x - position.x;
      const toPlayerZ = ctx.playerPosition.z - position.z;
      const dist = Math.hypot(toPlayerX, toPlayerZ);

      if (readyAttack || distanceToPlayerM > 3.8) {
        if (dist > 0.25) {
          desiredVelocity = {
            x: (toPlayerX / dist) * BOSS_CHASE_SPEED_MPS,
            y: 0,
            z: (toPlayerZ / dist) * BOSS_CHASE_SPEED_MPS,
          };
        } else {
          desiredVelocity = { x: 0, y: 0, z: 0 };
        }
        enterState('chase', 0);
      } else {
        const sign = ctx.strafeDirectionSign ?? 1;
        if (dist > 1e-4) {
          const radX = toPlayerX / dist;
          const radZ = toPlayerZ / dist;
          desiredVelocity = {
            x: -radZ * sign * BOSS_STRAFE_SPEED_MPS,
            y: 0,
            z: radX * sign * BOSS_STRAFE_SPEED_MPS,
          };
        } else {
          desiredVelocity = { x: 0, y: 0, z: 0 };
        }
        enterState('strafe', 0);
      }

      facingYawRad = yawBetween(position, ctx.playerPosition, facingYawRad);
      if (!ctx.currentPosition) {
        position = computeSteppedPosition(position, desiredVelocity);
      }
      return buildSnapshot();
    },

    getSnapshot(): BossSnapshot {
      return buildSnapshot();
    },

    applyIncomingDamage(damage: number, poiseDamage: number, tick: number): BossDamageReport {
      if (state === 'dead' || state === 'phase-transition') {
        return {
          damageApplied: 0,
          remainingHp: hp,
          killed: false,
          staggerTriggered: false,
          staggerDurationMs: 0,
          phaseChanged: false,
          newPhase: phase,
          clampedForPhaseTransition: false,
          invulnerableIgnored: true,
        };
      }

      const safeDmg = Number.isFinite(damage) && damage > 0 ? Math.round(damage) : 0;

      // Strict No-Skip Phase 1 -> Phase 2 Clamp
      if (phase === 1 && hp - safeDmg <= phase2ClampHp) {
        const applied = Math.max(0, hp - phase2ClampHp);
        hp = phase2ClampHp;
        phase = 2;
        armorBroken = phase2Def.armorBroken;
        clearAttackState();
        poiseTracker.reset();
        desiredVelocity = { x: 0, y: 0, z: 0 };
        const invulnTicks = Math.max(1, msToTicks(phase2Def.transitionInvulnMs));
        enterState('phase-transition', invulnTicks);
        eventQueue?.push({
          type: 'BossPhaseChanged',
          tick,
          bossId: bossDef.id,
          phase: 2,
        });
        return {
          damageApplied: applied,
          remainingHp: hp,
          killed: false,
          staggerTriggered: false,
          staggerDurationMs: 0,
          phaseChanged: true,
          newPhase: 2,
          clampedForPhaseTransition: safeDmg > applied,
          invulnerableIgnored: false,
        };
      }

      // Strict No-Skip Phase 2 -> Phase 3 Clamp
      if (phase === 2 && hp - safeDmg <= phase3ClampHp) {
        const applied = Math.max(0, hp - phase3ClampHp);
        hp = phase3ClampHp;
        phase = 3;
        armorBroken = phase3Def.armorBroken;
        clearAttackState();
        poiseTracker.reset();
        desiredVelocity = { x: 0, y: 0, z: 0 };
        const invulnTicks = Math.max(1, msToTicks(phase3Def.transitionInvulnMs));
        enterState('phase-transition', invulnTicks);
        eventQueue?.push({
          type: 'BossPhaseChanged',
          tick,
          bossId: bossDef.id,
          phase: 3,
        });
        return {
          damageApplied: applied,
          remainingHp: hp,
          killed: false,
          staggerTriggered: false,
          staggerDurationMs: 0,
          phaseChanged: true,
          newPhase: 3,
          clampedForPhaseTransition: safeDmg > applied,
          invulnerableIgnored: false,
        };
      }

      // Standard Phase 3 (or intra-phase) damage resolution
      const applied = Math.min(hp, safeDmg);
      hp = Math.max(0, hp - applied);

      if (hp <= 0) {
        clearAttackState();
        desiredVelocity = { x: 0, y: 0, z: 0 };
        riposteEligible = false;
        defeated = true;
        enterState('dead', 0);
        if (!bossDefeatedEventEmitted) {
          bossDefeatedEventEmitted = true;
          eventQueue?.push({
            type: 'BossDefeated',
            tick,
            bossId: bossDef.id,
          });
        }
        return {
          damageApplied: applied,
          remainingHp: 0,
          killed: true,
          staggerTriggered: false,
          staggerDurationMs: 0,
          phaseChanged: false,
          newPhase: phase,
          clampedForPhaseTransition: false,
          invulnerableIgnored: false,
        };
      }

      const poiseRes = poiseTracker.applyPoiseDamage(poiseDamage, tick);
      if (poiseRes.staggerTriggered) {
        clearAttackState();
        desiredVelocity = { x: 0, y: 0, z: 0 };
        counterWindowTicks = 0;
        riposteEligible = isRiposteEligible(true, true, 0);
        enterState('stagger', poiseRes.staggerDurationTicks);
        eventQueue?.push({
          type: 'Staggered',
          tick,
          entityId: bossDef.id,
          durationMs: poiseRes.staggerDurationMs,
        });
      }

      return {
        damageApplied: applied,
        remainingHp: hp,
        killed: false,
        staggerTriggered: poiseRes.staggerTriggered,
        staggerDurationMs: poiseRes.staggerDurationMs,
        phaseChanged: false,
        newPhase: phase,
        clampedForPhaseTransition: false,
        invulnerableIgnored: false,
      };
    },

    triggerParryStaggered(counterWindowMs: number, tick: number): boolean {
      if (state === 'dead' || state === 'phase-transition') {
        return false;
      }
      clearAttackState();
      desiredVelocity = { x: 0, y: 0, z: 0 };
      const ticks = Math.max(1, msToTicks(counterWindowMs));
      counterWindowTicks = ticks;
      riposteEligible = isRiposteEligible(true, true, ticks);
      enterState('stagger', ticks);
      eventQueue?.push({
        type: 'Staggered',
        tick,
        entityId: bossDef.id,
        durationMs: counterWindowMs,
      });
      return true;
    },

    recordHitTarget(targetId: string): boolean {
      if (state !== 'active' || !activeSegmentInstanceId || !targetId) {
        return false;
      }
      if (targetId === bossDef.id) {
        return false;
      }
      if (hitTargetIds.has(targetId)) {
        return false;
      }
      hitTargetIds.add(targetId);
      return true;
    },

    evaluateAttackHit(params: BossAttackHitEvalParams): BossAttackHitEvalResult {
      if (state !== 'active' || !activeAttack || !activeSegmentInstanceId) {
        return {
          hit: false,
          reason: 'not-active',
          attackId: activeAttack?.id ?? null,
          attackInstanceId: activeSegmentInstanceId,
          outcome: null,
          damageApplied: 0,
          poiseDamageApplied: 0,
          staminaDrained: 0,
          resonanceGained: 0,
          counterWindowTicks: 0,
          guardBroken: false,
          staggerTriggered: false,
          emberShieldAbsorbConsumed: 0,
        };
      }

      const resolvedAttackId = activeAttack.id;
      const resolvedSegmentInstanceId = activeSegmentInstanceId;

      const targetId = params.targetId ?? 'player';
      if (hitTargetIds.has(targetId)) {
        return {
          hit: false,
          reason: 'already-hit-this-segment',
          attackId: resolvedAttackId,
          attackInstanceId: resolvedSegmentInstanceId,
          outcome: null,
          damageApplied: 0,
          poiseDamageApplied: 0,
          staminaDrained: 0,
          resonanceGained: 0,
          counterWindowTicks: 0,
          guardBroken: false,
          staggerTriggered: false,
          emberShieldAbsorbConsumed: 0,
        };
      }

      const dist = distXZ(position, params.playerPosition);

      if (activeAttack.hitShape === 'ring-aoe') {
        const safeOutsideRadius = activeAttack.safeOutsideRadiusM ?? activeAttack.rangeM;
        if (dist > safeOutsideRadius) {
          return {
            hit: false,
            reason: 'outside-safe-ring',
            attackId: resolvedAttackId,
            attackInstanceId: resolvedSegmentInstanceId,
            outcome: null,
            damageApplied: 0,
            poiseDamageApplied: 0,
            staminaDrained: 0,
            resonanceGained: 0,
            counterWindowTicks: 0,
            guardBroken: false,
            staggerTriggered: false,
            emberShieldAbsorbConsumed: 0,
          };
        }
      } else if (dist > activeAttack.rangeM + BOSS_MELEE_RANGE_SLACK_M) {
        return {
          hit: false,
          reason: 'out-of-range',
          attackId: resolvedAttackId,
          attackInstanceId: resolvedSegmentInstanceId,
          outcome: null,
          damageApplied: 0,
          poiseDamageApplied: 0,
          staminaDrained: 0,
          resonanceGained: 0,
          counterWindowTicks: 0,
          guardBroken: false,
          staggerTriggered: false,
          emberShieldAbsorbConsumed: 0,
        };
      }

      hitTargetIds.add(targetId);

      const rawDamage = Math.max(1, Math.round(bossDef.baseDamage * activeAttack.damageMultiplier));
      const res = resolveIncomingHit({
        attack: {
          parryable: activeAttack.parryable,
          blockable: activeAttack.blockable,
          unblockable: activeAttack.unblockable,
        },
        incomingDamage: rawDamage,
        incomingPoiseDamage: activeAttack.poiseDamage,
        defenderState: params.playerState ?? 'idle',
        defenderStateTick: params.playerStateTick ?? 0,
        defenderGuarding: params.playerGuarding ?? false,
        defenderStamina: params.playerStamina ?? 100,
        defenderPosition: params.playerPosition,
        defenderFacingYawRad:
          params.playerFacingYawRad ?? yawBetween(params.playerPosition, position, 0),
        attackerPosition: position,
        ...(params.guardStaminaCostReductionPct !== undefined
          ? { guardStaminaCostReductionPct: params.guardStaminaCostReductionPct }
          : {}),
        ...(params.parryResonanceBonus !== undefined
          ? { parryResonanceBonus: params.parryResonanceBonus }
          : {}),
        ...(params.emberShieldAbsorbRemaining !== undefined
          ? { emberShieldAbsorbRemaining: params.emberShieldAbsorbRemaining }
          : {}),
        tuning,
      });

      if (res.outcome === 'perfect-parry' || res.outcome === 'normal-parry') {
        const counterMs = res.counterWindowTicks * FIXED_DT_MS;
        this.triggerParryStaggered(counterMs, params.tick);
      }

      return {
        hit: res.damageApplied > 0,
        reason: 'resolved',
        attackId: resolvedAttackId,
        attackInstanceId: resolvedSegmentInstanceId,
        outcome: res.outcome,
        damageApplied: res.damageApplied,
        poiseDamageApplied: res.poiseDamageApplied,
        staminaDrained: res.staminaDrained,
        resonanceGained: res.resonanceGained,
        counterWindowTicks: res.counterWindowTicks,
        guardBroken: res.guardBroken,
        staggerTriggered: res.staggerTriggered,
        emberShieldAbsorbConsumed: res.emberShieldAbsorbConsumed,
      };
    },

    selectPhaseAttack(distM: number, tick = 0): AttackDefinition {
      const phaseDef = getPhaseDefinition(phase);
      const selected = selectBossWeightedAttack(
        phaseDef,
        attackById,
        distM,
        rng,
        attackHistory,
        cooldownUntilTick,
        tick,
        true,
      );
      if (!selected) {
        throw new Error(`Boss phase ${phase} has no selectable attacks.`);
      }
      return selected;
    },

    getCooldownRemainingTicks(attackId: string, tick: number): number {
      const until = cooldownUntilTick.get(attackId);
      if (until === undefined) {
        return 0;
      }
      return Math.max(0, until - tick);
    },

    claimCindersReward(): number {
      if (!defeated || rewardClaimed) {
        return 0;
      }
      rewardClaimed = true;
      return rewardCinders;
    },

    resetForRetry(): void {
      if (defeated) {
        return;
      }
      clearAttackState();
      poiseTracker.reset();
      cooldownUntilTick.clear();
      attackHistory.lastAttackId = null;
      attackHistory.consecutiveCount = 0;

      phase = 1;
      armorBroken = phase1Def.armorBroken;
      hp = maxHp;
      position = { ...arenaCenter };
      facingYawRad = 0;
      desiredVelocity = { x: 0, y: 0, z: 0 };
      postRecoverCooldownTicks = 0;
      riposteEligible = false;
      counterWindowTicks = 0;
      enterState(options.dormantUntilArenaEntry ? 'dormant' : 'chase', 0);
    },

    restoreDefeated(alreadyClaimed = true): void {
      clearAttackState();
      poiseTracker.reset();
      cooldownUntilTick.clear();
      phase = 3;
      armorBroken = phase3Def.armorBroken;
      hp = 0;
      desiredVelocity = { x: 0, y: 0, z: 0 };
      riposteEligible = false;
      counterWindowTicks = 0;
      defeated = true;
      bossDefeatedEventEmitted = true;
      rewardClaimed = Boolean(alreadyClaimed);
      enterState('dead', 0);
    },
  };
}
