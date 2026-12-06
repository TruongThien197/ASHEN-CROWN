import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { PhysicsShapeType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { PhysicsAggregate } from '@babylonjs/core/Physics/v2/physicsAggregate';
import { createRuinedLaneEnvironment } from '../assets/generators/env/ruined-lane';
import { createHeroTurntable } from '../assets/generators/hero/hero-turntable';
import { ASHEN_PALETTE } from '../assets/materials/procedural-pbr';
import { createWebAudioEngine, type WebAudioEngine } from '../core/audio/web-audio-engine';
import { createSimulationClock, FIXED_DT_SEC, msToTicks } from '../core/clock/simulation-clock';
import { createVisibilityController, type PauseReason } from '../core/clock/visibility-controller';
import { createBrowserInputManager } from '../core/input/input-manager';
import { CollisionMask, type StaticColliderDef, type Vec3 } from '../core/physics/physics-port';
import { loadValidatedData } from '../data';
import type { CombatActorSnapshot, HurtboxState } from '../game/combat/combat-port';
import { createCombatStateMachine } from '../game/combat/combat-state-machine';
import { evaluateWeaponSweepHits } from '../game/combat/damage-calculator';
import {
  computeDodgeVelocity,
  createPoiseTracker,
  isRiposteEligible,
  resolveIncomingHit,
} from '../game/combat/defense-system';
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

export type DummyAttackKind = 'parryable' | 'unblockable';
export type DummyAttackPhase = 'idle' | 'startup' | 'active' | 'recovery' | 'stagger';

export type M2ProgrammaticAction =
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

export interface M2HudSnapshot {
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
  readonly emberShieldActive: boolean;
  readonly emberShieldAbsorb: number;
  readonly combatState: string;
  readonly gait: LocomotionGait;
  readonly lockedTargetId: string | null;
  readonly dummyHp: number;
  readonly dummyMaxHp: number;
  readonly dummyPoise: number;
  readonly dummyMaxPoise: number;
  readonly dummyAttackPhase: DummyAttackPhase;
  readonly dummyAttackKind: DummyAttackKind | null;
  readonly dummyStaggered: boolean;
  readonly riposteEligible: boolean;
  readonly lastOutcome: string | null;
}

export interface M2PlayerSnapshot extends CombatActorSnapshot {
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

export interface M2DummySnapshot {
  readonly id: string;
  readonly position: Vec3;
  readonly hp: number;
  readonly maxHp: number;
  readonly defense: number;
  readonly poiseAccumulated: number;
  readonly maxPoise: number;
  readonly staggered: boolean;
  readonly counterWindowTicks: number;
  readonly attackPhase: DummyAttackPhase;
  readonly attackKind: DummyAttackKind | null;
  readonly unblockableActive: boolean;
}

export interface M2MetricsSnapshot extends EngineMetricsSnapshot {
  readonly ackP95Ms: number;
  readonly ackSampleCount: number;
  readonly uniqueSwingViolations: number;
  readonly lastShakeAmplitudeM: number;
  readonly vfx: CombatVfxStats;
  readonly audioActiveVoices: number;
  readonly audioUnlocked: boolean;
  readonly stepWorldCount: number;
}

export interface M2SceneSnapshot {
  readonly ready: boolean;
  readonly seed: number;
  readonly tier: QualityTierId;
  readonly tickCount: number;
  readonly droppedMs: number;
  readonly physicsEnabledInScene: boolean;
  readonly reducedMotion: boolean;
  readonly playerState: M2PlayerSnapshot;
  readonly dummy: M2DummySnapshot;
  readonly renderer: RendererInfo;
  readonly metrics: M2MetricsSnapshot;
}

export interface M2WindowGlobal extends M2SceneSnapshot {
  setReducedMotion(enabled: boolean): M2SceneSnapshot;
  triggerDummyAttack(kind: DummyAttackKind): M2SceneSnapshot;
  resetDummy(): M2SceneSnapshot;
  triggerActionForTest(action: M2ProgrammaticAction): M2SceneSnapshot;
  stepSimulationTicks(count: number): M2SceneSnapshot;
  setCameraAngles(yawRad: number, pitchDeg: number): M2SceneSnapshot;
  resumeFromPause(): boolean;
  setQualityTier(tier: QualityTierId): M2SceneSnapshot;
  getSnapshot(): M2SceneSnapshot;
}

declare global {
  interface Window {
    __ASHEN_M2__?: M2WindowGlobal;
  }
}

export interface M2CombatSceneOptions {
  readonly seed?: number;
  readonly tier?: QualityTierId;
  readonly reducedMotion?: boolean;
  readonly attachWindowGlobal?: boolean;
  readonly onHudSnapshot?: (snapshot: M2HudSnapshot) => void;
}

export interface M2CombatSceneController {
  readonly runtime: BabylonEngineRuntime;
  readonly audio: WebAudioEngine;
  readonly seed: number;
  getSnapshot(): M2SceneSnapshot;
  setReducedMotion(enabled: boolean): M2SceneSnapshot;
  triggerDummyAttack(kind: DummyAttackKind): M2SceneSnapshot;
  resetDummy(): M2SceneSnapshot;
  triggerActionForTest(action: M2ProgrammaticAction): M2SceneSnapshot;
  stepSimulationTicks(count: number): M2SceneSnapshot;
  resumeFromPause(): boolean;
  dispose(): void;
}

const HERO_START_Z = 2.2;
const DUMMY_START_Z = 3.85;
const DUMMY_MAX_HP = 250;
const DUMMY_DEFENSE = 10;
const DUMMY_MAX_POISE = 35;
const DUMMY_STAGGER_MS = 650;
const DUMMY_RADIUS_M = 0.38;
const DUMMY_HEIGHT_M = 1.9;
const HUD_EMIT_MIN_INTERVAL_MS = 50;

function sampleLaneCenterX(z: number): number {
  return Math.sin(z * 0.055) * 0.55;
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

export async function createM2CombatScene(
  canvas: HTMLCanvasElement,
  options: M2CombatSceneOptions = {},
): Promise<M2CombatSceneController> {
  const seed = (options.seed ?? 1337) >>> 0;
  const initialTier: QualityTierId = options.tier ?? 'high';
  let reducedMotion = Boolean(options.reducedMotion);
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

  // 1. Ruined medieval lane + static Havok terrain & prop colliders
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

  physics.registerChunkColliders(
    'm2-lane-props',
    buildLaneStaticColliders((x, z) => lane.sampleGroundHeight(x, z)),
  );

  // 2. Hero assembly + weapons + 24-bone rig
  const heroEntityId = tuning.hero.id;
  const heroStartX = sampleLaneCenterX(HERO_START_Z);
  const heroStartY = lane.sampleGroundHeight(heroStartX, HERO_START_Z);
  const heroAssembly = createHeroTurntable(scene, {
    entityId: heroEntityId,
    setupLighting: false,
    createPlinth: false,
    initialPoseClip: 'idle',
    initialPoseTime: 0,
  });
  heroAssembly.hero.root.position.set(heroStartX, heroStartY, HERO_START_Z);

  // 3. Training Sentinel / Sparring Knight Dummy (multi-part beveled steel/iron/ember assembly)
  const dummyId = 'training-dummy';
  const dummyStartX = sampleLaneCenterX(DUMMY_START_Z);
  const dummyStartY = lane.sampleGroundHeight(dummyStartX, DUMMY_START_Z);
  const dummyPos: Vec3 = { x: dummyStartX, y: dummyStartY, z: DUMMY_START_Z };

  physics.createCharacter(
    dummyId,
    dummyPos,
    DUMMY_RADIUS_M,
    DUMMY_HEIGHT_M,
    'enemy',
    CollisionMask.ENVIRONMENT | CollisionMask.PLAYER,
  );

  const dummyRoot = new TransformNode('m2-training-dummy-root', scene);
  dummyRoot.position.set(dummyPos.x, dummyPos.y, dummyPos.z);
  dummyRoot.rotation.y = Math.PI; // Faces -Z toward the hero

  const dummyIronMat = new PBRMaterial('m2-dummy-iron-mat', scene);
  dummyIronMat.albedoColor = Color3.FromHexString(ASHEN_PALETTE.iron900);
  dummyIronMat.metallic = 0.78;
  dummyIronMat.roughness = 0.42;

  const dummySteelMat = new PBRMaterial('m2-dummy-steel-mat', scene);
  dummySteelMat.albedoColor = Color3.FromHexString(ASHEN_PALETTE.ash700);
  dummySteelMat.metallic = 0.85;
  dummySteelMat.roughness = 0.34;

  const dummyCoreMat = new PBRMaterial('m2-dummy-core-mat', scene);
  dummyCoreMat.albedoColor = Color3.FromHexString(ASHEN_PALETTE.ember500);
  dummyCoreMat.emissiveColor = Color3.FromHexString(ASHEN_PALETTE.ember300).scale(0.8);
  dummyCoreMat.metallic = 0.2;
  dummyCoreMat.roughness = 0.4;

  const dummyMeshes: Mesh[] = [];
  const dummyPlinth = CreateCylinder(
    'm2-dummy-plinth',
    { height: 0.24, diameterTop: 0.62, diameterBottom: 0.74, tessellation: 10 },
    scene,
  );
  dummyPlinth.parent = dummyRoot;
  dummyPlinth.position.y = 0.12;
  dummyPlinth.material = dummyIronMat;
  dummyMeshes.push(dummyPlinth);

  const dummyColumn = CreateCylinder(
    'm2-dummy-column',
    { height: 0.72, diameterTop: 0.22, diameterBottom: 0.28, tessellation: 8 },
    scene,
  );
  dummyColumn.parent = dummyRoot;
  dummyColumn.position.y = 0.58;
  dummyColumn.material = dummyIronMat;
  dummyMeshes.push(dummyColumn);

  const dummyTorso = CreateBox('m2-dummy-torso', { width: 0.56, height: 0.62, depth: 0.34 }, scene);
  dummyTorso.parent = dummyRoot;
  dummyTorso.position.y = 1.22;
  dummyTorso.material = dummySteelMat;
  dummyMeshes.push(dummyTorso);

  const dummyPauldronL = CreateBox(
    'm2-dummy-pauldron-l',
    { width: 0.24, height: 0.22, depth: 0.38 },
    scene,
  );
  dummyPauldronL.parent = dummyRoot;
  dummyPauldronL.position.set(-0.36, 1.44, 0);
  dummyPauldronL.rotation.z = 0.26;
  dummyPauldronL.material = dummySteelMat;
  dummyMeshes.push(dummyPauldronL);

  const dummyPauldronR = CreateBox(
    'm2-dummy-pauldron-r',
    { width: 0.24, height: 0.22, depth: 0.38 },
    scene,
  );
  dummyPauldronR.parent = dummyRoot;
  dummyPauldronR.position.set(0.36, 1.44, 0);
  dummyPauldronR.rotation.z = -0.26;
  dummyPauldronR.material = dummySteelMat;
  dummyMeshes.push(dummyPauldronR);

  const dummyHelm = CreateCylinder(
    'm2-dummy-helm',
    { height: 0.34, diameterTop: 0.24, diameterBottom: 0.3, tessellation: 8 },
    scene,
  );
  dummyHelm.parent = dummyRoot;
  dummyHelm.position.y = 1.7;
  dummyHelm.material = dummyIronMat;
  dummyMeshes.push(dummyHelm);

  const dummyCoreBand = CreateBox(
    'm2-dummy-core-band',
    { width: 0.24, height: 0.12, depth: 0.36 },
    scene,
  );
  dummyCoreBand.parent = dummyRoot;
  dummyCoreBand.position.y = 1.28;
  dummyCoreBand.material = dummyCoreMat;
  dummyMeshes.push(dummyCoreBand);

  const dummyShield = CreateBox(
    'm2-dummy-shield',
    { width: 0.08, height: 0.72, depth: 0.44 },
    scene,
  );
  dummyShield.parent = dummyRoot;
  dummyShield.position.set(-0.4, 1.16, 0.22);
  dummyShield.rotation.y = 0.35;
  dummyShield.material = dummyIronMat;
  dummyMeshes.push(dummyShield);

  const dummyArmPivot = new TransformNode('m2-dummy-arm-pivot', scene);
  dummyArmPivot.parent = dummyRoot;
  dummyArmPivot.position.set(0.38, 1.4, 0.08);

  const dummyBlade = CreateBox('m2-dummy-blade', { width: 0.07, height: 1.05, depth: 0.14 }, scene);
  dummyBlade.parent = dummyArmPivot;
  dummyBlade.position.set(0, 0.48, 0.12);
  dummyBlade.material = dummySteelMat;
  dummyMeshes.push(dummyBlade);

  for (const m of dummyMeshes) {
    m.receiveShadows = true;
    m.isPickable = false;
  }

  // 4. Locomotion, Lock-On, Combat State Machine, Defense, Audio, Animator, VFX & Camera
  const locomotion = createPlayerLocomotion({
    physics,
    entityId: heroEntityId,
    initialPosition: { x: heroStartX, y: heroStartY, z: HERO_START_Z },
    initialYawRad: 0,
    tuning,
  });

  const lockOn = createLockOnController(physics, { tuning });
  const camera = createThirdPersonCamera(scene, physics, {
    name: 'm2-third-person-camera',
    tuning,
    initialHeroPos: { x: heroStartX, y: heroStartY, z: HERO_START_Z },
    initialYawRad: 0,
    initialPitchDeg: 12,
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
    namePrefix: 'm2-combat-vfx',
  });
  const audio = createWebAudioEngine();

  // 5. Lighting & Ambient Embers
  const brazierEmbers = lane.brazierAnchors.map((a) => a.emberCorePosition);
  const filteredLaneCasters = lane.shadowCasters.filter((m) => m !== lane.terrainMesh);
  const heroShadowMeshes = [
    heroAssembly.hero.lods[0],
    heroAssembly.sword.lods[0],
    heroAssembly.shield.lods[0],
    ...dummyMeshes,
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

  // 6. Dummy combat state & poise tracker
  const dummyPoise = createPoiseTracker(DUMMY_MAX_POISE, DUMMY_STAGGER_MS, 2000, 8000, tuning);
  const dummyParryableAttack =
    bundle.attacks.attacks.find((a) => a.id === 'soldier-slash') ?? bundle.attacks.attacks[0]!;
  const dummyUnblockableAttack =
    bundle.attacks.attacks.find((a) => a.id === 'elite-overhead') ?? dummyParryableAttack;

  let dummyHp = DUMMY_MAX_HP;
  let dummyPhase: DummyAttackPhase = 'idle';
  let dummyAttackKind: DummyAttackKind | null = null;
  let dummyPhaseTick = 0;
  let dummyPhaseTotalTicks = 0;
  let dummyStaggerTicks = 0;
  let dummyCounterWindowTicks = 0;
  let dummyHitPlayerThisSwing = false;

  // 7. Combat telemetry & input tracking
  let tickCount = 0;
  let droppedMs = 0;
  let lastFrameIntervalMs = 0;
  let lastFrameTimestamp = performance.now();
  let lastHudEmitMs = -HUD_EMIT_MIN_INTERVAL_MS;
  let lastHudKey = '';
  let uniqueSwingViolations = 0;
  let lastTriggeredShakeM = 0;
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

  const buildHudSnapshot = (): M2HudSnapshot => {
    const vis = visibilityController.getState();
    const snap = sm.getSnapshot();
    const loco = locomotion.getState();
    const lock = lockOn.getState();
    const shieldState = emberShield.getState();
    const healState = flaskHeal.getState();
    const poiseState = dummyPoise.getState();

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
      emberShieldActive: shieldState.active,
      emberShieldAbsorb: Math.round(shieldState.absorbRemaining),
      combatState: snap.state,
      gait: loco.gait,
      lockedTargetId: lock.targetId,
      dummyHp,
      dummyMaxHp: DUMMY_MAX_HP,
      dummyPoise: poiseState.accumulatedPoiseDamage,
      dummyMaxPoise: poiseState.maxPoise,
      dummyAttackPhase: dummyPhase,
      dummyAttackKind,
      dummyStaggered: dummyStaggerTicks > 0,
      riposteEligible: isRiposteEligible(dummyStaggerTicks > 0, false, dummyCounterWindowTicks),
      lastOutcome: lastOutcome !== null ? String(lastOutcome) : null,
    };
  };

  const emitHudIfNeeded = (force = false): void => {
    if (!options.onHudSnapshot || disposed) return;
    const now = performance.now();
    const snap = buildHudSnapshot();
    const discreteKey = `${snap.paused}|${snap.requiresExplicitResume}|${snap.reducedMotion}|${snap.hp}|${snap.flaskCharges}|${snap.combatState}|${snap.dummyHp}|${snap.dummyAttackPhase}|${snap.lockedTargetId ?? ''}|${snap.lastOutcome ?? ''}`;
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

  const updateDummyVisuals = (): void => {
    const t = dummyPhaseTotalTicks > 0 ? dummyPhaseTick / dummyPhaseTotalTicks : 0;
    if (dummyPhase === 'startup') {
      // Wind-up weapon overhead/back and color telegraph core
      dummyArmPivot.rotation.x = -0.35 - t * 1.45;
      dummyArmPivot.rotation.z = dummyAttackKind === 'unblockable' ? 0 : -0.35 * t;
      dummyCoreMat.emissiveColor = Color3.FromHexString(
        dummyAttackKind === 'unblockable' ? ASHEN_PALETTE.blood600 : ASHEN_PALETTE.ember300,
      ).scale(2.2);
    } else if (dummyPhase === 'active') {
      dummyArmPivot.rotation.x = -1.8 + t * 2.55;
      dummyArmPivot.rotation.z = 0;
      dummyCoreMat.emissiveColor = Color3.FromHexString(ASHEN_PALETTE.ember300).scale(2.6);
    } else if (dummyPhase === 'recovery') {
      dummyArmPivot.rotation.x = 0.75 * (1 - t);
      dummyArmPivot.rotation.z = 0;
      dummyCoreMat.emissiveColor = Color3.FromHexString(ASHEN_PALETTE.ember300).scale(0.8);
    } else if (dummyPhase === 'stagger') {
      dummyRoot.rotation.x = -0.16 * Math.sin(t * Math.PI);
      dummyArmPivot.rotation.x = 0.45;
      dummyCoreMat.emissiveColor = Color3.FromHexString(ASHEN_PALETTE.veil500).scale(1.2);
    } else {
      dummyRoot.rotation.x = 0;
      dummyArmPivot.rotation.x = 0;
      dummyArmPivot.rotation.z = 0;
      dummyCoreMat.emissiveColor = Color3.FromHexString(ASHEN_PALETTE.ember300).scale(0.75);
    }
  };

  const stepDummyCombat = (playerSnap: CombatActorSnapshot, playerPos: Vec3): void => {
    if (dummyCounterWindowTicks > 0) {
      dummyCounterWindowTicks -= 1;
    }

    if (dummyStaggerTicks > 0) {
      dummyStaggerTicks -= 1;
      dummyPhase = 'stagger';
      dummyPhaseTick = msToTicks(DUMMY_STAGGER_MS) - dummyStaggerTicks;
      dummyPhaseTotalTicks = msToTicks(DUMMY_STAGGER_MS);
      if (dummyStaggerTicks <= 0) {
        dummyPhase = 'idle';
        dummyAttackKind = null;
        dummyPhaseTick = 0;
        dummyPhaseTotalTicks = 0;
      }
      updateDummyVisuals();
      return;
    }

    if (dummyPhase === 'idle' || dummyAttackKind === null) {
      updateDummyVisuals();
      return;
    }

    const atk = dummyAttackKind === 'unblockable' ? dummyUnblockableAttack : dummyParryableAttack;
    dummyPhaseTick += 1;

    if (dummyPhase === 'startup') {
      if (dummyPhaseTick >= dummyPhaseTotalTicks) {
        dummyPhase = 'active';
        dummyPhaseTick = 0;
        dummyPhaseTotalTicks = Math.max(1, msToTicks(Math.max(120, atk.activeMs)));
        dummyHitPlayerThisSwing = false;
        combatVfx.hideUnblockableGlyph();
      }
    } else if (dummyPhase === 'active') {
      // Check melee strike against player once per swing
      if (!dummyHitPlayerThisSwing) {
        const distToPlayer = Math.hypot(playerPos.x - dummyPos.x, playerPos.z - dummyPos.z);
        const reachM = Math.max(2.4, atk.rangeM);
        if (distToPlayer <= reachM) {
          dummyHitPlayerThisSwing = true;
          const incomingDamage = Math.round(22 * atk.damageMultiplier);
          const hitResult = resolveIncomingHit({
            attack: atk,
            incomingDamage,
            incomingPoiseDamage: atk.poiseDamage,
            defenderState: playerSnap.state,
            defenderStateTick: playerSnap.stateTick,
            defenderGuarding: playerSnap.guarding,
            defenderStamina: playerSnap.stamina,
            defenderPosition: playerPos,
            defenderFacingYawRad: playerSnap.facingYawRad,
            attackerPosition: dummyPos,
            emberShieldAbsorbRemaining: emberShield.getState().absorbRemaining,
            tuning,
          });

          lastOutcome = hitResult.outcome;
          const contactPt: Vec3 = {
            x: (playerPos.x + dummyPos.x) * 0.5,
            y: playerPos.y + 1.15,
            z: (playerPos.z + dummyPos.z) * 0.5,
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
          } else if (hitResult.outcome === 'perfect-parry') {
            sm.grantResonance(hitResult.resonanceGained);
            sm.applyHitStop(hitResult.hitStopMs);
            dummyCounterWindowTicks = hitResult.counterWindowTicks;
            dummyStaggerTicks = msToTicks(DUMMY_STAGGER_MS);
            dummyPhase = 'stagger';
            dummyPhaseTick = 0;
            dummyPhaseTotalTicks = dummyStaggerTicks;
            combatVfx.spawnImpactSparks(contactPt, 'perfect-parry');
            audio.playSfx('parry-perfect', 1.0);
            if (!reducedMotion) {
              camera.triggerShake(0.055, 0.7);
              lastTriggeredShakeM = Math.max(lastTriggeredShakeM, camera.getLastShakeAmplitudeM());
            }
          } else if (hitResult.outcome === 'normal-parry') {
            dummyCounterWindowTicks = hitResult.counterWindowTicks;
            combatVfx.spawnImpactSparks(contactPt, 'parry');
            audio.playSfx('parry-normal', 0.9);
            if (!reducedMotion) {
              camera.triggerShake(0.03, 0.4);
              lastTriggeredShakeM = Math.max(lastTriggeredShakeM, camera.getLastShakeAmplitudeM());
            }
          } else if (hitResult.outcome === 'blocked') {
            combatVfx.spawnImpactSparks(contactPt, 'block');
            audio.playSfx('guard-block', 0.85);
            if (!reducedMotion) {
              camera.triggerShake(0.025, 0.35);
              lastTriggeredShakeM = Math.max(lastTriggeredShakeM, camera.getLastShakeAmplitudeM());
            }
          } else if (hitResult.outcome === 'guard-break') {
            sm.triggerStagger(hitResult.staggerDurationMs);
            combatVfx.spawnImpactSparks(contactPt, 'guard-break');
            audio.playSfx('guard-break', 0.95);
            if (!reducedMotion) {
              camera.triggerShake(0.065, 0.85);
              lastTriggeredShakeM = Math.max(lastTriggeredShakeM, camera.getLastShakeAmplitudeM());
            }
          } else {
            combatVfx.spawnImpactSparks(contactPt, 'heavy');
            audio.playSfx('hit-heavy', 0.9);
            if (!reducedMotion) {
              camera.triggerShake(0.05, 0.65);
              lastTriggeredShakeM = Math.max(lastTriggeredShakeM, camera.getLastShakeAmplitudeM());
            }
          }
        }
      }

      if (dummyPhase === 'active' && dummyPhaseTick >= dummyPhaseTotalTicks) {
        dummyPhase = 'recovery';
        dummyPhaseTick = 0;
        dummyPhaseTotalTicks = Math.max(1, msToTicks(atk.recoveryMs));
      }
    } else if (dummyPhase === 'recovery') {
      if (dummyPhaseTick >= dummyPhaseTotalTicks) {
        dummyPhase = 'idle';
        dummyAttackKind = null;
        dummyPhaseTick = 0;
        dummyPhaseTotalTicks = 0;
      }
    }

    updateDummyVisuals();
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
    const dummyTargets: readonly LockOnTargetCandidate[] = [
      {
        id: dummyId,
        position: dummyPos,
        aimHeightM: 1.3,
        alive: dummyHp > 0,
      },
    ];

    if (input.pressed.lockOn) {
      lockOn.toggleLockOn(currentHeroPos, camera.getForwardXZ(), dummyTargets);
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

    const lockState = lockOn.update(FIXED_DT_SEC, currentHeroPos, dummyTargets);
    const camState = camera.update(
      {
        heroPosition: currentHeroPos,
        lookDeltaYawRad: input.lookDeltaX,
        lookDeltaPitchRad: input.lookDeltaY,
        lockOnTargetPos: lockState.targetAimPosition,
      },
      FIXED_DT_SEC,
    );

    // Compute camera-relative desired movement yaw for startup aim & dodge direction
    const sinCam = Math.sin(camState.yawRad);
    const cosCam = Math.cos(camState.yawRad);
    const worldMoveX = cosCam * input.moveX + sinCam * input.moveZ;
    const worldMoveZ = -sinCam * input.moveX + cosCam * input.moveZ;
    const moveMag = Math.hypot(worldMoveX, worldMoveZ);
    const desiredMoveYawRad = moveMag > 1e-4 ? Math.atan2(worldMoveX, worldMoveZ) : null;

    // Auto-riposte if player presses lightAttack within riposte distance & window
    const preSnap = sm.getSnapshot();
    const distToDummy = Math.hypot(dummyPos.x - currentHeroPos.x, dummyPos.z - currentHeroPos.z);
    let riposteStarted = false;
    if (
      mergedPressed.lightAttack &&
      !preSnap.movementLocked &&
      dummyHp > 0 &&
      distToDummy <= 2.4 &&
      isRiposteEligible(dummyStaggerTicks > 0, false, dummyCounterWindowTicks)
    ) {
      riposteStarted = sm.startRiposte(monotonicMs, tickCount, currentHeroPos, dummyPos);
      if (riposteStarted) {
        dummyCounterWindowTicks = 0;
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

    // Handle action state entry side effects (audio, heal start, Ember Shield activation)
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

    if (currSnap.hitStopTicksRemaining === 0) {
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

    // Locomotion velocity override during dodge vs movement lock vs free move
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

    heroAssembly.hero.root.position.set(
      locoState.position.x,
      locoState.position.y,
      locoState.position.z,
    );
    heroAssembly.hero.root.rotation.y = visualYaw;

    combatAnimator.step({
      snapshot: currSnap,
      gait: locoState.gait,
      speedMps: locoState.speedMps,
      position: locoState.position,
      yawRad: visualYaw,
      dtSec: FIXED_DT_SEC,
      frozenByHitStop: currSnap.hitStopTicksRemaining > 0,
    });

    // Audio cue on active attack swing start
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

    // Active weapon sweep & trail ribbon evaluation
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

        if (currSnap.hitStopTicksRemaining === 0 && dummyHp > 0) {
          let swingSet = trackedSwingHits.get(currSnap.attackInstanceId);
          if (!swingSet) {
            swingSet = new Set<string>();
            trackedSwingHits.set(currSnap.attackInstanceId, swingSet);
          }

          const dummyHurtbox: HurtboxState = {
            entityId: dummyId,
            faction: 'enemy',
            center: { x: dummyPos.x, y: dummyPos.y + DUMMY_HEIGHT_M * 0.5, z: dummyPos.z },
            radiusM: DUMMY_RADIUS_M,
            halfHeightM: DUMMY_HEIGHT_M * 0.5,
            invulnerable: false,
          };

          const sweepResult = evaluateWeaponSweepHits(
            sweep,
            [dummyHurtbox],
            new Set(currSnap.hitTargetIds),
            'player',
          );

          for (const hit of sweepResult.hits) {
            if (swingSet.has(hit.targetId)) {
              uniqueSwingViolations += 1;
              continue;
            }
            const nextHp = Math.max(0, dummyHp - 1);
            const hitRes = sm.recordHitLanded(hit.targetId, DUMMY_DEFENSE, nextHp <= 0);
            if (!hitRes.accepted) {
              if (hitRes.reason === 'duplicate-target') {
                uniqueSwingViolations += 1;
              }
              continue;
            }
            swingSet.add(hit.targetId);
            dummyHp = Math.max(0, dummyHp - hitRes.damage);
            lastOutcome = `hit:${currSnap.activeAttackId ?? 'attack'}:${hitRes.damage}`;

            const poiseRes = dummyPoise.applyPoiseDamage(hitRes.poiseDamage, tickCount);
            if (poiseRes.staggerTriggered) {
              dummyStaggerTicks = poiseRes.staggerDurationTicks;
              dummyPhase = 'stagger';
              dummyPhaseTick = 0;
              dummyPhaseTotalTicks = dummyStaggerTicks;
              combatVfx.hideUnblockableGlyph();
            }

            const isHeavy =
              currSnap.activeAttackId === 'player-heavy' ||
              currSnap.activeAttackId === 'player-ashen-strike' ||
              currSnap.activeAttackId === 'player-riposte';
            const hitStopMs = isHeavy
              ? tuning.combat.hitStop.heavyMs
              : tuning.combat.hitStop.lightMs;
            sm.applyHitStop(hitStopMs);

            const sparkKind: ImpactSparkKind =
              currSnap.activeAttackId === 'player-ashen-strike'
                ? 'ashen-strike'
                : isHeavy
                  ? 'heavy'
                  : 'light';
            combatVfx.spawnImpactSparks(hit.contactPoint, sparkKind);
            audio.playSfx(isHeavy ? 'hit-heavy' : 'hit-light', 0.95);
            if (!reducedMotion) {
              camera.triggerShake(isHeavy ? 0.065 : 0.035, isHeavy ? 0.85 : 0.45);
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

    // Advance dummy combat only when not in hit-stop freeze
    if (currSnap.hitStopTicksRemaining === 0) {
      stepDummyCombat(currSnap, locoState.position);
    }

    const shieldState = emberShield.getState();
    combatVfx.setEmberShieldActive(
      { x: locoState.position.x, y: locoState.position.y, z: locoState.position.z },
      shieldState.active,
    );
    combatVfx.update(FIXED_DT_SEC);
    lighting.update(elapsedSec);
    emberVfx.update(elapsedSec);
    physics.stepWorld(FIXED_DT_SEC);

    prevPlayerSnapshot = sm.getSnapshot();
    runtime.recordSimTickMs(performance.now() - simStart);
  };

  const buildSnapshot = (): M2SceneSnapshot => {
    const metrics = runtime.getMetricsSnapshot(lastFrameIntervalMs);
    const snap = sm.getSnapshot();
    const loco = locomotion.getState();
    const lock = lockOn.getState();
    const healState = flaskHeal.getState();
    const shieldState = emberShield.getState();
    const poiseState = dummyPoise.getState();
    const liveShakeM = reducedMotion
      ? 0
      : Math.max(camera.getLastShakeAmplitudeM(), lastTriggeredShakeM);

    return {
      ready: !disposed && tickCount > 0,
      seed,
      tier: runtime.tier.id,
      tickCount,
      droppedMs: Number(droppedMs.toFixed(3)),
      physicsEnabledInScene: scene.physicsEnabled,
      reducedMotion,
      playerState: {
        ...snap,
        hp: playerHp,
        position: {
          x: Number(loco.position.x.toFixed(4)),
          y: Number(loco.position.y.toFixed(4)),
          z: Number(loco.position.z.toFixed(4)),
        },
        gait: loco.gait,
        speedMps: Number(loco.speedMps.toFixed(4)),
        flaskCharges: healState.flaskCharges,
        maxFlaskCharges: healState.maxFlaskCharges,
        emberShieldActive: shieldState.active,
        emberShieldAbsorbRemaining: Math.round(shieldState.absorbRemaining),
        lockedTargetId: lock.targetId,
        lastOutcome: lastOutcome !== null ? String(lastOutcome) : null,
      },
      dummy: {
        id: dummyId,
        position: { ...dummyPos },
        hp: dummyHp,
        maxHp: DUMMY_MAX_HP,
        defense: DUMMY_DEFENSE,
        poiseAccumulated: poiseState.accumulatedPoiseDamage,
        maxPoise: poiseState.maxPoise,
        staggered: dummyStaggerTicks > 0,
        counterWindowTicks: dummyCounterWindowTicks,
        attackPhase: dummyPhase,
        attackKind: dummyAttackKind,
        unblockableActive: dummyPhase === 'startup' && dummyAttackKind === 'unblockable',
      },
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
      },
    };
  };

  const setReducedMotion = (enabled: boolean): M2SceneSnapshot => {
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

  const triggerDummyAttack = (kind: DummyAttackKind): M2SceneSnapshot => {
    if (disposed) return buildSnapshot();
    const atk = kind === 'unblockable' ? dummyUnblockableAttack : dummyParryableAttack;
    dummyAttackKind = kind;
    dummyPhase = 'startup';
    dummyPhaseTick = 0;
    dummyPhaseTotalTicks = Math.max(1, msToTicks(Math.max(420, atk.startupMs)));
    dummyHitPlayerThisSwing = false;
    dummyStaggerTicks = 0;
    if (kind === 'unblockable') {
      combatVfx.showUnblockableGlyph(
        { x: dummyPos.x, y: dummyPos.y + 1.95, z: dummyPos.z },
        dummyPhaseTotalTicks * FIXED_DT_SEC,
      );
      audio.playSfx('unblockable-cue', 0.9);
    } else {
      combatVfx.hideUnblockableGlyph();
      audio.playSfx('enemy-telegraph', 0.85);
    }
    updateDummyVisuals();
    scene.render();
    emitHudIfNeeded(true);
    syncWindowGlobal();
    return buildSnapshot();
  };

  const resetDummy = (): M2SceneSnapshot => {
    if (disposed) return buildSnapshot();
    dummyHp = DUMMY_MAX_HP;
    dummyPoise.reset();
    dummyPhase = 'idle';
    dummyAttackKind = null;
    dummyPhaseTick = 0;
    dummyPhaseTotalTicks = 0;
    dummyStaggerTicks = 0;
    dummyCounterWindowTicks = 0;
    dummyHitPlayerThisSwing = false;
    combatVfx.hideUnblockableGlyph();
    updateDummyVisuals();
    sm.resetOnShrineRest();
    sm.grantResonance(60);
    playerHp = sm.getSnapshot().maxHp;
    flaskHeal.refillAll();
    emberShield.clear();
    combatVfx.setEmberShieldActive(locomotion.getState().position, false);
    lastOutcome = null;
    prevPlayerSnapshot = sm.getSnapshot();
    scene.render();
    emitHudIfNeeded(true);
    syncWindowGlobal();
    return buildSnapshot();
  };

  const triggerActionForTest = (action: M2ProgrammaticAction): M2SceneSnapshot => {
    if (disposed) return buildSnapshot();
    const inputMs = performance.now();
    if (action === 'guardStart') {
      programmaticGuardHeld = true;
      pendingActionInputMs = inputMs;
    } else if (action === 'guardEnd') {
      programmaticGuardHeld = false;
    } else if (action === 'lockOn') {
      lockOn.toggleLockOn(locomotion.getState().position, camera.getForwardXZ(), [
        { id: dummyId, position: dummyPos, aimHeightM: 1.3, alive: dummyHp > 0 },
      ]);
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

  const stepSimulationTicks = (count: number): M2SceneSnapshot => {
    if (disposed) return buildSnapshot();
    const safeCount = Math.max(0, Math.min(240, Math.floor(count)));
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

  const setCameraAngles = (yawRad: number, pitchDeg: number): M2SceneSnapshot => {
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

  const resumeFromPause = (): boolean => {
    if (disposed) return false;
    const resumed = visibilityController.resume(performance.now());
    lastFrameTimestamp = performance.now();
    emitHudIfNeeded(true);
    syncWindowGlobal();
    return resumed;
  };

  const setQualityTier = (tierId: QualityTierId): M2SceneSnapshot => {
    if (disposed) return buildSnapshot();
    runtime.setQualityTier(tierId);
    lighting.setQualityTier(tierId);
    emberVfx.setQualityTier(tierId);
    combatVfx.setQualityTier(tierId);
    scene.render();
    syncWindowGlobal();
    return buildSnapshot();
  };

  const syncWindowGlobal = (): void => {
    if (!attachWindowGlobal || typeof window === 'undefined' || disposed) {
      return;
    }
    const snap = buildSnapshot();
    const globalObj: M2WindowGlobal = {
      ...snap,
      setReducedMotion,
      triggerDummyAttack,
      resetDummy,
      triggerActionForTest,
      stepSimulationTicks,
      setCameraAngles,
      resumeFromPause,
      setQualityTier,
      getSnapshot: buildSnapshot,
    };
    window.__ASHEN_M2__ = globalObj;
  };

  // Run initial deterministic tick & wait for shader compilation before exposing ready=true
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
    setReducedMotion,
    triggerDummyAttack,
    resetDummy,
    triggerActionForTest,
    stepSimulationTicks,
    resumeFromPause,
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
        delete window.__ASHEN_M2__;
      }
      camera.dispose();
      locomotion.dispose();
      for (const m of dummyMeshes) {
        m.dispose(false, false);
      }
      dummyArmPivot.dispose(false, false);
      dummyRoot.dispose(false, false);
      dummyCoreMat.dispose(true, false);
      dummySteelMat.dispose(true, false);
      dummyIronMat.dispose(true, false);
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
