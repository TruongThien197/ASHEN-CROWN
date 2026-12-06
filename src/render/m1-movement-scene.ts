import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { PhysicsShapeType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { PhysicsAggregate } from '@babylonjs/core/Physics/v2/physicsAggregate';
import { createRuinedLaneEnvironment } from '../assets/generators/env/ruined-lane';
import { createHeroTurntable } from '../assets/generators/hero/hero-turntable';
import { ASHEN_PALETTE } from '../assets/materials/procedural-pbr';
import { createSimulationClock, FIXED_DT_SEC } from '../core/clock/simulation-clock';
import { createVisibilityController, type PauseReason } from '../core/clock/visibility-controller';
import { createBrowserInputManager } from '../core/input/input-manager';
import { CollisionMask, type StaticColliderDef, type Vec3 } from '../core/physics/physics-port';
import { loadValidatedData } from '../data';
import { createLockOnController, type LockOnTargetCandidate } from '../game/player/lock-on';
import { createPlayerLocomotion, type LocomotionGait } from '../game/player/locomotion';
import { createLocomotionAnimator } from './animation/locomotion-animator';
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
import { createEmberVfx } from './vfx/ember-vfx';

export interface M1HudSnapshot {
  readonly paused: boolean;
  readonly requiresExplicitResume: boolean;
  readonly pauseReason: PauseReason | null;
  readonly gait: LocomotionGait;
  readonly speedMps: number;
  readonly lockedTargetId: string | null;
  readonly lockedTargetLabel: string | null;
  readonly cameraOccluded: boolean;
  readonly cameraDistanceM: number;
}

export interface M1MovementSceneOptions {
  readonly seed?: number;
  readonly tier?: QualityTierId;
  readonly attachWindowGlobal?: boolean;
  readonly onHudSnapshot?: (snapshot: M1HudSnapshot) => void;
}

export interface M1SceneSnapshot {
  readonly ready: boolean;
  readonly seed: number;
  readonly tier: QualityTierId;
  readonly tickCount: number;
  readonly droppedMs: number;
  readonly physicsEnabledInScene: boolean;
  readonly heroPosition: Vec3;
  readonly heroYawRad: number;
  readonly gait: LocomotionGait;
  readonly speedMps: number;
  readonly cameraDistanceM: number;
  readonly cameraPitchDeg: number;
  readonly cameraYawRad: number;
  readonly cameraFovDeg: number;
  readonly cameraOccluded: boolean;
  readonly lockedTargetId: string | null;
  readonly maxFootSlideM: number;
  readonly requiresExplicitResume: boolean;
  readonly stepWorldCount: number;
  readonly renderer: RendererInfo;
  readonly metrics: EngineMetricsSnapshot;
}

export interface M1WindowGlobal extends M1SceneSnapshot {
  setCameraAngles(yawRad: number, pitchDeg: number): M1SceneSnapshot;
  toggleLockOn(): M1SceneSnapshot;
  cycleTarget(direction: 'left' | 'right'): M1SceneSnapshot;
  resumeFromPause(): boolean;
  setQualityTier(tier: QualityTierId): M1SceneSnapshot;
  getSnapshot(): M1SceneSnapshot;
}

declare global {
  interface Window {
    __ASHEN_M1__?: M1WindowGlobal;
  }
}

export interface M1MovementSceneController {
  readonly runtime: BabylonEngineRuntime;
  readonly seed: number;
  getSnapshot(): M1SceneSnapshot;
  setCameraAngles(yawRad: number, pitchDeg: number): M1SceneSnapshot;
  toggleLockOn(): M1SceneSnapshot;
  cycleTarget(direction: 'left' | 'right'): M1SceneSnapshot;
  resumeFromPause(): boolean;
  setQualityTier(tier: QualityTierId): M1SceneSnapshot;
  dispose(): void;
}

interface LaneTargetMarker {
  readonly id: string;
  readonly label: string;
  readonly position: Vec3;
  readonly aimHeightM: number;
  readonly pillarMesh: Mesh;
  readonly reticleMesh: Mesh;
}

const HERO_START_Z = 2.2;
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
    // Back boundary stop behind camera start so hero cannot walk off back of lane mesh
    mkBox('lane-back-stop', 0, -9.5, 8.0, 2.0, 0.5),
  ];
}

