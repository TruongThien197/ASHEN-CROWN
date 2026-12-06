import { isPlainObject } from '../validation/validator';
import {
  computeCanonicalChecksum,
  SAVE_SCHEMA_VERSION,
  type DroppedCindersRecord,
  type SaveLoadResult,
  type SavePayload,
  type SaveRepositoryPort,
  type SaveSlotKey,
  type SaveWriteResult,
  type UserSettings,
} from './save-port';

export const DEFAULT_SAVE_DB_NAME = 'ashen-crown-save-db';
export const SAVE_DB_VERSION = 1;
export const SAVES_STORE_NAME = 'saves';
export const SETTINGS_STORE_NAME = 'settings';
export const USER_SETTINGS_KEY = 'user-settings';

export interface IndexedDbSaveTestHooks {
  simulateWriteFailure?:
    boolean | ((slot: SaveSlotKey, stage: 'write' | 'readback' | 'settings') => boolean);
  simulateQuotaExceeded?: boolean | ((slot: SaveSlotKey) => boolean);
  simulateReadbackMismatch?: boolean | ((slot: SaveSlotKey, payload: SavePayload) => boolean);
}

export interface IndexedDbSaveRepositoryOptions {
  readonly indexedDB?: IDBFactory;
  readonly dbName?: string;
  readonly testHooks?: IndexedDbSaveTestHooks;
}

export interface IndexedDbSaveRepository extends SaveRepositoryPort {
  corruptSlotForTest(slot: SaveSlotKey, corruptRecord: unknown): Promise<void>;
  readRawSlotForTest(slot: SaveSlotKey): Promise<unknown>;
  close(): void;
}

export function createDefaultUserSettings(): UserSettings {
  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    qualityTier: 'high',
    reducedMotion: false,
    cameraSensitivity: 1.0,
    audio: {
      master: 0.8,
      ambience: 0.7,
      sfx: 0.9,
      muted: false,
    },
    keyBindings: {
      lightAttack: 'Mouse0',
      heavyAttack: 'KeyF',
      guard: 'Mouse2',
      parry: 'KeyQ',
      dodge: 'Space',
      sprint: 'ShiftLeft',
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
    },
  };
}

type SlotValidationOutcome =
  | { readonly status: 'empty' }
  | { readonly status: 'valid'; readonly payload: SavePayload }
  | { readonly status: 'unsupported_version'; readonly version: number }
  | { readonly status: 'corrupt'; readonly reason: string };

const ALLOWED_SAVE_KEYS = new Set([
  'schemaVersion',
  'sequence',
  'savedAt',
  'checksum',
  'checkpointId',
  'level',
  'stats',
  'points',
  'skills',
  'ownedItems',
  'equipped',
  'upgrade',
  'cinders',
  'droppedCinders',
  'flags',
  'settingsVersion',
]);

function isFiniteNonNegativeInt(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val) && Number.isInteger(val) && val >= 0;
}

function isNonEmptyString(val: unknown): val is string {
  return typeof val === 'string' && val.trim().length > 0;
}

function isUnknownArray(val: unknown): val is readonly unknown[] {
  return Array.isArray(val);
}

function isValidDroppedCinders(val: unknown): val is DroppedCindersRecord | null {
  if (val === null) {
    return true;
  }
  if (!isPlainObject(val)) {
    return false;
  }
  const keys = Object.keys(val);
  if (keys.length !== 3 || !('amount' in val) || !('zoneId' in val) || !('position' in val)) {
    return false;
  }
  if (!isFiniteNonNegativeInt(val['amount']) || !isNonEmptyString(val['zoneId'])) {
    return false;
  }
  const pos = val['position'];
  if (!isPlainObject(pos)) {
    return false;
  }
  const x = pos['x'];
  const y = pos['y'];
  const z = pos['z'];
  return (
    typeof x === 'number' &&
    Number.isFinite(x) &&
    typeof y === 'number' &&
    Number.isFinite(y) &&
    typeof z === 'number' &&
    Number.isFinite(z)
  );
}

