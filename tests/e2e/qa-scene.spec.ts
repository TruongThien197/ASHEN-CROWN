import { expect, test, type Page } from '@playwright/test';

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

async function checkUiLayoutAndOcclusion(page: Page, includeHudOcclusion: boolean) {
  const layout = await page.evaluate((checkHud) => {
    const doc = document.documentElement;
    const horizontalOverflow = doc.scrollWidth > window.innerWidth;
    const verticalOverflow = doc.scrollHeight > window.innerHeight;
    const clipped: string[] = [];

    for (const el of document.querySelectorAll('h1, h2, p, button, aside')) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (
        rect.left < -1 ||
        rect.right > window.innerWidth + 1 ||
        rect.top < -1 ||
        rect.bottom > window.innerHeight + 1
      ) {
        clipped.push(`${el.tagName}:out-of-viewport`);
      }
      if (el.scrollWidth > el.clientWidth + 2) {
        clipped.push(`${el.tagName}:horizontal-clip`);
      }
    }

    let hudOcclusionRatio = 0;
    if (checkHud) {
      const viewportArea = window.innerWidth * window.innerHeight;
      let hudArea = 0;
      for (const box of document.querySelectorAll('[data-hud-box]')) {
        const rect = box.getBoundingClientRect();
        hudArea += rect.width * rect.height;
      }
      hudOcclusionRatio = viewportArea > 0 ? hudArea / viewportArea : 1;
    }

    return { horizontalOverflow, verticalOverflow, clipped, hudOcclusionRatio };
  }, includeHudOcclusion);

  expect(layout.horizontalOverflow).toBe(false);
  expect(layout.verticalOverflow).toBe(false);
  expect(layout.clipped).toEqual([]);
  if (includeHudOcclusion) {
    expect(layout.hudOcclusionRatio).toBeLessThanOrEqual(0.18);
  }
}

