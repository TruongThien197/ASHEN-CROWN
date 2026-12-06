export const DATA_SCHEMA_VERSION = 1;

export interface SchemaIssue {
  readonly path: string;
  readonly message: string;
}

export type SchemaValidationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly issues: readonly SchemaIssue[] };

export interface Vec3Data {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export type ItemKind = 'weapon' | 'shield' | 'armor' | 'consumable' | 'relic';
export type EquipmentSlot = 'weapon' | 'shield' | 'helm' | 'chest' | 'greaves' | 'cloak' | 'relic';

export interface ItemModifiers {
  readonly baseDamage?: number;
  readonly defense?: number;
  readonly damageMultiplier?: number;
  readonly guardDamageReduction?: number;
  readonly guardArcDeg?: number;
  readonly healAmount?: number;
  readonly maxCharges?: number;
}

export interface ItemDefinition {
  readonly id: string;
  readonly kind: ItemKind;
  readonly name: string;
  readonly description: string;
  readonly slot: EquipmentSlot | null;
  readonly starter: boolean;
  readonly maxStack: number;
  readonly acquisitionId: string;
  readonly modifiers: ItemModifiers;
}

export interface ItemsCatalog {
  readonly schemaVersion: 1;
  readonly items: readonly ItemDefinition[];
}

export type SkillBranch = 'vanguard' | 'warden' | 'ashbound';
export type SkillEffectKind =
  | 'lightDamagePct'
  | 'heavyDamagePct'
  | 'poiseDamagePct'
  | 'unlockActiveSkill'
  | 'guardStaminaCostPct'
  | 'healAmountFlat'
  | 'dodgeStaminaCostFlat'
  | 'resonanceOnHitFlat'
  | 'parryResonanceFlat'
  | 'skillResonanceCostFlat'
  | 'skillDamagePct';

export interface SkillEffect {
  readonly kind: SkillEffectKind;
  readonly value: number;
  readonly activeSkillId?: string;
}

export interface SkillNodeDefinition {
  readonly id: string;
  readonly branch: SkillBranch;
  readonly name: string;
  readonly description: string;
  readonly cost: number;
  readonly prerequisiteIds: readonly string[];
  readonly effect: SkillEffect;
}

export interface ActiveSkillDefinition {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly unlockNodeId: string;
  readonly attackId: string;
  readonly staminaCost: number;
  readonly resonanceCost: number;
  readonly damageMultiplier: number;
  readonly poiseDamage: number;
  readonly absorbAmount: number;
  readonly durationMs: number;
  readonly startupMs: number;
  readonly activeMs: number;
  readonly recoveryMs: number;
  readonly cooldownMs: number;
}

export interface SkillsCatalog {
  readonly schemaVersion: 1;
  readonly nodes: readonly SkillNodeDefinition[];
  readonly activeSkills: readonly ActiveSkillDefinition[];
}

export type AttackOwnerKind = 'player' | 'enemy' | 'boss';
export type AttackHitShape =
  'weapon-sweep' | 'self-buff' | 'lunge-capsule' | 'overhead-arc' | 'shield-cone' | 'ring-aoe';

export interface AttackComboSegment {
  readonly gapMs: number;
  readonly activeMs: number;
}

export interface AttackDefinition {
  readonly id: string;
  readonly owner: AttackOwnerKind;
  readonly name: string;
  readonly startupMs: number;
  readonly activeMs: number;
  readonly recoveryMs: number;
  readonly staminaCost: number;
  readonly damageMultiplier: number;
  readonly poiseDamage: number;
  readonly parryable: boolean;
  readonly blockable: boolean;
  readonly unblockable: boolean;
  readonly hitShape: AttackHitShape;
  readonly animationId: string;
  readonly rangeM: number;
  readonly safeOutsideRadiusM?: number;
  readonly comboSegments?: readonly AttackComboSegment[];
}

export interface AttacksCatalog {
  readonly schemaVersion: 1;
  readonly attacks: readonly AttackDefinition[];
}

export type EnemyTier = 'basic' | 'elite' | 'boss';

export interface BossPhaseAttackWeight {
  readonly attackId: string;
  readonly weight: number;
  readonly cooldownMs: number;
}

export interface BossPhaseDefinition {
  readonly phase: 1 | 2 | 3;
  readonly label: string;
  readonly minHpRatioExclusive: number;
  readonly maxHpRatioInclusive: number;
  readonly transitionInvulnMs: number;
  readonly armorBroken: boolean;
  readonly attackWeights: readonly BossPhaseAttackWeight[];
}

export interface EnemyDefinition {
  readonly id: string;
  readonly name: string;
  readonly tier: EnemyTier;
  readonly hp: number;
  readonly defense: number;
  readonly baseDamage: number;
  readonly poise: number;
  readonly staggerDurationMs: number;
  readonly rewardCinders: number;
  readonly heightM: number;
  readonly radiusM: number;
  readonly perceptionM: number;
  readonly sprintHearingM: number;
  readonly leashM: number;
  readonly rigId: string;
  readonly assetId: string;
  readonly attackIds: readonly string[];
  readonly canGuard: boolean;
  readonly canPatrol: boolean;
  readonly canFlank: boolean;
  readonly bossPhases?: readonly BossPhaseDefinition[];
}

export interface EnemiesCatalog {
  readonly schemaVersion: 1;
  readonly enemies: readonly EnemyDefinition[];
}

export type NpcServiceKind =
  'dialogue' | 'quest-main-ember' | 'quest-side-echo' | 'level-up' | 'weapon-upgrade';

export interface NpcDialogueLine {
  readonly id: string;
  readonly text: string;
}

export interface NpcDefinition {
  readonly id: string;
  readonly name: string;
  readonly title: string;
  readonly chunkId: string;
  readonly assetId: string;
  readonly position: Vec3Data;
  readonly services: readonly NpcServiceKind[];
  readonly questIds: readonly string[];
  readonly dialogue: readonly NpcDialogueLine[];
}

export interface NpcsCatalog {
  readonly schemaVersion: 1;
  readonly npcs: readonly NpcDefinition[];
}

export type QuestKind = 'main' | 'side';
export type QuestTriggerKind =
  'reach-zone' | 'talk-npc' | 'open-shortcut' | 'defeat-enemy' | 'inspect-landmark';

export interface QuestStepDefinition {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly triggerKind: QuestTriggerKind;
  readonly targetId: string;
  readonly nextStepId: string | null;
}

export interface QuestDefinition {
  readonly id: string;
  readonly kind: QuestKind;
  readonly title: string;
  readonly summary: string;
  readonly rewardCinders: number;
  readonly rewardItemId: string | null;
  readonly startStepId: string;
  readonly steps: readonly QuestStepDefinition[];
}

export interface QuestsCatalog {
  readonly schemaVersion: 1;
  readonly quests: readonly QuestDefinition[];
}

export type ChunkKind = 'hub' | 'subzone' | 'dungeon';

export interface BossArenaDef {
  readonly center: Vec3Data;
  readonly radiusM: number;
  readonly recoveryDropSafePoint: Vec3Data;
}

export interface RegionChunkDefinition {
  readonly id: string;
  readonly name: string;
  readonly kind: ChunkKind;
  readonly boundsMin: Vec3Data;
  readonly boundsMax: Vec3Data;
  readonly connectedChunkIds: readonly string[];
  readonly bossArena?: BossArenaDef;
}

export interface ShrineDefinition {
  readonly id: string;
  readonly name: string;
  readonly chunkId: string;
  readonly position: Vec3Data;
  readonly spawnFacingRad: number;
  readonly startsUnlocked: boolean;
}

export interface ShortcutDefinition {
  readonly id: string;
  readonly name: string;
  readonly chunkId: string;
  readonly connectsChunks: readonly [string, string];
  readonly position: Vec3Data;
  readonly unlockFromSide: string;
}

export interface LandmarkDefinition {
  readonly id: string;
  readonly name: string;
  readonly chunkId: string;
  readonly position: Vec3Data;
  readonly inspectable: boolean;
}

export interface PickupPlacementDefinition {
  readonly id: string;
  readonly itemId: string;
  readonly chunkId: string;
  readonly position: Vec3Data;
  readonly quantity: number;
}

export interface EncounterSpawnDefinition {
  readonly id: string;
  readonly enemyId: string;
  readonly chunkId: string;
  readonly position: Vec3Data;
  readonly patrolRadiusM: number;
  readonly isOnboardingFirstEncounter?: boolean;
}

export interface NavNodeDefinition {
  readonly id: string;
  readonly chunkId: string;
  readonly position: Vec3Data;
  readonly clearanceRadiusM: number;
  readonly neighborIds: readonly string[];
}

export interface RegionCatalog {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly name: string;
  readonly initialSpawnShrineId: string;
  readonly chunks: readonly RegionChunkDefinition[];
  readonly shrines: readonly ShrineDefinition[];
  readonly shortcuts: readonly ShortcutDefinition[];
  readonly landmarks: readonly LandmarkDefinition[];
  readonly pickups: readonly PickupPlacementDefinition[];
  readonly spawns: readonly EncounterSpawnDefinition[];
  readonly navNodes: readonly NavNodeDefinition[];
}

export interface CombatTuningCatalog {
  readonly schemaVersion: 1;
  readonly simulation: {
    readonly fixedHz: number;
    readonly fixedDtSec: number;
    readonly maxAccumClampMs: number;
    readonly maxStepsPerFrame: number;
    readonly inputBufferMs: number;
    readonly snapshotHz: number;
  };
  readonly hero: {
    readonly id: string;
    readonly heightM: number;
    readonly radiusM: number;
    readonly baseHp: number;
    readonly hpPerVit: number;
    readonly baseStamina: number;
    readonly staminaPerEnd: number;
    readonly skillDamagePerWill: number;
    readonly minLevel: number;
    readonly maxLevel: number;
    readonly levelCostBaseCinders: number;
    readonly levelCostStepCinders: number;
    readonly walkSpeedMps: number;
    readonly runSpeedMps: number;
    readonly sprintSpeedMps: number;
    readonly accelMps2: number;
    readonly decelMps2: number;
    readonly maxSlopeDeg: number;
    readonly maxStepHeightM: number;
    readonly startingEquipped: readonly string[];
  };
  readonly combat: {
    readonly staminaRegenPerSec: number;
    readonly staminaRegenDelayMs: number;
    readonly sprintStaminaPerSec: number;
    readonly comboInputWindowMs: number;
    readonly dodgeCancelRecoveryWindowMs: number;
    readonly startupAimAssistDeg: number;
    readonly dodge: {
      readonly startupMs: number;
      readonly activeIframeMs: number;
      readonly recoveryMs: number;
      readonly staminaCost: number;
      readonly displacementM: number;
    };
    readonly parry: {
      readonly startupMs: number;
      readonly activeMs: number;
      readonly recoveryMs: number;
      readonly staminaCost: number;
      readonly perfectWindowStartMs: number;
      readonly perfectWindowEndMs: number;
      readonly normalCounterWindowMs: number;
      readonly perfectCounterWindowMs: number;
      readonly perfectResonanceGain: number;
    };
    readonly guard: {
      readonly arcHalfAngleDeg: number;
      readonly damageReductionRatio: number;
      readonly staminaDrainFactor: number;
      readonly minStaminaDrain: number;
      readonly guardBreakStaggerMs: number;
    };
    readonly heal: {
      readonly startupMs: number;
      readonly activeMs: number;
      readonly recoveryMs: number;
      readonly flaskHealAmount: number;
      readonly flaskMaxCharges: number;
      readonly balmHealAmount: number;
    };
    readonly resonance: {
      readonly max: number;
      readonly gainOnHit: number;
      readonly gainOnKill: number;
      readonly gainOnPerfectParry: number;
    };
    readonly poise: {
      readonly resetDelayMs: number;
      readonly staggerCooldownMs: number;
      readonly basicStaggerMs: number;
      readonly eliteStaggerMs: number;
      readonly bossStaggerMs: number;
    };
    readonly hitStop: {
      readonly lightMs: number;
      readonly heavyMs: number;
      readonly perfectParryMs: number;
    };
    readonly weaponUpgrade: {
      readonly maxUpgradeLevel: number;
      readonly plus1CostCinders: number;
      readonly plus1BonusDamage: number;
      readonly plus2CostCinders: number;
      readonly plus2BonusDamage: number;
    };
    readonly interaction: {
      readonly cindersRecoverRadiusM: number;
      readonly npcInteractRadiusM: number;
    };
  };
  readonly ai: {
    readonly maxActiveNearbyRegular: number;
    readonly maxSimultaneousAttackTokens: number;
    readonly awarenessRadiusM: number;
    readonly sprintHearingRadiusM: number;
    readonly leashRadiusM: number;
    readonly navReplanHz: number;
    readonly bossArenaRadiusM: number;
    readonly bossCurseSafeOutsideM: number;
  };
  readonly camera: {
    readonly fovDeg: number;
    readonly followDistanceM: number;
    readonly bossFollowDistanceM: number;
    readonly shoulderOffsetM: number;
    readonly pivotHeightM: number;
    readonly minPitchDeg: number;
    readonly maxPitchDeg: number;
    readonly followSmoothingMs: number;
    readonly rotationSmoothingMs: number;
    readonly occlusionInwardMs: number;
    readonly occlusionOutwardMs: number;
    readonly lockOnAcquireM: number;
    readonly lockOnBreakM: number;
    readonly lockOnLosGraceMs: number;
    readonly shakeMaxTranslationM: number;
    readonly shakeMaxRotationDeg: number;
    readonly shakeDecayMs: number;
  };
  readonly renderBudgets: {
    readonly normalMaxDrawCalls: number;
    readonly normalMaxVisibleTris: number;
    readonly normalMaxParticles: number;
    readonly bossMaxDrawCalls: number;
    readonly bossMaxVisibleTris: number;
    readonly bossMaxParticles: number;
    readonly maxShadowedDirectionalLights: number;
    readonly maxShadowedLocalLights: number;
    readonly maxLocalLightsPerMesh: number;
    readonly maxShadowCasters: number;
    readonly highShadowMapSize: number;
    readonly lowShadowMapSize: number;
    readonly highMaxTextureMiB: number;
    readonly lowMaxTextureMiB: number;
    readonly highRenderScale: number;
    readonly lowRenderScale: number;
    readonly maxInitialTransferMiB: number;
    readonly maxTotalTransferMiB: number;
    readonly maxPerChunkTransferMiB: number;
  };
}

export type AssetCategory =
  | 'character'
  | 'enemy'
  | 'boss'
  | 'npc'
  | 'weapon'
  | 'rig'
  | 'animation'
  | 'environment'
  | 'vfx'
  | 'ui'
  | 'audio';

export type AssetMethod =
  'procedural-ts' | 'procedural-svg' | 'procedural-webaudio' | 'authored-json';
export type AssetFormat =
  'babylon-mesh' | 'json-rig' | 'json-clip' | 'svg-atlas' | 'webaudio-synth';
export type AssetStatus = 'planned' | 'generated' | 'validated' | 'art-approved';
export type AssetRightsStatus = 'original-internal' | 'development-pending-review';

export interface AssetLodSpec {
  readonly level: 0 | 1 | 2;
  readonly maxTriangles: number;
  readonly screenThresholdPx: number;
}

export interface AssetProvenance {
  readonly author: string;
  readonly source: string;
  readonly createdAt: string;
  readonly prompt: string | null;
  readonly tool: string;
  readonly notes: string;
}

export interface AssetManifestEntry {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly category: AssetCategory;
  readonly description: string;
  readonly generatorVersion: string;
  readonly seed: number;
  readonly method: AssetMethod;
  readonly format: AssetFormat;
  readonly dimensions: Readonly<Record<string, number>>;
  readonly triangleBudgets: {
    readonly lod0: number;
    readonly lod1: number;
    readonly lod2: number;
  };
  readonly lods: readonly AssetLodSpec[];
  readonly textureBytes: number;
  readonly hash: string;
  readonly provenance: AssetProvenance;
  readonly rightsStatus: AssetRightsStatus;
  readonly status: AssetStatus;
}

export interface AssetManifest {
  readonly schemaVersion: 1;
  readonly assets: readonly AssetManifestEntry[];
}

export interface GateConfig {
  readonly schemaVersion: 1;
  readonly activeMilestone: string;
  readonly qaScenePerfMetrics: {
    readonly required: boolean;
    readonly notApplicable: boolean;
    readonly reason: string;
    readonly metricsPath: string;
  };
  readonly bundleBudgets: {
    readonly maxInitialTransferBytes: number;
    readonly maxTotalTransferBytes: number;
    readonly maxPerChunkBytes: number;
  };
}

export interface GameDataBundle {
  readonly items: ItemsCatalog;
  readonly skills: SkillsCatalog;
  readonly attacks: AttacksCatalog;
  readonly enemies: EnemiesCatalog;
  readonly npcs: NpcsCatalog;
  readonly quests: QuestsCatalog;
  readonly region: RegionCatalog;
  readonly combatTuning: CombatTuningCatalog;
}

// ---------- Expected locked scope IDs & counts (06-SCOPE-LOCK.md) ----------

export const EXPECTED_ITEM_IDS = [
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
] as const;

export const EXPECTED_SKILL_NODE_IDS = [
  'skill-v1',
  'skill-v2',
  'skill-v3',
  'skill-v4',
  'skill-w1',
  'skill-w2',
  'skill-w3',
  'skill-w4',
  'skill-a1',
  'skill-a2',
  'skill-a3',
  'skill-a4',
] as const;

export const EXPECTED_ACTIVE_SKILL_IDS = ['ashen-strike', 'ember-shield'] as const;

export const EXPECTED_ENEMY_IDS = [
  'hollow-soldier',
  'ash-hound',
  'fallen-knight',
  'hollow-guard',
] as const;

export const EXPECTED_NPC_IDS = ['npc-keeper', 'npc-smith', 'npc-archivist'] as const;

export const EXPECTED_CHUNK_IDS = [
  'hub-last-hearth',
  'subzone-village',
  'subzone-woods',
  'subzone-chapel',
  'dungeon-crypt',
] as const;

export const EXPECTED_SHRINE_IDS = [
  'shrine-hearth',
  'shrine-village',
  'shrine-chapel',
  'shrine-crypt',
] as const;

export const EXPECTED_SHORTCUT_IDS = [
  'shortcut-village-gate',
  'shortcut-chapel-bridge',
  'shortcut-crypt-lift',
] as const;

export const EXPECTED_QUEST_IDS = ['quest-main-ember', 'quest-side-echo'] as const;

export const EXPECTED_MANIFEST_IDS = [
  'AC-HERO-01',
  'AC-EN-SOLDIER',
  'AC-EN-HOUND',
  'AC-EN-ELITE',
  'AC-BOSS-01',
  'AC-NPC-KEEPER',
  'AC-NPC-SMITH',
  'AC-NPC-ARCHIVIST',
  'AC-WPN-SWORD',
  'AC-WPN-SHIELD',
  'AC-RIG-HUMAN',
  'AC-RIG-HOUND',
  'AC-AN-HERO',
  'AC-AN-ENEMY',
  'AC-ENV-TERRAIN',
  'AC-ENV-WALL',
  'AC-ENV-HOUSE',
  'AC-ENV-TREE',
  'AC-ENV-GROUND',
  'AC-ENV-SHRINE',
  'AC-ENV-CRYPT',
  'AC-ENV-GATES',
  'AC-VFX-01',
  'AC-UI-01',
  'AC-AUDIO-01',
] as const;

// ---------- Self-contained validation primitives (zero imports from src/core) ----------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !isUnknownArray(value);
}

function isUnknownArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function checkAllowedKeys(
  obj: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  path: string,
  issues: SchemaIssue[],
): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      issues.push({ path: `${path}.${key}`, message: `Unknown property "${key}".` });
    }
  }
}

function checkSchemaVersion(
  obj: Record<string, unknown>,
  path: string,
  issues: SchemaIssue[],
): void {
  if (obj['schemaVersion'] !== DATA_SCHEMA_VERSION) {
    issues.push({
      path: `${path}.schemaVersion`,
      message: `Expected schemaVersion=${DATA_SCHEMA_VERSION}, got ${JSON.stringify(obj['schemaVersion'])}.`,
    });
  }
}

function checkString(val: unknown, path: string, issues: SchemaIssue[]): val is string {
  if (typeof val !== 'string' || val.trim().length === 0) {
    issues.push({ path, message: 'Expected non-empty string.' });
    return false;
  }
  return true;
}

function checkBoolean(val: unknown, path: string, issues: SchemaIssue[]): val is boolean {
  if (typeof val !== 'boolean') {
    issues.push({ path, message: 'Expected boolean.' });
    return false;
  }
  return true;
}

function checkFinite(val: unknown, path: string, issues: SchemaIssue[]): val is number {
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    issues.push({ path, message: 'Expected finite number.' });
    return false;
  }
  return true;
}

function checkNonNegative(val: unknown, path: string, issues: SchemaIssue[]): val is number {
  if (!checkFinite(val, path, issues)) return false;
  if (val < 0) {
    issues.push({ path, message: `Expected >= 0, got ${val}.` });
    return false;
  }
  return true;
}

function checkPositive(val: unknown, path: string, issues: SchemaIssue[]): val is number {
  if (!checkFinite(val, path, issues)) return false;
  if (val <= 0) {
    issues.push({ path, message: `Expected > 0, got ${val}.` });
    return false;
  }
  return true;
}

function checkNonNegativeInt(val: unknown, path: string, issues: SchemaIssue[]): val is number {
  if (!checkNonNegative(val, path, issues)) return false;
  if (!Number.isInteger(val)) {
    issues.push({ path, message: `Expected integer, got ${val}.` });
    return false;
  }
  return true;
}

function checkEnum<T extends string>(
  val: unknown,
  allowed: readonly T[],
  path: string,
  issues: SchemaIssue[],
): val is T {
  if (typeof val !== 'string' || !(allowed as readonly string[]).includes(val)) {
    issues.push({
      path,
      message: `Expected one of [${allowed.join(', ')}], got ${JSON.stringify(val)}.`,
    });
    return false;
  }
  return true;
}

function checkVec3(val: unknown, path: string, issues: SchemaIssue[]): void {
  if (!isRecord(val)) {
    issues.push({ path, message: 'Expected Vec3 object.' });
    return;
  }
  checkAllowedKeys(val, new Set(['x', 'y', 'z']), path, issues);
  checkFinite(val['x'], `${path}.x`, issues);
  checkFinite(val['y'], `${path}.y`, issues);
  checkFinite(val['z'], `${path}.z`, issues);
}

