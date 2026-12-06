import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { FIXED_DT_MS, msToTicks } from '../../src/core/clock/simulation-clock';
import { createIndexedDbSaveRepository } from '../../src/core/save/indexeddb-save-repository';
import { SAVE_SCHEMA_VERSION, type SavePayload } from '../../src/core/save/save-port';
import { loadValidatedData } from '../../src/data';
import { createBossStateMachine } from '../../src/game/ai/boss-state-machine';
import { createCombatStateMachine } from '../../src/game/combat/combat-state-machine';
import { calculateDeterministicDamage } from '../../src/game/combat/damage-calculator';
import { createDeathCheckpointController } from '../../src/game/rpg/death-and-checkpoint';
import { createGameSession } from '../../src/game/rpg/game-session';
import { createInventoryEquipmentController } from '../../src/game/rpg/inventory-and-equipment';
import {
  HERO_ATTRIBUTE_IDS,
  createProgressionSkillsController,
} from '../../src/game/rpg/progression-and-skills';
import { createShortcutController } from '../../src/game/world/shortcuts';
import { createShrineController } from '../../src/game/world/shrines';

const bundle = loadValidatedData().bundle;

function makeLegacyPayloadWithoutWill(sequence: number): Omit<SavePayload, 'checksum'> {
  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    sequence,
    savedAt: `2026-12-06T08:00:0${sequence}Z`,
    checkpointId: 'shrine-village',
    level: 2,
    stats: { vit: 1, end: 0, str: 0 },
    points: 1,
    skills: [],
    ownedItems: {
      'sword-ashen': 1,
      'shield-iron': 1,
      'helm-ashen': 1,
      'chest-ashen': 1,
      'greaves-ashen': 1,
      'cloak-ashen': 1,
      'flask-ember': 3,
      'relic-warden': 0,
      'relic-cinder': 0,
      'balm-ash': 0,
    },
    equipped: {
      weapon: 'sword-ashen',
      shield: 'shield-iron',
      helm: 'helm-ashen',
      chest: 'chest-ashen',
      greaves: 'greaves-ashen',
      cloak: 'cloak-ashen',
      relic: null,
    },
    upgrade: 0,
    cinders: 75,
    droppedCinders: null,
    flags: { 'shrine:shrine-village': true },
    settingsVersion: 1,
  };
}

function runAshenStrikeDamage(
  combatStats: ReturnType<
    ReturnType<typeof createProgressionSkillsController>['toCombatStatsProfile']
  >,
): number {
  const sm = createCombatStateMachine({
    attacks: bundle.attacks,
    skills: bundle.skills,
    items: bundle.items,
    tuning: bundle.combatTuning,
    initialStats: combatStats,
  });
  sm.grantResonance(100);

  let tick = 1;
  let snap = sm.step({
    tick,
    monotonicMs: tick * FIXED_DT_MS,
    moveMagnitude: 0,
    desiredMoveYawRad: null,
    sprintHeld: false,
    guardHeld: false,
    pressedActions: { skill1: true },
    actorPosition: { x: 0, y: 0, z: 0 },
    lockOnTargetPosition: null,
  });

  const maxTicks =
    msToTicks(bundle.attacks.attacks.find((a) => a.id === 'player-ashen-strike')!.startupMs) + 5;
  for (let i = 0; i < maxTicks && snap.state !== 'attack_active'; i += 1) {
    tick += 1;
    snap = sm.step({
      tick,
      monotonicMs: tick * FIXED_DT_MS,
      moveMagnitude: 0,
      desiredMoveYawRad: null,
      sprintHeld: false,
      guardHeld: false,
      pressedActions: {},
      actorPosition: { x: 0, y: 0, z: 0 },
      lockOnTargetPosition: null,
    });
  }

  expect(snap.state).toBe('attack_active');
  const hitRes = sm.recordHitLanded('dummy-enemy', 0, false);
  expect(hitRes.accepted).toBe(true);
  return hitRes.damage;
}

