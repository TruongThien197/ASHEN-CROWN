import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PhysicsAggregate } from '@babylonjs/core/Physics/v2/physicsAggregate';
import { PhysicsShapeType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { createRuinedLaneEnvironment } from '../assets/generators/env/ruined-lane';
import { createHeroTurntable } from '../assets/generators/hero/hero-turntable';
import { HUMANOID_BONE_INDEX, type HumanoidBoneName } from '../assets/generators/rigs/humanoid-rig';
import { createSimulationClock, FIXED_DT_SEC } from '../core/clock/simulation-clock';
import {
  createBabylonEngineRuntime,
  type BabylonEngineRuntime,
  type EngineMetricsSnapshot,
  type RendererInfo,
} from './engine/babylon-engine';
import { createAtmosphereLighting } from './lighting/atmosphere-lighting';
import type { QualityTierId } from './quality/quality-tier';
import { createEmberVfx } from './vfx/ember-vfx';

export type FeasibilityPoseId = 'idle' | 'walk' | 'light_01';

export interface QaFeasibilitySceneOptions {
  readonly seed?: number;
  readonly tier?: QualityTierId;
  readonly pose?: FeasibilityPoseId;
  readonly attachWindowGlobal?: boolean;
}

export interface QaFeasibilitySnapshot {
  readonly ready: boolean;
  readonly seed: number;
  readonly tier: QualityTierId;
  readonly tickCount: number;
  readonly droppedMs: number;
  readonly physicsEnabledInScene: boolean;
  readonly pose: FeasibilityPoseId;
  readonly maxFootSlideM: number;
  readonly heroScreenHeightRatio: number;
  readonly heroPosition: { readonly x: number; readonly y: number; readonly z: number };
  readonly renderer: RendererInfo;
  readonly metrics: EngineMetricsSnapshot;
}

export interface QaFeasibilityWindowGlobal extends QaFeasibilitySnapshot {
  getInstrumentationSnapshot(): QaFeasibilitySnapshot;
  setPose(pose: FeasibilityPoseId): void;
  setTier(tier: QualityTierId): void;
  setQualityTier(tier: QualityTierId): void;
}

export interface QaFeasibilitySceneController {
  readonly runtime: BabylonEngineRuntime;
  readonly seed: number;
  getSnapshot(): QaFeasibilitySnapshot;
  setPose(pose: FeasibilityPoseId): void;
  setTier(tier: QualityTierId): void;
  dispose(): void;
}

const WALK_SPEED_MPS = 2.0;
const WALK_CLIP_DURATION_SEC = 3.5; // 10-step clip (7.0m total stride distance at 2.0 m/s)
const HERO_START_Z = 2.2;
const CAMERA_FOV_RAD = (58 * Math.PI) / 180;
const CAMERA_FOLLOW_DISTANCE_M = 3.6;
const CAMERA_SHOULDER_OFFSET_M = 0.32;
const CAMERA_PIVOT_HEIGHT_M = 1.45;
const HERO_HEIGHT_M = 1.85;

function sampleLaneCenterX(z: number): number {
  return Math.sin(z * 0.055) * 0.55;
}

function sampleLaneTangentYawRad(z: number): number {
  const dxDz = Math.cos(z * 0.055) * 0.55 * 0.055;
  return Math.atan2(dxDz, 1);
}

export async function createQaFeasibilityScene(
  canvas: HTMLCanvasElement,
  options: QaFeasibilitySceneOptions = {},
): Promise<QaFeasibilitySceneController> {
  const seed = (options.seed ?? 1337) >>> 0;
  const initialTier: QualityTierId = options.tier ?? 'high';
  let activePose: FeasibilityPoseId = options.pose ?? 'idle';
  const attachWindowGlobal = options.attachWindowGlobal ?? true;

  const runtime = await createBabylonEngineRuntime(canvas, {
    tier: initialTier,
    gravityY: -9.81,
  });
  const { engine, scene } = runtime;

  // 1. Ruined medieval lane environment (`AC-ENV-TERRAIN`, `AC-ENV-WALL`)
  const lane = createRuinedLaneEnvironment(scene, { seed });
  const groundAggregate = new PhysicsAggregate(
    lane.terrainMesh,
    PhysicsShapeType.MESH,
    { mass: 0, restitution: 0.1, friction: 0.9 },
    scene,
  );
  const brazierEmbers = lane.brazierAnchors.map((anchor) => anchor.emberCorePosition);

  // 2. Masked Ashen Knight hero (`AC-HERO-01` + `AC-WPN-SWORD` + `AC-WPN-SHIELD` + `AC-RIG-HUMAN`)
  const heroEntityId = 'hero-feasibility';
  const heroAssembly = createHeroTurntable(scene, {
    entityId: heroEntityId,
    setupLighting: false,
    createPlinth: false,
    initialPoseClip: activePose,
    initialPoseTime: 0,
  });

  // 3. Third-person follow camera (58 deg FOV, 3.6m distance, 0.32m shoulder offset, 1.45m pivot)
  const camera = new FreeCamera('qa-feasibility-camera', new Vector3(0, 2, -2), scene);
  camera.fov = CAMERA_FOV_RAD;
  camera.minZ = 0.12;
  camera.maxZ = 140;
  scene.activeCamera = camera;

  // 4. Three-value-band lighting & restrained ember VFX (`AC-VFX-01`)
  const heroShadowMeshes = [
    heroAssembly.hero.lods[0],
    heroAssembly.sword.lods[0],
    heroAssembly.shield.lods[0],
  ];
  const filteredLaneCasters = lane.shadowCasters.filter((m) => m !== lane.terrainMesh);
  const lighting = createAtmosphereLighting(scene, {
    tier: initialTier,
    camera,
    brazierPositions: brazierEmbers,
    shadowCasters: [...filteredLaneCasters, ...heroShadowMeshes],
  });

  const vfx = createEmberVfx(scene, {
    tier: initialTier,
    brazierPositions: brazierEmbers,
    laneCenterZ: 11,
  });

  // 5. Fixed 60 Hz deterministic simulation state & foot-slide measurement
  const clock = createSimulationClock();
  let tickCount = 0;
  let droppedMs = 0;
  let poseElapsedSec = 0;
  let walkProgressSec = 0;
  let heroZ = HERO_START_Z;
  let heroX = sampleLaneCenterX(heroZ);
  let heroY = lane.sampleGroundHeight(heroX, heroZ);
  let heroYawRad = sampleLaneTangentYawRad(heroZ);

  let maxFootSlideM = 0;
  let activePlantedMarkerIdx = -1;
  let plantedFootAnchorWorld: { x: number; z: number } | null = null;

  let lastFrameIntervalMs = 0;
  let lastFrameTimestamp = performance.now();
  let paused = typeof document !== 'undefined' ? document.hidden : false;
  let disposed = false;

  const updateCameraFollow = (): void => {
    const forwardX = Math.sin(heroYawRad);
    const forwardZ = Math.cos(heroYawRad);
    const rightX = Math.cos(heroYawRad);
    const rightZ = -Math.sin(heroYawRad);

    const pivotX = heroX + rightX * CAMERA_SHOULDER_OFFSET_M;
    const pivotY = heroY + CAMERA_PIVOT_HEIGHT_M;
    const pivotZ = heroZ + rightZ * CAMERA_SHOULDER_OFFSET_M;

    const camX = pivotX - forwardX * CAMERA_FOLLOW_DISTANCE_M;
    const camY = Math.max(
      lane.sampleGroundHeight(camX, pivotZ - forwardZ * CAMERA_FOLLOW_DISTANCE_M) + 0.45,
      pivotY + 0.34,
    );
    const camZ = pivotZ - forwardZ * CAMERA_FOLLOW_DISTANCE_M;

    camera.position.set(camX, camY, camZ);
    camera.setTarget(new Vector3(pivotX + forwardX * 2.2, heroY + 1.18, pivotZ + forwardZ * 2.2));
  };

  const computeHeroScreenHeightRatio = (): number => {
    const viewMatrix = camera.getViewMatrix();
    const projMatrix = camera.getProjectionMatrix();
    const transform = viewMatrix.multiply(projMatrix);
    const viewport = camera.viewport.toGlobal(engine.getRenderWidth(), engine.getRenderHeight());
    if (viewport.height <= 0) {
      return 0;
    }
    const footScreen = Vector3.Project(
      new Vector3(heroX, heroY, heroZ),
      Matrix.Identity(),
      transform,
      viewport,
    );
    const headScreen = Vector3.Project(
      new Vector3(heroX, heroY + HERO_HEIGHT_M, heroZ),
      Matrix.Identity(),
      transform,
      viewport,
    );
    return Number((Math.abs(footScreen.y - headScreen.y) / viewport.height).toFixed(4));
  };

  const resetWalkFootSlideTracker = (): void => {
    activePlantedMarkerIdx = -1;
    plantedFootAnchorWorld = null;
  };

  const stepHeroSimulation = (): void => {
    poseElapsedSec += FIXED_DT_SEC;

    if (activePose === 'walk') {
      const prevCycle = Math.floor(walkProgressSec / WALK_CLIP_DURATION_SEC);
      walkProgressSec += FIXED_DT_SEC;
      const currCycle = Math.floor(walkProgressSec / WALK_CLIP_DURATION_SEC);
      if (currCycle !== prevCycle) {
        // Loop cleanly back to start of 10-step lane patrol without contaminating foot-slide
        resetWalkFootSlideTracker();
      }
      const cycleSec = walkProgressSec % WALK_CLIP_DURATION_SEC;
      const normalizedTime = cycleSec / WALK_CLIP_DURATION_SEC;
      heroZ = HERO_START_Z + cycleSec * WALK_SPEED_MPS;
      heroX = sampleLaneCenterX(heroZ);
      heroY = lane.sampleGroundHeight(heroX, heroZ);
      heroYawRad = sampleLaneTangentYawRad(heroZ);

      heroAssembly.hero.root.position.set(heroX, heroY, heroZ);
      heroAssembly.hero.root.rotation.y = heroYawRad;
      heroAssembly.poseEvaluator.setEntityWorldTransform(
        heroEntityId,
        { x: heroX, y: heroY, z: heroZ },
        heroYawRad,
      );
      heroAssembly.setPose('walk', normalizedTime, 1.0);

      // Measure real planted-foot world drift across the 10-step clip
      const clip = heroAssembly.poseEvaluator.getClip('walk');
      if (clip && clip.footPlantMarkers.length > 0) {
        const markerIdx = clip.footPlantMarkers.findIndex(
          (m) => normalizedTime >= m.startNormalized && normalizedTime < m.endNormalized,
        );
        const marker = markerIdx >= 0 ? clip.footPlantMarkers[markerIdx] : undefined;
        if (marker) {
          const boneName: HumanoidBoneName = marker.foot;
          const pose = heroAssembly.poseEvaluator.getEvaluatedPose(heroEntityId);
          const localFoot = pose.characterBonePositions[HUMANOID_BONE_INDEX[boneName]];
          if (localFoot) {
            const cosY = Math.cos(heroYawRad);
            const sinY = Math.sin(heroYawRad);
            const worldFootX = heroX + localFoot.x * cosY + localFoot.z * sinY;
            const worldFootZ = heroZ - localFoot.x * sinY + localFoot.z * cosY;

            if (markerIdx !== activePlantedMarkerIdx || !plantedFootAnchorWorld) {
              activePlantedMarkerIdx = markerIdx;
              plantedFootAnchorWorld = { x: worldFootX, z: worldFootZ };
            } else {
              const driftM = Math.hypot(
                worldFootX - plantedFootAnchorWorld.x,
                worldFootZ - plantedFootAnchorWorld.z,
              );
              if (driftM > maxFootSlideM) {
                maxFootSlideM = driftM;
              }
            }
          }
        }
      }
    } else if (activePose === 'light_01') {
      heroZ = HERO_START_Z + 1.6;
      heroX = sampleLaneCenterX(heroZ);
      heroY = lane.sampleGroundHeight(heroX, heroZ);
      heroYawRad = sampleLaneTangentYawRad(heroZ);

      heroAssembly.hero.root.position.set(heroX, heroY, heroZ);
      heroAssembly.hero.root.rotation.y = heroYawRad;
      heroAssembly.poseEvaluator.setEntityWorldTransform(
        heroEntityId,
        { x: heroX, y: heroY, z: heroZ },
        heroYawRad,
      );
      // 0.55s slash + 0.35s guard settle loop
      const cycleT = poseElapsedSec % 0.9;
      const normalizedTime = Math.min(1, cycleT / 0.55);
      heroAssembly.setPose('light_01', normalizedTime, 1.0);
    } else {
      heroZ = HERO_START_Z;
      heroX = sampleLaneCenterX(heroZ);
      heroY = lane.sampleGroundHeight(heroX, heroZ);
      heroYawRad = sampleLaneTangentYawRad(heroZ);

      heroAssembly.hero.root.position.set(heroX, heroY, heroZ);
      heroAssembly.hero.root.rotation.y = heroYawRad;
      heroAssembly.poseEvaluator.setEntityWorldTransform(
        heroEntityId,
        { x: heroX, y: heroY, z: heroZ },
        heroYawRad,
      );
      const normalizedTime = (poseElapsedSec / 2.4) % 1;
      heroAssembly.setPose('idle', normalizedTime, 1.0);
    }

    updateCameraFollow();
  };

  const buildSnapshot = (): QaFeasibilitySnapshot => {
    const metrics = runtime.getMetricsSnapshot(lastFrameIntervalMs);
    return {
      ready: !disposed && tickCount > 0,
      seed,
      tier: runtime.tier.id,
      tickCount,
      droppedMs: Number(droppedMs.toFixed(3)),
      physicsEnabledInScene: scene.physicsEnabled,
      pose: activePose,
      maxFootSlideM: Number(maxFootSlideM.toFixed(4)),
      heroScreenHeightRatio: computeHeroScreenHeightRatio(),
      heroPosition: {
        x: Number(heroX.toFixed(4)),
        y: Number(heroY.toFixed(4)),
        z: Number(heroZ.toFixed(4)),
      },
      renderer: metrics.rendererInfo,
      metrics,
    };
  };

  const setPose = (nextPose: FeasibilityPoseId): void => {
    if (disposed) return;
    activePose = nextPose;
    poseElapsedSec = 0;
    walkProgressSec = 0;
    resetWalkFootSlideTracker();
    if (nextPose === 'walk') {
      maxFootSlideM = 0;
    }
    stepHeroSimulation();
    scene.render();
    syncWindowGlobal();
  };

  const setTier = (tierId: QualityTierId): void => {
    if (disposed) return;
    runtime.setQualityTier(tierId);
    lighting.setQualityTier(tierId);
    vfx.setQualityTier(tierId);
    scene.render();
    syncWindowGlobal();
  };

  const syncWindowGlobal = (): void => {
    if (!attachWindowGlobal || typeof window === 'undefined' || disposed) {
      return;
    }
    const snap = buildSnapshot();
    const globalObj: QaFeasibilityWindowGlobal = {
      ...snap,
      getInstrumentationSnapshot: buildSnapshot,
      setPose,
      setTier,
      setQualityTier: setTier,
    };
    window.__ASHEN_QA__ = globalObj;
  };

  const handleVisibilityChange = (): void => {
    if (disposed || typeof document === 'undefined') return;
    if (document.hidden) {
      paused = true;
      clock.resetAccumulator();
    } else {
      paused = false;
      clock.resetAccumulator();
      lastFrameTimestamp = performance.now();
    }
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }

  // Run deterministic tick 1 + wait for shader/material readiness before exposing ready=true
  tickCount += 1;
  stepHeroSimulation();
  lighting.update(tickCount * FIXED_DT_SEC);
  vfx.update(tickCount * FIXED_DT_SEC);
  runtime.stepPhysics(FIXED_DT_SEC);
  await scene.whenReadyAsync(true);
  scene.render();
  syncWindowGlobal();

  engine.runRenderLoop(() => {
    if (disposed) return;
    const now = performance.now();
    const deltaMs = Math.max(0, now - lastFrameTimestamp);
    lastFrameTimestamp = now;
    lastFrameIntervalMs = deltaMs;

    const stepResult = clock.advance(deltaMs, paused);
    droppedMs += stepResult.droppedMs;

    for (let i = 0; i < stepResult.ticksToRun; i += 1) {
      const simStart = performance.now();
      tickCount += 1;
      const elapsedSec = tickCount * FIXED_DT_SEC;
      stepHeroSimulation();
      lighting.update(elapsedSec);
      vfx.update(elapsedSec);
      runtime.stepPhysics(FIXED_DT_SEC);
      runtime.recordSimTickMs(performance.now() - simStart);
    }

    scene.render();
    syncWindowGlobal();
  });

  return {
    runtime,
    seed,
    getSnapshot: buildSnapshot,
    setPose,
    setTier,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      engine.stopRenderLoop();
      if (attachWindowGlobal && typeof window !== 'undefined') {
        delete window.__ASHEN_QA__;
      }
      vfx.dispose();
      lighting.dispose();
      heroAssembly.dispose();
      groundAggregate.dispose();
      lane.dispose();
      camera.dispose();
      runtime.dispose();
    },
  };
}
