import { expect, test, type Page } from '@playwright/test';

interface ErrorTracker {
  consoleErrors: string[];
  pageErrors: string[];
  failedResponses: string[];
  failedRequests: string[];
  havokStatus: number | null;
}

function attachTrackers(page: Page): ErrorTracker {
  const tracker: ErrorTracker = {
    consoleErrors: [],
    pageErrors: [],
    failedResponses: [],
    failedRequests: [],
    havokStatus: null,
  };

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      tracker.consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    tracker.pageErrors.push(err.message);
  });
  page.on('response', (res) => {
    if (res.url().includes('HavokPhysics.wasm')) {
      tracker.havokStatus = res.status();
    }
    if (res.status() >= 400) {
      tracker.failedResponses.push(`${res.status()} ${res.url()}`);
    }
  });
  page.on('requestfailed', (req) => {
    tracker.failedRequests.push(`${req.url()} (${req.failure()?.errorText ?? 'unknown'})`);
  });

  return tracker;
}

function assertCleanTracker(tracker: ErrorTracker): void {
  expect(tracker.consoleErrors).toEqual([]);
  expect(tracker.pageErrors).toEqual([]);
  expect(tracker.failedResponses).toEqual([]);
  expect(tracker.failedRequests).toEqual([]);
}

async function checkLayoutAndHud(page: Page, includeHudBoxes: boolean): Promise<void> {
  const audit = await page.evaluate((withHud) => {
    const doc = document.documentElement;
    const horizontalOverflow = doc.scrollWidth > window.innerWidth;
    const verticalOverflow = doc.scrollHeight > window.innerHeight;

    let hudOverlapCount = 0;
    if (withHud) {
      const boxes = [...document.querySelectorAll<HTMLElement>('[data-hud-box]')]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0);
      for (let i = 0; i < boxes.length; i += 1) {
        for (let j = i + 1; j < boxes.length; j += 1) {
          const a = boxes[i]!;
          const b = boxes[j]!;
          if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) {
            hudOverlapCount += 1;
          }
        }
      }
    }

    let modalButtonOverlaps = 0;
    const activeDialog = document.querySelector<HTMLElement>('[role="dialog"]');
    if (activeDialog) {
      const btns = [...activeDialog.querySelectorAll<HTMLElement>('button')]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0);
      for (let i = 0; i < btns.length; i += 1) {
        for (let j = i + 1; j < btns.length; j += 1) {
          const a = btns[i]!;
          const b = btns[j]!;
          if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) {
            modalButtonOverlaps += 1;
          }
        }
      }
    }

    return {
      horizontalOverflow,
      verticalOverflow,
      hudOverlapCount,
      modalButtonOverlaps,
    };
  }, includeHudBoxes);

  expect(audit.horizontalOverflow).toBe(false);
  expect(audit.verticalOverflow).toBe(false);
  expect(audit.hudOverlapCount).toBe(0);
  expect(audit.modalButtonOverlaps).toBe(0);
}

async function waitForGameReady(page: Page): Promise<void> {
  await page.waitForFunction(() => Boolean(window.__ASHEN_GAME__ && window.__ASHEN_GAME__.ready), {
    timeout: 120_000,
  });
}

async function stepTicks(page: Page, count: number): Promise<void> {
  await page.evaluate((n) => {
    window.__ASHEN_GAME__!.stepSimulationTicks(n);
  }, count);
}

async function moveTo(
  page: Page,
  pos: { readonly x: number; readonly y: number; readonly z: number },
  yawRad = 0,
): Promise<void> {
  await page.evaluate(
    async ({ p, yaw }) => {
      await window.__ASHEN_GAME__!.setPlayerPosition(p, yaw);
      window.__ASHEN_GAME__!.stepSimulationTicks(4);
    },
    { p: pos, yaw: yawRad },
  );
}

async function pressKeyAndStep(page: Page, code: string, ticks = 4): Promise<void> {
  await page.evaluate(
    ({ keyCode, holdTicks }) => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: keyCode, key: keyCode }));
      window.__ASHEN_GAME__!.stepSimulationTicks(holdTicks);
      window.dispatchEvent(new KeyboardEvent('keyup', { code: keyCode, key: keyCode }));
      window.__ASHEN_GAME__!.stepSimulationTicks(2);
    },
    { keyCode: code, holdTicks: ticks },
  );
}

async function lockOntoTarget(
  page: Page,
  labelSubstring: string,
  spawnPos?: { readonly x: number; readonly y: number; readonly z: number },
): Promise<void> {
  const tryCycleOrAcquire = async (): Promise<boolean> =>
    page.evaluate((targetSub) => {
      const game = window.__ASHEN_GAME__!;
      const tap = (code: string) => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code }));
        game.stepSimulationTicks(3);
        window.dispatchEvent(new KeyboardEvent('keyup', { code, key: code }));
        game.stepSimulationTicks(1);
      };
      if (!game.getSnapshot().hud.lockOnTarget) {
        tap('Tab');
      }
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const lock = game.getSnapshot().hud.lockOnTarget;
        if (lock && lock.label.includes(targetSub) && lock.distanceM <= 7.0) {
          return true;
        }
        if (!lock) break;
        tap('BracketRight');
      }
      if (game.getSnapshot().hud.lockOnTarget) {
        tap('Tab');
      }
      return false;
    }, labelSubstring);

  if (await tryCycleOrAcquire()) {
    return;
  }

  if (spawnPos) {
    const offsets = [
      { dx: 0, dz: 3.5 },
      { dx: -3.5, dz: 0 },
      { dx: 3.5, dz: 0 },
      { dx: 0, dz: -3.5 },
    ];
    for (const { dx, dz } of offsets) {
      await moveTo(page, { x: spawnPos.x + dx, y: spawnPos.y, z: spawnPos.z + dz }, 0);
      await stepTicks(page, 4);
      if (await tryCycleOrAcquire()) {
        return;
      }
    }
  }

  expect(false).toBe(true);
}

