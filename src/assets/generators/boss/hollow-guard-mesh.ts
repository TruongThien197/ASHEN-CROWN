import { Constants } from '@babylonjs/core/Engines/constants';
import type { Material } from '@babylonjs/core/Materials/material';
import { MultiMaterial } from '@babylonjs/core/Materials/multiMaterial';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { Vec3 } from '../../../core/physics/physics-port';
import { ASHEN_PALETTE, periodicFbm, periodicVoronoi } from '../../materials/procedural-pbr';
import {
  createBabylonHumanoidRig,
  HUMANOID_BONE_INDEX,
  HUMANOID_RIG_DEF,
  validateSkinWeights,
  type BabylonHumanoidRig,
  type HumanoidBoneName,
  type HumanoidRigDefinition,
  type SkinWeightValidationResult,
} from '../rigs/humanoid-rig';

export type BossLodLevel = 0 | 1 | 2;
export type BossPhaseVisual = 1 | 2 | 3;

export const BOSS_HEIGHT_M = 3.2;
export const BOSS_REF_HEIGHT_M = 1.85;
export const BOSS_SCALE = BOSS_HEIGHT_M / BOSS_REF_HEIGHT_M;
export const BOSS_LOD_TRIANGLE_BUDGETS: readonly [number, number, number] = [55000, 25000, 10000];

export const BOSS_RIG_DEF: HumanoidRigDefinition = {
  id: HUMANOID_RIG_DEF.id,
  maxJoints: HUMANOID_RIG_DEF.maxJoints,
  joints: HUMANOID_RIG_DEF.joints.map((j) => ({
    ...j,
    bindLocalPosition: {
      x: j.bindLocalPosition.x * BOSS_SCALE,
      y: j.bindLocalPosition.y * BOSS_SCALE,
      z: j.bindLocalPosition.z * BOSS_SCALE,
    },
  })),
  sockets: {
    weaponRight: {
      ...HUMANOID_RIG_DEF.sockets.weaponRight,
      localPosition: {
        x: HUMANOID_RIG_DEF.sockets.weaponRight.localPosition.x * BOSS_SCALE,
        y: HUMANOID_RIG_DEF.sockets.weaponRight.localPosition.y * BOSS_SCALE,
        z: HUMANOID_RIG_DEF.sockets.weaponRight.localPosition.z * BOSS_SCALE,
      },
      baseOffsetLocal: { x: 0, y: 0.22, z: 0 },
      tipOffsetLocal: { x: 0, y: 2.1, z: 0 },
      defaultRadiusM: 0.18,
    },
    shieldLeft: {
      ...HUMANOID_RIG_DEF.sockets.shieldLeft,
      localPosition: {
        x: HUMANOID_RIG_DEF.sockets.shieldLeft.localPosition.x * BOSS_SCALE,
        y: HUMANOID_RIG_DEF.sockets.shieldLeft.localPosition.y * BOSS_SCALE,
        z: HUMANOID_RIG_DEF.sockets.shieldLeft.localPosition.z * BOSS_SCALE,
      },
      baseOffsetLocal: { x: 0, y: -0.82, z: 0 },
      tipOffsetLocal: { x: 0, y: 0.83, z: 0 },
      defaultRadiusM: 0.52,
    },
  },
};

export interface HollowGuardOptions {
  readonly lodLevel?: BossLodLevel;
  readonly seed?: number;
  readonly textureSize?: 128 | 256 | 512 | 1024;
  readonly initialPhase?: BossPhaseVisual;
  readonly namePrefix?: string;
}

export interface GeneratedBossAsset {
  readonly id: 'AC-BOSS-01';
  readonly enemyId: 'hollow-guard';
  readonly heightM: number;
  readonly root: TransformNode;
  readonly lods: readonly [Mesh, Mesh, Mesh];
  readonly armorPlates: readonly Mesh[];
  readonly fissureMeshes: readonly Mesh[];
  readonly crownAuraMesh: Mesh;
  readonly weaponMesh: Mesh;
  readonly shieldMesh: Mesh;
  readonly weaponLods: readonly [Mesh, Mesh, Mesh];
  readonly shieldLods: readonly [Mesh, Mesh, Mesh];
  readonly weaponBaseLocal: Vec3;
  readonly weaponTipLocal: Vec3;
  readonly rig: BabylonHumanoidRig;
  readonly rigDef: HumanoidRigDefinition;
  readonly triangleCounts: readonly [number, number, number];
  readonly weaponTriangleCounts: readonly [number, number, number];
  readonly shieldTriangleCounts: readonly [number, number, number];
  readonly weightValidations: readonly [
    SkinWeightValidationResult,
    SkinWeightValidationResult,
    SkinWeightValidationResult,
  ];
  getPhaseVisual(): BossPhaseVisual;
  setPhaseVisual(phase: BossPhaseVisual): void;
  setLod(level: BossLodLevel): void;
  setWireframe(enabled: boolean): void;
  dispose(): void;
}

export interface BossBudgetStats {
  readonly assetId: 'AC-BOSS-01';
  readonly heightM: number;
  readonly lodBudgets: readonly [number, number, number];
  readonly triangleCounts: readonly [number, number, number];
  readonly weaponTriangleCounts: readonly [number, number, number];
  readonly shieldTriangleCounts: readonly [number, number, number];
  readonly jointCount: number;
  readonly maxJoints: number;
  readonly withinBudget: boolean;
}

const BOSS_MAT_SLOT = {
  ARMOR: 0,
  CHASSIS: 1,
  CLOTH: 2,
  VISOR: 3,
  TRIM: 4,
  CROWN_EMBER: 5,
} as const;

