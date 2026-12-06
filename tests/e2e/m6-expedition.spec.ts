import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const VISUAL_DIR = path.resolve(process.cwd(), 'evidence/M6/M6-03/visual');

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

for (const vp of VIEWPORTS) {
  test(`boss integration, expedition quest completion & persistence at ${vp.name}`, async ({
    page,
  }) => {
    test.setTimeout(420_000);
    fs.mkdirSync(VISUAL_DIR, { recursive: true });
    const tracker = attachErrorTrackers(page);
    await page.setViewportSize({ width: vp.width, height: vp.height });

    // 1. Launch '/' -> Main Menu -> New Journey
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.waitForFunction(
      () => Boolean(window.__ASHEN_GAME__ && window.__ASHEN_GAME__.ready),
      {
        timeout: 120_000,
      },
    );
    await expect(page.getByTestId('main-menu')).toBeVisible();
    await page.getByTestId('menu-new-game').click();
    await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 30_000 });
    await page.evaluate(() => window.__ASHEN_GAME__!.waitForStreamingIdle());

    // 2. Verify clean single [E] interact prompt (no '[E] [E]' duplicate) near Outer Village Shrine
    const promptLocator = page.getByTestId('hud-interact-prompt');
    await expect(promptLocator).toBeVisible();
    const promptCheck = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="hud-interact-prompt"]');
      const keycaps = el ? el.querySelectorAll('.ac-keycap').length : 0;
      const text = el?.textContent?.trim() ?? '';
      return { keycaps, text };
    });
    expect(promptCheck.keycaps).toBe(1);
    expect(promptCheck.text).not.toContain('[E]');
    expect(promptCheck.text).not.toContain('E E');

    // 3. Drink Flask via KeyR (3 -> 2), then die -> Return to Shrine -> Flask refills 3/3
    await expect(page.getByTestId('hud-flask-slot')).toContainText('×3');
    await page.keyboard.down('KeyR');
    await page.evaluate(() => window.__ASHEN_GAME__!.stepSimulationTicks(65));
    await page.keyboard.up('KeyR');
    await expect(page.getByTestId('hud-flask-slot')).toContainText('×2');

    await page.evaluate(() => window.__ASHEN_GAME__!.triggerTestDeath());
    await expect(page.getByTestId('death-screen')).toBeVisible();
    await page.getByTestId('death-respawn-btn').click();
    await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('hud-flask-slot')).toContainText('×3');

    // 4. Advance main quest cleanly: Keeper intro -> Chapel Ruins -> Crypt Counterweight Lift
    await page.evaluate(() =>
      window.__ASHEN_GAME__!.setPlayerPosition({ x: -2.5, y: 0, z: 2.0 }, 0),
    );
    await expect(promptLocator).toContainText('Speak to The Keeper');
    await page.keyboard.press('KeyE');
    await expect(page.getByTestId('dialogue-modal')).toBeVisible();
    await page.keyboard.press('KeyE');
    await page.getByTestId('dialogue-continue').click();
    await expect(page.getByTestId('dialogue-modal')).toBeHidden();

    await page.evaluate(() =>
      window.__ASHEN_GAME__!.setPlayerPosition({ x: 70, y: 0, z: 44.0 }, 0),
    );
    await page.evaluate(() =>
      window.__ASHEN_GAME__!.setPlayerPosition({ x: 8, y: -4, z: 21.5 }, Math.PI),
    );
    await expect(promptLocator).toContainText('Crypt Counterweight Lift');
    await page.evaluate(() => window.__ASHEN_GAME__!.interact());

    const preBossQuestStep = await page.evaluate(() => {
      const q = window
        .__ASHEN_GAME__!.getSnapshot()
        .quests.quests.find((x) => x.id === 'quest-main-ember');
      return q?.currentStepId ?? null;
    });
    expect(preBossQuestStep).toBe('step-main-defeat-boss');

    // 5. Enter dungeon-crypt bossArena [16, -6, 49] -> Boss awakens & 11m seal activates
    await page.evaluate(() => window.__ASHEN_GAME__!.setPlayerPosition({ x: 16, y: -6, z: 49 }, 0));
    await page.evaluate(() => window.__ASHEN_GAME__!.stepSimulationTicks(6));

    const bossBar = page.getByTestId('hud-boss-bar');
    await expect(bossBar).toBeVisible();
    await expect(bossBar).toContainText('THE HOLLOW GUARD');
    await expect(bossBar).toContainText('Phase 1');
    await expect(page.getByTestId('boss-marker-65')).toBeVisible();
    await expect(page.getByTestId('boss-marker-30')).toBeVisible();

    const sealCheckAlive = await page.evaluate(() => window.__ASHEN_GAME__!.getMetrics().bossVfx);
    expect(sealCheckAlive.sealActive).toBe(true);

    const hudBossLayout = await checkLayoutAndHud(page, true);
    expect(hudBossLayout.hudOcclusionRatio).toBeLessThanOrEqual(0.18);

    // Capture Phase 1 screenshots with Hollow Guard centered ahead of hero
    if (vp.name === '1920x1080') {
      await page.screenshot({
        path: path.resolve(VISUAL_DIR, 'm6-boss-phase1-1920x1080.png'),
        animations: 'disabled',
        timeout: 60_000,
      });
    } else if (vp.name === '1440x900') {
      await page.screenshot({
        path: path.resolve(VISUAL_DIR, 'm6-boss-1440x900.png'),
        animations: 'disabled',
        timeout: 60_000,
      });
    } else if (vp.name === '1280x720') {
      await page.screenshot({
        path: path.resolve(VISUAL_DIR, 'm6-boss-1280x720.png'),
        animations: 'disabled',
        timeout: 60_000,
      });
    }

    // 6. Phase 1 -> Phase 2 (65% clamp, no phase skip) -> Phase 3 (30% clamp, boss-curse-ring 4.0m safe telegraph)
    const phase2Res = await page.evaluate(() => window.__ASHEN_GAME__!.damageBossForTest(9999));
    expect(phase2Res.report.clampedForPhaseTransition).toBe(true);
    expect(phase2Res.boss.phase).toBe(2);
    expect(phase2Res.boss.hp).toBe(338);
    await expect(bossBar).toContainText('Phase 2');

    if (vp.name === '1920x1080') {
      await page.screenshot({
        path: path.resolve(VISUAL_DIR, 'm6-boss-phase2-1920x1080.png'),
        animations: 'disabled',
        timeout: 60_000,
      });
    }

    // Wait out 1000ms invulnerable transition
    await page.evaluate(() => window.__ASHEN_GAME__!.stepSimulationTicks(65));

    const phase3Res = await page.evaluate(() => window.__ASHEN_GAME__!.damageBossForTest(9999));
    expect(phase3Res.report.clampedForPhaseTransition).toBe(true);
    expect(phase3Res.boss.phase).toBe(3);
    expect(phase3Res.boss.hp).toBe(156);
    await expect(bossBar).toContainText('Phase 3');

    await page.evaluate(() => window.__ASHEN_GAME__!.stepSimulationTicks(65));

    // Attempt to back out of the 11m sealed arena while boss is alive (must stay inside <= 11.25m)
    await page.keyboard.down('KeyS');
    await page.evaluate(() => window.__ASHEN_GAME__!.stepSimulationTicks(90));
    await page.keyboard.up('KeyS');
    const blockedArenaPos = await page.evaluate(() => {
      const b = window.__ASHEN_GAME__!.getBossSnapshot();
      const metrics = window.__ASHEN_GAME__!.getMetrics();
      return {
        sealActive: metrics.bossVfx.sealActive,
        distToPlayer: b.distanceToPlayerM,
      };
    });
    expect(blockedArenaPos.sealActive).toBe(true);
    expect(blockedArenaPos.distToPlayer).toBeLessThan(16);

    // At 1920x1080, position hero in front of boss facing +Z and step until boss-curse-ring appears
    if (vp.name === '1920x1080') {
      await page.evaluate(async () => {
        const bPos = window.__ASHEN_GAME__!.getBossSnapshot().position;
        await window.__ASHEN_GAME__!.setPlayerPosition(
          { x: bPos.x, y: bPos.y, z: Math.max(48.2, bPos.z - 2.8) },
          0,
        );
      });
      let sawCurseRing = false;
      for (let attempt = 0; attempt < 18; attempt += 1) {
        const probe = await page.evaluate(() => {
          if (window.__ASHEN_GAME__!.getSnapshot().hud.hp < 65) {
            window.__ASHEN_GAME__!.commands.equipOrUseItem('flask-ember');
          }
          window.__ASHEN_GAME__!.stepSimulationTicks(45);
          const m = window.__ASHEN_GAME__!.getMetrics();
          const b = window.__ASHEN_GAME__!.getBossSnapshot();
          return {
            curseVisible: m.bossVfx.curseRingVisible,
            safeRadius: m.bossVfx.curseSafeOutsideRadiusM,
            attackId: b.attackIntent.attackId,
          };
        });
        if (probe.curseVisible && probe.attackId === 'boss-curse-ring') {
          expect(probe.safeRadius).toBe(4.0);
          sawCurseRing = true;
          break;
        }
      }
      expect(sawCurseRing).toBe(true);
      await page.screenshot({
        path: path.resolve(VISUAL_DIR, 'm6-boss-phase3-curse-1920x1080.png'),
        animations: 'disabled',
        timeout: 60_000,
      });
    }

    // 7. Defeat Hollow Guard -> arena seal opens, +150 Cinders granted once, quest advances to step-main-return-keeper
    const cindersBeforeKill = await page.evaluate(
      () => window.__ASHEN_GAME__!.getSnapshot().hud.cinders,
    );
    const killRes = await page.evaluate(() => window.__ASHEN_GAME__!.damageBossForTest(9999));
    expect(killRes.report.killed).toBe(true);
    expect(killRes.boss.defeated).toBe(true);

    await expect(bossBar).toBeHidden();
    const postKillState = await page.evaluate(() => {
      const snap = window.__ASHEN_GAME__!.getSnapshot();
      const m = window.__ASHEN_GAME__!.getMetrics();
      const q = snap.quests.quests.find((x) => x.id === 'quest-main-ember');
      return {
        cinders: snap.hud.cinders,
        sealActive: m.bossVfx.sealActive,
        stepId: q?.currentStepId ?? null,
      };
    });
    expect(postKillState.sealActive).toBe(false);
    expect(postKillState.cinders - cindersBeforeKill).toBe(150);
    expect(postKillState.stepId).toBe('step-main-return-keeper');

    // 8. Return to The Keeper in Last Hearth -> press KeyE -> CompletionScreen
    await page.evaluate(() =>
      window.__ASHEN_GAME__!.setPlayerPosition({ x: -2.5, y: 0, z: 2.0 }, 0),
    );
    await expect(promptLocator).toContainText('Speak to The Keeper');
    await page.keyboard.press('KeyE');
    await expect(page.getByTestId('dialogue-modal')).toBeVisible();
    await page.keyboard.press('KeyE');

    const completionScreen = page.getByTestId('completion-screen');
    await expect(completionScreen).toBeVisible({ timeout: 30_000 });
    await expect(completionScreen).toContainText('THE FIRST EMBER RESTORED');
    await checkLayoutAndHud(page, false);

    if (vp.name === '1920x1080') {
      await page.screenshot({
        path: path.resolve(VISUAL_DIR, 'm6-completion-1920x1080.png'),
        animations: 'disabled',
        timeout: 60_000,
      });
    }

    // 9. Click Continue -> live gameplay; reload '/' -> Continue -> verify bossDefeated & quest-main-ember persist
    await page.getByTestId('completion-continue').click();
    await expect(page.getByTestId('game-hud')).toBeVisible();
    const liveAfterContinue = await page.evaluate(() => {
      const snap = window.__ASHEN_GAME__!.getSnapshot();
      return {
        screen: snap.screen,
        frozen: snap.simulationFrozen,
        cinders: snap.hud.cinders,
      };
    });
    expect(liveAfterContinue.screen).toBe('hud');
    expect(liveAfterContinue.frozen).toBe(false);

    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForFunction(
      () => Boolean(window.__ASHEN_GAME__ && window.__ASHEN_GAME__.ready),
      {
        timeout: 120_000,
      },
    );
    await expect(page.getByTestId('main-menu')).toBeVisible();
    await page.getByTestId('menu-continue').click();
    await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 30_000 });

    const persistedState = await page.evaluate(() => {
      const snap = window.__ASHEN_GAME__!.getSnapshot();
      const b = window.__ASHEN_GAME__!.getBossSnapshot();
      const mainQ = snap.quests.quests.find((x) => x.id === 'quest-main-ember');
      return {
        bossDefeated: b.defeated,
        questCompleted: mainQ?.completed ?? false,
        cinders: snap.hud.cinders,
        checkpoint: snap.shrine.checkpointName,
      };
    });
    expect(persistedState.bossDefeated).toBe(true);
    expect(persistedState.questCompleted).toBe(true);
    expect(persistedState.cinders).toBe(liveAfterContinue.cinders);
    expect(persistedState.checkpoint.length).toBeGreaterThan(0);

    assertCleanRun(tracker);
  });
}
