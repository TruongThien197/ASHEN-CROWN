import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { PhysicsShapeType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { PhysicsAggregate } from '@babylonjs/core/Physics/v2/physicsAggregate';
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
import { createRuinedLaneEnvironment } from '../assets/generators/env/ruined-lane';
import { createHeroTurntable } from '../assets/generators/hero/hero-turntable';
import {
  createBabylonHoundRig,
  type BabylonHoundRig,
  type HoundPoseEvaluator,
} from '../assets/generators/rigs/hound-rig';
import type { PoseEvaluator } from '../assets/generators/rigs/humanoid-rig';
import { createWebAudioEngine, type WebAudioEngine } from '../core/audio/web-audio-engine';
import { createSimulationClock, FIXED_DT_SEC, msToTicks } from '../core/clock/simulation-clock';
import { createVisibilityController, type PauseReason } from '../core/clock/visibility-controller';
import { createBrowserInputManager } from '../core/input/input-manager';
import { CollisionMask, type StaticColliderDef, type Vec3 } from '../core/physics/physics-port';
import { loadValidatedData, type AttackDefinition, type EnemyDefinition } from '../data';
import type {
  CoordinatorAgentInput,
  EnemyAiState,
  GroupCoordinatorSnapshot,
  WaypointGraph,
  WaypointNode,
} from '../game/ai/ai-port';
import { createEnemyStateMachine, type EnemyStateMachine } from '../game/ai/enemy-state-machine';
import { createGroupCombatCoordinator } from '../game/ai/group-coordinator';
import {
  computeEnemyHitOutcome,
  computePlayerHitAgainstEnemyGuard,
  createEnemyProfileDriver,
  stepHoundPounceMotion,
  type EnemyProfileDriver,
  type RegularEnemyProfileId,
} from '../game/ai/profiles/enemy-profiles';
import { buildWaypointGraph } from '../game/ai/waypoint-nav';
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
import { createCombatAnimator } from './animation/combat-animator';
import { createThirdPersonCamera } from './camera/third-person-camera';
import {
  createBabylonEngineRuntime,
  type BabylonEngineRuntime,
  type EngineMetricsSnapshot,
  type RendererInfo,
} from './engine/babylon-engine';
import { createAtmosphereLighting } from './lighting/atmosphere-lighting';
import { createHavokPhysicsAdapter } from './physics/havok-physics-adapter';
import type { QualityTierId } from './quality/quality-tier';
import { createCombatVfx, type CombatVfxStats, type ImpactSparkKind } from './vfx/combat-vfx';
import { createEmberVfx } from './vfx/ember-vfx';

export type M3ProgrammaticAction =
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

export interface M3EnemyRuntimeSnapshot {
  readonly instanceId: string;
  readonly enemyId: RegularEnemyProfileId;
  readonly name: string;
  readonly tier: 'basic' | 'elite';
  readonly state: EnemyAiState;
  readonly hp: number;
  readonly maxHp: number;
  readonly defense: number;
  readonly poiseAccumulated: number;
  readonly maxPoise: number;
  readonly position: Vec3;
  readonly facingYawRad: number;
  readonly hasPlayerLos: boolean;
  readonly distanceToPlayerM: number;
  readonly hasAttackToken: boolean;
  readonly guarding: boolean;
  readonly riposteEligible: boolean;
  readonly unblockableActive: boolean;
  readonly activeAttackId: string | null;
  readonly attackPhase: 'telegraph' | 'active' | 'recover' | null;
  readonly attackInstanceId: string | null;
  readonly replanCount: number;
  readonly lastReplanTick: number;
}

export interface M3HudSnapshot {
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
  readonly lastOutcome: string | null;
  readonly targetId: string | null;
  readonly targetName: string | null;
  readonly targetHp: number;
  readonly targetMaxHp: number;
  readonly targetPoise: number;
  readonly targetMaxPoise: number;
  readonly targetState: EnemyAiState | 'idle';
  readonly targetGuarding: boolean;
  readonly targetUnblockable: boolean;
  readonly targetRiposteEligible: boolean;
  readonly targetHasToken: boolean;
  readonly activeRegularCount: number;
  readonly maxActiveRegular: number;
  readonly tokenHolderCount: number;
  readonly maxAttackTokens: number;
  readonly aliveCount: number;
  readonly totalEnemies: number;
}

export interface M3HeroSnapshot extends CombatActorSnapshot {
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

export interface M3MetricsSnapshot extends EngineMetricsSnapshot {
  readonly ackP95Ms: number;
  readonly ackSampleCount: number;
  readonly uniqueSwingViolations: number;
  readonly lastShakeAmplitudeM: number;
  readonly vfx: CombatVfxStats;
  readonly audioActiveVoices: number;
  readonly audioUnlocked: boolean;
  readonly stepWorldCount: number;
  readonly pounceClampedCount: number;
  readonly pounceObstacleHits: number;
  readonly healInterruptCount: number;
}

export interface M3SceneSnapshot {
  readonly ready: boolean;
  readonly seed: number;
  readonly tier: QualityTierId;
  readonly extraEnemies: boolean;
  readonly tickCount: number;
  readonly droppedMs: number;
  readonly physicsEnabledInScene: boolean;
  readonly reducedMotion: boolean;
  readonly hero: M3HeroSnapshot;
  readonly enemies: readonly M3EnemyRuntimeSnapshot[];
  readonly coordinator: GroupCoordinatorSnapshot;
  readonly renderer: RendererInfo;
  readonly metrics: M3MetricsSnapshot;
}

export interface M3WindowGlobal extends M3SceneSnapshot {
  stepSimulationTicks(count: number): M3SceneSnapshot;
  triggerEnemyAttack(instanceId: string, attackId?: string): M3SceneSnapshot;
  setHeroPositionForTest(pos: Vec3, yawRad?: number): M3SceneSnapshot;
  triggerActionForTest(action: M3ProgrammaticAction): M3SceneSnapshot;
  setCameraAngles(yawRad: number, pitchDeg: number): M3SceneSnapshot;
  setReducedMotion(enabled: boolean): M3SceneSnapshot;
  setQualityTier(tier: QualityTierId): M3SceneSnapshot;
  resumeFromPause(): boolean;
  resetEncounter(): M3SceneSnapshot;
  getSnapshot(): M3SceneSnapshot;
}

declare global {
  interface Window {
    __ASHEN_M3__?: M3WindowGlobal;
  }
}

export interface M3EnemiesSceneOptions {
  readonly seed?: number;
  readonly tier?: QualityTierId;
  readonly reducedMotion?: boolean;
  readonly extraEnemies?: boolean;
  readonly attachWindowGlobal?: boolean;
  readonly onHudSnapshot?: (snapshot: M3HudSnapshot) => void;
}

export interface M3EnemiesSceneController {
  readonly runtime: BabylonEngineRuntime;
  readonly audio: WebAudioEngine;
  readonly seed: number;
  getSnapshot(): M3SceneSnapshot;
  stepSimulationTicks(count: number): M3SceneSnapshot;
  triggerEnemyAttack(instanceId: string, attackId?: string): M3SceneSnapshot;
  setHeroPositionForTest(pos: Vec3, yawRad?: number): M3SceneSnapshot;
  triggerActionForTest(action: M3ProgrammaticAction): M3SceneSnapshot;
  setReducedMotion(enabled: boolean): M3SceneSnapshot;
  resumeFromPause(): boolean;
  resetEncounter(): M3SceneSnapshot;
  dispose(): void;
}

interface ForcedEnemyAttack {
  readonly attack: AttackDefinition;
  readonly attackInstanceId: string;
  phase: 'telegraph' | 'active' | 'recover';
  phaseTick: number;
  phaseTotalTicks: number;
  readonly hitTargetIds: Set<string>;
}

interface EnemySpawnBlueprint {
  readonly instanceId: string;
  readonly enemyId: RegularEnemyProfileId;
  readonly xOffset: number;
  readonly z: number;
  readonly patrolRadiusM: number;
}

interface EnemyEntityRuntime {
  readonly instanceId: string;
  readonly enemyId: RegularEnemyProfileId;
  readonly def: EnemyDefinition;
  readonly sm: EnemyStateMachine;
  readonly profile: EnemyProfileDriver;
  readonly homePosition: Vec3;
  readonly initialYawRad: number;
  position: Vec3;
  facingYawRad: number;
  prevState: EnemyAiState;
  prevClipId: string;
  loopTimeSec: number;
  deathTimeSec: number;
  postRecoverCooldownTicks: number;
  forcedAttack: ForcedEnemyAttack | null;
  forcedAttackCounter: number;
  cindersAwarded: boolean;
  readonly humanoidAsset?: GeneratedEnemyMeshAsset;
  readonly humanoidEvaluator?: PoseEvaluator;
  readonly houndAsset?: GeneratedHoundMeshAsset;
  readonly houndRig?: BabylonHoundRig;
  readonly houndEvaluator?: HoundPoseEvaluator;
}

const HERO_START_Z = 2.0;
const HUD_EMIT_MIN_INTERVAL_MS = 50;
const PLAYER_POISE_THRESHOLD = 45;

const PRIMARY_SPAWNS: readonly EnemySpawnBlueprint[] = [
  {
    instanceId: 'hollow-soldier-1',
    enemyId: 'hollow-soldier',
    xOffset: -0.9,
    z: 7.5,
    patrolRadiusM: 1.4,
  },
  { instanceId: 'ash-hound-1', enemyId: 'ash-hound', xOffset: 1.0, z: 10.5, patrolRadiusM: 1.6 },
  {
    instanceId: 'fallen-knight-1',
    enemyId: 'fallen-knight',
    xOffset: 0.0,
    z: 14.5,
    patrolRadiusM: 1.2,
  },
];

const EXTRA_SPAWNS: readonly EnemySpawnBlueprint[] = [
  {
    instanceId: 'hollow-soldier-2',
    enemyId: 'hollow-soldier',
    xOffset: 0.9,
    z: 12.2,
    patrolRadiusM: 1.3,
  },
  { instanceId: 'ash-hound-2', enemyId: 'ash-hound', xOffset: -1.1, z: 16.0, patrolRadiusM: 1.5 },
  {
    instanceId: 'hollow-soldier-3',
    enemyId: 'hollow-soldier',
    xOffset: 0.2,
    z: 18.2,
    patrolRadiusM: 1.3,
  },
];

function sampleLaneCenterX(z: number): number {
  return Math.sin(z * 0.055) * 0.55;
}

function normalizeAngleRad(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function yawBetween(from: Vec3, to: Vec3, fallback: number): number {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  if (Math.hypot(dx, dz) <= 1e-4) {
    return fallback;
  }
  return normalizeAngleRad(Math.atan2(dx, dz));
}

function distXZ(a: Vec3, b: Vec3): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

function roundVec3(v: Vec3): Vec3 {
  return {
    x: Number(v.x.toFixed(4)),
    y: Number(v.y.toFixed(4)),
    z: Number(v.z.toFixed(4)),
  };
}

function buildLaneStaticColliders(
  sampleGround: (x: number, z: number) => number,
): StaticColliderDef[] {
  const mkBox = (
    id: string,
    x: number,
    z: number,
    hx: number,
    hy: number,
    hz: number,
    rotationYRad = 0,
  ): StaticColliderDef => ({
    id,
    kind: 'box',
    center: { x, y: sampleGround(x, z) + hy - 0.15, z },
    halfExtents: { x: hx, y: hy, z: hz },
    rotationYRad,
    mask: CollisionMask.ENVIRONMENT,
  });

  return [
    mkBox('lane-wall-fg-l', -3.55, -0.4, 0.45, 1.5, 2.6, 0.06),
    mkBox('lane-wall-fg-r', 3.65, -0.2, 0.45, 1.4, 2.6, -0.08),
    mkBox('lane-arch-fg-pier-l', -2.9, 2.4, 0.48, 1.8, 0.48),
    mkBox('lane-arch-fg-pier-r', 2.9, 2.4, 0.48, 1.8, 0.48),
    mkBox('lane-pillar-l-6', -2.55, 6.2, 0.48, 1.6, 0.48),
    mkBox('lane-wall-mid-l1', -3.45, 7.6, 0.45, 1.6, 2.8, -0.05),
    mkBox('lane-wall-mid-r1', 3.55, 8.2, 0.45, 1.5, 2.7, 0.07),
    mkBox('lane-pillar-r-11', 2.65, 11.4, 0.48, 1.8, 0.48),
    mkBox('lane-wall-mid-l2', -3.6, 13.8, 0.45, 1.6, 2.3, 0.09),
    mkBox('lane-wall-mid-r2', 3.5, 13.4, 0.45, 1.5, 2.2, -0.07),
    mkBox('lane-arch-mid-pier-l', -2.55, 16.5, 0.48, 1.8, 0.48),
    mkBox('lane-arch-mid-pier-r', 2.85, 16.5, 0.48, 1.8, 0.48),
    mkBox('lane-brazier-near', -2.2, 4.1, 0.42, 0.68, 0.42),
    mkBox('lane-brazier-mid', 2.25, 11.4, 0.42, 0.68, 0.42),
    mkBox('lane-back-stop', 0, -9.5, 8.0, 2.0, 0.5),
  ];
}

function buildLaneWaypointGraph(sampleGround: (x: number, z: number) => number): WaypointGraph {
  const zStops = [-2, 1.5, 4.5, 7.5, 10.5, 13.5, 16.5, 20.0, 24.0];
  const nodes: WaypointNode[] = [];

  for (let i = 0; i < zStops.length; i += 1) {
    const z = zStops[i]!;
    const cx = sampleLaneCenterX(z);
    const idCenter = `lane-wp-c-${i}`;
    const idLeft = `lane-wp-l-${i}`;
    const idRight = `lane-wp-r-${i}`;

    const centerNeighbors: string[] = [idLeft, idRight];
    const leftNeighbors: string[] = [idCenter];
    const rightNeighbors: string[] = [idCenter];

    if (i > 0) {
      centerNeighbors.push(`lane-wp-c-${i - 1}`, `lane-wp-l-${i - 1}`, `lane-wp-r-${i - 1}`);
      leftNeighbors.push(`lane-wp-l-${i - 1}`, `lane-wp-c-${i - 1}`);
      rightNeighbors.push(`lane-wp-r-${i - 1}`, `lane-wp-c-${i - 1}`);
    }
    if (i < zStops.length - 1) {
      centerNeighbors.push(`lane-wp-c-${i + 1}`, `lane-wp-l-${i + 1}`, `lane-wp-r-${i + 1}`);
      leftNeighbors.push(`lane-wp-l-${i + 1}`, `lane-wp-c-${i + 1}`);
      rightNeighbors.push(`lane-wp-r-${i + 1}`, `lane-wp-c-${i + 1}`);
    }

    nodes.push(
      {
        id: idCenter,
        chunkId: 'subzone-village',
        position: { x: cx, y: sampleGround(cx, z), z },
        clearanceRadiusM: 0.9,
        neighborIds: centerNeighbors,
      },
      {
        id: idLeft,
        chunkId: 'subzone-village',
        position: { x: cx - 1.15, y: sampleGround(cx - 1.15, z), z },
        clearanceRadiusM: 0.75,
        neighborIds: leftNeighbors,
      },
      {
        id: idRight,
        chunkId: 'subzone-village',
        position: { x: cx + 1.15, y: sampleGround(cx + 1.15, z), z },
        clearanceRadiusM: 0.75,
        neighborIds: rightNeighbors,
      },
    );
  }

  return buildWaypointGraph(nodes);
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

export async function createM3EnemiesScene(
  canvas: HTMLCanvasElement,
  options: M3EnemiesSceneOptions = {},
): Promise<M3EnemiesSceneController> {
  const seed = (options.seed ?? 1337) >>> 0;
  const initialTier: QualityTierId = options.tier ?? 'high';
  let reducedMotion = Boolean(options.reducedMotion);
  const extraEnemies = Boolean(options.extraEnemies);
  const attachWindowGlobal = options.attachWindowGlobal ?? true;

  const bundle = loadValidatedData().bundle;
  const tuning = bundle.combatTuning;

  canvas.tabIndex = 0;

  const runtime = await createBabylonEngineRuntime(canvas, {
    tier: initialTier,
    gravityY: -9.81,
  });
  const { engine, scene } = runtime;
  const physics = createHavokPhysicsAdapter(scene);

  // 1. Ruined medieval lane + static Havok terrain & prop colliders + authored WaypointGraph
  const lane = createRuinedLaneEnvironment(scene, { seed });
  const groundAggregate = new PhysicsAggregate(
    lane.terrainMesh,
    PhysicsShapeType.MESH,
    { mass: 0, restitution: 0.0, friction: 0.9 },
    scene,
  );
  groundAggregate.shape.filterMembershipMask = CollisionMask.ENVIRONMENT;
  groundAggregate.shape.filterCollideMask =
    CollisionMask.PLAYER | CollisionMask.ENEMY | CollisionMask.QUERY | CollisionMask.ENVIRONMENT;

  const sampleGround = (x: number, z: number): number => lane.sampleGroundHeight(x, z);
  physics.registerChunkColliders('m3-lane-props', buildLaneStaticColliders(sampleGround));
  const waypointGraph = buildLaneWaypointGraph(sampleGround);

  // 2. Hero setup
  const heroEntityId = tuning.hero.id;
  const heroStartX = sampleLaneCenterX(HERO_START_Z);
  const heroStartY = sampleGround(heroStartX, HERO_START_Z);
  const heroStartPos: Vec3 = { x: heroStartX, y: heroStartY, z: HERO_START_Z };

  const heroAssembly = createHeroTurntable(scene, {
    entityId: heroEntityId,
    setupLighting: false,
    createPlinth: false,
    initialPoseClip: 'idle',
    initialPoseTime: 0,
  });
  heroAssembly.hero.root.position.set(heroStartPos.x, heroStartPos.y, heroStartPos.z);

  const locomotion = createPlayerLocomotion({
    physics,
    entityId: heroEntityId,
    initialPosition: heroStartPos,
    initialYawRad: 0,
    tuning,
  });

  const lockOn = createLockOnController(physics, { tuning });
  const camera = createThirdPersonCamera(scene, physics, {
    name: 'm3-third-person-camera',
    tuning,
    initialHeroPos: heroStartPos,
    initialYawRad: 0,
    initialPitchDeg: 13,
    reducedMotion,
  });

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
    initialYawRad: 0,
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
    tier: initialTier,
    reducedMotion,
    namePrefix: 'm3-combat-vfx',
  });
  const audio = createWebAudioEngine();

  // 3. Enemy spawner + Group coordinator
  const coordinator = createGroupCombatCoordinator({ tuning });
  const blueprints: readonly EnemySpawnBlueprint[] = extraEnemies
    ? [...PRIMARY_SPAWNS, ...EXTRA_SPAWNS]
    : PRIMARY_SPAWNS;

  const enemies: EnemyEntityRuntime[] = [];
  const enemyShadowCasters: Mesh[] = [];

  for (let i = 0; i < blueprints.length; i += 1) {
    const bp = blueprints[i]!;
    const def = bundle.enemies.enemies.find((e) => e.id === bp.enemyId);
    if (!def) {
      throw new Error(`Missing enemy definition "${bp.enemyId}".`);
    }
    const spawnX = sampleLaneCenterX(bp.z) + bp.xOffset;
    const spawnY = sampleGround(spawnX, bp.z);
    const homePos: Vec3 = { x: spawnX, y: spawnY, z: bp.z };

    physics.createCharacter(
      bp.instanceId,
      homePos,
      def.radiusM,
      def.heightM,
      'enemy',
      CollisionMask.ENVIRONMENT | CollisionMask.PLAYER,
    );

    const enemySm = createEnemyStateMachine({
      config: {
        instanceId: bp.instanceId,
        enemyId: bp.enemyId,
        homePosition: homePos,
        patrolRadiusM: bp.patrolRadiusM,
        seed: seed + i * 37,
      },
      waypointGraph,
      enemies: bundle.enemies,
      attacks: bundle.attacks,
      tuning,
    });

    const profile = createEnemyProfileDriver(
      bp.enemyId,
      seed + i * 53,
      bundle.enemies,
      bundle.attacks,
      tuning,
    );

    const isPrimary = i < PRIMARY_SPAWNS.length;
    const texSize: 128 | 256 = isPrimary ? 256 : 128;

    if (bp.enemyId === 'ash-hound') {
      const houndAsset = createAshHoundMesh(scene, {
        seed: 2002 + i,
        textureSize: texSize,
        namePrefix: `m3-${bp.instanceId}`,
      });
      const houndRig = createBabylonHoundRig(scene, `m3-${bp.instanceId}-rig`);
      for (const lodMesh of houndAsset.lods) {
        lodMesh.skeleton = houndRig.skeleton;
      }
      houndRig.attachSocketsToMesh(houndAsset.lods[0]);
      houndAsset.root.position.set(homePos.x, homePos.y, homePos.z);
      houndAsset.root.rotation.y = Math.PI;
      const houndEvaluator = createHoundPoseEvaluator();
      houndEvaluator.setEntityWorldTransform(bp.instanceId, homePos, Math.PI);
      houndEvaluator.stepEntityPose({
        entityId: bp.instanceId,
        clipId: 'hound-idle',
        normalizedTime: 0,
        blendWeight: 1,
        frozenByHitStop: false,
      });
      houndRig.applyPose(houndEvaluator.getEvaluatedPose(bp.instanceId));

      if (isPrimary) {
        enemyShadowCasters.push(houndAsset.lods[0]);
      }

      enemies.push({
        instanceId: bp.instanceId,
        enemyId: bp.enemyId,
        def,
        sm: enemySm,
        profile,
        homePosition: homePos,
        initialYawRad: Math.PI,
        position: { ...homePos },
        facingYawRad: Math.PI,
        prevState: 'patrol',
        prevClipId: 'hound-idle',
        loopTimeSec: 0,
        deathTimeSec: 0,
        postRecoverCooldownTicks: 0,
        forcedAttack: null,
        forcedAttackCounter: 0,
        cindersAwarded: false,
        houndAsset,
        houndRig,
        houndEvaluator,
      });
    } else {
      const humanoidAsset =
        bp.enemyId === 'fallen-knight'
          ? createFallenKnightAsset(scene, {
              seed: 2003 + i,
              textureSize: texSize,
              namePrefix: `m3-${bp.instanceId}`,
            })
          : createHollowSoldierAsset(scene, {
              seed: 2001 + i,
              textureSize: texSize,
              namePrefix: `m3-${bp.instanceId}`,
            });
      const rigDef = bp.enemyId === 'fallen-knight' ? ELITE_RIG_DEF : SOLDIER_RIG_DEF;
      const humanoidEvaluator = createEnemyHumanoidPoseEvaluator(rigDef);
      humanoidAsset.root.position.set(homePos.x, homePos.y, homePos.z);
      humanoidAsset.root.rotation.y = Math.PI;
      humanoidEvaluator.setEntityWorldTransform(bp.instanceId, homePos, Math.PI);
      humanoidEvaluator.stepEntityPose({
        entityId: bp.instanceId,
        clipId: 'enemy-patrol',
        normalizedTime: 0,
        blendWeight: 1,
        frozenByHitStop: false,
      });
      humanoidAsset.rig.applyPose(humanoidEvaluator.getEvaluatedPose(bp.instanceId));

      if (isPrimary) {
        enemyShadowCasters.push(humanoidAsset.lods[0]);
      }

      enemies.push({
        instanceId: bp.instanceId,
        enemyId: bp.enemyId,
        def,
        sm: enemySm,
        profile,
        homePosition: homePos,
        initialYawRad: Math.PI,
        position: { ...homePos },
        facingYawRad: Math.PI,
        prevState: 'patrol',
        prevClipId: 'enemy-patrol',
        loopTimeSec: 0,
        deathTimeSec: 0,
        postRecoverCooldownTicks: 0,
        forcedAttack: null,
        forcedAttackCounter: 0,
        cindersAwarded: false,
        humanoidAsset,
        humanoidEvaluator,
      });
    }
  }

  // 4. Lighting & Ambient Embers
  const brazierEmbers = lane.brazierAnchors.map((a) => a.emberCorePosition);
  const filteredLaneCasters = lane.shadowCasters.filter((m) => m !== lane.terrainMesh);
  const heroShadowMeshes = [
    heroAssembly.hero.lods[0],
    heroAssembly.sword.lods[0],
    heroAssembly.shield.lods[0],
    ...enemyShadowCasters,
  ];
  const lighting = createAtmosphereLighting(scene, {
    tier: initialTier,
    camera: camera.camera,
    brazierPositions: brazierEmbers,
    shadowCasters: [...filteredLaneCasters, ...heroShadowMeshes],
  });
  const emberVfx = createEmberVfx(scene, {
    tier: initialTier,
    brazierPositions: brazierEmbers,
    laneCenterZ: 11,
  });

  // 5. Simulation telemetry & input
  let tickCount = 0;
  let droppedMs = 0;
  let lastFrameIntervalMs = 0;
  let lastFrameTimestamp = performance.now();
  let lastHudEmitMs = -HUD_EMIT_MIN_INTERVAL_MS;
  let lastHudKey = '';
  let uniqueSwingViolations = 0;
  let lastTriggeredShakeM = 0;
  let pounceClampedCount = 0;
  let pounceObstacleHits = 0;
  let healInterruptCount = 0;
  let lastOutcome: string | null = null;
  let prevPlayerSnapshot: CombatActorSnapshot = sm.getSnapshot();
  let programmaticGuardHeld = false;
  let pendingSyntheticActions: Partial<
    Record<
      'lightAttack' | 'heavyAttack' | 'dodge' | 'parry' | 'skill1' | 'skill2' | 'heal',
      boolean
    >
  > = {};
  let pendingActionInputMs: number | null = null;
  let awaitingRenderAckMs: number | null = null;
  let disposed = false;

  const trackedSwingHits = new Map<string, Set<string>>();
  const clock = createSimulationClock();
  const inputManager = createBrowserInputManager(canvas, {
    onPointerLockChange: (locked) => {
      if (!locked) {
        inputManager.clearAll();
      }
    },
  });

  const buildEnemySnapshot = (e: EnemyEntityRuntime): M3EnemyRuntimeSnapshot => {
    const ai = e.sm.getSnapshot();
    const forced = e.forcedAttack;
    const state: EnemyAiState = forced ? forced.phase : ai.state;
    const activeAttackId = forced ? forced.attack.id : ai.attackIntent.attackId;
    const attackPhase = forced ? forced.phase : ai.attackIntent.phase;
    const attackInstanceId = forced ? forced.attackInstanceId : ai.attackIntent.attackInstanceId;
    const unblockableActive = forced
      ? forced.phase === 'telegraph' && forced.attack.unblockable
      : ai.state === 'telegraph' && ai.attackIntent.unblockable;

    return {
      instanceId: e.instanceId,
      enemyId: e.enemyId,
      name: e.def.name,
      tier: e.def.tier === 'elite' ? 'elite' : 'basic',
      state,
      hp: ai.hp,
      maxHp: ai.maxHp,
      defense: ai.defense,
      poiseAccumulated: ai.poiseAccumulated,
      maxPoise: ai.maxPoise,
      position: roundVec3(e.position),
      facingYawRad: Number(e.facingYawRad.toFixed(4)),
      hasPlayerLos: ai.hasPlayerLos,
      distanceToPlayerM: Number(ai.distanceToPlayerM.toFixed(4)),
      hasAttackToken: ai.hasAttackToken,
      guarding: ai.guarding,
      riposteEligible: ai.riposteEligible,
      unblockableActive,
      activeAttackId,
      attackPhase,
      attackInstanceId,
      replanCount: ai.replanCount,
      lastReplanTick: ai.lastReplanTick,
    };
  };

  const selectPrimaryTargetEnemy = (
    enemySnapshots: readonly M3EnemyRuntimeSnapshot[],
    lockedTargetId: string | null,
  ): M3EnemyRuntimeSnapshot | null => {
    if (lockedTargetId) {
      const locked = enemySnapshots.find((e) => e.instanceId === lockedTargetId);
      if (locked) return locked;
    }
    const aliveSorted = enemySnapshots
      .filter((e) => e.hp > 0)
      .sort((a, b) => a.distanceToPlayerM - b.distanceToPlayerM);
    return aliveSorted[0] ?? enemySnapshots[0] ?? null;
  };

  const buildHudSnapshot = (): M3HudSnapshot => {
    const vis = visibilityController.getState();
    const snap = sm.getSnapshot();
    const loco = locomotion.getState();
    const lock = lockOn.getState();
    const shieldState = emberShield.getState();
    const healState = flaskHeal.getState();
    const enemySnaps = enemies.map(buildEnemySnapshot);
    const coordSnap = coordinator.getSnapshot();
    const target = selectPrimaryTargetEnemy(enemySnaps, lock.targetId);
    const aliveCount = enemySnaps.filter((e) => e.hp > 0).length;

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
      lastOutcome: lastOutcome !== null ? String(lastOutcome) : null,
      targetId: target?.instanceId ?? null,
      targetName: target?.name ?? null,
      targetHp: target?.hp ?? 0,
      targetMaxHp: target?.maxHp ?? 1,
      targetPoise: target?.poiseAccumulated ?? 0,
      targetMaxPoise: target?.maxPoise ?? 1,
      targetState: target?.state ?? 'idle',
      targetGuarding: target?.guarding ?? false,
      targetUnblockable: target?.unblockableActive ?? false,
      targetRiposteEligible: target?.riposteEligible ?? false,
      targetHasToken: target?.hasAttackToken ?? false,
      activeRegularCount: coordSnap.activeRegularIds.length,
      maxActiveRegular: coordSnap.maxActiveRegular,
      tokenHolderCount: coordSnap.tokenHolderIds.length,
      maxAttackTokens: coordSnap.maxAttackTokens,
      aliveCount,
      totalEnemies: enemySnaps.length,
    };
  };

  const emitHudIfNeeded = (force = false): void => {
    if (!options.onHudSnapshot || disposed) return;
    const now = performance.now();
    const snap = buildHudSnapshot();
    const discreteKey = `${snap.paused}|${snap.requiresExplicitResume}|${snap.reducedMotion}|${snap.hp}|${snap.flaskCharges}|${snap.cinders}|${snap.combatState}|${snap.targetId ?? ''}|${snap.targetHp}|${snap.targetState}|${snap.targetUnblockable}|${snap.lockedTargetId ?? ''}|${snap.tokenHolderCount}|${snap.lastOutcome ?? ''}`;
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
      emitHudIfNeeded(true);
      syncWindowGlobal();
    },
  });
  const detachVisibility = visibilityController.attachBrowserListeners(window, document);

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

  const stepEnemyPose = (e: EnemyEntityRuntime, frozenByHitStop: boolean): void => {
    const ai = e.sm.getSnapshot();
    const forced = e.forcedAttack;
    const activeState: EnemyAiState = forced ? forced.phase : ai.state;
    const activeAtkId = forced ? forced.attack.id : ai.attackIntent.attackId;
    const phaseTick = forced ? forced.phaseTick : ai.stateTick;
    const phaseTotalTicks = forced ? forced.phaseTotalTicks : ai.stateTotalTicks;

    if (e.enemyId === 'ash-hound' && e.houndEvaluator && e.houndRig && e.houndAsset) {
      let clipId = 'hound-idle';
      let normalizedTime = 0;

      if (activeState === 'dead') {
        clipId = 'hound-death';
        const dur = e.houndEvaluator.getClip(clipId)?.durationSec ?? 0.95;
        e.deathTimeSec = Math.min(dur, e.deathTimeSec + FIXED_DT_SEC);
        normalizedTime = Math.min(1, e.deathTimeSec / dur);
      } else if (activeState === 'stagger') {
        clipId = 'hound-stagger';
        normalizedTime =
          phaseTotalTicks > 0 ? Math.max(0, Math.min(1, phaseTick / phaseTotalTicks)) : 0;
      } else if (
        (activeState === 'telegraph' || activeState === 'active' || activeState === 'recover') &&
        activeAtkId
      ) {
        clipId = 'hound-pounce';
        const markers = e.houndEvaluator.getClip(clipId)?.markers ?? [];
        normalizedTime = computeAttackClipNormalizedTime(
          markers,
          activeState,
          phaseTick,
          phaseTotalTicks,
        );
      } else if (activeState === 'strafe') {
        clipId = 'hound-flank';
      } else if (activeState === 'chase') {
        clipId = 'hound-chase';
      } else if (activeState === 'patrol' || activeState === 'search' || activeState === 'return') {
        clipId = 'hound-patrol';
      } else {
        clipId = 'hound-idle';
      }

      const clip = HOUND_CLIPS.find((c) => c.id === clipId);
      if (clip?.loop) {
        if (clipId !== e.prevClipId) {
          e.loopTimeSec = 0;
        } else if (!frozenByHitStop) {
          e.loopTimeSec = (e.loopTimeSec + FIXED_DT_SEC) % clip.durationSec;
        }
        normalizedTime = e.loopTimeSec / clip.durationSec;
      }

      const blendWeight = clipId !== e.prevClipId ? 0.35 : 1.0;
      e.houndEvaluator.setEntityWorldTransform(e.instanceId, e.position, e.facingYawRad);
      e.houndEvaluator.stepEntityPose({
        entityId: e.instanceId,
        clipId,
        normalizedTime,
        blendWeight,
        frozenByHitStop,
      });
      e.houndRig.applyPose(e.houndEvaluator.getEvaluatedPose(e.instanceId));
      e.houndAsset.root.position.set(e.position.x, e.position.y, e.position.z);
      e.houndAsset.root.rotation.y = e.facingYawRad;
      e.prevClipId = clipId;
      return;
    }

    if (e.humanoidEvaluator && e.humanoidAsset) {
      let clipId = 'enemy-patrol';
      let normalizedTime = 0;

      if (activeState === 'dead') {
        clipId = 'enemy-death';
        const dur = e.humanoidEvaluator.getClip(clipId)?.durationSec ?? 1.35;
        e.deathTimeSec = Math.min(dur, e.deathTimeSec + FIXED_DT_SEC);
        normalizedTime = Math.min(1, e.deathTimeSec / dur);
      } else if (activeState === 'stagger') {
        clipId = 'enemy-stagger';
        normalizedTime =
          phaseTotalTicks > 0 ? Math.max(0, Math.min(1, phaseTick / phaseTotalTicks)) : 0;
      } else if (
        (activeState === 'telegraph' || activeState === 'active' || activeState === 'recover') &&
        activeAtkId
      ) {
        clipId =
          activeAtkId === 'elite-overhead'
            ? 'enemy-elite-overhead'
            : activeAtkId === 'elite-sweep'
              ? 'enemy-elite-sweep'
              : 'enemy-soldier-slash';
        const markers = e.humanoidEvaluator.getClip(clipId)?.markers ?? [];
        normalizedTime = computeAttackClipNormalizedTime(
          markers,
          activeState,
          phaseTick,
          phaseTotalTicks,
        );
      } else if (ai.guarding) {
        clipId = 'enemy-guard';
      } else if (activeState === 'strafe') {
        clipId = 'enemy-strafe';
      } else if (activeState === 'chase') {
        clipId = 'enemy-chase';
      } else {
        clipId = 'enemy-patrol';
      }

      const clip = ENEMY_HUMANOID_CLIPS.find((c) => c.id === clipId);
      if (activeState === 'sleep') {
        normalizedTime = 0;
      } else if (clip?.loop) {
        if (clipId !== e.prevClipId) {
          e.loopTimeSec = 0;
        } else if (!frozenByHitStop) {
          e.loopTimeSec = (e.loopTimeSec + FIXED_DT_SEC) % clip.durationSec;
        }
        normalizedTime = e.loopTimeSec / clip.durationSec;
      }

      const blendWeight = clipId !== e.prevClipId ? 0.35 : 1.0;
      e.humanoidEvaluator.setEntityWorldTransform(e.instanceId, e.position, e.facingYawRad);
      e.humanoidEvaluator.stepEntityPose({
        entityId: e.instanceId,
        clipId,
        normalizedTime,
        blendWeight,
        frozenByHitStop,
      });
      e.humanoidAsset.rig.applyPose(e.humanoidEvaluator.getEvaluatedPose(e.instanceId));
      e.humanoidAsset.root.position.set(e.position.x, e.position.y, e.position.z);
      e.humanoidAsset.root.rotation.y = e.facingYawRad;
      e.prevClipId = clipId;
    }
  };

  const resolveEnemyHitOnPlayer = (
    e: EnemyEntityRuntime,
    attackDef: AttackDefinition,
    playerSnap: CombatActorSnapshot,
    playerPos: Vec3,
  ): void => {
    const hitResult = computeEnemyHitOutcome({
      enemyId: e.enemyId,
      attackId: attackDef.id,
      attackerPosition: e.position,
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

    lastOutcome = `${e.instanceId}:${hitResult.outcome}`;
    const contactPt: Vec3 = {
      x: (playerPos.x + e.position.x) * 0.5,
      y: playerPos.y + 1.15,
      z: (playerPos.z + e.position.z) * 0.5,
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
      e.forcedAttack = null;
      e.sm.triggerParryStaggered(counterMs, tickCount);
      coordinator.releaseToken(e.instanceId);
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
      e.forcedAttack = null;
      e.sm.triggerParryStaggered(counterMs, tickCount);
      coordinator.releaseToken(e.instanceId);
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
        healInterruptCount += 1;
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

    // Unblocked hit on player
    if (hitResult.poiseDamageApplied > 0) {
      const pPoise = playerPoise.applyPoiseDamage(hitResult.poiseDamageApplied, tickCount);
      if (pPoise.staggerTriggered || attackDef.unblockable) {
        if (flaskHeal.getState().inProgress) {
          flaskHeal.interrupt();
          healInterruptCount += 1;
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

  const stepOneTick = (monotonicMs: number): void => {
    const simStart = performance.now();
    tickCount += 1;
    const elapsedSec = tickCount * FIXED_DT_SEC;
    const input = inputManager.sampleSnapshot(tickCount, monotonicMs);

    if (input.pressed.pause) {
      visibilityController.pause('manual');
      return;
    }

    const currentHeroPos = locomotion.getState().position;
    const lockCandidates: readonly LockOnTargetCandidate[] = enemies.map((e) => {
      const ai = e.sm.getSnapshot();
      return {
        id: e.instanceId,
        position: e.position,
        aimHeightM: e.enemyId === 'ash-hound' ? 0.85 : e.def.heightM * 0.7,
        alive: ai.hp > 0,
      };
    });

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
      interact: Boolean(input.pressed.interact),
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

    // Auto-riposte against nearest riposte-eligible enemy within 2.4m
    const preSnap = sm.getSnapshot();
    let riposteStarted = false;
    if (mergedPressed.lightAttack && !preSnap.movementLocked) {
      let bestRiposteEnemy: EnemyEntityRuntime | null = null;
      let bestDist = 2.45;
      for (const e of enemies) {
        const ai = e.sm.getSnapshot();
        if (ai.hp <= 0 || !ai.riposteEligible) continue;
        const d = distXZ(currentHeroPos, e.position);
        if (d <= bestDist) {
          bestDist = d;
          bestRiposteEnemy = e;
        }
      }
      if (bestRiposteEnemy) {
        riposteStarted = sm.startRiposte(
          monotonicMs,
          tickCount,
          currentHeroPos,
          bestRiposteEnemy.position,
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

    // Hero locomotion moveCharacter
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

    const visualYaw = currSnap.movementLocked ? currSnap.facingYawRad : locoState.yawRad;
    sm.setFacingYaw(visualYaw);

    combatAnimator.step({
      snapshot: currSnap,
      gait: locoState.gait,
      speedMps: locoState.speedMps,
      position: locoState.position,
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

    // Player weapon sweep vs alive enemies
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
        locoState.position,
        visualYaw,
      );

      if (sweep) {
        combatVfx.updateSwordTrail(true, sweep.currBase, sweep.currTip, FIXED_DT_SEC);

        if (!hitStopFrozen) {
          let swingSet = trackedSwingHits.get(currSnap.attackInstanceId);
          if (!swingSet) {
            swingSet = new Set<string>();
            trackedSwingHits.set(currSnap.attackInstanceId, swingSet);
          }

          const enemyHurtboxes: HurtboxState[] = [];
          for (const e of enemies) {
            const ai = e.sm.getSnapshot();
            if (ai.hp <= 0) continue;
            enemyHurtboxes.push({
              entityId: e.instanceId,
              faction: 'enemy',
              center: {
                x: e.position.x,
                y: e.position.y + e.def.heightM * 0.5,
                z: e.position.z,
              },
              radiusM: e.def.radiusM,
              halfHeightM: e.def.heightM * 0.5,
              invulnerable: false,
            });
          }

          const sweepResult = evaluateWeaponSweepHits(
            sweep,
            enemyHurtboxes,
            new Set(currSnap.hitTargetIds),
            'player',
          );

          for (const hit of sweepResult.hits) {
            if (swingSet.has(hit.targetId)) {
              uniqueSwingViolations += 1;
              continue;
            }
            const target = enemies.find((e) => e.instanceId === hit.targetId);
            if (!target) continue;

            const preTargetSnap = target.sm.getSnapshot();
            const hitRes = sm.recordHitLanded(hit.targetId, target.def.defense, false);
            if (!hitRes.accepted) {
              if (hitRes.reason === 'duplicate-target') {
                uniqueSwingViolations += 1;
              }
              continue;
            }
            swingSet.add(hit.targetId);

            const isGuarding = target.forcedAttack ? false : preTargetSnap.guarding;
            const guardCheck = computePlayerHitAgainstEnemyGuard({
              enemyId: target.enemyId,
              enemyGuarding: isGuarding,
              enemyPosition: target.position,
              enemyFacingYawRad: target.facingYawRad,
              playerPosition: locoState.position,
              incomingDamage: hitRes.damage,
              incomingPoiseDamage: hitRes.poiseDamage,
              enemiesCatalog: bundle.enemies,
              tuning,
            });

            const effectiveDamage =
              guardCheck.outcome === 'blocked' ? guardCheck.damageApplied : hitRes.damage;
            const effectivePoise = guardCheck.outcome === 'blocked' ? 0 : hitRes.poiseDamage;

            const dmgReport = target.sm.applyIncomingDamage(
              effectiveDamage,
              effectivePoise,
              tickCount,
            );
            if (dmgReport.staggerTriggered || dmgReport.killed) {
              target.forcedAttack = null;
              coordinator.releaseToken(target.instanceId);
              combatVfx.hideUnblockableGlyph();
            }

            if (dmgReport.killed && !target.cindersAwarded) {
              target.cindersAwarded = true;
              playerCinders += target.def.rewardCinders;
              sm.grantResonance(tuning.combat.resonance.gainOnKill);
            }

            lastOutcome =
              guardCheck.outcome === 'blocked'
                ? `blocked:${target.instanceId}:${effectiveDamage}`
                : dmgReport.killed
                  ? `killed:${target.instanceId}:${effectiveDamage}`
                  : `hit:${target.instanceId}:${effectiveDamage}`;

            const isHeavy =
              currSnap.activeAttackId === 'player-heavy' ||
              currSnap.activeAttackId === 'player-ashen-strike' ||
              currSnap.activeAttackId === 'player-riposte';
            const hitStopMs = isHeavy
              ? tuning.combat.hitStop.heavyMs
              : tuning.combat.hitStop.lightMs;
            sm.applyHitStop(hitStopMs);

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

    // 6. Coordinator + Enemy AI + Havok Enemy Movement
    const envRaycast = (o: Vec3, d: Vec3, maxDistM: number) =>
      physics.raycastEnvironment(o, d, maxDistM);

    const coordInputs: CoordinatorAgentInput[] = enemies.map((e) => {
      const ai = e.sm.getSnapshot();
      const state: EnemyAiState = e.forcedAttack ? e.forcedAttack.phase : ai.state;
      const wantsToken =
        ai.hp > 0 &&
        (state === 'chase' ||
          state === 'strafe' ||
          state === 'telegraph' ||
          state === 'active' ||
          state === 'recover');
      return {
        instanceId: e.instanceId,
        tier: e.def.tier,
        state,
        position: e.position,
        distanceToPlayerM: distXZ(e.position, locoState.position),
        wantsAttackToken: wantsToken,
        inAttackCooldown: e.postRecoverCooldownTicks > 0,
      };
    });

    const directives = coordinator.evaluate(coordInputs, locoState.position);

    for (const e of enemies) {
      const currCharPos = physics.getCharacterPosition(e.instanceId);
      if (currCharPos) {
        e.position = { ...currCharPos };
      }

      if (hitStopFrozen) {
        physics.moveCharacter({
          entityId: e.instanceId,
          desiredVelocity: { x: 0, y: 0, z: 0 },
          dtSec: FIXED_DT_SEC,
          maxSlopeDeg: tuning.hero.maxSlopeDeg,
          maxStepHeightM: tuning.hero.maxStepHeightM,
        });
        stepEnemyPose(e, true);
        continue;
      }

      const directive = directives.get(e.instanceId) ?? {
        isActiveInProximity: true,
        hasAttackToken: false,
        strafeDirectionSign: 1 as const,
      };

      const prevEnemyPos = { ...e.position };
      const forced = e.forcedAttack;

      if (forced && e.sm.getSnapshot().hp > 0) {
        forced.phaseTick += 1;
        const desiredVel: Vec3 = { x: 0, y: 0, z: 0 };

        if (forced.phase === 'telegraph') {
          if (forced.phaseTick <= Math.floor(forced.phaseTotalTicks * 0.65)) {
            e.facingYawRad = yawBetween(e.position, locoState.position, e.facingYawRad);
          }
          if (forced.phaseTick >= forced.phaseTotalTicks) {
            forced.phase = 'active';
            forced.phaseTick = 0;
            forced.phaseTotalTicks = Math.max(1, msToTicks(forced.attack.activeMs));
            if (forced.attack.unblockable) {
              combatVfx.hideUnblockableGlyph();
            }
          }
          physics.moveCharacter({
            entityId: e.instanceId,
            desiredVelocity: desiredVel,
            dtSec: FIXED_DT_SEC,
            maxSlopeDeg: tuning.hero.maxSlopeDeg,
            maxStepHeightM: tuning.hero.maxStepHeightM,
          });
        } else if (forced.phase === 'active') {
          let hitHeroBySweep = false;
          if (e.enemyId === 'ash-hound' && forced.attack.hitShape === 'lunge-capsule') {
            const pounceRes = stepHoundPounceMotion({
              entityId: e.instanceId,
              physics,
              currentPosition: e.position,
              facingYawRad: e.facingYawRad,
              dtSec: FIXED_DT_SEC,
              substeps: 6,
              enemiesCatalog: bundle.enemies,
              attacksCatalog: bundle.attacks,
              tuning,
            });
            if (pounceRes.clampedBySweep) pounceClampedCount += 1;
            if (pounceRes.hitObstacle) pounceObstacleHits += 1;
            hitHeroBySweep = pounceRes.hitPlayer;
            e.position = { ...pounceRes.moveResult.position };
          } else {
            physics.moveCharacter({
              entityId: e.instanceId,
              desiredVelocity: desiredVel,
              dtSec: FIXED_DT_SEC,
              maxSlopeDeg: tuning.hero.maxSlopeDeg,
              maxStepHeightM: tuning.hero.maxStepHeightM,
            });
          }

          if (!forced.hitTargetIds.has(heroEntityId)) {
            const distNow = distXZ(e.position, locoState.position);
            const distPrev = distXZ(prevEnemyPos, locoState.position);
            const minDist = Math.min(distNow, distPrev);
            const reach = Math.max(1.8, forced.attack.rangeM + 0.35);
            const dx = locoState.position.x - e.position.x;
            const dz = locoState.position.z - e.position.z;
            const len = Math.hypot(dx, dz);
            const fwdDot =
              len > 1e-4
                ? (dx / len) * Math.sin(e.facingYawRad) + (dz / len) * Math.cos(e.facingYawRad)
                : 1;
            if (hitHeroBySweep || (minDist <= reach && fwdDot >= 0.15)) {
              forced.hitTargetIds.add(heroEntityId);
              resolveEnemyHitOnPlayer(e, forced.attack, currSnap, locoState.position);
            }
          }

          if (
            e.forcedAttack &&
            forced.phase === 'active' &&
            forced.phaseTick >= forced.phaseTotalTicks
          ) {
            forced.phase = 'recover';
            forced.phaseTick = 0;
            forced.phaseTotalTicks = Math.max(1, msToTicks(forced.attack.recoveryMs));
          }
        } else {
          // recover
          physics.moveCharacter({
            entityId: e.instanceId,
            desiredVelocity: desiredVel,
            dtSec: FIXED_DT_SEC,
            maxSlopeDeg: tuning.hero.maxSlopeDeg,
            maxStepHeightM: tuning.hero.maxStepHeightM,
          });
          if (forced.phaseTick >= forced.phaseTotalTicks) {
            e.forcedAttack = null;
            e.postRecoverCooldownTicks = msToTicks(500);
          }
        }
      } else {
        const aiSnap = e.sm.step({
          tick: tickCount,
          playerPosition: locoState.position,
          playerAlive: playerHp > 0,
          playerSprinting: currSnap.state === 'sprint',
          currentPosition: e.position,
          raycastEnvironment: envRaycast,
          hasAttackToken: directive.hasAttackToken,
          isActiveInProximity: directive.isActiveInProximity,
          strafeDirectionSign: directive.strafeDirectionSign,
        });

        e.facingYawRad = aiSnap.facingYawRad;
        if (e.prevState !== 'telegraph' && aiSnap.state === 'telegraph') {
          if (aiSnap.attackIntent.unblockable) {
            combatVfx.showUnblockableGlyph(
              { x: e.position.x, y: e.position.y + e.def.heightM + 0.25, z: e.position.z },
              aiSnap.stateTotalTicks * FIXED_DT_SEC,
            );
            audio.playSfx('unblockable-cue', 0.9);
          } else {
            audio.playSfx('enemy-telegraph', 0.8);
          }
        }
        if (e.prevState === 'telegraph' && aiSnap.state !== 'telegraph') {
          if (aiSnap.attackIntent.unblockable) {
            combatVfx.hideUnblockableGlyph();
          }
        }
        if (e.prevState === 'recover' && aiSnap.state !== 'recover') {
          e.postRecoverCooldownTicks = msToTicks(500);
        }
        e.prevState = aiSnap.state;

        if (
          aiSnap.state === 'active' &&
          aiSnap.attackIntent.attacking &&
          aiSnap.attackIntent.attackId
        ) {
          const atkId = aiSnap.attackIntent.attackId;
          const atkDef = bundle.attacks.attacks.find((a) => a.id === atkId);
          let hitHeroBySweep = false;

          if (e.enemyId === 'ash-hound' && atkId === 'hound-pounce') {
            const pounceRes = stepHoundPounceMotion({
              entityId: e.instanceId,
              physics,
              currentPosition: e.position,
              facingYawRad: aiSnap.facingYawRad,
              dtSec: FIXED_DT_SEC,
              substeps: 6,
              enemiesCatalog: bundle.enemies,
              attacksCatalog: bundle.attacks,
              tuning,
            });
            if (pounceRes.clampedBySweep) pounceClampedCount += 1;
            if (pounceRes.hitObstacle) pounceObstacleHits += 1;
            hitHeroBySweep = pounceRes.hitPlayer;
          } else {
            physics.moveCharacter({
              entityId: e.instanceId,
              desiredVelocity: aiSnap.desiredVelocity,
              dtSec: FIXED_DT_SEC,
              maxSlopeDeg: tuning.hero.maxSlopeDeg,
              maxStepHeightM: tuning.hero.maxStepHeightM,
            });
          }

          if (atkDef && e.sm.getSnapshot().hitTargetIds.indexOf(heroEntityId) === -1) {
            const distNow = distXZ(e.position, locoState.position);
            const reach = Math.max(1.8, atkDef.rangeM + 0.35);
            const dx = locoState.position.x - e.position.x;
            const dz = locoState.position.z - e.position.z;
            const len = Math.hypot(dx, dz);
            const fwdDot =
              len > 1e-4
                ? (dx / len) * Math.sin(e.facingYawRad) + (dz / len) * Math.cos(e.facingYawRad)
                : 1;
            if (hitHeroBySweep || (distNow <= reach && fwdDot >= 0.15)) {
              if (e.sm.recordHitTarget(heroEntityId)) {
                resolveEnemyHitOnPlayer(e, atkDef, currSnap, locoState.position);
              }
            }
          }
        } else {
          const moveVel =
            e.enemyId === 'ash-hound' && aiSnap.state === 'strafe'
              ? e.profile.computeFlankVelocity(
                  e.position,
                  locoState.position,
                  directive.strafeDirectionSign,
                  3.8,
                )
              : aiSnap.desiredVelocity;
          physics.moveCharacter({
            entityId: e.instanceId,
            desiredVelocity: aiSnap.hp > 0 ? moveVel : { x: 0, y: 0, z: 0 },
            dtSec: FIXED_DT_SEC,
            maxSlopeDeg: tuning.hero.maxSlopeDeg,
            maxStepHeightM: tuning.hero.maxStepHeightM,
          });
        }
      }

      if (e.postRecoverCooldownTicks > 0) {
        e.postRecoverCooldownTicks -= 1;
      }
    }

    // 7. Single Havok stepWorld per fixed simulation tick
    physics.stepWorld(FIXED_DT_SEC);

    // Sync post-step world positions & step enemy poses
    const heroPostPos = physics.getCharacterPosition(heroEntityId) ?? locoState.position;
    heroAssembly.hero.root.position.set(heroPostPos.x, heroPostPos.y, heroPostPos.z);
    heroAssembly.hero.root.rotation.y = visualYaw;

    for (const e of enemies) {
      const postPos = physics.getCharacterPosition(e.instanceId);
      if (postPos) {
        e.position = { ...postPos };
      }
      stepEnemyPose(e, hitStopFrozen);
    }

    const shieldState = emberShield.getState();
    combatVfx.setEmberShieldActive(
      { x: heroPostPos.x, y: heroPostPos.y, z: heroPostPos.z },
      shieldState.active,
    );
    combatVfx.update(FIXED_DT_SEC);
    lighting.update(elapsedSec);
    emberVfx.update(elapsedSec);

    prevPlayerSnapshot = sm.getSnapshot();
    runtime.recordSimTickMs(performance.now() - simStart);
  };

  const buildSnapshot = (): M3SceneSnapshot => {
    const metrics = runtime.getMetricsSnapshot(lastFrameIntervalMs);
    const snap = sm.getSnapshot();
    const loco = locomotion.getState();
    const lock = lockOn.getState();
    const healState = flaskHeal.getState();
    const shieldState = emberShield.getState();
    const liveShakeM = reducedMotion
      ? 0
      : Math.max(camera.getLastShakeAmplitudeM(), lastTriggeredShakeM);

    return {
      ready: !disposed && tickCount > 0,
      seed,
      tier: runtime.tier.id,
      extraEnemies,
      tickCount,
      droppedMs: Number(droppedMs.toFixed(3)),
      physicsEnabledInScene: scene.physicsEnabled,
      reducedMotion,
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
      enemies: enemies.map(buildEnemySnapshot),
      coordinator: coordinator.getSnapshot(),
      renderer: metrics.rendererInfo,
      metrics: {
        ...metrics,
        ackP95Ms: Number(ackTracker.getP95AckLatencyMs().toFixed(3)),
        ackSampleCount: ackTracker.getSampleCount(),
        uniqueSwingViolations,
        lastShakeAmplitudeM: Number(liveShakeM.toFixed(4)),
        vfx: combatVfx.getStats(),
        audioActiveVoices: audio.getActiveVoiceCount(),
        audioUnlocked: audio.isUnlocked(),
        stepWorldCount: physics.getWorldStepCount(),
        pounceClampedCount,
        pounceObstacleHits,
        healInterruptCount,
      },
    };
  };

  const triggerEnemyAttack = (instanceId: string, attackId?: string): M3SceneSnapshot => {
    if (disposed) return buildSnapshot();
    const target = enemies.find((e) => e.instanceId === instanceId);
    if (!target || target.sm.getSnapshot().hp <= 0) {
      return buildSnapshot();
    }
    const desiredId = attackId ?? target.profile.spec.attacks[0]?.id;
    const attackDef =
      target.profile.spec.attacks.find((a) => a.id === desiredId) ?? target.profile.spec.attacks[0];
    if (!attackDef) {
      return buildSnapshot();
    }

    target.forcedAttackCounter += 1;
    const startupTicks = Math.max(1, msToTicks(attackDef.startupMs));
    target.facingYawRad = yawBetween(
      target.position,
      locomotion.getState().position,
      target.facingYawRad,
    );
    target.forcedAttack = {
      attack: attackDef,
      attackInstanceId: `${target.instanceId}-forced-${target.forcedAttackCounter}`,
      phase: 'telegraph',
      phaseTick: 0,
      phaseTotalTicks: startupTicks,
      hitTargetIds: new Set<string>(),
    };

    if (attackDef.unblockable) {
      combatVfx.showUnblockableGlyph(
        {
          x: target.position.x,
          y: target.position.y + target.def.heightM + 0.25,
          z: target.position.z,
        },
        startupTicks * FIXED_DT_SEC,
      );
      audio.playSfx('unblockable-cue', 0.9);
    } else {
      combatVfx.hideUnblockableGlyph();
      audio.playSfx('enemy-telegraph', 0.85);
    }

    stepEnemyPose(target, false);
    scene.render();
    emitHudIfNeeded(true);
    syncWindowGlobal();
    return buildSnapshot();
  };

  const setHeroPositionForTest = (pos: Vec3, yawRad?: number): M3SceneSnapshot => {
    if (disposed) return buildSnapshot();
    const clampedY = Number.isFinite(pos.y) ? pos.y : sampleGround(pos.x, pos.z);
    const targetPos: Vec3 = { x: pos.x, y: clampedY, z: pos.z };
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
    scene.render();
    emitHudIfNeeded(true);
    syncWindowGlobal();
    return buildSnapshot();
  };

  const triggerActionForTest = (action: M3ProgrammaticAction): M3SceneSnapshot => {
    if (disposed) return buildSnapshot();
    const inputMs = performance.now();
    if (action === 'guardStart') {
      programmaticGuardHeld = true;
      pendingActionInputMs = inputMs;
    } else if (action === 'guardEnd') {
      programmaticGuardHeld = false;
    } else if (action === 'lockOn') {
      const candidates: LockOnTargetCandidate[] = enemies.map((e) => ({
        id: e.instanceId,
        position: e.position,
        aimHeightM: e.enemyId === 'ash-hound' ? 0.85 : e.def.heightM * 0.7,
        alive: e.sm.getSnapshot().hp > 0,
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

  const stepSimulationTicks = (count: number): M3SceneSnapshot => {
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

  const setCameraAngles = (yawRad: number, pitchDeg: number): M3SceneSnapshot => {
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

  const setReducedMotion = (enabled: boolean): M3SceneSnapshot => {
    if (disposed) return buildSnapshot();
    reducedMotion = Boolean(enabled);
    camera.setReducedMotion(reducedMotion);
    combatVfx.setReducedMotion(reducedMotion);
    if (reducedMotion) {
      lastTriggeredShakeM = 0;
    }
    scene.render();
    emitHudIfNeeded(true);
    syncWindowGlobal();
    return buildSnapshot();
  };

  const setQualityTier = (tierId: QualityTierId): M3SceneSnapshot => {
    if (disposed) return buildSnapshot();
    runtime.setQualityTier(tierId);
    lighting.setQualityTier(tierId);
    emberVfx.setQualityTier(tierId);
    combatVfx.setQualityTier(tierId);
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

  const resetEncounter = (): M3SceneSnapshot => {
    if (disposed) return buildSnapshot();
    coordinator.reset();
    lockOn.clearLock();
    const locoState = locomotion.reset(heroStartPos, 0);
    sm.resetOnShrineRest();
    sm.grantResonance(60);
    playerHp = sm.getSnapshot().maxHp;
    playerCinders = 0;
    playerPoise.reset();
    flaskHeal.refillAll();
    flaskHeal.interrupt();
    emberShield.clear();
    combatVfx.hideUnblockableGlyph();
    combatVfx.setEmberShieldActive(locoState.position, false);
    lastOutcome = null;
    programmaticGuardHeld = false;
    pendingSyntheticActions = {};
    prevPlayerSnapshot = sm.getSnapshot();

    heroAssembly.hero.root.position.set(
      locoState.position.x,
      locoState.position.y,
      locoState.position.z,
    );
    heroAssembly.hero.root.rotation.y = 0;

    for (const e of enemies) {
      physics.teleportCharacter(e.instanceId, e.homePosition);
      e.sm.resetAtHome();
      e.profile.reset();
      e.position = { ...e.homePosition };
      e.facingYawRad = e.initialYawRad;
      e.prevState = 'patrol';
      e.loopTimeSec = 0;
      e.deathTimeSec = 0;
      e.postRecoverCooldownTicks = 0;
      e.forcedAttack = null;
      e.cindersAwarded = false;
      stepEnemyPose(e, false);
    }

    camera.setAngles(0, 13);
    camera.update(
      {
        heroPosition: locoState.position,
        lookDeltaYawRad: 0,
        lookDeltaPitchRad: 0,
        lockOnTargetPos: null,
      },
      FIXED_DT_SEC,
    );
    scene.render();
    emitHudIfNeeded(true);
    syncWindowGlobal();
    return buildSnapshot();
  };

  const syncWindowGlobal = (): void => {
    if (!attachWindowGlobal || typeof window === 'undefined' || disposed) {
      return;
    }
    const snap = buildSnapshot();
    window.__ASHEN_M3__ = {
      ...snap,
      stepSimulationTicks,
      triggerEnemyAttack,
      setHeroPositionForTest,
      triggerActionForTest,
      setCameraAngles,
      setReducedMotion,
      setQualityTier,
      resumeFromPause,
      resetEncounter,
      getSnapshot: buildSnapshot,
    };
  };

  // Initial deterministic tick & shader compile readiness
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

    scene.render();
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
    stepSimulationTicks,
    triggerEnemyAttack,
    setHeroPositionForTest,
    triggerActionForTest,
    setReducedMotion,
    resumeFromPause,
    resetEncounter,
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
        delete window.__ASHEN_M3__;
      }
      for (const e of enemies) {
        e.humanoidAsset?.dispose();
        e.houndAsset?.dispose();
        e.houndRig?.dispose();
      }
      camera.dispose();
      locomotion.dispose();
      combatVfx.dispose();
      emberVfx.dispose();
      lighting.dispose();
      heroAssembly.dispose();
      groundAggregate.dispose();
      physics.dispose();
      lane.dispose();
      runtime.dispose();
    },
  };
}
