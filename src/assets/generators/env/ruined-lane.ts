import { Constants } from '@babylonjs/core/Engines/constants';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { createSeededRng } from '../../../core/rng/seeded-rng';
import { ASHEN_PALETTE, periodicFbm, periodicVoronoi } from '../../materials/procedural-pbr';

export interface BrazierAnchor {
  readonly id: string;
  readonly position: Vector3;
  readonly emberCorePosition: Vector3;
}

export interface RuinedLaneOptions {
  readonly seed?: number;
  readonly textureSize?: 128 | 256 | 512 | 1024;
  readonly namePrefix?: string;
}

export interface RuinedLaneMetrics {
  readonly assetIds: readonly ['AC-ENV-TERRAIN', 'AC-ENV-WALL'];
  readonly drawCallEstimate: number;
  readonly totalTriangles: number;
  readonly terrainTriangles: number;
  readonly architectureTriangles: number;
  readonly rubbleClusterCount: number;
  readonly rubblePieceCount: number;
  readonly brazierCount: number;
  readonly estimatedTextureBytes: number;
  readonly bounds: {
    readonly minX: number;
    readonly maxX: number;
    readonly minZ: number;
    readonly maxZ: number;
  };
}

export interface RuinedLaneEnvironment {
  readonly id: 'AC-ENV-LANE-SAMPLE';
  readonly root: TransformNode;
  readonly terrainMesh: Mesh;
  readonly meshes: readonly Mesh[];
  readonly shadowCasters: readonly Mesh[];
  readonly materials: readonly PBRMaterial[];
  readonly textures: readonly RawTexture[];
  readonly brazierAnchors: readonly BrazierAnchor[];
  readonly landmarkPosition: Vector3;
  sampleGroundHeight(x: number, z: number): number;
  getMetrics(): RuinedLaneMetrics;
  dispose(): void;
}

const LANE_MIN_X = -18;
const LANE_MAX_X = 18;
const LANE_MIN_Z = -14;
const LANE_MAX_Z = 52;
const LANE_HALF_WIDTH = 2.15;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

