import { msToTicks } from '../clock/simulation-clock';

export type InputActionId =
  | 'lightAttack'
  | 'heavyAttack'
  | 'dodge'
  | 'parry'
  | 'guard'
  | 'sprint'
  | 'lockOn'
  | 'interact'
  | 'heal'
  | 'skill1'
  | 'skill2'
  | 'cycleTargetLeft'
  | 'cycleTargetRight'
  | 'menuInventory'
  | 'menuSkills'
  | 'menuQuest'
  | 'menuMap'
  | 'pause';

export const ALL_INPUT_ACTION_IDS: readonly InputActionId[] = [
  'lightAttack',
  'heavyAttack',
  'dodge',
  'parry',
  'guard',
  'sprint',
  'lockOn',
  'interact',
  'heal',
  'skill1',
  'skill2',
  'cycleTargetLeft',
  'cycleTargetRight',
  'menuInventory',
  'menuSkills',
  'menuQuest',
  'menuMap',
  'pause',
];

export function createEmptyActionMap(initialValue = false): Record<InputActionId, boolean> {
  return {
    lightAttack: initialValue,
    heavyAttack: initialValue,
    dodge: initialValue,
    parry: initialValue,
    guard: initialValue,
    sprint: initialValue,
    lockOn: initialValue,
    interact: initialValue,
    heal: initialValue,
    skill1: initialValue,
    skill2: initialValue,
    cycleTargetLeft: initialValue,
    cycleTargetRight: initialValue,
    menuInventory: initialValue,
    menuSkills: initialValue,
    menuQuest: initialValue,
    menuMap: initialValue,
    pause: initialValue,
  };
}

export type CombatBufferedActionId =
  'lightAttack' | 'heavyAttack' | 'dodge' | 'parry' | 'skill1' | 'skill2' | 'heal';

export const INPUT_BUFFER_WINDOW_MS = 150;
export const INPUT_BUFFER_WINDOW_TICKS = msToTicks(INPUT_BUFFER_WINDOW_MS);

export interface InputSnapshot {
  readonly tick: number;
  readonly monotonicMs: number;
  readonly moveX: number;
  readonly moveZ: number;
  readonly lookDeltaX: number;
  readonly lookDeltaY: number;
  readonly held: Readonly<Record<InputActionId, boolean>>;
  readonly pressed: Readonly<Record<InputActionId, boolean>>;
  readonly released: Readonly<Record<InputActionId, boolean>>;
  readonly pointerLocked: boolean;
  readonly activeDevice: 'kbm' | 'gamepad';
}

export interface BufferedCommand {
  readonly action: CombatBufferedActionId;
  readonly queuedAtMs: number;
  readonly expiresAtMs: number;
  readonly expiresAtTick: number;
}

export interface InputBuffer {
  queue(action: CombatBufferedActionId, monotonicMs: number, currentTick: number): void;
  consumeIfValid(
    allowedActions: readonly CombatBufferedActionId[],
    monotonicMs: number,
    currentTick: number,
  ): CombatBufferedActionId | null;
  clear(): void;
  peek(): BufferedCommand | null;
}

export function createInputBuffer(): InputBuffer {
  let pending: BufferedCommand | null = null;

  return {
    queue(action, monotonicMs, currentTick): void {
      pending = {
        action,
        queuedAtMs: monotonicMs,
        expiresAtMs: monotonicMs + INPUT_BUFFER_WINDOW_MS,
        expiresAtTick: currentTick + INPUT_BUFFER_WINDOW_TICKS,
      };
    },
    consumeIfValid(allowedActions, monotonicMs, currentTick): CombatBufferedActionId | null {
      if (!pending) {
        return null;
      }
      if (monotonicMs > pending.expiresAtMs && currentTick > pending.expiresAtTick) {
        pending = null;
        return null;
      }
      if (!allowedActions.includes(pending.action)) {
        return null;
      }
      const action = pending.action;
      pending = null;
      return action;
    },
    clear(): void {
      pending = null;
    },
    peek(): BufferedCommand | null {
      return pending;
    },
  };
}
