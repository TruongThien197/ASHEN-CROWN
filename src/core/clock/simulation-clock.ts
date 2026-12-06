export const FIXED_DT_SEC = 1 / 60;
export const FIXED_DT_MS = 1000 / 60;
export const MAX_ACCUM_CLAMP_MS = 100;
export const MAX_STEPS_PER_FRAME = 5;

export interface ClockStepResult {
  readonly ticksToRun: number;
  readonly alpha: number;
  readonly droppedMs: number;
  readonly paused: boolean;
}

export interface SimulationClock {
  readonly tickIndex: number;
  readonly elapsedSimMs: number;
  advance(frameDeltaMs: number, paused: boolean): ClockStepResult;
  resetAccumulator(): void;
}

export function msToTicks(ms: number): number {
  if (!Number.isFinite(ms) || ms <= 0) {
    return 0;
  }
  return Math.ceil(ms / FIXED_DT_MS);
}

export function createSimulationClock(): SimulationClock {
  let tickIndex = 0;
  let elapsedSimMs = 0;
  let accumulatorMs = 0;

  return {
    get tickIndex() {
      return tickIndex;
    },
    get elapsedSimMs() {
      return elapsedSimMs;
    },
    advance(frameDeltaMs: number, paused: boolean): ClockStepResult {
      if (paused) {
        accumulatorMs = 0;
        return {
          ticksToRun: 0,
          alpha: 0,
          droppedMs: 0,
          paused: true,
        };
      }

      const safeDelta = Number.isFinite(frameDeltaMs) && frameDeltaMs > 0 ? frameDeltaMs : 0;
      let droppedMs = 0;
      let clampedDelta = safeDelta;

      if (safeDelta > MAX_ACCUM_CLAMP_MS) {
        droppedMs += safeDelta - MAX_ACCUM_CLAMP_MS;
        clampedDelta = MAX_ACCUM_CLAMP_MS;
      }

      accumulatorMs += clampedDelta;

      let ticksToRun = 0;
      while (accumulatorMs >= FIXED_DT_MS && ticksToRun < MAX_STEPS_PER_FRAME) {
        accumulatorMs -= FIXED_DT_MS;
        ticksToRun += 1;
        tickIndex += 1;
        elapsedSimMs += FIXED_DT_MS;
      }

      if (ticksToRun === MAX_STEPS_PER_FRAME && accumulatorMs >= FIXED_DT_MS) {
        droppedMs += accumulatorMs;
        accumulatorMs = 0;
      }

      const alpha = Math.max(0, Math.min(1, accumulatorMs / FIXED_DT_MS));

      return {
        ticksToRun,
        alpha,
        droppedMs,
        paused: false,
      };
    },
    resetAccumulator(): void {
      accumulatorMs = 0;
    },
  };
}
