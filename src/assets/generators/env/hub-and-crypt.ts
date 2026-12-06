import { Constants } from '@babylonjs/core/Engines/constants';
import type { Light } from '@babylonjs/core/Lights/light';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import type { Material } from '@babylonjs/core/Materials/material';
import { MultiMaterial } from '@babylonjs/core/Materials/multiMaterial';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { IParticleSystem } from '@babylonjs/core/Particles/IParticleSystem';
import type { Scene } from '@babylonjs/core/scene';
import type { StaticColliderDef } from '../../../core/physics/physics-port';
import type { CancellationToken } from '../../../core/world/chunk-port';
import {
  loadValidatedData,
  type RegionChunkDefinition,
  type ShrineDefinition,
  type ShortcutDefinition,
} from '../../../data';
import { ASHEN_PALETTE, periodicFbm, periodicVoronoi } from '../../materials/procedural-pbr';
import { buildNpcAsset, createNpcMaterialSet } from '../npcs/hub-npcs';

export type EnvLodLevel = 0 | 1 | 2;

export const SHRINE_LOD_BUDGETS: readonly [number, number, number] = [3200, 1500, 600];
export const GATE_LOD_BUDGETS: readonly [number, number, number] = [3500, 1600, 600];
export const CRYPT_MODULE_LOD_BUDGETS: readonly [number, number, number] = [5000, 2400, 900];

export interface EnvChunkBuildResult {
  readonly colliders?: readonly StaticColliderDef[];
}

export interface EnvChunkBuildContext {
  readonly chunk: RegionChunkDefinition;
  readonly shortcuts: readonly ShortcutDefinition[];
  readonly scene: Scene | null;
  readonly root: TransformNode | null;
  readonly token: CancellationToken;
  trackMesh<T extends Mesh>(mesh: T): T;
  trackMaterial<T extends Material>(material: T): T;
  trackTexture<T extends BaseTexture>(texture: T): T;
  trackLight<T extends Light>(light: T): T;
  trackParticleSystem<T extends IParticleSystem>(particleSystem: T): T;
  trackDisposable(disposeFn: () => void): void;
  yieldAsync(): Promise<void>;
}

export type EnvChunkSceneBuilder = (
  ctx: EnvChunkBuildContext,
) => Promise<EnvChunkBuildResult | void> | EnvChunkBuildResult | void;

export interface ShrineBuildOptions {
  readonly lit?: boolean;
  readonly lodLevel?: EnvLodLevel;
  readonly namePrefix?: string;
  readonly sharedMaterials?: EnvSharedMaterialSet;
}

export interface ShrineVisualHandle {
  readonly id: string;
  readonly root: TransformNode;
  readonly stoneMesh: Mesh;
  readonly emberCoreMesh: Mesh;
  readonly flameMesh: Mesh;
  readonly triangleCount: number;
  isLit(): boolean;
  setLit(lit: boolean): void;
  dispose(): void;
}

export interface GateBuildOptions {
  readonly open?: boolean;
  readonly lodLevel?: EnvLodLevel;
  readonly namePrefix?: string;
  readonly sharedMaterials?: EnvSharedMaterialSet;
}

export interface ShortcutGateVisualHandle {
  readonly id: string;
  readonly root: TransformNode;
  readonly frameMesh: Mesh;
  readonly movingGateMesh: Mesh;
  readonly counterweightMesh: Mesh | null;
  readonly triangleCount: number;
  isGateOpen(): boolean;
  setGateOpen(open: boolean): void;
  dispose(): void;
}

export interface EnvModuleBudgetEntry {
  readonly assetId: 'AC-ENV-SHRINE' | 'AC-ENV-GATES' | 'AC-ENV-CRYPT';
  readonly budgets: readonly [number, number, number];
  readonly triangleCounts: readonly [number, number, number];
  readonly withinBudget: boolean;
}

const ENV_SLOT = {
  STONE: 0,
  IRON: 1,
  WOOD: 2,
  EMBER: 3,
  VEIL: 4,
} as const;

export interface EnvSharedMaterialSet {
  readonly multiMaterial: MultiMaterial;
  readonly materials: readonly PBRMaterial[];
  readonly emberMat: PBRMaterial;
  readonly veilMat: PBRMaterial;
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

function generateEnvMaps(
  slot: 'stone' | 'iron' | 'wood' | 'ember' | 'veil',
  size: number,
  seed: number,
): { albedo: Uint8Array; normal: Uint8Array; orm: Uint8Array; emissive: Uint8Array | null } {
  const count = size * size;
  const albedo = new Uint8Array(count * 4);
  const orm = new Uint8Array(count * 4);
  const heights = new Float32Array(count);
  const emissive = slot === 'ember' || slot === 'veil' ? new Uint8Array(count * 4) : null;

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const px = y * size + x;
      const fbm = periodicFbm(u, v, 6, 4, seed);
      const vor = periodicVoronoi(u, v, 8, seed + 19);

      if (slot === 'stone') {
        const mortar = clamp01(1 - vor.edge * 8);
        const shade = clamp01(fbm * 0.6 + vor.cellId * 0.25 - mortar * 0.35);
        writeRgba(albedo, px, lerp(28, 64, shade), lerp(32, 68, shade), lerp(35, 72, shade));
        writeRgba(
          orm,
          px,
          lerp(0.75, 1, 1 - mortar * 0.6) * 255,
          lerp(0.74, 0.94, 1 - shade * 0.4) * 255,
          0,
        );
        heights[px] = 0.5 + (fbm - 0.5) * 0.32 - mortar * 0.4;
      } else if (slot === 'iron') {
        const w = clamp01(fbm * 0.65 + vor.edge * 0.35);
        writeRgba(albedo, px, lerp(22, 54, w), lerp(25, 58, w), lerp(29, 64, w));
        writeRgba(
          orm,
          px,
          lerp(0.76, 1, vor.edge) * 255,
          lerp(0.38, 0.64, 1 - fbm) * 255,
          0.88 * 255,
        );
        heights[px] = 0.5 + (fbm - 0.5) * 0.28;
      } else if (slot === 'wood') {
        const grain = Math.sin(u * Math.PI * 2 * 18 + fbm * 4) * 0.5 + 0.5;
        const tone = clamp01(grain * 0.55 + fbm * 0.45);
        writeRgba(albedo, px, lerp(28, 56, tone), lerp(21, 41, tone), lerp(16, 30, tone));
        writeRgba(orm, px, lerp(0.74, 1, tone) * 255, lerp(0.76, 0.94, 1 - tone * 0.3) * 255, 0);
        heights[px] = 0.5 + (grain - 0.5) * 0.3;
      } else if (slot === 'ember') {
        const glow = clamp01(0.45 + fbm * 0.55);
        writeRgba(albedo, px, 205 * glow, 118 * glow, 52 * glow);
        writeRgba(orm, px, 240, 0.35 * 255, 0.05 * 255);
        heights[px] = 0.5 + fbm * 0.35;
        if (emissive) {
          writeRgba(emissive, px, 232 * glow, 160 * glow, 92 * glow);
        }
      } else {
        const pulse = clamp01(0.4 + fbm * 0.6);
        writeRgba(albedo, px, 70 * pulse, 99 * pulse, 106 * pulse);
        writeRgba(orm, px, 235, 0.42 * 255, 0.1 * 255);
        heights[px] = 0.5 + fbm * 0.25;
        if (emissive) {
          writeRgba(emissive, px, 84 * pulse, 134 * pulse, 146 * pulse);
        }
      }
    }
  }

  return {
    albedo,
    normal: heightToNormalRgba(heights, size, 2.2),
    orm,
    emissive,
  };
}

