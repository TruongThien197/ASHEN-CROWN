import { FIXED_DT_SEC } from '../../../core/clock/simulation-clock';
import {
  CollisionMask,
  type CharacterMoveResult,
  type PhysicsMovementPort,
  type SweptCastResult,
  type Vec3,
} from '../../../core/physics/physics-port';
import { createSeededRng } from '../../../core/rng/seeded-rng';
import {
  loadValidatedData,
  type AttackDefinition,
  type AttacksCatalog,
  type CombatTuningCatalog,
  type EnemiesCatalog,
  type EnemyDefinition,
} from '../../../data';
import {
  resolveIncomingHit,
  type ResolveIncomingHitParams,
  type ResolveIncomingHitResult,
} from '../../combat/defense-system';
import type { EnemyAiState } from '../ai-port';

export type RegularEnemyProfileId = 'hollow-soldier' | 'ash-hound' | 'fallen-knight';

export interface EnemyProfileSpec {
  readonly definition: EnemyDefinition;
  readonly attacks: readonly AttackDefinition[];
  readonly guardArcHalfAngleDeg: number;
  readonly guardDamageReductionRatio: number;
  readonly defaultPounceSpeedMps: number;
}

export interface EnemyProfileDriver {
  readonly enemyId: RegularEnemyProfileId;
  readonly spec: EnemyProfileSpec;
  selectNextAttack(distanceToPlayerM: number): AttackDefinition;
  shouldRaiseGuard(
    aiState: EnemyAiState,
    distanceToPlayerM: number,
    inAttackCooldown?: boolean,
  ): boolean;
  computeFlankVelocity(
    currentPosition: Vec3,
    playerPosition: Vec3,
    strafeSign: 1 | -1,
    speedMps: number,
    idealRadiusM?: number,
  ): Vec3;
  getLastSelectedAttackId(): string | null;
  getConsecutiveRepeatCount(): number;
  reset(): void;
}

let cachedBundle: {
  readonly enemies: EnemiesCatalog;
  readonly attacks: AttacksCatalog;
  readonly tuning: CombatTuningCatalog;
} | null = null;

function resolveCatalogs(
  enemies?: EnemiesCatalog,
  attacks?: AttacksCatalog,
  tuning?: CombatTuningCatalog,
): {
  readonly enemies: EnemiesCatalog;
  readonly attacks: AttacksCatalog;
  readonly tuning: CombatTuningCatalog;
} {
  if (enemies && attacks && tuning) {
    return { enemies, attacks, tuning };
  }
  if (!cachedBundle) {
    const loaded = loadValidatedData().bundle;
    cachedBundle = {
      enemies: loaded.enemies,
      attacks: loaded.attacks,
      tuning: loaded.combatTuning,
    };
  }
  return {
    enemies: enemies ?? cachedBundle.enemies,
    attacks: attacks ?? cachedBundle.attacks,
    tuning: tuning ?? cachedBundle.tuning,
  };
}

export function normalizeEnemyAttackId(attackId: string): string {
  if (attackId.startsWith('enemy-')) {
    return attackId.slice('enemy-'.length);
  }
  return attackId;
}

export function isEnemyAttackUnblockable(
  attackId: string,
  attacksCatalog?: AttacksCatalog,
): boolean {
  const { attacks } = resolveCatalogs(undefined, attacksCatalog, undefined);
  const normalized = normalizeEnemyAttackId(attackId);
  const found = attacks.attacks.find((a) => a.id === attackId || a.id === normalized);
  return Boolean(found?.unblockable);
}

export function getEnemyProfileSpec(
  enemyId: RegularEnemyProfileId,
  enemiesCatalog?: EnemiesCatalog,
  attacksCatalog?: AttacksCatalog,
  tuningCatalog?: CombatTuningCatalog,
): EnemyProfileSpec {
  const { enemies, attacks, tuning } = resolveCatalogs(
    enemiesCatalog,
    attacksCatalog,
    tuningCatalog,
  );
  const definition = enemies.enemies.find((e) => e.id === enemyId);
  if (!definition) {
    throw new Error(`Missing enemy definition "${enemyId}" in enemies.json.`);
  }

  const resolvedAttacks: AttackDefinition[] = [];
  for (const atkId of definition.attackIds) {
    const atk = attacks.attacks.find((a) => a.id === atkId);
    if (!atk) {
      throw new Error(`Missing attack "${atkId}" for enemy "${enemyId}".`);
    }
    resolvedAttacks.push(atk);
  }

  const pounceAtk = attacks.attacks.find((a) => a.id === 'hound-pounce');
  const rawRangePerSec =
    pounceAtk && pounceAtk.activeMs > 0 ? pounceAtk.rangeM / (pounceAtk.activeMs / 1000) : 26.67;
  // Scale range/activeMs to 14–18 m/s pounce travel speed from authored attack data
  const defaultPounceSpeedMps = Math.min(18, Math.max(14, rawRangePerSec * 0.6));

  return {
    definition,
    attacks: resolvedAttacks,
    guardArcHalfAngleDeg: tuning.combat.guard.arcHalfAngleDeg,
    guardDamageReductionRatio: tuning.combat.guard.damageReductionRatio,
    defaultPounceSpeedMps,
  };
}

