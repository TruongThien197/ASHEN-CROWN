import { describe, expect, it } from 'vitest';
import { FIXED_DT_MS, FIXED_DT_SEC, msToTicks } from '../../src/core/clock/simulation-clock';
import { loadValidatedData } from '../../src/data';
import type { CombatActorStepInput, HurtboxState } from '../../src/game/combat/combat-port';
import {
  buildAttackTimelineTicks,
  createCombatStateMachine,
} from '../../src/game/combat/combat-state-machine';
import {
  calculateDeterministicDamage,
  evaluateWeaponSweepHits,
} from '../../src/game/combat/damage-calculator';

const bundle = loadValidatedData().bundle;
const tuning = bundle.combatTuning;

function makeStepInput(
  tick: number,
  overrides: Partial<CombatActorStepInput> = {},
): CombatActorStepInput {
  return {
    tick,
    monotonicMs: tick * FIXED_DT_MS,
    moveMagnitude: 0,
    desiredMoveYawRad: null,
    sprintHeld: false,
    guardHeld: false,
    pressedActions: {},
    actorPosition: { x: 0, y: 0, z: 0 },
    lockOnTargetPosition: null,
    ...overrides,
  };
}

describe('M2-01 Combat Core State Machine, Timings, Sweeps & Deterministic Damage', () => {
  it('converts attack, dodge, parry, and heal timings via msToTicks within 1 tick of 01-GAME-DESIGN.md', () => {
    const sm = createCombatStateMachine();

    const expectedAttacks = [
      { id: 'player-light-1', startupMs: 180, activeMs: 110, recoveryMs: 260 },
      { id: 'player-light-2', startupMs: 180, activeMs: 110, recoveryMs: 260 },
      { id: 'player-light-3', startupMs: 180, activeMs: 110, recoveryMs: 260 },
      { id: 'player-heavy', startupMs: 420, activeMs: 150, recoveryMs: 520 },
      { id: 'player-riposte', startupMs: 200, activeMs: 120, recoveryMs: 400 },
    ] as const;

    for (const spec of expectedAttacks) {
      const atkDef = bundle.attacks.attacks.find((a) => a.id === spec.id)!;
      const timeline = buildAttackTimelineTicks(
        atkDef,
        tuning.combat.dodgeCancelRecoveryWindowMs,
        tuning.combat.comboInputWindowMs,
      );
      expect(timeline).toEqual(sm.getTimeline(spec.id));
      expect(Math.abs(timeline.startupTicks - msToTicks(spec.startupMs))).toBeLessThanOrEqual(1);
      expect(Math.abs(timeline.activeTicks - msToTicks(spec.activeMs))).toBeLessThanOrEqual(1);
      expect(Math.abs(timeline.recoveryTicks - msToTicks(spec.recoveryMs))).toBeLessThanOrEqual(1);
      expect(timeline.dodgeCancelWindowTicks).toBe(
        msToTicks(tuning.combat.dodgeCancelRecoveryWindowMs),
      );
      expect(timeline.comboInputWindowTicks).toBe(msToTicks(tuning.combat.comboInputWindowMs));
    }

    // Verify dodge (70/110/350ms), parry (90/180/360ms), and heal (250/100/450ms) state durations
    let tick = 1;
    let snap = sm.step(makeStepInput(tick, { pressedActions: { dodge: true } }));
    const expectedDodgeTotal =
      msToTicks(tuning.combat.dodge.startupMs) +
      msToTicks(tuning.combat.dodge.activeIframeMs) +
      msToTicks(tuning.combat.dodge.recoveryMs);
    expect(snap.state).toBe('dodge');
    expect(snap.stateTotalTicks).toBe(expectedDodgeTotal);

    let iframeTicks = 0;
    for (let i = 1; i < expectedDodgeTotal; i += 1) {
      tick += 1;
      snap = sm.step(makeStepInput(tick));
      if (snap.invulnerable) {
        iframeTicks += 1;
      }
    }
    expect(iframeTicks).toBe(msToTicks(tuning.combat.dodge.activeIframeMs));
    tick += 1;
    snap = sm.step(makeStepInput(tick));
    expect(snap.state).toBe('idle');

    // Parry
    tick += 1;
    snap = sm.step(makeStepInput(tick, { pressedActions: { parry: true } }));
    const expectedParryTotal =
      msToTicks(tuning.combat.parry.startupMs) +
      msToTicks(tuning.combat.parry.activeMs) +
      msToTicks(tuning.combat.parry.recoveryMs);
    expect(snap.state).toBe('parry');
    expect(snap.stateTotalTicks).toBe(expectedParryTotal);
    for (let i = 1; i <= expectedParryTotal; i += 1) {
      tick += 1;
      snap = sm.step(makeStepInput(tick));
    }
    expect(snap.state).toBe('idle');

    // Heal
    tick += 1;
    snap = sm.step(makeStepInput(tick, { pressedActions: { heal: true } }));
    const expectedHealTotal =
      msToTicks(tuning.combat.heal.startupMs) +
      msToTicks(tuning.combat.heal.activeMs) +
      msToTicks(tuning.combat.heal.recoveryMs);
    expect(snap.state).toBe('interact');
    expect(snap.stateTotalTicks).toBe(expectedHealTotal);
    for (let i = 1; i <= expectedHealTotal; i += 1) {
      tick += 1;
      snap = sm.step(makeStepInput(tick));
    }
    expect(snap.state).toBe('idle');
  });

  it('computes deterministic damage across weaponBase, STR, +0/+1/+2 upgrades, multipliers, defense, relicModifier, and min 1 with zero variance', () => {
    // Base +0 upgrade: (18 + 2*5 + 0) * 1.0 * (100/120) * 1.0 = 28 * 0.83333 = 23.33 -> 23
    const dmg0 = calculateDeterministicDamage(
      {
        weaponBaseDamage: 18,
        str: 5,
        weaponUpgradeLevel: 0,
        attackMultiplier: 1.0,
        targetDefense: 20,
      },
      tuning,
    );
    expect(dmg0).toBe(23);

    // +1 upgrade (+5): (18 + 2*5 + 5) * 1.25 * (100/125) * 1.1 = 33 * 1.25 * 0.8 * 1.1 = 36.3 -> 36
    const dmg1 = calculateDeterministicDamage(
      {
        weaponBaseDamage: 18,
        str: 5,
        weaponUpgradeLevel: 1,
        attackMultiplier: 1.25,
        targetDefense: 25,
        relicModifier: 1.1,
      },
      tuning,
    );
    expect(dmg1).toBe(36);

    // +2 upgrade (+10): (18 + 2*8 + 10) * 1.8 * (100/150) * 1.15 = 44 * 1.8 * (2/3) * 1.15 = 60.72 -> 61
    const dmg2 = calculateDeterministicDamage(
      {
        weaponBaseDamage: 18,
        str: 8,
        weaponUpgradeLevel: 2,
        attackMultiplier: 1.8,
        targetDefense: 50,
        relicModifier: 1.15,
      },
      tuning,
    );
    expect(dmg2).toBe(61);

    // Zero crit variance: repeated calls return identical result
    for (let i = 0; i < 10; i += 1) {
      expect(
        calculateDeterministicDamage(
          {
            weaponBaseDamage: 18,
            str: 8,
            weaponUpgradeLevel: 2,
            attackMultiplier: 1.8,
            targetDefense: 50,
            relicModifier: 1.15,
          },
          tuning,
        ),
      ).toBe(61);
    }

    // Extreme defense clamps to minimum 1
    expect(
      calculateDeterministicDamage(
        {
          weaponBaseDamage: 10,
          str: 0,
          weaponUpgradeLevel: 0,
          attackMultiplier: 0.5,
          targetDefense: 10_000,
        },
        tuning,
      ),
    ).toBe(1);

    // Zero-multiplier self-buff returns 0
    expect(
      calculateDeterministicDamage(
        {
          weaponBaseDamage: 18,
          str: 5,
          weaponUpgradeLevel: 1,
          attackMultiplier: 0,
          targetDefense: 10,
        },
        tuning,
      ),
    ).toBe(0);
  });

  it('evaluates swept blade intersections without tunneling, skips invulnerable/out-of-range targets, and enforces unique hits per attackInstanceId', () => {
    const hurtboxes: readonly HurtboxState[] = [
      {
        entityId: 'enemy-in-arc',
        faction: 'enemy',
        center: { x: 0, y: 1.0, z: 1.8 },
        radiusM: 0.35,
        halfHeightM: 0.55,
        invulnerable: false,
      },
      {
        entityId: 'enemy-invuln',
        faction: 'enemy',
        center: { x: 0.2, y: 1.0, z: 1.7 },
        radiusM: 0.35,
        halfHeightM: 0.55,
        invulnerable: true,
      },
      {
        entityId: 'enemy-far',
        faction: 'enemy',
        center: { x: 0, y: 1.0, z: 6.0 },
        radiusM: 0.35,
        halfHeightM: 0.55,
        invulnerable: false,
      },
      {
        entityId: 'player-hero',
        faction: 'player',
        center: { x: 0, y: 0.9, z: 0 },
        radiusM: 0.35,
        halfHeightM: 0.55,
        invulnerable: false,
      },
    ];

    // Sweep passes from left (-1.2, 1.0, 1.8) across to right (+1.2, 1.0, 1.8) over enemy-in-arc
    const sweepTick1 = {
      attackInstanceId: 'hero-atk-1',
      attackerId: 'player-hero',
      weaponId: 'sword-ashen',
      prevBase: { x: -0.6, y: 1.0, z: 1.0 },
      prevTip: { x: -1.4, y: 1.0, z: 1.8 },
      currBase: { x: 0.6, y: 1.0, z: 1.0 },
      currTip: { x: 1.4, y: 1.0, z: 1.8 },
      radiusM: 0.12,
    };

    const alreadyHit = new Set<string>();
    const res1 = evaluateWeaponSweepHits(sweepTick1, hurtboxes, alreadyHit, 'player');
    expect(res1.hits.map((h) => h.targetId)).toEqual(['enemy-in-arc']);
    expect(res1.skippedInvulnerableIds).toEqual(['enemy-invuln']);

    alreadyHit.add('enemy-in-arc');
    const res2 = evaluateWeaponSweepHits(sweepTick1, hurtboxes, alreadyHit, 'player');
    expect(res2.hits).toEqual([]);
    expect(res2.skippedAlreadyHitIds).toEqual(['enemy-in-arc']);

    // State machine recordHitLanded enforces unique hit per attackInstanceId
    const sm = createCombatStateMachine();
    expect(sm.recordHitLanded('enemy-in-arc', 10).reason).toBe('not-active');

    let tick = 1;
    sm.step(makeStepInput(tick, { pressedActions: { lightAttack: true } }));
    const tl = sm.getTimeline('player-light-1')!;
    for (let i = 0; i < tl.startupTicks; i += 1) {
      tick += 1;
      sm.step(makeStepInput(tick));
    }
    expect(sm.isAttackActive()).toBe(true);
    const firstInstId = sm.getSnapshot().attackInstanceId;

    const firstHit = sm.recordHitLanded('enemy-in-arc', 10, false);
    expect(firstHit.accepted).toBe(true);
    expect(firstHit.reason).toBe('ok');
    expect(firstHit.damage).toBeGreaterThan(0);

    // Same target in same attackInstanceId rejected as duplicate-target
    const dupHit = sm.recordHitLanded('enemy-in-arc', 10, false);
    expect(dupHit.accepted).toBe(false);
    expect(dupHit.reason).toBe('duplicate-target');
    expect(dupHit.damage).toBe(0);

    // Different target in same swing still accepted
    const secondTargetHit = sm.recordHitLanded('enemy-2', 10, false);
    expect(secondTargetHit.accepted).toBe(true);
    expect(secondTargetHit.attackInstanceId).toBe(firstInstId);
  });

  it('manages stamina spending, 450ms regen delay, 28/s regen, 12/s sprint drain, and insufficient stamina rejection', () => {
    const sm = createCombatStateMachine();
    const startStamina = sm.getSnapshot().stamina; // 100

    // Attack spends 16 stamina and sets 450ms regen delay
    let tick = 1;
    let snap = sm.step(makeStepInput(tick, { pressedActions: { lightAttack: true } }));
    expect(snap.stamina).toBe(startStamina - 16);
    expect(snap.staminaRegenDelayTicksRemaining).toBe(msToTicks(tuning.combat.staminaRegenDelayMs));

    // Run through attack (34 ticks total: 11+7+16) to return to idle
    const tl = sm.getTimeline('player-light-1')!;
    for (let i = 1; i <= tl.totalTicks; i += 1) {
      tick += 1;
      snap = sm.step(makeStepInput(tick));
    }
    expect(snap.state).toBe('idle');
    // Delay decrements during recovery/idle; once 0, stamina regenerates at 28/s
    for (let guard = 0; guard < 100 && snap.staminaRegenDelayTicksRemaining > 0; guard += 1) {
      const prevStam = snap.stamina;
      tick += 1;
      snap = sm.step(makeStepInput(tick));
      if (snap.staminaRegenDelayTicksRemaining > 0) {
        expect(snap.stamina).toBe(prevStam);
      }
    }
    expect(snap.staminaRegenDelayTicksRemaining).toBe(0);

    const beforeRegen = snap.stamina;
    tick += 1;
    snap = sm.step(makeStepInput(tick));
    expect(snap.stamina - beforeRegen).toBeCloseTo(
      tuning.combat.staminaRegenPerSec * FIXED_DT_SEC,
      5,
    );

    // Guard blocks stamina regeneration
    const whileGuardingBefore = snap.stamina;
    tick += 1;
    snap = sm.step(makeStepInput(tick, { guardHeld: true }));
    expect(snap.guarding).toBe(true);
    expect(snap.stamina).toBe(whileGuardingBefore);

    // Sprint drains 12/s
    const beforeSprint = snap.stamina;
    tick += 1;
    snap = sm.step(makeStepInput(tick, { moveMagnitude: 1, sprintHeld: true }));
    expect(snap.state).toBe('sprint');
    expect(beforeSprint - snap.stamina).toBeCloseTo(
      tuning.combat.sprintStaminaPerSec * FIXED_DT_SEC,
      5,
    );

    // Insufficient stamina rejects new heavy attack (cost 30) and dodge (cost 24)
    expect(sm.spendStamina(snap.stamina - 10)).toBe(true);
    expect(sm.getSnapshot().stamina).toBeCloseTo(10, 5);
    tick += 1;
    snap = sm.step(makeStepInput(tick, { pressedActions: { heavyAttack: true } }));
    expect(snap.state).toBe('idle');
    tick += 1;
    snap = sm.step(makeStepInput(tick, { pressedActions: { dodge: true } }));
    expect(snap.state).toBe('idle');
  });

  it('chains light-1 -> light-2 -> light-3 via 150ms buffer and allows dodge cancel ONLY in final 100ms of recovery', () => {
    const sm = createCombatStateMachine();
    const tl1 = sm.getTimeline('player-light-1')!;
    const tl2 = sm.getTimeline('player-light-2')!;
    let tick = 1;

    // Start light-1
    let snap = sm.step(makeStepInput(tick, { pressedActions: { lightAttack: true } }));
    expect(snap.activeAttackId).toBe('player-light-1');
    expect(snap.comboStep).toBe(1);

    // During startup and active, dodge press does NOT cancel immediately
    tick += 1;
    snap = sm.step(makeStepInput(tick, { pressedActions: { dodge: true } }));
    expect(snap.state).toBe('attack_startup');
    expect(snap.canDodgeCancel).toBe(false);

    // Advance until recovery tick 1 (early recovery — outside final 100ms = 6 ticks)
    for (let guard = 0; guard < 100 && snap.state !== 'attack_recovery'; guard += 1) {
      tick += 1;
      snap = sm.step(makeStepInput(tick));
    }
    expect(snap.state).toBe('attack_recovery');
    expect(snap.stateTick).toBe(1);
    expect(snap.canDodgeCancel).toBe(false);

    // Queue lightAttack inside 150ms (9 ticks) before recovery ends -> chains into light-2 cleanly
    const chainPressRecoveryTick = tl1.recoveryTicks - 4;
    for (let guard = 0; guard < 100 && snap.stateTick < chainPressRecoveryTick; guard += 1) {
      tick += 1;
      snap = sm.step(makeStepInput(tick));
    }
    expect(snap.canQueueCombo).toBe(true);
    tick += 1;
    snap = sm.step(makeStepInput(tick, { pressedActions: { lightAttack: true } }));
    expect(snap.pendingBufferedAction).toBe('lightAttack');

    for (let guard = 0; guard < 100 && snap.state === 'attack_recovery'; guard += 1) {
      tick += 1;
      snap = sm.step(makeStepInput(tick));
    }
    expect(snap.state).toBe('attack_startup');
    expect(snap.activeAttackId).toBe('player-light-2');
    expect(snap.comboStep).toBe(2);

    // Chain light-2 -> light-3
    for (let guard = 0; guard < 100 && snap.state !== 'attack_recovery'; guard += 1) {
      tick += 1;
      snap = sm.step(makeStepInput(tick));
    }
    expect(snap.state).toBe('attack_recovery');
    for (let guard = 0; guard < 100 && snap.stateTick < tl2.recoveryTicks - 3; guard += 1) {
      tick += 1;
      snap = sm.step(makeStepInput(tick));
    }
    tick += 1;
    snap = sm.step(makeStepInput(tick, { pressedActions: { lightAttack: true } }));
    for (let guard = 0; guard < 100 && snap.state === 'attack_recovery'; guard += 1) {
      tick += 1;
      snap = sm.step(makeStepInput(tick));
    }
    expect(snap.state).toBe('attack_startup');
    expect(snap.activeAttackId).toBe('player-light-3');
    expect(snap.comboStep).toBe(3);

    // On light-3: dodge NOT allowed during active or early recovery; allowed ONLY inside final 100ms (6 ticks)
    for (let guard = 0; guard < 100 && snap.state === 'attack_startup'; guard += 1) {
      tick += 1;
      snap = sm.step(makeStepInput(tick));
    }
    expect(snap.state).toBe('attack_active');
    tick += 1;
    snap = sm.step(makeStepInput(tick, { pressedActions: { dodge: true } }));
    expect(snap.state).toBe('attack_active');
    expect(snap.canDodgeCancel).toBe(false);

    for (let guard = 0; guard < 100 && snap.state !== 'attack_recovery'; guard += 1) {
      tick += 1;
      snap = sm.step(makeStepInput(tick));
    }
    expect(snap.state).toBe('attack_recovery');
    expect(snap.stateTick).toBe(1);
    expect(snap.canDodgeCancel).toBe(false);

    // Advance until canDodgeCancel becomes true (recovery tick 11: 16 - 11 = 5 < 6)
    for (
      let guard = 0;
      guard < 100 && snap.state === 'attack_recovery' && !snap.canDodgeCancel;
      guard += 1
    ) {
      tick += 1;
      snap = sm.step(makeStepInput(tick));
    }
    expect(snap.state).toBe('attack_recovery');
    expect(snap.canDodgeCancel).toBe(true);

    // Now inside final 100ms window: pressing dodge cancels immediately into dodge
    tick += 1;
    snap = sm.step(makeStepInput(tick, { pressedActions: { dodge: true } }));
    expect(snap.state).toBe('dodge');
  });

  it('applies <=25deg startup aim assist, locks direction at attack_active, manages resonance/stagger/death/hit-stop', () => {
    const sm = createCombatStateMachine({ initialYawRad: 0 });
    const maxAssistRad = (25 * Math.PI) / 180;

    // Target is 60 deg to the right -> startup aim assist clamps at <= 25 deg
    let tick = 1;
    const sixtyDegTarget = {
      x: Math.sin((60 * Math.PI) / 180) * 4,
      y: 0,
      z: Math.cos((60 * Math.PI) / 180) * 4,
    };
    let snap = sm.step(
      makeStepInput(tick, {
        pressedActions: { lightAttack: true },
        lockOnTargetPosition: sixtyDegTarget,
      }),
    );
    expect(snap.state).toBe('attack_startup');
    expect(snap.facingYawRad).toBeCloseTo(maxAssistRad, 5);
    expect(snap.lockedAttackYawRad).toBeNull();

    // Once attack_active begins, lockedAttackYawRad stays fixed even if target teleports 90 deg left
    for (let guard = 0; guard < 100 && snap.state === 'attack_startup'; guard += 1) {
      tick += 1;
      snap = sm.step(makeStepInput(tick, { lockOnTargetPosition: sixtyDegTarget }));
    }
    expect(snap.state).toBe('attack_active');
    const lockedYaw = snap.lockedAttackYawRad!;
    expect(lockedYaw).toBeCloseTo(maxAssistRad, 5);

    // HitStop freezes stateTick progression while preserving queued input
    sm.applyHitStop(55); // msToTicks(55) = 4
    expect(sm.getSnapshot().hitStopTicksRemaining).toBe(4);
    const frozenStateTick = sm.getSnapshot().stateTick;
    tick += 1;
    snap = sm.step(
      makeStepInput(tick, {
        pressedActions: { dodge: true },
        lockOnTargetPosition: { x: -5, y: 0, z: 0 },
      }),
    );
    expect(snap.stateTick).toBe(frozenStateTick);
    expect(snap.hitStopTicksRemaining).toBe(3);
    expect(snap.pendingBufferedAction).toBe('dodge');
    expect(snap.lockedAttackYawRad).toBeCloseTo(lockedYaw, 5);

    // Burn remaining hit-stop ticks, confirm locked yaw stayed fixed, and record hit + kill resonance (+5 + +10 = +15)
    for (let i = 0; i < 3; i += 1) {
      tick += 1;
      snap = sm.step(makeStepInput(tick, { lockOnTargetPosition: { x: -5, y: 0, z: 0 } }));
    }
    expect(snap.hitStopTicksRemaining).toBe(0);
    expect(snap.lockedAttackYawRad).toBeCloseTo(lockedYaw, 5);

    const killHit = sm.recordHitLanded('enemy-a', 10, true);
    expect(killHit.accepted).toBe(true);
    expect(killHit.resonanceGained).toBe(15);
    expect(sm.getSnapshot().resonance).toBe(15);

    // Resonance caps at 100
    expect(sm.grantResonance(200)).toBe(85);
    expect(sm.getSnapshot().resonance).toBe(100);

    // Stagger interrupts active attack and clears input buffer
    sm.triggerStagger(650);
    snap = sm.getSnapshot();
    expect(snap.state).toBe('stagger');
    expect(snap.activeAttackId).toBeNull();
    expect(snap.pendingBufferedAction).toBeNull();
    expect(snap.stateTotalTicks).toBe(msToTicks(650));

    // Death interrupts stagger, zeroes hp & resonance, clears buffer, and ignores step inputs until shrine rest
    sm.triggerDeath();
    snap = sm.getSnapshot();
    expect(snap.state).toBe('dead');
    expect(snap.hp).toBe(0);
    expect(snap.resonance).toBe(0);

    tick += 1;
    snap = sm.step(makeStepInput(tick, { pressedActions: { lightAttack: true } }));
    expect(snap.state).toBe('dead');
    expect(snap.pendingBufferedAction).toBeNull();

    // Shrine rest restores HP, stamina, idle state, and keeps resonance 0
    sm.resetOnShrineRest();
    snap = sm.getSnapshot();
    expect(snap.state).toBe('idle');
    expect(snap.hp).toBe(snap.maxHp);
    expect(snap.stamina).toBe(snap.maxStamina);
    expect(snap.resonance).toBe(0);
  });
});