for (const vp of VIEWPORTS) {
  test(`qa=scene instrumentation and physics contract at ${vp.name}`, async ({ page }) => {
    const tracker = attachErrorTrackers(page);
    await page.setViewportSize({ width: vp.width, height: vp.height });

    await page.goto('/?qa=scene&seed=1337&tier=high', { waitUntil: 'networkidle' });
    await page.waitForFunction(
      () =>
        Boolean(
          window.__ASHEN_QA__ && window.__ASHEN_QA__.ready && window.__ASHEN_QA__.tickCount >= 10,
        ),
      { timeout: 30_000 },
    );

    const snap = await page.evaluate(() => window.__ASHEN_QA__!.getInstrumentationSnapshot());
    expect(snap.ready).toBe(true);
    expect(snap.seed).toBe(1337);
    expect(snap.physicsEnabledInScene).toBe(false);
    expect(snap.metrics.drawCalls).toBeLessThanOrEqual(180);
    expect(snap.metrics.visibleTriangles).toBeLessThanOrEqual(650_000);
    expect(snap.metrics.activeParticles).toBeLessThanOrEqual(1500);

    assertCleanRun(tracker);
  });

  test(`qa=turntable hero rig & weight budgets at ${vp.name}`, async ({ page }) => {
    const tracker = attachErrorTrackers(page);
    await page.setViewportSize({ width: vp.width, height: vp.height });

    await page.goto('/?qa=turntable&view=45&pose=idle', { waitUntil: 'networkidle' });
    await page.waitForFunction(
      () => Boolean(window.__ASHEN_TURNTABLE__ && window.__ASHEN_TURNTABLE__.ready),
      { timeout: 30_000 },
    );

    const info = await page.evaluate(() => {
      const tt = window.__ASHEN_TURNTABLE__!;
      const initial = {
        jointCount: tt.jointCount,
        maxWeightError: tt.maxWeightError,
        triangleCount: tt.triangleCount,
        view: tt.view,
      };
      tt.setView('side');
      tt.setPose('walk', 0.25);
      tt.setWireframe(true);
      tt.setWireframe(false);
      const updated = window.__ASHEN_TURNTABLE__!;
      return { initial, updatedView: updated.view, updatedPose: updated.pose };
    });

    expect(info.initial.jointCount).toBeLessThanOrEqual(32);
    expect(info.initial.maxWeightError).toBeLessThanOrEqual(1e-4);
    expect(info.initial.triangleCount).toBeGreaterThan(0);
    expect(info.initial.triangleCount).toBeLessThanOrEqual(43_000);
    expect(info.updatedView).toBe('side');
    expect(info.updatedPose).toBe('walk');

    assertCleanRun(tracker);
  });

  test(`qa=lane ruined environment lighting & budgets at ${vp.name}`, async ({ page }) => {
    const tracker = attachErrorTrackers(page);
    await page.setViewportSize({ width: vp.width, height: vp.height });

    await page.goto('/?qa=lane&seed=1337&tier=high', { waitUntil: 'networkidle' });
    await page.waitForFunction(
      () =>
        Boolean(
          window.__ASHEN_LANE__ &&
          window.__ASHEN_LANE__.ready &&
          window.__ASHEN_LANE__.tickCount >= 5,
        ),
      { timeout: 30_000 },
    );

    const laneSnap = await page.evaluate(() => {
      const ln = window.__ASHEN_LANE__!;
      const snap = ln.getInstrumentationSnapshot();
      ln.setGrayscale(true);
      const afterGray = ln.getInstrumentationSnapshot().grayscale;
      ln.setGrayscale(false);
      return { snap, afterGray };
    });

    expect(laneSnap.snap.drawCalls).toBeLessThanOrEqual(180);
    expect(laneSnap.snap.visibleTriangles).toBeLessThanOrEqual(650_000);
    expect(laneSnap.snap.activeParticles).toBeLessThanOrEqual(1500);
    expect(laneSnap.afterGray).toBe(true);

    assertCleanRun(tracker);
  });

  test(`qa=ui menu, HUD occlusion, and keyboard focus navigation at ${vp.name}`, async ({
    page,
  }) => {
    const tracker = attachErrorTrackers(page);
    await page.setViewportSize({ width: vp.width, height: vp.height });

    // 1. Menu view & keyboard Tab/Enter/Esc navigation
    await page.goto('/?qa=ui&view=menu', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('sample-main-menu')).toBeVisible();
    await checkUiLayoutAndOcclusion(page, false);

    // Tab until Settings button is focused, press Enter to open modal, press Esc to close
    const settingsBtn = page.getByTestId('menu-settings');
    await settingsBtn.focus();
    await expect(settingsBtn).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('sample-settings-modal')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('sample-settings-modal')).toBeHidden();
    await expect(settingsBtn).toBeFocused();

    // Activate New journey via keyboard to enter HUD preview, then Esc back to menu
    const newJourneyBtn = page.getByTestId('menu-new-journey');
    await newJourneyBtn.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('sample-hud-overlay')).toBeVisible();
    await checkUiLayoutAndOcclusion(page, true);

    await page.keyboard.press('Escape');
    await expect(page.getByTestId('sample-main-menu')).toBeVisible();

    // 2. Direct HUD view check
    await page.goto('/?qa=ui&view=hud', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('sample-hud-overlay')).toBeVisible();
    await checkUiLayoutAndOcclusion(page, true);

    assertCleanRun(tracker);
  });

  test(`qa=feasibility integrated hero + lane + VFX + HUD at ${vp.name}`, async ({ page }) => {
    test.setTimeout(90_000);
    const tracker = attachErrorTrackers(page);
    await page.setViewportSize({ width: vp.width, height: vp.height });

    await page.goto('/?qa=feasibility&seed=1337&tier=high&pose=idle', { waitUntil: 'networkidle' });
    await page.waitForFunction(
      () =>
        Boolean(
          window.__ASHEN_QA__ && window.__ASHEN_QA__.ready && window.__ASHEN_QA__.tickCount >= 2,
        ),
      { timeout: 60_000 },
    );
    await expect(page.getByTestId('feasibility-hud-root')).toBeVisible();
    await checkUiLayoutAndOcclusion(page, true);

    const idleSnap = (await page.evaluate(() =>
      window.__ASHEN_QA__!.getInstrumentationSnapshot(),
    )) as unknown as {
      physicsEnabledInScene: boolean;
      heroScreenHeightRatio: number;
      metrics: { drawCalls: number; visibleTriangles: number; activeParticles: number };
    };

    expect(idleSnap.physicsEnabledInScene).toBe(false);
    expect(idleSnap.heroScreenHeightRatio).toBeGreaterThanOrEqual(0.25);
    expect(idleSnap.heroScreenHeightRatio).toBeLessThanOrEqual(0.55);
    expect(idleSnap.metrics.drawCalls).toBeLessThanOrEqual(180);
    expect(idleSnap.metrics.visibleTriangles).toBeLessThanOrEqual(650_000);
    expect(idleSnap.metrics.activeParticles).toBeLessThanOrEqual(1500);

    // Switch to walk and verify foot slide <= 0.12m over real frames
    await page.evaluate(() => window.__ASHEN_QA__!.setPose?.('walk'));
    await page.waitForFunction(
      () => Boolean(window.__ASHEN_QA__ && window.__ASHEN_QA__.tickCount >= 40),
      { timeout: 60_000 },
    );

    const walkSnap = (await page.evaluate(() =>
      window.__ASHEN_QA__!.getInstrumentationSnapshot(),
    )) as unknown as {
      maxFootSlideM: number;
    };
    expect(walkSnap.maxFootSlideM).toBeLessThanOrEqual(0.12);

    assertCleanRun(tracker);
  });
}
