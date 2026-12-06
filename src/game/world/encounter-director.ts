import { FIXED_DT_SEC } from '../../core/clock/simulation-clock';
import type { Vec3 } from '../../core/physics/physics-port';
import type { SeededRng } from '../../core/rng/seeded-rng';
import {
  loadValidatedData,
  type AttackDefinition,
  type AttacksCatalog,
  type CombatTuningCatalog,
  type EncounterSpawnDefinition,
  type EnemiesCatalog,
  type EnemyDefinition,
  type RegionCatalog,
} from '../../data';
import type {
  CoordinatorAgentInput,
  EnemyAgentSnapshot,
  EnemyDamageReport,
  EnvironmentLosFn,
  GroupCombatCoordinator,
  GroupCoordinatorSnapshot,
  WaypointGraph,
} from '../ai/ai-port';
import { createEnemyStateMachine, type EnemyStateMachine } from '../ai/enemy-state-machine';
import { createGroupCombatCoordinator } from '../ai/group-coordinator';
import {
  createEnemyProfileDriver,
  type EnemyProfileDriver,
  type RegularEnemyProfileId,
} from '../ai/profiles/enemy-profiles';
import { buildWaypointGraph } from '../ai/waypoint-nav';

export const DEFAULT_ENCOUNTER_SEED = 4040;
export const SPAWN_SEED_STRIDE = 1013;
export const DEFAULT_POST_ATTACK_COOLDOWN_TICKS = 30;
export const WEIGHT_PRIMARY_ATTACK = 60;
export const WEIGHT_UNBLOCKABLE_ATTACK = 40;
export const MAX_CONSECUTIVE_SAME_ATTACK = 2;
export const ATTACK_RANGE_BUFFER_M = 0.35;

export interface AttackRepeatHistory {
  lastAttackId: string | null;
  consecutiveCount: number;
}

/**
 * Deterministic weighted attack selector enforcing no 3x consecutive same attack.
 */
export function selectWeightedAttack(
  distM: number,
  attacks: readonly AttackDefinition[],
  rng: SeededRng,
  history?: AttackRepeatHistory,
): AttackDefinition {
  if (attacks.length === 0) {
    throw new Error('selectWeightedAttack requires at least one attack definition.');
  }
  if (attacks.length === 1) {
    const only = attacks[0]!;
    if (history) {
      history.consecutiveCount =
        history.lastAttackId === only.id ? history.consecutiveCount + 1 : 1;
      history.lastAttackId = only.id;
    }
    return only;
  }

  let eligible = history
    ? attacks.filter(
        (atk) =>
          !(
            history.lastAttackId === atk.id &&
            history.consecutiveCount >= MAX_CONSECUTIVE_SAME_ATTACK
          ),
      )
    : [...attacks];
  if (eligible.length === 0) {
    eligible = [...attacks];
  }

  const inRange = eligible.filter((atk) => distM <= atk.rangeM + ATTACK_RANGE_BUFFER_M);
  const pool = inRange.length > 0 ? inRange : eligible;

  const weights = pool.map((atk) =>
    atk.unblockable ? WEIGHT_UNBLOCKABLE_ATTACK : WEIGHT_PRIMARY_ATTACK,
  );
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

  if (history) {
    history.consecutiveCount =
      history.lastAttackId === chosen.id ? history.consecutiveCount + 1 : 1;
    history.lastAttackId = chosen.id;
  }

  return chosen;
}

export interface ChunkEncounterPlacementCount {
  readonly chunkId: string;
  readonly total: number;
  readonly regular: number;
  readonly basic: number;
  readonly elite: number;
  readonly boss: number;
  readonly byEnemyId: Readonly<Record<string, number>>;
  readonly spawnIds: readonly string[];
}

export interface ActiveEncounterAgent {
  readonly spawnId: string;
  readonly enemyId: RegularEnemyProfileId;
  readonly chunkId: string;
  readonly tier: 'basic' | 'elite';
  readonly spawn: EncounterSpawnDefinition;
  readonly enemyDef: EnemyDefinition;
  readonly agent: EnemyStateMachine;
  readonly profileDriver: EnemyProfileDriver;
  readonly isOnboardingFirstEncounter: boolean;
  readonly position: Vec3;
  readonly cooldownTicks: number;
  readonly shouldRaiseGuard: boolean;
  readonly lastSnapshot: EnemyAgentSnapshot;
}

