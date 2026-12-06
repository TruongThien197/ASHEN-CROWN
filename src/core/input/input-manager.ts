import {
  ALL_BINDABLE_INPUT_IDS,
  buildReverseBindingLookup,
  resetBindings,
  type BindableInputId,
  type InputCode,
  type KeyBindingsMap,
} from './input-bindings';
import { ALL_INPUT_ACTION_IDS, createEmptyActionMap, type InputSnapshot } from './input-types';

export const DEFAULT_MOUSE_SENSITIVITY = 0.0022;

export interface InputStateTrackerOptions {
  readonly bindings?: KeyBindingsMap;
  readonly mouseSensitivity?: number;
}

export interface InputStateTracker {
  handleKeyDown(code: string, repeat: boolean, monotonicMs: number): boolean;
  handleKeyUp(code: string, monotonicMs: number): boolean;
  handleMouseDown(button: number, monotonicMs: number): boolean;
  handleMouseUp(button: number, monotonicMs: number): boolean;
  handleMouseMove(movementX: number, movementY: number, pointerLockedOverride?: boolean): void;
  setPointerLocked(locked: boolean): void;
  isPointerLocked(): boolean;
  setBindings(bindings: KeyBindingsMap): void;
  getBindings(): KeyBindingsMap;
  setMouseSensitivity(sensitivity: number): void;
  getMouseSensitivity(): number;
  isActionHeld(action: BindableInputId): boolean;
  isBoundCode(code: string): boolean;
  clearAll(): void;
  sampleSnapshot(tick: number, monotonicMs: number): InputSnapshot;
}

function createEmptyBindableMap(): Record<BindableInputId, boolean> {
  return {
    moveForward: false,
    moveBackward: false,
    moveLeft: false,
    moveRight: false,
    ...createEmptyActionMap(false),
  };
}

