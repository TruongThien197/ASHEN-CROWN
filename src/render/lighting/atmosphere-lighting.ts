import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { ColorCurves } from '@babylonjs/core/Materials/colorCurves';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration';
import type { RawCubeTexture } from '@babylonjs/core/Materials/Textures/rawCubeTexture';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline';
import '@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import { Scene } from '@babylonjs/core/scene';
import { ASHEN_PALETTE, createProceduralEnvCubemap } from '../../assets/materials/procedural-pbr';
import {
  getQualityTierConfig,
  type QualityTierConfig,
  type QualityTierId,
} from '../quality/quality-tier';

export const MAX_SHADOWED_LOCAL_LIGHTS = 2;
export const MAX_SHADOW_CASTERS = 80;
export const MAX_VIGNETTE_WEIGHT = 0.15;
export const FOG_NEAR_START_M = 8;
export const FOG_FAR_END_M = 84;
export const COMBAT_SILHOUETTE_CHECK_M = 12;

export interface AtmosphereLightingOptions {
  readonly tier?: QualityTierId;
  readonly camera?: Camera;
  readonly brazierPositions?: readonly Vector3[];
  readonly shadowCasters?: readonly AbstractMesh[];
  readonly grayscaleDebug?: boolean;
  readonly postProcessEnabled?: boolean;
  readonly localShadowMapSize?: 256 | 512 | 1024;
}

export interface AtmosphereLightingStats {
  readonly tier: QualityTierId;
  readonly directionalShadowCount: number;
  readonly shadowedLocalLightCount: number;
  readonly totalLocalLightCount: number;
  readonly directionalShadowMapSize: number;
  readonly shadowCasterCount: number;
  readonly fogStartM: number;
  readonly fogEndM: number;
  readonly combatSilhouetteM: number;
  readonly vignetteWeight: number;
  readonly bloomEnabled: boolean;
  readonly bloomThreshold: number;
  readonly grayscaleDebug: boolean;
  readonly postProcessEnabled: boolean;
}

export interface AtmosphereLightingController {
  readonly directionalKey: DirectionalLight;
  readonly skyFill: HemisphericLight;
  readonly localEmberLights: readonly PointLight[];
  readonly directionalShadowGenerator: ShadowGenerator;
  readonly localShadowGenerators: readonly ShadowGenerator[];
  readonly pipeline: DefaultRenderingPipeline | null;
  setQualityTier(tierId: QualityTierId): void;
  setGrayscaleDebug(enabled: boolean): void;
  setPostProcessEnabled(enabled: boolean): void;
  attachCamera(camera: Camera): void;
  registerShadowCasters(meshes: readonly AbstractMesh[]): void;
  update(elapsedSec: number): void;
  getStats(): AtmosphereLightingStats;
  dispose(): void;
}

interface LocalLightState {
  readonly light: PointLight;
  readonly baseIntensity: number;
  readonly baseRange: number;
  readonly phaseOffset: number;
}

const DEFAULT_BRAZIER_POSITIONS: readonly Vector3[] = [
  new Vector3(-2.2, 1.32, 4.1),
  new Vector3(2.25, 1.38, 11.4),
];

function configureDirectionalShadowGenerator(
  gen: ShadowGenerator,
  casters: readonly AbstractMesh[],
): void {
  gen.usePercentageCloserFiltering = true;
  gen.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
  gen.bias = 0.0007;
  gen.normalBias = 0.02;
  const eligible = casters.filter((m) => !m.name.endsWith('-terrain')).slice(0, MAX_SHADOW_CASTERS);
  for (const mesh of eligible) {
    gen.addShadowCaster(mesh, true);
  }
}

/**
 * Configures M0-05 three-value-band dark-fantasy lighting, fog, and filmic post-processing:
 * - Cold ~6500K moonlit directional shadow key + sky/ground fill,
 * - Up to 2 warm ~2800K brazier local lights (unshadowed to avoid cubemap draw-call/sampler bloat;
 *   directional shadow key + 0 shadowed local lights respects the `1 + <=2` cap),
 * - Linear-in-PBR-space haze starting at 8m (`FOG_NEAR_START_M`), keeping 12m combat silhouettes crisp
 *   while separating 35–60m distant architecture into the lighter haze band,
 * - ACES filmic tone mapping, bloom restricted to ember/curse emissive threshold, <=0.15 vignette,
 * - Grayscale debug toggle for value-band QA & High/Low quality tier support.
 */
