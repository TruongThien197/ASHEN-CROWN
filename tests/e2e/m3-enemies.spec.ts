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
  test(`qa=m3 enemies, group coordinator, unblockable dodge & Cinders rewards at ${vp.name}`, async ({
    page,
  }) => {
    test.setTimeout(420_000);
    const tracker = attachErrorTrackers(page);
    await page.setViewportSize({ width: vp.width, height: vp.height });

    await page.goto('/?qa=m3&seed=1337&tier=high', { waitUntil: 'networkidle' });
    await page.waitForFunction(
      () =>
        Boolean(
          window.__ASHEN_M3__ && window.__ASHEN_M3__.ready && window.__ASHEN_M3__.tickCount >= 2,
        ),
      { timeout: 90_000 },
    );

    await expect(page.getByTestId('m3-hud-root')).toBeVisible();
    await expect(page.getByTestId('m3-target-panel')).toBeVisible();
    await expect(page.getByTestId('m3-hud-status')).toBeVisible();

    const hudOverlapCount = await page.evaluate(() => {
      const boxes = [
        ...document.querySelectorAll('[data-hud-box]'),
        ...document.querySelectorAll(
          '[data-testid="m3-target-panel"], [data-testid="m3-hud-status"]',
        ),
      ];
      const rects = boxes.map((el) => el.getBoundingClientRect());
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
    expect(hudOverlapCount).toBe(0);

    const bootSnap = await page.evaluate(() => window.__ASHEN_M3__!.getSnapshot());
    expect(bootSnap.physicsEnabledInScene).toBe(false);
    expect(bootSnap.metrics.drawCalls).toBeLessThanOrEqual(180);
    expect(bootSnap.metrics.activeParticles).toBeLessThanOrEqual(1500);
    expect(bootSnap.enemies.length).toBe(3);

    // 1. Defeat hollow-soldier-1 (+18) and ash-hound-1 (+14 -> 32 Cinders), also triggering hound pounce
    const preKnightResult = await page.evaluate(() => {
      const m3 = window.__ASHEN_M3__!;
      const earlyTargets = ['hollow-soldier-1', 'ash-hound-1'] as const;
      const cindersAfterEach: number[] = [];

      const attackUntilDead = (targetId: string, maxRounds: number): void => {
        for (let round = 0; round < maxRounds; round += 1) {
          let s = m3.getSnapshot();
          if (s.hero.state === 'dead') break;
          if (s.hero.state !== 'idle' || s.hero.stamina < 25) {
            m3.stepSimulationTicks(60);
            s = m3.getSnapshot();
          }
          if (s.hero.state === 'dead') break;
          const enemy = s.enemies.find((e) => e.instanceId === targetId)!;
          if (enemy.hp <= 0) {
            break;
          }
          if (s.hero.hp < 65 && s.hero.flaskCharges > 0) {
            m3.triggerActionForTest('heal');
            m3.stepSimulationTicks(55);
          }
          const latest = m3.getSnapshot().enemies.find((e) => e.instanceId === targetId)!;
          if (latest.hp <= 0) break;
          const dx = Math.sin(latest.facingYawRad);
          const dz = Math.cos(latest.facingYawRad);
          const heroPos = {
            x: latest.position.x - dx * 0.95,
            y: latest.position.y,
            z: latest.position.z - dz * 0.95,
          };
          m3.setHeroPositionForTest(heroPos, latest.facingYawRad);
          m3.triggerActionForTest(round % 2 === 0 ? 'heavyAttack' : 'lightAttack');
          m3.stepSimulationTicks(round % 2 === 0 ? 70 : 38);
        }
      };

      // Trigger hound pounce once at range to exercise pounce clip & anti-tunneling
      const houndInit = m3.getSnapshot().enemies.find((e) => e.instanceId === 'ash-hound-1')!;
      m3.setHeroPositionForTest(
        { x: houndInit.position.x, y: houndInit.position.y, z: houndInit.position.z - 2.0 },
        0,
      );
      m3.triggerEnemyAttack('ash-hound-1', 'hound-pounce');
      m3.stepSimulationTicks(18);

      for (const targetId of earlyTargets) {
        attackUntilDead(targetId, 16);
        cindersAfterEach.push(m3.getSnapshot().hero.cinders);
      }

      const midSnap = m3.getSnapshot();
      return {
        cindersAfterEach,
        hps: earlyTargets.map((id) => midSnap.enemies.find((e) => e.instanceId === id)!.hp),
      };
    });

    expect(preKnightResult.hps).toEqual([0, 0]);
    expect(preKnightResult.cindersAfterEach[0]).toBeGreaterThanOrEqual(18);
    expect(preKnightResult.cindersAfterEach[1]).toBe(32);

    // 2. Fallen Knight unblockable overhead: crimson glyph visible + HUD UNBLOCKABLE + dodge evades
    const knightPos = await page.evaluate(
      () =>
        window.__ASHEN_M3__!.getSnapshot().enemies.find((e) => e.instanceId === 'fallen-knight-1')!
          .position,
    );
    const glyphCheck = await page.evaluate((pos) => {
      const m3 = window.__ASHEN_M3__!;
      m3.setHeroPositionForTest({ x: pos.x, y: pos.y, z: pos.z - 2.2 }, 0);
      m3.triggerActionForTest('lockOn');
      const tele = m3.triggerEnemyAttack('fallen-knight-1', 'elite-overhead');
      const knight = tele.enemies.find((e) => e.instanceId === 'fallen-knight-1')!;
      return {
        unblockableActive: knight.unblockableActive,
        glyphVisible: tele.metrics.vfx.unblockableGlyphVisible,
      };
    }, knightPos);

    expect(glyphCheck.unblockableActive).toBe(true);
    expect(glyphCheck.glyphVisible).toBe(true);
    await expect(page.getByTestId('m3-target-state')).toHaveText('UNBLOCKABLE');

    const unblockableDodgeOutcome = await page.evaluate(() => {
      const m3 = window.__ASHEN_M3__!;
      // Step clear of the HUD-inspection attack and ensure idle + full stamina before dodging
      m3.stepSimulationTicks(110);
      const s = m3.getSnapshot();
      if (s.hero.state !== 'idle' || s.hero.stamina < 30) {
        m3.stepSimulationTicks(60);
      }
      const knight = m3.getSnapshot().enemies.find((e) => e.instanceId === 'fallen-knight-1')!;
      m3.setHeroPositionForTest(
        { x: knight.position.x, y: knight.position.y, z: knight.position.z - 1.3 },
        0,
      );
      const preSnap = m3.triggerEnemyAttack('fallen-knight-1', 'elite-overhead');
      const hpBefore = preSnap.hero.hp;

      // elite-overhead startup = 650ms (39 ticks); dodge at tick 32 so active overlaps i-frames [6..12]
      m3.stepSimulationTicks(32);
      m3.triggerActionForTest('dodge');
      const afterDodge = m3.stepSimulationTicks(25);
      return {
        hpBefore,
        hpAfter: afterDodge.hero.hp,
        lastOutcome: afterDodge.hero.lastOutcome,
      };
    });

    expect(unblockableDodgeOutcome.hpAfter).toBe(unblockableDodgeOutcome.hpBefore);
    expect(unblockableDodgeOutcome.lastOutcome).toBe('fallen-knight-1:evaded');

    // 3. Defeat fallen-knight-1 (+60 -> 92 Cinders)
    const defeatResult = await page.evaluate(() => {
      const m3 = window.__ASHEN_M3__!;
      for (let round = 0; round < 30; round += 1) {
        let s = m3.getSnapshot();
        if (s.hero.state === 'dead') break;
        if (s.hero.state !== 'idle' || s.hero.stamina < 25) {
          m3.stepSimulationTicks(60);
          s = m3.getSnapshot();
        }
        if (s.hero.state === 'dead') break;
        const enemy = s.enemies.find((e) => e.instanceId === 'fallen-knight-1')!;
        if (enemy.hp <= 0) {
          break;
        }
        if (s.hero.hp < 65 && s.hero.flaskCharges > 0) {
          m3.triggerActionForTest('heal');
          m3.stepSimulationTicks(55);
        }
        const latest = m3.getSnapshot().enemies.find((e) => e.instanceId === 'fallen-knight-1')!;
        if (latest.hp <= 0) break;
        const dx = Math.sin(latest.facingYawRad);
        const dz = Math.cos(latest.facingYawRad);
        const heroPos = {
          x: latest.position.x - dx * 0.95,
          y: latest.position.y,
          z: latest.position.z - dz * 0.95,
        };
        m3.setHeroPositionForTest(heroPos, latest.facingYawRad);
        const useAshen = s.hero.resonance >= 45 && s.hero.stamina >= 25;
        m3.triggerActionForTest(
          useAshen ? 'skill1' : round % 2 === 0 ? 'heavyAttack' : 'lightAttack',
        );
        m3.stepSimulationTicks(useAshen ? 55 : round % 2 === 0 ? 70 : 38);
      }

      const finalSnap = m3.getSnapshot();
      const knight = finalSnap.enemies.find((e) => e.instanceId === 'fallen-knight-1')!;
      return {
        finalCinders: finalSnap.hero.cinders,
        knightHp: knight.hp,
        knightState: knight.state,
      };
    });

    expect(defeatResult.knightHp).toBe(0);
    expect(defeatResult.knightState).toBe('dead');
    expect(defeatResult.finalCinders).toBe(92);

    // 3. Verify ?qa=m3&extra=1 enforces active <= 4 and tokenHolders <= 2 across 6 enemies
    await page.goto('/?qa=m3&seed=1337&tier=high&extra=1', { waitUntil: 'networkidle' });
    await page.waitForFunction(
      () =>
        Boolean(
          window.__ASHEN_M3__ && window.__ASHEN_M3__.ready && window.__ASHEN_M3__.tickCount >= 2,
        ),
      { timeout: 90_000 },
    );

    const extraSnap = await page.evaluate(() => {
      const m3 = window.__ASHEN_M3__!;
      m3.setHeroPositionForTest({ x: 0, y: 0, z: 11.5 }, 0);
      m3.stepSimulationTicks(90);
      return m3.getSnapshot();
    });

    expect(extraSnap.enemies.length).toBe(6);
    expect(extraSnap.coordinator.activeRegularIds.length).toBeLessThanOrEqual(4);
    expect(extraSnap.coordinator.tokenHolderIds.length).toBeLessThanOrEqual(2);
    expect(extraSnap.metrics.drawCalls).toBeLessThanOrEqual(180);
    expect(extraSnap.metrics.activeParticles).toBeLessThanOrEqual(1500);

    assertCleanRun(tracker);
  });
}
