import { createEventQueue, type EventQueue } from '../../core/events/game-events';
import {
  DEFAULT_KEY_BINDINGS,
  rebindAction,
  resetBindings,
  type BindableInputId,
  type InputCode,
} from '../../core/input/input-bindings';
import {
  SAVE_SCHEMA_VERSION,
  type SaveLoadResult,
  type SaveRepositoryPort,
  type UserSettings,
} from '../../core/save/save-port';
import {
  loadValidatedData,
  type ActiveSkillDefinition,
  type CombatTuningCatalog,
  type EnemiesCatalog,
  type EquipmentSlot,
  type ItemKind,
  type NpcsCatalog,
  type QuestKind,
  type QuestsCatalog,
  type RegionCatalog,
  type SkillBranch,
  type SkillsCatalog,
} from '../../data';
import { createEncounterDirector, type EncounterDirector } from '../world/encounter-director';
import {
  createOnboardingPromptStateMachine,
  type OnboardingPromptSnapshot,
  type OnboardingPromptStateMachine,
} from '../world/onboarding-prompts';
import { createRegionGraph, type RegionGraph } from '../world/region-graph';
import { createShortcutController, type ShortcutController } from '../world/shortcuts';
import { createShrineController, type ShrineController } from '../world/shrines';
import {
  createDeathCheckpointController,
  type DeathCheckpointController,
  type PlayerDeathInput,
} from './death-and-checkpoint';
import {
  createInventoryEquipmentController,
  EQUIPMENT_SLOTS,
  type InventoryEquipmentController,
} from './inventory-and-equipment';
import {
  createProgressionSkillsController,
  type ActiveSkillId,
  type HeroAttributeId,
  type HeroAttributes,
  type PlayerDerivedStats,
  type ProgressionSkillsController,
} from './progression-and-skills';
import {
  createQuestsNpcsController,
  KEEPER_NPC_ID,
  MAIN_QUEST_ID,
  type QuestsNpcsController,
} from './quests-and-npcs';

export type GameScreenId =
  | 'boot'
  | 'main-menu'
  | 'hud'
  | 'pause'
  | 'inventory'
  | 'character-skills'
  | 'quests'
  | 'map'
  | 'dialogue'
  | 'smith'
  | 'shrine'
  | 'death'
  | 'completion'
  | 'settings'
  | 'error';

export const GAME_SCREEN_IDS: readonly GameScreenId[] = [
  'boot',
  'main-menu',
  'hud',
  'pause',
  'inventory',
  'character-skills',
  'quests',
  'map',
  'dialogue',
  'smith',
  'shrine',
  'death',
  'completion',
  'settings',
  'error',
] as const;

export const BOSS_PHASE_THRESHOLDS_PCT: readonly [65, 30] = [65, 30];
export const DEFAULT_CAMERA_SENSITIVITY = 1.0;
export const DEFAULT_AUDIO_MASTER = 0.8;
export const DEFAULT_AUDIO_AMBIENCE = 0.7;
export const DEFAULT_AUDIO_SFX = 0.9;
export const UNDISCOVERED_MAP_LABEL = '???';
export const MAX_PROGRESS_PCT = 100;
export const MIN_PROGRESS_PCT = 0;

const SLOT_LABELS: Readonly<Record<EquipmentSlot, string>> = {
  weapon: 'Weapon',
  shield: 'Shield',
  helm: 'Helm',
  chest: 'Chest',
  greaves: 'Greaves',
  cloak: 'Cloak',
  relic: 'Relic',
};

const READ_ONLY_SPEND_REASON =
  'Leveling and skill unlocks are only available at an Ember Shrine or The Keeper.';
const IN_COMBAT_SAVE_QUIT_REASON = 'Cannot Save & Quit while in active combat.';

export interface BootUiState {
  readonly progressPct: number;
  readonly taskLabel: string;
  readonly error: {
    readonly title: string;
    readonly message: string;
    readonly technicalDetail: string;
  } | null;
}

export interface MainMenuSaveSummary {
  readonly checkpointName: string;
  readonly level: number;
  readonly regionName: string;
  readonly savedAt: string;
}

export interface MainMenuUiState {
  readonly hasSave: boolean;
  readonly recoveredFromFallback: boolean;
  readonly saveSummary: MainMenuSaveSummary | null;
  readonly continueDisabledReason: string | null;
  readonly confirmNewGameOverwrite: boolean;
}

export interface HudLockOnTargetState {
  readonly id: string;
  readonly label: string;
  readonly hp: number;
  readonly maxHp: number;
  readonly poise: number;
  readonly maxPoise: number;
  readonly unblockable: boolean;
  readonly staggered: boolean;
  readonly distanceM: number;
}

export interface HudBossBarState {
  readonly active: boolean;
  readonly name: string;
  readonly hp: number;
  readonly maxHp: number;
  readonly phase: 1 | 2 | 3;
  readonly phaseThresholdsPct: readonly [65, 30];
  readonly staggered: boolean;
}

export interface HudUiState {
  readonly hp: number;
  readonly maxHp: number;
  readonly hpTrailPct: number;
  readonly stamina: number;
  readonly maxStamina: number;
  readonly resonance: number;
  readonly maxResonance: number;
  readonly flaskCharges: number;
  readonly maxFlaskCharges: number;
  readonly balmCount: number;
  readonly cinders: number;
  readonly emberShieldActive: boolean;
  readonly emberShieldAbsorb: number;
  readonly unlockedActiveSkills: readonly ActiveSkillId[];
  readonly combatState: string;
  readonly gait: string;
  readonly activeChunkId: string;
  readonly activeChunkName: string;
  readonly interactPrompt: string | null;
  readonly onboardingPrompt: OnboardingPromptSnapshot | null;
  readonly objectiveText: string;
  readonly objectiveExpanded: boolean;
  readonly lastOutcome: string | null;
  readonly lockOnTarget: HudLockOnTargetState | null;
  readonly boss: HudBossBarState | null;
  readonly ariaAnnouncement: string | null;
}

export interface PauseUiState {
  readonly canSaveAndQuit: boolean;
  readonly saveQuitDisabledReason: string | null;
  readonly requiresExplicitResume: boolean;
  readonly pauseReason: string | null;
}

export interface InventoryUiEntry {
  readonly itemId: string;
  readonly name: string;
  readonly kind: ItemKind;
  readonly description: string;
  readonly slot: EquipmentSlot | null;
  readonly quantity: number;
  readonly maxStack: number;
  readonly equipped: boolean;
  readonly starter: boolean;
  readonly canEquip: boolean;
  readonly canUse: boolean;
  readonly disabledReason: string | null;
  readonly modifiersSummary: string;
}

export interface EquipmentSlotUiEntry {
  readonly slot: EquipmentSlot;
  readonly label: string;
  readonly itemId: string | null;
  readonly itemName: string | null;
  readonly empty: boolean;
  readonly lockedStarter: boolean;
}

export interface InventoryCompareStats {
  readonly baseWeaponDamage: number;
  readonly effectiveWeaponPower: number;
  readonly defense: number;
  readonly damageMultiplier: number;
  readonly guardDamageReduction: number;
  readonly guardArcDeg: number;
}

export interface InventoryUiState {
  readonly items: readonly InventoryUiEntry[];
  readonly equippedSlots: readonly EquipmentSlotUiEntry[];
  readonly activeTab: 'equipment' | 'items';
  readonly selectedItemId: string | null;
  readonly compareStats: InventoryCompareStats;
}

export type SkillNodeStatus = 'locked' | 'available' | 'unlocked';

export interface SkillNodeUiEntry {
  readonly id: string;
  readonly branch: SkillBranch;
  readonly name: string;
  readonly description: string;
  readonly cost: number;
  readonly prerequisiteIds: readonly string[];
  readonly status: SkillNodeStatus;
  readonly unlockDisabledReason: string | null;
}

export interface CharacterAndSkillsUiState {
  readonly level: number;
  readonly maxLevel: number;
  readonly canSpendHere: boolean;
  readonly readOnlyReason: string | null;
  readonly nextLevelCost: number | null;
  readonly cinders: number;
  readonly skillPoints: number;
  readonly stats: HeroAttributes;
  readonly derivedStats: PlayerDerivedStats;
  readonly nodes: readonly SkillNodeUiEntry[];
  readonly activeSkills: readonly ActiveSkillDefinition[];
  readonly selectedNodeId: string | null;
}

export interface QuestUiEntry {
  readonly id: string;
  readonly kind: QuestKind;
  readonly title: string;
  readonly summary: string;
  readonly currentStepId: string;
  readonly currentStepTitle: string;
  readonly currentStepDescription: string;
  readonly completedStepCount: number;
  readonly totalSteps: number;
  readonly completed: boolean;
  readonly rewardCinders: number;
  readonly rewardItemId: string | null;
}

