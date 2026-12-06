import { msToTicks, FIXED_DT_SEC } from '../../core/clock/simulation-clock';
import {
  createInputBuffer,
  type CombatBufferedActionId,
  type InputBuffer,
} from '../../core/input/input-types';
import type { Vec3 } from '../../core/physics/physics-port';
import {
  loadValidatedData,
  type AttackDefinition,
  type AttacksCatalog,
  type CombatTuningCatalog,
  type ItemsCatalog,
  type SkillsCatalog,
} from '../../data';
import { calculateDeterministicDamage, calculatePoiseDamage } from './damage-calculator';
import type {
  AttackTimelineTicks,
  AttackWindowPhase,
  CombatActionState,
  CombatActorSnapshot,
  CombatActorStepInput,
  CombatHitResult,
  CombatStatsProfile,
} from './combat-port';

const LIGHT_COMBO_CHAIN = ['player-light-1', 'player-light-2', 'player-light-3'] as const;

function normalizeAngleRad(rad: number): number {
  let angle = rad;
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

function clampAngleDeltaRad(fromYaw: number, targetYaw: number, maxDeltaRad: number): number {
  const delta = normalizeAngleRad(targetYaw - fromYaw);
  if (Math.abs(delta) <= maxDeltaRad) {
    return normalizeAngleRad(targetYaw);
  }
  return normalizeAngleRad(fromYaw + Math.sign(delta) * maxDeltaRad);
}

export function buildAttackTimelineTicks(
  attack: AttackDefinition,
  dodgeCancelWindowMs: number,
  comboInputWindowMs: number,
): AttackTimelineTicks {
  const startupTicks = Math.max(1, msToTicks(attack.startupMs));
  const activeTicks = Math.max(1, msToTicks(attack.activeMs));
  const recoveryTicks = Math.max(1, msToTicks(attack.recoveryMs));
  const dodgeCancelWindowTicks = Math.min(recoveryTicks, msToTicks(dodgeCancelWindowMs));
  const comboInputWindowTicks = Math.min(recoveryTicks, msToTicks(comboInputWindowMs));

  return {
    attackId: attack.id,
    startupTicks,
    activeTicks,
    recoveryTicks,
    totalTicks: startupTicks + activeTicks + recoveryTicks,
    dodgeCancelWindowTicks,
    comboInputWindowTicks,
  };
}

export interface CombatStateMachineOptions {
  readonly entityId?: string;
  readonly attacks?: AttacksCatalog;
  readonly skills?: SkillsCatalog;
  readonly items?: ItemsCatalog;
  readonly tuning?: CombatTuningCatalog;
  readonly initialStats?: CombatStatsProfile;
  readonly initialYawRad?: number;
}

export interface CombatStateMachine {
  readonly entityId: string;
  step(input: CombatActorStepInput): CombatActorSnapshot;
  getSnapshot(): CombatActorSnapshot;
  getTimeline(attackId: string): AttackTimelineTicks | null;
  recordHitLanded(targetId: string, targetDefense: number, killed?: boolean): CombatHitResult;
  applyHitStop(durationMs: number): void;
  applyHitStopTicks(ticks: number): void;
  triggerStagger(durationMs: number): void;
  triggerDeath(): void;
  startInteract(durationTicks?: number): boolean;
  startRiposte(
    monotonicMs: number,
    currentTick: number,
    actorPos: Vec3,
    targetPos: Vec3 | null,
  ): boolean;
  spendStamina(amount: number): boolean;
  grantResonance(amount: number): number;
  resetOnShrineRest(): void;
  updateStats(stats: CombatStatsProfile): void;
  setFacingYaw(yawRad: number): void;
  clearInputBuffer(): void;
  isAttackActive(): boolean;
  getActiveAttackDefinition(): AttackDefinition | null;
}

const DEFAULT_STATS: CombatStatsProfile = {
  vit: 0,
  end: 0,
  str: 0,
  will: 0,
  weaponUpgradeLevel: 0,
  lightDamageBonusPct: 0,
  heavyDamageBonusPct: 0,
  poiseDamageBonusPct: 0,
  skillDamageBonusPct: 0,
  dodgeStaminaCostReduction: 0,
  resonanceOnHitBonus: 0,
  skillResonanceCostReduction: 0,
  relicDamageMultiplier: 1,
  unlockedSkills: [],
};

export function createCombatStateMachine(
  options: CombatStateMachineOptions = {},
): CombatStateMachine {
  const data =
    options.attacks && options.skills && options.items && options.tuning
      ? null
      : loadValidatedData().bundle;

  const attacksCatalog = options.attacks ?? data!.attacks;
  const skillsCatalog = options.skills ?? data!.skills;
  const itemsCatalog = options.items ?? data!.items;
  const tuning = options.tuning ?? data!.combatTuning;

  const entityId = options.entityId ?? tuning.hero.id;
  const attackMap = new Map<string, AttackDefinition>();
  const timelineMap = new Map<string, AttackTimelineTicks>();

  for (const atk of attacksCatalog.attacks) {
    attackMap.set(atk.id, atk);
    timelineMap.set(
      atk.id,
      buildAttackTimelineTicks(
        atk,
        tuning.combat.dodgeCancelRecoveryWindowMs,
        tuning.combat.comboInputWindowMs,
      ),
    );
  }

  const starterWeapon = itemsCatalog.items.find((i) => i.id === 'sword-ashen');
  const weaponBaseDamage = starterWeapon?.modifiers.baseDamage ?? 18;

  const dodgeStartupTicks = Math.max(1, msToTicks(tuning.combat.dodge.startupMs));
  const dodgeIframeTicks = Math.max(1, msToTicks(tuning.combat.dodge.activeIframeMs));
  const dodgeRecoveryTicks = Math.max(1, msToTicks(tuning.combat.dodge.recoveryMs));
  const dodgeTotalTicks = dodgeStartupTicks + dodgeIframeTicks + dodgeRecoveryTicks;

  const parryStartupTicks = Math.max(1, msToTicks(tuning.combat.parry.startupMs));
  const parryActiveTicks = Math.max(1, msToTicks(tuning.combat.parry.activeMs));
  const parryRecoveryTicks = Math.max(1, msToTicks(tuning.combat.parry.recoveryMs));
  const parryTotalTicks = parryStartupTicks + parryActiveTicks + parryRecoveryTicks;

  const healStartupTicks = Math.max(1, msToTicks(tuning.combat.heal.startupMs));
  const healActiveTicks = Math.max(1, msToTicks(tuning.combat.heal.activeMs));
  const healRecoveryTicks = Math.max(1, msToTicks(tuning.combat.heal.recoveryMs));
  const healTotalTicks = healStartupTicks + healActiveTicks + healRecoveryTicks;

  const regenDelayTicks = msToTicks(tuning.combat.staminaRegenDelayMs);
  const maxAimAssistRad = (tuning.combat.startupAimAssistDeg * Math.PI) / 180;

  let stats: CombatStatsProfile = { ...DEFAULT_STATS, ...options.initialStats };

  function computeMaxHp(): number {
    return tuning.hero.baseHp + tuning.hero.hpPerVit * Math.max(0, stats.vit);
  }

  function computeMaxStamina(): number {
    return tuning.hero.baseStamina + tuning.hero.staminaPerEnd * Math.max(0, stats.end);
  }

  let state: CombatActionState = 'idle';
  let hp = computeMaxHp();
  let stamina = computeMaxStamina();
  let resonance = 0;

  let activeAttackId: string | null = null;
  let activeTimeline: AttackTimelineTicks | null = null;
  let attackInstanceId: string | null = null;
  let attackInstanceCounter = 0;
  let comboStep: 0 | 1 | 2 | 3 = 0;

  let stateTick = 0;
  let stateTotalTicks = 0;
  let facingYawRad = normalizeAngleRad(options.initialYawRad ?? 0);
  let attackStartYawRad = facingYawRad;
  let lockedAttackYawRad: number | null = null;

  let hitStopTicksRemaining = 0;
  let staminaRegenDelayTicksRemaining = 0;
  let healSubState = false;

  const hitTargetIds = new Set<string>();
  const inputBuffer: InputBuffer = createInputBuffer();

  function clearAttackTracking(): void {
    activeAttackId = null;
    activeTimeline = null;
    attackInstanceId = null;
    lockedAttackYawRad = null;
    hitTargetIds.clear();
  }

  function spendStaminaInternal(cost: number): boolean {
    if (cost <= 0) {
      return true;
    }
    if (stamina < cost - 1e-6) {
      return false;
    }
    stamina = Math.max(0, stamina - cost);
    staminaRegenDelayTicksRemaining = regenDelayTicks;
    return true;
  }

  function computeInitialStartupYaw(
    actorPos: Vec3,
    lockOnPos: Vec3 | null,
    desiredMoveYawRad: number | null,
  ): number {
    if (lockOnPos) {
      const dx = lockOnPos.x - actorPos.x;
      const dz = lockOnPos.z - actorPos.z;
      if (Math.hypot(dx, dz) > 1e-4) {
        const targetYaw = Math.atan2(dx, dz);
        return clampAngleDeltaRad(facingYawRad, targetYaw, maxAimAssistRad);
      }
    }
    if (desiredMoveYawRad !== null && Number.isFinite(desiredMoveYawRad)) {
      return normalizeAngleRad(desiredMoveYawRad);
    }
    return facingYawRad;
  }

  function tryStartAttack(
    attackId: string,
    nextComboStep: 0 | 1 | 2 | 3,
    actorPos: Vec3,
    lockOnPos: Vec3 | null,
    desiredMoveYawRad: number | null,
    resonanceCost = 0,
  ): boolean {
    const atk = attackMap.get(attackId);
    const timeline = timelineMap.get(attackId);
    if (!atk || !timeline) {
      return false;
    }
    if (resonance < resonanceCost) {
      return false;
    }
    if (!spendStaminaInternal(atk.staminaCost)) {
      return false;
    }
    resonance = Math.max(0, resonance - resonanceCost);

    attackInstanceCounter += 1;
    activeAttackId = atk.id;
    activeTimeline = timeline;
    attackInstanceId = `${entityId}-atk-${attackInstanceCounter}`;
    comboStep = nextComboStep;
    hitTargetIds.clear();

    attackStartYawRad = facingYawRad;
    facingYawRad = computeInitialStartupYaw(actorPos, lockOnPos, desiredMoveYawRad);
    lockedAttackYawRad = null;

    state = 'attack_startup';
    healSubState = false;
    stateTick = 1;
    stateTotalTicks = timeline.startupTicks;
    return true;
  }

  function tryStartDodge(desiredMoveYawRad: number | null): boolean {
    const costReduction = Math.max(0, stats.dodgeStaminaCostReduction ?? 0);
    const dodgeCost = Math.max(0, tuning.combat.dodge.staminaCost - costReduction);
    if (!spendStaminaInternal(dodgeCost)) {
      return false;
    }

    clearAttackTracking();
    comboStep = 0;
    healSubState = false;
    if (desiredMoveYawRad !== null && Number.isFinite(desiredMoveYawRad)) {
      facingYawRad = normalizeAngleRad(desiredMoveYawRad);
    }
    state = 'dodge';
    stateTick = 1;
    stateTotalTicks = dodgeTotalTicks;
    return true;
  }

  function tryStartParry(): boolean {
    if (!spendStaminaInternal(tuning.combat.parry.staminaCost)) {
      return false;
    }

    clearAttackTracking();
    comboStep = 0;
    healSubState = false;
    state = 'parry';
    stateTick = 1;
    stateTotalTicks = parryTotalTicks;
    return true;
  }

  function tryStartHeal(): boolean {
    clearAttackTracking();
    comboStep = 0;
    healSubState = true;
    state = 'interact';
    stateTick = 1;
    stateTotalTicks = healTotalTicks;
    return true;
  }

  function canDodgeCancelNow(): boolean {
    if (state !== 'attack_recovery' || activeTimeline === null) {
      return false;
    }
    const ticksRemainingAfterThis = activeTimeline.recoveryTicks - stateTick;
    return ticksRemainingAfterThis < activeTimeline.dodgeCancelWindowTicks;
  }

  function canQueueComboNow(): boolean {
    if (state !== 'attack_recovery' || activeTimeline === null) {
      return false;
    }
    if (comboStep !== 1 && comboStep !== 2) {
      return false;
    }
    const ticksRemainingAfterThis = activeTimeline.recoveryTicks - stateTick;
    return ticksRemainingAfterThis < activeTimeline.comboInputWindowTicks;
  }

  function tryExecuteBufferedOrNewAction(
    action: CombatBufferedActionId,
    input: CombatActorStepInput,
  ): boolean {
    switch (action) {
      case 'lightAttack': {
        const nextStep: 1 | 2 | 3 = comboStep === 1 ? 2 : comboStep === 2 ? 3 : 1;
        const nextId = LIGHT_COMBO_CHAIN[nextStep - 1] ?? 'player-light-1';
        return tryStartAttack(
          nextId,
          nextStep,
          input.actorPosition,
          input.lockOnTargetPosition,
          input.desiredMoveYawRad,
        );
      }
      case 'heavyAttack':
        return tryStartAttack(
          'player-heavy',
          0,
          input.actorPosition,
          input.lockOnTargetPosition,
          input.desiredMoveYawRad,
        );
      case 'dodge':
        return tryStartDodge(input.desiredMoveYawRad);
      case 'parry':
        return tryStartParry();
      case 'skill1': {
        if (!stats.unlockedSkills?.includes('ashen-strike')) {
          return false;
        }
        const skill = skillsCatalog.activeSkills.find((s) => s.id === 'ashen-strike');
        if (!skill) return false;
        const cost = Math.max(
          0,
          skill.resonanceCost - Math.max(0, stats.skillResonanceCostReduction ?? 0),
        );
        return tryStartAttack(
          skill.attackId,
          0,
          input.actorPosition,
          input.lockOnTargetPosition,
          input.desiredMoveYawRad,
          cost,
        );
      }
      case 'skill2': {
        if (!stats.unlockedSkills?.includes('ember-shield')) {
          return false;
        }
        const skill = skillsCatalog.activeSkills.find((s) => s.id === 'ember-shield');
        if (!skill) return false;
        const cost = Math.max(
          0,
          skill.resonanceCost - Math.max(0, stats.skillResonanceCostReduction ?? 0),
        );
        return tryStartAttack(
          skill.attackId,
          0,
          input.actorPosition,
          input.lockOnTargetPosition,
          input.desiredMoveYawRad,
          cost,
        );
      }
      case 'heal':
        return tryStartHeal();
    }
  }

  function getAttackPhase(): AttackWindowPhase | null {
    if (state === 'attack_startup') return 'startup';
    if (state === 'attack_active') return 'active';
    if (state === 'attack_recovery') return 'recovery';
    return null;
  }

  function isMovementLocked(): boolean {
    return (
      state === 'attack_startup' ||
      state === 'attack_active' ||
      state === 'attack_recovery' ||
      state === 'dodge' ||
      state === 'parry' ||
      state === 'stagger' ||
      state === 'dead' ||
      state === 'interact'
    );
  }

  function isInvulnerable(): boolean {
    if (state === 'dead') {
      return true;
    }
    if (state !== 'dodge') {
      return false;
    }
    return stateTick > dodgeStartupTicks && stateTick <= dodgeStartupTicks + dodgeIframeTicks;
  }

  function buildSnapshot(): CombatActorSnapshot {
    const normalizedActionTime =
      stateTotalTicks > 0 ? Math.min(1, Math.max(0, stateTick / stateTotalTicks)) : 0;

    return {
      entityId,
      state,
      hp,
      maxHp: computeMaxHp(),
      stamina,
      maxStamina: computeMaxStamina(),
      resonance,
      maxResonance: tuning.combat.resonance.max,
      activeAttackId,
      attackInstanceId,
      attackPhase: getAttackPhase(),
      comboStep,
      stateTick,
      stateTotalTicks,
      normalizedActionTime,
      facingYawRad,
      lockedAttackYawRad,
      hitStopTicksRemaining,
      staminaRegenDelayTicksRemaining,
      canDodgeCancel: canDodgeCancelNow(),
      canQueueCombo: canQueueComboNow(),
      movementLocked: isMovementLocked(),
      invulnerable: isInvulnerable(),
      guarding: state === 'guard',
      pendingBufferedAction: inputBuffer.peek()?.action ?? null,
      hitTargetIds: [...hitTargetIds],
    };
  }

  function queueLatestInput(input: CombatActorStepInput): void {
    const p = input.pressedActions;
    // Deterministic priority if multiple pressed on same tick
    const candidates: readonly [boolean | undefined, CombatBufferedActionId][] = [
      [p.dodge, 'dodge'],
      [p.parry, 'parry'],
      [p.skill1, 'skill1'],
      [p.skill2, 'skill2'],
      [p.heavyAttack, 'heavyAttack'],
      [p.lightAttack, 'lightAttack'],
      [p.heal, 'heal'],
    ];
    for (const [isPressed, actionId] of candidates) {
      if (isPressed) {
        inputBuffer.queue(actionId, input.monotonicMs, input.tick);
        break;
      }
    }
  }

  function updateStartupAimAssist(input: CombatActorStepInput): void {
    if (state !== 'attack_startup' || !input.lockOnTargetPosition) {
      return;
    }
    const dx = input.lockOnTargetPosition.x - input.actorPosition.x;
    const dz = input.lockOnTargetPosition.z - input.actorPosition.z;
    if (Math.hypot(dx, dz) > 1e-4) {
      const targetYaw = Math.atan2(dx, dz);
      facingYawRad = clampAngleDeltaRad(attackStartYawRad, targetYaw, maxAimAssistRad);
    }
  }

  function resolveLocomotionState(input: CombatActorStepInput): void {
    if (input.guardHeld) {
      state = 'guard';
      stateTick = 0;
      stateTotalTicks = 0;
      return;
    }

    if (input.moveMagnitude > 1e-4) {
      if (input.sprintHeld && stamina > 0) {
        const sprintCost = tuning.combat.sprintStaminaPerSec * FIXED_DT_SEC;
        stamina = Math.max(0, stamina - sprintCost);
        staminaRegenDelayTicksRemaining = regenDelayTicks;
        if (stamina > 0) {
          state = 'sprint';
          stateTick = 0;
          stateTotalTicks = 0;
          return;
        }
      }
      state = 'move';
      stateTick = 0;
      stateTotalTicks = 0;
      return;
    }

    state = 'idle';
    stateTick = 0;
    stateTotalTicks = 0;
  }

  return {
    entityId,

    step(input: CombatActorStepInput): CombatActorSnapshot {
      if (state === 'dead') {
        inputBuffer.clear();
        return buildSnapshot();
      }

      if (input.paused) {
        inputBuffer.clear();
        return buildSnapshot();
      }

      // Queue inputs even during hit-stop using monotonic timestamp
      queueLatestInput(input);

      if (hitStopTicksRemaining > 0) {
        hitStopTicksRemaining -= 1;
        return buildSnapshot();
      }

      // Advance stamina regen delay
      if (staminaRegenDelayTicksRemaining > 0) {
        staminaRegenDelayTicksRemaining -= 1;
      }

      // 1. Advance active timed states
      if (state === 'attack_startup' && activeTimeline !== null) {
        if (stateTick >= activeTimeline.startupTicks) {
          // Transition startup -> active and lock attack direction
          lockedAttackYawRad = facingYawRad;
          state = 'attack_active';
          stateTick = 1;
          stateTotalTicks = activeTimeline.activeTicks;
        } else {
          stateTick += 1;
          updateStartupAimAssist(input);
        }
      } else if (state === 'attack_active' && activeTimeline !== null) {
        if (stateTick >= activeTimeline.activeTicks) {
          state = 'attack_recovery';
          stateTick = 1;
          stateTotalTicks = activeTimeline.recoveryTicks;
        } else {
          stateTick += 1;
        }
      } else if (state === 'attack_recovery' && activeTimeline !== null) {
        if (stateTick >= activeTimeline.recoveryTicks) {
          // Recovery completed: check buffered combo / follow-up
          const allowedAfterRecovery: CombatBufferedActionId[] =
            comboStep === 1 || comboStep === 2
              ? ['dodge', 'parry', 'lightAttack', 'heavyAttack', 'skill1', 'skill2', 'heal']
              : ['dodge', 'parry', 'heavyAttack', 'skill1', 'skill2', 'heal', 'lightAttack'];

          const nextBuffered = inputBuffer.consumeIfValid(
            allowedAfterRecovery,
            input.monotonicMs,
            input.tick,
          );

          clearAttackTracking();
          if (nextBuffered === 'lightAttack') {
            if (!tryExecuteBufferedOrNewAction('lightAttack', input)) {
              comboStep = 0;
              resolveLocomotionState(input);
            }
          } else if (nextBuffered !== null) {
            comboStep = 0;
            if (!tryExecuteBufferedOrNewAction(nextBuffered, input)) {
              resolveLocomotionState(input);
            }
          } else {
            comboStep = 0;
            resolveLocomotionState(input);
          }
        } else {
          stateTick += 1;
          // Check dodge cancel ONLY in final 100ms of recovery
          if (canDodgeCancelNow()) {
            const dodgeAction = inputBuffer.consumeIfValid(
              ['dodge'],
              input.monotonicMs,
              input.tick,
            );
            if (dodgeAction === 'dodge') {
              tryStartDodge(input.desiredMoveYawRad);
            }
          }
        }
      } else if (
        state === 'dodge' ||
        state === 'parry' ||
        state === 'stagger' ||
        state === 'interact'
      ) {
        if (stateTick >= stateTotalTicks) {
          healSubState = false;
          const postAction = inputBuffer.consumeIfValid(
            ['dodge', 'parry', 'lightAttack', 'heavyAttack', 'skill1', 'skill2', 'heal'],
            input.monotonicMs,
            input.tick,
          );
          if (postAction !== null && tryExecuteBufferedOrNewAction(postAction, input)) {
            return buildSnapshot();
          }
          resolveLocomotionState(input);
        } else {
          stateTick += 1;
        }
      } else {
        // Free states: idle | move | sprint | guard
        if (input.pressedActions.interact) {
          comboStep = 0;
          healSubState = false;
          state = 'interact';
          stateTick = 1;
          stateTotalTicks = 1;
          return buildSnapshot();
        }

        const buffered = inputBuffer.consumeIfValid(
          ['dodge', 'parry', 'skill1', 'skill2', 'heavyAttack', 'lightAttack', 'heal'],
          input.monotonicMs,
          input.tick,
        );

        let started = false;
        if (buffered !== null) {
          comboStep = 0;
          started = tryExecuteBufferedOrNewAction(buffered, input);
        }

        if (!started) {
          if (input.lockOnTargetPosition) {
            const dx = input.lockOnTargetPosition.x - input.actorPosition.x;
            const dz = input.lockOnTargetPosition.z - input.actorPosition.z;
            if (Math.hypot(dx, dz) > 1e-4) {
              facingYawRad = normalizeAngleRad(Math.atan2(dx, dz));
            }
          } else if (
            input.desiredMoveYawRad !== null &&
            Number.isFinite(input.desiredMoveYawRad) &&
            !input.guardHeld
          ) {
            facingYawRad = normalizeAngleRad(input.desiredMoveYawRad);
          }
          resolveLocomotionState(input);
        }
      }

      // Stamina regeneration when idle or moving (never during guard, attack, dodge, parry, stagger, dead, sprint)
      if (
        (state === 'idle' || state === 'move' || (state === 'interact' && !healSubState)) &&
        staminaRegenDelayTicksRemaining === 0
      ) {
        const maxStam = computeMaxStamina();
        stamina = Math.min(maxStam, stamina + tuning.combat.staminaRegenPerSec * FIXED_DT_SEC);
      }

      return buildSnapshot();
    },

    getSnapshot(): CombatActorSnapshot {
      return buildSnapshot();
    },

    getTimeline(attackId: string): AttackTimelineTicks | null {
      return timelineMap.get(attackId) ?? null;
    },

    recordHitLanded(targetId: string, targetDefense: number, killed = false): CombatHitResult {
      if (state !== 'attack_active' || activeAttackId === null || attackInstanceId === null) {
        return {
          accepted: false,
          reason: 'not-active',
          attackInstanceId,
          targetId,
          damage: 0,
          poiseDamage: 0,
          resonanceGained: 0,
        };
      }
      if (!targetId || targetId === entityId) {
        return {
          accepted: false,
          reason: 'invalid-target',
          attackInstanceId,
          targetId,
          damage: 0,
          poiseDamage: 0,
          resonanceGained: 0,
        };
      }
      if (hitTargetIds.has(targetId)) {
        return {
          accepted: false,
          reason: 'duplicate-target',
          attackInstanceId,
          targetId,
          damage: 0,
          poiseDamage: 0,
          resonanceGained: 0,
        };
      }

      const atk = attackMap.get(activeAttackId);
      if (!atk) {
        return {
          accepted: false,
          reason: 'not-active',
          attackInstanceId,
          targetId,
          damage: 0,
          poiseDamage: 0,
          resonanceGained: 0,
        };
      }

      hitTargetIds.add(targetId);

      let skillBonusMultiplier = 1;
      if (activeAttackId.startsWith('player-light')) {
        skillBonusMultiplier = 1 + Math.max(0, stats.lightDamageBonusPct ?? 0) / 100;
      } else if (activeAttackId === 'player-heavy') {
        skillBonusMultiplier = 1 + Math.max(0, stats.heavyDamageBonusPct ?? 0) / 100;
      } else if (activeAttackId === 'player-ashen-strike') {
        const willFactor = 1 + tuning.hero.skillDamagePerWill * Math.max(0, stats.will);
        const ashFactor = 1 + Math.max(0, stats.skillDamageBonusPct ?? 0) / 100;
        skillBonusMultiplier = willFactor * ashFactor;
      }

      const damage = calculateDeterministicDamage(
        {
          weaponBaseDamage,
          str: stats.str,
          weaponUpgradeLevel: stats.weaponUpgradeLevel,
          attackMultiplier: atk.damageMultiplier,
          targetDefense,
          ...(stats.relicDamageMultiplier !== undefined
            ? { relicModifier: stats.relicDamageMultiplier }
            : {}),
          skillBonusMultiplier,
        },
        tuning,
      );

      const poiseDamage = calculatePoiseDamage(atk.poiseDamage, stats.poiseDamageBonusPct ?? 0);

      let resonanceGained = 0;
      if (damage > 0) {
        const onHitGain =
          tuning.combat.resonance.gainOnHit + Math.max(0, stats.resonanceOnHitBonus ?? 0);
        const onKillGain = killed ? tuning.combat.resonance.gainOnKill : 0;
        const prevResonance = resonance;
        resonance = Math.min(tuning.combat.resonance.max, resonance + onHitGain + onKillGain);
        resonanceGained = resonance - prevResonance;
      }

      return {
        accepted: true,
        reason: 'ok',
        attackInstanceId,
        targetId,
        damage,
        poiseDamage,
        resonanceGained,
      };
    },

    applyHitStop(durationMs: number): void {
      if (durationMs <= 0) return;
      const ticks = msToTicks(durationMs);
      hitStopTicksRemaining = Math.max(hitStopTicksRemaining, ticks);
    },

    applyHitStopTicks(ticks: number): void {
      if (ticks <= 0 || !Number.isFinite(ticks)) return;
      hitStopTicksRemaining = Math.max(hitStopTicksRemaining, Math.ceil(ticks));
    },

    triggerStagger(durationMs: number): void {
      if (state === 'dead') {
        return;
      }
      clearAttackTracking();
      comboStep = 0;
      healSubState = false;
      hitStopTicksRemaining = 0;
      inputBuffer.clear();
      state = 'stagger';
      stateTick = 1;
      stateTotalTicks = Math.max(1, msToTicks(durationMs));
    },

    triggerDeath(): void {
      clearAttackTracking();
      comboStep = 0;
      healSubState = false;
      hitStopTicksRemaining = 0;
      inputBuffer.clear();
      hp = 0;
      resonance = 0;
      state = 'dead';
      stateTick = 0;
      stateTotalTicks = 0;
    },

    startInteract(durationTicks = 1): boolean {
      if (state === 'dead' || state === 'stagger') {
        return false;
      }
      clearAttackTracking();
      comboStep = 0;
      healSubState = false;
      state = 'interact';
      stateTick = 1;
      stateTotalTicks = Math.max(1, Math.floor(durationTicks));
      return true;
    },

    startRiposte(
      _monotonicMs: number,
      _currentTick: number,
      actorPos: Vec3,
      targetPos: Vec3 | null,
    ): boolean {
      if (state === 'dead' || state === 'stagger') {
        return false;
      }
      clearAttackTracking();
      comboStep = 0;
      return tryStartAttack('player-riposte', 0, actorPos, targetPos, null);
    },

    spendStamina(amount: number): boolean {
      return spendStaminaInternal(amount);
    },

    grantResonance(amount: number): number {
      if (state === 'dead' || amount <= 0 || !Number.isFinite(amount)) {
        return 0;
      }
      const prev = resonance;
      resonance = Math.min(tuning.combat.resonance.max, resonance + amount);
      return resonance - prev;
    },

    resetOnShrineRest(): void {
      clearAttackTracking();
      comboStep = 0;
      healSubState = false;
      hitStopTicksRemaining = 0;
      inputBuffer.clear();
      hp = computeMaxHp();
      stamina = computeMaxStamina();
      staminaRegenDelayTicksRemaining = 0;
      resonance = 0;
      state = 'idle';
      stateTick = 0;
      stateTotalTicks = 0;
    },

    updateStats(nextStats: CombatStatsProfile): void {
      stats = { ...DEFAULT_STATS, ...nextStats };
      hp = Math.min(hp, computeMaxHp());
      stamina = Math.min(stamina, computeMaxStamina());
    },

    setFacingYaw(yawRad: number): void {
      if (Number.isFinite(yawRad) && state !== 'attack_active' && state !== 'attack_recovery') {
        facingYawRad = normalizeAngleRad(yawRad);
      }
    },

    clearInputBuffer(): void {
      inputBuffer.clear();
    },

    isAttackActive(): boolean {
      return state === 'attack_active';
    },

    getActiveAttackDefinition(): AttackDefinition | null {
      if (activeAttackId === null) {
        return null;
      }
      return attackMap.get(activeAttackId) ?? null;
    },
  };
}