export function createEnemyProfileDriver(
  enemyId: RegularEnemyProfileId,
  seed = 1337,
  enemiesCatalog?: EnemiesCatalog,
  attacksCatalog?: AttacksCatalog,
  tuningCatalog?: CombatTuningCatalog,
): EnemyProfileDriver {
  const spec = getEnemyProfileSpec(enemyId, enemiesCatalog, attacksCatalog, tuningCatalog);
  const rng = createSeededRng(seed);

  let lastAttackId: string | null = null;
  let consecutiveCount = 0;

  return {
    enemyId,
    spec,

    selectNextAttack(distanceToPlayerM: number): AttackDefinition {
      const candidates = spec.attacks;
      if (candidates.length === 0) {
        throw new Error(`Enemy "${enemyId}" has zero configured attacks.`);
      }
      if (candidates.length === 1) {
        const only = candidates[0]!;
        consecutiveCount = lastAttackId === only.id ? consecutiveCount + 1 : 1;
        lastAttackId = only.id;
        return only;
      }

      // Deterministic weighted selection for multi-attack elites (no 3x consecutive same attack)
      let eligible = candidates.filter(
        (atk) => !(lastAttackId === atk.id && consecutiveCount >= 2),
      );
      if (eligible.length === 0) {
        eligible = [...candidates];
      }

      // Prefer attacks whose range covers the current distance when possible
      const inRange = eligible.filter((atk) => distanceToPlayerM <= atk.rangeM + 0.35);
      const pool = inRange.length > 0 ? inRange : eligible;

      // Deterministic weights: primary sweep (60) vs unblockable overhead (40)
      const weights = pool.map((atk) => (atk.unblockable ? 40 : 60));
      const totalWeight = weights.reduce((acc, w) => acc + w, 0);
      let roll = rng.nextRange(0, totalWeight);
      let chosen = pool[0]!;

      for (let i = 0; i < pool.length; i += 1) {
        const w = weights[i] ?? 0;
        if (roll <= w || i === pool.length - 1) {
          chosen = pool[i]!;
          break;
        }
        roll -= w;
      }

      consecutiveCount = lastAttackId === chosen.id ? consecutiveCount + 1 : 1;
      lastAttackId = chosen.id;
      return chosen;
    },

    shouldRaiseGuard(
      aiState: EnemyAiState,
      distanceToPlayerM: number,
      inAttackCooldown = false,
    ): boolean {
      if (!spec.definition.canGuard) {
        return false;
      }
      if (aiState === 'strafe') {
        return distanceToPlayerM <= 5.0;
      }
      if (aiState === 'chase' && inAttackCooldown) {
        return distanceToPlayerM <= 4.0;
      }
      return false;
    },

    computeFlankVelocity(
      currentPosition: Vec3,
      playerPosition: Vec3,
      strafeSign: 1 | -1,
      speedMps: number,
      idealRadiusM = 3.8,
    ): Vec3 {
      const toPlayerX = playerPosition.x - currentPosition.x;
      const toPlayerZ = playerPosition.z - currentPosition.z;
      const dist = Math.hypot(toPlayerX, toPlayerZ);
      if (dist <= 1e-4 || speedMps <= 0) {
        return { x: 0, y: 0, z: 0 };
      }
      const radX = toPlayerX / dist;
      const radZ = toPlayerZ / dist;
      const tanX = -radZ * strafeSign;
      const tanZ = radX * strafeSign;
      const radialCorrection = Math.max(-0.65, Math.min(0.65, (dist - idealRadiusM) * 0.65));
      const vx = tanX + radX * radialCorrection;
      const vz = tanZ + radZ * radialCorrection;
      const len = Math.hypot(vx, vz);
      if (len <= 1e-4) {
        return { x: 0, y: 0, z: 0 };
      }
      return {
        x: (vx / len) * speedMps,
        y: 0,
        z: (vz / len) * speedMps,
      };
    },

    getLastSelectedAttackId(): string | null {
      return lastAttackId;
    },

    getConsecutiveRepeatCount(): number {
      return consecutiveCount;
    },

    reset(): void {
      lastAttackId = null;
      consecutiveCount = 0;
    },
  };
}