export interface BossSlotState {
  readonly spawnId: string;
  readonly enemyId: string;
  readonly chunkId: string;
  readonly position: Vec3;
  readonly isChunkResident: boolean;
  readonly defeated: boolean;
}

export interface EncounterDirectorOptions {
  readonly region?: RegionCatalog;
  readonly enemies?: EnemiesCatalog;
  readonly attacks?: AttacksCatalog;
  readonly tuning?: CombatTuningCatalog;
  readonly waypointGraph?: WaypointGraph;
  readonly seed?: number;
  readonly onChunkSpawnAdded?: (agent: ActiveEncounterAgent) => void;
  readonly onChunkSpawnRemoved?: (spawnId: string, chunkId: string) => void;
}

export interface EncounterResidencySyncResult {
  readonly addedSpawnIds: readonly string[];
  readonly removedSpawnIds: readonly string[];
  readonly activeSpawnIds: readonly string[];
}

export interface EncounterRespawnResult {
  readonly respawnedSpawnIds: readonly string[];
  readonly resetActiveSpawnIds: readonly string[];
  readonly bossDefeated: boolean;
}

export interface EncounterStepContext {
  readonly tick: number;
  readonly playerPosition: Vec3;
  readonly playerAlive: boolean;
  readonly playerSprinting: boolean;
  readonly raycastEnvironment?: EnvironmentLosFn;
  readonly resolveAgentPosition?: (spawnId: string, currentPos: Vec3) => Vec3;
  readonly applyDesiredVelocity?: (
    spawnId: string,
    desiredVelocity: Vec3,
    currentPos: Vec3,
    snapshot: EnemyAgentSnapshot,
  ) => Vec3 | void;
  readonly integrateVelocity?: boolean;
}

export interface EncounterStepResult {
  readonly tick: number;
  readonly snapshots: readonly EnemyAgentSnapshot[];
  readonly coordinator: GroupCoordinatorSnapshot;
  readonly activeCount: number;
  readonly newlyDefeatedSpawnIds: readonly string[];
}

export interface EncounterDirectorSnapshot {
  readonly totalPlacements: number;
  readonly residentChunkIds: readonly string[];
  readonly activeSpawnIds: readonly string[];
  readonly defeatedRegularSpawnIds: readonly string[];
  readonly defeatedSpawnIds: readonly string[];
  readonly bossDefeated: boolean;
  readonly bossSlot: BossSlotState | null;
  readonly coordinator: GroupCoordinatorSnapshot;
}

export interface EncounterDirectorSavedState {
  readonly defeatedRegularIds: readonly string[];
  readonly bossDefeated: boolean;
}

export interface EncounterDirector {
  syncResidentChunks(readyChunkIds: readonly string[]): EncounterResidencySyncResult;
  markDefeated(spawnId: string): boolean;
  damageSpawn(
    spawnId: string,
    damage: number,
    poiseDamage: number,
    tick: number,
  ): EnemyDamageReport | null;
  respawnAfterRest(): EncounterRespawnResult;
  stepTick(ctx: EncounterStepContext): EncounterStepResult;
  getPlacementCountsByChunk(): Readonly<Record<string, ChunkEncounterPlacementCount>>;
  getActiveAgents(): readonly ActiveEncounterAgent[];
  getAgent(spawnId: string): ActiveEncounterAgent | null;
  getBossSlotState(): BossSlotState | null;
  isDefeated(spawnId: string): boolean;
  getSnapshot(): EncounterDirectorSnapshot;
  exportState(): EncounterDirectorSavedState;
  restoreState(saved: EncounterDirectorSavedState): void;
  dispose(): void;
}

