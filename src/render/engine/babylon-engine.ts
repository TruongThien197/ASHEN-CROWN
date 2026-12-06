import {
  Engine,
  EngineInstrumentation,
  HavokPlugin,
  NullEngine,
  PhysicsEngineV2,
  Scene,
  SceneInstrumentation,
  Vector3,
} from '@babylonjs/core';
import HavokPhysics from '@babylonjs/havok';
import { FIXED_DT_SEC } from '../../core/clock/simulation-clock';
import {
  getQualityTierConfig,
  type QualityTierConfig,
  type QualityTierId,
} from '../quality/quality-tier';

export type EngineInitErrorCode =
  'WEBGL2_UNAVAILABLE' | 'ENGINE_INIT_FAILED' | 'HAVOK_LOAD_FAILED' | 'PHYSICS_INIT_FAILED';

export class EngineInitError extends Error {
  readonly code: EngineInitErrorCode;
  readonly causeDetail: string | undefined;

  constructor(code: EngineInitErrorCode, message: string, causeDetail?: string) {
    super(message);
    this.name = 'EngineInitError';
    this.code = code;
    this.causeDetail = causeDetail;
  }
}

export interface RendererInfo {
  readonly vendor: string;
  readonly renderer: string;
  readonly version: string;
  readonly webGLVersion: number;
}

export interface EngineMetricsSnapshot {
  readonly frameIntervalMs: number;
  readonly simTickMs: number;
  readonly frameTimeMs: number;
  readonly renderTimeMs: number;
  readonly physicsTimeMs: number;
  readonly drawCalls: number;
  readonly visibleTriangles: number;
  readonly activeParticles: number;
  readonly estimatedTextureBytes: number;
  readonly jsHeapBytes: number | null;
  readonly longTasks: number | null;
  readonly gpuFrameTimeMs: number | null;
  readonly renderWidth: number;
  readonly renderHeight: number;
  readonly hardwareScalingLevel: number;
  readonly rendererInfo: RendererInfo;
}

export interface EngineRuntimeOptions {
  readonly tier?: QualityTierId;
  readonly gravityY?: number;
  readonly havokWasmUrl?: string;
}

export interface HeadlessPhysicsRuntimeOptions {
  readonly gravityY?: number;
  readonly wasmBinary?: ArrayBuffer | Uint8Array;
  readonly havokWasmUrl?: string;
}

export interface HeadlessPhysicsRuntime {
  readonly engine: NullEngine;
  readonly scene: Scene;
  readonly havokPlugin: HavokPlugin;
  readonly physicsEngine: PhysicsEngineV2;
  stepPhysics(dtSec?: number): void;
  dispose(): void;
}

export interface BabylonEngineRuntime {
  readonly engine: Engine;
  readonly scene: Scene;
  readonly havokPlugin: HavokPlugin;
  readonly physicsEngine: PhysicsEngineV2;
  readonly tier: QualityTierConfig;
  readonly engineInstrumentation: EngineInstrumentation;
  readonly sceneInstrumentation: SceneInstrumentation;
  setQualityTier(tierId: QualityTierId): void;
  stepPhysics(dtSec?: number): void;
  recordSimTickMs(ms: number): void;
  getMetricsSnapshot(frameIntervalMsOverride?: number): EngineMetricsSnapshot;
  dispose(): void;
}

interface PerformanceMemoryInfo {
  readonly usedJSHeapSize: number;
}

interface PerformanceWithMemory extends Performance {
  readonly memory?: PerformanceMemoryInfo;
}

function getDefaultHavokWasmUrl(): string {
  const base = import.meta.env.BASE_URL ?? '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}havok/HavokPhysics.wasm`;
}

function applyHardwareScaling(engine: Engine, tier: QualityTierConfig): void {
  const dpr =
    typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio)
      ? Math.min(2, Math.max(1, window.devicePixelRatio))
      : 1;
  const targetScaling = 1 / (dpr * tier.renderScale);
  engine.setHardwareScalingLevel(targetScaling);
}

function computeEstimatedTextureBytes(scene: Scene): number {
  let totalBytes = 0;
  for (const texture of scene.textures) {
    const size = texture.getSize();
    const width = Number.isFinite(size.width) && size.width > 0 ? size.width : 0;
    const height = Number.isFinite(size.height) && size.height > 0 ? size.height : 0;
    if (width > 0 && height > 0) {
      // RGBA8 (4 bytes/pixel) * mipmap factor (4/3) per 02-ART-DIRECTION.md
      totalBytes += width * height * 4 * (4 / 3);
    }
  }
  return Math.round(totalBytes);
}

function computeActiveParticles(scene: Scene): number {
  let total = 0;
  for (const ps of scene.particleSystems) {
    total += ps.getActiveCount();
  }
  return total;
}

