import {
  loadValidatedData,
  type ActiveSkillDefinition,
  type CombatTuningCatalog,
  type SkillNodeDefinition,
  type SkillsCatalog,
} from '../../data';
import type { CombatStatsProfile } from '../combat/combat-port';
import type { EquipmentModifiers } from './inventory-and-equipment';

export type HeroAttributeId = 'vit' | 'end' | 'str' | 'will';
export type ActiveSkillId = 'ashen-strike' | 'ember-shield';

export const HERO_ATTRIBUTE_IDS: readonly HeroAttributeId[] = [
  'vit',
  'end',
  'str',
  'will',
] as const;
export const STR_ATTACK_POWER_MULTIPLIER = 2;
export const SKILL_POINTS_PER_LEVEL = 1;
export const ATTRIBUTE_POINTS_PER_LEVEL = 1;
export const MIN_UPGRADE_LEVEL = 0;
export const FIRST_UPGRADE_STEP = 1;
export const SECOND_UPGRADE_STEP = 2;

export interface HeroAttributes {
  readonly vit: number;
  readonly end: number;
  readonly str: number;
  readonly will: number;
}

export interface SkillPassiveEffects {
  readonly lightDamagePct: number;
  readonly heavyDamagePct: number;
  readonly poiseDamagePct: number;
  readonly guardStaminaCostReductionPct: number;
  readonly healAmountFlat: number;
  readonly dodgeStaminaCostReduction: number;
  readonly resonanceOnHitFlat: number;
  readonly parryResonanceFlat: number;
  readonly skillResonanceCostReduction: number;
  readonly skillDamagePct: number;
  readonly unlockedActiveSkills: readonly ActiveSkillId[];
}

export interface PlayerDerivedStats {
  readonly level: number;
  readonly stats: HeroAttributes;
  readonly points: number;
  readonly cinders: number;
  readonly upgrade: number;
  readonly upgradeBonusDamage: number;
  readonly maxHp: number;
  readonly maxStamina: number;
  readonly maxResonance: number;
  readonly baseWeaponDamage: number;
  readonly effectiveWeaponPower: number;
  readonly defense: number;
  readonly relicDamageMultiplier: number;
  readonly guardDamageReduction: number;
  readonly guardArcDeg: number;
  readonly guardStaminaCostReductionPct: number;
  readonly dodgeStaminaCost: number;
  readonly dodgeStaminaCostReduction: number;
  readonly flaskHealAmount: number;
  readonly balmHealAmount: number;
  readonly healAmountFlat: number;
  readonly lightDamagePct: number;
  readonly heavyDamagePct: number;
  readonly poiseDamagePct: number;
  readonly skillDamagePct: number;
  readonly totalSkillDamagePct: number;
  readonly resonanceOnHitFlat: number;
  readonly parryResonanceFlat: number;
  readonly skillResonanceCostReduction: number;
  readonly unlockedActiveSkills: readonly ActiveSkillId[];
}

export type CinderMutationFailureReason = 'INVALID_AMOUNT' | 'INSUFFICIENT_CINDERS';

export type AddCindersResult =
  | {
      readonly ok: true;
      readonly amountAdded: number;
      readonly cinders: number;
    }
  | {
      readonly ok: false;
      readonly reason: 'INVALID_AMOUNT';
      readonly cinders: number;
    };

export type SpendCindersResult =
  | {
      readonly ok: true;
      readonly amountSpent: number;
      readonly cinders: number;
    }
  | {
      readonly ok: false;
      readonly reason: CinderMutationFailureReason;
      readonly cinders: number;
    };

export type LevelUpFailureReason =
  'INVALID_ATTRIBUTE' | 'MAX_LEVEL_REACHED' | 'INSUFFICIENT_CINDERS';

export type LevelUpResult =
  | {
      readonly ok: true;
      readonly attribute: HeroAttributeId;
      readonly previousLevel: number;
      readonly newLevel: number;
      readonly costCinders: number;
      readonly remainingCinders: number;
      readonly stats: HeroAttributes;
      readonly points: number;
    }
  | {
      readonly ok: false;
      readonly attribute: HeroAttributeId;
      readonly reason: LevelUpFailureReason;
      readonly currentLevel: number;
      readonly costCinders: number | null;
      readonly currentCinders: number;
    };