interface BossMaterialSet {
  readonly multiMaterial: MultiMaterial;
  readonly materials: readonly PBRMaterial[];
  readonly fissureMat: PBRMaterial;
  readonly crownAuraMat: PBRMaterial;
  readonly crownEmberMat: PBRMaterial;
  readonly textures: readonly RawTexture[];
  dispose(): void;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function writeRgba(buf: Uint8Array, px: number, r: number, g: number, b: number, a = 255): void {
  const i = px * 4;
  buf[i] = Math.max(0, Math.min(255, Math.round(r)));
  buf[i + 1] = Math.max(0, Math.min(255, Math.round(g)));
  buf[i + 2] = Math.max(0, Math.min(255, Math.round(b)));
  buf[i + 3] = Math.max(0, Math.min(255, Math.round(a)));
}

function heightToNormalRgba(heights: Float32Array, size: number, strength: number): Uint8Array {
  const out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    const ym = y === 0 ? size - 1 : y - 1;
    const yp = y === size - 1 ? 0 : y + 1;
    for (let x = 0; x < size; x += 1) {
      const xm = x === 0 ? size - 1 : x - 1;
      const xp = x === size - 1 ? 0 : x + 1;
      const dx = ((heights[y * size + xm] ?? 0) - (heights[y * size + xp] ?? 0)) * strength;
      const dy = ((heights[ym * size + x] ?? 0) - (heights[yp * size + x] ?? 0)) * strength;
      const dz = 1;
      const inv = 1 / Math.hypot(dx, dy, dz);
      const idx = (y * size + x) * 4;
      out[idx] = Math.round((dx * inv * 0.5 + 0.5) * 255);
      out[idx + 1] = Math.round((dy * inv * 0.5 + 0.5) * 255);
      out[idx + 2] = Math.round((dz * inv * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }
  return out;
}

function generateBossMaps(
  slot: 'armor' | 'chassis' | 'cloth' | 'visor' | 'trim' | 'crown-ember' | 'curse',
  size: number,
  seed: number,
): { albedo: Uint8Array; normal: Uint8Array; orm: Uint8Array; emissive: Uint8Array | null } {
  const count = size * size;
  const albedo = new Uint8Array(count * 4);
  const orm = new Uint8Array(count * 4);
  const heights = new Float32Array(count);
  const emissive = slot === 'crown-ember' || slot === 'curse' ? new Uint8Array(count * 4) : null;

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const px = y * size + x;
      const fbm = periodicFbm(u, v, 6, 4, seed);
      const vor = periodicVoronoi(u, v, 10, seed + 29);

      if (slot === 'armor') {
        const edgeWear = clamp01(vor.edge * 0.55 + fbm * 0.45);
        writeRgba(
          albedo,
          px,
          lerp(20, 56, edgeWear),
          lerp(24, 60, edgeWear),
          lerp(28, 66, edgeWear),
        );
        writeRgba(
          orm,
          px,
          lerp(0.76, 1, vor.edge) * 255,
          lerp(0.35, 0.58, 1 - fbm * 0.5) * 255,
          0.92 * 255,
        );
        heights[px] = 0.5 + (fbm - 0.5) * 0.34 - (1 - vor.edge) * 0.22;
      } else if (slot === 'chassis') {
        // Scorched inner iron with faint ash striations
        const crack = clamp01(1 - vor.edge * 6);
        const shade = clamp01(fbm * 0.55 - crack * 0.35);
        writeRgba(albedo, px, lerp(14, 34, shade), lerp(18, 38, shade), lerp(22, 44, shade));
        writeRgba(
          orm,
          px,
          lerp(0.7, 0.96, 1 - crack * 0.5) * 255,
          lerp(0.55, 0.8, fbm) * 255,
          0.68 * 255,
        );
        heights[px] = 0.5 + (fbm - 0.5) * 0.28 - crack * 0.42;
      } else if (slot === 'cloth') {
        const weave =
          (Math.sin(u * Math.PI * 2 * 38) * 0.25 + Math.sin(v * Math.PI * 2 * 38) * 0.25 + 0.5) *
            0.3 +
          fbm * 0.7;
        writeRgba(albedo, px, lerp(28, 56, weave), lerp(22, 42, weave), lerp(26, 48, weave));
        writeRgba(orm, px, lerp(0.78, 1, weave) * 255, lerp(0.84, 0.98, 1 - weave * 0.25) * 255, 0);
        heights[px] = 0.5 + (fbm - 0.5) * 0.28;
      } else if (slot === 'visor') {
        writeRgba(albedo, px, 10 + fbm * 3, 12 + fbm * 3, 14 + fbm * 4);
        writeRgba(orm, px, 220, 0.72 * 255, 0.16 * 255);
        heights[px] = 0.5;
      } else if (slot === 'trim') {
        const patina = clamp01(fbm * 0.65 + vor.edge * 0.25);
        writeRgba(albedo, px, lerp(96, 154, patina), lerp(76, 123, patina), lerp(42, 67, patina));
        writeRgba(orm, px, 230, lerp(0.36, 0.56, 1 - patina) * 255, 0.88 * 255);
        heights[px] = 0.5 + (fbm - 0.5) * 0.26;
      } else if (slot === 'crown-ember') {
        const pulse = clamp01(0.55 + fbm * 0.45);
        writeRgba(albedo, px, 212 * pulse, 134 * pulse, 72 * pulse);
        writeRgba(orm, px, 240, 0.32 * 255, 0.15 * 255);
        heights[px] = 0.5 + fbm * 0.3;
        if (emissive) {
          writeRgba(emissive, px, 232 * pulse, 161 * pulse, 95 * pulse);
        }
      } else {
        // Curse fissure (#46636A -> bright arcane teal-ember vein)
        const vein = clamp01(1 - vor.edge * 3.8);
        const pulse = clamp01(0.45 + vein * 0.4 + fbm * 0.25);
        writeRgba(albedo, px, 70 * pulse, 118 * pulse, 128 * pulse);
        writeRgba(orm, px, 235, 0.36 * 255, 0.1 * 255);
        heights[px] = 0.5 + vein * 0.4;
        if (emissive) {
          writeRgba(emissive, px, 78 * pulse, 138 * pulse, 150 * pulse);
        }
      }
    }
  }

  return {
    albedo,
    normal: heightToNormalRgba(heights, size, slot === 'visor' ? 0.4 : 2.3),
    orm,
    emissive,
  };
}

function createBossMaterials(
  scene: Scene,
  size: number,
  seed: number,
  prefix: string,
): BossMaterialSet {
  const textures: RawTexture[] = [];
  const materials: PBRMaterial[] = [];

  const specs: readonly {
    slot: 'armor' | 'chassis' | 'cloth' | 'visor' | 'trim' | 'crown-ember';
    bump: number;
    doubleSided?: boolean;
  }[] = [
    { slot: 'armor', bump: 0.85 },
    { slot: 'chassis', bump: 0.8 },
    { slot: 'cloth', bump: 0.65, doubleSided: true },
    { slot: 'visor', bump: 0.3 },
    { slot: 'trim', bump: 0.7 },
    { slot: 'crown-ember', bump: 0.5 },
  ];

  const makeMat = (
    slotName: 'armor' | 'chassis' | 'cloth' | 'visor' | 'trim' | 'crown-ember' | 'curse',
    bumpLevel: number,
    doubleSided: boolean,
  ): PBRMaterial => {
    const texSize = slotName === 'visor' ? Math.min(size, 64) : size;
    const maps = generateBossMaps(slotName, texSize, seed + materials.length * 53);

    const albedoTex = RawTexture.CreateRGBATexture(
      maps.albedo,
      texSize,
      texSize,
      scene,
      true,
      false,
      Texture.TRILINEAR_SAMPLINGMODE,
      Constants.TEXTURETYPE_UNSIGNED_BYTE,
      undefined,
      true,
    );
    albedoTex.wrapU = Texture.WRAP_ADDRESSMODE;
    albedoTex.wrapV = Texture.WRAP_ADDRESSMODE;
    textures.push(albedoTex);

    const normalTex = RawTexture.CreateRGBATexture(
      maps.normal,
      texSize,
      texSize,
      scene,
      true,
      false,
      Texture.TRILINEAR_SAMPLINGMODE,
      Constants.TEXTURETYPE_UNSIGNED_BYTE,
      undefined,
      false,
    );
    normalTex.wrapU = Texture.WRAP_ADDRESSMODE;
    normalTex.wrapV = Texture.WRAP_ADDRESSMODE;
    textures.push(normalTex);

    const ormTex = RawTexture.CreateRGBATexture(
      maps.orm,
      texSize,
      texSize,
      scene,
      true,
      false,
      Texture.TRILINEAR_SAMPLINGMODE,
      Constants.TEXTURETYPE_UNSIGNED_BYTE,
      undefined,
      false,
    );
    ormTex.wrapU = Texture.WRAP_ADDRESSMODE;
    ormTex.wrapV = Texture.WRAP_ADDRESSMODE;
    textures.push(ormTex);

    const mat = new PBRMaterial(`${prefix}-mat-${slotName}`, scene);
    mat.albedoColor =
      slotName === 'visor' ? Color3.FromHexString(ASHEN_PALETTE.ink950) : Color3.White();
    mat.albedoTexture = albedoTex;
    mat.bumpTexture = normalTex;
    mat.bumpTexture.level = bumpLevel;
    mat.metallic = 1.0;
    mat.roughness = 1.0;
    mat.metallicTexture = ormTex;
    mat.useRoughnessFromMetallicTextureAlpha = false;
    mat.useRoughnessFromMetallicTextureGreen = true;
    mat.useMetallnessFromMetallicTextureBlue = true;
    mat.useAmbientOcclusionFromMetallicTextureRed = true;
    mat.ambientTextureStrength = 0.42;
    mat.environmentIntensity = 0.82;
    mat.backFaceCulling = !doubleSided;

    if (maps.emissive) {
      const emTex = RawTexture.CreateRGBATexture(
        maps.emissive,
        texSize,
        texSize,
        scene,
        true,
        false,
        Texture.TRILINEAR_SAMPLINGMODE,
        Constants.TEXTURETYPE_UNSIGNED_BYTE,
        undefined,
        true,
      );
      emTex.wrapU = Texture.WRAP_ADDRESSMODE;
      emTex.wrapV = Texture.WRAP_ADDRESSMODE;
      textures.push(emTex);
      mat.emissiveColor = Color3.FromHexString(
        slotName === 'curse' ? ASHEN_PALETTE.veil500 : ASHEN_PALETTE.ember300,
      );
      mat.emissiveTexture = emTex;
      mat.emissiveIntensity = slotName === 'curse' ? 1.8 : 1.4;
    }

    return mat;
  };

  for (const s of specs) {
    materials.push(makeMat(s.slot, s.bump, s.doubleSided ?? false));
  }

  const fissureMat = makeMat('curse', 0.4, false);
  const crownAuraMat = new PBRMaterial(`${prefix}-mat-crown-aura`, scene);
  crownAuraMat.albedoColor = Color3.FromHexString(ASHEN_PALETTE.ember300);
  crownAuraMat.emissiveColor = Color3.FromHexString(ASHEN_PALETTE.ember300);
  crownAuraMat.emissiveIntensity = 3.0;
  crownAuraMat.metallic = 0.2;
  crownAuraMat.roughness = 0.35;
  crownAuraMat.backFaceCulling = false;

  const multiMaterial = new MultiMaterial(`${prefix}-multi`, scene);
  multiMaterial.subMaterials = materials;

  return {
    multiMaterial,
    materials,
    fissureMat,
    crownAuraMat,
    crownEmberMat: materials[BOSS_MAT_SLOT.CROWN_EMBER]!,
    textures,
    dispose(): void {
      multiMaterial.dispose(false, false);
      for (const m of materials) m.dispose(true, false);
      fissureMat.dispose(true, false);
      crownAuraMat.dispose(true, false);
      for (const t of textures) t.dispose();
    },
  };
}

// ---------- Skinned Geometry Builder ----------

interface SkinInfluence {
  readonly bones: readonly [number, number, number, number];
  readonly weights: readonly [number, number, number, number];
}

function makeSkin(entries: readonly (readonly [HumanoidBoneName, number])[]): SkinInfluence {
  const b: [number, number, number, number] = [0, 0, 0, 0];
  const w: [number, number, number, number] = [0, 0, 0, 0];
  let sum = 0;
  for (let i = 0; i < Math.min(4, entries.length); i += 1) {
    const entry = entries[i];
    if (!entry) continue;
    b[i] = HUMANOID_BONE_INDEX[entry[0]];
    w[i] = Math.max(0, entry[1]);
    sum += w[i] ?? 0;
  }
  if (sum <= 1e-8) return { bones: [0, 0, 0, 0], weights: [1, 0, 0, 0] };
  const inv = 1 / sum;
  return { bones: b, weights: [w[0] * inv, w[1] * inv, w[2] * inv, w[3] * inv] };
}

function blendTorsoSkin(yUnscaled: number): SkinInfluence {
  if (yUnscaled < 1.02) {
    const t = Math.max(0, Math.min(1, (yUnscaled - 0.9) / 0.12));
    return makeSkin([
      ['pelvis', 1 - t * 0.35],
      ['spine_01', t * 0.35],
    ]);
  }
  if (yUnscaled < 1.18) {
    const t = (yUnscaled - 1.02) / 0.16;
    return makeSkin([
      ['pelvis', 0.55 * (1 - t)],
      ['spine_01', 0.45 + 0.3 * (1 - Math.abs(t - 0.5))],
      ['spine_02', 0.55 * t],
    ]);
  }
  if (yUnscaled < 1.35) {
    const t = (yUnscaled - 1.18) / 0.17;
    return makeSkin([
      ['spine_01', 0.25 * (1 - t)],
      ['spine_02', 0.75 * (1 - t * 0.6)],
      ['spine_03', 0.7 * t],
    ]);
  }
  if (yUnscaled < 1.52) {
    return makeSkin([
      ['spine_02', 0.15],
      ['spine_03', 0.85],
    ]);
  }
  const neckT = Math.max(0, Math.min(1, (yUnscaled - 1.52) / 0.1));
  return makeSkin([
    ['spine_03', 1 - neckT],
    ['neck', neckT],
  ]);
}

function blendCapeSkin(yUnscaled: number): SkinInfluence {
  if (yUnscaled >= 1.28) {
    return makeSkin([
      ['spine_03', 0.35],
      ['cape_01', 0.65],
    ]);
  }
  if (yUnscaled >= 0.96) {
    const t = (1.28 - yUnscaled) / 0.32;
    return makeSkin([
      ['cape_01', 1 - t],
      ['cape_02', t],
    ]);
  }
  const t = Math.max(0, Math.min(1, (0.96 - yUnscaled) / 0.55));
  return makeSkin([
    ['cape_02', 1 - t],
    ['cape_03', t],
  ]);
}

interface RingPt {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly u: number;
  readonly v: number;
  readonly skin: SkinInfluence;
}

class BossGeoBuilder {
  readonly positions: number[] = [];
  readonly uvs: number[] = [];
  readonly matricesIndices: number[] = [];
  readonly matricesWeights: number[] = [];
  readonly groups = new Map<number, number[]>();
  readonly scale: number;
  readonly skinned: boolean;

