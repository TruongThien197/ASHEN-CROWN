import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { RawCubeTexture } from '@babylonjs/core/Materials/Textures/rawCubeTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import {
  createHeroMaterialSet,
  createProceduralEnvCubemap,
  type HeroMaterialSet,
} from '../../materials/procedural-pbr';
import { createHeroPoseEvaluator } from '../animations/hero-sample-clips';
import {
  createBabylonHumanoidRig,
  HUMANOID_RIG_DEF,
  type BabylonHumanoidRig,
  type PoseEvaluator,
  type SkinWeightValidationResult,
} from '../rigs/humanoid-rig';
import {
  createAshenLongsword,
  createIronHeaterShield,
  type GeneratedWeaponAsset,
} from '../weapons/hero-weapons';
import {
  createAshenKnightMesh,
  type GeneratedHeroMeshAsset,
  type HeroLodLevel,
} from './ashen-knight-mesh';

export type TurntableViewName = 'front' | 'back' | 'side' | 'threeQuarter';

export interface TurntableCameraPreset {
  readonly view: TurntableViewName;
  readonly alpha: number;
  readonly beta: number;
  readonly radius: number;
  readonly target: { readonly x: number; readonly y: number; readonly z: number };
}

export interface HeroTurntableOptions {
  readonly entityId?: string;
  readonly textureSize?: 128 | 256 | 512 | 1024;
  readonly setupLighting?: boolean;
  readonly createPlinth?: boolean;
  readonly shadowMapSize?: 1024 | 2048;
  readonly initialPoseClip?: string;
  readonly initialPoseTime?: number;
}

export interface HeroTurntableMetrics {
  readonly heroLods: readonly [number, number, number];
  readonly swordLods: readonly [number, number, number];
  readonly shieldLods: readonly [number, number, number];
  readonly activeLod: HeroLodLevel;
  readonly activeTotalTris: number;
  readonly jointCount: number;
  readonly maxJoints: number;
  readonly weightValidations: readonly [
    SkinWeightValidationResult,
    SkinWeightValidationResult,
    SkinWeightValidationResult,
  ];
}

export interface HeroTurntableAssembly {
  readonly entityId: string;
  readonly hero: GeneratedHeroMeshAsset;
  readonly sword: GeneratedWeaponAsset;
  readonly shield: GeneratedWeaponAsset;
  readonly rig: BabylonHumanoidRig;
  readonly materials: HeroMaterialSet;
  readonly poseEvaluator: PoseEvaluator;
  setPose(clipId: string, normalizedTime: number, blendWeight?: number): void;
  setLod(level: HeroLodLevel): void;
  setWireframe(enabled: boolean): void;
  setTurntableYaw(yawRad: number): void;
  getCameraPreset(view: TurntableViewName): TurntableCameraPreset;
  getMetrics(): HeroTurntableMetrics;
  dispose(): void;
}

function createOctagonalPlinth(
  scene: Scene,
  materials: HeroMaterialSet,
): { mesh: Mesh; material: PBRMaterial } {
  const sides = 16;
  const rOuter = 0.92;
  const rTop = 0.84;
  const yBot = -0.06;
  const yTop = 0.0;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const bottomCenter = 0;
  positions.push(0, yBot, 0);
  uvs.push(0.5, 0.5);

  const topCenter = 1;
  positions.push(0, yTop, 0);
  uvs.push(0.5, 0.5);

  const botStart = 2;
  for (let i = 0; i < sides; i += 1) {
    const a = (i / sides) * Math.PI * 2;
    positions.push(Math.cos(a) * rOuter, yBot, Math.sin(a) * rOuter);
    uvs.push(0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5);
  }

  const topStart = botStart + sides;
  for (let i = 0; i < sides; i += 1) {
    const a = (i / sides) * Math.PI * 2;
    positions.push(Math.cos(a) * rTop, yTop, Math.sin(a) * rTop);
    uvs.push(0.5 + Math.cos(a) * 0.45, 0.5 + Math.sin(a) * 0.45);
  }

  for (let i = 0; i < sides; i += 1) {
    const next = (i + 1) % sides;
    const b0 = botStart + i;
    const b1 = botStart + next;
    const t0 = topStart + i;
    const t1 = topStart + next;

    // Top cap (+Y normal)
    indices.push(topCenter, t1, t0);
    // Bottom cap (-Y normal)
    indices.push(bottomCenter, b0, b1);
    // Beveled rim
    indices.push(b0, t0, t1, b0, t1, b1);
  }

  const normals = new Array<number>(positions.length).fill(0);
  VertexData.ComputeNormals(positions, indices, normals);

  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.uvs = uvs;
  vd.indices = indices;

  const mesh = new Mesh('ac-hero-turntable-plinth', scene);
  vd.applyToMesh(mesh, false);

  const material = new PBRMaterial('ac-mat-turntable-plinth', scene);
  material.albedoColor = Color3.FromHexString('#15191C');
  material.metallic = 0.05;
  material.roughness = 0.86;
  material.bumpTexture = materials.steel.bumpTexture;
  if (material.bumpTexture) {
    material.bumpTexture.level = 0.35;
  }
  mesh.material = material;
  mesh.receiveShadows = true;

  return { mesh, material };
}