describe('M8 Gate 2 Surgical Repairs — WILL Scaling, Save Compat, Ember Shield & Combat Gating', () => {
  it('supports WILL attribute level-up, SavePayload A/B round-trip + legacy stats without will, and skillDamagePerWill scaling', async () => {
    expect(HERO_ATTRIBUTE_IDS).toContain('will');

    const inv = createInventoryEquipmentController({ items: bundle.items });
    const prog = createProgressionSkillsController({
      skills: bundle.skills,
      tuning: bundle.combatTuning,
      initialCinders: 500,
    });

    // Level 1 -> 2 ('will'), 2 -> 3 ('will'), unlock skill-v1 -> skill-v4 ('ashen-strike')
    const lv1 = prog.levelUp('will');
    const lv2 = prog.levelUp('will');
    expect(lv1.ok).toBe(true);
    expect(lv2.ok).toBe(true);
    expect(prog.getStats()).toEqual({ vit: 0, end: 0, str: 0, will: 2 });
    expect(prog.unlockSkillNode('skill-v1').ok).toBe(true);
    expect(prog.unlockSkillNode('skill-v4').ok).toBe(true);

    const equipMods = inv.getEquipmentModifiers();
    const withWillProfile = prog.toCombatStatsProfile(equipMods);
    expect(withWillProfile.will).toBe(2);

    const zeroWillProfile = { ...withWillProfile, will: 0 };
    const dmgZeroWill = runAshenStrikeDamage(zeroWillProfile);
    const dmgTwoWill = runAshenStrikeDamage(withWillProfile);

    // skillDamagePerWill = 0.06 -> WILL=2 yields 1.12x skill damage over WILL=0
    const ashenStrikeAtk = bundle.attacks.attacks.find((a) => a.id === 'player-ashen-strike')!;
    const expectedDmgTwoWill = calculateDeterministicDamage(
      {
        weaponBaseDamage: equipMods.baseWeaponDamage,
        str: withWillProfile.str,
        weaponUpgradeLevel: withWillProfile.weaponUpgradeLevel,
        attackMultiplier: ashenStrikeAtk.damageMultiplier,
        targetDefense: 0,
        relicModifier: withWillProfile.relicDamageMultiplier ?? 1,
        skillBonusMultiplier: 1 + bundle.combatTuning.hero.skillDamagePerWill * 2,
      },
      bundle.combatTuning,
    );
    expect(dmgTwoWill).toBeGreaterThan(dmgZeroWill);
    expect(dmgTwoWill).toBe(expectedDmgTwoWill);

    // IndexedDB A/B save round-trip preserves stats.will AND validates legacy payloads without stats.will
    const idb = new IDBFactory();
    const repo = createIndexedDbSaveRepository({ indexedDB: idb, dbName: 'm8-gate2-will-save' });
    try {
      const shrines = createShrineController({ region: bundle.region });
      const shortcuts = createShortcutController({ region: bundle.region });
      const deathA = createDeathCheckpointController({
        inventory: inv,
        progression: prog,
        shrines,
        shortcuts,
        region: bundle.region,
        questCatalog: bundle.quests,
        tuning: bundle.combatTuning,
      });

      const payloadWithWill = deathA.buildSavePayload({ sequence: 1 });
      expect(payloadWithWill.stats.will).toBe(2);
      expect((await repo.saveAtomic(payloadWithWill)).ok).toBe(true);

      const loadedWill = await repo.loadLatest();
      expect(loadedWill.ok).toBe(true);
      expect(loadedWill.payload?.stats.will).toBe(2);

      const progRestored = createProgressionSkillsController({
        skills: bundle.skills,
        tuning: bundle.combatTuning,
      });
      const deathB = createDeathCheckpointController({
        inventory: createInventoryEquipmentController({ items: bundle.items }),
        progression: progRestored,
        shrines: createShrineController({ region: bundle.region }),
        shortcuts: createShortcutController({ region: bundle.region }),
        region: bundle.region,
        questCatalog: bundle.quests,
        tuning: bundle.combatTuning,
      });
      deathB.applySavePayload(loadedWill.payload!);
      expect(progRestored.getStats()).toEqual({ vit: 0, end: 0, str: 0, will: 2 });

      // Backward compatibility: legacy payload without stats.will loads cleanly and restores will=0
      expect((await repo.saveAtomic(makeLegacyPayloadWithoutWill(2))).ok).toBe(true);
      const loadedLegacy = await repo.loadLatest();
      expect(loadedLegacy.ok).toBe(true);
      expect(loadedLegacy.payload?.stats.will).toBeUndefined();
      deathB.applySavePayload(loadedLegacy.payload!);
      expect(progRestored.getStats()).toEqual({ vit: 1, end: 0, str: 0, will: 0 });
    } finally {
      repo.close();
    }
  });

  it('exposes exact emberShieldAbsorbConsumed from BossStateMachine.evaluateAttackHit', () => {
    const boss = createBossStateMachine({
      seed: 602,
      enemies: bundle.enemies,
      attacks: bundle.attacks,
      region: bundle.region,
      tuning: bundle.combatTuning,
      dormantUntilArenaEntry: false,
    });

    const arenaCenter = boss.getSnapshot().arenaCenter;
    const closePlayerPos = {
      x: arenaCenter.x,
      y: arenaCenter.y,
      z: arenaCenter.z + 2.0,
    };

    // Before active frames: emberShieldAbsorbConsumed must be 0
    const inactiveEval = boss.evaluateAttackHit({
      tick: 1,
      playerPosition: closePlayerPos,
      emberShieldAbsorbRemaining: 35,
    });
    expect(inactiveEval.reason).toBe('not-active');
    expect(inactiveEval.emberShieldAbsorbConsumed).toBe(0);

    // Advance until boss enters an active swing with rawDamage <= 35 (e.g. boss-sweep 32 or boss-shield-bash 30)
    let tick = 1;
    let absorbedEval: ReturnType<typeof boss.evaluateAttackHit> | null = null;
    for (let i = 0; i < 400; i += 1) {
      tick += 1;
      const snap = boss.step({
        tick,
        playerPosition: closePlayerPos,
        playerAlive: true,
      });
      if (snap.state === 'active' && snap.attackIntent.attackId !== 'boss-overhead') {
        absorbedEval = boss.evaluateAttackHit({
          tick,
          playerPosition: closePlayerPos,
          playerState: 'idle',
          playerGuarding: false,
          emberShieldAbsorbRemaining: 35,
        });
        break;
      }
    }

    expect(absorbedEval).not.toBeNull();
    expect(absorbedEval!.reason).toBe('resolved');
    expect(absorbedEval!.damageApplied).toBe(0);
    expect(absorbedEval!.hit).toBe(false);
    expect(absorbedEval!.emberShieldAbsorbConsumed).toBeGreaterThan(0);
    expect(absorbedEval!.emberShieldAbsorbConsumed).toBeLessThanOrEqual(35);
  });

  it('grants hpPerVit HP only on VIT level-up and keeps consumables usable while equipment is gated in combat', () => {
    const session = createGameSession({ initialScreen: 'hud' });
    const ctrls = session.getControllers();
    ctrls.progression.addCinders(300);
    ctrls.inventory.acquireItem('balm-ash', 1, 'pickup-woods-balm');
    session.openShrine('shrine-village');
    session.updateHudRuntime({ hp: 50 });

    // STR and WILL level-ups must not increase current HP
    expect(session.commands.levelUpAttribute('str')).toBe(true);
    expect(session.getSnapshot().hud.hp).toBe(50);
    expect(session.commands.levelUpAttribute('will')).toBe(true);
    expect(session.getSnapshot().hud.hp).toBe(50);

    // VIT level-up grants hpPerVit (12)
    expect(session.commands.levelUpAttribute('vit')).toBe(true);
    expect(session.getSnapshot().hud.hp).toBe(50 + bundle.combatTuning.hero.hpPerVit);

    // Consumable balm remains usable in active combat
    session.updateHudRuntime({ inActiveCombat: true });
    expect(session.commands.equipOrUseItem('balm-ash')).toBe(true);
    expect(session.getSnapshot().hud.hp).toBe(
      50 + bundle.combatTuning.hero.hpPerVit + bundle.combatTuning.combat.heal.balmHealAmount,
    );
  });

  it('computes totalSkillDamagePct combining WILL and skill-a4 without double-counting in toCombatStatsProfile()', () => {
    const inv = createInventoryEquipmentController({ items: bundle.items });
    const prog = createProgressionSkillsController({
      skills: bundle.skills,
      tuning: bundle.combatTuning,
      initialCinders: 1000,
    });
    const equipMods = inv.getEquipmentModifiers();

    // 1 WILL + 0 passive -> totalSkillDamagePct = 6, skillDamageBonusPct = 0
    expect(prog.levelUp('will').ok).toBe(true);
    let derived = prog.getDerivedStats(equipMods);
    let combatProfile = prog.toCombatStatsProfile(equipMods);
    expect(derived.skillDamagePct).toBe(0);
    expect(derived.totalSkillDamagePct).toBe(6);
    expect(combatProfile.will).toBe(1);
    expect(combatProfile.skillDamageBonusPct).toBe(0);

    // Gain 3 more points to unlock skill-a1 -> skill-a2 -> skill-a3 -> skill-a4 (+10% passive)
    expect(prog.levelUp('str').ok).toBe(true);
    expect(prog.levelUp('str').ok).toBe(true);
    expect(prog.levelUp('str').ok).toBe(true);
    expect(prog.unlockSkillNode('skill-a1').ok).toBe(true);
    expect(prog.unlockSkillNode('skill-a2').ok).toBe(true);
    expect(prog.unlockSkillNode('skill-a3').ok).toBe(true);
    expect(prog.unlockSkillNode('skill-a4').ok).toBe(true);

    derived = prog.getDerivedStats(equipMods);
    combatProfile = prog.toCombatStatsProfile(equipMods);
    expect(derived.skillDamagePct).toBe(10);
    expect(derived.totalSkillDamagePct).toBe(17);
    expect(combatProfile.will).toBe(1);
    expect(combatProfile.skillDamageBonusPct).toBe(10);
  });
});
