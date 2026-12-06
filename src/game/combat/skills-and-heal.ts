import { msToTicks } from '../../core/clock/simulation-clock';
import {
  loadValidatedData,
  type ActiveSkillDefinition,
  type CombatTuningCatalog,
  type SkillsCatalog,
} from '../../data';

let cachedBundle: {
  readonly skills: SkillsCatalog;
  readonly combatTuning: CombatTuningCatalog;
} | null = null;

function resolveDefaults(
  explicitTuning?: CombatTuningCatalog,
  explicitSkills?: SkillsCatalog,
): { readonly skills: SkillsCatalog; readonly tuning: CombatTuningCatalog } {
  if (explicitTuning && explicitSkills) {
    return { skills: explicitSkills, tuning: explicitTuning };
  }
  if (!cachedBundle) {
    const bundle = loadValidatedData().bundle;
    cachedBundle = { skills: bundle.skills, combatTuning: bundle.combatTuning };
  }
  return {
    skills: explicitSkills ?? cachedBundle.skills,
    tuning: explicitTuning ?? cachedBundle.combatTuning,
  };
}

// ---------- Ember Shield Tracker ----------

export interface EmberShieldState {
  readonly active: boolean;
  readonly absorbRemaining: number;
  readonly remainingTicks: number;
}

export interface EmberShieldAbsorbResult {
  readonly damageAfterShield: number;
  readonly absorbed: number;
  readonly remainingAbsorb: number;
}

export interface EmberShieldTracker {
  activate(absorbAmount?: number, durationMs?: number): EmberShieldState;
  stepTick(): EmberShieldState;
  absorbDamage(rawDamage: number): EmberShieldAbsorbResult;
  clear(): void;
  getState(): EmberShieldState;
}

export function createEmberShieldTracker(
  tuning?: CombatTuningCatalog,
  skills?: SkillsCatalog,
): EmberShieldTracker {
  const { skills: skillsCat } = resolveDefaults(tuning, skills);
  const emberSkill = skillsCat.activeSkills.find((s) => s.id === 'ember-shield');
  const defaultAbsorb = emberSkill?.absorbAmount ?? 35;
  const defaultDurationMs = emberSkill?.durationMs ?? 4000;

  let active = false;
  let absorbRemaining = 0;
  let remainingTicks = 0;

  function snapshot(): EmberShieldState {
    return {
      active,
      absorbRemaining,
      remainingTicks,
    };
  }

  return {
    activate(absorbAmount?: number, durationMs?: number): EmberShieldState {
      const safeAbsorb =
        absorbAmount !== undefined && Number.isFinite(absorbAmount) && absorbAmount > 0
          ? absorbAmount
          : defaultAbsorb;
      const safeDurationMs =
        durationMs !== undefined && Number.isFinite(durationMs) && durationMs > 0
          ? durationMs
          : defaultDurationMs;

      active = true;
      absorbRemaining = safeAbsorb;
      remainingTicks = Math.max(1, msToTicks(safeDurationMs));
      return snapshot();
    },

    stepTick(): EmberShieldState {
      if (!active) {
        return snapshot();
      }
      remainingTicks -= 1;
      if (remainingTicks <= 0 || absorbRemaining <= 0) {
        active = false;
        absorbRemaining = 0;
        remainingTicks = 0;
      }
      return snapshot();
    },

    absorbDamage(rawDamage: number): EmberShieldAbsorbResult {
      const safeRaw = Number.isFinite(rawDamage) && rawDamage > 0 ? rawDamage : 0;
      if (!active || absorbRemaining <= 0 || safeRaw <= 0) {
        return {
          damageAfterShield: safeRaw,
          absorbed: 0,
          remainingAbsorb: absorbRemaining,
        };
      }
      const absorbed = Math.min(absorbRemaining, safeRaw);
      absorbRemaining -= absorbed;
      if (absorbRemaining <= 0) {
        absorbRemaining = 0;
        remainingTicks = 0;
        active = false;
      }
      return {
        damageAfterShield: safeRaw - absorbed,
        absorbed,
        remainingAbsorb: absorbRemaining,
      };
    },

    clear(): void {
      active = false;
      absorbRemaining = 0;
      remainingTicks = 0;
    },

    getState(): EmberShieldState {
      return snapshot();
    },
  };
}

// ---------- Flask & Balm Heal Atomicity ----------

export type HealConsumableKind = 'heal-flask' | 'heal-balm';

export interface HealStartResult {
  readonly started: boolean;
  readonly reason: 'ok' | 'already-healing' | 'no-charges';
  readonly kind: HealConsumableKind | null;
  readonly actionInstanceId: number;
}