  constructor(scale: number, skinned: boolean) {
    this.scale = scale;
    this.skinned = skinned;
  }

  private group(matIdx: number): number[] {
    let g = this.groups.get(matIdx);
    if (!g) {
      g = [];
      this.groups.set(matIdx, g);
    }
    return g;
  }

  addVertex(x: number, y: number, z: number, u: number, v: number, skin: SkinInfluence): number {
    const idx = this.positions.length / 3;
    this.positions.push(x * this.scale, y * this.scale, z * this.scale);
    this.uvs.push(u, v);
    if (this.skinned) {
      this.matricesIndices.push(skin.bones[0], skin.bones[1], skin.bones[2], skin.bones[3]);
      this.matricesWeights.push(skin.weights[0], skin.weights[1], skin.weights[2], skin.weights[3]);
    }
    return idx;
  }

  addTriOut(
    matIdx: number,
    a: number,
    b: number,
    c: number,
    hx: number,
    hy: number,
    hz: number,
  ): void {
    const ax = this.positions[a * 3] ?? 0;
    const ay = this.positions[a * 3 + 1] ?? 0;
    const az = this.positions[a * 3 + 2] ?? 0;
    const bx = this.positions[b * 3] ?? 0;
    const by = this.positions[b * 3 + 1] ?? 0;
    const bz = this.positions[b * 3 + 2] ?? 0;
    const cx = this.positions[c * 3] ?? 0;
    const cy = this.positions[c * 3 + 1] ?? 0;
    const cz = this.positions[c * 3 + 2] ?? 0;
    const e1x = bx - ax;
    const e1y = by - ay;
    const e1z = bz - az;
    const e2x = cx - ax;
    const e2y = cy - ay;
    const e2z = cz - az;
    const nx = e2y * e1z - e2z * e1y;
    const ny = e2z * e1x - e2x * e1z;
    const nz = e2x * e1y - e2y * e1x;
    const g = this.group(matIdx);
    if (nx * hx + ny * hy + nz * hz >= 0) {
      g.push(a, b, c);
    } else {
      g.push(a, c, b);
    }
  }

  addQuadOut(
    matIdx: number,
    v00: number,
    v10: number,
    v11: number,
    v01: number,
    hx: number,
    hy: number,
    hz: number,
  ): void {
    this.addTriOut(matIdx, v00, v10, v11, hx, hy, hz);
    this.addTriOut(matIdx, v00, v11, v01, hx, hy, hz);
  }

  addLoftTube(matIdx: number, rings: readonly (readonly RingPt[])[], closedEnds = true): void {
    if (rings.length < 2) return;
    const ringIdxs: number[][] = [];
    const centers: { x: number; y: number; z: number; skin: SkinInfluence }[] = [];

    for (const ring of rings) {
      const idxs: number[] = [];
      let cx = 0;
      let cy = 0;
      let cz = 0;
      for (const p of ring) {
        idxs.push(this.addVertex(p.x, p.y, p.z, p.u, p.v, p.skin));
        cx += p.x * this.scale;
        cy += p.y * this.scale;
        cz += p.z * this.scale;
      }
      const inv = ring.length > 0 ? 1 / ring.length : 1;
      ringIdxs.push(idxs);
      centers.push({
        x: cx * inv,
        y: cy * inv,
        z: cz * inv,
        skin: ring[0]?.skin ?? makeSkin([['root', 1]]),
      });
    }

    for (let r = 0; r < ringIdxs.length - 1; r += 1) {
      const r0 = ringIdxs[r]!;
      const r1 = ringIdxs[r + 1]!;
      const c0 = centers[r]!;
      const c1 = centers[r + 1]!;
      if (r0.length !== r1.length) continue;
      const mx = (c0.x + c1.x) * 0.5;
      const my = (c0.y + c1.y) * 0.5;
      const mz = (c0.z + c1.z) * 0.5;
      const n = r0.length;
      for (let i = 0; i < n; i += 1) {
        const next = (i + 1) % n;
        const a = r0[i]!;
        const b = r0[next]!;
        const c = r1[next]!;
        const d = r1[i]!;
        const qx =
          ((this.positions[a * 3] ?? 0) +
            (this.positions[b * 3] ?? 0) +
            (this.positions[c * 3] ?? 0) +
            (this.positions[d * 3] ?? 0)) *
          0.25;
        const qy =
          ((this.positions[a * 3 + 1] ?? 0) +
            (this.positions[b * 3 + 1] ?? 0) +
            (this.positions[c * 3 + 1] ?? 0) +
            (this.positions[d * 3 + 1] ?? 0)) *
          0.25;
        const qz =
          ((this.positions[a * 3 + 2] ?? 0) +
            (this.positions[b * 3 + 2] ?? 0) +
            (this.positions[c * 3 + 2] ?? 0) +
            (this.positions[d * 3 + 2] ?? 0)) *
          0.25;
        this.addQuadOut(matIdx, a, b, c, d, qx - mx, qy - my, qz - mz);
      }
    }

    if (closedEnds) {
      const first = ringIdxs[0]!;
      const c0 = centers[0]!;
      const c1 = centers[1]!;
      const cap0 = this.addVertex(
        c0.x / this.scale,
        c0.y / this.scale,
        c0.z / this.scale,
        0.5,
        0.5,
        c0.skin,
      );
      for (let i = 0; i < first.length; i += 1) {
        const next = (i + 1) % first.length;
        this.addTriOut(
          matIdx,
          cap0,
          first[i]!,
          first[next]!,
          c0.x - c1.x,
          c0.y - c1.y,
          c0.z - c1.z,
        );
      }
      const lastI = ringIdxs.length - 1;
      const last = ringIdxs[lastI]!;
      const cL = centers[lastI]!;
      const cP = centers[lastI - 1]!;
      const cap1 = this.addVertex(
        cL.x / this.scale,
        cL.y / this.scale,
        cL.z / this.scale,
        0.5,
        0.5,
        cL.skin,
      );
      for (let i = 0; i < last.length; i += 1) {
        const next = (i + 1) % last.length;
        this.addTriOut(matIdx, cap1, last[i]!, last[next]!, cL.x - cP.x, cL.y - cP.y, cL.z - cP.z);
      }
    }
  }

  addCurvedPlate(
    matIdx: number,
    frontGrid: readonly (readonly RingPt[])[],
    backGrid: readonly (readonly RingPt[])[],
    rimMatIdx?: number,
  ): void {
    const rows = frontGrid.length - 1;
    const cols = (frontGrid[0]?.length ?? 1) - 1;
    if (rows < 1 || cols < 1) return;

    const fIdx: number[][] = [];
    const bIdx: number[][] = [];
    for (let r = 0; r <= rows; r += 1) {
      const fRow: number[] = [];
      const bRow: number[] = [];
      for (let c = 0; c <= cols; c += 1) {
        const fp = frontGrid[r]?.[c];
        const bp = backGrid[r]?.[c];
        if (!fp || !bp) continue;
        fRow.push(this.addVertex(fp.x, fp.y, fp.z, fp.u, fp.v, fp.skin));
        bRow.push(this.addVertex(bp.x, bp.y, bp.z, bp.u, bp.v, bp.skin));
      }
      fIdx.push(fRow);
      bIdx.push(bRow);
    }

    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const fp = frontGrid[r]?.[c];
        const bp = backGrid[r]?.[c];
        const hx = (fp?.x ?? 0) - (bp?.x ?? 0);
        const hy = (fp?.y ?? 0) - (bp?.y ?? 0);
        const hz = (fp?.z ?? 0) - (bp?.z ?? 0);
        this.addQuadOut(
          matIdx,
          fIdx[r]![c]!,
          fIdx[r]![c + 1]!,
          fIdx[r + 1]![c + 1]!,
          fIdx[r + 1]![c]!,
          hx,
          hy,
          hz,
        );
        this.addQuadOut(
          matIdx,
          bIdx[r]![c]!,
          bIdx[r]![c + 1]!,
          bIdx[r + 1]![c + 1]!,
          bIdx[r + 1]![c]!,
          -hx,
          -hy,
          -hz,
        );
      }
    }

