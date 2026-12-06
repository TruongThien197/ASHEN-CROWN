import { Constants } from '@babylonjs/core/Engines/constants';
import { Material } from '@babylonjs/core/Materials/material';
import { MultiMaterial } from '@babylonjs/core/Materials/multiMaterial';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import type { Scene } from '@babylonjs/core/scene';
import { createSeededRng } from '../../../core/rng/seeded-rng';
import { ASHEN_PALETTE, periodicFbm, periodicVoronoi } from '../../materials/procedural-pbr';

export type EnvLodLevel = 0 | 1 | 2;
export type HouseVariant = 'ruined-cottage' | 'hearth-forge';
export type TreeProfileIndex = 0 | 1 | 2;
export type GroundPropKind = 'rock' | 'grass-tuft' | 'root' | 'rubble-cluster' | 'grave-marker';

export const MODULAR_ENV_BUDGETS = {
  house: [8000, 3600, 1400] as const,
  tree: [5000, 2400, 900] as const,
  ground: [1000, 450, 180] as const,
} as const;

export const ENV_MATERIAL_SLOT = {
  STONE: 0,
  TIMBER: 1,
  SLATE_ROOF: 2,
  BARK: 3,
  FOLIAGE: 4,
  GROUND_PROP: 5,
  EMBER: 6,
  IRON: 7,
} as const;

export interface ModularEnvMaterialSet {
  readonly stone: PBRMaterial;
  readonly timber: PBRMaterial;
  readonly slateRoof: PBRMaterial;
  readonly bark: PBRMaterial;
  readonly foliage: PBRMaterial;
  readonly groundProp: PBRMaterial;
  readonly ember: PBRMaterial;
  readonly iron: PBRMaterial;
  readonly multiMaterial: MultiMaterial;
  readonly materials: readonly Material[];
  readonly textures: readonly RawTexture[];
  dispose(): void;
}

export interface GeneratedModularMesh {
  readonly assetId: 'AC-ENV-HOUSE' | 'AC-ENV-TREE' | 'AC-ENV-GROUND';
  readonly variant: string;
  readonly lods: readonly [Mesh, Mesh, Mesh];
  readonly triangleCounts: readonly [number, number, number];
  readonly materialSet: ModularEnvMaterialSet;
  setLod(level: EnvLodLevel): void;
  dispose(): void;
}

export interface ModularEnvAssetBudgetEntry {
  readonly assetId: 'AC-ENV-HOUSE' | 'AC-ENV-TREE' | 'AC-ENV-GROUND';
  readonly variant: string;
  readonly triangleCounts: readonly [number, number, number];
  readonly budgets: readonly [number, number, number];
  readonly withinBudget: boolean;
}

export interface ModularEnvBudgetStats {
  readonly entries: readonly ModularEnvAssetBudgetEntry[];
  readonly allWithinBudget: boolean;
}

