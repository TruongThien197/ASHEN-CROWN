import type { EventQueue } from '../../core/events/game-events';
import type { PhysicsMovementPort, Vec3 } from '../../core/physics/physics-port';
import {
  loadValidatedData,
  type RegionCatalog,
  type RegionChunkDefinition,
  type ShortcutDefinition,
} from '../../data';

export const SHORTCUT_INTERACT_RADIUS_M = 2.8;
export const SHORTCUT_SIDE_CLEARANCE_EPS_M = 0.05;

export interface ShortcutSavedState {
  readonly openedShortcutIds: readonly string[];
}

export type ShortcutUnlockResult =
  | {
      readonly ok: true;
      readonly reason: 'unlocked';
      readonly shortcutId: string;
    }
  | {
      readonly ok: false;
      readonly reason:
        'unknown-shortcut' | 'already-open' | 'out-of-range' | 'locked-from-this-side';
      readonly shortcutId: string;
    };

export interface ShortcutControllerOptions {
  readonly region?: RegionCatalog;
  readonly eventQueue?: EventQueue;
  readonly initialState?: ShortcutSavedState;
}

export interface ShortcutController {
  getAllShortcuts(): readonly ShortcutDefinition[];
  getShortcut(shortcutId: string): ShortcutDefinition | null;
  isShortcutOpen(shortcutId: string): boolean;
  getOpenedShortcutIds(): readonly string[];
  isOnUnlockSide(shortcutId: string, playerPos: Vec3): boolean;
  findInteractableShortcut(playerPos: Vec3): ShortcutDefinition | null;
  tryUnlockShortcut(
    shortcutId: string,
    playerPos: Vec3,
    tick: number,
    physics?: PhysicsMovementPort,
  ): ShortcutUnlockResult;
  syncGateColliders(physics: PhysicsMovementPort): void;
  exportState(): ShortcutSavedState;
  restoreState(saved: ShortcutSavedState, physics?: PhysicsMovementPort): void;
}

function distance3D(a: Vec3, b: Vec3): number {
  return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
}

function chunkCenterXZ(chunk: RegionChunkDefinition): { readonly x: number; readonly z: number } {
  return {
    x: (chunk.boundsMin.x + chunk.boundsMax.x) * 0.5,
    z: (chunk.boundsMin.z + chunk.boundsMax.z) * 0.5,
  };
}

function checkUnlockSideDirection(
  shortcut: ShortcutDefinition,
  playerPos: Vec3,
  chunkMap: ReadonlyMap<string, RegionChunkDefinition>,
): boolean {
  const unlockChunk = chunkMap.get(shortcut.unlockFromSide);
  const otherChunkId = shortcut.connectsChunks.find((id) => id !== shortcut.unlockFromSide);
  const otherChunk = otherChunkId ? chunkMap.get(otherChunkId) : undefined;

  if (!unlockChunk || !otherChunk) {
    return false;
  }

  const unlockCenter = chunkCenterXZ(unlockChunk);
  const otherCenter = chunkCenterXZ(otherChunk);
  const dx = unlockCenter.x - otherCenter.x;
  const dz = unlockCenter.z - otherCenter.z;

  if (Math.abs(dx) >= Math.abs(dz)) {
    const signX = dx >= 0 ? 1 : -1;
    return (playerPos.x - shortcut.position.x) * signX > SHORTCUT_SIDE_CLEARANCE_EPS_M;
  }

  const signZ = dz >= 0 ? 1 : -1;
  return (playerPos.z - shortcut.position.z) * signZ > SHORTCUT_SIDE_CLEARANCE_EPS_M;
}

export function createShortcutController(
  options: ShortcutControllerOptions = {},
): ShortcutController {
  const region = options.region ?? loadValidatedData().bundle.region;
  const eventQueue = options.eventQueue;

  const chunkMap = new Map<string, RegionChunkDefinition>();
  for (const chunk of region.chunks) {
    chunkMap.set(chunk.id, chunk);
  }

  const shortcutMap = new Map<string, ShortcutDefinition>();
  for (const shortcut of region.shortcuts) {
    shortcutMap.set(shortcut.id, shortcut);
  }

  const openedSet = new Set<string>();
  if (options.initialState) {
    for (const id of options.initialState.openedShortcutIds) {
      if (shortcutMap.has(id)) {
        openedSet.add(id);
      }
    }
  }

  function syncAllGates(physics: PhysicsMovementPort): void {
    for (const shortcut of region.shortcuts) {
      physics.setGateColliderState(shortcut.id, !openedSet.has(shortcut.id));
    }
  }

  return {
    getAllShortcuts(): readonly ShortcutDefinition[] {
      return region.shortcuts;
    },

    getShortcut(shortcutId: string): ShortcutDefinition | null {
      return shortcutMap.get(shortcutId) ?? null;
    },

    isShortcutOpen(shortcutId: string): boolean {
      return openedSet.has(shortcutId);
    },

    getOpenedShortcutIds(): readonly string[] {
      return region.shortcuts.filter((s) => openedSet.has(s.id)).map((s) => s.id);
    },

    isOnUnlockSide(shortcutId: string, playerPos: Vec3): boolean {
      const shortcut = shortcutMap.get(shortcutId);
      if (!shortcut) {
        return false;
      }
      return checkUnlockSideDirection(shortcut, playerPos, chunkMap);
    },

    findInteractableShortcut(playerPos: Vec3): ShortcutDefinition | null {
      let closest: ShortcutDefinition | null = null;
      let closestDist = Number.POSITIVE_INFINITY;
      for (const shortcut of region.shortcuts) {
        const d = distance3D(playerPos, shortcut.position);
        if (d <= SHORTCUT_INTERACT_RADIUS_M && d < closestDist) {
          closestDist = d;
          closest = shortcut;
        }
      }
      return closest;
    },

    tryUnlockShortcut(
      shortcutId: string,
      playerPos: Vec3,
      tick: number,
      physics?: PhysicsMovementPort,
    ): ShortcutUnlockResult {
      const shortcut = shortcutMap.get(shortcutId);
      if (!shortcut) {
        return {
          ok: false,
          reason: 'unknown-shortcut',
          shortcutId,
        };
      }

      if (openedSet.has(shortcutId)) {
        return {
          ok: false,
          reason: 'already-open',
          shortcutId,
        };
      }

      if (distance3D(playerPos, shortcut.position) > SHORTCUT_INTERACT_RADIUS_M) {
        return {
          ok: false,
          reason: 'out-of-range',
          shortcutId,
        };
      }

      if (!checkUnlockSideDirection(shortcut, playerPos, chunkMap)) {
        return {
          ok: false,
          reason: 'locked-from-this-side',
          shortcutId,
        };
      }

      openedSet.add(shortcutId);
      physics?.setGateColliderState(shortcutId, false);
      eventQueue?.push({
        type: 'ShortcutOpened',
        tick,
        shortcutId,
      });

      return {
        ok: true,
        reason: 'unlocked',
        shortcutId,
      };
    },

    syncGateColliders(physics: PhysicsMovementPort): void {
      syncAllGates(physics);
    },

    exportState(): ShortcutSavedState {
      return {
        openedShortcutIds: this.getOpenedShortcutIds(),
      };
    },

    restoreState(saved: ShortcutSavedState, physics?: PhysicsMovementPort): void {
      openedSet.clear();
      for (const id of saved.openedShortcutIds) {
        if (shortcutMap.has(id)) {
          openedSet.add(id);
        }
      }
      if (physics) {
        syncAllGates(physics);
      }
    },
  };
}
