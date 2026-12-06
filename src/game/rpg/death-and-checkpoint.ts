import type { EventQueue } from '../../core/events/game-events';
import type { PhysicsMovementPort, Vec3 } from '../../core/physics/physics-port';
import {
  computeCanonicalChecksum,
  SAVE_SCHEMA_VERSION,
  type DroppedCindersRecord,
  type SavePayload,
} from '../../core/save/save-port';
import {
  loadValidatedData,
  type CombatTuningCatalog,
  type QuestsCatalog,
  type RegionCatalog,
  type ShrineDefinition,
} from '../../data';
import type { EncounterDirector, EncounterRespawnResult } from '../world/encounter-director';
import type { ShortcutController } from '../world/shortcuts';
import type { ShrineController } from '../world/shrines';
import type { InventoryEquipmentController } from './inventory-and-equipment';
import type { ProgressionSkillsController } from './progression-and-skills';

export const BOSS_ARENA_CHUNK_ID = 'dungeon-crypt';
export const BOSS_ARENA_ELEVATION_THRESHOLD_Y_M = -2.5;
export const CINDER_RECOVERY_VERTICAL_TOLERANCE_M = 2.0;
export const DEFAULT_SETTINGS_VERSION = 1;
export const INITIAL_SAVE_SEQUENCE = 0;

export const FLAG_BOSS_DEFEATED = 'boss:defeated';
export const FLAG_ONBOARDING_COMPLETED = 'onboarding:completed';
export const FLAG_SHRINE_PREFIX = 'shrine:';
export const FLAG_SHORTCUT_PREFIX = 'shortcut:';
export const FLAG_PICKUP_PREFIX = 'pickup:';
export const FLAG_LANDMARK_PREFIX = 'landmark:';
export const FLAG_QUEST_ACCEPTED_PREFIX = 'quest:accepted:';
export const FLAG_QUEST_COMPLETED_PREFIX = 'quest:completed:';
export const FLAG_QUEST_REWARDED_PREFIX = 'quest:rewarded:';
export const FLAG_QUEST_CURRENT_STEP_PREFIX = 'quest:current-step:';
export const FLAG_QUEST_STEP_DONE_PREFIX = 'quest:step-done:';

export interface QuestProgressRecord {
  readonly questId: string;
  readonly accepted: boolean;
  readonly currentStepId: string | null;
  readonly completedStepIds: readonly string[];
  readonly completed: boolean;
  readonly rewardClaimed: boolean;
}

export interface QuestSaveState {
  readonly quests: readonly QuestProgressRecord[];
  readonly inspectedLandmarkIds?: readonly string[];
  readonly bossDefeated?: boolean;
}

export interface QuestPersistencePort {
  exportSaveState(): QuestSaveState;
  restoreSaveState(state: QuestSaveState): void;
}

export interface PlayerDeathInput {
  readonly tick: number;
  readonly zoneId: string;
  readonly position: Vec3;
  readonly deferRespawnSideEffects?: boolean;
}

export interface PlayerDeathResult {
  readonly tick: number;
  readonly deathZoneId: string;
  readonly droppedCinders: DroppedCindersRecord | null;
  readonly amountDropped: number;
  readonly replacedPreviousDrop: boolean;
  readonly relocatedFromBossArena: boolean;
  readonly checkpointShrine: ShrineDefinition;
  readonly respawnPosition: Vec3;
  readonly respawnFacingRad: number;
  readonly respawnChunkId: string;
  readonly refilledFlaskCharges: number;
  readonly restoredHp: true;
  readonly restoredStamina: true;
  readonly restoredFlaskCharges: true;
  readonly resetResonance: true;
  readonly respawnRegularEnemies: true;
  readonly bossDefeatedPreserved: boolean;
  readonly encounterRespawn: EncounterRespawnResult | null;
}

