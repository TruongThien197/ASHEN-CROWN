export interface SeededRng {
  readonly seed: number;
  nextFloat(): number;
  nextRange(min: number, max: number): number;
  nextInt(minInclusive: number, maxExclusive: number): number;
}

export function createSeededRng(seed: number): SeededRng {
  let state = seed >>> 0;
  if (state === 0) {
    state = 0x6d2b79f5;
  }

  function nextUint32(): number {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  }

  return {
    get seed() {
      return seed >>> 0;
    },
    nextFloat(): number {
      return nextUint32() / 4294967296;
    },
    nextRange(min: number, max: number): number {
      return min + (max - min) * (nextUint32() / 4294967296);
    },
    nextInt(minInclusive: number, maxExclusive: number): number {
      if (maxExclusive <= minInclusive) {
        return minInclusive;
      }
      const span = maxExclusive - minInclusive;
      return minInclusive + (nextUint32() % span);
    },
  };
}