export function createInputStateTracker(options: InputStateTrackerOptions = {}): InputStateTracker {
  let bindings: KeyBindingsMap = options.bindings ? { ...options.bindings } : resetBindings();
  let reverseLookup = buildReverseBindingLookup(bindings);
  let sensitivity =
    options.mouseSensitivity !== undefined &&
    Number.isFinite(options.mouseSensitivity) &&
    options.mouseSensitivity > 0
      ? options.mouseSensitivity
      : DEFAULT_MOUSE_SENSITIVITY;

  let pointerLocked = false;
  let lookDeltaX = 0;
  let lookDeltaY = 0;
  let lastEventMonotonicMs = 0;

  const held = createEmptyBindableMap();
  const pressed = createEmptyBindableMap();
  const released = createEmptyBindableMap();

  function triggerPress(code: InputCode, monotonicMs: number): boolean {
    const action = reverseLookup.get(code);
    if (action === undefined) {
      return false;
    }
    if (Number.isFinite(monotonicMs) && monotonicMs > lastEventMonotonicMs) {
      lastEventMonotonicMs = monotonicMs;
    }
    if (!held[action]) {
      held[action] = true;
      pressed[action] = true;
    }
    return true;
  }

  function triggerRelease(code: InputCode, monotonicMs: number): boolean {
    const action = reverseLookup.get(code);
    if (action === undefined) {
      return false;
    }
    if (Number.isFinite(monotonicMs) && monotonicMs > lastEventMonotonicMs) {
      lastEventMonotonicMs = monotonicMs;
    }
    if (held[action]) {
      held[action] = false;
      released[action] = true;
    }
    return true;
  }

  function clearAll(): void {
    for (const action of ALL_BINDABLE_INPUT_IDS) {
      held[action] = false;
      pressed[action] = false;
      released[action] = false;
    }
    lookDeltaX = 0;
    lookDeltaY = 0;
  }

  return {
    handleKeyDown(code: string, repeat: boolean, monotonicMs: number): boolean {
      if (repeat) {
        return reverseLookup.has(code);
      }
      return triggerPress(code, monotonicMs);
    },
    handleKeyUp(code: string, monotonicMs: number): boolean {
      return triggerRelease(code, monotonicMs);
    },
    handleMouseDown(button: number, monotonicMs: number): boolean {
      if (!Number.isInteger(button) || button < 0 || button > 4) {
        return false;
      }
      return triggerPress(`Mouse${button}`, monotonicMs);
    },
    handleMouseUp(button: number, monotonicMs: number): boolean {
      if (!Number.isInteger(button) || button < 0 || button > 4) {
        return false;
      }
      return triggerRelease(`Mouse${button}`, monotonicMs);
    },
    handleMouseMove(movementX: number, movementY: number, pointerLockedOverride?: boolean): void {
      const activeLock = pointerLockedOverride ?? pointerLocked;
      if (!activeLock) {
        return;
      }
      if (Number.isFinite(movementX)) {
        lookDeltaX += movementX * sensitivity;
      }
      if (Number.isFinite(movementY)) {
        lookDeltaY += movementY * sensitivity;
      }
    },
    setPointerLocked(locked: boolean): void {
      pointerLocked = locked;
      if (!locked) {
        lookDeltaX = 0;
        lookDeltaY = 0;
      }
    },
    isPointerLocked(): boolean {
      return pointerLocked;
    },
    setBindings(nextBindings: KeyBindingsMap): void {
      bindings = { ...nextBindings };
      reverseLookup = buildReverseBindingLookup(bindings);
      clearAll();
    },
    getBindings(): KeyBindingsMap {
      return { ...bindings };
    },
    setMouseSensitivity(nextSensitivity: number): void {
      if (Number.isFinite(nextSensitivity) && nextSensitivity > 0) {
        sensitivity = nextSensitivity;
      }
    },
    getMouseSensitivity(): number {
      return sensitivity;
    },
    isActionHeld(action: BindableInputId): boolean {
      return held[action];
    },
    isBoundCode(code: string): boolean {
      return reverseLookup.has(code);
    },
    clearAll,
    sampleSnapshot(tick: number, monotonicMs: number): InputSnapshot {
      const rawX = (held.moveRight ? 1 : 0) - (held.moveLeft ? 1 : 0);
      const rawZ = (held.moveForward ? 1 : 0) - (held.moveBackward ? 1 : 0);

      let moveX = rawX;
      let moveZ = rawZ;
      const magSq = rawX * rawX + rawZ * rawZ;
      if (magSq > 1) {
        const invMag = 1 / Math.sqrt(magSq);
        moveX = rawX * invMag;
        moveZ = rawZ * invMag;
      }

      const heldSnapshot = createEmptyActionMap(false);
      const pressedSnapshot = createEmptyActionMap(false);
      const releasedSnapshot = createEmptyActionMap(false);

      for (const action of ALL_INPUT_ACTION_IDS) {
        heldSnapshot[action] = held[action];
        pressedSnapshot[action] = pressed[action];
        releasedSnapshot[action] = released[action];
      }

      for (const action of ALL_BINDABLE_INPUT_IDS) {
        pressed[action] = false;
        released[action] = false;
      }

      const sampledLookX = lookDeltaX;
      const sampledLookY = lookDeltaY;
      lookDeltaX = 0;
      lookDeltaY = 0;

      const snapshotTime = Number.isFinite(monotonicMs) ? monotonicMs : lastEventMonotonicMs;

      return {
        tick,
        monotonicMs: snapshotTime,
        moveX,
        moveZ,
        lookDeltaX: sampledLookX,
        lookDeltaY: sampledLookY,
        held: heldSnapshot,
        pressed: pressedSnapshot,
        released: releasedSnapshot,
        pointerLocked,
        activeDevice: 'kbm',
      };
    },
  };
}

export interface BrowserInputManagerOptions {
  readonly tracker?: InputStateTracker;
  readonly bindings?: KeyBindingsMap;
  readonly mouseSensitivity?: number;
  readonly isGameplayFocused?: () => boolean;
  readonly onPointerLockChange?: (locked: boolean) => void;
  readonly now?: () => number;
  readonly windowTarget?: Window;
  readonly documentTarget?: Document;
}

export interface BrowserInputManager {
  readonly tracker: InputStateTracker;
  requestPointerLock(): void;
  exitPointerLock(): void;
  sampleSnapshot(tick: number, monotonicMs?: number): InputSnapshot;
  clearAll(): void;
  dispose(): void;
}

const FORM_CONTROL_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'OPTION']);

export function isEditableOrFormTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') {
    return false;
  }
  const el = target as { tagName?: string; isContentEditable?: boolean };
  if (el.isContentEditable) {
    return true;
  }
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  return FORM_CONTROL_TAGS.has(tag);
}