interface InternalActiveEntry {
  readonly spawnId: string;
  readonly enemyId: RegularEnemyProfileId;
  readonly chunkId: string;
  readonly tier: 'basic' | 'elite';
  readonly spawn: EncounterSpawnDefinition;
  readonly enemyDef: EnemyDefinition;
  readonly agent: EnemyStateMachine;
  readonly profileDriver: EnemyProfileDriver;
  readonly isOnboardingFirstEncounter: boolean;
  position: Vec3;
  cooldownTicks: number;
  shouldRaiseGuard: boolean;
  lastSnapshot: EnemyAgentSnapshot;
}

function isRegularProfileId(id: string): id is RegularEnemyProfileId {
  return id === 'hollow-soldier' || id === 'ash-hound' || id === 'fallen-knight';
}

function distXZ(a: Vec3, b: Vec3): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

function deriveSpawnSeed(baseSeed: number, spawnIndex: number): number {
  return ((baseSeed >>> 0) + (spawnIndex + 1) * SPAWN_SEED_STRIDE) >>> 0;
}

function toPublicEntry(entry: InternalActiveEntry): ActiveEncounterAgent {
  return {
    spawnId: entry.spawnId,
    enemyId: entry.enemyId,
    chunkId: entry.chunkId,
    tier: entry.tier,
    spawn: entry.spawn,
    enemyDef: entry.enemyDef,
    agent: entry.agent,
    profileDriver: entry.profileDriver,
    isOnboardingFirstEncounter: entry.isOnboardingFirstEncounter,
    position: { ...entry.position },
    cooldownTicks: entry.cooldownTicks,
    shouldRaiseGuard: entry.shouldRaiseGuard,
    lastSnapshot: entry.lastSnapshot,
  };
}

