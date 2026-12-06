import { msToTicks } from '../../core/clock/simulation-clock';
import type { Vec3 } from '../../core/physics/physics-port';
import { createSeededRng, type SeededRng } from '../../core/rng/seeded-rng';
import {
  loadValidatedData,
  type AttackDefinition,
  type AttacksCatalog,
  type CombatTuningCatalog,
  type EnemiesCatalog,
  type EnemyDefinition,
} from '../../data';
import { createPoiseTracker, isRiposteEligible } from '../combat/defense-system';
import type {
  EnemyAgentConfig,
  EnemyAgentSnapshot,
  EnemyAgentStepContext,
  EnemyAiState,
  EnemyAttackIntent,
  EnemyDamageReport,
  WaypointGraph,
} from './ai-port';
import { createEnemyNavigator, hasClearLineOfSight } from './waypoint-nav';

export interface EnemyStateMachineOptions {
  readonly config: EnemyAgentConfig;
  readonly waypointGraph?: WaypointGraph;
  readonly enemies?: EnemiesCatalog;
  readonly attacks?: AttacksCatalog;
  readonly tuning?: CombatTuningCatalog;
  readonly selectAttack?: (
    distM: number,
    attacks: readonly AttackDefinition[],
    rng: SeededRng,
  ) => AttackDefinition;
}

export interface EnemyStateMachine {
  readonly instanceId: string;
  readonly enemyId: string;
  step(ctx: EnemyAgentStepContext): EnemyAgentSnapshot;
  getSnapshot(): EnemyAgentSnapshot;
  applyIncomingDamage(damage: number, poiseDamage: number, tick: number): EnemyDamageReport;
  triggerParryStaggered(counterWindowMs: number, tick: number): void;
  recordHitTarget(targetId: string): boolean;
  resetAtHome(): void;
}

const DEFAULT_MIN_BASIC_ANTICIPATION_MS = 350;
const DEFAULT_MIN_ELITE_ANTICIPATION_MS = 450;
const DEFAULT_MIN_RECOVERY_MS = 350;
const DEFAULT_DETECT_DURATION_MS = 250;
const DEFAULT_SEARCH_DURATION_MS = 3000;
const DEFAULT_POST_RECOVER_COOLDOWN_MS = 500;
const DEFAULT_LOS_GRACE_MS = 1200;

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

function defaultSpeedForEnemy(enemyId: string): {
  readonly patrol: number;
  readonly chase: number;
  readonly strafe: number;
  readonly returnSpeed: number;
} {
  if (enemyId === 'ash-hound') {
    return { patrol: 2.0, chase: 5.0, strafe: 3.8, returnSpeed: 4.0 };
  }
  if (enemyId === 'fallen-knight') {
    return { patrol: 1.4, chase: 3.1, strafe: 2.0, returnSpeed: 2.8 };
  }
  return { patrol: 1.5, chase: 3.3, strafe: 2.2, returnSpeed: 2.8 };
}