export type UnlockSkillFailureReason =
  'UNKNOWN_SKILL_NODE' | 'ALREADY_UNLOCKED' | 'MISSING_PREREQUISITE' | 'INSUFFICIENT_SKILL_POINTS';

export type UnlockSkillResult =
  | {
      readonly ok: true;
      readonly nodeId: string;
      readonly costPoints: number;
      readonly remainingPoints: number;
      readonly unlockedSkills: readonly string[];
      readonly passives: SkillPassiveEffects;
    }
  | {
      readonly ok: false;
      readonly nodeId: string;
      readonly reason: UnlockSkillFailureReason;
      readonly missingPrerequisiteIds: readonly string[];
      readonly remainingPoints: number;
    };

export type UpgradeWeaponFailureReason = 'MAX_UPGRADE_REACHED' | 'INSUFFICIENT_CINDERS';

export type UpgradeWeaponResult =
  | {
      readonly ok: true;
      readonly previousUpgrade: number;
      readonly newUpgrade: number;
      readonly bonusDamage: number;
      readonly costCinders: number;
      readonly remainingCinders: number;
    }
  | {
      readonly ok: false;
      readonly reason: UpgradeWeaponFailureReason;
      readonly currentUpgrade: number;
      readonly costCinders: number | null;
      readonly currentCinders: number;
    };

export interface ProgressionSavedState {
  readonly level: number;
  readonly stats: {
    readonly vit: number;
    readonly end: number;
    readonly str: number;
    readonly will?: number;
  };
  readonly points: number;
  readonly skills: readonly string[];
  readonly upgrade: number;
  readonly cinders: number;
}

export interface ProgressionSkillsOptions {
  readonly skills?: SkillsCatalog;
  readonly tuning?: CombatTuningCatalog;
  readonly initialCinders?: number;
}

export interface ProgressionSkillsController {
  addCinders(amount: number): AddCindersResult;
  spendCinders(amount: number): SpendCindersResult;
  getCinders(): number;
  getLevel(): number;
  getStats(): HeroAttributes;
  getSkillPoints(): number;
  getUpgradeLevel(): number;
  getNextLevelCost(): number | null;
  getNextUpgradeCost(): number | null;
  getWeaponUpgradeBonusDamage(upgradeLevel?: number): number;
  levelUp(attribute: HeroAttributeId): LevelUpResult;
  canUnlockSkillNode(nodeId: string): {
    readonly allowed: boolean;
    readonly reason: UnlockSkillFailureReason | 'OK';
    readonly missingPrerequisiteIds: readonly string[];
  };
  unlockSkillNode(nodeId: string): UnlockSkillResult;
  upgradeWeapon(): UpgradeWeaponResult;
  isSkillNodeUnlocked(nodeId: string): boolean;
  getUnlockedSkillNodeIds(): readonly string[];
  getUnlockedActiveSkills(): readonly ActiveSkillId[];
  getAllSkillNodes(): readonly SkillNodeDefinition[];
  getAllActiveSkillDefinitions(): readonly ActiveSkillDefinition[];
  getSkillPassiveEffects(): SkillPassiveEffects;
  getDerivedStats(equipment: EquipmentModifiers): PlayerDerivedStats;
  toCombatStatsProfile(equipment: EquipmentModifiers): CombatStatsProfile;
  exportState(): ProgressionSavedState;
  restoreState(saved: ProgressionSavedState): void;
  reset(): void;
}

let cachedDefaults: {
  readonly skills: SkillsCatalog;
  readonly tuning: CombatTuningCatalog;
} | null = null;

function resolveCatalogs(
  explicitSkills?: SkillsCatalog,
  explicitTuning?: CombatTuningCatalog,
): { readonly skills: SkillsCatalog; readonly tuning: CombatTuningCatalog } {
  if (explicitSkills && explicitTuning) {
    return { skills: explicitSkills, tuning: explicitTuning };
  }
  if (!cachedDefaults) {
    const bundle = loadValidatedData().bundle;
    cachedDefaults = {
      skills: bundle.skills,
      tuning: bundle.combatTuning,
    };
  }
  return {
    skills: explicitSkills ?? cachedDefaults.skills,
    tuning: explicitTuning ?? cachedDefaults.tuning,
  };
}

function isValidAttribute(attr: string): attr is HeroAttributeId {
  return attr === 'vit' || attr === 'end' || attr === 'str' || attr === 'will';
}

