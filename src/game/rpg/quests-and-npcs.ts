import type { EventQueue } from '../../core/events/game-events';
import type { Vec3 } from '../../core/physics/physics-port';
import {
  loadValidatedData,
  type CombatTuningCatalog,
  type LandmarkDefinition,
  type NpcDefinition,
  type NpcDialogueLine,
  type NpcServiceKind,
  type NpcsCatalog,
  type PickupPlacementDefinition,
  type QuestDefinition,
  type QuestStepDefinition,
  type QuestTriggerKind,
  type QuestsCatalog,
  type RegionCatalog,
} from '../../data';
import {
  FLAG_BOSS_DEFEATED,
  FLAG_LANDMARK_PREFIX,
  FLAG_PICKUP_PREFIX,
  FLAG_QUEST_ACCEPTED_PREFIX,
  FLAG_QUEST_COMPLETED_PREFIX,
  FLAG_QUEST_CURRENT_STEP_PREFIX,
  FLAG_QUEST_REWARDED_PREFIX,
  FLAG_QUEST_STEP_DONE_PREFIX,
  type QuestPersistencePort,
  type QuestProgressRecord,
  type QuestSaveState,
} from './death-and-checkpoint';
import {
  createInventoryEquipmentController,
  type AcquireItemResult,
  type InventoryEquipmentController,
} from './inventory-and-equipment';
import {
  createProgressionSkillsController,
  type HeroAttributeId,
  type LevelUpResult,
  type ProgressionSkillsController,
  type UpgradeWeaponResult,
} from './progression-and-skills';

export const MAIN_QUEST_ID = 'quest-main-ember';
export const SIDE_QUEST_ID = 'quest-side-echo';
export const KEEPER_NPC_ID = 'npc-keeper';
export const SMITH_NPC_ID = 'npc-smith';
export const ARCHIVIST_NPC_ID = 'npc-archivist';
export const BOSS_ENEMY_ID = 'hollow-guard';

export interface QuestProgressState {
  readonly questId: string;
  readonly currentStepId: string;
  readonly completedStepIds: readonly string[];
  readonly completed: boolean;
  readonly rewardClaimed: boolean;
}

export interface QuestProgressView {
  readonly definition: QuestDefinition;
  readonly currentStep: QuestStepDefinition;
  readonly currentStepIndex: number;
  readonly totalSteps: number;
  readonly completedStepIds: readonly string[];
  readonly completed: boolean;
  readonly rewardClaimed: boolean;
}

export interface QuestAdvanceOutcome {
  readonly questId: string;
  readonly completedStepId: string;
  readonly nextStepId: string | null;
  readonly completed: boolean;
  readonly rewardGranted: boolean;
  readonly rewardCindersGranted: number;
  readonly rewardItemGranted: string | null;
}

export type NpcInteractFailureReason = 'unknown-npc' | 'wrong-chunk' | 'out-of-range';

export type NpcInteractionResult =
  | {
      readonly ok: true;
      readonly npc: NpcDefinition;
      readonly dialogueLines: readonly NpcDialogueLine[];
      readonly services: readonly NpcServiceKind[];
      readonly questAdvances: readonly QuestAdvanceOutcome[];
    }
  | {
      readonly ok: false;
      readonly npcId: string;
      readonly reason: NpcInteractFailureReason;
    };

export type PickupCollectFailureReason =
  'unknown-pickup' | 'wrong-chunk' | 'out-of-range' | 'already-collected' | 'acquire-failed';

export type PickupCollectResult =
  | {
      readonly ok: true;
      readonly pickup: PickupPlacementDefinition;
      readonly acquireResult: AcquireItemResult;
    }
  | {
      readonly ok: false;
      readonly pickupId: string;
      readonly reason: PickupCollectFailureReason;
      readonly acquireResult?: AcquireItemResult;
    };

export type LandmarkInspectFailureReason =
  'unknown-landmark' | 'not-inspectable' | 'wrong-chunk' | 'out-of-range';