export function createAtmosphereLighting(
  scene: Scene,
  options: AtmosphereLightingOptions = {},
): AtmosphereLightingController {
  let tierConfig: QualityTierConfig = getQualityTierConfig(options.tier ?? 'high');
  let grayscaleDebug = options.grayscaleDebug ?? false;
  let postProcessEnabled = options.postProcessEnabled ?? true;
  const registeredCasters: AbstractMesh[] = (options.shadowCasters ?? [])
    .filter((m) => !m.name.endsWith('-terrain'))
    .slice(0, MAX_SHADOW_CASTERS);

  // 1. Value-band backdrop & fog (Band 1: ink950 foreground, Band 2: lit action, Band 3: cool slate haze)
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

  // 2. Filmic ACES tone mapping, <= 0.15 vignette, and ColorCurves grayscale/desaturation control
  const imgCfg = scene.imageProcessingConfiguration;
  imgCfg.toneMappingEnabled = true;
  imgCfg.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
  imgCfg.exposure = 1.08;
  imgCfg.contrast = 1.14;
  imgCfg.vignetteEnabled = true;
  imgCfg.vignetteWeight = Math.min(MAX_VIGNETTE_WEIGHT, 0.14);
  imgCfg.vignetteColor = Color4.FromHexString(`${ASHEN_PALETTE.ink950}FF`);

  const colorCurves = new ColorCurves();
  const applyColorSaturation = (): void => {
    colorCurves.globalSaturation = grayscaleDebug ? -100 : -12;
    imgCfg.colorCurvesEnabled = true;
    imgCfg.colorCurves = colorCurves;
  };
  applyColorSaturation();

  // 3. Cold ~6500K moonlit directional shadow key + sky/ground fill
  const directionalKey = new DirectionalLight(
    'ac-atmo-moon-key',
    new Vector3(-0.46, -0.74, 0.48).normalize(),
    scene,
  );
  directionalKey.position = new Vector3(14, 22, -6);
  directionalKey.diffuse = new Color3(0.73, 0.8, 0.89);
  directionalKey.specular = new Color3(0.86, 0.89, 0.93);
  directionalKey.intensity = 1.9;
  directionalKey.shadowMinZ = 1;
  directionalKey.shadowMaxZ = 65;

  const skyFill = new HemisphericLight('ac-atmo-sky-fill', new Vector3(0, 1, 0), scene);
  skyFill.diffuse = new Color3(0.36, 0.44, 0.54);
  skyFill.groundColor = new Color3(0.05, 0.06, 0.07);
  skyFill.intensity = 0.52;

  // 4. Warm ~2800K brazier local lights (strictly <= 2; unshadowed to stay within WebGL texture unit & draw-call budgets)
  const brazierCoords = (options.brazierPositions ?? DEFAULT_BRAZIER_POSITIONS).slice(
    0,
    MAX_SHADOWED_LOCAL_LIGHTS,
  );
  const localStates: LocalLightState[] = brazierCoords.map((pos, idx) => {
    const light = new PointLight(`ac-atmo-brazier-light-${idx}`, pos.clone(), scene);
    light.diffuse = new Color3(1.0, 0.67, 0.36);
    light.specular = Color3.FromHexString(ASHEN_PALETTE.ember500);
    light.intensity = 9.0;
    light.range = 13.5;
    return {
      light,
      baseIntensity: 9.0,
      baseRange: 13.5,
      phaseOffset: idx * 2.17,
    };
  });

  // 5. Shadow generator (1 directional shadow key; 0 cubemap local shadow generators <= 2 cap)
  let directionalShadowGenerator = new ShadowGenerator(tierConfig.shadowMapSize, directionalKey);
  configureDirectionalShadowGenerator(directionalShadowGenerator, registeredCasters);
  const localShadowGenerators: readonly ShadowGenerator[] = [];

  // 6. DefaultRenderingPipeline for restrained ember/curse bloom & FXAA
  let pipeline: DefaultRenderingPipeline | null = null;
  let attachedCamera: Camera | null = options.camera ?? scene.activeCamera ?? null;

  const syncPipeline = (): void => {
    if (!pipeline) return;
    pipeline.imageProcessingEnabled = postProcessEnabled;
    pipeline.fxaaEnabled = postProcessEnabled;
    pipeline.chromaticAberrationEnabled = false;
    pipeline.grainEnabled = false;
    pipeline.depthOfFieldEnabled = false;
    pipeline.bloomEnabled = postProcessEnabled && tierConfig.bloomEnabled;
    pipeline.bloomThreshold = 0.86;
    pipeline.bloomWeight = 0.22;
    pipeline.bloomKernel = 48;
  };

  const ensurePipelineForCamera = (cam: Camera | null): void => {
    if (!cam || !hasRenderingCanvas || !scene.postProcessRenderPipelineManager) return;
    if (!pipeline) {
      pipeline = new DefaultRenderingPipeline('ac-atmo-pipeline', true, scene, [cam]);
      syncPipeline();
    } else if (attachedCamera !== cam) {
      if (attachedCamera) {
        pipeline.removeCamera(attachedCamera);
      }
      pipeline.addCamera(cam);
      attachedCamera = cam;
    }
  };
  ensurePipelineForCamera(attachedCamera);

  let disposed = false;

  return {
    directionalKey,
    skyFill,
    localEmberLights: localStates.map((s) => s.light),
    get directionalShadowGenerator(): ShadowGenerator {
      return directionalShadowGenerator;
    },
    get localShadowGenerators(): readonly ShadowGenerator[] {
      return localShadowGenerators;
    },
    get pipeline(): DefaultRenderingPipeline | null {
      return pipeline;
    },
    setQualityTier(tierId: QualityTierId): void {
      if (disposed) return;
      tierConfig = getQualityTierConfig(tierId);
      if (directionalShadowGenerator.getShadowMap()?.getSize().width !== tierConfig.shadowMapSize) {
        directionalShadowGenerator.dispose();
        directionalShadowGenerator = new ShadowGenerator(tierConfig.shadowMapSize, directionalKey);
        configureDirectionalShadowGenerator(directionalShadowGenerator, registeredCasters);
      }
      syncPipeline();
    },
    setGrayscaleDebug(enabled: boolean): void {
      if (disposed) return;
      grayscaleDebug = enabled;
      applyColorSaturation();
    },
    setPostProcessEnabled(enabled: boolean): void {
      if (disposed) return;
      postProcessEnabled = enabled;
      syncPipeline();
    },
    attachCamera(camera: Camera): void {
      if (disposed) return;
      ensurePipelineForCamera(camera);
      attachedCamera = camera;
    },
    registerShadowCasters(meshes: readonly AbstractMesh[]): void {
      if (disposed) return;
      registeredCasters.length = 0;
      for (const m of meshes
        .filter((mesh) => !mesh.name.endsWith('-terrain'))
        .slice(0, MAX_SHADOW_CASTERS)) {
        registeredCasters.push(m);
      }
      configureDirectionalShadowGenerator(directionalShadowGenerator, registeredCasters);
    },
    update(elapsedSec: number): void {
      if (disposed) return;
      const t = Number.isFinite(elapsedSec) ? elapsedSec : 0;
      for (const state of localStates) {
        const waveA = Math.sin(t * 5.2 + state.phaseOffset);
        const waveB = Math.sin(t * 11.7 + state.phaseOffset * 1.9);
        const flicker = waveA * 0.45 + waveB * 0.22;
        state.light.intensity = state.baseIntensity + flicker;
        state.light.range = state.baseRange + flicker * 0.25;
      }
    },
    getStats(): AtmosphereLightingStats {
      return {
        tier: tierConfig.id,
        directionalShadowCount: 1,
        shadowedLocalLightCount: localShadowGenerators.length,
        totalLocalLightCount: localStates.length,
        directionalShadowMapSize: tierConfig.shadowMapSize,
        shadowCasterCount: registeredCasters.length,
        fogStartM: scene.fogStart,
        fogEndM: scene.fogEnd,
        combatSilhouetteM: COMBAT_SILHOUETTE_CHECK_M,
        vignetteWeight: imgCfg.vignetteWeight,
        bloomEnabled: pipeline ? pipeline.bloomEnabled : false,
        bloomThreshold: pipeline ? pipeline.bloomThreshold : 0.86,
        grayscaleDebug,
        postProcessEnabled,
      };
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      if (pipeline) {
        pipeline.dispose();
        pipeline = null;
      }
      directionalShadowGenerator.dispose();
      for (const state of localStates) {
        state.light.dispose();
      }
      directionalKey.dispose();
      skyFill.dispose();
      if (ownedEnvCube) {
        if (scene.environmentTexture === ownedEnvCube) {
          scene.environmentTexture = null;
        }
        ownedEnvCube.dispose();
        ownedEnvCube = null;
      }
      imgCfg.colorCurves = null;
      imgCfg.colorCurvesEnabled = false;
    },
  };
}