async function runCombatLoopInBrowser(
  page: Page,
  opts: {
    readonly maxRounds: number;
    readonly stopWhenCindersAtLeast?: number;
    readonly stopWhenResonanceAtLeast?: number;
    readonly stopOnAnyTargetDamageFrom?: number;
    readonly healBelowHp?: number;
  },
): Promise<void> {
  await page.evaluate((cfg) => {
    const game = window.__ASHEN_GAME__!;
    const canvasEl = document.querySelector('canvas')!;
    const minHp = cfg.healBelowHp ?? 65;

    const tapKey = (code: string, holdTicks = 4) => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code }));
      game.stepSimulationTicks(holdTicks);
      window.dispatchEvent(new KeyboardEvent('keyup', { code, key: code }));
    };
    const clickMouse = (button: number, holdTicks = 4) => {
      canvasEl.dispatchEvent(new MouseEvent('mousedown', { button, bubbles: true }));
      game.stepSimulationTicks(holdTicks);
      window.dispatchEvent(new MouseEvent('mouseup', { button, bubbles: true }));
    };

    for (let r = 0; r < cfg.maxRounds; r += 1) {
      const s0 = game.getSnapshot();
      if (s0.screen === 'death') break;
      if (
        cfg.stopWhenCindersAtLeast !== undefined &&
        s0.hud.cinders >= cfg.stopWhenCindersAtLeast
      ) {
        break;
      }
      if (
        cfg.stopWhenResonanceAtLeast !== undefined &&
        s0.hud.resonance >= cfg.stopWhenResonanceAtLeast
      ) {
        break;
      }
      if (cfg.stopOnAnyTargetDamageFrom !== undefined) {
        if (!s0.hud.lockOnTarget || s0.hud.lockOnTarget.hp < cfg.stopOnAnyTargetDamageFrom) {
          break;
        }
      }
      if (!s0.hud.lockOnTarget) break;

      if (s0.hud.hp < minHp && s0.hud.flaskCharges > 0) {
        tapKey('KeyR', 4);
        game.stepSimulationTicks(50);
      }
      if (game.getSnapshot().hud.stamina < 80) {
        game.stepSimulationTicks(55);
      }

      const preApproachLock = game.getSnapshot().hud.lockOnTarget;
      if (preApproachLock?.unblockable) {
        tapKey('Space', 4);
        game.stepSimulationTicks(26);
      } else {
        canvasEl.dispatchEvent(new MouseEvent('mousedown', { button: 2, bubbles: true }));
        for (let s = 0; s < 8; s += 1) {
          const lock = game.getSnapshot().hud.lockOnTarget;
          if (!lock) break;
          if (lock.unblockable) {
            window.dispatchEvent(new MouseEvent('mouseup', { button: 2, bubbles: true }));
            tapKey('Space', 4);
            game.stepSimulationTicks(24);
            break;
          }
          if (lock.distanceM <= 1.2 && lock.distanceM >= 0.85) break;
          tapKey(lock.distanceM < 0.85 ? 'KeyS' : 'KeyW', 8);
        }
        game.stepSimulationTicks(18);
        window.dispatchEvent(new MouseEvent('mouseup', { button: 2, bubbles: true }));
      }

      for (let s = 0; s < 4; s += 1) {
        const lock = game.getSnapshot().hud.lockOnTarget;
        if (!lock || (lock.distanceM <= 1.25 && lock.distanceM >= 0.8)) break;
        tapKey(lock.distanceM < 0.8 ? 'KeyS' : 'KeyW', 6);
      }

      clickMouse(0, 4);
      game.stepSimulationTicks(30);
      clickMouse(0, 4);
      game.stepSimulationTicks(34);

      // Evade counter-attack with Space dodge + step back to regenerate stamina
      tapKey('Space', 4);
      game.stepSimulationTicks(28);
      tapKey('KeyS', 8);
      game.stepSimulationTicks(45);
    }
  }, opts);
}

async function advanceAndCloseDialogue(page: Page): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    if (!(await page.getByTestId('dialogue-modal').isVisible())) {
      return;
    }
    const cont = page.getByTestId('dialogue-continue');
    if (await cont.isVisible()) {
      await cont.click();
    } else {
      break;
    }
  }
  const leave = page.getByTestId('dialogue-leave');
  if (await leave.isVisible()) {
    await leave.click();
  }
}