function checkUniqueIdArray(arr: unknown, path: string, issues: SchemaIssue[]): string[] {
  const ids: string[] = [];
  if (!isUnknownArray(arr)) {
    issues.push({ path, message: 'Expected array.' });
    return ids;
  }
  const seen = new Set<string>();
  for (let i = 0; i < arr.length; i += 1) {
    const item = arr[i];
    if (!isRecord(item)) {
      issues.push({ path: `${path}[${i}]`, message: 'Expected object.' });
      continue;
    }
    const id = item['id'];
    if (checkString(id, `${path}[${i}].id`, issues)) {
      if (seen.has(id)) {
        issues.push({ path: `${path}[${i}].id`, message: `Duplicate ID "${id}".` });
      } else {
        seen.add(id);
        ids.push(id);
      }
    }
  }
  return ids;
}

function checkExactExpectedIds(
  actualIds: readonly string[],
  expectedIds: readonly string[],
  path: string,
  issues: SchemaIssue[],
): void {
  if (actualIds.length !== expectedIds.length) {
    issues.push({
      path,
      message: `Expected exact count ${expectedIds.length}, got ${actualIds.length}.`,
    });
  }
  const actualSet = new Set(actualIds);
  for (const exp of expectedIds) {
    if (!actualSet.has(exp)) {
      issues.push({ path, message: `Missing required scope-locked ID "${exp}".` });
    }
  }
  const expectedSet = new Set(expectedIds);
  for (const act of actualIds) {
    if (!expectedSet.has(act)) {
      issues.push({ path, message: `Unexpected out-of-scope ID "${act}".` });
    }
  }
}

function checkAcyclicDag(
  nodes: readonly { readonly id: string; readonly edges: readonly string[] }[],
  path: string,
  issues: SchemaIssue[],
): void {
  const adj = new Map<string, readonly string[]>();
  const known = new Set<string>();
  for (const node of nodes) {
    known.add(node.id);
    adj.set(node.id, node.edges);
  }
  const state = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];

  function dfs(id: string): void {
    state.set(id, 1);
    stack.push(id);
    for (const next of adj.get(id) ?? []) {
      if (!known.has(next)) {
        issues.push({ path: `${path}.${id}`, message: `Dangling graph reference "${next}".` });
        continue;
      }
      const st = state.get(next) ?? 0;
      if (st === 1) {
        const idx = stack.indexOf(next);
        issues.push({
          path: `${path}.${id}`,
          message: `Cycle detected: ${stack.slice(idx).concat(next).join(' -> ')}.`,
        });
      } else if (st === 0) {
        dfs(next);
      }
    }
    stack.pop();
    state.set(id, 2);
  }

  for (const node of nodes) {
    if ((state.get(node.id) ?? 0) === 0) {
      dfs(node.id);
    }
  }
}

// ---------- Per-domain validators ----------

function validateItems(raw: unknown, issues: SchemaIssue[]): Set<string> {
  const itemIds = new Set<string>();
  if (!isRecord(raw)) {
    issues.push({ path: 'items', message: 'Expected items root object.' });
    return itemIds;
  }
  checkAllowedKeys(raw, new Set(['schemaVersion', 'items']), 'items', issues);
  checkSchemaVersion(raw, 'items', issues);

  const ids = checkUniqueIdArray(raw['items'], 'items.items', issues);
  checkExactExpectedIds(ids, EXPECTED_ITEM_IDS, 'items.items', issues);

  if (!isUnknownArray(raw['items'])) return itemIds;

  const allowedItemKeys = new Set([
    'id',
    'kind',
    'name',
    'description',
    'slot',
    'starter',
    'maxStack',
    'acquisitionId',
    'modifiers',
  ]);
  const allowedModifierKeys = new Set([
    'baseDamage',
    'defense',
    'damageMultiplier',
    'guardDamageReduction',
    'guardArcDeg',
    'healAmount',
    'maxCharges',
  ]);

  for (let i = 0; i < raw['items'].length; i += 1) {
    const item: unknown = raw['items'][i];
    const p = `items.items[${i}]`;
    if (!isRecord(item)) continue;
    checkAllowedKeys(item, allowedItemKeys, p, issues);
    if (typeof item['id'] === 'string') itemIds.add(item['id']);
    checkEnum(
      item['kind'],
      ['weapon', 'shield', 'armor', 'consumable', 'relic'],
      `${p}.kind`,
      issues,
    );
    checkString(item['name'], `${p}.name`, issues);
    checkString(item['description'], `${p}.description`, issues);
    if (item['slot'] !== null) {
      checkEnum(
        item['slot'],
        ['weapon', 'shield', 'helm', 'chest', 'greaves', 'cloak', 'relic'],
        `${p}.slot`,
        issues,
      );
    }
    checkBoolean(item['starter'], `${p}.starter`, issues);
    if (checkNonNegativeInt(item['maxStack'], `${p}.maxStack`, issues) && item['maxStack'] === 0) {
      issues.push({ path: `${p}.maxStack`, message: 'maxStack must be >= 1.' });
    }
    checkString(item['acquisitionId'], `${p}.acquisitionId`, issues);
    if (!isRecord(item['modifiers'])) {
      issues.push({ path: `${p}.modifiers`, message: 'Expected modifiers object.' });
    } else {
      checkAllowedKeys(item['modifiers'], allowedModifierKeys, `${p}.modifiers`, issues);
      for (const [k, v] of Object.entries(item['modifiers'])) {
        checkNonNegative(v, `${p}.modifiers.${k}`, issues);
      }
    }
  }
  return itemIds;
}

function validateSkills(raw: unknown, attackIds: ReadonlySet<string>, issues: SchemaIssue[]): void {
  if (!isRecord(raw)) {
    issues.push({ path: 'skills', message: 'Expected skills root object.' });
    return;
  }
  checkAllowedKeys(raw, new Set(['schemaVersion', 'nodes', 'activeSkills']), 'skills', issues);
  checkSchemaVersion(raw, 'skills', issues);

  const nodeIds = checkUniqueIdArray(raw['nodes'], 'skills.nodes', issues);
  checkExactExpectedIds(nodeIds, EXPECTED_SKILL_NODE_IDS, 'skills.nodes', issues);

  const activeIds = checkUniqueIdArray(raw['activeSkills'], 'skills.activeSkills', issues);
  checkExactExpectedIds(activeIds, EXPECTED_ACTIVE_SKILL_IDS, 'skills.activeSkills', issues);

  const nodeSet = new Set(nodeIds);
  const activeSet = new Set(activeIds);

  const allowedNodeKeys = new Set([
    'id',
    'branch',
    'name',
    'description',
    'cost',
    'prerequisiteIds',
    'effect',
  ]);
  const allowedEffectKeys = new Set(['kind', 'value', 'activeSkillId']);
  const dagNodes: { id: string; edges: string[] }[] = [];

  if (isUnknownArray(raw['nodes'])) {
    for (let i = 0; i < raw['nodes'].length; i += 1) {
      const node: unknown = raw['nodes'][i];
      const p = `skills.nodes[${i}]`;
      if (!isRecord(node)) continue;
      checkAllowedKeys(node, allowedNodeKeys, p, issues);
      checkEnum(node['branch'], ['vanguard', 'warden', 'ashbound'], `${p}.branch`, issues);
      checkString(node['name'], `${p}.name`, issues);
      checkString(node['description'], `${p}.description`, issues);
      if (checkNonNegativeInt(node['cost'], `${p}.cost`, issues) && node['cost'] !== 1) {
        issues.push({ path: `${p}.cost`, message: 'Skill node cost must be 1 per scope lock.' });
      }
      const prereqs: string[] = [];
      if (!isUnknownArray(node['prerequisiteIds'])) {
        issues.push({ path: `${p}.prerequisiteIds`, message: 'Expected array.' });
      } else {
        for (let j = 0; j < node['prerequisiteIds'].length; j += 1) {
          const pr = node['prerequisiteIds'][j];
          if (checkString(pr, `${p}.prerequisiteIds[${j}]`, issues)) {
            if (!nodeSet.has(pr)) {
              issues.push({
                path: `${p}.prerequisiteIds[${j}]`,
                message: `Unknown prerequisite skill node "${pr}".`,
              });
            }
            if (pr === node['id']) {
              issues.push({
                path: `${p}.prerequisiteIds[${j}]`,
                message: 'Skill node cannot list itself as a prerequisite.',
              });
            }
            prereqs.push(pr);
          }
        }
      }
      if (typeof node['id'] === 'string') {
        dagNodes.push({ id: node['id'], edges: prereqs });
      }
      if (!isRecord(node['effect'])) {
        issues.push({ path: `${p}.effect`, message: 'Expected effect object.' });
      } else {
        checkAllowedKeys(node['effect'], allowedEffectKeys, `${p}.effect`, issues);
        checkEnum(
          node['effect']['kind'],
          [
            'lightDamagePct',
            'heavyDamagePct',
            'poiseDamagePct',
            'unlockActiveSkill',
            'guardStaminaCostPct',
            'healAmountFlat',
            'dodgeStaminaCostFlat',
            'resonanceOnHitFlat',
            'parryResonanceFlat',
            'skillResonanceCostFlat',
            'skillDamagePct',
          ],
          `${p}.effect.kind`,
          issues,
        );
        checkFinite(node['effect']['value'], `${p}.effect.value`, issues);
        if (node['effect']['kind'] === 'unlockActiveSkill') {
          const actId = node['effect']['activeSkillId'];
          if (checkString(actId, `${p}.effect.activeSkillId`, issues) && !activeSet.has(actId)) {
            issues.push({
              path: `${p}.effect.activeSkillId`,
              message: `Unknown activeSkillId "${actId}".`,
            });
          }
        }
      }
    }
  }

  checkAcyclicDag(dagNodes, 'skills.nodes', issues);

  const allowedActiveKeys = new Set([
    'id',
    'name',
    'description',
    'unlockNodeId',
    'attackId',
    'staminaCost',
    'resonanceCost',
    'damageMultiplier',
    'poiseDamage',
    'absorbAmount',
    'durationMs',
    'startupMs',
    'activeMs',
    'recoveryMs',
    'cooldownMs',
  ]);

  if (isUnknownArray(raw['activeSkills'])) {
    for (let i = 0; i < raw['activeSkills'].length; i += 1) {
      const sk = raw['activeSkills'][i];
      const p = `skills.activeSkills[${i}]`;
      if (!isRecord(sk)) continue;
      checkAllowedKeys(sk, allowedActiveKeys, p, issues);
      checkString(sk['name'], `${p}.name`, issues);
      checkString(sk['description'], `${p}.description`, issues);
      if (checkString(sk['unlockNodeId'], `${p}.unlockNodeId`, issues)) {
        if (!nodeSet.has(sk['unlockNodeId'])) {
          issues.push({
            path: `${p}.unlockNodeId`,
            message: `Unknown unlockNodeId "${sk['unlockNodeId']}".`,
          });
        }
      }
      if (checkString(sk['attackId'], `${p}.attackId`, issues)) {
        if (!attackIds.has(sk['attackId'])) {
          issues.push({ path: `${p}.attackId`, message: `Unknown attackId "${sk['attackId']}".` });
        }
      }
      checkNonNegative(sk['staminaCost'], `${p}.staminaCost`, issues);
      checkNonNegative(sk['resonanceCost'], `${p}.resonanceCost`, issues);
      checkNonNegative(sk['damageMultiplier'], `${p}.damageMultiplier`, issues);
      checkNonNegative(sk['poiseDamage'], `${p}.poiseDamage`, issues);
      checkNonNegative(sk['absorbAmount'], `${p}.absorbAmount`, issues);
      checkNonNegative(sk['durationMs'], `${p}.durationMs`, issues);
      checkPositive(sk['startupMs'], `${p}.startupMs`, issues);
      checkPositive(sk['activeMs'], `${p}.activeMs`, issues);
      checkPositive(sk['recoveryMs'], `${p}.recoveryMs`, issues);
      checkNonNegative(sk['cooldownMs'], `${p}.cooldownMs`, issues);
    }
  }
}

