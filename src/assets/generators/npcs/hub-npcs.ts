import { Constants } from '@babylonjs/core/Engines/constants';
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
import { loadValidatedData } from '../../../data';
import { ASHEN_PALETTE, periodicFbm, periodicVoronoi } from '../../materials/procedural-pbr';

export type HubNpcId = 'npc-keeper' | 'npc-smith' | 'npc-archivist';
export type NpcAssetId = 'AC-NPC-KEEPER' | 'AC-NPC-SMITH' | 'AC-NPC-ARCHIVIST';
export type NpcLodLevel = 0 | 1 | 2;

export const NPC_LOD_TRIANGLE_BUDGETS: readonly [number, number, number] = [12000, 5000, 2000];

export interface NpcSpec {
  readonly npcId: HubNpcId;
  readonly assetId: NpcAssetId;
  readonly heightM: number;
  readonly seed: number;
}

export const HUB_NPC_SPECS: Readonly<Record<HubNpcId, NpcSpec>> = {
  'npc-keeper': {
    npcId: 'npc-keeper',
    assetId: 'AC-NPC-KEEPER',
    heightM: 1.75,
    seed: 4001,
  },
  'npc-smith': {
    npcId: 'npc-smith',
    assetId: 'AC-NPC-SMITH',
    heightM: 1.85,
    seed: 4002,
  },
  'npc-archivist': {
    npcId: 'npc-archivist',
    assetId: 'AC-NPC-ARCHIVIST',
    heightM: 1.7,
    seed: 4003,
  },
};

export const NPC_MAT_SLOT = {
  IRON: 0,
  LEATHER: 1,
  CLOTH: 2,
  VISOR: 3,
  EMBER: 4,
  TRIM: 5,
} as const;

export interface NpcMaterialSet {
  readonly multiMaterial: MultiMaterial;
  readonly materials: readonly PBRMaterial[];
  readonly textures: readonly RawTexture[];
  dispose(): void;
}

export interface GeneratedNpcAsset {
  readonly id: HubNpcId;
  readonly assetId: NpcAssetId;
  readonly heightM: number;
  readonly lodLevel: NpcLodLevel;
  readonly root: TransformNode;
  readonly mesh: Mesh;
  readonly materials: readonly PBRMaterial[];
  readonly textures: readonly RawTexture[];
  readonly triangleCount: number;
  dispose(): void;
}

