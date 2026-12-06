import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { createEventQueue } from '../../src/core/events/game-events';
import {
  createDefaultUserSettings,
  createIndexedDbSaveRepository,
} from '../../src/core/save/indexeddb-save-repository';
import { SAVE_SCHEMA_VERSION, type SavePayload } from '../../src/core/save/save-port';
import {
  createDeathCheckpointController,
  type QuestPersistencePort,
  type QuestSaveState,
} from '../../src/game/rpg/death-and-checkpoint';
import { createInventoryEquipmentController } from '../../src/game/rpg/inventory-and-equipment';
import { createProgressionSkillsController } from '../../src/game/rpg/progression-and-skills';
import {
  ARCHIVIST_NPC_ID,
  KEEPER_NPC_ID,
  MAIN_QUEST_ID,
  SIDE_QUEST_ID,
  SMITH_NPC_ID,
  createQuestsNpcsController,
} from '../../src/game/rpg/quests-and-npcs';
import { createEncounterDirector } from '../../src/game/world/encounter-director';
import { createShortcutController } from '../../src/game/world/shortcuts';
import { createShrineController } from '../../src/game/world/shrines';

function makeBaseUnsignedPayload(sequence: number, cinders = 50): Omit<SavePayload, 'checksum'> {
  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    sequence,
    savedAt: `2026-12-05T05:00:0${sequence}Z`,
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

describe('M5-02 & M5-03 Save Repository, Death/Checkpoint & Quests/NPCs', () => {
  describe('IndexedDB A/B Atomic Save Repository', () => {
    it('returns NOT_FOUND on empty DB, alternates slot-a/slot-b monotonically, and loads highest valid sequence', async () => {
      const idb = new IDBFactory();
      const repo = createIndexedDbSaveRepository({ indexedDB: idb, dbName: 'test-ab-1' });

      try {
        const empty = await repo.loadLatest();
        expect(empty.ok).toBe(false);
        expect(empty.payload).toBeNull();
        expect(empty.errorCode).toBe('NOT_FOUND');

        const w1 = await repo.saveAtomic(makeBaseUnsignedPayload(1, 25));
        expect(w1.ok).toBe(true);
        expect(w1.slot).toBe('slot-a');
        expect(w1.sequence).toBe(1);

        const w2 = await repo.saveAtomic(makeBaseUnsignedPayload(2, 80));
        expect(w2.ok).toBe(true);
        expect(w2.slot).toBe('slot-b');
        expect(w2.sequence).toBe(2);

        const w3 = await repo.saveAtomic(makeBaseUnsignedPayload(3, 140));
        expect(w3.ok).toBe(true);
        expect(w3.slot).toBe('slot-a');
        expect(w3.sequence).toBe(3);

        const latest = await repo.loadLatest();
        expect(latest.ok).toBe(true);
        expect(latest.recoveredFromFallback).toBe(false);
        expect(latest.payload?.sequence).toBe(3);
        expect(latest.payload?.cinders).toBe(140);
      } finally {
        repo.close();
      }
    });

    it('falls back to older valid slot on corruption and surfaces CORRUPT / UNSUPPORTED_VERSION / QUOTA_EXCEEDED / VERIFY_FAILED', async () => {
      const idb = new IDBFactory();
      const repo = createIndexedDbSaveRepository({ indexedDB: idb, dbName: 'test-ab-corrupt' });

      try {
        await repo.saveAtomic(makeBaseUnsignedPayload(1, 30)); // slot-a seq 1
        await repo.saveAtomic(makeBaseUnsignedPayload(2, 90)); // slot-b seq 2

        // Corrupt newer slot-b -> falls back seamlessly to slot-a seq 1
        const rawB = (await repo.readRawSlotForTest('slot-b')) as SavePayload;
        await repo.corruptSlotForTest('slot-b', { ...rawB, checksum: 'deadbeef' });

        const recovered = await repo.loadLatest();
        expect(recovered.ok).toBe(true);
        expect(recovered.recoveredFromFallback).toBe(true);
        expect(recovered.payload?.sequence).toBe(1);
        expect(recovered.payload?.cinders).toBe(30);

        // Corrupt remaining slot-a -> CORRUPT
        await repo.corruptSlotForTest('slot-a', { broken: true });
        const bothCorrupt = await repo.loadLatest();
        expect(bothCorrupt.ok).toBe(false);
        expect(bothCorrupt.errorCode).toBe('CORRUPT');

        // Unsupported schemaVersion -> UNSUPPORTED_VERSION
        await repo.clearAll();
        await repo.corruptSlotForTest('slot-a', { schemaVersion: 99 });
        const unsupported = await repo.loadLatest();
        expect(unsupported.ok).toBe(false);
        expect(unsupported.errorCode).toBe('UNSUPPORTED_VERSION');
      } finally {
        repo.close();
      }

      // Simulate QUOTA_EXCEEDED without corrupting opposite valid slot
      const idbQuota = new IDBFactory();
      let failQuota = false;
      const quotaRepo = createIndexedDbSaveRepository({
        indexedDB: idbQuota,
        dbName: 'test-ab-quota',
        testHooks: {
          simulateQuotaExceeded: () => failQuota,
        },
      });

      try {
        const seedWrite = await quotaRepo.saveAtomic(makeBaseUnsignedPayload(1, 55));
        expect(seedWrite.ok).toBe(true);
        failQuota = true;
        const quotaRes = await quotaRepo.saveAtomic(makeBaseUnsignedPayload(2, 120));
        expect(quotaRes.ok).toBe(false);
        expect(quotaRes.errorCode).toBe('QUOTA_EXCEEDED');

        const preserved = await quotaRepo.loadLatest();
        expect(preserved.ok).toBe(true);
        expect(preserved.payload?.sequence).toBe(1);
        expect(preserved.payload?.cinders).toBe(55);
      } finally {
        quotaRepo.close();
      }

      // Simulate readback checksum mismatch -> VERIFY_FAILED
      const idbMismatch = new IDBFactory();
      const mismatchRepo = createIndexedDbSaveRepository({
        indexedDB: idbMismatch,
        dbName: 'test-ab-mismatch',
        testHooks: {
          simulateReadbackMismatch: true,
        },
      });
      try {
        const mismatchRes = await mismatchRepo.saveAtomic(makeBaseUnsignedPayload(1, 10));
        expect(mismatchRes.ok).toBe(false);
        expect(mismatchRes.errorCode).toBe('VERIFY_FAILED');
      } finally {
        mismatchRepo.close();
      }
    });

    it('persists settings and clears saves & settings cleanly with clearAll()', async () => {
      const idb = new IDBFactory();
      const repo = createIndexedDbSaveRepository({ indexedDB: idb, dbName: 'test-settings' });
      try {
        expect(await repo.loadSettings()).toBeNull();
        const customSettings = {
          ...createDefaultUserSettings(),
          qualityTier: 'low' as const,
          reducedMotion: true,
          cameraSensitivity: 1.4,
        };
        await repo.saveSettings(customSettings);
        expect(await repo.loadSettings()).toEqual(customSettings);

        await repo.saveAtomic(makeBaseUnsignedPayload(1, 50));
        await repo.clearAll();
        expect(await repo.loadSettings()).toBeNull();
        expect((await repo.loadLatest()).errorCode).toBe('NOT_FOUND');
      } finally {
        repo.close();
      }
    });
  });

  describe('Death, Dropped Cinders, Boss Arena Safe Point & Save Payload Round-Trip', () => {
    it('drops 75 Cinders on death, recovers within 1.5m, replaces unrecovered drops on second death, and relocates bossArena deaths to [16, -6, 45]', () => {
      const events = createEventQueue();
      const inv = createInventoryEquipmentController();
      const prog = createProgressionSkillsController({ initialCinders: 75 });
      const shrines = createShrineController({ eventQueue: events });
      const shortcuts = createShortcutController({ eventQueue: events });
      const death = createDeathCheckpointController({
        inventory: inv,
        progression: prog,
        shrines,
        shortcuts,
        eventQueue: events,
      });

      // Spend a flask charge first so death refill is observable
      inv.consumeFlaskCharge();
      expect(inv.getOwnedQuantity('flask-ember')).toBe(2);

      // 1. Die in subzone-village carrying 75 Cinders
      const death1 = death.handlePlayerDeath({
        tick: 100,
        zoneId: 'subzone-village',
        position: { x: 25, y: 0, z: -4 },
      });
      expect(prog.getCinders()).toBe(0);
      expect(death1.amountDropped).toBe(75);
      expect(death1.droppedCinders).toEqual({
        amount: 75,
        zoneId: 'subzone-village',
        position: { x: 25, y: 0, z: -4 },
      });
      expect(death1.relocatedFromBossArena).toBe(false);
      expect(inv.getOwnedQuantity('flask-ember')).toBe(3);

      const drained1 = events.drain();
      expect(drained1.some((e) => e.type === 'PlayerDied' && e.zoneId === 'subzone-village')).toBe(
        true,
      );
      expect(drained1.some((e) => e.type === 'CindersDropped' && e.amount === 75)).toBe(true);

      // Out of 1.5m range fails recovery
      expect(death.tryRecoverDroppedCinders({ x: 27.0, y: 0, z: -4 }, 'subzone-village', 105)).toBe(
        0,
      );
      // Within 1.5m recovers 75 Cinders
      expect(death.tryRecoverDroppedCinders({ x: 26.2, y: 0, z: -4 }, 'subzone-village', 110)).toBe(
        75,
      );
      expect(prog.getCinders()).toBe(75);
      expect(death.getDroppedCinders()).toBeNull();
      expect(events.drain().some((e) => e.type === 'CindersRecovered' && e.amount === 75)).toBe(
        true,
      );

      // 2. Second death leaves 75 Cinders, then dying again with 40 Cinders replaces the old drop
      death.handlePlayerDeath({
        tick: 200,
        zoneId: 'subzone-woods',
        position: { x: 70, y: 0, z: 2 },
      });
      expect(death.getDroppedCinders()?.amount).toBe(75);

      prog.addCinders(40);
      const death3 = death.handlePlayerDeath({
        tick: 300,
        zoneId: 'subzone-chapel',
        position: { x: 80, y: 0, z: 50 },
      });
      expect(death3.replacedPreviousDrop).toBe(true);
      expect(death.getDroppedCinders()).toEqual({
        amount: 40,
        zoneId: 'subzone-chapel',
        position: { x: 80, y: 0, z: 50 },
      });

      // 3. Dying inside dungeon-crypt bossArena ([16, -6, 58], radius 11m) relocates drop to [16, -6, 45]
      prog.addCinders(90);
      const bossDeath = death.handlePlayerDeath({
        tick: 400,
        zoneId: 'dungeon-crypt',
        position: { x: 16, y: -6, z: 58 },
      });
      expect(bossDeath.relocatedFromBossArena).toBe(true);
      expect(bossDeath.droppedCinders).toEqual({
        amount: 90,
        zoneId: 'dungeon-crypt',
        position: { x: 16, y: -6, z: 45 },
      });
    });

    it('round-trips full progression, equipment, upgrades, shrines, shortcuts, bossDefeated, droppedCinders, quest state, pickups, landmarks & onboarding via IndexedDB', async () => {
      const invA = createInventoryEquipmentController();
      const progA = createProgressionSkillsController({ initialCinders: 500 });
      const shrinesA = createShrineController();
      const shortcutsA = createShortcutController();
      const encA = createEncounterDirector();

      // Advance progression + upgrade + unlock skills + equip relic + unlock shrine/shortcut + kill boss
      expect(progA.levelUp('vit').ok).toBe(true);
      expect(progA.levelUp('str').ok).toBe(true);
      expect(progA.unlockSkillNode('skill-v1').ok).toBe(true);
      expect(progA.unlockSkillNode('skill-v4').ok).toBe(true);
      expect(progA.upgradeWeapon().ok).toBe(true);
      expect(progA.upgradeWeapon().ok).toBe(true);

      invA.acquireItem('relic-warden', 1, 'pickup-chapel-warden-relic');
      invA.acquireItem('balm-ash', 1, 'pickup-woods-balm');
      invA.equipItem('relic-warden');

      expect(
        shrinesA.restAtShrine('shrine-hearth', 10, shrinesA.getShrine('shrine-hearth')!.position)
          .ok,
      ).toBe(true);
      expect(
        shrinesA.restAtShrine('shrine-chapel', 20, shrinesA.getShrine('shrine-chapel')!.position)
          .ok,
      ).toBe(true);
      shortcutsA.tryUnlockShortcut('shortcut-village-gate', { x: 17.2, y: 0, z: 2.0 }, 30);

      // Defeat Crypt boss
      encA.syncResidentChunks(['dungeon-crypt']);
      const bossSlot = encA.getBossSlotState();
      expect(bossSlot).not.toBeNull();
      expect(encA.markDefeated(bossSlot!.spawnId)).toBe(true);

      let savedQuestState: QuestSaveState = {
        quests: [
          {
            questId: MAIN_QUEST_ID,
            accepted: true,
            currentStepId: 'step-main-return-keeper',
            completedStepIds: [
              'step-main-awaken',
              'step-main-speak-keeper',
              'step-main-reach-chapel',
              'step-main-unlock-crypt',
              'step-main-defeat-boss',
            ],
            completed: false,
            rewardClaimed: false,
          },
          {
            questId: SIDE_QUEST_ID,
            accepted: true,
            currentStepId: null,
            completedStepIds: [
              'step-side-speak-archivist',
              'step-side-inspect-memorial',
              'step-side-return-archivist',
            ],
            completed: true,
            rewardClaimed: true,
          },
        ],
        inspectedLandmarkIds: ['landmark-woods-memorial'],
      };
      const questPortA: QuestPersistencePort = {
        exportSaveState: () => savedQuestState,
        restoreSaveState: (next) => {
          savedQuestState = next;
        },
      };

      const deathA = createDeathCheckpointController({
        inventory: invA,
        progression: progA,
        shrines: shrinesA,
        shortcuts: shortcutsA,
        encounters: encA,
        quests: questPortA,
      });
      deathA.setOnboardingCompleted(true);
      deathA.setDroppedCinders({
        amount: 42,
        zoneId: 'subzone-woods',
        position: { x: 75, y: 0, z: 1 },
      });

      const idb = new IDBFactory();
      const repo = createIndexedDbSaveRepository({ indexedDB: idb, dbName: 'test-full-sync' });

      try {
        const payload = deathA.buildSavePayload({ sequence: 1 });
        const writeRes = await repo.saveAtomic(payload);
        expect(writeRes.ok).toBe(true);

        const loadRes = await repo.loadLatest();
        expect(loadRes.ok).toBe(true);
        expect(loadRes.payload).not.toBeNull();

        // Restore into fresh controllers
        const invB = createInventoryEquipmentController();
        const progB = createProgressionSkillsController();
        const shrinesB = createShrineController();
        const shortcutsB = createShortcutController();
        const encB = createEncounterDirector();
        let restoredQuestState = null as QuestSaveState | null;
        const questPortB: QuestPersistencePort = {
          exportSaveState: () => restoredQuestState ?? { quests: [], inspectedLandmarkIds: [] },
          restoreSaveState: (s) => {
            restoredQuestState = s;
          },
        };
        const deathB = createDeathCheckpointController({
          inventory: invB,
          progression: progB,
          shrines: shrinesB,
          shortcuts: shortcutsB,
          encounters: encB,
          quests: questPortB,
        });

        const summary = deathB.applySavePayload(loadRes.payload!);
        expect(summary.checkpointId).toBe('shrine-chapel');
        expect(summary.onboardingCompleted).toBe(true);
        expect(summary.bossDefeated).toBe(true);
        expect(new Set(summary.unlockedShrineIds)).toEqual(
          new Set(['shrine-chapel', 'shrine-hearth', 'shrine-village']),
        );
        expect(summary.openedShortcutIds).toEqual(['shortcut-village-gate']);
        expect(summary.collectedPickupIds).toEqual([
          'pickup-chapel-warden-relic',
          'pickup-woods-balm',
        ]);
        expect(summary.droppedCinders).toEqual({
          amount: 42,
          zoneId: 'subzone-woods',
          position: { x: 75, y: 0, z: 1 },
        });

        expect(progB.getLevel()).toBe(3);
        expect(progB.getStats()).toEqual({ vit: 1, end: 0, str: 1, will: 0 });
        expect(progB.getSkillPoints()).toBe(0);
        expect(progB.getUnlockedSkillNodeIds()).toEqual(['skill-v1', 'skill-v4']);
        expect(progB.getUpgradeLevel()).toBe(2);
        expect(progB.getCinders()).toBe(progA.getCinders());

        expect(invB.getEquippedItemId('relic')).toBe('relic-warden');
        expect(invB.getOwnedQuantity('balm-ash')).toBe(1);
        expect(invB.hasCollectedSource('pickup-chapel-warden-relic')).toBe(true);
        expect(encB.exportState().bossDefeated).toBe(true);

        expect(restoredQuestState?.inspectedLandmarkIds).toEqual(['landmark-woods-memorial']);
        expect(restoredQuestState?.quests).toHaveLength(2);
        expect(
          restoredQuestState?.quests.find((q) => q.questId === MAIN_QUEST_ID)?.currentStepId,
        ).toBe('step-main-return-keeper');
        expect(restoredQuestState?.quests.find((q) => q.questId === SIDE_QUEST_ID)?.completed).toBe(
          true,
        );
      } finally {
        repo.close();
      }
    });
  });

  describe('Quests, 3 Hub NPCs, Shrine/Smith Services & World Pickups', () => {
    it('advances both quests strictly in order and grants rewards strictly once (60 Cinders; 45 Cinders + relic-cinder)', () => {
      const inv = createInventoryEquipmentController();
      const prog = createProgressionSkillsController();
      const events = createEventQueue();
      const qn = createQuestsNpcsController({
        inventory: inv,
        progression: prog,
        eventQueue: events,
      });

      expect(qn.getAllQuests()).toHaveLength(2);
      expect(qn.getQuest(MAIN_QUEST_ID)?.totalSteps).toBe(6);
      expect(qn.getQuest(SIDE_QUEST_ID)?.totalSteps).toBe(3);

      // Out-of-order triggers do NOT advance either quest
      expect(qn.advanceQuestTrigger('reach-zone', 'subzone-chapel', 1)).toEqual([]);
      expect(qn.advanceQuestTrigger('open-shortcut', 'shortcut-crypt-lift', 2)).toEqual([]);
      expect(qn.advanceQuestTrigger('inspect-landmark', 'landmark-woods-memorial', 3)).toEqual([]);
      expect(qn.getQuest(MAIN_QUEST_ID)?.currentStep.id).toBe('step-main-awaken');
      expect(qn.getQuest(SIDE_QUEST_ID)?.currentStep.id).toBe('step-side-speak-archivist');

      // Main quest 6 sequential steps -> 60 Cinders strictly once
      expect(qn.advanceQuestTrigger('reach-zone', 'subzone-village', 10)).toHaveLength(1);
      expect(qn.advanceQuestTrigger('talk-npc', KEEPER_NPC_ID, 20)).toHaveLength(1);
      expect(qn.advanceQuestTrigger('reach-zone', 'subzone-chapel', 30)).toHaveLength(1);
      expect(qn.advanceQuestTrigger('open-shortcut', 'shortcut-crypt-lift', 40)).toHaveLength(1);
      expect(qn.advanceQuestTrigger('defeat-enemy', 'hollow-guard', 50)).toHaveLength(1);
      expect(qn.isBossDefeated()).toBe(true);

      const mainComplete = qn.advanceQuestTrigger('talk-npc', KEEPER_NPC_ID, 60);
      expect(mainComplete).toHaveLength(1);
      expect(mainComplete[0]).toMatchObject({
        questId: MAIN_QUEST_ID,
        completed: true,
        rewardGranted: true,
        rewardCindersGranted: 60,
        rewardItemGranted: null,
      });
      expect(prog.getCinders()).toBe(60);
      expect(qn.isQuestCompleted(MAIN_QUEST_ID)).toBe(true);

      // Re-triggering does NOT double-reward
      expect(qn.advanceQuestTrigger('talk-npc', KEEPER_NPC_ID, 65)).toEqual([]);
      expect(prog.getCinders()).toBe(60);

      // Side quest 3 sequential steps -> 45 Cinders + relic-cinder strictly once
      expect(qn.advanceQuestTrigger('talk-npc', ARCHIVIST_NPC_ID, 70)).toHaveLength(1);
      expect(
        qn.advanceQuestTrigger('inspect-landmark', 'landmark-woods-memorial', 80),
      ).toHaveLength(1);
      const sideComplete = qn.advanceQuestTrigger('talk-npc', ARCHIVIST_NPC_ID, 90);
      expect(sideComplete).toHaveLength(1);
      expect(sideComplete[0]).toMatchObject({
        questId: SIDE_QUEST_ID,
        completed: true,
        rewardGranted: true,
        rewardCindersGranted: 45,
        rewardItemGranted: 'relic-cinder',
      });
      expect(prog.getCinders()).toBe(105);
      expect(inv.getOwnedQuantity('relic-cinder')).toBe(1);
      expect(qn.advanceQuestTrigger('talk-npc', ARCHIVIST_NPC_ID, 95)).toEqual([]);
      expect(prog.getCinders()).toBe(105);
    });

    it('enforces 2.4m proximity for the 3 Hub NPCs, Keeper 1..8 level-ups, Smith +0..+2 upgrades, and pickup/landmark deduplication', () => {
      const inv = createInventoryEquipmentController();
      const prog = createProgressionSkillsController({ initialCinders: 1000 });
      const qn = createQuestsNpcsController({ inventory: inv, progression: prog });

      expect(qn.getAllNpcs()).toHaveLength(3);
      const keeper = qn.getNpc(KEEPER_NPC_ID)!;
      const smith = qn.getNpc(SMITH_NPC_ID)!;
      const archivist = qn.getNpc(ARCHIVIST_NPC_ID)!;
      expect(keeper).not.toBeNull();
      expect(smith).not.toBeNull();
      expect(archivist).not.toBeNull();

      // Out of 2.4m range or wrong chunk fails cleanly
      const tooFar = qn.interactWithNpc(
        KEEPER_NPC_ID,
        { x: keeper.position.x + 2.6, y: 0, z: keeper.position.z },
        'hub-last-hearth',
        1,
      );
      expect(tooFar.ok).toBe(false);
      if (!tooFar.ok) expect(tooFar.reason).toBe('out-of-range');

      const wrongChunk = qn.interactWithNpc(KEEPER_NPC_ID, keeper.position, 'subzone-village', 2);
      expect(wrongChunk.ok).toBe(false);
      if (!wrongChunk.ok) expect(wrongChunk.reason).toBe('wrong-chunk');

      // Keeper level-up in range follows 1..8 Cinder curve
      const keeperTooFar = qn.performKeeperLevelUp(
        'vit',
        { x: keeper.position.x + 3.0, y: 0, z: keeper.position.z },
        'hub-last-hearth',
      );
      expect(keeperTooFar.ok).toBe(false);

      const expectedCosts = [40, 60, 80, 100, 120, 140, 160];
      for (const cost of expectedCosts) {
        const lvl = qn.performKeeperLevelUp('str', keeper.position, 'hub-last-hearth');
        expect(lvl.ok).toBe(true);
        if (lvl.ok) {
          expect(lvl.costCinders).toBe(cost);
        }
      }
      expect(prog.getLevel()).toBe(8);
      const maxLvl = qn.performKeeperLevelUp('str', keeper.position, 'hub-last-hearth');
      expect(maxLvl.ok).toBe(false);

      // Smith +0..+2 upgrades (60, 100) within 2.4m
      const smithTooFar = qn.performSmithUpgrade(
        { x: smith.position.x + 2.5, y: 0, z: smith.position.z },
        'hub-last-hearth',
      );
      expect(smithTooFar.ok).toBe(false);

      const up1 = qn.performSmithUpgrade(smith.position, 'hub-last-hearth');
      expect(up1.ok).toBe(true);
      if (up1.ok) expect(up1.costCinders).toBe(60);

      const up2 = qn.performSmithUpgrade(smith.position, 'hub-last-hearth');
      expect(up2.ok).toBe(true);
      if (up2.ok) expect(up2.costCinders).toBe(100);

      const up3 = qn.performSmithUpgrade(smith.position, 'hub-last-hearth');
      expect(up3.ok).toBe(false);

      // Pickups enforce proximity & deduplication
      expect(qn.getAllPickups().map((p) => p.id)).toEqual([
        'pickup-chapel-warden-relic',
        'pickup-woods-balm',
        'pickup-crypt-balm',
      ]);

      for (const pickup of qn.getAllPickups()) {
        const farPickup = qn.tryCollectPickup(
          pickup.id,
          { x: pickup.position.x + 3.0, y: pickup.position.y, z: pickup.position.z },
          pickup.chunkId,
        );
        expect(farPickup.ok).toBe(false);
        if (!farPickup.ok) expect(farPickup.reason).toBe('out-of-range');

        const okPickup = qn.tryCollectPickup(pickup.id, pickup.position, pickup.chunkId);
        expect(okPickup.ok).toBe(true);
        expect(qn.isPickupCollected(pickup.id)).toBe(true);

        const dupPickup = qn.tryCollectPickup(pickup.id, pickup.position, pickup.chunkId);
        expect(dupPickup.ok).toBe(false);
        if (!dupPickup.ok) expect(dupPickup.reason).toBe('already-collected');
      }
      expect(inv.getOwnedQuantity('relic-warden')).toBe(1);
      expect(inv.getOwnedQuantity('balm-ash')).toBe(2);

      // Landmark inspection enforces proximity & inspectability
      const memorial = qn.getAllLandmarks().find((l) => l.id === 'landmark-woods-memorial')!;
      const farLm = qn.tryInspectLandmark(
        memorial.id,
        { x: memorial.position.x + 3.0, y: memorial.position.y, z: memorial.position.z },
        memorial.chunkId,
        100,
      );
      expect(farLm.ok).toBe(false);

      const okLm = qn.tryInspectLandmark(memorial.id, memorial.position, memorial.chunkId, 101);
      expect(okLm.ok).toBe(true);
      expect(qn.isLandmarkInspected(memorial.id)).toBe(true);
    });

    it('round-trips real QuestsNpcsController via QuestPersistencePort through IndexedDB saveAtomic -> loadLatest -> applySavePayload', async () => {
      const invA = createInventoryEquipmentController();
      const progA = createProgressionSkillsController();
      const shrinesA = createShrineController();
      const shortcutsA = createShortcutController();
      const encA = createEncounterDirector();
      const qnA = createQuestsNpcsController({ inventory: invA, progression: progA });

      // Advance main quest up to defeating Hollow Guard, and complete side quest + inspect landmark + collect pickup
      expect(qnA.advanceQuestTrigger('reach-zone', 'subzone-village', 1)).toHaveLength(1);
      expect(qnA.advanceQuestTrigger('talk-npc', KEEPER_NPC_ID, 2)).toHaveLength(1);
      expect(qnA.advanceQuestTrigger('reach-zone', 'subzone-chapel', 3)).toHaveLength(1);
      expect(qnA.advanceQuestTrigger('open-shortcut', 'shortcut-crypt-lift', 4)).toHaveLength(1);
      expect(qnA.advanceQuestTrigger('defeat-enemy', 'hollow-guard', 5)).toHaveLength(1);

      expect(qnA.advanceQuestTrigger('talk-npc', ARCHIVIST_NPC_ID, 6)).toHaveLength(1);
      const memorial = qnA.getAllLandmarks().find((l) => l.id === 'landmark-woods-memorial')!;
      expect(qnA.tryInspectLandmark(memorial.id, memorial.position, memorial.chunkId, 7).ok).toBe(
        true,
      );
      expect(qnA.advanceQuestTrigger('talk-npc', ARCHIVIST_NPC_ID, 8)).toHaveLength(1);

      const chapelPickup = qnA.getAllPickups().find((p) => p.id === 'pickup-chapel-warden-relic')!;
      expect(
        qnA.tryCollectPickup(chapelPickup.id, chapelPickup.position, chapelPickup.chunkId).ok,
      ).toBe(true);

      encA.syncResidentChunks(['dungeon-crypt']);
      encA.markDefeated(encA.getBossSlotState()!.spawnId);

      const deathA = createDeathCheckpointController({
        inventory: invA,
        progression: progA,
        shrines: shrinesA,
        shortcuts: shortcutsA,
        encounters: encA,
        quests: qnA,
      });

      const idb = new IDBFactory();
      const repo = createIndexedDbSaveRepository({ indexedDB: idb, dbName: 'test-qn-glue' });
      try {
        const writeRes = await repo.saveAtomic(deathA.buildSavePayload({ sequence: 1 }));
        expect(writeRes.ok).toBe(true);

        const loadRes = await repo.loadLatest();
        expect(loadRes.ok).toBe(true);
        expect(loadRes.payload).not.toBeNull();

        const invB = createInventoryEquipmentController();
        const progB = createProgressionSkillsController();
        const shrinesB = createShrineController();
        const shortcutsB = createShortcutController();
        const encB = createEncounterDirector();
        const qnB = createQuestsNpcsController({ inventory: invB, progression: progB });
        const deathB = createDeathCheckpointController({
          inventory: invB,
          progression: progB,
          shrines: shrinesB,
          shortcuts: shortcutsB,
          encounters: encB,
        });

        const summary = deathB.applySavePayload(loadRes.payload!, { quests: qnB });
        expect(summary.bossDefeated).toBe(true);
        expect(encB.exportState().bossDefeated).toBe(true);
        expect(qnB.isBossDefeated()).toBe(true);
        expect(qnB.isLandmarkInspected('landmark-woods-memorial')).toBe(true);
        expect(qnB.isPickupCollected('pickup-chapel-warden-relic')).toBe(true);
        expect(invB.hasCollectedSource('pickup-chapel-warden-relic')).toBe(true);
        expect(invB.getOwnedQuantity('relic-warden')).toBe(1);
        expect(invB.getOwnedQuantity('relic-cinder')).toBe(1);
        expect(progB.getCinders()).toBe(45);

        const mainQ = qnB.getQuest(MAIN_QUEST_ID)!;
        expect(mainQ.completed).toBe(false);
        expect(mainQ.currentStep.id).toBe('step-main-return-keeper');
        expect(mainQ.completedStepIds).toEqual([
          'step-main-awaken',
          'step-main-speak-keeper',
          'step-main-reach-chapel',
          'step-main-unlock-crypt',
          'step-main-defeat-boss',
        ]);

        const sideQ = qnB.getQuest(SIDE_QUEST_ID)!;
        expect(sideQ.completed).toBe(true);
        expect(sideQ.rewardClaimed).toBe(true);
        expect(qnB.advanceQuestTrigger('talk-npc', ARCHIVIST_NPC_ID, 20)).toEqual([]);
        expect(progB.getCinders()).toBe(45);
      } finally {
        repo.close();
      }
    });
  });
});