export interface QuestsUiState {
  readonly quests: readonly QuestUiEntry[];
  readonly activeFilter: 'main' | 'side';
  readonly selectedQuestId: string | null;
}

export interface MapNodeUiEntry {
  readonly chunkId: string;
  readonly name: string;
  readonly discovered: boolean;
  readonly current: boolean;
  readonly connectedChunkIds: readonly string[];
}

export interface MapShortcutUiEntry {
  readonly id: string;
  readonly name: string;
  readonly connectsChunks: readonly [string, string];
  readonly opened: boolean;
}

export interface MapShrineUiEntry {
  readonly id: string;
  readonly name: string;
  readonly chunkId: string;
  readonly unlocked: boolean;
  readonly activeCheckpoint: boolean;
}

export interface MapUiState {
  readonly activeChunkId: string;
  readonly activeChunkName: string;
  readonly nodes: readonly MapNodeUiEntry[];
  readonly shortcuts: readonly MapShortcutUiEntry[];
  readonly shrines: readonly MapShrineUiEntry[];
  readonly currentObjective: string;
}

export interface DialogueUiState {
  readonly npcId: string | null;
  readonly npcName: string;
  readonly npcTitle: string;
  readonly lines: readonly string[];
  readonly lineIndex: number;
  readonly services: readonly string[];
  readonly completedText: string | null;
}

export interface SmithUiState {
  readonly upgradeLevel: number;
  readonly maxUpgradeLevel: number;
  readonly currentBonusDamage: number;
  readonly nextBonusDamage: number | null;
  readonly costCinders: number | null;
  readonly cinders: number;
  readonly canUpgrade: boolean;
  readonly disabledReason: string | null;
}

export interface ShrineFastTravelTargetUi {
  readonly id: string;
  readonly name: string;
  readonly chunkName: string;
}

export interface ShrineUiState {
  readonly shrineId: string | null;
  readonly shrineName: string;
  readonly checkpointName: string;
  readonly fastTravelTargets: readonly ShrineFastTravelTargetUi[];
  readonly fastTravelBlockedReason: string | null;
  readonly savePending: boolean;
  readonly saveError: string | null;
}

export interface DeathUiState {
  readonly droppedCindersAmount: number;
  readonly checkpointName: string;
  readonly inputReady: boolean;
}

export interface CompletionUiState {
  readonly bossDefeated: boolean;
  readonly defeatedAtIso: string | null;
  readonly completedQuestsCount: number;
  readonly totalQuests: number;
  readonly cinders: number;
  readonly level: number;
}

export interface SettingsUiState {
  readonly draft: UserSettings;
  readonly conflictWarning: string | null;
  readonly dirty: boolean;
  readonly openedFrom: 'main-menu' | 'pause';
}

export interface ErrorModalUiState {
  readonly title: string;
  readonly message: string;
  readonly technicalDetail: string;
  readonly retryActionId: string | null;
}

export interface GameUiSnapshot {
  readonly screen: GameScreenId;
  readonly screenStack: readonly GameScreenId[];
  readonly simulationFrozen: boolean;
  readonly boot: BootUiState;
  readonly mainMenu: MainMenuUiState;
  readonly hud: HudUiState;
  readonly pause: PauseUiState;
  readonly inventory: InventoryUiState;
  readonly characterAndSkills: CharacterAndSkillsUiState;
  readonly quests: QuestsUiState;
  readonly map: MapUiState;
  readonly dialogue: DialogueUiState;
  readonly smith: SmithUiState;
  readonly shrine: ShrineUiState;
  readonly death: DeathUiState;
  readonly completion: CompletionUiState;
  readonly settings: SettingsUiState;
  readonly errorModal: ErrorModalUiState | null;
}

export type SettingsDraftPatch = Partial<
  Pick<UserSettings, 'qualityTier' | 'reducedMotion' | 'cameraSensitivity'>
> & {
  readonly audio?: Partial<UserSettings['audio']>;
  readonly keyBindingChange?: {
    readonly action: BindableInputId;
    readonly code: InputCode;
  };
};

export interface GameUiCommandHandler {
  newJourney(confirmed?: boolean): Promise<boolean> | boolean;
  continueJourney(): Promise<boolean>;
  openSettings(from: 'main-menu' | 'pause'): void;
  openScreen(screen: GameScreenId): void;
  goBackOneLevel(): void;
  resumeGameplay(): void;
  continueAfterCompletion?: () => void;
  equipOrUseItem(itemId: string): boolean;
  unequipSlot(slot: EquipmentSlot): boolean;
  levelUpAttribute(attr: HeroAttributeId): boolean;
  unlockSkillNode(nodeId: string): boolean;
  smithUpgradeWeapon(): boolean;
  shrineRest(): Promise<boolean>;
  shrineFastTravel(shrineId: string): boolean;
  dialogueNext(): void;
  dialogueLeave(): void;
  respawnAtShrine(): Promise<boolean>;
  returnToMainMenu(saveFirst?: boolean): Promise<boolean>;
  updateSettingsDraft(patch: SettingsDraftPatch): void;
  applySettings(): Promise<boolean>;
  resetSettingsToDefault(): void;
  retryLastFailed(): Promise<boolean>;
  dismissError(): void;
  toggleObjectiveLog(): void;
  dismissOnboardingPrompt?: () => void;
  setInventoryTab?: (tab: 'equipment' | 'items') => void;
  selectInventoryItem?: (itemId: string | null) => void;
  selectSkillNode?: (nodeId: string | null) => void;
  setQuestFilter?: (filter: 'main' | 'side') => void;
  selectQuest?: (questId: string | null) => void;
}

export interface GameSessionHudRuntimeState {
  readonly hp: number;
  readonly maxHp: number;
  readonly hpTrailPct: number;
  readonly stamina: number;
  readonly maxStamina: number;
  readonly resonance: number;
  readonly maxResonance: number;
  readonly emberShieldActive: boolean;
  readonly emberShieldAbsorb: number;
  readonly combatState: string;
  readonly gait: string;
  readonly activeChunkId: string;
  readonly interactPrompt: string | null;
  readonly lastOutcome: string | null;
  readonly inActiveCombat: boolean;
  readonly nearShrineOrKeeper: boolean;
  readonly activeShrineId: string | null;
  readonly lockOnTarget: HudLockOnTargetState | null;
  readonly boss: HudBossBarState | null;
  readonly deathInputReady: boolean;
}

export interface GameSessionOptions {
  readonly initialScreen?: GameScreenId;
  readonly saveRepo?: SaveRepositoryPort;
  readonly eventQueue?: EventQueue;
  readonly region?: RegionCatalog;
  readonly questsCatalog?: QuestsCatalog;
  readonly npcsCatalog?: NpcsCatalog;
  readonly skillsCatalog?: SkillsCatalog;
  readonly enemiesCatalog?: EnemiesCatalog;
  readonly tuning?: CombatTuningCatalog;
  readonly inventory?: InventoryEquipmentController;
  readonly progression?: ProgressionSkillsController;
  readonly shrines?: ShrineController;
  readonly shortcuts?: ShortcutController;
  readonly encounters?: EncounterDirector;
  readonly quests?: QuestsNpcsController;
  readonly deathCheckpoint?: DeathCheckpointController;
  readonly onboarding?: OnboardingPromptStateMachine;
  readonly regionGraph?: RegionGraph;
  readonly onSnapshotChanged?: (snapshot: GameUiSnapshot, immediate: boolean) => void;
}

export interface GameSessionControllers {
  readonly inventory: InventoryEquipmentController;
  readonly progression: ProgressionSkillsController;
  readonly shrines: ShrineController;
  readonly shortcuts: ShortcutController;
  readonly encounters: EncounterDirector;
  readonly quests: QuestsNpcsController;
  readonly deathCheckpoint: DeathCheckpointController;
  readonly onboarding: OnboardingPromptStateMachine;
  readonly regionGraph: RegionGraph;
  readonly eventQueue: EventQueue;
}

export interface GameSession {
  readonly commands: GameUiCommandHandler;
  getSnapshot(): GameUiSnapshot;
  subscribe(listener: (snapshot: GameUiSnapshot, immediate: boolean) => void): () => void;
  setBootProgress(
    progressPct: number,
    taskLabel: string,
    error?: {
      readonly title: string;
      readonly message: string;
      readonly technicalDetail: string;
    } | null,
  ): GameUiSnapshot;
  refreshMainMenuFromSave(): Promise<GameUiSnapshot>;
  updateHudRuntime(
    patch: Partial<GameSessionHudRuntimeState>,
    ariaAnnouncement?: string | null,
  ): GameUiSnapshot;
  announceWorldEvent(message: string): GameUiSnapshot;
  openDialogue(npcId: string, tick?: number): boolean;
  openShrine(shrineId: string): boolean;
  openSmith(): boolean;
  triggerDeath(input: PlayerDeathInput): Promise<GameUiSnapshot>;
  recordBossDefeated(rewardCinders?: number, tick?: number): Promise<boolean>;
  triggerCompletion(defeatedAtIso?: string): Promise<GameUiSnapshot>;
  flushPendingPersistence(): Promise<void>;
  setPauseState(opts: {
    readonly requiresExplicitResume?: boolean;
    readonly pauseReason?: string | null;
  }): GameUiSnapshot;
  getControllers(): GameSessionControllers;
}

