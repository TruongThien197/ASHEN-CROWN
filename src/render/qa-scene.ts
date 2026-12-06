import {
  ArcRotateCamera,
  Color3,
  Color4,
  DefaultRenderingPipeline,
  DirectionalLight,
  DynamicTexture,
  HemisphericLight,
  ImageProcessingConfiguration,
  MeshBuilder,
  PBRMaterial,
  ParticleSystem,
  PhysicsAggregate,
  PhysicsShapeType,
  PointLight,
  Scene,
  ShadowGenerator,
  Vector3,
  type AbstractMesh,
} from '@babylonjs/core';
import { createSimulationClock, FIXED_DT_SEC } from '../core/clock/simulation-clock';
import { createSeededRng } from '../core/rng/seeded-rng';
import {
  createBabylonEngineRuntime,
  type BabylonEngineRuntime,
  type EngineMetricsSnapshot,
  type RendererInfo,
} from './engine/babylon-engine';
import type { QualityTierId } from './quality/quality-tier';

export interface QaSceneOptions {
  readonly seed?: number;
  readonly tier?: QualityTierId;
  readonly attachWindowGlobal?: boolean;
}

export interface QaSceneSnapshot {
  readonly ready: boolean;
  readonly seed: number;
  readonly tier: QualityTierId;
  readonly tickCount: number;
  readonly droppedMs: number;
  readonly physicsEnabledInScene: boolean;
  readonly dynamicBodyY: number;
  readonly renderer: RendererInfo;
  readonly metrics: EngineMetricsSnapshot;
}

export interface QaCommonWindowGlobal {
  readonly ready: boolean;
  readonly seed: number;
  readonly tier: QualityTierId;
  readonly tickCount: number;
  readonly droppedMs: number;
  readonly physicsEnabledInScene: boolean;
  readonly renderer: RendererInfo;
  readonly metrics: EngineMetricsSnapshot;
  readonly dynamicBodyY?: number;
  readonly pose?: string;
  readonly maxFootSlideM?: number;
  readonly heroScreenHeightRatio?: number;
  getInstrumentationSnapshot():
    | QaSceneSnapshot
    | {
        readonly ready: boolean;
        readonly seed: number;
        readonly tier: QualityTierId;
        readonly tickCount: number;
        readonly droppedMs: number;
        readonly physicsEnabledInScene: boolean;
        readonly renderer: RendererInfo;
        readonly metrics: EngineMetricsSnapshot;
      };
  setQualityTier(tier: QualityTierId): void;
  setPose?(pose: 'idle' | 'walk' | 'light_01'): void;
  setTier?(tier: QualityTierId): void;
}

export interface QaWindowGlobal extends QaSceneSnapshot {
  getInstrumentationSnapshot(): QaSceneSnapshot;
  setQualityTier(tier: QualityTierId): void;
}

declare global {
  interface Window {
    __ASHEN_QA__?: QaCommonWindowGlobal;
  }
}

export interface QaSceneController {
  readonly runtime: BabylonEngineRuntime;
  readonly seed: number;
  getInstrumentationSnapshot(): QaSceneSnapshot;
  setQualityTier(tier: QualityTierId): void;
  dispose(): void;
}

function createProceduralStoneTexture(scene: Scene, seed: number): DynamicTexture {
  const size = 512;
  const tex = new DynamicTexture('qa-stone-albedo', { width: size, height: size }, scene, true);
  const ctx = tex.getContext();
  const rng = createSeededRng(seed ^ 0x9e3779b9);

  ctx.fillStyle = '#1D2126';
  ctx.fillRect(0, 0, size, size);

  // Subtle ash & stone variation blocks (seeded, no saturated noise)
  for (let i = 0; i < 650; i += 1) {
    const x = rng.nextRange(0, size);
    const y = rng.nextRange(0, size);
    const w = rng.nextRange(6, 28);
    const h = rng.nextRange(6, 28);
    const lum = Math.round(rng.nextRange(22, 48));
    const alpha = rng.nextRange(0.08, 0.26);
    ctx.fillStyle = `rgba(${lum}, ${lum + 3}, ${lum + 6}, ${alpha.toFixed(3)})`;
    ctx.fillRect(x, y, w, h);
  }

  // Subtle stone tile mortar lines
  ctx.strokeStyle = 'rgba(10, 12, 14, 0.48)';
  ctx.lineWidth = 2;
  const step = 64;
  for (let p = 0; p <= size; p += step) {
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
  }

  tex.update(false);
  tex.wrapU = 1;
  tex.wrapV = 1;
  tex.uScale = 6;
  tex.vScale = 6;
  return tex;
}