export interface NpcBudgetEntry {
  readonly npcId: HubNpcId;
  readonly assetId: NpcAssetId;
  readonly heightM: number;
  readonly lodBudgets: readonly [number, number, number];
  readonly triangleCounts: readonly [number, number, number];
  readonly withinBudget: boolean;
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

function generateNpcMaps(
  slot: 'iron' | 'leather' | 'cloth' | 'visor' | 'ember' | 'trim',
  size: number,
  seed: number,
): { albedo: Uint8Array; normal: Uint8Array; orm: Uint8Array; emissive: Uint8Array | null } {
  const count = size * size;
  const albedo = new Uint8Array(count * 4);
  const orm = new Uint8Array(count * 4);
  const heights = new Float32Array(count);
  const emissive = slot === 'ember' ? new Uint8Array(count * 4) : null;

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const px = y * size + x;
      const fbm = periodicFbm(u, v, 6, 3, seed);
      const vor = periodicVoronoi(u, v, 10, seed + 31);

      if (slot === 'iron') {
        const w = clamp01(fbm * 0.65 + vor.edge * 0.35);
        writeRgba(albedo, px, lerp(28, 66, w), lerp(31, 70, w), lerp(35, 75, w));
        writeRgba(
          orm,
          px,
          lerp(0.76, 1, vor.edge) * 255,
          lerp(0.38, 0.62, 1 - fbm) * 255,
          0.88 * 255,
        );
        heights[px] = 0.5 + (fbm - 0.5) * 0.3;
      } else if (slot === 'leather') {
        const crease = clamp01(1 - vor.edge * 5);
        const tone = clamp01(fbm * 0.7 - crease * 0.3);
        writeRgba(albedo, px, lerp(28, 58, tone), lerp(21, 43, tone), lerp(18, 35, tone));
        writeRgba(orm, px, lerp(0.74, 1, 1 - crease * 0.5) * 255, lerp(0.68, 0.88, fbm) * 255, 0);
        heights[px] = 0.5 + (fbm - 0.5) * 0.25 - crease * 0.35;
      } else if (slot === 'cloth') {
        const weave =
          (Math.sin(u * Math.PI * 2 * 36) * 0.25 + Math.sin(v * Math.PI * 2 * 36) * 0.25 + 0.5) *
            0.3 +
          fbm * 0.7;
        writeRgba(albedo, px, lerp(34, 72, weave), lerp(38, 76, weave), lerp(42, 82, weave));
        writeRgba(orm, px, lerp(0.78, 1, weave) * 255, lerp(0.84, 0.97, 1 - weave * 0.25) * 255, 0);
        heights[px] = 0.5 + (fbm - 0.5) * 0.3;
      } else if (slot === 'visor') {
        writeRgba(albedo, px, 10 + fbm * 3, 12 + fbm * 3, 14 + fbm * 4);
        writeRgba(orm, px, 220, 0.75 * 255, 0.15 * 255);
        heights[px] = 0.5;
      } else if (slot === 'ember') {
        const pulse = 0.7 + 0.3 * fbm;
        writeRgba(albedo, px, 210 * pulse, 125 * pulse, 58 * pulse);
        writeRgba(orm, px, 240, 0.35 * 255, 0.1 * 255);
        heights[px] = 0.5 + fbm * 0.3;
        if (emissive) {
          writeRgba(emissive, px, 232 * pulse, 161 * pulse, 95 * pulse);
        }
      } else {
        // Bone / tarnished brass scroll & clasp trim
        writeRgba(albedo, px, lerp(118, 178, fbm), lerp(98, 148, fbm), lerp(64, 102, fbm));
        writeRgba(orm, px, 230, lerp(0.42, 0.68, 1 - fbm) * 255, lerp(0.45, 0.75, fbm) * 255);
        heights[px] = 0.5 + (fbm - 0.5) * 0.25;
      }
    }
  }

  return {
    albedo,
    normal: heightToNormalRgba(heights, size, slot === 'visor' ? 0.4 : 2.1),
    orm,
    emissive,
  };
}

export function createNpcMaterialSet(
  scene: Scene,
  options: {
    readonly textureSize?: 128 | 256;
    readonly seed?: number;
    readonly namePrefix?: string;
  } = {},
): NpcMaterialSet {
  const size = options.textureSize ?? 128;
  const seed = options.seed ?? 4000;
  const prefix = options.namePrefix ?? 'ac-npc-shared';
  const textures: RawTexture[] = [];
  const materials: PBRMaterial[] = [];

  const slots: readonly ('iron' | 'leather' | 'cloth' | 'visor' | 'ember' | 'trim')[] = [
    'iron',
    'leather',
    'cloth',
    'visor',
    'ember',
    'trim',
  ];

  for (let i = 0; i < slots.length; i += 1) {
    const slot = slots[i]!;
    const texSize = slot === 'visor' ? Math.min(size, 64) : size;
    const maps = generateNpcMaps(slot, texSize, seed + i * 53);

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

    const mat = new PBRMaterial(`${prefix}-mat-${slot}`, scene);
    mat.albedoColor =
      slot === 'visor' ? Color3.FromHexString(ASHEN_PALETTE.ink950) : Color3.White();
    mat.albedoTexture = albedoTex;
    mat.bumpTexture = normalTex;
    mat.bumpTexture.level = 0.7;
    mat.metallic = 1.0;
    mat.roughness = 1.0;
    mat.metallicTexture = ormTex;
    mat.useRoughnessFromMetallicTextureAlpha = false;
    mat.useRoughnessFromMetallicTextureGreen = true;
    mat.useMetallnessFromMetallicTextureBlue = true;
    mat.useAmbientOcclusionFromMetallicTextureRed = true;
    mat.ambientTextureStrength = 0.42;
    mat.environmentIntensity = 0.75;
    mat.backFaceCulling = slot !== 'cloth';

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
      mat.emissiveColor = Color3.FromHexString(ASHEN_PALETTE.ember300);
      mat.emissiveTexture = emTex;
      mat.emissiveIntensity = 2.0;
    }

    materials.push(mat);
  }

  const multiMaterial = new MultiMaterial(`${prefix}-multi`, scene);
  multiMaterial.subMaterials = materials;

  return {
    multiMaterial,
    materials,
    textures,
    dispose(): void {
      multiMaterial.dispose(false, false);
      for (const m of materials) m.dispose(true, false);
      for (const t of textures) t.dispose();
    },
  };
}

