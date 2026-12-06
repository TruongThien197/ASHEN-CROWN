import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { ColorCurves } from '@babylonjs/core/Materials/colorCurves';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { RawCubeTexture } from '@babylonjs/core/Materials/Textures/rawCubeTexture';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline';
import '@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent';
import { Scene } from '@babylonjs/core/scene';
import { BOSS_CLIPS, createBossPoseEvaluator } from '../assets/generators/animations/boss-clips';
import {
  createEnemyHumanoidPoseEvaluator,
  ENEMY_HUMANOID_CLIPS,
} from '../assets/generators/animations/enemy-humanoid-clips';
import { createHoundPoseEvaluator, HOUND_CLIPS } from '../assets/generators/animations/hound-clips';
import {
  createHollowGuardAsset,
  type GeneratedBossAsset,
} from '../assets/generators/boss/hollow-guard-mesh';
import {
  createAshHoundMesh,
  type GeneratedHoundMeshAsset,
} from '../assets/generators/enemies/ash-hound-mesh';
import {
  createFallenKnightAsset,
  createHollowSoldierAsset,
  ELITE_RIG_DEF,
  SOLDIER_RIG_DEF,
  type GeneratedEnemyMeshAsset,
} from '../assets/generators/enemies/soldier-elite-mesh';
import {
  createCryptChunkBuilder,
  createHubChunkBuilder,
  type ShortcutGateVisualHandle,
  type ShrineVisualHandle,
} from '../assets/generators/env/hub-and-crypt';
import {
  createChapelChunkBuilder,
  createVillageChunkBuilder,
  createWoodsChunkBuilder,
} from '../assets/generators/env/surface-subzones';
import { createHeroTurntable } from '../assets/generators/hero/hero-turntable';
import {
  createBabylonHoundRig,
  type BabylonHoundRig,
  type HoundPoseEvaluator,
} from '../assets/generators/rigs/hound-rig';
import type { PoseEvaluator } from '../assets/generators/rigs/humanoid-rig';
import { ASHEN_PALETTE, createProceduralEnvCubemap } from '../assets/materials/procedural-pbr';
import { createWebAudioEngine, type WebAudioEngine } from '../core/audio/web-audio-engine';
import { createSimulationClock, FIXED_DT_SEC, msToTicks } from '../core/clock/simulation-clock';
import { DEFAULT_KEY_BINDINGS } from '../core/input/input-bindings';
import {
  createBrowserInputManager,
  DEFAULT_MOUSE_SENSITIVITY,
  isEditableOrFormTarget,
} from '../core/input/input-manager';
import { CollisionMask, type Vec3 } from '../core/physics/physics-port';
import { createIndexedDbSaveRepository } from '../core/save/indexeddb-save-repository';
import type { SaveRepositoryPort, UserSettings } from '../core/save/save-port';
import { loadValidatedData, type AttackDefinition, type ShrineDefinition } from '../data';
import type { EnemyAiState } from '../game/ai/ai-port';
import {
  createBossStateMachine,
  type BossAiState,
  type BossDamageReport,
  type BossSnapshot,
  type BossStateMachine,
} from '../game/ai/boss-state-machine';
import {
  computeEnemyHitOutcome,
  computePlayerHitAgainstEnemyGuard,
  stepHoundPounceMotion,
  type RegularEnemyProfileId,
} from '../game/ai/profiles/enemy-profiles';
import type { CombatActorSnapshot, HurtboxState } from '../game/combat/combat-port';
import { createCombatStateMachine } from '../game/combat/combat-state-machine';
import { evaluateWeaponSweepHits } from '../game/combat/damage-calculator';
import { computeDodgeVelocity, createPoiseTracker } from '../game/combat/defense-system';
import {
  createActionAckTracker,
  createEmberShieldTracker,
  createFlaskHealController,
} from '../game/combat/skills-and-heal';
import { createLockOnController, type LockOnTargetCandidate } from '../game/player/lock-on';
import { createPlayerLocomotion } from '../game/player/locomotion';
import {
  createGameSession,
  type GameScreenId,
  type GameSession,
  type GameUiCommandHandler,
  type GameUiSnapshot,
} from '../game/rpg/game-session';
import {
  createEncounterDirector,
  type ActiveEncounterAgent,
} from '../game/world/encounter-director';
import { createRegionStreamingCoordinator } from '../game/world/region-graph';
import { createCombatAnimator } from './animation/combat-animator';
import { createThirdPersonCamera } from './camera/third-person-camera';
import {
  createBabylonEngineRuntime,
  type BabylonEngineRuntime,
  type EngineMetricsSnapshot,
} from './engine/babylon-engine';
import { createHavokPhysicsAdapter } from './physics/havok-physics-adapter';
import type { QualityTierId } from './quality/quality-tier';
import { buildBossArenaSealColliders, createBossVfx, type BossVfxStats } from './vfx/boss-vfx';
import { createCombatVfx, type CombatVfxStats, type ImpactSparkKind } from './vfx/combat-vfx';
import { createChunkManager } from './world/chunk-manager';
import { buildChunkBaselineColliders, sampleChunkGroundY } from './world/chunk-seam-colliders';

export interface AshenGameMetricsSnapshot extends EngineMetricsSnapshot {
  readonly ackP95Ms: number;
  readonly ackSampleCount: number;
  readonly uniqueSwingViolations: number;
  readonly lastShakeAmplitudeM: number;
  readonly vfx: CombatVfxStats;
  readonly bossVfx: BossVfxStats;
  readonly audioActiveVoices: number;
  readonly audioUnlocked: boolean;
  readonly stepWorldCount: number;
  readonly activeChunkId: string;
  readonly residentChunkIds: readonly string[];
  readonly loadedChunkCount: number;
  readonly activeEnemyMeshes: number;
  readonly droppedMs: number;
  readonly tickCount: number;
}

export interface AshenWindowGameGlobal {
  readonly ready: boolean;
  readonly commands: GameUiCommandHandler;
  getSnapshot(): GameUiSnapshot;
  getMetrics(): AshenGameMetricsSnapshot;
  setPlayerPosition(pos: Vec3, yawRad?: number): Promise<GameUiSnapshot>;
  grantTestCinders(amount: number): GameUiSnapshot;
  triggerTestDeath(): Promise<GameUiSnapshot>;
  interact(): Promise<GameUiSnapshot>;
  openScreen(screen: GameScreenId): GameUiSnapshot;
  stepSimulationTicks(count: number): GameUiSnapshot;
  waitForStreamingIdle(timeoutMs?: number): Promise<void>;
  getBossSnapshot(): BossSnapshot;
  engageBossForTest(): BossSnapshot;
  damageBossForTest(damage: number): {
    readonly boss: BossSnapshot;
    readonly report: BossDamageReport;
  };
  dispose(): void;
}

declare global {
  interface Window {
    __ASHEN_GAME__?: AshenWindowGameGlobal;
  }
}

export interface AshenCrownGameOptions {
  readonly canvas: HTMLCanvasElement;
  readonly saveRepository?: SaveRepositoryPort;
  readonly seed?: number;
  readonly attachWindowGlobal?: boolean;
  readonly onSnapshot?: (snapshot: GameUiSnapshot, immediate: boolean) => void;
  readonly onReady?: (controller: AshenCrownGameController) => void;
}

export interface AshenCrownGameController {
  readonly commands: GameUiCommandHandler;
  readonly session: GameSession;
  readonly runtime: BabylonEngineRuntime;
  readonly audio: WebAudioEngine;
  readonly seed: number;
  getSnapshot(): GameUiSnapshot;
  getMetrics(): AshenGameMetricsSnapshot;
  setPlayerPosition(pos: Vec3, yawRad?: number): Promise<GameUiSnapshot>;
  grantTestCinders(amount: number): GameUiSnapshot;
  triggerTestDeath(): Promise<GameUiSnapshot>;
  interact(): Promise<GameUiSnapshot>;
  openScreen(screen: GameScreenId): GameUiSnapshot;
  stepSimulationTicks(count: number): GameUiSnapshot;
  waitForStreamingIdle(timeoutMs?: number): Promise<void>;
  getBossSnapshot(): BossSnapshot;
  engageBossForTest(): BossSnapshot;
  damageBossForTest(damage: number): {
    readonly boss: BossSnapshot;
    readonly report: BossDamageReport;
  };
  dispose(): void;
}

interface SpawnedEnemyVisual {
  readonly spawnId: string;
  readonly chunkId: string;
  readonly enemyId: RegularEnemyProfileId;
  prevState: EnemyAiState;
  prevClipId: string;
  loopTimeSec: number;
  deathTimeSec: number;
  currentLod: 0 | 1 | 2;
  readonly humanoidAsset?: GeneratedEnemyMeshAsset;
  readonly houndAsset?: GeneratedHoundMeshAsset;
  readonly houndRig?: BabylonHoundRig;
}

interface ZoneAtmosphereProfile {
  readonly clearColor: readonly [number, number, number];
  readonly ambientColor: readonly [number, number, number];
  readonly fogColor: readonly [number, number, number];
  readonly fogStart: number;
  readonly fogEnd: number;
  readonly skyDiffuse: readonly [number, number, number];
  readonly skyIntensity: number;
}

const DEFAULT_ZONE_ATMOSPHERE: ZoneAtmosphereProfile = {
  clearColor: [11 / 255, 14 / 255, 18 / 255],
  ambientColor: [0.065, 0.08, 0.098],
  fogColor: [24 / 255, 31 / 255, 38 / 255],
  fogStart: 8,
  fogEnd: 84,
  skyDiffuse: [0.36, 0.44, 0.54],
  skyIntensity: 0.52,
};

const ZONE_ATMOSPHERE_PROFILES: Readonly<Record<string, ZoneAtmosphereProfile>> = {
  'hub-last-hearth': {
    clearColor: [14 / 255, 15 / 255, 18 / 255],
    ambientColor: [0.082, 0.078, 0.084],
    fogColor: [30 / 255, 31 / 255, 35 / 255],
    fogStart: 10,
    fogEnd: 86,
    skyDiffuse: [0.4, 0.43, 0.49],
    skyIntensity: 0.54,
  },
  'subzone-village': DEFAULT_ZONE_ATMOSPHERE,
  'subzone-woods': {
    clearColor: [10 / 255, 13 / 255, 17 / 255],
    ambientColor: [0.06, 0.076, 0.094],
    fogColor: [22 / 255, 29 / 255, 36 / 255],
    fogStart: 7.5,
    fogEnd: 78,
    skyDiffuse: [0.33, 0.41, 0.51],
    skyIntensity: 0.48,
  },
  'subzone-chapel': {
    clearColor: [12 / 255, 16 / 255, 22 / 255],
    ambientColor: [0.062, 0.084, 0.11],
    fogColor: [27 / 255, 36 / 255, 47 / 255],
    fogStart: 7,
    fogEnd: 72,
    skyDiffuse: [0.35, 0.46, 0.59],
    skyIntensity: 0.51,
  },
  'dungeon-crypt': {
    clearColor: [7 / 255, 12 / 255, 15 / 255],
    ambientColor: [0.048, 0.078, 0.092],
    fogColor: [15 / 255, 27 / 255, 33 / 255],
    fogStart: 6.5,
    fogEnd: 68,
    skyDiffuse: [0.26, 0.41, 0.48],
    skyIntensity: 0.44,
  },
};

function computeCharacterLodLevel(tierId: QualityTierId, distanceM: number): 0 | 1 | 2 {
  if (tierId === 'low') {
    return distanceM >= 20 ? 2 : 1;
  }
  if (distanceM >= 26) {
    return 2;
  }
  if (distanceM >= 14) {
    return 1;
  }
  return 0;
}

const BOSS_ENTITY_ID = 'hollow-guard';
const BOSS_ARENA_SEAL_CHUNK_ID = 'boss-arena-seal';
const BOSS_SPAWN_POS: Vec3 = { x: 16, y: sampleChunkGroundY('dungeon-crypt', 16, 61), z: 61 };
const PLAYER_POISE_THRESHOLD = 45;
const FOG_NEAR_START_M = DEFAULT_ZONE_ATMOSPHERE.fogStart;
const FOG_FAR_END_M = DEFAULT_ZONE_ATMOSPHERE.fogEnd;
const MAX_VIGNETTE_WEIGHT = 0.15;
const HP_TRAIL_DECAY_PER_SEC = 18;
const SCREEN_CLOSE_BY_KEY: Readonly<Record<string, GameScreenId>> = {
  KeyI: 'inventory',
  KeyK: 'character-skills',
  KeyC: 'character-skills',
  KeyJ: 'quests',
  KeyM: 'map',
};

function distXZ(a: Vec3, b: Vec3): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

function resolveShrineSpawnPosition(shrine: ShrineDefinition): Vec3 {
  if (shrine.id === 'shrine-hearth') {
    return { x: 0, y: 0, z: -2.2 };
  }
  if (shrine.id === 'shrine-village') {
    return { x: 20, y: 0, z: -11.8 };
  }
  if (shrine.id === 'shrine-chapel') {
    return { x: 70, y: 0, z: 44.0 };
  }
  if (shrine.id === 'shrine-crypt') {
    return { x: 40, y: -4, z: 54.0 };
  }
  const offsetDist = 1.9;
  const x = shrine.position.x + Math.sin(shrine.spawnFacingRad) * offsetDist;
  const z = shrine.position.z + Math.cos(shrine.spawnFacingRad) * offsetDist;
  return {
    x,
    y: sampleChunkGroundY(shrine.chunkId, x, z),
    z,
  };
}

function computeAttackClipNormalizedTime(
  clipMarkers: readonly { readonly id: string; readonly normalizedTime: number }[],
  phase: 'telegraph' | 'active' | 'recover',
  phaseTick: number,
  phaseTotalTicks: number,
): number {
  const activeStart = clipMarkers.find((m) => m.id === 'activeStart')?.normalizedTime ?? 0.42;
  const activeEnd = clipMarkers.find((m) => m.id === 'activeEnd')?.normalizedTime ?? 0.56;
  const frac = phaseTotalTicks > 0 ? Math.max(0, Math.min(1, phaseTick / phaseTotalTicks)) : 0;

  if (phase === 'telegraph') {
    return frac * activeStart;
  }
  if (phase === 'active') {
    return activeStart + frac * (activeEnd - activeStart);
  }
  return activeEnd + frac * (1 - activeEnd);
}

function computeBossAttackClipNormalizedTime(
  clipMarkers: readonly { readonly id: string; readonly normalizedTime: number }[],
  phase: 'telegraph' | 'active' | 'combo-gap' | 'recover',
  phaseTick: number,
  phaseTotalTicks: number,
  comboSegmentIndex: number,
): number {
  const activeStart = clipMarkers.find((m) => m.id === 'activeStart')?.normalizedTime ?? 0.38;
  const activeEnd = clipMarkers.find((m) => m.id === 'activeEnd')?.normalizedTime ?? 0.5;
  const active2Start = clipMarkers.find((m) => m.id === 'active2Start')?.normalizedTime;
  const active2End = clipMarkers.find((m) => m.id === 'active2End')?.normalizedTime;
  const frac = phaseTotalTicks > 0 ? Math.max(0, Math.min(1, phaseTick / phaseTotalTicks)) : 0;

  if (phase === 'telegraph') {
    return frac * activeStart;
  }
  if (phase === 'active') {
    if (comboSegmentIndex >= 2 && active2Start !== undefined && active2End !== undefined) {
      return active2Start + frac * (active2End - active2Start);
    }
    return activeStart + frac * (activeEnd - activeStart);
  }
  if (phase === 'combo-gap' && active2Start !== undefined) {
    return activeEnd + frac * (active2Start - activeEnd);
  }
  const recoverStart = active2End ?? activeEnd;
  return recoverStart + frac * (1 - recoverStart);
}

