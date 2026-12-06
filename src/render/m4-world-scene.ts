import type { Camera } from '@babylonjs/core/Cameras/camera';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { ColorCurves } from '@babylonjs/core/Materials/colorCurves';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { RawCubeTexture } from '@babylonjs/core/Materials/Textures/rawCubeTexture';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline';
import '@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent';
import { Scene } from '@babylonjs/core/scene';
import {
  createEnemyHumanoidPoseEvaluator,
  ENEMY_HUMANOID_CLIPS,
} from '../assets/generators/animations/enemy-humanoid-clips';
import { createHoundPoseEvaluator, HOUND_CLIPS } from '../assets/generators/animations/hound-clips';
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
import { createVisibilityController, type PauseReason } from '../core/clock/visibility-controller';
import { createEventQueue } from '../core/events/game-events';
import { createBrowserInputManager } from '../core/input/input-manager';
import { CollisionMask, type Vec3 } from '../core/physics/physics-port';
import { loadValidatedData, type AttackDefinition } from '../data';
import type { EnemyAiState } from '../game/ai/ai-port';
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
import { createPlayerLocomotion, type LocomotionGait } from '../game/player/locomotion';
import {
  createEncounterDirector,
  type ActiveEncounterAgent,
  type ChunkEncounterPlacementCount,
} from '../game/world/encounter-director';
import { createOnboardingPromptStateMachine } from '../game/world/onboarding-prompts';
import { createRegionGraph, createRegionStreamingCoordinator } from '../game/world/region-graph';
import { createShortcutController } from '../game/world/shortcuts';
import { createShrineController } from '../game/world/shrines';
import { createCombatAnimator } from './animation/combat-animator';
import { createThirdPersonCamera } from './camera/third-person-camera';
import {
  createBabylonEngineRuntime,
  type BabylonEngineRuntime,
  type EngineMetricsSnapshot,
  type RendererInfo,
} from './engine/babylon-engine';
import { createHavokPhysicsAdapter } from './physics/havok-physics-adapter';
import type { QualityTierId } from './quality/quality-tier';
import { createCombatVfx, type CombatVfxStats, type ImpactSparkKind } from './vfx/combat-vfx';
import { createChunkManager, type ChunkManagerResourceStats } from './world/chunk-manager';
import { buildChunkBaselineColliders, sampleChunkGroundY } from './world/chunk-seam-colliders';

export type M4ProgrammaticAction =
  | 'lightAttack'
  | 'heavyAttack'
  | 'dodge'
  | 'parry'
  | 'guardStart'
  | 'guardEnd'
  | 'skill1'
  | 'skill2'
  | 'heal'
  | 'lockOn';

export type M4SpawnPreset = 'hearth' | 'village' | 'woods' | 'chapel' | 'crypt';

export interface M4HudSnapshot {
  readonly paused: boolean;
  readonly requiresExplicitResume: boolean;
  readonly pauseReason: PauseReason | null;
  readonly reducedMotion: boolean;
  readonly hp: number;
  readonly maxHp: number;
  readonly stamina: number;
  readonly maxStamina: number;
  readonly resonance: number;
  readonly maxResonance: number;
  readonly flaskCharges: number;
  readonly maxFlaskCharges: number;
  readonly cinders: number;
  readonly emberShieldActive: boolean;
  readonly emberShieldAbsorb: number;
  readonly combatState: string;
  readonly gait: LocomotionGait;
  readonly lockedTargetId: string | null;
  readonly activeChunkId: string;
  readonly activeChunkName: string;
  readonly residentChunkCount: number;
  readonly unlockedShrinesCount: number;
  readonly totalShrines: number;
  readonly openedShortcutsCount: number;
  readonly totalShortcuts: number;
  readonly aliveEncounterCount: number;
  readonly interactPrompt: string | null;
  readonly onboardingPrompt: string | null;
  readonly lastOutcome: string | null;
}

export interface M4HeroSnapshot extends CombatActorSnapshot {
  readonly cinders: number;
  readonly position: Vec3;
  readonly gait: LocomotionGait;
  readonly speedMps: number;
  readonly flaskCharges: number;
  readonly maxFlaskCharges: number;
  readonly emberShieldActive: boolean;
  readonly emberShieldAbsorbRemaining: number;
  readonly lockedTargetId: string | null;
  readonly lastOutcome: string | null;
}

export interface M4ResourceSnapshot {
  readonly babylonMeshes: number;
  readonly babylonGeometries: number;
  readonly babylonMaterials: number;
  readonly babylonTextures: number;
  readonly babylonLights: number;
  readonly babylonParticleSystems: number;
  readonly chunkStats: ChunkManagerResourceStats;
  readonly activeChunkId: string;
  readonly residentChunkIds: readonly string[];
  readonly loadedChunkCount: number;
  readonly activeEnemyMeshes: number;
  readonly unlockedShrineIds: readonly string[];
  readonly openedShortcutIds: readonly string[];
  readonly chunkPlacementCounts: Readonly<Record<string, ChunkEncounterPlacementCount>>;
}

export interface M4MetricsSnapshot extends EngineMetricsSnapshot {
  readonly ackP95Ms: number;
  readonly ackSampleCount: number;
  readonly uniqueSwingViolations: number;
  readonly lastShakeAmplitudeM: number;
  readonly vfx: CombatVfxStats;
  readonly audioActiveVoices: number;
  readonly audioUnlocked: boolean;
  readonly stepWorldCount: number;
  readonly activeChunkId: string;
  readonly residentChunkIds: readonly string[];
  readonly loadedChunkCount: number;
  readonly failedChunkIds: readonly string[];
  readonly activeEnemyMeshes: number;
  readonly unlockedShrineIds: readonly string[];
  readonly openedShortcutIds: readonly string[];
  readonly droppedMs: number;
}

export interface M4WorldSnapshot {
  readonly ready: boolean;
  readonly seed: number;
  readonly tier: QualityTierId;
  readonly tickCount: number;
  readonly physicsEnabledInScene: boolean;
  readonly reducedMotion: boolean;
  readonly activeChunkId: string;
  readonly residentChunkIds: readonly string[];
  readonly loadedChunkCount: number;
  readonly hero: M4HeroSnapshot;
  readonly renderer: RendererInfo;
  readonly metrics: M4MetricsSnapshot;
  readonly resources: M4ResourceSnapshot;
}

