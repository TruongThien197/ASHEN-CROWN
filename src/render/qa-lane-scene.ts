import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { createRuinedLaneEnvironment } from '../assets/generators/env/ruined-lane';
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

export interface QaLaneSceneOptions {
  readonly seed?: number;
  readonly tier?: QualityTierId;
  readonly grayscale?: boolean;
  readonly postProcess?: boolean;
  readonly attachWindowGlobal?: boolean;
}

export interface QaLaneSnapshot {
  readonly ready: boolean;
  readonly seed: number;
  readonly tier: QualityTierId;
  readonly tickCount: number;
  readonly drawCalls: number;
  readonly visibleTriangles: number;
  readonly activeParticles: number;
  readonly lightsCount: number;
  readonly grayscale: boolean;
  readonly postProcess: boolean;
  readonly renderer: RendererInfo;
  readonly metrics: EngineMetricsSnapshot;
}

export interface QaLaneWindowGlobal extends QaLaneSnapshot {
  getInstrumentationSnapshot(): QaLaneSnapshot;
  setGrayscale(enabled: boolean): void;
  setPostProcess(enabled: boolean): void;
  setQualityTier(tier: QualityTierId): void;
}

declare global {
  interface Window {
    __ASHEN_LANE__?: QaLaneWindowGlobal;
  }
}

export interface QaLaneSceneController {
  readonly runtime: BabylonEngineRuntime;
  readonly seed: number;
  getSnapshot(): QaLaneSnapshot;
  setGrayscale(enabled: boolean): void;
  setPostProcess(enabled: boolean): void;
  setQualityTier(tier: QualityTierId): void;
  dispose(): void;
}

export async function createQaLaneScene(
  canvas: HTMLCanvasElement,
  options: QaLaneSceneOptions = {},
): Promise<QaLaneSceneController> {
  const seed = (options.seed ?? 1337) >>> 0;
  const initialTier: QualityTierId = options.tier ?? 'high';
  const initialGrayscale = options.grayscale ?? false;
  const initialPostProcess = options.postProcess ?? true;
  const attachWindowGlobal = options.attachWindowGlobal ?? true;

  const runtime = await createBabylonEngineRuntime(canvas, {
    tier: initialTier,
    gravityY: -9.81,
  });
  const { engine, scene } = runtime;

  const lane = createRuinedLaneEnvironment(scene, { seed });
  const brazierEmbers = lane.brazierAnchors.map((anchor) => anchor.emberCorePosition);

  // Composition camera looking down the cobbled medieval lane toward braziers & distant chapel spire
  const camZ = -3.8;
  const camX = Math.sin(camZ * 0.055) * 0.55 + 0.35;
  const camY = lane.sampleGroundHeight(camX, camZ) + 1.85;
  const camera = new FreeCamera('qa-lane-camera', new Vector3(camX, camY, camZ), scene);
  camera.fov = (58 * Math.PI) / 180;
  camera.minZ = 0.12;
  camera.maxZ = 140;
  const targetZ = 20;
  const targetX = Math.sin(targetZ * 0.055) * 0.55;
  const targetY = lane.sampleGroundHeight(targetX, targetZ) + 2.25;
  camera.setTarget(new Vector3(targetX, targetY, targetZ));
  scene.activeCamera = camera;

  const lighting = createAtmosphereLighting(scene, {
    tier: initialTier,
    camera,
    brazierPositions: brazierEmbers,
    shadowCasters: lane.shadowCasters,
    grayscaleDebug: initialGrayscale,
    postProcessEnabled: initialPostProcess,
  });

  const vfx = createEmberVfx(scene, {
    tier: initialTier,
    brazierPositions: brazierEmbers,
    laneCenterZ: 11,
  });

  const clock = createSimulationClock();
  let tickCount = 0;
  let lastFrameIntervalMs = 0;
  let lastFrameTimestamp = performance.now();
  let paused = typeof document !== 'undefined' ? document.hidden : false;
  let disposed = false;

  const buildSnapshot = (): QaLaneSnapshot => {
    const metrics = runtime.getMetricsSnapshot(lastFrameIntervalMs);
    const lightingStats = lighting.getStats();
    return {
      ready: !disposed && tickCount > 0,
      seed,
      tier: runtime.tier.id,
      tickCount,
      drawCalls: metrics.drawCalls,
      visibleTriangles: metrics.visibleTriangles,
      activeParticles: metrics.activeParticles,
      lightsCount: 2 + lightingStats.totalLocalLightCount,
      grayscale: lightingStats.grayscaleDebug,
      postProcess: lightingStats.postProcessEnabled,
      renderer: metrics.rendererInfo,
      metrics,
    };
  };

  const setGrayscale = (enabled: boolean): void => {
    if (disposed) return;
    lighting.setGrayscaleDebug(enabled);
    scene.render();
    syncWindowGlobal();
  };

  const setPostProcess = (enabled: boolean): void => {
    if (disposed) return;
    lighting.setPostProcessEnabled(enabled);
    scene.render();
    syncWindowGlobal();
  };

  const setQualityTier = (tierId: QualityTierId): void => {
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
    window.__ASHEN_LANE__ = {
      ...snap,
      getInstrumentationSnapshot: buildSnapshot,
      setGrayscale,
      setPostProcess,
      setQualityTier,
    };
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

  // Deterministic initial tick + wait for shader/material readiness before exposing ready=true
  tickCount += 1;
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
    for (let i = 0; i < stepResult.ticksToRun; i += 1) {
      const simStart = performance.now();
      tickCount += 1;
      const elapsedSec = tickCount * FIXED_DT_SEC;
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
    setGrayscale,
    setPostProcess,
    setQualityTier,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      engine.stopRenderLoop();
      if (attachWindowGlobal && typeof window !== 'undefined') {
        delete window.__ASHEN_LANE__;
      }
      vfx.dispose();
      lighting.dispose();
      lane.dispose();
      camera.dispose();
      runtime.dispose();
    },
  };
}