interface Pt {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly u: number;
  readonly v: number;
}

class NpcGeoBuilder {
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

  addLoft(matIdx: number, rings: readonly (readonly Pt[])[], closedEnds = true): void {
    if (rings.length < 2) return;
    const ringIdxs: number[][] = [];
    const centers: { x: number; y: number; z: number }[] = [];

    for (const ring of rings) {
      const idxs: number[] = [];
      let cx = 0;
      let cy = 0;
      let cz = 0;
      for (const p of ring) {
        idxs.push(this.addVertex(p.x, p.y, p.z, p.u, p.v));
        cx += p.x;
        cy += p.y;
        cz += p.z;
      }
      const inv = ring.length > 0 ? 1 / ring.length : 1;
      ringIdxs.push(idxs);
      centers.push({ x: cx * inv, y: cy * inv, z: cz * inv });
    }

    for (let r = 0; r < ringIdxs.length - 1; r += 1) {
      const r0 = ringIdxs[r];
      const r1 = ringIdxs[r + 1];
      const c0 = centers[r];
      const c1 = centers[r + 1];
      if (!r0 || !r1 || !c0 || !c1 || r0.length !== r1.length) continue;
      const mx = (c0.x + c1.x) * 0.5;
      const my = (c0.y + c1.y) * 0.5;
      const mz = (c0.z + c1.z) * 0.5;
      const n = r0.length;
      for (let i = 0; i < n; i += 1) {
        const next = (i + 1) % n;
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
        this.addQuadOut(matIdx, a, b, c, d, qx - mx, qy - my, qz - mz);
      }
    }

    if (closedEnds) {
      const first = ringIdxs[0];
      const c0 = centers[0];
      const c1 = centers[1];
      if (first && c0 && c1) {
        const cap0 = this.addVertex(c0.x, c0.y, c0.z, 0.5, 0.5);
        for (let i = 0; i < first.length; i += 1) {
          const next = (i + 1) % first.length;
          this.addTriOut(
            matIdx,
            cap0,
            first[i] ?? 0,
            first[next] ?? 0,
            c0.x - c1.x,
            c0.y - c1.y,
            c0.z - c1.z,
          );
        }
      }
      const lastI = ringIdxs.length - 1;
      const last = ringIdxs[lastI];
      const cL = centers[lastI];
      const cP = centers[lastI - 1];
      if (last && cL && cP) {
        const cap1 = this.addVertex(cL.x, cL.y, cL.z, 0.5, 0.5);
        for (let i = 0; i < last.length; i += 1) {
          const next = (i + 1) % last.length;
          this.addTriOut(
            matIdx,
            cap1,
            last[i] ?? 0,
            last[next] ?? 0,
            cL.x - cP.x,
            cL.y - cP.y,
            cL.z - cP.z,
          );
        }
      }
    }
  }

