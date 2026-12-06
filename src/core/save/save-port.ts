import type { Vec3 } from '../physics/physics-port';

export const SAVE_SCHEMA_VERSION = 1;
export type SaveSlotKey = 'slot-a' | 'slot-b';

export interface DroppedCindersRecord {
  readonly amount: number;
  readonly zoneId: string;
  readonly position: Vec3;
}

export interface SavePayload {
  readonly schemaVersion: number;
  readonly sequence: number;
  readonly savedAt: string;
  readonly checksum: string;
  readonly checkpointId: string;
  readonly level: number;
  readonly stats: {
    readonly vit: number;
    readonly end: number;
    readonly str: number;
    readonly will?: number;
  };
  readonly points: number;
  readonly skills: readonly string[];
  readonly ownedItems: Readonly<Record<string, number>>;
  readonly equipped: Readonly<Record<string, string | null>>;
  readonly upgrade: number;
  readonly cinders: number;
  readonly droppedCinders: DroppedCindersRecord | null;
  readonly flags: Readonly<Record<string, boolean>>;
  readonly settingsVersion: number;
}

export interface UserSettings {
  readonly schemaVersion: number;
  readonly qualityTier: 'high' | 'low';
  readonly reducedMotion: boolean;
  readonly cameraSensitivity: number;
  readonly audio: {
    readonly master: number;
    readonly ambience: number;
    readonly sfx: number;
    readonly muted: boolean;
  };
  readonly keyBindings: Readonly<Record<string, string>>;
}

export interface SaveLoadResult {
  readonly ok: boolean;
  readonly payload: SavePayload | null;
  readonly recoveredFromFallback: boolean;
  readonly errorCode?: 'NOT_FOUND' | 'CORRUPT' | 'UNSUPPORTED_VERSION' | 'IO_ERROR';
  readonly message?: string;
}

export interface SaveWriteResult {
  readonly ok: boolean;
  readonly slot: SaveSlotKey;
  readonly sequence: number;
  readonly errorCode?: 'QUOTA_EXCEEDED' | 'VERIFY_FAILED' | 'IO_ERROR';
  readonly message?: string;
}

export interface SaveRepositoryPort {
  loadLatest(): Promise<SaveLoadResult>;
  saveAtomic(payload: Omit<SavePayload, 'checksum'>): Promise<SaveWriteResult>;
  clearAll(): Promise<void>;
  loadSettings(): Promise<UserSettings | null>;
  saveSettings(settings: UserSettings): Promise<void>;
}

function canonicalizeValue(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeValue(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  const entries = keys
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalizeValue(obj[k])}`);
  return `{${entries.join(',')}}`;
}

export function computeCanonicalChecksum(payloadWithoutChecksum: Record<string, unknown>): string {
  const clone: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(payloadWithoutChecksum)) {
    if (key !== 'checksum') {
      clone[key] = val;
    }
  }
  const canonical = canonicalizeValue(clone);
  let hash = 0x811c9dc5;
  for (let i = 0; i < canonical.length; i += 1) {
    hash ^= canonical.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
