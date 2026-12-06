import { describe, expect, it } from 'vitest';
import {
  ASH_BALM_ITEM_ID,
  EMBER_FLASK_ITEM_ID,
  EQUIPMENT_SLOTS,
  createInventoryEquipmentController,
} from '../../src/game/rpg/inventory-and-equipment';
import { createProgressionSkillsController } from '../../src/game/rpg/progression-and-skills';

describe('M5-01 RPG Economy: Inventory, Equipment, Progression, 12-Node Skill DAG & Weapon Upgrades', () => {
  it('defines exact 10 items and initializes the full starter loadout + 3 Ember Flask charges', () => {
    const inv = createInventoryEquipmentController();
    const defs = inv.getAllItemDefinitions();
    expect(defs).toHaveLength(10);
    expect(defs.map((d) => d.id)).toEqual([
      'sword-ashen',
      'shield-iron',
      'helm-ashen',
      'chest-ashen',
      'greaves-ashen',
      'cloak-ashen',
      'flask-ember',
      'relic-warden',
      'relic-cinder',
      'balm-ash',
    ]);

    expect(inv.getEquippedSlots()).toEqual({
      weapon: 'sword-ashen',
      shield: 'shield-iron',
      helm: 'helm-ashen',
      chest: 'chest-ashen',
      greaves: 'greaves-ashen',
      cloak: 'cloak-ashen',
      relic: null,
    });
    expect(inv.getOwnedQuantity(EMBER_FLASK_ITEM_ID)).toBe(3);
    expect(inv.getOwnedQuantity(ASH_BALM_ITEM_ID)).toBe(0);
    expect(inv.isOwned('relic-warden')).toBe(false);
    expect(inv.isOwned('relic-cinder')).toBe(false);

    expect(inv.getEquipmentModifiers()).toEqual({
      baseWeaponDamage: 18,
      defense: 25,
      damageMultiplier: 1,
      guardDamageReduction: 0.8,
      guardArcDeg: 60,
    });
  });

  it('enforces acquisitionSourceId deduplication, maxStack caps, and balm/flask consumption rules', () => {
    const inv = createInventoryEquipmentController();

    const invalidQty = inv.acquireItem(ASH_BALM_ITEM_ID, 0, 'pickup-balm-zero');
    expect(invalidQty.ok).toBe(false);
    if (!invalidQty.ok) {
      expect(invalidQty.reason).toBe('INVALID_QUANTITY');
    }

    const firstRelic = inv.acquireItem('relic-warden', 1, 'pickup-chapel-warden-relic');
    expect(firstRelic.ok).toBe(true);
    expect(inv.getOwnedQuantity('relic-warden')).toBe(1);

    const dupRelic = inv.acquireItem('relic-warden', 1, 'pickup-chapel-warden-relic');
    expect(dupRelic.ok).toBe(false);
    if (!dupRelic.ok) {
      expect(dupRelic.reason).toBe('DUPLICATE_ACQUISITION_SOURCE');
    }
    expect(inv.getOwnedQuantity('relic-warden')).toBe(1);

    // Even from another source, maxStack=1 caps relic-warden at 1
    const stackCapRelic = inv.acquireItem('relic-warden', 1, 'another-source');
    expect(stackCapRelic.ok).toBe(false);
    if (!stackCapRelic.ok) {
      expect(stackCapRelic.reason).toBe('MAX_STACK_REACHED');
    }

    // Empty balm rejects cleanly
    const emptyBalm = inv.consumeBalm();
    expect(emptyBalm.ok).toBe(false);
    if (!emptyBalm.ok) {
      expect(emptyBalm.reason).toBe('OUT_OF_STOCK');
    }

    // Balm caps at maxStack === 2
    expect(inv.acquireItem(ASH_BALM_ITEM_ID, 1, 'balm-1').ok).toBe(true);
    expect(inv.acquireItem(ASH_BALM_ITEM_ID, 1, 'balm-2').ok).toBe(true);
    const overBalm = inv.acquireItem(ASH_BALM_ITEM_ID, 1, 'balm-3');
    expect(overBalm.ok).toBe(false);
    if (!overBalm.ok) {
      expect(overBalm.reason).toBe('MAX_STACK_REACHED');
    }
    expect(inv.getOwnedQuantity(ASH_BALM_ITEM_ID)).toBe(2);

    const used1 = inv.consumeBalm();
    expect(used1.ok).toBe(true);
    if (used1.ok) {
      expect(used1.healAmount).toBe(25);
      expect(used1.remainingQuantity).toBe(1);
    }
    const used2 = inv.consumeBalm();
    expect(used2.ok).toBe(true);
    if (used2.ok) {
      expect(used2.remainingQuantity).toBe(0);
    }
    const used3 = inv.consumeBalm();
    expect(used3.ok).toBe(false);
    if (!used3.ok) {
      expect(used3.reason).toBe('OUT_OF_STOCK');
    }

    // Flask charge spend & shrine refill
    expect(inv.consumeFlaskCharge().ok).toBe(true);
    expect(inv.getOwnedQuantity(EMBER_FLASK_ITEM_ID)).toBe(2);
    expect(inv.refillFlask()).toBe(3);
    expect(inv.getOwnedQuantity(EMBER_FLASK_ITEM_ID)).toBe(3);
  });

  it('handles relic equip/unequip, protects starter slots from unequip, and round-trips inventory state', () => {
    const inv = createInventoryEquipmentController();

    const unowned = inv.equipItem('relic-warden');
    expect(unowned.ok).toBe(false);
    if (!unowned.ok) {
      expect(unowned.reason).toBe('NOT_OWNED');
    }

    const nonEquippable = inv.equipItem(ASH_BALM_ITEM_ID);
    expect(nonEquippable.ok).toBe(false);
    if (!nonEquippable.ok) {
      expect(nonEquippable.reason).toBe('NOT_EQUIPPABLE');
    }

    const unknown = inv.equipItem('non-existent-item');
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) {
      expect(unknown.reason).toBe('UNKNOWN_ITEM');
    }

    const emptyRelicUnequip = inv.unequipSlot('relic');
    expect(emptyRelicUnequip.ok).toBe(false);
    if (!emptyRelicUnequip.ok) {
      expect(emptyRelicUnequip.reason).toBe('ALREADY_EMPTY');
    }

    for (const slot of EQUIPMENT_SLOTS) {
      if (slot === 'relic') continue;
      const locked = inv.unequipSlot(slot);
      expect(locked.ok).toBe(false);
      if (!locked.ok) {
        expect(locked.reason).toBe('SLOT_LOCKED_STARTER');
      }
    }

    inv.acquireItem('relic-warden', 1, 'src-warden');
    inv.acquireItem('relic-cinder', 1, 'src-cinder');

    const equipWarden = inv.equipItem('relic-warden');
    expect(equipWarden.ok).toBe(true);
    if (equipWarden.ok) {
      expect(equipWarden.slot).toBe('relic');
      expect(equipWarden.previousItemId).toBeNull();
      expect(equipWarden.modifiers.defense).toBe(30);
      expect(equipWarden.modifiers.damageMultiplier).toBe(1);
    }

    const equipCinder = inv.equipItem('relic-cinder');
    expect(equipCinder.ok).toBe(true);
    if (equipCinder.ok) {
      expect(equipCinder.previousItemId).toBe('relic-warden');
      expect(equipCinder.modifiers.defense).toBe(25);
      expect(equipCinder.modifiers.damageMultiplier).toBe(1.08);
    }

    const saved = inv.exportState();
    const restored = createInventoryEquipmentController();
    restored.restoreState(saved.ownedItems, saved.equipped, saved.collectedSourceIds);
    expect(restored.getEquippedItemId('relic')).toBe('relic-cinder');
    expect(restored.getEquipmentModifiers().damageMultiplier).toBe(1.08);
    expect(restored.hasCollectedSource('src-warden')).toBe(true);
    expect(restored.hasCollectedSource('src-cinder')).toBe(true);

    const unequipRelic = restored.unequipSlot('relic');
    expect(unequipRelic.ok).toBe(true);
    if (unequipRelic.ok) {
      expect(unequipRelic.removedItemId).toBe('relic-cinder');
      expect(unequipRelic.modifiers.damageMultiplier).toBe(1);
    }
    expect(restored.getEquippedItemId('relic')).toBeNull();
  });

  it('rejects invalid cinder mutations and enforces exact level 1..8 cost curve (40..160)', () => {
    const prog = createProgressionSkillsController();
    expect(prog.getLevel()).toBe(1);
    expect(prog.getCinders()).toBe(0);
    expect(prog.getSkillPoints()).toBe(0);
    expect(prog.getNextLevelCost()).toBe(40);

    for (const badAmount of [-10, Number.NaN, Number.POSITIVE_INFINITY, 1.5]) {
      const addRes = prog.addCinders(badAmount);
      expect(addRes.ok).toBe(false);
      if (!addRes.ok) expect(addRes.reason).toBe('INVALID_AMOUNT');
      const spendRes = prog.spendCinders(badAmount);
      expect(spendRes.ok).toBe(false);
      if (!spendRes.ok) expect(spendRes.reason).toBe('INVALID_AMOUNT');
    }
    expect(prog.spendCinders(0).ok).toBe(false);
    expect(prog.getCinders()).toBe(0);

    const insufficientSpend = prog.spendCinders(1);
    expect(insufficientSpend.ok).toBe(false);
    if (!insufficientSpend.ok) {
      expect(insufficientSpend.reason).toBe('INSUFFICIENT_CINDERS');
    }
    expect(prog.getCinders()).toBe(0);

    // Level 1 -> 8 curve: 40, 60, 80, 100, 120, 140, 160 (total 700)
    expect(prog.addCinders(700).ok).toBe(true);
    const expectedCosts = [40, 60, 80, 100, 120, 140, 160];
    const attrRotation: readonly ('vit' | 'end' | 'str')[] = [
      'vit',
      'end',
      'str',
      'vit',
      'end',
      'str',
      'str',
    ];

    for (let idx = 0; idx < expectedCosts.length; idx += 1) {
      const expectedCost = expectedCosts[idx]!;
      expect(prog.getNextLevelCost()).toBe(expectedCost);
      const res = prog.levelUp(attrRotation[idx]!);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.costCinders).toBe(expectedCost);
        expect(res.previousLevel).toBe(idx + 1);
        expect(res.newLevel).toBe(idx + 2);
      }
    }

    expect(prog.getLevel()).toBe(8);
    expect(prog.getCinders()).toBe(0);
    expect(prog.getSkillPoints()).toBe(7);
    expect(prog.getStats()).toEqual({ vit: 2, end: 2, str: 3, will: 0 });
    expect(prog.getNextLevelCost()).toBeNull();

    const overMax = prog.levelUp('vit');
    expect(overMax.ok).toBe(false);
    if (!overMax.ok) {
      expect(overMax.reason).toBe('MAX_LEVEL_REACHED');
      expect(overMax.costCinders).toBeNull();
    }
  });

  it('enforces the 12-node skill DAG prerequisites, active skill unlocks, and Smith +0..+2 upgrades', () => {
    const inv = createInventoryEquipmentController();
    const prog = createProgressionSkillsController({ initialCinders: 1000 });

    expect(prog.getAllSkillNodes()).toHaveLength(12);
    expect(prog.getUnlockedActiveSkills()).toEqual([]);

    // No skill points yet
    const noPts = prog.unlockSkillNode('skill-v1');
    expect(noPts.ok).toBe(false);
    if (!noPts.ok) {
      expect(noPts.reason).toBe('INSUFFICIENT_SKILL_POINTS');
    }

    // Grant 7 skill points via leveling 1 -> 8
    for (let i = 0; i < 7; i += 1) {
      expect(prog.levelUp(i % 2 === 0 ? 'vit' : 'str').ok).toBe(true);
    }
    expect(prog.getSkillPoints()).toBe(7);

    // Reject children before root prerequisites
    for (const blockedId of ['skill-v2', 'skill-v4', 'skill-w2', 'skill-w4', 'skill-a2']) {
      const res = prog.unlockSkillNode(blockedId);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.reason).toBe('MISSING_PREREQUISITE');
      }
    }
    expect(prog.getUnlockedActiveSkills()).toEqual([]);

    // Unlock Vanguard root -> Ashen Strike ONLY unlocks via skill-v4
    expect(prog.unlockSkillNode('skill-v1').ok).toBe(true);
    expect(prog.getUnlockedActiveSkills()).toEqual([]);

    const dupUnlock = prog.unlockSkillNode('skill-v1');
    expect(dupUnlock.ok).toBe(false);
    if (!dupUnlock.ok) expect(dupUnlock.reason).toBe('ALREADY_UNLOCKED');

    expect(prog.unlockSkillNode('skill-v4').ok).toBe(true);
    expect(prog.getUnlockedActiveSkills()).toEqual(['ashen-strike']);

    // Unlock Warden root -> Kindled Draught (+8 heal) + Fleet Step (-3 dodge stamina) + Ember Shield (skill-w4)
    expect(prog.unlockSkillNode('skill-w1').ok).toBe(true);
    expect(prog.unlockSkillNode('skill-w2').ok).toBe(true);
    expect(prog.unlockSkillNode('skill-w3').ok).toBe(true);
    expect(prog.getUnlockedActiveSkills()).toEqual(['ashen-strike']);
    expect(prog.unlockSkillNode('skill-w4').ok).toBe(true);
    expect(prog.getUnlockedActiveSkills()).toEqual(['ashen-strike', 'ember-shield']);

    // Unlock Ashbound root
    expect(prog.unlockSkillNode('skill-a1').ok).toBe(true);
    expect(prog.getSkillPoints()).toBe(0);

    // Smith +0 -> +1 -> +2 upgrades (60 Cinders +5 dmg, 100 Cinders +10 dmg)
    expect(prog.getUpgradeLevel()).toBe(0);
    expect(prog.getWeaponUpgradeBonusDamage()).toBe(0);
    expect(prog.getNextUpgradeCost()).toBe(60);

    const plus1 = prog.upgradeWeapon();
    expect(plus1.ok).toBe(true);
    if (plus1.ok) {
      expect(plus1.previousUpgrade).toBe(0);
      expect(plus1.newUpgrade).toBe(1);
      expect(plus1.costCinders).toBe(60);
      expect(plus1.bonusDamage).toBe(5);
    }

    expect(prog.getNextUpgradeCost()).toBe(100);
    const plus2 = prog.upgradeWeapon();
    expect(plus2.ok).toBe(true);
    if (plus2.ok) {
      expect(plus2.previousUpgrade).toBe(1);
      expect(plus2.newUpgrade).toBe(2);
      expect(plus2.costCinders).toBe(100);
      expect(plus2.bonusDamage).toBe(10);
    }
    expect(prog.getNextUpgradeCost()).toBeNull();

    const plus3 = prog.upgradeWeapon();
    expect(plus3.ok).toBe(false);
    if (!plus3.ok) {
      expect(plus3.reason).toBe('MAX_UPGRADE_REACHED');
      expect(plus3.costCinders).toBeNull();
    }

    // Derived stats & CombatStatsProfile check
    inv.acquireItem('relic-cinder', 1, 'quest-side-echo-reward');
    inv.equipItem('relic-cinder');
    const equipMods = inv.getEquipmentModifiers();
    const derived = prog.getDerivedStats(equipMods);

    expect(derived.maxHp).toBe(100 + 4 * 12); // 4 vit levels = 148
    expect(derived.maxStamina).toBe(100); // 0 end levels
    expect(derived.effectiveWeaponPower).toBe(18 + 3 * 2 + 10); // 18 + 6 str + 10 (+2) = 34
    expect(derived.flaskHealAmount).toBe(45 + 8);
    expect(derived.balmHealAmount).toBe(25 + 8);
    expect(derived.dodgeStaminaCost).toBe(24 - 3);
    expect(derived.guardStaminaCostReductionPct).toBe(10);
    expect(derived.resonanceOnHitFlat).toBe(2);
    expect(derived.relicDamageMultiplier).toBe(1.08);
    expect(derived.unlockedActiveSkills).toEqual(['ashen-strike', 'ember-shield']);

    const combatProfile = prog.toCombatStatsProfile(equipMods);
    expect(combatProfile.weaponUpgradeLevel).toBe(2);
    expect(combatProfile.unlockedSkills).toEqual(['ashen-strike', 'ember-shield']);
    expect(combatProfile.relicDamageMultiplier).toBe(1.08);

    // exportState / restoreState round-trip (plus rejecting orphaned child skill node)
    const exported = prog.exportState();
    const restored = createProgressionSkillsController();
    restored.restoreState({
      ...exported,
      skills: [...exported.skills, 'skill-a3'], // orphan without skill-a2 must be filtered out
    });
    expect(restored.exportState()).toEqual(exported);
    expect(restored.isSkillNodeUnlocked('skill-a3')).toBe(false);
    expect(restored.getDerivedStats(equipMods)).toEqual(derived);

    // Insufficient cinders upgrade guard
    const brokeProg = createProgressionSkillsController({ initialCinders: 59 });
    const failUpgrade = brokeProg.upgradeWeapon();
    expect(failUpgrade.ok).toBe(false);
    if (!failUpgrade.ok) {
      expect(failUpgrade.reason).toBe('INSUFFICIENT_CINDERS');
      expect(failUpgrade.costCinders).toBe(60);
    }
  });
});