function validateAttacks(raw: unknown, issues: SchemaIssue[]): Set<string> {
  const attackIds = new Set<string>();
  if (!isRecord(raw)) {
    issues.push({ path: 'attacks', message: 'Expected attacks root object.' });
    return attackIds;
  }
  checkAllowedKeys(raw, new Set(['schemaVersion', 'attacks']), 'attacks', issues);
  checkSchemaVersion(raw, 'attacks', issues);

  const ids = checkUniqueIdArray(raw['attacks'], 'attacks.attacks', issues);
  for (const id of ids) attackIds.add(id);

  if (!isUnknownArray(raw['attacks'])) return attackIds;

  const allowedKeys = new Set([
    'id',
    'owner',
    'name',
    'startupMs',
    'activeMs',
    'recoveryMs',
    'staminaCost',
    'damageMultiplier',
    'poiseDamage',
    'parryable',
    'blockable',
    'unblockable',
    'hitShape',
    'animationId',
    'rangeM',
    'safeOutsideRadiusM',
    'comboSegments',
  ]);
  const allowedSegKeys = new Set(['gapMs', 'activeMs']);

  for (let i = 0; i < raw['attacks'].length; i += 1) {
    const atk: unknown = raw['attacks'][i];
    const p = `attacks.attacks[${i}]`;
    if (!isRecord(atk)) continue;
    checkAllowedKeys(atk, allowedKeys, p, issues);
    checkEnum(atk['owner'], ['player', 'enemy', 'boss'], `${p}.owner`, issues);
    checkString(atk['name'], `${p}.name`, issues);
    checkPositive(atk['startupMs'], `${p}.startupMs`, issues);
    checkPositive(atk['activeMs'], `${p}.activeMs`, issues);
    checkPositive(atk['recoveryMs'], `${p}.recoveryMs`, issues);
    checkNonNegative(atk['staminaCost'], `${p}.staminaCost`, issues);
    checkNonNegative(atk['damageMultiplier'], `${p}.damageMultiplier`, issues);
    checkNonNegative(atk['poiseDamage'], `${p}.poiseDamage`, issues);
    checkBoolean(atk['parryable'], `${p}.parryable`, issues);
    checkBoolean(atk['blockable'], `${p}.blockable`, issues);
    checkBoolean(atk['unblockable'], `${p}.unblockable`, issues);
    if (atk['unblockable'] === true && (atk['parryable'] === true || atk['blockable'] === true)) {
      issues.push({
        path: p,
        message: 'Unblockable attacks must have parryable=false and blockable=false.',
      });
    }
    checkEnum(
      atk['hitShape'],
      ['weapon-sweep', 'self-buff', 'lunge-capsule', 'overhead-arc', 'shield-cone', 'ring-aoe'],
      `${p}.hitShape`,
      issues,
    );
    checkString(atk['animationId'], `${p}.animationId`, issues);
    checkNonNegative(atk['rangeM'], `${p}.rangeM`, issues);
    if (atk['safeOutsideRadiusM'] !== undefined) {
      checkPositive(atk['safeOutsideRadiusM'], `${p}.safeOutsideRadiusM`, issues);
    }
    if (atk['comboSegments'] !== undefined) {
      if (!isUnknownArray(atk['comboSegments'])) {
        issues.push({ path: `${p}.comboSegments`, message: 'Expected array.' });
      } else {
        for (let j = 0; j < atk['comboSegments'].length; j += 1) {
          const seg = atk['comboSegments'][j];
          const sp = `${p}.comboSegments[${j}]`;
          if (!isRecord(seg)) {
            issues.push({ path: sp, message: 'Expected object.' });
            continue;
          }
          checkAllowedKeys(seg, allowedSegKeys, sp, issues);
          checkPositive(seg['gapMs'], `${sp}.gapMs`, issues);
          checkPositive(seg['activeMs'], `${sp}.activeMs`, issues);
        }
      }
    }
  }
  return attackIds;
}

function validateEnemies(
  raw: unknown,
  attackMap: ReadonlyMap<string, Record<string, unknown>>,
  manifestIds: ReadonlySet<string> | null,
  issues: SchemaIssue[],
): Set<string> {
  const enemyIds = new Set<string>();
  if (!isRecord(raw)) {
    issues.push({ path: 'enemies', message: 'Expected enemies root object.' });
    return enemyIds;
  }
  checkAllowedKeys(raw, new Set(['schemaVersion', 'enemies']), 'enemies', issues);
  checkSchemaVersion(raw, 'enemies', issues);

  const ids = checkUniqueIdArray(raw['enemies'], 'enemies.enemies', issues);
  checkExactExpectedIds(ids, EXPECTED_ENEMY_IDS, 'enemies.enemies', issues);
  for (const id of ids) enemyIds.add(id);

  if (!isUnknownArray(raw['enemies'])) return enemyIds;

  const allowedEnemyKeys = new Set([
    'id',
    'name',
    'tier',
    'hp',
    'defense',
    'baseDamage',
    'poise',
    'staggerDurationMs',
    'rewardCinders',
    'heightM',
    'radiusM',
    'perceptionM',
    'sprintHearingM',
    'leashM',
    'rigId',
    'assetId',
    'attackIds',
    'canGuard',
    'canPatrol',
    'canFlank',
    'bossPhases',
  ]);
  const allowedPhaseKeys = new Set([
    'phase',
    'label',
    'minHpRatioExclusive',
    'maxHpRatioInclusive',
    'transitionInvulnMs',
    'armorBroken',
    'attackWeights',
  ]);
  const allowedWeightKeys = new Set(['attackId', 'weight', 'cooldownMs']);

  for (let i = 0; i < raw['enemies'].length; i += 1) {
    const enemy = raw['enemies'][i];
    const p = `enemies.enemies[${i}]`;
    if (!isRecord(enemy)) continue;
    checkAllowedKeys(enemy, allowedEnemyKeys, p, issues);
    checkString(enemy['name'], `${p}.name`, issues);
    const tierValid = checkEnum(enemy['tier'], ['basic', 'elite', 'boss'], `${p}.tier`, issues);
    const tier = tierValid ? (enemy['tier'] as EnemyTier) : null;
    checkPositive(enemy['hp'], `${p}.hp`, issues);
    checkNonNegative(enemy['defense'], `${p}.defense`, issues);
    checkPositive(enemy['baseDamage'], `${p}.baseDamage`, issues);
    checkPositive(enemy['poise'], `${p}.poise`, issues);
    checkPositive(enemy['staggerDurationMs'], `${p}.staggerDurationMs`, issues);
    checkNonNegativeInt(enemy['rewardCinders'], `${p}.rewardCinders`, issues);
    checkPositive(enemy['heightM'], `${p}.heightM`, issues);
    checkPositive(enemy['radiusM'], `${p}.radiusM`, issues);
    checkPositive(enemy['perceptionM'], `${p}.perceptionM`, issues);
    checkPositive(enemy['sprintHearingM'], `${p}.sprintHearingM`, issues);
    checkPositive(enemy['leashM'], `${p}.leashM`, issues);
    if (
      checkString(enemy['rigId'], `${p}.rigId`, issues) &&
      manifestIds &&
      !manifestIds.has(enemy['rigId'])
    ) {
      issues.push({ path: `${p}.rigId`, message: `Unknown manifest rigId "${enemy['rigId']}".` });
    }
    if (
      checkString(enemy['assetId'], `${p}.assetId`, issues) &&
      manifestIds &&
      !manifestIds.has(enemy['assetId'])
    ) {
      issues.push({
        path: `${p}.assetId`,
        message: `Unknown manifest assetId "${enemy['assetId']}".`,
      });
    }
    checkBoolean(enemy['canGuard'], `${p}.canGuard`, issues);
    checkBoolean(enemy['canPatrol'], `${p}.canPatrol`, issues);
    checkBoolean(enemy['canFlank'], `${p}.canFlank`, issues);

    const enemyAttackIds = new Set<string>();
    if (!isUnknownArray(enemy['attackIds']) || enemy['attackIds'].length === 0) {
      issues.push({ path: `${p}.attackIds`, message: 'Expected non-empty attackIds array.' });
    } else {
      for (let j = 0; j < enemy['attackIds'].length; j += 1) {
        const atkId = enemy['attackIds'][j];
        if (!checkString(atkId, `${p}.attackIds[${j}]`, issues)) continue;
        enemyAttackIds.add(atkId);
        const atk = attackMap.get(atkId);
        if (!atk) {
          issues.push({ path: `${p}.attackIds[${j}]`, message: `Unknown attackId "${atkId}".` });
        } else {
          const startup = atk['startupMs'];
          const recovery = atk['recoveryMs'];
          if (typeof startup === 'number') {
            const minAnticipation = tier === 'boss' ? 500 : tier === 'elite' ? 450 : 350;
            if (startup < minAnticipation) {
              issues.push({
                path: `${p}.attackIds[${j}]`,
                message: `Attack "${atkId}" startupMs=${startup} violates >=${minAnticipation}ms anticipation for ${tier}.`,
              });
            }
          }
          if (typeof recovery === 'number' && recovery < 350) {
            issues.push({
              path: `${p}.attackIds[${j}]`,
              message: `Attack "${atkId}" recoveryMs=${recovery} violates >=350ms minimum recovery.`,
            });
          }
        }
      }
    }

    if (enemy['tier'] === 'boss') {
      const phases = enemy['bossPhases'];
      if (!isUnknownArray(phases) || phases.length !== 3) {
        issues.push({ path: `${p}.bossPhases`, message: 'Boss must define exactly 3 phases.' });
      } else {
        const expectedMax = [1.0, 0.65, 0.3];
        const expectedMin = [0.65, 0.3, 0.0];
        let prevMax = Infinity;
        for (let j = 0; j < phases.length; j += 1) {
          const ph = phases[j];
          const pp = `${p}.bossPhases[${j}]`;
          if (!isRecord(ph)) {
            issues.push({ path: pp, message: 'Expected phase object.' });
            continue;
          }
          checkAllowedKeys(ph, allowedPhaseKeys, pp, issues);
          if (ph['phase'] !== j + 1) {
            issues.push({ path: `${pp}.phase`, message: `Expected phase=${j + 1}.` });
          }
          checkString(ph['label'], `${pp}.label`, issues);
          const minR = ph['minHpRatioExclusive'];
          const maxR = ph['maxHpRatioInclusive'];
          if (
            checkFinite(minR, `${pp}.minHpRatioExclusive`, issues) &&
            checkFinite(maxR, `${pp}.maxHpRatioInclusive`, issues)
          ) {
            if (minR >= maxR) {
              issues.push({
                path: pp,
                message: 'minHpRatioExclusive must be < maxHpRatioInclusive.',
              });
            }
            if (maxR >= prevMax) {
              issues.push({
                path: `${pp}.maxHpRatioInclusive`,
                message: 'Boss phase thresholds must be strictly descending.',
              });
            }
            if (
              Math.abs(maxR - (expectedMax[j] ?? -1)) > 1e-6 ||
              Math.abs(minR - (expectedMin[j] ?? -1)) > 1e-6
            ) {
              issues.push({
                path: pp,
                message: `Boss phase ${j + 1} thresholds must match >65% / 30-65% / <=30%.`,
              });
            }
            prevMax = maxR;
          }
          checkNonNegativeInt(ph['transitionInvulnMs'], `${pp}.transitionInvulnMs`, issues);
          checkBoolean(ph['armorBroken'], `${pp}.armorBroken`, issues);
          if (!isUnknownArray(ph['attackWeights']) || ph['attackWeights'].length === 0) {
            issues.push({
              path: `${pp}.attackWeights`,
              message: 'Expected non-empty attackWeights.',
            });
          } else {
            for (let k = 0; k < ph['attackWeights'].length; k += 1) {
              const aw = ph['attackWeights'][k];
              const awp = `${pp}.attackWeights[${k}]`;
              if (!isRecord(aw)) {
                issues.push({ path: awp, message: 'Expected object.' });
                continue;
              }
              checkAllowedKeys(aw, allowedWeightKeys, awp, issues);
              if (
                checkString(aw['attackId'], `${awp}.attackId`, issues) &&
                !enemyAttackIds.has(aw['attackId'])
              ) {
                issues.push({
                  path: `${awp}.attackId`,
                  message: `Attack "${aw['attackId']}" not listed on boss.`,
                });
              }
              checkPositive(aw['weight'], `${awp}.weight`, issues);
              checkNonNegative(aw['cooldownMs'], `${awp}.cooldownMs`, issues);
            }
          }
        }
      }
    } else if (enemy['bossPhases'] !== undefined) {
      issues.push({ path: `${p}.bossPhases`, message: 'Only boss tier may define bossPhases.' });
    }
  }
  return enemyIds;
}