/**
 * Builds the complete Ashen Knight hero (`AC-HERO-01`) + Longsword (`AC-WPN-SWORD`) +
 * Heater Shield (`AC-WPN-SHIELD`) + 24-bone Rig (`AC-RIG-HUMAN`) + Procedural PBR materials +
 * deterministic `PoseEvaluator` (`AC-AN-HERO`) on an explicit Babylon `Scene`.
 */
export function createHeroTurntable(
  scene: Scene,
  options: HeroTurntableOptions = {},
): HeroTurntableAssembly {
  const entityId = options.entityId ?? 'hero-turntable';
  const materials = createHeroMaterialSet(scene, {
    ...(options.textureSize !== undefined ? { textureSize: options.textureSize } : {}),
  });

  const rig = createBabylonHumanoidRig(scene, 'ac-hero-rig');
  const hero = createAshenKnightMesh(scene, materials, { namePrefix: 'ac-hero-01' });
  for (const lodMesh of hero.lods) {
    lodMesh.skeleton = rig.skeleton;
  }
  const primaryHeroMesh = hero.lods[0];
  rig.attachSocketsToMesh(primaryHeroMesh);

  const sword = createAshenLongsword(scene, materials, { namePrefix: 'ac-wpn-sword' });
  sword.root.parent = rig.weaponSocket;

  const shield = createIronHeaterShield(scene, materials, { namePrefix: 'ac-wpn-shield' });
  shield.root.parent = rig.shieldSocket;

  const poseEvaluator = createHeroPoseEvaluator();
  let activeLod: HeroLodLevel = 0;

  let plinth: { mesh: Mesh; material: PBRMaterial } | null = null;
  if (options.createPlinth !== false) {
    plinth = createOctagonalPlinth(scene, materials);
  }

  let envCube: RawCubeTexture | null = null;
  let keyLight: DirectionalLight | null = null;
  let rimLight: DirectionalLight | null = null;
  let hemiLight: HemisphericLight | null = null;
  let shadowGen: ShadowGenerator | null = null;

  if (options.setupLighting !== false) {
    if (!scene.environmentTexture) {
      envCube = createProceduralEnvCubemap(scene, 32);
      scene.environmentTexture = envCube;
      scene.environmentIntensity = 0.78;
    }

    // Warm 2800K hub-like key light
    keyLight = new DirectionalLight(
      'ac-turntable-key',
      new Vector3(-0.55, -0.78, -0.45).normalize(),
      scene,
    );
    keyLight.position = new Vector3(3.2, 4.8, 2.8);
    keyLight.diffuse = new Color3(1.0, 0.78, 0.56);
    keyLight.specular = new Color3(1.0, 0.82, 0.64);
    keyLight.intensity = 2.6;

    // Cold 6500K sky/ground fill
    hemiLight = new HemisphericLight('ac-turntable-fill', new Vector3(0, 1, 0), scene);
    hemiLight.diffuse = new Color3(0.68, 0.77, 0.89);
    hemiLight.groundColor = new Color3(0.11, 0.12, 0.14);
    hemiLight.intensity = 0.75;

    // Cool rim light separating dark steel silhouette from dark background
    rimLight = new DirectionalLight(
      'ac-turntable-rim',
      new Vector3(0.45, -0.35, 0.82).normalize(),
      scene,
    );
    rimLight.diffuse = new Color3(0.58, 0.72, 0.9);
    rimLight.intensity = 1.35;

    shadowGen = new ShadowGenerator(options.shadowMapSize ?? 1024, keyLight);
    shadowGen.usePercentageCloserFiltering = true;
    shadowGen.bias = 0.0005;
    for (const m of hero.lods) {
      shadowGen.addShadowCaster(m);
    }
    for (const m of sword.lods) {
      shadowGen.addShadowCaster(m);
    }
    for (const m of shield.lods) {
      shadowGen.addShadowCaster(m);
    }
  }

  const setPose = (clipId: string, normalizedTime: number, blendWeight = 1.0): void => {
    poseEvaluator.stepEntityPose({
      entityId,
      clipId,
      normalizedTime,
      blendWeight,
      frozenByHitStop: false,
    });
    rig.applyPose(poseEvaluator.getEvaluatedPose(entityId));
  };

  setPose(options.initialPoseClip ?? 'idle', options.initialPoseTime ?? 0, 1.0);

  return {
    entityId,
    hero,
    sword,
    shield,
    rig,
    materials,
    poseEvaluator,
    setPose,
    setLod(level: HeroLodLevel): void {
      activeLod = level;
      hero.setLod(level);
      sword.setLod(level);
      shield.setLod(level);
      const targetHeroMesh = hero.lods[level];
      if (targetHeroMesh) {
        rig.attachSocketsToMesh(targetHeroMesh);
      }
    },
    setWireframe(enabled: boolean): void {
      hero.setWireframe(enabled);
    },
    setTurntableYaw(yawRad: number): void {
      hero.root.rotation.y = yawRad;
      poseEvaluator.setEntityWorldTransform(entityId, { x: 0, y: 0, z: 0 }, yawRad);
    },
    getCameraPreset(view: TurntableViewName): TurntableCameraPreset {
      // Hero faces +Z; ArcRotateCamera alpha=+PI/2 looks from +Z toward origin (front view)
      switch (view) {
        case 'front':
          return {
            view,
            alpha: Math.PI / 2,
            beta: Math.PI / 2 - 0.08,
            radius: 3.1,
            target: { x: 0, y: 0.95, z: 0 },
          };
        case 'back':
          return {
            view,
            alpha: -Math.PI / 2,
            beta: Math.PI / 2 - 0.08,
            radius: 3.1,
            target: { x: 0, y: 0.95, z: 0 },
          };
        case 'side':
          return {
            view,
            alpha: 0,
            beta: Math.PI / 2 - 0.08,
            radius: 3.1,
            target: { x: 0, y: 0.95, z: 0 },
          };
        case 'threeQuarter':
          return {
            view,
            alpha: Math.PI / 2 - Math.PI / 4,
            beta: Math.PI / 2 - 0.14,
            radius: 3.25,
            target: { x: 0, y: 0.95, z: 0 },
          };
      }
    },
    getMetrics(): HeroTurntableMetrics {
      const heroTris = hero.triangleCounts[activeLod];
      const swordTris = sword.triangleCounts[activeLod];
      const shieldTris = shield.triangleCounts[activeLod];
      return {
        heroLods: hero.triangleCounts,
        swordLods: sword.triangleCounts,
        shieldLods: shield.triangleCounts,
        activeLod,
        activeTotalTris: heroTris + swordTris + shieldTris,
        jointCount: HUMANOID_RIG_DEF.joints.length,
        maxJoints: HUMANOID_RIG_DEF.maxJoints,
        weightValidations: hero.weightValidations,
      };
    },
    dispose(): void {
      if (shadowGen) {
        shadowGen.dispose();
      }
      if (keyLight) {
        keyLight.dispose();
      }
      if (rimLight) {
        rimLight.dispose();
      }
      if (hemiLight) {
        hemiLight.dispose();
      }
      if (envCube) {
        if (scene.environmentTexture === envCube) {
          scene.environmentTexture = null;
        }
        envCube.dispose();
      }
      if (plinth) {
        plinth.mesh.dispose(false, false);
        plinth.material.dispose(true, false);
      }
      sword.dispose();
      shield.dispose();
      hero.dispose();
      rig.dispose();
      materials.dispose();
    },
  };
}
