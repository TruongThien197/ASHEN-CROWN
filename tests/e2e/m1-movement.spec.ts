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

for (const vp of VIEWPORTS) {
  test(`qa=m1 movement, lock-on, camera wall sweeps, and blur pause/resume at ${vp.name}`, async ({
    page,
  }) => {
    test.setTimeout(300_000);
    const tracker = attachErrorTrackers(page);
    await page.setViewportSize({ width: vp.width, height: vp.height });

    await page.goto('/?qa=m1&seed=1337&tier=high', { waitUntil: 'networkidle' });
    await page.waitForFunction(
      () =>
        Boolean(
          window.__ASHEN_M1__ && window.__ASHEN_M1__.ready && window.__ASHEN_M1__.tickCount >= 2,
        ),
      { timeout: 90_000 },
    );

    await expect(page.getByTestId('m1-hud-root')).toBeVisible();
    await expect(page.getByTestId('m1-hud-status')).toBeVisible();

    const startSnap = await page.evaluate(() => window.__ASHEN_M1__!.getSnapshot());
    expect(startSnap.physicsEnabledInScene).toBe(false);
    expect(startSnap.cameraFovDeg).toBeGreaterThanOrEqual(55);
    expect(startSnap.cameraFovDeg).toBeLessThanOrEqual(60);

    // 1. Keyboard W (run) + Shift+W (sprint)
    await page.keyboard.down('KeyW');
    await page.waitForFunction(
      () =>
        Boolean(
          window.__ASHEN_M1__ &&
          window.__ASHEN_M1__.gait === 'run' &&
          window.__ASHEN_M1__.speedMps >= 3.5,
        ),
      { timeout: 30_000 },
    );
    const runSnap = await page.evaluate(() => window.__ASHEN_M1__!.getSnapshot());
    expect(runSnap.gait).toBe('run');
    expect(runSnap.heroPosition.z).toBeGreaterThan(startSnap.heroPosition.z + 0.4);

    await page.keyboard.down('ShiftLeft');
    await page.waitForFunction(
      () =>
        Boolean(
          window.__ASHEN_M1__ &&
          window.__ASHEN_M1__.gait === 'sprint' &&
          window.__ASHEN_M1__.speedMps >= 5.0,
        ),
      { timeout: 30_000 },
    );
    const sprintSnap = await page.evaluate(() => window.__ASHEN_M1__!.getSnapshot());
    expect(sprintSnap.gait).toBe('sprint');
    expect(sprintSnap.heroPosition.z).toBeGreaterThan(runSnap.heroPosition.z + 0.5);
    expect(sprintSnap.maxFootSlideM).toBeLessThanOrEqual(0.12);

    await page.keyboard.up('ShiftLeft');
    await page.keyboard.up('KeyW');
    await page.waitForFunction(
      () => Boolean(window.__ASHEN_M1__ && window.__ASHEN_M1__.gait === 'idle'),
      { timeout: 30_000 },
    );

    // 2. Lock-on (Tab) + cycle target (BracketRight) + unlock (Tab)
    await page.keyboard.press('Tab');
    await page.waitForFunction(
      () => Boolean(window.__ASHEN_M1__ && window.__ASHEN_M1__.lockedTargetId !== null),
      { timeout: 30_000 },
    );
    const firstLockId = await page.evaluate(() => window.__ASHEN_M1__!.lockedTargetId);
    expect(firstLockId).toBeTruthy();

    await page.keyboard.press('BracketRight');
    await page.waitForFunction(
      (prevId) =>
        Boolean(
          window.__ASHEN_M1__ &&
          window.__ASHEN_M1__.lockedTargetId !== null &&
          window.__ASHEN_M1__.lockedTargetId !== prevId,
        ),
      firstLockId,
      { timeout: 30_000 },
    );
    const secondLockId = await page.evaluate(() => window.__ASHEN_M1__!.lockedTargetId);
    expect(secondLockId).not.toBe(firstLockId);

    await page.keyboard.press('Tab');
    await page.waitForFunction(
      () => Boolean(window.__ASHEN_M1__ && window.__ASHEN_M1__.lockedTargetId === null),
      { timeout: 30_000 },
    );

    // 3. 20 camera obstacle yaw sweeps near lane walls
    const sweepResults = await page.evaluate(() => {
      const m1 = window.__ASHEN_M1__!;
      const results: Array<{ yaw: number; dist: number; occluded: boolean }> = [];
      for (let i = 0; i < 20; i += 1) {
        const yaw = (i / 20) * Math.PI * 2;
        const snap = m1.setCameraAngles(yaw, 10);
        results.push({
          yaw,
          dist: snap.cameraDistanceM,
          occluded: snap.cameraOccluded,
        });
      }
      // Restore forward view
      m1.setCameraAngles(0, 12);
      return results;
    });

    expect(sweepResults).toHaveLength(20);
    for (const r of sweepResults) {
      expect(r.dist).toBeGreaterThanOrEqual(0.45);
      expect(r.dist).toBeLessThanOrEqual(4.2);
    }
    expect(sweepResults.some((r) => r.occluded)).toBe(true);

    // 4. Focus loss pauses simulation and resume button restores cleanly with zero stuck keys
    await page.keyboard.down('KeyW');
    await page.evaluate(() => {
      window.dispatchEvent(new Event('blur'));
    });

    await expect(page.getByTestId('m1-pause-overlay')).toBeVisible();
    await expect(page.getByTestId('m1-resume-button')).toBeVisible();
    const pausedSnap = await page.evaluate(() => window.__ASHEN_M1__!.getSnapshot());
    expect(pausedSnap.requiresExplicitResume).toBe(true);

    await page.keyboard.up('KeyW');
    await page.getByTestId('m1-resume-button').click({ noWaitAfter: true, timeout: 60_000 });
    await expect(page.getByTestId('m1-pause-overlay')).toBeHidden({ timeout: 60_000 });

    const resumedSnap = await page.evaluate(() => window.__ASHEN_M1__!.getSnapshot());
    expect(resumedSnap.requiresExplicitResume).toBe(false);

    await page.waitForFunction(
      (prevTick) => Boolean(window.__ASHEN_M1__ && window.__ASHEN_M1__.tickCount > prevTick + 5),
      resumedSnap.tickCount,
      { timeout: 10_000 },
    );
    const settledAfterResume = await page.evaluate(() => window.__ASHEN_M1__!.getSnapshot());
    expect(settledAfterResume.gait).toBe('idle');
    expect(settledAfterResume.speedMps).toBeLessThan(0.1);

    assertCleanRun(tracker);
  });
}