export interface M4WindowGlobal extends M4WorldSnapshot {
  teleportPlayer(pos: Vec3, yawRad?: number): M4WorldSnapshot;
  waitForStreamingIdle(timeoutMs?: number): Promise<M4WorldSnapshot>;
  interact(): M4WorldSnapshot;
  performAction(action: M4ProgrammaticAction): M4WorldSnapshot;
  stepSimulationTicks(count: number): M4WorldSnapshot;
  setCameraPreset(yawRad: number, pitchDeg: number): M4WorldSnapshot;
  getMetrics(): M4MetricsSnapshot;
  getResourceSnapshot(): M4ResourceSnapshot;
  injectChunkFailure(chunkId: string, reason: string | null): M4WorldSnapshot;
  retryChunk(chunkId: string): Promise<M4WorldSnapshot>;
  resumeFromPause(): boolean;
  toggleReducedMotion(): M4WorldSnapshot;
  setQualityTier(tier: QualityTierId): M4WorldSnapshot;
  getSnapshot(): M4WorldSnapshot;
}

declare global {
  interface Window {
    __ASHEN_M4__?: M4WindowGlobal;
  }
}

export interface M4WorldSceneOptions {
  readonly seed?: number;
  readonly tier?: QualityTierId;
  readonly reducedMotion?: boolean;
  readonly spawnPreset?: M4SpawnPreset;
  readonly attachWindowGlobal?: boolean;
  readonly onHudSnapshot?: (snapshot: M4HudSnapshot) => void;
}

export interface M4WorldSceneController {
  readonly runtime: BabylonEngineRuntime;
  readonly audio: WebAudioEngine;
  readonly seed: number;
  getSnapshot(): M4WorldSnapshot;
  teleportPlayer(pos: Vec3, yawRad?: number): M4WorldSnapshot;
  waitForStreamingIdle(timeoutMs?: number): Promise<M4WorldSnapshot>;
  interact(): M4WorldSnapshot;
  performAction(action: M4ProgrammaticAction): M4WorldSnapshot;
  stepSimulationTicks(count: number): M4WorldSnapshot;
  setCameraPreset(yawRad: number, pitchDeg: number): M4WorldSnapshot;
  getMetrics(): M4MetricsSnapshot;
  getResourceSnapshot(): M4ResourceSnapshot;
  injectChunkFailure(chunkId: string, reason: string | null): M4WorldSnapshot;
  retryChunk(chunkId: string): Promise<M4WorldSnapshot>;
  resumeFromPause(): boolean;
  toggleReducedMotion(): M4WorldSnapshot;
  setReducedMotion(enabled: boolean): M4WorldSnapshot;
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
  readonly humanoidAsset?: GeneratedEnemyMeshAsset;
  readonly houndAsset?: GeneratedHoundMeshAsset;
  readonly houndRig?: BabylonHoundRig;
}

const HUD_EMIT_MIN_INTERVAL_MS = 50;
const INTERACT_RADIUS_M = 2.8;
const PLAYER_POISE_THRESHOLD = 45;
const FOG_NEAR_START_M = 8;
const FOG_FAR_END_M = 84;
const MAX_VIGNETTE_WEIGHT = 0.15;

function roundVec3(v: Vec3): Vec3 {
  return {
    x: Number(v.x.toFixed(4)),
    y: Number(v.y.toFixed(4)),
    z: Number(v.z.toFixed(4)),
  };
}

function dist3D(a: Vec3, b: Vec3): number {
  return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
}

function distXZ(a: Vec3, b: Vec3): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

