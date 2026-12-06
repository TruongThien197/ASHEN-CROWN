import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const VISUAL_DIR = path.resolve(process.cwd(), 'evidence/M7/M7-01/visual');

interface ZoneProbeSpec {
  readonly chunkId: string;
  readonly screenshotName: string;
  readonly pos: { readonly x: number; readonly y: number; readonly z: number };
  readonly yawRad: number;
  readonly isBoss?: boolean;
}

const ZONES: readonly ZoneProbeSpec[] = [
  {
    chunkId: 'hub-last-hearth',
    screenshotName: 'm7-hub-1920x1080.png',
    pos: { x: -1.8, y: 0, z: -4.2 },
    yawRad: 0.35,
  },
  {
    chunkId: 'subzone-village',
    screenshotName: 'm7-village-1920x1080.png',
    pos: { x: 24, y: 0, z: -6 },
    yawRad: 0.4,
  },
  {
    chunkId: 'subzone-woods',
    screenshotName: 'm7-woods-1920x1080.png',
    pos: { x: 74, y: 0, z: -4 },
    yawRad: 0.3,
  },
  {
    chunkId: 'subzone-chapel',
    screenshotName: 'm7-chapel-1920x1080.png',
    pos: { x: 74, y: 0, z: 46 },
    yawRad: 0.4,
  },
  {
    chunkId: 'dungeon-crypt',
    screenshotName: 'm7-crypt-boss-1920x1080.png',
    pos: { x: 16, y: -6, z: 49 },
    yawRad: 0,
    isBoss: true,
  },
];

test('M7-01 per-zone atmosphere, LOD budgets & boss 4.2m camera framing at 1920x1080', async ({
  page,
}) => {
  test.setTimeout(360_000);
  fs.mkdirSync(VISUAL_DIR, { recursive: true });

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const failedResponses: string[] = [];
  const failedRequests: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });
  page.on('response', (res) => {
    if (res.status() >= 400) failedResponses.push(`${res.status()} ${res.url()}`);
  });
  page.on('requestfailed', (req) => {
    failedRequests.push(`${req.url()} (${req.failure()?.errorText ?? 'unknown'})`);
  });

  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => Boolean(window.__ASHEN_GAME__ && window.__ASHEN_GAME__.ready), {
    timeout: 120_000,
  });

  await expect(page.getByTestId('main-menu')).toBeVisible();
  await page.getByTestId('menu-new-game').click();
  await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 30_000 });

  for (const zone of ZONES) {
    await page.evaluate(async (z) => {
      await window.__ASHEN_GAME__!.setPlayerPosition(z.pos, z.yawRad);
      if (z.isBoss) {
        window.__ASHEN_GAME__!.engageBossForTest();
        window.__ASHEN_GAME__!.stepSimulationTicks(30);
      } else {
        window.__ASHEN_GAME__!.stepSimulationTicks(10);
      }
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => resolve());
        });
      });
    }, zone);

    if (zone.isBoss) {
      await expect(page.getByTestId('hud-boss-bar')).toBeVisible();
    }

    const metrics = await page.evaluate(() => {
      const m = window.__ASHEN_GAME__!.getMetrics();
      return {
        activeChunkId: m.activeChunkId,
        residentChunkIds: m.residentChunkIds,
        drawCalls: m.drawCalls,
        visibleTriangles: m.visibleTriangles,
        activeParticles: m.activeParticles,
        sealActive: m.bossVfx.sealActive,
      };
    });

    expect(metrics.activeChunkId).toBe(zone.chunkId);
    if (zone.isBoss) {
      expect(metrics.sealActive).toBe(true);
      expect(metrics.drawCalls).toBeLessThanOrEqual(200);
      expect(metrics.visibleTriangles).toBeLessThanOrEqual(750_000);
      expect(metrics.activeParticles).toBeLessThanOrEqual(1800);
    } else {
      expect(metrics.drawCalls).toBeLessThanOrEqual(180);
      expect(metrics.visibleTriangles).toBeLessThanOrEqual(650_000);
      expect(metrics.activeParticles).toBeLessThanOrEqual(1500);
    }

    console.log(
      `[M7-ART ${zone.chunkId}] drawCalls=${metrics.drawCalls} visibleTriangles=${metrics.visibleTriangles} activeParticles=${metrics.activeParticles} resident=${metrics.residentChunkIds.join(',')}`,
    );

    await page.screenshot({
      path: path.resolve(VISUAL_DIR, zone.screenshotName),
      animations: 'disabled',
      timeout: 60_000,
    });
  }

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(failedResponses).toEqual([]);
  expect(failedRequests).toEqual([]);
});
