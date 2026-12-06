import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import {
  FIXED_DT_MS,
  MAX_STEPS_PER_FRAME,
  createSimulationClock,
  msToTicks,
} from '../../src/core/clock/simulation-clock';
import { createVisibilityController } from '../../src/core/clock/visibility-controller';
import { createInputStateTracker } from '../../src/core/input/input-manager';
import {
  createDefaultUserSettings,
  createIndexedDbSaveRepository,
} from '../../src/core/save/indexeddb-save-repository';
import {
  SAVE_SCHEMA_VERSION,
  type SavePayload,
  type SaveRepositoryPort,
  type SaveWriteResult,
} from '../../src/core/save/save-port';
import { createGameSession } from '../../src/game/rpg/game-session';
import { createProgressionSkillsController } from '../../src/game/rpg/progression-and-skills';
import {
  ARCHIVIST_NPC_ID,
  KEEPER_NPC_ID,
  MAIN_QUEST_ID,
  SIDE_QUEST_ID,
} from '../../src/game/rpg/quests-and-npcs';

function makeUnsignedPayload(sequence: number, cinders = 50): Omit<SavePayload, 'checksum'> {
  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    sequence,
    savedAt: `2026-12-06T05:00:0${sequence}Z`,
    checkpointId: 'shrine-village',
    level: 2,
    stats: { vit: 1, end: 0, str: 0 },
    points: 1,
    skills: [],
    ownedItems: {
      'sword-ashen': 1,
      'shield-iron': 1,
      'helm-ashen': 1,
      'chest-ashen': 1,
      'greaves-ashen': 1,
      'cloak-ashen': 1,
      'flask-ember': 3,
      'relic-warden': 0,
      'relic-cinder': 0,
      'balm-ash': 0,
    },
    equipped: {
      weapon: 'sword-ashen',
      shield: 'shield-iron',
      helm: 'helm-ashen',
      chest: 'chest-ashen',
      greaves: 'greaves-ashen',
      cloak: 'cloak-ashen',
      relic: null,
    },
    upgrade: 0,
    cinders,
    droppedCinders: null,
    flags: { 'shrine:shrine-village': true },
    settingsVersion: 1,
  };
}

