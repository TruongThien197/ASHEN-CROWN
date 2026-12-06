import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const VISUAL_DIR = path.resolve(process.cwd(), 'evidence/M5/M5-04/visual');

const VIEWPORTS = [
  { name: '1920x1080', width: 1920, height: 1080 },
  { name: '1440x900', width: 1440, height: 900 },
  { name: '1280x720', width: 1280, height: 720 },
] as const;

interface NetworkTracker {
  consoleErrors: string[];
  pageErrors: string[];
  failedResponses: string[];
  failedRequests: string[];
}

function attachErrorTrackers(page: Page): NetworkTracker {
  const tracker: NetworkTracker = {
    consoleErrors: [],
    pageErrors: [],
    failedResponses: [],
    failedRequests: [],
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
    if (res.status() >= 400) {
      tracker.failedResponses.push(`${res.status()} ${res.url()}`);
    }
  });
  page.on('requestfailed', (req) => {
    tracker.failedRequests.push(`${req.url()} (${req.failure()?.errorText ?? 'unknown'})`);
  });

  return tracker;
}

function assertCleanRun(tracker: NetworkTracker): void {
  expect(tracker.consoleErrors).toEqual([]);
  expect(tracker.pageErrors).toEqual([]);
  expect(tracker.failedResponses).toEqual([]);
  expect(tracker.failedRequests).toEqual([]);
}

async function checkLayoutAndHud(page: Page, includeHudChecks: boolean) {
  const layout = await page.evaluate((checkHud) => {
    const doc = document.documentElement;
    const horizontalOverflow = doc.scrollWidth > window.innerWidth;
    const verticalOverflow = doc.scrollHeight > window.innerHeight;

    const clipped: string[] = [];
    for (const el of document.querySelectorAll('h1, h2, p, button, aside')) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (el.scrollWidth > el.clientWidth + 2) {
        clipped.push(
          `${el.tagName}:${el.getAttribute('data-testid') ?? el.textContent?.slice(0, 24) ?? ''}:hclip`,
        );
      }
      if (!el.closest('[style*="overflow-y: auto"], [style*="overflowY"]')) {
        if (
          rect.left < -1 ||
          rect.right > window.innerWidth + 1 ||
          rect.top < -1 ||
          rect.bottom > window.innerHeight + 1
        ) {
          clipped.push(`${el.tagName}:${el.getAttribute('data-testid') ?? ''}:oob`);
        }
      }
    }

    let hudOverlapCount = 0;
    let hudOcclusionRatio = 0;
    if (checkHud) {
      const hudBoxes = [...document.querySelectorAll('[data-hud-box]')]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0);
      const viewportArea = window.innerWidth * window.innerHeight;
      let hudArea = 0;
      for (let i = 0; i < hudBoxes.length; i += 1) {
        const a = hudBoxes[i]!;
        hudArea += a.width * a.height;
        for (let j = i + 1; j < hudBoxes.length; j += 1) {
          const b = hudBoxes[j]!;
          if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) {
            hudOverlapCount += 1;
          }
        }
      }
      hudOcclusionRatio = viewportArea > 0 ? hudArea / viewportArea : 1;
    }

    const dialogs = document.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"]');
    let controlOverlaps = 0;
    const activeContainer = dialogs.length > 0 ? dialogs[dialogs.length - 1]! : document.body;
    const btns = [...activeContainer.querySelectorAll<HTMLElement>('button')]
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0);
    for (let i = 0; i < btns.length; i += 1) {
      for (let j = i + 1; j < btns.length; j += 1) {
        const a = btns[i]!;
        const b = btns[j]!;
        if (
          a.left < b.right - 1 &&
          a.right > b.left + 1 &&
          a.top < b.bottom - 1 &&
          a.bottom > b.top + 1
        ) {
          controlOverlaps += 1;
        }
      }
    }

    return {
      horizontalOverflow,
      verticalOverflow,
      clipped,
      hudOverlapCount,
      hudOcclusionRatio,
      controlOverlaps,
    };
  }, includeHudChecks);

  expect(layout.horizontalOverflow).toBe(false);
  expect(layout.verticalOverflow).toBe(false);
  expect(layout.clipped).toEqual([]);
  expect(layout.controlOverlaps).toBe(0);
  if (includeHudChecks) {
    expect(layout.hudOverlapCount).toBe(0);
    expect(layout.hudOcclusionRatio).toBeLessThanOrEqual(0.18);
  }
  return layout;
}