    const edgeMat = rimMatIdx ?? matIdx;
    for (let c = 0; c < cols; c += 1) {
      const p0 = frontGrid[0]?.[c];
      const p1 = frontGrid[1]?.[c];
      this.addQuadOut(
        edgeMat,
        fIdx[0]![c]!,
        fIdx[0]![c + 1]!,
        bIdx[0]![c + 1]!,
        bIdx[0]![c]!,
        (p0?.x ?? 0) - (p1?.x ?? 0),
        (p0?.y ?? 0) - (p1?.y ?? 0),
        (p0?.z ?? 0) - (p1?.z ?? 0),
      );
      const q0 = frontGrid[rows]?.[c];
      const q1 = frontGrid[rows - 1]?.[c];
      this.addQuadOut(
        edgeMat,
        fIdx[rows]![c]!,
        fIdx[rows]![c + 1]!,
        bIdx[rows]![c + 1]!,
        bIdx[rows]![c]!,
        (q0?.x ?? 0) - (q1?.x ?? 0),
        (q0?.y ?? 0) - (q1?.y ?? 0),
        (q0?.z ?? 0) - (q1?.z ?? 0),
      );
    }
    for (let r = 0; r < rows; r += 1) {
      const l0 = frontGrid[r]?.[0];
      const l1 = frontGrid[r]?.[1];
      this.addQuadOut(
        edgeMat,
        fIdx[r]![0]!,
        fIdx[r + 1]![0]!,
        bIdx[r + 1]![0]!,
        bIdx[r]![0]!,
        (l0?.x ?? 0) - (l1?.x ?? 0),
        (l0?.y ?? 0) - (l1?.y ?? 0),
        (l0?.z ?? 0) - (l1?.z ?? 0),
      );
      const r0 = frontGrid[r]?.[cols];
      const r1 = frontGrid[r]?.[cols - 1];
      this.addQuadOut(
        edgeMat,
        fIdx[r]![cols]!,
        fIdx[r + 1]![cols]!,
        bIdx[r + 1]![cols]!,
        bIdx[r]![cols]!,
        (r0?.x ?? 0) - (r1?.x ?? 0),
        (r0?.y ?? 0) - (r1?.y ?? 0),
        (r0?.z ?? 0) - (r1?.z ?? 0),
      );
    }
  }

  getTotalTriangleCount(): number {
    let t = 0;
    for (const list of this.groups.values()) t += list.length / 3;
    return t;
  }

  buildMesh(
    scene: Scene,
    name: string,
    materialOrMulti: Material,
    boneCount: number,
  ): { mesh: Mesh; tris: number; validation: SkinWeightValidationResult } {
    const merged: number[] = [];
    const specs: { matIdx: number; indexStart: number; indexCount: number }[] = [];
    for (const [matIdx, list] of [...this.groups.entries()].sort((a, b) => a[0] - b[0])) {
      if (list.length === 0) continue;
      specs.push({ matIdx, indexStart: merged.length, indexCount: list.length });
      for (const idx of list) merged.push(idx);
    }

    const vertexCount = this.positions.length / 3;
    const validation: SkinWeightValidationResult = this.skinned
      ? validateSkinWeights(this.matricesIndices, this.matricesWeights, boneCount, vertexCount)
      : { valid: true, vertexCount, maxWeightSumError: 0, issues: [] };
    if (!validation.valid) {
      throw new Error(`Invalid skin weights on "${name}": ${validation.issues.join(' | ')}`);
    }

    const normals = new Array<number>(this.positions.length).fill(0);
    VertexData.ComputeNormals(this.positions, merged, normals);

    const vd = new VertexData();
    vd.positions = this.positions;
    vd.normals = normals;
    vd.uvs = this.uvs;
    vd.indices = merged;
    if (this.skinned) {
      vd.matricesIndices = this.matricesIndices;
      vd.matricesWeights = this.matricesWeights;
    }

    const mesh = new Mesh(name, scene);
    vd.applyToMesh(mesh, false);
    if (this.skinned) mesh.numBoneInfluencers = 4;
    mesh.material = materialOrMulti;
    if (materialOrMulti instanceof MultiMaterial) {
      mesh.subMeshes = [];
      for (const s of specs) {
        new SubMesh(s.matIdx, 0, vertexCount, s.indexStart, s.indexCount, mesh);
      }
    }
    mesh.receiveShadows = true;
    return { mesh, tris: merged.length / 3, validation };
  }
}

function addLimbLoft(
  b: BossGeoBuilder,
  matIdx: number,
  start: { x: number; y: number; z: number },
  end: { x: number; y: number; z: number },
  rStart: number,
  rEnd: number,
  segs: number,
  ringsCount: number,
  startSkin: SkinInfluence,
  endSkin: SkinInfluence,
  midFlare = 0,
): void {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dz = end.z - start.z;
  const len = Math.hypot(dx, dy, dz) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const uz = dz / len;
  const refX = Math.abs(ux) < 0.8 ? 1 : 0;
  const refZ = Math.abs(ux) < 0.8 ? 0 : 1;
  let tx = uy * refZ;
  let ty = uz * refX - ux * refZ;
  let tz = -uy * refX;
  const tLen = Math.hypot(tx, ty, tz) || 1;
  tx /= tLen;
  ty /= tLen;
  tz /= tLen;
  const bx = uy * tz - uz * ty;
  const by = uz * tx - ux * tz;
  const bz = ux * ty - uy * tx;

  const rings: RingPt[][] = [];
  for (let r = 0; r <= ringsCount; r += 1) {
    const t = r / ringsCount;
    const cx = start.x + dx * t;
    const cy = start.y + dy * t;
    const cz = start.z + dz * t;
    const rad = rStart + (rEnd - rStart) * t + Math.sin(Math.PI * t) * midFlare;
    const skin =
      t < 0.25
        ? startSkin
        : t > 0.75
          ? endSkin
          : makeSkin([
              [HUMANOID_RIG_DEF.joints[startSkin.bones[0]]?.name ?? 'root', 1 - t],
              [HUMANOID_RIG_DEF.joints[endSkin.bones[0]]?.name ?? 'root', t],
            ]);
    const ring: RingPt[] = [];
    for (let k = 0; k < segs; k += 1) {
      const ang = (k / segs) * Math.PI * 2;
      const cA = Math.cos(ang);
      const sA = Math.sin(ang);
      ring.push({
        x: cx + (tx * cA + bx * sA) * rad,
        y: cy + (ty * cA + by * sA) * rad,
        z: cz + (tz * cA + bz * sA) * rad,
        u: k / segs,
        v: t,
        skin,
      });
    }
    rings.push(ring);
  }
  b.addLoftTube(matIdx, rings, true);
}