export function createEncounterDirector(options: EncounterDirectorOptions = {}): EncounterDirector {
  const needsFallback = !options.region || !options.enemies || !options.attacks || !options.tuning;
  const fallbackBundle = needsFallback ? loadValidatedData().bundle : null;

  const region = options.region ?? fallbackBundle!.region;
  const enemies = options.enemies ?? fallbackBundle!.enemies;
  const attacks = options.attacks ?? fallbackBundle!.attacks;
  const tuning = options.tuning ?? fallbackBundle!.combatTuning;
  const waypointGraph = options.waypointGraph ?? buildWaypointGraph(region.navNodes);
  const baseSeed = options.seed ?? DEFAULT_ENCOUNTER_SEED;

  const enemyDefMap = new Map<string, EnemyDefinition>();
  for (const enemy of enemies.enemies) {
    enemyDefMap.set(enemy.id, enemy);
  }

  interface IndexedSpawn {
    readonly index: number;
    readonly spawn: EncounterSpawnDefinition;
    readonly enemyDef: EnemyDefinition;
  }

  const spawnMap = new Map<string, IndexedSpawn>();
  const orderedSpawns: IndexedSpawn[] = [];
  let bossSpawn: IndexedSpawn | null = null;

  for (let i = 0; i < region.spawns.length; i += 1) {
    const spawn = region.spawns[i]!;
    const enemyDef = enemyDefMap.get(spawn.enemyId);
    if (!enemyDef) {
      throw new Error(`Spawn "${spawn.id}" references unknown enemyId "${spawn.enemyId}".`);
    }
    const indexed: IndexedSpawn = { index: i, spawn, enemyDef };
    spawnMap.set(spawn.id, indexed);
    orderedSpawns.push(indexed);
    if (enemyDef.tier === 'boss') {
      bossSpawn = indexed;
    } else if (!isRegularProfileId(enemyDef.id)) {
      throw new Error(
        `Regular spawn "${spawn.id}" has unsupported enemyId "${enemyDef.id}" for EnemyProfileDriver.`,
      );
    }
  }

  // Build immutable placement count breakdown per chunk
  const placementCountsByChunk: Record<string, ChunkEncounterPlacementCount> = {};
  for (const chunk of region.chunks) {
    const chunkSpawns = orderedSpawns.filter((s) => s.spawn.chunkId === chunk.id);
    const byEnemyId: Record<string, number> = {};
    let basic = 0;
    let elite = 0;
    let boss = 0;
    const spawnIds: string[] = [];

    for (const item of chunkSpawns) {
      spawnIds.push(item.spawn.id);
      byEnemyId[item.enemyDef.id] = (byEnemyId[item.enemyDef.id] ?? 0) + 1;
      if (item.enemyDef.tier === 'basic') {
        basic += 1;
      } else if (item.enemyDef.tier === 'elite') {
        elite += 1;
      } else {
        boss += 1;
      }
    }

    placementCountsByChunk[chunk.id] = {
      chunkId: chunk.id,
      total: chunkSpawns.length,
      regular: basic + elite,
      basic,
      elite,
      boss,
      byEnemyId,
      spawnIds,
    };
  }

  const coordinator: GroupCombatCoordinator = createGroupCombatCoordinator({
    tuning,
  });

  const residentChunkIds = new Set<string>();
  const defeatedRegularIds = new Set<string>();
  let bossDefeated = false;
  const activeEntries = new Map<string, InternalActiveEntry>();

  function createEntry(item: IndexedSpawn): InternalActiveEntry {
    const enemyId = item.enemyDef.id as RegularEnemyProfileId;
    const spawnSeed = deriveSpawnSeed(baseSeed, item.index);
    const profileDriver = createEnemyProfileDriver(enemyId, spawnSeed, enemies, attacks, tuning);
    const agent = createEnemyStateMachine({
      config: {
        instanceId: item.spawn.id,
        enemyId: item.spawn.enemyId,
        homePosition: { ...item.spawn.position },
        patrolRadiusM: item.spawn.patrolRadiusM,
        seed: spawnSeed,
      },
      waypointGraph,
      enemies,
      attacks,
      tuning,
      selectAttack: (distM) => profileDriver.selectNextAttack(distM),
    });

    const initialSnapshot = agent.getSnapshot();
    return {
      spawnId: item.spawn.id,
      enemyId,
      chunkId: item.spawn.chunkId,
      tier: item.enemyDef.tier === 'elite' ? 'elite' : 'basic',
      spawn: item.spawn,
      enemyDef: item.enemyDef,
      agent,
      profileDriver,
      isOnboardingFirstEncounter: Boolean(item.spawn.isOnboardingFirstEncounter),
      position: { ...item.spawn.position },
      cooldownTicks: 0,
      shouldRaiseGuard: false,
      lastSnapshot: initialSnapshot,
    };
  }

  function detachEntry(spawnId: string): boolean {
    const existing = activeEntries.get(spawnId);
    if (!existing) {
      return false;
    }
    coordinator.releaseToken(spawnId);
    activeEntries.delete(spawnId);
    options.onChunkSpawnRemoved?.(spawnId, existing.chunkId);
    return true;
  }

  function syncResidentChunks(readyChunkIds: readonly string[]): EncounterResidencySyncResult {
    const nextResidentSet = new Set(readyChunkIds);
    residentChunkIds.clear();
    for (const id of nextResidentSet) {
      residentChunkIds.add(id);
    }

    const removedSpawnIds: string[] = [];
    const addedSpawnIds: string[] = [];

    // 1. Unload/detach active non-resident spawns (preserving defeatedRegularIds & bossDefeated)
    for (const [spawnId, entry] of Array.from(activeEntries.entries())) {
      if (!nextResidentSet.has(entry.chunkId)) {
        if (detachEntry(spawnId)) {
          removedSpawnIds.push(spawnId);
        }
      }
    }

    // 2. Activate regular (basic/elite) spawns whose chunk is ready and not defeated
    for (const item of orderedSpawns) {
      if (item.enemyDef.tier === 'boss') {
        continue;
      }
      if (!nextResidentSet.has(item.spawn.chunkId)) {
        continue;
      }
      if (defeatedRegularIds.has(item.spawn.id)) {
        continue;
      }
      if (activeEntries.has(item.spawn.id)) {
        continue;
      }

      const entry = createEntry(item);
      activeEntries.set(entry.spawnId, entry);
      addedSpawnIds.push(entry.spawnId);
      options.onChunkSpawnAdded?.(toPublicEntry(entry));
    }

    return {
      addedSpawnIds,
      removedSpawnIds,
      activeSpawnIds: [...activeEntries.keys()],
    };
  }

  function buildBossSlotState(): BossSlotState | null {
    if (!bossSpawn) {
      return null;
    }
    return {
      spawnId: bossSpawn.spawn.id,
      enemyId: bossSpawn.spawn.enemyId,
      chunkId: bossSpawn.spawn.chunkId,
      position: { ...bossSpawn.spawn.position },
      isChunkResident: residentChunkIds.has(bossSpawn.spawn.chunkId),
      defeated: bossDefeated,
    };
  }

  return {
    syncResidentChunks,

    markDefeated(spawnId: string): boolean {
      const indexed = spawnMap.get(spawnId);
      if (!indexed) {
        return false;
      }
      if (indexed.enemyDef.tier === 'boss') {
        bossDefeated = true;
        return true;
      }
      defeatedRegularIds.add(spawnId);
      detachEntry(spawnId);
      return true;
    },

    damageSpawn(
      spawnId: string,
      damage: number,
      poiseDamage: number,
      tick: number,
    ): EnemyDamageReport | null {
      const entry = activeEntries.get(spawnId);
      if (!entry) {
        return null;
      }
      const report = entry.agent.applyIncomingDamage(damage, poiseDamage, tick);
      entry.lastSnapshot = entry.agent.getSnapshot();
      if (report.killed || entry.lastSnapshot.state === 'dead') {
        defeatedRegularIds.add(spawnId);
        coordinator.releaseToken(spawnId);
      }
      return report;
    },

    respawnAfterRest(): EncounterRespawnResult {
      defeatedRegularIds.clear();
      coordinator.reset();

      const resetActiveSpawnIds: string[] = [];
      for (const entry of activeEntries.values()) {
        entry.agent.resetAtHome();
        entry.profileDriver.reset();
        entry.position = { ...entry.spawn.position };
        entry.cooldownTicks = 0;
        entry.shouldRaiseGuard = false;
        entry.lastSnapshot = entry.agent.getSnapshot();
        resetActiveSpawnIds.push(entry.spawnId);
      }

      const syncRes = syncResidentChunks([...residentChunkIds]);
      return {
        respawnedSpawnIds: syncRes.addedSpawnIds,
        resetActiveSpawnIds,
        bossDefeated,
      };
    },

    stepTick(ctx: EncounterStepContext): EncounterStepResult {
      const entries = [...activeEntries.values()];
      const newlyDefeatedSpawnIds: string[] = [];

      if (ctx.resolveAgentPosition) {
        for (const entry of entries) {
          entry.position = { ...ctx.resolveAgentPosition(entry.spawnId, entry.position) };
        }
      }

      const coordinatorInputs: CoordinatorAgentInput[] = entries.map((entry) => {
        const snap = entry.agent.getSnapshot();
        entry.lastSnapshot = snap;
        const distToPlayer = distXZ(entry.position, ctx.playerPosition);
        return {
          instanceId: entry.spawnId,
          tier: snap.tier,
          state: snap.state,
          position: entry.position,
          distanceToPlayerM: distToPlayer,
          wantsAttackToken:
            entry.cooldownTicks === 0 && snap.state !== 'dead' && snap.state !== 'stagger',
          inAttackCooldown: entry.cooldownTicks > 0,
        };
      });

      const directives = coordinator.evaluate(coordinatorInputs, ctx.playerPosition);
      const snapshots: EnemyAgentSnapshot[] = [];

      for (const entry of entries) {
        const directive = directives.get(entry.spawnId);
        const prevState = entry.lastSnapshot.state;

        const snap = entry.agent.step({
          tick: ctx.tick,
          playerPosition: ctx.playerPosition,
          playerAlive: ctx.playerAlive,
          playerSprinting: ctx.playerSprinting,
          currentPosition: entry.position,
          ...(ctx.raycastEnvironment ? { raycastEnvironment: ctx.raycastEnvironment } : {}),
          hasAttackToken: directive?.hasAttackToken ?? false,
          isActiveInProximity: directive?.isActiveInProximity ?? false,
          strafeDirectionSign: directive?.strafeDirectionSign ?? 1,
        });

        if (snap.state === 'dead' && !defeatedRegularIds.has(entry.spawnId)) {
          defeatedRegularIds.add(entry.spawnId);
          coordinator.releaseToken(entry.spawnId);
          newlyDefeatedSpawnIds.push(entry.spawnId);
        }

        if (prevState === 'recover' && snap.state !== 'recover') {
          entry.cooldownTicks = DEFAULT_POST_ATTACK_COOLDOWN_TICKS;
        } else if (entry.cooldownTicks > 0) {
          entry.cooldownTicks -= 1;
        }

        entry.shouldRaiseGuard = entry.profileDriver.shouldRaiseGuard(
          snap.state,
          snap.distanceToPlayerM,
          entry.cooldownTicks > 0,
        );

        if (ctx.applyDesiredVelocity) {
          const updated = ctx.applyDesiredVelocity(
            entry.spawnId,
            snap.desiredVelocity,
            entry.position,
            snap,
          );
          if (updated) {
            entry.position = { ...updated };
          }
        } else if (ctx.integrateVelocity !== false) {
          entry.position = {
            x: entry.position.x + snap.desiredVelocity.x * FIXED_DT_SEC,
            y: entry.position.y + snap.desiredVelocity.y * FIXED_DT_SEC,
            z: entry.position.z + snap.desiredVelocity.z * FIXED_DT_SEC,
          };
        }

        entry.lastSnapshot = snap;
        snapshots.push(snap);
      }

      return {
        tick: ctx.tick,
        snapshots,
        coordinator: coordinator.getSnapshot(),
        activeCount: snapshots.length,
        newlyDefeatedSpawnIds,
      };
    },

    getPlacementCountsByChunk(): Readonly<Record<string, ChunkEncounterPlacementCount>> {
      return placementCountsByChunk;
    },

    getActiveAgents(): readonly ActiveEncounterAgent[] {
      return [...activeEntries.values()].map(toPublicEntry);
    },

    getAgent(spawnId: string): ActiveEncounterAgent | null {
      const found = activeEntries.get(spawnId);
      return found ? toPublicEntry(found) : null;
    },

    getBossSlotState(): BossSlotState | null {
      return buildBossSlotState();
    },

    isDefeated(spawnId: string): boolean {
      const indexed = spawnMap.get(spawnId);
      if (!indexed) {
        return false;
      }
      if (indexed.enemyDef.tier === 'boss') {
        return bossDefeated;
      }
      return defeatedRegularIds.has(spawnId);
    },

    getSnapshot(): EncounterDirectorSnapshot {
      const regularSorted = [...defeatedRegularIds].sort();
      const allDefeated =
        bossDefeated && bossSpawn ? [...regularSorted, bossSpawn.spawn.id].sort() : regularSorted;
      return {
        totalPlacements: orderedSpawns.length,
        residentChunkIds: [...residentChunkIds].sort(),
        activeSpawnIds: [...activeEntries.keys()],
        defeatedRegularSpawnIds: regularSorted,
        defeatedSpawnIds: allDefeated,
        bossDefeated,
        bossSlot: buildBossSlotState(),
        coordinator: coordinator.getSnapshot(),
      };
    },

    exportState(): EncounterDirectorSavedState {
      return {
        defeatedRegularIds: [...defeatedRegularIds].sort(),
        bossDefeated,
      };
    },

    restoreState(saved: EncounterDirectorSavedState): void {
      defeatedRegularIds.clear();
      for (const id of saved.defeatedRegularIds) {
        const indexed = spawnMap.get(id);
        if (indexed && indexed.enemyDef.tier !== 'boss') {
          defeatedRegularIds.add(id);
        }
      }
      bossDefeated = Boolean(saved.bossDefeated);

      for (const id of [...activeEntries.keys()]) {
        if (defeatedRegularIds.has(id)) {
          detachEntry(id);
        }
      }

      syncResidentChunks([...residentChunkIds]);
    },

    dispose(): void {
      for (const spawnId of [...activeEntries.keys()]) {
        detachEntry(spawnId);
      }
      residentChunkIds.clear();
      coordinator.reset();
    },
  };
}
