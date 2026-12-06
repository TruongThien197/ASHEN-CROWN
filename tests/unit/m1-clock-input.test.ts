// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { AudioEnginePort } from '../../src/core/audio/audio-port';
import { FIXED_DT_MS, createSimulationClock } from '../../src/core/clock/simulation-clock';
import { createVisibilityController } from '../../src/core/clock/visibility-controller';
import {
  ALL_BINDABLE_INPUT_IDS,
  DEFAULT_KEY_BINDINGS,
  rebindAction,
  resetBindings,
  validateBindings,
} from '../../src/core/input/input-bindings';
import {
  DEFAULT_MOUSE_SENSITIVITY,
  createBrowserInputManager,
  createInputStateTracker,
} from '../../src/core/input/input-manager';
import { ALL_INPUT_ACTION_IDS } from '../../src/core/input/input-types';

function createStubAudio(): AudioEnginePort & {
  suspendCalls: number;
  resumeCalls: number;
} {
  const stub = {
    suspendCalls: 0,
    resumeCalls: 0,
    unlock(): Promise<void> {
      return Promise.resolve();
    },
    playSfx(): void {},
    setAmbience(): void {},
    applySettings(): void {},
    suspend(): Promise<void> {
      stub.suspendCalls += 1;
      return Promise.resolve();
    },
    resume(): Promise<void> {
      stub.resumeCalls += 1;
      return Promise.resolve();
    },
    dispose(): void {},
  };
  return stub;
}

function createKeyboardEventWithCode(
  type: 'keydown' | 'keyup',
  code: string,
  repeat = false,
): KeyboardEvent {
  return new KeyboardEvent(type, {
    code,
    repeat,
    bubbles: true,
    cancelable: true,
  });
}