function validateNpcs(
  raw: unknown,
  chunkIds: ReadonlySet<string>,
  questIds: ReadonlySet<string>,
  manifestIds: ReadonlySet<string> | null,
  issues: SchemaIssue[],
): Set<string> {
  const npcIds = new Set<string>();
  if (!isRecord(raw)) {
    issues.push({ path: 'npcs', message: 'Expected npcs root object.' });
    return npcIds;
  }
  checkAllowedKeys(raw, new Set(['schemaVersion', 'npcs']), 'npcs', issues);
  checkSchemaVersion(raw, 'npcs', issues);

  const ids = checkUniqueIdArray(raw['npcs'], 'npcs.npcs', issues);
  checkExactExpectedIds(ids, EXPECTED_NPC_IDS, 'npcs.npcs', issues);
  for (const id of ids) npcIds.add(id);

  if (!isUnknownArray(raw['npcs'])) return npcIds;

  const allowedNpcKeys = new Set([
    'id',
    'name',
    'title',
    'chunkId',
    'assetId',
    'position',
    'services',
    'questIds',
    'dialogue',
  ]);
  const allowedDialogueKeys = new Set(['id', 'text']);

  for (let i = 0; i < raw['npcs'].length; i += 1) {
    const npc: unknown = raw['npcs'][i];
    const p = `npcs.npcs[${i}]`;
    if (!isRecord(npc)) continue;
    checkAllowedKeys(npc, allowedNpcKeys, p, issues);
    checkString(npc['name'], `${p}.name`, issues);
    checkString(npc['title'], `${p}.title`, issues);
    if (checkString(npc['chunkId'], `${p}.chunkId`, issues) && !chunkIds.has(npc['chunkId'])) {
      issues.push({ path: `${p}.chunkId`, message: `Unknown chunkId "${npc['chunkId']}".` });
    }
    if (
      checkString(npc['assetId'], `${p}.assetId`, issues) &&
      manifestIds &&
      !manifestIds.has(npc['assetId'])
    ) {
      issues.push({
        path: `${p}.assetId`,
        message: `Unknown manifest assetId "${npc['assetId']}".`,
      });
    }
    checkVec3(npc['position'], `${p}.position`, issues);
    if (!isUnknownArray(npc['services']) || npc['services'].length === 0) {
      issues.push({ path: `${p}.services`, message: 'Expected non-empty services array.' });
    } else {
      for (let j = 0; j < npc['services'].length; j += 1) {
        checkEnum(
          npc['services'][j],
          ['dialogue', 'quest-main-ember', 'quest-side-echo', 'level-up', 'weapon-upgrade'],
          `${p}.services[${j}]`,
          issues,
        );
      }
    }
    if (!isUnknownArray(npc['questIds'])) {
      issues.push({ path: `${p}.questIds`, message: 'Expected questIds array.' });
    } else {
      for (let j = 0; j < npc['questIds'].length; j += 1) {
        const qid = npc['questIds'][j];
        if (checkString(qid, `${p}.questIds[${j}]`, issues) && !questIds.has(qid)) {
          issues.push({ path: `${p}.questIds[${j}]`, message: `Unknown questId "${qid}".` });
        }
      }
    }
    checkUniqueIdArray(npc['dialogue'], `${p}.dialogue`, issues);
    if (isUnknownArray(npc['dialogue'])) {
      for (let j = 0; j < npc['dialogue'].length; j += 1) {
        const line = npc['dialogue'][j];
        if (!isRecord(line)) continue;
        checkAllowedKeys(line, allowedDialogueKeys, `${p}.dialogue[${j}]`, issues);
        checkString(line['text'], `${p}.dialogue[${j}].text`, issues);
      }
    }
  }
  return npcIds;
}

function validateQuests(
  raw: unknown,
  itemIds: ReadonlySet<string>,
  npcIds: ReadonlySet<string>,
  chunkIds: ReadonlySet<string>,
  shortcutIds: ReadonlySet<string>,
  enemyIds: ReadonlySet<string>,
  landmarkIds: ReadonlySet<string>,
  issues: SchemaIssue[],
): Set<string> {
  const questIds = new Set<string>();
  if (!isRecord(raw)) {
    issues.push({ path: 'quests', message: 'Expected quests root object.' });
    return questIds;
  }
  checkAllowedKeys(raw, new Set(['schemaVersion', 'quests']), 'quests', issues);
  checkSchemaVersion(raw, 'quests', issues);

  const ids = checkUniqueIdArray(raw['quests'], 'quests.quests', issues);
  checkExactExpectedIds(ids, EXPECTED_QUEST_IDS, 'quests.quests', issues);
  for (const id of ids) questIds.add(id);

  if (!isUnknownArray(raw['quests'])) return questIds;

  const allowedQuestKeys = new Set([
    'id',
    'kind',
    'title',
    'summary',
    'rewardCinders',
    'rewardItemId',
    'startStepId',
    'steps',
  ]);
  const allowedStepKeys = new Set([
    'id',
    'title',
    'description',
    'triggerKind',
    'targetId',
    'nextStepId',
  ]);

  for (let i = 0; i < raw['quests'].length; i += 1) {
    const q: unknown = raw['quests'][i];
    const p = `quests.quests[${i}]`;
    if (!isRecord(q)) continue;
    checkAllowedKeys(q, allowedQuestKeys, p, issues);
    checkEnum(q['kind'], ['main', 'side'], `${p}.kind`, issues);
    checkString(q['title'], `${p}.title`, issues);
    checkString(q['summary'], `${p}.summary`, issues);
    checkNonNegativeInt(q['rewardCinders'], `${p}.rewardCinders`, issues);
    if (q['rewardItemId'] !== null) {
      if (
        checkString(q['rewardItemId'], `${p}.rewardItemId`, issues) &&
        !itemIds.has(q['rewardItemId'])
      ) {
        issues.push({
          path: `${p}.rewardItemId`,
          message: `Unknown rewardItemId "${q['rewardItemId']}".`,
        });
      }
    }

    const stepIds = checkUniqueIdArray(q['steps'], `${p}.steps`, issues);
    const stepSet = new Set(stepIds);
    if (
      checkString(q['startStepId'], `${p}.startStepId`, issues) &&
      !stepSet.has(q['startStepId'])
    ) {
      issues.push({
        path: `${p}.startStepId`,
        message: `Unknown startStepId "${q['startStepId']}".`,
      });
    }

    const dagNodes: { id: string; edges: string[] }[] = [];
    if (isUnknownArray(q['steps'])) {
      for (let j = 0; j < q['steps'].length; j += 1) {
        const st = q['steps'][j];
        const sp = `${p}.steps[${j}]`;
        if (!isRecord(st)) continue;
        checkAllowedKeys(st, allowedStepKeys, sp, issues);
        checkString(st['title'], `${sp}.title`, issues);
        checkString(st['description'], `${sp}.description`, issues);
        const tkValid = checkEnum(
          st['triggerKind'],
          ['reach-zone', 'talk-npc', 'open-shortcut', 'defeat-enemy', 'inspect-landmark'],
          `${sp}.triggerKind`,
          issues,
        );
        if (checkString(st['targetId'], `${sp}.targetId`, issues) && tkValid) {
          const targetId = st['targetId'];
          const tk = st['triggerKind'];
          if (tk === 'reach-zone' && !chunkIds.has(targetId)) {
            issues.push({ path: `${sp}.targetId`, message: `Unknown chunkId "${targetId}".` });
          } else if (tk === 'talk-npc' && !npcIds.has(targetId)) {
            issues.push({ path: `${sp}.targetId`, message: `Unknown npcId "${targetId}".` });
          } else if (tk === 'open-shortcut' && !shortcutIds.has(targetId)) {
            issues.push({ path: `${sp}.targetId`, message: `Unknown shortcutId "${targetId}".` });
          } else if (tk === 'defeat-enemy' && !enemyIds.has(targetId)) {
            issues.push({ path: `${sp}.targetId`, message: `Unknown enemyId "${targetId}".` });
          } else if (tk === 'inspect-landmark' && !landmarkIds.has(targetId)) {
            issues.push({ path: `${sp}.targetId`, message: `Unknown landmarkId "${targetId}".` });
          }
        }
        const edges: string[] = [];
        if (st['nextStepId'] !== null) {
          if (checkString(st['nextStepId'], `${sp}.nextStepId`, issues)) {
            if (!stepSet.has(st['nextStepId'])) {
              issues.push({
                path: `${sp}.nextStepId`,
                message: `Unknown nextStepId "${st['nextStepId']}".`,
              });
            }
            edges.push(st['nextStepId']);
          }
        }
        if (typeof st['id'] === 'string') {
          dagNodes.push({ id: st['id'], edges });
        }
      }
    }
    checkAcyclicDag(dagNodes, `${p}.steps`, issues);
  }
  return questIds;
}