export type LandmarkInspectResult =
  | {
      readonly ok: true;
      readonly landmark: LandmarkDefinition;
      readonly newlyInspected: boolean;
      readonly questAdvances: readonly QuestAdvanceOutcome[];
    }
  | {
      readonly ok: false;
      readonly landmarkId: string;
      readonly reason: LandmarkInspectFailureReason;
    };

export type NpcServiceFailureReason = 'wrong-chunk' | 'out-of-range';

export type NpcUpgradeServiceResult =
  | UpgradeWeaponResult
  | {
      readonly ok: false;
      readonly reason: NpcServiceFailureReason;
    };

export type NpcLevelUpServiceResult =
  | LevelUpResult
  | {
      readonly ok: false;
      readonly reason: NpcServiceFailureReason;
    };

export interface QuestsNpcsSavedState {
  readonly quests: readonly QuestProgressState[];
  readonly collectedPickupIds: readonly string[];
  readonly inspectedLandmarkIds: readonly string[];
  readonly bossDefeated: boolean;
}

export interface QuestsNpcsControllerOptions {
  readonly quests?: QuestsCatalog;
  readonly npcs?: NpcsCatalog;
  readonly region?: RegionCatalog;
  readonly tuning?: CombatTuningCatalog;
  readonly inventory?: InventoryEquipmentController;
  readonly progression?: ProgressionSkillsController;
  readonly eventQueue?: EventQueue;
}

export interface QuestsNpcsController extends QuestPersistencePort {
  getAllQuests(): readonly QuestProgressView[];
  getQuest(questId: string): QuestProgressView | null;
  isQuestCompleted(questId: string): boolean;
  isBossDefeated(): boolean;
  advanceQuestTrigger(
    triggerKind: QuestTriggerKind,
    targetId: string,
    tick: number,
  ): readonly QuestAdvanceOutcome[];
  getAllNpcs(): readonly NpcDefinition[];
  getNpc(npcId: string): NpcDefinition | null;
  findInteractableNpc(playerPos: Vec3, chunkId: string): NpcDefinition | null;
  interactWithNpc(
    npcId: string,
    playerPos: Vec3,
    chunkId: string,
    tick: number,
  ): NpcInteractionResult;
  performSmithUpgrade(playerPos?: Vec3, chunkId?: string): NpcUpgradeServiceResult;
  performKeeperLevelUp(
    attribute: HeroAttributeId,
    playerPos?: Vec3,
    chunkId?: string,
  ): NpcLevelUpServiceResult;
  getAllPickups(): readonly PickupPlacementDefinition[];
  isPickupCollected(pickupId: string): boolean;
  findInteractablePickup(playerPos: Vec3, chunkId: string): PickupPlacementDefinition | null;
  tryCollectPickup(
    pickupId: string,
    playerPos: Vec3,
    chunkId: string,
    targetInventory?: InventoryEquipmentController,
  ): PickupCollectResult;
  getAllLandmarks(): readonly LandmarkDefinition[];
  isLandmarkInspected(landmarkId: string): boolean;
  findInteractableLandmark(playerPos: Vec3, chunkId: string): LandmarkDefinition | null;
  tryInspectLandmark(
    landmarkId: string,
    playerPos: Vec3,
    chunkId: string,
    tick: number,
  ): LandmarkInspectResult;
  exportFlags(): Readonly<Record<string, boolean>>;
  restoreFlags(flags: Readonly<Record<string, boolean>>): void;
  exportState(): QuestsNpcsSavedState;
  restoreState(saved: QuestsNpcsSavedState): void;
  reset(): void;
}

interface MutableQuestState {
  accepted: boolean;
  currentStepId: string;
  completedStepIds: string[];
  completed: boolean;
  rewardClaimed: boolean;
}

let cachedCatalogs: {
  readonly quests: QuestsCatalog;
  readonly npcs: NpcsCatalog;
  readonly region: RegionCatalog;
  readonly tuning: CombatTuningCatalog;
} | null = null;

