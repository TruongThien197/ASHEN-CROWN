import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';

const VISUAL_DIR = path.resolve(process.cwd(), 'evidence/M7/M7-02/visual');

const VIEWPORTS = [
  { name: '1920x1080', width: 1920, height: 1080 },
  { name: '1280x720', width: 1280, height: 720 },
] as const;

interface ErrorTracker {
  consoleErrors: string[];
  pageErrors: string[];
  failedResponses: string[];
  failedRequests: string[];
}

function attachErrorTrackers(page: Page): ErrorTracker {
  const tracker: ErrorTracker = {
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

async function auditScreenLayout(
  page: Page,
  screenName: string,
  containerTestId: string,
  opts: {
    readonly enforce44pxButtons: boolean;
    readonly checkHudOcclusion?: boolean;
  },
): Promise<void> {
  const audit = await page.evaluate(
    ({ testId, checkButtons, checkHud }) => {
      const doc = document.documentElement;
      const horizontalOverflow = doc.scrollWidth > window.innerWidth;
      const verticalOverflow = doc.scrollHeight > window.innerHeight;
      const container = document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
      if (!container) {
        return {
          found: false,
          horizontalOverflow,
          verticalOverflow,
          clipped: [`missing:${testId}`],
          overlaps: 0,
          smallButtons: [] as string[],
          hudOverlapCount: 0,
          hudOcclusionRatio: 0,
        };
      }

      const clipped: string[] = [];
      for (const el of container.querySelectorAll<HTMLElement>(
        'h1, h2, h3, p, button, aside, summary',
      )) {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        if (el.scrollWidth > el.clientWidth + 2) {
          clipped.push(
            `${el.tagName}:${el.getAttribute('data-testid') ?? el.textContent?.slice(0, 24) ?? ''}:hclip(${el.scrollWidth}>${el.clientWidth})`,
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

      const visibleButtons = [...container.querySelectorAll<HTMLElement>('button')]
        .map((btn) => ({ btn, rect: btn.getBoundingClientRect() }))
        .filter(({ rect }) => rect.width > 0 && rect.height > 0);

      let overlaps = 0;
      for (let i = 0; i < visibleButtons.length; i += 1) {
        for (let j = i + 1; j < visibleButtons.length; j += 1) {
          const a = visibleButtons[i]!.rect;
          const b = visibleButtons[j]!.rect;
          if (
            a.left < b.right - 1 &&
            a.right > b.left + 1 &&
            a.top < b.bottom - 1 &&
            a.bottom > b.top + 1
          ) {
            overlaps += 1;
          }
        }
      }

      const smallButtons: string[] = [];
      if (checkButtons) {
        for (const { btn, rect } of visibleButtons) {
          if (rect.height < 43.5) {
            smallButtons.push(
              `${btn.getAttribute('data-testid') ?? btn.textContent?.trim() ?? 'btn'}:${rect.height.toFixed(1)}px`,
            );
          }
        }
      }

      let hudOverlapCount = 0;
      let hudOcclusionRatio = 0;
      if (checkHud) {
        const hudBoxes = [...container.querySelectorAll<HTMLElement>('[data-hud-box]')]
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

      return {
        found: true,
        horizontalOverflow,
        verticalOverflow,
        clipped,
        overlaps,
        smallButtons,
        hudOverlapCount,
        hudOcclusionRatio,
      };
    },
    {
      testId: containerTestId,
      checkButtons: opts.enforce44pxButtons,
      checkHud: opts.checkHudOcclusion ?? false,
    },
  );

  expect(audit.found, `${screenName} container found`).toBe(true);
  expect(audit.horizontalOverflow, `${screenName} horizontalOverflow`).toBe(false);
  expect(audit.verticalOverflow, `${screenName} verticalOverflow`).toBe(false);
  expect(audit.clipped, `${screenName} clipped elements`).toEqual([]);
  expect(audit.overlaps, `${screenName} button overlaps`).toBe(0);
  expect(audit.smallButtons, `${screenName} buttons >= 44px`).toEqual([]);
  if (opts.checkHudOcclusion) {
    expect(audit.hudOverlapCount, `${screenName} hudOverlapCount`).toBe(0);
    expect(audit.hudOcclusionRatio, `${screenName} hudOcclusionRatio`).toBeLessThanOrEqual(0.18);
  }
}

async function auditFocusOutline(page: Page, locator: Locator, label: string): Promise<void> {
  await locator.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  const focusCheck = await page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    if (!active) return { hasActive: false, outlineWidth: 0, clipped: true };
    const rect = active.getBoundingClientRect();
    const style = getComputedStyle(active);
    const outlineWidth = Number.parseFloat(style.outlineWidth || '0');
    const clipped =
      rect.left < 2 ||
      rect.top < 2 ||
      rect.right > window.innerWidth - 2 ||
      rect.bottom > window.innerHeight - 2;
    return { hasActive: true, outlineWidth, clipped };
  });
  expect(focusCheck.hasActive, `${label} activeElement`).toBe(true);
  expect(focusCheck.outlineWidth, `${label} focus-visible outlineWidth`).toBeGreaterThanOrEqual(
    1.5,
  );
  expect(focusCheck.clipped, `${label} focus outline unclipped`).toBe(false);
}

for (const vp of VIEWPORTS) {
  test(`M7-02 all 15 UI screens baseline, >=44px controls, focus outlines & reduced motion at ${vp.name}`, async ({
    page,
  }) => {
    test.setTimeout(360_000);
    fs.mkdirSync(VISUAL_DIR, { recursive: true });
    const tracker = attachErrorTrackers(page);
    await page.setViewportSize({ width: vp.width, height: vp.height });

    // Boot '/'
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.waitForFunction(
      () => Boolean(window.__ASHEN_GAME__ && window.__ASHEN_GAME__.ready),
      { timeout: 120_000 },
    );

    const capture = async (screenSlug: string): Promise<void> => {
      await page.screenshot({
        path: path.resolve(VISUAL_DIR, `m7-ui-${screenSlug}-${vp.name}.png`),
        animations: 'disabled',
        timeout: 60_000,
      });
    };

    // 1. Boot Screen
    await page.evaluate(() => window.__ASHEN_GAME__!.openScreen('boot'));
    await expect(page.getByTestId('boot-screen')).toBeVisible();
    await auditScreenLayout(page, 'boot', 'boot-screen', { enforce44pxButtons: true });
    await capture('boot');

    // 2. Main Menu
    await page.evaluate(() => window.__ASHEN_GAME__!.openScreen('main-menu'));
    await expect(page.getByTestId('main-menu')).toBeVisible();
    await auditScreenLayout(page, 'main-menu', 'main-menu', { enforce44pxButtons: true });
    await auditFocusOutline(page, page.getByTestId('menu-new-game'), `main-menu@${vp.name}`);
    await capture('main-menu');

    // 3. Error Modal (no save yet -> continueJourney sets errorModal cleanly)
    await page.evaluate(() => window.__ASHEN_GAME__!.commands.continueJourney());
    await expect(page.getByTestId('error-modal')).toBeVisible();
    await auditScreenLayout(page, 'error', 'error-modal', { enforce44pxButtons: true });
    await auditFocusOutline(page, page.getByTestId('error-dismiss-btn'), `error@${vp.name}`);
    await capture('error');
    await page.getByTestId('error-dismiss-btn').click();
    await expect(page.getByTestId('error-modal')).toBeHidden();

    // 4. HUD
    await page.getByTestId('menu-new-game').click();
    await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 30_000 });
    await page.evaluate(() => window.__ASHEN_GAME__!.waitForStreamingIdle());
    await auditScreenLayout(page, 'hud', 'game-hud', {
      enforce44pxButtons: true,
      checkHudOcclusion: true,
    });
    await capture('hud');

    // 5. Pause Menu
    await page.evaluate(() => window.__ASHEN_GAME__!.openScreen('pause'));
    await expect(page.getByTestId('pause-menu')).toBeVisible();
    await auditScreenLayout(page, 'pause', 'pause-menu', { enforce44pxButtons: true });
    await auditFocusOutline(page, page.getByTestId('pause-resume'), `pause@${vp.name}`);
    await capture('pause');

    // 6. Inventory Panel
    await page.getByTestId('pause-inventory').click();
    await expect(page.getByTestId('inventory-panel')).toBeVisible();
    await auditScreenLayout(page, 'inventory', 'inventory-panel', { enforce44pxButtons: true });
    await auditFocusOutline(page, page.getByTestId('inventory-back'), `inventory@${vp.name}`);
    await capture('inventory');
    await page.getByTestId('inventory-back').click();

    // 7. Character & Skills Panel
    await page.getByTestId('pause-skills').click();
    await expect(page.getByTestId('skills-panel')).toBeVisible();
    await auditScreenLayout(page, 'skills', 'skills-panel', { enforce44pxButtons: true });
    await auditFocusOutline(page, page.getByTestId('skills-back'), `skills@${vp.name}`);
    await capture('skills');
    await page.getByTestId('skills-back').click();

    // 8. Quest Log Panel
    await page.getByTestId('pause-quests').click();
    await expect(page.getByTestId('quests-panel')).toBeVisible();
    await auditScreenLayout(page, 'quests', 'quests-panel', { enforce44pxButtons: true });
    await auditFocusOutline(page, page.getByTestId('quests-back'), `quests@${vp.name}`);
    await capture('quests');
    await page.getByTestId('quests-back').click();

    // 9. Region Map Panel
    await page.getByTestId('pause-map').click();
    await expect(page.getByTestId('map-panel')).toBeVisible();
    await auditScreenLayout(page, 'map', 'map-panel', { enforce44pxButtons: true });
    await auditFocusOutline(page, page.getByTestId('map-back'), `map@${vp.name}`);
    await capture('map');
    await page.getByTestId('map-back').click();

    // 10. Settings Modal + Reduced Motion <= 80ms opacity-only check
    await page.getByTestId('pause-settings').click();
    await expect(page.getByTestId('settings-modal')).toBeVisible();
    await auditScreenLayout(page, 'settings', 'settings-modal', { enforce44pxButtons: true });
    await capture('settings');

    await page.getByTestId('settings-tab-accessibility').click();
    await page.getByTestId('toggle-reduced-motion').click();
    await page.getByTestId('settings-apply-btn').click();
    await expect(page.getByTestId('game-app-root')).toHaveClass(/ac-reduced-motion/);
    const rmStyle = await page.evaluate(() => {
      const btn = document.querySelector<HTMLElement>('.ac-btn');
      const style = btn ? getComputedStyle(btn) : null;
      return {
        transitionProperty: style?.transitionProperty ?? '',
        transitionDurationMs: style ? Number.parseFloat(style.transitionDuration) * 1000 : 999,
      };
    });
    expect(rmStyle.transitionProperty).toBe('opacity');
    expect(rmStyle.transitionDurationMs).toBeLessThanOrEqual(80.5);
    // Restore reduced motion off for clean baseline state
    await page.getByTestId('toggle-reduced-motion').click();
    await page.getByTestId('settings-apply-btn').click();
    await page.getByTestId('settings-back-btn').click();
    await page.getByTestId('pause-resume').click();
    await expect(page.getByTestId('game-hud')).toBeVisible();

    // 11. Dialogue Modal (The Keeper)
    await page.evaluate(() =>
      window.__ASHEN_GAME__!.setPlayerPosition({ x: -2.5, y: 0, z: 2.0 }, 0),
    );
    await page.evaluate(() => window.__ASHEN_GAME__!.interact());
    await expect(page.getByTestId('dialogue-modal')).toBeVisible();
    await auditScreenLayout(page, 'dialogue', 'dialogue-modal', { enforce44pxButtons: true });
    await auditFocusOutline(page, page.getByTestId('dialogue-continue'), `dialogue@${vp.name}`);
    await capture('dialogue');
    await page.getByTestId('dialogue-leave').click();
    await expect(page.getByTestId('game-hud')).toBeVisible();

    // 12. Smith Modal
    await page.evaluate(() => window.__ASHEN_GAME__!.openScreen('smith'));
    await expect(page.getByTestId('smith-modal')).toBeVisible();
    await auditScreenLayout(page, 'smith', 'smith-modal', { enforce44pxButtons: true });
    await auditFocusOutline(page, page.getByTestId('smith-back'), `smith@${vp.name}`);
    await capture('smith');
    await page.getByTestId('smith-back').click();

    // 13. Shrine Modal
    await page.evaluate(() => window.__ASHEN_GAME__!.openScreen('shrine'));
    await expect(page.getByTestId('shrine-modal')).toBeVisible();
    await auditScreenLayout(page, 'shrine', 'shrine-modal', { enforce44pxButtons: true });
    await auditFocusOutline(page, page.getByTestId('shrine-back'), `shrine@${vp.name}`);
    await capture('shrine');
    await page.getByTestId('shrine-back').click();

    // 14. Death Screen
    await page.evaluate(() => window.__ASHEN_GAME__!.triggerTestDeath());
    await expect(page.getByTestId('death-screen')).toBeVisible();
    await auditScreenLayout(page, 'death', 'death-screen', { enforce44pxButtons: true });
    await auditFocusOutline(page, page.getByTestId('death-respawn-btn'), `death@${vp.name}`);
    await capture('death');
    await page.getByTestId('death-respawn-btn').click();
    await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 30_000 });

    // 15. Completion Screen
    await page.evaluate(() => window.__ASHEN_GAME__!.openScreen('completion'));
    await expect(page.getByTestId('completion-screen')).toBeVisible();
    await auditScreenLayout(page, 'completion', 'completion-screen', { enforce44pxButtons: true });
    await auditFocusOutline(page, page.getByTestId('completion-continue'), `completion@${vp.name}`);
    await capture('completion');
    await page.getByTestId('completion-continue').click();
    await expect(page.getByTestId('game-hud')).toBeVisible();

    expect(tracker.consoleErrors).toEqual([]);
    expect(tracker.pageErrors).toEqual([]);
    expect(tracker.failedResponses).toEqual([]);
    expect(tracker.failedRequests).toEqual([]);
  });
}
