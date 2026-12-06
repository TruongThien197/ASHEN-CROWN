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

export type EnemyLodLevel = 0 | 1 | 2;
export type EnemyMeshVariant = 'soldier' | 'elite';

export interface EnemyAssetOptions {
  readonly seed?: number;
  readonly textureSize?: 128 | 256 | 512;
  readonly namePrefix?: string;
}

export interface GeneratedEnemyMeshAsset {
  readonly id: 'AC-EN-SOLDIER' | 'AC-EN-ELITE';
  readonly enemyId: 'hollow-soldier' | 'fallen-knight';
  readonly root: TransformNode;
  readonly heroOrEnemyRoot: TransformNode;
  readonly lods: readonly [Mesh, Mesh, Mesh];
  readonly rig: BabylonHumanoidRig;
  readonly rigDef: HumanoidRigDefinition;
  readonly weaponMesh: Mesh;
  readonly shieldMesh: Mesh;
  readonly weaponLods: readonly [Mesh, Mesh, Mesh];
  readonly shieldLods: readonly [Mesh, Mesh, Mesh];
  readonly weaponBaseLocal: Vec3;
  readonly weaponTipLocal: Vec3;
  readonly triangleCounts: readonly [number, number, number];
  readonly weaponTriangleCounts: readonly [number, number, number];
  readonly shieldTriangleCounts: readonly [number, number, number];
  readonly heightM: number;
  readonly weightValidations: readonly [
    SkinWeightValidationResult,
    SkinWeightValidationResult,
    SkinWeightValidationResult,
  ];
  setLod(level: EnemyLodLevel): void;
  setWireframe(enabled: boolean): void;
  dispose(): void;
}

const SOLDIER_HEIGHT_M = 1.8;
const ELITE_HEIGHT_M = 2.05;
const HERO_REF_HEIGHT_M = 1.85;

function scaleRigDefinition(
  scale: number,
  weaponTipY: number,
  weaponRadiusM: number,
): HumanoidRigDefinition {
  return {
    id: HUMANOID_RIG_DEF.id,
    maxJoints: HUMANOID_RIG_DEF.maxJoints,
    joints: HUMANOID_RIG_DEF.joints.map((j) => ({
      ...j,
      bindLocalPosition: {
        x: j.bindLocalPosition.x * scale,
        y: j.bindLocalPosition.y * scale,
        z: j.bindLocalPosition.z * scale,
      },
    })),
    sockets: {
      weaponRight: {
        ...HUMANOID_RIG_DEF.sockets.weaponRight,
        localPosition: {
          x: HUMANOID_RIG_DEF.sockets.weaponRight.localPosition.x * scale,
          y: HUMANOID_RIG_DEF.sockets.weaponRight.localPosition.y * scale,
          z: HUMANOID_RIG_DEF.sockets.weaponRight.localPosition.z * scale,
        },
        baseOffsetLocal: { x: 0, y: 0.1 * scale, z: 0 },
        tipOffsetLocal: { x: 0, y: weaponTipY, z: 0 },
        defaultRadiusM: weaponRadiusM,
      },
      shieldLeft: {
        ...HUMANOID_RIG_DEF.sockets.shieldLeft,
        localPosition: {
          x: HUMANOID_RIG_DEF.sockets.shieldLeft.localPosition.x * scale,
          y: HUMANOID_RIG_DEF.sockets.shieldLeft.localPosition.y * scale,
          z: HUMANOID_RIG_DEF.sockets.shieldLeft.localPosition.z * scale,
        },
        baseOffsetLocal: { x: 0, y: -0.3 * scale, z: 0 },
        tipOffsetLocal: { x: 0, y: 0.3 * scale, z: 0 },
        defaultRadiusM: 0.26 * scale,
      },
    },
  };
}

export const SOLDIER_RIG_DEF: HumanoidRigDefinition = scaleRigDefinition(
  SOLDIER_HEIGHT_M / HERO_REF_HEIGHT_M,
  0.76,
  0.09,
);

export const ELITE_RIG_DEF: HumanoidRigDefinition = scaleRigDefinition(
  ELITE_HEIGHT_M / HERO_REF_HEIGHT_M,
  1.26,
  0.12,
);

const ENEMY_MAT_SLOT = {
  ARMOR: 0,
  CLOTH: 1,
  LEATHER: 2,
  VISOR: 3,
  ACCENT: 4,
} as const;

interface EnemyMaterialSet {
  readonly multiMaterial: MultiMaterial;
  readonly materials: readonly PBRMaterial[];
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

function generateEnemyPbrMaps(
  slot: 'armor' | 'cloth' | 'leather' | 'visor' | 'accent',
  variant: EnemyMeshVariant,
  size: number,
  seed: number,
): { albedo: Uint8Array; normal: Uint8Array; orm: Uint8Array } {
  const count = size * size;
  const albedo = new Uint8Array(count * 4);
  const orm = new Uint8Array(count * 4);
  const heights = new Float32Array(count);

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const px = y * size + x;
      const fbm = periodicFbm(u, v, 6, 4, seed);
      const vor = periodicVoronoi(u, v, 10, seed + 29);

      if (slot === 'armor') {
        if (variant === 'soldier') {
          // Corroded iron + rust patches
          const rust = clamp01((periodicFbm(u, v, 8, 3, seed + 71) - 0.48) * 3.2);
          const ironR = lerp(38, 72, fbm);
          const ironG = lerp(40, 74, fbm);
          const ironB = lerp(43, 76, fbm);
          const r = lerp(ironR, 104, rust);
          const g = lerp(ironG, 62, rust);
          const b = lerp(ironB, 44, rust);
          writeRgba(albedo, px, r, g, b);

          const ao = lerp(0.75, 1.0, vor.edge);
          const rough = lerp(0.46, 0.86, clamp01(rust * 0.8 + (1 - fbm) * 0.25));
          const metal = lerp(0.84, 0.25, rust);
          writeRgba(orm, px, ao * 255, rough * 255, metal * 255);
          heights[px] = 0.5 + (fbm - 0.5) * 0.35 - rust * 0.25;
        } else {
          // Fallen Knight blackened heavy hammered steel
          const edgeWear = clamp01(vor.edge * 0.65 + fbm * 0.35);
          const r = lerp(21, 56, edgeWear);
          const g = lerp(25, 60, edgeWear);
          const b = lerp(29, 66, edgeWear);
          writeRgba(albedo, px, r, g, b);

          const ao = lerp(0.76, 1.0, vor.edge);
          const rough = lerp(0.36, 0.58, 1 - fbm * 0.5);
          const metal = lerp(0.86, 0.96, edgeWear);
          writeRgba(orm, px, ao * 255, rough * 255, metal * 255);
          heights[px] = 0.5 + (fbm - 0.5) * 0.3 - (1 - vor.edge) * 0.18;
        }
      } else if (slot === 'cloth') {
        const warp = Math.sin(u * Math.PI * 2 * 40) * 0.5 + 0.5;
        const weft = Math.sin(v * Math.PI * 2 * 40) * 0.5 + 0.5;
        const weave = (warp * 0.5 + weft * 0.5) * 0.3 + fbm * 0.7;
        if (variant === 'soldier') {
          // Tattered ash-moss ragged tunic
          writeRgba(albedo, px, lerp(42, 74, weave), lerp(46, 78, weave), lerp(40, 66, weave));
        } else {
          // Fallen Knight weathered blood-ash tabard
          writeRgba(albedo, px, lerp(48, 92, weave), lerp(22, 36, weave), lerp(25, 38, weave));
        }
        writeRgba(
          orm,
          px,
          lerp(0.76, 1.0, weave) * 255,
          lerp(0.82, 0.97, 1 - weave * 0.3) * 255,
          0,
        );
        heights[px] = 0.5 + (warp - weft) * 0.14 + (fbm - 0.5) * 0.3;
      } else if (slot === 'leather') {
        const crease = clamp01(1 - vor.edge * 5.0);
        const tone = clamp01(fbm * 0.7 - crease * 0.3);
        writeRgba(albedo, px, lerp(24, 50, tone), lerp(19, 38, tone), lerp(16, 32, tone));
        writeRgba(orm, px, lerp(0.74, 1.0, 1 - crease * 0.6) * 255, lerp(0.68, 0.89, fbm) * 255, 0);
        heights[px] = 0.5 + (fbm - 0.5) * 0.25 - crease * 0.35;
      } else if (slot === 'visor') {
        writeRgba(albedo, px, 10 + fbm * 4, 12 + fbm * 4, 14 + fbm * 5);
        writeRgba(orm, px, 220, 0.72 * 255, 0.15 * 255);
        heights[px] = 0.5;
      } else {
        // Accent: weathered bone/rust-iron for soldier vs tarnished crown gold (#9A7B43) for elite
        if (variant === 'soldier') {
          writeRgba(albedo, px, lerp(78, 118, fbm), lerp(68, 102, fbm), lerp(56, 86, fbm));
          writeRgba(orm, px, 220, lerp(0.55, 0.78, fbm) * 255, lerp(0.45, 0.7, fbm) * 255);
        } else {
          writeRgba(albedo, px, lerp(110, 166, fbm), lerp(88, 132, fbm), lerp(48, 76, fbm));
          writeRgba(orm, px, 230, lerp(0.35, 0.52, 1 - fbm) * 255, lerp(0.84, 0.94, fbm) * 255);
        }
        heights[px] = 0.5 + (fbm - 0.5) * 0.25;
      }
    }
  }

  return {
    albedo,
    normal: heightToNormalRgba(heights, size, slot === 'visor' ? 0.5 : 2.3),
    orm,
  };
}

