import { describe, expect, it } from 'vitest';
import {
  FIXED_DT_MS,
  FIXED_DT_SEC,
  MAX_ACCUM_CLAMP_MS,
  MAX_STEPS_PER_FRAME,
  createSimulationClock,
  msToTicks,
} from '../../src/core/clock/simulation-clock';
import {
  INPUT_BUFFER_WINDOW_MS,
  INPUT_BUFFER_WINDOW_TICKS,
  createInputBuffer,
} from '../../src/core/input/input-types';
import { createSeededRng } from '../../src/core/rng/seeded-rng';
import { computeCanonicalChecksum } from '../../src/core/save/save-port';
import {
  assertFiniteNumber,
  assertNoUnknownKeys,
  assertNonEmptyString,
  assertNonNegativeInt,
  assertPositiveNumber,
  isPlainObject,
  type ValidationIssue,
} from '../../src/core/validation/validator';

describe('M0-01 Core Primitives Smoke Suite', () => {
  describe('SimulationClock & msToTicks', () => {
    it('converts milliseconds to 60Hz ticks with safe bounds', () => {
      expect(FIXED_DT_SEC).toBeCloseTo(1 / 60, 10);
      expect(FIXED_DT_MS).toBeCloseTo(1000 / 60, 10);
      expect(msToTicks(150)).toBe(9);
      expect(msToTicks(16.6667)).toBe(2);
      expect(msToTicks(1)).toBe(1);
      expect(msToTicks(0)).toBe(0);
      expect(msToTicks(-25)).toBe(0);
      expect(msToTicks(Number.NaN)).toBe(0);
      expect(msToTicks(Number.POSITIVE_INFINITY)).toBe(0);
    });

    it('accumulates 60Hz steps and produces normalized alpha in [0, 1)', () => {
      const clock = createSimulationClock();
      expect(clock.tickIndex).toBe(0);
      expect(clock.elapsedSimMs).toBe(0);

      const halfStep = clock.advance(FIXED_DT_MS * 0.5, false);
      expect(halfStep.paused).toBe(false);
      expect(halfStep.ticksToRun).toBe(0);
      expect(halfStep.droppedMs).toBe(0);
      expect(halfStep.alpha).toBeCloseTo(0.5, 5);
      expect(clock.tickIndex).toBe(0);

      const fullStep = clock.advance(FIXED_DT_MS, false);
      expect(fullStep.ticksToRun).toBe(1);
      expect(fullStep.alpha).toBeCloseTo(0.5, 5);
      expect(clock.tickIndex).toBe(1);
      expect(clock.elapsedSimMs).toBeCloseTo(FIXED_DT_MS, 5);
    });

    it('clamps frame deltas above MAX_ACCUM_CLAMP_MS and caps at MAX_STEPS_PER_FRAME', () => {
      const clock = createSimulationClock();
      expect(MAX_ACCUM_CLAMP_MS).toBe(100);
      expect(MAX_STEPS_PER_FRAME).toBe(5);

      // 250ms frame -> clamped to 100ms (150ms dropped), 100ms runs 5 steps (83.33ms)
      const spike = clock.advance(250, false);
      expect(spike.ticksToRun).toBe(MAX_STEPS_PER_FRAME);
      expect(clock.tickIndex).toBe(5);
      expect(spike.droppedMs).toBeGreaterThanOrEqual(150);
      expect(spike.alpha).toBeGreaterThanOrEqual(0);
      expect(spike.alpha).toBeLessThan(1);

      // Accumulator of 0.9 ticks + 100ms runs 5 steps and drops residual >= 1 step.
      const clock2 = createSimulationClock();
      clock2.advance(FIXED_DT_MS * 0.9, false);
      const step2 = clock2.advance(100, false);
      expect(step2.ticksToRun).toBe(MAX_STEPS_PER_FRAME);
      expect(step2.droppedMs).toBeGreaterThan(0);
      expect(step2.alpha).toBe(0);
    });

    it('pauses cleanly, resets accumulator, and ignores non-positive or non-finite deltas', () => {
      const clock = createSimulationClock();
      clock.advance(FIXED_DT_MS * 0.75, false);

      const paused = clock.advance(50, true);
      expect(paused).toEqual({
        ticksToRun: 0,
        alpha: 0,
        droppedMs: 0,
        paused: true,
      });

      // Accumulator was cleared on pause; advancing 0.5 step should not carry over 0.75
      const resumed = clock.advance(FIXED_DT_MS * 0.5, false);
      expect(resumed.ticksToRun).toBe(0);
      expect(resumed.alpha).toBeCloseTo(0.5, 5);

      clock.resetAccumulator();
      const afterReset = clock.advance(-10, false);
      expect(afterReset.ticksToRun).toBe(0);
      expect(afterReset.alpha).toBe(0);

      const nanStep = clock.advance(Number.NaN, false);
      expect(nanStep.ticksToRun).toBe(0);
      expect(nanStep.alpha).toBe(0);
    });
  });

  describe('InputBuffer', () => {
    it('queues and consumes allowed commands within the 150ms / 9-tick window', () => {
      expect(INPUT_BUFFER_WINDOW_MS).toBe(150);
      expect(INPUT_BUFFER_WINDOW_TICKS).toBe(9);

      const buffer = createInputBuffer();
      expect(buffer.peek()).toBeNull();

      buffer.queue('lightAttack', 1000, 60);
      const peeked = buffer.peek();
      expect(peeked).toEqual({
        action: 'lightAttack',
        queuedAtMs: 1000,
        expiresAtMs: 1150,
        expiresAtTick: 69,
      });

      // Disallowed action does not consume or clear the buffer
      expect(buffer.consumeIfValid(['dodge', 'parry'], 1050, 63)).toBeNull();
      expect(buffer.peek()).not.toBeNull();

      // Allowed action consumes and empties buffer
      expect(buffer.consumeIfValid(['lightAttack', 'heavyAttack'], 1100, 66)).toBe('lightAttack');
      expect(buffer.peek()).toBeNull();
    });

    it('expires buffered command only when both monotonicMs and tick exceed limits, and supports clear()', () => {
      const buffer = createInputBuffer();
      buffer.queue('parry', 500, 30);

      // Exceeds ms (660 > 650) but within tick (39 <= 39) -> still valid (hit-stop resilience)
      expect(buffer.consumeIfValid(['parry'], 660, 39)).toBe('parry');

      buffer.queue('dodge', 500, 30);
      // Exceeds both ms (651 > 650) and tick (40 > 39) -> expired
      expect(buffer.consumeIfValid(['dodge'], 651, 40)).toBeNull();
      expect(buffer.peek()).toBeNull();

      buffer.queue('heal', 700, 42);
      buffer.clear();
      expect(buffer.peek()).toBeNull();
      expect(buffer.consumeIfValid(['heal'], 710, 43)).toBeNull();
    });
  });

  describe('SeededRng', () => {
    it('produces deterministic sequences per seed and respects bounds', () => {
      const a = createSeededRng(1337);
      const b = createSeededRng(1337);
      const c = createSeededRng(42);

      expect(a.seed).toBe(1337);
      const seqA = Array.from({ length: 8 }, () => a.nextFloat());
      const seqB = Array.from({ length: 8 }, () => b.nextFloat());
      const seqC = Array.from({ length: 8 }, () => c.nextFloat());

      expect(seqA).toEqual(seqB);
      expect(seqA).not.toEqual(seqC);

      for (const value of seqA) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThan(1);
      }

      const zeroSeed = createSeededRng(0);
      expect(zeroSeed.seed).toBe(0);
      for (let i = 0; i < 20; i += 1) {
        const ranged = zeroSeed.nextRange(-5, 5);
        expect(ranged).toBeGreaterThanOrEqual(-5);
        expect(ranged).toBeLessThan(5);

        const intVal = zeroSeed.nextInt(1, 7);
        expect(Number.isInteger(intVal)).toBe(true);
        expect(intVal).toBeGreaterThanOrEqual(1);
        expect(intVal).toBeLessThan(7);
      }

      expect(zeroSeed.nextInt(5, 5)).toBe(5);
      expect(zeroSeed.nextInt(10, 3)).toBe(10);
    });
  });

  describe('computeCanonicalChecksum', () => {
    it('is deterministic across property orderings, ignores checksum key, and detects changes', () => {
      const payloadA = {
        schemaVersion: 1,
        sequence: 3,
        stats: { str: 5, vit: 10, end: 8 },
        skills: ['skill-v1', 'skill-w1'],
        checksum: 'deadbeef',
      };

      const payloadB = {
        skills: ['skill-v1', 'skill-w1'],
        checksum: '00000000',
        stats: { end: 8, vit: 10, str: 5 },
        sequence: 3,
        schemaVersion: 1,
      };

      const sumA = computeCanonicalChecksum(payloadA);
      const sumB = computeCanonicalChecksum(payloadB);

      expect(sumA).toMatch(/^[0-9a-f]{8}$/);
      expect(sumA).toBe(sumB);

      const mutated = { ...payloadA, sequence: 4 };
      expect(computeCanonicalChecksum(mutated)).not.toBe(sumA);
    });
  });

  describe('Validation primitives', () => {
    it('validates plain objects, numbers, strings, and unknown keys accurately', () => {
      expect(isPlainObject({ a: 1 })).toBe(true);
      expect(isPlainObject(null)).toBe(false);
      expect(isPlainObject([1, 2])).toBe(false);
      expect(isPlainObject('str')).toBe(false);

      const issues: ValidationIssue[] = [];
      expect(assertFiniteNumber(42, 'num', issues)).toBe(true);
      expect(assertFiniteNumber(Number.NaN, 'nan', issues)).toBe(false);

      expect(assertPositiveNumber(0.01, 'pos', issues)).toBe(true);
      expect(assertPositiveNumber(0, 'zero', issues)).toBe(false);
      expect(assertPositiveNumber(-1, 'neg', issues)).toBe(false);

      expect(assertNonNegativeInt(0, 'int0', issues)).toBe(true);
      expect(assertNonNegativeInt(1.5, 'float', issues)).toBe(false);
      expect(assertNonNegativeInt(-1, 'negInt', issues)).toBe(false);

      expect(assertNonEmptyString('hero-ashen-knight', 'id', issues)).toBe(true);
      expect(assertNonEmptyString('   ', 'blank', issues)).toBe(false);

      assertNoUnknownKeys({ id: 'x', extra: true }, new Set(['id']), 'entity', issues);

      expect(issues.map((i) => i.path)).toEqual([
        'nan',
        'zero',
        'neg',
        'float',
        'negInt',
        'blank',
        'entity.extra',
      ]);
    });
  });
});