function buildBossBaseBodyGeo(lod: BossLodLevel): BossGeoBuilder {
  const b = new BossGeoBuilder(BOSS_SCALE, true);
  const segs = lod === 0 ? 22 : lod === 1 ? 12 : 8;
  const step = lod === 2 ? 2 : 1;

  // Inner scorched armored chassis (exposed when Phase-2 plates shatter!)
  const torsoRows = [
    { y: 0.9, rx: 0.195, rz: 0.138 },
    { y: 1.05, rx: 0.188, rz: 0.132 },
    { y: 1.24, rx: 0.232, rz: 0.165 },
    { y: 1.42, rx: 0.258, rz: 0.178 },
    { y: 1.54, rx: 0.17, rz: 0.138 },
    { y: 1.63, rx: 0.088, rz: 0.088 },
  ];
  const torsoRings: RingPt[][] = [];
  for (let i = 0; i < torsoRows.length; i += step) {
    const row = torsoRows[i]!;
    const skin = blendTorsoSkin(row.y);
    const ring: RingPt[] = [];
    for (let k = 0; k < segs; k += 1) {
      const ang = (k / segs) * Math.PI * 2;
      ring.push({
        x: Math.cos(ang) * row.rx,
        y: row.y,
        z: Math.sin(ang) * row.rz,
        u: k / segs,
        v: (row.y - 0.9) / 0.73,
        skin,
      });
    }
    torsoRings.push(ring);
  }
  b.addLoftTube(BOSS_MAT_SLOT.CHASSIS, torsoRings, true);

  // Towering Jagged Crowned Helm (y = 1.56 .. 1.85 unscaled -> 3.20m scaled)
  const headSkin = makeSkin([['head', 1]]);
  const helmRows = [
    { y: 1.56, rx: 0.118, rz: 0.136, keel: 0.014 },
    { y: 1.65, rx: 0.122, rz: 0.144, keel: 0.024 },
    { y: 1.74, rx: 0.114, rz: 0.132, keel: 0.022 },
    { y: 1.795, rx: 0.088, rz: 0.102, keel: 0.015 },
  ];
  const helmRings: RingPt[][] = [];
  for (let i = 0; i < helmRows.length; i += step) {
    const row = helmRows[i]!;
    const ring: RingPt[] = [];
    for (let k = 0; k < segs; k += 1) {
      const ang = (k / segs) * Math.PI * 2;
      const sinA = Math.sin(ang);
      const keel = sinA >= 0 ? Math.pow(sinA, 4) * row.keel : 0;
      ring.push({
        x: Math.cos(ang) * row.rx,
        y: row.y,
        z: sinA * row.rz + keel,
        u: k / segs,
        v: (row.y - 1.56) / 0.24,
        skin: headSkin,
      });
    }
    helmRings.push(ring);
  }
  b.addLoftTube(BOSS_MAT_SLOT.ARMOR, helmRings, true);

  // #0A0C0E Inset Visor Slit
  const vCols = lod === 0 ? 6 : 4;
  const vRows = lod === 0 ? 4 : 2;
  const fVisor: RingPt[][] = [];
  const bVisor: RingPt[][] = [];
  for (let r = 0; r <= vRows; r += 1) {
    const v = r / vRows;
    const y = 1.61 + v * 0.092;
    const fRow: RingPt[] = [];
    const bRow: RingPt[] = [];
    for (let c = 0; c <= vCols; c += 1) {
      const u = c / vCols;
      const nx = u * 2 - 1;
      const x = nx * 0.078;
      const z = 0.148 * (1 - nx * nx * 0.2);
      fRow.push({ x, y, z: z + 0.01, u, v, skin: headSkin });
      bRow.push({ x, y, z: z - 0.012, u, v, skin: headSkin });
    }
    fVisor.push(fRow);
    bVisor.push(bRow);
  }
  b.addCurvedPlate(BOSS_MAT_SLOT.VISOR, fVisor, bVisor, BOSS_MAT_SLOT.TRIM);

  // 5-Spire Jagged Royal Crown Crest atop Helm (reaching exact 1.85 unscaled = 3.20m!)
  const crownSpireSpecs = [
    { x0: 0, x1: 0, z0: 0.068, z1: 0.055, y0: 1.775, y1: 1.85, r: 0.016 },
    { x0: -0.052, x1: -0.088, z0: 0.048, z1: 0.032, y0: 1.765, y1: 1.842, r: 0.013 },
    { x0: 0.052, x1: 0.088, z0: 0.048, z1: 0.032, y0: 1.765, y1: 1.842, r: 0.013 },
    { x0: -0.085, x1: -0.118, z0: -0.01, z1: -0.038, y0: 1.755, y1: 1.825, r: 0.011 },
    { x0: 0.085, x1: 0.118, z0: -0.01, z1: -0.038, y0: 1.755, y1: 1.825, r: 0.011 },
  ];
  for (const sp of crownSpireSpecs) {
    const rings = [0, 0.5, 1].map((s) => {
      const x = lerp(sp.x0, sp.x1, s);
      const y = lerp(sp.y0, sp.y1, s);
      const z = lerp(sp.z0, sp.z1, s);
      const rad = sp.r * (1 - s * 0.75);
      return [
        { x: x + rad, y, z, u: 0, v: s, skin: headSkin },
        { x, y, z: z + rad * 1.4, u: 0.25, v: s, skin: headSkin },
        { x: x - rad, y, z, u: 0.5, v: s, skin: headSkin },
        { x, y, z: z - rad * 1.4, u: 0.75, v: s, skin: headSkin },
      ];
    });
    b.addLoftTube(BOSS_MAT_SLOT.TRIM, rings, true);
    // Glowing crown-tip ember prism
    const tipRings = [0, 1].map((s) => {
      const y = sp.y1 - 0.012 + s * 0.014;
      const rad = 0.009 * (1 - s * 0.6);
      return [
        { x: sp.x1 + rad, y, z: sp.z1, u: 0, v: s, skin: headSkin },
        { x: sp.x1, y, z: sp.z1 + rad, u: 0.25, v: s, skin: headSkin },
        { x: sp.x1 - rad, y, z: sp.z1, u: 0.5, v: s, skin: headSkin },
        { x: sp.x1, y, z: sp.z1 - rad, u: 0.75, v: s, skin: headSkin },
      ];
    });
    b.addLoftTube(BOSS_MAT_SLOT.CROWN_EMBER, tipRings, true);
  }

  // Heavy Limbs & Greaves/Sabatons
  const limbSegs = lod === 0 ? 14 : lod === 1 ? 8 : 6;
  const limbRings = lod === 0 ? 4 : lod === 1 ? 3 : 2;
  for (const side of ['l', 'r'] as const) {
    const sign = side === 'l' ? -1 : 1;
    const uArm = side === 'l' ? 'upper_arm_l' : 'upper_arm_r';
    const lArm = side === 'l' ? 'lower_arm_l' : 'lower_arm_r';
    const hand = side === 'l' ? 'hand_l' : 'hand_r';
    const uSkin = makeSkin([[uArm, 1]]);
    const lSkin = makeSkin([[lArm, 1]]);
    const hSkin = makeSkin([[hand, 1]]);

    const sh = { x: sign * 0.24, y: 1.47, z: 0 };
    const el = { x: sign * 0.28, y: 1.2, z: 0 };
    const wr = { x: sign * 0.3, y: 0.95, z: 0.02 };
    const kn = { x: sign * 0.305, y: 0.87, z: 0.03 };

    addLimbLoft(b, BOSS_MAT_SLOT.CHASSIS, sh, el, 0.075, 0.062, limbSegs, limbRings, uSkin, lSkin);
    addLimbLoft(
      b,
      BOSS_MAT_SLOT.ARMOR,
      el,
      wr,
      0.072,
      0.056,
      limbSegs,
      limbRings,
      lSkin,
      hSkin,
      0.01,
    );
    addLimbLoft(
      b,
      BOSS_MAT_SLOT.ARMOR,
      wr,
      kn,
      0.058,
      0.044,
      Math.max(6, limbSegs - 2),
      2,
      hSkin,
      hSkin,
      0.008,
    );

    const uLeg = side === 'l' ? 'upper_leg_l' : 'upper_leg_r';
    const lLeg = side === 'l' ? 'lower_leg_l' : 'lower_leg_r';
    const foot = side === 'l' ? 'foot_l' : 'foot_r';
    const ulSkin = makeSkin([[uLeg, 1]]);
    const llSkin = makeSkin([[lLeg, 1]]);
    const fSkin = makeSkin([[foot, 1]]);

    addLimbLoft(
      b,
      BOSS_MAT_SLOT.CHASSIS,
      { x: sign * 0.115, y: 0.92, z: 0 },
      { x: sign * 0.115, y: 0.49, z: 0 },
      0.112,
      0.086,
      limbSegs,
      limbRings,
      ulSkin,
      llSkin,
    );
    addLimbLoft(
      b,
      BOSS_MAT_SLOT.ARMOR,
      { x: sign * 0.115, y: 0.49, z: 0 },
      { x: sign * 0.115, y: 0.08, z: 0 },
      0.092,
      0.068,
      limbSegs,
      limbRings,
      llSkin,
      fSkin,
      0.012,
    );

    // Heavy armored sabaton (sole at y = 0.0)
    const bootRows = [
      { z: -0.075, yBot: 0.0, yTop: 0.12, hw: 0.064 },
      { z: 0.02, yBot: 0.0, yTop: 0.098, hw: 0.072 },
      { z: 0.13, yBot: 0.0, yTop: 0.068, hw: 0.062 },
      { z: 0.21, yBot: 0.004, yTop: 0.028, hw: 0.018 },
    ];
    const bootRings: RingPt[][] = [];
    for (let r = 0; r < bootRows.length; r += step) {
      const sr = bootRows[r]!;
      const cx = sign * 0.115;
      const v = r / (bootRows.length - 1);
      bootRings.push([
        { x: cx + sr.hw, y: sr.yBot + 0.01, z: sr.z, u: 0, v, skin: fSkin },
        { x: cx + sr.hw * 0.8, y: sr.yTop, z: sr.z, u: 0.25, v, skin: fSkin },
        { x: cx, y: sr.yTop + 0.012, z: sr.z, u: 0.45, v, skin: fSkin },
        { x: cx - sr.hw * 0.8, y: sr.yTop, z: sr.z, u: 0.65, v, skin: fSkin },
        { x: cx - sr.hw, y: sr.yBot + 0.01, z: sr.z, u: 0.8, v, skin: fSkin },
        { x: cx, y: sr.yBot, z: sr.z, u: 1.0, v, skin: fSkin },
      ]);
    }
    b.addLoftTube(BOSS_MAT_SLOT.ARMOR, bootRings, true);
  }

  // Heavy Tattered Sentinel Mantle / Cape (3-bone cape chain)
  const capeRows = lod === 0 ? 10 : lod === 1 ? 6 : 4;
  const capeCols = lod === 0 ? 8 : 4;
  const fCape: RingPt[][] = [];
  const bCape: RingPt[][] = [];
  for (let r = 0; r <= capeRows; r += 1) {
    const v = r / capeRows;
    const y = 1.5 - v * 1.15;
    const zBase = -0.175 - v * 0.095;
    const hw = 0.24 + v * 0.1;
    const skin = blendCapeSkin(y);
    const fRow: RingPt[] = [];
    const bRow: RingPt[] = [];
    for (let c = 0; c <= capeCols; c += 1) {
      const u = c / capeCols;
      const x = (u * 2 - 1) * hw;
      const fold = Math.sin(u * Math.PI * 3) * 0.018 * v;
      fRow.push({ x, y, z: zBase + fold + 0.01, u, v, skin });
      bRow.push({ x, y, z: zBase + fold - 0.01, u, v, skin });
    }
    fCape.push(fRow);
    bCape.push(bRow);
  }
  b.addCurvedPlate(BOSS_MAT_SLOT.CLOTH, fCape, bCape, BOSS_MAT_SLOT.CLOTH);

  return b;
}