export interface BuildSavePayloadParams {
  readonly sequence?: number;
  readonly savedAt?: string;
  readonly settingsVersion?: number;
  readonly onboardingCompleted?: boolean;
  readonly questState?: QuestSaveState;
  readonly extraFlags?: Readonly<Record<string, boolean>>;
}

export interface ApplySavePayloadOptions {
  readonly physics?: PhysicsMovementPort;
  readonly quests?: QuestPersistencePort;
}

export interface AppliedSaveSummary {
  readonly sequence: number;
  readonly checkpointId: string;
  readonly droppedCinders: DroppedCindersRecord | null;
  readonly onboardingCompleted: boolean;
  readonly bossDefeated: boolean;
  readonly unlockedShrineIds: readonly string[];
  readonly openedShortcutIds: readonly string[];
  readonly collectedPickupIds: readonly string[];
  readonly questState: QuestSaveState;
  readonly extraFlags: Readonly<Record<string, boolean>>;
}

export interface DeathCheckpointControllerOptions {
  readonly inventory: InventoryEquipmentController;
  readonly progression: ProgressionSkillsController;
  readonly shrines: ShrineController;
  readonly shortcuts: ShortcutController;
  readonly encounters?: EncounterDirector;
  readonly quests?: QuestPersistencePort;
  readonly region?: RegionCatalog;
  readonly questCatalog?: QuestsCatalog;
  readonly tuning?: CombatTuningCatalog;
  readonly eventQueue?: EventQueue;
  readonly initialDroppedCinders?: DroppedCindersRecord | null;
}

export interface DeathCheckpointController {
  handlePlayerDeath(input: PlayerDeathInput): PlayerDeathResult;
  tryRecoverDroppedCinders(playerPos: Vec3, playerZoneId: string, tick: number): number;
  canRecoverDroppedCinders(playerPos: Vec3, playerZoneId: string): boolean;
  getDroppedCinders(): DroppedCindersRecord | null;
  setDroppedCinders(record: DroppedCindersRecord | null): void;
  setOnboardingCompleted(completed: boolean): void;
  isOnboardingCompleted(): boolean;
  buildSavePayload(params?: BuildSavePayloadParams): SavePayload;
  applySavePayload(payload: SavePayload, options?: ApplySavePayloadOptions): AppliedSaveSummary;
}

let cachedBundle: {
  readonly region: RegionCatalog;
  readonly quests: QuestsCatalog;
  readonly tuning: CombatTuningCatalog;
} | null = null;

function resolveDefaults(
  explicitRegion?: RegionCatalog,
  explicitQuests?: QuestsCatalog,
  explicitTuning?: CombatTuningCatalog,
): {
  readonly region: RegionCatalog;
  readonly quests: QuestsCatalog;
  readonly tuning: CombatTuningCatalog;
} {
  if (explicitRegion && explicitQuests && explicitTuning) {
    return { region: explicitRegion, quests: explicitQuests, tuning: explicitTuning };
  }
  if (!cachedBundle) {
    const bundle = loadValidatedData().bundle;
    cachedBundle = {
      region: bundle.region,
      quests: bundle.quests,
      tuning: bundle.combatTuning,
    };
  }
  return {
    region: explicitRegion ?? cachedBundle.region,
    quests: explicitQuests ?? cachedBundle.quests,
    tuning: explicitTuning ?? cachedBundle.tuning,
  };
}

function cloneVec3(v: Vec3): Vec3 {
  return { x: v.x, y: v.y, z: v.z };
}

function cloneDroppedCinders(record: DroppedCindersRecord | null): DroppedCindersRecord | null {
  if (!record || !Number.isFinite(record.amount) || record.amount <= 0) {
    return null;
  }
  return {
    amount: Math.floor(record.amount),
    zoneId: record.zoneId,
    position: cloneVec3(record.position),
  };
}