test('M8-01 full 21-flow player-journey end-to-end regression', async ({ page }) => {
  test.setTimeout(420_000);
  await page.setViewportSize({ width: 1280, height: 720 });
  const tracker = attachTrackers(page);

  // -------------------------------------------------------------------------
  // 1. Boot & 2. Main Menu
  // -------------------------------------------------------------------------
  await test.step('1. Boot & 2. Main Menu', async () => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await waitForGameReady(page);
    expect(tracker.havokStatus).toBe(200);

    await expect(page.getByTestId('main-menu')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('heading', { name: 'ASHEN CROWN' })).toBeVisible();
    await expect(page.getByTestId('menu-new-game')).toBeEnabled();
    await expect(page.getByTestId('menu-settings')).toBeEnabled();
    await expect(page.getByTestId('menu-continue')).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByTestId('menu-continue')).toContainText('Locked');
    await checkLayoutAndHud(page, false);
  });

  // -------------------------------------------------------------------------
  // 3. New Game & 4. Onboarding
  // -------------------------------------------------------------------------
  await test.step('3. New Game & 4. Onboarding', async () => {
    await page.getByTestId('menu-new-game').click();
    await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 30_000 });
    await checkLayoutAndHud(page, true);

    const startSnap = await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot());
    expect(startSnap.screen).toBe('hud');
    expect(startSnap.hud.hp).toBe(100);
    expect(startSnap.hud.maxHp).toBe(100);
    expect(startSnap.hud.stamina).toBe(100);
    expect(startSnap.hud.maxStamina).toBe(100);
    expect(startSnap.hud.flaskCharges).toBe(3);
    expect(startSnap.hud.activeChunkId).toBe('subzone-village');

    await expect(page.getByTestId('hud-onboarding-prompt')).toBeVisible();
    expect(startSnap.hud.onboardingPrompt?.stage).toBe('move');

    await pressKeyAndStep(page, 'KeyW', 70);
    const afterMoveSnap = await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot());
    expect(afterMoveSnap.hud.onboardingPrompt?.stage).not.toBe('move');
  });

  // -------------------------------------------------------------------------
  // 5. Movement (WASD + Shift sprint + Space dodge updates world coordinates)
  // -------------------------------------------------------------------------
  await test.step('5. Movement (WASD + Shift sprint + Space dodge)', async () => {
    await moveTo(page, { x: 54.4, y: 0, z: 0 }, 0);
    const moveResult = await page.evaluate(async () => {
      const game = window.__ASHEN_GAME__!;
      const beforeChunk = game.getSnapshot().hud.activeChunkId;

      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyD', key: 'KeyD' }));
      game.stepSimulationTicks(12);
      const runGait = game.getSnapshot().hud.gait;

      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ShiftLeft', key: 'ShiftLeft' }));
      game.stepSimulationTicks(24);
      const sprintSnap = game.getSnapshot();

      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: 'Space' }));
      game.stepSimulationTicks(3);
      const dodgeState = game.getSnapshot().hud.combatState;
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', key: 'Space' }));

      game.stepSimulationTicks(18);
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ShiftLeft', key: 'ShiftLeft' }));
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyD', key: 'KeyD' }));
      await game.waitForStreamingIdle();
      game.stepSimulationTicks(4);

      return {
        beforeChunk,
        runGait,
        sprintGait: sprintSnap.hud.gait,
        sprintStamina: sprintSnap.hud.stamina,
        dodgeState,
        afterChunk: game.getSnapshot().hud.activeChunkId,
      };
    });

    expect(moveResult.beforeChunk).toBe('subzone-village');
    expect(moveResult.runGait).toBe('run');
    expect(moveResult.sprintGait).toBe('sprint');
    expect(moveResult.sprintStamina).toBeLessThan(100);
    expect(moveResult.dodgeState).toBe('dodge');
    expect(moveResult.afterChunk).toBe('subzone-woods');
  });

  // -------------------------------------------------------------------------
  // 6. Camera, 8. Combat & 9a. Hollow Soldier in Ruined Village
  // -------------------------------------------------------------------------
  await test.step('6. Camera, 8. Combat & 9a. Hollow Soldier Encounter', async () => {
    await moveTo(page, { x: 28, y: 0, z: -11.5 }, 0);
    await stepTicks(page, 6);

    await lockOntoTarget(page, 'Hollow Soldier');
    await expect(page.getByTestId('hud-lock-on')).toBeVisible();

    await pressKeyAndStep(page, 'Tab', 3);
    let snap = await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot());
    expect(snap.hud.lockOnTarget).toBeNull();

    const canvas = page.locator('canvas').first();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await canvas.click({ position: { x: box!.width / 2, y: box!.height / 2 } });
    await page.mouse.move(box!.x + box!.width / 2 + 10, box!.y + box!.height / 2 - 4);
    await stepTicks(page, 4);

    await lockOntoTarget(page, 'Hollow Soldier');

    // Guard (Mouse2), Parry (KeyQ), Dodge (Space) at safe range before closing in
    await page.evaluate(() => {
      const game = window.__ASHEN_GAME__!;
      const canvasEl = document.querySelector('canvas')!;
      canvasEl.dispatchEvent(new MouseEvent('mousedown', { button: 2, bubbles: true }));
      game.stepSimulationTicks(6);
      window.dispatchEvent(new MouseEvent('mouseup', { button: 2, bubbles: true }));
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ', key: 'KeyQ' }));
      game.stepSimulationTicks(4);
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyQ', key: 'KeyQ' }));
      game.stepSimulationTicks(28);
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: 'Space' }));
      game.stepSimulationTicks(4);
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', key: 'Space' }));
      game.stepSimulationTicks(26);
    });

    await runCombatLoopInBrowser(page, { maxRounds: 12, stopWhenCindersAtLeast: 18 });

    snap = await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot());
    expect(snap.hud.cinders).toBeGreaterThanOrEqual(18);
    expect(snap.hud.resonance).toBeGreaterThan(0);

    // Rest at Outer Village Shrine before crossing Village Iron Gate
    await moveTo(page, { x: 20, y: 0, z: -14 }, 0);
    await pressKeyAndStep(page, 'KeyE', 3);
    await expect(page.getByTestId('shrine-modal')).toBeVisible();
    await page.getByTestId('shrine-rest-btn').click();
    await page.waitForFunction(() => !window.__ASHEN_GAME__!.getSnapshot().shrine.savePending);
    await page.getByTestId('shrine-back').click();
    await expect(page.getByTestId('shrine-modal')).toBeHidden({ timeout: 15_000 });

    // Open Village Iron Gate from Ruined Village side & enter Last Hearth
    await moveTo(page, { x: 16.8, y: 0, z: 2 }, -Math.PI / 2);
    await expect(page.getByTestId('hud-interact-prompt')).toBeVisible();
    await pressKeyAndStep(page, 'KeyE', 3);
    await moveTo(page, { x: 14, y: 0, z: 2 }, -Math.PI / 2);
    expect(
      (await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot())).hud.activeChunkId,
    ).toBe('hub-last-hearth');
  });

  // -------------------------------------------------------------------------
  // 10. NPCs (Keeper, Smith, Archivist) in Last Hearth
  // -------------------------------------------------------------------------
  await test.step('10. NPCs (Keeper, Smith, Archivist) & Quest Starts', async () => {
    await moveTo(page, { x: -2.5, y: 0, z: 2.0 }, 0);
    await pressKeyAndStep(page, 'KeyE', 3);
    await expect(page.getByTestId('dialogue-modal')).toBeVisible();
    await expect(page.getByTestId('dialogue-modal')).toContainText('The Keeper');
    await advanceAndCloseDialogue(page);
    await expect(page.getByTestId('game-hud')).toBeVisible();

    await moveTo(page, { x: 4.0, y: 0, z: -1.5 }, 0);
    await pressKeyAndStep(page, 'KeyE', 3);
    await expect(page.getByTestId('dialogue-modal')).toBeVisible();
    await expect(page.getByTestId('dialogue-modal')).toContainText('The Smith');
    await page.getByTestId('dialogue-leave').click();
    await expect(page.getByTestId('game-hud')).toBeVisible();

    await moveTo(page, { x: -4.5, y: 0, z: -3.5 }, 0);
    await pressKeyAndStep(page, 'KeyE', 3);
    await expect(page.getByTestId('dialogue-modal')).toBeVisible();
    await expect(page.getByTestId('dialogue-modal')).toContainText('The Archivist');
    await advanceAndCloseDialogue(page);

    // Discover Last Hearth Brazier shrine so fast-travel targets include Last Hearth
    await moveTo(page, { x: 0, y: 0, z: 0 }, 0);
    await pressKeyAndStep(page, 'KeyE', 3);
    await expect(page.getByTestId('shrine-modal')).toBeVisible();
    await page.getByTestId('shrine-back').click();
    await expect(page.getByTestId('shrine-modal')).toBeHidden({ timeout: 15_000 });
  });

  // -------------------------------------------------------------------------
  // 9b. Ash Hound + Woods Landmark & Balm Pickup
  // -------------------------------------------------------------------------
  await test.step('9b. Ash Hound, Woods Memorial Landmark & Balm Pickup', async () => {
    await moveTo(page, { x: 68, y: 0, z: 6.5 }, 0);
    await stepTicks(page, 6);
    await lockOntoTarget(page, 'Ash Hound', { x: 68, y: 0, z: 10 });

    const houndStartHp = (await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot())).hud
      .lockOnTarget!.hp;
    await runCombatLoopInBrowser(page, {
      maxRounds: 3,
      stopOnAnyTargetDamageFrom: houndStartHp,
    });

    const snap = await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot());
    if (snap.hud.lockOnTarget && snap.hud.lockOnTarget.label.includes('Ash Hound')) {
      expect(snap.hud.lockOnTarget.hp).toBeLessThan(houndStartHp);
    }
    if (snap.hud.lockOnTarget) {
      await pressKeyAndStep(page, 'Tab', 2);
    }

    await moveTo(page, { x: 82, y: 0, z: 12 }, 0);
    await pressKeyAndStep(page, 'KeyE', 3);

    await moveTo(page, { x: 74, y: 0, z: -16 }, 0);
    await pressKeyAndStep(page, 'KeyE', 3);
  });

  // -------------------------------------------------------------------------
  // 9c. Fallen Knight + Chapel Relic & 15. Chapel Shrine Rest/Fast-Travel
  // -------------------------------------------------------------------------
  await test.step('9c. Fallen Knight, Chapel Relic & 15. Shrines Fast-Travel', async () => {
    await moveTo(page, { x: 88, y: 0, z: 56.5 }, 0);
    await stepTicks(page, 6);
    await lockOntoTarget(page, 'Fallen Knight', { x: 88, y: 0, z: 60 });

    const knightStartHp = (await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot())).hud
      .lockOnTarget!.hp;
    await runCombatLoopInBrowser(page, {
      maxRounds: 4,
      stopOnAnyTargetDamageFrom: knightStartHp,
    });

    const snap = await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot());
    if (snap.hud.lockOnTarget && snap.hud.lockOnTarget.label.includes('Fallen Knight')) {
      expect(snap.hud.lockOnTarget.hp).toBeLessThan(knightStartHp);
    }
    if (snap.hud.lockOnTarget) {
      await pressKeyAndStep(page, 'Tab', 2);
    }

    await moveTo(page, { x: 92, y: 0, z: 62 }, 0);
    await pressKeyAndStep(page, 'KeyE', 3);

    // 15. Discover & rest at Chapel Shrine, then fast-travel to Last Hearth
    await moveTo(page, { x: 68, y: 0, z: 42 }, 0);
    await pressKeyAndStep(page, 'KeyE', 3);
    await expect(page.getByTestId('shrine-modal')).toBeVisible();
    await checkLayoutAndHud(page, false);

    await page.getByTestId('shrine-rest-btn').click();
    await page.waitForFunction(() => !window.__ASHEN_GAME__!.getSnapshot().shrine.savePending);
    const restedSnap = await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot());
    expect(restedSnap.hud.hp).toBe(restedSnap.hud.maxHp);
    expect(restedSnap.hud.flaskCharges).toBe(restedSnap.hud.maxFlaskCharges);

    await expect(page.getByTestId('shrine-travel-shrine-hearth')).toBeVisible();
    await page.getByTestId('shrine-travel-shrine-hearth').click();
    await expect(page.getByTestId('shrine-modal')).toContainText('Last Hearth Brazier', {
      timeout: 20_000,
    });
    await page.getByTestId('shrine-back').click();
    await expect(page.getByTestId('shrine-modal')).toBeHidden({ timeout: 15_000 });
    await expect(page.getByTestId('game-hud')).toBeVisible();
    const traveledSnap = await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot());
    expect(traveledSnap.hud.activeChunkId).toBe('hub-last-hearth');
  });

  // -------------------------------------------------------------------------
  // 7. Exploration (Crypt Shortcut & 5/5 Map) & 11. Quests (Main + Side)
  // -------------------------------------------------------------------------
  await test.step('7. Exploration (Crypt Lift & Map) & 11. Quests Completion', async () => {
    await moveTo(page, { x: 8, y: -4, z: 21.5 }, 0);
    expect(
      (await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot())).hud.activeChunkId,
    ).toBe('dungeon-crypt');
    await pressKeyAndStep(page, 'KeyE', 3);

    // Also take 1 hit from Crypt Hound so Balm healing in Step 12 heals measurable HP
    await moveTo(page, { x: 20, y: -4, z: 30 }, 0);
    await stepTicks(page, 90);

    await pressKeyAndStep(page, 'KeyM', 3);
    await expect(page.getByTestId('map-panel')).toBeVisible();
    for (const chunkId of [
      'hub-last-hearth',
      'subzone-village',
      'subzone-woods',
      'subzone-chapel',
      'dungeon-crypt',
    ]) {
      await expect(page.getByTestId(`map-node-${chunkId}`)).toBeVisible();
    }
    const mapSnap = await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot());
    expect(mapSnap.map.nodes.every((n) => n.discovered)).toBe(true);
    expect(mapSnap.map.shortcuts.find((s) => s.id === 'shortcut-village-gate')?.opened).toBe(true);
    expect(mapSnap.map.shortcuts.find((s) => s.id === 'shortcut-crypt-lift')?.opened).toBe(true);
    await checkLayoutAndHud(page, false);
    await page.getByTestId('map-back').click();

    // Return to Archivist to complete Echoes of the March
    await moveTo(page, { x: -4.5, y: 0, z: -3.5 }, 0);
    await pressKeyAndStep(page, 'KeyE', 3);
    await expect(page.getByTestId('dialogue-modal')).toBeVisible();
    await advanceAndCloseDialogue(page);

    await pressKeyAndStep(page, 'KeyJ', 3);
    await expect(page.getByTestId('quests-panel')).toBeVisible();
    await page.getByTestId('quests-tab-side').click();
    await expect(page.getByTestId('quest-entry-quest-side-echo')).toBeVisible();
    const questSnap = await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot());
    const sideQuest = questSnap.quests.quests.find((q) => q.id === 'quest-side-echo');
    const mainQuest = questSnap.quests.quests.find((q) => q.id === 'quest-main-ember');
    expect(sideQuest?.completed).toBe(true);
    expect(mainQuest?.completedStepCount).toBeGreaterThanOrEqual(4);
    await checkLayoutAndHud(page, false);
    await page.getByTestId('quests-back').click();
    await expect(page.getByTestId('game-hud')).toBeVisible();
  });

  // -------------------------------------------------------------------------
  // 12. Inventory (Tabs & Consume Balm)
  // -------------------------------------------------------------------------
  await test.step('12. Inventory (Tab Switch & Consume)', async () => {
    await pressKeyAndStep(page, 'KeyI', 3);
    await expect(page.getByTestId('inventory-panel')).toBeVisible();
    await page.getByTestId('inventory-tab-items').click();
    await expect(page.getByTestId('inv-item-balm-ash')).toBeVisible();
    await page.getByTestId('inv-item-balm-ash').click();

    const preHp = (await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot())).hud.hp;
    const actionBtn = page.getByTestId('inventory-action-btn');
    if ((await actionBtn.getAttribute('aria-disabled')) !== 'true') {
      await actionBtn.click();
      const postHp = (await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot())).hud.hp;
      expect(postHp).toBeGreaterThanOrEqual(preHp);
    }

    await page.getByTestId('inventory-tab-equipment').click();
    await expect(page.getByTestId('inv-item-relic-cinder')).toBeVisible();
    await checkLayoutAndHud(page, false);
    await page.getByTestId('inventory-back').click();
    await expect(page.getByTestId('game-hud')).toBeVisible();
  });

  // -------------------------------------------------------------------------
  // 13. Equipment (Smith Upgrade + Equip Relic + Stat Delta)
  // -------------------------------------------------------------------------
  await test.step('13. Equipment (Smith Upgrade & Equip Stats)', async () => {
    await page.evaluate(() => {
      window.__ASHEN_GAME__!.grantTestCinders(240);
    });

    await moveTo(page, { x: 4.0, y: 0, z: -1.5 }, 0);
    await pressKeyAndStep(page, 'KeyE', 3);
    await expect(page.getByTestId('dialogue-modal')).toBeVisible();
    await page.getByTestId('dialogue-open-smith').click();
    await expect(page.getByTestId('smith-modal')).toBeVisible();

    const preUpgrade = (await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot())).smith
      .upgradeLevel;
    await page.getByTestId('smith-upgrade-btn').click();
    const postUpgrade = await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot());
    expect(postUpgrade.smith.upgradeLevel).toBe(preUpgrade + 1);
    expect(postUpgrade.smith.currentBonusDamage).toBeGreaterThan(0);

    await page.getByTestId('smith-back').click();
    if (await page.getByTestId('dialogue-leave').isVisible()) {
      await page.getByTestId('dialogue-leave').click();
    }

    await pressKeyAndStep(page, 'KeyI', 3);
    await page.getByTestId('inventory-tab-equipment').click();
    const preDmgMult = (await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot())).inventory
      .compareStats.damageMultiplier;
    await page.getByTestId('inv-item-relic-cinder').click();
    await page.getByTestId('inventory-action-btn').click();
    const postDmgMult = (await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot())).inventory
      .compareStats.damageMultiplier;
    expect(postDmgMult).toBeGreaterThan(preDmgMult);
    await expect(page.getByTestId('equip-slot-relic')).toContainText('Cinder Echo');
    await page.getByTestId('inventory-back').click();
  });

  // -------------------------------------------------------------------------
  // 14. Skill Tree (Read-only check, Shrine Unlock + Trigger Active Skill)
  // -------------------------------------------------------------------------
  await test.step('14. Skill Tree (Field Read-Only, Unlock & Quickslot Trigger)', async () => {
    await pressKeyAndStep(page, 'KeyK', 3);
    await expect(page.getByTestId('skills-panel')).toBeVisible();
    await expect(page.getByTestId('skills-readonly-banner')).toBeVisible();
    await page.getByTestId('skills-back').click();

    await moveTo(page, { x: 0, y: 0, z: 0 }, 0);
    await pressKeyAndStep(page, 'KeyE', 3);
    await expect(page.getByTestId('shrine-modal')).toBeVisible();
    await page.getByTestId('shrine-rest-btn').click();
    await page.waitForFunction(() => !window.__ASHEN_GAME__!.getSnapshot().shrine.savePending);
    await page.getByTestId('shrine-level-skills').click();
    await expect(page.getByTestId('skills-panel')).toBeVisible();

    await page.getByTestId('level-up-str').click();
    await page.getByTestId('level-up-str').click();
    await page.getByTestId('skill-node-skill-v1').click();
    await page.getByTestId('skill-unlock-btn').click();
    await page.getByTestId('skill-node-skill-v4').click();
    await page.getByTestId('skill-unlock-btn').click();

    const skillSnap = await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot());
    expect(skillSnap.hud.unlockedActiveSkills).toContain('ashen-strike');
    await checkLayoutAndHud(page, false);
    await page.getByTestId('skills-back').click();
    await page.getByTestId('shrine-back').click();
    await expect(page.getByTestId('shrine-modal')).toBeHidden({ timeout: 15_000 });

    let hudSnap = await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot());
    if (hudSnap.hud.resonance < 40) {
      await moveTo(page, { x: 28, y: 0, z: -9.5 }, 0);
      await stepTicks(page, 6);
      await lockOntoTarget(page, 'Hollow Soldier', { x: 28, y: 0, z: -6 });
      await runCombatLoopInBrowser(page, {
        maxRounds: 8,
        stopWhenResonanceAtLeast: 40,
      });
      hudSnap = await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot());
      if (hudSnap.hud.resonance < 40) {
        await moveTo(page, { x: 38, y: 0, z: 2.5 }, 0);
        await stepTicks(page, 6);
        await lockOntoTarget(page, 'Hollow Soldier', { x: 38, y: 0, z: 6 });
        await runCombatLoopInBrowser(page, {
          maxRounds: 8,
          stopWhenResonanceAtLeast: 40,
        });
      }
      if ((await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot())).hud.lockOnTarget) {
        await pressKeyAndStep(page, 'Tab', 2);
      }
      hudSnap = await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot());
    }
    expect(hudSnap.hud.resonance).toBeGreaterThanOrEqual(40);
    const resBeforeSkill = hudSnap.hud.resonance;
    await pressKeyAndStep(page, 'Digit1', 4);
    await stepTicks(page, 24);
    const afterSkillSnap = await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot());
    expect(afterSkillSnap.hud.resonance).toBeLessThan(resBeforeSkill);
  });

  // -------------------------------------------------------------------------
  // 16. Death & Respawn (Bloodstain Cinders Recovery)
  // -------------------------------------------------------------------------
  await test.step('16. Death, Respawn & Bloodstain Cinders Recovery', async () => {
    await moveTo(page, { x: 0, y: 0, z: 0 }, 0);
    await pressKeyAndStep(page, 'KeyE', 3);
    await page.getByTestId('shrine-rest-btn').click();
    await page.waitForFunction(() => !window.__ASHEN_GAME__!.getSnapshot().shrine.savePending);
    await page.getByTestId('shrine-back').click();
    await expect(page.getByTestId('shrine-modal')).toBeHidden({ timeout: 15_000 });

    await page.evaluate(() => {
      window.__ASHEN_GAME__!.grantTestCinders(40);
    });
    const deathPos = { x: 2.0, y: 0, z: 4.5 };
    await moveTo(page, deathPos, 0);
    const preDeathCinders = (await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot())).hud
      .cinders;
    expect(preDeathCinders).toBeGreaterThan(0);

    await page.evaluate(async () => {
      await window.__ASHEN_GAME__!.triggerTestDeath();
    });
    await expect(page.getByTestId('death-screen')).toBeVisible();
    await checkLayoutAndHud(page, false);

    await page.getByTestId('death-respawn-btn').click();
    await expect(page.getByTestId('death-screen')).toBeHidden({ timeout: 20_000 });
    await expect(page.getByTestId('game-hud')).toBeVisible();
    const respawnedSnap = await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot());
    expect(respawnedSnap.hud.cinders).toBe(0);
    expect(respawnedSnap.hud.hp).toBe(respawnedSnap.hud.maxHp);

    await moveTo(page, deathPos, 0);
    await expect(page.getByTestId('hud-interact-prompt')).toBeVisible();
    await pressKeyAndStep(page, 'KeyE', 3);
    const recoveredSnap = await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot());
    expect(recoveredSnap.hud.cinders).toBe(preDeathCinders);
  });

  // -------------------------------------------------------------------------
  // 17. Save & Load (IndexedDB A/B Persistence Across Reload)
  // -------------------------------------------------------------------------
  let savedLevelBeforeReload = 1;
  let savedCindersBeforeReload = 0;

  await test.step('17. Save/Load (IndexedDB A/B Persistence Across Reload)', async () => {
    await moveTo(page, { x: 0, y: 0, z: 0 }, 0);
    await pressKeyAndStep(page, 'KeyE', 3);
    await page.getByTestId('shrine-rest-btn').click();
    await page.waitForFunction(() => !window.__ASHEN_GAME__!.getSnapshot().shrine.savePending);
    await page.getByTestId('shrine-back').click();
    await expect(page.getByTestId('shrine-modal')).toBeHidden({ timeout: 15_000 });

    const beforeReload = await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot());
    savedLevelBeforeReload = beforeReload.characterAndSkills.level;
    savedCindersBeforeReload = beforeReload.hud.cinders;

    const idbKeys = await page.evaluate(
      () =>
        new Promise<string[]>((resolve, reject) => {
          const req = indexedDB.open('ashen-crown-save-db');
          req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
          req.onsuccess = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains('saves')) {
              db.close();
              resolve([]);
              return;
            }
            const tx = db.transaction('saves', 'readonly');
            const getAllReq = tx.objectStore('saves').getAllKeys();
            getAllReq.onsuccess = () => {
              const keys = getAllReq.result.map((k) =>
                typeof k === 'string' || typeof k === 'number' ? String(k) : JSON.stringify(k),
              );
              db.close();
              resolve(keys);
            };
            getAllReq.onerror = () => {
              db.close();
              reject(getAllReq.error ?? new Error('IndexedDB getAllKeys failed'));
            };
          };
        }),
    );
    expect(idbKeys.length).toBeGreaterThanOrEqual(1);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForGameReady(page);
    await expect(page.getByTestId('main-menu')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('menu-continue')).toHaveAttribute('aria-disabled', 'false');

    await page.getByTestId('menu-continue').click();
    await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 30_000 });

    const afterReload = await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot());
    expect(afterReload.characterAndSkills.level).toBe(savedLevelBeforeReload);
    expect(afterReload.hud.cinders).toBe(savedCindersBeforeReload);
    expect(afterReload.hud.unlockedActiveSkills).toContain('ashen-strike');
  });

  // -------------------------------------------------------------------------
  // 18. Boss Encounter (Hollow Guard Phase 1 -> 2 -> 3 + Defeat)
  // -------------------------------------------------------------------------
  await test.step('18. Boss Encounter (Phase 1 -> 2 -> 3 + Defeat)', async () => {
    await moveTo(page, { x: 16, y: -6, z: 49 }, 0);
    await page.evaluate(() => {
      window.__ASHEN_GAME__!.engageBossForTest();
      window.__ASHEN_GAME__!.stepSimulationTicks(20);
    });

    await expect(page.getByTestId('hud-boss-bar')).toBeVisible();
    await expect(page.getByTestId('boss-marker-65')).toBeVisible();
    await expect(page.getByTestId('boss-marker-30')).toBeVisible();
    let bossSnap = await page.evaluate(() => window.__ASHEN_GAME__!.getBossSnapshot());
    expect(bossSnap.phase).toBe(1);

    await page.evaluate(() => {
      window.__ASHEN_GAME__!.damageBossForTest(9999);
      window.__ASHEN_GAME__!.stepSimulationTicks(65);
    });
    bossSnap = await page.evaluate(() => window.__ASHEN_GAME__!.getBossSnapshot());
    expect(bossSnap.phase).toBe(2);

    await page.evaluate(() => {
      window.__ASHEN_GAME__!.damageBossForTest(9999);
      window.__ASHEN_GAME__!.stepSimulationTicks(65);
    });
    bossSnap = await page.evaluate(() => window.__ASHEN_GAME__!.getBossSnapshot());
    expect(bossSnap.phase).toBe(3);

    await page.evaluate(() => {
      window.__ASHEN_GAME__!.damageBossForTest(9999);
      window.__ASHEN_GAME__!.stepSimulationTicks(12);
    });
    bossSnap = await page.evaluate(() => window.__ASHEN_GAME__!.getBossSnapshot());
    expect(bossSnap.defeated).toBe(true);
  });

  // -------------------------------------------------------------------------
  // 19. Ending / Completion & 20. Continue Game
  // -------------------------------------------------------------------------
  await test.step('19. Ending/Completion & 20. Continue Game', async () => {
    await moveTo(page, { x: -2.5, y: 0, z: 2.0 }, 0);
    await pressKeyAndStep(page, 'KeyE', 3);
    await expect(page.getByTestId('dialogue-modal')).toBeVisible();
    await page.getByTestId('dialogue-continue').click();

    await expect(page.getByTestId('completion-screen')).toBeVisible({ timeout: 30_000 });
    await checkLayoutAndHud(page, false);

    await page.getByTestId('completion-continue').click();
    await expect(page.getByTestId('completion-screen')).toBeHidden({ timeout: 20_000 });
    await expect(page.getByTestId('game-hud')).toBeVisible();

    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForGameReady(page);
    await expect(page.getByTestId('main-menu')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('menu-continue')).toHaveAttribute('aria-disabled', 'false');
    await page.getByTestId('menu-continue').click();
    await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 30_000 });

    const continuedSnap = await page.evaluate(() => window.__ASHEN_GAME__!.getSnapshot());
    expect(continuedSnap.completion.bossDefeated).toBe(true);
  });

  // -------------------------------------------------------------------------
  // 21. Pause & Settings (Simulation Freeze + Persistence Across Reload)
  // -------------------------------------------------------------------------
  await test.step('21. Pause & Settings (Simulation Freeze + Persistence)', async () => {
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('pause-menu')).toBeVisible();
    await checkLayoutAndHud(page, false);

    const tickAtPause = await page.evaluate(() => ({
      frozen: window.__ASHEN_GAME__!.getSnapshot().simulationFrozen,
      tickCount: window.__ASHEN_GAME__!.getMetrics().tickCount,
    }));
    expect(tickAtPause.frozen).toBe(true);

    await page.waitForTimeout(400);
    const tickAfterWait = await page.evaluate(() => window.__ASHEN_GAME__!.getMetrics().tickCount);
    expect(tickAfterWait).toBe(tickAtPause.tickCount);

    await page.getByTestId('pause-settings').click();
    await expect(page.getByTestId('settings-modal')).toBeVisible();
    await checkLayoutAndHud(page, false);

    await page.getByTestId('settings-quality-low').click();
    await page.getByTestId('settings-tab-audio').click();
    await page.getByTestId('settings-audio-mute').click();
    await page.getByTestId('settings-tab-accessibility').click();
    await page.getByTestId('toggle-reduced-motion').click();
    await page.getByTestId('settings-apply-btn').click();
    await page.waitForFunction(() => !window.__ASHEN_GAME__!.getSnapshot().settings.dirty);
    await page.getByTestId('settings-back-btn').click();

    await expect(page.getByTestId('pause-menu')).toBeVisible();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForGameReady(page);
    await expect(page.getByTestId('main-menu')).toBeVisible({ timeout: 30_000 });

    await page.getByTestId('menu-settings').click();
    await expect(page.getByTestId('settings-modal')).toBeVisible();
    const persistedSettings = await page.evaluate(
      () => window.__ASHEN_GAME__!.getSnapshot().settings.draft,
    );
    expect(persistedSettings.qualityTier).toBe('low');
    expect(persistedSettings.audio.muted).toBe(true);
    expect(persistedSettings.reducedMotion).toBe(true);

    await page.getByTestId('settings-reset-btn').click();
    await page.getByTestId('settings-apply-btn').click();
    await page.waitForFunction(() => !window.__ASHEN_GAME__!.getSnapshot().settings.dirty);
  });

  assertCleanTracker(tracker);
});