function validateStoredSaveSlot(raw: unknown): SlotValidationOutcome {
  if (raw === undefined || raw === null) {
    return { status: 'empty' };
  }
  if (!isPlainObject(raw)) {
    return { status: 'corrupt', reason: 'Stored slot is not an object.' };
  }

  const version = raw['schemaVersion'];
  if (typeof version !== 'number' || !Number.isFinite(version) || !Number.isInteger(version)) {
    return { status: 'corrupt', reason: 'Missing or invalid schemaVersion.' };
  }
  if (version !== SAVE_SCHEMA_VERSION) {
    return { status: 'unsupported_version', version };
  }

  for (const key of Object.keys(raw)) {
    if (!ALLOWED_SAVE_KEYS.has(key)) {
      return { status: 'corrupt', reason: `Unknown property "${key}" in save payload.` };
    }
  }
  for (const reqKey of ALLOWED_SAVE_KEYS) {
    if (!(reqKey in raw)) {
      return { status: 'corrupt', reason: `Missing required property "${reqKey}".` };
    }
  }

  if (!isFiniteNonNegativeInt(raw['sequence']) || raw['sequence'] < 1) {
    return { status: 'corrupt', reason: 'Invalid sequence integer.' };
  }
  if (!isNonEmptyString(raw['savedAt'])) {
    return { status: 'corrupt', reason: 'Invalid savedAt timestamp.' };
  }
  if (!isNonEmptyString(raw['checksum'])) {
    return { status: 'corrupt', reason: 'Invalid checksum.' };
  }
  if (!isNonEmptyString(raw['checkpointId'])) {
    return { status: 'corrupt', reason: 'Invalid checkpointId.' };
  }
  if (!isFiniteNonNegativeInt(raw['level']) || raw['level'] < 1) {
    return { status: 'corrupt', reason: 'Invalid level.' };
  }

  const stats = raw['stats'];
  if (
    !isPlainObject(stats) ||
    !isFiniteNonNegativeInt(stats['vit']) ||
    !isFiniteNonNegativeInt(stats['end']) ||
    !isFiniteNonNegativeInt(stats['str']) ||
    (stats['will'] !== undefined && !isFiniteNonNegativeInt(stats['will']))
  ) {
    return { status: 'corrupt', reason: 'Invalid stats object.' };
  }

  if (
    !isFiniteNonNegativeInt(raw['points']) ||
    !isFiniteNonNegativeInt(raw['upgrade']) ||
    !isFiniteNonNegativeInt(raw['cinders']) ||
    !isFiniteNonNegativeInt(raw['settingsVersion'])
  ) {
    return { status: 'corrupt', reason: 'Invalid progression numeric field.' };
  }

  const skills = raw['skills'];
  if (!isUnknownArray(skills) || !skills.every((s) => isNonEmptyString(s))) {
    return { status: 'corrupt', reason: 'Invalid skills array.' };
  }

  const ownedItems = raw['ownedItems'];
  if (!isPlainObject(ownedItems)) {
    return { status: 'corrupt', reason: 'Invalid ownedItems map.' };
  }
  for (const qty of Object.values(ownedItems)) {
    if (!isFiniteNonNegativeInt(qty)) {
      return { status: 'corrupt', reason: 'Invalid item quantity.' };
    }
  }

  const equipped = raw['equipped'];
  if (!isPlainObject(equipped)) {
    return { status: 'corrupt', reason: 'Invalid equipped map.' };
  }
  for (const eqVal of Object.values(equipped)) {
    if (eqVal !== null && !isNonEmptyString(eqVal)) {
      return { status: 'corrupt', reason: 'Invalid equipped slot value.' };
    }
  }

  const flags = raw['flags'];
  if (!isPlainObject(flags)) {
    return { status: 'corrupt', reason: 'Invalid flags map.' };
  }
  for (const flagVal of Object.values(flags)) {
    if (typeof flagVal !== 'boolean') {
      return { status: 'corrupt', reason: 'Invalid flag value.' };
    }
  }

  if (!isValidDroppedCinders(raw['droppedCinders'])) {
    return { status: 'corrupt', reason: 'Invalid droppedCinders record.' };
  }

  const expectedChecksum = computeCanonicalChecksum(raw);
  if (raw['checksum'] !== expectedChecksum) {
    return {
      status: 'corrupt',
      reason: `Checksum mismatch (stored=${String(raw['checksum'])}, expected=${expectedChecksum}).`,
    };
  }

  return { status: 'valid', payload: raw as unknown as SavePayload };
}