function createSoftEmberParticleTexture(scene: Scene): DynamicTexture {
  const size = 64;
  const tex = new DynamicTexture('qa-ember-particle', { width: size, height: size }, scene, false);
  const ctx = tex.getContext();
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 1, half, half, half);
  grad.addColorStop(0, 'rgba(255, 224, 178, 1.0)');
  grad.addColorStop(0.35, 'rgba(232, 161, 95, 0.85)');
  grad.addColorStop(0.7, 'rgba(200, 117, 53, 0.25)');
  grad.addColorStop(1, 'rgba(10, 12, 14, 0.0)');
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  tex.update(false);
  tex.hasAlpha = true;
  return tex;
}

export async function createQaScene(
  canvas: HTMLCanvasElement,
  options: QaSceneOptions = {},
): Promise<QaSceneController> {
  const seed = (options.seed ?? 1337) >>> 0;
  const initialTier: QualityTierId = options.tier ?? 'high';
  const attachWindowGlobal = options.attachWindowGlobal ?? true;
  const rng = createSeededRng(seed);

  const runtime = await createBabylonEngineRuntime(canvas, {
    tier: initialTier,
    gravityY: -9.81,
  });
  const { engine, scene } = runtime;

  // Atmosphere & palette tokens from 02-ART-DIRECTION.md
  scene.clearColor = new Color4(10 / 255, 12 / 255, 14 / 255, 1);
  scene.ambientColor = new Color3(0.08, 0.1, 0.12);
  scene.fogMode = Scene.FOGMODE_EXP2;
  scene.fogColor = new Color3(22 / 255, 27 / 255, 32 / 255);
  scene.fogDensity = 0.022;

  scene.imageProcessingConfiguration.toneMappingEnabled = true;
  scene.imageProcessingConfiguration.toneMappingType =
    ImageProcessingConfiguration.TONEMAPPING_ACES;
  scene.imageProcessingConfiguration.contrast = 1.12;
  scene.imageProcessingConfiguration.exposure = 1.05;
  scene.imageProcessingConfiguration.vignetteEnabled = true;
  scene.imageProcessingConfiguration.vignetteWeight = 0.14;
  scene.imageProcessingConfiguration.vignetteColor = new Color4(0.03, 0.035, 0.04, 1);

  // Deterministic seeded camera orbit
  const baseAlpha = -Math.PI * 0.38 + rng.nextRange(-0.18, 0.18);
  const baseBeta = 1.14 + rng.nextRange(-0.06, 0.06);
  const baseRadius = 8.4 + rng.nextRange(-0.35, 0.35);
  const camera = new ArcRotateCamera(
    'qa-camera',
    baseAlpha,
    baseBeta,
    baseRadius,
    new Vector3(0, 1.15, 0),
    scene,
  );
  camera.fov = (58 * Math.PI) / 180;
  camera.minZ = 0.15;
  camera.maxZ = 120;
  scene.activeCamera = camera;

  // Lighting: 1 directional shadowed key + cold 6500K fill + warm 2800K ember local light
  const dirLight = new DirectionalLight('qa-key-light', new Vector3(-0.48, -0.78, 0.4), scene);
  dirLight.position = new Vector3(10, 16, -9);
  dirLight.diffuse = Color3.FromHexString('#B8C8DA');
  dirLight.specular = Color3.FromHexString('#D7D1C3');
  dirLight.intensity = 1.45;

  const hemiFill = new HemisphericLight('qa-cold-fill', new Vector3(0, 1, 0), scene);
  hemiFill.diffuse = Color3.FromHexString('#5F738A');
  hemiFill.groundColor = Color3.FromHexString('#121518');
  hemiFill.intensity = 0.48;

  const emberLight = new PointLight('qa-ember-light', new Vector3(-0.55, 1.25, -0.35), scene);
  emberLight.diffuse = Color3.FromHexString('#E8A15F');
  emberLight.specular = Color3.FromHexString('#C87535');
  emberLight.intensity = 5.2;
  emberLight.range = 11;

  // Materials
  const stoneTex = createProceduralStoneTexture(scene, seed);
  const groundMat = new PBRMaterial('qa-ground-mat', scene);
  groundMat.albedoTexture = stoneTex;
  groundMat.albedoColor = Color3.FromHexString('#8E9499');
  groundMat.metallic = 0.05;
  groundMat.roughness = 0.88;

  const plinthMat = new PBRMaterial('qa-plinth-mat', scene);
  plinthMat.albedoColor = Color3.FromHexString('#2A3036');
  plinthMat.metallic = 0.1;
  plinthMat.roughness = 0.78;

  const monolithMat = new PBRMaterial('qa-monolith-mat', scene);
  monolithMat.albedoColor = Color3.FromHexString('#4C514F');
  monolithMat.metallic = 0.08;
  monolithMat.roughness = 0.85;

  const ironMat = new PBRMaterial('qa-iron-mat', scene);
  ironMat.albedoColor = Color3.FromHexString('#4B525A');
  ironMat.metallic = 0.88;
  ironMat.roughness = 0.4;

  const emberMat = new PBRMaterial('qa-ember-mat', scene);
  emberMat.albedoColor = Color3.FromHexString('#C87535');
  emberMat.emissiveColor = Color3.FromHexString('#E8A15F').scale(1.65);
  emberMat.metallic = 0.1;
  emberMat.roughness = 0.5;

  // Disposables registry
  const aggregates: PhysicsAggregate[] = [];
  const meshes: AbstractMesh[] = [];

  // Static Havok ground
  const ground = MeshBuilder.CreateGround(
    'qa-ground',
    { width: 42, height: 42, subdivisions: 4 },
    scene,
  );
  ground.material = groundMat;
  ground.receiveShadows = true;
  meshes.push(ground);
  aggregates.push(
    new PhysicsAggregate(
      ground,
      PhysicsShapeType.BOX,
      { mass: 0, restitution: 0.1, friction: 0.9 },
      scene,
    ),
  );

  // Test stone plinth (2-tier stepped base)
  const plinthBase = MeshBuilder.CreateBox(
    'qa-plinth-base',
    { width: 3.0, height: 0.5, depth: 3.0 },
    scene,
  );
  plinthBase.position = new Vector3(0, 0.25, 0);
  plinthBase.material = plinthMat;
  plinthBase.receiveShadows = true;
  meshes.push(plinthBase);
  aggregates.push(
    new PhysicsAggregate(
      plinthBase,
      PhysicsShapeType.BOX,
      { mass: 0, restitution: 0.1, friction: 0.85 },
      scene,
    ),
  );

  const plinthTop = MeshBuilder.CreateBox(
    'qa-plinth-top',
    { width: 1.9, height: 0.28, depth: 1.9 },
    scene,
  );
  plinthTop.position = new Vector3(0, 0.64, 0);
  plinthTop.material = monolithMat;
  plinthTop.receiveShadows = true;
  meshes.push(plinthTop);
  aggregates.push(
    new PhysicsAggregate(
      plinthTop,
      PhysicsShapeType.BOX,
      { mass: 0, restitution: 0.1, friction: 0.85 },
      scene,
    ),
  );

  // Ruined arch / monolith backdrop for 3 value bands & distinct silhouette
  const leftPillar = MeshBuilder.CreateBox(
    'qa-pillar-left',
    { width: 0.72, height: 4.1, depth: 0.72 },
    scene,
  );
  leftPillar.position = new Vector3(-2.4, 2.05, 2.3);
  leftPillar.rotation.y = 0.14;
  leftPillar.material = monolithMat;
  leftPillar.receiveShadows = true;
  meshes.push(leftPillar);

  const rightPillar = MeshBuilder.CreateBox(
    'qa-pillar-right',
    { width: 0.72, height: 3.55, depth: 0.72 },
    scene,
  );
  rightPillar.position = new Vector3(2.35, 1.775, 2.55);
  rightPillar.rotation.y = -0.18;
  rightPillar.material = monolithMat;
  rightPillar.receiveShadows = true;
  meshes.push(rightPillar);

  const archLintel = MeshBuilder.CreateBox(
    'qa-arch-lintel',
    { width: 5.4, height: 0.55, depth: 0.85 },
    scene,
  );
  archLintel.position = new Vector3(0, 3.9, 2.42);
  archLintel.rotation.z = -0.06;
  archLintel.material = plinthMat;
  archLintel.receiveShadows = true;
  meshes.push(archLintel);

  // Background silhouette ruins for 3rd value band
  for (let i = 0; i < 4; i += 1) {
    const h = 4.5 + rng.nextRange(0.5, 3.8);
    const bgBlock = MeshBuilder.CreateBox(
      `qa-bg-ruin-${i}`,
      { width: rng.nextRange(1.8, 3.4), height: h, depth: rng.nextRange(1.5, 2.8) },
      scene,
    );
    const angle = -0.9 + i * 0.62 + rng.nextRange(-0.1, 0.1);
    const dist = 14 + rng.nextRange(0, 4);
    bgBlock.position = new Vector3(Math.sin(angle) * dist, h * 0.5, Math.cos(angle) * dist);
    bgBlock.rotation.y = rng.nextRange(-0.4, 0.4);
    bgBlock.material = plinthMat;
    meshes.push(bgBlock);
  }

  // Ember brazier beside plinth
  const brazierPedestal = MeshBuilder.CreateCylinder(
    'qa-brazier-pedestal',
    { diameterTop: 0.54, diameterBottom: 0.68, height: 0.8, tessellation: 8 },
    scene,
  );
  brazierPedestal.position = new Vector3(-0.62, 0.78, -0.45);
  brazierPedestal.material = ironMat;
  brazierPedestal.receiveShadows = true;
  meshes.push(brazierPedestal);

  const emberCore = MeshBuilder.CreateIcoSphere(
    'qa-ember-core',
    { radius: 0.2, subdivisions: 2 },
    scene,
  );
  emberCore.position = new Vector3(-0.62, 1.24, -0.45);
  emberCore.material = emberMat;
  meshes.push(emberCore);

  // Dynamic Havok test bodies stepped manually at 60 Hz
  const dynamicBox = MeshBuilder.CreateBox('qa-dynamic-box', { size: 0.58 }, scene);
  dynamicBox.position = new Vector3(0.32 + rng.nextRange(-0.08, 0.08), 2.55, 0.2);
  dynamicBox.rotation = new Vector3(0.18, rng.nextRange(-0.4, 0.4), 0.12);
  dynamicBox.material = ironMat;
  dynamicBox.receiveShadows = true;
  meshes.push(dynamicBox);
  aggregates.push(
    new PhysicsAggregate(
      dynamicBox,
      PhysicsShapeType.BOX,
      { mass: 8, restitution: 0.16, friction: 0.7 },
      scene,
    ),
  );

  const dynamicCapsule = MeshBuilder.CreateCapsule(
    'qa-dynamic-capsule',
    { radius: 0.22, height: 0.88, subdivisions: 6, tessellation: 12 },
    scene,
  );
  dynamicCapsule.position = new Vector3(-0.08, 3.25, 0.48);
  dynamicCapsule.material = plinthMat;
  dynamicCapsule.receiveShadows = true;
  meshes.push(dynamicCapsule);
  aggregates.push(
    new PhysicsAggregate(
      dynamicCapsule,
      PhysicsShapeType.CAPSULE,
      { mass: 4, restitution: 0.14, friction: 0.65 },
      scene,
    ),
  );

  // Shadow Generator (1 directional shadowed key)
  let shadowGenerator = new ShadowGenerator(runtime.tier.shadowMapSize, dirLight);
  const configureShadows = (gen: ShadowGenerator): void => {
    gen.usePercentageCloserFiltering = true;
    gen.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
    gen.bias = 0.0008;
    gen.normalBias = 0.02;
    gen.addShadowCaster(plinthBase);
    gen.addShadowCaster(plinthTop);
    gen.addShadowCaster(leftPillar);
    gen.addShadowCaster(rightPillar);
    gen.addShadowCaster(archLintel);
    gen.addShadowCaster(brazierPedestal);
    gen.addShadowCaster(dynamicBox);
    gen.addShadowCaster(dynamicCapsule);
  };
  configureShadows(shadowGenerator);

  // Seeded ember particle system scaled by tier
  const particleTex = createSoftEmberParticleTexture(scene);
  const baseParticleCapacity = 160;
  const baseEmitRate = 32;
  const particles = new ParticleSystem(
    'qa-ember-particles',
    Math.max(16, Math.round(baseParticleCapacity * runtime.tier.particleScale)),
    scene,
  );
  particles.particleTexture = particleTex;
  particles.emitter = new Vector3(-0.62, 1.25, -0.45);
  particles.minEmitBox = new Vector3(-0.14, -0.04, -0.14);
  particles.maxEmitBox = new Vector3(0.14, 0.06, 0.14);
  particles.color1 = new Color4(0.91, 0.63, 0.37, 0.9);
  particles.color2 = new Color4(0.78, 0.46, 0.21, 0.75);
  particles.colorDead = new Color4(0.25, 0.18, 0.15, 0);
  particles.minSize = 0.035;
  particles.maxSize = 0.085;
  particles.minLifeTime = 0.9;
  particles.maxLifeTime = 1.9;
  particles.emitRate = Math.max(4, Math.round(baseEmitRate * runtime.tier.particleScale));
  particles.direction1 = new Vector3(-0.18, 0.65, -0.18);
  particles.direction2 = new Vector3(0.18, 1.25, 0.18);
  particles.minEmitPower = 0.35;
  particles.maxEmitPower = 0.8;
  particles.gravity = new Vector3(0, 0.15, 0);
  particles.start();

  // Optional restrained bloom on High tier only (disabled on Low tier)
  let pipeline: DefaultRenderingPipeline | null = new DefaultRenderingPipeline(
    'qa-render-pipeline',
    true,
    scene,
    [camera],
  );
  const applyPipelineTier = (tier: QualityTierId): void => {
    if (!pipeline) return;
    const cfg = runtime.tier;
    pipeline.fxaaEnabled = true;
    pipeline.chromaticAberrationEnabled = false;
    pipeline.grainEnabled = false;
    pipeline.depthOfFieldEnabled = false;
    pipeline.bloomEnabled = tier === 'high' ? cfg.bloomEnabled : false;
    pipeline.bloomThreshold = 0.82;
    pipeline.bloomWeight = 0.24;
    pipeline.bloomKernel = 48;
  };
  applyPipelineTier(initialTier);

  // Fixed 60 Hz deterministic clock & state
  const clock = createSimulationClock();
  let tickCount = 0;
  let droppedMs = 0;
  let lastFrameIntervalMs = 0;
  let lastFrameTimestamp = performance.now();
  let paused = typeof document !== 'undefined' ? document.hidden : false;
  let disposed = false;

  const buildSnapshot = (): QaSceneSnapshot => ({
    ready: !disposed && tickCount > 0,
    seed,
    tier: runtime.tier.id,
    tickCount,
    droppedMs,
    physicsEnabledInScene: scene.physicsEnabled,
    dynamicBodyY: Number(dynamicBox.position.y.toFixed(4)),
    renderer: runtime.getMetricsSnapshot(lastFrameIntervalMs).rendererInfo,
    metrics: runtime.getMetricsSnapshot(lastFrameIntervalMs),
  });

  const syncWindowGlobal = (): void => {
    if (!attachWindowGlobal || typeof window === 'undefined' || disposed) {
      return;
    }
    const snap = buildSnapshot();
    window.__ASHEN_QA__ = {
      ...snap,
      getInstrumentationSnapshot: buildSnapshot,
      setQualityTier: applyQualityTier,
    };
  };

  const applyQualityTier = (tierId: QualityTierId): void => {
    if (disposed) return;
    runtime.setQualityTier(tierId);
    const cfg = runtime.tier;
    particles.emitRate = Math.max(4, Math.round(baseEmitRate * cfg.particleScale));
    if (shadowGenerator.getShadowMap()?.getSize().width !== cfg.shadowMapSize) {
      shadowGenerator.dispose();
      shadowGenerator = new ShadowGenerator(cfg.shadowMapSize, dirLight);
      configureShadows(shadowGenerator);
    }
    applyPipelineTier(tierId);
    syncWindowGlobal();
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

  // Run one initial deterministic fixed tick + render so frame 1 is immediately valid
  runtime.stepPhysics(FIXED_DT_SEC);
  tickCount += 1;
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
      camera.alpha = baseAlpha + tickCount * 0.0032;
      emberLight.intensity = 5.0 + Math.sin(tickCount * 0.14) * 0.45;
      runtime.stepPhysics(FIXED_DT_SEC);
      runtime.recordSimTickMs(performance.now() - simStart);
    }

    scene.render();
    syncWindowGlobal();
  });

  return {
    runtime,
    seed,
    getInstrumentationSnapshot: buildSnapshot,
    setQualityTier: applyQualityTier,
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
      pipeline?.dispose();
      pipeline = null;
      particles.dispose();
      particleTex.dispose();
      shadowGenerator.dispose();
      for (const agg of aggregates) {
        agg.dispose();
      }
      for (const mesh of meshes) {
        mesh.dispose();
      }
      stoneTex.dispose();
      groundMat.dispose();
      plinthMat.dispose();
      monolithMat.dispose();
      ironMat.dispose();
      emberMat.dispose();
      runtime.dispose();
    },
  };
}