export function createEnvSharedMaterials(
  scene: Scene,
  options: {
    readonly textureSize?: 128 | 256;
    readonly seed?: number;
    readonly namePrefix?: string;
  } = {},
): EnvSharedMaterialSet {
  const size = options.textureSize ?? 128;
  const seed = options.seed ?? 7000;
  const prefix = options.namePrefix ?? 'ac-env-shared';
  const textures: RawTexture[] = [];
  const materials: PBRMaterial[] = [];

  const slots: readonly ('stone' | 'iron' | 'wood' | 'ember' | 'veil')[] = [
    'stone',
    'iron',
    'wood',
    'ember',
    'veil',
  ];

  for (let i = 0; i < slots.length; i += 1) {
    const slot = slots[i]!;
    const maps = generateEnvMaps(slot, size, seed + i * 47);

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
    albedoTex.wrapU = Texture.WRAP_ADDRESSMODE;
    albedoTex.wrapV = Texture.WRAP_ADDRESSMODE;
    textures.push(albedoTex);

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
    normalTex.wrapU = Texture.WRAP_ADDRESSMODE;
    normalTex.wrapV = Texture.WRAP_ADDRESSMODE;
    textures.push(normalTex);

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
    ormTex.wrapU = Texture.WRAP_ADDRESSMODE;
    ormTex.wrapV = Texture.WRAP_ADDRESSMODE;
    textures.push(ormTex);

    const mat = new PBRMaterial(`${prefix}-mat-${slot}`, scene);
    mat.albedoColor = Color3.White();
    mat.albedoTexture = albedoTex;
    mat.bumpTexture = normalTex;
    mat.bumpTexture.level = slot === 'stone' ? 0.9 : 0.7;
    mat.metallic = 1.0;
    mat.roughness = 1.0;
    mat.metallicTexture = ormTex;
    mat.useRoughnessFromMetallicTextureAlpha = false;
    mat.useRoughnessFromMetallicTextureGreen = true;
    mat.useMetallnessFromMetallicTextureBlue = true;
    mat.useAmbientOcclusionFromMetallicTextureRed = true;
    mat.ambientTextureStrength = 0.45;
    mat.environmentIntensity = 0.72;

    if (maps.emissive) {
      const emTex = RawTexture.CreateRGBATexture(
        maps.emissive,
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
      emTex.wrapU = Texture.WRAP_ADDRESSMODE;
      emTex.wrapV = Texture.WRAP_ADDRESSMODE;
      textures.push(emTex);
      mat.emissiveColor = Color3.FromHexString(
        slot === 'ember' ? ASHEN_PALETTE.ember300 : ASHEN_PALETTE.veil500,
      );
      mat.emissiveTexture = emTex;
      mat.emissiveIntensity = slot === 'ember' ? 2.2 : 1.3;
    }

    materials.push(mat);
  }

  const multiMaterial = new MultiMaterial(`${prefix}-multi`, scene);
  multiMaterial.subMaterials = materials;

  return {
    multiMaterial,
    materials,
    emberMat: materials[ENV_SLOT.EMBER]!,
    veilMat: materials[ENV_SLOT.VEIL]!,
    textures,
    dispose(): void {
      multiMaterial.dispose(false, false);
      for (const m of materials) m.dispose(true, false);
      for (const t of textures) t.dispose();
    },
  };
}

class EnvGeoBuilder {
  readonly positions: number[] = [];
  readonly uvs: number[] = [];
  readonly groups = new Map<number, number[]>();

  private group(matIdx: number): number[] {
    let g = this.groups.get(matIdx);
    if (!g) {
      g = [];
      this.groups.set(matIdx, g);
    }
    return g;
  }

  addVertex(x: number, y: number, z: number, u: number, v: number): number {
    const idx = this.positions.length / 3;
    this.positions.push(x, y, z);
    this.uvs.push(u, v);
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

  addBox(
    matIdx: number,
    cx: number,
    cy: number,
    cz: number,
    hx: number,
    hy: number,
    hz: number,
    uvScale = 0.25,
    rotYRad = 0,
  ): void {
    const cosY = Math.cos(rotYRad);
    const sinY = Math.sin(rotYRad);
    const xf = (lx: number, ly: number, lz: number): [number, number, number] => [
      cx + lx * cosY + lz * sinY,
      cy + ly,
      cz - lx * sinY + lz * cosY,
    ];
    const pts: [number, number, number][] = [
      xf(-hx, -hy, -hz),
      xf(hx, -hy, -hz),
      xf(hx, hy, -hz),
      xf(-hx, hy, -hz),
      xf(-hx, -hy, hz),
      xf(hx, -hy, hz),
      xf(hx, hy, hz),
      xf(-hx, hy, hz),
    ];
    const faces: readonly [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ][] = [
      [0, 1, 2, 3, 0, 0, -1, hx * 2 * uvScale, hy * 2 * uvScale],
      [4, 5, 6, 7, 0, 0, 1, hx * 2 * uvScale, hy * 2 * uvScale],
      [0, 4, 7, 3, -1, 0, 0, hz * 2 * uvScale, hy * 2 * uvScale],
      [1, 5, 6, 2, 1, 0, 0, hz * 2 * uvScale, hy * 2 * uvScale],
      [3, 2, 6, 7, 0, 1, 0, hx * 2 * uvScale, hz * 2 * uvScale],
      [0, 1, 5, 4, 0, -1, 0, hx * 2 * uvScale, hz * 2 * uvScale],
    ];
    for (const [a, b, c, d, nx, ny, nz, su, sv] of faces) {
      const i0 = this.addVertex(pts[a]![0], pts[a]![1], pts[a]![2], 0, 0);
      const i1 = this.addVertex(pts[b]![0], pts[b]![1], pts[b]![2], su, 0);
      const i2 = this.addVertex(pts[c]![0], pts[c]![1], pts[c]![2], su, sv);
      const i3 = this.addVertex(pts[d]![0], pts[d]![1], pts[d]![2], 0, sv);
      const hnx = nx * cosY + nz * sinY;
      const hnz = -nx * sinY + nz * cosY;
      this.addQuadOut(matIdx, i0, i1, i2, i3, hnx, ny, hnz);
    }
  }

  addRampSlab(
    matIdx: number,
    minX: number,
    maxX: number,
    z0: number,
    y0: number,
    z1: number,
    y1: number,
    thickness = 0.6,
  ): void {
    const i0 = this.addVertex(minX, y0, z0, 0, 0);
    const i1 = this.addVertex(maxX, y0, z0, (maxX - minX) * 0.25, 0);
    const i2 = this.addVertex(maxX, y1, z1, (maxX - minX) * 0.25, Math.abs(z1 - z0) * 0.25);
    const i3 = this.addVertex(minX, y1, z1, 0, Math.abs(z1 - z0) * 0.25);

    const b0 = this.addVertex(minX, y0 - thickness, z0, 0, 0);
    const b1 = this.addVertex(maxX, y0 - thickness, z0, 1, 0);
    const b2 = this.addVertex(maxX, y1 - thickness, z1, 1, 1);
    const b3 = this.addVertex(minX, y1 - thickness, z1, 0, 1);

    this.addQuadOut(matIdx, i0, i1, i2, i3, 0, 1, 0);
    this.addQuadOut(matIdx, b0, b1, b2, b3, 0, -1, 0);
    this.addQuadOut(matIdx, i0, i3, b3, b0, -1, 0, 0);
    this.addQuadOut(matIdx, i1, i2, b2, b1, 1, 0, 0);
  }

  addRampSlabX(
    matIdx: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    minZ: number,
    maxZ: number,
    thickness = 0.6,
  ): void {
    const i0 = this.addVertex(x0, y0, minZ, 0, 0);
    const i1 = this.addVertex(x0, y0, maxZ, (maxZ - minZ) * 0.25, 0);
    const i2 = this.addVertex(x1, y1, maxZ, (maxZ - minZ) * 0.25, Math.abs(x1 - x0) * 0.25);
    const i3 = this.addVertex(x1, y1, minZ, 0, Math.abs(x1 - x0) * 0.25);

    const b0 = this.addVertex(x0, y0 - thickness, minZ, 0, 0);
    const b1 = this.addVertex(x0, y0 - thickness, maxZ, 1, 0);
    const b2 = this.addVertex(x1, y1 - thickness, maxZ, 1, 1);
    const b3 = this.addVertex(x1, y1 - thickness, minZ, 0, 1);

    this.addQuadOut(matIdx, i0, i1, i2, i3, 0, 1, 0);
    this.addQuadOut(matIdx, b0, b1, b2, b3, 0, -1, 0);
    this.addQuadOut(matIdx, i0, i3, b3, b0, 0, 0, -1);
    this.addQuadOut(matIdx, i1, i2, b2, b1, 0, 0, 1);
  }

  addCylinderLoft(
    matIdx: number,
    cx: number,
    cz: number,
    levels: readonly { readonly y: number; readonly r: number }[],
    sides: number,
    closedEnds = true,
  ): void {
    const rings: number[][] = [];
    for (let li = 0; li < levels.length; li += 1) {
      const lv = levels[li]!;
      const ring: number[] = [];
      for (let k = 0; k < sides; k += 1) {
        const a = (k / sides) * Math.PI * 2;
        ring.push(
          this.addVertex(
            cx + Math.cos(a) * lv.r,
            lv.y,
            cz + Math.sin(a) * lv.r,
            k / sides,
            li / Math.max(1, levels.length - 1),
          ),
        );
      }
      rings.push(ring);
    }

    for (let r = 0; r < rings.length - 1; r += 1) {
      const r0 = rings[r]!;
      const r1 = rings[r + 1]!;
      const yMid = (levels[r]!.y + levels[r + 1]!.y) * 0.5;
      for (let k = 0; k < sides; k += 1) {
        const next = (k + 1) % sides;
        const a = r0[k]!;
        const b = r0[next]!;
        const c = r1[next]!;
        const d = r1[k]!;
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
        this.addQuadOut(matIdx, a, b, c, d, qx - cx, qy - yMid, qz - cz);
      }
    }

    if (closedEnds && levels.length >= 2) {
      const first = rings[0]!;
      const cap0 = this.addVertex(cx, levels[0]!.y, cz, 0.5, 0.5);
      for (let k = 0; k < sides; k += 1) {
        const next = (k + 1) % sides;
        this.addTriOut(matIdx, cap0, first[k]!, first[next]!, 0, -1, 0);
      }
      const lastIdx = rings.length - 1;
      const last = rings[lastIdx]!;
      const cap1 = this.addVertex(cx, levels[lastIdx]!.y, cz, 0.5, 0.5);
      for (let k = 0; k < sides; k += 1) {
        const next = (k + 1) % sides;
        this.addTriOut(matIdx, cap1, last[k]!, last[next]!, 0, 1, 0);
      }
    }
  }

  getTotalTriangleCount(): number {
    let total = 0;
    for (const list of this.groups.values()) total += list.length / 3;
    return total;
  }

  toBabylonMesh(
    scene: Scene,
    name: string,
    materialOrMulti: Material,
  ): { mesh: Mesh; tris: number } {
    const merged: number[] = [];
    const specs: { matIdx: number; indexStart: number; indexCount: number }[] = [];
    for (const [matIdx, list] of [...this.groups.entries()].sort((a, b) => a[0] - b[0])) {
      if (list.length === 0) continue;
      specs.push({ matIdx, indexStart: merged.length, indexCount: list.length });
      for (const idx of list) merged.push(idx);
    }

    const normals = new Array<number>(this.positions.length).fill(0);
    VertexData.ComputeNormals(this.positions, merged, normals);

    const vd = new VertexData();
    vd.positions = this.positions;
    vd.normals = normals;
    vd.uvs = this.uvs;
    vd.indices = merged;

    const mesh = new Mesh(name, scene);
    vd.applyToMesh(mesh, false);
    mesh.material = materialOrMulti;
    if (materialOrMulti instanceof MultiMaterial) {
      mesh.subMeshes = [];
      const totalVerts = this.positions.length / 3;
      for (const s of specs) {
        new SubMesh(s.matIdx, 0, totalVerts, s.indexStart, s.indexCount, mesh);
      }
    }
    mesh.receiveShadows = true;
    return { mesh, tris: merged.length / 3 };
  }
}

/** Deterministic elevation sampler matching `chunk-seam-colliders.ts` for hub & crypt. */
export function sampleHubAndCryptGroundY(chunkId: string, x: number, z: number): number {
  if (chunkId === 'hub-last-hearth') {
    if (x >= 4 && x <= 14 && z >= 8 && z <= 16) {
      return -2.0 * clamp01((z - 8) / 8);
    }
    return 0;
  }

  if (chunkId === 'dungeon-crypt') {
    if (x >= 4 && x <= 14 && z >= 16 && z <= 20) {
      return -2.0 - 2.0 * clamp01((z - 16) / 4);
    }
    if (x >= 46 && x <= 56 && z >= 48 && z <= 62) {
      return -2.4 - 1.6 * clamp01((56 - x) / 10);
    }
    if (x >= 2 && x <= 27 && z >= 42 && z <= 74) {
      return -6.0;
    }
    if (x >= 2 && x <= 27 && z >= 34 && z <= 42) {
      return -4.0 - 2.0 * clamp01((z - 34) / 8);
    }
    if (x >= 27 && x <= 35 && z >= 42 && z <= 62) {
      return -4.0 - 2.0 * clamp01((35 - x) / 8);
    }
    return -4.0;
  }

  return 0;
}

// ---------- AC-ENV-SHRINE ----------

function buildShrineStoneGeometry(lod: EnvLodLevel): EnvGeoBuilder {
  const b = new EnvGeoBuilder();
  const sides = lod === 0 ? 12 : lod === 1 ? 8 : 6;

  // Stepped stone ring + fluted pedestal + carved ember basin
  b.addCylinderLoft(
    ENV_SLOT.STONE,
    0,
    0,
    [
      { y: 0.0, r: 0.72 },
      { y: 0.14, r: 0.68 },
      { y: 0.22, r: 0.54 },
      { y: 0.28, r: 0.26 },
      { y: 0.64, r: 0.22 },
      { y: 0.74, r: 0.44 },
      { y: 0.88, r: 0.48 },
      { y: 0.84, r: 0.36 },
      { y: 0.72, r: 0.28 },
    ],
    sides,
    true,
  );

  // 3 forged iron brazier crown tines around rim
  const tineCount = 3;
  for (let i = 0; i < tineCount; i += 1) {
    const ang = (i / tineCount) * Math.PI * 2;
    b.addBox(
      ENV_SLOT.IRON,
      Math.cos(ang) * 0.42,
      0.98,
      Math.sin(ang) * 0.42,
      0.045,
      0.16,
      0.045,
      0.5,
      ang,
    );
  }

  return b;
}

function buildShrineCoreGeometry(lod: EnvLodLevel): { coal: EnvGeoBuilder; flame: EnvGeoBuilder } {
  const sides = lod === 0 ? 10 : lod === 1 ? 6 : 4;
  const coal = new EnvGeoBuilder();
  coal.addCylinderLoft(
    ENV_SLOT.EMBER,
    0,
    0,
    [
      { y: 0.74, r: 0.28 },
      { y: 0.84, r: 0.24 },
      { y: 0.88, r: 0.08 },
    ],
    sides,
    true,
  );

  const flame = new EnvGeoBuilder();
  const blades = lod === 0 ? 4 : 2;
  for (let i = 0; i < blades; i += 1) {
    const a = (i / blades) * Math.PI;
    flame.addBox(ENV_SLOT.EMBER, 0, 1.08, 0, 0.12, 0.24, 0.018, 0.5, a);
  }
  return { coal, flame };
}

export function buildShrineMesh(
  scene: Scene,
  options: ShrineBuildOptions = {},
): ShrineVisualHandle {
  const lod = options.lodLevel ?? 0;
  const prefix = options.namePrefix ?? 'ac-env-shrine';
  const ownsMat = !options.sharedMaterials;
  const shared =
    options.sharedMaterials ?? createEnvSharedMaterials(scene, { namePrefix: `${prefix}-mat` });
  let lit = options.lit ?? false;

  const root = new TransformNode(`${prefix}-root`, scene);
  const stoneBuilt = buildShrineStoneGeometry(lod).toBabylonMesh(
    scene,
    `${prefix}-stone-lod${lod}`,
    shared.multiMaterial,
  );
  stoneBuilt.mesh.parent = root;

  const coreGeos = buildShrineCoreGeometry(lod);
  const coalMat = new PBRMaterial(`${prefix}-coal-mat`, scene);
  coalMat.albedoColor = Color3.FromHexString(ASHEN_PALETTE.iron900);
  coalMat.metallic = 0.2;
  coalMat.roughness = 0.6;
  coalMat.emissiveColor = Color3.FromHexString(ASHEN_PALETTE.ember500);

  const emberCoreMesh = coreGeos.coal.toBabylonMesh(
    scene,
    `${prefix}-coal-lod${lod}`,
    coalMat,
  ).mesh;
  emberCoreMesh.parent = root;

  const flameMat = new PBRMaterial(`${prefix}-flame-mat`, scene);
  flameMat.albedoColor = Color3.FromHexString(ASHEN_PALETTE.ember300);
  flameMat.emissiveColor = Color3.FromHexString(ASHEN_PALETTE.ember300);
  flameMat.emissiveIntensity = 2.6;
  flameMat.metallic = 0;
  flameMat.roughness = 0.4;
  flameMat.backFaceCulling = false;

  const flameBuilt = coreGeos.flame.toBabylonMesh(scene, `${prefix}-flame-lod${lod}`, flameMat);
  const flameMesh = flameBuilt.mesh;
  flameMesh.parent = root;
  flameMesh.isPickable = false;

  const applyLit = (nextLit: boolean): void => {
    lit = nextLit;
    flameMesh.isVisible = nextLit;
    coalMat.emissiveIntensity = nextLit ? 2.2 : 0.14;
  };
  applyLit(lit);

  const totalTris = stoneBuilt.tris + emberCoreMesh.getTotalIndices() / 3 + flameBuilt.tris;

  return {
    id: prefix,
    root,
    stoneMesh: stoneBuilt.mesh,
    emberCoreMesh,
    flameMesh,
    triangleCount: totalTris,
    isLit(): boolean {
      return lit;
    },
    setLit: applyLit,
    dispose(): void {
      if (!flameMesh.isDisposed()) flameMesh.dispose(false, false);
      if (!emberCoreMesh.isDisposed()) emberCoreMesh.dispose(false, false);
      if (!stoneBuilt.mesh.isDisposed()) stoneBuilt.mesh.dispose(false, false);
      coalMat.dispose(true, false);
      flameMat.dispose(true, false);
      if (!root.isDisposed()) root.dispose();
      if (ownsMat) shared.dispose();
    },
  };
}

export function createShrineVisual(
  ctx: EnvChunkBuildContext,
  shrineDef: ShrineDefinition,
  options: ShrineBuildOptions = {},
): ShrineVisualHandle | null {
  if (!ctx.scene || !ctx.root) {
    return null;
  }
  const handle = buildShrineMesh(ctx.scene, {
    lit: options.lit ?? shrineDef.startsUnlocked,
    lodLevel: options.lodLevel ?? 0,
    namePrefix: options.namePrefix ?? shrineDef.id,
    ...(options.sharedMaterials ? { sharedMaterials: options.sharedMaterials } : {}),
  });
  handle.root.parent = ctx.root;
  handle.root.position.set(shrineDef.position.x, shrineDef.position.y, shrineDef.position.z);
  handle.root.rotation.y = shrineDef.spawnFacingRad;

  ctx.trackMesh(handle.stoneMesh);
  ctx.trackMesh(handle.emberCoreMesh);
  ctx.trackMesh(handle.flameMesh);
  if (handle.emberCoreMesh.material) ctx.trackMaterial(handle.emberCoreMesh.material);
  if (handle.flameMesh.material) ctx.trackMaterial(handle.flameMesh.material);
  ctx.trackDisposable(() => handle.dispose());
  return handle;
}

// ---------- AC-ENV-GATES ----------

function buildGateGeometries(
  shortcutId: string,
  lod: EnvLodLevel,
): {
  readonly frame: EnvGeoBuilder;
  readonly portcullis: EnvGeoBuilder;
  readonly counterweight: EnvGeoBuilder | null;
  readonly yawRad: number;
  readonly centerX: number;
  readonly centerY: number;
  readonly centerZ: number;
} {
  const isVillage = shortcutId === 'shortcut-village-gate';
  const isLift = shortcutId === 'shortcut-crypt-lift';
  const yawRad = isVillage ? Math.PI / 2 : 0;
  const spanWidth = isVillage ? 10.0 : isLift ? 10.0 : 12.0;
  const halfSpan = spanWidth * 0.5;
  const openHalfW = 1.9;
  const archHeight = 3.8;

  const centerX = isLift ? 9.0 : isVillage ? 16.0 : 76.0;
  const centerY = isLift ? -4.0 : 0.0;
  const centerZ = isLift ? 20.0 : isVillage ? 2.0 : 30.0;

  const frame = new EnvGeoBuilder();
  const flankW = Math.max(0.4, (halfSpan - openHalfW) * 0.5);
  const flankCenter = openHalfW + flankW;
  // Flanking stone seam walls + heavy arch piers + lintel
  for (const sign of [-1, 1] as const) {
    frame.addBox(ENV_SLOT.STONE, sign * flankCenter, 1.9, 0, flankW, 1.9, 0.42);
    frame.addBox(
      ENV_SLOT.STONE,
      sign * (openHalfW + 0.35),
      archHeight * 0.52,
      0,
      0.42,
      archHeight * 0.52,
      0.58,
    );
    if (isLift) {
      // Counterweight tower pulley uprights
      frame.addBox(
        ENV_SLOT.IRON,
        sign * (openHalfW + 0.35),
        archHeight + 0.65,
        0,
        0.22,
        0.65,
        0.28,
      );
    }
  }
  frame.addBox(ENV_SLOT.STONE, 0, archHeight + 0.38, 0, openHalfW + 0.78, 0.42, 0.58);
  if (isLift) {
    frame.addBox(ENV_SLOT.IRON, 0, archHeight + 1.15, 0, openHalfW + 0.6, 0.14, 0.22);
  }

  // Wrought-iron portcullis bars
  const portcullis = new EnvGeoBuilder();
  const barCount = lod === 0 ? 7 : lod === 1 ? 5 : 3;
  for (let i = 0; i < barCount; i += 1) {
    const u = barCount > 1 ? i / (barCount - 1) : 0.5;
    const x = lerp(-openHalfW + 0.2, openHalfW - 0.2, u);
    portcullis.addBox(ENV_SLOT.IRON, x, 1.8, 0, 0.06, 1.75, 0.06);
  }
  const crossBars = lod === 2 ? 2 : 3;
  for (let r = 0; r < crossBars; r += 1) {
    const y = 0.55 + r * 1.2;
    portcullis.addBox(ENV_SLOT.IRON, 0, y, 0, openHalfW - 0.08, 0.07, 0.08);
  }

  let counterweight: EnvGeoBuilder | null = null;
  if (isLift) {
    counterweight = new EnvGeoBuilder();
    for (const sign of [-1, 1] as const) {
      counterweight.addBox(ENV_SLOT.STONE, sign * (openHalfW + 0.85), 2.4, 0, 0.28, 0.45, 0.28);
      counterweight.addBox(ENV_SLOT.IRON, sign * (openHalfW + 0.85), 3.3, 0, 0.04, 0.7, 0.04);
    }
  }

  return { frame, portcullis, counterweight, yawRad, centerX, centerY, centerZ };
}

export function buildShortcutGateMesh(
  scene: Scene,
  shortcutDef: ShortcutDefinition,
  options: GateBuildOptions = {},
): ShortcutGateVisualHandle {
  const lod = options.lodLevel ?? 0;
  const prefix = options.namePrefix ?? shortcutDef.id;
  const ownsMat = !options.sharedMaterials;
  const shared =
    options.sharedMaterials ?? createEnvSharedMaterials(scene, { namePrefix: `${prefix}-mat` });
  let open = options.open ?? false;

  const geos = buildGateGeometries(shortcutDef.id, lod);
  const root = new TransformNode(`${prefix}-root`, scene);
  root.position.set(geos.centerX, geos.centerY, geos.centerZ);
  root.rotation.y = geos.yawRad;

  const frameBuilt = geos.frame.toBabylonMesh(
    scene,
    `${prefix}-frame-lod${lod}`,
    shared.multiMaterial,
  );
  frameBuilt.mesh.parent = root;

  const gateBuilt = geos.portcullis.toBabylonMesh(
    scene,
    `${prefix}-portcullis-lod${lod}`,
    shared.multiMaterial,
  );
  gateBuilt.mesh.parent = root;

  let cwBuilt: { mesh: Mesh; tris: number } | null = null;
  if (geos.counterweight) {
    cwBuilt = geos.counterweight.toBabylonMesh(
      scene,
      `${prefix}-counterweight-lod${lod}`,
      shared.multiMaterial,
    );
    cwBuilt.mesh.parent = root;
  }

  const applyOpen = (nextOpen: boolean): void => {
    open = nextOpen;
    gateBuilt.mesh.position.y = nextOpen ? 3.1 : 0;
    if (cwBuilt) {
      cwBuilt.mesh.position.y = nextOpen ? -1.4 : 0;
    }
  };
  applyOpen(open);

  const totalTris = frameBuilt.tris + gateBuilt.tris + (cwBuilt?.tris ?? 0);

  return {
    id: shortcutDef.id,
    root,
    frameMesh: frameBuilt.mesh,
    movingGateMesh: gateBuilt.mesh,
    counterweightMesh: cwBuilt?.mesh ?? null,
    triangleCount: totalTris,
    isGateOpen(): boolean {
      return open;
    },
    setGateOpen: applyOpen,
    dispose(): void {
      if (cwBuilt && !cwBuilt.mesh.isDisposed()) cwBuilt.mesh.dispose(false, false);
      if (!gateBuilt.mesh.isDisposed()) gateBuilt.mesh.dispose(false, false);
      if (!frameBuilt.mesh.isDisposed()) frameBuilt.mesh.dispose(false, false);
      if (!root.isDisposed()) root.dispose();
      if (ownsMat) shared.dispose();
    },
  };
}

export function createShortcutGateVisual(
  ctx: EnvChunkBuildContext,
  shortcutDef: ShortcutDefinition,
  options: GateBuildOptions = {},
): ShortcutGateVisualHandle | null {
  if (!ctx.scene || !ctx.root) {
    return null;
  }
  const handle = buildShortcutGateMesh(ctx.scene, shortcutDef, options);
  handle.root.parent = ctx.root;
  ctx.trackMesh(handle.frameMesh);
  ctx.trackMesh(handle.movingGateMesh);
  if (handle.counterweightMesh) ctx.trackMesh(handle.counterweightMesh);
  ctx.trackDisposable(() => handle.dispose());
  return handle;
}

// ---------- AC-ENV-CRYPT Modular Vault Arch ----------

function buildCryptArchModuleGeo(lod: EnvLodLevel): EnvGeoBuilder {
  const b = new EnvGeoBuilder();
  const halfW = 4.6;
  const springY = 3.2;
  const peakY = 5.4;
  const archSteps = lod === 0 ? 8 : lod === 1 ? 5 : 3;

  // Two carved stone piers
  for (const sign of [-1, 1] as const) {
    b.addBox(ENV_SLOT.STONE, sign * halfW, 0.25, 0, 0.65, 0.25, 0.65);
    b.addBox(ENV_SLOT.STONE, sign * halfW, springY * 0.5, 0, 0.48, springY * 0.5, 0.48);
    b.addBox(ENV_SLOT.STONE, sign * halfW, springY + 0.15, 0, 0.6, 0.18, 0.6);
  }

  // Pointed gothic rib arch segments
  for (let i = 0; i < archSteps; i += 1) {
    const t0 = i / archSteps;
    const t1 = (i + 1) / archSteps;
    const tm = (t0 + t1) * 0.5;
    for (const sign of [-1, 1] as const) {
      const x = sign * lerp(halfW, 0.18, tm);
      const y = lerp(springY, peakY, Math.sin(tm * Math.PI * 0.5));
      const dx = halfW / archSteps;
      b.addBox(ENV_SLOT.STONE, x, y, 0, dx * 0.65, 0.34, 0.46);
    }
  }
  return b;
}

// ---------- Hub Chunk Builder (`hub-last-hearth`) ----------

function buildHubArchitectureGeo(): EnvGeoBuilder {
  const b = new EnvGeoBuilder();

  // Walkable floor slabs matching `chunk-seam-colliders.ts` exactly
  b.addBox(ENV_SLOT.STONE, -6, -0.25, 0, 10, 0.25, 16); // west [-16..4, -16..16]
  b.addBox(ENV_SLOT.STONE, 15, -0.25, 0, 1, 0.25, 16); // east [14..16, -16..16]
  b.addBox(ENV_SLOT.STONE, 9, -0.25, -4, 5, 0.25, 12); // south [4..14, -16..8]

  // Crypt descent ramp + stair treads [x: 4..14, z: 8..16, y: 0 -> -2.0]
  b.addRampSlab(ENV_SLOT.STONE, 4, 14, 8, 0, 16, -2.0, 0.8);
  for (let s = 0; s < 8; s += 1) {
    const zMid = 8.5 + s;
    const yTop = -2.0 * ((s + 0.5) / 8);
    b.addBox(ENV_SLOT.STONE, 9, yTop - 0.08, zMid, 4.9, 0.1, 0.48);
  }
  // Stair balustrades
  b.addBox(ENV_SLOT.STONE, 3.7, -0.2, 12, 0.35, 1.4, 4.0);
  b.addBox(ENV_SLOT.STONE, 14.3, -0.2, 12, 0.35, 1.4, 4.0);

  // Central Hearth Dais ring (r = 3.2m around shrine-hearth at 0,0,0)
  b.addCylinderLoft(
    ENV_SLOT.STONE,
    0,
    0,
    [
      { y: -0.05, r: 3.4 },
      { y: 0.04, r: 3.1 },
    ],
    16,
    true,
  );

  // Sanctuary perimeter walls with seam openings (east z=-3..7, north x=4..14)
  b.addBox(ENV_SLOT.STONE, -16, 2.2, 0, 0.45, 2.4, 16); // west
  b.addBox(ENV_SLOT.STONE, 0, 2.2, -16, 16, 2.4, 0.45); // south
  b.addBox(ENV_SLOT.STONE, 16, 2.2, -9.5, 0.45, 2.4, 6.5); // east south wing
  b.addBox(ENV_SLOT.STONE, 16, 2.2, 11.5, 0.45, 2.4, 4.5); // east north wing
  b.addBox(ENV_SLOT.STONE, -6, 2.0, 16, 10, 2.6, 0.45); // north west wing
  b.addBox(ENV_SLOT.STONE, 15, 2.0, 16, 1, 2.6, 0.45); // north east stub

  // Sanctuary buttress piers around courtyard
  const piers: readonly [number, number][] = [
    [-11, -11],
    [11, -11],
    [-11, 11],
    [-15.2, 0],
    [0, -15.2],
  ];
  for (const [px, pz] of piers) {
    b.addBox(ENV_SLOT.STONE, px, 2.4, pz, 0.6, 2.4, 0.6);
    b.addBox(ENV_SLOT.STONE, px, 4.9, pz, 0.72, 0.2, 0.72);
  }

  // `landmark-hearth-forge` beside npc-smith (pos: {x: 5, y: 1, z: -2})
  b.addBox(ENV_SLOT.STONE, 5.2, 0.5, -2.0, 0.95, 0.55, 0.85);
  b.addBox(ENV_SLOT.STONE, 5.75, 1.8, -2.0, 0.42, 1.8, 0.7); // chimney hood
  b.addBox(ENV_SLOT.EMBER, 5.05, 1.04, -2.0, 0.48, 0.08, 0.44); // glowing forge coals
  // Anvil + oak stump beside forge
  b.addCylinderLoft(
    ENV_SLOT.WOOD,
    3.6,
    -2.5,
    [
      { y: 0, r: 0.28 },
      { y: 0.52, r: 0.25 },
    ],
    8,
    true,
  );
  b.addBox(ENV_SLOT.IRON, 3.6, 0.68, -2.5, 0.34, 0.14, 0.18);

  return b;
}

export function createHubChunkBuilder(): EnvChunkSceneBuilder {
  return async (ctx: EnvChunkBuildContext): Promise<void> => {
    await ctx.yieldAsync();
    if (ctx.token.cancelled || !ctx.scene || !ctx.root) {
      return;
    }

    const { scene, root } = ctx;
    const bundle = loadValidatedData().bundle;
    const sharedEnv = createEnvSharedMaterials(scene, {
      textureSize: 128,
      seed: 7100,
      namePrefix: `${ctx.chunk.id}-env`,
    });
    for (const m of sharedEnv.materials) ctx.trackMaterial(m);
    for (const t of sharedEnv.textures) ctx.trackTexture(t);
    ctx.trackMaterial(sharedEnv.multiMaterial);

    const archBuilt = buildHubArchitectureGeo().toBabylonMesh(
      scene,
      `${ctx.chunk.id}-sanctuary`,
      sharedEnv.multiMaterial,
    );
    archBuilt.mesh.parent = root;
    ctx.trackMesh(archBuilt.mesh);

    await ctx.yieldAsync();
    if (ctx.token.cancelled) return;

    // Central shrine-hearth at (0,0,0)
    const shrineHearth = bundle.region.shrines.find((s) => s.id === 'shrine-hearth');
    if (shrineHearth) {
      createShrineVisual(ctx, shrineHearth, {
        lit: true,
        sharedMaterials: sharedEnv,
      });
    }

    // Exact 3 masked hub NPCs from npcs.json
    const sharedNpcMat = createNpcMaterialSet(scene, {
      textureSize: 128,
      namePrefix: `${ctx.chunk.id}-npc-shared`,
    });
    for (const m of sharedNpcMat.materials) ctx.trackMaterial(m);
    for (const t of sharedNpcMat.textures) ctx.trackTexture(t);
    ctx.trackMaterial(sharedNpcMat.multiMaterial);

    for (const npcDef of bundle.npcs.npcs) {
      if (npcDef.chunkId !== ctx.chunk.id) continue;
      const npc = buildNpcAsset(npcDef.id, scene, 0, sharedNpcMat);
      npc.root.parent = root;
      npc.root.position.set(npcDef.position.x, npcDef.position.y, npcDef.position.z);
      npc.root.rotation.y = Math.atan2(-npcDef.position.x, -npcDef.position.z);
      ctx.trackMesh(npc.mesh);
      ctx.trackDisposable(() => npc.dispose());
    }

    // <= 2 unshadowed warm PointLights (no ShadowGenerator)
    const hearthLight = ctx.trackLight(
      new PointLight(`${ctx.chunk.id}-hearth-light`, new Vector3(0, 2.2, 0), scene),
    );
    hearthLight.diffuse = Color3.FromHexString(ASHEN_PALETTE.ember300);
    hearthLight.intensity = 18;
    hearthLight.range = 18;

    const forgeLight = ctx.trackLight(
      new PointLight(`${ctx.chunk.id}-forge-light`, new Vector3(5.0, 1.8, -2.0), scene),
    );
    forgeLight.diffuse = Color3.FromHexString(ASHEN_PALETTE.ember500);
    forgeLight.intensity = 12;
    forgeLight.range = 14;
  };
}

// ---------- Crypt Chunk Builder (`dungeon-crypt`) ----------

function buildCryptFloorsAndWallsGeo(): EnvGeoBuilder {
  const b = new EnvGeoBuilder();

  // Exact upper/lower slabs matching `chunk-seam-colliders.ts`
  b.addBox(ENV_SLOT.STONE, -6, -4.25, 18, 10, 0.25, 2); // [-16..4, 16..20]
  b.addBox(ENV_SLOT.STONE, 35, -4.25, 18, 21, 0.25, 2); // [14..56, 16..20]
  b.addRampSlab(ENV_SLOT.STONE, 4, 14, 16, -2.0, 20, -4.0, 0.8); // lift seam ramp
  b.addBox(ENV_SLOT.STONE, 15, -4.25, 27, 31, 0.25, 7); // [-16..46, 20..34]
  b.addBox(ENV_SLOT.STONE, 51, -4.25, 34, 5, 0.25, 14); // [46..56, 20..48]
  b.addBox(ENV_SLOT.STONE, 51, -4.25, 70, 5, 0.25, 8); // [46..56, 62..78]
  b.addRampSlabX(ENV_SLOT.STONE, 56, -2.4, 46, -4.0, 48, 62, 0.8); // chapel seam ramp
  b.addBox(ENV_SLOT.STONE, 40.5, -4.25, 56, 5.5, 0.25, 22); // [35..46, 34..78]
  b.addBox(ENV_SLOT.STONE, 31, -4.25, 38, 4, 0.25, 4); // [27..35, 34..42]
  b.addBox(ENV_SLOT.STONE, 31, -4.25, 70, 4, 0.25, 8); // [27..35, 62..78]
  b.addBox(ENV_SLOT.STONE, -7, -4.25, 56, 9, 0.25, 22); // [-16..2, 34..78]
  b.addBox(ENV_SLOT.STONE, 14.5, -4.25, 76, 12.5, 0.25, 2); // [2..27, 74..78]

  // Lower Boss Hall & Arena floor [x: 2..27, z: 42..74, y: -6.0]
  b.addBox(ENV_SLOT.STONE, 14.5, -6.25, 58, 12.5, 0.25, 16);

  // North & East descent ramps + stair reliefs into Boss Arena
  b.addRampSlab(ENV_SLOT.STONE, 2, 27, 34, -4.0, 42, -6.0, 0.8);
  b.addRampSlabX(ENV_SLOT.STONE, 35, -4.0, 27, -6.0, 42, 62, 0.8);
  for (let s = 0; s < 6; s += 1) {
    const zMid = 34.7 + s * 1.3;
    const yTop = -4.0 - 2.0 * ((s + 0.5) / 6);
    b.addBox(ENV_SLOT.STONE, 14.5, yTop - 0.08, zMid, 12.2, 0.1, 0.55);
  }

  // Perimeter Crypt Walls matching collider openings (south x=4..14, east z=48..62)
  b.addBox(ENV_SLOT.STONE, -16, -2.5, 47, 0.45, 4.5, 31); // west
  b.addBox(ENV_SLOT.STONE, 20, -2.5, 78, 36, 4.5, 0.45); // north
  b.addBox(ENV_SLOT.STONE, -6, -2.5, 16, 10, 4.5, 0.45); // south west
  b.addBox(ENV_SLOT.STONE, 35, -2.5, 16, 21, 4.5, 0.45); // south east
  b.addBox(ENV_SLOT.STONE, 56, -2.5, 32, 0.45, 4.5, 16); // east south
  b.addBox(ENV_SLOT.STONE, 56, -2.5, 70, 0.45, 4.5, 8); // east north

  // Circular 11m Boss Arena Dais (center: [16, -6, 58], radiusM: 11) + glowing curse/ember rim
  b.addCylinderLoft(
    ENV_SLOT.STONE,
    16,
    58,
    [
      { y: -6.06, r: 11.4 },
      { y: -5.99, r: 11.0 },
    ],
    24,
    true,
  );
  // Perimeter Arena Rune Rim Markers + 8 Shattered Crypt Obelisks at r = 11.35m
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const ox = 16 + Math.cos(a) * 11.35;
    const oz = 58 + Math.sin(a) * 11.35;
    b.addBox(ENV_SLOT.STONE, ox, -4.4, oz, 0.48, 1.65, 0.48, 0.3, a);
    b.addBox(ENV_SLOT.VEIL, ox, -4.9, oz, 0.52, 0.14, 0.52, 0.3, a);
  }

  // `pickup-crypt-balm` stone altar plinth at (34, -4, 46)
  b.addBox(ENV_SLOT.STONE, 34, -3.55, 46, 0.55, 0.45, 0.55);
  b.addBox(ENV_SLOT.EMBER, 34, -3.02, 46, 0.22, 0.08, 0.22);

  // Broken crypt sarcophagi along outer antechamber wall (outside nav corridor)
  for (const sx of [24, 34, 44]) {
    b.addBox(ENV_SLOT.STONE, sx, -3.55, 22.5, 0.95, 0.45, 0.55);
    b.addBox(ENV_SLOT.STONE, sx + 0.1, -3.04, 22.6, 0.85, 0.1, 0.48, 0.3, 0.08);
  }

  return b;
}

export function createCryptChunkBuilder(): EnvChunkSceneBuilder {
  return async (ctx: EnvChunkBuildContext): Promise<void> => {
    await ctx.yieldAsync();
    if (ctx.token.cancelled || !ctx.scene || !ctx.root) {
      return;
    }

    const { scene, root } = ctx;
    const bundle = loadValidatedData().bundle;
    const sharedEnv = createEnvSharedMaterials(scene, {
      textureSize: 128,
      seed: 7700,
      namePrefix: `${ctx.chunk.id}-env`,
    });
    for (const m of sharedEnv.materials) ctx.trackMaterial(m);
    for (const t of sharedEnv.textures) ctx.trackTexture(t);
    ctx.trackMaterial(sharedEnv.multiMaterial);

    const floorWallBuilt = buildCryptFloorsAndWallsGeo().toBabylonMesh(
      scene,
      `${ctx.chunk.id}-floors-arena`,
      sharedEnv.multiMaterial,
    );
    floorWallBuilt.mesh.parent = root;
    ctx.trackMesh(floorWallBuilt.mesh);

    await ctx.yieldAsync();
    if (ctx.token.cancelled) return;

    // Vaulted Crypt Arches (`AC-ENV-CRYPT`) along nave & boss hall approach
    const archPositions: readonly { x: number; y: number; z: number; rotY: number }[] = [
      { x: 42, y: -4, z: 40, rotY: 0 },
      { x: 42, y: -4, z: 54, rotY: 0 },
      { x: 16, y: -4, z: 32, rotY: 0 },
      { x: 9, y: -4, z: 24, rotY: 0 },
    ];
    for (let i = 0; i < archPositions.length; i += 1) {
      const ap = archPositions[i]!;
      const arch = buildCryptArchModuleGeo(0).toBabylonMesh(
        scene,
        `${ctx.chunk.id}-vault-arch-${i}`,
        sharedEnv.multiMaterial,
      );
      arch.mesh.parent = root;
      arch.mesh.position.set(ap.x, ap.y, ap.z);
      arch.mesh.rotation.y = ap.rotY;
      ctx.trackMesh(arch.mesh);
    }

    // `shrine-crypt` at (42, -4, 54)
    const shrineCrypt = bundle.region.shrines.find((s) => s.id === 'shrine-crypt');
    if (shrineCrypt) {
      createShrineVisual(ctx, shrineCrypt, {
        lit: shrineCrypt.startsUnlocked,
        sharedMaterials: sharedEnv,
      });
    }

    // `shortcut-crypt-lift` counterweight gate at (9, -4, 20)
    const cryptLift = bundle.region.shortcuts.find((s) => s.id === 'shortcut-crypt-lift');
    if (cryptLift) {
      createShortcutGateVisual(ctx, cryptLift, {
        open: false,
        sharedMaterials: sharedEnv,
      });
    }

    // <= 2 unshadowed PointLights (no ShadowGenerator)
    const arenaLight = ctx.trackLight(
      new PointLight(`${ctx.chunk.id}-arena-light`, new Vector3(16, -1.5, 58), scene),
    );
    arenaLight.diffuse = Color3.FromHexString(ASHEN_PALETTE.veil500);
    arenaLight.intensity = 24;
    arenaLight.range = 24;

    const shrineLight = ctx.trackLight(
      new PointLight(`${ctx.chunk.id}-shrine-light`, new Vector3(42, -2.0, 54), scene),
    );
    shrineLight.diffuse = Color3.FromHexString(ASHEN_PALETTE.ember500);
    shrineLight.intensity = 14;
    shrineLight.range = 16;
  };
}

export function getEnvModuleBudgetStats(): readonly EnvModuleBudgetEntry[] {
  const shrineTris: readonly [number, number, number] = [
    buildShrineStoneGeometry(0).getTotalTriangleCount() +
      buildShrineCoreGeometry(0).coal.getTotalTriangleCount() +
      buildShrineCoreGeometry(0).flame.getTotalTriangleCount(),
    buildShrineStoneGeometry(1).getTotalTriangleCount() +
      buildShrineCoreGeometry(1).coal.getTotalTriangleCount() +
      buildShrineCoreGeometry(1).flame.getTotalTriangleCount(),
    buildShrineStoneGeometry(2).getTotalTriangleCount() +
      buildShrineCoreGeometry(2).coal.getTotalTriangleCount() +
      buildShrineCoreGeometry(2).flame.getTotalTriangleCount(),
  ];

  const gateCount = (lod: EnvLodLevel): number => {
    const g = buildGateGeometries('shortcut-crypt-lift', lod);
    return (
      g.frame.getTotalTriangleCount() +
      g.portcullis.getTotalTriangleCount() +
      (g.counterweight?.getTotalTriangleCount() ?? 0)
    );
  };
  const gateTris: readonly [number, number, number] = [gateCount(0), gateCount(1), gateCount(2)];

  const cryptTris: readonly [number, number, number] = [
    buildCryptArchModuleGeo(0).getTotalTriangleCount(),
    buildCryptArchModuleGeo(1).getTotalTriangleCount(),
    buildCryptArchModuleGeo(2).getTotalTriangleCount(),
  ];

  return [
    {
      assetId: 'AC-ENV-SHRINE',
      budgets: SHRINE_LOD_BUDGETS,
      triangleCounts: shrineTris,
      withinBudget:
        shrineTris[0] <= SHRINE_LOD_BUDGETS[0] &&
        shrineTris[1] <= SHRINE_LOD_BUDGETS[1] &&
        shrineTris[2] <= SHRINE_LOD_BUDGETS[2],
    },
    {
      assetId: 'AC-ENV-GATES',
      budgets: GATE_LOD_BUDGETS,
      triangleCounts: gateTris,
      withinBudget:
        gateTris[0] <= GATE_LOD_BUDGETS[0] &&
        gateTris[1] <= GATE_LOD_BUDGETS[1] &&
        gateTris[2] <= GATE_LOD_BUDGETS[2],
    },
    {
      assetId: 'AC-ENV-CRYPT',
      budgets: CRYPT_MODULE_LOD_BUDGETS,
      triangleCounts: cryptTris,
      withinBudget:
        cryptTris[0] <= CRYPT_MODULE_LOD_BUDGETS[0] &&
        cryptTris[1] <= CRYPT_MODULE_LOD_BUDGETS[1] &&
        cryptTris[2] <= CRYPT_MODULE_LOD_BUDGETS[2],
    },
  ];
}