function validateUserSettings(raw: unknown): raw is UserSettings {
  if (!isPlainObject(raw)) {
    return false;
  }
  if (raw['schemaVersion'] !== SAVE_SCHEMA_VERSION) {
    return false;
  }
  if (raw['qualityTier'] !== 'high' && raw['qualityTier'] !== 'low') {
    return false;
  }
  if (typeof raw['reducedMotion'] !== 'boolean') {
    return false;
  }
  if (
    typeof raw['cameraSensitivity'] !== 'number' ||
    !Number.isFinite(raw['cameraSensitivity']) ||
    raw['cameraSensitivity'] <= 0
  ) {
    return false;
  }

  const audio = raw['audio'];
  if (!isPlainObject(audio)) {
    return false;
  }
  for (const ch of ['master', 'ambience', 'sfx'] as const) {
    const val = audio[ch];
    if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > 1) {
      return false;
    }
  }
  if (typeof audio['muted'] !== 'boolean') {
    return false;
  }

  const bindings = raw['keyBindings'];
  if (!isPlainObject(bindings)) {
    return false;
  }
  for (const val of Object.values(bindings)) {
    if (!isNonEmptyString(val)) {
      return false;
    }
  }
  return true;
}

function isQuotaExceededError(err: unknown): boolean {
  if (err instanceof DOMException) {
    return (
      err.name === 'QuotaExceededError' ||
      err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      err.code === 22
    );
  }
  if (isPlainObject(err)) {
    return err['name'] === 'QuotaExceededError';
  }
  return false;
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) {
    return err.message;
  }
  return String(err);
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed.'));
  });
}

function transactionDonePromise(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed.'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted.'));
  });
}