export function createEnemyStateMachine(options: EnemyStateMachineOptions): EnemyStateMachine {
  const bundle =
    options.enemies && options.attacks && options.tuning ? null : loadValidatedData().bundle;
  const enemiesCat = options.enemies ?? bundle!.enemies;
  const attacksCat = options.attacks ?? bundle!.attacks;
  const tuning = options.tuning ?? bundle!.combatTuning;

  const { config } = options;
  const enemyDef: EnemyDefinition | undefined = enemiesCat.enemies.find(
    (e) => e.id === config.enemyId,
  );
  if (!enemyDef) {
    throw new Error(`Unknown enemyId "${config.enemyId}" for agent "${config.instanceId}".`);
  }

  const attackDefs: AttackDefinition[] = [];
  for (const atkId of enemyDef.attackIds) {
    const found = attacksCat.attacks.find((a) => a.id === atkId);
    if (!found) {
      throw new Error(`Missing attack "${atkId}" for enemy "${enemyDef.id}".`);
    }
    const minStartupMs =
      enemyDef.tier === 'elite'
        ? DEFAULT_MIN_ELITE_ANTICIPATION_MS
        : DEFAULT_MIN_BASIC_ANTICIPATION_MS;
    if (found.startupMs < minStartupMs) {
      throw new Error(
        `Enemy attack "${found.id}" startupMs=${found.startupMs} violates >=${minStartupMs}ms.`,
      );
    }
    if (found.recoveryMs < DEFAULT_MIN_RECOVERY_MS) {
      throw new Error(
        `Enemy attack "${found.id}" recoveryMs=${found.recoveryMs} violates >=${DEFAULT_MIN_RECOVERY_MS}ms.`,
      );
    }
    attackDefs.push(found);
  }

  const rng = createSeededRng(config.seed ?? 1337);
  const navigator = createEnemyNavigator({
    ...(options.waypointGraph ? { graph: options.waypointGraph } : {}),
    agentRadiusM: enemyDef.radiusM,
  });
  const poiseTracker = createPoiseTracker(
    enemyDef.poise,
    enemyDef.staggerDurationMs,
    tuning.combat.poise.resetDelayMs,
    tuning.combat.poise.staggerCooldownMs,
    tuning,
  );

  const speeds = defaultSpeedForEnemy(enemyDef.id);
  const patrolSpeedMps = config.patrolSpeedMps ?? speeds.patrol;
  const chaseSpeedMps = config.chaseSpeedMps ?? speeds.chase;
  const strafeSpeedMps = config.strafeSpeedMps ?? speeds.strafe;
  const returnSpeedMps = config.returnSpeedMps ?? speeds.returnSpeed;

  const detectDurationTicks = Math.max(
    1,
    msToTicks(config.detectDurationMs ?? DEFAULT_DETECT_DURATION_MS),
  );
  const searchDurationTicks = Math.max(
    1,
    msToTicks(config.searchDurationMs ?? DEFAULT_SEARCH_DURATION_MS),
  );
  const postRecoverCooldownTicksTarget = msToTicks(DEFAULT_POST_RECOVER_COOLDOWN_MS);
  const losGraceTicks = msToTicks(DEFAULT_LOS_GRACE_MS);

  const strafeIdealRadiusM = config.strafeRadiusM ?? (enemyDef.id === 'ash-hound' ? 3.8 : 3.2);

  // Build deterministic patrol points around homePosition
  const homePosition: Vec3 = { ...config.homePosition };
  const patrolPoints: Vec3[] =
    config.patrolWaypoints && config.patrolWaypoints.length > 0
      ? config.patrolWaypoints.map((p) => ({ ...p }))
      : config.patrolRadiusM > 0.2
        ? [0, 1, 2].map((idx) => {
            const angle = (idx * Math.PI * 2) / 3 + rng.nextRange(-0.25, 0.25);
            const r = config.patrolRadiusM * rng.nextRange(0.55, 0.95);
            return {
              x: homePosition.x + Math.sin(angle) * r,
              y: homePosition.y,
              z: homePosition.z + Math.cos(angle) * r,
            };
          })
        : [{ ...homePosition }];

  let patrolIndex = 0;
  let patrolWaitTicks = 0;

  let state: EnemyAiState = 'patrol';
  let hp = enemyDef.hp;
  let position: Vec3 = { ...homePosition };
  let facingYawRad = 0;
  let desiredVelocity: Vec3 = { x: 0, y: 0, z: 0 };
  let currentTargetPos: Vec3 | null = null;
  let lastKnownPlayerPos: Vec3 | null = null;

  let hasPlayerLos = false;
  let distanceToPlayerM = 0;
  let distanceFromHomeM = 0;
  let losLostTicks = 0;

  let stateTick = 0;
  let stateTotalTicks = 0;
  let postRecoverCooldownTicks = 0;
  let riposteEligible = false;
  let guarding = false;

  let activeAttack: AttackDefinition | null = null;
  let pendingAttack: AttackDefinition | null = null;
  let attackInstanceId: string | null = null;
  let attackInstanceCounter = 0;
  let attackStartupTicks = 0;
  let attackActiveTicks = 0;
  let attackRecoveryTicks = 0;
  const hitTargetIds = new Set<string>();

  let lastHasToken = false;

  function clearAttack(): void {
    activeAttack = null;
    pendingAttack = null;
    attackInstanceId = null;
    attackStartupTicks = 0;
    attackActiveTicks = 0;
    attackRecoveryTicks = 0;
    hitTargetIds.clear();
  }

  function selectNextAttack(distM: number): AttackDefinition {
    if (pendingAttack) {
      return pendingAttack;
    }
    if (options.selectAttack) {
      pendingAttack = options.selectAttack(distM, attackDefs, rng);
      return pendingAttack;
    }
    const inRange = attackDefs.filter((a) => distM <= a.rangeM + 0.5);
    const pool = inRange.length > 0 ? inRange : attackDefs;
    const pickedIdx = rng.nextInt(0, pool.length);
    pendingAttack = pool[pickedIdx] ?? attackDefs[0]!;
    return pendingAttack;
  }

  function enterState(nextState: EnemyAiState, totalTicks = 0): void {
    state = nextState;
    stateTick = nextState === 'sleep' || nextState === 'dead' ? 0 : 1;
    stateTotalTicks = totalTicks;
    if (nextState !== 'stagger') {
      riposteEligible = false;
    }
    if (nextState !== 'strafe') {
      guarding = false;
    }
  }

  function startAttackTelegraph(attack: AttackDefinition): void {
    attackInstanceCounter += 1;
    activeAttack = attack;
    pendingAttack = null;
    attackInstanceId = `${config.instanceId}-atk-${attackInstanceCounter}`;
    attackStartupTicks = Math.max(1, msToTicks(attack.startupMs));
    attackActiveTicks = Math.max(1, msToTicks(attack.activeMs));
    attackRecoveryTicks = Math.max(1, msToTicks(attack.recoveryMs));
    hitTargetIds.clear();
    guarding = false;
    desiredVelocity = { x: 0, y: 0, z: 0 };
    enterState('telegraph', attackStartupTicks);
  }

  function buildAttackIntent(): EnemyAttackIntent {
    if (!activeAttack) {
      return {
        attacking: false,
        attackId: null,
        attackInstanceId: null,
        phase: null,
        unblockable: false,
        parryable: false,
        blockable: false,
        rangeM: 0,
        damage: 0,
        poiseDamage: 0,
      };
    }

    const phase =
      state === 'telegraph'
        ? 'telegraph'
        : state === 'active'
          ? 'active'
          : state === 'recover'
            ? 'recover'
            : null;

    return {
      attacking: phase !== null,
      attackId: activeAttack.id,
      attackInstanceId,
      phase,
      unblockable: activeAttack.unblockable,
      parryable: activeAttack.parryable,
      blockable: activeAttack.blockable,
      rangeM: activeAttack.rangeM,
      damage: Math.max(1, Math.round(enemyDef!.baseDamage * activeAttack.damageMultiplier)),
      poiseDamage: activeAttack.poiseDamage,
    };
  }

  function buildSnapshot(): EnemyAgentSnapshot {
    const poiseState = poiseTracker.getState();
    return {
      instanceId: config.instanceId,
      enemyId: enemyDef!.id,
      tier: enemyDef!.tier,
      state,
      hp,
      maxHp: enemyDef!.hp,
      defense: enemyDef!.defense,
      poiseAccumulated: poiseState.accumulatedPoiseDamage,
      maxPoise: poiseState.maxPoise,
      position: { ...position },
      homePosition: { ...homePosition },
      facingYawRad,
      desiredVelocity: { ...desiredVelocity },
      currentTargetPos: currentTargetPos ? { ...currentTargetPos } : null,
      hasPlayerLos,
      distanceToPlayerM,
      distanceFromHomeM,
      attackIntent: buildAttackIntent(),
      hasAttackToken: lastHasToken,
      lastReplanTick: navigator.getLastReplanTick(),
      replanCount: navigator.getReplanCount(),
      stuckTicks: navigator.getStuckTicks(),
      stateTick,
      stateTotalTicks,
      invulnerable: state === 'dead',
      guarding,
      riposteEligible,
      hitTargetIds: [...hitTargetIds],
    };
  }

  return {
    instanceId: config.instanceId,
    enemyId: enemyDef.id,

    step(ctx: EnemyAgentStepContext): EnemyAgentSnapshot {
      position = { ...ctx.currentPosition };
      distanceToPlayerM = distXZ(position, ctx.playerPosition);
      distanceFromHomeM = distXZ(position, homePosition);

      const isActiveInProximity = ctx.isActiveInProximity ?? true;
      const hasAttackToken = ctx.hasAttackToken ?? true;
      lastHasToken = hasAttackToken;

      if (state === 'dead') {
        desiredVelocity = { x: 0, y: 0, z: 0 };
        clearAttack();
        return buildSnapshot();
      }

      if (postRecoverCooldownTicks > 0) {
        postRecoverCooldownTicks -= 1;
      }

      // Evaluate perception (sight requires unobstructed raycast LOS within 10m; sprint hearing within 5m)
      hasPlayerLos =
        ctx.playerAlive &&
        distanceToPlayerM <= enemyDef.perceptionM &&
        hasClearLineOfSight(position, ctx.playerPosition, ctx.raycastEnvironment);

      const heardSprint =
        ctx.playerAlive && ctx.playerSprinting && distanceToPlayerM <= enemyDef.sprintHearingM;

      const playerDetected = hasPlayerLos || heardSprint;
      if (playerDetected) {
        lastKnownPlayerPos = { ...ctx.playerPosition };
        losLostTicks = 0;
      } else {
        losLostTicks += 1;
      }

      // Enforce sleep when outside active proximity cap (except when returning home)
      if (!isActiveInProximity && state !== 'return') {
        clearAttack();
        desiredVelocity = { x: 0, y: 0, z: 0 };
        currentTargetPos = null;
        if (state !== 'sleep') {
          enterState('sleep', 0);
        }
        return buildSnapshot();
      }

      // 1. Stagger state
      if (state === 'stagger') {
        desiredVelocity = { x: 0, y: 0, z: 0 };
        if (stateTick >= stateTotalTicks) {
          riposteEligible = false;
          if (!ctx.playerAlive || distanceFromHomeM > enemyDef.leashM) {
            enterState('return', 0);
          } else {
            enterState('chase', 0);
          }
        } else {
          stateTick += 1;
        }
        return buildSnapshot();
      }

      // 2. Active attack lifecycle: telegraph -> active -> recover
      if (state === 'telegraph' && activeAttack) {
        // Track target yaw during early 65% of telegraph, then lock attack direction
        if (stateTick <= Math.floor(attackStartupTicks * 0.65)) {
          facingYawRad = yawBetween(position, ctx.playerPosition, facingYawRad);
        }
        desiredVelocity = { x: 0, y: 0, z: 0 };
        if (stateTick >= attackStartupTicks) {
          enterState('active', attackActiveTicks);
        } else {
          stateTick += 1;
        }
        return buildSnapshot();
      }

      if (state === 'active' && activeAttack) {
        if (activeAttack.hitShape === 'lunge-capsule') {
          const lungeSpeedMps = Math.max(7.5, activeAttack.rangeM / 0.3);
          desiredVelocity = {
            x: Math.sin(facingYawRad) * lungeSpeedMps,
            y: 0,
            z: Math.cos(facingYawRad) * lungeSpeedMps,
          };
        } else {
          desiredVelocity = { x: 0, y: 0, z: 0 };
        }

        if (stateTick >= attackActiveTicks) {
          desiredVelocity = { x: 0, y: 0, z: 0 };
          enterState('recover', attackRecoveryTicks);
        } else {
          stateTick += 1;
        }
        return buildSnapshot();
      }

      if (state === 'recover' && activeAttack) {
        desiredVelocity = { x: 0, y: 0, z: 0 };
        if (stateTick >= attackRecoveryTicks) {
          clearAttack();
          postRecoverCooldownTicks = postRecoverCooldownTicksTarget;
          if (!ctx.playerAlive || distanceFromHomeM > enemyDef.leashM) {
            enterState('return', 0);
          } else if (hasAttackToken) {
            enterState('chase', 0);
          } else {
            enterState('strafe', 0);
          }
        } else {
          stateTick += 1;
        }
        return buildSnapshot();
      }

      // 3. Sleep wake-up
      if (state === 'sleep') {
        desiredVelocity = { x: 0, y: 0, z: 0 };
        if (playerDetected) {
          enterState('detect', detectDurationTicks);
        } else {
          enterState('patrol', 0);
        }
        return buildSnapshot();
      }

      // 4. Return home (disengaged / leashed)
      if (state === 'return') {
        currentTargetPos = homePosition;
        if (distanceFromHomeM <= 1.0) {
          desiredVelocity = { x: 0, y: 0, z: 0 };
          hp = enemyDef.hp;
          poiseTracker.reset();
          lastKnownPlayerPos = null;
          navigator.reset();
          enterState('patrol', 0);
          return buildSnapshot();
        }
        const steer = navigator.computeSteering(
          ctx.tick,
          position,
          homePosition,
          returnSpeedMps,
          ctx.raycastEnvironment,
        );
        desiredVelocity = steer.desiredVelocity;
        facingYawRad = yawBetween(position, steer.steeringTarget, facingYawRad);
        stateTick += 1;
        return buildSnapshot();
      }

      // 5. Patrol
      if (state === 'patrol') {
        if (playerDetected) {
          desiredVelocity = { x: 0, y: 0, z: 0 };
          facingYawRad = yawBetween(position, ctx.playerPosition, facingYawRad);
          enterState('detect', detectDurationTicks);
          return buildSnapshot();
        }

        const targetWp = patrolPoints[patrolIndex] ?? homePosition;
        currentTargetPos = targetWp;
        if (!enemyDef.canPatrol || distXZ(position, targetWp) <= 0.65) {
          desiredVelocity = { x: 0, y: 0, z: 0 };
          patrolWaitTicks += 1;
          if (patrolWaitTicks >= 45 && patrolPoints.length > 1) {
            patrolWaitTicks = 0;
            patrolIndex = (patrolIndex + 1) % patrolPoints.length;
          }
        } else {
          const steer = navigator.computeSteering(
            ctx.tick,
            position,
            targetWp,
            patrolSpeedMps,
            ctx.raycastEnvironment,
          );
          desiredVelocity = steer.desiredVelocity;
          facingYawRad = yawBetween(position, steer.steeringTarget, facingYawRad);
        }
        stateTick += 1;
        return buildSnapshot();
      }

      // 6. Detect (brief alert before chasing)
      if (state === 'detect') {
        desiredVelocity = { x: 0, y: 0, z: 0 };
        facingYawRad = yawBetween(position, ctx.playerPosition, facingYawRad);
        if (!ctx.playerAlive || distanceFromHomeM > enemyDef.leashM) {
          enterState('return', 0);
          return buildSnapshot();
        }
        if (stateTick >= stateTotalTicks) {
          enterState(hasAttackToken ? 'chase' : 'strafe', 0);
        } else {
          stateTick += 1;
        }
        return buildSnapshot();
      }

      // Check global leash & player death for chase/strafe/search
      if (!ctx.playerAlive || distanceFromHomeM > enemyDef.leashM) {
        clearAttack();
        navigator.reset();
        enterState('return', 0);
        return buildSnapshot();
      }

      // 7. Search (move to lastKnownPlayerPos when LOS lost)
      if (state === 'search') {
        if (playerDetected) {
          enterState(hasAttackToken ? 'chase' : 'strafe', 0);
          return buildSnapshot();
        }
        const searchGoal = lastKnownPlayerPos ?? homePosition;
        currentTargetPos = searchGoal;
        if (distXZ(position, searchGoal) <= 0.9 || stateTick >= stateTotalTicks) {
          desiredVelocity = { x: 0, y: 0, z: 0 };
          if (stateTick >= stateTotalTicks) {
            navigator.reset();
            enterState('return', 0);
          } else {
            stateTick += 1;
          }
        } else {
          const steer = navigator.computeSteering(
            ctx.tick,
            position,
            searchGoal,
            patrolSpeedMps,
            ctx.raycastEnvironment,
          );
          desiredVelocity = steer.desiredVelocity;
          facingYawRad = yawBetween(position, steer.steeringTarget, facingYawRad);
          stateTick += 1;
        }
        return buildSnapshot();
      }

      // Check LOS loss -> Search
      if (!playerDetected && losLostTicks >= losGraceTicks) {
        enterState('search', searchDurationTicks);
        return buildSnapshot();
      }

      // 8. Chase vs Strafe
      const candidateAttack = selectNextAttack(distanceToPlayerM);
      const attackRangeM = candidateAttack.rangeM;

      if (state === 'chase') {
        currentTargetPos = ctx.playerPosition;
        if (distanceToPlayerM <= attackRangeM && hasPlayerLos) {
          if (hasAttackToken && postRecoverCooldownTicks === 0) {
            facingYawRad = yawBetween(position, ctx.playerPosition, facingYawRad);
            startAttackTelegraph(candidateAttack);
            return buildSnapshot();
          }
          if (!hasAttackToken) {
            enterState('strafe', 0);
            return buildSnapshot();
          }
          // Wait briefly in ready stance during post-recovery cooldown
          desiredVelocity = { x: 0, y: 0, z: 0 };
          facingYawRad = yawBetween(position, ctx.playerPosition, facingYawRad);
          stateTick += 1;
          return buildSnapshot();
        }

        if (!hasAttackToken && distanceToPlayerM <= strafeIdealRadiusM + 1.0 && hasPlayerLos) {
          enterState('strafe', 0);
          return buildSnapshot();
        }

        const steer = navigator.computeSteering(
          ctx.tick,
          position,
          ctx.playerPosition,
          chaseSpeedMps,
          ctx.raycastEnvironment,
        );
        desiredVelocity = steer.desiredVelocity;
        facingYawRad = yawBetween(position, steer.steeringTarget, facingYawRad);
        stateTick += 1;
        return buildSnapshot();
      }

      // 9. Strafe (orbit/flank around player while waiting for attack token or opening)
      currentTargetPos = ctx.playerPosition;
      if (hasAttackToken && postRecoverCooldownTicks === 0 && hasPlayerLos) {
        if (distanceToPlayerM <= attackRangeM) {
          facingYawRad = yawBetween(position, ctx.playerPosition, facingYawRad);
          startAttackTelegraph(candidateAttack);
          return buildSnapshot();
        }
        enterState('chase', 0);
        return buildSnapshot();
      }

      // Orbit tangentially around player while maintaining ideal standoff radius
      const toPlayerX = ctx.playerPosition.x - position.x;
      const toPlayerZ = ctx.playerPosition.z - position.z;
      const dist = Math.hypot(toPlayerX, toPlayerZ);

      if (dist > strafeIdealRadiusM + 2.0) {
        const steer = navigator.computeSteering(
          ctx.tick,
          position,
          ctx.playerPosition,
          chaseSpeedMps,
          ctx.raycastEnvironment,
        );
        desiredVelocity = steer.desiredVelocity;
      } else if (dist > 1e-4) {
        const radX = toPlayerX / dist;
        const radZ = toPlayerZ / dist;
        const sign = ctx.strafeDirectionSign ?? 1;
        const tanX = -radZ * sign;
        const tanZ = radX * sign;
        const radialError = dist - strafeIdealRadiusM;
        const radialWeight = Math.max(-0.6, Math.min(0.6, radialError * 0.6));
        const vx = tanX + radX * radialWeight;
        const vz = tanZ + radZ * radialWeight;
        const vLen = Math.hypot(vx, vz);
        desiredVelocity =
          vLen > 1e-4
            ? { x: (vx / vLen) * strafeSpeedMps, y: 0, z: (vz / vLen) * strafeSpeedMps }
            : { x: 0, y: 0, z: 0 };
      } else {
        desiredVelocity = { x: 0, y: 0, z: 0 };
      }

      facingYawRad = yawBetween(position, ctx.playerPosition, facingYawRad);
      guarding = enemyDef.canGuard && distanceToPlayerM <= strafeIdealRadiusM + 0.8;
      stateTick += 1;
      return buildSnapshot();
    },

    getSnapshot(): EnemyAgentSnapshot {
      return buildSnapshot();
    },

    applyIncomingDamage(damage: number, poiseDamage: number, tick: number): EnemyDamageReport {
      if (state === 'dead') {
        return {
          damageApplied: 0,
          remainingHp: 0,
          killed: false,
          staggerTriggered: false,
          staggerDurationMs: 0,
        };
      }

      const safeDmg = Number.isFinite(damage) && damage > 0 ? Math.round(damage) : 0;
      const applied = Math.min(hp, safeDmg);
      hp = Math.max(0, hp - applied);

      if (hp <= 0) {
        clearAttack();
        desiredVelocity = { x: 0, y: 0, z: 0 };
        guarding = false;
        riposteEligible = false;
        enterState('dead', 0);
        return {
          damageApplied: applied,
          remainingHp: 0,
          killed: true,
          staggerTriggered: false,
          staggerDurationMs: 0,
        };
      }

      // Waken / aggro if damaged while sleeping or patrolling
      if (state === 'sleep' || state === 'patrol') {
        enterState('chase', 0);
      }

      const poiseRes = poiseTracker.applyPoiseDamage(poiseDamage, tick);
      if (poiseRes.staggerTriggered) {
        clearAttack();
        desiredVelocity = { x: 0, y: 0, z: 0 };
        guarding = false;
        riposteEligible = isRiposteEligible(true, enemyDef.tier === 'boss', 0);
        enterState('stagger', poiseRes.staggerDurationTicks);
      }

      return {
        damageApplied: applied,
        remainingHp: hp,
        killed: false,
        staggerTriggered: poiseRes.staggerTriggered,
        staggerDurationMs: poiseRes.staggerDurationMs,
      };
    },

    triggerParryStaggered(counterWindowMs: number, _tick: number): void {
      if (state === 'dead') {
        return;
      }
      clearAttack();
      desiredVelocity = { x: 0, y: 0, z: 0 };
      guarding = false;
      const ticks = Math.max(1, msToTicks(counterWindowMs));
      riposteEligible = isRiposteEligible(true, enemyDef.tier === 'boss', ticks);
      enterState('stagger', ticks);
    },

    recordHitTarget(targetId: string): boolean {
      if (state !== 'active' || !attackInstanceId || !targetId) {
        return false;
      }
      if (targetId === config.instanceId) {
        return false;
      }
      if (hitTargetIds.has(targetId)) {
        return false;
      }
      hitTargetIds.add(targetId);
      return true;
    },

    resetAtHome(): void {
      clearAttack();
      navigator.reset();
      poiseTracker.reset();
      hp = enemyDef.hp;
      position = { ...homePosition };
      desiredVelocity = { x: 0, y: 0, z: 0 };
      currentTargetPos = null;
      lastKnownPlayerPos = null;
      losLostTicks = 0;
      postRecoverCooldownTicks = 0;
      riposteEligible = false;
      guarding = false;
      enterState('patrol', 0);
    },
  };
}