export async function createBabylonEngineRuntime(
  canvas: HTMLCanvasElement,
  options: EngineRuntimeOptions = {},
): Promise<BabylonEngineRuntime> {
  if (typeof WebGL2RenderingContext === 'undefined') {
    throw new EngineInitError(
      'WEBGL2_UNAVAILABLE',
      'WebGL2 is not supported in this browser environment.',
    );
  }

  let activeTier = getQualityTierConfig(options.tier ?? 'high');
  let engine: Engine | null = null;
  let scene: Scene | null = null;
  let engineInstrumentation: EngineInstrumentation | null = null;
  let sceneInstrumentation: SceneInstrumentation | null = null;
  let longTaskObserver: PerformanceObserver | null = null;
  let disposed = false;

  try {
    engine = new Engine(
      canvas,
      activeTier.antialias,
      {
        disableWebGL2Support: false,
        preserveDrawingBuffer: true,
        stencil: true,
        powerPreference: 'high-performance',
        failIfMajorPerformanceCaveat: false,
        loseContextOnDispose: true,
      },
      true,
    );
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new EngineInitError(
      'ENGINE_INIT_FAILED',
      `Failed to initialize Babylon WebGL2 engine: ${detail}`,
      detail,
    );
  }

  if (engine.webGLVersion < 2) {
    engine.dispose();
    throw new EngineInitError(
      'WEBGL2_UNAVAILABLE',
      `WebGL2 context unavailable (resolved WebGL version ${engine.webGLVersion}).`,
    );
  }

  applyHardwareScaling(engine, activeTier);

  const wasmUrl = options.havokWasmUrl ?? getDefaultHavokWasmUrl();
  let havokPlugin: HavokPlugin;
  try {
    const havokInstance = await HavokPhysics({
      locateFile: () => wasmUrl,
    });
    havokPlugin = new HavokPlugin(false, havokInstance);
  } catch (err) {
    engine.dispose();
    const detail = err instanceof Error ? err.message : String(err);
    throw new EngineInitError(
      'HAVOK_LOAD_FAILED',
      `Failed to load local Havok WASM from "${wasmUrl}": ${detail}`,
      detail,
    );
  }

  scene = new Scene(engine);
  const gravity = new Vector3(0, options.gravityY ?? -9.81, 0);
  const physicsOk = scene.enablePhysics(gravity, havokPlugin);
  const rawPhysicsEngine = scene.getPhysicsEngine();
  if (!physicsOk || !(rawPhysicsEngine instanceof PhysicsEngineV2)) {
    scene.dispose();
    engine.dispose();
    throw new EngineInitError(
      'PHYSICS_INIT_FAILED',
      'Failed to enable Havok Physics V2 on Babylon Scene.',
    );
  }
  const physicsEngine = rawPhysicsEngine;

  // CRITICAL: Disable Scene.render() auto-stepping so physics ONLY steps manually once per fixed 60 Hz tick.
  scene.physicsEnabled = false;
  havokPlugin.setTimeStep(FIXED_DT_SEC);
  physicsEngine.setTimeStep(FIXED_DT_SEC);

  engineInstrumentation = new EngineInstrumentation(engine);
  engineInstrumentation.captureShaderCompilationTime = true;
  const hasTimerQuery = Boolean(engine.getCaps().timerQuery);
  if (hasTimerQuery) {
    try {
      engineInstrumentation.captureGPUFrameTime = true;
    } catch {
      // Optional extension unavailable; gpuFrameTimeMs reports null
    }
  }

  sceneInstrumentation = new SceneInstrumentation(scene);
  sceneInstrumentation.captureFrameTime = true;
  sceneInstrumentation.captureInterFrameTime = true;
  sceneInstrumentation.captureRenderTime = true;
  sceneInstrumentation.capturePhysicsTime = true;

  let longTaskSupported = false;
  let longTaskCount = 0;
  if (
    typeof PerformanceObserver !== 'undefined' &&
    Array.isArray(PerformanceObserver.supportedEntryTypes) &&
    PerformanceObserver.supportedEntryTypes.includes('longtask')
  ) {
    try {
      longTaskSupported = true;
      longTaskObserver = new PerformanceObserver((list) => {
        longTaskCount += list.getEntries().length;
      });
      longTaskObserver.observe({ entryTypes: ['longtask'] });
    } catch {
      longTaskSupported = false;
      longTaskObserver = null;
    }
  }

  const handleResize = (): void => {
    if (!disposed && engine) {
      applyHardwareScaling(engine, activeTier);
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('resize', handleResize);
  }

  let lastSimTickMs = 0;
  let lastPhysicsStepMs = 0;

  return {
    engine,
    scene,
    havokPlugin,
    physicsEngine,
    get tier(): QualityTierConfig {
      return activeTier;
    },
    engineInstrumentation,
    sceneInstrumentation,
    setQualityTier(tierId: QualityTierId): void {
      if (disposed || !engine) return;
      activeTier = getQualityTierConfig(tierId);
      applyHardwareScaling(engine, activeTier);
    },
    stepPhysics(dtSec: number = FIXED_DT_SEC): void {
      if (disposed || !scene) return;
      // Guarantee scene.render() stays decoupled from physics stepping
      if (scene.physicsEnabled) {
        scene.physicsEnabled = false;
      }
      const start = performance.now();
      havokPlugin.executeStep(dtSec, physicsEngine.getBodies());
      lastPhysicsStepMs = performance.now() - start;
    },
    recordSimTickMs(ms: number): void {
      if (Number.isFinite(ms) && ms >= 0) {
        lastSimTickMs = ms;
      }
    },
    getMetricsSnapshot(frameIntervalMsOverride?: number): EngineMetricsSnapshot {
      if (disposed || !engine || !scene || !sceneInstrumentation || !engineInstrumentation) {
        throw new Error('Cannot read metrics from a disposed BabylonEngineRuntime.');
      }
      const glInfo = engine.getGlInfo();
      const gpuRaw = engineInstrumentation.gpuFrameTimeCounter.current;
      const perfMem = (performance as PerformanceWithMemory).memory;
      const frameIntervalMs =
        frameIntervalMsOverride !== undefined && Number.isFinite(frameIntervalMsOverride)
          ? frameIntervalMsOverride
          : sceneInstrumentation.interFrameTimeCounter.current;

      return {
        frameIntervalMs,
        simTickMs: lastSimTickMs,
        frameTimeMs: sceneInstrumentation.frameTimeCounter.current,
        renderTimeMs: sceneInstrumentation.renderTimeCounter.current,
        physicsTimeMs: lastPhysicsStepMs,
        drawCalls: sceneInstrumentation.drawCallsCounter.current,
        visibleTriangles: Math.floor(scene.getActiveIndices() / 3),
        activeParticles: computeActiveParticles(scene),
        estimatedTextureBytes: computeEstimatedTextureBytes(scene),
        jsHeapBytes: perfMem ? perfMem.usedJSHeapSize : null,
        longTasks: longTaskSupported ? longTaskCount : null,
        gpuFrameTimeMs: hasTimerQuery && gpuRaw > 0 ? gpuRaw : null,
        renderWidth: engine.getRenderWidth(),
        renderHeight: engine.getRenderHeight(),
        hardwareScalingLevel: engine.getHardwareScalingLevel(),
        rendererInfo: {
          vendor: glInfo.vendor,
          renderer: glInfo.renderer,
          version: glInfo.version,
          webGLVersion: engine.webGLVersion,
        },
      };
    },
    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', handleResize);
      }
      if (longTaskObserver) {
        longTaskObserver.disconnect();
        longTaskObserver = null;
      }
      sceneInstrumentation?.dispose();
      engineInstrumentation?.dispose();
      scene?.dispose();
      engine?.dispose();
      sceneInstrumentation = null;
      engineInstrumentation = null;
      scene = null;
      engine = null;
    },
  };
}

