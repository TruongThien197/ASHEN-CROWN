import type { EventQueue } from '../../core/events/game-events';
import type { Vec3 } from '../../core/physics/physics-port';
import { loadValidatedData, type RegionCatalog, type ShrineDefinition } from '../../data';

export const SHRINE_INTERACT_RADIUS_M = 2.6;

export interface ShrineSavedState {
  readonly unlockedShrineIds: readonly string[];
  readonly activeCheckpointId: string;
}

export interface ShrineRestSuccess {
  readonly ok: true;
  readonly shrineId: string;
  readonly newlyUnlocked: boolean;
  readonly activeCheckpointId: string;
  readonly restoredHp: true;
  readonly restoredStamina: true;
  readonly restoredFlaskCharges: true;
  readonly resetResonance: true;
  readonly respawnNonBossEnemies: true;
  readonly spawnPosition: Vec3;
  readonly spawnFacingRad: number;
  readonly chunkId: string;
}

export interface ShrineRestFailure {
  readonly ok: false;
  readonly reason: 'unknown-shrine' | 'out-of-range';
  readonly shrineId: string;
}

export type ShrineRestResult = ShrineRestSuccess | ShrineRestFailure;

export interface FastTravelSuccess {
  readonly ok: true;
  readonly shrineId: string;
  readonly chunkId: string;
  readonly spawnPosition: Vec3;
  readonly spawnFacingRad: number;
}

export interface FastTravelFailure {
  readonly ok: false;
  readonly reason:
    'unknown-shrine' | 'shrine-locked' | 'already-at-shrine' | 'blocked-by-combat-or-boss';
  readonly shrineId: string;
}

export type FastTravelResult = FastTravelSuccess | FastTravelFailure;

export interface FastTravelOptions {
  readonly fromShrineId?: string | null;
  readonly combatLocked?: boolean;
  readonly bossEncounterActive?: boolean;
}

export interface ShrineControllerOptions {
  readonly region?: RegionCatalog;
  readonly eventQueue?: EventQueue;
  readonly initialState?: ShrineSavedState;
}

export interface ShrineController {
  getAllShrines(): readonly ShrineDefinition[];
  getShrine(shrineId: string): ShrineDefinition | null;
  isUnlocked(shrineId: string): boolean;
  getUnlockedShrineIds(): readonly string[];
  getActiveCheckpointId(): string;
  getActiveCheckpoint(): ShrineDefinition;
  findInteractableShrine(playerPos: Vec3): ShrineDefinition | null;
  unlockShrine(shrineId: string): boolean;
  restAtShrine(shrineId: string, tick: number, playerPos?: Vec3): ShrineRestResult;
  getFastTravelTargets(
    fromShrineId: string | null,
    combatOrBossLocked?: boolean,
  ): readonly ShrineDefinition[];
  fastTravelTo(targetShrineId: string, options?: FastTravelOptions): FastTravelResult;
  exportState(): ShrineSavedState;
  restoreState(saved: ShrineSavedState): void;
}

function distance3D(a: Vec3, b: Vec3): number {
  return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
}