  addBoxPlate(
    matIdx: number,
    cx: number,
    cy: number,
    cz: number,
    hx: number,
    hy: number,
    hz: number,
    tiltX = 0,
    tiltZ = 0,
  ): void {
    const cosX = Math.cos(tiltX);
    const sinX = Math.sin(tiltX);
    const cosZ = Math.cos(tiltZ);
    const sinZ = Math.sin(tiltZ);
    const xf = (lx: number, ly: number, lz: number): [number, number, number] => {
      const y1 = ly * cosX - lz * sinX;
      const z1 = ly * sinX + lz * cosX;
      const x2 = lx * cosZ - y1 * sinZ;
      const y2 = lx * sinZ + y1 * cosZ;
      return [cx + x2, cy + y2, cz + z1];
    };
    const corners: [number, number, number][] = [
      xf(-hx, -hy, -hz),
      xf(hx, -hy, -hz),
      xf(hx, hy, -hz),
      xf(-hx, hy, -hz),
      xf(-hx, -hy, hz),
      xf(hx, -hy, hz),
      xf(hx, hy, hz),
      xf(-hx, hy, hz),
    ];
    const v = corners.map(([x, y, z], idx) =>
      this.addVertex(x, y, z, idx % 2, Math.floor(idx / 2) % 2),
    );
    const faces: readonly [number, number, number, number, number, number, number][] = [
      [0, 1, 2, 3, 0, 0, -1],
      [4, 5, 6, 7, 0, 0, 1],
      [0, 4, 7, 3, -1, 0, 0],
      [1, 5, 6, 2, 1, 0, 0],
      [3, 2, 6, 7, 0, 1, 0],
      [0, 1, 5, 4, 0, -1, 0],
    ];
    for (const [a, b, c, d, nx, ny, nz] of faces) {
      const [, y1, z1] = [0, ny * cosX - nz * sinX, ny * sinX + nz * cosX];
      const hnx = nx * cosZ - y1 * sinZ;
      const hny = nx * sinZ + y1 * cosZ;
      this.addQuadOut(matIdx, v[a]!, v[b]!, v[c]!, v[d]!, hnx, hny, z1);
    }
  }

  getTotalTriangleCount(): number {
    let total = 0;
    for (const list of this.groups.values()) {
      total += list.length / 3;
    }
    return total;
  }

  toBabylonMesh(
    scene: Scene,
    name: string,
    multiMaterial: MultiMaterial,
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
    mesh.material = multiMaterial;
    mesh.subMeshes = [];
    const totalVerts = this.positions.length / 3;
    for (const s of specs) {
      new SubMesh(s.matIdx, 0, totalVerts, s.indexStart, s.indexCount, mesh);
    }
    mesh.receiveShadows = true;
    return { mesh, tris: merged.length / 3 };
  }
}

