import {
  assertNoUnknownKeys,
  isPlainObject,
  type ValidationIssue,
  type ValidationResult,
} from '../validation/validator';
import { ALL_INPUT_ACTION_IDS, type InputActionId } from './input-types';

export type MoveAxisActionId = 'moveForward' | 'moveBackward' | 'moveLeft' | 'moveRight';

export type BindableInputId = MoveAxisActionId | InputActionId;

export type InputCode = string;

export type KeyBindingsMap = Readonly<Record<BindableInputId, InputCode>>;

export const MOVE_AXIS_ACTION_IDS: readonly MoveAxisActionId[] = [
  'moveForward',
  'moveBackward',
  'moveLeft',
  'moveRight',
];

export const ALL_BINDABLE_INPUT_IDS: readonly BindableInputId[] = [
  ...MOVE_AXIS_ACTION_IDS,
  ...ALL_INPUT_ACTION_IDS,
];

const BINDABLE_INPUT_SET: ReadonlySet<string> = new Set(ALL_BINDABLE_INPUT_IDS);

export const DEFAULT_KEY_BINDINGS: KeyBindingsMap = {
  moveForward: 'KeyW',
  moveBackward: 'KeyS',
  moveLeft: 'KeyA',
  moveRight: 'KeyD',
  sprint: 'ShiftLeft',
  dodge: 'Space',
  lightAttack: 'Mouse0',
  guard: 'Mouse2',
  heavyAttack: 'KeyF',
  parry: 'KeyQ',
  lockOn: 'Tab',
  interact: 'KeyE',
  heal: 'KeyR',
  skill1: 'Digit1',
  skill2: 'Digit2',
  cycleTargetLeft: 'BracketLeft',
  cycleTargetRight: 'BracketRight',
  menuInventory: 'KeyI',
  menuSkills: 'KeyK',
  menuQuest: 'KeyJ',
  menuMap: 'KeyM',
  pause: 'Escape',
};

const VALID_INPUT_CODE_PATTERN =
  /^(Key[A-Z]|Digit[0-9]|Numpad([0-9]|Add|Subtract|Multiply|Divide|Decimal|Enter)|F([1-9]|1[0-2])|Arrow(Up|Down|Left|Right)|Mouse[0-4]|Space|Tab|ShiftLeft|ShiftRight|ControlLeft|ControlRight|AltLeft|AltRight|Escape|Enter|Backspace|BracketLeft|BracketRight|Backslash|Semicolon|Quote|Comma|Period|Slash|Backquote|Minus|Equal|CapsLock|Home|End|PageUp|PageDown|Insert|Delete)$/;

export function isBindableInputId(value: string): value is BindableInputId {
  return BINDABLE_INPUT_SET.has(value);
}

export function isValidInputCode(code: unknown): code is InputCode {
  return typeof code === 'string' && VALID_INPUT_CODE_PATTERN.test(code);
}

export function resetBindings(): KeyBindingsMap {
  return { ...DEFAULT_KEY_BINDINGS };
}

export function validateBindings(raw: unknown): ValidationResult<KeyBindingsMap> {
  const issues: ValidationIssue[] = [];
  if (!isPlainObject(raw)) {
    return {
      ok: false,
      issues: [{ path: 'keyBindings', message: 'Expected keyBindings plain object.' }],
    };
  }

  assertNoUnknownKeys(raw, BINDABLE_INPUT_SET, 'keyBindings', issues);

  const seenCodes = new Map<string, BindableInputId>();
  const validated: Record<string, InputCode> = {};

  for (const action of ALL_BINDABLE_INPUT_IDS) {
    const code = raw[action];
    if (!isValidInputCode(code)) {
      issues.push({
        path: `keyBindings.${action}`,
        message: `Invalid or missing input code for "${action}".`,
      });
      continue;
    }

    const existingAction = seenCodes.get(code);
    if (existingAction !== undefined) {
      issues.push({
        path: `keyBindings.${action}`,
        message: `Duplicate binding code "${code}" already assigned to "${existingAction}".`,
      });
      continue;
    }

    seenCodes.set(code, action);
    validated[action] = code;
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }

  return {
    ok: true,
    value: validated as unknown as KeyBindingsMap,
  };
}

export type RebindErrorCode = 'INVALID_ACTION' | 'INVALID_CODE' | 'BINDING_CONFLICT';

export type RebindResult =
  | {
      readonly ok: true;
      readonly bindings: KeyBindingsMap;
    }
  | {
      readonly ok: false;
      readonly errorCode: RebindErrorCode;
      readonly message: string;
      readonly conflictingAction?: BindableInputId;
      readonly code?: InputCode;
    };

export function rebindAction(
  bindings: KeyBindingsMap,
  action: BindableInputId,
  newCode: InputCode,
): RebindResult {
  if (!isBindableInputId(action)) {
    return {
      ok: false,
      errorCode: 'INVALID_ACTION',
      message: `Unknown bindable action "${String(action)}".`,
    };
  }

  if (!isValidInputCode(newCode)) {
    return {
      ok: false,
      errorCode: 'INVALID_CODE',
      code: String(newCode),
      message: `Invalid input code "${String(newCode)}".`,
    };
  }

  for (const existingAction of ALL_BINDABLE_INPUT_IDS) {
    if (existingAction !== action && bindings[existingAction] === newCode) {
      return {
        ok: false,
        errorCode: 'BINDING_CONFLICT',
        conflictingAction: existingAction,
        code: newCode,
        message: `Input "${newCode}" is already bound to "${existingAction}".`,
      };
    }
  }

  if (bindings[action] === newCode) {
    return {
      ok: true,
      bindings: { ...bindings },
    };
  }

  return {
    ok: true,
    bindings: {
      ...bindings,
      [action]: newCode,
    },
  };
}

export function buildReverseBindingLookup(
  bindings: KeyBindingsMap,
): ReadonlyMap<InputCode, BindableInputId> {
  const lookup = new Map<InputCode, BindableInputId>();
  for (const action of ALL_BINDABLE_INPUT_IDS) {
    lookup.set(bindings[action], action);
  }
  return lookup;
}