export async function createM1MovementScene(
  canvas: HTMLCanvasElement,
  options: M1MovementSceneOptions = {},
): Promise<M1MovementSceneController> {
  const seed = (options.seed ?? 1337) >>> 0;
  const initialTier: QualityTierId = options.tier ?? 'high';
  const attachWindowGlobal = options.attachWindowGlobal ?? true;
  const tuning = loadValidatedData().bundle.combatTuning;

  canvas.tabIndex = 0;

  const runtime = await createBabylonEngineRuntime(canvas, {
    tier: initialTier,
    gravityY: -9.81,
  });
  const { engine, scene } = runtime;

  const physics = createHavokPhysicsAdapter(scene);

  // 1. Ruined medieval lane + static Havok terrain & architecture colliders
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
    'm1-lane-props',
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

  // 3. Two deterministic lock-on target effigies along the lane
  const targetIronMat = new PBRMaterial('m1-target-iron-mat', scene);
  targetIronMat.albedoColor = Color3.FromHexString(ASHEN_PALETTE.iron900);
  targetIronMat.metallic = 0.72;
  targetIronMat.roughness = 0.42;

  const targetReticleMat = new PBRMaterial('m1-target-reticle-mat', scene);
  targetReticleMat.albedoColor = Color3.FromHexString(ASHEN_PALETTE.ember500);
  targetReticleMat.emissiveColor = Color3.FromHexString(ASHEN_PALETTE.ember300).scale(2.4);
  targetReticleMat.metallic = 0.1;
  targetReticleMat.roughness = 0.35;

  const targetSpecs = [
    { id: 'sentinel-left', label: 'Ashen Effigy (West)', x: -1.2, z: 8.8 },
    { id: 'sentinel-right', label: 'Ashen Effigy (East)', x: 1.35, z: 11.2 },
  ] as const;

  const targetMarkers: LaneTargetMarker[] = targetSpecs.map((spec) => {
    const gy = lane.sampleGroundHeight(spec.x, spec.z);
    const pillarMesh = CreateCylinder(
      `m1-target-${spec.id}`,
      { height: 1.7, diameterTop: 0.28, diameterBottom: 0.46, tessellation: 8 },
      scene,
    );
    pillarMesh.position.set(spec.x, gy + 0.85, spec.z);
    pillarMesh.material = targetIronMat;
    pillarMesh.receiveShadows = true;
    pillarMesh.isPickable = false;

    const reticleMesh = CreateTorus(
      `m1-reticle-${spec.id}`,
      { diameter: 0.56, thickness: 0.055, tessellation: 16 },
      scene,
    );
    reticleMesh.position.set(spec.x, gy + 1.25, spec.z);
    reticleMesh.rotation.x = Math.PI * 0.5;
    reticleMesh.material = targetReticleMat;
    reticleMesh.isPickable = false;
    reticleMesh.isVisible = false;

    return {
      id: spec.id,
      label: spec.label,
      position: { x: spec.x, y: gy, z: spec.z },
      aimHeightM: 1.25,
      pillarMesh,
      reticleMesh,
    };
  });

  const lockOnCandidates: LockOnTargetCandidate[] = targetMarkers.map((m) => ({
    id: m.id,
    position: m.position,
    aimHeightM: m.aimHeightM,
    alive: true,
  }));

  // 4. Pure locomotion, lock-on, third-person camera & 60 Hz locomotion animator
  const locomotion = createPlayerLocomotion({
    physics,
    entityId: heroEntityId,
    initialPosition: { x: heroStartX, y: heroStartY, z: HERO_START_Z },
    initialYawRad: 0,
    tuning,
  });
  const lockOn = createLockOnController(physics, { tuning });
  const thirdPersonCamera = createThirdPersonCamera(scene, physics, {
    name: 'm1-third-person-camera',
    tuning,
    initialHeroPos: { x: heroStartX, y: heroStartY, z: HERO_START_Z },
    initialYawRad: 0,
    initialPitchDeg: 12,
  });
  const locomotionAnimator = createLocomotionAnimator({
    entityId: heroEntityId,
    rig: heroAssembly.rig,
    tuning,
    crossBlendMs: 140,
  });

  // 5. Three-value-band lighting & ember VFX
  const brazierEmbers = lane.brazierAnchors.map((a) => a.emberCorePosition);
  const filteredLaneCasters = lane.shadowCasters.filter((m) => m !== lane.terrainMesh);
  const heroShadowMeshes = [
    heroAssembly.hero.lods[0],
    heroAssembly.sword.lods[0],
    heroAssembly.shield.lods[0],
    ...targetMarkers.map((t) => t.pillarMesh),
  ];
  const lighting = createAtmosphereLighting(scene, {
    tier: initialTier,
    camera: thirdPersonCamera.camera,
    brazierPositions: brazierEmbers,
    shadowCasters: [...filteredLaneCasters, ...heroShadowMeshes],
  });
  const vfx = createEmberVfx(scene, {
    tier: initialTier,
    brazierPositions: brazierEmbers,
    laneCenterZ: 11,
  });

  // 6. Monotonic input & visibility pause/resume controller
  const clock = createSimulationClock();
  const inputManager = createBrowserInputManager(canvas, {
    onPointerLockChange: (locked) => {
      if (!locked) {
        inputManager.clearAll();
      }
    },
  });

  let tickCount = 0;
  let droppedMs = 0;
  let lastFrameIntervalMs = 0;
  let lastFrameTimestamp = performance.now();
  let lastHudEmitMs = -HUD_EMIT_MIN_INTERVAL_MS;
  let lastHudKey = '';
  let disposed = false;

  const buildHudSnapshot = (): M1HudSnapshot => {
    const vis = visibilityController.getState();
    const loco = locomotion.getState();
    const lock = lockOn.getState();
    const cam = thirdPersonCamera.getState();
    const targetMarker = lock.targetId
      ? targetMarkers.find((t) => t.id === lock.targetId)
      : undefined;
    return {
      paused: vis.paused,
      requiresExplicitResume: vis.requiresExplicitResume,
      pauseReason: vis.lastPauseReason,
      gait: loco.gait,
      speedMps: Number(loco.speedMps.toFixed(2)),
      lockedTargetId: lock.targetId,
      lockedTargetLabel: targetMarker ? targetMarker.label : null,
      cameraOccluded: cam.occluded,
      cameraDistanceM: Number(cam.distanceM.toFixed(2)),
    };
  };

  const emitHudIfNeeded = (force = false): void => {
    if (!options.onHudSnapshot || disposed) return;
    const now = performance.now();
    const snap = buildHudSnapshot();
    const discreteKey = `${snap.paused}|${snap.requiresExplicitResume}|${snap.pauseReason ?? ''}|${snap.gait}|${snap.lockedTargetId ?? ''}|${snap.cameraOccluded}`;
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
    onPauseChange: () => {
      emitHudIfNeeded(true);
      syncWindowGlobal();
    },
  });
  const detachVisibility = visibilityController.attachBrowserListeners(window, document);

  const onCanvasPointerDown = (): void => {
    if (disposed) return;
    canvas.focus({ preventScroll: true });
    if (!visibilityController.isPaused()) {
      inputManager.requestPointerLock();
    }
  };
  canvas.addEventListener('pointerdown', onCanvasPointerDown);

  const updateTargetVisuals = (elapsedSec: number, lockedId: string | null): void => {
    for (let i = 0; i < targetMarkers.length; i += 1) {
      const m = targetMarkers[i]!;
      const isLocked = m.id === lockedId;
      m.reticleMesh.isVisible = isLocked;
      if (isLocked) {
        m.reticleMesh.position.y = m.position.y + m.aimHeightM + Math.sin(elapsedSec * 4) * 0.04;
        m.reticleMesh.rotation.y = elapsedSec * 1.8;
      }
    }
  };

  const buildSnapshot = (): M1SceneSnapshot => {
    const metrics = runtime.getMetricsSnapshot(lastFrameIntervalMs);
    const loco = locomotion.getState();
    const cam = thirdPersonCamera.getState();
    const lock = lockOn.getState();
    const anim = locomotionAnimator.getState();
    const vis = visibilityController.getState();

    return {
      ready: !disposed && tickCount > 0,
      seed,
      tier: runtime.tier.id,
      tickCount,
      droppedMs: Number(droppedMs.toFixed(3)),
      physicsEnabledInScene: scene.physicsEnabled,
      heroPosition: {
        x: Number(loco.position.x.toFixed(4)),
        y: Number(loco.position.y.toFixed(4)),
        z: Number(loco.position.z.toFixed(4)),
      },
      heroYawRad: Number(loco.yawRad.toFixed(4)),
      gait: loco.gait,
      speedMps: Number(loco.speedMps.toFixed(4)),
      cameraDistanceM: Number(cam.distanceM.toFixed(4)),
      cameraPitchDeg: Number(cam.pitchDeg.toFixed(3)),
      cameraYawRad: Number(cam.yawRad.toFixed(4)),
      cameraFovDeg: cam.fovDeg,
      cameraOccluded: cam.occluded,
      lockedTargetId: lock.targetId,
      maxFootSlideM: Number(anim.maxFootSlideM.toFixed(4)),
      requiresExplicitResume: vis.requiresExplicitResume,
      stepWorldCount: physics.getWorldStepCount(),
      renderer: metrics.rendererInfo,
      metrics,
    };
  };

  const setCameraAngles = (yawRad: number, pitchDeg: number): M1SceneSnapshot => {
    if (disposed) return buildSnapshot();
    thirdPersonCamera.setAngles(yawRad, pitchDeg);
    const loco = locomotion.getState();
    const lock = lockOn.getState();
    thirdPersonCamera.update(
      {
        heroPosition: loco.position,
        lookDeltaYawRad: 0,
        lookDeltaPitchRad: 0,
        lockOnTargetPos: lock.targetAimPosition,
      },
      FIXED_DT_SEC,
    );
    scene.render();
    emitHudIfNeeded(true);
    syncWindowGlobal();
    return buildSnapshot();
  };

  const toggleLockOnAction = (): M1SceneSnapshot => {
    if (disposed) return buildSnapshot();
    const loco = locomotion.getState();
    const lock = lockOn.toggleLockOn(
      loco.position,
      thirdPersonCamera.getForwardXZ(),
      lockOnCandidates,
    );
    thirdPersonCamera.update(
      {
        heroPosition: loco.position,
        lookDeltaYawRad: 0,
        lookDeltaPitchRad: 0,
        lockOnTargetPos: lock.targetAimPosition,
      },
      FIXED_DT_SEC,
    );
    updateTargetVisuals(tickCount * FIXED_DT_SEC, lock.targetId);
    scene.render();
    emitHudIfNeeded(true);
    syncWindowGlobal();
    return buildSnapshot();
  };

  const cycleTargetAction = (direction: 'left' | 'right'): M1SceneSnapshot => {
    if (disposed) return buildSnapshot();
    const loco = locomotion.getState();
    const lock = lockOn.cycleTarget(
      direction,
      loco.position,
      thirdPersonCamera.getRightXZ(),
      lockOnCandidates,
    );
    thirdPersonCamera.update(
      {
        heroPosition: loco.position,
        lookDeltaYawRad: 0,
        lookDeltaPitchRad: 0,
        lockOnTargetPos: lock.targetAimPosition,
      },
      FIXED_DT_SEC,
    );
    updateTargetVisuals(tickCount * FIXED_DT_SEC, lock.targetId);
    scene.render();
    emitHudIfNeeded(true);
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

  const setQualityTier = (tierId: QualityTierId): M1SceneSnapshot => {
    if (disposed) return buildSnapshot();
    runtime.setQualityTier(tierId);
    lighting.setQualityTier(tierId);
    vfx.setQualityTier(tierId);
    scene.render();
    syncWindowGlobal();
    return buildSnapshot();
  };

  const syncWindowGlobal = (): void => {
    if (!attachWindowGlobal || typeof window === 'undefined' || disposed) {
      return;
    }
    const snap = buildSnapshot();
    const globalObj: M1WindowGlobal = {
      ...snap,
      setCameraAngles,
      toggleLockOn: toggleLockOnAction,
      cycleTarget: cycleTargetAction,
      resumeFromPause,
      setQualityTier,
      getSnapshot: buildSnapshot,
    };
    window.__ASHEN_M1__ = globalObj;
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
    if (input.pressed.lockOn) {
      lockOn.toggleLockOn(currentHeroPos, thirdPersonCamera.getForwardXZ(), lockOnCandidates);
    }
    if (input.pressed.cycleTargetLeft) {
      lockOn.cycleTarget('left', currentHeroPos, thirdPersonCamera.getRightXZ(), lockOnCandidates);
    }
    if (input.pressed.cycleTargetRight) {
      lockOn.cycleTarget('right', currentHeroPos, thirdPersonCamera.getRightXZ(), lockOnCandidates);
    }

    const lockState = lockOn.update(FIXED_DT_SEC, currentHeroPos, lockOnCandidates);
    const camState = thirdPersonCamera.update(
      {
        heroPosition: currentHeroPos,
        lookDeltaYawRad: input.lookDeltaX,
        lookDeltaPitchRad: input.lookDeltaY,
        lockOnTargetPos: lockState.targetAimPosition,
      },
      FIXED_DT_SEC,
    );

    const locoState = locomotion.step(
      {
        moveX: input.moveX,
        moveZ: input.moveZ,
        cameraYawRad: camState.yawRad,
        sprintHeld: input.held.sprint,
        canSprint: true,
        lockOnTargetPos: lockState.targetPosition,
      },
      FIXED_DT_SEC,
    );

    heroAssembly.hero.root.position.set(
      locoState.position.x,
      locoState.position.y,
      locoState.position.z,
    );
    heroAssembly.hero.root.rotation.y = locoState.yawRad;

    locomotionAnimator.step({
      gait: locoState.gait,
      speedMps: locoState.speedMps,
      position: locoState.position,
      yawRad: locoState.yawRad,
      dtSec: FIXED_DT_SEC,
    });

    updateTargetVisuals(elapsedSec, lockState.targetId);
    lighting.update(elapsedSec);
    vfx.update(elapsedSec);
    physics.stepWorld(FIXED_DT_SEC);
    runtime.recordSimTickMs(performance.now() - simStart);
  };

  // Initial deterministic tick before shader compilation & ready=true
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
    emitHudIfNeeded(false);
    syncWindowGlobal();
  });

  return {
    runtime,
    seed,
    getSnapshot: buildSnapshot,
    setCameraAngles,
    toggleLockOn: toggleLockOnAction,
    cycleTarget: cycleTargetAction,
    resumeFromPause,
    setQualityTier,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      engine.stopRenderLoop();
      canvas.removeEventListener('pointerdown', onCanvasPointerDown);
      detachVisibility();
      inputManager.dispose();
      if (attachWindowGlobal && typeof window !== 'undefined') {
        delete window.__ASHEN_M1__;
      }
      thirdPersonCamera.dispose();
      locomotion.dispose();
      for (const m of targetMarkers) {
        m.reticleMesh.dispose(false, false);
        m.pillarMesh.dispose(false, false);
      }
      targetReticleMat.dispose(true, false);
      targetIronMat.dispose(true, false);
      vfx.dispose();
      lighting.dispose();
      heroAssembly.dispose();
      groundAggregate.dispose();
      physics.dispose();
      lane.dispose();
      runtime.dispose();
    },
  };
}
