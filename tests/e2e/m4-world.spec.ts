import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const VISUAL_DIR = path.resolve(process.cwd(), 'evidence/M4/M4-04/visual');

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

async function measureHudOverlaps(page: Page): Promise<number> {
  return page.evaluate(() => {
    const boxes = [
      ...document.querySelectorAll('[data-hud-box]'),
      ...document.querySelectorAll(
        '[data-testid="m4-hud-status"], [data-testid="m4-world-status"], [data-testid="m4-onboarding-prompt"], [data-testid="m4-active-buff"]',
      ),
    ];
    const rects = boxes
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0);
    let overlaps = 0;
    for (let i = 0; i < rects.length; i += 1) {
      for (let j = i + 1; j < rects.length; j += 1) {
        const a = rects[i]!;
        const b = rects[j]!;
        if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) {
          overlaps += 1;
        }
      }
    }
    return overlaps;
  });
}

for (const vp of VIEWPORTS) {
  test(`qa=m4 world streaming, shrines, shortcuts, safe boundary & 5-cycle leak proof at ${vp.name}`, async ({
    page,
  }) => {
    test.setTimeout(420_000);
    fs.mkdirSync(VISUAL_DIR, { recursive: true });
    const tracker = attachErrorTrackers(page);
    await page.setViewportSize({ width: vp.width, height: vp.height });

    await page.goto('/?qa=m4&seed=1337&tier=high&spawn=hearth', { waitUntil: 'networkidle' });
    await page.waitForFunction(
      () =>
        Boolean(
          window.__ASHEN_M4__ && window.__ASHEN_M4__.ready && window.__ASHEN_M4__.tickCount >= 2,
        ),
      { timeout: 120_000 },
    );

    await expect(page.getByTestId('m4-hud-root')).toBeVisible();
    await expect(page.getByTestId('m4-hud-status')).toBeVisible();
    await expect(page.getByTestId('m4-world-status')).toBeVisible();

    expect(await measureHudOverlaps(page)).toBe(0);

    const bootSnap = await page.evaluate(() => {
      const m4 = window.__ASHEN_M4__!;
      m4.stepSimulationTicks(12);
      return m4.getSnapshot();
    });
    expect(bootSnap.ready).toBe(true);
    expect(bootSnap.physicsEnabledInScene).toBe(false);
    expect(bootSnap.activeChunkId).toBe('hub-last-hearth');
    expect(bootSnap.metrics.drawCalls).toBeLessThanOrEqual(180);
    expect(bootSnap.metrics.activeParticles).toBeLessThanOrEqual(1500);

    if (vp.name !== '1920x1080') {
      await page.screenshot({
        path: path.resolve(VISUAL_DIR, `m4-world-${vp.name}.png`),
        timeout: 60_000,
      });
      assertCleanRun(tracker);
      return;
    }

    // 1. Canonical Hub Sanctuary capture
    await page.evaluate(() => {
      const m4 = window.__ASHEN_M4__!;
      m4.teleportPlayer({ x: -1.8, y: 0, z: -4.2 }, 0.35);
      m4.setCameraPreset(0.38, 12);
    });
    await page.screenshot({
      path: path.resolve(VISUAL_DIR, 'm4-hub-hearth-1920x1080.png'),
      timeout: 60_000,
    });

    // 2. Shrine unlock (shrine-hearth via interact())
    const shrineSnap = await page.evaluate(() => {
      const m4 = window.__ASHEN_M4__!;
      m4.teleportPlayer({ x: 0, y: 0, z: -1.6 }, 0);
      return m4.interact();
    });
    expect(shrineSnap.resources.unlockedShrineIds).toContain('shrine-hearth');
    expect(shrineSnap.hero.lastOutcome).toBe('shrine-rested:shrine-hearth');

    // 3. injectChunkFailure safe-boundary halt + retryChunk recovery
    const failureOutcome = await page.evaluate(async () => {
      const m4 = window.__ASHEN_M4__!;
      m4.injectChunkFailure('subzone-village', 'qa-io-fail');
      await m4.retryChunk('subzone-village');
      const failedIds = m4.getMetrics().failedChunkIds;

      // Move up to east seam of hub-last-hearth and attempt crossing into failed subzone-village
      m4.teleportPlayer({ x: 15.65, y: 0, z: 2.0 }, Math.PI / 2);
      m4.setCameraPreset(Math.PI / 2, 12);
      return { failedIds };
    });
    expect(failureOutcome.failedIds).toContain('subzone-village');

    await page.keyboard.down('KeyW');
    await page.evaluate(() => window.__ASHEN_M4__!.stepSimulationTicks(25));
    await page.keyboard.up('KeyW');

    const haltedSnap = await page.evaluate(() => window.__ASHEN_M4__!.getSnapshot());
    expect(haltedSnap.hero.position.x).toBeLessThanOrEqual(16.0);
    expect(haltedSnap.hero.lastOutcome).toContain('boundary-halted:subzone-village');

    const recoveredSnap = await page.evaluate(async () => {
      const m4 = window.__ASHEN_M4__!;
      m4.injectChunkFailure('subzone-village', null);
      return m4.retryChunk('subzone-village');
    });
    expect(recoveredSnap.metrics.failedChunkIds).not.toContain('subzone-village');
    expect(recoveredSnap.residentChunkIds).toContain('subzone-village');

    // 4. Directional shortcut gate (shortcut-village-gate)
    const gateResult = await page.evaluate(() => {
      const m4 = window.__ASHEN_M4__!;
      m4.teleportPlayer({ x: 15.0, y: 0, z: 2.0 }, Math.PI / 2);
      const wrongSide = m4.interact();
      m4.teleportPlayer({ x: 17.2, y: 0, z: 2.0 }, -Math.PI / 2);
      const validSide = m4.interact();
      return {
        wrongOutcome: wrongSide.hero.lastOutcome,
        validOutcome: validSide.hero.lastOutcome,
        openedShortcuts: validSide.resources.openedShortcutIds,
      };
    });
    expect(gateResult.wrongOutcome).toBe('shortcut-locked-from-this-side:shortcut-village-gate');
    expect(gateResult.validOutcome).toBe('shortcut-opened:shortcut-village-gate');
    expect(gateResult.openedShortcuts).toContain('shortcut-village-gate');

    // 5. Canonical captures across Village, Woods, Chapel, and Crypt Boss Arena
    const zoneCaptures = [
      {
        file: 'm4-village-1920x1080.png',
        pos: { x: 22.0, y: 0, z: -2.0 },
        yaw: 1.25,
        camYaw: 1.25,
        camPitch: 14,
        expectedChunk: 'subzone-village',
      },
      {
        file: 'm4-woods-1920x1080.png',
        pos: { x: 70.0, y: 0, z: 3.0 },
        yaw: 1.15,
        camYaw: 1.15,
        camPitch: 14,
        expectedChunk: 'subzone-woods',
      },
      {
        file: 'm4-chapel-1920x1080.png',
        pos: { x: 74.0, y: 0, z: 46.0 },
        yaw: 0.72,
        camYaw: 0.72,
        camPitch: 13,
        expectedChunk: 'subzone-chapel',
      },
      {
        file: 'm4-crypt-arena-1920x1080.png',
        pos: { x: 16.0, y: -6, z: 45.0 },
        yaw: 0.0,
        camYaw: 0.0,
        camPitch: 14,
        expectedChunk: 'dungeon-crypt',
      },
    ] as const;

    for (const z of zoneCaptures) {
      const zSnap = await page.evaluate(async (cfg) => {
        const m4 = window.__ASHEN_M4__!;
        m4.teleportPlayer(cfg.pos, cfg.yaw);
        const settled = await m4.waitForStreamingIdle();
        m4.setCameraPreset(cfg.camYaw, cfg.camPitch);
        m4.stepSimulationTicks(8);
        return m4.getSnapshot() ?? settled;
      }, z);
      expect(zSnap.activeChunkId).toBe(z.expectedChunk);
      expect(zSnap.metrics.drawCalls).toBeLessThanOrEqual(180);
      expect(zSnap.metrics.activeParticles).toBeLessThanOrEqual(1500);
      await page.screenshot({
        path: path.resolve(VISUAL_DIR, z.file),
        timeout: 60_000,
      });
    }

    // 6. 5-cycle WebGL2 streaming (hub -> crypt -> hub) resource delta <= 5%
    const leakResult = await page.evaluate(async () => {
      const m4 = window.__ASHEN_M4__!;
      const sampleRes = () => {
        const r = m4.getResourceSnapshot();
        const m = m4.getMetrics();
        return {
          meshes: r.babylonMeshes,
          materials: r.babylonMaterials,
          textures: r.babylonTextures,
          lights: r.babylonLights,
          particleSystems: r.babylonParticleSystems,
          colliders: r.chunkStats.totalColliders,
          drawCalls: m.drawCalls,
          activeParticles: m.activeParticles,
        };
      };

      type Sample = ReturnType<typeof sampleRes>;
      let cycle1: Sample | null = null;
      let cycle5: Sample | null = null;

      for (let cycle = 1; cycle <= 5; cycle += 1) {
        m4.teleportPlayer({ x: 0, y: 0, z: -2 }, 0);
        await m4.waitForStreamingIdle();
        m4.teleportPlayer({ x: 16, y: -6, z: 48 }, 0);
        await m4.waitForStreamingIdle();
        m4.teleportPlayer({ x: 0, y: 0, z: -2 }, 0);
        await m4.waitForStreamingIdle();

        const snap = sampleRes();
        if (cycle === 1) cycle1 = snap;
        if (cycle === 5) cycle5 = snap;
      }

      return { cycle1: cycle1!, cycle5: cycle5! };
    });

    for (const key of [
      'meshes',
      'materials',
      'textures',
      'lights',
      'particleSystems',
      'colliders',
    ] as const) {
      const base = leakResult.cycle1[key];
      const curr = leakResult.cycle5[key];
      if (base === 0) {
        expect(curr).toBe(0);
      } else {
        expect(Math.abs(curr - base) / base).toBeLessThanOrEqual(0.05);
      }
    }
    expect(leakResult.cycle5.drawCalls).toBeLessThanOrEqual(180);
    expect(leakResult.cycle5.activeParticles).toBeLessThanOrEqual(1500);

    assertCleanRun(tracker);
  });
}