function addMaskedHumanoidBase(
  b: NpcGeoBuilder,
  heightM: number,
  lod: NpcLodLevel,
  opts: {
    readonly shoulderWidthScale: number;
    readonly robeBaseRadius: number;
    readonly hoodPeakYRatio: number;
    readonly torsoSlot: number;
    readonly hoodSlot: number;
  },
): void {
  const s = heightM / 1.75;
  const segs = lod === 0 ? 18 : lod === 1 ? 10 : 6;

  // Lower robe / boots -> waist -> shoulders -> neck
  const bodyProfile = [
    { y: 0.0, rx: opts.robeBaseRadius, rz: opts.robeBaseRadius * 0.92, mat: opts.torsoSlot },
    {
      y: 0.45 * s,
      rx: opts.robeBaseRadius * 0.86,
      rz: opts.robeBaseRadius * 0.8,
      mat: opts.torsoSlot,
    },
    {
      y: 0.92 * s,
      rx: 0.16 * opts.shoulderWidthScale,
      rz: 0.125 * opts.shoulderWidthScale,
      mat: opts.torsoSlot,
    },
    {
      y: 1.24 * s,
      rx: 0.185 * opts.shoulderWidthScale,
      rz: 0.135 * opts.shoulderWidthScale,
      mat: opts.torsoSlot,
    },
    {
      y: 1.42 * s,
      rx: 0.21 * opts.shoulderWidthScale,
      rz: 0.145 * opts.shoulderWidthScale,
      mat: opts.torsoSlot,
    },
    { y: 1.5 * s, rx: 0.125 * opts.shoulderWidthScale, rz: 0.11, mat: opts.torsoSlot },
  ];
  const step = lod === 2 ? 2 : 1;
  const rings: Pt[][] = [];
  for (let i = 0; i < bodyProfile.length; i += step) {
    const row = bodyProfile[i]!;
    const ring: Pt[] = [];
    for (let k = 0; k < segs; k += 1) {
      const ang = (k / segs) * Math.PI * 2;
      const fold = lod === 0 && row.y < 0.7 ? 0.012 * Math.sin(k * 3) : 0;
      ring.push({
        x: Math.cos(ang) * (row.rx + fold),
        y: row.y,
        z: Math.sin(ang) * (row.rz + fold),
        u: k / segs,
        v: row.y / heightM,
      });
    }
    rings.push(ring);
  }
  b.addLoft(opts.torsoSlot, rings, true);

  // Masked Hood / Helm reaching exact heightM
  const headY0 = 1.48 * s;
  const headYTop = heightM * opts.hoodPeakYRatio;
  const hoodRows = [
    { y: headY0, rx: 0.118, rzF: 0.125, rzB: 0.145 },
    { y: lerp(headY0, headYTop, 0.48), rx: 0.112, rzF: 0.138, rzB: 0.15 },
    { y: lerp(headY0, headYTop, 0.85), rx: 0.072, rzF: 0.09, rzB: 0.115 },
    { y: headYTop, rx: 0.018, rzF: 0.025, rzB: 0.045 },
  ];
  const hoodRings: Pt[][] = [];
  for (let i = 0; i < hoodRows.length; i += step) {
    const row = hoodRows[i]!;
    const ring: Pt[] = [];
    for (let k = 0; k < segs; k += 1) {
      const ang = (k / segs) * Math.PI * 2;
      const sinA = Math.sin(ang);
      ring.push({
        x: Math.cos(ang) * row.rx,
        y: row.y,
        z: sinA * (sinA >= 0 ? row.rzF : row.rzB),
        u: k / segs,
        v: i / Math.max(1, hoodRows.length - 1),
      });
    }
    hoodRings.push(ring);
  }
  b.addLoft(opts.hoodSlot, hoodRings, true);

  // Inset Dark Mask Visor (#0A0C0E) — no exposed faces
  b.addBoxPlate(NPC_MAT_SLOT.VISOR, 0, lerp(headY0, headYTop, 0.44), 0.118, 0.062, 0.068, 0.016);
}

function addArmTube(
  b: NpcGeoBuilder,
  matIdx: number,
  pts: readonly [number, number, number][],
  radii: readonly number[],
  segs: number,
): void {
  const rings: Pt[][] = [];
  for (let i = 0; i < pts.length; i += 1) {
    const [cx, cy, cz] = pts[i]!;
    const rad = radii[i] ?? 0.045;
    const ring: Pt[] = [];
    for (let k = 0; k < segs; k += 1) {
      const a = (k / segs) * Math.PI * 2;
      ring.push({
        x: cx + Math.cos(a) * rad,
        y: cy,
        z: cz + Math.sin(a) * rad,
        u: k / segs,
        v: i / Math.max(1, pts.length - 1),
      });
    }
    rings.push(ring);
  }
  b.addLoft(matIdx, rings, true);
}

