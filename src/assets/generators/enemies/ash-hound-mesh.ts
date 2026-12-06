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
import { ASHEN_PALETTE, periodicFbm, periodicVoronoi } from '../../materials/procedural-pbr';
import type { SkinWeightValidationResult } from '../rigs/humanoid-rig';
import {
  HOUND_BONE_INDEX,
  HOUND_RIG_DEF,
  HOUND_SHOULDER_HEIGHT_M,
  validateHoundSkinWeights,
  type HoundBoneName,
} from '../rigs/hound-rig';

export type HoundLodLevel = 0 | 1 | 2;

export const HOUND_LOD_TRIS_BUDGET: readonly [number, number, number] = [18000, 8000, 3000];

export const HOUND_MATERIAL_SLOT = {
  HIDE: 0,
  BONE: 1,
  ASH_PLATE: 2,
  FISSURE_GLOW: 3,
} as const;

export interface HoundMaterialSet {
  readonly hide: PBRMaterial;
  readonly bone: PBRMaterial;
  readonly ashPlate: PBRMaterial;
  readonly fissureGlow: PBRMaterial;
  readonly multiMaterial: MultiMaterial;
  readonly textures: readonly RawTexture[];
  dispose(): void;
}

export interface GeneratedHoundMeshAsset {
  readonly id: 'AC-EN-HOUND';
  readonly root: TransformNode;
  readonly lods: readonly [Mesh, Mesh, Mesh];
  readonly triangleCounts: readonly [number, number, number];
  readonly shoulderHeightM: number;
  readonly weightValidations: readonly [
    SkinWeightValidationResult,
    SkinWeightValidationResult,
    SkinWeightValidationResult,
  ];
  readonly materials: HoundMaterialSet;
  setLod(level: HoundLodLevel): void;
  setWireframe(enabled: boolean): void;
  dispose(): void;
}