function isKnownReservedFlag(key: string): boolean {
  return (
    key === FLAG_BOSS_DEFEATED ||
    key === FLAG_ONBOARDING_COMPLETED ||
    key.startsWith(FLAG_SHRINE_PREFIX) ||
    key.startsWith(FLAG_SHORTCUT_PREFIX) ||
    key.startsWith(FLAG_PICKUP_PREFIX) ||
    key.startsWith(FLAG_LANDMARK_PREFIX) ||
    key.startsWith(FLAG_QUEST_ACCEPTED_PREFIX) ||
    key.startsWith(FLAG_QUEST_COMPLETED_PREFIX) ||
    key.startsWith(FLAG_QUEST_REWARDED_PREFIX) ||
    key.startsWith(FLAG_QUEST_CURRENT_STEP_PREFIX) ||
    key.startsWith(FLAG_QUEST_STEP_DONE_PREFIX)
  );
}

export function createDeathCheckpointController(
  options: DeathCheckpointControllerOptions,
): DeathCheckpointController {
  const {
    region,
    quests: questCatalog,
    tuning,
  } = resolveDefaults(options.region, options.questCatalog, options.tuning);
  const { inventory, progression, shrines, shortcuts, encounters, eventQueue } = options;
  const cindersRecoverRadiusM = tuning.combat.interaction.cindersRecoverRadiusM;
  const cryptChunk = region.chunks.find((c) => c.id === BOSS_ARENA_CHUNK_ID);
  const bossArena = cryptChunk?.bossArena;

  let droppedCinders: DroppedCindersRecord | null = cloneDroppedCinders(
    options.initialDroppedCinders ?? null,
  );
  let onboardingCompleted = false;
  let lastSequence = INITIAL_SAVE_SEQUENCE;
  let customExtraFlags: Record<string, boolean> = {};

  function resolveDropPosition(
    zoneId: string,
    deathPosition: Vec3,
  ): { readonly position: Vec3; readonly relocatedFromBossArena: boolean } {
    if (zoneId === BOSS_ARENA_CHUNK_ID && bossArena !== undefined) {
      const horizDist = Math.hypot(
        deathPosition.x - bossArena.center.x,
        deathPosition.z - bossArena.center.z,
      );
      if (horizDist <= bossArena.radiusM && deathPosition.y < BOSS_ARENA_ELEVATION_THRESHOLD_Y_M) {
        return {
          position: cloneVec3(bossArena.recoveryDropSafePoint),
          relocatedFromBossArena: true,
        };
      }
    }
    return {
      position: cloneVec3(deathPosition),
      relocatedFromBossArena: false,
    };
  }

  function isWithinRecoverDistance(playerPos: Vec3, playerZoneId: string): boolean {
    if (!droppedCinders) {
      return false;
    }
    if (playerZoneId !== droppedCinders.zoneId) {
      return false;
    }
    const horizDist = Math.hypot(
      playerPos.x - droppedCinders.position.x,
      playerPos.z - droppedCinders.position.z,
    );
    const vertDist = Math.abs(playerPos.y - droppedCinders.position.y);
    return horizDist <= cindersRecoverRadiusM && vertDist <= CINDER_RECOVERY_VERTICAL_TOLERANCE_M;
  }

  function encodeFlags(params: BuildSavePayloadParams): Record<string, boolean> {
    const flags: Record<string, boolean> = {};

    for (const [k, v] of Object.entries(customExtraFlags)) {
      if (!isKnownReservedFlag(k)) {
        flags[k] = Boolean(v);
      }
    }
    if (params.extraFlags) {
      for (const [k, v] of Object.entries(params.extraFlags)) {
        if (!isKnownReservedFlag(k)) {
          flags[k] = Boolean(v);
        }
      }
    }

    const shrineState = shrines.exportState();
    for (const shrineId of shrineState.unlockedShrineIds) {
      flags[`${FLAG_SHRINE_PREFIX}${shrineId}`] = true;
    }

    const shortcutState = shortcuts.exportState();
    for (const shortcutId of shortcutState.openedShortcutIds) {
      flags[`${FLAG_SHORTCUT_PREFIX}${shortcutId}`] = true;
    }

    const questState = params.questState ?? options.quests?.exportSaveState();
    const encounterBossDefeated = encounters ? encounters.exportState().bossDefeated : false;
    const questBossDefeated = questState?.bossDefeated === true;
    flags[FLAG_BOSS_DEFEATED] = encounterBossDefeated || questBossDefeated;

    const effectiveOnboarding =
      params.onboardingCompleted !== undefined ? params.onboardingCompleted : onboardingCompleted;
    flags[FLAG_ONBOARDING_COMPLETED] = effectiveOnboarding;

    const inventoryState = inventory.exportState();
    for (const sourceId of inventoryState.collectedSourceIds) {
      if (sourceId !== 'starter-loadout') {
        flags[`${FLAG_PICKUP_PREFIX}${sourceId}`] = true;
      }
    }

    if (questState) {
      for (const q of questState.quests) {
        if (q.accepted) {
          flags[`${FLAG_QUEST_ACCEPTED_PREFIX}${q.questId}`] = true;
        }
        if (q.completed) {
          flags[`${FLAG_QUEST_COMPLETED_PREFIX}${q.questId}`] = true;
        }
        if (q.rewardClaimed) {
          flags[`${FLAG_QUEST_REWARDED_PREFIX}${q.questId}`] = true;
        }
        if (q.currentStepId) {
          flags[`${FLAG_QUEST_CURRENT_STEP_PREFIX}${q.questId}:${q.currentStepId}`] = true;
        }
        for (const stepId of q.completedStepIds) {
          flags[`${FLAG_QUEST_STEP_DONE_PREFIX}${q.questId}:${stepId}`] = true;
        }
      }
      if (questState.inspectedLandmarkIds) {
        for (const landmarkId of questState.inspectedLandmarkIds) {
          flags[`${FLAG_LANDMARK_PREFIX}${landmarkId}`] = true;
        }
      }
    }

    return flags;
  }

  function decodeQuestState(flags: Readonly<Record<string, boolean>>): QuestSaveState {
    const questRecords: QuestProgressRecord[] = [];
    for (const questDef of questCatalog.quests) {
      const accepted = flags[`${FLAG_QUEST_ACCEPTED_PREFIX}${questDef.id}`] === true;
      const completed = flags[`${FLAG_QUEST_COMPLETED_PREFIX}${questDef.id}`] === true;
      const rewardClaimed = flags[`${FLAG_QUEST_REWARDED_PREFIX}${questDef.id}`] === true;

      let currentStepId: string | null = null;
      const completedStepIds: string[] = [];

      for (const step of questDef.steps) {
        if (flags[`${FLAG_QUEST_CURRENT_STEP_PREFIX}${questDef.id}:${step.id}`] === true) {
          currentStepId = step.id;
        }
        if (flags[`${FLAG_QUEST_STEP_DONE_PREFIX}${questDef.id}:${step.id}`] === true) {
          completedStepIds.push(step.id);
        }
      }

      if (
        accepted ||
        completed ||
        rewardClaimed ||
        currentStepId !== null ||
        completedStepIds.length > 0
      ) {
        questRecords.push({
          questId: questDef.id,
          accepted,
          currentStepId,
          completedStepIds,
          completed,
          rewardClaimed,
        });
      }
    }

    const inspectedLandmarkIds: string[] = [];
    for (const [key, val] of Object.entries(flags)) {
      if (val === true && key.startsWith(FLAG_LANDMARK_PREFIX)) {
        inspectedLandmarkIds.push(key.slice(FLAG_LANDMARK_PREFIX.length));
      }
    }
    inspectedLandmarkIds.sort();

    return {
      quests: questRecords,
      inspectedLandmarkIds,
      bossDefeated: flags[FLAG_BOSS_DEFEATED] === true,
    };
  }

  return {
    handlePlayerDeath(input: PlayerDeathInput): PlayerDeathResult {
      const hadPreviousDrop = droppedCinders !== null;
      const carried = progression.getCinders();
      const { position: dropPosition, relocatedFromBossArena } = resolveDropPosition(
        input.zoneId,
        input.position,
      );

      if (carried > 0) {
        progression.spendCinders(carried);
        droppedCinders = {
          amount: carried,
          zoneId: input.zoneId,
          position: dropPosition,
        };
      } else {
        droppedCinders = null;
      }

      eventQueue?.push({
        type: 'PlayerDied',
        tick: input.tick,
        zoneId: input.zoneId,
      });

      if (carried > 0) {
        eventQueue?.push({
          type: 'CindersDropped',
          tick: input.tick,
          amount: carried,
          zoneId: input.zoneId,
          position: cloneVec3(dropPosition),
        });
      }

      const checkpointShrine = shrines.getActiveCheckpoint();
      const refilledFlaskCharges = input.deferRespawnSideEffects
        ? inventory.getOwnedQuantity('flask-ember')
        : inventory.refillFlask();
      const encounterRespawn =
        !input.deferRespawnSideEffects && encounters ? encounters.respawnAfterRest() : null;
      const bossDefeatedPreserved = encounters
        ? encounters.exportState().bossDefeated
        : (options.quests?.exportSaveState().bossDefeated ?? false);

      return {
        tick: input.tick,
        deathZoneId: input.zoneId,
        droppedCinders: cloneDroppedCinders(droppedCinders),
        amountDropped: carried,
        replacedPreviousDrop: hadPreviousDrop,
        relocatedFromBossArena,
        checkpointShrine,
        respawnPosition: cloneVec3(checkpointShrine.position),
        respawnFacingRad: checkpointShrine.spawnFacingRad,
        respawnChunkId: checkpointShrine.chunkId,
        refilledFlaskCharges,
        restoredHp: true,
        restoredStamina: true,
        restoredFlaskCharges: true,
        resetResonance: true,
        respawnRegularEnemies: true,
        bossDefeatedPreserved,
        encounterRespawn,
      };
    },

    tryRecoverDroppedCinders(playerPos: Vec3, playerZoneId: string, tick: number): number {
      if (!isWithinRecoverDistance(playerPos, playerZoneId) || !droppedCinders) {
        return 0;
      }
      const amount = droppedCinders.amount;
      const addRes = progression.addCinders(amount);
      if (!addRes.ok) {
        return 0;
      }
      droppedCinders = null;
      eventQueue?.push({
        type: 'CindersRecovered',
        tick,
        amount,
      });
      return amount;
    },

    canRecoverDroppedCinders(playerPos: Vec3, playerZoneId: string): boolean {
      return isWithinRecoverDistance(playerPos, playerZoneId);
    },

    getDroppedCinders(): DroppedCindersRecord | null {
      return cloneDroppedCinders(droppedCinders);
    },

    setDroppedCinders(record: DroppedCindersRecord | null): void {
      droppedCinders = cloneDroppedCinders(record);
    },

    setOnboardingCompleted(completed: boolean): void {
      onboardingCompleted = Boolean(completed);
    },

    isOnboardingCompleted(): boolean {
      return onboardingCompleted;
    },

    buildSavePayload(params: BuildSavePayloadParams = {}): SavePayload {
      const sequence =
        params.sequence !== undefined && Number.isInteger(params.sequence) && params.sequence >= 0
          ? params.sequence
          : lastSequence + 1;
      lastSequence = Math.max(lastSequence, sequence);

      const savedAt = params.savedAt ?? new Date().toISOString();
      const settingsVersion = params.settingsVersion ?? DEFAULT_SETTINGS_VERSION;
      const progState = progression.exportState();
      const invState = inventory.exportState();
      const checkpointId = shrines.getActiveCheckpointId();
      const flags = encodeFlags(params);

      const payloadWithoutChecksum: Omit<SavePayload, 'checksum'> = {
        schemaVersion: SAVE_SCHEMA_VERSION,
        sequence,
        savedAt,
        checkpointId,
        level: progState.level,
        stats: progState.stats,
        points: progState.points,
        skills: progState.skills,
        ownedItems: invState.ownedItems,
        equipped: invState.equipped,
        upgrade: progState.upgrade,
        cinders: progState.cinders,
        droppedCinders: cloneDroppedCinders(droppedCinders),
        flags,
        settingsVersion,
      };

      const checksum = computeCanonicalChecksum({ ...payloadWithoutChecksum });

      return {
        ...payloadWithoutChecksum,
        checksum,
      };
    },

    applySavePayload(
      payload: SavePayload,
      applyOptions: ApplySavePayloadOptions = {},
    ): AppliedSaveSummary {
      lastSequence = Math.max(lastSequence, Math.floor(payload.sequence));
      const flags = payload.flags;

      const unlockedShrineIds: string[] = [];
      const openedShortcutIds: string[] = [];
      const collectedPickupIds: string[] = [];
      const extraFlags: Record<string, boolean> = {};

      for (const [key, value] of Object.entries(flags)) {
        if (value === true && key.startsWith(FLAG_SHRINE_PREFIX)) {
          unlockedShrineIds.push(key.slice(FLAG_SHRINE_PREFIX.length));
        } else if (value === true && key.startsWith(FLAG_SHORTCUT_PREFIX)) {
          openedShortcutIds.push(key.slice(FLAG_SHORTCUT_PREFIX.length));
        } else if (value === true && key.startsWith(FLAG_PICKUP_PREFIX)) {
          collectedPickupIds.push(key.slice(FLAG_PICKUP_PREFIX.length));
        } else if (!isKnownReservedFlag(key)) {
          extraFlags[key] = Boolean(value);
        }
      }

      unlockedShrineIds.sort();
      openedShortcutIds.sort();
      collectedPickupIds.sort();
      customExtraFlags = { ...extraFlags };

      const bossDefeated = flags[FLAG_BOSS_DEFEATED] === true;
      onboardingCompleted = flags[FLAG_ONBOARDING_COMPLETED] === true;

      shrines.restoreState({
        unlockedShrineIds,
        activeCheckpointId: payload.checkpointId,
      });

      shortcuts.restoreState({ openedShortcutIds }, applyOptions.physics);

      inventory.restoreState(payload.ownedItems, payload.equipped, collectedPickupIds);

      progression.restoreState({
        level: payload.level,
        stats: payload.stats,
        points: payload.points,
        skills: payload.skills,
        upgrade: payload.upgrade,
        cinders: payload.cinders,
      });

      if (encounters) {
        encounters.restoreState({
          defeatedRegularIds: [],
          bossDefeated,
        });
      }

      droppedCinders = cloneDroppedCinders(payload.droppedCinders);

      const questState = decodeQuestState(flags);
      const questPort = applyOptions.quests ?? options.quests;
      if (questPort) {
        questPort.restoreSaveState({
          quests: questState.quests,
          ...(questState.inspectedLandmarkIds
            ? { inspectedLandmarkIds: questState.inspectedLandmarkIds }
            : {}),
          bossDefeated,
        });
      }

      return {
        sequence: payload.sequence,
        checkpointId: shrines.getActiveCheckpointId(),
        droppedCinders: cloneDroppedCinders(droppedCinders),
        onboardingCompleted,
        bossDefeated,
        unlockedShrineIds: shrines.getUnlockedShrineIds(),
        openedShortcutIds: shortcuts.getOpenedShortcutIds(),
        collectedPickupIds,
        questState,
        extraFlags,
      };
    },
  };
}
