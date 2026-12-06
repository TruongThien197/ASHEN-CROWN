import type { Vec3 } from '../../core/physics/physics-port';
import type { EnemyTier } from '../../data';

export type EnemyAiState =
  | 'sleep'
  | 'patrol'
  | 'detect'
  | 'chase'
  | 'strafe'
  | 'telegraph'
  | 'active'
  | 'recover'
  | 'stagger'
  | 'search'
  | 'return'
  | 'dead';

export interface WaypointNode {
  readonly id: string;
  readonly chunkId: string;
  readonly position: Vec3;
  readonly clearanceRadiusM: number;
  readonly neighborIds: readonly string[];
}

export interface WaypointGraph {
  readonly nodes: ReadonlyMap<string, WaypointNode>;
  readonly nodeList: readonly WaypointNode[];
}

export type EnvironmentLosFn = (
  origin: Vec3,
  dir: Vec3,
  maxDistM: number,
) => { readonly hit: boolean; readonly distanceM: number };

export interface EnemyAttackIntent {
  readonly attacking: boolean;
  readonly attackId: string | null;
  readonly attackInstanceId: string | null;
  readonly phase: 'telegraph' | 'active' | 'recover' | null;
  readonly unblockable: boolean;
  readonly parryable: boolean;
  readonly blockable: boolean;
  readonly rangeM: number;
  readonly damage: number;
  readonly poiseDamage: number;
}

export interface EnemyAgentConfig {
  readonly instanceId: string;
  readonly enemyId: string;
  readonly homePosition: Vec3;
  readonly patrolRadiusM: number;
  readonly patrolWaypoints?: readonly Vec3[];
  readonly seed?: number;
  readonly activationRadiusM?: number;
  readonly detectDurationMs?: number;
  readonly searchDurationMs?: number;
  readonly strafeRadiusM?: number;
  readonly patrolSpeedMps?: number;
  readonly chaseSpeedMps?: number;
  readonly strafeSpeedMps?: number;
  readonly returnSpeedMps?: number;
}

export interface EnemyAgentStepContext {
  readonly tick: number;
  readonly playerPosition: Vec3;
  readonly playerAlive: boolean;
  readonly playerSprinting: boolean;
  readonly currentPosition: Vec3;
  readonly raycastEnvironment?: EnvironmentLosFn;
  readonly hasAttackToken?: boolean;
  readonly isActiveInProximity?: boolean;
  readonly strafeDirectionSign?: 1 | -1;
}

export interface EnemyDamageReport {
  readonly damageApplied: number;
  readonly remainingHp: number;
  readonly killed: boolean;
  readonly staggerTriggered: boolean;
  readonly staggerDurationMs: number;
}

export interface EnemyAgentSnapshot {
  readonly instanceId: string;
  readonly enemyId: string;
  readonly tier: EnemyTier;
  readonly state: EnemyAiState;
  readonly hp: number;
  readonly maxHp: number;
  readonly defense: number;
  readonly poiseAccumulated: number;
  readonly maxPoise: number;
  readonly position: Vec3;
  readonly homePosition: Vec3;
  readonly facingYawRad: number;
  readonly desiredVelocity: Vec3;
  readonly currentTargetPos: Vec3 | null;
  readonly hasPlayerLos: boolean;
  readonly distanceToPlayerM: number;
  readonly distanceFromHomeM: number;
  readonly attackIntent: EnemyAttackIntent;
  readonly hasAttackToken: boolean;
  readonly lastReplanTick: number;
  readonly replanCount: number;
  readonly stuckTicks: number;
  readonly stateTick: number;
  readonly stateTotalTicks: number;
  readonly invulnerable: boolean;
  readonly guarding: boolean;
  readonly riposteEligible: boolean;
  readonly hitTargetIds: readonly string[];
}

export interface CoordinatorAgentInput {
  readonly instanceId: string;
  readonly tier: EnemyTier;
  readonly state: EnemyAiState;
  readonly position: Vec3;
  readonly distanceToPlayerM: number;
  readonly wantsAttackToken: boolean;
  readonly inAttackCooldown: boolean;
}

export interface CoordinatorDirective {
  readonly isActiveInProximity: boolean;
  readonly hasAttackToken: boolean;
  readonly strafeDirectionSign: 1 | -1;
}

export interface GroupCoordinatorSnapshot {
  readonly activeRegularIds: readonly string[];
  readonly tokenHolderIds: readonly string[];
  readonly maxActiveRegular: number;
  readonly maxAttackTokens: number;
}

export interface GroupCombatCoordinator {
  evaluate(
    agents: readonly CoordinatorAgentInput[],
    playerPos: Vec3,
  ): ReadonlyMap<string, CoordinatorDirective>;
  getSnapshot(): GroupCoordinatorSnapshot;
  releaseToken(instanceId: string): void;
  reset(): void;
}