async function assertSimulationFrozenOnScreen(page: Page, expectedTestId: string) {
  await expect(page.getByTestId(expectedTestId)).toBeVisible();
  const snapBefore = await page.evaluate(() => ({
    frozen: window.__ASHEN_GAME__!.getSnapshot().simulationFrozen,
    ticks: window.__ASHEN_GAME__!.getMetrics().tickCount,
  }));
  expect(snapBefore.frozen).toBe(true);

  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          setTimeout(resolve, 150);
        });
      }),
  );

  const ticksAfter = await page.evaluate(() => window.__ASHEN_GAME__!.getMetrics().tickCount);
  expect(ticksAfter).toBe(snapBefore.ticks);
}

for (const vp of VIEWPORTS) {
  test(`qa=m5 full RPG UI flow, pause freeze, keyboard nav, layout & IndexedDB persistence at ${vp.name}`, async ({
    page,
  }) => {
    test.setTimeout(360_000);
    fs.mkdirSync(VISUAL_DIR, { recursive: true });
    const tracker = attachErrorTrackers(page);
    await page.setViewportSize({ width: vp.width, height: vp.height });

    // 1. Boot -> Main Menu
    await page.goto('/?qa=m5&seed=1337', { waitUntil: 'networkidle' });
    await page.waitForFunction(
      () => Boolean(window.__ASHEN_GAME__ && window.__ASHEN_GAME__.ready),
      {
        timeout: 120_000,
      },
    );
    await expect(page.getByTestId('main-menu')).toBeVisible();
    await checkLayoutAndHud(page, false);

    if (vp.name === '1920x1080' || vp.name === '1280x720') {
      await page.screenshot({
        path: path.resolve(VISUAL_DIR, `m5-main-menu-${vp.name}.png`),
        animations: 'disabled',
        timeout: 60_000,
      });
    }

    // Keyboard navigation on Main Menu (Tab + Enter -> Settings -> Esc back to Main Menu)
    const newGameBtn = page.getByTestId('menu-new-game');
    await newGameBtn.focus();
    await expect(newGameBtn).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('menu-settings')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('settings-modal')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('settings-modal')).toBeHidden();
    await expect(page.getByTestId('main-menu')).toBeVisible();

    // Start New Journey via Enter
    await newGameBtn.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('game-hud')).toBeVisible();
    const hudLayout = await checkLayoutAndHud(page, true);
    console.log(
      `[M5-UI ${vp.name}] hudOcclusionRatio=${(hudLayout.hudOcclusionRatio * 100).toFixed(2)}% hudOverlaps=${hudLayout.hudOverlapCount} controlOverlaps=${hudLayout.controlOverlaps}`,
    );

    if (vp.name === '1920x1080' || vp.name === '1280x720') {
      await page.screenshot({
        path: path.resolve(VISUAL_DIR, `m5-hud-${vp.name}.png`),
        animations: 'disabled',
        timeout: 60_000,
      });
    } else if (vp.name === '1440x900') {
      await page.screenshot({
        path: path.resolve(VISUAL_DIR, 'm5-ui-1440x900.png'),
        animations: 'disabled',
        timeout: 60_000,
      });
      // Quick non-1080p smoke of pause & freeze + clean run
      await page.getByTestId('hud-open-pause').click();
      await assertSimulationFrozenOnScreen(page, 'pause-menu');
      await checkLayoutAndHud(page, false);
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('game-hud')).toBeVisible();
      assertCleanRun(tracker);
      return;
    }

    if (vp.name === '1280x720') {
      await page.getByTestId('hud-open-pause').click();
      await assertSimulationFrozenOnScreen(page, 'pause-menu');
      await checkLayoutAndHud(page, false);
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('game-hud')).toBeVisible();
      assertCleanRun(tracker);
      return;
    }

    // 2. At 1920x1080: Verify 0 simulation ticks while every non-HUD screen is open & single-step Esc
    await page.getByTestId('hud-open-pause').click();
    await assertSimulationFrozenOnScreen(page, 'pause-menu');
    await checkLayoutAndHud(page, false);

    // Pause -> Inventory -> Esc must back ONE level to Pause (not straight to HUD)
    await page.getByTestId('pause-inventory').click();
    await assertSimulationFrozenOnScreen(page, 'inventory-panel');
    await checkLayoutAndHud(page, false);
    await page.screenshot({
      path: path.resolve(VISUAL_DIR, 'm5-inventory-1920x1080.png'),
      animations: 'disabled',
      timeout: 60_000,
    });
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('pause-menu')).toBeVisible();

    // Pause -> Skills (read-only view when opened from pause, or check skills-panel) -> Esc -> Pause
    await page.getByTestId('pause-skills').click();
    await assertSimulationFrozenOnScreen(page, 'skills-panel');
    await checkLayoutAndHud(page, false);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('pause-menu')).toBeVisible();

    // Pause -> Quests -> Esc -> Pause
    await page.getByTestId('pause-quests').click();
    await assertSimulationFrozenOnScreen(page, 'quests-panel');
    await checkLayoutAndHud(page, false);
    await page.screenshot({
      path: path.resolve(VISUAL_DIR, 'm5-quests-1920x1080.png'),
      animations: 'disabled',
      timeout: 60_000,
    });
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('pause-menu')).toBeVisible();

    // Pause -> Map -> Esc -> Pause
    await page.getByTestId('pause-map').click();
    await assertSimulationFrozenOnScreen(page, 'map-panel');
    await checkLayoutAndHud(page, false);
    await page.screenshot({
      path: path.resolve(VISUAL_DIR, 'm5-map-1920x1080.png'),
      animations: 'disabled',
      timeout: 60_000,
    });
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('pause-menu')).toBeVisible();

    // Pause -> Settings -> Esc -> Pause -> Esc -> HUD
    await page.getByTestId('pause-settings').click();
    await assertSimulationFrozenOnScreen(page, 'settings-modal');
    await checkLayoutAndHud(page, false);
    await page.screenshot({
      path: path.resolve(VISUAL_DIR, 'm5-settings-1920x1080.png'),
      animations: 'disabled',
      timeout: 60_000,
    });
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('pause-menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('game-hud')).toBeVisible();

    // 3. Grant Cinders & exercise Smith dialogue -> smith-modal (+1 upgrade, 60 Cinders)
    await page.evaluate(() => {
      window.__ASHEN_GAME__!.grantTestCinders(500);
    });
    await page.evaluate(async () => {
      await window.__ASHEN_GAME__!.setPlayerPosition({ x: 4.0, y: 0, z: -1.5 }, 0);
      await window.__ASHEN_GAME__!.interact();
    });
    await expect(page.getByTestId('dialogue-modal')).toBeVisible();
    await expect(page.getByTestId('dialogue-open-smith')).toBeVisible();
    await page.getByTestId('dialogue-open-smith').click();
    await expect(page.getByTestId('smith-modal')).toBeVisible();
    await page.getByTestId('smith-upgrade-btn').click();
    const smithUpgradeAfter = await page.evaluate(
      () => window.__ASHEN_GAME__!.getSnapshot().smith.upgradeLevel,
    );
    expect(smithUpgradeAfter).toBe(1);
    await page.keyboard.press('Escape'); // Back to dialogue-modal
    await expect(page.getByTestId('dialogue-modal')).toBeVisible();
    await page.keyboard.press('Escape'); // Back to HUD
    await expect(page.getByTestId('game-hud')).toBeVisible();

    // 4. Interact with shrine-hearth -> shrine-modal -> level up Str (Lv.2) -> unlock skill-v1 -> Rest & Save
    await page.evaluate(async () => {
      await window.__ASHEN_GAME__!.setPlayerPosition({ x: 0, y: 0, z: 0 }, 0);
      await window.__ASHEN_GAME__!.interact();
    });
    await expect(page.getByTestId('shrine-modal')).toBeVisible();
    await page.screenshot({
      path: path.resolve(VISUAL_DIR, 'm5-shrine-1920x1080.png'),
      animations: 'disabled',
      timeout: 60_000,
    });

    await page.getByTestId('shrine-level-skills').click();
    await expect(page.getByTestId('skills-panel')).toBeVisible();
    await page.getByTestId('level-up-str').click();
    await page.getByTestId('skill-node-skill-v1').click();
    await page.getByTestId('skill-unlock-btn').click();
    await page.screenshot({
      path: path.resolve(VISUAL_DIR, 'm5-skills-1920x1080.png'),
      animations: 'disabled',
      timeout: 60_000,
    });

    const skillsCheck = await page.evaluate(() => {
      const cs = window.__ASHEN_GAME__!.getSnapshot().characterAndSkills;
      return {
        level: cs.level,
        str: cs.stats.str,
        v1Status: cs.nodes.find((n) => n.id === 'skill-v1')?.status,
      };
    });
    expect(skillsCheck.level).toBe(2);
    expect(skillsCheck.str).toBe(1);
    expect(skillsCheck.v1Status).toBe('unlocked');

    await page.keyboard.press('Escape'); // Back to shrine-modal
    await expect(page.getByTestId('shrine-modal')).toBeVisible();

    await page.getByTestId('shrine-rest-btn').click();
    await page.waitForFunction(() => !window.__ASHEN_GAME__!.getSnapshot().shrine.savePending);
    await page.keyboard.press('Escape'); // Back to HUD
    await expect(page.getByTestId('game-hud')).toBeVisible();

    // 5. Death Screen -> Return to Shrine
    await page.evaluate(async () => {
      await window.__ASHEN_GAME__!.triggerTestDeath();
    });
    await expect(page.getByTestId('death-screen')).toBeVisible();
    await page.getByTestId('death-respawn-btn').click();
    await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 30_000 });

    // 6. Reload page -> Continue from IndexedDB -> verify level, weapon upgrade, skill & checkpoint persisted
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForFunction(
      () => Boolean(window.__ASHEN_GAME__ && window.__ASHEN_GAME__.ready),
      {
        timeout: 120_000,
      },
    );
    await expect(page.getByTestId('main-menu')).toBeVisible();
    await expect(page.getByTestId('menu-continue')).toHaveAttribute('aria-disabled', 'false');
    await page.getByTestId('menu-continue').click();
    await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 30_000 });

    const persisted = await page.evaluate(() => {
      const snap = window.__ASHEN_GAME__!.getSnapshot();
      return {
        level: snap.characterAndSkills.level,
        str: snap.characterAndSkills.stats.str,
        upgradeLevel: snap.smith.upgradeLevel,
        v1Status: snap.characterAndSkills.nodes.find((n) => n.id === 'skill-v1')?.status,
        checkpointName: snap.shrine.checkpointName,
      };
    });
    expect(persisted.level).toBe(2);
    expect(persisted.str).toBe(1);
    expect(persisted.upgradeLevel).toBe(1);
    expect(persisted.v1Status).toBe('unlocked');
    expect(persisted.checkpointName).toBe('Last Hearth Brazier');

    assertCleanRun(tracker);
  });
}