export interface HealTickResult {
  readonly inProgress: boolean;
  readonly healApplied: boolean;
  readonly hpRestored: number;
  readonly newHp: number;
  readonly consumedKind: HealConsumableKind | null;
  readonly completed: boolean;
}

export interface FlaskHealState {
  readonly flaskCharges: number;
  readonly maxFlaskCharges: number;
  readonly balmCharges: number;
  readonly inProgress: boolean;
  readonly activeKind: HealConsumableKind | null;
  readonly currentTick: number;
  readonly startupTicks: number;
  readonly activeTicks: number;
  readonly recoveryTicks: number;
  readonly totalTicks: number;
  readonly healApplyTick: number;
  readonly actionInstanceId: number;
}

export interface FlaskHealController {
  startHeal(kind?: HealConsumableKind, healAmountBonusFlat?: number): HealStartResult;
  stepTick(currentHp: number, maxHp: number): HealTickResult;
  interrupt(): void;
  refillAll(): void;
  setFlaskCharges(charges: number): void;
  setBalmCharges(charges: number): void;
  getState(): FlaskHealState;
}

export function createFlaskHealController(
  maxCharges?: number,
  tuning?: CombatTuningCatalog,
): FlaskHealController {
  const { tuning: resolvedTuning } = resolveDefaults(tuning);
  const healCfg = resolvedTuning.combat.heal;
  const maxFlaskCharges =
    maxCharges !== undefined && Number.isInteger(maxCharges) && maxCharges > 0
      ? maxCharges
      : healCfg.flaskMaxCharges;

  const startupTicks = Math.max(1, msToTicks(healCfg.startupMs));
  const activeTicks = Math.max(1, msToTicks(healCfg.activeMs));
  const recoveryTicks = Math.max(1, msToTicks(healCfg.recoveryMs));
  const totalTicks = startupTicks + activeTicks + recoveryTicks;
  const healApplyTick = startupTicks + 1;

  let flaskCharges = maxFlaskCharges;
  let balmCharges = 0;
  let inProgress = false;
  let activeKind: HealConsumableKind | null = null;
  let currentTick = 0;
  let actionInstanceId = 0;
  let appliedInCurrentInstance = false;
  let activeHealBonusFlat = 0;

  return {
    startHeal(kind: HealConsumableKind = 'heal-flask', healAmountBonusFlat = 0): HealStartResult {
      if (inProgress) {
        return {
          started: false,
          reason: 'already-healing',
          kind: activeKind,
          actionInstanceId,
        };
      }

      const available = kind === 'heal-flask' ? flaskCharges : balmCharges;
      if (available <= 0) {
        return {
          started: false,
          reason: 'no-charges',
          kind: null,
          actionInstanceId,
        };
      }

      actionInstanceId += 1;
      inProgress = true;
      activeKind = kind;
      currentTick = 0;
      appliedInCurrentInstance = false;
      activeHealBonusFlat =
        Number.isFinite(healAmountBonusFlat) && healAmountBonusFlat > 0 ? healAmountBonusFlat : 0;

      return {
        started: true,
        reason: 'ok',
        kind,
        actionInstanceId,
      };
    },

    stepTick(currentHp: number, maxHp: number): HealTickResult {
      const safeHp = Number.isFinite(currentHp) ? Math.max(0, currentHp) : 0;
      const safeMaxHp = Number.isFinite(maxHp) ? Math.max(1, maxHp) : 100;

      if (!inProgress || activeKind === null) {
        return {
          inProgress: false,
          healApplied: false,
          hpRestored: 0,
          newHp: safeHp,
          consumedKind: null,
          completed: false,
        };
      }

      currentTick += 1;
      let healApplied = false;
      let hpRestored = 0;
      let newHp = safeHp;
      let consumedKind: HealConsumableKind | null = null;

      if (currentTick === healApplyTick && !appliedInCurrentInstance) {
        appliedInCurrentInstance = true;
        if (activeKind === 'heal-flask' && flaskCharges > 0) {
          flaskCharges -= 1;
          consumedKind = 'heal-flask';
          const amount = healCfg.flaskHealAmount + activeHealBonusFlat;
          newHp = Math.min(safeMaxHp, safeHp + amount);
          hpRestored = Math.max(0, newHp - safeHp);
          healApplied = true;
        } else if (activeKind === 'heal-balm' && balmCharges > 0) {
          balmCharges -= 1;
          consumedKind = 'heal-balm';
          const amount = healCfg.balmHealAmount + activeHealBonusFlat;
          newHp = Math.min(safeMaxHp, safeHp + amount);
          hpRestored = Math.max(0, newHp - safeHp);
          healApplied = true;
        }
      }

      let completed = false;
      if (currentTick >= totalTicks) {
        inProgress = false;
        activeKind = null;
        currentTick = 0;
        appliedInCurrentInstance = false;
        activeHealBonusFlat = 0;
        completed = true;
      }

      return {
        inProgress,
        healApplied,
        hpRestored,
        newHp,
        consumedKind,
        completed,
      };
    },

    interrupt(): void {
      inProgress = false;
      activeKind = null;
      currentTick = 0;
      appliedInCurrentInstance = false;
      activeHealBonusFlat = 0;
    },

    refillAll(): void {
      flaskCharges = maxFlaskCharges;
    },

    setFlaskCharges(charges: number): void {
      if (Number.isFinite(charges)) {
        flaskCharges = Math.max(0, Math.min(maxFlaskCharges, Math.floor(charges)));
      }
    },

    setBalmCharges(charges: number): void {
      if (Number.isFinite(charges)) {
        balmCharges = Math.max(0, Math.floor(charges));
      }
    },

    getState(): FlaskHealState {
      return {
        flaskCharges,
        maxFlaskCharges,
        balmCharges,
        inProgress,
        activeKind,
        currentTick,
        startupTicks,
        activeTicks,
        recoveryTicks,
        totalTicks,
        healApplyTick,
        actionInstanceId,
      };
    },
  };
}