function createMouseMoveWithDelta(movementX: number, movementY: number): MouseEvent {
  const ev = new MouseEvent('mousemove', { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'movementX', { value: movementX });
  Object.defineProperty(ev, 'movementY', { value: movementY });
  return ev;
}

describe('M1-01 Fixed Clock, Visibility Pause/Resume & Input Pipeline', () => {
  describe('SimulationClock + VisibilityController', () => {
    it('runs 60Hz deterministic ticks, yields 0 catch-up ticks after 10s hidden tab, and requires explicit resume()', () => {
      const clock = createSimulationClock();
      const inputTracker = createInputStateTracker();
      const audio = createStubAudio();
      const transitions: boolean[] = [];

      let hiddenFlag = false;
      Object.defineProperty(document, 'hidden', {
        configurable: true,
        get: () => hiddenFlag,
      });

      const visibility = createVisibilityController({
        clock,
        inputTracker,
        audio,
        onPauseChange: (s) => transitions.push(s.paused),
      });

      const detach = visibility.attachBrowserListeners(window, document);

      // Baseline 60Hz ticks before hiding tab
      const f0 = visibility.stepFrame(1000);
      expect(f0.ticksToRun).toBe(0);
      const f1 = visibility.stepFrame(1000 + FIXED_DT_MS * 3 + 0.01);
      expect(f1.paused).toBe(false);
      expect(f1.ticksToRun).toBe(3);
      expect(clock.tickIndex).toBe(3);

      // Hold a key and hide tab
      inputTracker.handleKeyDown('KeyW', false, 1050);
      expect(inputTracker.isActionHeld('moveForward')).toBe(true);

      hiddenFlag = true;
      document.dispatchEvent(new Event('visibilitychange'));

      const hiddenState = visibility.getState();
      expect(hiddenState.paused).toBe(true);
      expect(hiddenState.documentHidden).toBe(true);
      expect(hiddenState.requiresExplicitResume).toBe(true);
      expect(hiddenState.lastPauseReason).toBe('visibility-hidden');
      expect(inputTracker.isActionHeld('moveForward')).toBe(false);
      expect(audio.suspendCalls).toBe(1);

      // Cannot resume while document is still hidden
      expect(visibility.resume(5000)).toBe(false);

      // 10-second hidden tab -> stepFrame yields 0 ticks
      const whileHidden = visibility.stepFrame(11_050);
      expect(whileHidden.paused).toBe(true);
      expect(whileHidden.ticksToRun).toBe(0);
      expect(clock.tickIndex).toBe(3);

      // Return tab to visible after 10 seconds -> still paused until explicit resume()
      hiddenFlag = false;
      document.dispatchEvent(new Event('visibilitychange'));

      const visiblePendingState = visibility.getState();
      expect(visiblePendingState.documentHidden).toBe(false);
      expect(visiblePendingState.paused).toBe(true);
      expect(visiblePendingState.requiresExplicitResume).toBe(true);

      const postReturn1 = visibility.stepFrame(11_100);
      const postReturn2 = visibility.stepFrame(11_300);
      expect(postReturn1.ticksToRun).toBe(0);
      expect(postReturn2.ticksToRun).toBe(0);
      expect(clock.tickIndex).toBe(3);

      // Explicit resume resets timing cleanly with 0 catch-up ticks
      expect(visibility.resume(11_300)).toBe(true);
      expect(visibility.isPaused()).toBe(false);
      expect(visibility.getState().requiresExplicitResume).toBe(false);
      expect(audio.resumeCalls).toBe(1);

      const resumedStep = visibility.stepFrame(11_300 + FIXED_DT_MS + 0.01);
      expect(resumedStep.paused).toBe(false);
      expect(resumedStep.ticksToRun).toBe(1);
      expect(clock.tickIndex).toBe(4);
      expect(transitions.length).toBeGreaterThanOrEqual(3);

      detach();
    });

    it('clears inputs on window blur, keeps explicit resume on focus, and supports manual pause', () => {
      const clock = createSimulationClock();
      const inputTracker = createInputStateTracker();
      const visibility = createVisibilityController({ clock, inputTracker });

      let hiddenFlag = false;
      Object.defineProperty(document, 'hidden', {
        configurable: true,
        get: () => hiddenFlag,
      });

      const detach = visibility.attachBrowserListeners(window, document);

      inputTracker.handleKeyDown('Space', false, 100);
      window.dispatchEvent(new Event('blur'));
      expect(visibility.isPaused()).toBe(true);
      expect(visibility.getState().windowBlurred).toBe(true);
      expect(visibility.getState().requiresExplicitResume).toBe(true);
      expect(inputTracker.isActionHeld('dodge')).toBe(false);

      window.dispatchEvent(new Event('focus'));
      expect(visibility.getState().windowBlurred).toBe(false);
      expect(visibility.getState().requiresExplicitResume).toBe(true);
      expect(visibility.isPaused()).toBe(true);

      expect(visibility.resume(200)).toBe(true);
      expect(visibility.isPaused()).toBe(false);

      visibility.pause('manual');
      expect(visibility.getState().manualPaused).toBe(true);
      expect(visibility.isPaused()).toBe(true);
      expect(visibility.resume(300)).toBe(true);
      expect(visibility.isPaused()).toBe(false);

      hiddenFlag = false;
      detach();
    });
  });

  describe('InputStateTracker & createBrowserInputManager', () => {
    it('tracks edge-triggered pressed/released, ignores repeat=true, drains mouse look deltas, and normalizes diagonal WASD', () => {
      const canvas = document.createElement('canvas');
      document.body.append(canvas);

      let hiddenFlag = false;
      let pointerLockEl: Element | null = null;
      Object.defineProperty(document, 'hidden', {
        configurable: true,
        get: () => hiddenFlag,
      });
      Object.defineProperty(document, 'pointerLockElement', {
        configurable: true,
        get: () => pointerLockEl,
      });

      let nowMs = 100;
      const manager = createBrowserInputManager(canvas, {
        now: () => nowMs,
        isGameplayFocused: () => true,
      });

      // Unbound or unlocked mousemove is ignored
      window.dispatchEvent(createMouseMoveWithDelta(20, -10));
      const snapUnlocked = manager.sampleSnapshot(1, nowMs);
      expect(snapUnlocked.pointerLocked).toBe(false);
      expect(snapUnlocked.lookDeltaX).toBe(0);
      expect(snapUnlocked.lookDeltaY).toBe(0);

      // Lock pointer & test mouse look accumulation + per-sample drain
      pointerLockEl = canvas;
      document.dispatchEvent(new Event('pointerlockchange'));
      window.dispatchEvent(createMouseMoveWithDelta(10, -5));
      window.dispatchEvent(createMouseMoveWithDelta(2, 1));

      nowMs = 116;
      const snapLook = manager.sampleSnapshot(2, nowMs);
      expect(snapLook.pointerLocked).toBe(true);
      expect(snapLook.activeDevice).toBe('kbm');
      expect(snapLook.lookDeltaX).toBeCloseTo(12 * DEFAULT_MOUSE_SENSITIVITY, 8);
      expect(snapLook.lookDeltaY).toBeCloseTo(-4 * DEFAULT_MOUSE_SENSITIVITY, 8);

      const snapDrained = manager.sampleSnapshot(3, 133);
      expect(snapDrained.lookDeltaX).toBe(0);
      expect(snapDrained.lookDeltaY).toBe(0);

      // Edge-triggered pressed/released & key repeat suppression
      const downHeavy = createKeyboardEventWithCode('keydown', 'KeyF', false);
      window.dispatchEvent(downHeavy);
      expect(downHeavy.defaultPrevented).toBe(true);

      const snapDown = manager.sampleSnapshot(4, 150);
      expect(snapDown.pressed.heavyAttack).toBe(true);
      expect(snapDown.held.heavyAttack).toBe(true);
      expect(snapDown.released.heavyAttack).toBe(false);

      // Repeat event must not re-fire pressed
      window.dispatchEvent(createKeyboardEventWithCode('keydown', 'KeyF', true));
      const snapRepeat = manager.sampleSnapshot(5, 166);
      expect(snapRepeat.pressed.heavyAttack).toBe(false);
      expect(snapRepeat.held.heavyAttack).toBe(true);

      // Release edge
      window.dispatchEvent(createKeyboardEventWithCode('keyup', 'KeyF', false));
      const snapUp = manager.sampleSnapshot(6, 183);
      expect(snapUp.pressed.heavyAttack).toBe(false);
      expect(snapUp.held.heavyAttack).toBe(false);
      expect(snapUp.released.heavyAttack).toBe(true);

      const snapPostUp = manager.sampleSnapshot(7, 200);
      expect(snapPostUp.released.heavyAttack).toBe(false);

      // Diagonal WASD normalized to unit length
      window.dispatchEvent(createKeyboardEventWithCode('keydown', 'KeyW', false));
      window.dispatchEvent(createKeyboardEventWithCode('keydown', 'KeyD', false));
      const snapDiag = manager.sampleSnapshot(8, 216);
      expect(snapDiag.moveX).toBeCloseTo(Math.SQRT1_2, 6);
      expect(snapDiag.moveZ).toBeCloseTo(Math.SQRT1_2, 6);
      expect(Math.hypot(snapDiag.moveX, snapDiag.moveZ)).toBeCloseTo(1, 6);

      // Opposing keys cancel cleanly
      window.dispatchEvent(createKeyboardEventWithCode('keydown', 'KeyS', false));
      const snapCancel = manager.sampleSnapshot(9, 233);
      expect(snapCancel.moveZ).toBe(0);
      expect(snapCancel.moveX).toBe(1);

      hiddenFlag = false;
      manager.dispose();
      canvas.remove();
    });

    it('clears all held/pressed/released/look deltas on hidden, blur, and pointer-lock exit with zero stuck keys', () => {
      const canvas = document.createElement('canvas');
      document.body.append(canvas);

      let hiddenFlag = false;
      let pointerLockEl: Element | null = canvas;
      Object.defineProperty(document, 'hidden', {
        configurable: true,
        get: () => hiddenFlag,
      });
      Object.defineProperty(document, 'pointerLockElement', {
        configurable: true,
        get: () => pointerLockEl,
      });

      const manager = createBrowserInputManager(canvas, { isGameplayFocused: () => true });
      document.dispatchEvent(new Event('pointerlockchange'));

      // 1. Clear on hidden
      window.dispatchEvent(createKeyboardEventWithCode('keydown', 'KeyW', false));
      window.dispatchEvent(createKeyboardEventWithCode('keydown', 'ShiftLeft', false));
      hiddenFlag = true;
      document.dispatchEvent(new Event('visibilitychange'));
      let snap = manager.sampleSnapshot(1, 100);
      expect(snap.moveZ).toBe(0);
      expect(snap.held.sprint).toBe(false);
      expect(snap.pressed.sprint).toBe(false);

      // 2. Clear on window blur
      hiddenFlag = false;
      window.dispatchEvent(createKeyboardEventWithCode('keydown', 'KeyA', false));
      canvas.dispatchEvent(
        new MouseEvent('mousedown', { button: 2, bubbles: true, cancelable: true }),
      );
      window.dispatchEvent(new Event('blur'));
      snap = manager.sampleSnapshot(2, 200);
      expect(snap.moveX).toBe(0);
      expect(snap.held.guard).toBe(false);
      expect(snap.pressed.guard).toBe(false);

      // 3. Clear on pointer-lock exit
      window.dispatchEvent(createKeyboardEventWithCode('keydown', 'KeyD', false));
      window.dispatchEvent(createMouseMoveWithDelta(15, 8));
      pointerLockEl = null;
      document.dispatchEvent(new Event('pointerlockchange'));
      snap = manager.sampleSnapshot(3, 300);
      expect(snap.pointerLocked).toBe(false);
      expect(snap.moveX).toBe(0);
      expect(snap.lookDeltaX).toBe(0);
      expect(snap.lookDeltaY).toBe(0);

      manager.dispose();
      canvas.remove();
    });

    it('never calls preventDefault() on form controls or when gameplayFocused is false', () => {
      const canvas = document.createElement('canvas');
      const inputEl = document.createElement('input');
      const textareaEl = document.createElement('textarea');
      const selectEl = document.createElement('select');
      document.body.append(canvas, inputEl, textareaEl, selectEl);

      let hiddenFlag = false;
      Object.defineProperty(document, 'hidden', {
        configurable: true,
        get: () => hiddenFlag,
      });

      let gameplayFocused = true;
      const manager = createBrowserInputManager(canvas, {
        isGameplayFocused: () => gameplayFocused,
      });

      // Editable/form control targets must NOT be prevented or captured
      for (const el of [inputEl, textareaEl, selectEl]) {
        const keyEv = createKeyboardEventWithCode('keydown', 'KeyW', false);
        el.dispatchEvent(keyEv);
        expect(keyEv.defaultPrevented).toBe(false);

        const ctxEv = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
        el.dispatchEvent(ctxEv);
        expect(ctxEv.defaultPrevented).toBe(false);
      }

      // Non-gameplay focus must NOT prevent default
      gameplayFocused = false;
      const unfocusedKey = createKeyboardEventWithCode('keydown', 'Space', false);
      window.dispatchEvent(unfocusedKey);
      expect(unfocusedKey.defaultPrevented).toBe(false);

      const unfocusedRmb = new MouseEvent('mousedown', {
        button: 2,
        bubbles: true,
        cancelable: true,
      });
      canvas.dispatchEvent(unfocusedRmb);
      expect(unfocusedRmb.defaultPrevented).toBe(false);

      // Gameplay focused DOES prevent default for bound keys & RMB/contextmenu
      gameplayFocused = true;
      const focusedKey = createKeyboardEventWithCode('keydown', 'Space', false);
      window.dispatchEvent(focusedKey);
      expect(focusedKey.defaultPrevented).toBe(true);

      const focusedRmb = new MouseEvent('mousedown', {
        button: 2,
        bubbles: true,
        cancelable: true,
      });
      canvas.dispatchEvent(focusedRmb);
      expect(focusedRmb.defaultPrevented).toBe(true);

      const focusedCtx = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
      canvas.dispatchEvent(focusedCtx);
      expect(focusedCtx.defaultPrevented).toBe(true);

      hiddenFlag = false;
      manager.dispose();
      canvas.remove();
      inputEl.remove();
      textareaEl.remove();
      selectEl.remove();
    });
  });

  describe('Key Bindings & Rebinding', () => {
    it('validates DEFAULT_KEY_BINDINGS completeness, rebindAction, BINDING_CONFLICT, and resetBindings()', () => {
      expect(ALL_BINDABLE_INPUT_IDS).toHaveLength(4 + ALL_INPUT_ACTION_IDS.length);
      for (const id of ALL_BINDABLE_INPUT_IDS) {
        expect(DEFAULT_KEY_BINDINGS[id]).toBeTruthy();
      }

      const defaultValidation = validateBindings(DEFAULT_KEY_BINDINGS);
      expect(defaultValidation.ok).toBe(true);

      // Valid rebind to an unused key
      const validRebind = rebindAction(DEFAULT_KEY_BINDINGS, 'heavyAttack', 'KeyG');
      expect(validRebind.ok).toBe(true);
      if (validRebind.ok) {
        expect(validRebind.bindings.heavyAttack).toBe('KeyG');
        expect(DEFAULT_KEY_BINDINGS.heavyAttack).toBe('KeyF'); // immutable default
        expect(validateBindings(validRebind.bindings).ok).toBe(true);
      }

      // Conflict detection reports exact conflictingAction
      const conflict = rebindAction(DEFAULT_KEY_BINDINGS, 'heavyAttack', 'KeyQ');
      expect(conflict.ok).toBe(false);
      if (!conflict.ok) {
        expect(conflict.errorCode).toBe('BINDING_CONFLICT');
        expect(conflict.conflictingAction).toBe('parry');
        expect(conflict.code).toBe('KeyQ');
      }

      // Invalid code rejection
      const badCode = rebindAction(DEFAULT_KEY_BINDINGS, 'heavyAttack', 'NotARealKey');
      expect(badCode.ok).toBe(false);
      if (!badCode.ok) {
        expect(badCode.errorCode).toBe('INVALID_CODE');
      }

      // resetBindings() restores exact defaults
      const reset = resetBindings();
      expect(reset).toEqual(DEFAULT_KEY_BINDINGS);
      expect(reset).not.toBe(DEFAULT_KEY_BINDINGS);
    });
  });
});