function toExactArrayBuffer(input: ArrayBuffer | Uint8Array): ArrayBuffer {
  if (input instanceof ArrayBuffer) {
    return input;
  }
  const copy = new Uint8Array(input.byteLength);
  copy.set(input);
  return copy.buffer;
}

export async function createHeadlessPhysicsRuntime(
  options: HeadlessPhysicsRuntimeOptions = {},
): Promise<HeadlessPhysicsRuntime> {
  const engine = new NullEngine();
  const wasmUrl = options.havokWasmUrl ?? getDefaultHavokWasmUrl();

  let havokPlugin: HavokPlugin;
  try {
    const havokInstance = options.wasmBinary
      ? await HavokPhysics({ wasmBinary: toExactArrayBuffer(options.wasmBinary) })
      : await HavokPhysics({ locateFile: () => wasmUrl });
    havokPlugin = new HavokPlugin(false, havokInstance);
  } catch (err) {
    engine.dispose();
    const detail = err instanceof Error ? err.message : String(err);
    throw new EngineInitError(
      'HAVOK_LOAD_FAILED',
      `Failed to load headless Havok WASM: ${detail}`,
      detail,
    );
  }

  const scene = new Scene(engine);
  const gravity = new Vector3(0, options.gravityY ?? -9.81, 0);
  const physicsOk = scene.enablePhysics(gravity, havokPlugin);
  const rawPhysicsEngine = scene.getPhysicsEngine();
  if (!physicsOk || !(rawPhysicsEngine instanceof PhysicsEngineV2)) {
    scene.dispose();
    engine.dispose();
    throw new EngineInitError(
      'PHYSICS_INIT_FAILED',
      'Failed to enable Havok Physics V2 on headless Scene.',
    );
  }
  const physicsEngine = rawPhysicsEngine;

  // CRITICAL: Disable Scene.render() auto-stepping so physics ONLY steps manually once per fixed tick.
  scene.physicsEnabled = false;
  havokPlugin.setTimeStep(FIXED_DT_SEC);
  physicsEngine.setTimeStep(FIXED_DT_SEC);

  let disposed = false;

  return {
    engine,
    scene,
    havokPlugin,
    physicsEngine,
    stepPhysics(dtSec: number = FIXED_DT_SEC): void {
      if (disposed) return;
      if (scene.physicsEnabled) {
        scene.physicsEnabled = false;
      }
      havokPlugin.executeStep(dtSec, physicsEngine.getBodies());
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      scene.dispose();
      engine.dispose();
    },
  };
}