describe('M8 Challenger Regression Suite — Clock, IndexedDB Save, RPG Economy & Quests', () => {
  describe('Clock & Visibility Boundaries', () => {
    it('clamps 10s/60s hidden-tab dt without catch-up burst and safely ignores 0/negative/NaN dt', () => {
      for (const spikeMs of [10_000, 60_000]) {
        const clock = createSimulationClock();
        const spike = clock.advance(spikeMs, false);
        expect(spike.ticksToRun).toBe(MAX_STEPS_PER_FRAME);
        expect(spike.paused).toBe(false);
        expect(clock.tickIndex).toBe(5);

        const next = clock.advance(FIXED_DT_MS, false);
        expect(next.ticksToRun).toBeLessThanOrEqual(2);
      }

      const clock = createSimulationClock();
      const inputTracker = createInputStateTracker();
      const vis = createVisibilityController({ clock, inputTracker });
      expect(vis.stepFrame(1000).ticksToRun).toBe(0);
      expect(vis.stepFrame(1000 + FIXED_DT_MS * 2 + 0.01).ticksToRun).toBe(2);
      vis.handleVisibilityChange(true);
      expect(vis.stepFrame(61_000).ticksToRun).toBe(0);
      vis.handleVisibilityChange(false);
      expect(vis.stepFrame(61_050).ticksToRun).toBe(0);
      expect(vis.resume(61_100)).toBe(true);
      expect(vis.stepFrame(61_100 + FIXED_DT_MS + 0.01).ticksToRun).toBe(1);

      clock.advance(8, false);
      const tickBefore = clock.tickIndex;
      for (const badDt of [0, -0, -16.667, Number.NaN, Number.POSITIVE_INFINITY]) {
        const res = clock.advance(badDt, false);
        expect(res.ticksToRun).toBe(0);
        expect(Number.isFinite(res.alpha)).toBe(true);
        expect(clock.tickIndex).toBe(tickBefore);
      }
      expect(msToTicks(0)).toBe(0);
      expect(msToTicks(-10)).toBe(0);
      expect(msToTicks(Number.NaN)).toBe(0);
    });
  });

  describe('IndexedDB A/B Corruption, Version Mismatch & Quota Recovery', () => {
    it('recovers from slot-a corrupt JSON/version mismatch via slot-b, handles dual-slot corruption, and preserves valid save on real QuotaExceededError', async () => {
      const idb = new IDBFactory();
      const repo = createIndexedDbSaveRepository({ indexedDB: idb, dbName: 'm8-challenger-save' });
      try {
        await repo.saveAtomic(makeUnsignedPayload(1, 50));
        await repo.saveAtomic(makeUnsignedPayload(2, 110));

        await repo.corruptSlotForTest('slot-a', '{"schemaVersion":1,broken');
        const fromB = await repo.loadLatest();
        expect(fromB.ok).toBe(true);
        expect(fromB.recoveredFromFallback).toBe(true);
        expect(fromB.payload?.cinders).toBe(110);

        await repo.corruptSlotForTest('slot-a', { schemaVersion: 99, sequence: 999 });
        const fromBVersion = await repo.loadLatest();
        expect(fromBVersion.ok).toBe(true);
        expect(fromBVersion.recoveredFromFallback).toBe(true);
        expect(fromBVersion.payload?.sequence).toBe(2);

        await repo.corruptSlotForTest('slot-b', { broken: true });
        const dualFail = await repo.loadLatest();
        expect(dualFail.ok).toBe(false);
        expect(dualFail.payload).toBeNull();
        expect(dualFail.errorCode).toBe('UNSUPPORTED_VERSION');

        await repo.corruptSlotForTest('slot-a', '{bad');
        const bothCorrupt = await repo.loadLatest();
        expect(bothCorrupt.ok).toBe(false);
        expect(bothCorrupt.errorCode).toBe('CORRUPT');

        const recoveredWrite = await repo.saveAtomic(makeUnsignedPayload(1, 200));
        expect(recoveredWrite.ok).toBe(true);
        expect((await repo.loadLatest()).payload?.cinders).toBe(200);
      } finally {
        repo.close();
      }

      // Real DOMException QuotaExceededError from IDBTransaction abort
      const baseIdb = new IDBFactory();
      let injectQuota = false;
      const wrappedIdb: IDBFactory = {
        open(name: string, version?: number) {
          const req = baseIdb.open(name, version);
          return new Proxy(req, {
            set(target, prop, value: unknown) {
              if (prop === 'onsuccess' && typeof value === 'function') {
                const handler = value as (ev: Event) => unknown;
                target.onsuccess = (ev) => {
                  const db = target.result;
                  const origTx = db.transaction.bind(db);
                  db.transaction = ((
                    storeNames: string | Iterable<string>,
                    mode?: IDBTransactionMode,
                  ) => {
                    const tx = origTx(storeNames, mode);
                    if (mode === 'readwrite' && injectQuota) {
                      const origObjStore = tx.objectStore.bind(tx);
                      tx.objectStore = (sName: string) => {
                        const store = origObjStore(sName);
                        const origPut = store.put.bind(store);
                        store.put = ((...args: Parameters<IDBObjectStore['put']>) => {
                          const putReq = origPut(...args);
                          queueMicrotask(() => {
                            try {
                              Object.defineProperty(tx, 'error', {
                                value: new DOMException(
                                  'Storage quota exceeded',
                                  'QuotaExceededError',
                                ),
                                configurable: true,
                              });
                              tx.abort();
                            } catch {
                              // ignore if already finished
                            }
                          });
                          return putReq;
                        }) as IDBObjectStore['put'];
                        return store;
                      };
                    }
                    return tx;
                  }) as IDBDatabase['transaction'];
                  return handler.call(target, ev);
                };
                return true;
              }
              return Reflect.set(target, prop, value);
            },
            get(target, prop): unknown {
              const val = (target as unknown as Record<PropertyKey, unknown>)[prop];
              return typeof val === 'function'
                ? (val as (...a: unknown[]) => unknown).bind(target)
                : val;
            },
          });
        },
        cmp: baseIdb.cmp.bind(baseIdb),
        databases: baseIdb.databases.bind(baseIdb),
        deleteDatabase: baseIdb.deleteDatabase.bind(baseIdb),
      };

      const quotaRepo = createIndexedDbSaveRepository({
        indexedDB: wrappedIdb,
        dbName: 'm8-challenger-quota',
      });
      try {
        expect((await quotaRepo.saveAtomic(makeUnsignedPayload(1, 333))).ok).toBe(true);
        injectQuota = true;
        const failRes = await quotaRepo.saveAtomic(makeUnsignedPayload(2, 999));
        expect(failRes.ok).toBe(false);
        expect(failRes.errorCode).toBe('QUOTA_EXCEEDED');

        injectQuota = false;
        const preserved = await quotaRepo.loadLatest();
        expect(preserved.ok).toBe(true);
        expect(preserved.payload?.cinders).toBe(333);

        const badSettings = { ...createDefaultUserSettings(), cameraSensitivity: 0 };
        await expect(quotaRepo.saveSettings(badSettings)).rejects.toThrow();
      } finally {
        quotaRepo.close();
      }
    });
  });

  describe('Economy, Quests, Async Completion Race & Bug Regressions', () => {
    it('prevents economy overflows, double quest rewards, rapid completion save races, and allows 0-skill completion', async () => {
      const prog = createProgressionSkillsController({ initialCinders: 5000 });
      expect(prog.addCinders(-10).ok).toBe(false);
      expect(prog.spendCinders(0).ok).toBe(false);
      for (let i = 0; i < 7; i += 1) {
        expect(prog.levelUp('str').ok).toBe(true);
      }
      expect(prog.levelUp('str').ok).toBe(false);
      expect(prog.upgradeWeapon().ok).toBe(true);
      expect(prog.upgradeWeapon().ok).toBe(true);
      expect(prog.upgradeWeapon().ok).toBe(false);
      expect(prog.unlockSkillNode('skill-v1').ok).toBe(true);
      expect(prog.unlockSkillNode('skill-v1').ok).toBe(false);

      const idb = new IDBFactory();
      const baseRepo = createIndexedDbSaveRepository({
        indexedDB: idb,
        dbName: 'm8-challenger-race',
      });
      let saveCalls = 0;
      const spyRepo: SaveRepositoryPort = {
        loadLatest: () => baseRepo.loadLatest(),
        async saveAtomic(payload): Promise<SaveWriteResult> {
          saveCalls += 1;
          await new Promise((resolve) => setTimeout(resolve, 10));
          return baseRepo.saveAtomic(payload);
        },
        clearAll: () => baseRepo.clearAll(),
        loadSettings: () => baseRepo.loadSettings(),
        saveSettings: (s) => baseRepo.saveSettings(s),
      };

      try {
        const session = createGameSession({ initialScreen: 'hud', saveRepo: spyRepo });
        const ctrls = session.getControllers();
        const archivist = ctrls.quests.getNpc(ARCHIVIST_NPC_ID)!;
        const memorial = ctrls.quests
          .getAllLandmarks()
          .find((l) => l.id === 'landmark-woods-memorial')!;
        expect(
          ctrls.quests.interactWithNpc(ARCHIVIST_NPC_ID, archivist.position, archivist.chunkId, 1)
            .ok,
        ).toBe(true);
        expect(
          ctrls.quests.tryInspectLandmark(memorial.id, memorial.position, memorial.chunkId, 2).ok,
        ).toBe(true);
        expect(
          ctrls.quests.interactWithNpc(ARCHIVIST_NPC_ID, archivist.position, archivist.chunkId, 3)
            .ok,
        ).toBe(true);
        expect(ctrls.progression.getCinders()).toBe(45);

        ctrls.quests.advanceQuestTrigger('reach-zone', 'subzone-village', 10);
        ctrls.quests.advanceQuestTrigger('talk-npc', KEEPER_NPC_ID, 20);
        ctrls.quests.advanceQuestTrigger('reach-zone', 'subzone-chapel', 30);
        ctrls.quests.advanceQuestTrigger('open-shortcut', 'shortcut-crypt-lift', 40);
        expect(await session.recordBossDefeated(150, 50)).toBe(true);
        expect(await session.recordBossDefeated(150, 51)).toBe(false);

        const savesBeforeDialogue = saveCalls;
        session.openDialogue(KEEPER_NPC_ID, 60);
        for (let i = 0; i < 8; i += 1) {
          session.commands.dialogueNext();
        }
        session.commands.dialogueLeave();
        await session.flushPendingPersistence();

        expect(saveCalls - savesBeforeDialogue).toBe(1);
        expect(session.getSnapshot().screen).toBe('completion');
        expect(session.getSnapshot().completion.level).toBe(1);
        expect(ctrls.progression.getCinders()).toBe(255);
        expect(ctrls.quests.isQuestCompleted(MAIN_QUEST_ID)).toBe(true);
        expect(ctrls.quests.isQuestCompleted(SIDE_QUEST_ID)).toBe(true);
      } finally {
        baseRepo.close();
      }
    });

    it('BUG REPRO: retryLastFailed() must re-persist death-save to IndexedDB after transient death-save failure (SPEC 3.2.7)', async () => {
      const idb = new IDBFactory();
      let failQuota = false;
      const repo = createIndexedDbSaveRepository({
        indexedDB: idb,
        dbName: 'm8-bug-death-retry',
        testHooks: { simulateQuotaExceeded: () => failQuota },
      });

      try {
        const session = createGameSession({ initialScreen: 'hud', saveRepo: repo });
        session.getControllers().progression.addCinders(200);
        expect(await session.commands.shrineRest()).toBe(true);

        failQuota = true;
        await session.triggerDeath({
          tick: 100,
          zoneId: 'subzone-village',
          position: { x: 25, y: 0, z: -4 },
        });
        expect(session.getSnapshot().errorModal?.retryActionId).toBe('death-save');

        failQuota = false;
        expect(await session.commands.retryLastFailed()).toBe(true);
        expect(session.getSnapshot().errorModal).toBeNull();

        const loaded = await repo.loadLatest();
        expect(loaded.ok).toBe(true);
        expect(loaded.payload?.cinders).toBe(0);
        expect(loaded.payload?.droppedCinders).toEqual({
          amount: 200,
          zoneId: 'subzone-village',
          position: { x: 25, y: 0, z: -4 },
        });
      } finally {
        repo.close();
      }
    });

    it('BUG REPRO: relic equip/unequip must be rejected while inActiveCombat is true (01-GAME-DESIGN.md line 63)', () => {
      const session = createGameSession({ initialScreen: 'hud' });
      session
        .getControllers()
        .inventory.acquireItem('relic-warden', 1, 'pickup-chapel-warden-relic');
      session.updateHudRuntime({ inActiveCombat: true });

      const relicEntry = session
        .getSnapshot()
        .inventory.items.find((entry) => entry.itemId === 'relic-warden')!;
      expect(relicEntry.canEquip).toBe(false);
      expect(session.commands.equipOrUseItem('relic-warden')).toBe(false);

      session.updateHudRuntime({ inActiveCombat: false });
      expect(session.commands.equipOrUseItem('relic-warden')).toBe(true);

      session.updateHudRuntime({ inActiveCombat: true });
      expect(session.commands.unequipSlot('relic')).toBe(false);
    });
  });
});