function smoothstepRange(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge0 ? 1 : 0;
  return smoothstep((x - edge0) / (edge1 - edge0));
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

/**
 * Deterministic terrain elevation for the ruined medieval lane.
 * Central cobbled route (`|x| <= 2.15m`) maintains a smooth, walkable gameplay grade
 * while outer verges rise into undulating earthen banks and a distant chapel knoll.
 */
export function sampleLaneGroundHeight(x: number, z: number, seed = 7001): number {
  const pathCenterX = Math.sin(z * 0.055) * 0.55;
  const distFromCenter = Math.abs(x - pathCenterX);

  // Gentle smooth longitudinal gameplay slope rising toward the distant ruined chapel
  const routeProgress = smoothstepRange(-10, 44, z);
  const baseGrade = routeProgress * 1.55 + Math.sin(z * 0.14) * 0.06;

  // Subtle camber in middle of road so water drains toward stone curbs
  const crown = (1 - smoothstepRange(0, LANE_HALF_WIDTH, distFromCenter)) * 0.035;

  // Flanking undulating embankment rising outside the walkable route
  const bankBlend = smoothstepRange(LANE_HALF_WIDTH + 0.25, LANE_HALF_WIDTH + 5.2, distFromCenter);
  const u = (x - LANE_MIN_X) / (LANE_MAX_X - LANE_MIN_X);
  const v = (z - LANE_MIN_Z) / (LANE_MAX_Z - LANE_MIN_Z);
  const fbm = periodicFbm(clamp01(u), clamp01(v), 4, 3, seed);
  const bankHeight = bankBlend * (0.35 + fbm * 1.35 + Math.sin(z * 0.22 + x * 0.17) * 0.14);

  // Raised knoll beneath the distant ruined chapel landmark (z ~ 44m)
  const knollDist = Math.hypot((x - 1.1) / 8.5, (z - 44.5) / 7.0);
  const chapelKnoll = (1 - smoothstepRange(0.2, 1.0, knollDist)) * 1.15;

  return baseGrade + crown + bankHeight + chapelKnoll;
}

type LaneMaterialKind = 'cobble' | 'stone' | 'moss-dirt';

interface LaneTextureMaps {
  readonly width: number;
  readonly height: number;
  readonly albedo: Uint8Array;
  readonly normal: Uint8Array;
  readonly orm: Uint8Array;
}

function generateLaneMaterialMaps(
  kind: LaneMaterialKind,
  size: number,
  seed: number,
): LaneTextureMaps {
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

      if (kind === 'cobble') {
        // Staggered medieval cobble pavers + damp mortar grooves + subtle moss seams
        const rows = 8;
        const cols = 6;
        const rowIndex = Math.floor(v * rows);
        const stagger = (rowIndex % 2) * 0.5;
        const su = (u * cols + stagger) % 1;
        const sv = (v * rows) % 1;

        const fbm = periodicFbm(u, v, 7, 4, seed);
        const vor = periodicVoronoi(u, v, 8, seed + 29);

        const edgeX = Math.min(su, 1 - su);
        const edgeY = Math.min(sv, 1 - sv);
        const rectDist = Math.min(edgeX, edgeY) + (fbm - 0.5) * 0.08;
        const stoneMask = smoothstepRange(0.045, 0.12, rectDist);
        const bevelWear =
          smoothstepRange(0.09, 0.17, rectDist) * (1 - smoothstepRange(0.18, 0.34, rectDist));
        const mossPatch =
          clamp01((periodicFbm(u, v, 5, 3, seed + 83) - 0.56) * 2.6) * (1 - stoneMask * 0.75);

        const stoneTone = clamp01(0.32 + fbm * 0.48 + vor.cellId * 0.2);
        let r = lerp(ironR + 12, ashR + 14, stoneTone);
        let g = lerp(ironG + 14, ashG + 15, stoneTone);
        let b = lerp(ironB + 16, ashB + 16, stoneTone);

        // Raised edge wear highlight on cobble rims only
        r = lerp(r, boneR * 0.52, bevelWear * 0.38);
        g = lerp(g, boneG * 0.52, bevelWear * 0.38);
        b = lerp(b, boneB * 0.5, bevelWear * 0.38);

        // Dark earthen mortar + moss in deep joints
        r = lerp(inkR + 12, r, stoneMask);
        g = lerp(inkG + 14, g, stoneMask);
        b = lerp(inkB + 15, b, stoneMask);

        r = lerp(r, mossR * 0.78, mossPatch * 0.65);
        g = lerp(g, mossG * 0.82, mossPatch * 0.65);
        b = lerp(b, mossB * 0.72, mossPatch * 0.65);

        writeRgba(albedo, px, r, g, b);

        // Damp mortar grooves catch subtle moonlight (0.48..0.58) while stone faces stay matte (0.76..0.92)
        const ao = lerp(0.68, 0.98, stoneMask * (0.75 + fbm * 0.25));
        const dampPuddle = clamp01((periodicFbm(u, v, 3, 2, seed + 149) - 0.62) * 3.0);
        const roughness = lerp(
          lerp(0.54, 0.88, stoneMask * 0.8 + fbm * 0.2),
          0.44,
          dampPuddle * 0.45,
        );
        writeRgba(orm, px, ao * 255, roughness * 255, 0);
        heights[px] = 0.2 + stoneMask * (0.48 + fbm * 0.26) - (1 - stoneMask) * 0.14;
      } else if (kind === 'stone') {
        // Ashlar masonry blocks with weathered raised edges, vertical water stains & base moss
        const courses = 6;
        const cols = 4;
        const rowIndex = Math.floor(v * courses);
        const stagger = (rowIndex % 2) * 0.5;
        const su = (u * cols + stagger) % 1;
        const sv = (v * courses) % 1;

        const fbm = periodicFbm(u, v, 6, 4, seed + 211);
        const streak = periodicFbm(u * 2.5, v * 0.35, 8, 3, seed + 307);
        const grain = periodicVoronoi(u, v, 12, seed + 401);

        const edge = Math.min(Math.min(su, 1 - su), Math.min(sv, 1 - sv)) + (fbm - 0.5) * 0.055;
        const blockMask = smoothstepRange(0.028, 0.085, edge);
        const edgeWear =
          smoothstepRange(0.06, 0.12, edge) * (1 - smoothstepRange(0.13, 0.26, edge));
        const waterStain = clamp01((streak - 0.54) * 2.2);
        const mossCreep = clamp01((fbm - 0.58) * 2.4) * (1 - blockMask * 0.5);

        const blockShade = clamp01(0.28 + grain.cellId * 0.28 + fbm * 0.44);
        let r = lerp(ironR + 18, ashR + 22, blockShade);
        let g = lerp(ironG + 19, ashG + 23, blockShade);
        let b = lerp(ironB + 22, ashB + 25, blockShade);

        // Chipped edge wear on raised masonry corners
        r = lerp(r, boneR * 0.58, edgeWear * 0.42);
        g = lerp(g, boneG * 0.58, edgeWear * 0.42);
        b = lerp(b, boneB * 0.55, edgeWear * 0.42);

        // Water/soot vertical stain
        r *= 1 - waterStain * 0.28;
        g *= 1 - waterStain * 0.28;
        b *= 1 - waterStain * 0.26;

        // Mortar joint shadow + moss creep
        r = lerp(inkR + 10, r, blockMask);
        g = lerp(inkG + 12, g, blockMask);
        b = lerp(inkB + 14, b, blockMask);

        r = lerp(r, mossR * 0.8, mossCreep * 0.55);
        g = lerp(g, mossG * 0.84, mossCreep * 0.55);
        b = lerp(b, mossB * 0.72, mossCreep * 0.55);

        writeRgba(albedo, px, r, g, b);

        const ao = lerp(0.7, 1.0, blockMask * (0.78 + fbm * 0.22));
        const roughness = lerp(0.75, 0.94, clamp01(fbm * 0.7 + (1 - edgeWear) * 0.3));
        writeRgba(orm, px, ao * 255, roughness * 255, 5);
        heights[px] = 0.25 + blockMask * (0.5 + fbm * 0.24 - waterStain * 0.08);
      } else {
        // Earthen verge dirt + ash + moss clumps
        const fbm = periodicFbm(u, v, 5, 4, seed + 503);
        const fine = periodicFbm(u, v, 14, 3, seed + 601);
        const vor = periodicVoronoi(u, v, 10, seed + 709);
        const mossBlend = smoothstepRange(0.46, 0.68, fbm * 0.72 + fine * 0.28);

        let r = lerp(24, 52, fine * 0.7 + vor.cellId * 0.3);
        let g = lerp(23, 46, fine * 0.7 + vor.cellId * 0.3);
        let b = lerp(21, 41, fine * 0.7 + vor.cellId * 0.3);

        r = lerp(r, mossR * 0.85, mossBlend * 0.75);
        g = lerp(g, mossG * 0.9, mossBlend * 0.75);
        b = lerp(b, mossB * 0.76, mossBlend * 0.75);

        writeRgba(albedo, px, r, g, b);

        const ao = lerp(0.76, 1.0, fine);
        const roughness = lerp(0.84, 0.97, clamp01(0.5 + (1 - mossBlend) * 0.35 + fine * 0.15));
        writeRgba(orm, px, ao * 255, roughness * 255, 0);
        heights[px] = 0.3 + fbm * 0.45 + fine * 0.2;
      }
    }
  }

  const normalStrength = kind === 'moss-dirt' ? 2.2 : 3.0;
  const normal = heightFieldToNormalRgba(heights, size, normalStrength);
  return { width: size, height: size, albedo, normal, orm };
}

