import type { Vec3 } from '../physics/physics-port';

export type GameEvent =
  | {
      readonly type: 'HitLanded';
      readonly tick: number;
      readonly attackerId: string;
      readonly targetId: string;
      readonly attackId: string;
      readonly damage: number;
      readonly poiseDamage: number;
    }
  | {
      readonly type: 'ParrySuccess';
      readonly tick: number;
      readonly attackerId: string;
      readonly defenderId: string;
    }
  | {
      readonly type: 'PerfectParry';
      readonly tick: number;
      readonly attackerId: string;
      readonly defenderId: string;
      readonly resonanceGained: number;
    }
  | {
      readonly type: 'GuardBreak';
      readonly tick: number;
      readonly entityId: string;
    }
  | {
      readonly type: 'Staggered';
      readonly tick: number;
      readonly entityId: string;
      readonly durationMs: number;
    }
  | {
      readonly type: 'PlayerDamaged';
      readonly tick: number;
      readonly damage: number;
      readonly blocked: boolean;
      readonly remainingHp: number;
    }
  | {
      readonly type: 'PlayerDied';
      readonly tick: number;
      readonly zoneId: string;
    }
  | {
      readonly type: 'CindersDropped';
      readonly tick: number;
      readonly amount: number;
      readonly zoneId: string;
      readonly position: Vec3;
    }
  | {
      readonly type: 'CindersRecovered';
      readonly tick: number;
      readonly amount: number;
    }
  | {
      readonly type: 'QuestUpdated';
      readonly tick: number;
      readonly questId: string;
      readonly stepId: string;
      readonly completed: boolean;
    }
  | {
      readonly type: 'ShortcutOpened';
      readonly tick: number;
      readonly shortcutId: string;
    }
  | {
      readonly type: 'ShrineRested';
      readonly tick: number;
      readonly shrineId: string;
    }
  | {
      readonly type: 'BossPhaseChanged';
      readonly tick: number;
      readonly bossId: string;
      readonly phase: 1 | 2 | 3;
    }
  | {
      readonly type: 'BossDefeated';
      readonly tick: number;
      readonly bossId: string;
    }
  | {
      readonly type: 'SaveError';
      readonly tick: number;
      readonly code: string;
      readonly message: string;
    }
  | {
      readonly type: 'ChunkLoaded';
      readonly tick: number;
      readonly chunkId: string;
    }
  | {
      readonly type: 'ChunkLoadFailed';
      readonly tick: number;
      readonly chunkId: string;
      readonly reason: string;
    };

export interface EventQueue {
  readonly capacity: number;
  readonly droppedCount: number;
  push(event: GameEvent): void;
  drain(): readonly GameEvent[];
  clear(): void;
}

export function createEventQueue(capacity = 256): EventQueue {
  const safeCap = Math.max(1, Math.floor(capacity));
  const buffer: GameEvent[] = [];
  let droppedCount = 0;

  return {
    get capacity() {
      return safeCap;
    },
    get droppedCount() {
      return droppedCount;
    },
    push(event: GameEvent): void {
      if (buffer.length >= safeCap) {
        buffer.shift();
        droppedCount += 1;
      }
      buffer.push(event);
    },
    drain(): readonly GameEvent[] {
      if (buffer.length === 0) {
        return [];
      }
      return buffer.splice(0, buffer.length);
    },
    clear(): void {
      buffer.length = 0;
    },
  };
}