function validateRegion(
  raw: unknown,
  itemIds: ReadonlySet<string>,
  enemyIds: ReadonlySet<string>,
  issues: SchemaIssue[],
): {
  chunkIds: Set<string>;
  shrineIds: Set<string>;
  shortcutIds: Set<string>;
  landmarkIds: Set<string>;
} {
  const chunkIds = new Set<string>();
  const shrineIds = new Set<string>();
  const shortcutIds = new Set<string>();
  const landmarkIds = new Set<string>();

  if (!isRecord(raw)) {
    issues.push({ path: 'region', message: 'Expected region root object.' });
    return { chunkIds, shrineIds, shortcutIds, landmarkIds };
  }
  checkAllowedKeys(
    raw,
    new Set([
      'schemaVersion',
      'id',
      'name',
      'initialSpawnShrineId',
      'chunks',
      'shrines',
      'shortcuts',
      'landmarks',
      'pickups',
      'spawns',
      'navNodes',
    ]),
    'region',
    issues,
  );
  checkSchemaVersion(raw, 'region', issues);
  checkString(raw['id'], 'region.id', issues);
  checkString(raw['name'], 'region.name', issues);

  const cIds = checkUniqueIdArray(raw['chunks'], 'region.chunks', issues);
  checkExactExpectedIds(cIds, EXPECTED_CHUNK_IDS, 'region.chunks', issues);
  for (const id of cIds) chunkIds.add(id);

  const shIds = checkUniqueIdArray(raw['shrines'], 'region.shrines', issues);
  checkExactExpectedIds(shIds, EXPECTED_SHRINE_IDS, 'region.shrines', issues);
  for (const id of shIds) shrineIds.add(id);

  const scIds = checkUniqueIdArray(raw['shortcuts'], 'region.shortcuts', issues);
  checkExactExpectedIds(scIds, EXPECTED_SHORTCUT_IDS, 'region.shortcuts', issues);
  for (const id of scIds) shortcutIds.add(id);

  const lmIds = checkUniqueIdArray(raw['landmarks'], 'region.landmarks', issues);
  for (const id of lmIds) landmarkIds.add(id);

  checkUniqueIdArray(raw['pickups'], 'region.pickups', issues);
  checkUniqueIdArray(raw['spawns'], 'region.spawns', issues);
  const navIds = checkUniqueIdArray(raw['navNodes'], 'region.navNodes', issues);
  const navSet = new Set(navIds);

  if (
    checkString(raw['initialSpawnShrineId'], 'region.initialSpawnShrineId', issues) &&
    !shrineIds.has(raw['initialSpawnShrineId'])
  ) {
    issues.push({
      path: 'region.initialSpawnShrineId',
      message: `Unknown initialSpawnShrineId "${raw['initialSpawnShrineId']}".`,
    });
  }

  const allowedChunkKeys = new Set([
    'id',
    'name',
    'kind',
    'boundsMin',
    'boundsMax',
    'connectedChunkIds',
    'bossArena',
  ]);
  const allowedArenaKeys = new Set(['center', 'radiusM', 'recoveryDropSafePoint']);

  if (isUnknownArray(raw['chunks'])) {
    for (let i = 0; i < raw['chunks'].length; i += 1) {
      const ch: unknown = raw['chunks'][i];
      const p = `region.chunks[${i}]`;
      if (!isRecord(ch)) continue;
      checkAllowedKeys(ch, allowedChunkKeys, p, issues);
      checkString(ch['name'], `${p}.name`, issues);
      checkEnum(ch['kind'], ['hub', 'subzone', 'dungeon'], `${p}.kind`, issues);
      checkVec3(ch['boundsMin'], `${p}.boundsMin`, issues);
      checkVec3(ch['boundsMax'], `${p}.boundsMax`, issues);
      if (!isUnknownArray(ch['connectedChunkIds']) || ch['connectedChunkIds'].length === 0) {
        issues.push({ path: `${p}.connectedChunkIds`, message: 'Expected non-empty array.' });
      } else {
        for (let j = 0; j < ch['connectedChunkIds'].length; j += 1) {
          const cid = ch['connectedChunkIds'][j];
          if (checkString(cid, `${p}.connectedChunkIds[${j}]`, issues)) {
            if (!chunkIds.has(cid)) {
              issues.push({
                path: `${p}.connectedChunkIds[${j}]`,
                message: `Unknown chunkId "${cid}".`,
              });
            }
            if (cid === ch['id']) {
              issues.push({
                path: `${p}.connectedChunkIds[${j}]`,
                message: 'Chunk cannot connect to itself.',
              });
            }
          }
        }
      }
      if (ch['bossArena'] !== undefined) {
        const arena = ch['bossArena'];
        if (!isRecord(arena)) {
          issues.push({ path: `${p}.bossArena`, message: 'Expected bossArena object.' });
        } else {
          checkAllowedKeys(arena, allowedArenaKeys, `${p}.bossArena`, issues);
          checkVec3(arena['center'], `${p}.bossArena.center`, issues);
          checkPositive(arena['radiusM'], `${p}.bossArena.radiusM`, issues);
          checkVec3(arena['recoveryDropSafePoint'], `${p}.bossArena.recoveryDropSafePoint`, issues);
        }
      }
    }
  }

  const allowedShrineKeys = new Set([
    'id',
    'name',
    'chunkId',
    'position',
    'spawnFacingRad',
    'startsUnlocked',
  ]);
  if (isUnknownArray(raw['shrines'])) {
    for (let i = 0; i < raw['shrines'].length; i += 1) {
      const sh = raw['shrines'][i];
      const p = `region.shrines[${i}]`;
      if (!isRecord(sh)) continue;
      checkAllowedKeys(sh, allowedShrineKeys, p, issues);
      checkString(sh['name'], `${p}.name`, issues);
      if (checkString(sh['chunkId'], `${p}.chunkId`, issues) && !chunkIds.has(sh['chunkId'])) {
        issues.push({ path: `${p}.chunkId`, message: `Unknown chunkId "${sh['chunkId']}".` });
      }
      checkVec3(sh['position'], `${p}.position`, issues);
      checkFinite(sh['spawnFacingRad'], `${p}.spawnFacingRad`, issues);
      checkBoolean(sh['startsUnlocked'], `${p}.startsUnlocked`, issues);
    }
  }

  const allowedShortcutKeys = new Set([
    'id',
    'name',
    'chunkId',
    'connectsChunks',
    'position',
    'unlockFromSide',
  ]);
  if (isUnknownArray(raw['shortcuts'])) {
    for (let i = 0; i < raw['shortcuts'].length; i += 1) {
      const sc = raw['shortcuts'][i];
      const p = `region.shortcuts[${i}]`;
      if (!isRecord(sc)) continue;
      checkAllowedKeys(sc, allowedShortcutKeys, p, issues);
      checkString(sc['name'], `${p}.name`, issues);
      if (checkString(sc['chunkId'], `${p}.chunkId`, issues) && !chunkIds.has(sc['chunkId'])) {
        issues.push({ path: `${p}.chunkId`, message: `Unknown chunkId "${sc['chunkId']}".` });
      }
      if (!isUnknownArray(sc['connectsChunks']) || sc['connectsChunks'].length !== 2) {
        issues.push({ path: `${p}.connectsChunks`, message: 'Expected 2-tuple of chunkIds.' });
      } else {
        for (let j = 0; j < 2; j += 1) {
          const cid = sc['connectsChunks'][j];
          if (checkString(cid, `${p}.connectsChunks[${j}]`, issues) && !chunkIds.has(cid)) {
            issues.push({
              path: `${p}.connectsChunks[${j}]`,
              message: `Unknown chunkId "${cid}".`,
            });
          }
        }
      }
      checkVec3(sc['position'], `${p}.position`, issues);
      if (
        checkString(sc['unlockFromSide'], `${p}.unlockFromSide`, issues) &&
        !chunkIds.has(sc['unlockFromSide'])
      ) {
        issues.push({
          path: `${p}.unlockFromSide`,
          message: `Unknown chunkId "${sc['unlockFromSide']}".`,
        });
      }
    }
  }

  const allowedLandmarkKeys = new Set(['id', 'name', 'chunkId', 'position', 'inspectable']);
  if (isUnknownArray(raw['landmarks'])) {
    for (let i = 0; i < raw['landmarks'].length; i += 1) {
      const lm = raw['landmarks'][i];
      const p = `region.landmarks[${i}]`;
      if (!isRecord(lm)) continue;
      checkAllowedKeys(lm, allowedLandmarkKeys, p, issues);
      checkString(lm['name'], `${p}.name`, issues);
      if (checkString(lm['chunkId'], `${p}.chunkId`, issues) && !chunkIds.has(lm['chunkId'])) {
        issues.push({ path: `${p}.chunkId`, message: `Unknown chunkId "${lm['chunkId']}".` });
      }
      checkVec3(lm['position'], `${p}.position`, issues);
      checkBoolean(lm['inspectable'], `${p}.inspectable`, issues);
    }
  }

  const allowedPickupKeys = new Set(['id', 'itemId', 'chunkId', 'position', 'quantity']);
  if (isUnknownArray(raw['pickups'])) {
    for (let i = 0; i < raw['pickups'].length; i += 1) {
      const pk = raw['pickups'][i];
      const p = `region.pickups[${i}]`;
      if (!isRecord(pk)) continue;
      checkAllowedKeys(pk, allowedPickupKeys, p, issues);
      if (checkString(pk['itemId'], `${p}.itemId`, issues) && !itemIds.has(pk['itemId'])) {
        issues.push({ path: `${p}.itemId`, message: `Unknown itemId "${pk['itemId']}".` });
      }
      if (checkString(pk['chunkId'], `${p}.chunkId`, issues) && !chunkIds.has(pk['chunkId'])) {
        issues.push({ path: `${p}.chunkId`, message: `Unknown chunkId "${pk['chunkId']}".` });
      }
      checkVec3(pk['position'], `${p}.position`, issues);
      if (checkNonNegativeInt(pk['quantity'], `${p}.quantity`, issues) && pk['quantity'] < 1) {
        issues.push({ path: `${p}.quantity`, message: 'Pickup quantity must be >= 1.' });
      }
    }
  }

  const allowedSpawnKeys = new Set([
    'id',
    'enemyId',
    'chunkId',
    'position',
    'patrolRadiusM',
    'isOnboardingFirstEncounter',
  ]);
  const countsByChunkAndEnemy = new Map<string, number>();

  if (isUnknownArray(raw['spawns'])) {
    for (let i = 0; i < raw['spawns'].length; i += 1) {
      const sp = raw['spawns'][i];
      const p = `region.spawns[${i}]`;
      if (!isRecord(sp)) continue;
      checkAllowedKeys(sp, allowedSpawnKeys, p, issues);
      if (checkString(sp['enemyId'], `${p}.enemyId`, issues) && !enemyIds.has(sp['enemyId'])) {
        issues.push({ path: `${p}.enemyId`, message: `Unknown enemyId "${sp['enemyId']}".` });
      }
      if (checkString(sp['chunkId'], `${p}.chunkId`, issues) && !chunkIds.has(sp['chunkId'])) {
        issues.push({ path: `${p}.chunkId`, message: `Unknown chunkId "${sp['chunkId']}".` });
      }
      checkVec3(sp['position'], `${p}.position`, issues);
      checkNonNegative(sp['patrolRadiusM'], `${p}.patrolRadiusM`, issues);
      if (sp['isOnboardingFirstEncounter'] !== undefined) {
        checkBoolean(sp['isOnboardingFirstEncounter'], `${p}.isOnboardingFirstEncounter`, issues);
      }
      if (typeof sp['chunkId'] === 'string' && typeof sp['enemyId'] === 'string') {
        const key = `${sp['chunkId']}:${sp['enemyId']}`;
        countsByChunkAndEnemy.set(key, (countsByChunkAndEnemy.get(key) ?? 0) + 1);
      }
    }
  }

  // Enforce exact encounter counts from 01-GAME-DESIGN.md ("3; 2+3; 2+1; 2+2; 1")
  const expectedEncounters: readonly [string, string, number][] = [
    ['subzone-village', 'hollow-soldier', 3],
    ['subzone-woods', 'hollow-soldier', 2],
    ['subzone-woods', 'ash-hound', 3],
    ['subzone-chapel', 'hollow-soldier', 2],
    ['subzone-chapel', 'fallen-knight', 1],
    ['dungeon-crypt', 'hollow-soldier', 2],
    ['dungeon-crypt', 'ash-hound', 2],
    ['dungeon-crypt', 'hollow-guard', 1],
  ];
  let expectedTotalSpawns = 0;
  for (const [chunkId, enemyId, count] of expectedEncounters) {
    expectedTotalSpawns += count;
    const actual = countsByChunkAndEnemy.get(`${chunkId}:${enemyId}`) ?? 0;
    if (actual !== count) {
      issues.push({
        path: 'region.spawns',
        message: `Expected ${count} "${enemyId}" spawns in "${chunkId}", got ${actual}.`,
      });
    }
  }
  if (isUnknownArray(raw['spawns']) && raw['spawns'].length !== expectedTotalSpawns) {
    issues.push({
      path: 'region.spawns',
      message: `Expected total ${expectedTotalSpawns} spawns, got ${raw['spawns'].length}.`,
    });
  }

  const allowedNavKeys = new Set(['id', 'chunkId', 'position', 'clearanceRadiusM', 'neighborIds']);
  if (isUnknownArray(raw['navNodes'])) {
    if (raw['navNodes'].length === 0) {
      issues.push({ path: 'region.navNodes', message: 'Expected non-empty navNodes.' });
    }
    for (let i = 0; i < raw['navNodes'].length; i += 1) {
      const nv = raw['navNodes'][i];
      const p = `region.navNodes[${i}]`;
      if (!isRecord(nv)) continue;
      checkAllowedKeys(nv, allowedNavKeys, p, issues);
      if (checkString(nv['chunkId'], `${p}.chunkId`, issues) && !chunkIds.has(nv['chunkId'])) {
        issues.push({ path: `${p}.chunkId`, message: `Unknown chunkId "${nv['chunkId']}".` });
      }
      checkVec3(nv['position'], `${p}.position`, issues);
      checkPositive(nv['clearanceRadiusM'], `${p}.clearanceRadiusM`, issues);
      if (!isUnknownArray(nv['neighborIds']) || nv['neighborIds'].length === 0) {
        issues.push({ path: `${p}.neighborIds`, message: 'Expected non-empty neighborIds.' });
      } else {
        for (let j = 0; j < nv['neighborIds'].length; j += 1) {
          const nid = nv['neighborIds'][j];
          if (checkString(nid, `${p}.neighborIds[${j}]`, issues)) {
            if (!navSet.has(nid)) {
              issues.push({ path: `${p}.neighborIds[${j}]`, message: `Unknown navNode "${nid}".` });
            }
            if (nid === nv['id']) {
              issues.push({
                path: `${p}.neighborIds[${j}]`,
                message: 'NavNode cannot link to itself.',
              });
            }
          }
        }
      }
    }
  }

  return { chunkIds, shrineIds, shortcutIds, landmarkIds };
}