function buildPhaseArmorPlatesGeo(lod: BossLodLevel): {
  chestPlate: BossGeoBuilder;
  pauldronL: BossGeoBuilder;
  pauldronR: BossGeoBuilder;
  tassets: BossGeoBuilder;
} {
  const segs = lod === 0 ? 20 : lod === 1 ? 12 : 8;

  // 1. Removable Heavy Chest Carapace
  const chestPlate = new BossGeoBuilder(BOSS_SCALE, true);
  const cRows = [
    { y: 1.06, rx: 0.215, rzF: 0.165, rzB: 0.15, keel: 0.035 },
    { y: 1.25, rx: 0.258, rzF: 0.195, rzB: 0.17, keel: 0.052 },
    { y: 1.43, rx: 0.285, rzF: 0.202, rzB: 0.178, keel: 0.048 },
    { y: 1.53, rx: 0.195, rzF: 0.155, rzB: 0.15, keel: 0.02 },
  ];
  const step = lod === 2 ? 2 : 1;
  const cRings: RingPt[][] = [];
  for (let i = 0; i < cRows.length; i += step) {
    const p = cRows[i]!;
    const skin = blendTorsoSkin(p.y);
    const ring: RingPt[] = [];
    for (let k = 0; k < segs; k += 1) {
      const ang = (k / segs) * Math.PI * 2;
      const sinA = Math.sin(ang);
      const isFront = sinA >= 0;
      const keel = isFront ? Math.pow(sinA, 3) * p.keel : 0;
      ring.push({
        x: Math.cos(ang) * p.rx,
        y: p.y,
        z: sinA * (isFront ? p.rzF : p.rzB) + keel,
        u: k / segs,
        v: (p.y - 1.06) / 0.47,
        skin,
      });
    }
    cRings.push(ring);
  }
  chestPlate.addLoftTube(BOSS_MAT_SLOT.ARMOR, cRings, true);

  // 2 & 3. Colossal Layered Horned Pauldrons (wider sentinel silhouette ~1.70m)
  const buildPauldron = (side: 'l' | 'r'): BossGeoBuilder => {
    const pb = new BossGeoBuilder(BOSS_SCALE, true);
    const sign = side === 'l' ? -1 : 1;
    const pSkin = makeSkin([
      [side === 'l' ? 'clavicle_l' : 'clavicle_r', 0.35],
      [side === 'l' ? 'upper_arm_l' : 'upper_arm_r', 0.65],
    ]);
    const pCols = lod === 0 ? 10 : lod === 1 ? 6 : 4;
    const pRows = lod === 0 ? 5 : 3;
    for (let lame = 0; lame < (lod === 2 ? 2 : 3); lame += 1) {
      const front: RingPt[][] = [];
      const back: RingPt[][] = [];
      const rad = 0.145 + lame * 0.018;
      const yBase = 1.54 - lame * 0.056;
      const xBase = sign * (0.26 + lame * 0.034);
      for (let r = 0; r <= pRows; r += 1) {
        const v = r / pRows;
        const fRow: RingPt[] = [];
        const bRow: RingPt[] = [];
        const theta = -0.42 + v * 1.3;
        for (let c = 0; c <= pCols; c += 1) {
          const u = c / pCols;
          const phi = (u - 0.5) * Math.PI * 1.25;
          const x = xBase + sign * Math.sin(theta) * rad * 0.92;
          const y = yBase + Math.cos(theta) * rad * 0.78 - v * 0.036;
          const z = Math.sin(phi) * rad * 1.15;
          fRow.push({ x: x + sign * 0.016, y: y + 0.01, z, u, v, skin: pSkin });
          bRow.push({ x: x - sign * 0.012, y: y - 0.01, z: z * 0.94, u, v, skin: pSkin });
        }
        front.push(fRow);
        back.push(bRow);
      }
      pb.addCurvedPlate(
        lame === 0 ? BOSS_MAT_SLOT.TRIM : BOSS_MAT_SLOT.ARMOR,
        front,
        back,
        BOSS_MAT_SLOT.TRIM,
      );
    }
    return pb;
  };

  // 4. Removable Waist Tasset Plates
  const tassets = new BossGeoBuilder(BOSS_SCALE, true);
  const tCols = lod === 0 ? 6 : 3;
  const tRows = lod === 0 ? 4 : 2;
  for (const sign of [-1, 1] as const) {
    const tSkin = makeSkin([
      ['pelvis', 0.65],
      [sign < 0 ? 'upper_leg_l' : 'upper_leg_r', 0.35],
    ]);
    const front: RingPt[][] = [];
    const back: RingPt[][] = [];
    for (let r = 0; r <= tRows; r += 1) {
      const v = r / tRows;
      const y = 1.04 - v * 0.34;
      const fRow: RingPt[] = [];
      const bRow: RingPt[] = [];
      for (let c = 0; c <= tCols; c += 1) {
        const u = c / tCols;
        const x = sign * (0.06 + u * 0.19) * (1 + v * 0.16);
        const z = (0.16 + Math.sin(u * Math.PI) * 0.05) * (1 + v * 0.14);
        fRow.push({ x, y, z: z + 0.012, u, v, skin: tSkin });
        bRow.push({ x, y, z: z - 0.012, u, v, skin: tSkin });
      }
      front.push(fRow);
      back.push(bRow);
    }
    tassets.addCurvedPlate(BOSS_MAT_SLOT.ARMOR, front, back, BOSS_MAT_SLOT.TRIM);
  }

  return {
    chestPlate,
    pauldronL: buildPauldron('l'),
    pauldronR: buildPauldron('r'),
    tassets,
  };
}

function buildCurseFissuresGeo(lod: BossLodLevel): {
  fissures: BossGeoBuilder;
  crownAura: BossGeoBuilder;
} {
  const fissures = new BossGeoBuilder(BOSS_SCALE, true);
  const chestSkin = makeSkin([
    ['spine_02', 0.35],
    ['spine_03', 0.65],
  ]);

  // Glowing diagonal veil-curse fissures across exposed chest chassis + shoulders
  const fissureLines: readonly {
    pts: readonly [number, number, number][];
    skin: SkinInfluence;
  }[] = [
    {
      pts: [
        [0, 1.15, 0.148],
        [0.05, 1.28, 0.172],
        [0.01, 1.42, 0.184],
      ],
      skin: chestSkin,
    },
    {
      pts: [
        [-0.08, 1.18, 0.142],
        [-0.04, 1.32, 0.172],
        [-0.1, 1.44, 0.168],
      ],
      skin: chestSkin,
    },
    {
      pts: [
        [0.14, 1.38, 0.12],
        [0.24, 1.47, 0.08],
      ],
      skin: makeSkin([['upper_arm_r', 1]]),
    },
    {
      pts: [
        [-0.14, 1.38, 0.12],
        [-0.24, 1.47, 0.08],
      ],
      skin: makeSkin([['upper_arm_l', 1]]),
    },
  ];

  const sides = lod === 2 ? 4 : 6;
  for (const fl of fissureLines) {
    const rings = fl.pts.map(([cx, cy, cz], idx) => {
      const ring: RingPt[] = [];
      const rad = 0.016;
      for (let k = 0; k < sides; k += 1) {
        const a = (k / sides) * Math.PI * 2;
        ring.push({
          x: cx + Math.cos(a) * rad,
          y: cy + Math.sin(a) * rad,
          z: cz + Math.sin(a) * rad * 0.5,
          u: k / sides,
          v: idx / (fl.pts.length - 1),
          skin: fl.skin,
        });
      }
      return ring;
    });
    fissures.addLoftTube(0, rings, true);
  }

  // Phase 3 Ember/Curse Crown Aura Rings around helm crown spires
  const crownAura = new BossGeoBuilder(BOSS_SCALE, true);
  const headSkin = makeSkin([['head', 1]]);
  const auraSides = lod === 0 ? 12 : 8;
  const auraRings = [
    { y: 1.795, r: 0.128 },
    { y: 1.845, r: 0.102 },
    { y: 1.855, r: 0.068 },
  ].map((ar, idx) => {
    const ring: RingPt[] = [];
    for (let k = 0; k < auraSides; k += 1) {
      const a = (k / auraSides) * Math.PI * 2;
      ring.push({
        x: Math.cos(a) * ar.r,
        y: ar.y,
        z: Math.sin(a) * ar.r,
        u: k / auraSides,
        v: idx / 2,
        skin: headSkin,
      });
    }
    return ring;
  });
  crownAura.addLoftTube(0, auraRings, false);

  return { fissures, crownAura };
}