// ---------- Anti-Tunneling Hound Pounce ----------

export interface HoundPounceMotionParams {
  readonly entityId: string;
  readonly physics: PhysicsMovementPort;
  readonly currentPosition: Vec3;
  readonly facingYawRad: number;
  readonly dtSec?: number;
  readonly pounceSpeedMps?: number;
  readonly substeps?: number;
  readonly houndRadiusM?: number;
  readonly houndHeightM?: number;
  readonly enemiesCatalog?: EnemiesCatalog;
  readonly attacksCatalog?: AttacksCatalog;
  readonly tuning?: CombatTuningCatalog;
}

export interface HoundPounceMotionResult {
  readonly moveResult: CharacterMoveResult;
  readonly sweptCastResult: SweptCastResult;
  readonly clampedBySweep: boolean;
  readonly hitObstacle: boolean;
  readonly hitPlayer: boolean;
  readonly effectiveSpeedMps: number;
}

export function stepHoundPounceMotion(params: HoundPounceMotionParams): HoundPounceMotionResult {
  const { tuning } = resolveCatalogs(params.enemiesCatalog, params.attacksCatalog, params.tuning);
  const spec = getEnemyProfileSpec(
    'ash-hound',
    params.enemiesCatalog,
    params.attacksCatalog,
    tuning,
  );

  const safeDt =
    params.dtSec !== undefined && Number.isFinite(params.dtSec) && params.dtSec > 0
      ? params.dtSec
      : FIXED_DT_SEC;
  const radiusM = params.houndRadiusM ?? spec.definition.radiusM;
  const heightM = params.houndHeightM ?? spec.definition.heightM;
  const substeps = Math.max(4, Math.floor(params.substeps ?? 6));
  const requestedSpeedMps =
    params.pounceSpeedMps !== undefined &&
    Number.isFinite(params.pounceSpeedMps) &&
    params.pounceSpeedMps > 0
      ? params.pounceSpeedMps
      : spec.defaultPounceSpeedMps;

  const dirX = Math.sin(params.facingYawRad);
  const dirZ = Math.cos(params.facingYawRad);
  const requestedTravelM = requestedSpeedMps * safeDt;

  // Lift cast origin to torso center so the swept sphere clears the floor cleanly
  const castOrigin: Vec3 = {
    x: params.currentPosition.x,
    y: params.currentPosition.y + Math.max(radiusM + 0.08, heightM * 0.5),
    z: params.currentPosition.z,
  };

  const castRadiusM = radiusM * 0.9;
  const castMaxDistM = requestedTravelM + radiusM;

  const sweptCastResult = params.physics.sweptSphereCast(
    castOrigin,
    { x: dirX, y: 0, z: dirZ },
    castMaxDistM,
    castRadiusM,
    CollisionMask.ENVIRONMENT | CollisionMask.PLAYER,
  );

  let effectiveSpeedMps = requestedSpeedMps;
  let clampedBySweep = false;

  if (sweptCastResult.hit) {
    const safeClearanceDistM = Math.max(0, sweptCastResult.distanceM - 0.02);
    if (safeClearanceDistM < requestedTravelM) {
      effectiveSpeedMps = safeClearanceDistM / safeDt;
      clampedBySweep = true;
    }
  }

  const moveResult = params.physics.moveCharacter({
    entityId: params.entityId,
    desiredVelocity: {
      x: dirX * effectiveSpeedMps,
      y: 0,
      z: dirZ * effectiveSpeedMps,
    },
    dtSec: safeDt,
    maxSlopeDeg: tuning.hero.maxSlopeDeg,
    maxStepHeightM: tuning.hero.maxStepHeightM,
    substeps,
  });

  const hitPlayer = Boolean(sweptCastResult.hit && sweptCastResult.entityId !== undefined);
  const hitObstacle = Boolean(
    (sweptCastResult.hit && sweptCastResult.entityId === undefined) || moveResult.collidedWall,
  );

  return {
    moveResult,
    sweptCastResult,
    clampedBySweep,
    hitObstacle,
    hitPlayer,
    effectiveSpeedMps,
  };
}