function validateCombatTuning(
  raw: unknown,
  itemIds: ReadonlySet<string>,
  issues: SchemaIssue[],
): void {
  if (!isRecord(raw)) {
    issues.push({ path: 'combatTuning', message: 'Expected combatTuning root object.' });
    return;
  }
  checkAllowedKeys(
    raw,
    new Set(['schemaVersion', 'simulation', 'hero', 'combat', 'ai', 'camera', 'renderBudgets']),
    'combatTuning',
    issues,
  );
  checkSchemaVersion(raw, 'combatTuning', issues);

  const checkNumericBlock = (
    block: unknown,
    keys: readonly string[],
    path: string,
    allowNegativeKeys: ReadonlySet<string> = new Set(),
  ): void => {
    if (!isRecord(block)) {
      issues.push({ path, message: 'Expected object.' });
      return;
    }
    checkAllowedKeys(block, new Set(keys), path, issues);
    for (const k of keys) {
      if (allowNegativeKeys.has(k)) {
        checkFinite(block[k], `${path}.${k}`, issues);
      } else {
        checkNonNegative(block[k], `${path}.${k}`, issues);
      }
    }
  };

  checkNumericBlock(
    raw['simulation'],
    ['fixedHz', 'fixedDtSec', 'maxAccumClampMs', 'maxStepsPerFrame', 'inputBufferMs', 'snapshotHz'],
    'combatTuning.simulation',
  );

  if (!isRecord(raw['hero'])) {
    issues.push({ path: 'combatTuning.hero', message: 'Expected hero object.' });
  } else {
    const hero = raw['hero'];
    checkAllowedKeys(
      hero,
      new Set([
        'id',
        'heightM',
        'radiusM',
        'baseHp',
        'hpPerVit',
        'baseStamina',
        'staminaPerEnd',
        'skillDamagePerWill',
        'minLevel',
        'maxLevel',
        'levelCostBaseCinders',
        'levelCostStepCinders',
        'walkSpeedMps',
        'runSpeedMps',
        'sprintSpeedMps',
        'accelMps2',
        'decelMps2',
        'maxSlopeDeg',
        'maxStepHeightM',
        'startingEquipped',
      ]),
      'combatTuning.hero',
      issues,
    );
    checkString(hero['id'], 'combatTuning.hero.id', issues);
    for (const k of [
      'heightM',
      'radiusM',
      'baseHp',
      'hpPerVit',
      'baseStamina',
      'staminaPerEnd',
      'skillDamagePerWill',
      'minLevel',
      'maxLevel',
      'levelCostBaseCinders',
      'levelCostStepCinders',
      'walkSpeedMps',
      'runSpeedMps',
      'sprintSpeedMps',
      'accelMps2',
      'decelMps2',
      'maxSlopeDeg',
      'maxStepHeightM',
    ]) {
      checkPositive(hero[k], `combatTuning.hero.${k}`, issues);
    }
    if (!isUnknownArray(hero['startingEquipped'])) {
      issues.push({ path: 'combatTuning.hero.startingEquipped', message: 'Expected array.' });
    } else {
      for (let i = 0; i < hero['startingEquipped'].length; i += 1) {
        const iid = hero['startingEquipped'][i];
        if (
          checkString(iid, `combatTuning.hero.startingEquipped[${i}]`, issues) &&
          !itemIds.has(iid)
        ) {
          issues.push({
            path: `combatTuning.hero.startingEquipped[${i}]`,
            message: `Unknown itemId "${iid}".`,
          });
        }
      }
    }
  }

  if (!isRecord(raw['combat'])) {
    issues.push({ path: 'combatTuning.combat', message: 'Expected combat object.' });
  } else {
    const c = raw['combat'];
    checkAllowedKeys(
      c,
      new Set([
        'staminaRegenPerSec',
        'staminaRegenDelayMs',
        'sprintStaminaPerSec',
        'comboInputWindowMs',
        'dodgeCancelRecoveryWindowMs',
        'startupAimAssistDeg',
        'dodge',
        'parry',
        'guard',
        'heal',
        'resonance',
        'poise',
        'hitStop',
        'weaponUpgrade',
        'interaction',
      ]),
      'combatTuning.combat',
      issues,
    );
    for (const k of [
      'staminaRegenPerSec',
      'staminaRegenDelayMs',
      'sprintStaminaPerSec',
      'comboInputWindowMs',
      'dodgeCancelRecoveryWindowMs',
      'startupAimAssistDeg',
    ]) {
      checkPositive(c[k], `combatTuning.combat.${k}`, issues);
    }
    checkNumericBlock(
      c['dodge'],
      ['startupMs', 'activeIframeMs', 'recoveryMs', 'staminaCost', 'displacementM'],
      'combatTuning.combat.dodge',
    );
    checkNumericBlock(
      c['parry'],
      [
        'startupMs',
        'activeMs',
        'recoveryMs',
        'staminaCost',
        'perfectWindowStartMs',
        'perfectWindowEndMs',
        'normalCounterWindowMs',
        'perfectCounterWindowMs',
        'perfectResonanceGain',
      ],
      'combatTuning.combat.parry',
    );
    checkNumericBlock(
      c['guard'],
      [
        'arcHalfAngleDeg',
        'damageReductionRatio',
        'staminaDrainFactor',
        'minStaminaDrain',
        'guardBreakStaggerMs',
      ],
      'combatTuning.combat.guard',
    );
    checkNumericBlock(
      c['heal'],
      [
        'startupMs',
        'activeMs',
        'recoveryMs',
        'flaskHealAmount',
        'flaskMaxCharges',
        'balmHealAmount',
      ],
      'combatTuning.combat.heal',
    );
    checkNumericBlock(
      c['resonance'],
      ['max', 'gainOnHit', 'gainOnKill', 'gainOnPerfectParry'],
      'combatTuning.combat.resonance',
    );
    checkNumericBlock(
      c['poise'],
      ['resetDelayMs', 'staggerCooldownMs', 'basicStaggerMs', 'eliteStaggerMs', 'bossStaggerMs'],
      'combatTuning.combat.poise',
    );
    checkNumericBlock(
      c['hitStop'],
      ['lightMs', 'heavyMs', 'perfectParryMs'],
      'combatTuning.combat.hitStop',
    );
    checkNumericBlock(
      c['weaponUpgrade'],
      [
        'maxUpgradeLevel',
        'plus1CostCinders',
        'plus1BonusDamage',
        'plus2CostCinders',
        'plus2BonusDamage',
      ],
      'combatTuning.combat.weaponUpgrade',
    );
    checkNumericBlock(
      c['interaction'],
      ['cindersRecoverRadiusM', 'npcInteractRadiusM'],
      'combatTuning.combat.interaction',
    );
  }

  checkNumericBlock(
    raw['ai'],
    [
      'maxActiveNearbyRegular',
      'maxSimultaneousAttackTokens',
      'awarenessRadiusM',
      'sprintHearingRadiusM',
      'leashRadiusM',
      'navReplanHz',
      'bossArenaRadiusM',
      'bossCurseSafeOutsideM',
    ],
    'combatTuning.ai',
  );

  checkNumericBlock(
    raw['camera'],
    [
      'fovDeg',
      'followDistanceM',
      'bossFollowDistanceM',
      'shoulderOffsetM',
      'pivotHeightM',
      'minPitchDeg',
      'maxPitchDeg',
      'followSmoothingMs',
      'rotationSmoothingMs',
      'occlusionInwardMs',
      'occlusionOutwardMs',
      'lockOnAcquireM',
      'lockOnBreakM',
      'lockOnLosGraceMs',
      'shakeMaxTranslationM',
      'shakeMaxRotationDeg',
      'shakeDecayMs',
    ],
    'combatTuning.camera',
    new Set(['minPitchDeg']),
  );

  checkNumericBlock(
    raw['renderBudgets'],
    [
      'normalMaxDrawCalls',
      'normalMaxVisibleTris',
      'normalMaxParticles',
      'bossMaxDrawCalls',
      'bossMaxVisibleTris',
      'bossMaxParticles',
      'maxShadowedDirectionalLights',
      'maxShadowedLocalLights',
      'maxLocalLightsPerMesh',
      'maxShadowCasters',
      'highShadowMapSize',
      'lowShadowMapSize',
      'highMaxTextureMiB',
      'lowMaxTextureMiB',
      'highRenderScale',
      'lowRenderScale',
      'maxInitialTransferMiB',
      'maxTotalTransferMiB',
      'maxPerChunkTransferMiB',
    ],
    'combatTuning.renderBudgets',
  );
}