export function createDefaultSessionUserSettings(): UserSettings {
  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    qualityTier: 'high',
    reducedMotion: false,
    cameraSensitivity: DEFAULT_CAMERA_SENSITIVITY,
    audio: {
      master: DEFAULT_AUDIO_MASTER,
      ambience: DEFAULT_AUDIO_AMBIENCE,
      sfx: DEFAULT_AUDIO_SFX,
      muted: false,
    },
    keyBindings: { ...DEFAULT_KEY_BINDINGS },
  };
}

function summarizeItemModifiers(
  def: ReturnType<InventoryEquipmentController['getAllItemDefinitions']>[number],
): string {
  const parts: string[] = [];
  if (def.modifiers.baseDamage !== undefined) {
    parts.push(`Base Damage ${def.modifiers.baseDamage}`);
  }
  if (def.modifiers.defense !== undefined && def.modifiers.defense > 0) {
    parts.push(`Defense +${def.modifiers.defense}`);
  }
  if (def.modifiers.damageMultiplier !== undefined) {
    const pct = Math.round((def.modifiers.damageMultiplier - 1) * 100);
    parts.push(`Damage +${pct}%`);
  }
  if (def.modifiers.guardDamageReduction !== undefined) {
    const pct = Math.round(def.modifiers.guardDamageReduction * 100);
    parts.push(`Guard ${pct}%`);
  }
  if (def.modifiers.guardArcDeg !== undefined) {
    parts.push(`Arc ±${def.modifiers.guardArcDeg}°`);
  }
  if (def.modifiers.healAmount !== undefined) {
    parts.push(`Restores ${def.modifiers.healAmount} HP`);
  }
  return parts.length > 0 ? parts.join(' · ') : 'Equipment gear';
}

function cloneSettings(settings: UserSettings): UserSettings {
  return {
    schemaVersion: settings.schemaVersion,
    qualityTier: settings.qualityTier,
    reducedMotion: settings.reducedMotion,
    cameraSensitivity: settings.cameraSensitivity,
    audio: { ...settings.audio },
    keyBindings: { ...settings.keyBindings },
  };
}

function sanitizeInteractPrompt(prompt: string | null): string | null {
  if (prompt === null) {
    return null;
  }
  const stripped = prompt.replace(/^\[E\]\s*/i, '').trim();
  return stripped.length > 0 ? stripped : null;
}

export function createInitialGameUiSnapshot(): GameUiSnapshot {
  const session = createGameSession({ initialScreen: 'boot' });
  return session.getSnapshot();
}

