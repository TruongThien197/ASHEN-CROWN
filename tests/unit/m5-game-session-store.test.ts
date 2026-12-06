import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { createIndexedDbSaveRepository } from '../../src/core/save/indexeddb-save-repository';
import { type SavePayload } from '../../src/core/save/save-port';
import {
  GAME_SCREEN_IDS,
  createGameSession,
  createInitialGameUiSnapshot,
} from '../../src/game/rpg/game-session';
import { KEEPER_NPC_ID } from '../../src/game/rpg/quests-and-npcs';
import { SNAPSHOT_MIN_INTERVAL_MS, useGameUiStore } from '../../src/ui/state/game-ui-store';

function makeHudSnapshot(stamina: number, cinders = 0) {
  const base = createInitialGameUiSnapshot();
  return {
    ...base,
    screen: 'hud' as const,
    screenStack: ['hud'] as const,
    simulationFrozen: false,
    hud: {
      ...base.hud,
      stamina,
      cinders,
    },
  };
}

describe('M5-04 GameSession & Zustand UI Read-Model Store', () => {
  it('throttles continuous HUD ticks at <= 20 Hz (50ms) and flushes discrete/immediate updates immediately', () => {
    expect(SNAPSHOT_MIN_INTERVAL_MS).toBe(50);
    const store = useGameUiStore.getState();
    store.resetStore(makeHudSnapshot(100));

    // Initial continuous HUD push at t=100 flushes
    expect(store.pushSnapshot(makeHudSnapshot(96), false, 100)).toBe(true);
    expect(useGameUiStore.getState().snapshot.hud.stamina).toBe(96);
    expect(useGameUiStore.getState().hasPendingSnapshot()).toBe(false);

    // Push within 50ms window is throttled & buffered
    expect(store.pushSnapshot(makeHudSnapshot(92), false, 120)).toBe(false);
    expect(useGameUiStore.getState().snapshot.hud.stamina).toBe(96);
    expect(useGameUiStore.getState().hasPendingSnapshot()).toBe(true);

    // Premature flush before 50ms stays buffered
    expect(store.flushPending(140)).toBe(false);
    expect(useGameUiStore.getState().snapshot.hud.stamina).toBe(96);

    // Flushing at t=155 (>= 50ms) delivers latest buffered snapshot
    expect(store.flushPending(155)).toBe(true);
    expect(useGameUiStore.getState().snapshot.hud.stamina).toBe(92);
    expect(useGameUiStore.getState().hasPendingSnapshot()).toBe(false);

    // Discrete change (cinders changed) bypasses 50ms throttle immediately
    expect(store.pushSnapshot(makeHudSnapshot(90, 25), false, 165)).toBe(true);
    expect(useGameUiStore.getState().snapshot.hud.cinders).toBe(25);

    // Explicit immediate=true bypasses throttle immediately
    expect(store.pushSnapshot(makeHudSnapshot(80, 25), true, 170)).toBe(true);
    expect(useGameUiStore.getState().snapshot.hud.stamina).toBe(80);
  });

  it('freezes simulation on every non-hud screen and steps back one level on goBackOneLevel()', async () => {
    const session = createGameSession({ initialScreen: 'main-menu' });

    for (const screenId of GAME_SCREEN_IDS) {
      session.commands.openScreen(screenId);
      const snap = session.getSnapshot();
      expect(snap.screen).toBe(screenId);
      expect(snap.simulationFrozen).toBe(screenId !== 'hud');
    }

    await session.commands.newJourney(true);
    expect(session.getSnapshot().screen).toBe('hud');
    expect(session.getSnapshot().simulationFrozen).toBe(false);

    // Nested stack: hud -> pause -> settings -> Esc -> pause -> Esc -> hud
    session.commands.openScreen('pause');
    session.commands.openSettings('pause');
    expect(session.getSnapshot().screenStack).toEqual(['hud', 'pause', 'settings']);

    session.commands.goBackOneLevel();
    expect(session.getSnapshot().screen).toBe('pause');
    expect(session.getSnapshot().screenStack).toEqual(['hud', 'pause']);

    session.commands.goBackOneLevel();
    expect(session.getSnapshot().screen).toBe('hud');
    expect(session.getSnapshot().simulationFrozen).toBe(false);

    // Blur/visibility pause requires explicit resume and ignores Esc goBackOneLevel()
    session.setPauseState({ requiresExplicitResume: true, pauseReason: 'window-blur' });
    expect(session.getSnapshot().screen).toBe('pause');
    session.commands.goBackOneLevel();
    expect(session.getSnapshot().screen).toBe('pause');
    session.commands.resumeGameplay();
    expect(session.getSnapshot().screen).toBe('hud');
  });

  it('guards New Journey overwrite, surfaces recoveredFromFallback on Continue, and blocks Save & Quit in active combat', async () => {
    const idb = new IDBFactory();
    const repo = createIndexedDbSaveRepository({ indexedDB: idb, dbName: 'session-save-test' });
    try {
      const writerSession = createGameSession({ initialScreen: 'main-menu', saveRepo: repo });
      await writerSession.commands.newJourney(true);
      const ctrls = writerSession.getControllers();
      ctrls.progression.addCinders(120);
      await writerSession.commands.shrineRest(); // slot-a seq 1
      ctrls.progression.addCinders(30);
      await writerSession.commands.shrineRest(); // slot-b seq 2

      // Corrupt newer slot-b to trigger recoveredFromFallback from slot-a
      const rawB = (await repo.readRawSlotForTest('slot-b')) as SavePayload;
      await repo.corruptSlotForTest('slot-b', { ...rawB, checksum: 'bad00000' });

      const session = createGameSession({ initialScreen: 'main-menu', saveRepo: repo });
      const menuSnap = await session.refreshMainMenuFromSave();
      expect(menuSnap.mainMenu.hasSave).toBe(true);
      expect(menuSnap.mainMenu.recoveredFromFallback).toBe(true);

      // New journey without confirmation must prompt overwrite guard
      expect(session.commands.newJourney(false)).toBe(false);
      expect(session.getSnapshot().mainMenu.confirmNewGameOverwrite).toBe(true);
      expect(session.getSnapshot().screen).toBe('main-menu');

      // Continue restores backup slot-a (120 Cinders)
      expect(await session.commands.continueJourney()).toBe(true);
      expect(session.getSnapshot().screen).toBe('hud');
      expect(session.getSnapshot().hud.cinders).toBe(120);

      // Combat lock blocks Save & Quit
      session.updateHudRuntime({ inActiveCombat: true });
      expect(await session.commands.returnToMainMenu(true)).toBe(false);
      expect(session.getSnapshot().errorModal).not.toBeNull();
      expect(session.getSnapshot().screen).toBe('hud');
      session.commands.dismissError();
      expect(session.getSnapshot().errorModal).toBeNull();

      // Out of combat succeeds
      session.updateHudRuntime({ inActiveCombat: false });
      expect(await session.commands.returnToMainMenu(true)).toBe(true);
      expect(session.getSnapshot().screen).toBe('main-menu');
    } finally {
      repo.close();
    }
  });

  it('enforces Shrine/Keeper read-only gating, settings keybinding conflicts, and error retry/dismiss', async () => {
    const idb = new IDBFactory();
    let failQuota = false;
    const repo = createIndexedDbSaveRepository({
      indexedDB: idb,
      dbName: 'session-settings-error-test',
      testHooks: {
        simulateQuotaExceeded: () => failQuota,
      },
    });

    try {
      const session = createGameSession({ initialScreen: 'hud', saveRepo: repo });
      session.getControllers().progression.addCinders(200);

      // Away from Shrine or Keeper -> read-only
      session.updateHudRuntime({ nearShrineOrKeeper: false });
      session.commands.openScreen('character-skills');
      expect(session.getSnapshot().characterAndSkills.canSpendHere).toBe(false);
      expect(session.commands.levelUpAttribute('vit')).toBe(false);
      expect(session.commands.unlockSkillNode('skill-v1')).toBe(false);
      session.commands.goBackOneLevel();

      // At Shrine -> mutable
      session.openShrine('shrine-hearth');
      session.commands.openScreen('character-skills');
      expect(session.getSnapshot().characterAndSkills.canSpendHere).toBe(true);
      expect(session.commands.levelUpAttribute('vit')).toBe(true);
      expect(session.commands.unlockSkillNode('skill-v1')).toBe(true);
      expect(session.getSnapshot().characterAndSkills.level).toBe(2);
      session.commands.goBackOneLevel();
      session.commands.goBackOneLevel();

      // At Keeper dialogue -> mutable
      session.openDialogue(KEEPER_NPC_ID, 5);
      session.commands.openScreen('character-skills');
      expect(session.getSnapshot().characterAndSkills.canSpendHere).toBe(true);
      session.commands.goBackOneLevel();
      session.commands.dialogueLeave();

      // Keybinding conflict detection & reset
      session.commands.openSettings('pause');
      session.commands.updateSettingsDraft({
        keyBindingChange: { action: 'dodge', code: 'KeyE' }, // conflicts with interact
      });
      expect(session.getSnapshot().settings.conflictWarning).not.toBeNull();
      expect(await session.commands.applySettings()).toBe(false);

      session.commands.resetSettingsToDefault();
      expect(session.getSnapshot().settings.conflictWarning).toBeNull();
      expect(await session.commands.applySettings()).toBe(true);
      session.commands.goBackOneLevel();

      // Error modal retry & dismiss on shrine save failure
      session.openShrine('shrine-hearth');
      failQuota = true;
      expect(await session.commands.shrineRest()).toBe(false);
      expect(session.getSnapshot().errorModal).not.toBeNull();
      expect(session.getSnapshot().errorModal?.retryActionId).toBe('shrine-rest');

      failQuota = false;
      expect(await session.commands.retryLastFailed()).toBe(true);
      expect(session.getSnapshot().errorModal).toBeNull();
    } finally {
      repo.close();
    }
  });
});