// ---------- Hit-Stop & Action Ack Latency Tracker ----------

export type HitStopKind = 'light' | 'heavy' | 'perfect-parry';

export interface HitStopController {
  trigger(kindOrMs: HitStopKind | number): number;
  consumeTick(): boolean;
  isFrozen(): boolean;
  getRemainingTicks(): number;
  getTotalFrozenTicks(): number;
  reset(): void;
}

export function createHitStopController(tuning?: CombatTuningCatalog): HitStopController {
  const { tuning: resolvedTuning } = resolveDefaults(tuning);
  const hitStopCfg = resolvedTuning.combat.hitStop;

  let remainingTicks = 0;
  let totalFrozenTicks = 0;

  return {
    trigger(kindOrMs: HitStopKind | number): number {
      let durationMs: number;
      if (typeof kindOrMs === 'number') {
        durationMs = Number.isFinite(kindOrMs) && kindOrMs > 0 ? kindOrMs : 0;
      } else if (kindOrMs === 'light') {
        durationMs = hitStopCfg.lightMs;
      } else if (kindOrMs === 'heavy') {
        durationMs = hitStopCfg.heavyMs;
      } else {
        durationMs = hitStopCfg.perfectParryMs;
      }

      const ticks = msToTicks(durationMs);
      if (ticks > remainingTicks) {
        remainingTicks = ticks;
      }
      return remainingTicks;
    },

    consumeTick(): boolean {
      if (remainingTicks <= 0) {
        return false;
      }
      remainingTicks -= 1;
      totalFrozenTicks += 1;
      return true;
    },

    isFrozen(): boolean {
      return remainingTicks > 0;
    },

    getRemainingTicks(): number {
      return remainingTicks;
    },

    getTotalFrozenTicks(): number {
      return totalFrozenTicks;
    },

    reset(): void {
      remainingTicks = 0;
    },
  };
}

export function computeActionAckLatencyMs(
  inputMonotonicMs: number,
  visibleFrameMs: number,
): number {
  if (!Number.isFinite(inputMonotonicMs) || !Number.isFinite(visibleFrameMs)) {
    return 0;
  }
  return Math.max(0, visibleFrameMs - inputMonotonicMs);
}

export interface ActionAckTracker {
  record(inputMonotonicMs: number, visibleFrameMs: number): number;
  getSampleCount(): number;
  getP95AckLatencyMs(): number;
  isWithinBudget(maxP95Ms?: number): boolean;
  clear(): void;
}

const MAX_ACK_SAMPLES = 512;

export function createActionAckTracker(): ActionAckTracker {
  const samples: number[] = [];

  return {
    record(inputMonotonicMs: number, visibleFrameMs: number): number {
      const latency = computeActionAckLatencyMs(inputMonotonicMs, visibleFrameMs);
      if (samples.length >= MAX_ACK_SAMPLES) {
        samples.shift();
      }
      samples.push(latency);
      return latency;
    },

    getSampleCount(): number {
      return samples.length;
    },

    getP95AckLatencyMs(): number {
      if (samples.length === 0) {
        return 0;
      }
      const sorted = [...samples].sort((a, b) => a - b);
      const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * 0.95) - 1));
      return sorted[index] ?? 0;
    },

    isWithinBudget(maxP95Ms = 100): boolean {
      return this.getP95AckLatencyMs() <= maxP95Ms;
    },

    clear(): void {
      samples.length = 0;
    },
  };
}