// ---------- Enemy Attack -> Player & Shielded Enemy Hit Outcome Helpers ----------

export interface ComputeEnemyAttackVsPlayerParams {
  readonly enemyId: RegularEnemyProfileId;
  readonly attackId: string;
  readonly attackerPosition: Vec3;
  readonly playerState: ResolveIncomingHitParams['defenderState'];
  readonly playerStateTick: number;
  readonly playerGuarding: boolean;
  readonly playerStamina: number;
  readonly playerPosition: Vec3;
  readonly playerFacingYawRad: number;
  readonly guardStaminaCostReductionPct?: number;
  readonly parryResonanceBonus?: number;
  readonly emberShieldAbsorbRemaining?: number;
  readonly enemiesCatalog?: EnemiesCatalog;
  readonly attacksCatalog?: AttacksCatalog;
  readonly tuning?: CombatTuningCatalog;
}

export function computeEnemyHitOutcome(
  params: ComputeEnemyAttackVsPlayerParams,
): ResolveIncomingHitResult {
  const { enemies, attacks, tuning } = resolveCatalogs(
    params.enemiesCatalog,
    params.attacksCatalog,
    params.tuning,
  );
  const enemyDef = enemies.enemies.find((e) => e.id === params.enemyId);
  if (!enemyDef) {
    throw new Error(`Unknown enemyId "${params.enemyId}" in computeEnemyHitOutcome.`);
  }

  const normalizedAtkId = normalizeEnemyAttackId(params.attackId);
  const attackDef = attacks.attacks.find(
    (a) => a.id === params.attackId || a.id === normalizedAtkId,
  );
  if (!attackDef) {
    throw new Error(`Unknown enemy attackId "${params.attackId}" in computeEnemyHitOutcome.`);
  }

  const rawDamage = Math.max(1, Math.round(enemyDef.baseDamage * attackDef.damageMultiplier));

  return resolveIncomingHit({
    attack: {
      parryable: attackDef.parryable,
      blockable: attackDef.blockable,
      unblockable: attackDef.unblockable,
    },
    incomingDamage: rawDamage,
    incomingPoiseDamage: attackDef.poiseDamage,
    defenderState: params.playerState,
    defenderStateTick: params.playerStateTick,
    defenderGuarding: params.playerGuarding,
    defenderStamina: params.playerStamina,
    defenderPosition: params.playerPosition,
    defenderFacingYawRad: params.playerFacingYawRad,
    attackerPosition: params.attackerPosition,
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
}

export interface ComputePlayerAttackVsEnemyGuardParams {
  readonly enemyId: RegularEnemyProfileId;
  readonly enemyGuarding: boolean;
  readonly enemyPosition: Vec3;
  readonly enemyFacingYawRad: number;
  readonly playerPosition: Vec3;
  readonly incomingDamage: number;
  readonly incomingPoiseDamage: number;
  readonly attackUnblockable?: boolean;
  readonly enemyGuardStamina?: number;
  readonly enemiesCatalog?: EnemiesCatalog;
  readonly tuning?: CombatTuningCatalog;
}

export function computePlayerHitAgainstEnemyGuard(
  params: ComputePlayerAttackVsEnemyGuardParams,
): ResolveIncomingHitResult {
  const { enemies, tuning } = resolveCatalogs(params.enemiesCatalog, undefined, params.tuning);
  const enemyDef = enemies.enemies.find((e) => e.id === params.enemyId);
  if (!enemyDef) {
    throw new Error(`Unknown enemyId "${params.enemyId}" in computePlayerHitAgainstEnemyGuard.`);
  }

  const canBlock = enemyDef.canGuard && params.enemyGuarding;
  return resolveIncomingHit({
    attack: {
      parryable: false,
      blockable: true,
      unblockable: Boolean(params.attackUnblockable),
    },
    incomingDamage: params.incomingDamage,
    incomingPoiseDamage: params.incomingPoiseDamage,
    defenderState: canBlock ? 'guard' : 'idle',
    defenderStateTick: 0,
    defenderGuarding: canBlock,
    defenderStamina: params.enemyGuardStamina ?? 1000,
    defenderPosition: params.enemyPosition,
    defenderFacingYawRad: params.enemyFacingYawRad,
    attackerPosition: params.playerPosition,
    tuning,
  });
}