// ---------- Public validation entrypoints ----------

export function validateAssetManifest(raw: unknown): SchemaValidationResult<AssetManifest> {
  const issues: SchemaIssue[] = [];
  if (!isRecord(raw)) {
    return { ok: false, issues: [{ path: 'manifest', message: 'Expected manifest root object.' }] };
  }
  checkAllowedKeys(raw, new Set(['schemaVersion', 'assets']), 'manifest', issues);
  checkSchemaVersion(raw, 'manifest', issues);

  const ids = checkUniqueIdArray(raw['assets'], 'manifest.assets', issues);
  checkExactExpectedIds(ids, EXPECTED_MANIFEST_IDS, 'manifest.assets', issues);

  const allowedAssetKeys = new Set([
    'schemaVersion',
    'id',
    'category',
    'description',
    'generatorVersion',
    'seed',
    'method',
    'format',
    'dimensions',
    'triangleBudgets',
    'lods',
    'textureBytes',
    'hash',
    'provenance',
    'rightsStatus',
    'status',
  ]);
  const allowedTriKeys = new Set(['lod0', 'lod1', 'lod2']);
  const allowedLodKeys = new Set(['level', 'maxTriangles', 'screenThresholdPx']);
  const allowedProvKeys = new Set(['author', 'source', 'createdAt', 'prompt', 'tool', 'notes']);

  if (isUnknownArray(raw['assets'])) {
    for (let i = 0; i < raw['assets'].length; i += 1) {
      const asset: unknown = raw['assets'][i];
      const p = `manifest.assets[${i}]`;
      if (!isRecord(asset)) continue;
      checkAllowedKeys(asset, allowedAssetKeys, p, issues);
      checkSchemaVersion(asset, p, issues);
      checkEnum(
        asset['category'],
        [
          'character',
          'enemy',
          'boss',
          'npc',
          'weapon',
          'rig',
          'animation',
          'environment',
          'vfx',
          'ui',
          'audio',
        ],
        `${p}.category`,
        issues,
      );
      checkString(asset['description'], `${p}.description`, issues);
      checkString(asset['generatorVersion'], `${p}.generatorVersion`, issues);
      checkNonNegativeInt(asset['seed'], `${p}.seed`, issues);
      checkEnum(
        asset['method'],
        ['procedural-ts', 'procedural-svg', 'procedural-webaudio', 'authored-json'],
        `${p}.method`,
        issues,
      );
      checkEnum(
        asset['format'],
        ['babylon-mesh', 'json-rig', 'json-clip', 'svg-atlas', 'webaudio-synth'],
        `${p}.format`,
        issues,
      );
      if (!isRecord(asset['dimensions'])) {
        issues.push({ path: `${p}.dimensions`, message: 'Expected dimensions object.' });
      } else {
        for (const [dk, dv] of Object.entries(asset['dimensions'])) {
          checkPositive(dv, `${p}.dimensions.${dk}`, issues);
        }
      }
      if (!isRecord(asset['triangleBudgets'])) {
        issues.push({ path: `${p}.triangleBudgets`, message: 'Expected triangleBudgets object.' });
      } else {
        checkAllowedKeys(asset['triangleBudgets'], allowedTriKeys, `${p}.triangleBudgets`, issues);
        const l0 = asset['triangleBudgets']['lod0'];
        const l1 = asset['triangleBudgets']['lod1'];
        const l2 = asset['triangleBudgets']['lod2'];
        checkNonNegativeInt(l0, `${p}.triangleBudgets.lod0`, issues);
        checkNonNegativeInt(l1, `${p}.triangleBudgets.lod1`, issues);
        checkNonNegativeInt(l2, `${p}.triangleBudgets.lod2`, issues);
        if (typeof l0 === 'number' && typeof l1 === 'number' && typeof l2 === 'number') {
          if (l1 > l0 || l2 > l1) {
            issues.push({
              path: `${p}.triangleBudgets`,
              message: 'Triangle budgets must satisfy lod0 >= lod1 >= lod2.',
            });
          }
        }
      }
      if (!isUnknownArray(asset['lods'])) {
        issues.push({ path: `${p}.lods`, message: 'Expected lods array.' });
      } else {
        for (let j = 0; j < asset['lods'].length; j += 1) {
          const lod = asset['lods'][j];
          const lp = `${p}.lods[${j}]`;
          if (!isRecord(lod)) {
            issues.push({ path: lp, message: 'Expected object.' });
            continue;
          }
          checkAllowedKeys(lod, allowedLodKeys, lp, issues);
          if (lod['level'] !== 0 && lod['level'] !== 1 && lod['level'] !== 2) {
            issues.push({ path: `${lp}.level`, message: 'LOD level must be 0, 1, or 2.' });
          }
          checkNonNegativeInt(lod['maxTriangles'], `${lp}.maxTriangles`, issues);
          checkNonNegativeInt(lod['screenThresholdPx'], `${lp}.screenThresholdPx`, issues);
        }
      }
      checkNonNegativeInt(asset['textureBytes'], `${p}.textureBytes`, issues);
      checkString(asset['hash'], `${p}.hash`, issues);
      if (!isRecord(asset['provenance'])) {
        issues.push({ path: `${p}.provenance`, message: 'Expected provenance object.' });
      } else {
        checkAllowedKeys(asset['provenance'], allowedProvKeys, `${p}.provenance`, issues);
        checkString(asset['provenance']['author'], `${p}.provenance.author`, issues);
        checkString(asset['provenance']['source'], `${p}.provenance.source`, issues);
        checkString(asset['provenance']['createdAt'], `${p}.provenance.createdAt`, issues);
        if (asset['provenance']['prompt'] !== null) {
          checkString(asset['provenance']['prompt'], `${p}.provenance.prompt`, issues);
        }
        checkString(asset['provenance']['tool'], `${p}.provenance.tool`, issues);
        checkString(asset['provenance']['notes'], `${p}.provenance.notes`, issues);
      }
      checkEnum(
        asset['rightsStatus'],
        ['original-internal', 'development-pending-review'],
        `${p}.rightsStatus`,
        issues,
      );
      checkEnum(
        asset['status'],
        ['planned', 'generated', 'validated', 'art-approved'],
        `${p}.status`,
        issues,
      );
    }
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }
  return { ok: true, value: raw as unknown as AssetManifest };
}

export function validateGateConfig(raw: unknown): SchemaValidationResult<GateConfig> {
  const issues: SchemaIssue[] = [];
  if (!isRecord(raw)) {
    return {
      ok: false,
      issues: [{ path: 'gateConfig', message: 'Expected gateConfig root object.' }],
    };
  }
  checkAllowedKeys(
    raw,
    new Set(['schemaVersion', 'activeMilestone', 'qaScenePerfMetrics', 'bundleBudgets']),
    'gateConfig',
    issues,
  );
  checkSchemaVersion(raw, 'gateConfig', issues);
  checkString(raw['activeMilestone'], 'gateConfig.activeMilestone', issues);

  if (!isRecord(raw['qaScenePerfMetrics'])) {
    issues.push({ path: 'gateConfig.qaScenePerfMetrics', message: 'Expected object.' });
  } else {
    const qm = raw['qaScenePerfMetrics'];
    checkAllowedKeys(
      qm,
      new Set(['required', 'notApplicable', 'reason', 'metricsPath']),
      'gateConfig.qaScenePerfMetrics',
      issues,
    );
    checkBoolean(qm['required'], 'gateConfig.qaScenePerfMetrics.required', issues);
    checkBoolean(qm['notApplicable'], 'gateConfig.qaScenePerfMetrics.notApplicable', issues);
    checkString(qm['reason'], 'gateConfig.qaScenePerfMetrics.reason', issues);
    checkString(qm['metricsPath'], 'gateConfig.qaScenePerfMetrics.metricsPath', issues);
    if (qm['required'] === qm['notApplicable']) {
      issues.push({
        path: 'gateConfig.qaScenePerfMetrics',
        message: 'required and notApplicable must be mutually exclusive.',
      });
    }
  }

  if (!isRecord(raw['bundleBudgets'])) {
    issues.push({ path: 'gateConfig.bundleBudgets', message: 'Expected object.' });
  } else {
    const bb = raw['bundleBudgets'];
    checkAllowedKeys(
      bb,
      new Set(['maxInitialTransferBytes', 'maxTotalTransferBytes', 'maxPerChunkBytes']),
      'gateConfig.bundleBudgets',
      issues,
    );
    checkPositive(
      bb['maxInitialTransferBytes'],
      'gateConfig.bundleBudgets.maxInitialTransferBytes',
      issues,
    );
    checkPositive(
      bb['maxTotalTransferBytes'],
      'gateConfig.bundleBudgets.maxTotalTransferBytes',
      issues,
    );
    checkPositive(bb['maxPerChunkBytes'], 'gateConfig.bundleBudgets.maxPerChunkBytes', issues);
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }
  return { ok: true, value: raw as unknown as GateConfig };
}

export function validateGameDataBundle(
  rawBundle: {
    readonly items: unknown;
    readonly skills: unknown;
    readonly attacks: unknown;
    readonly enemies: unknown;
    readonly npcs: unknown;
    readonly quests: unknown;
    readonly region: unknown;
    readonly combatTuning: unknown;
  },
  manifest?: AssetManifest,
): SchemaValidationResult<GameDataBundle> {
  const issues: SchemaIssue[] = [];
  const manifestIds = manifest ? new Set(manifest.assets.map((a) => a.id)) : null;

  const itemIds = validateItems(rawBundle.items, issues);
  const attackIds = validateAttacks(rawBundle.attacks, issues);

  const attackMap = new Map<string, Record<string, unknown>>();
  if (isRecord(rawBundle.attacks) && isUnknownArray(rawBundle.attacks['attacks'])) {
    for (const atk of rawBundle.attacks['attacks']) {
      if (isRecord(atk) && typeof atk['id'] === 'string') {
        attackMap.set(atk['id'], atk);
      }
    }
  }

  validateSkills(rawBundle.skills, attackIds, issues);
  const enemyIds = validateEnemies(rawBundle.enemies, attackMap, manifestIds, issues);
  const { chunkIds, shortcutIds, landmarkIds } = validateRegion(
    rawBundle.region,
    itemIds,
    enemyIds,
    issues,
  );

  // Extract npcIds before quest validation, then cross-check NPCs against validated questIds.
  const preNpcIds = new Set<string>();
  if (isRecord(rawBundle.npcs) && isUnknownArray(rawBundle.npcs['npcs'])) {
    for (const npc of rawBundle.npcs['npcs']) {
      if (isRecord(npc) && typeof npc['id'] === 'string') {
        preNpcIds.add(npc['id']);
      }
    }
  }

  const questIds = validateQuests(
    rawBundle.quests,
    itemIds,
    preNpcIds,
    chunkIds,
    shortcutIds,
    enemyIds,
    landmarkIds,
    issues,
  );

  validateNpcs(rawBundle.npcs, chunkIds, questIds, manifestIds, issues);
  validateCombatTuning(rawBundle.combatTuning, itemIds, issues);

  if (issues.length > 0) {
    return { ok: false, issues };
  }
  return {
    ok: true,
    value: rawBundle as unknown as GameDataBundle,
  };
}