interface HoundSkinInfluence {
  readonly bones: readonly [number, number, number, number];
  readonly weights: readonly [number, number, number, number];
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

function heightToNormalRgba(heights: Float32Array, size: number, strength: number): Uint8Array {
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

export function createHoundMaterialSet(
  scene: Scene,
  seed = 2002,
  textureSize: 128 | 256 | 512 = 256,
  namePrefix = 'ac-mat-hound',
): HoundMaterialSet {
  const textures: RawTexture[] = [];
  const count = textureSize * textureSize;

  const [inkR, inkG, inkB] = hexToRgbTuple(ASHEN_PALETTE.ink950);
  const [ironR, ironG, ironB] = hexToRgbTuple(ASHEN_PALETTE.iron900);
  const [ashR, ashG, ashB] = hexToRgbTuple(ASHEN_PALETTE.ash700);
  const [boneR, boneG, boneB] = hexToRgbTuple(ASHEN_PALETTE.bone100);
  const [ember5R, ember5G, ember5B] = hexToRgbTuple(ASHEN_PALETTE.ember500);
  const [bloodR, bloodG, bloodB] = hexToRgbTuple(ASHEN_PALETTE.blood600);

  const buildPbrSlot = (
    slotName: string,
    kind: 'hide' | 'bone' | 'plate',
    bumpLevel: number,
  ): PBRMaterial => {
    const albedo = new Uint8Array(count * 4);
    const orm = new Uint8Array(count * 4);
    const heights = new Float32Array(count);

    for (let y = 0; y < textureSize; y += 1) {
      const v = y / textureSize;
      for (let x = 0; x < textureSize; x += 1) {
        const u = x / textureSize;
        const px = y * textureSize + x;
        const fbm = periodicFbm(
          u,
          v,
          7,
          4,
          seed + (kind === 'bone' ? 91 : kind === 'plate' ? 173 : 11),
        );
        const vor = periodicVoronoi(u, v, 10, seed + (kind === 'bone' ? 211 : 47));

        if (kind === 'hide') {
          const sinew = clamp01(1 - vor.edge * 4.5);
          const ashDust = clamp01((fbm - 0.55) * 2.2);
          let r = lerp(inkR + 4, ironR + 12, fbm);
          let g = lerp(inkG + 4, ironG + 11, fbm);
          let b = lerp(inkB + 5, ironB + 10, fbm);
          r = lerp(r, ashR * 0.85, ashDust * 0.45);
          g = lerp(g, ashG * 0.85, ashDust * 0.45);
          b = lerp(b, ashB * 0.82, ashDust * 0.45);
          r = lerp(r, bloodR * 0.45, sinew * 0.3);
          writeRgba(albedo, px, r, g, b);
          const ao = lerp(0.72, 1.0, 1 - sinew * 0.55);
          const rough = lerp(0.72, 0.92, clamp01(fbm * 0.7 + ashDust * 0.3));
          writeRgba(orm, px, ao * 255, rough * 255, 12);
          heights[px] = 0.45 + (fbm - 0.5) * 0.35 - sinew * 0.3;
        } else if (kind === 'bone') {
          const crack = clamp01(1 - vor.edge * 6.5);
          const shade = clamp01(0.45 + fbm * 0.45 - crack * 0.45);
          const r = lerp(ashR + 8, boneR * 0.92, shade);
          const g = lerp(ashG + 6, boneG * 0.9, shade);
          const b = lerp(ashB + 4, boneB * 0.84, shade);
          writeRgba(albedo, px, r, g, b);
          const ao = lerp(0.68, 1.0, 1 - crack * 0.6);
          const rough = lerp(0.66, 0.88, clamp01(1 - shade * 0.35));
          writeRgba(orm, px, ao * 255, rough * 255, 6);
          heights[px] = 0.55 + (fbm - 0.5) * 0.25 - crack * 0.42;
        } else {
          const wear = clamp01(fbm * 0.65 + (1 - vor.f1) * 0.35);
          const r = lerp(ironR + 8, ashR + 14, wear);
          const g = lerp(ironG + 10, ashG + 15, wear);
          const b = lerp(ironB + 12, ashB + 16, wear);
          writeRgba(albedo, px, r, g, b);
          const ao = lerp(0.75, 1.0, vor.edge * 1.4);
          const rough = lerp(0.54, 0.76, clamp01(1 - wear * 0.4));
          writeRgba(orm, px, ao * 255, rough * 255, 96);
          heights[px] = 0.5 + (fbm - 0.5) * 0.3;
        }
      }
    }

    const normal = heightToNormalRgba(heights, textureSize, 2.5);
    const albedoTex = RawTexture.CreateRGBATexture(
      albedo,
      textureSize,
      textureSize,
      scene,
      true,
      false,
      Texture.TRILINEAR_SAMPLINGMODE,
      Constants.TEXTURETYPE_UNSIGNED_BYTE,
      undefined,
      true,
    );
    albedoTex.name = `${slotName}-albedo`;
    albedoTex.wrapU = Texture.WRAP_ADDRESSMODE;
    albedoTex.wrapV = Texture.WRAP_ADDRESSMODE;

    const normalTex = RawTexture.CreateRGBATexture(
      normal,
      textureSize,
      textureSize,
      scene,
      true,
      false,
      Texture.TRILINEAR_SAMPLINGMODE,
      Constants.TEXTURETYPE_UNSIGNED_BYTE,
      undefined,
      false,
    );
    normalTex.name = `${slotName}-normal`;
    normalTex.wrapU = Texture.WRAP_ADDRESSMODE;
    normalTex.wrapV = Texture.WRAP_ADDRESSMODE;

    const ormTex = RawTexture.CreateRGBATexture(
      orm,
      textureSize,
      textureSize,
      scene,
      true,
      false,
      Texture.TRILINEAR_SAMPLINGMODE,
      Constants.TEXTURETYPE_UNSIGNED_BYTE,
      undefined,
      false,
    );
    ormTex.name = `${slotName}-orm`;
    ormTex.wrapU = Texture.WRAP_ADDRESSMODE;
    ormTex.wrapV = Texture.WRAP_ADDRESSMODE;

    textures.push(albedoTex, normalTex, ormTex);

    const mat = new PBRMaterial(slotName, scene);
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
    mat.environmentIntensity = 0.78;
    return mat;
  };

  const hide = buildPbrSlot(`${namePrefix}-hide`, 'hide', 0.85);
  const bone = buildPbrSlot(`${namePrefix}-bone`, 'bone', 0.8);
  const ashPlate = buildPbrSlot(`${namePrefix}-ash-plate`, 'plate', 0.72);

  const fissureGlow = new PBRMaterial(`${namePrefix}-fissure-glow`, scene);
  fissureGlow.albedoColor = Color3.FromHexString(ASHEN_PALETTE.blood600);
  fissureGlow.emissiveColor = new Color3(
    (ember5R / 255) * 1.35 + (bloodR / 255) * 0.65,
    (ember5G / 255) * 1.1 + (bloodG / 255) * 0.4,
    (ember5B / 255) * 0.9 + (bloodB / 255) * 0.35,
  );
  fissureGlow.metallic = 0.1;
  fissureGlow.roughness = 0.45;

  const multiMaterial = new MultiMaterial(`${namePrefix}-multi`, scene);
  multiMaterial.subMaterials = [hide, bone, ashPlate, fissureGlow];

  return {
    hide,
    bone,
    ashPlate,
    fissureGlow,
    multiMaterial,
    textures,
    dispose(): void {
      multiMaterial.dispose(false, false);
      hide.dispose(true, false);
      bone.dispose(true, false);
      ashPlate.dispose(true, false);
      fissureGlow.dispose(true, false);
      for (const tex of textures) {
        tex.dispose();
      }
    },
  };
}

function makeSkin(entries: readonly (readonly [HoundBoneName, number])[]): HoundSkinInfluence {
  const b: [number, number, number, number] = [0, 0, 0, 0];
  const w: [number, number, number, number] = [0, 0, 0, 0];
  let sum = 0;
  for (let i = 0; i < Math.min(4, entries.length); i += 1) {
    const entry = entries[i];
    if (!entry) continue;
    b[i] = HOUND_BONE_INDEX[entry[0]];
    w[i] = Math.max(0, entry[1]);
    sum += w[i] ?? 0;
  }
  if (sum <= 1e-8) {
    return { bones: [0, 0, 0, 0], weights: [1, 0, 0, 0] };
  }
  const inv = 1 / sum;
  return {
    bones: b,
    weights: [w[0] * inv, w[1] * inv, w[2] * inv, w[3] * inv],
  };
}

function blendTorsoSkin(z: number): HoundSkinInfluence {
  if (z <= -0.27) {
    const t = clamp01((z + 0.38) / 0.11);
    return makeSkin([
      ['pelvis', 1 - t * 0.4],
      ['spine_01', t * 0.4],
    ]);
  }
  if (z <= -0.05) {
    const t = clamp01((z + 0.27) / 0.22);
    return makeSkin([
      ['pelvis', 0.45 * (1 - t)],
      ['spine_01', 0.55 + 0.2 * (1 - Math.abs(t - 0.5))],
      ['spine_02', 0.45 * t],
    ]);
  }
  if (z <= 0.18) {
    const t = clamp01((z + 0.05) / 0.23);
    return makeSkin([
      ['spine_01', 0.2 * (1 - t)],
      ['spine_02', 0.8 * (1 - t * 0.65)],
      ['chest', 0.72 * t],
    ]);
  }
  if (z <= 0.4) {
    return makeSkin([
      ['spine_02', 0.15],
      ['chest', 0.85],
    ]);
  }
  const neckT = clamp01((z - 0.4) / 0.14);
  return makeSkin([
    ['chest', 1 - neckT],
    ['neck', neckT],
  ]);
}

class HoundGeometryBuilder {
  readonly positions: number[] = [];
  readonly uvs: number[] = [];
  readonly matricesIndices: number[] = [];
  readonly matricesWeights: number[] = [];
  private readonly groups = new Map<number, SubMeshGroup>();

  private getGroup(materialIndex: number): SubMeshGroup {
    let g = this.groups.get(materialIndex);
    if (!g) {
      g = { materialIndex, indices: [] };
      this.groups.set(materialIndex, g);
    }
    return g;
  }

  addVertex(
    x: number,
    y: number,
    z: number,
    u: number,
    v: number,
    skin: HoundSkinInfluence,
  ): number {
    const idx = this.positions.length / 3;
    this.positions.push(x, y, z);
    this.uvs.push(u, v);
    this.matricesIndices.push(skin.bones[0], skin.bones[1], skin.bones[2], skin.bones[3]);
    this.matricesWeights.push(skin.weights[0], skin.weights[1], skin.weights[2], skin.weights[3]);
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
    const group = this.getGroup(materialIndex);
    if (dot >= 0) {
      group.indices.push(a, b, c);
    } else {
      group.indices.push(a, c, b);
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

  addLoftTube(
    materialIndex: number,
    rings: readonly (readonly {
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly u: number;
      readonly v: number;
      readonly skin: HoundSkinInfluence;
    }[])[],
    closedEnds = true,
  ): void {
    if (rings.length < 2) return;
    const ringIndices: number[][] = [];
    const ringCenters: { x: number; y: number; z: number; skin: HoundSkinInfluence }[] = [];

    for (const ring of rings) {
      const idxs: number[] = [];
      let cx = 0;
      let cy = 0;
      let cz = 0;
      for (const p of ring) {
        idxs.push(this.addVertex(p.x, p.y, p.z, p.u, p.v, p.skin));
        cx += p.x;
        cy += p.y;
        cz += p.z;
      }
      const inv = 1 / Math.max(1, ring.length);
      ringIndices.push(idxs);
      ringCenters.push({
        x: cx * inv,
        y: cy * inv,
        z: cz * inv,
        skin: ring[0]?.skin ?? makeSkin([['root', 1]]),
      });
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

    if (closedEnds) {
      const firstRing = ringIndices[0];
      const c0 = ringCenters[0];
      const c1 = ringCenters[1];
      if (firstRing && c0 && c1) {
        const cap0 = this.addVertex(c0.x, c0.y, c0.z, 0.5, 0.5, c0.skin);
        for (let i = 0; i < firstRing.length; i += 1) {
          const next = (i + 1) % firstRing.length;
          this.addTriangleOutward(
            materialIndex,
            cap0,
            firstRing[i] ?? 0,
            firstRing[next] ?? 0,
            c0.x - c1.x,
            c0.y - c1.y,
            c0.z - c1.z,
          );
        }
      }
      const lastIdx = ringIndices.length - 1;
      const lastRing = ringIndices[lastIdx];
      const cLast = ringCenters[lastIdx];
      const cPrev = ringCenters[lastIdx - 1];
      if (lastRing && cLast && cPrev) {
        const cap1 = this.addVertex(cLast.x, cLast.y, cLast.z, 0.5, 0.5, cLast.skin);
        for (let i = 0; i < lastRing.length; i += 1) {
          const next = (i + 1) % lastRing.length;
          this.addTriangleOutward(
            materialIndex,
            cap1,
            lastRing[i] ?? 0,
            lastRing[next] ?? 0,
            cLast.x - cPrev.x,
            cLast.y - cPrev.y,
            cLast.z - cPrev.z,
          );
        }
      }
    }
  }

  addBoxTransformed(
    materialIndex: number,
    matrix: Matrix,
    width: number,
    height: number,
    depth: number,
    skin: HoundSkinInfluence,
    topScale = 1,
  ): void {
    const hw = width * 0.5;
    const hh = height * 0.5;
    const hd = depth * 0.5;

    const localPts: readonly [number, number, number][] = [
      [-hw, -hh, -hd],
      [hw, -hh, -hd],
      [hw, -hh, hd],
      [-hw, -hh, hd],
      [-hw * topScale, hh, -hd * topScale],
      [hw * topScale, hh, -hd * topScale],
      [hw * topScale, hh, hd * topScale],
      [-hw * topScale, hh, hd * topScale],
    ];
    const worldPts = localPts.map(([lx, ly, lz]) =>
      Vector3.TransformCoordinates(new Vector3(lx, ly, lz), matrix),
    );
    const faces: readonly {
      readonly idx: readonly [number, number, number, number];
      readonly n: readonly [number, number, number];
    }[] = [
      { idx: [0, 1, 5, 4], n: [0, 0, -1] },
      { idx: [2, 3, 7, 6], n: [0, 0, 1] },
      { idx: [3, 0, 4, 7], n: [-1, 0, 0] },
      { idx: [1, 2, 6, 5], n: [1, 0, 0] },
      { idx: [4, 5, 6, 7], n: [0, 1, 0] },
      { idx: [3, 2, 1, 0], n: [0, -1, 0] },
    ];

    for (const f of faces) {
      const n = Vector3.TransformNormal(new Vector3(f.n[0], f.n[1], f.n[2]), matrix);
      const p0 = worldPts[f.idx[0]]!;
      const p1 = worldPts[f.idx[1]]!;
      const p2 = worldPts[f.idx[2]]!;
      const p3 = worldPts[f.idx[3]]!;
      const v0 = this.addVertex(p0.x, p0.y, p0.z, 0, 0, skin);
      const v1 = this.addVertex(p1.x, p1.y, p1.z, 1, 0, skin);
      const v2 = this.addVertex(p2.x, p2.y, p2.z, 1, 1, skin);
      const v3 = this.addVertex(p3.x, p3.y, p3.z, 0, 1, skin);
      this.addQuadOutward(materialIndex, v0, v1, v2, v3, n.x, n.y, n.z);
    }
  }

  addSpikeCone(
    materialIndex: number,
    baseCenter: Vector3,
    tipPos: Vector3,
    baseRadius: number,
    sides: number,
    skin: HoundSkinInfluence,
  ): void {
    const dir = tipPos.subtract(baseCenter);
    const len = dir.length();
    if (len < 1e-5) return;
    dir.scaleInPlace(1 / len);
    const ref = Math.abs(dir.y) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
    const tangent = Vector3.Cross(ref, dir).normalize();
    const bitangent = Vector3.Cross(dir, tangent).normalize();

    const baseIdxs: number[] = [];
    for (let i = 0; i < sides; i += 1) {
      const a = (i / sides) * Math.PI * 2;
      const p = baseCenter
        .add(tangent.scale(Math.cos(a) * baseRadius))
        .add(bitangent.scale(Math.sin(a) * baseRadius));
      baseIdxs.push(this.addVertex(p.x, p.y, p.z, i / sides, 0, skin));
    }
    const baseCap = this.addVertex(baseCenter.x, baseCenter.y, baseCenter.z, 0.5, 0, skin);
    const tipIdx = this.addVertex(tipPos.x, tipPos.y, tipPos.z, 0.5, 1, skin);

    for (let i = 0; i < sides; i += 1) {
      const next = (i + 1) % sides;
      const b0 = baseIdxs[i]!;
      const b1 = baseIdxs[next]!;
      const aMid = ((i + 0.5) / sides) * Math.PI * 2;
      const out = tangent.scale(Math.cos(aMid)).add(bitangent.scale(Math.sin(aMid)));
      this.addTriangleOutward(materialIndex, b0, b1, tipIdx, out.x, out.y, out.z);
      this.addTriangleOutward(materialIndex, baseCap, b1, b0, -dir.x, -dir.y, -dir.z);
    }
  }

  buildMesh(
    scene: Scene,
    name: string,
    materials: HoundMaterialSet,
  ): { mesh: Mesh; tris: number; validation: SkinWeightValidationResult } {
    const orderedSlots = [
      HOUND_MATERIAL_SLOT.HIDE,
      HOUND_MATERIAL_SLOT.BONE,
      HOUND_MATERIAL_SLOT.ASH_PLATE,
      HOUND_MATERIAL_SLOT.FISSURE_GLOW,
    ];
    const combinedIndices: number[] = [];
    const subMeshSpecs: { materialIndex: number; indexStart: number; indexCount: number }[] = [];

    for (const slot of orderedSlots) {
      const grp = this.groups.get(slot);
      if (!grp || grp.indices.length === 0) continue;
      subMeshSpecs.push({
        materialIndex: slot,
        indexStart: combinedIndices.length,
        indexCount: grp.indices.length,
      });
      for (const idx of grp.indices) {
        combinedIndices.push(idx);
      }
    }

    const vertexCount = this.positions.length / 3;
    const validation = validateHoundSkinWeights(
      this.matricesIndices,
      this.matricesWeights,
      vertexCount,
    );

    const normals = new Array<number>(this.positions.length).fill(0);
    VertexData.ComputeNormals(this.positions, combinedIndices, normals);

    const vd = new VertexData();
    vd.positions = this.positions;
    vd.normals = normals;
    vd.uvs = this.uvs;
    vd.indices = combinedIndices;

    const mesh = new Mesh(name, scene);
    vd.applyToMesh(mesh, false);
    mesh.setVerticesData('matricesIndices', this.matricesIndices, false, 4);
    mesh.setVerticesData('matricesWeights', this.matricesWeights, false, 4);
    mesh.numBoneInfluencers = 4;
    mesh.material = materials.multiMaterial;
    mesh.receiveShadows = true;

    mesh.subMeshes = [];
    for (const spec of subMeshSpecs) {
      new SubMesh(spec.materialIndex, 0, vertexCount, spec.indexStart, spec.indexCount, mesh);
    }

    return {
      mesh,
      tris: Math.floor(combinedIndices.length / 3),
      validation,
    };
  }
}

function addTorsoAndRibcage(b: HoundGeometryBuilder, lod: HoundLodLevel): void {
  const segs = lod === 0 ? 10 : lod === 1 ? 8 : 6;
  // Gaunt canine torso loft along Z from pelvis (-0.48) to chest front (+0.44)
  const torsoSlices: readonly {
    readonly z: number;
    readonly cy: number;
    readonly rx: number;
    readonly ryTop: number;
    readonly ryBot: number;
  }[] = [
    { z: -0.48, cy: 0.94, rx: 0.13, ryTop: 0.1, ryBot: 0.11 },
    { z: -0.34, cy: 0.96, rx: 0.17, ryTop: 0.12, ryBot: 0.14 },
    { z: -0.14, cy: 0.99, rx: 0.14, ryTop: 0.11, ryBot: 0.12 }, // sunken starved waist
    { z: 0.08, cy: 1.01, rx: 0.18, ryTop: 0.13, ryBot: 0.22 },
    { z: 0.28, cy: 1.01, rx: 0.23, ryTop: 0.14, ryBot: 0.29 }, // deep chest at shoulder z=0.30
    { z: 0.44, cy: 1.07, rx: 0.18, ryTop: 0.11, ryBot: 0.2 },
  ];

  const rings = torsoSlices.map((s, sIdx) => {
    const skin = blendTorsoSkin(s.z);
    const ring: {
      x: number;
      y: number;
      z: number;
      u: number;
      v: number;
      skin: HoundSkinInfluence;
    }[] = [];
    for (let i = 0; i < segs; i += 1) {
      const a = (i / segs) * Math.PI * 2;
      const cosA = Math.cos(a);
      const sinA = Math.sin(a);
      // Angular predator ridge at top spine & keel sternum
      const ridgePinch = Math.abs(cosA) < 0.35 ? 0.88 : 1.0;
      const ry = sinA >= 0 ? s.ryTop : s.ryBot;
      ring.push({
        x: cosA * s.rx * ridgePinch,
        y: s.cy + sinA * ry,
        z: s.z,
        u: i / segs,
        v: sIdx / (torsoSlices.length - 1),
        skin,
      });
    }
    return ring;
  });
  b.addLoftTube(HOUND_MATERIAL_SLOT.HIDE, rings, true);

  // Inner ribcage ember-fissure glow core
  const coreSlices = [
    { z: -0.02, cy: 0.97, rx: 0.12, ry: 0.11 },
    { z: 0.18, cy: 0.98, rx: 0.15, ry: 0.15 },
    { z: 0.34, cy: 1.0, rx: 0.13, ry: 0.12 },
  ];
  const coreRings = coreSlices.map((c, idx) => {
    const skin = blendTorsoSkin(c.z);
    const ring = [];
    const cSegs = 6;
    for (let i = 0; i < cSegs; i += 1) {
      const a = (i / cSegs) * Math.PI * 2;
      ring.push({
        x: Math.cos(a) * c.rx,
        y: c.cy + Math.sin(a) * c.ry,
        z: c.z,
        u: i / cSegs,
        v: idx / 2,
        skin,
      });
    }
    return ring;
  });
  b.addLoftTube(HOUND_MATERIAL_SLOT.FISSURE_GLOW, coreRings, true);

  // Exposed curved angular skeletal rib plates wrapping the ribcage
  const ribZList =
    lod === 0
      ? [0.34, 0.24, 0.14, 0.04, -0.06]
      : lod === 1
        ? [0.32, 0.2, 0.08, -0.04]
        : [0.3, 0.14, 0.0];
  const ribArcSteps = lod === 0 ? 5 : 4;
  const ribRingSides = lod === 2 ? 4 : 5;

  for (const rz of ribZList) {
    const tFront = clamp01((rz + 0.08) / 0.42);
    const ribWidth = lerp(0.16, 0.255, tFront);
    const ribDrop = lerp(0.24, 0.34, tFront);
    const topY = lerp(1.08, 1.13, tFront);
    const skin = blendTorsoSkin(rz);

    for (const side of [-1, 1] as const) {
      const ribRings: {
        x: number;
        y: number;
        z: number;
        u: number;
        v: number;
        skin: HoundSkinInfluence;
      }[][] = [];
      for (let k = 0; k <= ribArcSteps; k += 1) {
        const kt = k / ribArcSteps;
        const arcAngle = kt * Math.PI * 0.85;
        const cx = side * (0.04 + Math.sin(arcAngle) * ribWidth);
        const cy = topY - (1 - Math.cos(arcAngle)) * ribDrop * 0.55;
        const cz = rz - kt * 0.06;
        const rad = lerp(0.028, 0.016, kt);

        const ring = [];
        for (let r = 0; r < ribRingSides; r += 1) {
          const ra = (r / ribRingSides) * Math.PI * 2;
          ring.push({
            x: cx + Math.cos(ra) * rad * 0.85,
            y: cy + Math.sin(ra) * rad * 1.15,
            z: cz + Math.cos(ra) * rad * 0.9,
            u: r / ribRingSides,
            v: kt,
            skin,
          });
        }
        ribRings.push(ring);
      }
      b.addLoftTube(HOUND_MATERIAL_SLOT.BONE, ribRings, true);
    }
  }

  // Jagged dorsal spine crest spikes along chest -> spine -> pelvis
  const spineSpikes =
    lod === 0
      ? [
          { z: 0.36, y: 1.13, h: 0.14 },
          { z: 0.24, y: 1.13, h: 0.17 },
          { z: 0.11, y: 1.11, h: 0.15 },
          { z: -0.03, y: 1.09, h: 0.12 },
          { z: -0.17, y: 1.07, h: 0.1 },
          { z: -0.32, y: 1.06, h: 0.11 },
        ]
      : [
          { z: 0.32, y: 1.13, h: 0.16 },
          { z: 0.12, y: 1.11, h: 0.14 },
          { z: -0.12, y: 1.08, h: 0.11 },
          { z: -0.32, y: 1.06, h: 0.1 },
        ];
  for (const sp of spineSpikes) {
    b.addSpikeCone(
      HOUND_MATERIAL_SLOT.BONE,
      new Vector3(0, sp.y - 0.02, sp.z),
      new Vector3(0, sp.y + sp.h, sp.z - 0.12),
      0.036,
      4,
      blendTorsoSkin(sp.z),
    );
  }
}

function addNeckSkullAndJaw(b: HoundGeometryBuilder, lod: HoundLodLevel): void {
  const neckSegs = lod === 0 ? 8 : 6;
  const neckSlices = [
    { z: 0.4, cy: 1.1, rx: 0.14, ry: 0.15, bone: 'chest' as HoundBoneName },
    { z: 0.52, cy: 1.15, rx: 0.12, ry: 0.13, bone: 'neck' as HoundBoneName },
    { z: 0.64, cy: 1.21, rx: 0.11, ry: 0.12, bone: 'head' as HoundBoneName },
  ];
  const neckRings = neckSlices.map((s, idx) => {
    const skin = makeSkin([
      [s.bone, 0.8],
      ['neck', 0.2],
    ]);
    const ring = [];
    for (let i = 0; i < neckSegs; i += 1) {
      const a = (i / neckSegs) * Math.PI * 2;
      ring.push({
        x: Math.cos(a) * s.rx,
        y: s.cy + Math.sin(a) * s.ry,
        z: s.z,
        u: i / neckSegs,
        v: idx / 2,
        skin,
      });
    }
    return ring;
  });
  b.addLoftTube(HOUND_MATERIAL_SLOT.HIDE, neckRings, true);

  // Angular horned skull (`head` at (0, 1.20, 0.67))
  const headSkin = makeSkin([['head', 1]]);
  const skullSegs = lod === 0 ? 8 : 6;
  const skullSlices = [
    { z: 0.59, cy: 1.22, rx: 0.13, ry: 0.11 }, // cranium rear
    { z: 0.72, cy: 1.23, rx: 0.135, ry: 0.11 }, // brow ridge
    { z: 0.86, cy: 1.2, rx: 0.085, ry: 0.075 }, // snout bridge
    { z: 1.03, cy: 1.17, rx: 0.055, ry: 0.05 }, // muzzle tip
  ];
  const skullRings = skullSlices.map((s, idx) => {
    const ring = [];
    for (let i = 0; i < skullSegs; i += 1) {
      const a = (i / skullSegs) * Math.PI * 2;
      const flatBottom = Math.sin(a) < -0.2 ? 0.45 : 1.0;
      ring.push({
        x: Math.cos(a) * s.rx,
        y: s.cy + Math.sin(a) * s.ry * flatBottom,
        z: s.z,
        u: i / skullSegs,
        v: idx / 3,
        skin: headSkin,
      });
    }
    return ring;
  });
  b.addLoftTube(HOUND_MATERIAL_SLOT.BONE, skullRings, true);

  // Twin asymmetrical swept-back horns on skull
  b.addSpikeCone(
    HOUND_MATERIAL_SLOT.BONE,
    new Vector3(-0.085, 1.29, 0.68),
    new Vector3(-0.18, 1.45, 0.46),
    0.04,
    5,
    headSkin,
  );
  b.addSpikeCone(
    HOUND_MATERIAL_SLOT.BONE,
    new Vector3(0.085, 1.29, 0.68),
    new Vector3(0.16, 1.41, 0.5), // slightly broken asymmetry
    0.04,
    5,
    headSkin,
  );

  // Glowing predatory eye slits
  for (const side of [-1, 1] as const) {
    const eyeMat = Matrix.RotationY(side * 0.32).multiply(
      Matrix.Translation(side * 0.095, 1.235, 0.78),
    );
    b.addBoxTransformed(HOUND_MATERIAL_SLOT.FISSURE_GLOW, eyeMat, 0.032, 0.022, 0.055, headSkin);
  }

  // Upper fangs
  for (const side of [-1, 1] as const) {
    b.addSpikeCone(
      HOUND_MATERIAL_SLOT.BONE,
      new Vector3(side * 0.042, 1.155, 0.98),
      new Vector3(side * 0.044, 1.075, 0.99),
      0.015,
      4,
      headSkin,
    );
  }

  // Articulated lower jaw (`jaw` pivot at (0, 1.14, 0.74))
  const jawSkin = makeSkin([['jaw', 1]]);
  const jawSlices = [
    { z: 0.73, cy: 1.13, rx: 0.09, ry: 0.042 },
    { z: 0.87, cy: 1.12, rx: 0.068, ry: 0.036 },
    { z: 1.01, cy: 1.11, rx: 0.044, ry: 0.028 },
  ];
  const jawRings = jawSlices.map((s, idx) => {
    const ring = [];
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      ring.push({
        x: Math.cos(a) * s.rx,
        y: s.cy + Math.sin(a) * s.ry,
        z: s.z,
        u: i / 6,
        v: idx / 2,
        skin: jawSkin,
      });
    }
    return ring;
  });
  b.addLoftTube(HOUND_MATERIAL_SLOT.BONE, jawRings, true);

  for (const side of [-1, 1] as const) {
    b.addSpikeCone(
      HOUND_MATERIAL_SLOT.BONE,
      new Vector3(side * 0.035, 1.135, 0.97),
      new Vector3(side * 0.036, 1.195, 0.985),
      0.013,
      4,
      jawSkin,
    );
  }
}

function addLegLimb(
  b: HoundGeometryBuilder,
  side: -1 | 1,
  isFront: boolean,
  lod: HoundLodLevel,
): void {
  const prefix = isFront ? (side < 0 ? 'leg_fl' : 'leg_fr') : side < 0 ? 'leg_bl' : 'leg_br';
  const b1 = `${prefix}_1` as HoundBoneName;
  const b2 = `${prefix}_2` as HoundBoneName;
  const b3 = `${prefix}_3` as HoundBoneName;
  const torsoBone: HoundBoneName = isFront ? 'chest' : 'pelvis';

  const j1 = HOUND_RIG_DEF.joints[HOUND_BONE_INDEX[b1]]!;
  const j2 = HOUND_RIG_DEF.joints[HOUND_BONE_INDEX[b2]]!;
  const j3 = HOUND_RIG_DEF.joints[HOUND_BONE_INDEX[b3]]!;

  const parentWorld = isFront ? new Vector3(0, 1.1, 0.3) : new Vector3(0, 0.96, -0.38);
  const p1 = parentWorld.add(
    new Vector3(j1.bindLocalPosition.x, j1.bindLocalPosition.y, j1.bindLocalPosition.z),
  );
  const p2 = p1.add(
    new Vector3(j2.bindLocalPosition.x, j2.bindLocalPosition.y, j2.bindLocalPosition.z),
  );
  const p3 = p2.add(
    new Vector3(j3.bindLocalPosition.x, j3.bindLocalPosition.y, j3.bindLocalPosition.z),
  );

  const limbSegs = lod === 0 ? 7 : lod === 1 ? 6 : 5;
  const s1 = makeSkin([
    [b1, 0.82],
    [torsoBone, 0.18],
  ]);
  const s12 = makeSkin([
    [b1, 0.5],
    [b2, 0.5],
  ]);
  const s2 = makeSkin([[b2, 1]]);
  const s23 = makeSkin([
    [b2, 0.5],
    [b3, 0.5],
  ]);
  const s3 = makeSkin([[b3, 1]]);

  const limbLevels = [
    { y: p1.y + 0.04, z: p1.z, rx: isFront ? 0.075 : 0.088, rz: isFront ? 0.095 : 0.115, skin: s1 },
    {
      y: lerp(p1.y, p2.y, 0.5),
      z: lerp(p1.z, p2.z, 0.5) + (isFront ? -0.02 : 0.03),
      rx: 0.056,
      rz: 0.072,
      skin: s1,
    },
    { y: p2.y, z: p2.z + (isFront ? -0.02 : -0.03), rx: 0.048, rz: 0.058, skin: s12 },
    { y: lerp(p2.y, p3.y, 0.5), z: p3.z, rx: 0.038, rz: 0.044, skin: s2 },
    { y: p3.y, z: p3.z, rx: 0.036, rz: 0.042, skin: s23 },
  ];

  const legRings = limbLevels.map((lvl, idx) => {
    const ring = [];
    for (let i = 0; i < limbSegs; i += 1) {
      const a = (i / limbSegs) * Math.PI * 2;
      ring.push({
        x: p1.x + Math.cos(a) * lvl.rx,
        y: lvl.y,
        z: lvl.z + Math.sin(a) * lvl.rz,
        u: i / limbSegs,
        v: idx / (limbLevels.length - 1),
        skin: lvl.skin,
      });
    }
    return ring;
  });
  b.addLoftTube(HOUND_MATERIAL_SLOT.HIDE, legRings, true);

  // Armored angular shoulder / hip guard plate
  const guardMat = Matrix.RotationZ(side * -0.18).multiply(
    Matrix.Translation(p1.x + side * 0.04, p1.y - 0.04, p1.z),
  );
  b.addBoxTransformed(
    HOUND_MATERIAL_SLOT.ASH_PLATE,
    guardMat,
    0.055,
    0.22,
    isFront ? 0.19 : 0.22,
    s1,
    0.72,
  );

  // Sharp elbow / hock bone spur
  b.addSpikeCone(
    HOUND_MATERIAL_SLOT.BONE,
    new Vector3(p2.x, p2.y + 0.02, p2.z - 0.03),
    new Vector3(p2.x, p2.y + 0.08, p2.z - 0.16),
    0.026,
    4,
    s2,
  );

  // Paw base resting cleanly at y = 0.00 -> ankle p3.y
  const pawMat = Matrix.Translation(p3.x, 0.045, p3.z + 0.045);
  b.addBoxTransformed(HOUND_MATERIAL_SLOT.ASH_PLATE, pawMat, 0.095, 0.09, 0.15, s3, 0.78);

  // Splayed bone claws touching ground y = 0.005
  const clawOffsets = lod === 2 ? [0] : [-0.032, 0, 0.032];
  for (const cx of clawOffsets) {
    b.addSpikeCone(
      HOUND_MATERIAL_SLOT.BONE,
      new Vector3(p3.x + cx, 0.03, p3.z + 0.11),
      new Vector3(p3.x + cx * 1.2, 0.008, p3.z + 0.21),
      0.015,
      4,
      s3,
    );
  }
}

function addSegmentedTail(b: HoundGeometryBuilder, lod: HoundLodLevel): void {
  const segs = lod === 2 ? 4 : 6;
  const tail1Skin = makeSkin([
    ['tail_01', 0.8],
    ['pelvis', 0.2],
  ]);
  const tail2Skin = makeSkin([
    ['tail_02', 0.85],
    ['tail_01', 0.15],
  ]);
  const tailSlices = [
    { y: 0.99, z: -0.49, r: 0.055, skin: tail1Skin },
    { y: 0.96, z: -0.64, r: 0.04, skin: tail1Skin },
    { y: 0.93, z: -0.8, r: 0.03, skin: tail2Skin },
    { y: 0.87, z: -0.98, r: 0.016, skin: tail2Skin },
  ];
  const rings = tailSlices.map((s, idx) => {
    const ring = [];
    for (let i = 0; i < segs; i += 1) {
      const a = (i / segs) * Math.PI * 2;
      ring.push({
        x: Math.cos(a) * s.r,
        y: s.y + Math.sin(a) * s.r,
        z: s.z,
        u: i / segs,
        v: idx / 3,
        skin: s.skin,
      });
    }
    return ring;
  });
  b.addLoftTube(HOUND_MATERIAL_SLOT.HIDE, rings, true);

  b.addSpikeCone(
    HOUND_MATERIAL_SLOT.BONE,
    new Vector3(0, 0.87, -0.97),
    new Vector3(0, 0.82, -1.14),
    0.025,
    4,
    makeSkin([['tail_02', 1]]),
  );
}

function buildHoundLodMesh(
  scene: Scene,
  materials: HoundMaterialSet,
  name: string,
  lod: HoundLodLevel,
): { mesh: Mesh; tris: number; validation: SkinWeightValidationResult } {
  const b = new HoundGeometryBuilder();
  addTorsoAndRibcage(b, lod);
  addNeckSkullAndJaw(b, lod);
  addLegLimb(b, -1, true, lod);
  addLegLimb(b, 1, true, lod);
  addLegLimb(b, -1, false, lod);
  addLegLimb(b, 1, false, lod);
  addSegmentedTail(b, lod);
  return b.buildMesh(scene, name, materials);
}

/**
 * Generates the Ash Hound (`AC-EN-HOUND`) skinned procedural mesh across LOD 0/1/2:
 * - 1.10m shoulder height, gaunt angular skeletal ribcage, dorsal spines, horned skull,
 *   articulated jaw, 4 three-jointed limbs with hocks & clawed paws, segmented tail,
 * - Procedural charred hide, weathered bone, ash plate, and ember-blood fissure PBR materials,
 * - Validated skin weights (`sum = 1.0 <= 1e-4`, max 4 influences/vertex) across all LODs.
 */
export function createAshHoundMesh(
  scene: Scene,
  options: {
    readonly seed?: number;
    readonly textureSize?: 128 | 256 | 512;
    readonly namePrefix?: string;
    readonly materials?: HoundMaterialSet;
  } = {},
): GeneratedHoundMeshAsset {
  const prefix = options.namePrefix ?? 'ac-en-hound';
  const ownMaterials = options.materials === undefined;
  const materials =
    options.materials ??
    createHoundMaterialSet(scene, options.seed ?? 2002, options.textureSize ?? 256);

  const root = new TransformNode(`${prefix}-root`, scene);
  const lod0 = buildHoundLodMesh(scene, materials, `${prefix}-lod0`, 0);
  const lod1 = buildHoundLodMesh(scene, materials, `${prefix}-lod1`, 1);
  const lod2 = buildHoundLodMesh(scene, materials, `${prefix}-lod2`, 2);

  const lods: readonly [Mesh, Mesh, Mesh] = [lod0.mesh, lod1.mesh, lod2.mesh];
  for (let i = 0; i < lods.length; i += 1) {
    const m = lods[i];
    if (!m) continue;
    m.parent = root;
    m.position = Vector3.Zero();
    m.setPivotMatrix(Matrix.Identity());
    m.receiveShadows = true;
    m.setEnabled(i === 0);
  }

  let disposed = false;

  return {
    id: 'AC-EN-HOUND',
    root,
    lods,
    triangleCounts: [lod0.tris, lod1.tris, lod2.tris],
    shoulderHeightM: HOUND_SHOULDER_HEIGHT_M,
    weightValidations: [lod0.validation, lod1.validation, lod2.validation],
    materials,
    setLod(level: HoundLodLevel): void {
      if (disposed) return;
      for (let i = 0; i < lods.length; i += 1) {
        lods[i]?.setEnabled(i === level);
      }
    },
    setWireframe(enabled: boolean): void {
      if (disposed) return;
      for (const mat of materials.multiMaterial.subMaterials) {
        if (mat) {
          mat.wireframe = enabled;
        }
      }
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      for (const m of lods) {
        m.dispose(false, false);
      }
      root.dispose(false, false);
      if (ownMaterials) {
        materials.dispose();
      }
    },
  };
}