export async function createAshenCrownGame(
  options: AshenCrownGameOptions,
): Promise<AshenCrownGameController> {
  const { canvas } = options;
  const seed = (options.seed ?? 1337) >>> 0;
  const attachWindowGlobal = options.attachWindowGlobal ?? true;
  const saveRepo: SaveRepositoryPort = options.saveRepository ?? createIndexedDbSaveRepository();
  const ownsSaveRepo = options.saveRepository === undefined;

  const bundle = loadValidatedData().bundle;
  const tuning = bundle.combatTuning;
  const region = bundle.region;
  const heroEntityId = tuning.hero.id;

  canvas.tabIndex = 0;

  // Prepare Enemy Visual Registry & EncounterDirector before GameSession so session shares the exact instance
  let disposed = false;
  let ready = false;
  let sceneRef: Scene | null = null;
  let physicsRef: ReturnType<typeof createHavokPhysicsAdapter> | null = null;

  const soldierEvaluator: PoseEvaluator = createEnemyHumanoidPoseEvaluator(SOLDIER_RIG_DEF);
  const eliteEvaluator: PoseEvaluator = createEnemyHumanoidPoseEvaluator(ELITE_RIG_DEF);
  const houndEvaluator: HoundPoseEvaluator = createHoundPoseEvaluator();
  const bossEvaluator: PoseEvaluator = createBossPoseEvaluator();
  const spawnedVisuals = new Map<string, SpawnedEnemyVisual>();

  const cryptArenaDef = region.chunks.find((c) => c.id === 'dungeon-crypt')?.bossArena;
  const bossArenaCenter: Vec3 = cryptArenaDef?.center ?? { x: 16, y: -6, z: 58 };
  const bossArenaRadiusM = cryptArenaDef?.radiusM ?? 11;
  const bossDef = bundle.enemies.enemies.find((e) => e.id === BOSS_ENTITY_ID);
  if (!bossDef) {
    throw new Error(`Missing "${BOSS_ENTITY_ID}" definition in enemies.json.`);
  }

  let bossAsset: GeneratedBossAsset | null = null;
  let bossColliderActive = false;
  let bossPrevState: BossAiState = 'dormant';
  let bossPrevPhase: 1 | 2 | 3 = 1;
  let bossPrevClipId = 'boss-idle';
  let bossLoopTimeSec = 0;
  let bossDeathTimeSec = 0;
  let bossRewardHandled = false;
  let bossCursePulseFiredForAttack = false;
  let bossCurrentLod: 0 | 1 | 2 = 0;
  let currentTierForLod: QualityTierId = 'high';
  let currentHeroPosForLod: Vec3 = { x: 0, y: 0, z: 0 };

  const getEvaluatorForEnemy = (enemyId: RegularEnemyProfileId): PoseEvaluator =>
    enemyId === 'fallen-knight' ? eliteEvaluator : soldierEvaluator;

  const spawnEnemyVisualAndCollider = (agent: ActiveEncounterAgent): void => {
    if (!sceneRef || !physicsRef || spawnedVisuals.has(agent.spawnId)) {
      return;
    }
    const groundY = sampleChunkGroundY(agent.chunkId, agent.position.x, agent.position.z);
    const spawnPos: Vec3 = {
      x: agent.position.x,
      y: Number.isFinite(agent.position.y) ? agent.position.y : groundY,
      z: agent.position.z,
    };

    physicsRef.createCharacter(
      agent.spawnId,
      spawnPos,
      agent.enemyDef.radiusM,
      agent.enemyDef.heightM,
      'enemy',
      CollisionMask.ENVIRONMENT | CollisionMask.PLAYER,
    );

    const initialLod = computeCharacterLodLevel(
      currentTierForLod,
      distXZ(currentHeroPosForLod, spawnPos),
    );

    if (agent.enemyId === 'ash-hound') {
      const houndAsset = createAshHoundMesh(sceneRef, {
        seed: 2002 + agent.spawnId.length,
        textureSize: 128,
        namePrefix: `m5-${agent.spawnId}`,
      });
      houndAsset.setLod(initialLod);
      const houndRig = createBabylonHoundRig(sceneRef, `m5-${agent.spawnId}-rig`);
      for (const lodMesh of houndAsset.lods) {
        lodMesh.skeleton = houndRig.skeleton;
      }
      houndRig.attachSocketsToMesh(houndAsset.lods[0]);
      houndAsset.root.position.set(spawnPos.x, spawnPos.y, spawnPos.z);
      houndAsset.root.rotation.y = agent.lastSnapshot.facingYawRad;
      houndEvaluator.setEntityWorldTransform(
        agent.spawnId,
        spawnPos,
        agent.lastSnapshot.facingYawRad,
      );
      houndEvaluator.stepEntityPose({
        entityId: agent.spawnId,
        clipId: 'hound-idle',
        normalizedTime: 0,
        blendWeight: 1,
        frozenByHitStop: false,
      });
      houndRig.applyPose(houndEvaluator.getEvaluatedPose(agent.spawnId));

      spawnedVisuals.set(agent.spawnId, {
        spawnId: agent.spawnId,
        chunkId: agent.chunkId,
        enemyId: agent.enemyId,
        prevState: agent.lastSnapshot.state,
        prevClipId: 'hound-idle',
        loopTimeSec: 0,
        deathTimeSec: 0,
        currentLod: initialLod,
        houndAsset,
        houndRig,
      });
    } else {
      const humanoidAsset =
        agent.enemyId === 'fallen-knight'
          ? createFallenKnightAsset(sceneRef, {
              seed: 2003 + agent.spawnId.length,
              textureSize: 128,
              namePrefix: `m5-${agent.spawnId}`,
            })
          : createHollowSoldierAsset(sceneRef, {
              seed: 2001 + agent.spawnId.length,
              textureSize: 128,
              namePrefix: `m5-${agent.spawnId}`,
            });
      humanoidAsset.setLod(initialLod);
      const evalRef = getEvaluatorForEnemy(agent.enemyId);
      humanoidAsset.root.position.set(spawnPos.x, spawnPos.y, spawnPos.z);
      humanoidAsset.root.rotation.y = agent.lastSnapshot.facingYawRad;
      evalRef.setEntityWorldTransform(agent.spawnId, spawnPos, agent.lastSnapshot.facingYawRad);
      evalRef.stepEntityPose({
        entityId: agent.spawnId,
        clipId: 'enemy-patrol',
        normalizedTime: 0,
        blendWeight: 1,
        frozenByHitStop: false,
      });
      humanoidAsset.rig.applyPose(evalRef.getEvaluatedPose(agent.spawnId));

      spawnedVisuals.set(agent.spawnId, {
        spawnId: agent.spawnId,
        chunkId: agent.chunkId,
        enemyId: agent.enemyId,
        prevState: agent.lastSnapshot.state,
        prevClipId: 'enemy-patrol',
        loopTimeSec: 0,
        deathTimeSec: 0,
        currentLod: initialLod,
        humanoidAsset,
      });
    }
  };

  const removeEnemyVisualAndCollider = (spawnId: string): void => {
    const visual = spawnedVisuals.get(spawnId);
    if (visual) {
      visual.humanoidAsset?.dispose();
      visual.houndAsset?.dispose();
      visual.houndRig?.dispose();
      spawnedVisuals.delete(spawnId);
    }
    physicsRef?.removeCharacter(spawnId);
  };

  const encounters = createEncounterDirector({
    region,
    enemies: bundle.enemies,
    attacks: bundle.attacks,
    tuning,
    seed,
    onChunkSpawnAdded: spawnEnemyVisualAndCollider,
    onChunkSpawnRemoved: removeEnemyVisualAndCollider,
  });

  let frozenFrameNeedsRender = true;
  let lastSeenScreen: GameScreenId = 'boot';
  let audioRef: WebAudioEngine | null = null;
  let suppressQuestUpdateSfx = false;
  const lastQuestProgressById = new Map<string, { steps: number; completed: boolean }>();
  const seedQuestProgressTracker = (snap: GameUiSnapshot): void => {
    lastQuestProgressById.clear();
    for (const q of snap.quests.quests) {
      lastQuestProgressById.set(q.id, {
        steps: q.completedStepCount,
        completed: q.completed,
      });
    }
  };

  const session = createGameSession({
    initialScreen: 'boot',
    saveRepo,
    encounters,
    onSnapshotChanged: (nextSnap, immediate) => {
      if (nextSnap.screen !== lastSeenScreen) {
        lastSeenScreen = nextSnap.screen;
        frozenFrameNeedsRender = true;
      }
      if (nextSnap.screen !== 'boot' && nextSnap.screen !== 'main-menu') {
        if (!suppressQuestUpdateSfx && audioRef) {
          let questAdvancedOrCompleted = false;
          for (const q of nextSnap.quests.quests) {
            const prev = lastQuestProgressById.get(q.id);
            if (prev && (q.completedStepCount > prev.steps || (q.completed && !prev.completed))) {
              questAdvancedOrCompleted = true;
              break;
            }
          }
          if (questAdvancedOrCompleted) {
            audioRef.playSfx('quest-update', 0.7);
          }
        }
        seedQuestProgressTracker(nextSnap);
      }
      options.onSnapshot?.(nextSnap, immediate);
    },
  });

  const ctrls = session.getControllers();
  const {
    inventory,
    progression,
    shrines,
    shortcuts,
    quests,
    deathCheckpoint,
    onboarding,
    regionGraph,
    eventQueue,
  } = ctrls;

  const createFreshBossStateMachine = (): BossStateMachine =>
    createBossStateMachine({
      enemies: bundle.enemies,
      attacks: bundle.attacks,
      region,
      tuning,
      eventQueue,
      seed: (seed ^ 0x602) >>> 0,
      arenaCenter: bossArenaCenter,
      arenaRadiusM: bossArenaRadiusM,
      dormantUntilArenaEntry: true,
    });

  let boss: BossStateMachine = createFreshBossStateMachine();

  session.setBootProgress(10, 'Initializing Havok physics & WebGL2 renderer...');

  let runtime: BabylonEngineRuntime;
  try {
    runtime = await createBabylonEngineRuntime(canvas, {
      tier: 'high',
      gravityY: -9.81,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    session.setBootProgress(10, 'Engine initialization failed', {
      title: 'WebGL2 / Havok Initialization Failed',
      message: 'Could not initialize WebGL2 rendering or Havok Physics V2.',
      technicalDetail: msg,
    });
    throw err;
  }

  const { engine, scene } = runtime;
  sceneRef = scene;
  const physics = createHavokPhysicsAdapter(scene);
  physicsRef = physics;

  session.setBootProgress(35, 'Building atmospheric lighting & hero rig...');

  // 1. Dark-fantasy 3-band backdrop, linear fog, ACES, single shadowed key + sky fill + 2 warm local lights
  scene.clearColor = new Color4(11 / 255, 14 / 255, 18 / 255, 1);
  scene.ambientColor = new Color3(0.065, 0.08, 0.098);
  scene.fogMode = Scene.FOGMODE_LINEAR;
  scene.fogColor = new Color3(24 / 255, 31 / 255, 38 / 255);
  scene.fogStart = FOG_NEAR_START_M;
  scene.fogEnd = FOG_FAR_END_M;

  const hasRenderingCanvas = Boolean(scene.getEngine().getRenderingCanvas());
  let ownedEnvCube: RawCubeTexture | null = null;
  if (!scene.environmentTexture && hasRenderingCanvas) {
    ownedEnvCube = createProceduralEnvCubemap(scene, 32);
    scene.environmentTexture = ownedEnvCube;
    scene.environmentIntensity = 0.72;
  }

  const imgCfg = scene.imageProcessingConfiguration;
  imgCfg.toneMappingEnabled = true;
  imgCfg.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
  imgCfg.exposure = 1.08;
  imgCfg.contrast = 1.14;
  imgCfg.vignetteEnabled = true;
  imgCfg.vignetteWeight = Math.min(MAX_VIGNETTE_WEIGHT, 0.14);
  imgCfg.vignetteColor = Color4.FromHexString(`${ASHEN_PALETTE.ink950}FF`);

  const colorCurves = new ColorCurves();
  colorCurves.globalSaturation = -12;
  imgCfg.colorCurvesEnabled = true;
  imgCfg.colorCurves = colorCurves;

  const directionalKey = new DirectionalLight(
    'ac-m5-moon-key',
    new Vector3(-0.46, -0.74, 0.48).normalize(),
    scene,
  );
  directionalKey.position = new Vector3(14, 22, -6);
  directionalKey.diffuse = new Color3(0.73, 0.8, 0.89);
  directionalKey.specular = new Color3(0.86, 0.89, 0.93);
  directionalKey.intensity = 1.9;
  directionalKey.shadowMinZ = 1;
  directionalKey.shadowMaxZ = 65;

  const skyFill = new HemisphericLight('ac-m5-sky-fill', new Vector3(0, 1, 0), scene);
  skyFill.diffuse = new Color3(0.36, 0.44, 0.54);
  skyFill.groundColor = new Color3(0.05, 0.06, 0.07);
  skyFill.intensity = 0.52;

  const warmLight0 = new PointLight('ac-m5-warm-light-0', new Vector3(0, 2.2, 0), scene);
  warmLight0.diffuse = new Color3(1.0, 0.67, 0.36);
  warmLight0.specular = Color3.FromHexString(ASHEN_PALETTE.ember500);
  warmLight0.intensity = 8.5;
  warmLight0.range = 15.0;

  const warmLight1 = new PointLight('ac-m5-warm-light-1', new Vector3(5.0, 1.8, -2.0), scene);
  warmLight1.diffuse = new Color3(1.0, 0.65, 0.34);
  warmLight1.specular = Color3.FromHexString(ASHEN_PALETTE.ember500);
  warmLight1.intensity = 7.0;
  warmLight1.range = 14.0;

  const initialCheckpoint = shrines.getActiveCheckpoint();
  const initialPos = resolveShrineSpawnPosition(initialCheckpoint);
  const initialYawRad = initialCheckpoint.spawnFacingRad;
  currentTierForLod = runtime.tier.id;
  currentHeroPosForLod = { ...initialPos };

  const heroAssembly = createHeroTurntable(scene, {
    entityId: heroEntityId,
    setupLighting: false,
    createPlinth: false,
    initialPoseClip: 'idle',
    initialPoseTime: 0,
  });
  let currentHeroLod: 0 | 1 | 2 = runtime.tier.id === 'low' ? 1 : 0;
  heroAssembly.setLod(currentHeroLod);
  heroAssembly.hero.root.position.set(initialPos.x, initialPos.y, initialPos.z);
  heroAssembly.hero.root.rotation.y = initialYawRad;

  const heroShadowCasters: AbstractMesh[] = [
    heroAssembly.hero.lods[currentHeroLod],
    heroAssembly.sword.lods[currentHeroLod],
    heroAssembly.shield.lods[currentHeroLod],
  ];

  let directionalShadowGenerator = new ShadowGenerator(runtime.tier.shadowMapSize, directionalKey);
  const configureShadowGenerator = (gen: ShadowGenerator): void => {
    gen.usePercentageCloserFiltering = true;
    gen.filteringQuality = ShadowGenerator.QUALITY_LOW;
    gen.bias = 0.0007;
    gen.normalBias = 0.02;
    for (const m of heroShadowCasters) {
      gen.addShadowCaster(m, true);
    }
  };
  const syncHeroShadowCasters = (gen: ShadowGenerator, lod: 0 | 1 | 2): void => {
    for (const m of heroShadowCasters) {
      gen.removeShadowCaster(m, true);
    }
    heroShadowCasters.length = 0;
    heroShadowCasters.push(
      heroAssembly.hero.lods[lod],
      heroAssembly.sword.lods[lod],
      heroAssembly.shield.lods[lod],
    );
    for (const m of heroShadowCasters) {
      gen.addShadowCaster(m, true);
    }
  };
  configureShadowGenerator(directionalShadowGenerator);

  const locomotion = createPlayerLocomotion({
    physics,
    entityId: heroEntityId,
    initialPosition: initialPos,
    initialYawRad,
    tuning,
  });

  const lockOn = createLockOnController(physics, { tuning });
  const camera = createThirdPersonCamera(scene, physics, {
    name: 'm5-third-person-camera',
    tuning,
    initialHeroPos: initialPos,
    initialYawRad,
    initialPitchDeg: 14,
    reducedMotion: false,
  });

  let pipeline: DefaultRenderingPipeline | null = null;
  const syncPipeline = (): void => {
    if (!pipeline) return;
    pipeline.imageProcessingEnabled = true;
    pipeline.fxaaEnabled = true;
    pipeline.chromaticAberrationEnabled = false;
    pipeline.grainEnabled = false;
    pipeline.depthOfFieldEnabled = false;
    pipeline.bloomEnabled = runtime.tier.bloomEnabled;
    pipeline.bloomThreshold = 0.86;
    pipeline.bloomWeight = 0.22;
    pipeline.bloomKernel = 24;
  };
  if (hasRenderingCanvas && scene.postProcessRenderPipelineManager) {
    pipeline = new DefaultRenderingPipeline('ac-m5-pipeline', true, scene, [camera.camera]);
    syncPipeline();
  }

  // 2. Combat, VFX & Audio
  const sm = createCombatStateMachine({
    entityId: heroEntityId,
    attacks: bundle.attacks,
    skills: bundle.skills,
    items: bundle.items,
    tuning,
    initialStats: progression.toCombatStatsProfile(inventory.getEquipmentModifiers()),
    initialYawRad,
  });

  let playerHp = sm.getSnapshot().maxHp;
  let hpTrailPct = 100;
  let pendingQualityTier: QualityTierId | null = null;
  let reducedMotion = false;
  let lastTriggeredShakeM = 0;

  const playerPoise = createPoiseTracker(PLAYER_POISE_THRESHOLD, 500, 2000, 3000, tuning);
  const emberShield = createEmberShieldTracker(tuning, bundle.skills);
  const flaskHeal = createFlaskHealController(tuning.combat.heal.flaskMaxCharges, tuning);
  const ackTracker = createActionAckTracker();
  const combatAnimator = createCombatAnimator({
    entityId: heroEntityId,
    rig: heroAssembly.rig,
    tuning,
  });
  const combatVfx = createCombatVfx(scene, {
    tier: runtime.tier.id,
    reducedMotion: false,
    namePrefix: 'm5-combat-vfx',
  });
  const bossVfx = createBossVfx(scene, {
    arenaCenter: bossArenaCenter,
    arenaRadiusM: bossArenaRadiusM,
    physics,
    reducedMotion: false,
    namePrefix: 'm5-boss',
  });
  physics.registerChunkColliders(
    BOSS_ARENA_SEAL_CHUNK_ID,
    buildBossArenaSealColliders({
      center: bossArenaCenter,
      radiusM: bossArenaRadiusM,
    }),
  );
  bossVfx.setSealActive(false);
  const audio = createWebAudioEngine();
  audioRef = audio;
  const unlockAudioGesture = (): void => {
    if (!audio.isUnlocked()) {
      void audio.unlock().then(() => {
        if (!disposed) {
          const activeId = streaming.getSnapshot().activeChunkId;
          if (audio.getCurrentAmbienceZone() === activeId) {
            audio.setAmbience(null);
          }
          audio.setAmbience(activeId);
        }
      });
    }
  };

  // Pickup & Dropped Cinders 3D world beacons
  const pickupBeaconMat = new PBRMaterial('ac-m5-pickup-beacon-mat', scene);
  pickupBeaconMat.albedoColor = Color3.FromHexString(ASHEN_PALETTE.ember300);
  pickupBeaconMat.emissiveColor = Color3.FromHexString(ASHEN_PALETTE.ember500);
  pickupBeaconMat.emissiveIntensity = 2.0;
  pickupBeaconMat.metallic = 0.2;
  pickupBeaconMat.roughness = 0.35;

  const cindersDropMat = new PBRMaterial('ac-m5-cinders-drop-mat', scene);
  cindersDropMat.albedoColor = Color3.FromHexString(ASHEN_PALETTE.ember300);
  cindersDropMat.emissiveColor = Color3.FromHexString(ASHEN_PALETTE.ember300);
  cindersDropMat.emissiveIntensity = 2.4;
  cindersDropMat.metallic = 0.1;
  cindersDropMat.roughness = 0.3;

  const pickupBeaconRoot = new TransformNode('ac-m5-pickup-beacons', scene);
  const pickupBeaconMeshes = new Map<string, Mesh>();
  for (const pickup of region.pickups) {
    const orb = CreateSphere(`ac-m5-pickup-${pickup.id}`, { diameter: 0.34, segments: 10 }, scene);
    orb.parent = pickupBeaconRoot;
    orb.position.set(pickup.position.x, pickup.position.y + 0.55, pickup.position.z);
    orb.material = pickupBeaconMat;
    orb.isPickable = false;
    pickupBeaconMeshes.set(pickup.id, orb);
  }

  const droppedCindersBeacon = CreateCylinder(
    'ac-m5-dropped-cinders-beacon',
    { diameterTop: 0.12, diameterBottom: 0.42, height: 1.15, tessellation: 12 },
    scene,
  );
  droppedCindersBeacon.material = cindersDropMat;
  droppedCindersBeacon.isPickable = false;
  droppedCindersBeacon.isVisible = false;

  const shrineVisuals = new Map<string, ShrineVisualHandle>();
  const gateVisuals = new Map<string, ShortcutGateVisualHandle>();

  const syncPickupAndCindersVisuals = (residentChunks: readonly string[]): void => {
    const residentSet = new Set(residentChunks);
    for (const pickup of region.pickups) {
      const orb = pickupBeaconMeshes.get(pickup.id);
      if (orb) {
        orb.isVisible = residentSet.has(pickup.chunkId) && !quests.isPickupCollected(pickup.id);
      }
    }
    const dropped = deathCheckpoint.getDroppedCinders();
    if (dropped && residentSet.has(dropped.zoneId)) {
      droppedCindersBeacon.position.set(
        dropped.position.x,
        dropped.position.y + 0.58,
        dropped.position.z,
      );
      droppedCindersBeacon.isVisible = true;
    } else {
      droppedCindersBeacon.isVisible = false;
    }
  };

  const syncWarmLocalLights = (heroPostPos: Vec3, activeChunkId: string): void => {
    if (activeChunkId === 'dungeon-crypt') {
      warmLight0.position.set(16.0, -3.5, 58.0);
      warmLight0.intensity = 3.5;
      warmLight0.range = 18.0;

      const cryptShrine = region.shrines.find((s) => s.id === 'shrine-crypt');
      if (cryptShrine) {
        warmLight1.position.set(
          cryptShrine.position.x,
          cryptShrine.position.y + 1.8,
          cryptShrine.position.z,
        );
        warmLight1.intensity = shrines.isUnlocked(cryptShrine.id) ? 9.0 : 5.5;
        warmLight1.range = 16.0;
      }
      return;
    }

    const lightAnchors: Array<{
      readonly pos: Vec3;
      readonly intensity: number;
      readonly dist: number;
    }> = [
      {
        pos: { x: 5.0, y: 1.8, z: -2.0 },
        intensity: 7.0,
        dist: distXZ(heroPostPos, { x: 5.0, y: 1.8, z: -2.0 }),
      },
      {
        pos: { x: 16.0, y: -3.5, z: 58.0 },
        intensity: 3.5,
        dist: distXZ(heroPostPos, { x: 16.0, y: -3.5, z: 58.0 }),
      },
    ];
    for (const s of region.shrines) {
      lightAnchors.push({
        pos: { x: s.position.x, y: s.position.y + 1.8, z: s.position.z },
        intensity: shrines.isUnlocked(s.id) ? 9.0 : 4.5,
        dist: distXZ(heroPostPos, s.position),
      });
    }
    lightAnchors.sort((a, b) => a.dist - b.dist);
    const a0 = lightAnchors[0];
    const a1 = lightAnchors[1];
    if (a0) {
      warmLight0.position.set(a0.pos.x, a0.pos.y, a0.pos.z);
      warmLight0.intensity = a0.intensity;
      warmLight0.range = 15.0;
    }
    if (a1) {
      warmLight1.position.set(a1.pos.x, a1.pos.y, a1.pos.z);
      warmLight1.intensity = a1.intensity;
      warmLight1.range = 14.0;
    }
  };

  const atmosphereState = {
    clearR: DEFAULT_ZONE_ATMOSPHERE.clearColor[0],
    clearG: DEFAULT_ZONE_ATMOSPHERE.clearColor[1],
    clearB: DEFAULT_ZONE_ATMOSPHERE.clearColor[2],
    ambientR: DEFAULT_ZONE_ATMOSPHERE.ambientColor[0],
    ambientG: DEFAULT_ZONE_ATMOSPHERE.ambientColor[1],
    ambientB: DEFAULT_ZONE_ATMOSPHERE.ambientColor[2],
    fogR: DEFAULT_ZONE_ATMOSPHERE.fogColor[0],
    fogG: DEFAULT_ZONE_ATMOSPHERE.fogColor[1],
    fogB: DEFAULT_ZONE_ATMOSPHERE.fogColor[2],
    fogStart: DEFAULT_ZONE_ATMOSPHERE.fogStart,
    fogEnd: DEFAULT_ZONE_ATMOSPHERE.fogEnd,
    skyR: DEFAULT_ZONE_ATMOSPHERE.skyDiffuse[0],
    skyG: DEFAULT_ZONE_ATMOSPHERE.skyDiffuse[1],
    skyB: DEFAULT_ZONE_ATMOSPHERE.skyDiffuse[2],
    skyIntensity: DEFAULT_ZONE_ATMOSPHERE.skyIntensity,
  };

  const syncZoneAtmosphere = (activeChunkId: string, dtSec: number | null): void => {
    const target = ZONE_ATMOSPHERE_PROFILES[activeChunkId] ?? DEFAULT_ZONE_ATMOSPHERE;
    const alpha = dtSec === null ? 1 : 1 - Math.exp(-Math.max(0, dtSec) * 2.5);
    const lerpScalar = (curr: number, dst: number): number => curr + (dst - curr) * alpha;

    atmosphereState.clearR = lerpScalar(atmosphereState.clearR, target.clearColor[0]);
    atmosphereState.clearG = lerpScalar(atmosphereState.clearG, target.clearColor[1]);
    atmosphereState.clearB = lerpScalar(atmosphereState.clearB, target.clearColor[2]);
    atmosphereState.ambientR = lerpScalar(atmosphereState.ambientR, target.ambientColor[0]);
    atmosphereState.ambientG = lerpScalar(atmosphereState.ambientG, target.ambientColor[1]);
    atmosphereState.ambientB = lerpScalar(atmosphereState.ambientB, target.ambientColor[2]);
    atmosphereState.fogR = lerpScalar(atmosphereState.fogR, target.fogColor[0]);
    atmosphereState.fogG = lerpScalar(atmosphereState.fogG, target.fogColor[1]);
    atmosphereState.fogB = lerpScalar(atmosphereState.fogB, target.fogColor[2]);
    atmosphereState.fogStart = lerpScalar(atmosphereState.fogStart, target.fogStart);
    atmosphereState.fogEnd = lerpScalar(atmosphereState.fogEnd, target.fogEnd);
    atmosphereState.skyR = lerpScalar(atmosphereState.skyR, target.skyDiffuse[0]);
    atmosphereState.skyG = lerpScalar(atmosphereState.skyG, target.skyDiffuse[1]);
    atmosphereState.skyB = lerpScalar(atmosphereState.skyB, target.skyDiffuse[2]);
    atmosphereState.skyIntensity = lerpScalar(atmosphereState.skyIntensity, target.skyIntensity);

    scene.clearColor.r = atmosphereState.clearR;
    scene.clearColor.g = atmosphereState.clearG;
    scene.clearColor.b = atmosphereState.clearB;
    scene.clearColor.a = 1;
    scene.ambientColor.r = atmosphereState.ambientR;
    scene.ambientColor.g = atmosphereState.ambientG;
    scene.ambientColor.b = atmosphereState.ambientB;
    scene.fogColor.r = atmosphereState.fogR;
    scene.fogColor.g = atmosphereState.fogG;
    scene.fogColor.b = atmosphereState.fogB;
    scene.fogStart = atmosphereState.fogStart;
    scene.fogEnd = atmosphereState.fogEnd;
    skyFill.diffuse.r = atmosphereState.skyR;
    skyFill.diffuse.g = atmosphereState.skyG;
    skyFill.diffuse.b = atmosphereState.skyB;
    skyFill.intensity = atmosphereState.skyIntensity;
  };

  const syncDirectChunkShrinesAndGates = (chunkId: string): void => {
    for (const shrineDef of region.shrines) {
      if (shrineDef.chunkId !== chunkId) continue;
      const lit = shrines.isUnlocked(shrineDef.id);
      const handle = shrineVisuals.get(shrineDef.id);
      if (handle) {
        handle.setLit(lit);
      } else {
        const flameMesh = scene.getMeshByName(`${shrineDef.id}-flame-lod0`);
        if (flameMesh) {
          flameMesh.isVisible = lit;
        }
        const coalMesh = scene.getMeshByName(`${shrineDef.id}-coal-lod0`);
        if (coalMesh && coalMesh.material) {
          const mat = coalMesh.material as PBRMaterial;
          if (typeof mat.emissiveIntensity === 'number') {
            mat.emissiveIntensity = lit ? 2.2 : 0.14;
          }
        }
      }
    }

    for (const shortcutDef of region.shortcuts) {
      if (shortcutDef.chunkId !== chunkId) continue;
      const open = shortcuts.isShortcutOpen(shortcutDef.id);
      try {
        physics.setGateColliderState(shortcutDef.id, !open);
      } catch {
        // Gate collider not yet registered
      }
      const handle = gateVisuals.get(shortcutDef.id);
      if (handle) {
        handle.setGateOpen(open);
      } else {
        const portcullis = scene.getMeshByName(`${shortcutDef.id}-portcullis-lod0`);
        if (portcullis) {
          portcullis.position.y = open ? 3.1 : 0;
        }
        const counterweight = scene.getMeshByName(`${shortcutDef.id}-counterweight-lod0`);
        if (counterweight) {
          counterweight.position.y = open ? -1.4 : 0;
        }
      }
    }
  };

  const syncAllLoadedChunkVisuals = (): void => {
    const loaded = chunkManager.getLoadedChunkIds();
    for (const chunkId of loaded) {
      syncDirectChunkShrinesAndGates(chunkId);
    }
    syncPickupAndCindersVisuals(loaded);
  };

  session.setBootProgress(60, 'Registering Ashen March world chunks...');

  let tickCount = 0;
  let pendingTeleportResetPos: Vec3 | null = null;
  let pendingTeleportYawRad: number | undefined;

  const chunkManager = createChunkManager({
    scene,
    physics,
    region,
    createBaselineVisuals: false,
    onStatusChange: (chunkId, status) => {
      if (disposed) return;
      if (status === 'ready') {
        for (const l of scene.lights) {
          if (
            l !== directionalKey &&
            l !== skyFill &&
            l !== warmLight0 &&
            l !== warmLight1 &&
            l.isEnabled()
          ) {
            l.setEnabled(false);
          }
        }
        syncDirectChunkShrinesAndGates(chunkId);
        const loadedIds = chunkManager.getLoadedChunkIds();
        encounters.syncResidentChunks(loadedIds);
        syncBossResidentState(loadedIds);
        syncPickupAndCindersVisuals(loadedIds);
        if (pendingTeleportResetPos) {
          const targetId = regionGraph.resolveChunkAtPosition(pendingTeleportResetPos, null);
          if (targetId === chunkId) {
            locomotion.teleport(pendingTeleportResetPos, pendingTeleportYawRad);
            pendingTeleportResetPos = null;
            pendingTeleportYawRad = undefined;
          }
        }
      } else if (status === 'unloaded') {
        for (const shrineDef of region.shrines) {
          if (shrineDef.chunkId === chunkId) {
            shrineVisuals.delete(shrineDef.id);
          }
        }
        for (const shortcutDef of region.shortcuts) {
          if (shortcutDef.chunkId === chunkId) {
            gateVisuals.delete(shortcutDef.id);
          }
        }
        const loadedIds = chunkManager.getLoadedChunkIds();
        encounters.syncResidentChunks(loadedIds);
        syncBossResidentState(loadedIds);
        syncPickupAndCindersVisuals(loadedIds);
      }
    },
  });

  const subzoneBuilderOptions = {
    seed,
    textureSize: 128 as const,
    baselineCollidersFactory: buildChunkBaselineColliders,
    onShrineBuilt: (handle: ShrineVisualHandle) => {
      shrineVisuals.set(handle.id, handle);
    },
    onShortcutGateBuilt: (handle: ShortcutGateVisualHandle) => {
      gateVisuals.set(handle.id, handle);
    },
    isShrineInitiallyLit: (id: string) => shrines.isUnlocked(id),
    isShortcutInitiallyOpen: (id: string) => shortcuts.isShortcutOpen(id),
  };

  chunkManager.setChunkBuilder('hub-last-hearth', createHubChunkBuilder());
  chunkManager.setChunkBuilder('subzone-village', createVillageChunkBuilder(subzoneBuilderOptions));
  chunkManager.setChunkBuilder('subzone-woods', createWoodsChunkBuilder(subzoneBuilderOptions));
  chunkManager.setChunkBuilder('subzone-chapel', createChapelChunkBuilder(subzoneBuilderOptions));
  chunkManager.setChunkBuilder('dungeon-crypt', createCryptChunkBuilder());

  const streaming = createRegionStreamingCoordinator({
    graph: regionGraph,
    chunkPort: chunkManager,
    eventQueue,
    initialChunkId: initialCheckpoint.chunkId,
  });

  const clock = createSimulationClock();
  const inputManager = createBrowserInputManager(canvas, {
    onPointerLockChange: (locked) => {
      if (!locked) {
        inputManager.clearAll();
      }
    },
  });

  let droppedMs = 0;
  let lastFrameIntervalMs = 0;
  let lastFrameTimestamp = performance.now();
  let uniqueSwingViolations = 0;
  let lastOutcome: string | null = null;
  let prevPlayerSnapshot: CombatActorSnapshot = sm.getSnapshot();
  let prevHeroPos: Vec3 = { ...initialPos };
  let awaitingRenderAckMs: number | null = null;
  let pendingDeathTriggered = false;
  let consecutiveUnmitigatedHits = 0;
  const trackedSwingHits = new Map<string, Set<string>>();

  const syncCombatStatsFromProgression = (clampHpToMax = true): void => {
    const equipMods = inventory.getEquipmentModifiers();
    const profile = progression.toCombatStatsProfile(equipMods);
    sm.updateStats(profile);
    const derived = progression.getDerivedStats(equipMods);
    if (clampHpToMax) {
      playerHp = Math.min(playerHp, derived.maxHp);
    }
    const pct = derived.maxHp > 0 ? (playerHp / derived.maxHp) * 100 : 0;
    hpTrailPct = Math.max(hpTrailPct, pct);
  };

  const syncAllCharacterLods = (): void => {
    for (const agent of encounters.getActiveAgents()) {
      const visual = spawnedVisuals.get(agent.spawnId);
      if (!visual) continue;
      const pos = physics.getCharacterPosition(agent.spawnId) ?? agent.position;
      const nextLod = computeCharacterLodLevel(
        currentTierForLod,
        distXZ(currentHeroPosForLod, pos),
      );
      if (nextLod !== visual.currentLod) {
        visual.houndAsset?.setLod(nextLod);
        visual.humanoidAsset?.setLod(nextLod);
        visual.currentLod = nextLod;
      }
    }
    if (bossAsset) {
      const bSnap = boss.getSnapshot();
      const bPos =
        bossColliderActive && !bSnap.defeated
          ? (physics.getCharacterPosition(BOSS_ENTITY_ID) ?? bSnap.position)
          : bSnap.position;
      const nextBossLod = computeCharacterLodLevel(
        currentTierForLod,
        distXZ(currentHeroPosForLod, bPos),
      );
      if (nextBossLod !== bossCurrentLod) {
        bossAsset.setLod(nextBossLod);
        bossCurrentLod = nextBossLod;
      }
    }
  };

  const applyShadowQualityTier = (tierId: QualityTierId): void => {
    runtime.setQualityTier(tierId);
    currentTierForLod = tierId;
    combatVfx.setQualityTier(tierId);
    const nextHeroLod: 0 | 1 | 2 = tierId === 'low' ? 1 : 0;
    if (nextHeroLod !== currentHeroLod) {
      currentHeroLod = nextHeroLod;
      heroAssembly.setLod(nextHeroLod);
      syncHeroShadowCasters(directionalShadowGenerator, nextHeroLod);
    }
    syncAllCharacterLods();
    if (directionalShadowGenerator.getShadowMap()?.getSize().width !== runtime.tier.shadowMapSize) {
      directionalShadowGenerator.dispose();
      directionalShadowGenerator = new ShadowGenerator(runtime.tier.shadowMapSize, directionalKey);
      configureShadowGenerator(directionalShadowGenerator);
    }
    syncPipeline();
  };

  const applySettingsToEngine = (settings: UserSettings, inActiveCombat: boolean): void => {
    reducedMotion = settings.reducedMotion;
    camera.setReducedMotion(reducedMotion);
    combatVfx.setReducedMotion(reducedMotion);
    bossVfx.setReducedMotion(reducedMotion);
    if (reducedMotion) {
      lastTriggeredShakeM = 0;
    }

    audio.applySettings({
      master: settings.audio.master,
      ambience: settings.audio.ambience,
      sfx: settings.audio.sfx,
      muted: settings.audio.muted,
    });

    inputManager.tracker.setMouseSensitivity(
      DEFAULT_MOUSE_SENSITIVITY * Math.max(0.25, settings.cameraSensitivity),
    );
    inputManager.tracker.setBindings({
      ...DEFAULT_KEY_BINDINGS,
      ...settings.keyBindings,
    });

    if (runtime.tier.id !== settings.qualityTier) {
      if (inActiveCombat) {
        pendingQualityTier = settings.qualityTier;
      } else {
        pendingQualityTier = null;
        applyShadowQualityTier(settings.qualityTier);
      }
    } else {
      pendingQualityTier = null;
    }
    frozenFrameNeedsRender = true;
  };

  const waitForStreamingIdle = async (timeoutMs = 5000): Promise<void> => {
    const startMs = performance.now();
    while (!disposed) {
      const streamSnap = streaming.getSnapshot();
      if (streamSnap.inFlightChunkIds.length === 0) {
        break;
      }
      if (performance.now() - startMs >= timeoutMs) {
        break;
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 10));
    }
    if (!disposed) {
      const loadedIds = chunkManager.getLoadedChunkIds();
      encounters.syncResidentChunks(loadedIds);
      syncBossResidentState(loadedIds);
      syncAllLoadedChunkVisuals();
      if (pendingTeleportResetPos) {
        const targetId = regionGraph.resolveChunkAtPosition(pendingTeleportResetPos, null);
        if (chunkManager.getStatus(targetId) === 'ready') {
          const locoState = locomotion.teleport(pendingTeleportResetPos, pendingTeleportYawRad);
          heroAssembly.hero.root.position.set(
            locoState.position.x,
            locoState.position.y,
            locoState.position.z,
          );
          heroAssembly.hero.root.rotation.y = locoState.yawRad;
          camera.update(
            {
              heroPosition: locoState.position,
              lookDeltaYawRad: 0,
              lookDeltaPitchRad: 0,
              lockOnTargetPos: null,
            },
            FIXED_DT_SEC,
          );
        }
        pendingTeleportResetPos = null;
        pendingTeleportYawRad = undefined;
      }
      const settledPos = locomotion.getState().position;
      const settledChunkId = streaming.getSnapshot().activeChunkId;
      currentHeroPosForLod = settledPos;
      syncWarmLocalLights(settledPos, settledChunkId);
      syncZoneAtmosphere(settledChunkId, null);
      syncAllCharacterLods();
      frozenFrameNeedsRender = true;
      const currScreen = session.getSnapshot().screen;
      if (
        currScreen !== 'boot' &&
        currScreen !== 'main-menu' &&
        session.getSnapshot().simulationFrozen
      ) {
        scene.render();
        frozenFrameNeedsRender = false;
      }
    }
  };

  const moveHeroToCheckpointAndSync = async (
    shrine: ShrineDefinition,
    yawOverride?: number,
  ): Promise<void> => {
    const targetPos = resolveShrineSpawnPosition(shrine);
    const yaw = yawOverride ?? shrine.spawnFacingRad;
    pendingTeleportResetPos = targetPos;
    pendingTeleportYawRad = yaw;
    streaming.setActiveChunk(shrine.chunkId, tickCount);
    const locoState = locomotion.teleport(targetPos, yaw);
    sm.setFacingYaw(yaw);
    heroAssembly.hero.root.position.set(
      locoState.position.x,
      locoState.position.y,
      locoState.position.z,
    );
    heroAssembly.hero.root.rotation.y = locoState.yawRad;
    prevHeroPos = { ...locoState.position };
    camera.setAngles(yaw, 14);
    camera.update(
      {
        heroPosition: locoState.position,
        lookDeltaYawRad: 0,
        lookDeltaPitchRad: 0,
        lockOnTargetPos: null,
      },
      FIXED_DT_SEC,
    );
    await waitForStreamingIdle();
    frozenFrameNeedsRender = true;
    quests.advanceQuestTrigger('reach-zone', shrine.chunkId, tickCount);
    audio.setAmbience(shrine.chunkId);
  };

  const findNearbyInteractable = (
    playerPos: Vec3,
    activeChunkId: string,
  ):
    | { readonly kind: 'dropped-cinders'; readonly prompt: string }
    | { readonly kind: 'pickup'; readonly id: string; readonly prompt: string }
    | { readonly kind: 'landmark'; readonly id: string; readonly prompt: string }
    | { readonly kind: 'npc'; readonly id: string; readonly prompt: string }
    | {
        readonly kind: 'shortcut';
        readonly id: string;
        readonly prompt: string;
        readonly canOpen: boolean;
      }
    | { readonly kind: 'shrine'; readonly id: string; readonly prompt: string }
    | null => {
    if (deathCheckpoint.canRecoverDroppedCinders(playerPos, activeChunkId)) {
      const amt = deathCheckpoint.getDroppedCinders()?.amount ?? 0;
      return {
        kind: 'dropped-cinders',
        prompt: `Recover ${amt} Dropped Cinders`,
      };
    }

    const pickup = quests.findInteractablePickup(playerPos, activeChunkId);
    if (pickup) {
      const itemName = inventory.getItemDefinition(pickup.itemId)?.name ?? pickup.itemId;
      return {
        kind: 'pickup',
        id: pickup.id,
        prompt: `Pick up ${itemName}`,
      };
    }

    const landmark = quests.findInteractableLandmark(playerPos, activeChunkId);
    if (landmark) {
      return {
        kind: 'landmark',
        id: landmark.id,
        prompt: `Inspect ${landmark.name}`,
      };
    }

    const npc = quests.findInteractableNpc(playerPos, activeChunkId);
    if (npc) {
      return {
        kind: 'npc',
        id: npc.id,
        prompt: `Speak to ${npc.name}`,
      };
    }

    const shortcut = shortcuts.findInteractableShortcut(playerPos);
    if (shortcut) {
      if (shortcuts.isShortcutOpen(shortcut.id)) {
        return {
          kind: 'shortcut',
          id: shortcut.id,
          prompt: `${shortcut.name} (Opened)`,
          canOpen: false,
        };
      }
      const canOpen = shortcuts.isOnUnlockSide(shortcut.id, playerPos);
      return {
        kind: 'shortcut',
        id: shortcut.id,
        prompt: canOpen ? `Open ${shortcut.name}` : `${shortcut.name} (Locked from this side)`,
        canOpen,
      };
    }

    const shrine = shrines.findInteractableShrine(playerPos);
    if (shrine) {
      return {
        kind: 'shrine',
        id: shrine.id,
        prompt: `Rest at ${shrine.name}`,
      };
    }

    return null;
  };

  const syncBossResidentState = (residentChunks: readonly string[]): void => {
    const cryptReady = residentChunks.includes('dungeon-crypt');
    const bSnap = boss.getSnapshot();

    if (!cryptReady) {
      camera.setFollowDistanceOverride(null);
      bossCursePulseFiredForAttack = false;
      if (bossColliderActive) {
        physics.removeCharacter(BOSS_ENTITY_ID);
        bossColliderActive = false;
      }
      if (bossAsset) {
        bossAsset.dispose();
        bossAsset = null;
      }
      bossVfx.setSealActive(false);
      bossVfx.hideCurseRingTelegraph();
      return;
    }

    if (bSnap.defeated || bSnap.state === 'dormant') {
      camera.setFollowDistanceOverride(null);
    }

    if (!bossAsset && (!bSnap.defeated || bSnap.state === 'dead')) {
      const spawnPos = bSnap.state === 'dormant' ? BOSS_SPAWN_POS : bSnap.position;
      bossCurrentLod = computeCharacterLodLevel(
        currentTierForLod,
        distXZ(currentHeroPosForLod, spawnPos),
      );
      bossAsset = createHollowGuardAsset(scene, {
        lodLevel: bossCurrentLod,
        seed: seed + 601,
        textureSize: 128,
        initialPhase: bSnap.phase,
        namePrefix: 'm5-boss-hollow-guard',
      });
      bossAsset.root.position.set(spawnPos.x, spawnPos.y, spawnPos.z);
      bossAsset.root.rotation.y = bSnap.facingYawRad;
      bossEvaluator.setEntityWorldTransform(BOSS_ENTITY_ID, spawnPos, bSnap.facingYawRad);
      bossEvaluator.stepEntityPose({
        entityId: BOSS_ENTITY_ID,
        clipId: bSnap.defeated ? 'boss-death' : 'boss-idle',
        normalizedTime: bSnap.defeated ? 1 : 0,
        blendWeight: 1,
        frozenByHitStop: false,
      });
      bossAsset.rig.applyPose(bossEvaluator.getEvaluatedPose(BOSS_ENTITY_ID));
      bossPrevPhase = bSnap.phase;
      bossPrevState = bSnap.state;
      bossPrevClipId = bSnap.defeated ? 'boss-death' : 'boss-idle';
    }

    if (!bSnap.defeated && !bossColliderActive) {
      const spawnPos = bSnap.state === 'dormant' ? BOSS_SPAWN_POS : bSnap.position;
      physics.createCharacter(
        BOSS_ENTITY_ID,
        spawnPos,
        bossDef.radiusM,
        bossDef.heightM,
        'enemy',
        CollisionMask.ENVIRONMENT | CollisionMask.PLAYER,
      );
      bossColliderActive = true;
    } else if (bSnap.defeated && bossColliderActive) {
      physics.removeCharacter(BOSS_ENTITY_ID);
      bossColliderActive = false;
    }
  };

  const handleBossDamagePostEffects = (
    dmgReport: BossDamageReport,
    contactPt: Vec3,
    isHeavy: boolean,
  ): void => {
    const bSnap = boss.getSnapshot();
    if (dmgReport.phaseChanged && (dmgReport.newPhase === 2 || dmgReport.newPhase === 3)) {
      bossAsset?.setPhaseVisual(dmgReport.newPhase);
      bossPrevPhase = dmgReport.newPhase;
      bossVfx.triggerPhaseTransitionBurst(bSnap.position, dmgReport.newPhase);
      bossVfx.hideCurseRingTelegraph();
      audio.playSfx('boss-phase-shatter', 0.9);
      if (!reducedMotion) {
        camera.triggerShake(0.075, 0.9);
        lastTriggeredShakeM = Math.max(lastTriggeredShakeM, camera.getLastShakeAmplitudeM());
      }
      lastOutcome =
        dmgReport.newPhase === 2
          ? 'Hollow Guard: Shattered Plate (Phase 2)'
          : 'Hollow Guard: Crowned Cinder (Phase 3)';
      pushRuntimeHudSnapshot(lastOutcome);
    }

    if (dmgReport.killed || (bSnap.defeated && !bossRewardHandled)) {
      if (!bossRewardHandled) {
        bossRewardHandled = true;
        const reward = boss.claimCindersReward();
        sm.grantResonance(tuning.combat.resonance.gainOnKill);
        bossVfx.setSealActive(false);
        bossVfx.hideCurseRingTelegraph();
        camera.setFollowDistanceOverride(null);
        if (lockOn.getState().targetId === BOSS_ENTITY_ID) {
          lockOn.clearLock();
        }
        if (bossColliderActive) {
          physics.removeCharacter(BOSS_ENTITY_ID);
          bossColliderActive = false;
        }
        combatVfx.spawnImpactSparks(contactPt, 'heavy');
        audio.playSfx('boss-victory', 0.9);
        if (!reducedMotion) {
          camera.triggerShake(0.08, 0.95);
          lastTriggeredShakeM = Math.max(lastTriggeredShakeM, camera.getLastShakeAmplitudeM());
        }
        lastOutcome = `Defeated The Hollow Guard (+${reward} Cinders)`;
        void session.recordBossDefeated(reward, tickCount);
        pushRuntimeHudSnapshot('The Hollow Guard has fallen! Return to The Keeper in Last Hearth.');
      }
    } else if (dmgReport.damageApplied > 0 && !dmgReport.phaseChanged) {
      combatVfx.spawnImpactSparks(contactPt, isHeavy ? 'heavy' : 'light');
      audio.playSfx(isHeavy ? 'hit-heavy' : 'hit-light', 0.95);
      if (!reducedMotion) {
        camera.triggerShake(isHeavy ? 0.055 : 0.032, isHeavy ? 0.72 : 0.42);
        lastTriggeredShakeM = Math.max(lastTriggeredShakeM, camera.getLastShakeAmplitudeM());
      }
      lastOutcome = `Hit Hollow Guard (${dmgReport.damageApplied})`;
    }
  };

  const pushRuntimeHudSnapshot = (ariaAnnouncement?: string | null): void => {
    const loco = locomotion.getState();
    const playerPos = loco.position;
    const snap = sm.getSnapshot();
    const shieldState = emberShield.getState();
    const streamSnap = streaming.getSnapshot();
    const activeChunkId = streamSnap.activeChunkId;
    const activeAgents = encounters.getActiveAgents();
    const bSnap = boss.getSnapshot();
    const cryptReady = chunkManager.getStatus('dungeon-crypt') === 'ready';
    const hudBoss =
      cryptReady && !bSnap.defeated && bSnap.state !== 'dormant'
        ? {
            active: true,
            name: 'THE HOLLOW GUARD',
            hp: bSnap.hp,
            maxHp: bSnap.maxHp,
            phase: bSnap.phase,
            phaseThresholdsPct: [65, 30] as const,
            staggered: bSnap.state === 'stagger',
          }
        : null;

    const inActiveCombat =
      hudBoss !== null ||
      activeAgents.some(
        (a) =>
          a.lastSnapshot.hp > 0 &&
          (a.lastSnapshot.state === 'active' ||
            a.lastSnapshot.attackIntent.attacking ||
            distXZ(a.position, playerPos) <= tuning.ai.awarenessRadiusM),
      );

    const nearShrine = shrines.findInteractableShrine(playerPos);
    const nearNpc = quests.findInteractableNpc(playerPos, activeChunkId);
    const nearShrineOrKeeper = Boolean(nearShrine || nearNpc?.id === 'npc-keeper');

    const lock = lockOn.getState();
    let lockOnTarget: {
      readonly id: string;
      readonly label: string;
      readonly hp: number;
      readonly maxHp: number;
      readonly poise: number;
      readonly maxPoise: number;
      readonly unblockable: boolean;
      readonly staggered: boolean;
      readonly distanceM: number;
    } | null = null;
    if (lock.targetId === BOSS_ENTITY_ID) {
      if (cryptReady && !bSnap.defeated && bSnap.hp > 0 && bSnap.state !== 'dormant') {
        lockOnTarget = {
          id: BOSS_ENTITY_ID,
          label: bSnap.name,
          hp: bSnap.hp,
          maxHp: bSnap.maxHp,
          poise: Math.round(bSnap.poiseAccumulated),
          maxPoise: bSnap.maxPoise,
          unblockable: bSnap.attackIntent.unblockable,
          staggered: bSnap.state === 'stagger',
          distanceM: Number(distXZ(playerPos, bSnap.position).toFixed(1)),
        };
      }
    } else if (lock.targetId) {
      const target = encounters.getAgent(lock.targetId);
      if (target && target.lastSnapshot.hp > 0) {
        lockOnTarget = {
          id: target.spawnId,
          label: target.enemyDef.name,
          hp: target.lastSnapshot.hp,
          maxHp: target.lastSnapshot.maxHp,
          poise: Math.round(target.lastSnapshot.poiseAccumulated),
          maxPoise: target.lastSnapshot.maxPoise,
          unblockable: target.lastSnapshot.attackIntent.unblockable,
          staggered: target.lastSnapshot.state === 'stagger',
          distanceM: Number(distXZ(playerPos, target.position).toFixed(1)),
        };
      }
    }

    const nearby = findNearbyInteractable(playerPos, activeChunkId);
    const maxHp = Math.max(1, snap.maxHp);

    session.updateHudRuntime(
      {
        hp: playerHp,
        maxHp,
        hpTrailPct: Math.max((playerHp / maxHp) * 100, Math.min(100, hpTrailPct)),
        stamina: Math.round(snap.stamina),
        maxStamina: snap.maxStamina,
        resonance: Math.round(snap.resonance),
        maxResonance: snap.maxResonance,
        emberShieldActive: shieldState.active,
        emberShieldAbsorb: Math.round(shieldState.absorbRemaining),
        combatState: snap.state,
        gait: loco.gait,
        activeChunkId,
        interactPrompt: nearby?.prompt ?? null,
        lastOutcome,
        inActiveCombat,
        nearShrineOrKeeper,
        activeShrineId: nearShrine?.id ?? shrines.getActiveCheckpointId(),
        lockOnTarget,
        boss: hudBoss,
        deathInputReady: true,
      },
      ariaAnnouncement,
    );
  };

  const handleInteract = (): boolean => {
    const playerPos = locomotion.getState().position;
    const activeChunkId = streaming.getSnapshot().activeChunkId;
    const target = findNearbyInteractable(playerPos, activeChunkId);
    if (!target) {
      return false;
    }

    if (target.kind === 'dropped-cinders') {
      const recovered = deathCheckpoint.tryRecoverDroppedCinders(
        playerPos,
        activeChunkId,
        tickCount,
      );
      if (recovered > 0) {
        syncPickupAndCindersVisuals(chunkManager.getLoadedChunkIds());
        combatVfx.spawnHealPulse(playerPos);
        audio.playSfx('parry-normal', 0.85);
        lastOutcome = `Recovered ${recovered} Cinders`;
        pushRuntimeHudSnapshot(`Recovered ${recovered} dropped Cinders.`);
        return true;
      }
      return false;
    }

    if (target.kind === 'pickup') {
      const res = quests.tryCollectPickup(target.id, playerPos, activeChunkId, inventory);
      if (res.ok) {
        syncPickupAndCindersVisuals(chunkManager.getLoadedChunkIds());
        audio.playSfx('ui-click', 0.85);
        const itemName = inventory.getItemDefinition(res.pickup.itemId)?.name ?? res.pickup.itemId;
        lastOutcome = `Acquired ${itemName}`;
        pushRuntimeHudSnapshot(`Acquired ${itemName}.`);
        return true;
      }
      return false;
    }

    if (target.kind === 'landmark') {
      const res = quests.tryInspectLandmark(target.id, playerPos, activeChunkId, tickCount);
      if (res.ok) {
        audio.playSfx('enemy-telegraph', 0.65);
        lastOutcome = `Inspected ${res.landmark.name}`;
        const questMsg =
          res.questAdvances.length > 0
            ? `Inspected ${res.landmark.name}. Quest updated.`
            : `Inspected ${res.landmark.name}.`;
        pushRuntimeHudSnapshot(questMsg);
        return true;
      }
      return false;
    }

    if (target.kind === 'npc') {
      inputManager.clearAll();
      inputManager.exitPointerLock();
      audio.playSfx('ui-click', 0.75);
      return session.openDialogue(target.id, tickCount);
    }

    if (target.kind === 'shortcut') {
      if (!target.canOpen) {
        lastOutcome = target.prompt;
        pushRuntimeHudSnapshot(target.prompt);
        return false;
      }
      const res = shortcuts.tryUnlockShortcut(target.id, playerPos, tickCount, physics);
      if (res.ok) {
        const openedDef = shortcuts.getShortcut(res.shortcutId);
        quests.advanceQuestTrigger('open-shortcut', res.shortcutId, tickCount);
        if (openedDef) {
          syncDirectChunkShrinesAndGates(openedDef.chunkId);
        }
        audio.playSfx('shortcut-open', 0.8);
        const label = openedDef?.name ?? res.shortcutId;
        lastOutcome = `Opened ${label}`;
        pushRuntimeHudSnapshot(`Opened shortcut: ${label}.`);
        return true;
      }
      return false;
    }

    if (target.kind === 'shrine') {
      inputManager.clearAll();
      inputManager.exitPointerLock();
      shrines.unlockShrine(target.id);
      syncDirectChunkShrinesAndGates(activeChunkId);
      audio.playSfx('shrine-rest', 0.85);
      return session.openShrine(target.id);
    }

    return false;
  };

  const resolveEnemyHitOnPlayer = (
    agent: ActiveEncounterAgent,
    attackDef: AttackDefinition,
    playerSnap: CombatActorSnapshot,
    playerPos: Vec3,
  ): void => {
    const equipMods = inventory.getEquipmentModifiers();
    const passives = progression.getSkillPassiveEffects();
    const hitResult = computeEnemyHitOutcome({
      enemyId: agent.enemyId,
      attackId: attackDef.id,
      attackerPosition: agent.position,
      playerState: playerSnap.state,
      playerStateTick: playerSnap.stateTick,
      playerGuarding: playerSnap.guarding,
      playerStamina: playerSnap.stamina,
      playerPosition: playerPos,
      playerFacingYawRad: playerSnap.facingYawRad,
      guardStaminaCostReductionPct: passives.guardStaminaCostReductionPct,
      parryResonanceBonus: passives.parryResonanceFlat,
      emberShieldAbsorbRemaining: emberShield.getState().absorbRemaining,
      enemiesCatalog: bundle.enemies,
      attacksCatalog: bundle.attacks,
      tuning,
    });

    lastOutcome = `${agent.spawnId}:${hitResult.outcome}`;
    const contactPt: Vec3 = {
      x: (playerPos.x + agent.position.x) * 0.5,
      y: playerPos.y + 1.15,
      z: (playerPos.z + agent.position.z) * 0.5,
    };

    if (hitResult.emberShieldAbsorbConsumed > 0) {
      emberShield.absorbDamage(hitResult.emberShieldAbsorbConsumed);
    }
    if (hitResult.staminaDrained > 0) {
      sm.spendStamina(hitResult.staminaDrained);
    }
    if (hitResult.damageApplied > 0) {
      const reducedDamage = Math.max(
        1,
        Math.round(hitResult.damageApplied * (100 / (100 + Math.max(0, equipMods.defense)))),
      );
      playerHp = Math.max(0, playerHp - reducedDamage);
    }

    if (hitResult.outcome === 'evaded') {
      consecutiveUnmitigatedHits = 0;
      audio.playSfx('dodge-cloth', 0.85);
      return;
    }

    if (hitResult.outcome === 'perfect-parry') {
      consecutiveUnmitigatedHits = 0;
      sm.grantResonance(hitResult.resonanceGained);
      sm.applyHitStop(hitResult.hitStopMs);
      const counterMs = Math.max(600, Math.round(hitResult.counterWindowTicks * (1000 / 60)));
      agent.agent.triggerParryStaggered(counterMs, tickCount);
      combatVfx.hideUnblockableGlyph();
      combatVfx.spawnImpactSparks(contactPt, 'perfect-parry');
      audio.playSfx('parry-perfect', 1.0);
      if (!reducedMotion) {
        camera.triggerShake(0.06, 0.75);
        lastTriggeredShakeM = Math.max(lastTriggeredShakeM, camera.getLastShakeAmplitudeM());
      }
      return;
    }

    if (hitResult.outcome === 'normal-parry') {
      consecutiveUnmitigatedHits = 0;
      const counterMs = Math.max(400, Math.round(hitResult.counterWindowTicks * (1000 / 60)));
      agent.agent.triggerParryStaggered(counterMs, tickCount);
      combatVfx.hideUnblockableGlyph();
      combatVfx.spawnImpactSparks(contactPt, 'parry');
      audio.playSfx('parry-normal', 0.9);
      if (!reducedMotion) {
        camera.triggerShake(0.032, 0.42);
        lastTriggeredShakeM = Math.max(lastTriggeredShakeM, camera.getLastShakeAmplitudeM());
      }
      return;
    }

    if (hitResult.outcome === 'blocked') {
      consecutiveUnmitigatedHits = 0;
      combatVfx.spawnImpactSparks(contactPt, 'block');
      audio.playSfx('guard-block', 0.85);
      if (!reducedMotion) {
        camera.triggerShake(0.025, 0.35);
        lastTriggeredShakeM = Math.max(lastTriggeredShakeM, camera.getLastShakeAmplitudeM());
      }
      return;
    }

    if (playerHp <= 0 && !pendingDeathTriggered) {
      pendingDeathTriggered = true;
      consecutiveUnmitigatedHits = 0;
      if (!onboarding.exportSnapshot().visible) {
        onboarding.repromptOnFailure();
      }
      sm.triggerDeath();
      combatVfx.hideUnblockableGlyph();
      bossVfx.setSealActive(false);
      bossVfx.hideCurseRingTelegraph();
      bossCursePulseFiredForAttack = false;
      audio.playSfx('guard-break', 1.0);
      inputManager.clearAll();
      inputManager.exitPointerLock();
      void session
        .triggerDeath({
          tick: tickCount,
          zoneId: streaming.getSnapshot().activeChunkId,
          position: playerPos,
          deferRespawnSideEffects: true,
        })
        .then(() => {
          syncPickupAndCindersVisuals(chunkManager.getLoadedChunkIds());
        });
      return;
    }

    if (hitResult.damageApplied > 0 || hitResult.outcome === 'guard-break') {
      consecutiveUnmitigatedHits += 1;
      if (consecutiveUnmitigatedHits >= 2) {
        if (!onboarding.exportSnapshot().visible) {
          onboarding.repromptOnFailure();
        }
        consecutiveUnmitigatedHits = 0;
      }
    }

    if (hitResult.outcome === 'guard-break') {
      if (flaskHeal.getState().inProgress) {
        flaskHeal.interrupt();
      }
      sm.triggerStagger(hitResult.staggerDurationMs);
      combatVfx.spawnImpactSparks(contactPt, 'guard-break');
      audio.playSfx('guard-break', 0.95);
      if (!reducedMotion) {
        camera.triggerShake(0.065, 0.85);
        lastTriggeredShakeM = Math.max(lastTriggeredShakeM, camera.getLastShakeAmplitudeM());
      }
      return;
    }

    if (hitResult.poiseDamageApplied > 0) {
      const pPoise = playerPoise.applyPoiseDamage(hitResult.poiseDamageApplied, tickCount);
      if (pPoise.staggerTriggered || attackDef.unblockable) {
        if (flaskHeal.getState().inProgress) {
          flaskHeal.interrupt();
        }
        sm.triggerStagger(pPoise.staggerTriggered ? pPoise.staggerDurationMs : 450);
      }
    }
    combatVfx.spawnImpactSparks(contactPt, 'heavy');
    audio.playSfx('hit-heavy', 0.9);
    if (!reducedMotion) {
      camera.triggerShake(0.052, 0.68);
      lastTriggeredShakeM = Math.max(lastTriggeredShakeM, camera.getLastShakeAmplitudeM());
    }
  };

  const resolveBossAttackHitOnPlayer = (
    bSnap: BossSnapshot,
    playerSnap: CombatActorSnapshot,
    playerPos: Vec3,
  ): void => {
    const equipMods = inventory.getEquipmentModifiers();
    const passives = progression.getSkillPassiveEffects();
    const res = boss.evaluateAttackHit({
      tick: tickCount,
      playerPosition: playerPos,
      playerFacingYawRad: playerSnap.facingYawRad,
      playerState: playerSnap.state,
      playerStateTick: playerSnap.stateTick,
      playerGuarding: playerSnap.guarding,
      playerStamina: playerSnap.stamina,
      guardStaminaCostReductionPct: passives.guardStaminaCostReductionPct,
      parryResonanceBonus: passives.parryResonanceFlat,
      emberShieldAbsorbRemaining: emberShield.getState().absorbRemaining,
      targetId: heroEntityId,
    });

    if (res.reason !== 'resolved' || !res.outcome) {
      return;
    }

    lastOutcome = `${BOSS_ENTITY_ID}:${res.outcome}`;
    const contactPt: Vec3 = {
      x: (playerPos.x + bSnap.position.x) * 0.5,
      y: playerPos.y + 1.25,
      z: (playerPos.z + bSnap.position.z) * 0.5,
    };

    if (res.staminaDrained > 0) {
      sm.spendStamina(res.staminaDrained);
    }

    const shieldState = emberShield.getState();
    const bossShieldAbsorb =
      'emberShieldAbsorbConsumed' in res && typeof res.emberShieldAbsorbConsumed === 'number'
        ? res.emberShieldAbsorbConsumed
        : Math.min(shieldState.absorbRemaining, res.damageApplied);
    if (
      shieldState.active &&
      shieldState.absorbRemaining > 0 &&
      bossShieldAbsorb > 0 &&
      res.outcome !== 'evaded' &&
      res.outcome !== 'perfect-parry' &&
      res.outcome !== 'normal-parry'
    ) {
      emberShield.absorbDamage(bossShieldAbsorb);
    }

    if (res.damageApplied > 0) {
      const reducedDamage = Math.max(
        1,
        Math.round(res.damageApplied * (100 / (100 + Math.max(0, equipMods.defense)))),
      );
      playerHp = Math.max(0, playerHp - reducedDamage);
    }

    if (res.outcome === 'evaded') {
      consecutiveUnmitigatedHits = 0;
      audio.playSfx('dodge-cloth', 0.85);
      return;
    }

    if (res.outcome === 'perfect-parry') {
      consecutiveUnmitigatedHits = 0;
      sm.grantResonance(res.resonanceGained);
      sm.applyHitStop(tuning.combat.hitStop.perfectParryMs);
      combatVfx.hideUnblockableGlyph();
      combatVfx.spawnImpactSparks(contactPt, 'perfect-parry');
      audio.playSfx('parry-perfect', 1.0);
      if (!reducedMotion) {
        camera.triggerShake(0.065, 0.8);
        lastTriggeredShakeM = Math.max(lastTriggeredShakeM, camera.getLastShakeAmplitudeM());
      }
      return;
    }

    if (res.outcome === 'normal-parry') {
      consecutiveUnmitigatedHits = 0;
      combatVfx.hideUnblockableGlyph();
      combatVfx.spawnImpactSparks(contactPt, 'parry');
      audio.playSfx('parry-normal', 0.9);
      if (!reducedMotion) {
        camera.triggerShake(0.036, 0.45);
        lastTriggeredShakeM = Math.max(lastTriggeredShakeM, camera.getLastShakeAmplitudeM());
      }
      return;
    }

    if (res.outcome === 'blocked') {
      consecutiveUnmitigatedHits = 0;
      combatVfx.spawnImpactSparks(contactPt, 'block');
      audio.playSfx('guard-block', 0.85);
      if (!reducedMotion) {
        camera.triggerShake(0.028, 0.38);
        lastTriggeredShakeM = Math.max(lastTriggeredShakeM, camera.getLastShakeAmplitudeM());
      }
      return;
    }

    if (playerHp <= 0 && !pendingDeathTriggered) {
      pendingDeathTriggered = true;
      consecutiveUnmitigatedHits = 0;
      if (!onboarding.exportSnapshot().visible) {
        onboarding.repromptOnFailure();
      }
      sm.triggerDeath();
      combatVfx.hideUnblockableGlyph();
      bossVfx.setSealActive(false);
      bossVfx.hideCurseRingTelegraph();
      bossCursePulseFiredForAttack = false;
      audio.playSfx('guard-break', 1.0);
      inputManager.clearAll();
      inputManager.exitPointerLock();
      void session
        .triggerDeath({
          tick: tickCount,
          zoneId: streaming.getSnapshot().activeChunkId,
          position: playerPos,
          deferRespawnSideEffects: true,
        })
        .then(() => {
          syncPickupAndCindersVisuals(chunkManager.getLoadedChunkIds());
        });
      return;
    }

    if (res.damageApplied > 0 || res.outcome === 'guard-break') {
      consecutiveUnmitigatedHits += 1;
      if (consecutiveUnmitigatedHits >= 2) {
        if (!onboarding.exportSnapshot().visible) {
          onboarding.repromptOnFailure();
        }
        consecutiveUnmitigatedHits = 0;
      }
    }

    if (res.outcome === 'guard-break') {
      if (flaskHeal.getState().inProgress) {
        flaskHeal.interrupt();
      }
      sm.triggerStagger(tuning.combat.guard.guardBreakStaggerMs);
      combatVfx.spawnImpactSparks(contactPt, 'guard-break');
      audio.playSfx('guard-break', 0.95);
      if (!reducedMotion) {
        camera.triggerShake(0.07, 0.88);
        lastTriggeredShakeM = Math.max(lastTriggeredShakeM, camera.getLastShakeAmplitudeM());
      }
      return;
    }

    if (res.poiseDamageApplied > 0) {
      const pPoise = playerPoise.applyPoiseDamage(res.poiseDamageApplied, tickCount);
      if (pPoise.staggerTriggered || bSnap.attackIntent.unblockable) {
        if (flaskHeal.getState().inProgress) {
          flaskHeal.interrupt();
        }
        sm.triggerStagger(pPoise.staggerTriggered ? pPoise.staggerDurationMs : 450);
      }
    }
    combatVfx.spawnImpactSparks(contactPt, 'heavy');
    audio.playSfx('hit-heavy', 0.95);
    if (!reducedMotion) {
      camera.triggerShake(0.06, 0.75);
      lastTriggeredShakeM = Math.max(lastTriggeredShakeM, camera.getLastShakeAmplitudeM());
    }
  };

  const stepBossVisual = (frozenByHitStop: boolean): void => {
    if (!bossAsset) return;
    const bSnap = boss.getSnapshot();
    const pos =
      bossColliderActive && !bSnap.defeated
        ? (physics.getCharacterPosition(BOSS_ENTITY_ID) ?? bSnap.position)
        : bSnap.position;

    const desiredBossLod = computeCharacterLodLevel(
      currentTierForLod,
      distXZ(currentHeroPosForLod, pos),
    );
    if (desiredBossLod !== bossCurrentLod) {
      bossAsset.setLod(desiredBossLod);
      bossCurrentLod = desiredBossLod;
    }

    if (bSnap.phase !== bossPrevPhase) {
      bossAsset.setPhaseVisual(bSnap.phase);
      bossPrevPhase = bSnap.phase;
    }

    if (bossPrevState !== 'telegraph' && bSnap.state === 'telegraph') {
      if (bSnap.attackIntent.attackId === 'boss-overhead') {
        bossVfx.triggerUnblockableOverheadFlash(pos);
        audio.playSfx('unblockable-chime', 0.95);
      } else if (bSnap.attackIntent.unblockable) {
        audio.playSfx('unblockable-chime', 0.9);
      } else {
        audio.playSfx('enemy-telegraph', 0.85);
      }
    }
    bossPrevState = bSnap.state;

    let clipId = 'boss-idle';
    let normalizedTime = 0;

    if (bSnap.state === 'dead') {
      clipId = 'boss-death';
      const dur = bossEvaluator.getClip(clipId)?.durationSec ?? 1.8;
      if (!frozenByHitStop) {
        bossDeathTimeSec = Math.min(dur, bossDeathTimeSec + FIXED_DT_SEC);
      }
      normalizedTime = Math.min(1, bossDeathTimeSec / dur);
    } else if (bSnap.state === 'phase-transition') {
      clipId = 'boss-phase-transition';
      normalizedTime =
        bSnap.stateTotalTicks > 0
          ? Math.max(0, Math.min(1, bSnap.stateTick / bSnap.stateTotalTicks))
          : 0;
    } else if (bSnap.state === 'stagger') {
      clipId = 'boss-stagger';
      normalizedTime =
        bSnap.stateTotalTicks > 0
          ? Math.max(0, Math.min(1, bSnap.stateTick / bSnap.stateTotalTicks))
          : 0;
    } else if (
      (bSnap.state === 'telegraph' ||
        bSnap.state === 'active' ||
        bSnap.state === 'combo-gap' ||
        bSnap.state === 'recover') &&
      bSnap.attackIntent.attackId
    ) {
      clipId = bSnap.attackIntent.attackId;
      const markers = bossEvaluator.getClip(clipId)?.markers ?? [];
      const phase =
        bSnap.state === 'telegraph' ||
        bSnap.state === 'active' ||
        bSnap.state === 'combo-gap' ||
        bSnap.state === 'recover'
          ? bSnap.state
          : 'telegraph';
      normalizedTime = computeBossAttackClipNormalizedTime(
        markers,
        phase,
        bSnap.stateTick,
        bSnap.stateTotalTicks,
        bSnap.attackIntent.comboSegmentIndex,
      );
    } else if (bSnap.state === 'chase' || bSnap.state === 'strafe') {
      clipId = 'boss-walk';
    }

    const clip = BOSS_CLIPS.find((c) => c.id === clipId);
    if (clip?.loop) {
      if (clipId !== bossPrevClipId) {
        bossLoopTimeSec = 0;
      } else if (!frozenByHitStop) {
        bossLoopTimeSec = (bossLoopTimeSec + FIXED_DT_SEC) % clip.durationSec;
      }
      normalizedTime = clip.durationSec > 0 ? bossLoopTimeSec / clip.durationSec : 0;
    }

    const blendWeight = clipId !== bossPrevClipId ? 0.3 : 1.0;
    bossEvaluator.setEntityWorldTransform(BOSS_ENTITY_ID, pos, bSnap.facingYawRad);
    bossEvaluator.stepEntityPose({
      entityId: BOSS_ENTITY_ID,
      clipId,
      normalizedTime,
      blendWeight,
      frozenByHitStop,
    });
    bossAsset.rig.applyPose(bossEvaluator.getEvaluatedPose(BOSS_ENTITY_ID));
    bossAsset.root.position.set(pos.x, pos.y, pos.z);
    bossAsset.root.rotation.y = bSnap.facingYawRad;
    bossPrevClipId = clipId;
  };

  const stepSpawnedEnemyVisual = (agent: ActiveEncounterAgent, frozenByHitStop: boolean): void => {
    const visual = spawnedVisuals.get(agent.spawnId);
    if (!visual) return;

    const snap = agent.lastSnapshot;
    const pos = physics.getCharacterPosition(agent.spawnId) ?? agent.position;

    const desiredLod = computeCharacterLodLevel(
      currentTierForLod,
      distXZ(currentHeroPosForLod, pos),
    );
    if (desiredLod !== visual.currentLod) {
      visual.houndAsset?.setLod(desiredLod);
      visual.humanoidAsset?.setLod(desiredLod);
      visual.currentLod = desiredLod;
    }

    if (visual.prevState !== 'telegraph' && snap.state === 'telegraph') {
      if (snap.attackIntent.unblockable) {
        combatVfx.showUnblockableGlyph(
          { x: pos.x, y: pos.y + agent.enemyDef.heightM + 0.45, z: pos.z },
          Math.max(0.25, snap.stateTotalTicks * FIXED_DT_SEC),
        );
        audio.playSfx('unblockable-chime', 0.9);
      } else {
        audio.playSfx('enemy-telegraph', 0.8);
      }
    }
    visual.prevState = snap.state;

    if (agent.enemyId === 'ash-hound' && visual.houndAsset && visual.houndRig) {
      let clipId = 'hound-idle';
      let normalizedTime = 0;

      if (snap.state === 'dead') {
        clipId = 'hound-death';
        const dur = houndEvaluator.getClip(clipId)?.durationSec ?? 0.95;
        visual.deathTimeSec = Math.min(dur, visual.deathTimeSec + FIXED_DT_SEC);
        normalizedTime = Math.min(1, visual.deathTimeSec / dur);
      } else if (snap.state === 'stagger') {
        clipId = 'hound-stagger';
        normalizedTime =
          snap.stateTotalTicks > 0
            ? Math.max(0, Math.min(1, snap.stateTick / snap.stateTotalTicks))
            : 0;
      } else if (
        (snap.state === 'telegraph' || snap.state === 'active' || snap.state === 'recover') &&
        snap.attackIntent.attackId
      ) {
        clipId = 'hound-pounce';
        const markers = houndEvaluator.getClip(clipId)?.markers ?? [];
        normalizedTime = computeAttackClipNormalizedTime(
          markers,
          snap.state,
          snap.stateTick,
          snap.stateTotalTicks,
        );
      } else if (snap.state === 'strafe') {
        clipId = 'hound-flank';
      } else if (snap.state === 'chase') {
        clipId = 'hound-chase';
      } else if (snap.state === 'patrol' || snap.state === 'search' || snap.state === 'return') {
        clipId = 'hound-patrol';
      }

      const clip = HOUND_CLIPS.find((c) => c.id === clipId);
      if (clip?.loop) {
        if (clipId !== visual.prevClipId) {
          visual.loopTimeSec = 0;
        } else if (!frozenByHitStop) {
          visual.loopTimeSec = (visual.loopTimeSec + FIXED_DT_SEC) % clip.durationSec;
        }
        normalizedTime = visual.loopTimeSec / clip.durationSec;
      }

      const blendWeight = clipId !== visual.prevClipId ? 0.35 : 1.0;
      houndEvaluator.setEntityWorldTransform(agent.spawnId, pos, snap.facingYawRad);
      houndEvaluator.stepEntityPose({
        entityId: agent.spawnId,
        clipId,
        normalizedTime,
        blendWeight,
        frozenByHitStop,
      });
      visual.houndRig.applyPose(houndEvaluator.getEvaluatedPose(agent.spawnId));
      visual.houndAsset.root.position.set(pos.x, pos.y, pos.z);
      visual.houndAsset.root.rotation.y = snap.facingYawRad;
      visual.prevClipId = clipId;
      return;
    }

    if (visual.humanoidAsset) {
      const evalRef = getEvaluatorForEnemy(agent.enemyId);
      let clipId = 'enemy-patrol';
      let normalizedTime = 0;

      if (snap.state === 'dead') {
        clipId = 'enemy-death';
        const dur = evalRef.getClip(clipId)?.durationSec ?? 1.35;
        visual.deathTimeSec = Math.min(dur, visual.deathTimeSec + FIXED_DT_SEC);
        normalizedTime = Math.min(1, visual.deathTimeSec / dur);
      } else if (snap.state === 'stagger') {
        clipId = 'enemy-stagger';
        normalizedTime =
          snap.stateTotalTicks > 0
            ? Math.max(0, Math.min(1, snap.stateTick / snap.stateTotalTicks))
            : 0;
      } else if (
        (snap.state === 'telegraph' || snap.state === 'active' || snap.state === 'recover') &&
        snap.attackIntent.attackId
      ) {
        clipId =
          snap.attackIntent.attackId === 'elite-overhead'
            ? 'enemy-elite-overhead'
            : snap.attackIntent.attackId === 'elite-sweep'
              ? 'enemy-elite-sweep'
              : 'enemy-soldier-slash';
        const markers = evalRef.getClip(clipId)?.markers ?? [];
        normalizedTime = computeAttackClipNormalizedTime(
          markers,
          snap.state,
          snap.stateTick,
          snap.stateTotalTicks,
        );
      } else if (snap.guarding) {
        clipId = 'enemy-guard';
      } else if (snap.state === 'strafe') {
        clipId = 'enemy-strafe';
      } else if (snap.state === 'chase') {
        clipId = 'enemy-chase';
      }

      const clip = ENEMY_HUMANOID_CLIPS.find((c) => c.id === clipId);
      if (snap.state === 'sleep') {
        normalizedTime = 0;
      } else if (clip?.loop) {
        if (clipId !== visual.prevClipId) {
          visual.loopTimeSec = 0;
        } else if (!frozenByHitStop) {
          visual.loopTimeSec = (visual.loopTimeSec + FIXED_DT_SEC) % clip.durationSec;
        }
        normalizedTime = visual.loopTimeSec / clip.durationSec;
      }

      const blendWeight = clipId !== visual.prevClipId ? 0.35 : 1.0;
      evalRef.setEntityWorldTransform(agent.spawnId, pos, snap.facingYawRad);
      evalRef.stepEntityPose({
        entityId: agent.spawnId,
        clipId,
        normalizedTime,
        blendWeight,
        frozenByHitStop,
      });
      visual.humanoidAsset.rig.applyPose(evalRef.getEvaluatedPose(agent.spawnId));
      visual.humanoidAsset.root.position.set(pos.x, pos.y, pos.z);
      visual.humanoidAsset.root.rotation.y = snap.facingYawRad;
      visual.prevClipId = clipId;
    }
  };

  const syncRespawnedEnemyCollidersAndVisuals = (): void => {
    for (const agent of encounters.getActiveAgents()) {
      const groundY = sampleChunkGroundY(
        agent.chunkId,
        agent.spawn.position.x,
        agent.spawn.position.z,
      );
      const homePos: Vec3 = {
        x: agent.spawn.position.x,
        y: Number.isFinite(agent.spawn.position.y) ? agent.spawn.position.y : groundY,
        z: agent.spawn.position.z,
      };
      if (physics.getCharacterPosition(agent.spawn.id)) {
        physics.teleportCharacter(agent.spawn.id, homePos);
      }
      const visual = spawnedVisuals.get(agent.spawnId);
      if (visual) {
        visual.deathTimeSec = 0;
        visual.loopTimeSec = 0;
        visual.prevState = agent.lastSnapshot.state;
        stepSpawnedEnemyVisual(agent, false);
      }
    }
  };

  const stepOneTick = (monotonicMs: number): void => {
    const sessSnap = session.getSnapshot();
    if (sessSnap.simulationFrozen || sessSnap.screen !== 'hud') {
      return;
    }

    const simStart = performance.now();
    tickCount += 1;

    const input = inputManager.sampleSnapshot(tickCount, monotonicMs);

    // Handle menu hotkeys cleanly on HUD
    if (input.pressed.pause) {
      inputManager.clearAll();
      inputManager.exitPointerLock();
      wrappedCommands.openScreen('pause');
      return;
    }
    if (input.pressed.menuInventory) {
      inputManager.clearAll();
      inputManager.exitPointerLock();
      wrappedCommands.openScreen('inventory');
      return;
    }
    if (input.pressed.menuSkills) {
      inputManager.clearAll();
      inputManager.exitPointerLock();
      wrappedCommands.openScreen('character-skills');
      return;
    }
    if (input.pressed.menuQuest) {
      inputManager.clearAll();
      inputManager.exitPointerLock();
      wrappedCommands.openScreen('quests');
      return;
    }
    if (input.pressed.menuMap) {
      inputManager.clearAll();
      inputManager.exitPointerLock();
      wrappedCommands.openScreen('map');
      return;
    }

    if (input.pressed.interact) {
      if (handleInteract()) {
        runtime.recordSimTickMs(performance.now() - simStart);
        return;
      }
    }

    const preHeroPos = locomotion.getState().position;
    const activeAgents = encounters.getActiveAgents();
    const cryptReady = chunkManager.getStatus('dungeon-crypt') === 'ready';
    const bossPreSnap = boss.getSnapshot();

    const lockCandidates: LockOnTargetCandidate[] = activeAgents.map((a) => ({
      id: a.spawnId,
      position: a.position,
      aimHeightM: a.enemyId === 'ash-hound' ? 0.85 : a.enemyDef.heightM * 0.7,
      alive: a.lastSnapshot.hp > 0,
    }));
    if (
      cryptReady &&
      !bossPreSnap.defeated &&
      bossPreSnap.hp > 0 &&
      bossPreSnap.state !== 'dormant'
    ) {
      lockCandidates.push({
        id: BOSS_ENTITY_ID,
        position: bossPreSnap.position,
        aimHeightM: 1.9,
        alive: true,
      });
    }

    if (input.pressed.lockOn) {
      lockOn.toggleLockOn(preHeroPos, camera.getForwardXZ(), lockCandidates);
    } else if (input.pressed.cycleTargetLeft) {
      lockOn.cycleTarget('left', preHeroPos, camera.getRightXZ(), lockCandidates);
    } else if (input.pressed.cycleTargetRight) {
      lockOn.cycleTarget('right', preHeroPos, camera.getRightXZ(), lockCandidates);
    }

    const preLockState = lockOn.update(FIXED_DT_SEC, preHeroPos, lockCandidates);
    const bossEngaged = cryptReady && !bossPreSnap.defeated && bossPreSnap.state !== 'dormant';
    camera.setFollowDistanceOverride(bossEngaged ? tuning.camera.bossFollowDistanceM : null);

    const camState = camera.update(
      {
        heroPosition: preHeroPos,
        lookDeltaYawRad: input.lookDeltaX,
        lookDeltaPitchRad: input.lookDeltaY,
        lockOnTargetPos: preLockState.targetAimPosition,
        bossArenaActive: bossEngaged,
      },
      FIXED_DT_SEC,
    );

    const moveMag = Math.hypot(input.moveX, input.moveZ);
    const desiredMoveYaw =
      moveMag > 1e-4 ? Math.atan2(input.moveX, input.moveZ) + camState.yawRad : null;

    // Gate Heal by remaining Ember Flask charges and active skills by progression unlocks
    const unlockedSkills = progression.getUnlockedActiveSkills();
    const canHeal = inventory.getOwnedQuantity('flask-ember') > 0;
    const canSkill1 = unlockedSkills.includes('ashen-strike');
    const canSkill2 = unlockedSkills.includes('ember-shield');

    const pressedActions = {
      lightAttack: input.pressed.lightAttack,
      heavyAttack: input.pressed.heavyAttack,
      dodge: input.pressed.dodge,
      parry: input.pressed.parry,
      skill1: canSkill1 && input.pressed.skill1,
      skill2: canSkill2 && input.pressed.skill2,
      heal: canHeal && input.pressed.heal,
      interact: false,
    };

    if (
      pressedActions.lightAttack ||
      pressedActions.heavyAttack ||
      pressedActions.dodge ||
      pressedActions.parry ||
      pressedActions.skill1 ||
      pressedActions.skill2 ||
      pressedActions.heal
    ) {
      awaitingRenderAckMs = monotonicMs;
    }

    const preSnap = sm.getSnapshot();
    let riposteStarted = false;
    if (pressedActions.lightAttack && !preSnap.movementLocked) {
      let bestRipostePos: Vec3 | null = null;
      let bestDist = Infinity;
      for (const a of activeAgents) {
        if (a.lastSnapshot.hp <= 0 || !a.lastSnapshot.riposteEligible) continue;
        const d = distXZ(preHeroPos, a.position);
        if (d <= 2.45 && d < bestDist) {
          bestDist = d;
          bestRipostePos = a.position;
        }
      }
      if (
        cryptReady &&
        !bossPreSnap.defeated &&
        bossPreSnap.hp > 0 &&
        bossPreSnap.state !== 'dormant' &&
        bossPreSnap.riposteEligible
      ) {
        const bPosRiposte = physics.getCharacterPosition(BOSS_ENTITY_ID) ?? bossPreSnap.position;
        const dBoss = distXZ(preHeroPos, bPosRiposte);
        if (dBoss <= 2.8 && dBoss < bestDist) {
          bestRipostePos = bPosRiposte;
        }
      }
      if (bestRipostePos) {
        riposteStarted = sm.startRiposte(monotonicMs, tickCount, preHeroPos, bestRipostePos);
      }
    }

    const currSnap = riposteStarted
      ? sm.getSnapshot()
      : sm.step({
          tick: tickCount,
          monotonicMs,
          moveMagnitude: Math.min(1, moveMag),
          desiredMoveYawRad: desiredMoveYaw,
          sprintHeld: input.held.sprint,
          guardHeld: input.held.guard,
          pressedActions,
          actorPosition: preHeroPos,
          lockOnTargetPosition: preLockState.targetPosition,
          paused: false,
        });

    if (currSnap.state === 'dodge' && prevPlayerSnapshot.state !== 'dodge') {
      audio.playSfx('dodge-cloth', 0.85);
    }
    if (
      currSnap.state === 'interact' &&
      currSnap.stateTotalTicks > 1 &&
      (prevPlayerSnapshot.state !== 'interact' || currSnap.stateTick === 1) &&
      !flaskHeal.getState().inProgress
    ) {
      flaskHeal.startHeal('heal-flask');
    }

    const hitStopFrozen = currSnap.hitStopTicksRemaining > 0;
    let healAppliedThisTick = false;
    if (!hitStopFrozen) {
      const equipMods = inventory.getEquipmentModifiers();
      const passives = progression.getSkillPassiveEffects();
      const derived = progression.getDerivedStats(equipMods);
      const healStep = flaskHeal.stepTick(playerHp, derived.maxHp);
      if (healStep.healApplied) {
        const bonusHeal = passives.healAmountFlat;
        const consumed = inventory.consumeFlaskCharge();
        if (consumed.ok) {
          healAppliedThisTick = true;
          playerHp = Math.min(derived.maxHp, healStep.newHp + bonusHeal);
          combatVfx.spawnHealPulse(preHeroPos);
          audio.playSfx('heal-flask', 0.9);
          lastOutcome = `Ember Flask (+${healStep.hpRestored + bonusHeal} HP)`;
        }
      }

      emberShield.stepTick();
      if (
        currSnap.state === 'attack_active' &&
        currSnap.activeAttackId === 'player-ember-shield' &&
        currSnap.stateTick === 1
      ) {
        emberShield.activate();
        audio.playSfx('ember-shield', 0.9);
        lastOutcome = 'Ember Shield Active';
      }
    }

    // Move hero through Havok character controller
    let overrideVelocity: Vec3 | null = null;
    if (currSnap.state === 'dodge') {
      const dodgeActiveTicks =
        Math.max(1, msToTicks(tuning.combat.dodge.startupMs)) +
        Math.max(1, msToTicks(tuning.combat.dodge.activeIframeMs));
      overrideVelocity =
        currSnap.stateTick <= dodgeActiveTicks
          ? computeDodgeVelocity(currSnap.facingYawRad, undefined, undefined, tuning)
          : { x: 0, y: 0, z: 0 };
    } else if (currSnap.movementLocked) {
      overrideVelocity = { x: 0, y: 0, z: 0 };
    }

    const locoState = locomotion.step(
      {
        moveX: input.moveX,
        moveZ: input.moveZ,
        cameraYawRad: camState.yawRad,
        sprintHeld: input.held.sprint && currSnap.state === 'sprint',
        canSprint: currSnap.stamina > 0,
        lockOnTargetPos: preLockState.targetPosition,
        movementLocked: currSnap.movementLocked,
        overrideVelocity,
      },
      FIXED_DT_SEC,
    );

    const prevChunkId = streaming.getSnapshot().activeChunkId;
    const boundary = regionGraph.evaluateSafeBoundary(prevChunkId, locoState.position, (id) =>
      chunkManager.getStatus(id),
    );
    let safeHeroPos = locoState.position;
    if (
      boundary.blocked &&
      (boundary.reason === 'chunk-failed' || boundary.reason === 'chunk-not-ready')
    ) {
      const clampedState = locomotion.teleport(boundary.clampedPos);
      safeHeroPos = clampedState.position;
      lastOutcome = `Boundary halted (${boundary.targetChunkId})`;
    } else {
      const resolvedChunkId = streaming.syncForPosition(safeHeroPos, tickCount);
      if (resolvedChunkId !== prevChunkId) {
        quests.advanceQuestTrigger('reach-zone', resolvedChunkId, tickCount);
        audio.setAmbience(resolvedChunkId);
      }
    }

    const movedDist = distXZ(safeHeroPos, prevHeroPos);
    prevHeroPos = { ...safeHeroPos };
    onboarding.observe({
      dtSec: FIXED_DT_SEC,
      movedDistanceM: movedDist,
      lookMoved: Math.abs(input.lookDeltaX) > 1e-4 || Math.abs(input.lookDeltaY) > 1e-4,
      lightAttackPerformed: currSnap.activeAttackId?.startsWith('player-light') ?? false,
      heavyAttackPerformed: currSnap.activeAttackId === 'player-heavy',
      dodgePerformed: currSnap.state === 'dodge',
      blockPerformed: currSnap.guarding,
      parryPerformed: currSnap.state === 'parry',
      ripostePerformed: currSnap.activeAttackId === 'player-riposte',
      healPerformed:
        healAppliedThisTick || (currSnap.state === 'interact' && currSnap.stateTotalTicks > 1),
      shrineRested: false,
    });

    const visualYaw = currSnap.movementLocked ? currSnap.facingYawRad : locoState.yawRad;
    sm.setFacingYaw(visualYaw);
    heroAssembly.hero.root.position.set(safeHeroPos.x, safeHeroPos.y, safeHeroPos.z);
    heroAssembly.hero.root.rotation.y = visualYaw;

    combatAnimator.step({
      snapshot: currSnap,
      gait: locoState.gait,
      speedMps: locoState.speedMps,
      position: safeHeroPos,
      yawRad: visualYaw,
      dtSec: FIXED_DT_SEC,
      frozenByHitStop: hitStopFrozen,
    });

    if (
      currSnap.state === 'attack_active' &&
      (prevPlayerSnapshot.state !== 'attack_active' ||
        currSnap.attackInstanceId !== prevPlayerSnapshot.attackInstanceId)
    ) {
      if (currSnap.activeAttackId === 'player-ashen-strike') {
        audio.playSfx('ashen-strike', 0.95);
      } else if (currSnap.activeAttackId !== 'player-ember-shield') {
        audio.playSfx('sword-swing', 0.85);
      }
    }

    // Player sword sweep vs spawned enemies
    if (
      currSnap.state === 'attack_active' &&
      currSnap.attackInstanceId !== null &&
      currSnap.activeAttackId !== 'player-ember-shield'
    ) {
      const sweep = combatAnimator.sampleActiveWeaponSweep(
        heroEntityId,
        currSnap.attackInstanceId,
        prevPlayerSnapshot,
        currSnap,
        safeHeroPos,
        visualYaw,
      );

      if (sweep) {
        combatVfx.updateSwordTrail(true, sweep.currBase, sweep.currTip, FIXED_DT_SEC);

        if (!hitStopFrozen) {
          let swingSet = trackedSwingHits.get(currSnap.attackInstanceId);
          if (!swingSet) {
            for (const key of trackedSwingHits.keys()) {
              if (key !== currSnap.attackInstanceId) {
                trackedSwingHits.delete(key);
              }
            }
            swingSet = new Set<string>();
            trackedSwingHits.set(currSnap.attackInstanceId, swingSet);
          }

          const hurtboxes: HurtboxState[] = [];
          for (const a of activeAgents) {
            if (a.lastSnapshot.hp <= 0) continue;
            hurtboxes.push({
              entityId: a.spawnId,
              faction: 'enemy',
              center: {
                x: a.position.x,
                y: a.position.y + a.enemyDef.heightM * 0.5,
                z: a.position.z,
              },
              radiusM: a.enemyDef.radiusM,
              halfHeightM: a.enemyDef.heightM * 0.5,
              invulnerable: false,
            });
          }
          const bHurtSnap = boss.getSnapshot();
          if (
            cryptReady &&
            !bHurtSnap.defeated &&
            bHurtSnap.hp > 0 &&
            bHurtSnap.state !== 'dormant'
          ) {
            const bPosNow = physics.getCharacterPosition(BOSS_ENTITY_ID) ?? bHurtSnap.position;
            hurtboxes.push({
              entityId: BOSS_ENTITY_ID,
              faction: 'enemy',
              center: {
                x: bPosNow.x,
                y: bPosNow.y + bossDef.heightM * 0.5,
                z: bPosNow.z,
              },
              radiusM: bossDef.radiusM,
              halfHeightM: bossDef.heightM * 0.5,
              invulnerable: bHurtSnap.invulnerable,
            });
          }

          const sweepResult = evaluateWeaponSweepHits(
            sweep,
            hurtboxes,
            new Set(currSnap.hitTargetIds),
            'player',
          );

          for (const hit of sweepResult.hits) {
            if (swingSet.has(hit.targetId)) {
              uniqueSwingViolations += 1;
              continue;
            }
            const isHeavy =
              currSnap.activeAttackId === 'player-heavy' ||
              currSnap.activeAttackId === 'player-ashen-strike' ||
              currSnap.activeAttackId === 'player-riposte';

            if (hit.targetId === BOSS_ENTITY_ID) {
              const hitRes = sm.recordHitLanded(hit.targetId, bossDef.defense, false);
              if (!hitRes.accepted) {
                if (hitRes.reason === 'duplicate-target') {
                  uniqueSwingViolations += 1;
                }
                continue;
              }
              swingSet.add(hit.targetId);
              const dmgReport = boss.applyIncomingDamage(
                hitRes.damage,
                hitRes.poiseDamage,
                tickCount,
              );
              handleBossDamagePostEffects(dmgReport, hit.contactPoint, isHeavy);
              if (dmgReport.damageApplied > 0 || dmgReport.killed || dmgReport.phaseChanged) {
                sm.applyHitStop(
                  isHeavy ? tuning.combat.hitStop.heavyMs : tuning.combat.hitStop.lightMs,
                );
              }
              continue;
            }

            const target = encounters.getAgent(hit.targetId);
            if (!target) continue;

            const hitRes = sm.recordHitLanded(hit.targetId, target.enemyDef.defense, false);
            if (!hitRes.accepted) {
              if (hitRes.reason === 'duplicate-target') {
                uniqueSwingViolations += 1;
              }
              continue;
            }
            swingSet.add(hit.targetId);

            const guardCheck = computePlayerHitAgainstEnemyGuard({
              enemyId: target.enemyId,
              enemyGuarding: target.lastSnapshot.guarding,
              enemyPosition: target.position,
              enemyFacingYawRad: target.lastSnapshot.facingYawRad,
              playerPosition: safeHeroPos,
              incomingDamage: hitRes.damage,
              incomingPoiseDamage: hitRes.poiseDamage,
              enemiesCatalog: bundle.enemies,
              tuning,
            });

            const effectiveDamage =
              guardCheck.outcome === 'blocked' ? guardCheck.damageApplied : hitRes.damage;
            const effectivePoise = guardCheck.outcome === 'blocked' ? 0 : hitRes.poiseDamage;

            const dmgReport = encounters.damageSpawn(
              hit.targetId,
              effectiveDamage,
              effectivePoise,
              tickCount,
            );
            if (dmgReport?.killed) {
              progression.addCinders(target.enemyDef.rewardCinders);
              sm.grantResonance(tuning.combat.resonance.gainOnKill);
            }

            lastOutcome =
              guardCheck.outcome === 'blocked'
                ? `Blocked by ${target.enemyDef.name} (${effectiveDamage})`
                : dmgReport?.killed
                  ? `Defeated ${target.enemyDef.name} (+${target.enemyDef.rewardCinders} Cinders)`
                  : `Hit ${target.enemyDef.name} (${effectiveDamage})`;

            const sparkKind: ImpactSparkKind =
              guardCheck.outcome === 'blocked' ? 'block' : isHeavy ? 'heavy' : 'light';
            combatVfx.spawnImpactSparks(hit.contactPoint, sparkKind);
            audio.playSfx(
              guardCheck.outcome === 'blocked'
                ? 'guard-block'
                : isHeavy
                  ? 'hit-heavy'
                  : 'hit-light',
              0.9,
            );

            if (!reducedMotion) {
              const amp = guardCheck.outcome === 'blocked' ? 0.025 : isHeavy ? 0.055 : 0.032;
              camera.triggerShake(amp, isHeavy ? 0.72 : 0.42);
              lastTriggeredShakeM = Math.max(lastTriggeredShakeM, camera.getLastShakeAmplitudeM());
            }
            sm.applyHitStop(
              isHeavy ? tuning.combat.hitStop.heavyMs : tuning.combat.hitStop.lightMs,
            );
          }
        }
      }
    } else {
      combatVfx.updateSwordTrail(false, null, null, FIXED_DT_SEC);
    }

    // Update unblockable telegraph glyph on any active unblockable enemy or Hollow Guard
    const liveBossSnapPre = boss.getSnapshot();
    const bossUnblockable =
      cryptReady &&
      !liveBossSnapPre.defeated &&
      liveBossSnapPre.state === 'telegraph' &&
      liveBossSnapPre.attackIntent.attacking &&
      liveBossSnapPre.attackIntent.unblockable;
    const activeUnblockable = activeAgents.find(
      (a) =>
        a.lastSnapshot.hp > 0 &&
        a.lastSnapshot.attackIntent.attacking &&
        a.lastSnapshot.attackIntent.unblockable &&
        a.lastSnapshot.state === 'telegraph',
    );
    if (bossUnblockable) {
      combatVfx.showUnblockableGlyph(
        {
          x: liveBossSnapPre.position.x,
          y: liveBossSnapPre.position.y + bossDef.heightM + 0.55,
          z: liveBossSnapPre.position.z,
        },
        Math.max(0.25, liveBossSnapPre.stateTotalTicks * FIXED_DT_SEC),
      );
    } else if (activeUnblockable) {
      combatVfx.showUnblockableGlyph(
        {
          x: activeUnblockable.position.x,
          y: activeUnblockable.position.y + activeUnblockable.enemyDef.heightM + 0.45,
          z: activeUnblockable.position.z,
        },
        Math.max(0.25, activeUnblockable.lastSnapshot.stateTotalTicks * FIXED_DT_SEC),
      );
    } else {
      combatVfx.hideUnblockableGlyph();
    }

    // Engage Hollow Guard when hero steps comfortably inside the 11m crypt boss arena
    if (
      cryptReady &&
      !liveBossSnapPre.defeated &&
      liveBossSnapPre.state === 'dormant' &&
      playerHp > 0 &&
      distXZ(safeHeroPos, bossArenaCenter) <= 10.5 &&
      safeHeroPos.y < -2.5
    ) {
      boss.activateEncounter();
      bossVfx.setSealActive(true);
      audio.playSfx('unblockable-chime', 0.85);
      lastOutcome = 'The Hollow Guard awakens!';
      pushRuntimeHudSnapshot('Entered the Hollow Crypt arena. The Hollow Guard bars your path.');
    }

    // Step EncounterDirector & Hollow Guard Boss at 60 Hz
    if (!hitStopFrozen) {
      encounters.stepTick({
        tick: tickCount,
        playerPosition: safeHeroPos,
        playerAlive: playerHp > 0,
        playerSprinting: locoState.gait === 'sprint',
        raycastEnvironment: (o, d, m) => physics.raycastEnvironment(o, d, m),
        resolveAgentPosition: (spawnId, fallbackPos) =>
          physics.getCharacterPosition(spawnId) ?? fallbackPos,
        applyDesiredVelocity: (spawnId, desiredVel, currentPos, snap) => {
          const agent = encounters.getAgent(spawnId);
          if (!agent) return currentPos;
          if (
            snap.state === 'active' &&
            snap.attackIntent.attacking &&
            snap.attackIntent.attackId
          ) {
            const atkId = snap.attackIntent.attackId;
            const atkDef = bundle.attacks.attacks.find((a) => a.id === atkId);
            let hitHeroBySweep = false;
            let nextPos: Vec3;

            if (agent.enemyId === 'ash-hound' && atkId === 'hound-pounce') {
              const pounceRes = stepHoundPounceMotion({
                entityId: spawnId,
                physics,
                currentPosition: currentPos,
                facingYawRad: snap.facingYawRad,
                dtSec: FIXED_DT_SEC,
                substeps: 6,
                enemiesCatalog: bundle.enemies,
                attacksCatalog: bundle.attacks,
                tuning,
              });
              hitHeroBySweep = pounceRes.hitPlayer;
              nextPos = pounceRes.moveResult.position;
            } else {
              const moveRes = physics.moveCharacter({
                entityId: spawnId,
                desiredVelocity: desiredVel,
                dtSec: FIXED_DT_SEC,
                maxSlopeDeg: tuning.hero.maxSlopeDeg,
                maxStepHeightM: tuning.hero.maxStepHeightM,
              });
              nextPos = moveRes.position;
            }

            if (atkDef && snap.hitTargetIds.indexOf(heroEntityId) === -1) {
              const distNow = distXZ(nextPos, safeHeroPos);
              const reach = Math.max(1.8, atkDef.rangeM + 0.35);
              if (hitHeroBySweep || distNow <= reach) {
                if (agent.agent.recordHitTarget(heroEntityId)) {
                  resolveEnemyHitOnPlayer(agent, atkDef, currSnap, safeHeroPos);
                }
              }
            }
            return nextPos;
          }

          const moveRes = physics.moveCharacter({
            entityId: spawnId,
            desiredVelocity: snap.hp > 0 ? desiredVel : { x: 0, y: 0, z: 0 },
            dtSec: FIXED_DT_SEC,
            maxSlopeDeg: tuning.hero.maxSlopeDeg,
            maxStepHeightM: tuning.hero.maxStepHeightM,
          });
          return moveRes.position;
        },
        integrateVelocity: false,
      });

      if (cryptReady && boss.getSnapshot().state !== 'dormant' && !boss.getSnapshot().defeated) {
        const bCurPos = bossColliderActive
          ? (physics.getCharacterPosition(BOSS_ENTITY_ID) ?? boss.getSnapshot().position)
          : boss.getSnapshot().position;
        const bStepSnap = boss.step({
          tick: tickCount,
          playerPosition: safeHeroPos,
          playerAlive: playerHp > 0,
          currentPosition: bCurPos,
        });
        if (bossColliderActive) {
          physics.moveCharacter({
            entityId: BOSS_ENTITY_ID,
            desiredVelocity: bStepSnap.desiredVelocity,
            dtSec: FIXED_DT_SEC,
            maxSlopeDeg: tuning.hero.maxSlopeDeg,
            maxStepHeightM: tuning.hero.maxStepHeightM,
          });
        }
        if (
          bStepSnap.attackIntent.attacking &&
          bStepSnap.attackIntent.attackId === 'boss-curse-ring' &&
          (bStepSnap.state === 'telegraph' || bStepSnap.state === 'active')
        ) {
          const progress01 =
            bStepSnap.stateTotalTicks > 0
              ? Math.max(0, Math.min(1, bStepSnap.stateTick / bStepSnap.stateTotalTicks))
              : 0;
          bossVfx.showCurseRingTelegraph(
            bStepSnap.position,
            bStepSnap.attackIntent.safeOutsideRadiusM ?? 4.0,
            progress01,
            bStepSnap.state === 'active',
          );
          if (bStepSnap.state === 'active') {
            if (!bossCursePulseFiredForAttack) {
              bossCursePulseFiredForAttack = true;
              audio.playSfx('boss-curse-pulse', 0.95);
            }
          } else {
            bossCursePulseFiredForAttack = false;
          }
        } else {
          bossCursePulseFiredForAttack = false;
          bossVfx.hideCurseRingTelegraph();
        }
        if (bStepSnap.state === 'active') {
          resolveBossAttackHitOnPlayer(bStepSnap, currSnap, safeHeroPos);
        }
      } else {
        bossVfx.hideCurseRingTelegraph();
      }
    } else {
      for (const a of activeAgents) {
        physics.moveCharacter({
          entityId: a.spawnId,
          desiredVelocity: { x: 0, y: 0, z: 0 },
          dtSec: FIXED_DT_SEC,
          maxSlopeDeg: tuning.hero.maxSlopeDeg,
          maxStepHeightM: tuning.hero.maxStepHeightM,
        });
      }
      if (bossColliderActive) {
        physics.moveCharacter({
          entityId: BOSS_ENTITY_ID,
          desiredVelocity: { x: 0, y: 0, z: 0 },
          dtSec: FIXED_DT_SEC,
          maxSlopeDeg: tuning.hero.maxSlopeDeg,
          maxStepHeightM: tuning.hero.maxStepHeightM,
        });
      }
    }

    // Exactly ONE stepWorld per fixed tick
    physics.stepWorld(FIXED_DT_SEC);

    const heroPostPos = physics.getCharacterPosition(heroEntityId) ?? safeHeroPos;
    heroAssembly.hero.root.position.set(heroPostPos.x, heroPostPos.y, heroPostPos.z);
    heroAssembly.hero.root.rotation.y = visualYaw;
    currentHeroPosForLod = heroPostPos;

    const activeChunkIdPost = streaming.getSnapshot().activeChunkId;
    syncWarmLocalLights(heroPostPos, activeChunkIdPost);
    syncZoneAtmosphere(activeChunkIdPost, FIXED_DT_SEC);

    for (const a of encounters.getActiveAgents()) {
      stepSpawnedEnemyVisual(a, hitStopFrozen);
    }
    if (cryptReady) {
      stepBossVisual(hitStopFrozen);
    }

    const shieldState = emberShield.getState();
    combatVfx.setEmberShieldActive(
      { x: heroPostPos.x, y: heroPostPos.y, z: heroPostPos.z },
      shieldState.active,
    );
    combatVfx.update(FIXED_DT_SEC);
    bossVfx.update(FIXED_DT_SEC);

    const currentMaxHp = Math.max(1, currSnap.maxHp);
    const currentHpPct = (playerHp / currentMaxHp) * 100;
    if (hpTrailPct > currentHpPct) {
      hpTrailPct = Math.max(currentHpPct, hpTrailPct - HP_TRAIL_DECAY_PER_SEC * FIXED_DT_SEC);
    } else {
      hpTrailPct = currentHpPct;
    }

    if (pendingQualityTier !== null) {
      const bCombat = boss.getSnapshot();
      const stillInCombat =
        (!bCombat.defeated && bCombat.state !== 'dormant') ||
        encounters
          .getActiveAgents()
          .some(
            (a) =>
              a.lastSnapshot.hp > 0 &&
              (a.lastSnapshot.state === 'active' ||
                distXZ(a.position, heroPostPos) <= tuning.ai.awarenessRadiusM),
          );
      if (!stillInCombat) {
        const tierToApply = pendingQualityTier;
        pendingQualityTier = null;
        applyShadowQualityTier(tierToApply);
      }
    }

    prevPlayerSnapshot = sm.getSnapshot();
    pushRuntimeHudSnapshot();
    runtime.recordSimTickMs(performance.now() - simStart);
  };

  // Wrap session.commands with engine/world synchronization
  const baseCommands = session.commands;
  const wrappedCommands: GameUiCommandHandler = {
    async newJourney(confirmed = false): Promise<boolean> {
      unlockAudioGesture();
      suppressQuestUpdateSfx = true;
      let started = false;
      try {
        started = await Promise.resolve(baseCommands.newJourney(confirmed));
      } finally {
        if (started) {
          seedQuestProgressTracker(session.getSnapshot());
        }
        suppressQuestUpdateSfx = false;
      }
      if (!started) {
        return false;
      }
      pendingDeathTriggered = false;
      consecutiveUnmitigatedHits = 0;
      const startShrine = shrines.getActiveCheckpoint();
      syncCombatStatsFromProgression(false);
      playerHp = sm.getSnapshot().maxHp;
      hpTrailPct = 100;
      sm.resetOnShrineRest();
      playerPoise.reset();
      flaskHeal.refillAll();
      flaskHeal.interrupt();
      emberShield.clear();
      lockOn.clearLock();
      camera.setFollowDistanceOverride(null);
      boss = createFreshBossStateMachine();
      bossRewardHandled = false;
      bossCursePulseFiredForAttack = false;
      bossDeathTimeSec = 0;
      bossLoopTimeSec = 0;
      bossPrevPhase = 1;
      bossPrevState = 'dormant';
      bossPrevClipId = 'boss-idle';
      bossVfx.setSealActive(false);
      bossVfx.hideCurseRingTelegraph();
      syncBossResidentState(chunkManager.getLoadedChunkIds());
      syncRespawnedEnemyCollidersAndVisuals();
      lastOutcome = null;
      droppedMs = 0;
      clock.resetAccumulator();
      lastFrameTimestamp = performance.now();

      await moveHeroToCheckpointAndSync(startShrine);
      pushRuntimeHudSnapshot('A new journey begins in the Ashen March.');
      return true;
    },

    async continueJourney(): Promise<boolean> {
      unlockAudioGesture();
      suppressQuestUpdateSfx = true;
      let ok = false;
      try {
        ok = await baseCommands.continueJourney();
      } finally {
        if (ok) {
          seedQuestProgressTracker(session.getSnapshot());
        }
        suppressQuestUpdateSfx = false;
      }
      if (!ok) {
        return false;
      }
      pendingDeathTriggered = false;
      consecutiveUnmitigatedHits = 0;
      syncCombatStatsFromProgression(false);
      playerHp = sm.getSnapshot().maxHp;
      hpTrailPct = 100;
      sm.resetOnShrineRest();
      playerPoise.reset();
      flaskHeal.setFlaskCharges(inventory.getOwnedQuantity('flask-ember'));
      flaskHeal.interrupt();
      emberShield.clear();
      lockOn.clearLock();
      camera.setFollowDistanceOverride(null);
      boss = createFreshBossStateMachine();
      bossCursePulseFiredForAttack = false;
      if (quests.isBossDefeated() || encounters.exportState().bossDefeated) {
        boss.restoreDefeated(true);
        bossRewardHandled = true;
      } else {
        bossRewardHandled = false;
      }
      bossDeathTimeSec = 0;
      bossLoopTimeSec = 0;
      bossVfx.setSealActive(false);
      bossVfx.hideCurseRingTelegraph();
      syncBossResidentState(chunkManager.getLoadedChunkIds());
      syncRespawnedEnemyCollidersAndVisuals();
      lastOutcome = null;
      droppedMs = 0;
      clock.resetAccumulator();
      lastFrameTimestamp = performance.now();

      applySettingsToEngine(session.getSnapshot().settings.draft, false);
      const activeShrine = shrines.getActiveCheckpoint();
      await moveHeroToCheckpointAndSync(activeShrine);
      pushRuntimeHudSnapshot(`Resumed at ${activeShrine.name}.`);
      return true;
    },

    openSettings(from: 'main-menu' | 'pause'): void {
      inputManager.clearAll();
      inputManager.exitPointerLock();
      baseCommands.openSettings(from);
    },

    openScreen(screen: GameScreenId): void {
      if (screen !== 'hud') {
        inputManager.clearAll();
        inputManager.exitPointerLock();
      } else {
        lastFrameTimestamp = performance.now();
        clock.resetAccumulator();
      }
      baseCommands.openScreen(screen);
    },

    goBackOneLevel(): void {
      baseCommands.goBackOneLevel();
      if (!session.getSnapshot().simulationFrozen) {
        lastFrameTimestamp = performance.now();
        clock.resetAccumulator();
      }
    },

    resumeGameplay(): void {
      lastFrameTimestamp = performance.now();
      clock.resetAccumulator();
      unlockAudioGesture();
      void audio.resume();
      baseCommands.resumeGameplay();
    },

    equipOrUseItem(itemId: string): boolean {
      const ok = baseCommands.equipOrUseItem(itemId);
      if (!ok) return false;
      syncCombatStatsFromProgression(true);
      if (itemId === 'balm-ash' || itemId === 'flask-ember') {
        const derived = progression.getDerivedStats(inventory.getEquipmentModifiers());
        const passives = progression.getSkillPassiveEffects();
        const def = inventory.getItemDefinition(itemId);
        const healAmt = (def?.modifiers.healAmount ?? 25) + passives.healAmountFlat;
        playerHp = Math.min(derived.maxHp, playerHp + healAmt);
        onboarding.observe({ healPerformed: true });
        combatVfx.spawnHealPulse(locomotion.getState().position);
        audio.playSfx('heal-flask', 0.85);
      } else {
        audio.playSfx('ui-click', 0.75);
      }
      pushRuntimeHudSnapshot();
      return true;
    },

    unequipSlot(slot): boolean {
      const ok = baseCommands.unequipSlot(slot);
      if (ok) {
        syncCombatStatsFromProgression(true);
        audio.playSfx('ui-click', 0.7);
        pushRuntimeHudSnapshot();
      }
      return ok;
    },

    levelUpAttribute(attr): boolean {
      const ok = baseCommands.levelUpAttribute(attr);
      if (ok) {
        syncCombatStatsFromProgression(false);
        if (attr === 'vit') {
          playerHp = Math.min(sm.getSnapshot().maxHp, playerHp + tuning.hero.hpPerVit);
        }
        audio.playSfx('shrine-rest', 0.75);
        pushRuntimeHudSnapshot();
      }
      return ok;
    },

    unlockSkillNode(nodeId): boolean {
      const ok = baseCommands.unlockSkillNode(nodeId);
      if (ok) {
        syncCombatStatsFromProgression(true);
        audio.playSfx('parry-perfect', 0.75);
        pushRuntimeHudSnapshot();
      }
      return ok;
    },

    smithUpgradeWeapon(): boolean {
      const ok = baseCommands.smithUpgradeWeapon();
      if (ok) {
        syncCombatStatsFromProgression(true);
        audio.playSfx('parry-normal', 0.9);
        pushRuntimeHudSnapshot();
      }
      return ok;
    },

    async shrineRest(): Promise<boolean> {
      const ok = await baseCommands.shrineRest();
      consecutiveUnmitigatedHits = 0;
      syncCombatStatsFromProgression(false);
      playerHp = sm.getSnapshot().maxHp;
      hpTrailPct = 100;
      sm.resetOnShrineRest();
      playerPoise.reset();
      flaskHeal.refillAll();
      emberShield.clear();
      syncRespawnedEnemyCollidersAndVisuals();
      syncAllLoadedChunkVisuals();
      onboarding.observe({ shrineRested: true });
      combatVfx.spawnHealPulse(locomotion.getState().position);
      audio.playSfx('shrine-rest', 0.9);
      frozenFrameNeedsRender = true;
      pushRuntimeHudSnapshot();
      return ok;
    },

    shrineFastTravel(shrineId: string): boolean {
      const ok = baseCommands.shrineFastTravel(shrineId);
      if (ok) {
        const dest = shrines.getShrine(shrineId);
        if (dest) {
          void moveHeroToCheckpointAndSync(dest);
        }
      }
      return ok;
    },

    dialogueNext(): void {
      audio.playSfx('ui-click', 0.65);
      baseCommands.dialogueNext();
    },

    dialogueLeave(): void {
      audio.playSfx('ui-click', 0.65);
      baseCommands.dialogueLeave();
      if (!session.getSnapshot().simulationFrozen) {
        lastFrameTimestamp = performance.now();
        clock.resetAccumulator();
      }
    },

    async respawnAtShrine(): Promise<boolean> {
      const ok = await baseCommands.respawnAtShrine();
      if (!ok) return false;
      pendingDeathTriggered = false;
      consecutiveUnmitigatedHits = 0;
      syncCombatStatsFromProgression(false);
      playerHp = sm.getSnapshot().maxHp;
      hpTrailPct = 100;
      sm.resetOnShrineRest();
      playerPoise.reset();
      inventory.refillFlask();
      flaskHeal.refillAll();
      flaskHeal.interrupt();
      emberShield.clear();
      lockOn.clearLock();
      camera.setFollowDistanceOverride(null);
      encounters.respawnAfterRest();
      syncRespawnedEnemyCollidersAndVisuals();
      bossVfx.setSealActive(false);
      bossVfx.hideCurseRingTelegraph();
      bossCursePulseFiredForAttack = false;
      if (!boss.getSnapshot().defeated) {
        boss.resetForRetry();
        bossLoopTimeSec = 0;
        bossPrevPhase = 1;
        bossPrevState = 'dormant';
        bossPrevClipId = 'boss-idle';
        bossAsset?.setPhaseVisual(1);
        if (bossColliderActive) {
          physics.teleportCharacter(BOSS_ENTITY_ID, BOSS_SPAWN_POS);
        }
      }
      const checkpoint = shrines.getActiveCheckpoint();
      await moveHeroToCheckpointAndSync(checkpoint);
      lastFrameTimestamp = performance.now();
      clock.resetAccumulator();
      pushRuntimeHudSnapshot(`Respawned at ${checkpoint.name}.`);
      return true;
    },

    async returnToMainMenu(saveFirst = false): Promise<boolean> {
      inputManager.clearAll();
      inputManager.exitPointerLock();
      return baseCommands.returnToMainMenu(saveFirst);
    },

    updateSettingsDraft(patch): void {
      baseCommands.updateSettingsDraft(patch);
    },

    async applySettings(): Promise<boolean> {
      const ok = await baseCommands.applySettings();
      if (ok) {
        const snap = session.getSnapshot();
        applySettingsToEngine(snap.settings.draft, !snap.pause.canSaveAndQuit);
      }
      return ok;
    },

    resetSettingsToDefault(): void {
      baseCommands.resetSettingsToDefault();
    },

    async retryLastFailed(): Promise<boolean> {
      return baseCommands.retryLastFailed();
    },

    dismissError(): void {
      baseCommands.dismissError();
    },

    toggleObjectiveLog(): void {
      baseCommands.toggleObjectiveLog();
    },

    ...(baseCommands.continueAfterCompletion
      ? {
          continueAfterCompletion: () => {
            lastFrameTimestamp = performance.now();
            clock.resetAccumulator();
            void audio.resume();
            baseCommands.continueAfterCompletion?.();
          },
        }
      : {}),
    ...(baseCommands.setInventoryTab ? { setInventoryTab: baseCommands.setInventoryTab } : {}),
    ...(baseCommands.selectInventoryItem
      ? { selectInventoryItem: baseCommands.selectInventoryItem }
      : {}),
    ...(baseCommands.selectSkillNode ? { selectSkillNode: baseCommands.selectSkillNode } : {}),
    ...(baseCommands.setQuestFilter ? { setQuestFilter: baseCommands.setQuestFilter } : {}),
    ...(baseCommands.selectQuest ? { selectQuest: baseCommands.selectQuest } : {}),
    ...(baseCommands.dismissOnboardingPrompt
      ? { dismissOnboardingPrompt: baseCommands.dismissOnboardingPrompt }
      : {}),
  };

  // Input / Audio / Blur Listeners
  const onCanvasPointerDown = (): void => {
    if (disposed) return;
    unlockAudioGesture();
    if (session.getSnapshot().screen === 'hud') {
      canvas.focus({ preventScroll: true });
      inputManager.requestPointerLock();
    }
  };
  const onWindowKeyDown = (event: KeyboardEvent): void => {
    if (disposed || event.defaultPrevented || isEditableOrFormTarget(event.target)) return;
    unlockAudioGesture();
    const snap = session.getSnapshot();
    const screen = snap.screen;

    if (screen === 'hud' && !snap.errorModal) {
      if (event.code === 'Escape') {
        event.preventDefault();
        inputManager.clearAll();
        inputManager.exitPointerLock();
        wrappedCommands.openScreen('pause');
        return;
      }
      if (event.code === 'KeyB' && !inputManager.tracker.isBoundCode('KeyB')) {
        if (wrappedCommands.equipOrUseItem('balm-ash')) {
          event.preventDefault();
        }
        return;
      }
      if (event.code === 'KeyC' && !inputManager.tracker.isBoundCode('KeyC')) {
        event.preventDefault();
        wrappedCommands.openScreen('character-skills');
        return;
      }
      return;
    }

    if (
      screen === 'inventory' ||
      screen === 'character-skills' ||
      screen === 'quests' ||
      screen === 'map'
    ) {
      const mappedScreen = SCREEN_CLOSE_BY_KEY[event.code];
      if (mappedScreen && mappedScreen === screen) {
        event.preventDefault();
        wrappedCommands.goBackOneLevel();
      }
    }
  };
  const onBlurPause = (): void => {
    if (disposed) return;
    inputManager.clearAll();
    inputManager.exitPointerLock();
    if (session.getSnapshot().screen === 'hud') {
      void audio.suspend();
      session.setPauseState({
        requiresExplicitResume: true,
        pauseReason: 'window-blur',
      });
    }
  };
  const onVisibilityPause = (): void => {
    if (disposed || !document.hidden) return;
    inputManager.clearAll();
    inputManager.exitPointerLock();
    if (session.getSnapshot().screen === 'hud') {
      void audio.suspend();
      session.setPauseState({
        requiresExplicitResume: true,
        pauseReason: 'tab-hidden',
      });
    }
  };
  const onWindowResize = (): void => {
    frozenFrameNeedsRender = true;
  };

  canvas.addEventListener('pointerdown', onCanvasPointerDown);
  window.addEventListener('keydown', onWindowKeyDown);
  window.addEventListener('blur', onBlurPause);
  window.addEventListener('resize', onWindowResize);
  document.addEventListener('visibilitychange', onVisibilityPause);

  // Metrics & Programmatic Helpers
  const getMetrics = (): AshenGameMetricsSnapshot => {
    const base = runtime.getMetricsSnapshot(lastFrameIntervalMs);
    const streamSnap = streaming.getSnapshot();
    const liveShakeM = reducedMotion
      ? 0
      : Math.max(camera.getLastShakeAmplitudeM(), lastTriggeredShakeM);

    return {
      ...base,
      ackP95Ms: Number(ackTracker.getP95AckLatencyMs().toFixed(3)),
      ackSampleCount: ackTracker.getSampleCount(),
      uniqueSwingViolations,
      lastShakeAmplitudeM: Number(liveShakeM.toFixed(4)),
      vfx: combatVfx.getStats(),
      bossVfx: bossVfx.getStats(),
      audioActiveVoices: audio.getActiveVoiceCount(),
      audioUnlocked: audio.isUnlocked(),
      stepWorldCount: physics.getWorldStepCount(),
      activeChunkId: streamSnap.activeChunkId,
      residentChunkIds: chunkManager.getLoadedChunkIds(),
      loadedChunkCount: chunkManager.getLoadedChunkIds().length,
      activeEnemyMeshes: spawnedVisuals.size,
      droppedMs: Number(droppedMs.toFixed(3)),
      tickCount,
    };
  };

  const setPlayerPosition = async (pos: Vec3, yawRad?: number): Promise<GameUiSnapshot> => {
    if (disposed) return session.getSnapshot();
    const targetChunkId = regionGraph.resolveChunkAtPosition(pos, null);
    const resolvedY = Number.isFinite(pos.y)
      ? pos.y
      : sampleChunkGroundY(targetChunkId, pos.x, pos.z);
    const targetPos: Vec3 = { x: pos.x, y: resolvedY, z: pos.z };

    pendingTeleportResetPos = targetPos;
    pendingTeleportYawRad = yawRad;

    streaming.setActiveChunk(targetChunkId, tickCount);
    const locoState = locomotion.teleport(targetPos, yawRad);
    if (yawRad !== undefined) {
      sm.setFacingYaw(yawRad);
    }
    heroAssembly.hero.root.position.set(
      locoState.position.x,
      locoState.position.y,
      locoState.position.z,
    );
    heroAssembly.hero.root.rotation.y = locoState.yawRad;
    prevHeroPos = { ...locoState.position };
    currentHeroPosForLod = locoState.position;
    camera.update(
      {
        heroPosition: locoState.position,
        lookDeltaYawRad: 0,
        lookDeltaPitchRad: 0,
        lockOnTargetPos: null,
      },
      FIXED_DT_SEC,
    );
    syncWarmLocalLights(locoState.position, targetChunkId);
    syncZoneAtmosphere(targetChunkId, null);
    syncAllCharacterLods();
    await waitForStreamingIdle();
    frozenFrameNeedsRender = true;
    quests.advanceQuestTrigger('reach-zone', targetChunkId, tickCount);
    audio.setAmbience(targetChunkId);
    pushRuntimeHudSnapshot();
    return session.getSnapshot();
  };

  const grantTestCinders = (amount: number): GameUiSnapshot => {
    if (disposed) return session.getSnapshot();
    progression.addCinders(amount);
    pushRuntimeHudSnapshot(`Granted ${amount} Cinders.`);
    return session.getSnapshot();
  };

  const triggerTestDeath = async (): Promise<GameUiSnapshot> => {
    if (disposed) return session.getSnapshot();
    pendingDeathTriggered = true;
    playerHp = 0;
    hpTrailPct = 0;
    sm.triggerDeath();
    bossVfx.setSealActive(false);
    bossVfx.hideCurseRingTelegraph();
    camera.setFollowDistanceOverride(null);
    inputManager.clearAll();
    inputManager.exitPointerLock();
    await session.triggerDeath({
      tick: tickCount,
      zoneId: streaming.getSnapshot().activeChunkId,
      position: locomotion.getState().position,
      deferRespawnSideEffects: true,
    });
    syncPickupAndCindersVisuals(chunkManager.getLoadedChunkIds());
    return session.getSnapshot();
  };

  const interactHelper = async (): Promise<GameUiSnapshot> => {
    if (disposed) return session.getSnapshot();
    handleInteract();
    if (streaming.getSnapshot().inFlightChunkIds.length === 0) {
      scene.render();
    }
    return Promise.resolve(session.getSnapshot());
  };

  const openScreenHelper = (screen: GameScreenId): GameUiSnapshot => {
    if (!disposed) {
      wrappedCommands.openScreen(screen);
    }
    return session.getSnapshot();
  };

  const stepSimulationTicks = (count: number): GameUiSnapshot => {
    if (disposed || session.getSnapshot().simulationFrozen) {
      return session.getSnapshot();
    }
    const safeCount = Math.max(0, Math.min(360, Math.floor(count)));
    let simMs = performance.now();
    for (let i = 0; i < safeCount; i += 1) {
      simMs += FIXED_DT_SEC * 1000;
      stepOneTick(simMs);
    }
    frozenFrameNeedsRender = true;
    return session.getSnapshot();
  };

  const getBossSnapshot = (): BossSnapshot => boss.getSnapshot();

  const engageBossForTest = (): BossSnapshot => {
    if (disposed) return boss.getSnapshot();
    syncBossResidentState(chunkManager.getLoadedChunkIds());
    if (!boss.getSnapshot().defeated) {
      boss.activateEncounter();
      bossVfx.setSealActive(true);
      camera.setFollowDistanceOverride(tuning.camera.bossFollowDistanceM);
      camera.update(
        {
          heroPosition: locomotion.getState().position,
          lookDeltaYawRad: 0,
          lookDeltaPitchRad: 0,
          lockOnTargetPos: null,
          bossArenaActive: true,
        },
        FIXED_DT_SEC,
      );
      stepBossVisual(false);
      frozenFrameNeedsRender = true;
      pushRuntimeHudSnapshot('Entered the Hollow Crypt arena. The Hollow Guard bars your path.');
    }
    return boss.getSnapshot();
  };

  const damageBossForTest = (
    damage: number,
  ): { readonly boss: BossSnapshot; readonly report: BossDamageReport } => {
    const bBefore = boss.getSnapshot();
    const report = boss.applyIncomingDamage(damage, 0, tickCount);
    handleBossDamagePostEffects(
      report,
      { x: bBefore.position.x, y: bBefore.position.y + 1.5, z: bBefore.position.z },
      true,
    );
    stepBossVisual(false);
    frozenFrameNeedsRender = true;
    pushRuntimeHudSnapshot();
    scene.render();
    return { boss: boss.getSnapshot(), report };
  };

  // Finish Boot: refresh save summary & settings, warm initial chunks, transition to 'main-menu'
  session.setBootProgress(80, 'Loading saved expedition & settings...');
  await session.refreshMainMenuFromSave();
  applySettingsToEngine(session.getSnapshot().settings.draft, false);

  await waitForStreamingIdle();
  const bootPos = locomotion.getState().position;
  const bootChunkId = streaming.getSnapshot().activeChunkId;
  currentHeroPosForLod = bootPos;
  syncWarmLocalLights(bootPos, bootChunkId);
  syncZoneAtmosphere(bootChunkId, null);
  syncAllCharacterLods();
  audio.setAmbience(bootChunkId);
  await scene.whenReadyAsync(true);
  scene.render();

  session.setBootProgress(100, 'Ready');
  wrappedCommands.openScreen('main-menu');
  ready = true;

  const controller: AshenCrownGameController = {
    commands: wrappedCommands,
    session,
    runtime,
    audio,
    seed,
    getSnapshot: () => session.getSnapshot(),
    getMetrics,
    setPlayerPosition,
    grantTestCinders,
    triggerTestDeath,
    interact: interactHelper,
    openScreen: openScreenHelper,
    stepSimulationTicks,
    waitForStreamingIdle,
    getBossSnapshot,
    engageBossForTest,
    damageBossForTest,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      ready = false;
      engine.stopRenderLoop();
      canvas.removeEventListener('pointerdown', onCanvasPointerDown);
      window.removeEventListener('keydown', onWindowKeyDown);
      window.removeEventListener('blur', onBlurPause);
      window.removeEventListener('resize', onWindowResize);
      document.removeEventListener('visibilitychange', onVisibilityPause);
      inputManager.dispose();
      audio.dispose();
      if (attachWindowGlobal && typeof window !== 'undefined') {
        delete window.__ASHEN_GAME__;
      }
      streaming.dispose();
      encounters.dispose();
      for (const spawnId of [...spawnedVisuals.keys()]) {
        removeEnemyVisualAndCollider(spawnId);
      }
      if (bossColliderActive) {
        physics.removeCharacter(BOSS_ENTITY_ID);
        bossColliderActive = false;
      }
      if (bossAsset) {
        bossAsset.dispose();
        bossAsset = null;
      }
      bossVfx.dispose();
      physics.unregisterChunkColliders(BOSS_ARENA_SEAL_CHUNK_ID);
      chunkManager.dispose();
      shrineVisuals.clear();
      gateVisuals.clear();
      for (const orb of pickupBeaconMeshes.values()) {
        if (!orb.isDisposed()) orb.dispose(false, false);
      }
      pickupBeaconMeshes.clear();
      if (!pickupBeaconRoot.isDisposed()) pickupBeaconRoot.dispose();
      if (!droppedCindersBeacon.isDisposed()) droppedCindersBeacon.dispose(false, false);
      pickupBeaconMat.dispose(true, false);
      cindersDropMat.dispose(true, false);
      camera.dispose();
      locomotion.dispose();
      combatVfx.dispose();
      heroAssembly.dispose();
      pipeline?.dispose();
      directionalShadowGenerator.dispose();
      directionalKey.dispose();
      skyFill.dispose();
      warmLight0.dispose();
      warmLight1.dispose();
      if (ownedEnvCube) {
        if (scene.environmentTexture === ownedEnvCube) {
          scene.environmentTexture = null;
        }
        ownedEnvCube.dispose();
      }
      physics.dispose();
      if (ownsSaveRepo && 'close' in saveRepo && typeof saveRepo.close === 'function') {
        (saveRepo as { close(): void }).close();
      }
      runtime.dispose();
    },
  };

  if (attachWindowGlobal && typeof window !== 'undefined') {
    window.__ASHEN_GAME__ = {
      get ready() {
        return ready && !disposed;
      },
      commands: wrappedCommands,
      getSnapshot: () => session.getSnapshot(),
      getMetrics,
      setPlayerPosition,
      grantTestCinders,
      triggerTestDeath,
      interact: interactHelper,
      openScreen: openScreenHelper,
      stepSimulationTicks,
      waitForStreamingIdle,
      getBossSnapshot,
      engageBossForTest,
      damageBossForTest,
      dispose: () => controller.dispose(),
    };
  }

  options.onReady?.(controller);

  engine.runRenderLoop(() => {
    if (disposed) return;
    const now = performance.now();
    lastFrameIntervalMs = Math.max(0, now - lastFrameTimestamp);
    lastFrameTimestamp = now;

    const snap = session.getSnapshot();
    if (snap.screen === 'boot' || snap.screen === 'main-menu') {
      clock.resetAccumulator();
      return;
    }

    if (snap.simulationFrozen) {
      clock.resetAccumulator();
      if (frozenFrameNeedsRender && streaming.getSnapshot().inFlightChunkIds.length === 0) {
        scene.render();
        frozenFrameNeedsRender = false;
      }
      return;
    }

    frozenFrameNeedsRender = true;
    const step = clock.advance(lastFrameIntervalMs, false);
    droppedMs += step.droppedMs;
    for (let i = 0; i < step.ticksToRun; i += 1) {
      stepOneTick(now);
    }

    if (streaming.getSnapshot().inFlightChunkIds.length === 0) {
      scene.render();
    }
    if (awaitingRenderAckMs !== null) {
      ackTracker.record(awaitingRenderAckMs, performance.now());
      awaitingRenderAckMs = null;
    }
  });

  return controller;
}