// ---------- Ashen Skill Activation ----------

export type AshenSkillId = 'ashen-strike' | 'ember-shield';

export interface ResolveAshenSkillInput {
  readonly skillId: AshenSkillId;
  readonly unlockedSkills: readonly string[];
  readonly currentStamina: number;
  readonly currentResonance: number;
  readonly willStat?: number;
  readonly skillDamageBonusPct?: number;
  readonly skillResonanceCostReduction?: number;
  readonly skillsCatalog?: SkillsCatalog;
  readonly tuning?: CombatTuningCatalog;
}

export type ResolveAshenSkillResult =
  | {
      readonly ok: true;
      readonly skillId: AshenSkillId;
      readonly definition: ActiveSkillDefinition;
      readonly attackId: string;
      readonly staminaCost: number;
      readonly resonanceCost: number;
      readonly remainingStamina: number;
      readonly remainingResonance: number;
      readonly damageMultiplier: number;
      readonly skillBonusMultiplier: number;
      readonly effectiveDamageMultiplier: number;
      readonly poiseDamage: number;
      readonly absorbAmount: number;
      readonly durationMs: number;
      readonly startupTicks: number;
      readonly activeTicks: number;
      readonly recoveryTicks: number;
    }
  | {
      readonly ok: false;
      readonly skillId: AshenSkillId;
      readonly reason:
        'UNKNOWN_SKILL' | 'LOCKED' | 'INSUFFICIENT_STAMINA' | 'INSUFFICIENT_RESONANCE';
      readonly staminaCost: number;
      readonly resonanceCost: number;
    };

export function resolveAshenSkillActivation(
  input: ResolveAshenSkillInput,
): ResolveAshenSkillResult {
  const { skills, tuning } = resolveDefaults(input.tuning, input.skillsCatalog);
  const skill = skills.activeSkills.find((s) => s.id === input.skillId);
  if (!skill) {
    return {
      ok: false,
      skillId: input.skillId,
      reason: 'UNKNOWN_SKILL',
      staminaCost: 0,
      resonanceCost: 0,
    };
  }

  const resonanceCost = Math.max(
    0,
    skill.resonanceCost - Math.max(0, input.skillResonanceCostReduction ?? 0),
  );
  const staminaCost = skill.staminaCost;

  const isUnlocked =
    input.unlockedSkills.includes(skill.id) || input.unlockedSkills.includes(skill.unlockNodeId);
  if (!isUnlocked) {
    return {
      ok: false,
      skillId: input.skillId,
      reason: 'LOCKED',
      staminaCost,
      resonanceCost,
    };
  }

  if (input.currentResonance < resonanceCost - 1e-6) {
    return {
      ok: false,
      skillId: input.skillId,
      reason: 'INSUFFICIENT_RESONANCE',
      staminaCost,
      resonanceCost,
    };
  }

  if (input.currentStamina < staminaCost - 1e-6) {
    return {
      ok: false,
      skillId: input.skillId,
      reason: 'INSUFFICIENT_STAMINA',
      staminaCost,
      resonanceCost,
    };
  }

  const safeWill = Math.max(0, input.willStat ?? 0);
  const safeSkillBonusPct = Math.max(0, input.skillDamageBonusPct ?? 0);
  const willMultiplier = 1 + tuning.hero.skillDamagePerWill * safeWill;
  const ashboundMultiplier = 1 + safeSkillBonusPct / 100;
  const skillBonusMultiplier = willMultiplier * ashboundMultiplier;

  return {
    ok: true,
    skillId: input.skillId,
    definition: skill,
    attackId: skill.attackId,
    staminaCost,
    resonanceCost,
    remainingStamina: Math.max(0, input.currentStamina - staminaCost),
    remainingResonance: Math.max(0, input.currentResonance - resonanceCost),
    damageMultiplier: skill.damageMultiplier,
    skillBonusMultiplier,
    effectiveDamageMultiplier: skill.damageMultiplier * skillBonusMultiplier,
    poiseDamage: skill.poiseDamage,
    absorbAmount: skill.absorbAmount,
    durationMs: skill.durationMs,
    startupTicks: Math.max(1, msToTicks(skill.startupMs)),
    activeTicks: Math.max(1, msToTicks(skill.activeMs)),
    recoveryTicks: Math.max(1, msToTicks(skill.recoveryMs)),
  };
}
