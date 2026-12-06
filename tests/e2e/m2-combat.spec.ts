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
  test(`qa=m2 combat combo, parry/riposte, unblockable/dodge, ember shield/heal, and reduced motion at ${vp.name}`, async ({
    page,
  }) => {
    test.setTimeout(240_000);
    const tracker = attachErrorTrackers(page);
    await page.setViewportSize({ width: vp.width, height: vp.height });

    await page.goto('/?qa=m2&seed=1337&tier=high', { waitUntil: 'networkidle' });
    await page.waitForFunction(
      () =>
        Boolean(
          window.__ASHEN_M2__ && window.__ASHEN_M2__.ready && window.__ASHEN_M2__.tickCount >= 2,
        ),
      { timeout: 90_000 },
    );

    await expect(page.getByTestId('m2-hud-root')).toBeVisible();
    await expect(page.getByTestId('m2-dummy-panel')).toBeVisible();
    await expect(page.getByTestId('m2-hud-status')).toBeVisible();

    const hudOverlapCount = await page.evaluate(() => {
      const boxes = [
        ...document.querySelectorAll('[data-hud-box]'),
        ...document.querySelectorAll(
          '[data-testid="m2-dummy-panel"], [data-testid="m2-hud-status"]',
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

    const bootSnap = await page.evaluate(() => window.__ASHEN_M2__!.getSnapshot());
    expect(bootSnap.physicsEnabledInScene).toBe(false);
    expect(bootSnap.metrics.drawCalls).toBeLessThanOrEqual(180);
    expect(bootSnap.metrics.activeParticles).toBeLessThanOrEqual(1500);

    // Move hero forward into melee range (~0.8m from Training Sentinel)
    await page.keyboard.down('KeyW');
    await page.evaluate(() => window.__ASHEN_M2__!.stepSimulationTicks(18));
    await page.keyboard.up('KeyW');
    await page.evaluate(() => {
      window.__ASHEN_M2__!.stepSimulationTicks(6);
      window.__ASHEN_M2__!.triggerActionForTest('lockOn');
    });

    // 1. Light 1 -> 2 -> 3 + Heavy + Ashen Strike against Training Sentinel (batched ticks for speed)
    const comboOutcome = await page.evaluate(() => {
      const m2 = window.__ASHEN_M2__!;
      let hitStopCount = 0;

      const startDummyHp = m2.getSnapshot().dummy.hp;

      // Light 1 (startup=11, active=7, recovery=16): check hit-stop during active (tick 14) then queue light-2 at recovery
      m2.triggerActionForTest('lightAttack');
      const midLight1 = m2.stepSimulationTicks(14);
      if (midLight1.playerState.hitStopTicksRemaining > 0) hitStopCount += 1;

      m2.stepSimulationTicks(16); // reaches late recovery combo window (canQueueCombo === true)
      m2.triggerActionForTest('lightAttack');
      m2.stepSimulationTicks(32); // executes light-2 into late recovery
      m2.triggerActionForTest('lightAttack');
      m2.stepSimulationTicks(45); // executes light-3 to idle
      const afterComboHp = m2.getSnapshot().dummy.hp;

      // Heavy cleave (startup=26, active=9, recovery=32)
      m2.triggerActionForTest('heavyAttack');
      const midHeavy = m2.stepSimulationTicks(30);
      if (midHeavy.playerState.hitStopTicksRemaining > 0) hitStopCount += 1;
      m2.stepSimulationTicks(45);
      const afterHeavyHp = m2.getSnapshot().dummy.hp;

      // Ashen Strike (skill1: startup=15, active=9, recovery=27)
      m2.triggerActionForTest('skill1');
      const midAshen = m2.stepSimulationTicks(20);
      if (midAshen.playerState.hitStopTicksRemaining > 0) hitStopCount += 1;
      const afterAshenSnap = m2.stepSimulationTicks(40);

      return {
        startDummyHp,
        afterComboHp,
        afterHeavyHp,
        afterAshenHp: afterAshenSnap.dummy.hp,
        hitStopCount,
        uniqueSwingViolations: afterAshenSnap.metrics.uniqueSwingViolations,
        ackP95Ms: afterAshenSnap.metrics.ackP95Ms,
      };
    });

    expect(comboOutcome.afterComboHp).toBeLessThan(comboOutcome.startDummyHp);
    expect(comboOutcome.afterHeavyHp).toBeLessThan(comboOutcome.afterComboHp);
    expect(comboOutcome.afterAshenHp).toBeLessThan(comboOutcome.afterHeavyHp);
    expect(comboOutcome.hitStopCount).toBeGreaterThan(0);
    expect(comboOutcome.uniqueSwingViolations).toBe(0);
    expect(comboOutcome.ackP95Ms).toBeLessThanOrEqual(100);

    // 2. Dummy parryable attack -> Parry -> Riposte
    await page.evaluate(() => window.__ASHEN_M2__!.resetDummy());

    const parryRiposteOutcome = await page.evaluate(() => {
      const m2 = window.__ASHEN_M2__!;
      let parryCount = 0;
      let riposteCount = 0;

      m2.triggerDummyAttack('parryable');
      // Soldier slash startup is 26 ticks; enter parry at tick 17 so active/perfect overlaps hit at tick 26
      m2.stepSimulationTicks(17);
      m2.triggerActionForTest('parry');
      const afterParryWindow = m2.stepSimulationTicks(14);
      if (
        afterParryWindow.playerState.lastOutcome === 'perfect-parry' ||
        afterParryWindow.playerState.lastOutcome === 'normal-parry'
      ) {
        parryCount += 1;
      }

      if (afterParryWindow.playerState.state === 'parry') {
        m2.stepSimulationTicks(30);
      }
      const preRiposteDummyHp = m2.getSnapshot().dummy.hp;
      const riposteStart = m2.triggerActionForTest('lightAttack');
      if (riposteStart.playerState.activeAttackId === 'player-riposte') {
        riposteCount += 1;
      }
      const afterRiposte = m2.stepSimulationTicks(60);

      return {
        parryCount,
        riposteCount,
        preRiposteDummyHp,
        postRiposteDummyHp: afterRiposte.dummy.hp,
      };
    });

    expect(parryRiposteOutcome.parryCount).toBeGreaterThan(0);
    expect(parryRiposteOutcome.riposteCount).toBeGreaterThan(0);
    expect(parryRiposteOutcome.postRiposteDummyHp).toBeLessThan(
      parryRiposteOutcome.preRiposteDummyHp,
    );

    // 3. Dummy unblockable attack -> red glyph visible -> Guard fails -> Dodge evades
    await page.evaluate(() => window.__ASHEN_M2__!.resetDummy());

    const unblockableOutcome = await page.evaluate(() => {
      const m2 = window.__ASHEN_M2__!;
      const tele = m2.triggerDummyAttack('unblockable');
      const glyphVisible = tele.metrics.vfx.unblockableGlyphVisible;
      const unblockableFlag = tele.dummy.unblockableActive;

      const hpBeforeGuard = tele.playerState.hp;
      m2.triggerActionForTest('guardStart');
      const afterGuardHit = m2.stepSimulationTicks(55);
      m2.triggerActionForTest('guardEnd');

      // Second unblockable: dodge through active swing
      m2.triggerDummyAttack('unblockable');
      // elite-overhead startup = 650ms (39 ticks); dodge at tick 32 so active overlaps i-frames [6..12]
      m2.stepSimulationTicks(32);
      m2.triggerActionForTest('dodge');
      const afterDodge = m2.stepSimulationTicks(20);

      return {
        glyphVisible,
        unblockableFlag,
        hpBeforeGuard,
        hpAfterGuardHit: afterGuardHit.playerState.hp,
        guardOutcome: afterGuardHit.playerState.lastOutcome,
        dodgeOutcome: afterDodge.playerState.lastOutcome,
        hpAfterDodge: afterDodge.playerState.hp,
      };
    });

    expect(unblockableOutcome.glyphVisible).toBe(true);
    expect(unblockableOutcome.unblockableFlag).toBe(true);
    expect(unblockableOutcome.guardOutcome).toBe('hit');
    expect(unblockableOutcome.hpAfterGuardHit).toBeLessThan(unblockableOutcome.hpBeforeGuard);
    expect(unblockableOutcome.dodgeOutcome).toBe('evaded');
    expect(unblockableOutcome.hpAfterDodge).toBe(unblockableOutcome.hpAfterGuardHit);

    // 4. Ember Shield (2) + Flask Heal (R) atomic single heal
    const shieldAndHealOutcome = await page.evaluate(() => {
      const m2 = window.__ASHEN_M2__!;
      // Wait for dodge recovery to finish
      m2.stepSimulationTicks(30);

      m2.triggerActionForTest('skill2');
      const afterShield = m2.stepSimulationTicks(25);

      const chargesBefore = afterShield.playerState.flaskCharges;
      const hpBeforeHeal = afterShield.playerState.hp;

      m2.triggerActionForTest('heal');
      m2.stepSimulationTicks(2);
      // Spam heal mid-animation -> must NOT double spend or double heal
      m2.triggerActionForTest('heal');
      const afterHeal = m2.stepSimulationTicks(55);

      return {
        shieldActive: afterShield.playerState.emberShieldActive,
        shieldVfxActive: afterShield.metrics.vfx.emberShieldActive,
        chargesBefore,
        chargesAfter: afterHeal.playerState.flaskCharges,
        hpBeforeHeal,
        hpAfterHeal: afterHeal.playerState.hp,
        lastOutcome: afterHeal.playerState.lastOutcome,
      };
    });

    expect(shieldAndHealOutcome.shieldActive).toBe(true);
    expect(shieldAndHealOutcome.shieldVfxActive).toBe(true);
    expect(shieldAndHealOutcome.chargesAfter).toBe(shieldAndHealOutcome.chargesBefore - 1);
    expect(shieldAndHealOutcome.hpAfterHeal).toBeGreaterThan(shieldAndHealOutcome.hpBeforeHeal);
    expect(shieldAndHealOutcome.lastOutcome).toBe('healed');

    // 5. Reduced motion disables camera shake on impact
    const reducedMotionShake = await page.evaluate(() => {
      const m2 = window.__ASHEN_M2__!;
      m2.setReducedMotion(true);
      m2.triggerActionForTest('heavyAttack');
      const afterHit = m2.stepSimulationTicks(60);
      return {
        reducedMotion: afterHit.reducedMotion,
        lastShakeAmplitudeM: afterHit.metrics.lastShakeAmplitudeM,
      };
    });

    expect(reducedMotionShake.reducedMotion).toBe(true);
    expect(reducedMotionShake.lastShakeAmplitudeM).toBe(0);

    assertCleanRun(tracker);
  });
}