export function createShrineController(options: ShrineControllerOptions = {}): ShrineController {
  const region = options.region ?? loadValidatedData().bundle.region;
  const eventQueue = options.eventQueue;

  const shrineMap = new Map<string, ShrineDefinition>();
  for (const shrine of region.shrines) {
    shrineMap.set(shrine.id, shrine);
  }

  const unlockedSet = new Set<string>();
  let activeCheckpointId = region.initialSpawnShrineId;

  function initDefaults(): void {
    unlockedSet.clear();
    for (const shrine of region.shrines) {
      if (shrine.startsUnlocked || shrine.id === region.initialSpawnShrineId) {
        unlockedSet.add(shrine.id);
      }
    }
    activeCheckpointId = region.initialSpawnShrineId;
  }

  function applySavedState(saved: ShrineSavedState): void {
    unlockedSet.clear();
    for (const shrine of region.shrines) {
      if (shrine.startsUnlocked) {
        unlockedSet.add(shrine.id);
      }
    }
    for (const id of saved.unlockedShrineIds) {
      if (shrineMap.has(id)) {
        unlockedSet.add(id);
      }
    }
    if (shrineMap.has(saved.activeCheckpointId)) {
      activeCheckpointId = saved.activeCheckpointId;
      unlockedSet.add(saved.activeCheckpointId);
    } else {
      activeCheckpointId = region.initialSpawnShrineId;
      unlockedSet.add(region.initialSpawnShrineId);
    }
  }

  initDefaults();
  if (options.initialState) {
    applySavedState(options.initialState);
  }

  return {
    getAllShrines(): readonly ShrineDefinition[] {
      return region.shrines;
    },

    getShrine(shrineId: string): ShrineDefinition | null {
      return shrineMap.get(shrineId) ?? null;
    },

    isUnlocked(shrineId: string): boolean {
      return unlockedSet.has(shrineId);
    },

    getUnlockedShrineIds(): readonly string[] {
      return region.shrines.filter((s) => unlockedSet.has(s.id)).map((s) => s.id);
    },

    getActiveCheckpointId(): string {
      return activeCheckpointId;
    },

    getActiveCheckpoint(): ShrineDefinition {
      const shrine = shrineMap.get(activeCheckpointId) ?? region.shrines[0];
      if (!shrine) {
        throw new Error('RegionCatalog contains no shrines.');
      }
      return shrine;
    },

    findInteractableShrine(playerPos: Vec3): ShrineDefinition | null {
      let closest: ShrineDefinition | null = null;
      let closestDist = Number.POSITIVE_INFINITY;
      for (const shrine of region.shrines) {
        const d = distance3D(playerPos, shrine.position);
        if (d <= SHRINE_INTERACT_RADIUS_M && d < closestDist) {
          closestDist = d;
          closest = shrine;
        }
      }
      return closest;
    },

    unlockShrine(shrineId: string): boolean {
      if (!shrineMap.has(shrineId) || unlockedSet.has(shrineId)) {
        return false;
      }
      unlockedSet.add(shrineId);
      return true;
    },

    restAtShrine(shrineId: string, tick: number, playerPos?: Vec3): ShrineRestResult {
      const shrine = shrineMap.get(shrineId);
      if (!shrine) {
        return {
          ok: false,
          reason: 'unknown-shrine',
          shrineId,
        };
      }
      if (playerPos && distance3D(playerPos, shrine.position) > SHRINE_INTERACT_RADIUS_M) {
        return {
          ok: false,
          reason: 'out-of-range',
          shrineId,
        };
      }

      const newlyUnlocked = !unlockedSet.has(shrineId);
      unlockedSet.add(shrineId);
      activeCheckpointId = shrineId;

      eventQueue?.push({
        type: 'ShrineRested',
        tick,
        shrineId,
      });

      return {
        ok: true,
        shrineId,
        newlyUnlocked,
        activeCheckpointId,
        restoredHp: true,
        restoredStamina: true,
        restoredFlaskCharges: true,
        resetResonance: true,
        respawnNonBossEnemies: true,
        spawnPosition: { ...shrine.position },
        spawnFacingRad: shrine.spawnFacingRad,
        chunkId: shrine.chunkId,
      };
    },

    getFastTravelTargets(
      fromShrineId: string | null,
      combatOrBossLocked = false,
    ): readonly ShrineDefinition[] {
      if (combatOrBossLocked) {
        return [];
      }
      return region.shrines.filter(
        (shrine) => unlockedSet.has(shrine.id) && shrine.id !== fromShrineId,
      );
    },

    fastTravelTo(targetShrineId: string, travelOpts: FastTravelOptions = {}): FastTravelResult {
      if (travelOpts.combatLocked || travelOpts.bossEncounterActive) {
        return {
          ok: false,
          reason: 'blocked-by-combat-or-boss',
          shrineId: targetShrineId,
        };
      }

      const target = shrineMap.get(targetShrineId);
      if (!target) {
        return {
          ok: false,
          reason: 'unknown-shrine',
          shrineId: targetShrineId,
        };
      }

      if (!unlockedSet.has(targetShrineId)) {
        return {
          ok: false,
          reason: 'shrine-locked',
          shrineId: targetShrineId,
        };
      }

      if (travelOpts.fromShrineId && travelOpts.fromShrineId === targetShrineId) {
        return {
          ok: false,
          reason: 'already-at-shrine',
          shrineId: targetShrineId,
        };
      }

      activeCheckpointId = targetShrineId;
      return {
        ok: true,
        shrineId: targetShrineId,
        chunkId: target.chunkId,
        spawnPosition: { ...target.position },
        spawnFacingRad: target.spawnFacingRad,
      };
    },

    exportState(): ShrineSavedState {
      return {
        unlockedShrineIds: this.getUnlockedShrineIds(),
        activeCheckpointId,
      };
    },

    restoreState(saved: ShrineSavedState): void {
      applySavedState(saved);
    },
  };
}