export function createIndexedDbSaveRepository(
  options: IndexedDbSaveRepositoryOptions = {},
): IndexedDbSaveRepository {
  const dbName = options.dbName ?? DEFAULT_SAVE_DB_NAME;
  const hooks = options.testHooks;
  let dbPromise: Promise<IDBDatabase> | null = null;
  let closedDbInstance: IDBDatabase | null = null;
  let operationQueue: Promise<void> = Promise.resolve();

  function enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const next = operationQueue.then(fn, fn);
    operationQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  function resolveFactory(): IDBFactory {
    const factory = options.indexedDB ?? globalThis.indexedDB;
    if (!factory) {
      throw new Error('IndexedDB is unavailable in the current environment.');
    }
    return factory;
  }

  function openDatabase(): Promise<IDBDatabase> {
    if (dbPromise) {
      return dbPromise;
    }
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      let factory: IDBFactory;
      try {
        factory = resolveFactory();
      } catch (err) {
        dbPromise = null;
        reject(err instanceof Error ? err : new Error(String(err)));
        return;
      }

      const req = factory.open(dbName, SAVE_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(SAVES_STORE_NAME)) {
          db.createObjectStore(SAVES_STORE_NAME);
        }
        if (!db.objectStoreNames.contains(SETTINGS_STORE_NAME)) {
          db.createObjectStore(SETTINGS_STORE_NAME);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        closedDbInstance = db;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
          closedDbInstance = null;
        };
        db.onclose = () => {
          dbPromise = null;
          closedDbInstance = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        reject(req.error ?? new Error(`Failed to open IndexedDB "${dbName}".`));
      };
    });
    return dbPromise;
  }

  async function readBothRawSlots(db: IDBDatabase): Promise<{
    readonly slotA: unknown;
    readonly slotB: unknown;
  }> {
    const tx = db.transaction([SAVES_STORE_NAME], 'readonly');
    const store = tx.objectStore(SAVES_STORE_NAME);
    const [slotA, slotB] = await Promise.all([
      requestToPromise<unknown>(store.get('slot-a')),
      requestToPromise<unknown>(store.get('slot-b')),
    ]);
    await transactionDonePromise(tx);
    return { slotA, slotB };
  }

  function shouldFailWrite(slot: SaveSlotKey, stage: 'write' | 'readback' | 'settings'): boolean {
    if (!hooks?.simulateWriteFailure) return false;
    return typeof hooks.simulateWriteFailure === 'function'
      ? hooks.simulateWriteFailure(slot, stage)
      : hooks.simulateWriteFailure;
  }

  function shouldExceedQuota(slot: SaveSlotKey): boolean {
    if (!hooks?.simulateQuotaExceeded) return false;
    return typeof hooks.simulateQuotaExceeded === 'function'
      ? hooks.simulateQuotaExceeded(slot)
      : hooks.simulateQuotaExceeded;
  }

  function shouldMismatchReadback(slot: SaveSlotKey, payload: SavePayload): boolean {
    if (!hooks?.simulateReadbackMismatch) return false;
    return typeof hooks.simulateReadbackMismatch === 'function'
      ? hooks.simulateReadbackMismatch(slot, payload)
      : hooks.simulateReadbackMismatch;
  }

  return {
    async loadLatest(): Promise<SaveLoadResult> {
      return enqueue(async () => {
        let db: IDBDatabase;
        let rawSlots: { readonly slotA: unknown; readonly slotB: unknown };
        try {
          db = await openDatabase();
          rawSlots = await readBothRawSlots(db);
        } catch (err) {
          return {
            ok: false,
            payload: null,
            recoveredFromFallback: false,
            errorCode: 'IO_ERROR',
            message: `Failed to read save slots: ${errorMessage(err)}`,
          };
        }

        const evalA = validateStoredSaveSlot(rawSlots.slotA);
        const evalB = validateStoredSaveSlot(rawSlots.slotB);

        const validSlots: { slot: SaveSlotKey; payload: SavePayload }[] = [];
        if (evalA.status === 'valid') validSlots.push({ slot: 'slot-a', payload: evalA.payload });
        if (evalB.status === 'valid') validSlots.push({ slot: 'slot-b', payload: evalB.payload });

        if (validSlots.length > 0) {
          validSlots.sort((a, b) => b.payload.sequence - a.payload.sequence);
          const best = validSlots[0]!;
          const otherFailed =
            (evalA.status !== 'valid' && evalA.status !== 'empty') ||
            (evalB.status !== 'valid' && evalB.status !== 'empty');

          if (otherFailed) {
            return {
              ok: true,
              payload: best.payload,
              recoveredFromFallback: true,
              message: `Recovered valid save from ${best.slot} (seq ${best.payload.sequence}) after opposite slot failed validation.`,
            };
          }

          return {
            ok: true,
            payload: best.payload,
            recoveredFromFallback: false,
          };
        }

        if (evalA.status === 'unsupported_version' || evalB.status === 'unsupported_version') {
          const ver =
            evalA.status === 'unsupported_version'
              ? evalA.version
              : evalB.status === 'unsupported_version'
                ? evalB.version
                : -1;
          return {
            ok: false,
            payload: null,
            recoveredFromFallback: false,
            errorCode: 'UNSUPPORTED_VERSION',
            message: `Unsupported save schemaVersion ${ver} (expected ${SAVE_SCHEMA_VERSION}). Existing records preserved without overwrite.`,
          };
        }

        if (evalA.status === 'empty' && evalB.status === 'empty') {
          return {
            ok: false,
            payload: null,
            recoveredFromFallback: false,
            errorCode: 'NOT_FOUND',
            message: 'No save data found.',
          };
        }

        const reasons: string[] = [];
        if (evalA.status === 'corrupt') reasons.push(`slot-a: ${evalA.reason}`);
        if (evalB.status === 'corrupt') reasons.push(`slot-b: ${evalB.reason}`);
        return {
          ok: false,
          payload: null,
          recoveredFromFallback: false,
          errorCode: 'CORRUPT',
          message: `All present save slots failed integrity validation (${reasons.join('; ')}).`,
        };
      });
    },

    async saveAtomic(
      payloadWithoutChecksum: Omit<SavePayload, 'checksum'>,
    ): Promise<SaveWriteResult> {
      return enqueue(async () => {
        let db: IDBDatabase;
        let rawSlots: { readonly slotA: unknown; readonly slotB: unknown };
        try {
          db = await openDatabase();
          rawSlots = await readBothRawSlots(db);
        } catch (err) {
          return {
            ok: false,
            slot: 'slot-a',
            sequence: payloadWithoutChecksum.sequence,
            errorCode: 'IO_ERROR',
            message: `Failed to inspect existing save slots: ${errorMessage(err)}`,
          };
        }

        const evalA = validateStoredSaveSlot(rawSlots.slotA);
        const evalB = validateStoredSaveSlot(rawSlots.slotB);

        // Select target A/B slot: never overwrite the newest valid slot.
        let targetSlot: SaveSlotKey;
        let maxValidSequence = 0;

        if (evalA.status === 'valid' && evalB.status === 'valid') {
          if (evalA.payload.sequence >= evalB.payload.sequence) {
            maxValidSequence = evalA.payload.sequence;
            targetSlot = 'slot-b';
          } else {
            maxValidSequence = evalB.payload.sequence;
            targetSlot = 'slot-a';
          }
        } else if (evalA.status === 'valid') {
          maxValidSequence = evalA.payload.sequence;
          targetSlot = 'slot-b';
        } else if (evalB.status === 'valid') {
          maxValidSequence = evalB.payload.sequence;
          targetSlot = 'slot-a';
        } else if (
          evalA.status === 'unsupported_version' &&
          evalB.status !== 'unsupported_version'
        ) {
          // Preserve unknown newer schema slot-a untouched; write into slot-b
          targetSlot = 'slot-b';
        } else {
          targetSlot = 'slot-a';
        }

        const requestedSeq = payloadWithoutChecksum.sequence;
        const effectiveSequence =
          Number.isInteger(requestedSeq) && requestedSeq > maxValidSequence
            ? requestedSeq
            : maxValidSequence + 1;

        const unsignedPayload: Omit<SavePayload, 'checksum'> = {
          ...payloadWithoutChecksum,
          schemaVersion: SAVE_SCHEMA_VERSION,
          sequence: effectiveSequence,
        };
        const checksum = computeCanonicalChecksum(unsignedPayload);
        const fullPayload: SavePayload = {
          ...unsignedPayload,
          checksum,
        };

        // Pre-write validation of constructed payload so we never persist malformed state.
        const selfCheck = validateStoredSaveSlot(fullPayload);
        if (selfCheck.status !== 'valid') {
          return {
            ok: false,
            slot: targetSlot,
            sequence: effectiveSequence,
            errorCode: 'IO_ERROR',
            message: `Refused to persist invalid save payload (${selfCheck.status === 'corrupt' ? selfCheck.reason : selfCheck.status}).`,
          };
        }

        if (shouldExceedQuota(targetSlot)) {
          return {
            ok: false,
            slot: targetSlot,
            sequence: effectiveSequence,
            errorCode: 'QUOTA_EXCEEDED',
            message: 'Simulated storage quota exceeded while writing inactive save slot.',
          };
        }

        if (shouldFailWrite(targetSlot, 'write')) {
          return {
            ok: false,
            slot: targetSlot,
            sequence: effectiveSequence,
            errorCode: 'IO_ERROR',
            message: 'Simulated write failure before committing inactive save slot.',
          };
        }

        try {
          const writeTx = db.transaction([SAVES_STORE_NAME], 'readwrite');
          const writeStore = writeTx.objectStore(SAVES_STORE_NAME);
          writeStore.put(fullPayload, targetSlot);
          await transactionDonePromise(writeTx);
        } catch (err) {
          if (isQuotaExceededError(err)) {
            return {
              ok: false,
              slot: targetSlot,
              sequence: effectiveSequence,
              errorCode: 'QUOTA_EXCEEDED',
              message: `Storage quota exceeded writing ${targetSlot}: ${errorMessage(err)}`,
            };
          }
          return {
            ok: false,
            slot: targetSlot,
            sequence: effectiveSequence,
            errorCode: 'IO_ERROR',
            message: `Failed writing ${targetSlot}: ${errorMessage(err)}`,
          };
        }

        // Read back in a fresh readonly transaction and verify checksum + sequence.
        if (shouldFailWrite(targetSlot, 'readback')) {
          return {
            ok: false,
            slot: targetSlot,
            sequence: effectiveSequence,
            errorCode: 'IO_ERROR',
            message: `Simulated readback failure verifying ${targetSlot}.`,
          };
        }

        let readback: unknown;
        try {
          const verifyTx = db.transaction([SAVES_STORE_NAME], 'readonly');
          const verifyStore = verifyTx.objectStore(SAVES_STORE_NAME);
          readback = await requestToPromise<unknown>(verifyStore.get(targetSlot));
          await transactionDonePromise(verifyTx);
        } catch (err) {
          return {
            ok: false,
            slot: targetSlot,
            sequence: effectiveSequence,
            errorCode: 'IO_ERROR',
            message: `Failed reading back ${targetSlot} for verification: ${errorMessage(err)}`,
          };
        }

        if (shouldMismatchReadback(targetSlot, fullPayload)) {
          return {
            ok: false,
            slot: targetSlot,
            sequence: effectiveSequence,
            errorCode: 'VERIFY_FAILED',
            message: `Simulated readback checksum mismatch on ${targetSlot}.`,
          };
        }

        const verified = validateStoredSaveSlot(readback);
        if (
          verified.status !== 'valid' ||
          verified.payload.checksum !== checksum ||
          verified.payload.sequence !== effectiveSequence
        ) {
          return {
            ok: false,
            slot: targetSlot,
            sequence: effectiveSequence,
            errorCode: 'VERIFY_FAILED',
            message: `Readback verification failed on ${targetSlot}.`,
          };
        }

        return {
          ok: true,
          slot: targetSlot,
          sequence: effectiveSequence,
        };
      });
    },

    async clearAll(): Promise<void> {
      return enqueue(async () => {
        const db = await openDatabase();
        const tx = db.transaction([SAVES_STORE_NAME, SETTINGS_STORE_NAME], 'readwrite');
        tx.objectStore(SAVES_STORE_NAME).clear();
        tx.objectStore(SETTINGS_STORE_NAME).clear();
        await transactionDonePromise(tx);
      });
    },

    async loadSettings(): Promise<UserSettings | null> {
      return enqueue(async () => {
        try {
          const db = await openDatabase();
          const tx = db.transaction([SETTINGS_STORE_NAME], 'readonly');
          const raw = await requestToPromise<unknown>(
            tx.objectStore(SETTINGS_STORE_NAME).get(USER_SETTINGS_KEY),
          );
          await transactionDonePromise(tx);
          if (!validateUserSettings(raw)) {
            return null;
          }
          return raw;
        } catch {
          return null;
        }
      });
    },

    async saveSettings(settings: UserSettings): Promise<void> {
      return enqueue(async () => {
        if (!validateUserSettings(settings)) {
          throw new Error('Refused to save invalid UserSettings.');
        }
        if (shouldFailWrite('slot-a', 'settings')) {
          throw new Error('Simulated settings write failure.');
        }
        const db = await openDatabase();
        const tx = db.transaction([SETTINGS_STORE_NAME], 'readwrite');
        tx.objectStore(SETTINGS_STORE_NAME).put(settings, USER_SETTINGS_KEY);
        await transactionDonePromise(tx);
      });
    },

    async corruptSlotForTest(slot: SaveSlotKey, corruptRecord: unknown): Promise<void> {
      return enqueue(async () => {
        const db = await openDatabase();
        const tx = db.transaction([SAVES_STORE_NAME], 'readwrite');
        tx.objectStore(SAVES_STORE_NAME).put(corruptRecord, slot);
        await transactionDonePromise(tx);
      });
    },

    async readRawSlotForTest(slot: SaveSlotKey): Promise<unknown> {
      return enqueue(async () => {
        const db = await openDatabase();
        const tx = db.transaction([SAVES_STORE_NAME], 'readonly');
        const val = await requestToPromise<unknown>(tx.objectStore(SAVES_STORE_NAME).get(slot));
        await transactionDonePromise(tx);
        return val;
      });
    },

    close(): void {
      if (closedDbInstance) {
        closedDbInstance.close();
        closedDbInstance = null;
      }
      dbPromise = null;
    },
  };
}