function resolveCatalogs(options: QuestsNpcsControllerOptions): {
  readonly quests: QuestsCatalog;
  readonly npcs: NpcsCatalog;
  readonly region: RegionCatalog;
  readonly tuning: CombatTuningCatalog;
} {
  if (options.quests && options.npcs && options.region && options.tuning) {
    return {
      quests: options.quests,
      npcs: options.npcs,
      region: options.region,
      tuning: options.tuning,
    };
  }
  if (!cachedCatalogs) {
    const bundle = loadValidatedData().bundle;
    cachedCatalogs = {
      quests: bundle.quests,
      npcs: bundle.npcs,
      region: bundle.region,
      tuning: bundle.combatTuning,
    };
  }
  return {
    quests: options.quests ?? cachedCatalogs.quests,
    npcs: options.npcs ?? cachedCatalogs.npcs,
    region: options.region ?? cachedCatalogs.region,
    tuning: options.tuning ?? cachedCatalogs.tuning,
  };
}

function dist3D(a: Vec3, b: Vec3): number {
  return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
}

function questAcceptedFlagKey(questId: string): string {
  return `${FLAG_QUEST_ACCEPTED_PREFIX}${questId}`;
}

function questCompletedFlagKey(questId: string): string {
  return `${FLAG_QUEST_COMPLETED_PREFIX}${questId}`;
}

function questRewardedFlagKey(questId: string): string {
  return `${FLAG_QUEST_REWARDED_PREFIX}${questId}`;
}

function questCurrentFlagKey(questId: string, stepId: string): string {
  return `${FLAG_QUEST_CURRENT_STEP_PREFIX}${questId}:${stepId}`;
}

function questStepDoneFlagKey(questId: string, stepId: string): string {
  return `${FLAG_QUEST_STEP_DONE_PREFIX}${questId}:${stepId}`;
}

function pickupCollectedFlagKey(pickupId: string): string {
  return `${FLAG_PICKUP_PREFIX}${pickupId}`;
}

function landmarkInspectedFlagKey(landmarkId: string): string {
  return `${FLAG_LANDMARK_PREFIX}${landmarkId}`;
}