function createEnemyMaterialSet(
  scene: Scene,
  variant: EnemyMeshVariant,
  size: number,
  seed: number,
  prefix: string,
): EnemyMaterialSet {
  const textures: RawTexture[] = [];
  const materials: PBRMaterial[] = [];

  const specs: readonly {
    slot: 'armor' | 'cloth' | 'leather' | 'visor' | 'accent';
    bump: number;
    doubleSided?: boolean;
  }[] = [
    { slot: 'armor', bump: 0.8 },
    { slot: 'cloth', bump: 0.65, doubleSided: true },
    { slot: 'leather', bump: 0.85 },
    { slot: 'visor', bump: 0.3 },
    { slot: 'accent', bump: 0.7 },
  ];

  for (let i = 0; i < specs.length; i += 1) {
    const s = specs[i]!;
    const maps = generateEnemyPbrMaps(
      s.slot,
      variant,
      s.slot === 'visor' ? Math.min(size, 128) : size,
      seed + i * 43,
    );
    const mapSize = s.slot === 'visor' ? Math.min(size, 128) : size;
    const matName = `${prefix}-mat-${s.slot}`;

    const albedoTex = RawTexture.CreateRGBATexture(
      maps.albedo,
      mapSize,
      mapSize,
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
      mapSize,
      mapSize,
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
      mapSize,
      mapSize,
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

    const mat = new PBRMaterial(matName, scene);
    mat.albedoColor =
      s.slot === 'visor' ? Color3.FromHexString(ASHEN_PALETTE.ink950) : Color3.White();
    mat.albedoTexture = albedoTex;
    mat.bumpTexture = normalTex;
    mat.bumpTexture.level = s.bump;
    mat.metallic = 1.0;
    mat.roughness = 1.0;
    mat.metallicTexture = ormTex;
    mat.useRoughnessFromMetallicTextureAlpha = false;
    mat.useRoughnessFromMetallicTextureGreen = true;
    mat.useMetallnessFromMetallicTextureBlue = true;
    mat.useAmbientOcclusionFromMetallicTextureRed = true;
    mat.ambientTextureStrength = 0.42;
    mat.environmentIntensity = 0.8;
    mat.backFaceCulling = !(s.doubleSided ?? false);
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
      for (const m of materials) {
        m.dispose(true, false);
      }
      for (const t of textures) {
        t.dispose();
      }
    },
  };
}

// ---------- Indexed Mesh Builders (zero primitive capsules/spheres) ----------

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
  if (sum <= 1e-8) {
    return { bones: [0, 0, 0, 0], weights: [1, 0, 0, 0] };
  }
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

interface RingPt {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly u: number;
  readonly v: number;
  readonly skin: SkinInfluence;
}

class EnemyMeshBuilder {
  readonly positions: number[] = [];
  readonly uvs: number[] = [];
  readonly matricesIndices: number[] = [];
  readonly matricesWeights: number[] = [];
  private readonly groups = new Map<number, number[]>();
  readonly scale: number;
  readonly skinned: boolean;

  constructor(scale: number, skinned: boolean) {
    this.scale = scale;
    this.skinned = skinned;
  }

  private getGroup(matIdx: number): number[] {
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

  addTriangleOutward(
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
    const group = this.getGroup(matIdx);
    if (nx * hx + ny * hy + nz * hz >= 0) {
      group.push(a, b, c);
    } else {
      group.push(a, c, b);
    }
  }

  addQuadOutward(
    matIdx: number,
    v00: number,
    v10: number,
    v11: number,
    v01: number,
    hx: number,
    hy: number,
    hz: number,
  ): void {
    this.addTriangleOutward(matIdx, v00, v10, v11, hx, hy, hz);
    this.addTriangleOutward(matIdx, v00, v11, v01, hx, hy, hz);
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
      const r0 = ringIdxs[r];
      const r1 = ringIdxs[r + 1];
      const c0 = centers[r];
      const c1 = centers[r + 1];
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
        this.addQuadOutward(matIdx, a, b, c, d, qx - midX, qy - midY, qz - midZ);
      }
    }