function isActiveSkillId(id: string): id is ActiveSkillId {
  return id === 'ashen-strike' || id === 'ember-shield';
}

export function createProgressionSkillsController(
  options: ProgressionSkillsOptions = {},
): ProgressionSkillsController {
  const { skills: skillsCatalog, tuning } = resolveCatalogs(options.skills, options.tuning);
  const heroCfg = tuning.hero;
  const upgradeCfg = tuning.combat.weaponUpgrade;

  const nodeMap = new Map<string, SkillNodeDefinition>();
  for (const node of skillsCatalog.nodes) {
    nodeMap.set(node.id, node);
  }

  let level = heroCfg.minLevel;
  let vit = 0;
  let end = 0;
  let str = 0;
  let will = 0;
  let points = 0;
  let upgrade = MIN_UPGRADE_LEVEL;
  let cinders =
    options.initialCinders !== undefined &&
    Number.isFinite(options.initialCinders) &&
    options.initialCinders >= 0
      ? Math.floor(options.initialCinders)
      : 0;

  const unlockedNodes = new Set<string>();

  function computeNextLevelCost(): number | null {
    if (level >= heroCfg.maxLevel) {
      return null;
    }
    return heroCfg.levelCostBaseCinders + (level - heroCfg.minLevel) * heroCfg.levelCostStepCinders;
  }

  function computeNextUpgradeCost(): number | null {
    if (upgrade >= upgradeCfg.maxUpgradeLevel) {
      return null;
    }
    if (upgrade === MIN_UPGRADE_LEVEL) {
      return upgradeCfg.plus1CostCinders;
    }
    return upgradeCfg.plus2CostCinders;
  }

  function computeUpgradeBonusDamage(targetUpgrade = upgrade): number {
    const clamped = Math.max(
      MIN_UPGRADE_LEVEL,
      Math.min(upgradeCfg.maxUpgradeLevel, Math.floor(targetUpgrade)),
    );
    if (clamped === MIN_UPGRADE_LEVEL) {
      return 0;
    }
    if (clamped === FIRST_UPGRADE_STEP) {
      return upgradeCfg.plus1BonusDamage;
    }
    return upgradeCfg.plus2BonusDamage;
  }

  function computeOrderedUnlockedNodes(): string[] {
    const ordered: string[] = [];
    for (const node of skillsCatalog.nodes) {
      if (unlockedNodes.has(node.id)) {
        ordered.push(node.id);
      }
    }
    return ordered;
  }

  function computeSkillPassives(): SkillPassiveEffects {
    let lightDamagePct = 0;
    let heavyDamagePct = 0;
    let poiseDamagePct = 0;
    let guardStaminaCostReductionPct = 0;
    let healAmountFlat = 0;
    let dodgeStaminaCostReduction = 0;
    let resonanceOnHitFlat = 0;
    let parryResonanceFlat = 0;
    let skillResonanceCostReduction = 0;
    let skillDamagePct = 0;
    const unlockedActiveSkills: ActiveSkillId[] = [];

    for (const node of skillsCatalog.nodes) {
      if (!unlockedNodes.has(node.id)) {
        continue;
      }
      const { kind, value, activeSkillId } = node.effect;
      switch (kind) {
        case 'lightDamagePct':
          lightDamagePct += value;
          break;
        case 'heavyDamagePct':
          heavyDamagePct += value;
          break;
        case 'poiseDamagePct':
          poiseDamagePct += value;
          break;
        case 'guardStaminaCostPct':
          guardStaminaCostReductionPct += Math.abs(value);
          break;
        case 'healAmountFlat':
          healAmountFlat += value;
          break;
        case 'dodgeStaminaCostFlat':
          dodgeStaminaCostReduction += Math.abs(value);
          break;
        case 'resonanceOnHitFlat':
          resonanceOnHitFlat += value;
          break;
        case 'parryResonanceFlat':
          parryResonanceFlat += value;
          break;
        case 'skillResonanceCostFlat':
          skillResonanceCostReduction += Math.abs(value);
          break;
        case 'skillDamagePct':
          skillDamagePct += value;
          break;
        case 'unlockActiveSkill':
          if (activeSkillId && isActiveSkillId(activeSkillId)) {
            if (!unlockedActiveSkills.includes(activeSkillId)) {
              unlockedActiveSkills.push(activeSkillId);
            }
          }
          break;
      }
    }

    return {
      lightDamagePct,
      heavyDamagePct,
      poiseDamagePct,
      guardStaminaCostReductionPct,
      healAmountFlat,
      dodgeStaminaCostReduction,
      resonanceOnHitFlat,
      parryResonanceFlat,
      skillResonanceCostReduction,
      skillDamagePct,
      unlockedActiveSkills,
    };
  }

  function snapshotStats(): HeroAttributes {
    return { vit, end, str, will };
  }

  function checkUnlockEligibility(nodeId: string): {
    readonly allowed: boolean;
    readonly reason: UnlockSkillFailureReason | 'OK';
    readonly missingPrerequisiteIds: readonly string[];
  } {
    const node = nodeMap.get(nodeId);
    if (!node) {
      return {
        allowed: false,
        reason: 'UNKNOWN_SKILL_NODE',
        missingPrerequisiteIds: [],
      };
    }
    if (unlockedNodes.has(nodeId)) {
      return {
        allowed: false,
        reason: 'ALREADY_UNLOCKED',
        missingPrerequisiteIds: [],
      };
    }
    const missing = node.prerequisiteIds.filter((prereqId) => !unlockedNodes.has(prereqId));
    if (missing.length > 0) {
      return {
        allowed: false,
        reason: 'MISSING_PREREQUISITE',
        missingPrerequisiteIds: missing,
      };
    }
    if (points < node.cost) {
      return {
        allowed: false,
        reason: 'INSUFFICIENT_SKILL_POINTS',
        missingPrerequisiteIds: [],
      };
    }
    return {
      allowed: true,
      reason: 'OK',
      missingPrerequisiteIds: [],
    };
  }

  function computeDerivedStats(equipment: EquipmentModifiers): PlayerDerivedStats {
    const passives = computeSkillPassives();
    const upgradeBonusDamage = computeUpgradeBonusDamage();
    const maxHp = heroCfg.baseHp + heroCfg.hpPerVit * vit;
    const maxStamina = heroCfg.baseStamina + heroCfg.staminaPerEnd * end;
    const effectiveWeaponPower =
      equipment.baseWeaponDamage + STR_ATTACK_POWER_MULTIPLIER * str + upgradeBonusDamage;
    const totalSkillDamagePct = Math.round(
      ((1 + heroCfg.skillDamagePerWill * will) * (1 + passives.skillDamagePct / 100) - 1) * 100,
    );

    return {
      level,
      stats: snapshotStats(),
      points,
      cinders,
      upgrade,
      upgradeBonusDamage,
      maxHp,
      maxStamina,
      maxResonance: tuning.combat.resonance.max,
      baseWeaponDamage: equipment.baseWeaponDamage,
      effectiveWeaponPower,
      defense: equipment.defense,
      relicDamageMultiplier: equipment.damageMultiplier,
      guardDamageReduction: equipment.guardDamageReduction,
      guardArcDeg: equipment.guardArcDeg,
      guardStaminaCostReductionPct: passives.guardStaminaCostReductionPct,
      dodgeStaminaCost: Math.max(
        0,
        tuning.combat.dodge.staminaCost - passives.dodgeStaminaCostReduction,
      ),
      dodgeStaminaCostReduction: passives.dodgeStaminaCostReduction,
      flaskHealAmount: tuning.combat.heal.flaskHealAmount + passives.healAmountFlat,
      balmHealAmount: tuning.combat.heal.balmHealAmount + passives.healAmountFlat,
      healAmountFlat: passives.healAmountFlat,
      lightDamagePct: passives.lightDamagePct,
      heavyDamagePct: passives.heavyDamagePct,
      poiseDamagePct: passives.poiseDamagePct,
      skillDamagePct: passives.skillDamagePct,
      totalSkillDamagePct,
      resonanceOnHitFlat: passives.resonanceOnHitFlat,
      parryResonanceFlat: passives.parryResonanceFlat,
      skillResonanceCostReduction: passives.skillResonanceCostReduction,
      unlockedActiveSkills: passives.unlockedActiveSkills,
    };
  }

  return {
    addCinders(amount: number): AddCindersResult {
      if (!Number.isFinite(amount) || amount < 0 || !Number.isInteger(amount)) {
        return {
          ok: false,
          reason: 'INVALID_AMOUNT',
          cinders,
        };
      }
      cinders += amount;
      return {
        ok: true,
        amountAdded: amount,
        cinders,
      };
    },

    spendCinders(amount: number): SpendCindersResult {
      if (!Number.isFinite(amount) || amount <= 0 || !Number.isInteger(amount)) {
        return {
          ok: false,
          reason: 'INVALID_AMOUNT',
          cinders,
        };
      }
      if (cinders < amount) {
        return {
          ok: false,
          reason: 'INSUFFICIENT_CINDERS',
          cinders,
        };
      }
      cinders -= amount;
      return {
        ok: true,
        amountSpent: amount,
        cinders,
      };
    },

    getCinders(): number {
      return cinders;
    },

    getLevel(): number {
      return level;
    },

    getStats(): HeroAttributes {
      return snapshotStats();
    },

    getSkillPoints(): number {
      return points;
    },

    getUpgradeLevel(): number {
      return upgrade;
    },

    getNextLevelCost(): number | null {
      return computeNextLevelCost();
    },

    getNextUpgradeCost(): number | null {
      return computeNextUpgradeCost();
    },

    getWeaponUpgradeBonusDamage(upgradeLevel?: number): number {
      return computeUpgradeBonusDamage(upgradeLevel);
    },

    levelUp(attribute: HeroAttributeId): LevelUpResult {
      if (!isValidAttribute(attribute)) {
        return {
          ok: false,
          attribute,
          reason: 'INVALID_ATTRIBUTE',
          currentLevel: level,
          costCinders: computeNextLevelCost(),
          currentCinders: cinders,
        };
      }

      const cost = computeNextLevelCost();
      if (cost === null) {
        return {
          ok: false,
          attribute,
          reason: 'MAX_LEVEL_REACHED',
          currentLevel: level,
          costCinders: null,
          currentCinders: cinders,
        };
      }

      if (cinders < cost) {
        return {
          ok: false,
          attribute,
          reason: 'INSUFFICIENT_CINDERS',
          currentLevel: level,
          costCinders: cost,
          currentCinders: cinders,
        };
      }

      const previousLevel = level;
      cinders -= cost;
      level += 1;
      points += SKILL_POINTS_PER_LEVEL;

      if (attribute === 'vit') {
        vit += ATTRIBUTE_POINTS_PER_LEVEL;
      } else if (attribute === 'end') {
        end += ATTRIBUTE_POINTS_PER_LEVEL;
      } else if (attribute === 'str') {
        str += ATTRIBUTE_POINTS_PER_LEVEL;
      } else {
        will += ATTRIBUTE_POINTS_PER_LEVEL;
      }

      return {
        ok: true,
        attribute,
        previousLevel,
        newLevel: level,
        costCinders: cost,
        remainingCinders: cinders,
        stats: snapshotStats(),
        points,
      };
    },

    canUnlockSkillNode(nodeId: string) {
      return checkUnlockEligibility(nodeId);
    },

    unlockSkillNode(nodeId: string): UnlockSkillResult {
      const check = checkUnlockEligibility(nodeId);
      if (!check.allowed && check.reason !== 'OK') {
        return {
          ok: false,
          nodeId,
          reason: check.reason,
          missingPrerequisiteIds: check.missingPrerequisiteIds,
          remainingPoints: points,
        };
      }

      const node = nodeMap.get(nodeId)!;
      points -= node.cost;
      unlockedNodes.add(node.id);

      return {
        ok: true,
        nodeId: node.id,
        costPoints: node.cost,
        remainingPoints: points,
        unlockedSkills: computeOrderedUnlockedNodes(),
        passives: computeSkillPassives(),
      };
    },

    upgradeWeapon(): UpgradeWeaponResult {
      const cost = computeNextUpgradeCost();
      if (cost === null) {
        return {
          ok: false,
          reason: 'MAX_UPGRADE_REACHED',
          currentUpgrade: upgrade,
          costCinders: null,
          currentCinders: cinders,
        };
      }

      if (cinders < cost) {
        return {
          ok: false,
          reason: 'INSUFFICIENT_CINDERS',
          currentUpgrade: upgrade,
          costCinders: cost,
          currentCinders: cinders,
        };
      }

      const previousUpgrade = upgrade;
      cinders -= cost;
      upgrade += SECOND_UPGRADE_STEP - FIRST_UPGRADE_STEP;

      return {
        ok: true,
        previousUpgrade,
        newUpgrade: upgrade,
        bonusDamage: computeUpgradeBonusDamage(),
        costCinders: cost,
        remainingCinders: cinders,
      };
    },

    isSkillNodeUnlocked(nodeId: string): boolean {
      return unlockedNodes.has(nodeId);
    },

    getUnlockedSkillNodeIds(): readonly string[] {
      return computeOrderedUnlockedNodes();
    },

    getUnlockedActiveSkills(): readonly ActiveSkillId[] {
      return computeSkillPassives().unlockedActiveSkills;
    },

    getAllSkillNodes(): readonly SkillNodeDefinition[] {
      return skillsCatalog.nodes;
    },

    getAllActiveSkillDefinitions(): readonly ActiveSkillDefinition[] {
      return skillsCatalog.activeSkills;
    },

    getSkillPassiveEffects(): SkillPassiveEffects {
      return computeSkillPassives();
    },

    getDerivedStats(equipment: EquipmentModifiers): PlayerDerivedStats {
      return computeDerivedStats(equipment);
    },

    toCombatStatsProfile(equipment: EquipmentModifiers): CombatStatsProfile {
      const derived = computeDerivedStats(equipment);
      return {
        vit: derived.stats.vit,
        end: derived.stats.end,
        str: derived.stats.str,
        will: derived.stats.will,
        weaponUpgradeLevel: derived.upgrade,
        lightDamageBonusPct: derived.lightDamagePct,
        heavyDamageBonusPct: derived.heavyDamagePct,
        poiseDamageBonusPct: derived.poiseDamagePct,
        skillDamageBonusPct: derived.skillDamagePct,
        dodgeStaminaCostReduction: derived.dodgeStaminaCostReduction,
        resonanceOnHitBonus: derived.resonanceOnHitFlat,
        skillResonanceCostReduction: derived.skillResonanceCostReduction,
        relicDamageMultiplier: derived.relicDamageMultiplier,
        unlockedSkills: derived.unlockedActiveSkills,
      };
    },

    exportState(): ProgressionSavedState {
      return {
        level,
        stats: snapshotStats(),
        points,
        skills: computeOrderedUnlockedNodes(),
        upgrade,
        cinders,
      };
    },

    restoreState(saved: ProgressionSavedState): void {
      level = Number.isFinite(saved.level)
        ? Math.max(heroCfg.minLevel, Math.min(heroCfg.maxLevel, Math.floor(saved.level)))
        : heroCfg.minLevel;

      vit = Number.isFinite(saved.stats.vit) ? Math.max(0, Math.floor(saved.stats.vit)) : 0;
      end = Number.isFinite(saved.stats.end) ? Math.max(0, Math.floor(saved.stats.end)) : 0;
      str = Number.isFinite(saved.stats.str) ? Math.max(0, Math.floor(saved.stats.str)) : 0;
      will =
        saved.stats.will !== undefined && Number.isFinite(saved.stats.will)
          ? Math.max(0, Math.floor(saved.stats.will))
          : 0;
      points = Number.isFinite(saved.points) ? Math.max(0, Math.floor(saved.points)) : 0;
      upgrade = Number.isFinite(saved.upgrade)
        ? Math.max(
            MIN_UPGRADE_LEVEL,
            Math.min(upgradeCfg.maxUpgradeLevel, Math.floor(saved.upgrade)),
          )
        : MIN_UPGRADE_LEVEL;
      cinders = Number.isFinite(saved.cinders) ? Math.max(0, Math.floor(saved.cinders)) : 0;

      // Restore valid DAG skill nodes cleanly via iterative prerequisite resolution
      unlockedNodes.clear();
      const candidateSet = new Set(
        saved.skills.filter((nodeId) => typeof nodeId === 'string' && nodeMap.has(nodeId)),
      );
      let addedAny = true;
      while (addedAny) {
        addedAny = false;
        for (const candidateId of candidateSet) {
          if (unlockedNodes.has(candidateId)) {
            continue;
          }
          const node = nodeMap.get(candidateId);
          if (node && node.prerequisiteIds.every((prereq) => unlockedNodes.has(prereq))) {
            unlockedNodes.add(candidateId);
            addedAny = true;
          }
        }
      }
    },

    reset(): void {
      level = heroCfg.minLevel;
      vit = 0;
      end = 0;
      str = 0;
      will = 0;
      points = 0;
      upgrade = MIN_UPGRADE_LEVEL;
      cinders = 0;
      unlockedNodes.clear();
    },
  };
}