export function createQuestsNpcsController(
  options: QuestsNpcsControllerOptions = {},
): QuestsNpcsController {
  const catalogs = resolveCatalogs(options);
  const inventory = options.inventory ?? createInventoryEquipmentController();
  const progression =
    options.progression ?? createProgressionSkillsController({ tuning: catalogs.tuning });
  const eventQueue = options.eventQueue;
  const interactRadiusM = catalogs.tuning.combat.interaction.npcInteractRadiusM;
  const maxUpgradeLevel = catalogs.tuning.combat.weaponUpgrade.maxUpgradeLevel;

  const questDefs = catalogs.quests.quests;
  const questById = new Map<string, QuestDefinition>();
  const stepMapByQuest = new Map<string, Map<string, QuestStepDefinition>>();
  for (const quest of questDefs) {
    questById.set(quest.id, quest);
    const stepMap = new Map<string, QuestStepDefinition>();
    for (const step of quest.steps) {
      stepMap.set(step.id, step);
    }
    stepMapByQuest.set(quest.id, stepMap);
  }

  const npcById = new Map<string, NpcDefinition>();
  for (const npc of catalogs.npcs.npcs) {
    npcById.set(npc.id, npc);
  }

  const pickupById = new Map<string, PickupPlacementDefinition>();
  for (const pickup of catalogs.region.pickups) {
    pickupById.set(pickup.id, pickup);
  }

  const landmarkById = new Map<string, LandmarkDefinition>();
  for (const landmark of catalogs.region.landmarks) {
    landmarkById.set(landmark.id, landmark);
  }

  const questStates = new Map<string, MutableQuestState>();
  const collectedPickupIds = new Set<string>();
  const inspectedLandmarkIds = new Set<string>();
  let bossDefeated = false;

  function initDefaultState(): void {
    questStates.clear();
    for (const quest of questDefs) {
      questStates.set(quest.id, {
        accepted: quest.kind === 'main',
        currentStepId: quest.startStepId,
        completedStepIds: [],
        completed: false,
        rewardClaimed: false,
      });
    }
    collectedPickupIds.clear();
    inspectedLandmarkIds.clear();
    bossDefeated = false;
  }

  initDefaultState();

  function buildQuestView(quest: QuestDefinition): QuestProgressView {
    const state = questStates.get(quest.id)!;
    const stepMap = stepMapByQuest.get(quest.id)!;
    const currentStep = stepMap.get(state.currentStepId) ?? quest.steps[0]!;
    const idx = quest.steps.findIndex((s) => s.id === currentStep.id);
    return {
      definition: quest,
      currentStep,
      currentStepIndex: idx >= 0 ? idx : 0,
      totalSteps: quest.steps.length,
      completedStepIds: [...state.completedStepIds],
      completed: state.completed,
      rewardClaimed: state.rewardClaimed,
    };
  }

  function advanceQuestTrigger(
    triggerKind: QuestTriggerKind,
    targetId: string,
    tick: number,
  ): readonly QuestAdvanceOutcome[] {
    if (triggerKind === 'defeat-enemy' && targetId === BOSS_ENEMY_ID) {
      bossDefeated = true;
    }

    const outcomes: QuestAdvanceOutcome[] = [];

    for (const quest of questDefs) {
      const state = questStates.get(quest.id);
      if (!state || state.completed) {
        continue;
      }

      const stepMap = stepMapByQuest.get(quest.id)!;
      const currentStep = stepMap.get(state.currentStepId);
      if (!currentStep) {
        continue;
      }

      if (currentStep.triggerKind !== triggerKind || currentStep.targetId !== targetId) {
        continue;
      }

      state.accepted = true;
      if (!state.completedStepIds.includes(currentStep.id)) {
        state.completedStepIds.push(currentStep.id);
      }

      if (currentStep.nextStepId === null) {
        state.completed = true;
        let rewardGranted = false;
        let rewardCindersGranted = 0;
        let rewardItemGranted: string | null = null;

        if (!state.rewardClaimed) {
          state.rewardClaimed = true;
          rewardGranted = true;

          if (quest.rewardCinders > 0) {
            const cindersRes = progression.addCinders(quest.rewardCinders);
            if (cindersRes.ok) {
              rewardCindersGranted = cindersRes.amountAdded;
            }
          }

          if (quest.rewardItemId !== null) {
            const acqRes = inventory.acquireItem(quest.rewardItemId, 1, `${quest.id}-reward`);
            if (acqRes.ok) {
              rewardItemGranted = quest.rewardItemId;
            }
          }
        }

        eventQueue?.push({
          type: 'QuestUpdated',
          tick,
          questId: quest.id,
          stepId: currentStep.id,
          completed: true,
        });

        outcomes.push({
          questId: quest.id,
          completedStepId: currentStep.id,
          nextStepId: null,
          completed: true,
          rewardGranted,
          rewardCindersGranted,
          rewardItemGranted,
        });
      } else {
        const nextStep = stepMap.get(currentStep.nextStepId);
        if (!nextStep) {
          continue;
        }
        state.currentStepId = nextStep.id;

        eventQueue?.push({
          type: 'QuestUpdated',
          tick,
          questId: quest.id,
          stepId: nextStep.id,
          completed: false,
        });

        outcomes.push({
          questId: quest.id,
          completedStepId: currentStep.id,
          nextStepId: nextStep.id,
          completed: false,
          rewardGranted: false,
          rewardCindersGranted: 0,
          rewardItemGranted: null,
        });
      }
    }

    return outcomes;
  }

  function selectNpcDialogue(npc: NpcDefinition): readonly NpcDialogueLine[] {
    if (npc.id === KEEPER_NPC_ID) {
      const mainState = questStates.get(MAIN_QUEST_ID);
      if (mainState?.completed || bossDefeated) {
        const completeLine = npc.dialogue.find((d) => d.id === 'keeper-complete');
        return completeLine ? [completeLine] : npc.dialogue;
      }
      const introLines = npc.dialogue.filter((d) => d.id !== 'keeper-complete');
      return introLines.length > 0 ? introLines : npc.dialogue;
    }

    if (npc.id === SMITH_NPC_ID) {
      if (progression.getUpgradeLevel() >= maxUpgradeLevel) {
        const capLine = npc.dialogue.find((d) => d.id === 'smith-cap');
        return capLine ? [capLine] : npc.dialogue;
      }
      const introLines = npc.dialogue.filter((d) => d.id !== 'smith-cap');
      return introLines.length > 0 ? introLines : npc.dialogue;
    }

    if (npc.id === ARCHIVIST_NPC_ID) {
      const sideState = questStates.get(SIDE_QUEST_ID);
      if (sideState?.completed) {
        const completeLine = npc.dialogue.find((d) => d.id === 'archivist-complete');
        return completeLine ? [completeLine] : npc.dialogue;
      }
      const introLines = npc.dialogue.filter((d) => d.id !== 'archivist-complete');
      return introLines.length > 0 ? introLines : npc.dialogue;
    }

    return npc.dialogue;
  }

  function checkNpcProximity(
    npcId: string,
    playerPos: Vec3,
    chunkId: string,
  ):
    | { readonly ok: true; readonly npc: NpcDefinition }
    | { readonly ok: false; readonly reason: NpcInteractFailureReason } {
    const npc = npcById.get(npcId);
    if (!npc) {
      return { ok: false, reason: 'unknown-npc' };
    }
    if (npc.chunkId !== chunkId) {
      return { ok: false, reason: 'wrong-chunk' };
    }
    if (dist3D(playerPos, npc.position) > interactRadiusM) {
      return { ok: false, reason: 'out-of-range' };
    }
    return { ok: true, npc };
  }

  return {
    getAllQuests(): readonly QuestProgressView[] {
      return questDefs.map(buildQuestView);
    },

    getQuest(questId: string): QuestProgressView | null {
      const def = questById.get(questId);
      return def ? buildQuestView(def) : null;
    },

    isQuestCompleted(questId: string): boolean {
      return questStates.get(questId)?.completed ?? false;
    },

    isBossDefeated(): boolean {
      return bossDefeated;
    },

    advanceQuestTrigger,

    getAllNpcs(): readonly NpcDefinition[] {
      return catalogs.npcs.npcs;
    },

    getNpc(npcId: string): NpcDefinition | null {
      return npcById.get(npcId) ?? null;
    },

    findInteractableNpc(playerPos: Vec3, chunkId: string): NpcDefinition | null {
      let best: NpcDefinition | null = null;
      let bestDist = Infinity;
      for (const npc of catalogs.npcs.npcs) {
        if (npc.chunkId !== chunkId) continue;
        const d = dist3D(playerPos, npc.position);
        if (d <= interactRadiusM && d < bestDist) {
          best = npc;
          bestDist = d;
        }
      }
      return best;
    },

    interactWithNpc(
      npcId: string,
      playerPos: Vec3,
      chunkId: string,
      tick: number,
    ): NpcInteractionResult {
      const prox = checkNpcProximity(npcId, playerPos, chunkId);
      if (!prox.ok) {
        return { ok: false, npcId, reason: prox.reason };
      }

      const questAdvances = advanceQuestTrigger('talk-npc', prox.npc.id, tick);
      const dialogueLines = selectNpcDialogue(prox.npc);

      return {
        ok: true,
        npc: prox.npc,
        dialogueLines,
        services: prox.npc.services,
        questAdvances,
      };
    },

    performSmithUpgrade(playerPos?: Vec3, chunkId?: string): NpcUpgradeServiceResult {
      if (playerPos !== undefined && chunkId !== undefined) {
        const prox = checkNpcProximity(SMITH_NPC_ID, playerPos, chunkId);
        if (!prox.ok) {
          return {
            ok: false,
            reason: prox.reason === 'wrong-chunk' ? 'wrong-chunk' : 'out-of-range',
          };
        }
      }
      return progression.upgradeWeapon();
    },

    performKeeperLevelUp(
      attribute: HeroAttributeId,
      playerPos?: Vec3,
      chunkId?: string,
    ): NpcLevelUpServiceResult {
      if (playerPos !== undefined && chunkId !== undefined) {
        const prox = checkNpcProximity(KEEPER_NPC_ID, playerPos, chunkId);
        if (!prox.ok) {
          return {
            ok: false,
            reason: prox.reason === 'wrong-chunk' ? 'wrong-chunk' : 'out-of-range',
          };
        }
      }
      return progression.levelUp(attribute);
    },

    getAllPickups(): readonly PickupPlacementDefinition[] {
      return catalogs.region.pickups;
    },

    isPickupCollected(pickupId: string): boolean {
      return collectedPickupIds.has(pickupId) || inventory.hasCollectedSource(pickupId);
    },

    findInteractablePickup(playerPos: Vec3, chunkId: string): PickupPlacementDefinition | null {
      let best: PickupPlacementDefinition | null = null;
      let bestDist = Infinity;
      for (const pickup of catalogs.region.pickups) {
        if (pickup.chunkId !== chunkId) continue;
        if (collectedPickupIds.has(pickup.id) || inventory.hasCollectedSource(pickup.id)) {
          continue;
        }
        const d = dist3D(playerPos, pickup.position);
        if (d <= interactRadiusM && d < bestDist) {
          best = pickup;
          bestDist = d;
        }
      }
      return best;
    },

    tryCollectPickup(
      pickupId: string,
      playerPos: Vec3,
      chunkId: string,
      targetInventory?: InventoryEquipmentController,
    ): PickupCollectResult {
      const pickup = pickupById.get(pickupId);
      if (!pickup) {
        return { ok: false, pickupId, reason: 'unknown-pickup' };
      }
      if (pickup.chunkId !== chunkId) {
        return { ok: false, pickupId, reason: 'wrong-chunk' };
      }
      if (dist3D(playerPos, pickup.position) > interactRadiusM) {
        return { ok: false, pickupId, reason: 'out-of-range' };
      }

      const inv = targetInventory ?? inventory;
      if (collectedPickupIds.has(pickup.id) || inv.hasCollectedSource(pickup.id)) {
        return { ok: false, pickupId, reason: 'already-collected' };
      }

      const acquireResult = inv.acquireItem(pickup.itemId, pickup.quantity, pickup.id);
      if (!acquireResult.ok) {
        if (acquireResult.reason === 'DUPLICATE_ACQUISITION_SOURCE') {
          collectedPickupIds.add(pickup.id);
          return { ok: false, pickupId, reason: 'already-collected', acquireResult };
        }
        return { ok: false, pickupId, reason: 'acquire-failed', acquireResult };
      }

      collectedPickupIds.add(pickup.id);
      return { ok: true, pickup, acquireResult };
    },

    getAllLandmarks(): readonly LandmarkDefinition[] {
      return catalogs.region.landmarks;
    },

    isLandmarkInspected(landmarkId: string): boolean {
      return inspectedLandmarkIds.has(landmarkId);
    },

    findInteractableLandmark(playerPos: Vec3, chunkId: string): LandmarkDefinition | null {
      let best: LandmarkDefinition | null = null;
      let bestDist = Infinity;
      for (const lm of catalogs.region.landmarks) {
        if (!lm.inspectable || lm.chunkId !== chunkId) continue;
        const d = dist3D(playerPos, lm.position);
        if (d <= interactRadiusM && d < bestDist) {
          best = lm;
          bestDist = d;
        }
      }
      return best;
    },

    tryInspectLandmark(
      landmarkId: string,
      playerPos: Vec3,
      chunkId: string,
      tick: number,
    ): LandmarkInspectResult {
      const landmark = landmarkById.get(landmarkId);
      if (!landmark) {
        return { ok: false, landmarkId, reason: 'unknown-landmark' };
      }
      if (!landmark.inspectable) {
        return { ok: false, landmarkId, reason: 'not-inspectable' };
      }
      if (landmark.chunkId !== chunkId) {
        return { ok: false, landmarkId, reason: 'wrong-chunk' };
      }
      if (dist3D(playerPos, landmark.position) > interactRadiusM) {
        return { ok: false, landmarkId, reason: 'out-of-range' };
      }

      const newlyInspected = !inspectedLandmarkIds.has(landmark.id);
      inspectedLandmarkIds.add(landmark.id);
      const questAdvances = advanceQuestTrigger('inspect-landmark', landmark.id, tick);

      return {
        ok: true,
        landmark,
        newlyInspected,
        questAdvances,
      };
    },

    exportFlags(): Readonly<Record<string, boolean>> {
      const flags: Record<string, boolean> = {};
      if (bossDefeated) {
        flags[FLAG_BOSS_DEFEATED] = true;
      }

      for (const quest of questDefs) {
        const state = questStates.get(quest.id);
        if (!state) continue;
        if (state.accepted) {
          flags[questAcceptedFlagKey(quest.id)] = true;
        }
        flags[questCompletedFlagKey(quest.id)] = state.completed;
        flags[questRewardedFlagKey(quest.id)] = state.rewardClaimed;
        if (!state.completed) {
          flags[questCurrentFlagKey(quest.id, state.currentStepId)] = true;
        }
        for (const stepId of state.completedStepIds) {
          flags[questStepDoneFlagKey(quest.id, stepId)] = true;
        }
      }

      for (const pickupId of collectedPickupIds) {
        flags[pickupCollectedFlagKey(pickupId)] = true;
      }

      for (const landmarkId of inspectedLandmarkIds) {
        flags[landmarkInspectedFlagKey(landmarkId)] = true;
      }

      return flags;
    },

    restoreFlags(flags: Readonly<Record<string, boolean>>): void {
      initDefaultState();
      bossDefeated = Boolean(flags[FLAG_BOSS_DEFEATED]);

      for (const quest of questDefs) {
        const state = questStates.get(quest.id)!;
        const stepMap = stepMapByQuest.get(quest.id)!;
        const completed = Boolean(flags[questCompletedFlagKey(quest.id)]);
        const rewardClaimed = Boolean(flags[questRewardedFlagKey(quest.id)]) || completed;
        const completedStepIds: string[] = [];

        for (const step of quest.steps) {
          if (flags[questStepDoneFlagKey(quest.id, step.id)]) {
            completedStepIds.push(step.id);
          }
        }

        const accepted =
          Boolean(flags[questAcceptedFlagKey(quest.id)]) ||
          completed ||
          completedStepIds.length > 0 ||
          quest.kind === 'main';

        let currentStepId = quest.startStepId;
        if (completed) {
          const finalStep = quest.steps.find((s) => s.nextStepId === null);
          currentStepId = finalStep ? finalStep.id : quest.startStepId;
        } else {
          const explicitCurrent = quest.steps.find(
            (s) => flags[questCurrentFlagKey(quest.id, s.id)],
          );
          if (explicitCurrent && stepMap.has(explicitCurrent.id)) {
            currentStepId = explicitCurrent.id;
          } else if (completedStepIds.length > 0) {
            const lastDone = completedStepIds[completedStepIds.length - 1]!;
            const nextId = stepMap.get(lastDone)?.nextStepId;
            if (nextId && stepMap.has(nextId)) {
              currentStepId = nextId;
            }
          }
        }

        state.accepted = accepted;
        state.currentStepId = currentStepId;
        state.completedStepIds = completedStepIds;
        state.completed = completed;
        state.rewardClaimed = rewardClaimed;
      }

      for (const pickup of catalogs.region.pickups) {
        if (flags[pickupCollectedFlagKey(pickup.id)] || inventory.hasCollectedSource(pickup.id)) {
          collectedPickupIds.add(pickup.id);
        }
      }

      for (const landmark of catalogs.region.landmarks) {
        if (landmark.inspectable && flags[landmarkInspectedFlagKey(landmark.id)]) {
          inspectedLandmarkIds.add(landmark.id);
        }
      }
    },

    exportSaveState(): QuestSaveState {
      const quests: QuestProgressRecord[] = [];
      for (const quest of questDefs) {
        const state = questStates.get(quest.id)!;
        quests.push({
          questId: quest.id,
          accepted: state.accepted,
          currentStepId: state.completed ? null : state.currentStepId,
          completedStepIds: [...state.completedStepIds],
          completed: state.completed,
          rewardClaimed: state.rewardClaimed,
        });
      }
      const saveState = {
        quests,
        inspectedLandmarkIds: Array.from(inspectedLandmarkIds).sort(),
        bossDefeated,
      };
      return saveState;
    },

    restoreSaveState(state: QuestSaveState): void {
      initDefaultState();
      if ('bossDefeated' in state && typeof state.bossDefeated === 'boolean') {
        bossDefeated = state.bossDefeated;
      }

      for (const record of state.quests) {
        const quest = questById.get(record.questId);
        const target = questStates.get(record.questId);
        const stepMap = stepMapByQuest.get(record.questId);
        if (!quest || !target || !stepMap) continue;

        const validCompletedSteps = record.completedStepIds.filter((id) => stepMap.has(id));
        const finalStep = quest.steps.find((s) => s.nextStepId === null);
        const resolvedStepId =
          record.currentStepId !== null && stepMap.has(record.currentStepId)
            ? record.currentStepId
            : record.completed && finalStep
              ? finalStep.id
              : quest.startStepId;

        target.accepted =
          Boolean(record.accepted) ||
          Boolean(record.completed) ||
          validCompletedSteps.length > 0 ||
          quest.kind === 'main';
        target.currentStepId = resolvedStepId;
        target.completedStepIds = validCompletedSteps;
        target.completed = Boolean(record.completed);
        target.rewardClaimed = Boolean(record.rewardClaimed) || Boolean(record.completed);
      }

      if (state.inspectedLandmarkIds) {
        for (const landmarkId of state.inspectedLandmarkIds) {
          const lm = landmarkById.get(landmarkId);
          if (lm?.inspectable) {
            inspectedLandmarkIds.add(landmarkId);
          }
        }
      }
    },

    exportState(): QuestsNpcsSavedState {
      const quests: QuestProgressState[] = [];
      for (const quest of questDefs) {
        const state = questStates.get(quest.id)!;
        quests.push({
          questId: quest.id,
          currentStepId: state.currentStepId,
          completedStepIds: [...state.completedStepIds],
          completed: state.completed,
          rewardClaimed: state.rewardClaimed,
        });
      }
      return {
        quests,
        collectedPickupIds: Array.from(collectedPickupIds).sort(),
        inspectedLandmarkIds: Array.from(inspectedLandmarkIds).sort(),
        bossDefeated,
      };
    },

    restoreState(saved: QuestsNpcsSavedState): void {
      initDefaultState();
      bossDefeated = Boolean(saved.bossDefeated);

      for (const entry of saved.quests) {
        const quest = questById.get(entry.questId);
        const state = questStates.get(entry.questId);
        const stepMap = stepMapByQuest.get(entry.questId);
        if (!quest || !state || !stepMap) continue;

        const validCompletedSteps = entry.completedStepIds.filter((id) => stepMap.has(id));
        const currentValid = stepMap.has(entry.currentStepId)
          ? entry.currentStepId
          : quest.startStepId;

        state.currentStepId = currentValid;
        state.completedStepIds = validCompletedSteps;
        state.completed = Boolean(entry.completed);
        state.rewardClaimed = Boolean(entry.rewardClaimed) || Boolean(entry.completed);
      }

      for (const pickupId of saved.collectedPickupIds) {
        if (pickupById.has(pickupId)) {
          collectedPickupIds.add(pickupId);
        }
      }

      for (const landmarkId of saved.inspectedLandmarkIds) {
        const lm = landmarkById.get(landmarkId);
        if (lm?.inspectable) {
          inspectedLandmarkIds.add(landmarkId);
        }
      }
    },

    reset(): void {
      initDefaultState();
    },
  };
}