function buildKeeperGeometry(lod: NpcLodLevel): NpcGeoBuilder {
  const b = new NpcGeoBuilder();
  const h = HUB_NPC_SPECS['npc-keeper'].heightM; // 1.75m
  const segs = lod === 0 ? 16 : lod === 1 ? 10 : 6;
  const armSegs = lod === 0 ? 10 : lod === 1 ? 6 : 5;

  addMaskedHumanoidBase(b, h, lod, {
    shoulderWidthScale: 0.96,
    robeBaseRadius: 0.29,
    hoodPeakYRatio: 1.0,
    torsoSlot: NPC_MAT_SLOT.CLOTH,
    hoodSlot: NPC_MAT_SLOT.CLOTH,
  });

  // Layered Lantern Mantle / Shoulder Capelet
  const mantleRows = [
    { y: 1.18, rx: 0.29, rz: 0.24 },
    { y: 1.38, rx: 0.25, rz: 0.2 },
    { y: 1.5, rx: 0.14, rz: 0.13 },
  ];
  const mantleRings = mantleRows.map((row, ri) => {
    const ring: Pt[] = [];
    for (let k = 0; k < segs; k += 1) {
      const a = (k / segs) * Math.PI * 2;
      ring.push({
        x: Math.cos(a) * row.rx,
        y: row.y,
        z: Math.sin(a) * row.rz,
        u: k / segs,
        v: ri / 2,
      });
    }
    return ring;
  });
  b.addLoft(NPC_MAT_SLOT.LEATHER, mantleRings, true);

  // Arms holding lantern staff (right) and clasped left hand
  addArmTube(
    b,
    NPC_MAT_SLOT.CLOTH,
    [
      [0.21, 1.4, 0],
      [0.26, 1.18, 0.08],
      [0.28, 1.06, 0.22],
    ],
    [0.062, 0.052, 0.042],
    armSegs,
  );
  addArmTube(
    b,
    NPC_MAT_SLOT.CLOTH,
    [
      [-0.21, 1.4, 0],
      [-0.23, 1.15, 0.06],
      [-0.14, 1.02, 0.16],
    ],
    [0.062, 0.052, 0.042],
    armSegs,
  );

  // Ceremonial Lantern Staff (x = 0.29, z = 0.24, y = 0.0 .. 1.68)
  addArmTube(
    b,
    NPC_MAT_SLOT.IRON,
    [
      [0.29, 0.0, 0.24],
      [0.29, 1.56, 0.24],
      [0.29, 1.66, 0.34],
    ],
    [0.018, 0.016, 0.014],
    Math.max(5, armSegs),
  );
  // Hanging Ember Lantern Cage + Warm Ember Core
  b.addBoxPlate(NPC_MAT_SLOT.IRON, 0.29, 1.54, 0.36, 0.075, 0.018, 0.075);
  b.addBoxPlate(NPC_MAT_SLOT.IRON, 0.29, 1.32, 0.36, 0.075, 0.018, 0.075);
  b.addBoxPlate(NPC_MAT_SLOT.EMBER, 0.29, 1.43, 0.36, 0.052, 0.088, 0.052);
  // 3-tine crown finial atop staff
  b.addBoxPlate(NPC_MAT_SLOT.TRIM, 0.29, 1.71, 0.34, 0.02, 0.04, 0.02);

  return b;
}

