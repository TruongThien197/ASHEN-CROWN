import { describe, expect, it } from 'vitest';
import { FIXED_DT_SEC, msToTicks } from '../../src/core/clock/simulation-clock';
import { loadValidatedData } from '../../src/data';
import {
  computeDodgeVelocity,
  createPoiseTracker,
  getDodgeWindowTicks,
  getParryWindowTicks,
  isRiposteEligible,
  resolveIncomingHit,
} from '../../src/game/combat/defense-system';

const tuning = loadValidatedData().bundle.combatTuning;

const NORMAL_ENEMY_ATTACK = {
  parryable: true,
  blockable: true,
  unblockable: false,
} as const;

const UNBLOCKABLE_ATTACK = {
  parryable: false,
  blockable: false,
  unblockable: true,
} as const;

describe('M2-02 Dodge I-Frames, Guard, Parry, Poise & Riposte', () => {
  it('enforces exact dodge iframe boundary ticks and 2.1m dodge displacement velocity', () => {
    const win = getDodgeWindowTicks(tuning);
    expect(win.startupTicks).toBe(5);
    expect(win.activeIframeTicks).toBe(7);
    expect(win.iframeStartTick).toBe(6);
    expect(win.iframeEndTick).toBe(12);
    expect(win.totalTicks).toBe(33);

    // Ticks before [1..5] take full hit
    for (const tick of [1, 5]) {
      const res = resolveIncomingHit({
        attack: NORMAL_ENEMY_ATTACK,
        incomingDamage: 30,
        incomingPoiseDamage: 15,
        defenderState: 'dodge',
        defenderStateTick: tick,
        defenderGuarding: false,
        defenderStamina: 80,
        defenderPosition: { x: 0, y: 0, z: 0 },
        defenderFacingYawRad: 0,
        attackerPosition: { x: 0, y: 0, z: 2 },
        tuning,
      });
      expect(res.outcome).toBe('hit');
      expect(res.damageApplied).toBe(30);
    }

    // Ticks [6..12] evade with 0 damage and 0 poise
    for (let tick = 6; tick <= 12; tick += 1) {
      const res = resolveIncomingHit({
        attack: NORMAL_ENEMY_ATTACK,
        incomingDamage: 30,
        incomingPoiseDamage: 15,
        defenderState: 'dodge',
        defenderStateTick: tick,
        defenderGuarding: false,
        defenderStamina: 80,
        defenderPosition: { x: 0, y: 0, z: 0 },
        defenderFacingYawRad: 0,
        attackerPosition: { x: 0, y: 0, z: 2 },
        tuning,
      });
      expect(res.outcome).toBe('evaded');
      expect(res.damageApplied).toBe(0);
      expect(res.poiseDamageApplied).toBe(0);
    }

    // Ticks after [13..33] take full hit
    for (const tick of [13, 33]) {
      const res = resolveIncomingHit({
        attack: NORMAL_ENEMY_ATTACK,
        incomingDamage: 30,
        incomingPoiseDamage: 15,
        defenderState: 'dodge',
        defenderStateTick: tick,
        defenderGuarding: false,
        defenderStamina: 80,
        defenderPosition: { x: 0, y: 0, z: 0 },
        defenderFacingYawRad: 0,
        attackerPosition: { x: 0, y: 0, z: 2 },
        tuning,
      });
      expect(res.outcome).toBe('hit');
      expect(res.damageApplied).toBe(30);
    }

    // computeDodgeVelocity integrates to 2.1m over startup + activeIframe ticks
    const velFwd = computeDodgeVelocity(0, undefined, undefined, tuning);
    const activeSec = (win.startupTicks + win.activeIframeTicks) * FIXED_DT_SEC;
    expect(velFwd.x).toBeCloseTo(0, 6);
    expect(velFwd.y).toBe(0);
    expect(velFwd.z * activeSec).toBeCloseTo(2.1, 5);

    const velRight = computeDodgeVelocity(Math.PI / 2, undefined, undefined, tuning);
    expect(velRight.x * activeSec).toBeCloseTo(2.1, 5);
    expect(velRight.z).toBeCloseTo(0, 5);
  });

  it('enforces +/-60deg frontal guard arc, 80% reduction, stamina drain, rear bypass, guard-break, and Warden W1 -10% reduction', () => {
    const anglePos = (deg: number) => ({
      x: Math.sin((deg * Math.PI) / 180) * 2,
      y: 0,
      z: Math.cos((deg * Math.PI) / 180) * 2,
    });

    // Frontal 0deg, +59deg, -59deg block with 80% reduction & max(8, ceil(0.6*dmg)) drain
    for (const deg of [0, 59, -59]) {
      const res = resolveIncomingHit({
        attack: NORMAL_ENEMY_ATTACK,
        incomingDamage: 25,
        incomingPoiseDamage: 16,
        defenderState: 'guard',
        defenderStateTick: 0,
        defenderGuarding: true,
        defenderStamina: 100,
        defenderPosition: { x: 0, y: 0, z: 0 },
        defenderFacingYawRad: 0,
        attackerPosition: anglePos(deg),
        tuning,
      });
      expect(res.outcome).toBe('blocked');
      expect(res.damageApplied).toBe(5); // 25 * (1 - 0.8) = 5
      expect(res.staminaDrained).toBe(15); // max(8, ceil(0.6 * 25)) = 15
      expect(res.poiseDamageApplied).toBe(0);
    }

    // Low-damage hit respects minStaminaDrain = 8
    const minDrainRes = resolveIncomingHit({
      attack: NORMAL_ENEMY_ATTACK,
      incomingDamage: 10,
      incomingPoiseDamage: 8,
      defenderState: 'guard',
      defenderStateTick: 0,
      defenderGuarding: true,
      defenderStamina: 100,
      defenderPosition: { x: 0, y: 0, z: 0 },
      defenderFacingYawRad: 0,
      attackerPosition: anglePos(0),
      tuning,
    });
    expect(minDrainRes.outcome).toBe('blocked');
    expect(minDrainRes.staminaDrained).toBe(8);

    // Warden W1 -10% guard cost reduction
    const wardenRes = resolveIncomingHit({
      attack: NORMAL_ENEMY_ATTACK,
      incomingDamage: 25,
      incomingPoiseDamage: 16,
      defenderState: 'guard',
      defenderStateTick: 0,
      defenderGuarding: true,
      defenderStamina: 100,
      defenderPosition: { x: 0, y: 0, z: 0 },
      defenderFacingYawRad: 0,
      attackerPosition: anglePos(0),
      guardStaminaCostReductionPct: 10,
      tuning,
    });
    expect(wardenRes.outcome).toBe('blocked');
    expect(wardenRes.staminaDrained).toBeCloseTo(13.5, 5); // 15 * 0.9

    // Rear hits (65deg, 180deg) bypass guard completely
    for (const deg of [65, 180]) {
      const rearRes = resolveIncomingHit({
        attack: NORMAL_ENEMY_ATTACK,
        incomingDamage: 25,
        incomingPoiseDamage: 16,
        defenderState: 'guard',
        defenderStateTick: 0,
        defenderGuarding: true,
        defenderStamina: 100,
        defenderPosition: { x: 0, y: 0, z: 0 },
        defenderFacingYawRad: 0,
        attackerPosition: anglePos(deg),
        tuning,
      });
      expect(rearRes.outcome).toBe('hit');
      expect(rearRes.damageApplied).toBe(25);
      expect(rearRes.staminaDrained).toBe(0);
    }

    // Insufficient stamina -> guard-break (100% dmg + 700ms stagger)
    const breakRes = resolveIncomingHit({
      attack: NORMAL_ENEMY_ATTACK,
      incomingDamage: 25,
      incomingPoiseDamage: 16,
      defenderState: 'guard',
      defenderStateTick: 0,
      defenderGuarding: true,
      defenderStamina: 10, // needs 15
      defenderPosition: { x: 0, y: 0, z: 0 },
      defenderFacingYawRad: 0,
      attackerPosition: anglePos(0),
      tuning,
    });
    expect(breakRes.outcome).toBe('guard-break');
    expect(breakRes.guardBroken).toBe(true);
    expect(breakRes.damageApplied).toBe(25);
    expect(breakRes.staminaDrained).toBe(10);
    expect(breakRes.staggerTriggered).toBe(true);
    expect(breakRes.staggerDurationMs).toBe(700);
  });

  it('validates parry boundary ticks (fail/normal/perfect), A2 bonus, and unblockable rejection', () => {
    const pWin = getParryWindowTicks(tuning);
    expect(pWin.activeStartTick).toBe(7);
    expect(pWin.activeEndTick).toBe(17);
    expect(pWin.perfectStartTick).toBe(9);
    expect(pWin.perfectEndTick).toBe(14);
    expect(pWin.totalTicks).toBe(39);

    // Before active [1..6] fails
    for (const tick of [1, 6]) {
      const res = resolveIncomingHit({
        attack: NORMAL_ENEMY_ATTACK,
        incomingDamage: 30,
        incomingPoiseDamage: 16,
        defenderState: 'parry',
        defenderStateTick: tick,
        defenderGuarding: false,
        defenderStamina: 80,
        defenderPosition: { x: 0, y: 0, z: 0 },
        defenderFacingYawRad: 0,
        attackerPosition: { x: 0, y: 0, z: 2 },
        tuning,
      });
      expect(res.outcome).toBe('hit');
      expect(res.damageApplied).toBe(30);
    }

    // Outer active [7..8] and [15..17] -> normal-parry
    for (const tick of [7, 8, 15, 17]) {
      const res = resolveIncomingHit({
        attack: NORMAL_ENEMY_ATTACK,
        incomingDamage: 30,
        incomingPoiseDamage: 16,
        defenderState: 'parry',
        defenderStateTick: tick,
        defenderGuarding: false,
        defenderStamina: 80,
        defenderPosition: { x: 0, y: 0, z: 0 },
        defenderFacingYawRad: 0,
        attackerPosition: { x: 0, y: 0, z: 2 },
        tuning,
      });
      expect(res.outcome).toBe('normal-parry');
      expect(res.damageApplied).toBe(0);
      expect(res.counterWindowTicks).toBe(msToTicks(600));
      expect(res.resonanceGained).toBe(0);
      expect(res.hitStopMs).toBe(0);
    }

    // Central 90ms [9..14] -> perfect-parry (+20 resonance + A2 bonus, 1000ms counter, 70ms hit-stop)
    for (const tick of [9, 11, 14]) {
      const res = resolveIncomingHit({
        attack: NORMAL_ENEMY_ATTACK,
        incomingDamage: 30,
        incomingPoiseDamage: 16,
        defenderState: 'parry',
        defenderStateTick: tick,
        defenderGuarding: false,
        defenderStamina: 80,
        defenderPosition: { x: 0, y: 0, z: 0 },
        defenderFacingYawRad: 0,
        attackerPosition: { x: 0, y: 0, z: 2 },
        parryResonanceBonus: 10,
        tuning,
      });
      expect(res.outcome).toBe('perfect-parry');
      expect(res.damageApplied).toBe(0);
      expect(res.resonanceGained).toBe(30); // 20 + 10 A2 bonus
      expect(res.counterWindowTicks).toBe(msToTicks(1000));
      expect(res.hitStopMs).toBe(70);
    }

    // After active [18..39] fails
    for (const tick of [18, 39]) {
      const res = resolveIncomingHit({
        attack: NORMAL_ENEMY_ATTACK,
        incomingDamage: 30,
        incomingPoiseDamage: 16,
        defenderState: 'parry',
        defenderStateTick: tick,
        defenderGuarding: false,
        defenderStamina: 80,
        defenderPosition: { x: 0, y: 0, z: 0 },
        defenderFacingYawRad: 0,
        attackerPosition: { x: 0, y: 0, z: 2 },
        tuning,
      });
      expect(res.outcome).toBe('hit');
    }

    // Unblockable attack cannot be parried OR blocked
    const unblockableParry = resolveIncomingHit({
      attack: UNBLOCKABLE_ATTACK,
      incomingDamage: 40,
      incomingPoiseDamage: 35,
      defenderState: 'parry',
      defenderStateTick: 10,
      defenderGuarding: false,
      defenderStamina: 80,
      defenderPosition: { x: 0, y: 0, z: 0 },
      defenderFacingYawRad: 0,
      attackerPosition: { x: 0, y: 0, z: 2 },
      tuning,
    });
    expect(unblockableParry.outcome).toBe('hit');
    expect(unblockableParry.damageApplied).toBe(40);

    const unblockableGuard = resolveIncomingHit({
      attack: UNBLOCKABLE_ATTACK,
      incomingDamage: 40,
      incomingPoiseDamage: 35,
      defenderState: 'guard',
      defenderStateTick: 0,
      defenderGuarding: true,
      defenderStamina: 100,
      defenderPosition: { x: 0, y: 0, z: 0 },
      defenderFacingYawRad: 0,
      attackerPosition: { x: 0, y: 0, z: 2 },
      tuning,
    });
    expect(unblockableGuard.outcome).toBe('hit');
    expect(unblockableGuard.damageApplied).toBe(40);
  });

  it('tracks poise 2s reset, basic/elite/boss stagger durations (650/450/900ms), 8s cooldown immunity, and riposte eligibility', () => {
    const basicPoise = createPoiseTracker(
      50,
      tuning.combat.poise.basicStaggerMs,
      2000,
      8000,
      tuning,
    );
    const elitePoise = createPoiseTracker(
      80,
      tuning.combat.poise.eliteStaggerMs,
      2000,
      8000,
      tuning,
    );
    const bossPoise = createPoiseTracker(
      120,
      tuning.combat.poise.bossStaggerMs,
      2000,
      8000,
      tuning,
    );

    // Partial hit then 2000ms (120 ticks) gap resets poise
    const h1 = basicPoise.applyPoiseDamage(35, 10);
    expect(h1.staggerTriggered).toBe(false);
    expect(h1.accumulatedPoiseDamage).toBe(35);

    const afterReset = basicPoise.applyPoiseDamage(35, 10 + msToTicks(2000));
    expect(afterReset.resetDueToTimeout).toBe(true);
    expect(afterReset.staggerTriggered).toBe(false);
    expect(afterReset.accumulatedPoiseDamage).toBe(35);

    // Trigger basic stagger (650ms) and verify 8s cooldown immunity
    const staggerBasic = basicPoise.applyPoiseDamage(20, 140);
    expect(staggerBasic.staggerTriggered).toBe(true);
    expect(staggerBasic.staggerDurationMs).toBe(650);

    const duringCooldown = basicPoise.applyPoiseDamage(
      200,
      140 + staggerBasic.staggerDurationTicks + 10,
    );
    expect(duringCooldown.staggerTriggered).toBe(false);
    expect(duringCooldown.blockedByCooldown).toBe(true);

    const afterCooldown = basicPoise.applyPoiseDamage(
      60,
      140 + staggerBasic.staggerDurationTicks + msToTicks(8000),
    );
    expect(afterCooldown.blockedByCooldown).toBe(false);
    expect(afterCooldown.staggerTriggered).toBe(true);

    // Elite (450ms) & Boss (900ms) stagger durations
    expect(elitePoise.applyPoiseDamage(80, 1).staggerDurationMs).toBe(450);
    expect(bossPoise.applyPoiseDamage(120, 1).staggerDurationMs).toBe(900);

    // Riposte eligibility rules
    expect(isRiposteEligible(true, false, 0)).toBe(true); // staggered non-boss
    expect(isRiposteEligible(false, false, 15)).toBe(true); // parry counter non-boss
    expect(isRiposteEligible(false, true, 15)).toBe(true); // parry counter boss
    expect(isRiposteEligible(true, true, 0)).toBe(false); // staggered boss without counter
    expect(isRiposteEligible(false, false, 0)).toBe(false);
  });
});
