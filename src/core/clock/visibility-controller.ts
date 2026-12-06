import type { AudioEnginePort } from '../audio/audio-port';
import type { InputStateTracker } from '../input/input-manager';
import type { ClockStepResult, SimulationClock } from './simulation-clock';

export type PauseReason = 'manual' | 'visibility-hidden' | 'window-blur' | 'focus-lost' | 'resumed';

export interface VisibilityControllerState {
  readonly paused: boolean;
  readonly documentHidden: boolean;
  readonly windowBlurred: boolean;
  readonly manualPaused: boolean;
  readonly requiresExplicitResume: boolean;
  readonly lastPauseReason: PauseReason | null;
}

export interface VisibilityControllerOptions {
  readonly clock: SimulationClock;
  readonly inputTracker: InputStateTracker;
  readonly audio?: AudioEnginePort;
  readonly onPauseChange?: (state: VisibilityControllerState) => void;
}

export interface VisibilityController {
  getState(): VisibilityControllerState;
  isPaused(): boolean;
  pause(reason?: PauseReason): void;
  resume(currentNowMs?: number): boolean;
  handleVisibilityChange(hidden: boolean): void;
  handleWindowBlur(): void;
  handleWindowFocus(): void;
  stepFrame(nowMs: number): ClockStepResult;
  attachBrowserListeners(targetWindow?: Window, targetDocument?: Document): () => void;
}

export function createVisibilityController(
  options: VisibilityControllerOptions,
): VisibilityController {
  const { clock, inputTracker, audio, onPauseChange } = options;

  let documentHidden = false;
  let windowBlurred = false;
  let manualPaused = false;
  let requiresExplicitResume = false;
  let lastPauseReason: PauseReason | null = null;
  let lastFrameMs: number | null = null;

  function isPaused(): boolean {
    return documentHidden || windowBlurred || manualPaused || requiresExplicitResume;
  }

  function getState(): VisibilityControllerState {
    return {
      paused: isPaused(),
      documentHidden,
      windowBlurred,
      manualPaused,
      requiresExplicitResume,
      lastPauseReason,
    };
  }

  function emitPauseState(): void {
    onPauseChange?.(getState());
  }

  function resetTimingAndInput(): void {
    clock.resetAccumulator();
    inputTracker.clearAll();
    lastFrameMs = null;
  }

  function handleVisibilityChange(hidden: boolean): void {
    if (hidden) {
      documentHidden = true;
      requiresExplicitResume = true;
      lastPauseReason = 'visibility-hidden';
      resetTimingAndInput();
      void audio?.suspend();
      emitPauseState();
    } else {
      documentHidden = false;
      // Keep requiresExplicitResume = true so returning to the tab after 10s
      // requires explicit user resume and triggers 0 catch-up simulation ticks.
      clock.resetAccumulator();
      lastFrameMs = null;
      emitPauseState();
    }
  }

  function handleWindowBlur(): void {
    windowBlurred = true;
    requiresExplicitResume = true;
    lastPauseReason = 'window-blur';
    resetTimingAndInput();
    void audio?.suspend();
    emitPauseState();
  }

  function handleWindowFocus(): void {
    windowBlurred = false;
    // Do not auto-resume; explicit resume() is required after focus loss.
    clock.resetAccumulator();
    lastFrameMs = null;
    emitPauseState();
  }

  function pause(reason: PauseReason = 'manual'): void {
    manualPaused = true;
    lastPauseReason = reason;
    resetTimingAndInput();
    emitPauseState();
  }

  function resume(currentNowMs?: number): boolean {
    if (documentHidden) {
      return false;
    }
    windowBlurred = false;
    manualPaused = false;
    requiresExplicitResume = false;
    lastPauseReason = 'resumed';
    clock.resetAccumulator();
    inputTracker.clearAll();
    lastFrameMs = currentNowMs !== undefined && Number.isFinite(currentNowMs) ? currentNowMs : null;
    void audio?.resume();
    emitPauseState();
    return true;
  }

  function stepFrame(nowMs: number): ClockStepResult {
    const paused = isPaused();
    if (paused) {
      lastFrameMs = null;
      return clock.advance(0, true);
    }

    if (!Number.isFinite(nowMs)) {
      return clock.advance(0, false);
    }

    if (lastFrameMs === null) {
      lastFrameMs = nowMs;
      return clock.advance(0, false);
    }

    const frameDeltaMs = Math.max(0, nowMs - lastFrameMs);
    lastFrameMs = nowMs;
    return clock.advance(frameDeltaMs, false);
  }

  function attachBrowserListeners(
    targetWindow: Window = window,
    targetDocument: Document = document,
  ): () => void {
    const controller = new AbortController();
    const { signal } = controller;

    if (targetDocument.hidden) {
      handleVisibilityChange(true);
    }

    targetDocument.addEventListener(
      'visibilitychange',
      () => {
        handleVisibilityChange(targetDocument.hidden);
      },
      { signal },
    );

    targetWindow.addEventListener(
      'blur',
      () => {
        handleWindowBlur();
      },
      { signal },
    );

    targetWindow.addEventListener(
      'focus',
      () => {
        handleWindowFocus();
      },
      { signal },
    );

    return () => {
      controller.abort();
    };
  }

  return {
    getState,
    isPaused,
    pause,
    resume,
    handleVisibilityChange,
    handleWindowBlur,
    handleWindowFocus,
    stepFrame,
    attachBrowserListeners,
  };
}
