import type { WeaponSweepQuery } from '../../core/animation/pose-port';
import type { CombatBufferedActionId } from '../../core/input/input-types';
import type { Vec3 } from '../../core/physics/physics-port';

export type { WeaponSweepQuery };

export type CombatActionState =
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

export type AttackWindowPhase = 'startup' | 'active' | 'recovery';

export interface AttackTimelineTicks {
  readonly attackId: string;
  readonly startupTicks: number;
  readonly activeTicks: number;
  readonly recoveryTicks: number;
  readonly totalTicks: number;
  readonly dodgeCancelWindowTicks: number;
  readonly comboInputWindowTicks: number;
}

export interface HurtboxState {
  readonly entityId: string;
  readonly faction: 'player' | 'enemy';
  readonly center: Vec3;
  readonly radiusM: number;
  readonly halfHeightM: number;
  readonly invulnerable: boolean;
}

export interface SweepHitMatch {
  readonly targetId: string;
  readonly distanceM: number;
  readonly contactPoint: Vec3;
}

export interface SweepHitCheckResult {
  readonly attackInstanceId: string;
  readonly attackerId: string;
  readonly hits: readonly SweepHitMatch[];
  readonly skippedAlreadyHitIds: readonly string[];
  readonly skippedInvulnerableIds: readonly string[];
}

export interface CombatDamageInput {
  readonly weaponBaseDamage: number;
  readonly str: number;
  readonly weaponUpgradeLevel: number;
  readonly upgradeBonusDamage?: number;
  readonly attackMultiplier: number;
  readonly targetDefense: number;
  readonly relicModifier?: number;
  readonly skillBonusMultiplier?: number;
}

export interface CombatHitResult {
  readonly accepted: boolean;
  readonly reason: 'ok' | 'duplicate-target' | 'not-active' | 'invalid-target';
  readonly attackInstanceId: string | null;
  readonly targetId: string;
  readonly damage: number;
  readonly poiseDamage: number;
  readonly resonanceGained: number;
}

export interface CombatStatsProfile {
  readonly vit: number;
  readonly end: number;
  readonly str: number;
  readonly will: number;
  readonly weaponUpgradeLevel: number;
  readonly lightDamageBonusPct?: number;
  readonly heavyDamageBonusPct?: number;
  readonly poiseDamageBonusPct?: number;
  readonly skillDamageBonusPct?: number;
  readonly dodgeStaminaCostReduction?: number;
  readonly resonanceOnHitBonus?: number;
  readonly skillResonanceCostReduction?: number;
  readonly relicDamageMultiplier?: number;
  readonly unlockedSkills?: readonly ('ashen-strike' | 'ember-shield')[];
}

export interface CombatActorStepInput {
  readonly tick: number;
  readonly monotonicMs: number;
  readonly moveMagnitude: number;
  readonly desiredMoveYawRad: number | null;
  readonly sprintHeld: boolean;
  readonly guardHeld: boolean;
  readonly pressedActions: Readonly<{
    lightAttack?: boolean;
    heavyAttack?: boolean;
    dodge?: boolean;
    parry?: boolean;
    skill1?: boolean;
    skill2?: boolean;
    heal?: boolean;
    interact?: boolean;
  }>;
  readonly actorPosition: Vec3;
  readonly lockOnTargetPosition: Vec3 | null;
  readonly paused?: boolean;
}

export interface CombatActorSnapshot {
  readonly entityId: string;
  readonly state: CombatActionState;
  readonly hp: number;
  readonly maxHp: number;
  readonly stamina: number;
  readonly maxStamina: number;
  readonly resonance: number;
  readonly maxResonance: number;
  readonly activeAttackId: string | null;
  readonly attackInstanceId: string | null;
  readonly attackPhase: AttackWindowPhase | null;
  readonly comboStep: 0 | 1 | 2 | 3;
  readonly stateTick: number;
  readonly stateTotalTicks: number;
  readonly normalizedActionTime: number;
  readonly facingYawRad: number;
  readonly lockedAttackYawRad: number | null;
  readonly hitStopTicksRemaining: number;
  readonly staminaRegenDelayTicksRemaining: number;
  readonly canDodgeCancel: boolean;
  readonly canQueueCombo: boolean;
  readonly movementLocked: boolean;
  readonly invulnerable: boolean;
  readonly guarding: boolean;
  readonly pendingBufferedAction: CombatBufferedActionId | null;
  readonly hitTargetIds: readonly string[];
}