function buildSmithGeometry(lod: NpcLodLevel): NpcGeoBuilder {
  const b = new NpcGeoBuilder();
  const h = HUB_NPC_SPECS['npc-smith'].heightM; // 1.85m
  const segs = lod === 0 ? 16 : lod === 1 ? 10 : 6;
  const armSegs = lod === 0 ? 10 : lod === 1 ? 6 : 5;

  addMaskedHumanoidBase(b, h, lod, {
    shoulderWidthScale: 1.18,
    robeBaseRadius: 0.24,
    hoodPeakYRatio: 0.99,
    torsoSlot: NPC_MAT_SLOT.IRON,
    hoodSlot: NPC_MAT_SLOT.IRON,
  });

  // Heavy Blacksmith Leather Apron draped down front
  const apronRows = [
    { y: 0.16, hw: 0.22, z: 0.2 },
    { y: 0.72, hw: 0.21, z: 0.185 },
    { y: 1.12, hw: 0.19, z: 0.175 },
    { y: 1.42, hw: 0.15, z: 0.172 },
  ];
  const apronStep = lod === 2 ? 2 : 1;
  for (let i = 0; i < apronRows.length - 1; i += apronStep) {
    const a = apronRows[i]!;
    const c = apronRows[Math.min(apronRows.length - 1, i + apronStep)]!;
    b.addBoxPlate(
      NPC_MAT_SLOT.LEATHER,
      0,
      (a.y + c.y) * 0.5,
      (a.z + c.z) * 0.5,
      (a.hw + c.hw) * 0.5,
      Math.abs(c.y - a.y) * 0.52,
      0.022,
    );
  }

  // Broad Forged Pauldrons
  for (const sign of [-1, 1] as const) {
    b.addBoxPlate(NPC_MAT_SLOT.IRON, sign * 0.27, 1.48, 0, 0.095, 0.072, 0.11, 0, sign * -0.22);
    b.addBoxPlate(NPC_MAT_SLOT.TRIM, sign * 0.29, 1.54, 0, 0.075, 0.018, 0.095, 0, sign * -0.22);
  }

  // Heavy Forgemaster Crest atop iron mask
  b.addBoxPlate(NPC_MAT_SLOT.TRIM, 0, h - 0.04, 0.02, 0.022, 0.045, 0.075);

  // Arms + Heavy Forging Hammer
  addArmTube(
    b,
    NPC_MAT_SLOT.LEATHER,
    [
      [0.26, 1.44, 0],
      [0.32, 1.18, 0.08],
      [0.3, 1.02, 0.24],
    ],
    [0.072, 0.06, 0.05],
    armSegs,
  );
  addArmTube(
    b,
    NPC_MAT_SLOT.LEATHER,
    [
      [-0.26, 1.44, 0],
      [-0.31, 1.18, 0.06],
      [-0.28, 0.96, 0.14],
    ],
    [0.072, 0.06, 0.05],
    armSegs,
  );

  // Forging Hammer held in right hand
  addArmTube(
    b,
    NPC_MAT_SLOT.LEATHER,
    [
      [0.3, 0.84, 0.22],
      [0.3, 1.34, 0.28],
    ],
    [0.02, 0.02],
    Math.max(5, armSegs),
  );
  b.addBoxPlate(NPC_MAT_SLOT.IRON, 0.3, 1.38, 0.28, 0.058, 0.064, 0.135);
  b.addBoxPlate(NPC_MAT_SLOT.EMBER, 0.3, 1.38, 0.42, 0.044, 0.048, 0.014);

  // Leg greaves below apron
  for (const sign of [-1, 1] as const) {
    addArmTube(
      b,
      NPC_MAT_SLOT.IRON,
      [
        [sign * 0.11, 0.48, 0],
        [sign * 0.11, 0.02, 0],
      ],
      [0.075, 0.062],
      Math.max(6, Math.floor(segs / 2)),
    );
  }

  return b;
}

function buildArchivistGeometry(lod: NpcLodLevel): NpcGeoBuilder {
  const b = new NpcGeoBuilder();
  const h = HUB_NPC_SPECS['npc-archivist'].heightM; // 1.70m
  const armSegs = lod === 0 ? 10 : lod === 1 ? 6 : 5;

  addMaskedHumanoidBase(b, h, lod, {
    shoulderWidthScale: 0.9,
    robeBaseRadius: 0.27,
    hoodPeakYRatio: 1.0,
    torsoSlot: NPC_MAT_SLOT.CLOTH,
    hoodSlot: NPC_MAT_SLOT.CLOTH,
  });

  // Diagonal Scroll Sash + Rolled Parchment Tubes
  b.addBoxPlate(NPC_MAT_SLOT.LEATHER, 0, 1.15, 0.02, 0.18, 0.045, 0.15, 0, 0.52);
  addArmTube(
    b,
    NPC_MAT_SLOT.TRIM,
    [
      [0.14, 0.88, -0.14],
      [0.16, 1.14, -0.15],
    ],
    [0.03, 0.03],
    Math.max(5, armSegs),
  );
  addArmTube(
    b,
    NPC_MAT_SLOT.TRIM,
    [
      [0.07, 0.84, -0.15],
      [0.09, 1.1, -0.16],
    ],
    [0.026, 0.026],
    Math.max(5, armSegs),
  );

  // Arms cradling Bound Ember Tome on left forearm
  addArmTube(
    b,
    NPC_MAT_SLOT.CLOTH,
    [
      [-0.2, 1.36, 0],
      [-0.24, 1.12, 0.1],
      [-0.12, 1.04, 0.24],
    ],
    [0.06, 0.052, 0.042],
    armSegs,
  );
  addArmTube(
    b,
    NPC_MAT_SLOT.CLOTH,
    [
      [0.2, 1.36, 0],
      [0.22, 1.14, 0.1],
      [0.08, 1.06, 0.24],
    ],
    [0.06, 0.052, 0.042],
    armSegs,
  );

  // Bound Ember Tome (cradled forward at chest height)
  b.addBoxPlate(NPC_MAT_SLOT.LEATHER, -0.04, 1.06, 0.27, 0.12, 0.036, 0.16, -0.35, 0.12);
  b.addBoxPlate(NPC_MAT_SLOT.TRIM, -0.04, 1.08, 0.28, 0.105, 0.012, 0.145, -0.35, 0.12);
  b.addBoxPlate(NPC_MAT_SLOT.EMBER, -0.04, 1.1, 0.29, 0.038, 0.01, 0.038, -0.35, 0.12);

  return b;
}