function createLanePbrMaterial(
  scene: Scene,
  name: string,
  maps: LaneTextureMaps,
  texturesOut: RawTexture[],
  options: {
    readonly uScale: number;
    readonly vScale: number;
    readonly bumpLevel: number;
    readonly ambientStrength: number;
  },
): PBRMaterial {
  const mat = new PBRMaterial(name, scene);
  const { width, height } = maps;

  const albedoTex = RawTexture.CreateRGBATexture(
    maps.albedo,
    width,
    height,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
    Constants.TEXTURETYPE_UNSIGNED_BYTE,
    undefined,
    true,
  );
  albedoTex.name = `${name}-albedo`;
  albedoTex.wrapU = Texture.WRAP_ADDRESSMODE;
  albedoTex.wrapV = Texture.WRAP_ADDRESSMODE;
  albedoTex.uScale = options.uScale;
  albedoTex.vScale = options.vScale;
  texturesOut.push(albedoTex);

  const normalTex = RawTexture.CreateRGBATexture(
    maps.normal,
    width,
    height,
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
  normalTex.uScale = options.uScale;
  normalTex.vScale = options.vScale;
  texturesOut.push(normalTex);

  const ormTex = RawTexture.CreateRGBATexture(
    maps.orm,
    width,
    height,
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
  ormTex.uScale = options.uScale;
  ormTex.vScale = options.vScale;
  texturesOut.push(ormTex);

  mat.albedoColor = Color3.White();
  mat.albedoTexture = albedoTex;
  mat.bumpTexture = normalTex;
  mat.bumpTexture.level = options.bumpLevel;
  mat.metallic = 1.0;
  mat.roughness = 1.0;
  mat.metallicTexture = ormTex;
  mat.useRoughnessFromMetallicTextureAlpha = false;
  mat.useRoughnessFromMetallicTextureGreen = true;
  mat.useMetallnessFromMetallicTextureBlue = true;
  mat.useAmbientOcclusionFromMetallicTextureRed = true;
  mat.ambientTextureStrength = options.ambientStrength;
  mat.environmentIntensity = 0.72;
  return mat;
}

class LaneGeometryBuilder {
  readonly positions: number[] = [];
  readonly uvs: number[] = [];
  readonly colors: number[] = [];
  readonly indices: number[] = [];

  addVertex(x: number, y: number, z: number, u: number, v: number, r = 1, g = 1, b = 1): number {
    const idx = this.positions.length / 3;
    this.positions.push(x, y, z);
    this.uvs.push(u, v);
    this.colors.push(r, g, b, 1);
    return idx;
  }

  /**
   * Computes vertex dirt/edge-wear tint for architectural stone:
   * - base dirt darkening within `y <= 0.5m` above local ground,
   * - subtle raised-edge wear lift when `edgeHighlight > 0`.
   */
  addStoneVertex(
    x: number,
    y: number,
    z: number,
    localY: number,
    u: number,
    v: number,
    edgeHighlight = 0,
    farHazeTint = 0,
  ): number {
    const baseDirt = 1 - smoothstepRange(0.0, 0.55, localY);
    const dirtFactor = 1 - baseDirt * 0.34;
    const edgeLift = edgeHighlight * 0.14;
    const r = clamp01(lerp(dirtFactor + edgeLift, 0.96, farHazeTint * 0.35));
    const g = clamp01(lerp(dirtFactor * 0.99 + edgeLift, 1.0, farHazeTint * 0.35));
    const b = clamp01(lerp(dirtFactor * 0.97 + edgeLift * 0.9, 1.05, farHazeTint * 0.35));
    return this.addVertex(x, y, z, u, v, r, g, b);
  }

  addTriangleOutward(a: number, b: number, c: number, hx: number, hy: number, hz: number): void {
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

    // Babylon left-handed ComputeNormals sign convention
    const nx = e2y * e1z - e2z * e1y;
    const ny = e2z * e1x - e2x * e1z;
    const nz = e2x * e1y - e2y * e1x;
    const dot = nx * hx + ny * hy + nz * hz;
    if (dot >= 0) {
      this.indices.push(a, b, c);
    } else {
      this.indices.push(a, c, b);
    }
  }

  addQuadOutward(
    v00: number,
    v10: number,
    v11: number,
    v01: number,
    hx: number,
    hy: number,
    hz: number,
  ): void {
    this.addTriangleOutward(v00, v10, v11, hx, hy, hz);
    this.addTriangleOutward(v00, v11, v01, hx, hy, hz);
  }

  addBoxTransformed(
    matrix: Matrix,
    width: number,
    height: number,
    depth: number,
    baseLocalY: number,
    options: {
      readonly topEdgeWear?: number;
      readonly bevelTop?: number;
      readonly farHazeTint?: number;
      readonly uvScale?: number;
    } = {},
  ): void {
    const hw = width * 0.5;
    const hh = height * 0.5;
    const hd = depth * 0.5;
    const topScale = 1 - (options.bevelTop ?? 0);
    const edgeWear = options.topEdgeWear ?? 0.5;
    const farTint = options.farHazeTint ?? 0;
    const uvS = options.uvScale ?? 0.45;

    const localPts: readonly [number, number, number, number, number][] = [
      [-hw, -hh, -hd, 0, 0],
      [hw, -hh, -hd, 0, 0],
      [hw, -hh, hd, 0, 0],
      [-hw, -hh, hd, 0, 0],
      [-hw * topScale, hh, -hd * topScale, 1, edgeWear],
      [hw * topScale, hh, -hd * topScale, 1, edgeWear],
      [hw * topScale, hh, hd * topScale, 1, edgeWear],
      [-hw * topScale, hh, hd * topScale, 1, edgeWear],
    ];

    const worldPts: Vector3[] = [];
    const localYs: number[] = [];
    const wears: number[] = [];
    for (const [lx, ly, lz, topFlag, wear] of localPts) {
      worldPts.push(Vector3.TransformCoordinates(new Vector3(lx, ly, lz), matrix));
      localYs.push(baseLocalY + (ly + hh));
      wears.push(topFlag > 0.5 ? wear : 0);
    }

    const faces: readonly {
      readonly idx: readonly [number, number, number, number];
      readonly localNormal: readonly [number, number, number];
      readonly uvAxes: readonly [number, number];
    }[] = [
      { idx: [0, 1, 5, 4], localNormal: [0, 0, -1], uvAxes: [width, height] },
      { idx: [2, 3, 7, 6], localNormal: [0, 0, 1], uvAxes: [width, height] },
      { idx: [3, 0, 4, 7], localNormal: [-1, 0, 0], uvAxes: [depth, height] },
      { idx: [1, 2, 6, 5], localNormal: [1, 0, 0], uvAxes: [depth, height] },
      { idx: [4, 5, 6, 7], localNormal: [0, 1, 0], uvAxes: [width, depth] },
      { idx: [3, 2, 1, 0], localNormal: [0, -1, 0], uvAxes: [width, depth] },
    ];

    for (const face of faces) {
      const [i0, i1, i2, i3] = face.idx;
      const n = Vector3.TransformNormal(
        new Vector3(face.localNormal[0], face.localNormal[1], face.localNormal[2]),
        matrix,
      );
      const uLen = face.uvAxes[0] * uvS;
      const vLen = face.uvAxes[1] * uvS;
      const p0 = worldPts[i0]!;
      const p1 = worldPts[i1]!;
      const p2 = worldPts[i2]!;
      const p3 = worldPts[i3]!;

      const v0 = this.addStoneVertex(
        p0.x,
        p0.y,
        p0.z,
        localYs[i0] ?? 0,
        0,
        0,
        wears[i0] ?? 0,
        farTint,
      );
      const v1 = this.addStoneVertex(
        p1.x,
        p1.y,
        p1.z,
        localYs[i1] ?? 0,
        uLen,
        0,
        wears[i1] ?? 0,
        farTint,
      );
      const v2 = this.addStoneVertex(
        p2.x,
        p2.y,
        p2.z,
        localYs[i2] ?? 0,
        uLen,
        vLen,
        wears[i2] ?? 0,
        farTint,
      );
      const v3 = this.addStoneVertex(
        p3.x,
        p3.y,
        p3.z,
        localYs[i3] ?? 0,
        0,
        vLen,
        wears[i3] ?? 0,
        farTint,
      );

      this.addQuadOutward(v0, v1, v2, v3, n.x, n.y, n.z);
    }
  }

  addLoftProfile(
    rings: readonly (readonly {
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly localY: number;
      readonly u: number;
      readonly v: number;
      readonly edgeWear?: number;
      readonly farTint?: number;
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
        idxs.push(
          this.addStoneVertex(p.x, p.y, p.z, p.localY, p.u, p.v, p.edgeWear ?? 0, p.farTint ?? 0),
        );
        cx += p.x;
        cy += p.y;
        cz += p.z;
      }
      const inv = 1 / Math.max(1, ring.length);
      ringIndices.push(idxs);
      ringCenters.push(new Vector3(cx * inv, cy * inv, cz * inv));
    }

    for (let r = 0; r < rings.length - 1; r += 1) {
      const cur = ringIndices[r]!;
      const nxt = ringIndices[r + 1]!;
      const cCur = ringCenters[r]!;
      const cNxt = ringCenters[r + 1]!;
      const n = cur.length;
      for (let i = 0; i < n; i += 1) {
        const nextI = (i + 1) % n;
        const a = cur[i]!;
        const b = cur[nextI]!;
        const c = nxt[nextI]!;
        const d = nxt[i]!;

        const mx =
          (this.positions[a * 3]! +
            this.positions[b * 3]! +
            this.positions[c * 3]! +
            this.positions[d * 3]!) *
            0.25 -
          (cCur.x + cNxt.x) * 0.5;
        const my =
          (this.positions[a * 3 + 1]! +
            this.positions[b * 3 + 1]! +
            this.positions[c * 3 + 1]! +
            this.positions[d * 3 + 1]!) *
            0.25 -
          (cCur.y + cNxt.y) * 0.5;
        const mz =
          (this.positions[a * 3 + 2]! +
            this.positions[b * 3 + 2]! +
            this.positions[c * 3 + 2]! +
            this.positions[d * 3 + 2]!) *
            0.25 -
          (cCur.z + cNxt.z) * 0.5;

        this.addQuadOutward(a, b, c, d, mx, my, mz);
      }
    }

    if (closedCaps) {
      const bot = ringIndices[0]!;
      const botCenter = ringCenters[0]!;
      const top = ringIndices[ringIndices.length - 1]!;
      const topCenter = ringCenters[ringCenters.length - 1]!;
      const bc = this.addStoneVertex(botCenter.x, botCenter.y, botCenter.z, 0, 0.5, 0.5);
      const tc = this.addStoneVertex(topCenter.x, topCenter.y, topCenter.z, 2, 0.5, 0.5, 0.6);

      for (let i = 0; i < bot.length; i += 1) {
        const nextI = (i + 1) % bot.length;
        this.addTriangleOutward(bc, bot[nextI]!, bot[i]!, 0, -1, 0);
        this.addTriangleOutward(tc, top[i]!, top[nextI]!, 0, 1, 0);
      }
    }
  }

  buildMesh(
    scene: Scene,
    name: string,
    material: PBRMaterial,
    receiveShadows = true,
  ): {
    mesh: Mesh;
    triangleCount: number;
  } {
    const normals = new Array<number>(this.positions.length).fill(0);
    VertexData.ComputeNormals(this.positions, this.indices, normals);

    const vd = new VertexData();
    vd.positions = this.positions;
    vd.normals = normals;
    vd.uvs = this.uvs;
    vd.colors = this.colors;
    vd.indices = this.indices;

    const mesh = new Mesh(name, scene);
    vd.applyToMesh(mesh, false);
    mesh.material = material;
    mesh.receiveShadows = receiveShadows;
    mesh.isPickable = false;
    return { mesh, triangleCount: Math.floor(this.indices.length / 3) };
  }
}

function buildTerrainMesh(
  scene: Scene,
  name: string,
  material: PBRMaterial,
  seed: number,
): { mesh: Mesh; triangleCount: number } {
  const segX = 54;
  const segZ = 84;
  const cols = segX + 1;
  const rows = segZ + 1;

  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const [mossR, mossG, mossB] = hexToRgbTuple(ASHEN_PALETTE.moss600);
  const [ashR, ashG, ashB] = hexToRgbTuple(ASHEN_PALETTE.ash700);
  const mossNormR = mossR / 255;
  const mossNormG = mossG / 255;
  const mossNormB = mossB / 255;
  const ashNormR = ashR / 255;
  const ashNormG = ashG / 255;
  const ashNormB = ashB / 255;

  for (let iz = 0; iz < rows; iz += 1) {
    const tz = iz / segZ;
    const z = lerp(LANE_MIN_Z, LANE_MAX_Z, tz);
    const pathCenterX = Math.sin(z * 0.055) * 0.55;

    for (let ix = 0; ix < cols; ix += 1) {
      const tx = ix / segX;
      const x = lerp(LANE_MIN_X, LANE_MAX_X, tx);
      const y = sampleLaneGroundHeight(x, z, seed);
      positions.push(x, y, z);
      uvs.push(x * 0.25, z * 0.25);

      const dist = Math.abs(x - pathCenterX);
      const vergeMask = smoothstepRange(LANE_HALF_WIDTH - 0.15, LANE_HALF_WIDTH + 1.8, dist);
      const wallBaseBand = smoothstepRange(2.2, 3.0, dist) * (1 - smoothstepRange(3.2, 4.4, dist));
      const fbm = periodicFbm(tx, tz, 6, 3, seed + 17);

      // Cobble path center stays clean stone; verge shifts toward moss/dirt; wall bases receive dirt darkening
      let cr = lerp(1.0, lerp(0.55, mossNormR * 1.15, fbm), vergeMask * 0.72);
      let cg = lerp(1.0, lerp(0.54, mossNormG * 1.18, fbm), vergeMask * 0.72);
      let cb = lerp(1.0, lerp(0.52, mossNormB * 1.08, fbm), vergeMask * 0.72);

      // Subtle center path wheel/boot wear tint
      const centerWear = 1 - smoothstepRange(0.3, 1.4, dist);
      cr = lerp(cr, ashNormR * 1.9, centerWear * 0.15);
      cg = lerp(cg, ashNormG * 1.9, centerWear * 0.15);
      cb = lerp(cb, ashNormB * 1.85, centerWear * 0.15);

      // Base dirt darkening near flanking walls
      const wallDirt = 1 - wallBaseBand * 0.28;
      colors.push(clamp01(cr * wallDirt), clamp01(cg * wallDirt), clamp01(cb * wallDirt), 1);
    }
  }

  for (let iz = 0; iz < segZ; iz += 1) {
    for (let ix = 0; ix < segX; ix += 1) {
      const a = iz * cols + ix;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      // Upward-facing (+Y) winding in Babylon left-handed coords
      indices.push(a, b, d);
      indices.push(a, d, c);
    }
  }

  const normals = new Array<number>(positions.length).fill(0);
  VertexData.ComputeNormals(positions, indices, normals);

  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.uvs = uvs;
  vd.colors = colors;
  vd.indices = indices;

  const mesh = new Mesh(name, scene);
  vd.applyToMesh(mesh, false);
  mesh.material = material;
  mesh.receiveShadows = true;
  mesh.isPickable = false;
  return { mesh, triangleCount: Math.floor(indices.length / 3) };
}

function appendBrokenWallSegment(
  builder: LaneGeometryBuilder,
  centerX: number,
  centerZ: number,
  yawRad: number,
  lengthM: number,
  baseHeightM: number,
  thicknessM: number,
  seed: number,
  farTint: number,
): void {
  const rng = createSeededRng(seed);
  const groundY = sampleLaneGroundHeight(centerX, centerZ) - 0.18;
  const rot = Matrix.RotationY(yawRad);

  // Stepped ashlar plinth at base (grounded in earth, darkened by base dirt)
  const plinthMat = rot.multiply(Matrix.Translation(centerX, groundY + 0.22, centerZ));
  builder.addBoxTransformed(plinthMat, thicknessM + 0.26, 0.44, lengthM + 0.12, 0, {
    bevelTop: 0.06,
    topEdgeWear: 0.3,
    farHazeTint: farTint,
  });

  // Main stepped/jagged broken wall bays
  const bayCount = 4;
  const bayLen = lengthM / bayCount;
  for (let b = 0; b < bayCount; b += 1) {
    const localZ = -lengthM * 0.5 + (b + 0.5) * bayLen;
    const hFactor = rng.nextRange(0.58, 1.06);
    const bayH = Math.max(0.85, baseHeightM * hFactor);
    const bayOffset = new Vector3(0, 0.42 + bayH * 0.5, localZ);
    const rotatedOffset = Vector3.TransformCoordinates(bayOffset, rot);
    const bayMat = rot.multiply(
      Matrix.Translation(
        centerX + rotatedOffset.x,
        groundY + rotatedOffset.y,
        centerZ + rotatedOffset.z,
      ),
    );
    builder.addBoxTransformed(bayMat, thicknessM, bayH, bayLen * 0.98, 0.42, {
      bevelTop: 0.08,
      topEdgeWear: 0.72,
      farHazeTint: farTint,
    });

    // Occasional projecting buttress rib or broken coping stone
    if (b === 1 || b === 3) {
      const buttressH = bayH * rng.nextRange(0.72, 0.92);
      const buttOffset = Vector3.TransformCoordinates(
        new Vector3(
          centerX < 0 ? thicknessM * 0.45 : -thicknessM * 0.45,
          0.35 + buttressH * 0.5,
          localZ,
        ),
        rot,
      );
      const buttMat = rot.multiply(
        Matrix.Translation(centerX + buttOffset.x, groundY + buttOffset.y, centerZ + buttOffset.z),
      );
      builder.addBoxTransformed(buttMat, 0.34, buttressH, 0.42, 0.35, {
        bevelTop: 0.12,
        topEdgeWear: 0.65,
        farHazeTint: farTint,
      });
    }
  }
}

function appendCarvedPillar(
  builder: LaneGeometryBuilder,
  x: number,
  z: number,
  heightM: number,
  brokenTop: boolean,
  yawRad: number,
  farTint = 0,
): void {
  const groundY = sampleLaneGroundHeight(x, z) - 0.12;
  const rot = Matrix.RotationY(yawRad);

  // Square stepped plinth base
  const plinthMat = rot.multiply(Matrix.Translation(x, groundY + 0.24, z));
  builder.addBoxTransformed(plinthMat, 0.96, 0.48, 0.96, 0, {
    bevelTop: 0.08,
    topEdgeWear: 0.45,
    farHazeTint: farTint,
  });

  // Octagonal carved shaft with base torus molding and capital
  const sides = 8;
  const shaftLevels: readonly { readonly dy: number; readonly r: number; readonly wear: number }[] =
    brokenTop
      ? [
          { dy: 0.46, r: 0.42, wear: 0.1 },
          { dy: 0.62, r: 0.36, wear: 0.2 },
          { dy: 0.76, r: 0.31, wear: 0.15 },
          { dy: heightM * 0.78, r: 0.29, wear: 0.25 },
          { dy: heightM, r: 0.24, wear: 0.78 },
        ]
      : [
          { dy: 0.46, r: 0.42, wear: 0.1 },
          { dy: 0.62, r: 0.36, wear: 0.2 },
          { dy: 0.76, r: 0.31, wear: 0.15 },
          { dy: heightM - 0.48, r: 0.29, wear: 0.25 },
          { dy: heightM - 0.28, r: 0.39, wear: 0.55 },
          { dy: heightM, r: 0.44, wear: 0.85 },
        ];

  const rings = shaftLevels.map((lvl, lvlIdx) => {
    const ring: {
      x: number;
      y: number;
      z: number;
      localY: number;
      u: number;
      v: number;
      edgeWear: number;
      farTint: number;
    }[] = [];
    for (let i = 0; i < sides; i += 1) {
      const a = yawRad + (i / sides) * Math.PI * 2 + Math.PI / sides;
      const jagged =
        brokenTop && lvlIdx === shaftLevels.length - 1 ? Math.sin(i * 2.3 + x) * 0.18 : 0;
      const px = x + Math.cos(a) * lvl.r;
      const pz = z + Math.sin(a) * lvl.r;
      const py = groundY + lvl.dy + jagged;
      ring.push({
        x: px,
        y: py,
        z: pz,
        localY: lvl.dy,
        u: (i / sides) * 2,
        v: lvl.dy * 0.5,
        edgeWear: lvl.wear,
        farTint,
      });
    }
    return ring;
  });

  builder.addLoftProfile(rings, true);

  // Carved three-tine crown relief collar on intact pillars
  if (!brokenTop) {
    const capY = groundY + heightM + 0.12;
    const capMat = rot.multiply(Matrix.Translation(x, capY, z));
    builder.addBoxTransformed(capMat, 0.94, 0.24, 0.94, heightM, {
      bevelTop: 0.05,
      topEdgeWear: 0.8,
      farHazeTint: farTint,
    });
  }
}

function appendGothicArchway(
  builder: LaneGeometryBuilder,
  centerX: number,
  centerZ: number,
  spanWidthM: number,
  springHeightM: number,
  archRiseM: number,
  brokenLeftSide: boolean,
): void {
  const halfSpan = spanWidthM * 0.5;
  const leftGround = sampleLaneGroundHeight(centerX - halfSpan, centerZ) - 0.1;
  const rightGround = sampleLaneGroundHeight(centerX + halfSpan, centerZ) - 0.1;
  const springY = Math.max(leftGround, rightGround) + springHeightM;

  // Left & Right chamfered piers
  appendCarvedPillar(builder, centerX - halfSpan, centerZ, springHeightM, false, 0, 0);
  appendCarvedPillar(builder, centerX + halfSpan, centerZ, springHeightM, false, 0, 0);

  // Pointed gothic arch voussoir ribs meeting at central apex
  const halfSegments = 6;
  const buildHalfArch = (side: -1 | 1, maxSeg: number): void => {
    for (let s = 0; s < maxSeg; s += 1) {
      const t0 = s / halfSegments;
      const t1 = (s + 1) / halfSegments;
      const tm = (t0 + t1) * 0.5;

      // Pointed gothic curve (parabolic-ogival rise)
      const x0 = centerX + side * halfSpan * (1 - t0);
      const x1 = centerX + side * halfSpan * (1 - t1);
      const y0 = springY + archRiseM * Math.sin(t0 * Math.PI * 0.5);
      const y1 = springY + archRiseM * Math.sin(t1 * Math.PI * 0.5);

      const mx = (x0 + x1) * 0.5;
      const my = (y0 + y1) * 0.5;
      const segLen = Math.hypot(x1 - x0, y1 - y0) * 1.06;
      const angle = Math.atan2(y1 - y0, x1 - x0);
      const mat = Matrix.RotationZ(angle).multiply(Matrix.Translation(mx, my, centerZ));
      builder.addBoxTransformed(mat, segLen, 0.52, 0.82, springHeightM + tm * archRiseM, {
        bevelTop: 0.07,
        topEdgeWear: 0.72,
      });
    }
  };

  buildHalfArch(1, halfSegments);
  buildHalfArch(-1, brokenLeftSide ? 3 : halfSegments);

  // Keystone & broken spandrel masonry above intact arches
  if (!brokenLeftSide) {
    const apexY = springY + archRiseM + 0.16;
    const keyMat = Matrix.Translation(centerX, apexY, centerZ);
    builder.addBoxTransformed(keyMat, 0.46, 0.66, 0.94, springHeightM + archRiseM, {
      bevelTop: 0.08,
      topEdgeWear: 0.85,
    });

    // Flanking broken spandrel crenellations
    const spandrelL = Matrix.Translation(
      centerX - halfSpan * 0.66,
      springY + archRiseM * 0.75,
      centerZ,
    );
    builder.addBoxTransformed(spandrelL, 1.35, 0.92, 0.68, springHeightM + 1.0, {
      bevelTop: 0.09,
      topEdgeWear: 0.65,
    });
    const spandrelR = Matrix.Translation(
      centerX + halfSpan * 0.66,
      springY + archRiseM * 0.68,
      centerZ,
    );
    builder.addBoxTransformed(spandrelR, 1.25, 0.74, 0.68, springHeightM + 0.9, {
      bevelTop: 0.09,
      topEdgeWear: 0.65,
    });
  }
}

function appendRubbleCluster(
  builder: LaneGeometryBuilder,
  centerX: number,
  centerZ: number,
  pieceCount: number,
  seed: number,
  farTint = 0,
): void {
  const rng = createSeededRng(seed);
  for (let i = 0; i < pieceCount; i += 1) {
    const angle = (i / pieceCount) * Math.PI * 2 + rng.nextRange(-0.45, 0.45);
    const radius = rng.nextRange(0.2, 0.88);
    const px = centerX + Math.cos(angle) * radius;
    const pz = centerZ + Math.sin(angle) * radius;
    const py = sampleLaneGroundHeight(px, pz);

    const w = rng.nextRange(0.28, 0.68);
    const h = rng.nextRange(0.18, 0.42);
    const d = rng.nextRange(0.26, 0.64);
    const rot = Matrix.RotationYawPitchRoll(
      rng.nextRange(0, Math.PI * 2),
      rng.nextRange(-0.28, 0.28),
      rng.nextRange(-0.28, 0.28),
    );
    const mat = rot.multiply(Matrix.Translation(px, py + h * 0.32, pz));
    builder.addBoxTransformed(mat, w, h, d, 0.05, {
      bevelTop: 0.16,
      topEdgeWear: 0.62,
      farHazeTint: farTint,
    });
  }
}

function appendDistantChapelSilhouette(builder: LaneGeometryBuilder, x: number, z: number): void {
  const baseY = sampleLaneGroundHeight(x, z) - 0.3;
  const farTint = 0.72;

  // Nave stone base & ruined side walls
  builder.addBoxTransformed(Matrix.Translation(x, baseY + 2.4, z), 6.8, 4.8, 9.2, 0.5, {
    bevelTop: 0.06,
    topEdgeWear: 0.35,
    farHazeTint: farTint,
  });

  // Steep pitched gable silhouette
  const gableLeft = Matrix.RotationZ(0.66).multiply(
    Matrix.Translation(x - 1.55, baseY + 5.7, z - 0.6),
  );
  builder.addBoxTransformed(gableLeft, 4.2, 0.65, 7.6, 4.5, {
    bevelTop: 0.05,
    topEdgeWear: 0.3,
    farHazeTint: farTint,
  });
  const gableRight = Matrix.RotationZ(-0.66).multiply(
    Matrix.Translation(x + 1.55, baseY + 5.7, z - 0.6),
  );
  builder.addBoxTransformed(gableRight, 4.2, 0.65, 7.6, 4.5, {
    bevelTop: 0.05,
    topEdgeWear: 0.3,
    farHazeTint: farTint,
  });

  // Tall gothic bell tower offset to right side of nave for asymmetrical silhouette
  const towerX = x + 1.7;
  const towerZ = z + 1.6;
  builder.addBoxTransformed(Matrix.Translation(towerX, baseY + 6.4, towerZ), 3.1, 12.8, 3.1, 1.0, {
    bevelTop: 0.08,
    topEdgeWear: 0.4,
    farHazeTint: farTint,
  });

  // Flying buttress fins flanking bell tower
  builder.addBoxTransformed(
    Matrix.Translation(towerX - 2.1, baseY + 4.4, towerZ),
    1.1,
    8.2,
    0.75,
    0.8,
    { bevelTop: 0.14, farHazeTint: farTint },
  );
  builder.addBoxTransformed(
    Matrix.Translation(towerX + 2.1, baseY + 4.0, towerZ),
    1.1,
    7.4,
    0.75,
    0.8,
    { bevelTop: 0.14, farHazeTint: farTint },
  );

  // Tapered broken spire + three-tine crown silhouette finial
  builder.addBoxTransformed(Matrix.Translation(towerX, baseY + 14.4, towerZ), 2.2, 4.2, 2.2, 8.0, {
    bevelTop: 0.58,
    topEdgeWear: 0.55,
    farHazeTint: farTint,
  });

  // Three broken crown tines at top of spire
  for (const offsetX of [-0.75, 0, 0.75]) {
    const tineH = offsetX === 0 ? 2.5 : 1.75;
    builder.addBoxTransformed(
      Matrix.Translation(towerX + offsetX, baseY + 16.5 + tineH * 0.45, towerZ),
      0.34,
      tineH,
      0.34,
      10.0,
      { bevelTop: 0.45, farHazeTint: farTint },
    );
  }
}

function buildIronBrazier(
  scene: Scene,
  id: string,
  x: number,
  z: number,
  ironMat: PBRMaterial,
  emberMat: PBRMaterial,
): {
  ironMesh: Mesh;
  emberMesh: Mesh;
  anchor: BrazierAnchor;
  triangleCount: number;
} {
  const groundY = sampleLaneGroundHeight(x, z);
  const ironBuilder = new LaneGeometryBuilder();
  const bowlCenterY = groundY + 1.02;

  // Octagonal flared iron brazier pedestal + bowl
  const sides = 8;
  const profile: readonly { readonly dy: number; readonly r: number }[] = [
    { dy: -0.06, r: 0.34 },
    { dy: 0.16, r: 0.24 },
    { dy: 0.68, r: 0.16 },
    { dy: 0.84, r: 0.22 },
    { dy: 1.02, r: 0.42 },
    { dy: 1.16, r: 0.46 },
    { dy: 1.12, r: 0.34 },
  ];

  const rings = profile.map((p) => {
    const ring: { x: number; y: number; z: number; localY: number; u: number; v: number }[] = [];
    for (let i = 0; i < sides; i += 1) {
      const a = (i / sides) * Math.PI * 2;
      ring.push({
        x: x + Math.cos(a) * p.r,
        y: groundY + p.dy,
        z: z + Math.sin(a) * p.r,
        localY: p.dy + 0.5,
        u: i / sides,
        v: p.dy,
      });
    }
    return ring;
  });
  ironBuilder.addLoftProfile(rings, true);
  const ironResult = ironBuilder.buildMesh(scene, `${id}-iron`, ironMat, true);

  // Glowing ember mound inside brazier bowl
  const emberBuilder = new LaneGeometryBuilder();
  const emberRings = [0.02, 0.12, 0.2].map((dy, idx) => {
    const r = idx === 0 ? 0.31 : idx === 1 ? 0.24 : 0.11;
    const ring: { x: number; y: number; z: number; localY: number; u: number; v: number }[] = [];
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      ring.push({
        x: x + Math.cos(a) * r,
        y: bowlCenterY + dy,
        z: z + Math.sin(a) * r,
        localY: 1.0,
        u: 0.5 + Math.cos(a) * 0.4,
        v: 0.5 + Math.sin(a) * 0.4,
      });
    }
    return ring;
  });
  emberBuilder.addLoftProfile(emberRings, true);
  const emberResult = emberBuilder.buildMesh(scene, `${id}-ember`, emberMat, false);

  return {
    ironMesh: ironResult.mesh,
    emberMesh: emberResult.mesh,
    anchor: {
      id,
      position: new Vector3(x, groundY, z),
      emberCorePosition: new Vector3(x, bowlCenterY + 0.26, z),
    },
    triangleCount: ironResult.triangleCount + emberResult.triangleCount,
  };
}

/**
 * Generates the representative M0-05 Ruined Medieval Lane (`AC-ENV-TERRAIN` + `AC-ENV-WALL`):
 * - undulating cobbled path with smooth gameplay slope,
 * - flanking broken masonry walls and Gothic pointed archways framing the route,
 * - carved stone pillars,
 * - 5 rubble clusters (3–5 pieces each) near broken walls with negative space on the central path,
 * - 2 wrought-iron ember braziers,
 * - distant ruined chapel spire landmark silhouette (`z = 44m`),
 * - procedural stone/cobble/moss-dirt PBR textures with raised edge wear & base dirt.
 */
export function createRuinedLaneEnvironment(
  scene: Scene,
  options: RuinedLaneOptions = {},
): RuinedLaneEnvironment {
  const seed = (options.seed ?? 7001) >>> 0;
  const texSize = options.textureSize ?? 512;
  const prefix = options.namePrefix ?? 'ac-lane';

  const root = new TransformNode(`${prefix}-root`, scene);
  const meshes: Mesh[] = [];
  const shadowCasters: Mesh[] = [];
  const materials: PBRMaterial[] = [];
  const textures: RawTexture[] = [];

  // Procedural PBR materials
  const cobbleMat = createLanePbrMaterial(
    scene,
    `${prefix}-mat-cobble`,
    generateLaneMaterialMaps('cobble', texSize, seed),
    textures,
    { uScale: 1.0, vScale: 1.0, bumpLevel: 0.88, ambientStrength: 0.42 },
  );
  const stoneMat = createLanePbrMaterial(
    scene,
    `${prefix}-mat-stone`,
    generateLaneMaterialMaps('stone', texSize, seed + 41),
    textures,
    { uScale: 1.0, vScale: 1.0, bumpLevel: 0.92, ambientStrength: 0.46 },
  );
  const ironMat = new PBRMaterial(`${prefix}-mat-iron`, scene);
  ironMat.albedoColor = Color3.FromHexString(ASHEN_PALETTE.iron900);
  ironMat.metallic = 0.86;
  ironMat.roughness = 0.44;
  ironMat.environmentIntensity = 0.85;

  const emberMat = new PBRMaterial(`${prefix}-mat-ember`, scene);
  emberMat.albedoColor = Color3.FromHexString(ASHEN_PALETTE.ember500);
  emberMat.emissiveColor = Color3.FromHexString(ASHEN_PALETTE.ember300).scale(2.35);
  emberMat.metallic = 0.05;
  emberMat.roughness = 0.48;

  materials.push(cobbleMat, stoneMat, ironMat, emberMat);

  // 1. Procedural terrain (`AC-ENV-TERRAIN`)
  const terrainBuilt = buildTerrainMesh(scene, `${prefix}-terrain`, cobbleMat, seed);
  terrainBuilt.mesh.parent = root;
  meshes.push(terrainBuilt.mesh);

  // 2. Foreground & Midground Broken Walls + Gothic Archways + Carved Pillars (`AC-ENV-WALL`)
  const fgWallBuilder = new LaneGeometryBuilder();
  // Dark foreground framing walls (Value Band 1: 0..8m)
  appendBrokenWallSegment(fgWallBuilder, -3.55, -0.4, 0.06, 5.2, 2.55, 0.72, seed + 101, 0);
  appendBrokenWallSegment(fgWallBuilder, 3.65, -0.2, -0.08, 5.2, 2.35, 0.72, seed + 102, 0);
  // Foreground-mid asymmetric broken Gothic arch framing entry at z = 2.4m
  appendGothicArchway(fgWallBuilder, 0.0, 2.4, 5.8, 3.3, 1.95, true);

  const fgWallBuilt = fgWallBuilder.buildMesh(scene, `${prefix}-walls-fg`, stoneMat, true);
  fgWallBuilt.mesh.parent = root;
  meshes.push(fgWallBuilt.mesh);
  shadowCasters.push(fgWallBuilt.mesh);

  // Midground flanking walls, carved pillars & primary Gothic archway (Value Band 2: 8..24m)
  const midWallBuilder = new LaneGeometryBuilder();
  appendBrokenWallSegment(midWallBuilder, -3.45, 7.6, -0.05, 5.6, 2.7, 0.7, seed + 201, 0.06);
  appendBrokenWallSegment(midWallBuilder, 3.55, 8.2, 0.07, 5.4, 2.45, 0.7, seed + 202, 0.06);
  appendBrokenWallSegment(midWallBuilder, -3.6, 13.8, 0.09, 4.6, 2.9, 0.72, seed + 203, 0.12);
  appendBrokenWallSegment(midWallBuilder, 3.5, 13.4, -0.07, 4.4, 2.6, 0.72, seed + 204, 0.12);
  // Intact Gothic pointed archway at z = 16.5m framing the 12m combat zone and distant spire
  appendGothicArchway(midWallBuilder, 0.15, 16.5, 5.4, 3.45, 2.1, false);
  // Carved stone pillars lining the route
  appendCarvedPillar(midWallBuilder, -2.55, 6.2, 3.1, true, 0.12, 0.05);
  appendCarvedPillar(midWallBuilder, 2.65, 11.4, 3.6, false, -0.22, 0.08);
  appendCarvedPillar(midWallBuilder, -2.6, 20.8, 3.3, true, 0.18, 0.18);

  const midWallBuilt = midWallBuilder.buildMesh(scene, `${prefix}-walls-mid`, stoneMat, true);
  midWallBuilt.mesh.parent = root;
  meshes.push(midWallBuilt.mesh);
  shadowCasters.push(midWallBuilt.mesh);

  // Far lane walls & distant ruined chapel spire silhouette (Value Band 3: 24..50m, no dynamic shadows)
  const farSilhouetteBuilder = new LaneGeometryBuilder();
  appendBrokenWallSegment(farSilhouetteBuilder, -3.9, 25.5, 0.08, 6.4, 3.1, 0.76, seed + 301, 0.36);
  appendBrokenWallSegment(
    farSilhouetteBuilder,
    4.1,
    26.8,
    -0.09,
    6.2,
    2.85,
    0.76,
    seed + 302,
    0.36,
  );
  appendCarvedPillar(farSilhouetteBuilder, 2.85, 31.8, 3.85, true, 0.25, 0.45);
  appendCarvedPillar(farSilhouetteBuilder, -2.95, 33.4, 4.15, false, -0.18, 0.48);
  const landmarkX = 1.1;
  const landmarkZ = 44.5;
  appendDistantChapelSilhouette(farSilhouetteBuilder, landmarkX, landmarkZ);

  const farBuilt = farSilhouetteBuilder.buildMesh(scene, `${prefix}-far-landmark`, stoneMat, false);
  farBuilt.mesh.parent = root;
  meshes.push(farBuilt.mesh);

  // 3. Clustered rubble (5 clusters of 3–5 pieces near broken walls, negative space on central path)
  const rubbleClusters: readonly {
    readonly x: number;
    readonly z: number;
    readonly count: number;
  }[] = [
    { x: -2.65, z: 1.3, count: 4 },
    { x: 2.75, z: 4.9, count: 3 },
    { x: -2.55, z: 10.6, count: 5 },
    { x: 2.65, z: 14.9, count: 4 },
    { x: -2.8, z: 22.4, count: 4 },
  ];
  const rubbleBuilder = new LaneGeometryBuilder();
  let totalRubblePieces = 0;
  rubbleClusters.forEach((cluster, idx) => {
    appendRubbleCluster(
      rubbleBuilder,
      cluster.x,
      cluster.z,
      cluster.count,
      seed + 400 + idx * 31,
      idx >= 4 ? 0.25 : 0.05,
    );
    totalRubblePieces += cluster.count;
  });
  const rubbleBuilt = rubbleBuilder.buildMesh(scene, `${prefix}-rubble-clusters`, stoneMat, true);
  rubbleBuilt.mesh.parent = root;
  meshes.push(rubbleBuilt.mesh);
  shadowCasters.push(rubbleBuilt.mesh);

  // 4. Two Wrought-Iron Ember Braziers flanking the midground route (<=2 warm local key lights)
  const brazierConfigs: readonly { readonly id: string; readonly x: number; readonly z: number }[] =
    [
      { id: `${prefix}-brazier-near`, x: -2.2, z: 4.1 },
      { id: `${prefix}-brazier-mid`, x: 2.25, z: 11.4 },
    ];
  const brazierAnchors: BrazierAnchor[] = [];
  let brazierTris = 0;
  for (const cfg of brazierConfigs) {
    const built = buildIronBrazier(scene, cfg.id, cfg.x, cfg.z, ironMat, emberMat);
    built.ironMesh.parent = root;
    built.emberMesh.parent = root;
    meshes.push(built.ironMesh, built.emberMesh);
    shadowCasters.push(built.ironMesh);
    brazierAnchors.push(built.anchor);
    brazierTris += built.triangleCount;
  }

  // Ensure all meshes explicitly enable vertex colors (already automatic via ColorKind buffer)
  for (const m of meshes) {
    if (m.isVerticesDataPresent(VertexBuffer.ColorKind)) {
      m.hasVertexAlpha = false;
    }
  }

  const architectureTriangles =
    fgWallBuilt.triangleCount +
    midWallBuilt.triangleCount +
    farBuilt.triangleCount +
    rubbleBuilt.triangleCount +
    brazierTris;

  const estimatedTextureBytes = textures.reduce((sum, tex) => {
    const s = tex.getSize();
    return sum + Math.round(s.width * s.height * 4 * (4 / 3));
  }, 0);

  const landmarkPosition = new Vector3(
    landmarkX + 1.7,
    sampleLaneGroundHeight(landmarkX, landmarkZ, seed) + 14.5,
    landmarkZ + 1.6,
  );

  let disposed = false;

  return {
    id: 'AC-ENV-LANE-SAMPLE',
    root,
    terrainMesh: terrainBuilt.mesh,
    meshes,
    shadowCasters,
    materials,
    textures,
    brazierAnchors,
    landmarkPosition,
    sampleGroundHeight(x: number, z: number): number {
      return sampleLaneGroundHeight(x, z, seed);
    },
    getMetrics(): RuinedLaneMetrics {
      return {
        assetIds: ['AC-ENV-TERRAIN', 'AC-ENV-WALL'],
        drawCallEstimate: meshes.length,
        totalTriangles: terrainBuilt.triangleCount + architectureTriangles,
        terrainTriangles: terrainBuilt.triangleCount,
        architectureTriangles,
        rubbleClusterCount: rubbleClusters.length,
        rubblePieceCount: totalRubblePieces,
        brazierCount: brazierAnchors.length,
        estimatedTextureBytes,
        bounds: {
          minX: LANE_MIN_X,
          maxX: LANE_MAX_X,
          minZ: LANE_MIN_Z,
          maxZ: LANE_MAX_Z,
        },
      };
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      for (const mesh of meshes) {
        mesh.dispose(false, false);
      }
      for (const mat of materials) {
        mat.dispose(true, false);
      }
      for (const tex of textures) {
        tex.dispose();
      }
      root.dispose(false, false);
    },
  };
}