export function createGameSession(options: GameSessionOptions = {}): GameSession {
  const bundle = loadValidatedData().bundle;
  const region = options.region ?? bundle.region;
  const questsCatalog = options.questsCatalog ?? bundle.quests;
  const npcsCatalog = options.npcsCatalog ?? bundle.npcs;
  const skillsCatalog = options.skillsCatalog ?? bundle.skills;
  const enemiesCatalog = options.enemiesCatalog ?? bundle.enemies;
  const tuning = options.tuning ?? bundle.combatTuning;
  const bossEnemyDef = enemiesCatalog.enemies.find((e) => e.id === 'hollow-guard');

  const eventQueue = options.eventQueue ?? createEventQueue();
  const regionGraph = options.regionGraph ?? createRegionGraph(region);
  const inventory =
    options.inventory ?? createInventoryEquipmentController({ items: bundle.items });
  const progression =
    options.progression ?? createProgressionSkillsController({ skills: skillsCatalog, tuning });
  const shrines = options.shrines ?? createShrineController({ region, eventQueue });
  const shortcuts = options.shortcuts ?? createShortcutController({ region, eventQueue });
  const encounters =
    options.encounters ??
    createEncounterDirector({
      region,
      enemies: bundle.enemies,
      attacks: bundle.attacks,
      tuning,
    });
  const quests =
    options.quests ??
    createQuestsNpcsController({
      quests: questsCatalog,
      npcs: npcsCatalog,
      region,
      tuning,
      inventory,
      progression,
      eventQueue,
    });
  const deathCheckpoint =
    options.deathCheckpoint ??
    createDeathCheckpointController({
      inventory,
      progression,
      shrines,
      shortcuts,
      encounters,
      quests,
      region,
      questCatalog: questsCatalog,
      tuning,
      eventQueue,
    });
  const onboarding = options.onboarding ?? createOnboardingPromptStateMachine();
  const saveRepo = options.saveRepo;

  const listeners = new Set<(snapshot: GameUiSnapshot, immediate: boolean) => void>();
  if (options.onSnapshotChanged) {
    listeners.add(options.onSnapshotChanged);
  }

  let screenStack: GameScreenId[] = [options.initialScreen ?? 'main-menu'];
  const initialShrine = shrines.getActiveCheckpoint();
  const discoveredChunkIds = new Set<string>([initialShrine.chunkId]);

  let bootState: BootUiState = {
    progressPct: MIN_PROGRESS_PCT,
    taskLabel: 'Preparing Ashen March...',
    error: null,
  };

  let mainMenuState: MainMenuUiState = {
    hasSave: false,
    recoveredFromFallback: false,
    saveSummary: null,
    continueDisabledReason: 'No saved expedition found.',
    confirmNewGameOverwrite: false,
  };

  let hudRuntime: GameSessionHudRuntimeState = {
    hp: tuning.hero.baseHp,
    maxHp: tuning.hero.baseHp,
    hpTrailPct: MAX_PROGRESS_PCT,
    stamina: tuning.hero.baseStamina,
    maxStamina: tuning.hero.baseStamina,
    resonance: 0,
    maxResonance: tuning.combat.resonance.max,
    emberShieldActive: false,
    emberShieldAbsorb: 0,
    combatState: 'idle',
    gait: 'idle',
    activeChunkId: initialShrine.chunkId,
    interactPrompt: null,
    lastOutcome: null,
    inActiveCombat: false,
    nearShrineOrKeeper: false,
    activeShrineId: initialShrine.id,
    lockOnTarget: null,
    boss: null,
    deathInputReady: true,
  };

  let objectiveExpanded = true;
  let lastAriaAnnouncement: string | null = null;
  let requiresExplicitResume = false;
  let pauseReason: string | null = null;

  let inventoryTab: 'equipment' | 'items' = 'equipment';
  let selectedItemId: string | null = null;
  let selectedNodeId: string | null = skillsCatalog.nodes[0]?.id ?? null;
  let questFilter: 'main' | 'side' = 'main';
  let selectedQuestId: string | null = questsCatalog.quests[0]?.id ?? null;

  let dialogueState: DialogueUiState = {
    npcId: null,
    npcName: '',
    npcTitle: '',
    lines: [],
    lineIndex: 0,
    services: [],
    completedText: null,
  };

  let shrineState: {
    shrineId: string | null;
    savePending: boolean;
    saveError: string | null;
  } = {
    shrineId: initialShrine.id,
    savePending: false,
    saveError: null,
  };

  let deathState: DeathUiState = {
    droppedCindersAmount: 0,
    checkpointName: initialShrine.name,
    inputReady: true,
  };

  let completionDefeatedAtIso: string | null = null;
  let pendingCompletionFinale = false;
  let completionPresented = false;
  let pendingPersistencePromise: Promise<unknown> | null = null;

  let appliedSettings: UserSettings = createDefaultSessionUserSettings();
  let settingsDraft: UserSettings = createDefaultSessionUserSettings();
  let settingsConflictWarning: string | null = null;
  let settingsDirty = false;
  let settingsOpenedFrom: 'main-menu' | 'pause' = 'main-menu';

  let errorModal: ErrorModalUiState | null = null;

  function currentScreen(): GameScreenId {
    return screenStack[screenStack.length - 1] ?? 'main-menu';
  }

  function currentObjectiveText(): string {
    const allQuests = quests.getAllQuests();
    const activeMain = allQuests.find((q) => q.definition.kind === 'main' && !q.completed);
    if (activeMain) {
      return activeMain.currentStep.title;
    }
    const completedMain = allQuests.find((q) => q.definition.kind === 'main' && q.completed);
    if (completedMain) {
      return 'The First Ember Restored';
    }
    return 'Explore Ashen March';
  }

  function isSpendAllowedHere(): boolean {
    if (screenStack.includes('shrine')) {
      return true;
    }
    if (screenStack.includes('dialogue') && dialogueState.npcId === KEEPER_NPC_ID) {
      return true;
    }
    return hudRuntime.nearShrineOrKeeper;
  }

  function buildSnapshot(): GameUiSnapshot {
    const screen = currentScreen();
    const equipMods = inventory.getEquipmentModifiers();
    const derived = progression.getDerivedStats(equipMods);
    const activeChunk = regionGraph.getChunk(hudRuntime.activeChunkId);
    const activeChunkName = activeChunk?.name ?? hudRuntime.activeChunkId;
    const objectiveText = currentObjectiveText();

    // Inventory view
    const ownedEntries: InventoryUiEntry[] = [];
    for (const def of inventory.getAllItemDefinitions()) {
      const qty = inventory.getOwnedQuantity(def.id);
      if (qty <= 0) {
        continue;
      }
      const equipped = def.slot !== null && inventory.getEquippedItemId(def.slot) === def.id;
      const blockedByCombat = def.slot !== null && hudRuntime.inActiveCombat;
      const canEquip = def.slot !== null && !equipped && !blockedByCombat;
      const canUse = def.kind === 'consumable' && qty > 0;
      let disabledReason: string | null = null;
      if (def.slot !== null && equipped) {
        disabledReason = 'Already equipped.';
      } else if (blockedByCombat) {
        disabledReason = 'Cannot change equipment while in active combat.';
      } else if (def.kind === 'consumable' && qty <= 0) {
        disabledReason = 'No charges remaining.';
      }
      ownedEntries.push({
        itemId: def.id,
        name: def.name,
        kind: def.kind,
        description: def.description,
        slot: def.slot,
        quantity: qty,
        maxStack: def.maxStack,
        equipped,
        starter: def.starter,
        canEquip,
        canUse,
        disabledReason,
        modifiersSummary: summarizeItemModifiers(def),
      });
    }

    const equippedSlots: EquipmentSlotUiEntry[] = EQUIPMENT_SLOTS.map((slot) => {
      const itemId = inventory.getEquippedItemId(slot);
      const itemDef = itemId ? inventory.getItemDefinition(itemId) : null;
      return {
        slot,
        label: SLOT_LABELS[slot],
        itemId,
        itemName: itemDef?.name ?? null,
        empty: itemId === null,
        lockedStarter: slot !== 'relic',
      };
    });

    // Character & Skills view
    const canSpendHere = isSpendAllowedHere();
    const readOnlyReason = canSpendHere ? null : READ_ONLY_SPEND_REASON;
    const skillNodes: SkillNodeUiEntry[] = progression.getAllSkillNodes().map((node) => {
      if (progression.isSkillNodeUnlocked(node.id)) {
        return {
          id: node.id,
          branch: node.branch,
          name: node.name,
          description: node.description,
          cost: node.cost,
          prerequisiteIds: node.prerequisiteIds,
          status: 'unlocked',
          unlockDisabledReason: null,
        };
      }
      const eligibility = progression.canUnlockSkillNode(node.id);
      const status: SkillNodeStatus = eligibility.allowed ? 'available' : 'locked';
      let unlockDisabledReason: string | null = null;
      if (!canSpendHere) {
        unlockDisabledReason = READ_ONLY_SPEND_REASON;
      } else if (!eligibility.allowed) {
        if (eligibility.reason === 'MISSING_PREREQUISITE') {
          unlockDisabledReason = `Requires ${eligibility.missingPrerequisiteIds.join(', ')}.`;
        } else if (eligibility.reason === 'INSUFFICIENT_SKILL_POINTS') {
          unlockDisabledReason = `Requires ${node.cost} skill point.`;
        }
      }
      return {
        id: node.id,
        branch: node.branch,
        name: node.name,
        description: node.description,
        cost: node.cost,
        prerequisiteIds: node.prerequisiteIds,
        status,
        unlockDisabledReason,
      };
    });

    // Quests view
    const allQuestViews = quests.getAllQuests();
    const questEntries: QuestUiEntry[] = allQuestViews.map((q) => ({
      id: q.definition.id,
      kind: q.definition.kind,
      title: q.definition.title,
      summary: q.definition.summary,
      currentStepId: q.currentStep.id,
      currentStepTitle: q.currentStep.title,
      currentStepDescription: q.currentStep.description,
      completedStepCount: q.completedStepIds.length,
      totalSteps: q.totalSteps,
      completed: q.completed,
      rewardCinders: q.definition.rewardCinders,
      rewardItemId: q.definition.rewardItemId,
    }));

    // Map view
    const mapNodes: MapNodeUiEntry[] = regionGraph.getAllChunks().map((chunk) => {
      const discovered = discoveredChunkIds.has(chunk.id);
      return {
        chunkId: chunk.id,
        name: discovered ? chunk.name : UNDISCOVERED_MAP_LABEL,
        discovered,
        current: chunk.id === hudRuntime.activeChunkId,
        connectedChunkIds: chunk.connectedChunkIds,
      };
    });

    const mapShortcuts: MapShortcutUiEntry[] = shortcuts.getAllShortcuts().map((sc) => ({
      id: sc.id,
      name: sc.name,
      connectsChunks: sc.connectsChunks,
      opened: shortcuts.isShortcutOpen(sc.id),
    }));

    const activeCheckpoint = shrines.getActiveCheckpoint();
    const mapShrines: MapShrineUiEntry[] = shrines.getAllShrines().map((sh) => {
      const unlocked = shrines.isUnlocked(sh.id);
      const discovered = unlocked || discoveredChunkIds.has(sh.chunkId);
      return {
        id: sh.id,
        name: discovered ? sh.name : UNDISCOVERED_MAP_LABEL,
        chunkId: sh.chunkId,
        unlocked,
        activeCheckpoint: sh.id === activeCheckpoint.id,
      };
    });

    // Smith view
    const maxUpgradeLevel = tuning.combat.weaponUpgrade.maxUpgradeLevel;
    const nextUpgradeCost = progression.getNextUpgradeCost();
    const nextBonusDamage =
      derived.upgrade < maxUpgradeLevel
        ? progression.getWeaponUpgradeBonusDamage(derived.upgrade + 1)
        : null;
    let smithDisabledReason: string | null = null;
    if (nextUpgradeCost === null) {
      smithDisabledReason = 'Weapon already at maximum upgrade (+2).';
    } else if (derived.cinders < nextUpgradeCost) {
      smithDisabledReason = `Insufficient Cinders (${derived.cinders}/${nextUpgradeCost}).`;
    }

    // Shrine view
    const activeShrineDef = shrineState.shrineId
      ? shrines.getShrine(shrineState.shrineId)
      : activeCheckpoint;
    const fastTravelBlocked = hudRuntime.inActiveCombat || Boolean(hudRuntime.boss?.active);
    const fastTravelTargets = shrines
      .getFastTravelTargets(activeShrineDef?.id ?? null, fastTravelBlocked)
      .map((s) => ({
        id: s.id,
        name: s.name,
        chunkName: regionGraph.getChunk(s.chunkId)?.name ?? s.chunkId,
      }));
    const fastTravelBlockedReason = fastTravelBlocked
      ? 'Fast travel is unavailable during active combat or a boss encounter.'
      : null;

    // Completion view
    const completedQuestsCount = allQuestViews.filter((q) => q.completed).length;

    return {
      screen,
      screenStack: [...screenStack],
      simulationFrozen: screen !== 'hud',
      boot: bootState,
      mainMenu: mainMenuState,
      hud: {
        hp: hudRuntime.hp,
        maxHp: derived.maxHp,
        hpTrailPct: hudRuntime.hpTrailPct,
        stamina: hudRuntime.stamina,
        maxStamina: derived.maxStamina,
        resonance: hudRuntime.resonance,
        maxResonance: derived.maxResonance,
        flaskCharges: inventory.getOwnedQuantity('flask-ember'),
        maxFlaskCharges: tuning.combat.heal.flaskMaxCharges,
        balmCount: inventory.getOwnedQuantity('balm-ash'),
        cinders: derived.cinders,
        emberShieldActive: hudRuntime.emberShieldActive,
        emberShieldAbsorb: hudRuntime.emberShieldAbsorb,
        unlockedActiveSkills: derived.unlockedActiveSkills,
        combatState: hudRuntime.combatState,
        gait: hudRuntime.gait,
        activeChunkId: hudRuntime.activeChunkId,
        activeChunkName,
        interactPrompt: hudRuntime.interactPrompt,
        onboardingPrompt: onboarding.exportSnapshot(),
        objectiveText,
        objectiveExpanded,
        lastOutcome: hudRuntime.lastOutcome,
        lockOnTarget: hudRuntime.lockOnTarget,
        boss: hudRuntime.boss,
        ariaAnnouncement: lastAriaAnnouncement,
      },
      pause: {
        canSaveAndQuit: !hudRuntime.inActiveCombat,
        saveQuitDisabledReason: hudRuntime.inActiveCombat ? IN_COMBAT_SAVE_QUIT_REASON : null,
        requiresExplicitResume,
        pauseReason,
      },
      inventory: {
        items: ownedEntries,
        equippedSlots,
        activeTab: inventoryTab,
        selectedItemId,
        compareStats: {
          baseWeaponDamage: equipMods.baseWeaponDamage,
          effectiveWeaponPower: derived.effectiveWeaponPower,
          defense: derived.defense,
          damageMultiplier: derived.relicDamageMultiplier,
          guardDamageReduction: derived.guardDamageReduction,
          guardArcDeg: derived.guardArcDeg,
        },
      },
      characterAndSkills: {
        level: derived.level,
        maxLevel: tuning.hero.maxLevel,
        canSpendHere,
        readOnlyReason,
        nextLevelCost: progression.getNextLevelCost(),
        cinders: derived.cinders,
        skillPoints: derived.points,
        stats: derived.stats,
        derivedStats: derived,
        nodes: skillNodes,
        activeSkills: progression.getAllActiveSkillDefinitions(),
        selectedNodeId,
      },
      quests: {
        quests: questEntries,
        activeFilter: questFilter,
        selectedQuestId,
      },
      map: {
        activeChunkId: hudRuntime.activeChunkId,
        activeChunkName: discoveredChunkIds.has(hudRuntime.activeChunkId)
          ? activeChunkName
          : UNDISCOVERED_MAP_LABEL,
        nodes: mapNodes,
        shortcuts: mapShortcuts,
        shrines: mapShrines,
        currentObjective: objectiveText,
      },
      dialogue: dialogueState,
      smith: {
        upgradeLevel: derived.upgrade,
        maxUpgradeLevel,
        currentBonusDamage: derived.upgradeBonusDamage,
        nextBonusDamage,
        costCinders: nextUpgradeCost,
        cinders: derived.cinders,
        canUpgrade: smithDisabledReason === null,
        disabledReason: smithDisabledReason,
      },
      shrine: {
        shrineId: activeShrineDef?.id ?? null,
        shrineName: activeShrineDef?.name ?? activeCheckpoint.name,
        checkpointName: activeCheckpoint.name,
        fastTravelTargets,
        fastTravelBlockedReason,
        savePending: shrineState.savePending,
        saveError: shrineState.saveError,
      },
      death: {
        ...deathState,
        inputReady: hudRuntime.deathInputReady,
      },
      completion: {
        bossDefeated: encounters.exportState().bossDefeated || quests.isBossDefeated(),
        defeatedAtIso: completionDefeatedAtIso,
        completedQuestsCount,
        totalQuests: allQuestViews.length,
        cinders: derived.cinders,
        level: derived.level,
      },
      settings: {
        draft: cloneSettings(settingsDraft),
        conflictWarning: settingsConflictWarning,
        dirty: settingsDirty,
        openedFrom: settingsOpenedFrom,
      },
      errorModal,
    };
  }

  let latestSnapshot = buildSnapshot();

  function emitSnapshot(immediate: boolean): GameUiSnapshot {
    latestSnapshot = buildSnapshot();
    for (const listener of listeners) {
      listener(latestSnapshot, immediate);
    }
    return latestSnapshot;
  }

  function pushScreen(next: GameScreenId): void {
    if (currentScreen() === next) {
      return;
    }
    screenStack = [...screenStack, next];
  }

  function resetAllControllersForNewJourney(): void {
    inventory.resetToStarter();
    progression.reset();
    shrines.restoreState({
      unlockedShrineIds: region.shrines.filter((s) => s.startsUnlocked).map((s) => s.id),
      activeCheckpointId: region.initialSpawnShrineId,
    });
    shortcuts.restoreState({ openedShortcutIds: [] });
    encounters.restoreState({ defeatedRegularIds: [], bossDefeated: false });
    quests.reset();
    onboarding.reset();
    deathCheckpoint.setDroppedCinders(null);
    deathCheckpoint.setOnboardingCompleted(false);

    const startShrine = shrines.getActiveCheckpoint();
    discoveredChunkIds.clear();
    discoveredChunkIds.add(startShrine.chunkId);

    const equipMods = inventory.getEquipmentModifiers();
    const derived = progression.getDerivedStats(equipMods);
    hudRuntime = {
      ...hudRuntime,
      hp: derived.maxHp,
      maxHp: derived.maxHp,
      hpTrailPct: MAX_PROGRESS_PCT,
      stamina: derived.maxStamina,
      maxStamina: derived.maxStamina,
      resonance: 0,
      maxResonance: derived.maxResonance,
      emberShieldActive: false,
      emberShieldAbsorb: 0,
      combatState: 'idle',
      gait: 'idle',
      activeChunkId: startShrine.chunkId,
      interactPrompt: null,
      lastOutcome: null,
      inActiveCombat: false,
      nearShrineOrKeeper: true,
      activeShrineId: startShrine.id,
      lockOnTarget: null,
      boss: null,
      deathInputReady: true,
    };
    completionDefeatedAtIso = null;
    pendingCompletionFinale = false;
    completionPresented = false;
    lastAriaAnnouncement = null;
    errorModal = null;
    shrineState = { shrineId: startShrine.id, savePending: false, saveError: null };
    screenStack = ['hud'];
  }

  async function persistCurrentState(retryActionId: string, errorTitle: string): Promise<boolean> {
    if (!saveRepo) {
      return true;
    }
    try {
      const payload = deathCheckpoint.buildSavePayload({
        onboardingCompleted: onboarding.exportSnapshot().stage === 'completed',
      });
      const writeRes = await saveRepo.saveAtomic(payload);
      if (!writeRes.ok) {
        errorModal = {
          title: errorTitle,
          message: writeRes.message ?? 'Could not persist your progress locally.',
          technicalDetail: `SaveWriteResult errorCode=${writeRes.errorCode ?? 'UNKNOWN'}`,
          retryActionId,
        };
        return false;
      }
      return true;
    } catch (err: unknown) {
      const detail = err instanceof Error ? err.message : String(err);
      errorModal = {
        title: errorTitle,
        message: 'Local save storage failed to write.',
        technicalDetail: detail,
        retryActionId,
      };
      return false;
    }
  }

  function enterCompletionUi(defeatedAtIso?: string): void {
    completionDefeatedAtIso = defeatedAtIso ?? completionDefeatedAtIso ?? new Date().toISOString();
    pendingCompletionFinale = false;
    completionPresented = true;
    lastAriaAnnouncement = 'The First Ember is restored.';
    pushScreen('completion');
    emitSnapshot(true);
  }

  async function finalizeKeeperCompletion(defeatedAtIso?: string): Promise<boolean> {
    completionDefeatedAtIso = defeatedAtIso ?? completionDefeatedAtIso ?? new Date().toISOString();
    const savedOk = await persistCurrentState('completion-save', 'Completion Save Failed');
    if (!savedOk) {
      emitSnapshot(true);
      return false;
    }
    clearDialogueScreen();
    enterCompletionUi(completionDefeatedAtIso);
    return true;
  }

  function clearDialogueScreen(): void {
    dialogueState = {
      npcId: null,
      npcName: '',
      npcTitle: '',
      lines: [],
      lineIndex: 0,
      services: [],
      completedText: null,
    };
    if (currentScreen() === 'dialogue' && screenStack.length > 1) {
      screenStack = screenStack.slice(0, -1);
    }
  }

  function triggerDialogueCompletionFlow(): void {
    if (!saveRepo) {
      clearDialogueScreen();
      enterCompletionUi();
      return;
    }
    if (pendingPersistencePromise) {
      return;
    }
    const p = finalizeKeeperCompletion().finally(() => {
      if (pendingPersistencePromise === p) {
        pendingPersistencePromise = null;
      }
    });
    pendingPersistencePromise = p;
  }

  function describeSaveSummary(loadRes: SaveLoadResult): MainMenuUiState {
    if (!loadRes.ok || !loadRes.payload) {
      const reason =
        loadRes.errorCode === 'NOT_FOUND'
          ? 'No saved expedition found.'
          : (loadRes.message ?? 'Saved expedition is unavailable or corrupted.');
      return {
        hasSave: false,
        recoveredFromFallback: loadRes.recoveredFromFallback,
        saveSummary: null,
        continueDisabledReason: reason,
        confirmNewGameOverwrite: false,
      };
    }

    const shrineDef = shrines.getShrine(loadRes.payload.checkpointId);
    return {
      hasSave: true,
      recoveredFromFallback: loadRes.recoveredFromFallback,
      saveSummary: {
        checkpointName: shrineDef?.name ?? loadRes.payload.checkpointId,
        level: loadRes.payload.level,
        regionName: region.name,
        savedAt: loadRes.payload.savedAt,
      },
      continueDisabledReason: null,
      confirmNewGameOverwrite: false,
    };
  }

  const commands: GameUiCommandHandler = {
    newJourney(confirmed = false): boolean {
      if (mainMenuState.hasSave && !confirmed) {
        mainMenuState = {
          ...mainMenuState,
          confirmNewGameOverwrite: true,
        };
        emitSnapshot(true);
        return false;
      }
      resetAllControllersForNewJourney();
      mainMenuState = {
        ...mainMenuState,
        confirmNewGameOverwrite: false,
      };
      emitSnapshot(true);
      return true;
    },

    async continueJourney(): Promise<boolean> {
      if (!saveRepo) {
        errorModal = {
          title: 'Cannot Load Expedition',
          message: 'Local save repository is not initialized.',
          technicalDetail: 'saveRepo is undefined in GameSessionOptions.',
          retryActionId: 'continue-journey',
        };
        emitSnapshot(true);
        return false;
      }

      try {
        const loadRes = await saveRepo.loadLatest();
        if (!loadRes.ok || !loadRes.payload) {
          mainMenuState = describeSaveSummary(loadRes);
          errorModal = {
            title: 'Save Load Failed',
            message: loadRes.message ?? 'No valid save slot could be loaded.',
            technicalDetail: `errorCode=${loadRes.errorCode ?? 'UNKNOWN'}`,
            retryActionId: 'continue-journey',
          };
          emitSnapshot(true);
          return false;
        }

        const summary = deathCheckpoint.applySavePayload(loadRes.payload, { quests });
        discoveredChunkIds.clear();
        for (const shrineId of summary.unlockedShrineIds) {
          const sh = shrines.getShrine(shrineId);
          if (sh) {
            discoveredChunkIds.add(sh.chunkId);
          }
        }
        const activeShrine = shrines.getActiveCheckpoint();
        discoveredChunkIds.add(activeShrine.chunkId);

        const derived = progression.getDerivedStats(inventory.getEquipmentModifiers());
        hudRuntime = {
          ...hudRuntime,
          hp: derived.maxHp,
          maxHp: derived.maxHp,
          hpTrailPct: MAX_PROGRESS_PCT,
          stamina: derived.maxStamina,
          maxStamina: derived.maxStamina,
          resonance: 0,
          activeChunkId: activeShrine.chunkId,
          activeShrineId: activeShrine.id,
          inActiveCombat: false,
          nearShrineOrKeeper: true,
          lockOnTarget: null,
          boss: null,
        };
        if (summary.onboardingCompleted) {
          onboarding.restoreSnapshot({
            ...onboarding.exportSnapshot(),
            stage: 'completed',
            visible: false,
          });
        }
        pendingCompletionFinale = false;
        completionPresented = summary.bossDefeated && quests.isQuestCompleted(MAIN_QUEST_ID);
        mainMenuState = describeSaveSummary(loadRes);
        errorModal = null;
        screenStack = ['hud'];
        emitSnapshot(true);
        return true;
      } catch (err: unknown) {
        const detail = err instanceof Error ? err.message : String(err);
        errorModal = {
          title: 'Save Load Failed',
          message: 'An unexpected error occurred while reading IndexedDB save data.',
          technicalDetail: detail,
          retryActionId: 'continue-journey',
        };
        emitSnapshot(true);
        return false;
      }
    },

    openSettings(from: 'main-menu' | 'pause'): void {
      settingsOpenedFrom = from;
      settingsDraft = cloneSettings(appliedSettings);
      settingsConflictWarning = null;
      settingsDirty = false;
      pushScreen('settings');
      emitSnapshot(true);
    },

    openScreen(screen: GameScreenId): void {
      if (screen === 'settings') {
        const from: 'main-menu' | 'pause' =
          screenStack[0] === 'main-menu' && !screenStack.includes('hud') ? 'main-menu' : 'pause';
        this.openSettings(from);
        return;
      }
      if (screen === 'boot' || screen === 'main-menu') {
        screenStack = [screen];
      } else {
        pushScreen(screen);
      }
      emitSnapshot(true);
    },

    goBackOneLevel(): void {
      if (errorModal) {
        errorModal = null;
        if (currentScreen() === 'error' && screenStack.length > 1) {
          screenStack = screenStack.slice(0, -1);
        }
        emitSnapshot(true);
        return;
      }

      const top = currentScreen();
      if (
        top === 'boot' ||
        top === 'main-menu' ||
        top === 'hud' ||
        top === 'death' ||
        top === 'completion'
      ) {
        return;
      }

      if (top === 'pause' && requiresExplicitResume) {
        return;
      }

      if (top === 'dialogue') {
        this.dialogueLeave();
        return;
      }

      if (screenStack.length > 1) {
        screenStack = screenStack.slice(0, -1);
        if (currentScreen() === 'hud') {
          pauseReason = null;
        }
        emitSnapshot(true);
      }
    },

    resumeGameplay(): void {
      requiresExplicitResume = false;
      pauseReason = null;
      pendingCompletionFinale = false;
      if (screenStack.includes('hud')) {
        screenStack = ['hud'];
      }
      emitSnapshot(true);
    },

    continueAfterCompletion(): void {
      this.resumeGameplay();
    },

    equipOrUseItem(itemId: string): boolean {
      const def = inventory.getItemDefinition(itemId);
      if (!def) {
        return false;
      }
      if (def.slot !== null) {
        if (hudRuntime.inActiveCombat) {
          return false;
        }
        const res = inventory.equipItem(itemId);
        if (!res.ok) {
          return false;
        }
        selectedItemId = itemId;
        emitSnapshot(true);
        return true;
      }
      if (itemId === 'balm-ash') {
        const res = inventory.consumeBalm();
        if (!res.ok) {
          return false;
        }
        const passives = progression.getSkillPassiveEffects();
        const derived = progression.getDerivedStats(inventory.getEquipmentModifiers());
        const healTotal = res.healAmount + passives.healAmountFlat;
        hudRuntime = {
          ...hudRuntime,
          hp: Math.min(derived.maxHp, hudRuntime.hp + healTotal),
          lastOutcome: `Restored ${healTotal} HP`,
        };
        lastAriaAnnouncement = `Used Ash Balm, restored ${healTotal} HP.`;
        emitSnapshot(true);
        return true;
      }
      if (itemId === 'flask-ember') {
        const res = inventory.consumeFlaskCharge();
        if (!res.ok) {
          return false;
        }
        const passives = progression.getSkillPassiveEffects();
        const derived = progression.getDerivedStats(inventory.getEquipmentModifiers());
        const healTotal = res.healAmount + passives.healAmountFlat;
        hudRuntime = {
          ...hudRuntime,
          hp: Math.min(derived.maxHp, hudRuntime.hp + healTotal),
          lastOutcome: `Restored ${healTotal} HP`,
        };
        emitSnapshot(true);
        return true;
      }
      return false;
    },

    unequipSlot(slot: EquipmentSlot): boolean {
      if (hudRuntime.inActiveCombat) {
        return false;
      }
      const res = inventory.unequipSlot(slot);
      if (!res.ok) {
        return false;
      }
      emitSnapshot(true);
      return true;
    },

    levelUpAttribute(attr: HeroAttributeId): boolean {
      if (!isSpendAllowedHere()) {
        return false;
      }
      const res = progression.levelUp(attr);
      if (!res.ok) {
        return false;
      }
      const derived = progression.getDerivedStats(inventory.getEquipmentModifiers());
      hudRuntime = {
        ...hudRuntime,
        maxHp: derived.maxHp,
        maxStamina: derived.maxStamina,
        hp:
          attr === 'vit'
            ? Math.min(derived.maxHp, hudRuntime.hp + tuning.hero.hpPerVit)
            : hudRuntime.hp,
      };
      lastAriaAnnouncement = `Reached level ${res.newLevel}.`;
      emitSnapshot(true);
      return true;
    },

    unlockSkillNode(nodeId: string): boolean {
      if (!isSpendAllowedHere()) {
        return false;
      }
      const res = progression.unlockSkillNode(nodeId);
      if (!res.ok) {
        return false;
      }
      selectedNodeId = nodeId;
      lastAriaAnnouncement = `Unlocked skill ${nodeId}.`;
      emitSnapshot(true);
      return true;
    },

    smithUpgradeWeapon(): boolean {
      const res = progression.upgradeWeapon();
      if (!res.ok) {
        return false;
      }
      lastAriaAnnouncement = `Upgraded Ashen Longsword to +${res.newUpgrade}.`;
      emitSnapshot(true);
      return true;
    },

    async shrineRest(): Promise<boolean> {
      const targetShrineId = shrineState.shrineId ?? shrines.getActiveCheckpointId();
      const restRes = shrines.restAtShrine(targetShrineId, 0);
      if (!restRes.ok) {
        shrineState = {
          ...shrineState,
          saveError: `Could not rest at shrine "${targetShrineId}".`,
        };
        emitSnapshot(true);
        return false;
      }

      discoveredChunkIds.add(restRes.chunkId);
      inventory.refillFlask();
      encounters.respawnAfterRest();
      const derived = progression.getDerivedStats(inventory.getEquipmentModifiers());
      hudRuntime = {
        ...hudRuntime,
        hp: derived.maxHp,
        maxHp: derived.maxHp,
        hpTrailPct: MAX_PROGRESS_PCT,
        stamina: derived.maxStamina,
        maxStamina: derived.maxStamina,
        resonance: 0,
        activeChunkId: restRes.chunkId,
        activeShrineId: restRes.shrineId,
        lastOutcome: 'Ember Shrine Rested',
      };
      lastAriaAnnouncement = `Rested at ${shrines.getActiveCheckpoint().name}.`;

      shrineState = {
        shrineId: restRes.shrineId,
        savePending: true,
        saveError: null,
      };
      emitSnapshot(true);

      const savedOk = await persistCurrentState('shrine-rest', 'Shrine Save Failed');
      shrineState = {
        shrineId: restRes.shrineId,
        savePending: false,
        saveError: savedOk ? null : (errorModal?.message ?? 'Failed to save shrine checkpoint.'),
      };
      emitSnapshot(true);
      return savedOk;
    },

    shrineFastTravel(shrineId: string): boolean {
      const blocked = hudRuntime.inActiveCombat || Boolean(hudRuntime.boss?.active);
      const res = shrines.fastTravelTo(shrineId, {
        fromShrineId: shrineState.shrineId ?? shrines.getActiveCheckpointId(),
        combatLocked: hudRuntime.inActiveCombat,
        bossEncounterActive: Boolean(hudRuntime.boss?.active),
      });
      if (!res.ok || blocked) {
        return false;
      }
      discoveredChunkIds.add(res.chunkId);
      hudRuntime = {
        ...hudRuntime,
        activeChunkId: res.chunkId,
        activeShrineId: res.shrineId,
        lastOutcome: `Traveled to ${shrines.getShrine(res.shrineId)?.name ?? res.shrineId}`,
      };
      shrineState = {
        shrineId: res.shrineId,
        savePending: false,
        saveError: null,
      };
      lastAriaAnnouncement = `Fast traveled to ${shrines.getShrine(res.shrineId)?.name ?? res.shrineId}.`;
      emitSnapshot(true);
      return true;
    },

    dialogueNext(): void {
      if (!dialogueState.npcId) {
        return;
      }
      if (dialogueState.lineIndex + 1 < dialogueState.lines.length) {
        dialogueState = {
          ...dialogueState,
          lineIndex: dialogueState.lineIndex + 1,
        };
        emitSnapshot(true);
        return;
      }
      if (pendingCompletionFinale) {
        triggerDialogueCompletionFlow();
        return;
      }
      dialogueState = {
        ...dialogueState,
        completedText: dialogueState.lines[dialogueState.lines.length - 1] ?? null,
      };
      emitSnapshot(true);
    },

    dialogueLeave(): void {
      if (pendingCompletionFinale) {
        triggerDialogueCompletionFlow();
        return;
      }
      clearDialogueScreen();
      emitSnapshot(true);
    },

    async respawnAtShrine(): Promise<boolean> {
      const checkpoint = shrines.getActiveCheckpoint();
      discoveredChunkIds.add(checkpoint.chunkId);
      inventory.refillFlask();
      encounters.respawnAfterRest();
      const derived = progression.getDerivedStats(inventory.getEquipmentModifiers());
      hudRuntime = {
        ...hudRuntime,
        hp: derived.maxHp,
        maxHp: derived.maxHp,
        hpTrailPct: MAX_PROGRESS_PCT,
        stamina: derived.maxStamina,
        maxStamina: derived.maxStamina,
        resonance: 0,
        emberShieldActive: false,
        emberShieldAbsorb: 0,
        combatState: 'idle',
        gait: 'idle',
        activeChunkId: checkpoint.chunkId,
        activeShrineId: checkpoint.id,
        inActiveCombat: false,
        nearShrineOrKeeper: true,
        lockOnTarget: null,
        boss: null,
      };
      screenStack = ['hud'];
      emitSnapshot(true);
      return Promise.resolve(true);
    },

    async returnToMainMenu(saveFirst = false): Promise<boolean> {
      if (saveFirst) {
        if (hudRuntime.inActiveCombat) {
          errorModal = {
            title: 'Save Unavailable',
            message: IN_COMBAT_SAVE_QUIT_REASON,
            technicalDetail: 'Blocked save-and-quit while inActiveCombat=true.',
            retryActionId: null,
          };
          emitSnapshot(true);
          return false;
        }
        const ok = await persistCurrentState('save-and-quit', 'Save & Quit Failed');
        if (!ok) {
          emitSnapshot(true);
          return false;
        }
      }

      if (saveRepo) {
        try {
          const loadRes = await saveRepo.loadLatest();
          mainMenuState = describeSaveSummary(loadRes);
        } catch {
          // Preserve existing summary if refresh throws
        }
      }
      pauseReason = null;
      requiresExplicitResume = false;
      screenStack = ['main-menu'];
      emitSnapshot(true);
      return true;
    },

    updateSettingsDraft(patch: SettingsDraftPatch): void {
      let nextBindings = settingsDraft.keyBindings;
      let conflict: string | null = settingsConflictWarning;

      if (patch.keyBindingChange) {
        const currentFull = { ...DEFAULT_KEY_BINDINGS, ...settingsDraft.keyBindings };
        const res = rebindAction(
          currentFull,
          patch.keyBindingChange.action,
          patch.keyBindingChange.code,
        );
        if (!res.ok) {
          conflict = res.message;
        } else {
          nextBindings = res.bindings;
          conflict = null;
        }
      }

      settingsDraft = {
        ...settingsDraft,
        ...(patch.qualityTier !== undefined ? { qualityTier: patch.qualityTier } : {}),
        ...(patch.reducedMotion !== undefined ? { reducedMotion: patch.reducedMotion } : {}),
        ...(patch.cameraSensitivity !== undefined &&
        Number.isFinite(patch.cameraSensitivity) &&
        patch.cameraSensitivity > 0
          ? { cameraSensitivity: patch.cameraSensitivity }
          : {}),
        audio: {
          ...settingsDraft.audio,
          ...(patch.audio ?? {}),
        },
        keyBindings: nextBindings,
      };
      settingsConflictWarning = conflict;
      settingsDirty = true;
      emitSnapshot(true);
    },

    async applySettings(): Promise<boolean> {
      if (settingsConflictWarning !== null) {
        return false;
      }
      if (saveRepo) {
        try {
          await saveRepo.saveSettings(settingsDraft);
        } catch (err: unknown) {
          const detail = err instanceof Error ? err.message : String(err);
          errorModal = {
            title: 'Settings Save Failed',
            message: 'Could not save user settings to local storage.',
            technicalDetail: detail,
            retryActionId: 'apply-settings',
          };
          emitSnapshot(true);
          return false;
        }
      }
      appliedSettings = cloneSettings(settingsDraft);
      settingsDirty = false;
      emitSnapshot(true);
      return true;
    },

    resetSettingsToDefault(): void {
      settingsDraft = {
        ...createDefaultSessionUserSettings(),
        keyBindings: { ...resetBindings() },
      };
      settingsConflictWarning = null;
      settingsDirty = true;
      emitSnapshot(true);
    },

    async retryLastFailed(): Promise<boolean> {
      const actionId = errorModal?.retryActionId ?? null;
      errorModal = null;
      if (actionId === 'continue-journey') {
        return this.continueJourney();
      }
      if (actionId === 'shrine-rest') {
        return this.shrineRest();
      }
      if (actionId === 'save-and-quit') {
        return this.returnToMainMenu(true);
      }
      if (actionId === 'apply-settings') {
        return this.applySettings();
      }
      if (actionId === 'death-save') {
        const ok = await persistCurrentState('death-save', 'Death State Save Failed');
        emitSnapshot(true);
        return ok;
      }
      if (actionId === 'boss-defeat-save') {
        const ok = await persistCurrentState('boss-defeat-save', 'Boss Defeat Save Failed');
        emitSnapshot(true);
        return ok;
      }
      if (actionId === 'completion-save') {
        return finalizeKeeperCompletion();
      }
      emitSnapshot(true);
      return true;
    },

    dismissError(): void {
      errorModal = null;
      if (currentScreen() === 'error' && screenStack.length > 1) {
        screenStack = screenStack.slice(0, -1);
      }
      emitSnapshot(true);
    },

    toggleObjectiveLog(): void {
      objectiveExpanded = !objectiveExpanded;
      emitSnapshot(true);
    },

    dismissOnboardingPrompt(): void {
      onboarding.dismissCurrent();
      emitSnapshot(true);
    },

    setInventoryTab(tab: 'equipment' | 'items'): void {
      inventoryTab = tab;
      emitSnapshot(true);
    },

    selectInventoryItem(itemId: string | null): void {
      selectedItemId = itemId;
      emitSnapshot(true);
    },

    selectSkillNode(nodeId: string | null): void {
      selectedNodeId = nodeId;
      emitSnapshot(true);
    },

    setQuestFilter(filter: 'main' | 'side'): void {
      questFilter = filter;
      emitSnapshot(true);
    },

    selectQuest(questId: string | null): void {
      selectedQuestId = questId;
      emitSnapshot(true);
    },
  };

  return {
    commands,

    getSnapshot(): GameUiSnapshot {
      return latestSnapshot;
    },

    subscribe(listener: (snapshot: GameUiSnapshot, immediate: boolean) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    setBootProgress(progressPct, taskLabel, error = null): GameUiSnapshot {
      const clampedPct = Math.max(
        MIN_PROGRESS_PCT,
        Math.min(MAX_PROGRESS_PCT, Math.round(progressPct)),
      );
      bootState = {
        progressPct: clampedPct,
        taskLabel,
        error,
      };
      if (error) {
        errorModal = {
          ...error,
          retryActionId: 'boot-retry',
        };
      }
      return emitSnapshot(true);
    },

    async refreshMainMenuFromSave(): Promise<GameUiSnapshot> {
      if (!saveRepo) {
        return latestSnapshot;
      }
      try {
        const loadRes = await saveRepo.loadLatest();
        mainMenuState = describeSaveSummary(loadRes);
        const savedSettings = await saveRepo.loadSettings();
        if (savedSettings) {
          appliedSettings = cloneSettings(savedSettings);
          settingsDraft = cloneSettings(savedSettings);
          settingsDirty = false;
        }
      } catch (err: unknown) {
        const detail = err instanceof Error ? err.message : String(err);
        mainMenuState = {
          hasSave: false,
          recoveredFromFallback: false,
          saveSummary: null,
          continueDisabledReason: detail,
          confirmNewGameOverwrite: false,
        };
      }
      return emitSnapshot(true);
    },

    updateHudRuntime(
      patch: Partial<GameSessionHudRuntimeState>,
      ariaAnnouncement?: string | null,
    ): GameUiSnapshot {
      const prevChunkId = hudRuntime.activeChunkId;
      const prevInteractPrompt = hudRuntime.interactPrompt;

      const sanitizedPatch: Partial<GameSessionHudRuntimeState> =
        patch.interactPrompt !== undefined
          ? {
              ...patch,
              interactPrompt: sanitizeInteractPrompt(patch.interactPrompt),
            }
          : patch;

      hudRuntime = {
        ...hudRuntime,
        ...sanitizedPatch,
      };

      if (sanitizedPatch.activeChunkId) {
        discoveredChunkIds.add(sanitizedPatch.activeChunkId);
      }

      if (ariaAnnouncement !== undefined) {
        lastAriaAnnouncement = ariaAnnouncement;
      }

      const discrete =
        sanitizedPatch.activeChunkId !== undefined && sanitizedPatch.activeChunkId !== prevChunkId
          ? true
          : sanitizedPatch.interactPrompt !== undefined &&
              sanitizedPatch.interactPrompt !== prevInteractPrompt
            ? true
            : ariaAnnouncement !== undefined;

      return emitSnapshot(discrete);
    },

    announceWorldEvent(message: string): GameUiSnapshot {
      lastAriaAnnouncement = message;
      return emitSnapshot(true);
    },

    openDialogue(npcId: string, tick = 0): boolean {
      const npc = npcsCatalog.npcs.find((n) => n.id === npcId);
      if (!npc) {
        return false;
      }
      const mainBefore = quests.getQuest(MAIN_QUEST_ID);
      const wasAtReturnKeeper =
        npcId === KEEPER_NPC_ID &&
        mainBefore !== null &&
        !mainBefore.completed &&
        mainBefore.currentStep.id === 'step-main-return-keeper';

      const res = quests.interactWithNpc(npcId, npc.position, npc.chunkId, tick);
      const completedMainViaKeeper =
        npcId === KEEPER_NPC_ID &&
        res.ok &&
        res.questAdvances.some((a) => a.questId === MAIN_QUEST_ID && a.completed);

      if (
        !completionPresented &&
        (wasAtReturnKeeper ||
          completedMainViaKeeper ||
          (npcId === KEEPER_NPC_ID &&
            quests.isBossDefeated() &&
            quests.isQuestCompleted(MAIN_QUEST_ID)))
      ) {
        pendingCompletionFinale = true;
      }

      const lines = res.ok ? res.dialogueLines.map((d) => d.text) : npc.dialogue.map((d) => d.text);
      dialogueState = {
        npcId: npc.id,
        npcName: npc.name,
        npcTitle: npc.title,
        lines,
        lineIndex: 0,
        services: npc.services,
        completedText: null,
      };
      if (res.ok && res.questAdvances.length > 0) {
        lastAriaAnnouncement = `Quest updated: ${res.questAdvances[0]!.questId}.`;
      }
      pushScreen('dialogue');
      emitSnapshot(true);
      return true;
    },

    openShrine(shrineId: string): boolean {
      const shrine = shrines.getShrine(shrineId);
      if (!shrine) {
        return false;
      }
      shrines.unlockShrine(shrineId);
      discoveredChunkIds.add(shrine.chunkId);
      shrineState = {
        shrineId,
        savePending: false,
        saveError: null,
      };
      hudRuntime = {
        ...hudRuntime,
        activeShrineId: shrineId,
        nearShrineOrKeeper: true,
      };
      pushScreen('shrine');
      emitSnapshot(true);
      return true;
    },

    openSmith(): boolean {
      pushScreen('smith');
      emitSnapshot(true);
      return true;
    },

    async triggerDeath(input: PlayerDeathInput): Promise<GameUiSnapshot> {
      const deathRes = deathCheckpoint.handlePlayerDeath(input);
      hudRuntime = {
        ...hudRuntime,
        hp: 0,
        inActiveCombat: false,
        deathInputReady: true,
        lockOnTarget: null,
        boss: null,
      };
      deathState = {
        droppedCindersAmount: deathRes.amountDropped,
        checkpointName: deathRes.checkpointShrine.name,
        inputReady: true,
      };
      pushScreen('death');
      emitSnapshot(true);

      // Death-Save Atomicity: persist { cinders: 0, droppedCinders } immediately
      await persistCurrentState('death-save', 'Death State Save Failed');
      return emitSnapshot(true);
    },

    async recordBossDefeated(rewardCinders?: number, tick = 0): Promise<boolean> {
      if (encounters.exportState().bossDefeated || quests.isBossDefeated()) {
        return false;
      }
      const safeReward =
        rewardCinders !== undefined && Number.isFinite(rewardCinders) && rewardCinders >= 0
          ? Math.floor(rewardCinders)
          : (bossEnemyDef?.rewardCinders ?? 0);
      if (safeReward > 0) {
        progression.addCinders(safeReward);
      }
      encounters.markDefeated('spawn-crypt-boss-1');
      quests.advanceQuestTrigger('defeat-enemy', 'hollow-guard', tick);
      hudRuntime = {
        ...hudRuntime,
        boss: null,
        inActiveCombat: false,
        lastOutcome: 'The Hollow Guard Defeated',
      };
      lastAriaAnnouncement = 'The Hollow Guard has fallen. Return to The Keeper.';
      emitSnapshot(true);

      const savedOk = await persistCurrentState('boss-defeat-save', 'Boss Defeat Save Failed');
      emitSnapshot(true);
      return savedOk;
    },

    async triggerCompletion(defeatedAtIso?: string): Promise<GameUiSnapshot> {
      encounters.markDefeated('spawn-crypt-boss-1');
      quests.advanceQuestTrigger('defeat-enemy', 'hollow-guard', 0);
      await finalizeKeeperCompletion(defeatedAtIso);
      return latestSnapshot;
    },

    async flushPendingPersistence(): Promise<void> {
      if (pendingPersistencePromise) {
        await pendingPersistencePromise;
      }
    },

    setPauseState(opts): GameUiSnapshot {
      if (opts.requiresExplicitResume !== undefined) {
        requiresExplicitResume = opts.requiresExplicitResume;
      }
      if (opts.pauseReason !== undefined) {
        pauseReason = opts.pauseReason;
      }
      if (currentScreen() === 'hud') {
        pushScreen('pause');
      }
      return emitSnapshot(true);
    },

    getControllers(): GameSessionControllers {
      return {
        inventory,
        progression,
        shrines,
        shortcuts,
        encounters,
        quests,
        deathCheckpoint,
        onboarding,
        regionGraph,
        eventQueue,
      };
    },
  };
}