export function createBrowserInputManager(
  targetElement: HTMLElement,
  options: BrowserInputManagerOptions = {},
): BrowserInputManager {
  const win = options.windowTarget ?? window;
  const doc = options.documentTarget ?? document;
  const now = options.now ?? (() => performance.now());

  const tracker =
    options.tracker ??
    createInputStateTracker({
      ...(options.bindings ? { bindings: options.bindings } : {}),
      ...(options.mouseSensitivity !== undefined
        ? { mouseSensitivity: options.mouseSensitivity }
        : {}),
    });

  const controller = new AbortController();
  const { signal } = controller;

  const isGameplayFocused = (): boolean => {
    if (doc.hidden) {
      return false;
    }
    if (options.isGameplayFocused) {
      return options.isGameplayFocused();
    }
    const activeEl = doc.activeElement;
    if (isEditableOrFormTarget(activeEl)) {
      return false;
    }
    return (
      doc.pointerLockElement === targetElement ||
      activeEl === targetElement ||
      activeEl === doc.body ||
      activeEl === doc.documentElement ||
      activeEl === null
    );
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (isEditableOrFormTarget(event.target) || doc.hidden) {
      return;
    }
    if (!isGameplayFocused()) {
      return;
    }
    const handled = tracker.handleKeyDown(event.code, event.repeat, now());
    if (handled) {
      event.preventDefault();
    }
  };

  const onKeyUp = (event: KeyboardEvent): void => {
    tracker.handleKeyUp(event.code, now());
  };

  const onMouseDown = (event: MouseEvent): void => {
    if (isEditableOrFormTarget(event.target) || doc.hidden) {
      return;
    }
    if (!isGameplayFocused()) {
      return;
    }
    const handled = tracker.handleMouseDown(event.button, now());
    if (handled && event.button === 2) {
      event.preventDefault();
    }
  };

  const onMouseUp = (event: MouseEvent): void => {
    tracker.handleMouseUp(event.button, now());
  };

  const onMouseMove = (event: MouseEvent): void => {
    if (doc.hidden) {
      return;
    }
    const locked = doc.pointerLockElement === targetElement;
    tracker.handleMouseMove(event.movementX, event.movementY, locked);
  };

  const onContextMenu = (event: MouseEvent): void => {
    if (isEditableOrFormTarget(event.target)) {
      return;
    }
    if (isGameplayFocused()) {
      event.preventDefault();
    }
  };

  const onPointerLockChange = (): void => {
    const locked = doc.pointerLockElement === targetElement;
    tracker.setPointerLocked(locked);
    if (!locked) {
      tracker.clearAll();
    }
    options.onPointerLockChange?.(locked);
  };

  const onWindowBlur = (): void => {
    tracker.clearAll();
  };

  const onVisibilityChange = (): void => {
    if (doc.hidden) {
      tracker.clearAll();
    }
  };

  win.addEventListener('keydown', onKeyDown, { signal });
  win.addEventListener('keyup', onKeyUp, { signal });
  targetElement.addEventListener('mousedown', onMouseDown, { signal });
  win.addEventListener('mouseup', onMouseUp, { signal });
  win.addEventListener('mousemove', onMouseMove, { signal });
  targetElement.addEventListener('contextmenu', onContextMenu, { signal });
  doc.addEventListener('pointerlockchange', onPointerLockChange, { signal });
  win.addEventListener('blur', onWindowBlur, { signal });
  doc.addEventListener('visibilitychange', onVisibilityChange, { signal });

  return {
    tracker,
    requestPointerLock(): void {
      if (doc.hidden || doc.pointerLockElement === targetElement) {
        return;
      }
      const maybePromise = targetElement.requestPointerLock?.() as unknown;
      if (
        maybePromise &&
        typeof maybePromise === 'object' &&
        'catch' in maybePromise &&
        typeof (maybePromise as Promise<void>).catch === 'function'
      ) {
        void (maybePromise as Promise<void>).catch(() => {
          // Pointer lock rejection on non-gesture/headless browsers is non-fatal
        });
      }
    },
    exitPointerLock(): void {
      if (doc.pointerLockElement === targetElement) {
        doc.exitPointerLock?.();
      }
    },
    sampleSnapshot(tick: number, monotonicMs?: number): InputSnapshot {
      return tracker.sampleSnapshot(tick, monotonicMs ?? now());
    },
    clearAll(): void {
      tracker.clearAll();
    },
    dispose(): void {
      controller.abort();
      tracker.clearAll();
    },
  };
}