function resolveInitialSpawn(preset: M4SpawnPreset | undefined): {
  readonly chunkId: string;
  readonly pos: Vec3;
  readonly yawRad: number;
} {
  if (preset === 'village') {
    return { chunkId: 'subzone-village', pos: { x: 20, y: 0, z: -12 }, yawRad: 0.4 };
  }
  if (preset === 'woods') {
    return { chunkId: 'subzone-woods', pos: { x: 76, y: 0, z: 2 }, yawRad: 0 };
  }
  if (preset === 'chapel') {
    return { chunkId: 'subzone-chapel', pos: { x: 70, y: 0, z: 44 }, yawRad: 0.7 };
  }
  if (preset === 'crypt') {
    return { chunkId: 'dungeon-crypt', pos: { x: 40, y: -4, z: 54 }, yawRad: -Math.PI / 2 };
  }
  // Default 'hearth': frames shrine-hearth and all 3 hub NPCs
  return { chunkId: 'hub-last-hearth', pos: { x: 0, y: 0, z: -5.5 }, yawRad: 0 };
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

export async function createM4WorldScene(
  canvas: HTMLCanvasElement,
  options: M4WorldSceneOptions = {},
): Promise<M4WorldSceneController> {
  const seed = (options.seed ?? 1337) >>> 0;
  let currentTier: QualityTierId = options.tier ?? 'high';
  let reducedMotion = Boolean(options.reducedMotion);
  const attachWindowGlobal = options.attachWindowGlobal ?? true;

  const bundle = loadValidatedData().bundle;
  const tuning = bundle.combatTuning;
  const region = bundle.region;
  const eventQueue = createEventQueue(128);

  canvas.tabIndex = 0;

  const runtime = await createBabylonEngineRuntime(canvas, {
    tier: currentTier,
    gravityY: -9.81,
  });
  const { engine, scene } = runtime;
  const physics = createHavokPhysicsAdapter(scene);

  // 1. Dark-fantasy 3-band backdrop, linear fog, ACES, single shadowed key + sky fill (no local shadow generators)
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
    'ac-m4-moon-key',
    new Vector3(-0.46, -0.74, 0.48).normalize(),
    scene,
  );
  directionalKey.position = new Vector3(14, 22, -6);
  directionalKey.diffuse = new Color3(0.73, 0.8, 0.89);
  directionalKey.specular = new Color3(0.86, 0.89, 0.93);
  directionalKey.intensity = 1.9;
  directionalKey.shadowMinZ = 1;
  directionalKey.shadowMaxZ = 65;

  const skyFill = new HemisphericLight('ac-m4-sky-fill', new Vector3(0, 1, 0), scene);
  skyFill.diffuse = new Color3(0.36, 0.44, 0.54);
  skyFill.groundColor = new Color3(0.05, 0.06, 0.07);
  skyFill.intensity = 0.52;

  // Persistent <= 2 unshadowed warm local lights (prevents PBR shader recompiles across chunk streaming)
  const warmLight0 = new PointLight('ac-m4-warm-light-0', new Vector3(0, 2.2, 0), scene);
  warmLight0.diffuse = new Color3(1.0, 0.67, 0.36);
  warmLight0.specular = Color3.FromHexString(ASHEN_PALETTE.ember500);
  warmLight0.intensity = 8.5;
  warmLight0.range = 15.0;

  const warmLight1 = new PointLight('ac-m4-warm-light-1', new Vector3(5.0, 1.8, -2.0), scene);
  warmLight1.diffuse = new Color3(1.0, 0.65, 0.34);
  warmLight1.specular = Color3.FromHexString(ASHEN_PALETTE.ember500);
  warmLight1.intensity = 7.0;
  warmLight1.range = 14.0;

  // 2. Hero setup
  const initialSpawn = resolveInitialSpawn(options.spawnPreset);
  const heroEntityId = tuning.hero.id;
  const heroAssembly = createHeroTurntable(scene, {
    entityId: heroEntityId,
    setupLighting: false,
    createPlinth: false,
    initialPoseClip: 'idle',
    initialPoseTime: 0,
  });
  heroAssembly.hero.root.position.set(initialSpawn.pos.x, initialSpawn.pos.y, initialSpawn.pos.z);
  heroAssembly.hero.root.rotation.y = initialSpawn.yawRad;

  const heroShadowCasters: AbstractMesh[] = [
    heroAssembly.hero.lods[0],
    heroAssembly.sword.lods[0],
    heroAssembly.shield.lods[0],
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
  configureShadowGenerator(directionalShadowGenerator);

  const locomotion = createPlayerLocomotion({
    physics,
    entityId: heroEntityId,
    initialPosition: initialSpawn.pos,
    initialYawRad: initialSpawn.yawRad,
    tuning,
  });

  const lockOn = createLockOnController(physics, { tuning });
  const camera = createThirdPersonCamera(scene, physics, {
    name: 'm4-third-person-camera',
    tuning,
    initialHeroPos: initialSpawn.pos,
    initialYawRad: initialSpawn.yawRad,
    initialPitchDeg: 14,
    reducedMotion,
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
  const attachPipelineCamera = (cam: Camera): void => {
    if (!hasRenderingCanvas || !scene.postProcessRenderPipelineManager) return;
    if (!pipeline) {
      pipeline = new DefaultRenderingPipeline('ac-m4-pipeline', true, scene, [cam]);
      syncPipeline();
    }
  };
  attachPipelineCamera(camera.camera);

  const sm = createCombatStateMachine({
    entityId: heroEntityId,
    attacks: bundle.attacks,
    skills: bundle.skills,
    items: bundle.items,
    tuning,
    initialStats: {
      vit: 0,
      end: 0,
      str: 0,
      will: 0,
      weaponUpgradeLevel: 0,
      unlockedSkills: ['ashen-strike', 'ember-shield'],
    },
    initialYawRad: initialSpawn.yawRad,
  });
  sm.grantResonance(60);

  let playerHp = sm.getSnapshot().maxHp;
  let playerCinders = 0;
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
    tier: currentTier,
    reducedMotion,
    namePrefix: 'm4-combat-vfx',
  });
  const audio = createWebAudioEngine();

  // 3. World Controllers: Region Graph, Shrines, Shortcuts, Onboarding
  const regionGraph = createRegionGraph(region);
  const shrines = createShrineController({ region, eventQueue });
  const shortcuts = createShortcutController({ region, eventQueue });
  const onboarding = createOnboardingPromptStateMachine();
  const inspectedLandmarkIds = new Set<string>();

  const shrineVisuals = new Map<string, ShrineVisualHandle>();
  const gateVisuals = new Map<string, ShortcutGateVisualHandle>();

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
      } else {
        warmLight1.position.set(42.0, -2.2, 54.0);
        warmLight1.intensity = 6.5;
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

  // 4. Shared Enemy Pose Evaluators & Spawned Visual Registry
  const soldierEvaluator: PoseEvaluator = createEnemyHumanoidPoseEvaluator(SOLDIER_RIG_DEF);
  const eliteEvaluator: PoseEvaluator = createEnemyHumanoidPoseEvaluator(ELITE_RIG_DEF);
  const houndEvaluator: HoundPoseEvaluator = createHoundPoseEvaluator();
  const spawnedVisuals = new Map<string, SpawnedEnemyVisual>();

  const getEvaluatorForEnemy = (enemyId: RegularEnemyProfileId): PoseEvaluator =>
    enemyId === 'fallen-knight' ? eliteEvaluator : soldierEvaluator;

  const spawnEnemyVisualAndCollider = (agent: ActiveEncounterAgent): void => {
    if (spawnedVisuals.has(agent.spawnId)) {
      return;
    }
    const groundY = sampleChunkGroundY(agent.chunkId, agent.position.x, agent.position.z);
    const spawnPos: Vec3 = {
      x: agent.position.x,
      y: Number.isFinite(agent.position.y) ? agent.position.y : groundY,
      z: agent.position.z,
    };

    physics.createCharacter(
      agent.spawnId,
      spawnPos,
      agent.enemyDef.radiusM,
      agent.enemyDef.heightM,
      'enemy',
      CollisionMask.ENVIRONMENT | CollisionMask.PLAYER,
    );

    if (agent.enemyId === 'ash-hound') {
      const houndAsset = createAshHoundMesh(scene, {
        seed: 2002 + agent.spawnId.length,
        textureSize: 128,
        namePrefix: `m4-${agent.spawnId}`,
      });
      const houndRig = createBabylonHoundRig(scene, `m4-${agent.spawnId}-rig`);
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
        houndAsset,
        houndRig,
      });
    } else {
      const humanoidAsset =
        agent.enemyId === 'fallen-knight'
          ? createFallenKnightAsset(scene, {
              seed: 2003 + agent.spawnId.length,
              textureSize: 128,
              namePrefix: `m4-${agent.spawnId}`,
            })
          : createHollowSoldierAsset(scene, {
              seed: 2001 + agent.spawnId.length,
              textureSize: 128,
              namePrefix: `m4-${agent.spawnId}`,
            });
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
    physics.removeCharacter(spawnId);
  };

  const encounterDirector = createEncounterDirector({
    region,
    enemies: bundle.enemies,
    attacks: bundle.attacks,
    tuning,
    seed,
    onChunkSpawnAdded: (agent) => {
      spawnEnemyVisualAndCollider(agent);
    },
    onChunkSpawnRemoved: (spawnId) => {
      removeEnemyVisualAndCollider(spawnId);
    },
  });

  // 5. ChunkManager + 5 procedural builders + RegionStreamingCoordinator
  let disposed = false;
  let hudEmitterReady = false;
  let windowGlobalReady = false;
  let pendingTeleportResetPos: Vec3 | null = null;
  let pendingTeleportYawRad: number | undefined;
  let tickCount = 0;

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
        encounterDirector.syncResidentChunks(chunkManager.getLoadedChunkIds());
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
        encounterDirector.syncResidentChunks(chunkManager.getLoadedChunkIds());
      }
      if (hudEmitterReady) {
        emitHudIfNeeded(true);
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
    initialChunkId: initialSpawn.chunkId,
  });

  // 6. Telemetry, Input & Visibility Control
  let droppedMs = 0;
  let lastFrameIntervalMs = 0;
  let lastFrameTimestamp = performance.now();
  let lastHudEmitMs = -HUD_EMIT_MIN_INTERVAL_MS;
  let lastHudKey = '';
  let uniqueSwingViolations = 0;
  let lastTriggeredShakeM = 0;
  let lastOutcome: string | null = null;
  let prevPlayerSnapshot: CombatActorSnapshot = sm.getSnapshot();
  let prevHeroPos: Vec3 = { ...initialSpawn.pos };
  let programmaticGuardHeld = false;
  let pendingSyntheticActions: Partial<
    Record<
      'lightAttack' | 'heavyAttack' | 'dodge' | 'parry' | 'skill1' | 'skill2' | 'heal' | 'interact',
      boolean
    >
  > = {};
  let pendingActionInputMs: number | null = null;
  let awaitingRenderAckMs: number | null = null;

  const trackedSwingHits = new Map<string, Set<string>>();
  const clock = createSimulationClock();
  const inputManager = createBrowserInputManager(canvas, {
    onPointerLockChange: (locked) => {
      if (!locked) {
        inputManager.clearAll();
      }
    },
  });

  const findNearbyInteractablePrompt = (
    playerPos: Vec3,
  ): {
    readonly prompt: string | null;
    readonly kind: 'shrine' | 'shortcut' | 'landmark' | 'npc' | null;
    readonly id: string | null;
  } => {
    const shrine = shrines.findInteractableShrine(playerPos);
    if (shrine) {
      return {
        prompt: `[E] Rest at ${shrine.name}`,
        kind: 'shrine',
        id: shrine.id,
      };
    }

    const shortcut = shortcuts.findInteractableShortcut(playerPos);
    if (shortcut) {
      if (shortcuts.isShortcutOpen(shortcut.id)) {
        return { prompt: `${shortcut.name} (Opened)`, kind: null, id: null };
      }
      const canOpen = shortcuts.isOnUnlockSide(shortcut.id, playerPos);
      return {
        prompt: canOpen ? `[E] Open ${shortcut.name}` : `${shortcut.name} (Locked from this side)`,
        kind: 'shortcut',
        id: shortcut.id,
      };
    }

    for (const lm of region.landmarks) {
      if (!lm.inspectable) continue;
      if (dist3D(playerPos, lm.position) <= INTERACT_RADIUS_M) {
        return {
          prompt: `[E] Inspect ${lm.name}`,
          kind: 'landmark',
          id: lm.id,
        };
      }
    }

    for (const npc of bundle.npcs.npcs) {
      if (dist3D(playerPos, npc.position) <= INTERACT_RADIUS_M) {
        return {
          prompt: `[E] Speak to ${npc.name}`,
          kind: 'npc',
          id: npc.id,
        };
      }
    }

    return { prompt: null, kind: null, id: null };
  };

  const buildHudSnapshot = (): M4HudSnapshot => {
    const vis = visibilityController.getState();
    const snap = sm.getSnapshot();
    const loco = locomotion.getState();
    const lock = lockOn.getState();
    const shieldState = emberShield.getState();
    const healState = flaskHeal.getState();
    const streamSnap = streaming.getSnapshot();
    const activeChunkDef = regionGraph.getChunk(streamSnap.activeChunkId);
    const interactInfo = findNearbyInteractablePrompt(loco.position);
    const obSnap = onboarding.exportSnapshot();

    return {
      paused: vis.paused,
      requiresExplicitResume: vis.requiresExplicitResume,
      pauseReason: vis.lastPauseReason,
      reducedMotion,
      hp: playerHp,
      maxHp: snap.maxHp,
      stamina: Math.round(snap.stamina),
      maxStamina: snap.maxStamina,
      resonance: Math.round(snap.resonance),
      maxResonance: snap.maxResonance,
      flaskCharges: healState.flaskCharges,
      maxFlaskCharges: healState.maxFlaskCharges,
      cinders: playerCinders,
      emberShieldActive: shieldState.active,
      emberShieldAbsorb: Math.round(shieldState.absorbRemaining),
      combatState: snap.state,
      gait: loco.gait,
      lockedTargetId: lock.targetId,
      activeChunkId: streamSnap.activeChunkId,
      activeChunkName: activeChunkDef?.name ?? streamSnap.activeChunkId,
      residentChunkCount: chunkManager.getLoadedChunkIds().length,
      unlockedShrinesCount: shrines.getUnlockedShrineIds().length,
      totalShrines: shrines.getAllShrines().length,
      openedShortcutsCount: shortcuts.getOpenedShortcutIds().length,
      totalShortcuts: shortcuts.getAllShortcuts().length,
      aliveEncounterCount: encounterDirector.getActiveAgents().length,
      interactPrompt: interactInfo.prompt,
      onboardingPrompt: obSnap.visible && obSnap.prompt ? obSnap.prompt.title : null,
      lastOutcome: lastOutcome !== null ? String(lastOutcome) : null,
    };
  };

  const emitHudIfNeeded = (force = false): void => {
    if (!options.onHudSnapshot || disposed) return;
    const now = performance.now();
    const snap = buildHudSnapshot();
    const discreteKey = `${snap.paused}|${snap.requiresExplicitResume}|${snap.reducedMotion}|${snap.hp}|${snap.flaskCharges}|${snap.cinders}|${snap.combatState}|${snap.activeChunkId}|${snap.residentChunkCount}|${snap.unlockedShrinesCount}|${snap.openedShortcutsCount}|${snap.aliveEncounterCount}|${snap.interactPrompt ?? ''}|${snap.lockedTargetId ?? ''}|${snap.lastOutcome ?? ''}`;
    if (!force && discreteKey === lastHudKey && now - lastHudEmitMs < HUD_EMIT_MIN_INTERVAL_MS) {
      return;
    }
    lastHudKey = discreteKey;
    lastHudEmitMs = now;
    options.onHudSnapshot(snap);
  };

  const visibilityController = createVisibilityController({
    clock,
    inputTracker: inputManager.tracker,
    audio,
    onPauseChange: () => {
      if (hudEmitterReady) {
        emitHudIfNeeded(true);
      }
      if (windowGlobalReady) {
        syncWindowGlobal();
      }
    },
  });
  const detachVisibility = visibilityController.attachBrowserListeners(window, document);
  hudEmitterReady = true;

  const unlockAudioGesture = (): void => {
    if (!audio.isUnlocked()) {
      void audio.unlock();
    }
  };
  const onCanvasPointerDown = (): void => {
    if (disposed) return;
    unlockAudioGesture();
    canvas.focus({ preventScroll: true });
    if (!visibilityController.isPaused()) {
      inputManager.requestPointerLock();
    }
  };
  const onWindowKeyDownUnlock = (): void => {
    if (!disposed) {
      unlockAudioGesture();
    }
  };
  canvas.addEventListener('pointerdown', onCanvasPointerDown);
  window.addEventListener('keydown', onWindowKeyDownUnlock);

  const handleInteract = (): void => {
    const playerPos = locomotion.getState().position;
    const shrine = shrines.findInteractableShrine(playerPos);
    if (shrine) {
      const restRes = shrines.restAtShrine(shrine.id, tickCount, playerPos);
      if (restRes.ok) {
        sm.resetOnShrineRest();
        playerHp = sm.getSnapshot().maxHp;
        playerPoise.reset();
        flaskHeal.refillAll();
        flaskHeal.interrupt();
        emberShield.clear();
        encounterDirector.respawnAfterRest();
        syncDirectChunkShrinesAndGates(shrine.chunkId);
        combatVfx.spawnHealPulse(playerPos);
        audio.playSfx('heal-flask', 0.9);
        onboarding.observe({ shrineRested: true });
        lastOutcome = `shrine-rested:${shrine.id}`;
        return;
      }
    }

    const shortcut = shortcuts.findInteractableShortcut(playerPos);
    if (shortcut) {
      const res = shortcuts.tryUnlockShortcut(shortcut.id, playerPos, tickCount, physics);
      if (res.ok) {
        syncDirectChunkShrinesAndGates(shortcut.chunkId);
        audio.playSfx('parry-normal', 0.85);
        lastOutcome = `shortcut-opened:${shortcut.id}`;
      } else {
        lastOutcome = `shortcut-${res.reason}:${shortcut.id}`;
      }
      return;
    }

    for (const lm of region.landmarks) {
      if (!lm.inspectable) continue;
      if (dist3D(playerPos, lm.position) <= INTERACT_RADIUS_M) {
        inspectedLandmarkIds.add(lm.id);
        audio.playSfx('enemy-telegraph', 0.55);
        lastOutcome = `inspected:${lm.id}`;
        return;
      }
    }

    for (const npc of bundle.npcs.npcs) {
      if (dist3D(playerPos, npc.position) <= INTERACT_RADIUS_M) {
        lastOutcome = `talked:${npc.id}`;
        return;
      }
    }
  };

  const resolveEnemyHitOnPlayer = (
    agent: ActiveEncounterAgent,
    attackDef: AttackDefinition,
    playerSnap: CombatActorSnapshot,
    playerPos: Vec3,
  ): void => {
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
      playerHp = Math.max(1, playerHp - hitResult.damageApplied);
    }

    if (hitResult.outcome === 'evaded') {
      audio.playSfx('dodge-cloth', 0.85);
      return;
    }

    if (hitResult.outcome === 'perfect-parry') {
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
      combatVfx.spawnImpactSparks(contactPt, 'block');
      audio.playSfx('guard-block', 0.85);
      if (!reducedMotion) {
        camera.triggerShake(0.025, 0.35);
        lastTriggeredShakeM = Math.max(lastTriggeredShakeM, camera.getLastShakeAmplitudeM());
      }
      return;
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

  const stepSpawnedEnemyVisual = (agent: ActiveEncounterAgent, frozenByHitStop: boolean): void => {
    const visual = spawnedVisuals.get(agent.spawnId);
    if (!visual) return;

    const snap = agent.lastSnapshot;
    const pos = physics.getCharacterPosition(agent.spawnId) ?? agent.position;

    if (visual.prevState !== 'telegraph' && snap.state === 'telegraph') {
      if (snap.attackIntent.unblockable) {
        combatVfx.showUnblockableGlyph(
          { x: pos.x, y: pos.y + agent.enemyDef.heightM + 0.25, z: pos.z },
          snap.stateTotalTicks * FIXED_DT_SEC,
        );
        audio.playSfx('unblockable-cue', 0.9);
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

  const stepOneTick = (monotonicMs: number): void => {
    const simStart = performance.now();
    tickCount += 1;
    const input = inputManager.sampleSnapshot(tickCount, monotonicMs);

    if (input.pressed.pause) {
      visibilityController.pause('manual');
      return;
    }

    const currentHeroPos = locomotion.getState().position;
    const activeAgents = encounterDirector.getActiveAgents();
    const lockCandidates: readonly LockOnTargetCandidate[] = activeAgents.map((a) => ({
      id: a.spawnId,
      position: a.position,
      aimHeightM: a.enemyId === 'ash-hound' ? 0.85 : a.enemyDef.heightM * 0.7,
      alive: a.lastSnapshot.hp > 0,
    }));

    if (input.pressed.lockOn) {
      lockOn.toggleLockOn(currentHeroPos, camera.getForwardXZ(), lockCandidates);
    }

    const mergedPressed = {
      lightAttack: Boolean(input.pressed.lightAttack || pendingSyntheticActions.lightAttack),
      heavyAttack: Boolean(input.pressed.heavyAttack || pendingSyntheticActions.heavyAttack),
      dodge: Boolean(input.pressed.dodge || pendingSyntheticActions.dodge),
      parry: Boolean(input.pressed.parry || pendingSyntheticActions.parry),
      skill1: Boolean(input.pressed.skill1 || pendingSyntheticActions.skill1),
      skill2: Boolean(input.pressed.skill2 || pendingSyntheticActions.skill2),
      heal:
        Boolean(input.pressed.heal || pendingSyntheticActions.heal) &&
        flaskHeal.getState().flaskCharges > 0 &&
        !flaskHeal.getState().inProgress,
      interact: Boolean(input.pressed.interact || pendingSyntheticActions.interact),
    };
    const anyPressed =
      mergedPressed.lightAttack ||
      mergedPressed.heavyAttack ||
      mergedPressed.dodge ||
      mergedPressed.parry ||
      mergedPressed.skill1 ||
      mergedPressed.skill2 ||
      mergedPressed.heal;
    if (anyPressed && pendingActionInputMs === null) {
      pendingActionInputMs = monotonicMs;
    }
    pendingSyntheticActions = {};

    if (mergedPressed.interact) {
      handleInteract();
    }

    const lockState = lockOn.update(FIXED_DT_SEC, currentHeroPos, lockCandidates);
    const camState = camera.update(
      {
        heroPosition: currentHeroPos,
        lookDeltaYawRad: input.lookDeltaX,
        lookDeltaPitchRad: input.lookDeltaY,
        lockOnTargetPos: lockState.targetAimPosition,
      },
      FIXED_DT_SEC,
    );

    const sinCam = Math.sin(camState.yawRad);
    const cosCam = Math.cos(camState.yawRad);
    const worldMoveX = cosCam * input.moveX + sinCam * input.moveZ;
    const worldMoveZ = -sinCam * input.moveX + cosCam * input.moveZ;
    const moveMag = Math.hypot(worldMoveX, worldMoveZ);
    const desiredMoveYawRad = moveMag > 1e-4 ? Math.atan2(worldMoveX, worldMoveZ) : null;

    const preSnap = sm.getSnapshot();
    let riposteStarted = false;
    if (mergedPressed.lightAttack && !preSnap.movementLocked) {
      let bestRiposte: ActiveEncounterAgent | null = null;
      let bestDist = 2.45;
      for (const a of activeAgents) {
        if (a.lastSnapshot.hp <= 0 || !a.lastSnapshot.riposteEligible) continue;
        const d = distXZ(currentHeroPos, a.position);
        if (d <= bestDist) {
          bestDist = d;
          bestRiposte = a;
        }
      }
      if (bestRiposte) {
        riposteStarted = sm.startRiposte(
          monotonicMs,
          tickCount,
          currentHeroPos,
          bestRiposte.position,
        );
      }
    }

    const currSnap = riposteStarted
      ? sm.getSnapshot()
      : sm.step({
          tick: tickCount,
          monotonicMs,
          moveMagnitude: moveMag,
          desiredMoveYawRad,
          sprintHeld: input.held.sprint,
          guardHeld: Boolean(input.held.guard || programmaticGuardHeld),
          pressedActions: mergedPressed,
          actorPosition: currentHeroPos,
          lockOnTargetPosition: lockState.targetPosition,
          paused: false,
        });

    if (
      pendingActionInputMs !== null &&
      currSnap.state !== prevPlayerSnapshot.state &&
      (currSnap.state === 'attack_startup' ||
        currSnap.state === 'dodge' ||
        currSnap.state === 'parry' ||
        currSnap.state === 'interact')
    ) {
      awaitingRenderAckMs = pendingActionInputMs;
      pendingActionInputMs = null;
    } else if (!anyPressed && currSnap.state === prevPlayerSnapshot.state) {
      pendingActionInputMs = null;
    }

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
    if (!hitStopFrozen) {
      const healStep = flaskHeal.stepTick(playerHp, currSnap.maxHp);
      if (healStep.healApplied) {
        playerHp = healStep.newHp;
        combatVfx.spawnHealPulse(currentHeroPos);
        audio.playSfx('heal-flask', 0.9);
        onboarding.observe({ healPerformed: true });
        lastOutcome = 'healed';
      }

      emberShield.stepTick();
      if (
        currSnap.state === 'attack_active' &&
        currSnap.activeAttackId === 'player-ember-shield' &&
        currSnap.stateTick === 1
      ) {
        emberShield.activate();
        audio.playSfx('ember-shield', 0.9);
        lastOutcome = 'ember-shield';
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
        lockOnTargetPos: lockState.targetPosition,
        movementLocked: currSnap.movementLocked,
        overrideVelocity,
      },
      FIXED_DT_SEC,
    );

    // Enforce Safe-Boundary Halt when crossing toward an unloaded/failed chunk
    const currentChunkId = streaming.getSnapshot().activeChunkId;
    const boundary = regionGraph.evaluateSafeBoundary(currentChunkId, locoState.position, (id) =>
      chunkManager.getStatus(id),
    );
    let safeHeroPos = locoState.position;
    if (
      boundary.blocked &&
      (boundary.reason === 'chunk-failed' || boundary.reason === 'chunk-not-ready')
    ) {
      const clampedState = locomotion.teleport(boundary.clampedPos);
      safeHeroPos = clampedState.position;
      lastOutcome = `boundary-halted:${boundary.targetChunkId}:${boundary.reason}`;
    } else {
      streaming.syncForPosition(safeHeroPos, tickCount);
    }

    const movedDist = dist3D(prevHeroPos, safeHeroPos);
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
    });
    prevHeroPos = { ...safeHeroPos };

    const visualYaw = currSnap.movementLocked ? currSnap.facingYawRad : locoState.yawRad;
    sm.setFacingYaw(visualYaw);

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
            const target = encounterDirector.getAgent(hit.targetId);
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

            const dmgReport = encounterDirector.damageSpawn(
              hit.targetId,
              effectiveDamage,
              effectivePoise,
              tickCount,
            );
            if (dmgReport?.killed) {
              playerCinders += target.enemyDef.rewardCinders;
              sm.grantResonance(tuning.combat.resonance.gainOnKill);
            }

            lastOutcome =
              guardCheck.outcome === 'blocked'
                ? `blocked:${target.spawnId}:${effectiveDamage}`
                : dmgReport?.killed
                  ? `killed:${target.spawnId}:${effectiveDamage}`
                  : `hit:${target.spawnId}:${effectiveDamage}`;

            const isHeavy =
              currSnap.activeAttackId === 'player-heavy' ||
              currSnap.activeAttackId === 'player-ashen-strike' ||
              currSnap.activeAttackId === 'player-riposte';
            sm.applyHitStop(
              isHeavy ? tuning.combat.hitStop.heavyMs : tuning.combat.hitStop.lightMs,
            );

            const sparkKind: ImpactSparkKind =
              guardCheck.outcome === 'blocked'
                ? 'block'
                : currSnap.activeAttackId === 'player-ashen-strike'
                  ? 'ashen-strike'
                  : isHeavy
                    ? 'heavy'
                    : 'light';
            combatVfx.spawnImpactSparks(hit.contactPoint, sparkKind);
            audio.playSfx(
              guardCheck.outcome === 'blocked'
                ? 'guard-block'
                : isHeavy
                  ? 'hit-heavy'
                  : 'hit-light',
              0.95,
            );
            if (!reducedMotion) {
              camera.triggerShake(
                guardCheck.outcome === 'blocked' ? 0.024 : isHeavy ? 0.065 : 0.035,
                guardCheck.outcome === 'blocked' ? 0.35 : isHeavy ? 0.85 : 0.45,
              );
              lastTriggeredShakeM = Math.max(lastTriggeredShakeM, camera.getLastShakeAmplitudeM());
            }
          }
        }
      } else {
        combatVfx.updateSwordTrail(false, null, null, FIXED_DT_SEC);
      }
    } else {
      combatVfx.updateSwordTrail(false, null, null, FIXED_DT_SEC);
    }

    // Step EncounterDirector (coordinates AI + Havok movement)
    if (!hitStopFrozen) {
      encounterDirector.stepTick({
        tick: tickCount,
        playerPosition: safeHeroPos,
        playerAlive: playerHp > 0,
        playerSprinting: currSnap.state === 'sprint',
        raycastEnvironment: (o, d, m) => physics.raycastEnvironment(o, d, m),
        resolveAgentPosition: (spawnId, fallbackPos) =>
          physics.getCharacterPosition(spawnId) ?? fallbackPos,
        applyDesiredVelocity: (spawnId, desiredVel, currentPos, snap) => {
          const agent = encounterDirector.getAgent(spawnId);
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
    }

    // Exactly ONE stepWorld per fixed tick
    physics.stepWorld(FIXED_DT_SEC);

    const heroPostPos = physics.getCharacterPosition(heroEntityId) ?? safeHeroPos;
    heroAssembly.hero.root.position.set(heroPostPos.x, heroPostPos.y, heroPostPos.z);
    heroAssembly.hero.root.rotation.y = visualYaw;

    syncWarmLocalLights(heroPostPos, streaming.getSnapshot().activeChunkId);

    for (const a of encounterDirector.getActiveAgents()) {
      stepSpawnedEnemyVisual(a, hitStopFrozen);
    }

    const shieldState = emberShield.getState();
    combatVfx.setEmberShieldActive(
      { x: heroPostPos.x, y: heroPostPos.y, z: heroPostPos.z },
      shieldState.active,
    );
    combatVfx.update(FIXED_DT_SEC);

    prevPlayerSnapshot = sm.getSnapshot();
    runtime.recordSimTickMs(performance.now() - simStart);
  };

  const getResourceSnapshot = (): M4ResourceSnapshot => {
    const streamSnap = streaming.getSnapshot();
    return {
      babylonMeshes: scene.meshes.length,
      babylonGeometries: scene.getGeometries().length,
      babylonMaterials: scene.materials.length,
      babylonTextures: scene.textures.length,
      babylonLights: scene.lights.length,
      babylonParticleSystems: scene.particleSystems.length,
      chunkStats: chunkManager.getChunkResourceStats(),
      activeChunkId: streamSnap.activeChunkId,
      residentChunkIds: chunkManager.getLoadedChunkIds(),
      loadedChunkCount: chunkManager.getLoadedChunkIds().length,
      activeEnemyMeshes: spawnedVisuals.size,
      unlockedShrineIds: shrines.getUnlockedShrineIds(),
      openedShortcutIds: shortcuts.getOpenedShortcutIds(),
      chunkPlacementCounts: encounterDirector.getPlacementCountsByChunk(),
    };
  };

  const getMetrics = (): M4MetricsSnapshot => {
    const metrics = runtime.getMetricsSnapshot(lastFrameIntervalMs);
    const streamSnap = streaming.getSnapshot();
    const liveShakeM = reducedMotion
      ? 0
      : Math.max(camera.getLastShakeAmplitudeM(), lastTriggeredShakeM);

    return {
      ...metrics,
      ackP95Ms: Number(ackTracker.getP95AckLatencyMs().toFixed(3)),
      ackSampleCount: ackTracker.getSampleCount(),
      uniqueSwingViolations,
      lastShakeAmplitudeM: Number(liveShakeM.toFixed(4)),
      vfx: combatVfx.getStats(),
      audioActiveVoices: audio.getActiveVoiceCount(),
      audioUnlocked: audio.isUnlocked(),
      stepWorldCount: physics.getWorldStepCount(),
      activeChunkId: streamSnap.activeChunkId,
      residentChunkIds: chunkManager.getLoadedChunkIds(),
      loadedChunkCount: chunkManager.getLoadedChunkIds().length,
      failedChunkIds: streamSnap.failedChunkIds,
      activeEnemyMeshes: spawnedVisuals.size,
      unlockedShrineIds: shrines.getUnlockedShrineIds(),
      openedShortcutIds: shortcuts.getOpenedShortcutIds(),
      droppedMs: Number(droppedMs.toFixed(3)),
    };
  };

  const buildSnapshot = (): M4WorldSnapshot => {
    const metrics = getMetrics();
    const resources = getResourceSnapshot();
    const snap = sm.getSnapshot();
    const loco = locomotion.getState();
    const lock = lockOn.getState();
    const healState = flaskHeal.getState();
    const shieldState = emberShield.getState();
    const readyChunks = resources.residentChunkIds;
    const isInitialReady =
      !disposed &&
      tickCount > 0 &&
      chunkManager.getStatus(resources.activeChunkId) === 'ready' &&
      readyChunks.length >= 1;

    return {
      ready: isInitialReady,
      seed,
      tier: runtime.tier.id,
      tickCount,
      physicsEnabledInScene: scene.physicsEnabled,
      reducedMotion,
      activeChunkId: resources.activeChunkId,
      residentChunkIds: readyChunks,
      loadedChunkCount: resources.loadedChunkCount,
      hero: {
        ...snap,
        hp: playerHp,
        cinders: playerCinders,
        position: roundVec3(loco.position),
        gait: loco.gait,
        speedMps: Number(loco.speedMps.toFixed(4)),
        flaskCharges: healState.flaskCharges,
        maxFlaskCharges: healState.maxFlaskCharges,
        emberShieldActive: shieldState.active,
        emberShieldAbsorbRemaining: Math.round(shieldState.absorbRemaining),
        lockedTargetId: lock.targetId,
        lastOutcome: lastOutcome !== null ? String(lastOutcome) : null,
      },
      renderer: metrics.rendererInfo,
      metrics,
      resources,
    };
  };

  const waitForStreamingIdle = async (timeoutMs = 5000): Promise<M4WorldSnapshot> => {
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
      encounterDirector.syncResidentChunks(chunkManager.getLoadedChunkIds());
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
      syncWarmLocalLights(locomotion.getState().position, streaming.getSnapshot().activeChunkId);
      scene.render();
      emitHudIfNeeded(true);
      syncWindowGlobal();
    }
    return buildSnapshot();
  };

  const teleportPlayer = (pos: Vec3, yawRad?: number): M4WorldSnapshot => {
    if (disposed) return buildSnapshot();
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
    camera.update(
      {
        heroPosition: locoState.position,
        lookDeltaYawRad: 0,
        lookDeltaPitchRad: 0,
        lockOnTargetPos: lockOn.getState().targetAimPosition,
      },
      FIXED_DT_SEC,
    );
    syncWarmLocalLights(locoState.position, targetChunkId);
    if (streaming.getSnapshot().inFlightChunkIds.length === 0) {
      scene.render();
    }
    emitHudIfNeeded(true);
    syncWindowGlobal();
    return buildSnapshot();
  };

  const interact = (): M4WorldSnapshot => {
    if (disposed) return buildSnapshot();
    handleInteract();
    if (streaming.getSnapshot().inFlightChunkIds.length === 0) {
      scene.render();
    }
    emitHudIfNeeded(true);
    syncWindowGlobal();
    return buildSnapshot();
  };

  const performAction = (action: M4ProgrammaticAction): M4WorldSnapshot => {
    if (disposed) return buildSnapshot();
    const inputMs = performance.now();
    if (action === 'guardStart') {
      programmaticGuardHeld = true;
      pendingActionInputMs = inputMs;
    } else if (action === 'guardEnd') {
      programmaticGuardHeld = false;
    } else if (action === 'lockOn') {
      const candidates: LockOnTargetCandidate[] = encounterDirector.getActiveAgents().map((a) => ({
        id: a.spawnId,
        position: a.position,
        aimHeightM: a.enemyId === 'ash-hound' ? 0.85 : a.enemyDef.heightM * 0.7,
        alive: a.lastSnapshot.hp > 0,
      }));
      lockOn.toggleLockOn(locomotion.getState().position, camera.getForwardXZ(), candidates);
    } else {
      pendingSyntheticActions[action] = true;
      pendingActionInputMs = inputMs;
    }

    stepOneTick(inputMs);
    scene.render();
    if (awaitingRenderAckMs !== null) {
      ackTracker.record(awaitingRenderAckMs, performance.now());
      awaitingRenderAckMs = null;
    } else if (action !== 'guardEnd' && action !== 'lockOn') {
      ackTracker.record(inputMs, performance.now());
    }
    emitHudIfNeeded(true);
    syncWindowGlobal();
    return buildSnapshot();
  };

  const stepSimulationTicks = (count: number): M4WorldSnapshot => {
    if (disposed) return buildSnapshot();
    const safeCount = Math.max(0, Math.min(360, Math.floor(count)));
    let simMs = performance.now();
    for (let i = 0; i < safeCount; i += 1) {
      simMs += FIXED_DT_SEC * 1000;
      stepOneTick(simMs);
    }
    scene.render();
    if (awaitingRenderAckMs !== null) {
      ackTracker.record(awaitingRenderAckMs, performance.now());
      awaitingRenderAckMs = null;
    }
    emitHudIfNeeded(true);
    syncWindowGlobal();
    return buildSnapshot();
  };

  const setCameraPreset = (yawRad: number, pitchDeg: number): M4WorldSnapshot => {
    if (disposed) return buildSnapshot();
    camera.setAngles(yawRad, pitchDeg);
    camera.update(
      {
        heroPosition: locomotion.getState().position,
        lookDeltaYawRad: 0,
        lookDeltaPitchRad: 0,
        lockOnTargetPos: lockOn.getState().targetAimPosition,
      },
      FIXED_DT_SEC,
    );
    scene.render();
    syncWindowGlobal();
    return buildSnapshot();
  };

  const injectChunkFailure = (chunkId: string, reason: string | null): M4WorldSnapshot => {
    if (disposed) return buildSnapshot();
    chunkManager.injectFailure(chunkId, reason);
    if (reason !== null && chunkManager.getStatus(chunkId) === 'ready') {
      chunkManager.unload(chunkId);
    }
    emitHudIfNeeded(true);
    syncWindowGlobal();
    return buildSnapshot();
  };

  const retryChunk = async (chunkId: string): Promise<M4WorldSnapshot> => {
    if (disposed) return buildSnapshot();
    const retried = streaming.retryChunk(chunkId, tickCount);
    if (!retried) {
      await chunkManager.retryLoad(chunkId);
    }
    return waitForStreamingIdle();
  };

  const setReducedMotion = (enabled: boolean): M4WorldSnapshot => {
    if (disposed) return buildSnapshot();
    reducedMotion = Boolean(enabled);
    camera.setReducedMotion(reducedMotion);
    combatVfx.setReducedMotion(reducedMotion);
    if (reducedMotion) {
      lastTriggeredShakeM = 0;
    }
    if (streaming.getSnapshot().inFlightChunkIds.length === 0) {
      scene.render();
    }
    emitHudIfNeeded(true);
    syncWindowGlobal();
    return buildSnapshot();
  };

  const toggleReducedMotion = (): M4WorldSnapshot => setReducedMotion(!reducedMotion);

  const setQualityTier = (tierId: QualityTierId): M4WorldSnapshot => {
    if (disposed) return buildSnapshot();
    currentTier = tierId;
    runtime.setQualityTier(tierId);
    combatVfx.setQualityTier(tierId);
    if (directionalShadowGenerator.getShadowMap()?.getSize().width !== runtime.tier.shadowMapSize) {
      directionalShadowGenerator.dispose();
      directionalShadowGenerator = new ShadowGenerator(runtime.tier.shadowMapSize, directionalKey);
      configureShadowGenerator(directionalShadowGenerator);
    }
    syncPipeline();
    scene.render();
    syncWindowGlobal();
    return buildSnapshot();
  };

  const resumeFromPause = (): boolean => {
    if (disposed) return false;
    const resumed = visibilityController.resume(performance.now());
    lastFrameTimestamp = performance.now();
    emitHudIfNeeded(true);
    syncWindowGlobal();
    return resumed;
  };

  const syncWindowGlobal = (): void => {
    if (!attachWindowGlobal || typeof window === 'undefined' || disposed) {
      return;
    }
    const snap = buildSnapshot();
    window.__ASHEN_M4__ = {
      ...snap,
      teleportPlayer,
      waitForStreamingIdle,
      interact,
      performAction,
      stepSimulationTicks,
      setCameraPreset,
      getMetrics,
      getResourceSnapshot,
      injectChunkFailure,
      retryChunk,
      resumeFromPause,
      toggleReducedMotion,
      setQualityTier,
      getSnapshot: buildSnapshot,
    };
  };
  windowGlobalReady = true;

  // Wait for initial resident chunks & Babylon shader compilation before marking ready
  await waitForStreamingIdle();
  stepOneTick(performance.now());
  await scene.whenReadyAsync(true);
  scene.render();
  emitHudIfNeeded(true);
  syncWindowGlobal();

  engine.runRenderLoop(() => {
    if (disposed) return;
    const now = performance.now();
    lastFrameIntervalMs = Math.max(0, now - lastFrameTimestamp);
    lastFrameTimestamp = now;

    const stepResult = visibilityController.stepFrame(now);
    droppedMs += stepResult.droppedMs;

    for (let i = 0; i < stepResult.ticksToRun; i += 1) {
      stepOneTick(now);
    }

    if (streaming.getSnapshot().inFlightChunkIds.length === 0) {
      scene.render();
    }
    if (awaitingRenderAckMs !== null) {
      ackTracker.record(awaitingRenderAckMs, performance.now());
      awaitingRenderAckMs = null;
    }
    emitHudIfNeeded(false);
    syncWindowGlobal();
  });

  return {
    runtime,
    audio,
    seed,
    getSnapshot: buildSnapshot,
    teleportPlayer,
    waitForStreamingIdle,
    interact,
    performAction,
    stepSimulationTicks,
    setCameraPreset,
    getMetrics,
    getResourceSnapshot,
    injectChunkFailure,
    retryChunk,
    resumeFromPause,
    toggleReducedMotion,
    setReducedMotion,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      engine.stopRenderLoop();
      canvas.removeEventListener('pointerdown', onCanvasPointerDown);
      window.removeEventListener('keydown', onWindowKeyDownUnlock);
      detachVisibility();
      inputManager.dispose();
      audio.dispose();
      if (attachWindowGlobal && typeof window !== 'undefined') {
        delete window.__ASHEN_M4__;
      }
      streaming.dispose();
      encounterDirector.dispose();
      for (const spawnId of [...spawnedVisuals.keys()]) {
        removeEnemyVisualAndCollider(spawnId);
      }
      chunkManager.dispose();
      shrineVisuals.clear();
      gateVisuals.clear();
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
      runtime.dispose();
    },
  };
}