function buildBossHalberdGreatswordGeo(lod: BossLodLevel): {
  builder: BossGeoBuilder;
  baseLocal: Vec3;
  tipLocal: Vec3;
} {
  const b = new BossGeoBuilder(1, false);
  const skin = makeSkin([['root', 1]]);
  // Colossal Ashen Greatsword/Halberd: 2.45m overall (-0.35 .. +2.10)
  const segs = lod === 0 ? 18 : lod === 1 ? 10 : 5;
  const bladeRings: RingPt[][] = [];
  for (let i = 0; i <= segs; i += 1) {
    const t = i / segs;
    const y = lerp(0.24, 2.02, t);
    // Broad greatsword blade widening into halberd beard flare near upper third
    const beardFlare = t > 0.6 && t < 0.88 ? Math.sin(((t - 0.6) / 0.28) * Math.PI) * 0.065 : 0;
    const hw = 0.072 * (1 - t * 0.35) + beardFlare;
    const hz = 0.018 * (1 - t * 0.45);
    bladeRings.push([
      { x: hw, y, z: 0, u: 0, v: t, skin },
      { x: 0, y, z: hz, u: 0.25, v: t, skin },
      { x: -hw, y, z: 0, u: 0.5, v: t, skin },
      { x: 0, y, z: -hz, u: 0.75, v: t, skin },
    ]);
  }
  b.addLoftTube(BOSS_MAT_SLOT.ARMOR, bladeRings, false);

  const last = bladeRings[bladeRings.length - 1]!;
  const baseIdxs = last.map((p) => b.addVertex(p.x, p.y, p.z, p.u, p.v, skin));
  const tipIdx = b.addVertex(0, 2.1, 0, 0.5, 1, skin);
  for (let i = 0; i < baseIdxs.length; i += 1) {
    const next = (i + 1) % baseIdxs.length;
    const p0 = last[i]!;
    const p1 = last[next]!;
    b.addTriOut(
      BOSS_MAT_SLOT.ARMOR,
      baseIdxs[i]!,
      baseIdxs[next]!,
      tipIdx,
      (p0.x + p1.x) * 0.5,
      0.04,
      (p0.z + p1.z) * 0.5,
    );
  }

  // Sweeping Crown-Tine Crossguard
  const gSegs = lod === 0 ? 10 : 6;
  const gRings: RingPt[][] = [];
  for (let i = 0; i <= gSegs; i += 1) {
    const u = i / gSegs;
    const s = u * 2 - 1;
    const x = s * 0.32;
    const y = 0.2 + Math.pow(Math.abs(s), 1.6) * 0.09;
    const r = 0.028 * (1 - Math.abs(s) * 0.3);
    gRings.push([
      { x, y: y + r, z: 0, u, v: 0, skin },
      { x, y, z: r, u, v: 0.25, skin },
      { x, y: y - r, z: 0, u, v: 0.5, skin },
      { x, y, z: -r, u, v: 0.75, skin },
    ]);
  }
  b.addLoftTube(BOSS_MAT_SLOT.TRIM, gRings, true);

  // Heavy Shaft Grip + Faceted Crown Pommel
  const gripSides = lod === 0 ? 10 : 6;
  const gripRings = [-0.28, 0.2].map((gy, gi) => {
    const ring: RingPt[] = [];
    for (let k = 0; k < gripSides; k += 1) {
      const a = (k / gripSides) * Math.PI * 2;
      ring.push({
        x: Math.cos(a) * 0.024,
        y: gy,
        z: Math.sin(a) * 0.026,
        u: k / gripSides,
        v: gi,
        skin,
      });
    }
    return ring;
  });
  b.addLoftTube(BOSS_MAT_SLOT.CLOTH, gripRings, true);

  const pommelRings = [-0.35, -0.31, -0.27].map((py, pi) => {
    const rad = pi === 1 ? 0.052 : 0.022;
    const ring: RingPt[] = [];
    for (let k = 0; k < gripSides; k += 1) {
      const a = (k / gripSides) * Math.PI * 2;
      ring.push({
        x: Math.cos(a) * rad,
        y: py,
        z: Math.sin(a) * rad,
        u: k / gripSides,
        v: pi / 2,
        skin,
      });
    }
    return ring;
  });
  b.addLoftTube(BOSS_MAT_SLOT.TRIM, pommelRings, true);

  return {
    builder: b,
    baseLocal: { x: 0, y: 0.22, z: 0 },
    tipLocal: { x: 0, y: 2.1, z: 0 },
  };
}

function buildBossHalberdGreatswordLod(
  scene: Scene,
  lod: BossLodLevel,
  name: string,
  materials: BossMaterialSet,
): { mesh: Mesh; tris: number; baseLocal: Vec3; tipLocal: Vec3 } {
  const geo = buildBossHalberdGreatswordGeo(lod);
  const built = geo.builder.buildMesh(scene, name, materials.multiMaterial, 1);
  return {
    mesh: built.mesh,
    tris: built.tris,
    baseLocal: geo.baseLocal,
    tipLocal: geo.tipLocal,
  };
}

function buildBossBulwarkShieldGeo(lod: BossLodLevel): BossGeoBuilder {
  const b = new BossGeoBuilder(1, false);
  const skin = makeSkin([['root', 1]]);
  const cols = lod === 0 ? 12 : lod === 1 ? 8 : 4;
  const rows = lod === 0 ? 14 : lod === 1 ? 8 : 5;

  // Broad riveted Bulwark Tower Shield: 1.65m tall x 1.05m wide
  const height = 1.65;
  const maxHW = 0.525;
  const fGrid: RingPt[][] = [];
  const bGrid: RingPt[][] = [];
  for (let r = 0; r <= rows; r += 1) {
    const v = r / rows;
    const hw =
      maxHW * (v < 0.14 ? 0.72 + (v / 0.14) * 0.28 : v > 0.86 ? 1 - ((v - 0.86) / 0.14) * 0.18 : 1);
    const fRow: RingPt[] = [];
    const bRow: RingPt[] = [];
    for (let c = 0; c <= cols; c += 1) {
      const u = c / cols;
      const nx = u * 2 - 1;
      const x = nx * hw;
      const y = -0.82 + v * height;
      const zCurve = 0.11 * (1 - nx * nx) - 0.03;
      fRow.push({ x, y, z: zCurve + 0.028, u, v, skin });
      bRow.push({ x, y, z: zCurve - 0.028, u, v, skin });
    }
    fGrid.push(fRow);
    bGrid.push(bRow);
  }
  b.addCurvedPlate(BOSS_MAT_SLOT.ARMOR, fGrid, bGrid, BOSS_MAT_SLOT.TRIM);

  // Heavy Central Vertical Keel Rib + Crown Boss
  const bossSides = lod === 0 ? 10 : 6;
  const bossRings = [
    { z: 0.09, r: 0.18 },
    { z: 0.15, r: 0.095 },
  ].map((bp, bi) => {
    const ring: RingPt[] = [];
    for (let k = 0; k < bossSides; k += 1) {
      const a = (k / bossSides) * Math.PI * 2;
      ring.push({
        x: Math.cos(a) * bp.r,
        y: 0.08 + Math.sin(a) * bp.r,
        z: bp.z,
        u: k / bossSides,
        v: bi,
        skin,
      });
    }
    return ring;
  });
  b.addLoftTube(BOSS_MAT_SLOT.TRIM, bossRings, true);

  return b;
}

function buildBossBulwarkShieldLod(
  scene: Scene,
  lod: BossLodLevel,
  name: string,
  materials: BossMaterialSet,
): { mesh: Mesh; tris: number } {
  const b = buildBossBulwarkShieldGeo(lod);
  const built = b.buildMesh(scene, name, materials.multiMaterial, 1);
  return { mesh: built.mesh, tris: built.tris };
}