function buildNpcGeometry(npcId: HubNpcId, lod: NpcLodLevel): NpcGeoBuilder {
  switch (npcId) {
    case 'npc-keeper':
      return buildKeeperGeometry(lod);
    case 'npc-smith':
      return buildSmithGeometry(lod);
    case 'npc-archivist':
      return buildArchivistGeometry(lod);
  }
}

export function buildNpcAsset(
  npcId: string,
  scene: Scene,
  lodLevel: NpcLodLevel = 0,
  sharedMaterials?: NpcMaterialSet,
): GeneratedNpcAsset {
  if (npcId !== 'npc-keeper' && npcId !== 'npc-smith' && npcId !== 'npc-archivist') {
    throw new Error(
      `Unknown hub NPC id "${npcId}". Expected one of npc-keeper, npc-smith, npc-archivist.`,
    );
  }
  const spec = HUB_NPC_SPECS[npcId];
  const ownsMaterials = !sharedMaterials;
  const matSet =
    sharedMaterials ??
    createNpcMaterialSet(scene, {
      namePrefix: `${npcId}-mat`,
      seed: spec.seed,
    });

  const root = new TransformNode(`${npcId}-root`, scene);
  const geo = buildNpcGeometry(npcId, lodLevel);
  const built = geo.toBabylonMesh(scene, `${npcId}-lod${lodLevel}`, matSet.multiMaterial);
  built.mesh.parent = root;
  built.mesh.position = Vector3.Zero();
  built.mesh.setPivotMatrix(Matrix.Identity());

  return {
    id: spec.npcId,
    assetId: spec.assetId,
    heightM: spec.heightM,
    lodLevel,
    root,
    mesh: built.mesh,
    materials: matSet.materials,
    textures: matSet.textures,
    triangleCount: built.tris,
    dispose(): void {
      if (!built.mesh.isDisposed()) {
        built.mesh.dispose(false, false);
      }
      if (!root.isDisposed()) {
        root.dispose();
      }
      if (ownsMaterials) {
        matSet.dispose();
      }
    },
  };
}

export function getNpcBudgetStats(): readonly NpcBudgetEntry[] {
  const catalogNpcs = loadValidatedData().bundle.npcs.npcs;
  const ids: readonly HubNpcId[] = ['npc-keeper', 'npc-smith', 'npc-archivist'];

  return ids.map((npcId) => {
    const spec = HUB_NPC_SPECS[npcId];
    const existsInCatalog = catalogNpcs.some((n) => n.id === npcId && n.assetId === spec.assetId);
    if (!existsInCatalog) {
      throw new Error(`NPC "${npcId}" missing or mismatched in npcs.json.`);
    }
    const c0 = buildNpcGeometry(npcId, 0).getTotalTriangleCount();
    const c1 = buildNpcGeometry(npcId, 1).getTotalTriangleCount();
    const c2 = buildNpcGeometry(npcId, 2).getTotalTriangleCount();
    const withinBudget =
      c0 > 0 &&
      c0 <= NPC_LOD_TRIANGLE_BUDGETS[0] &&
      c1 <= NPC_LOD_TRIANGLE_BUDGETS[1] &&
      c2 <= NPC_LOD_TRIANGLE_BUDGETS[2] &&
      c0 >= c1 &&
      c1 >= c2;

    return {
      npcId,
      assetId: spec.assetId,
      heightM: spec.heightM,
      lodBudgets: NPC_LOD_TRIANGLE_BUDGETS,
      triangleCounts: [c0, c1, c2],
      withinBudget,
    };
  });
}
