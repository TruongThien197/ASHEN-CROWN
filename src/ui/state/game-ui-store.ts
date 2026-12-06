import { create } from 'zustand';
import {
  createInitialGameUiSnapshot,
  type GameUiCommandHandler,
  type GameUiSnapshot,
} from '../../game/rpg/game-session';

/**
 * Maximum UI read-model HUD refresh cadence: 20 Hz (50 ms minimum interval).
 */
export const SNAPSHOT_MIN_INTERVAL_MS = 50;

export type GameUiCommandName = keyof GameUiCommandHandler;

export type GameUiCommandArgs<K extends GameUiCommandName> = Parameters<
  NonNullable<GameUiCommandHandler[K]>
>;

export type GameUiCommandReturn<K extends GameUiCommandName> = ReturnType<
  NonNullable<GameUiCommandHandler[K]>
>;

export interface GameUiStoreState {
  readonly snapshot: GameUiSnapshot;
  readonly commands: GameUiCommandHandler | null;
  readonly lastHudFlushMs: number;
  pushSnapshot(next: GameUiSnapshot, immediate?: boolean, nowMs?: number): boolean;
  flushPending(nowMs?: number): boolean;
  hasPendingSnapshot(): boolean;
  bindCommands(handler: GameUiCommandHandler | null): void;
  dispatchCommand<K extends GameUiCommandName>(
    name: K,
    ...args: GameUiCommandArgs<K>
  ): GameUiCommandReturn<K> | undefined;
  resetStore(initialSnapshot?: GameUiSnapshot): void;
}

function getDefaultNowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function isDiscreteSnapshotChange(prev: GameUiSnapshot, next: GameUiSnapshot): boolean {
  if (next.screen !== 'hud' || prev.screen !== next.screen) {
    return true;
  }
  if (prev.simulationFrozen !== next.simulationFrozen) {
    return true;
  }
  if (prev.screenStack.length !== next.screenStack.length) {
    return true;
  }
  if (prev.errorModal !== next.errorModal) {
    return true;
  }
  if (prev.hud.ariaAnnouncement !== next.hud.ariaAnnouncement) {
    return true;
  }
  if (prev.hud.interactPrompt !== next.hud.interactPrompt) {
    return true;
  }
  if (
    prev.hud.objectiveText !== next.hud.objectiveText ||
    prev.hud.objectiveExpanded !== next.hud.objectiveExpanded
  ) {
    return true;
  }
  if (prev.hud.activeChunkId !== next.hud.activeChunkId) {
    return true;
  }
  if (
    prev.hud.boss?.active !== next.hud.boss?.active ||
    prev.hud.boss?.phase !== next.hud.boss?.phase
  ) {
    return true;
  }
  if (
    prev.hud.flaskCharges !== next.hud.flaskCharges ||
    prev.hud.balmCount !== next.hud.balmCount
  ) {
    return true;
  }
  if (prev.hud.cinders !== next.hud.cinders) {
    return true;
  }
  if (prev.hud.onboardingPrompt?.stage !== next.hud.onboardingPrompt?.stage) {
    return true;
  }
  if (prev.completion.bossDefeated !== next.completion.bossDefeated) {
    return true;
  }
  return false;
}

let pendingHudSnapshot: GameUiSnapshot | null = null;

export const useGameUiStore = create<GameUiStoreState>()((set, get) => ({
  snapshot: createInitialGameUiSnapshot(),
  commands: null,
  lastHudFlushMs: -SNAPSHOT_MIN_INTERVAL_MS,

  pushSnapshot(next: GameUiSnapshot, immediate = false, nowMs?: number): boolean {
    const state = get();
    const resolvedNowMs = nowMs ?? getDefaultNowMs();
    const discrete = immediate || isDiscreteSnapshotChange(state.snapshot, next);

    if (discrete) {
      pendingHudSnapshot = null;
      set({
        snapshot: next,
        lastHudFlushMs: resolvedNowMs,
      });
      return true;
    }

    const elapsedMs = resolvedNowMs - state.lastHudFlushMs;
    if (elapsedMs >= SNAPSHOT_MIN_INTERVAL_MS) {
      pendingHudSnapshot = null;
      set({
        snapshot: next,
        lastHudFlushMs: resolvedNowMs,
      });
      return true;
    }

    // Throttled: buffer latest HUD snapshot without triggering a React re-render
    pendingHudSnapshot = next;
    return false;
  },

  flushPending(nowMs?: number): boolean {
    if (!pendingHudSnapshot) {
      return false;
    }
    const state = get();
    const resolvedNowMs = nowMs ?? getDefaultNowMs();
    if (resolvedNowMs - state.lastHudFlushMs < SNAPSHOT_MIN_INTERVAL_MS) {
      return false;
    }
    const next = pendingHudSnapshot;
    pendingHudSnapshot = null;
    set({
      snapshot: next,
      lastHudFlushMs: resolvedNowMs,
    });
    return true;
  },

  hasPendingSnapshot(): boolean {
    return pendingHudSnapshot !== null;
  },

  bindCommands(handler: GameUiCommandHandler | null): void {
    set({ commands: handler });
  },

  dispatchCommand<K extends GameUiCommandName>(
    name: K,
    ...args: GameUiCommandArgs<K>
  ): GameUiCommandReturn<K> | undefined {
    const handler = get().commands;
    if (!handler) {
      return undefined;
    }
    const fn = handler[name] as
      ((...commandArgs: GameUiCommandArgs<K>) => GameUiCommandReturn<K>) | undefined;
    if (!fn) {
      return undefined;
    }
    return fn.apply(handler, args);
  },

  resetStore(initialSnapshot?: GameUiSnapshot): void {
    pendingHudSnapshot = null;
    set({
      snapshot: initialSnapshot ?? createInitialGameUiSnapshot(),
      commands: null,
      lastHudFlushMs: -SNAPSHOT_MIN_INTERVAL_MS,
    });
  },
}));

export function dispatchGameUiCommand<K extends GameUiCommandName>(
  name: K,
  ...args: GameUiCommandArgs<K>
): GameUiCommandReturn<K> | undefined {
  return useGameUiStore.getState().dispatchCommand(name, ...args);
}