interface SubMeshGroup {
  readonly materialIndex: number;
  readonly indices: number[];
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstepRange(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge0 ? 1 : 0;
  const c = clamp01((x - edge0) / (edge1 - edge0));
  return c * c * (3 - 2 * c);
}

function hexToRgbTuple(hex: string): readonly [number, number, number] {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

function writeRgba(
  buf: Uint8Array,
  pixelIndex: number,
  r: number,
  g: number,
  b: number,
  a = 255,
): void {
  const idx = pixelIndex * 4;
  buf[idx] = Math.max(0, Math.min(255, Math.round(r)));
  buf[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
  buf[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
  buf[idx + 3] = Math.max(0, Math.min(255, Math.round(a)));
}

function heightFieldToNormalRgba(
  heights: Float32Array,
  size: number,
  strength: number,
): Uint8Array {
  const out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    const ym = y === 0 ? size - 1 : y - 1;
    const yp = y === size - 1 ? 0 : y + 1;
    for (let x = 0; x < size; x += 1) {
      const xm = x === 0 ? size - 1 : x - 1;
      const xp = x === size - 1 ? 0 : x + 1;
      const hL = heights[y * size + xm] ?? 0;
      const hR = heights[y * size + xp] ?? 0;
      const hD = heights[ym * size + x] ?? 0;
      const hU = heights[yp * size + x] ?? 0;

      const dx = (hL - hR) * strength;
      const dy = (hD - hU) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);
      const idx = (y * size + x) * 4;
      out[idx] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      out[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      out[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }
  return out;
}

type ModularTexKind = 'stone' | 'timber' | 'slate' | 'bark' | 'foliage' | 'ground-prop';

function generateModularTextureMaps(
  kind: ModularTexKind,
  size: number,
  seed: number,
): {
  readonly albedo: Uint8Array;
  readonly normal: Uint8Array;
  readonly orm: Uint8Array;
} {
  const count = size * size;
  const albedo = new Uint8Array(count * 4);
  const orm = new Uint8Array(count * 4);
  const heights = new Float32Array(count);

  const [inkR, inkG, inkB] = hexToRgbTuple(ASHEN_PALETTE.ink950);
  const [ironR, ironG, ironB] = hexToRgbTuple(ASHEN_PALETTE.iron900);
  const [ashR, ashG, ashB] = hexToRgbTuple(ASHEN_PALETTE.ash700);
  const [boneR, boneG, boneB] = hexToRgbTuple(ASHEN_PALETTE.bone100);
  const [mossR, mossG, mossB] = hexToRgbTuple(ASHEN_PALETTE.moss600);

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const px = y * size + x;

      if (kind === 'stone' || kind === 'ground-prop') {
        const fbm = periodicFbm(u, v, 6, 4, seed + (kind === 'stone' ? 11 : 307));
        const vor = periodicVoronoi(u, v, kind === 'stone' ? 6 : 8, seed + 53);
        const edgeWear =
          smoothstepRange(0.05, 0.14, vor.edge) * (1 - smoothstepRange(0.15, 0.3, vor.edge));
        const mossPatch = clamp01((periodicFbm(u, v, 4, 3, seed + 191) - 0.56) * 2.5);
        const shade = clamp01(0.32 + fbm * 0.45 + vor.cellId * 0.22);

        let r = lerp(ironR + 14, ashR + 22, shade);
        let g = lerp(ironG + 15, ashG + 23, shade);
        let b = lerp(ironB + 17, ashB + 24, shade);
        r = lerp(r, boneR * 0.56, edgeWear * 0.34);
        g = lerp(g, boneG * 0.56, edgeWear * 0.34);
        b = lerp(b, boneB * 0.54, edgeWear * 0.34);
        r = lerp(r, mossR * 0.85, mossPatch * (kind === 'ground-prop' ? 0.65 : 0.4));
        g = lerp(g, mossG * 0.88, mossPatch * (kind === 'ground-prop' ? 0.65 : 0.4));
        b = lerp(b, mossB * 0.78, mossPatch * (kind === 'ground-prop' ? 0.65 : 0.4));

        writeRgba(albedo, px, r, g, b);
        const ao = lerp(0.7, 1.0, clamp01(vor.edge * 2.4 + fbm * 0.35));
        const rough = lerp(0.76, 0.94, clamp01(fbm * 0.7 + (1 - edgeWear) * 0.3));
        writeRgba(orm, px, ao * 255, rough * 255, 4);
        heights[px] = 0.4 + fbm * 0.35 + smoothstepRange(0.02, 0.12, vor.edge) * 0.25;
      } else if (kind === 'timber') {
        const planks = 6;
        const su = (u * planks) % 1;
        const seam = smoothstepRange(0.02, 0.07, Math.min(su, 1 - su));
        const grain = periodicFbm(u * 4.0, v * 0.4, 8, 4, seed + 109);
        const charNoise = periodicFbm(u, v, 5, 3, seed + 137);
        const tone = clamp01(grain * 0.7 + charNoise * 0.3);

        let r = lerp(24, 62, tone) * seam + inkR * (1 - seam);
        let g = lerp(20, 50, tone) * seam + inkG * (1 - seam);
        let b = lerp(17, 41, tone) * seam + inkB * (1 - seam);
        r = lerp(r, ashR * 0.75, clamp01((charNoise - 0.6) * 2.0) * 0.35);
        g = lerp(g, ashG * 0.75, clamp01((charNoise - 0.6) * 2.0) * 0.35);
        b = lerp(b, ashB * 0.75, clamp01((charNoise - 0.6) * 2.0) * 0.35);

        writeRgba(albedo, px, r, g, b);
        const ao = lerp(0.68, 1.0, seam * (0.7 + grain * 0.3));
        const rough = lerp(0.8, 0.95, clamp01(1 - grain * 0.3));
        writeRgba(orm, px, ao * 255, rough * 255, 0);
        heights[px] = 0.2 + seam * (0.45 + grain * 0.3);
      } else if (kind === 'slate') {
        const rows = 8;
        const cols = 6;
        const rIdx = Math.floor(v * rows);
        const su = (u * cols + (rIdx % 2) * 0.5) % 1;
        const sv = (v * rows) % 1;
        const fbm = periodicFbm(u, v, 7, 3, seed + 211);
        const edge = Math.min(Math.min(su, 1 - su), Math.min(sv, 1 - sv));
        const tile = smoothstepRange(0.03, 0.1, edge);
        const tone = clamp01(0.28 + fbm * 0.5 + (rIdx % 3) * 0.08);
        const r = lerp(inkR + 10, ashR + 12, tone) * (0.65 + 0.35 * tile);
        const g = lerp(inkG + 12, ashG + 14, tone) * (0.65 + 0.35 * tile);
        const b = lerp(inkB + 16, ashB + 18, tone) * (0.65 + 0.35 * tile);

        writeRgba(albedo, px, r, g, b);
        writeRgba(orm, px, lerp(0.7, 1.0, tile) * 255, lerp(0.72, 0.88, fbm) * 255, 10);
        heights[px] = 0.25 + tile * 0.55 + (fbm - 0.5) * 0.15;
      } else if (kind === 'bark') {
        const ridge = periodicFbm(u * 3.5, v * 0.45, 7, 4, seed + 409);
        const fissure = Math.abs(Math.sin((u * 12 + ridge * 1.4) * Math.PI));
        const tone = clamp01(ridge * 0.6 + fissure * 0.4);
        const r = lerp(inkR + 8, ashR + 4, tone);
        const g = lerp(inkG + 8, ashG + 4, tone);
        const b = lerp(inkB + 10, ashB + 6, tone);

        writeRgba(albedo, px, r, g, b);
        writeRgba(
          orm,
          px,
          lerp(0.65, 1.0, fissure) * 255,
          lerp(0.84, 0.97, 1 - tone * 0.3) * 255,
          0,
        );
        heights[px] = 0.25 + fissure * 0.45 + ridge * 0.25;
      } else {
        // Ash foliage card cluster with alpha mask
        const dx = u - 0.5;
        const dy = v - 0.5;
        const radial = Math.hypot(dx, dy);
        const leafVor = periodicVoronoi(u, v, 9, seed + 521);
        const fbm = periodicFbm(u, v, 6, 3, seed + 547);
        const canopyMask = clamp01(1 - smoothstepRange(0.22, 0.49, radial + (fbm - 0.5) * 0.22));
        const leafCut = smoothstepRange(0.12, 0.34, 1 - leafVor.f1);
        const alpha = canopyMask * (0.35 + 0.65 * leafCut);

        const tone = clamp01(fbm * 0.65 + (1 - leafVor.f1) * 0.35);
        const r = lerp(ironR + 10, mossR * 1.08, tone);
        const g = lerp(ironG + 12, mossG * 1.12, tone);
        const b = lerp(ironB + 10, mossB * 0.96, tone);

        writeRgba(albedo, px, r, g, b, alpha * 255);
        writeRgba(orm, px, lerp(0.7, 1.0, leafCut) * 255, 0.86 * 255, 0);
        heights[px] = 0.3 + leafCut * 0.5;
      }
    }
  }

  const normal = heightFieldToNormalRgba(heights, size, kind === 'foliage' ? 1.5 : 2.6);
  return { albedo, normal, orm };
}

export function createModularEnvMaterialSet(
  scene: Scene,
  options: {
    readonly seed?: number;
    readonly textureSize?: 128 | 256 | 512;
    readonly namePrefix?: string;
  } = {},
): ModularEnvMaterialSet {
  const seed = options.seed ?? 7003;
  const size = options.textureSize ?? 256;
  const prefix = options.namePrefix ?? 'ac-mat-env';
  const textures: RawTexture[] = [];

  const createMat = (
    name: string,
    kind: ModularTexKind,
    bumpLevel: number,
    withAlpha = false,
  ): PBRMaterial => {
    const maps = generateModularTextureMaps(kind, size, seed);
    const albedoTex = RawTexture.CreateRGBATexture(
      maps.albedo,
      size,
      size,
      scene,
      true,
      false,
      Texture.TRILINEAR_SAMPLINGMODE,
      Constants.TEXTURETYPE_UNSIGNED_BYTE,
      undefined,
      true,
    );
    albedoTex.name = `${name}-albedo`;
    albedoTex.wrapU = withAlpha ? Texture.CLAMP_ADDRESSMODE : Texture.WRAP_ADDRESSMODE;
    albedoTex.wrapV = withAlpha ? Texture.CLAMP_ADDRESSMODE : Texture.WRAP_ADDRESSMODE;
    if (withAlpha) {
      albedoTex.hasAlpha = true;
    }

    const normalTex = RawTexture.CreateRGBATexture(
      maps.normal,
      size,
      size,
      scene,
      true,
      false,
      Texture.TRILINEAR_SAMPLINGMODE,
      Constants.TEXTURETYPE_UNSIGNED_BYTE,
      undefined,
      false,
    );
    normalTex.name = `${name}-normal`;
    normalTex.wrapU = Texture.WRAP_ADDRESSMODE;
    normalTex.wrapV = Texture.WRAP_ADDRESSMODE;

    const ormTex = RawTexture.CreateRGBATexture(
      maps.orm,
      size,
      size,
      scene,
      true,
      false,
      Texture.TRILINEAR_SAMPLINGMODE,
      Constants.TEXTURETYPE_UNSIGNED_BYTE,
      undefined,
      false,
    );
    ormTex.name = `${name}-orm`;
    ormTex.wrapU = Texture.WRAP_ADDRESSMODE;
    ormTex.wrapV = Texture.WRAP_ADDRESSMODE;

    textures.push(albedoTex, normalTex, ormTex);

    const mat = new PBRMaterial(name, scene);
    mat.albedoColor = Color3.White();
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
    mat.ambientTextureStrength = 0.45;
    mat.environmentIntensity = 0.72;

    if (withAlpha) {
      mat.useAlphaFromAlbedoTexture = true;
      mat.transparencyMode = Material.MATERIAL_ALPHATEST;
      mat.alphaCutOff = 0.36;
      mat.backFaceCulling = false;
    }

    return mat;
  };

  const stone = createMat(`${prefix}-stone`, 'stone', 0.86);
  const timber = createMat(`${prefix}-timber`, 'timber', 0.88);
  const slateRoof = createMat(`${prefix}-slate`, 'slate', 0.82);
  const bark = createMat(`${prefix}-bark`, 'bark', 0.9);
  const foliage = createMat(`${prefix}-foliage`, 'foliage', 0.55, true);
  const groundProp = createMat(`${prefix}-ground-prop`, 'ground-prop', 0.85);

  const ember = new PBRMaterial(`${prefix}-ember`, scene);
  ember.albedoColor = Color3.FromHexString(ASHEN_PALETTE.ember500);
  ember.emissiveColor = Color3.FromHexString(ASHEN_PALETTE.ember300).scale(2.2);
  ember.metallic = 0.05;
  ember.roughness = 0.48;

  const iron = new PBRMaterial(`${prefix}-iron`, scene);
  iron.albedoColor = Color3.FromHexString(ASHEN_PALETTE.iron900);
  iron.metallic = 0.86;
  iron.roughness = 0.44;

  const multiMaterial = new MultiMaterial(`${prefix}-multi`, scene);
  multiMaterial.subMaterials = [stone, timber, slateRoof, bark, foliage, groundProp, ember, iron];

  const materials: readonly Material[] = [
    stone,
    timber,
    slateRoof,
    bark,
    foliage,
    groundProp,
    ember,
    iron,
    multiMaterial,
  ];

  return {
    stone,
    timber,
    slateRoof,
    bark,
    foliage,
    groundProp,
    ember,
    iron,
    multiMaterial,
    materials,
    textures,
    dispose(): void {
      multiMaterial.dispose(false, false);
      stone.dispose(true, false);
      timber.dispose(true, false);
      slateRoof.dispose(true, false);
      bark.dispose(true, false);
      foliage.dispose(true, false);
      groundProp.dispose(true, false);
      ember.dispose(true, false);
      iron.dispose(true, false);
      for (const tex of textures) {
        tex.dispose();
      }
    },
  };
}

export class EnvMeshBuilder {
  readonly positions: number[] = [];
  readonly uvs: number[] = [];
  readonly colors: number[] = [];
  private readonly groups = new Map<number, SubMeshGroup>();

  private getGroup(materialIndex: number): SubMeshGroup {
    let g = this.groups.get(materialIndex);
    if (!g) {
      g = { materialIndex, indices: [] };
      this.groups.set(materialIndex, g);
    }
    return g;
  }

  addVertex(x: number, y: number, z: number, u: number, v: number, r = 1, g = 1, b = 1): number {
    const idx = this.positions.length / 3;
    this.positions.push(x, y, z);
    this.uvs.push(u, v);
    this.colors.push(r, g, b, 1);
    return idx;
  }

  addTriangleOutward(
    materialIndex: number,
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

    // Babylon left-handed ComputeNormals convention
    const nx = e2y * e1z - e2z * e1y;
    const ny = e2z * e1x - e2x * e1z;
    const nz = e2x * e1y - e2y * e1x;
    const dot = nx * hx + ny * hy + nz * hz;
    const grp = this.getGroup(materialIndex);
    if (dot >= 0) {
      grp.indices.push(a, b, c);
    } else {
      grp.indices.push(a, c, b);
    }
  }

  addQuadOutward(
    materialIndex: number,
    v00: number,
    v10: number,
    v11: number,
    v01: number,
    hx: number,
    hy: number,
    hz: number,
  ): void {
    this.addTriangleOutward(materialIndex, v00, v10, v11, hx, hy, hz);
    this.addTriangleOutward(materialIndex, v00, v11, v01, hx, hy, hz);
  }

  addBox(
    materialIndex: number,
    matrix: Matrix,
    width: number,
    height: number,
    depth: number,
    options: {
      readonly topScale?: number;
      readonly baseDark?: number;
      readonly uvScale?: number;
    } = {},
  ): void {
    const hw = width * 0.5;
    const hh = height * 0.5;
    const hd = depth * 0.5;
    const topScale = options.topScale ?? 1;
    const baseDark = options.baseDark ?? 0.78;
    const uvS = options.uvScale ?? 0.45;

    const localPts: readonly [number, number, number, number][] = [
      [-hw, -hh, -hd, baseDark],
      [hw, -hh, -hd, baseDark],
      [hw, -hh, hd, baseDark],
      [-hw, -hh, hd, baseDark],
      [-hw * topScale, hh, -hd * topScale, 1.0],
      [hw * topScale, hh, -hd * topScale, 1.0],
      [hw * topScale, hh, hd * topScale, 1.0],
      [-hw * topScale, hh, hd * topScale, 1.0],
    ];
    const worldPts = localPts.map(([lx, ly, lz]) =>
      Vector3.TransformCoordinates(new Vector3(lx, ly, lz), matrix),
    );
    const faces: readonly {
      readonly idx: readonly [number, number, number, number];
      readonly n: readonly [number, number, number];
      readonly uv: readonly [number, number];
    }[] = [
      { idx: [0, 1, 5, 4], n: [0, 0, -1], uv: [width, height] },
      { idx: [2, 3, 7, 6], n: [0, 0, 1], uv: [width, height] },
      { idx: [3, 0, 4, 7], n: [-1, 0, 0], uv: [depth, height] },
      { idx: [1, 2, 6, 5], n: [1, 0, 0], uv: [depth, height] },
      { idx: [4, 5, 6, 7], n: [0, 1, 0], uv: [width, depth] },
      { idx: [3, 2, 1, 0], n: [0, -1, 0], uv: [width, depth] },
    ];

    for (const f of faces) {
      const n = Vector3.TransformNormal(new Vector3(f.n[0], f.n[1], f.n[2]), matrix);
      const uLen = f.uv[0] * uvS;
      const vLen = f.uv[1] * uvS;
      const p0 = worldPts[f.idx[0]]!;
      const p1 = worldPts[f.idx[1]]!;
      const p2 = worldPts[f.idx[2]]!;
      const p3 = worldPts[f.idx[3]]!;
      const c0 = localPts[f.idx[0]]![3];
      const c1 = localPts[f.idx[1]]![3];
      const c2 = localPts[f.idx[2]]![3];
      const c3 = localPts[f.idx[3]]![3];

      const v0 = this.addVertex(p0.x, p0.y, p0.z, 0, 0, c0, c0, c0);
      const v1 = this.addVertex(p1.x, p1.y, p1.z, uLen, 0, c1, c1, c1);
      const v2 = this.addVertex(p2.x, p2.y, p2.z, uLen, vLen, c2, c2, c2);
      const v3 = this.addVertex(p3.x, p3.y, p3.z, 0, vLen, c3, c3, c3);
      this.addQuadOutward(materialIndex, v0, v1, v2, v3, n.x, n.y, n.z);
    }
  }

  addLoftTube(
    materialIndex: number,
    rings: readonly (readonly {
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly u: number;
      readonly v: number;
      readonly shade?: number;
    }[])[],
    closedCaps = true,
  ): void {
    if (rings.length < 2) return;
    const ringIndices: number[][] = [];
    const ringCenters: Vector3[] = [];

    for (const ring of rings) {
      const idxs: number[] = [];
      let cx = 0;
      let cy = 0;
      let cz = 0;
      for (const p of ring) {
        const s = p.shade ?? 1;
        idxs.push(this.addVertex(p.x, p.y, p.z, p.u, p.v, s, s, s));
        cx += p.x;
        cy += p.y;
        cz += p.z;
      }
      const inv = 1 / Math.max(1, ring.length);
      ringIndices.push(idxs);
      ringCenters.push(new Vector3(cx * inv, cy * inv, cz * inv));
    }

    for (let r = 0; r < ringIndices.length - 1; r += 1) {
      const r0 = ringIndices[r];
      const r1 = ringIndices[r + 1];
      const c0 = ringCenters[r];
      const c1 = ringCenters[r + 1];
      if (!r0 || !r1 || !c0 || !c1 || r0.length !== r1.length) continue;

      const midX = (c0.x + c1.x) * 0.5;
      const midY = (c0.y + c1.y) * 0.5;
      const midZ = (c0.z + c1.z) * 0.5;
      const count = r0.length;

      for (let i = 0; i < count; i += 1) {
        const next = (i + 1) % count;
        const a = r0[i] ?? 0;
        const b = r0[next] ?? 0;
        const c = r1[next] ?? 0;
        const d = r1[i] ?? 0;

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
        this.addQuadOutward(materialIndex, a, b, c, d, qx - midX, qy - midY, qz - midZ);
      }
    }

    if (closedCaps) {
      const first = ringIndices[0];
      const c0 = ringCenters[0];
      const c1 = ringCenters[1];
      if (first && c0 && c1) {
        const cap0 = this.addVertex(c0.x, c0.y, c0.z, 0.5, 0.5, 0.85, 0.85, 0.85);
        for (let i = 0; i < first.length; i += 1) {
          const next = (i + 1) % first.length;
          this.addTriangleOutward(
            materialIndex,
            cap0,
            first[i] ?? 0,
            first[next] ?? 0,
            c0.x - c1.x,
            c0.y - c1.y,
            c0.z - c1.z,
          );
        }
      }
      const lastIdx = ringIndices.length - 1;
      const last = ringIndices[lastIdx];
      const cLast = ringCenters[lastIdx];
      const cPrev = ringCenters[lastIdx - 1];
      if (last && cLast && cPrev) {
        const cap1 = this.addVertex(cLast.x, cLast.y, cLast.z, 0.5, 0.5, 1, 1, 1);
        for (let i = 0; i < last.length; i += 1) {
          const next = (i + 1) % last.length;
          this.addTriangleOutward(
            materialIndex,
            cap1,
            last[i] ?? 0,
            last[next] ?? 0,
            cLast.x - cPrev.x,
            cLast.y - cPrev.y,
            cLast.z - cPrev.z,
          );
        }
      }
    }
  }

  addCrossedCardCluster(
    materialIndex: number,
    center: Vector3,
    width: number,
    height: number,
    seed: number,
    cardCount: number,
  ): void {
    const rng = createSeededRng(seed);
    for (let i = 0; i < cardCount; i += 1) {
      const yaw = (i / cardCount) * Math.PI + rng.nextRange(-0.22, 0.22);
      const pitch = rng.nextRange(-0.32, 0.32);
      const rot = Matrix.RotationYawPitchRoll(yaw, pitch, rng.nextRange(-0.2, 0.2));
      const mat = rot.multiply(
        Matrix.Translation(
          center.x + rng.nextRange(-0.18, 0.18),
          center.y + rng.nextRange(-0.12, 0.16),
          center.z + rng.nextRange(-0.18, 0.18),
        ),
      );
      const hw = width * 0.5 * rng.nextRange(0.82, 1.15);
      const hh = height * 0.5 * rng.nextRange(0.82, 1.12);
      const p0 = Vector3.TransformCoordinates(new Vector3(-hw, -hh, 0), mat);
      const p1 = Vector3.TransformCoordinates(new Vector3(hw, -hh, 0), mat);
      const p2 = Vector3.TransformCoordinates(new Vector3(hw, hh, 0), mat);
      const p3 = Vector3.TransformCoordinates(new Vector3(-hw, hh, 0), mat);
      const n = Vector3.TransformNormal(new Vector3(0, 0, 1), mat);

      const v0 = this.addVertex(p0.x, p0.y, p0.z, 0, 0, 0.9, 0.9, 0.9);
      const v1 = this.addVertex(p1.x, p1.y, p1.z, 1, 0, 0.9, 0.9, 0.9);
      const v2 = this.addVertex(p2.x, p2.y, p2.z, 1, 1, 1, 1, 1);
      const v3 = this.addVertex(p3.x, p3.y, p3.z, 0, 1, 1, 1, 1);
      this.addQuadOutward(materialIndex, v0, v1, v2, v3, n.x, n.y, n.z);
    }
  }

  getTriangleCount(): number {
    let tris = 0;
    for (const grp of this.groups.values()) {
      tris += Math.floor(grp.indices.length / 3);
    }
    return tris;
  }

  buildMesh(
    scene: Scene,
    name: string,
    materialSet: ModularEnvMaterialSet,
    receiveShadows = true,
  ): { mesh: Mesh; tris: number } {
    const orderedSlots = [
      ENV_MATERIAL_SLOT.STONE,
      ENV_MATERIAL_SLOT.TIMBER,
      ENV_MATERIAL_SLOT.SLATE_ROOF,
      ENV_MATERIAL_SLOT.BARK,
      ENV_MATERIAL_SLOT.FOLIAGE,
      ENV_MATERIAL_SLOT.GROUND_PROP,
      ENV_MATERIAL_SLOT.EMBER,
      ENV_MATERIAL_SLOT.IRON,
    ];
    const combinedIndices: number[] = [];
    const specs: { materialIndex: number; indexStart: number; indexCount: number }[] = [];

    for (const slot of orderedSlots) {
      const grp = this.groups.get(slot);
      if (!grp || grp.indices.length === 0) continue;
      specs.push({
        materialIndex: slot,
        indexStart: combinedIndices.length,
        indexCount: grp.indices.length,
      });
      for (const idx of grp.indices) {
        combinedIndices.push(idx);
      }
    }

    const vertexCount = this.positions.length / 3;
    const normals = new Array<number>(this.positions.length).fill(0);
    VertexData.ComputeNormals(this.positions, combinedIndices, normals);

    const vd = new VertexData();
    vd.positions = this.positions;
    vd.normals = normals;
    vd.uvs = this.uvs;
    vd.colors = this.colors;
    vd.indices = combinedIndices;

    const mesh = new Mesh(name, scene);
    vd.applyToMesh(mesh, false);
    mesh.material = materialSet.multiMaterial;
    mesh.receiveShadows = receiveShadows;
    mesh.isPickable = false;

    mesh.subMeshes = [];
    for (const spec of specs) {
      new SubMesh(spec.materialIndex, 0, vertexCount, spec.indexStart, spec.indexCount, mesh);
    }

    return { mesh, tris: Math.floor(combinedIndices.length / 3) };
  }
}

function populateHouseGeometry(b: EnvMeshBuilder, variant: HouseVariant, lod: EnvLodLevel): void {
  const isForge = variant === 'hearth-forge';
  const w = isForge ? 5.6 : 6.0;
  const d = isForge ? 6.4 : 7.2;
  const wallH = 2.9;

  // Stone foundation plinth
  b.addBox(ENV_MATERIAL_SLOT.STONE, Matrix.Translation(0, 0.25, 0), w + 0.35, 0.5, d + 0.35, {
    topScale: 0.97,
    baseDark: 0.72,
  });

  // Flanking lower stone masonry walls (doorway gap along +Z/-Z or front opening)
  const wallSideLen = d - 0.5;
  b.addBox(
    ENV_MATERIAL_SLOT.STONE,
    Matrix.Translation(-w * 0.5 + 0.28, 1.55, 0),
    0.52,
    2.2,
    wallSideLen,
    { baseDark: 0.72 },
  );
  b.addBox(
    ENV_MATERIAL_SLOT.STONE,
    Matrix.Translation(w * 0.5 - 0.28, 1.55, 0),
    0.52,
    2.2,
    wallSideLen,
    { baseDark: 0.72 },
  );

  // Back wall & ruined front doorway piers
  b.addBox(
    ENV_MATERIAL_SLOT.STONE,
    Matrix.Translation(0, 1.85, d * 0.5 - 0.28),
    w - 0.3,
    2.7,
    0.52,
    { baseDark: 0.72 },
  );
  b.addBox(
    ENV_MATERIAL_SLOT.STONE,
    Matrix.Translation(-w * 0.28, 1.65, -d * 0.5 + 0.28),
    w * 0.34,
    2.3,
    0.52,
    { baseDark: 0.74 },
  );
  b.addBox(
    ENV_MATERIAL_SLOT.STONE,
    Matrix.Translation(w * 0.28, 1.65, -d * 0.5 + 0.28),
    w * 0.34,
    2.3,
    0.52,
    { baseDark: 0.74 },
  );
  // Doorway lintel beam
  b.addBox(ENV_MATERIAL_SLOT.TIMBER, Matrix.Translation(0, 2.75, -d * 0.5 + 0.28), 2.1, 0.32, 0.56);

  // Corner timber posts & upper beam framing
  if (lod < 2) {
    const corners: readonly [number, number][] = [
      [-w * 0.5 + 0.18, -d * 0.5 + 0.18],
      [w * 0.5 - 0.18, -d * 0.5 + 0.18],
      [-w * 0.5 + 0.18, d * 0.5 - 0.18],
      [w * 0.5 - 0.18, d * 0.5 - 0.18],
    ];
    for (const [cx, cz] of corners) {
      b.addBox(ENV_MATERIAL_SLOT.TIMBER, Matrix.Translation(cx, 1.75, cz), 0.28, 3.0, 0.28);
    }
    // Cross wall plates
    b.addBox(ENV_MATERIAL_SLOT.TIMBER, Matrix.Translation(-w * 0.5 + 0.2, wallH, 0), 0.28, 0.28, d);
    b.addBox(ENV_MATERIAL_SLOT.TIMBER, Matrix.Translation(w * 0.5 - 0.2, wallH, 0), 0.28, 0.28, d);
  }

  // Ruined pitched slate roof slopes (gapped rafters on broken side for medieval ruin silhouette)
  const roofPitch = 0.68;
  const slopeLen = w * 0.64;
  const roofY = wallH + 0.95;
  b.addBox(
    ENV_MATERIAL_SLOT.SLATE_ROOF,
    Matrix.RotationZ(roofPitch).multiply(Matrix.Translation(-w * 0.25, roofY, -d * 0.14)),
    slopeLen,
    0.22,
    d * 0.68,
  );
  b.addBox(
    ENV_MATERIAL_SLOT.SLATE_ROOF,
    Matrix.RotationZ(-roofPitch).multiply(Matrix.Translation(w * 0.25, roofY, d * 0.12)),
    slopeLen,
    0.22,
    d * 0.62,
  );

  // Exposed timber roof rafters on LOD 0/1
  const rafterCount = lod === 0 ? 5 : lod === 1 ? 3 : 0;
  for (let r = 0; r < rafterCount; r += 1) {
    const rz = -d * 0.36 + (r / Math.max(1, rafterCount - 1)) * (d * 0.72);
    b.addBox(
      ENV_MATERIAL_SLOT.TIMBER,
      Matrix.RotationZ(roofPitch).multiply(Matrix.Translation(-w * 0.23, roofY - 0.16, rz)),
      slopeLen * 0.92,
      0.16,
      0.18,
    );
    b.addBox(
      ENV_MATERIAL_SLOT.TIMBER,
      Matrix.RotationZ(-roofPitch).multiply(Matrix.Translation(w * 0.23, roofY - 0.16, rz)),
      slopeLen * 0.92,
      0.16,
      0.18,
    );
  }

  // Stone chimney / forge stack
  const chimX = isForge ? 0 : w * 0.34;
  const chimZ = d * 0.36;
  b.addBox(ENV_MATERIAL_SLOT.STONE, Matrix.Translation(chimX, 2.8, chimZ), 1.15, 5.4, 1.15, {
    topScale: 0.78,
    baseDark: 0.74,
  });

  if (isForge) {
    b.addBox(ENV_MATERIAL_SLOT.EMBER, Matrix.Translation(0, 0.75, d * 0.22), 1.0, 0.28, 0.72);
  }
}

function populateTwistedTreeGeometry(
  b: EnvMeshBuilder,
  profile: TreeProfileIndex,
  lod: EnvLodLevel,
  seed: number,
): void {
  const rng = createSeededRng(seed + profile * 131);
  const segs = lod === 0 ? 8 : lod === 1 ? 6 : 5;
  const heightM = profile === 0 ? 6.8 : profile === 1 ? 8.6 : 5.2;
  const baseRadius = profile === 0 ? 0.54 : profile === 1 ? 0.6 : 0.5;
  const leanX = profile === 0 ? -0.75 : profile === 1 ? 0.65 : 0.9;
  const leanZ = profile === 0 ? 0.45 : profile === 1 ? -0.35 : 0.55;

  // Crooked gnarled trunk loft
  const levelCount = lod === 0 ? 7 : lod === 1 ? 5 : 4;
  const trunkRings = [];
  let topCenter = new Vector3(0, heightM, 0);

  for (let l = 0; l <= levelCount; l += 1) {
    const t = l / levelCount;
    const twist = t * (profile === 1 ? 2.4 : 1.7);
    const cx = Math.sin(t * Math.PI * 0.85) * leanX + Math.sin(twist) * 0.14;
    const cz = Math.sin(t * Math.PI * 0.95) * leanZ + Math.cos(twist) * 0.12;
    const cy = t * heightM;
    const rad = baseRadius * Math.pow(1 - t * 0.78, 1.15);
    if (l === levelCount) {
      topCenter = new Vector3(cx, cy, cz);
    }
    const ring = [];
    for (let i = 0; i < segs; i += 1) {
      const a = (i / segs) * Math.PI * 2 + twist * 0.35;
      const flute = l === 0 ? 1 + 0.25 * Math.sin(a * 4) : 1 + 0.08 * Math.sin(a * 3);
      ring.push({
        x: cx + Math.cos(a) * rad * flute,
        y: cy,
        z: cz + Math.sin(a) * rad * flute,
        u: i / segs,
        v: t * 2.5,
        shade: l === 0 ? 0.7 : 0.95,
      });
    }
    trunkRings.push(ring);
  }
  b.addLoftTube(ENV_MATERIAL_SLOT.BARK, trunkRings, true);

  // Gnarled spreading buttress roots on LOD 0/1
  const rootCount = lod === 0 ? 4 : lod === 1 ? 3 : 2;
  for (let r = 0; r < rootCount; r += 1) {
    const angle = (r / rootCount) * Math.PI * 2 + profile * 0.7;
    const rx = Math.cos(angle);
    const rz = Math.sin(angle);
    const rSegs = lod === 2 ? 4 : 5;
    const rootRings = [0, 0.55, 1.0].map((rt) => {
      const dist = 0.25 + rt * 1.15;
      const ry = (1 - rt) * 0.52;
      const rr = lerp(0.24, 0.06, rt);
      const ring = [];
      for (let i = 0; i < rSegs; i += 1) {
        const a = (i / rSegs) * Math.PI * 2;
        ring.push({
          x: rx * dist + Math.cos(a) * rr * 0.7,
          y: Math.max(-0.04, ry + Math.sin(a) * rr),
          z: rz * dist + Math.sin(a) * rr * 0.7,
          u: i / rSegs,
          v: rt,
          shade: 0.68,
        });
      }
      return ring;
    });
    b.addLoftTube(ENV_MATERIAL_SLOT.BARK, rootRings, true);
  }

  // Crooked primary boughs + dark ash foliage card clusters
  const boughCount = profile === 1 ? 4 : 3;
  const cardPerCluster = lod === 0 ? 4 : lod === 1 ? 3 : 2;

  for (let k = 0; k < boughCount; k += 1) {
    const startT = 0.54 + (k / boughCount) * 0.34;
    const a = (k / boughCount) * Math.PI * 2 + rng.nextRange(-0.3, 0.3) + profile;
    const startCenter = new Vector3(
      Math.sin(startT * Math.PI * 0.85) * leanX,
      startT * heightM,
      Math.sin(startT * Math.PI * 0.95) * leanZ,
    );
    const boughLen = (profile === 2 ? 2.2 : 2.6) * rng.nextRange(0.85, 1.15);
    const endCenter = startCenter.add(
      new Vector3(Math.cos(a) * boughLen, boughLen * 0.42, Math.sin(a) * boughLen),
    );
    const midCenter = Vector3.Lerp(startCenter, endCenter, 0.52).add(new Vector3(0, 0.24, 0));

    const bSegs = lod === 2 ? 4 : 5;
    const bRings = [
      { p: startCenter, r: 0.19 },
      { p: midCenter, r: 0.12 },
      { p: endCenter, r: 0.05 },
    ].map((lvl, idx) => {
      const ring = [];
      for (let i = 0; i < bSegs; i += 1) {
        const ba = (i / bSegs) * Math.PI * 2;
        ring.push({
          x: lvl.p.x + Math.cos(ba) * lvl.r,
          y: lvl.p.y + Math.sin(ba) * lvl.r,
          z: lvl.p.z + Math.sin(ba) * lvl.r * 0.7,
          u: i / bSegs,
          v: idx / 2,
        });
      }
      return ring;
    });
    b.addLoftTube(ENV_MATERIAL_SLOT.BARK, bRings, true);

    // Foliage card cluster at bough tip
    b.addCrossedCardCluster(
      ENV_MATERIAL_SLOT.FOLIAGE,
      endCenter,
      2.2,
      1.75,
      seed + profile * 41 + k * 19,
      cardPerCluster,
    );
  }

  // Crown canopy cluster
  b.addCrossedCardCluster(
    ENV_MATERIAL_SLOT.FOLIAGE,
    topCenter.add(new Vector3(0, 0.35, 0)),
    2.5,
    2.0,
    seed + profile * 97,
    cardPerCluster,
  );
}

function populateGroundScatterGeometry(
  b: EnvMeshBuilder,
  kind: GroundPropKind,
  lod: EnvLodLevel,
  seed: number,
): void {
  const rng = createSeededRng(seed);

  if (kind === 'rock') {
    const segs = lod === 0 ? 7 : lod === 1 ? 5 : 4;
    const levels = lod === 2 ? [0, 0.35, 0.65] : [0, 0.24, 0.52, 0.76];
    const rings = levels.map((lt, idx) => {
      const r = lerp(0.58, 0.16, Math.pow(lt, 1.35));
      const ring = [];
      for (let i = 0; i < segs; i += 1) {
        const a = (i / segs) * Math.PI * 2;
        const jit = 0.78 + 0.38 * Math.sin(a * 2.5 + idx * 1.4 + seed);
        ring.push({
          x: Math.cos(a) * r * jit,
          y: lt * 0.72 - 0.05,
          z: Math.sin(a) * r * jit * 0.85,
          u: i / segs,
          v: lt,
          shade: idx === 0 ? 0.72 : 1,
        });
      }
      return ring;
    });
    b.addLoftTube(ENV_MATERIAL_SLOT.GROUND_PROP, rings, true);
  } else if (kind === 'grass-tuft') {
    const blades = lod === 0 ? 7 : lod === 1 ? 5 : 3;
    for (let i = 0; i < blades; i += 1) {
      const angle = (i / blades) * Math.PI * 2 + rng.nextRange(-0.2, 0.2);
      const tilt = rng.nextRange(0.18, 0.42);
      const h = rng.nextRange(0.45, 0.75);
      const rot = Matrix.RotationYawPitchRoll(angle, tilt, 0);
      const mat = rot.multiply(
        Matrix.Translation(Math.cos(angle) * 0.12, h * 0.42, Math.sin(angle) * 0.12),
      );
      b.addBox(ENV_MATERIAL_SLOT.FOLIAGE, mat, 0.14, h, 0.02, { topScale: 0.22, baseDark: 0.7 });
    }
  } else if (kind === 'root') {
    const segs = lod === 0 ? 6 : lod === 1 ? 5 : 4;
    const arcSteps = lod === 2 ? 3 : 5;
    const rings = [];
    for (let k = 0; k <= arcSteps; k += 1) {
      const kt = k / arcSteps;
      const cx = (kt - 0.5) * 1.35;
      const cy = Math.sin(kt * Math.PI) * 0.26 - 0.02;
      const cz = Math.sin(kt * Math.PI * 2) * 0.14;
      const rad = lerp(0.14, 0.045, Math.abs(kt - 0.5) * 2);
      const ring = [];
      for (let i = 0; i < segs; i += 1) {
        const a = (i / segs) * Math.PI * 2;
        ring.push({
          x: cx,
          y: cy + Math.sin(a) * rad,
          z: cz + Math.cos(a) * rad,
          u: i / segs,
          v: kt * 2,
          shade: 0.75,
        });
      }
      rings.push(ring);
    }
    b.addLoftTube(ENV_MATERIAL_SLOT.BARK, rings, true);
  } else if (kind === 'rubble-cluster') {
    const pieces = lod === 0 ? 4 : lod === 1 ? 3 : 2;
    for (let p = 0; p < pieces; p += 1) {
      const a = (p / pieces) * Math.PI * 2 + 0.4;
      const dist = 0.22 + (p % 2) * 0.18;
      const rot = Matrix.RotationYawPitchRoll(
        rng.nextRange(0, Math.PI * 2),
        rng.nextRange(-0.25, 0.25),
        rng.nextRange(-0.25, 0.25),
      );
      const mat = rot.multiply(Matrix.Translation(Math.cos(a) * dist, 0.14, Math.sin(a) * dist));
      b.addBox(
        ENV_MATERIAL_SLOT.GROUND_PROP,
        mat,
        rng.nextRange(0.28, 0.5),
        rng.nextRange(0.16, 0.3),
        rng.nextRange(0.26, 0.48),
        { topScale: 0.82, baseDark: 0.74 },
      );
    }
  } else {
    // Weathered grave marker headstone + tilted plinth
    b.addBox(ENV_MATERIAL_SLOT.GROUND_PROP, Matrix.Translation(0, 0.08, 0), 0.72, 0.16, 0.42, {
      topScale: 0.9,
      baseDark: 0.7,
    });
    const tilt = Matrix.RotationZ(0.06).multiply(Matrix.Translation(0, 0.56, 0));
    b.addBox(ENV_MATERIAL_SLOT.GROUND_PROP, tilt, 0.52, 0.88, 0.18, {
      topScale: 0.72,
      baseDark: 0.75,
    });
    if (lod < 2) {
      b.addBox(
        ENV_MATERIAL_SLOT.GROUND_PROP,
        Matrix.RotationZ(0.06).multiply(Matrix.Translation(0, 0.74, 0)),
        0.74,
        0.18,
        0.16,
      );
    }
  }
}

export function createHouseModule(
  scene: Scene,
  variant: HouseVariant,
  options: { readonly namePrefix?: string; readonly materialSet?: ModularEnvMaterialSet } = {},
): GeneratedModularMesh {
  const prefix = options.namePrefix ?? `ac-env-house-${variant}`;
  const ownMats = options.materialSet === undefined;
  const materialSet = options.materialSet ?? createModularEnvMaterialSet(scene);

  const lod0B = new EnvMeshBuilder();
  populateHouseGeometry(lod0B, variant, 0);
  const lod1B = new EnvMeshBuilder();
  populateHouseGeometry(lod1B, variant, 1);
  const lod2B = new EnvMeshBuilder();
  populateHouseGeometry(lod2B, variant, 2);

  const m0 = lod0B.buildMesh(scene, `${prefix}-lod0`, materialSet, true);
  const m1 = lod1B.buildMesh(scene, `${prefix}-lod1`, materialSet, true);
  const m2 = lod2B.buildMesh(scene, `${prefix}-lod2`, materialSet, true);
  m1.mesh.setEnabled(false);
  m2.mesh.setEnabled(false);

  const lods: readonly [Mesh, Mesh, Mesh] = [m0.mesh, m1.mesh, m2.mesh];

  return {
    assetId: 'AC-ENV-HOUSE',
    variant,
    lods,
    triangleCounts: [m0.tris, m1.tris, m2.tris],
    materialSet,
    setLod(level: EnvLodLevel): void {
      for (let i = 0; i < lods.length; i += 1) {
        lods[i]?.setEnabled(i === level);
      }
    },
    dispose(): void {
      for (const m of lods) m.dispose(false, false);
      if (ownMats) materialSet.dispose();
    },
  };
}

export function createTwistedAshTree(
  scene: Scene,
  profile: TreeProfileIndex,
  options: {
    readonly seed?: number;
    readonly namePrefix?: string;
    readonly materialSet?: ModularEnvMaterialSet;
  } = {},
): GeneratedModularMesh {
  const seed = options.seed ?? 7004;
  const prefix = options.namePrefix ?? `ac-env-tree-p${profile}`;
  const ownMats = options.materialSet === undefined;
  const materialSet = options.materialSet ?? createModularEnvMaterialSet(scene);

  const lod0B = new EnvMeshBuilder();
  populateTwistedTreeGeometry(lod0B, profile, 0, seed);
  const lod1B = new EnvMeshBuilder();
  populateTwistedTreeGeometry(lod1B, profile, 1, seed);
  const lod2B = new EnvMeshBuilder();
  populateTwistedTreeGeometry(lod2B, profile, 2, seed);

  const m0 = lod0B.buildMesh(scene, `${prefix}-lod0`, materialSet, true);
  const m1 = lod1B.buildMesh(scene, `${prefix}-lod1`, materialSet, true);
  const m2 = lod2B.buildMesh(scene, `${prefix}-lod2`, materialSet, true);
  m1.mesh.setEnabled(false);
  m2.mesh.setEnabled(false);

  const lods: readonly [Mesh, Mesh, Mesh] = [m0.mesh, m1.mesh, m2.mesh];

  return {
    assetId: 'AC-ENV-TREE',
    variant: `profile-${profile}`,
    lods,
    triangleCounts: [m0.tris, m1.tris, m2.tris],
    materialSet,
    setLod(level: EnvLodLevel): void {
      for (let i = 0; i < lods.length; i += 1) {
        lods[i]?.setEnabled(i === level);
      }
    },
    dispose(): void {
      for (const m of lods) m.dispose(false, false);
      if (ownMats) materialSet.dispose();
    },
  };
}

export function createGroundScatterAsset(
  scene: Scene,
  kind: GroundPropKind,
  options: {
    readonly seed?: number;
    readonly namePrefix?: string;
    readonly materialSet?: ModularEnvMaterialSet;
  } = {},
): GeneratedModularMesh {
  const seed = options.seed ?? 7005;
  const prefix = options.namePrefix ?? `ac-env-ground-${kind}`;
  const ownMats = options.materialSet === undefined;
  const materialSet = options.materialSet ?? createModularEnvMaterialSet(scene);

  const lod0B = new EnvMeshBuilder();
  populateGroundScatterGeometry(lod0B, kind, 0, seed);
  const lod1B = new EnvMeshBuilder();
  populateGroundScatterGeometry(lod1B, kind, 1, seed);
  const lod2B = new EnvMeshBuilder();
  populateGroundScatterGeometry(lod2B, kind, 2, seed);

  const m0 = lod0B.buildMesh(scene, `${prefix}-lod0`, materialSet, true);
  const m1 = lod1B.buildMesh(scene, `${prefix}-lod1`, materialSet, true);
  const m2 = lod2B.buildMesh(scene, `${prefix}-lod2`, materialSet, true);
  m1.mesh.setEnabled(false);
  m2.mesh.setEnabled(false);

  const lods: readonly [Mesh, Mesh, Mesh] = [m0.mesh, m1.mesh, m2.mesh];

  return {
    assetId: 'AC-ENV-GROUND',
    variant: kind,
    lods,
    triangleCounts: [m0.tris, m1.tris, m2.tris],
    materialSet,
    setLod(level: EnvLodLevel): void {
      for (let i = 0; i < lods.length; i += 1) {
        lods[i]?.setEnabled(i === level);
      }
    },
    dispose(): void {
      for (const m of lods) m.dispose(false, false);
      if (ownMats) materialSet.dispose();
    },
  };
}

/**
 * Applies a spatial list of world transform matrices to a mesh using Babylon `thinInstanceSetBuffer`
 * and updates its bounding info for clean frustum culling.
 */
export function applyThinInstances(mesh: Mesh, matrices: readonly Matrix[]): void {
  if (matrices.length === 0) {
    mesh.setEnabled(false);
    return;
  }
  const buffer = new Float32Array(matrices.length * 16);
  for (let i = 0; i < matrices.length; i += 1) {
    matrices[i]!.copyToArray(buffer, i * 16);
  }
  mesh.thinInstanceSetBuffer('matrix', buffer, 16, true);
  mesh.thinInstanceRefreshBoundingInfo(true);
}

/**
 * Computes exact deterministic triangle counts for all modular environment archetypes
 * across LOD 0/1/2 and checks them against `src/data/assets/manifest.json` budgets.
 */
export function getModularEnvBudgetStats(): ModularEnvBudgetStats {
  const entries: ModularEnvAssetBudgetEntry[] = [];

  const measure = (
    assetId: 'AC-ENV-HOUSE' | 'AC-ENV-TREE' | 'AC-ENV-GROUND',
    variant: string,
    budgets: readonly [number, number, number],
    fn: (b: EnvMeshBuilder, lod: EnvLodLevel) => void,
  ): void => {
    const counts: [number, number, number] = [0, 0, 0];
    for (const lod of [0, 1, 2] as const) {
      const b = new EnvMeshBuilder();
      fn(b, lod);
      counts[lod] = b.getTriangleCount();
    }
    const withinBudget =
      counts[0] <= budgets[0] && counts[1] <= budgets[1] && counts[2] <= budgets[2];
    entries.push({ assetId, variant, triangleCounts: counts, budgets, withinBudget });
  };

  for (const variant of ['ruined-cottage', 'hearth-forge'] as const) {
    measure('AC-ENV-HOUSE', variant, MODULAR_ENV_BUDGETS.house, (b, lod) =>
      populateHouseGeometry(b, variant, lod),
    );
  }
  for (const profile of [0, 1, 2] as const) {
    measure('AC-ENV-TREE', `profile-${profile}`, MODULAR_ENV_BUDGETS.tree, (b, lod) =>
      populateTwistedTreeGeometry(b, profile, lod, 7004),
    );
  }
  for (const kind of ['rock', 'grass-tuft', 'root', 'rubble-cluster', 'grave-marker'] as const) {
    measure('AC-ENV-GROUND', kind, MODULAR_ENV_BUDGETS.ground, (b, lod) =>
      populateGroundScatterGeometry(b, kind, lod, 7005),
    );
  }

  return {
    entries,
    allWithinBudget: entries.every((e) => e.withinBudget),
  };
}