    if (closedEnds) {
      const first = ringIdxs[0];
      const c0 = centers[0];
      const c1 = centers[1];
      if (first && c0 && c1) {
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
          this.addTriangleOutward(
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
          this.addTriangleOutward(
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
        this.addQuadOutward(
          matIdx,
          fIdx[r]?.[c] ?? 0,
          fIdx[r]?.[c + 1] ?? 0,
          fIdx[r + 1]?.[c + 1] ?? 0,
          fIdx[r + 1]?.[c] ?? 0,
          hx,
          hy,
          hz,
        );
        this.addQuadOutward(
          matIdx,
          bIdx[r]?.[c] ?? 0,
          bIdx[r]?.[c + 1] ?? 0,
          bIdx[r + 1]?.[c + 1] ?? 0,
          bIdx[r + 1]?.[c] ?? 0,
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
      this.addQuadOutward(
        edgeMat,
        fIdx[0]?.[c] ?? 0,
        fIdx[0]?.[c + 1] ?? 0,
        bIdx[0]?.[c + 1] ?? 0,
        bIdx[0]?.[c] ?? 0,
        (p0?.x ?? 0) - (p1?.x ?? 0),
        (p0?.y ?? 0) - (p1?.y ?? 0),
        (p0?.z ?? 0) - (p1?.z ?? 0),
      );
      const q0 = frontGrid[rows]?.[c];
      const q1 = frontGrid[rows - 1]?.[c];
      this.addQuadOutward(
        edgeMat,
        fIdx[rows]?.[c] ?? 0,
        fIdx[rows]?.[c + 1] ?? 0,
        bIdx[rows]?.[c + 1] ?? 0,
        bIdx[rows]?.[c] ?? 0,
        (q0?.x ?? 0) - (q1?.x ?? 0),
        (q0?.y ?? 0) - (q1?.y ?? 0),
        (q0?.z ?? 0) - (q1?.z ?? 0),
      );
    }
    for (let r = 0; r < rows; r += 1) {
      const l0 = frontGrid[r]?.[0];
      const l1 = frontGrid[r]?.[1];
      this.addQuadOutward(
        edgeMat,
        fIdx[r]?.[0] ?? 0,
        fIdx[r + 1]?.[0] ?? 0,
        bIdx[r + 1]?.[0] ?? 0,
        bIdx[r]?.[0] ?? 0,
        (l0?.x ?? 0) - (l1?.x ?? 0),
        (l0?.y ?? 0) - (l1?.y ?? 0),
        (l0?.z ?? 0) - (l1?.z ?? 0),
      );
      const r0 = frontGrid[r]?.[cols];
      const r1 = frontGrid[r]?.[cols - 1];
      this.addQuadOutward(
        edgeMat,
        fIdx[r]?.[cols] ?? 0,
        fIdx[r + 1]?.[cols] ?? 0,
        bIdx[r + 1]?.[cols] ?? 0,
        bIdx[r]?.[cols] ?? 0,
        (r0?.x ?? 0) - (r1?.x ?? 0),
        (r0?.y ?? 0) - (r1?.y ?? 0),
        (r0?.z ?? 0) - (r1?.z ?? 0),
      );
    }
  }

  buildMesh(
    scene: Scene,
    name: string,
    multiMaterial: MultiMaterial,
    boneCount: number,
  ): { mesh: Mesh; tris: number; validation: SkinWeightValidationResult } {
    const mergedIndices: number[] = [];
    const specs: { matIdx: number; indexStart: number; indexCount: number }[] = [];

    for (const [matIdx, list] of [...this.groups.entries()].sort((a, b) => a[0] - b[0])) {
      if (list.length === 0) continue;
      specs.push({ matIdx, indexStart: mergedIndices.length, indexCount: list.length });
      for (const idx of list) {
        mergedIndices.push(idx);
      }
    }

    const vertexCount = this.positions.length / 3;
    const validation: SkinWeightValidationResult = this.skinned
      ? validateSkinWeights(this.matricesIndices, this.matricesWeights, boneCount, vertexCount)
      : { valid: true, vertexCount, maxWeightSumError: 0, issues: [] };
    if (!validation.valid) {
      throw new Error(`Invalid skin weights on "${name}": ${validation.issues.join(' | ')}`);
    }

    const normals = new Array<number>(this.positions.length).fill(0);
    VertexData.ComputeNormals(this.positions, mergedIndices, normals);

    const vd = new VertexData();
    vd.positions = this.positions;
    vd.normals = normals;
    vd.uvs = this.uvs;
    vd.indices = mergedIndices;
    if (this.skinned) {
      vd.matricesIndices = this.matricesIndices;
      vd.matricesWeights = this.matricesWeights;
    }

    const mesh = new Mesh(name, scene);
    vd.applyToMesh(mesh, false);
    if (this.skinned) {
      mesh.numBoneInfluencers = 4;
    }
    mesh.material = multiMaterial;
    mesh.subMeshes = [];
    for (const s of specs) {
      new SubMesh(s.matIdx, 0, vertexCount, s.indexStart, s.indexCount, mesh);
    }
    mesh.receiveShadows = true;

    return { mesh, tris: mergedIndices.length / 3, validation };
  }
}

function addLimbLoft(
  b: EnemyMeshBuilder,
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
  let tx = -uz * 0 + uy * refZ;
  let ty = uz * refX - ux * refZ;
  let tz = ux * 0 - uy * refX;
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

function addHumanCoreBody(
  b: EnemyMeshBuilder,
  variant: EnemyMeshVariant,
  lod: EnemyLodLevel,
): void {
  const widthFactor = variant === 'elite' ? 1.18 : 0.96;
  const segs = lod === 0 ? 18 : lod === 1 ? 10 : 8;
  const rows = [
    { y: 0.9, rx: 0.145 * widthFactor, rz: 0.105 * widthFactor },
    { y: 1.0, rx: 0.15 * widthFactor, rz: 0.108 * widthFactor },
    { y: 1.12, rx: 0.142 * widthFactor, rz: 0.102 * widthFactor },
    { y: 1.28, rx: 0.172 * widthFactor, rz: 0.122 * widthFactor },
    { y: 1.44, rx: 0.194 * widthFactor, rz: 0.13 * widthFactor },
    { y: 1.54, rx: 0.128 * widthFactor, rz: 0.106 * widthFactor },
    { y: 1.63, rx: 0.068, rz: 0.068 },
  ];
  const step = lod === 2 ? 2 : 1;
  const coreRings: RingPt[][] = [];
  for (let i = 0; i < rows.length; i += step) {
    const row = rows[i];
    if (!row) continue;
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
    coreRings.push(ring);
  }
  b.addLoftTube(ENEMY_MAT_SLOT.LEATHER, coreRings, true);

  // Chest armor plate
  const chestProfiles =
    variant === 'elite'
      ? [
          { y: 1.08, rx: 0.188, rzF: 0.145, rzB: 0.135, keel: 0.022 },
          { y: 1.24, rx: 0.214, rzF: 0.168, rzB: 0.148, keel: 0.036 },
          { y: 1.42, rx: 0.238, rzF: 0.176, rzB: 0.156, keel: 0.038 },
          { y: 1.52, rx: 0.172, rzF: 0.134, rzB: 0.132, keel: 0.014 },
        ]
      : [
          { y: 1.09, rx: 0.152, rzF: 0.116, rzB: 0.108, keel: 0.01 },
          { y: 1.26, rx: 0.174, rzF: 0.134, rzB: 0.12, keel: 0.018 },
          { y: 1.42, rx: 0.186, rzF: 0.138, rzB: 0.124, keel: 0.016 },
          { y: 1.5, rx: 0.138, rzF: 0.112, rzB: 0.11, keel: 0.006 },
        ];
  const chestRings: RingPt[][] = [];
  for (let i = 0; i < chestProfiles.length; i += step) {
    const p = chestProfiles[i];
    if (!p) continue;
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
        v: (p.y - 1.08) / 0.44,
        skin,
      });
    }
    chestRings.push(ring);
  }
  b.addLoftTube(ENEMY_MAT_SLOT.ARMOR, chestRings, true);

  // Arms & legs
  const limbSegs = lod === 0 ? 12 : lod === 1 ? 8 : 6;
  const limbRings = lod === 0 ? 4 : lod === 1 ? 3 : 2;
  const armorScale = variant === 'elite' ? 1.22 : 0.94;

  for (const side of ['l', 'r'] as const) {
    const sign = side === 'l' ? -1 : 1;
    const uArm = side === 'l' ? 'upper_arm_l' : 'upper_arm_r';
    const lArm = side === 'l' ? 'lower_arm_l' : 'lower_arm_r';
    const hand = side === 'l' ? 'hand_l' : 'hand_r';
    const uSkin = makeSkin([[uArm, 1]]);
    const lSkin = makeSkin([[lArm, 1]]);
    const hSkin = makeSkin([[hand, 1]]);

    const sh = { x: sign * 0.23, y: 1.47, z: 0 };
    const el = { x: sign * 0.27, y: 1.2, z: 0 };
    const wr = { x: sign * 0.29, y: 0.95, z: 0.02 };
    const kn = { x: sign * 0.295, y: 0.87, z: 0.03 };

    addLimbLoft(
      b,
      ENEMY_MAT_SLOT.LEATHER,
      sh,
      el,
      0.055 * armorScale,
      0.046 * armorScale,
      limbSegs,
      limbRings,
      uSkin,
      lSkin,
    );
    addLimbLoft(
      b,
      ENEMY_MAT_SLOT.LEATHER,
      el,
      wr,
      0.046 * armorScale,
      0.038 * armorScale,
      limbSegs,
      limbRings,
      lSkin,
      hSkin,
    );
    addLimbLoft(
      b,
      ENEMY_MAT_SLOT.ARMOR,
      { x: sign * 0.272, y: 1.18, z: 0.002 },
      { x: sign * 0.289, y: 0.96, z: 0.018 },
      0.054 * armorScale,
      0.046 * armorScale,
      limbSegs,
      limbRings,
      lSkin,
      lSkin,
      0.006,
    );
    addLimbLoft(
      b,
      ENEMY_MAT_SLOT.ARMOR,
      wr,
      kn,
      0.044 * armorScale,
      0.035 * armorScale,
      Math.max(6, limbSegs - 2),
      2,
      hSkin,
      hSkin,
      0.006,
    );

    const uLeg = side === 'l' ? 'upper_leg_l' : 'upper_leg_r';
    const lLeg = side === 'l' ? 'lower_leg_l' : 'lower_leg_r';
    const foot = side === 'l' ? 'foot_l' : 'foot_r';
    const ulSkin = makeSkin([[uLeg, 1]]);
    const llSkin = makeSkin([[lLeg, 1]]);
    const fSkin = makeSkin([[foot, 1]]);

    const hip = { x: sign * 0.105, y: 0.92, z: 0 };
    const knee = { x: sign * 0.105, y: 0.49, z: 0 };
    const ankle = { x: sign * 0.105, y: 0.08, z: 0 };

    addLimbLoft(
      b,
      ENEMY_MAT_SLOT.LEATHER,
      hip,
      knee,
      0.084 * armorScale,
      0.064 * armorScale,
      limbSegs,
      limbRings,
      ulSkin,
      llSkin,
    );
    addLimbLoft(
      b,
      ENEMY_MAT_SLOT.ARMOR,
      knee,
      ankle,
      0.068 * armorScale,
      0.052 * armorScale,
      limbSegs,
      limbRings,
      llSkin,
      fSkin,
      0.008,
    );

    // Sabaton / boot with sole at y = 0.0
    const sabatonRows = [
      { z: -0.068, yBot: 0.0, yTop: 0.11, hw: 0.048 * armorScale },
      { z: 0.02, yBot: 0.0, yTop: 0.09, hw: 0.056 * armorScale },
      { z: 0.12, yBot: 0.0, yTop: 0.058 * armorScale, hw: 0.048 * armorScale },
      { z: 0.19, yBot: 0.004, yTop: 0.024, hw: 0.015 },
    ];
    const bootStep = lod === 2 ? 2 : 1;
    const bootRings: RingPt[][] = [];
    for (let r = 0; r < sabatonRows.length; r += bootStep) {
      const sr = sabatonRows[r];
      if (!sr) continue;
      const cx = sign * 0.105;
      const v = r / (sabatonRows.length - 1);
      bootRings.push([
        { x: cx + sr.hw, y: sr.yBot + 0.01, z: sr.z, u: 0, v, skin: fSkin },
        { x: cx + sr.hw * 0.8, y: sr.yTop, z: sr.z, u: 0.25, v, skin: fSkin },
        { x: cx, y: sr.yTop + 0.01, z: sr.z, u: 0.45, v, skin: fSkin },
        { x: cx - sr.hw * 0.8, y: sr.yTop, z: sr.z, u: 0.65, v, skin: fSkin },
        { x: cx - sr.hw, y: sr.yBot + 0.01, z: sr.z, u: 0.8, v, skin: fSkin },
        { x: cx, y: sr.yBot, z: sr.z, u: 1.0, v, skin: fSkin },
      ]);
    }
    b.addLoftTube(ENEMY_MAT_SLOT.ARMOR, bootRings, true);
  }
}

function addSoldierUniqueSilhouette(b: EnemyMeshBuilder, lod: EnemyLodLevel): void {
  const headSkin = makeSkin([['head', 1]]);
  const segs = lod === 0 ? 16 : lod === 1 ? 10 : 8;

  // 1. Broken Kettle/Barbute Helmet (y = 1.57 .. 1.85 unscaled -> 1.80m scaled) with jagged broken left rim
  const helmRows = [
    { y: 1.575, rx: 0.096, rz: 0.114, brim: 0.032 },
    { y: 1.635, rx: 0.102, rz: 0.118, brim: 0.01 },
    { y: 1.72, rx: 0.098, rz: 0.112, brim: 0 },
    { y: 1.795, rx: 0.072, rz: 0.082, brim: 0 },
    { y: 1.848, rx: 0.022, rz: 0.028, brim: 0 },
  ];
  const step = lod === 2 ? 2 : 1;
  const helmRings: RingPt[][] = [];
  for (let r = 0; r < helmRows.length; r += step) {
    const row = helmRows[r];
    if (!row) continue;
    const ring: RingPt[] = [];
    for (let k = 0; k < segs; k += 1) {
      const ang = (k / segs) * Math.PI * 2;
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
      // Broken jagged left-side notch on kettle brim
      const brokenNotch = cosA < -0.25 && r === 0 ? 0.024 * Math.sin(k * 2.1) : 0;
      const flare = row.brim * (cosA < -0.2 ? 0.45 : 1.0);
      ring.push({
        x: cosA * (row.rx + flare),
        y: row.y + brokenNotch,
        z: sinA * (row.rz + flare),
        u: k / segs,
        v: (row.y - 1.575) / 0.273,
        skin: headSkin,
      });
    }
    helmRings.push(ring);
  }
  b.addLoftTube(ENEMY_MAT_SLOT.ARMOR, helmRings, true);

  // Inset dark visor plate (#0A0C0E) — no exposed face
  const vCols = lod === 0 ? 6 : 4;
  const vRows = lod === 0 ? 4 : 2;
  const fVisor: RingPt[][] = [];
  const bVisor: RingPt[][] = [];
  for (let r = 0; r <= vRows; r += 1) {
    const v = r / vRows;
    const y = 1.605 + v * 0.078;
    const fRow: RingPt[] = [];
    const bRow: RingPt[] = [];
    for (let c = 0; c <= vCols; c += 1) {
      const u = c / vCols;
      const nx = u * 2 - 1;
      const x = nx * 0.064;
      const z = 0.122 * (1 - nx * nx * 0.25);
      fRow.push({ x, y, z: z + 0.006, u, v, skin: headSkin });
      bRow.push({ x, y, z: z - 0.01, u, v, skin: headSkin });
    }
    fVisor.push(fRow);
    bVisor.push(bRow);
  }
  b.addCurvedPlate(ENEMY_MAT_SLOT.VISOR, fVisor, bVisor, ENEMY_MAT_SLOT.ARMOR);

  // 2. Asymmetric light shoulder caps
  for (const side of ['l', 'r'] as const) {
    const sign = side === 'l' ? -1 : 1;
    const shSkin = makeSkin([
      [side === 'l' ? 'clavicle_l' : 'clavicle_r', 0.35],
      [side === 'l' ? 'upper_arm_l' : 'upper_arm_r', 0.65],
    ]);
    const pRows = lod === 0 ? 4 : 2;
    const pCols = lod === 0 ? 8 : 4;
    const front: RingPt[][] = [];
    const back: RingPt[][] = [];
    for (let r = 0; r <= pRows; r += 1) {
      const v = r / pRows;
      const fRow: RingPt[] = [];
      const bRow: RingPt[] = [];
      for (let c = 0; c <= pCols; c += 1) {
        const u = c / pCols;
        const phi = (u - 0.5) * Math.PI;
        const jagged = side === 'r' && r === pRows ? (c % 2 === 0 ? -0.018 : 0.012) : 0;
        const theta = -0.25 + v * 0.85;
        const rad = 0.082;
        const x = sign * (0.205 + Math.sin(theta) * rad * 0.7);
        const y = 1.495 + Math.cos(theta) * rad * 0.65 - v * 0.025 + jagged;
        const z = Math.sin(phi) * rad;
        fRow.push({ x: x + sign * 0.008, y: y + 0.005, z, u, v, skin: shSkin });
        bRow.push({ x: x - sign * 0.008, y: y - 0.005, z: z * 0.94, u, v, skin: shSkin });
      }
      front.push(fRow);
      back.push(bRow);
    }
    b.addCurvedPlate(ENEMY_MAT_SLOT.ARMOR, front, back, ENEMY_MAT_SLOT.ACCENT);
  }

  // 3. Ragged / tattered cloth tunic skirt (y = 1.07 down to ragged hem y = 0.66..0.76)
  const skirtCols = lod === 0 ? 16 : lod === 1 ? 10 : 8;
  const skirtRows = lod === 0 ? 6 : 3;
  const fSkirt: RingPt[][] = [];
  const bSkirt: RingPt[][] = [];
  for (let r = 0; r <= skirtRows; r += 1) {
    const v = r / skirtRows;
    const fRow: RingPt[] = [];
    const bRow: RingPt[] = [];
    for (let c = 0; c <= skirtCols; c += 1) {
      const u = c / skirtCols;
      const ang = u * Math.PI * 2;
      // Ragged sawtooth hem tear
      const tear =
        v > 0.55
          ? (Math.sin(u * Math.PI * 10) * 0.045 + Math.cos(u * Math.PI * 6) * 0.025) *
            ((v - 0.55) / 0.45)
          : 0;
      const y = 1.07 - v * 0.36 + tear;
      const radX = 0.165 + v * 0.055;
      const radZ = 0.125 + v * 0.05;
      const x = Math.cos(ang) * radX;
      const z = Math.sin(ang) * radZ;
      const skin =
        v < 0.35
          ? makeSkin([
              ['pelvis', 0.75],
              ['spine_01', 0.25],
            ])
          : x < -0.02
            ? makeSkin([
                ['pelvis', 0.45],
                ['upper_leg_l', 0.55],
              ])
            : x > 0.02
              ? makeSkin([
                  ['pelvis', 0.45],
                  ['upper_leg_r', 0.55],
                ])
              : makeSkin([['pelvis', 1]]);
      fRow.push({ x: x * 1.03, y, z: z * 1.03, u, v, skin });
      bRow.push({ x: x * 0.97, y, z: z * 0.97, u, v, skin });
    }
    fSkirt.push(fRow);
    bSkirt.push(bRow);
  }
  b.addCurvedPlate(ENEMY_MAT_SLOT.CLOTH, fSkirt, bSkirt, ENEMY_MAT_SLOT.CLOTH);
}

function addEliteUniqueSilhouette(b: EnemyMeshBuilder, lod: EnemyLodLevel): void {
  const headSkin = makeSkin([['head', 1]]);
  const segs = lod === 0 ? 18 : lod === 1 ? 12 : 8;

  // 1. Heavy Greathelm (y = 1.56 .. 1.80 unscaled) + Raised 3-Tine Crown Crest reaching 1.85 unscaled (= 2.05m scaled!)
  const helmRows = [
    { y: 1.56, rx: 0.108, rz: 0.126, peak: 0.01 },
    { y: 1.65, rx: 0.112, rz: 0.132, peak: 0.02 },
    { y: 1.74, rx: 0.106, rz: 0.124, peak: 0.018 },
    { y: 1.795, rx: 0.082, rz: 0.095, peak: 0.012 },
  ];
  const step = lod === 2 ? 2 : 1;
  const helmRings: RingPt[][] = [];
  for (let r = 0; r < helmRows.length; r += step) {
    const row = helmRows[r];
    if (!row) continue;
    const ring: RingPt[] = [];
    for (let k = 0; k < segs; k += 1) {
      const ang = (k / segs) * Math.PI * 2;
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
      const keel = sinA >= 0 ? Math.pow(sinA, 4) * row.peak : 0;
      ring.push({
        x: cosA * row.rx,
        y: row.y,
        z: sinA * row.rz + keel,
        u: k / segs,
        v: (row.y - 1.56) / 0.24,
        skin: headSkin,
      });
    }
    helmRings.push(ring);
  }
  b.addLoftTube(ENEMY_MAT_SLOT.ARMOR, helmRings, true);

  // Inset dark visor (#0A0C0E) behind T-bar face guard
  const vCols = lod === 0 ? 6 : 4;
  const vRows = lod === 0 ? 4 : 2;
  const fVisor: RingPt[][] = [];
  const bVisor: RingPt[][] = [];
  for (let r = 0; r <= vRows; r += 1) {
    const v = r / vRows;
    const y = 1.605 + v * 0.095;
    const fRow: RingPt[] = [];
    const bRow: RingPt[] = [];
    for (let c = 0; c <= vCols; c += 1) {
      const u = c / vCols;
      const nx = u * 2 - 1;
      const x = nx * 0.072;
      const z = 0.136 * (1 - nx * nx * 0.2);
      fRow.push({ x, y, z: z + 0.008, u, v, skin: headSkin });
      bRow.push({ x, y, z: z - 0.012, u, v, skin: headSkin });
    }
    fVisor.push(fRow);
    bVisor.push(bRow);
  }
  b.addCurvedPlate(ENEMY_MAT_SLOT.VISOR, fVisor, bVisor, ENEMY_MAT_SLOT.ACCENT);

  // Distinctive Raised 3-Tine Crown Crest atop Greathelm (reaching y = 1.85 unscaled -> 2.05m!)
  const crownTines = [
    { x0: 0, x1: 0, z0: 0.06, z1: 0.03, y0: 1.775, y1: 1.85, rx: 0.015, rz: 0.026 },
    { x0: -0.055, x1: -0.088, z0: 0.04, z1: -0.02, y0: 1.765, y1: 1.842, rx: 0.012, rz: 0.022 },
    { x0: 0.055, x1: 0.088, z0: 0.04, z1: -0.02, y0: 1.765, y1: 1.842, rx: 0.012, rz: 0.022 },
  ];
  for (const t of crownTines) {
    const rings = [0, 0.5, 1].map((s) => {
      const x = lerp(t.x0, t.x1, s);
      const y = lerp(t.y0, t.y1, s);
      const z = lerp(t.z0, t.z1, s);
      const rx = t.rx * (1 - s * 0.72);
      const rz = t.rz * (1 - s * 0.65);
      return [
        { x: x + rx, y, z, u: 0, v: s, skin: headSkin },
        { x, y, z: z + rz, u: 0.25, v: s, skin: headSkin },
        { x: x - rx, y, z, u: 0.5, v: s, skin: headSkin },
        { x, y, z: z - rz, u: 0.75, v: s, skin: headSkin },
      ];
    });
    b.addLoftTube(ENEMY_MAT_SLOT.ACCENT, rings, true);
  }

  // 2. Broad Multi-Lame Horned Pauldrons (both shoulders)
  const pCols = lod === 0 ? 10 : lod === 1 ? 6 : 4;
  const pRows = lod === 0 ? 5 : 3;
  for (const side of ['l', 'r'] as const) {
    const sign = side === 'l' ? -1 : 1;
    const pSkin = makeSkin([
      [side === 'l' ? 'clavicle_l' : 'clavicle_r', 0.35],
      [side === 'l' ? 'upper_arm_l' : 'upper_arm_r', 0.65],
    ]);
    for (let lame = 0; lame < (lod === 2 ? 2 : 3); lame += 1) {
      const front: RingPt[][] = [];
      const back: RingPt[][] = [];
      const rad = 0.115 + lame * 0.014;
      const yBase = 1.535 - lame * 0.048;
      const xBase = sign * (0.22 + lame * 0.026);
      for (let r = 0; r <= pRows; r += 1) {
        const v = r / pRows;
        const fRow: RingPt[] = [];
        const bRow: RingPt[] = [];
        const theta = -0.4 + v * 1.25;
        for (let c = 0; c <= pCols; c += 1) {
          const u = c / pCols;
          const phi = (u - 0.5) * Math.PI * 1.2;
          const x = xBase + sign * Math.sin(theta) * rad * 0.85;
          const y = yBase + Math.cos(theta) * rad * 0.74 - v * 0.032;
          const z = Math.sin(phi) * rad * 1.1;
          fRow.push({ x: x + sign * 0.012, y: y + 0.008, z, u, v, skin: pSkin });
          bRow.push({ x: x - sign * 0.01, y: y - 0.008, z: z * 0.94, u, v, skin: pSkin });
        }
        front.push(fRow);
        back.push(bRow);
      }
      b.addCurvedPlate(
        lame === 0 ? ENEMY_MAT_SLOT.ACCENT : ENEMY_MAT_SLOT.ARMOR,
        front,
        back,
        ENEMY_MAT_SLOT.ACCENT,
      );
    }

    // Swept shoulder horn
    const hornRings = [0, 0.5, 1].map((s) => {
      const hx = sign * (0.24 + s * 0.11);
      const hy = 1.57 + s * 0.12;
      const hz = -0.01 - s * 0.03;
      const rad = 0.022 * (1 - s * 0.78);
      return [
        { x: hx + rad, y: hy, z: hz, u: 0, v: s, skin: pSkin },
        { x: hx, y: hy, z: hz + rad, u: 0.25, v: s, skin: pSkin },
        { x: hx - rad, y: hy, z: hz, u: 0.5, v: s, skin: pSkin },
        { x: hx, y: hy, z: hz - rad, u: 0.75, v: s, skin: pSkin },
      ];
    });
    b.addLoftTube(ENEMY_MAT_SLOT.ACCENT, hornRings, true);
  }

  // 3. Heavy Tabard (front & back weathered cloth banners hanging over heavy cuisses)
  const tabRows = lod === 0 ? 8 : 4;
  const tabCols = lod === 0 ? 6 : 3;
  for (const dir of [1, -1] as const) {
    const front: RingPt[][] = [];
    const back: RingPt[][] = [];
    for (let r = 0; r <= tabRows; r += 1) {
      const v = r / tabRows;
      const y = 1.08 - v * 0.48;
      const hw = 0.12 + v * 0.045;
      const z = dir * (0.145 + v * 0.04);
      const skin =
        v < 0.35
          ? makeSkin([
              ['pelvis', 0.8],
              ['spine_01', 0.2],
            ])
          : makeSkin([
              ['pelvis', 0.5],
              ['upper_leg_l', 0.25],
              ['upper_leg_r', 0.25],
            ]);
      const fRow: RingPt[] = [];
      const bRow: RingPt[] = [];
      for (let c = 0; c <= tabCols; c += 1) {
        const u = c / tabCols;
        const x = (u * 2 - 1) * hw;
        fRow.push({ x, y, z: z + dir * 0.008, u, v, skin });
        bRow.push({ x, y, z: z - dir * 0.008, u, v, skin });
      }
      front.push(fRow);
      back.push(bRow);
    }
    b.addCurvedPlate(ENEMY_MAT_SLOT.CLOTH, front, back, ENEMY_MAT_SLOT.ACCENT);
  }
}

function buildEnemyBodyLod(
  scene: Scene,
  variant: EnemyMeshVariant,
  lod: EnemyLodLevel,
  name: string,
  materials: EnemyMaterialSet,
  rigDef: HumanoidRigDefinition,
): { mesh: Mesh; tris: number; validation: SkinWeightValidationResult } {
  const scale = (variant === 'elite' ? ELITE_HEIGHT_M : SOLDIER_HEIGHT_M) / HERO_REF_HEIGHT_M;
  const b = new EnemyMeshBuilder(scale, true);
  addHumanCoreBody(b, variant, lod);
  if (variant === 'soldier') {
    addSoldierUniqueSilhouette(b, lod);
  } else {
    addEliteUniqueSilhouette(b, lod);
  }
  return b.buildMesh(scene, name, materials.multiMaterial, rigDef.joints.length);
}

function buildEnemySwordLod(
  scene: Scene,
  variant: EnemyMeshVariant,
  lod: EnemyLodLevel,
  name: string,
  materials: EnemyMaterialSet,
): { mesh: Mesh; tris: number; baseLocal: Vec3; tipLocal: Vec3 } {
  const b = new EnemyMeshBuilder(1, false);
  const skin = makeSkin([['root', 1]]);
  // Soldier notched arming sword: 0.88m (-0.12 .. +0.76)
  // Elite heavy greatsword: 1.45m (-0.19 .. +1.26)
  const pommelY = variant === 'elite' ? -0.19 : -0.12;
  const guardY = variant === 'elite' ? 0.14 : 0.08;
  const tipY = variant === 'elite' ? 1.26 : 0.76;
  const baseHalfW = variant === 'elite' ? 0.044 : 0.028;
  const guardHalfSpan = variant === 'elite' ? 0.175 : 0.105;

  const segs = lod === 0 ? 16 : lod === 1 ? 8 : 4;
  const bladeRings: RingPt[][] = [];
  for (let i = 0; i <= segs; i += 1) {
    const t = i / segs;
    const y = lerp(guardY + 0.02, tipY - 0.04, t);
    const notch =
      variant === 'soldier' && (i === Math.floor(segs * 0.4) || i === Math.floor(segs * 0.7))
        ? 0.65
        : 1.0;
    const hw = baseHalfW * (1 - t * 0.42) * notch;
    const hz = (variant === 'elite' ? 0.01 : 0.007) * (1 - t * 0.5);
    bladeRings.push([
      { x: hw, y, z: 0, u: 0, v: t, skin },
      { x: 0, y, z: hz, u: 0.25, v: t, skin },
      { x: -hw, y, z: 0, u: 0.5, v: t, skin },
      { x: 0, y, z: -hz, u: 0.75, v: t, skin },
    ]);
  }
  b.addLoftTube(ENEMY_MAT_SLOT.ARMOR, bladeRings, false);

  // Tip pyramid
  const lastRing = bladeRings[bladeRings.length - 1];
  if (lastRing) {
    const baseIdxs = lastRing.map((p) => b.addVertex(p.x, p.y, p.z, p.u, p.v, skin));
    const tipIdx = b.addVertex(0, tipY, 0, 0.5, 1, skin);
    for (let i = 0; i < baseIdxs.length; i += 1) {
      const next = (i + 1) % baseIdxs.length;
      const p0 = lastRing[i]!;
      const p1 = lastRing[next]!;
      b.addTriangleOutward(
        ENEMY_MAT_SLOT.ARMOR,
        baseIdxs[i] ?? 0,
        baseIdxs[next] ?? 0,
        tipIdx,
        (p0.x + p1.x) * 0.5,
        0.02,
        (p0.z + p1.z) * 0.5,
      );
    }
  }

  // Crossguard
  const gSegs = lod === 0 ? 8 : 4;
  const gRings: RingPt[][] = [];
  for (let i = 0; i <= gSegs; i += 1) {
    const u = i / gSegs;
    const s = u * 2 - 1;
    const x = s * guardHalfSpan;
    const y = guardY + (variant === 'elite' ? Math.pow(Math.abs(s), 1.6) * 0.045 : 0);
    const r = variant === 'elite' ? 0.018 : 0.012;
    gRings.push([
      { x, y: y + r, z: 0, u, v: 0, skin },
      { x, y, z: r, u, v: 0.25, skin },
      { x, y: y - r, z: 0, u, v: 0.5, skin },
      { x, y, z: -r, u, v: 0.75, skin },
    ]);
  }
  b.addLoftTube(ENEMY_MAT_SLOT.ACCENT, gRings, true);

  // Grip & Pommel
  const gripSides = lod === 0 ? 8 : 6;
  const gripRings = [pommelY + 0.05, guardY].map((gy, gi) => {
    const ring: RingPt[] = [];
    for (let k = 0; k < gripSides; k += 1) {
      const a = (k / gripSides) * Math.PI * 2;
      ring.push({
        x: Math.cos(a) * 0.015,
        y: gy,
        z: Math.sin(a) * 0.018,
        u: k / gripSides,
        v: gi,
        skin,
      });
    }
    return ring;
  });
  b.addLoftTube(ENEMY_MAT_SLOT.LEATHER, gripRings, true);

  const pommelRings = [pommelY, pommelY + 0.025, pommelY + 0.05].map((py, pi) => {
    const rad = pi === 1 ? (variant === 'elite' ? 0.032 : 0.024) : 0.012;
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
  b.addLoftTube(ENEMY_MAT_SLOT.ACCENT, pommelRings, true);

  const built = b.buildMesh(scene, name, materials.multiMaterial, 1);
  return {
    mesh: built.mesh,
    tris: built.tris,
    baseLocal: { x: 0, y: guardY + 0.02, z: 0 },
    tipLocal: { x: 0, y: tipY, z: 0 },
  };
}

function buildEnemyShieldLod(
  scene: Scene,
  variant: EnemyMeshVariant,
  lod: EnemyLodLevel,
  name: string,
  materials: EnemyMaterialSet,
): { mesh: Mesh; tris: number } {
  const b = new EnemyMeshBuilder(1, false);
  const skin = makeSkin([['root', 1]]);
  const cols = lod === 0 ? 10 : lod === 1 ? 6 : 4;
  const rows = lod === 0 ? 12 : lod === 1 ? 6 : 4;

  // Soldier cracked shield: 0.56m tall x 0.42m wide; Elite tower shield: 0.95m tall x 0.54m wide
  const height = variant === 'elite' ? 0.95 : 0.56;
  const maxHW = variant === 'elite' ? 0.27 : 0.21;
  const yStart = -height * 0.5;

  const fGrid: RingPt[][] = [];
  const bGrid: RingPt[][] = [];
  for (let r = 0; r <= rows; r += 1) {
    const v = r / rows;
    const hw =
      variant === 'elite'
        ? maxHW * (v < 0.16 ? 0.72 + (v / 0.16) * 0.28 : 1.0)
        : maxHW * (v < 0.5 ? 0.25 + (v / 0.5) * 0.75 : 1.0 - (v - 0.5) * 0.12);
    const fRow: RingPt[] = [];
    const bRow: RingPt[] = [];
    for (let c = 0; c <= cols; c += 1) {
      const u = c / cols;
      const nx = u * 2 - 1;
      const x = nx * hw;
      const crack =
        variant === 'soldier' && r > rows * 0.65 && c === Math.floor(cols * 0.75) ? -0.022 : 0;
      const y = yStart + v * height + crack;
      const zCurve = 0.048 * (1 - nx * nx) - 0.014;
      fRow.push({ x, y, z: zCurve + 0.014, u, v, skin });
      bRow.push({ x, y, z: zCurve - 0.014, u, v, skin });
    }
    fGrid.push(fRow);
    bGrid.push(bRow);
  }
  b.addCurvedPlate(
    variant === 'elite' ? ENEMY_MAT_SLOT.ARMOR : ENEMY_MAT_SLOT.LEATHER,
    fGrid,
    bGrid,
    ENEMY_MAT_SLOT.ACCENT,
  );

  // Raised shield boss
  const bossSides = lod === 0 ? 10 : 6;
  const bossRings = [
    { z: 0.04, r: variant === 'elite' ? 0.11 : 0.075 },
    { z: 0.072, r: variant === 'elite' ? 0.055 : 0.036 },
  ].map((bp, bi) => {
    const ring: RingPt[] = [];
    for (let k = 0; k < bossSides; k += 1) {
      const a = (k / bossSides) * Math.PI * 2;
      ring.push({
        x: Math.cos(a) * bp.r,
        y: Math.sin(a) * bp.r,
        z: bp.z,
        u: k / bossSides,
        v: bi,
        skin,
      });
    }
    return ring;
  });
  b.addLoftTube(ENEMY_MAT_SLOT.ACCENT, bossRings, true);

  const built = b.buildMesh(scene, name, materials.multiMaterial, 1);
  return { mesh: built.mesh, tris: built.tris };
}

function createEnemyAssetInternal(
  scene: Scene,
  variant: EnemyMeshVariant,
  options: EnemyAssetOptions = {},
): GeneratedEnemyMeshAsset {
  const isElite = variant === 'elite';
  const id = isElite ? 'AC-EN-ELITE' : 'AC-EN-SOLDIER';
  const enemyId = isElite ? 'fallen-knight' : 'hollow-soldier';
  const rigDef = isElite ? ELITE_RIG_DEF : SOLDIER_RIG_DEF;
  const prefix = options.namePrefix ?? (isElite ? 'ac-en-elite' : 'ac-en-soldier');
  const seed = options.seed ?? (isElite ? 2003 : 2001);
  const texSize = options.textureSize ?? 256;

  const materials = createEnemyMaterialSet(scene, variant, texSize, seed, prefix);
  const root = new TransformNode(`${prefix}-root`, scene);
  const rig = createBabylonHumanoidRig(scene, `${prefix}-rig`, rigDef);

  const body0 = buildEnemyBodyLod(scene, variant, 0, `${prefix}-lod0`, materials, rigDef);
  const body1 = buildEnemyBodyLod(scene, variant, 1, `${prefix}-lod1`, materials, rigDef);
  const body2 = buildEnemyBodyLod(scene, variant, 2, `${prefix}-lod2`, materials, rigDef);
  const lods: readonly [Mesh, Mesh, Mesh] = [body0.mesh, body1.mesh, body2.mesh];

  for (let i = 0; i < lods.length; i += 1) {
    const m = lods[i]!;
    m.parent = root;
    m.position = Vector3.Zero();
    m.setPivotMatrix(Matrix.Identity());
    m.skeleton = rig.skeleton;
    m.setEnabled(i === 0);
  }
  rig.attachSocketsToMesh(lods[0]);

  const w0 = buildEnemySwordLod(scene, variant, 0, `${prefix}-wpn-lod0`, materials);
  const w1 = buildEnemySwordLod(scene, variant, 1, `${prefix}-wpn-lod1`, materials);
  const w2 = buildEnemySwordLod(scene, variant, 2, `${prefix}-wpn-lod2`, materials);
  const weaponLods: readonly [Mesh, Mesh, Mesh] = [w0.mesh, w1.mesh, w2.mesh];
  for (let i = 0; i < weaponLods.length; i += 1) {
    const m = weaponLods[i]!;
    m.parent = rig.weaponSocket;
    m.position = Vector3.Zero();
    m.setEnabled(i === 0);
  }

  const s0 = buildEnemyShieldLod(scene, variant, 0, `${prefix}-shd-lod0`, materials);
  const s1 = buildEnemyShieldLod(scene, variant, 1, `${prefix}-shd-lod1`, materials);
  const s2 = buildEnemyShieldLod(scene, variant, 2, `${prefix}-shd-lod2`, materials);
  const shieldLods: readonly [Mesh, Mesh, Mesh] = [s0.mesh, s1.mesh, s2.mesh];
  for (let i = 0; i < shieldLods.length; i += 1) {
    const m = shieldLods[i]!;
    m.parent = rig.shieldSocket;
    m.position = Vector3.Zero();
    m.setEnabled(i === 0);
  }

  return {
    id,
    enemyId,
    root,
    heroOrEnemyRoot: root,
    lods,
    rig,
    rigDef,
    weaponMesh: w0.mesh,
    shieldMesh: s0.mesh,
    weaponLods,
    shieldLods,
    weaponBaseLocal: w0.baseLocal,
    weaponTipLocal: w0.tipLocal,
    triangleCounts: [body0.tris, body1.tris, body2.tris],
    weaponTriangleCounts: [w0.tris, w1.tris, w2.tris],
    shieldTriangleCounts: [s0.tris, s1.tris, s2.tris],
    heightM: isElite ? ELITE_HEIGHT_M : SOLDIER_HEIGHT_M,
    weightValidations: [body0.validation, body1.validation, body2.validation],
    setLod(level: EnemyLodLevel): void {
      for (let i = 0; i < 3; i += 1) {
        lods[i]?.setEnabled(i === level);
        weaponLods[i]?.setEnabled(i === level);
        shieldLods[i]?.setEnabled(i === level);
      }
      const targetBody = lods[level];
      if (targetBody) {
        rig.attachSocketsToMesh(targetBody);
      }
    },
    setWireframe(enabled: boolean): void {
      for (const m of materials.materials) {
        m.wireframe = enabled;
      }
    },
    dispose(): void {
      for (const m of weaponLods) m.dispose(false, false);
      for (const m of shieldLods) m.dispose(false, false);
      for (const m of lods) m.dispose(false, false);
      rig.dispose();
      root.dispose();
      materials.dispose();
    },
  };
}

export function createHollowSoldierAsset(
  scene: Scene,
  options: EnemyAssetOptions = {},
): GeneratedEnemyMeshAsset {
  return createEnemyAssetInternal(scene, 'soldier', options);
}

export function createFallenKnightAsset(
  scene: Scene,
  options: EnemyAssetOptions = {},
): GeneratedEnemyMeshAsset {
  return createEnemyAssetInternal(scene, 'elite', options);
}