export function createHollowGuardAsset(
  scene: Scene,
  lodLevelOrOptions: BossLodLevel | HollowGuardOptions = {},
): GeneratedBossAsset {
  const options: HollowGuardOptions =
    typeof lodLevelOrOptions === 'number' ? { lodLevel: lodLevelOrOptions } : lodLevelOrOptions;

  const prefix = options.namePrefix ?? 'ac-boss-01';
  const seed = options.seed ?? 3001;
  const texSize = options.textureSize ?? 256;
  const initialLod = options.lodLevel ?? 0;
  let currentPhase: BossPhaseVisual = options.initialPhase ?? 1;

  const materials = createBossMaterials(scene, texSize, seed, prefix);
  const root = new TransformNode(`${prefix}-root`, scene);
  const rig = createBabylonHumanoidRig(scene, `${prefix}-rig`, BOSS_RIG_DEF);

  const body0 = buildBossBaseBodyGeo(0).buildMesh(
    scene,
    `${prefix}-body-lod0`,
    materials.multiMaterial,
    BOSS_RIG_DEF.joints.length,
  );
  const body1 = buildBossBaseBodyGeo(1).buildMesh(
    scene,
    `${prefix}-body-lod1`,
    materials.multiMaterial,
    BOSS_RIG_DEF.joints.length,
  );
  const body2 = buildBossBaseBodyGeo(2).buildMesh(
    scene,
    `${prefix}-body-lod2`,
    materials.multiMaterial,
    BOSS_RIG_DEF.joints.length,
  );
  const lods: readonly [Mesh, Mesh, Mesh] = [body0.mesh, body1.mesh, body2.mesh];

  for (let i = 0; i < lods.length; i += 1) {
    const m = lods[i]!;
    m.parent = root;
    m.position = Vector3.Zero();
    m.setPivotMatrix(Matrix.Identity());
    m.skeleton = rig.skeleton;
    m.setEnabled(i === initialLod);
  }
  rig.attachSocketsToMesh(lods[initialLod] ?? lods[0]);

  // Removable Phase-2 Armor Plates (skinned to same rig!)
  const plateGeos = buildPhaseArmorPlatesGeo(0);
  const chestPlate = plateGeos.chestPlate.buildMesh(
    scene,
    `${prefix}-plate-chest`,
    materials.multiMaterial,
    BOSS_RIG_DEF.joints.length,
  );
  const pauldronL = plateGeos.pauldronL.buildMesh(
    scene,
    `${prefix}-plate-pauldron-l`,
    materials.multiMaterial,
    BOSS_RIG_DEF.joints.length,
  );
  const pauldronR = plateGeos.pauldronR.buildMesh(
    scene,
    `${prefix}-plate-pauldron-r`,
    materials.multiMaterial,
    BOSS_RIG_DEF.joints.length,
  );
  const tassets = plateGeos.tassets.buildMesh(
    scene,
    `${prefix}-plate-tassets`,
    materials.multiMaterial,
    BOSS_RIG_DEF.joints.length,
  );
  const armorPlates: readonly Mesh[] = [
    chestPlate.mesh,
    pauldronL.mesh,
    pauldronR.mesh,
    tassets.mesh,
  ];
  for (const pm of armorPlates) {
    pm.parent = root;
    pm.position = Vector3.Zero();
    pm.setPivotMatrix(Matrix.Identity());
    pm.skeleton = rig.skeleton;
  }

  // Glowing Veil-Curse Core Fissures & Phase-3 Crown Aura
  const fissureGeos = buildCurseFissuresGeo(0);
  const fissureBuilt = fissureGeos.fissures.buildMesh(
    scene,
    `${prefix}-fissures`,
    materials.fissureMat,
    BOSS_RIG_DEF.joints.length,
  );
  fissureBuilt.mesh.parent = root;
  fissureBuilt.mesh.skeleton = rig.skeleton;
  const fissureMeshes: readonly Mesh[] = [fissureBuilt.mesh];

  const crownAuraBuilt = fissureGeos.crownAura.buildMesh(
    scene,
    `${prefix}-crown-aura`,
    materials.crownAuraMat,
    BOSS_RIG_DEF.joints.length,
  );
  crownAuraBuilt.mesh.parent = root;
  crownAuraBuilt.mesh.skeleton = rig.skeleton;

  // Weapons
  const w0 = buildBossHalberdGreatswordLod(scene, 0, `${prefix}-wpn-lod0`, materials);
  const w1 = buildBossHalberdGreatswordLod(scene, 1, `${prefix}-wpn-lod1`, materials);
  const w2 = buildBossHalberdGreatswordLod(scene, 2, `${prefix}-wpn-lod2`, materials);
  const weaponLods: readonly [Mesh, Mesh, Mesh] = [w0.mesh, w1.mesh, w2.mesh];
  for (let i = 0; i < 3; i += 1) {
    weaponLods[i]!.parent = rig.weaponSocket;
    weaponLods[i]!.position = Vector3.Zero();
    weaponLods[i]!.setEnabled(i === initialLod);
  }

  const s0 = buildBossBulwarkShieldLod(scene, 0, `${prefix}-shd-lod0`, materials);
  const s1 = buildBossBulwarkShieldLod(scene, 1, `${prefix}-shd-lod1`, materials);
  const s2 = buildBossBulwarkShieldLod(scene, 2, `${prefix}-shd-lod2`, materials);
  const shieldLods: readonly [Mesh, Mesh, Mesh] = [s0.mesh, s1.mesh, s2.mesh];
  for (let i = 0; i < 3; i += 1) {
    shieldLods[i]!.parent = rig.shieldSocket;
    shieldLods[i]!.position = Vector3.Zero();
    shieldLods[i]!.setEnabled(i === initialLod);
  }

  const platesTrisL0 = chestPlate.tris + pauldronL.tris + pauldronR.tris + tassets.tris;
  const platesL1 = buildPhaseArmorPlatesGeo(1);
  const platesTrisL1 =
    platesL1.chestPlate.getTotalTriangleCount() +
    platesL1.pauldronL.getTotalTriangleCount() +
    platesL1.pauldronR.getTotalTriangleCount() +
    platesL1.tassets.getTotalTriangleCount();
  const platesL2 = buildPhaseArmorPlatesGeo(2);
  const platesTrisL2 =
    platesL2.chestPlate.getTotalTriangleCount() +
    platesL2.pauldronL.getTotalTriangleCount() +
    platesL2.pauldronR.getTotalTriangleCount() +
    platesL2.tassets.getTotalTriangleCount();

  const fissureExtraL0 = fissureBuilt.tris + crownAuraBuilt.tris;
  const fissureL1 = buildCurseFissuresGeo(1);
  const fissureExtraL1 =
    fissureL1.fissures.getTotalTriangleCount() + fissureL1.crownAura.getTotalTriangleCount();
  const fissureL2 = buildCurseFissuresGeo(2);
  const fissureExtraL2 =
    fissureL2.fissures.getTotalTriangleCount() + fissureL2.crownAura.getTotalTriangleCount();

  const setPhaseVisual = (phase: BossPhaseVisual): void => {
    currentPhase = phase;
    const armorIntact = phase === 1;
    for (const pm of armorPlates) {
      pm.isVisible = armorIntact;
      pm.setEnabled(armorIntact);
    }
    const fissuresVisible = phase >= 2;
    for (const fm of fissureMeshes) {
      fm.isVisible = fissuresVisible;
      fm.setEnabled(fissuresVisible);
    }
    crownAuraBuilt.mesh.isVisible = phase === 3;
    crownAuraBuilt.mesh.setEnabled(phase === 3);

    if (phase === 1) {
      materials.fissureMat.emissiveIntensity = 0.2;
      materials.crownEmberMat.emissiveIntensity = 1.2;
      materials.crownAuraMat.emissiveIntensity = 0;
    } else if (phase === 2) {
      materials.fissureMat.emissiveIntensity = 2.0;
      materials.crownEmberMat.emissiveIntensity = 2.2;
      materials.crownAuraMat.emissiveIntensity = 0;
    } else {
      materials.fissureMat.emissiveIntensity = 3.2;
      materials.crownEmberMat.emissiveIntensity = 3.6;
      materials.crownAuraMat.emissiveIntensity = 3.4;
    }
  };

  setPhaseVisual(currentPhase);

  return {
    id: 'AC-BOSS-01',
    enemyId: 'hollow-guard',
    heightM: BOSS_HEIGHT_M,
    root,
    lods,
    armorPlates,
    fissureMeshes,
    crownAuraMesh: crownAuraBuilt.mesh,
    weaponMesh: w0.mesh,
    shieldMesh: s0.mesh,
    weaponLods,
    shieldLods,
    weaponBaseLocal: w0.baseLocal,
    weaponTipLocal: w0.tipLocal,
    rig,
    rigDef: BOSS_RIG_DEF,
    triangleCounts: [
      body0.tris + platesTrisL0 + fissureExtraL0,
      body1.tris + platesTrisL1 + fissureExtraL1,
      body2.tris + platesTrisL2 + fissureExtraL2,
    ],
    weaponTriangleCounts: [w0.tris, w1.tris, w2.tris],
    shieldTriangleCounts: [s0.tris, s1.tris, s2.tris],
    weightValidations: [body0.validation, body1.validation, body2.validation],
    getPhaseVisual(): BossPhaseVisual {
      return currentPhase;
    },
    setPhaseVisual,
    setLod(level: BossLodLevel): void {
      for (let i = 0; i < 3; i += 1) {
        lods[i]?.setEnabled(i === level);
        weaponLods[i]?.setEnabled(i === level);
        shieldLods[i]?.setEnabled(i === level);
      }
      const target = lods[level];
      if (target) {
        rig.attachSocketsToMesh(target);
      }
    },
    setWireframe(enabled: boolean): void {
      for (const m of materials.materials) m.wireframe = enabled;
      materials.fissureMat.wireframe = enabled;
      materials.crownAuraMat.wireframe = enabled;
    },
    dispose(): void {
      for (const m of weaponLods) if (!m.isDisposed()) m.dispose(false, false);
      for (const m of shieldLods) if (!m.isDisposed()) m.dispose(false, false);
      for (const m of armorPlates) if (!m.isDisposed()) m.dispose(false, false);
      for (const m of fissureMeshes) if (!m.isDisposed()) m.dispose(false, false);
      if (!crownAuraBuilt.mesh.isDisposed()) crownAuraBuilt.mesh.dispose(false, false);
      for (const m of lods) if (!m.isDisposed()) m.dispose(false, false);
      rig.dispose();
      if (!root.isDisposed()) root.dispose();
      materials.dispose();
    },
  };
}

export function getBossBudgetStats(): BossBudgetStats {
  const counts: [number, number, number] = [0, 0, 0];
  const weaponCounts: [number, number, number] = [0, 0, 0];
  const shieldCounts: [number, number, number] = [0, 0, 0];

  for (const lod of [0, 1, 2] as const) {
    const body = buildBossBaseBodyGeo(lod).getTotalTriangleCount();
    const plates = buildPhaseArmorPlatesGeo(lod);
    const fissures = buildCurseFissuresGeo(lod);
    counts[lod] =
      body +
      plates.chestPlate.getTotalTriangleCount() +
      plates.pauldronL.getTotalTriangleCount() +
      plates.pauldronR.getTotalTriangleCount() +
      plates.tassets.getTotalTriangleCount() +
      fissures.fissures.getTotalTriangleCount() +
      fissures.crownAura.getTotalTriangleCount();
    weaponCounts[lod] = buildBossHalberdGreatswordGeo(lod).builder.getTotalTriangleCount();
    shieldCounts[lod] = buildBossBulwarkShieldGeo(lod).getTotalTriangleCount();
  }

  return {
    assetId: 'AC-BOSS-01',
    heightM: BOSS_HEIGHT_M,
    lodBudgets: BOSS_LOD_TRIANGLE_BUDGETS,
    triangleCounts: counts,
    weaponTriangleCounts: weaponCounts,
    shieldTriangleCounts: shieldCounts,
    jointCount: BOSS_RIG_DEF.joints.length,
    maxJoints: BOSS_RIG_DEF.maxJoints,
    withinBudget:
      counts[0] <= BOSS_LOD_TRIANGLE_BUDGETS[0] &&
      counts[1] <= BOSS_LOD_TRIANGLE_BUDGETS[1] &&
      counts[2] <= BOSS_LOD_TRIANGLE_BUDGETS[2] &&
      counts[0] >= counts[1] &&
      counts[1] >= counts[2] &&
      weaponCounts[0] > 0 &&
      weaponCounts[0] >= weaponCounts[1] &&
      weaponCounts[1] >= weaponCounts[2] &&
      shieldCounts[0] > 0 &&
      shieldCounts[0] >= shieldCounts[1] &&
      shieldCounts[1] >= shieldCounts[2],
  };
}
