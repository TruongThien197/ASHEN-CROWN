import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Constants } from '@babylonjs/core/Engines/constants';
import { MultiMaterial } from '@babylonjs/core/Materials/multiMaterial';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { RawCubeTexture } from '@babylonjs/core/Materials/Textures/rawCubeTexture';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';

export const ASHEN_PALETTE = {
  ink950: '#0A0C0E',
  iron900: '#15191C',
  ash700: '#4C514F',
  bone100: '#D7D1C3',
  ember500: '#C87535',
  ember300: '#E8A15F',
  blood600: '#7D242A',
  veil500: '#46636A',
  moss600: '#4E5D45',
  gold500: '#9A7B43',
} as const;

export type ProceduralMaterialKind =
  'steel' | 'leather' | 'cloth' | 'ember-sigil' | 'visor' | 'trim';

export interface ProceduralTextureMaps {
  readonly kind: ProceduralMaterialKind;
  readonly width: number;
  readonly height: number;
  readonly albedo: Uint8Array;
  readonly normal: Uint8Array;
  readonly orm: Uint8Array;
  readonly emissive: Uint8Array | null;
}

export interface HeroMaterialSet {
  readonly steel: PBRMaterial;
  readonly leather: PBRMaterial;
  readonly cloth: PBRMaterial;
  readonly emberSigil: PBRMaterial;
  readonly visor: PBRMaterial;
  readonly trim: PBRMaterial;
  readonly multiMaterial: MultiMaterial;
  readonly textures: readonly RawTexture[];
  dispose(): void;
}

export interface HeroMaterialOptions {
  readonly seed?: number;
  readonly textureSize?: 128 | 256 | 512 | 1024;
  readonly namePrefix?: string;
}

/** Material slot indices matching `HeroMaterialSet.multiMaterial.subMaterials`. */
export const HERO_MATERIAL_SLOT = {
  STEEL: 0,
  LEATHER: 1,
  CLOTH: 2,
  EMBER_SIGIL: 3,
  VISOR: 4,
  TRIM: 5,
} as const;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

function modInt(n: number, period: number): number {
  const m = n % period;
  return m < 0 ? m + period : m;
}

function hash2Periodic(
  ix: number,
  iy: number,
  periodX: number,
  periodY: number,
  seed: number,
): number {
  const x = modInt(ix, periodX);
  const y = modInt(iy, periodY);
  let h =
    (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed >>> 0, 1442695041)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function periodicValueNoise(u: number, v: number, freq: number, seed: number): number {
  const px = u * freq;
  const py = v * freq;
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  const fx = smoothstep(px - ix);
  const fy = smoothstep(py - iy);

  const n00 = hash2Periodic(ix, iy, freq, freq, seed);
  const n10 = hash2Periodic(ix + 1, iy, freq, freq, seed);
  const n01 = hash2Periodic(ix, iy + 1, freq, freq, seed);
  const n11 = hash2Periodic(ix + 1, iy + 1, freq, freq, seed);

  return lerp(lerp(n00, n10, fx), lerp(n01, n11, fx), fy);
}

export function periodicFbm(
  u: number,
  v: number,
  baseFreq: number,
  octaves: number,
  seed: number,
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = baseFreq;
  for (let i = 0; i < octaves; i += 1) {
    sum += amp * periodicValueNoise(u, v, freq, seed + i * 97);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return norm > 0 ? sum / norm : 0;
}

export function periodicVoronoi(
  u: number,
  v: number,
  cells: number,
  seed: number,
): { readonly f1: number; readonly edge: number; readonly cellId: number } {
  const px = u * cells;
  const py = v * cells;
  const ix = Math.floor(px);
  const iy = Math.floor(py);

  let d1 = 99;
  let d2 = 99;
  let bestId = 0;

  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const cx = ix + dx;
      const cy = iy + dy;
      const jx = hash2Periodic(cx, cy, cells, cells, seed);
      const jy = hash2Periodic(cx, cy, cells, cells, seed + 131);
      const ox = cx + 0.15 + 0.7 * jx - px;
      const oy = cy + 0.15 + 0.7 * jy - py;
      const dist = Math.hypot(ox, oy);
      if (dist < d1) {
        d2 = d1;
        d1 = dist;
        bestId = hash2Periodic(cx, cy, cells, cells, seed + 503);
      } else if (dist < d2) {
        d2 = dist;
      }
    }
  }

  return {
    f1: clamp01(d1),
    edge: clamp01(d2 - d1),
    cellId: bestId,
  };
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

function hexToRgbTuple(hex: string): readonly [number, number, number] {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return [r, g, b];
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

export function generateMaterialMaps(
  kind: ProceduralMaterialKind,
  size: number,
  seed: number,
): ProceduralTextureMaps {
  const count = size * size;
  const albedo = new Uint8Array(count * 4);
  const orm = new Uint8Array(count * 4);
  const heights = new Float32Array(count);
  const emissive = kind === 'ember-sigil' ? new Uint8Array(count * 4) : null;

  const [ironR, ironG, ironB] = hexToRgbTuple(ASHEN_PALETTE.iron900);
  const [ashR, ashG, ashB] = hexToRgbTuple(ASHEN_PALETTE.ash700);
  const [inkR, inkG, inkB] = hexToRgbTuple(ASHEN_PALETTE.ink950);
  const [ember5R, ember5G, ember5B] = hexToRgbTuple(ASHEN_PALETTE.ember500);
  const [ember3R, ember3G, ember3B] = hexToRgbTuple(ASHEN_PALETTE.ember300);
  const [goldR, goldG, goldB] = hexToRgbTuple(ASHEN_PALETTE.gold500);

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const px = y * size + x;

      if (kind === 'steel') {
        const fbm = periodicFbm(u, v, 6, 4, seed);
        const vor = periodicVoronoi(u, v, 10, seed + 17);
        const brush = periodicValueNoise(u * 0.25, v * 4.0, 12, seed + 41);
        const pit = smoothstep(clamp01(1 - vor.f1 * 1.4));
        const scratch = Math.pow(brush, 2.2) * 0.35;
        const wear = clamp01(fbm * 0.65 + scratch + (1 - pit) * 0.15);

        const r = lerp(ironR + 14, ashR + 18, wear);
        const g = lerp(ironG + 16, ashG + 20, wear);
        const b = lerp(ironB + 18, ashB + 22, wear);
        writeRgba(albedo, px, r, g, b);

        // Steel PBR target: metallic 0.85..0.95, roughness 0.35..0.65, subtle AO 0.78..1.0
        const ao = lerp(0.78, 1.0, clamp01(vor.edge * 1.6 + fbm * 0.4));
        const roughness = lerp(0.36, 0.63, clamp01(fbm * 0.65 + pit * 0.35 - scratch * 0.4));
        const metallic = lerp(0.84, 0.96, clamp01(1 - pit * 0.25));
        writeRgba(orm, px, ao * 255, roughness * 255, metallic * 255);
        heights[px] = 0.5 + (fbm - 0.5) * 0.35 - pit * 0.22 + scratch * 0.18;
      } else if (kind === 'leather') {
        const vor = periodicVoronoi(u, v, 14, seed + 101);
        const grain = periodicFbm(u, v, 10, 3, seed + 209);
        const crease = clamp01(1 - vor.edge * 6.0);
        const tone = clamp01(grain * 0.65 + vor.cellId * 0.25 - crease * 0.35);

        const r = lerp(24, 52, tone);
        const g = lerp(19, 39, tone);
        const b = lerp(17, 33, tone);
        writeRgba(albedo, px, r, g, b);

        // Leather PBR target: metallic 0.0, roughness 0.65..0.90
        const ao = lerp(0.74, 1.0, 1 - crease * 0.7);
        const roughness = lerp(0.66, 0.89, clamp01(grain * 0.7 + crease * 0.3));
        writeRgba(orm, px, ao * 255, roughness * 255, 0);
        heights[px] = 0.5 + (grain - 0.5) * 0.25 - crease * 0.42;
      } else if (kind === 'cloth') {
        const fbm = periodicFbm(u, v, 5, 4, seed + 311);
        const warp = Math.sin(u * Math.PI * 2 * 48) * 0.5 + 0.5;
        const weft = Math.sin(v * Math.PI * 2 * 48) * 0.5 + 0.5;
        const weave = (warp * 0.55 + weft * 0.45) * 0.35 + fbm * 0.65;

        const r = lerp(inkR + 18, ashR - 8, weave);
        const g = lerp(inkG + 20, ashG - 6, weave);
        const b = lerp(inkB + 22, ashB - 4, weave);
        writeRgba(albedo, px, r, g, b);

        // Cloth PBR target: metallic 0.0, roughness 0.82..0.98
        const ao = lerp(0.78, 1.0, weave);
        const roughness = lerp(0.82, 0.98, clamp01(1 - weave * 0.35));
        writeRgba(orm, px, ao * 255, roughness * 255, 0);
        heights[px] = 0.5 + (warp - weft) * 0.14 + (fbm - 0.5) * 0.28;
      } else if (kind === 'ember-sigil') {
        const cx = u - 0.5;
        const cy = v - 0.5;
        const rad = Math.hypot(cx, cy);
        const angle = Math.atan2(cy, cx);
        const fbm = periodicFbm(u, v, 8, 3, seed + 409);

        // Concentric ember sigil ring + 3 split crown-tine radial runes
        const outerRing = Math.exp(-Math.pow((rad - 0.34) / 0.032, 2));
        const innerRing = Math.exp(-Math.pow((rad - 0.18) / 0.024, 2));
        const coreDot = Math.exp(-Math.pow(rad / 0.075, 2));
        const tineAngle = Math.abs(Math.sin(angle * 1.5));
        const radialMask = rad > 0.14 && rad < 0.42 ? Math.pow(tineAngle, 12) : 0;
        const sigilGlow = clamp01(
          Math.max(outerRing, innerRing, coreDot, radialMask) * (0.78 + 0.22 * fbm),
        );

        const baseR = lerp(ironR + 8, ember5R, sigilGlow);
        const baseG = lerp(ironG + 8, ember5G, sigilGlow);
        const baseB = lerp(ironB + 10, ember5B, sigilGlow);
        writeRgba(albedo, px, baseR, baseG, baseB);

        const roughness = lerp(0.55, 0.32, sigilGlow);
        const metallic = lerp(0.75, 0.15, sigilGlow);
        writeRgba(orm, px, 235, roughness * 255, metallic * 255);
        heights[px] = 0.45 + sigilGlow * 0.45 + (fbm - 0.5) * 0.15;

        if (emissive) {
          const hot = clamp01((sigilGlow - 0.25) / 0.75);
          const er = lerp(ember5R, ember3R, hot) * sigilGlow;
          const eg = lerp(ember5G, ember3G, hot) * sigilGlow;
          const eb = lerp(ember5B, ember3B, hot) * sigilGlow;
          writeRgba(emissive, px, er, eg, eb);
        }
      } else if (kind === 'visor') {
        const grain = periodicFbm(u, v, 8, 2, seed + 521);
        writeRgba(albedo, px, inkR + grain * 4, inkG + grain * 4, inkB + grain * 5);
        writeRgba(orm, px, 220, 0.72 * 255, 0.18 * 255);
        heights[px] = 0.5 + (grain - 0.5) * 0.08;
      } else {
        // Tarnished bronze/gold crown-tine trim
        const fbm = periodicFbm(u, v, 8, 3, seed + 617);
        const vor = periodicVoronoi(u, v, 12, seed + 643);
        const patina = clamp01(fbm * 0.6 + (1 - vor.edge) * 0.25);
        const r = lerp(goldR * 0.65, goldR * 1.05, patina);
        const g = lerp(goldG * 0.62, goldG * 1.02, patina);
        const b = lerp(goldB * 0.58, goldB * 0.98, patina);
        writeRgba(albedo, px, r, g, b);

        const ao = lerp(0.8, 1.0, vor.edge);
        const roughness = lerp(0.36, 0.56, 1 - patina);
        const metallic = lerp(0.82, 0.94, patina);
        writeRgba(orm, px, ao * 255, roughness * 255, metallic * 255);
        heights[px] = 0.5 + (fbm - 0.5) * 0.28 + (vor.edge - 0.5) * 0.15;
      }
    }
  }

  const normalStrength = kind === 'visor' ? 0.6 : kind === 'cloth' ? 1.8 : 2.6;
  const normal = heightFieldToNormalRgba(heights, size, normalStrength);

  return { kind, width: size, height: size, albedo, normal, orm, emissive };
}

function createPbrFromMaps(
  scene: Scene,
  name: string,
  maps: ProceduralTextureMaps,
  texturesOut: RawTexture[],
  config: {
    readonly bumpLevel: number;
    readonly emissiveIntensity?: number;
    readonly ambientStrength?: number;
    readonly backFaceCulling?: boolean;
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
  texturesOut.push(ormTex);

  mat.albedoColor = Color3.White();
  mat.albedoTexture = albedoTex;
  mat.bumpTexture = normalTex;
  mat.bumpTexture.level = config.bumpLevel;

  mat.metallic = 1.0;
  mat.roughness = 1.0;
  mat.metallicTexture = ormTex;
  mat.useRoughnessFromMetallicTextureAlpha = false;
  mat.useRoughnessFromMetallicTextureGreen = true;
  mat.useMetallnessFromMetallicTextureBlue = true;
  mat.useAmbientOcclusionFromMetallicTextureRed = true;
  mat.ambientTextureStrength = config.ambientStrength ?? 0.45;
  mat.environmentIntensity = 0.85;
  mat.backFaceCulling = config.backFaceCulling ?? true;

  if (maps.emissive) {
    const emissiveTex = RawTexture.CreateRGBATexture(
      maps.emissive,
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
    emissiveTex.name = `${name}-emissive`;
    emissiveTex.wrapU = Texture.WRAP_ADDRESSMODE;
    emissiveTex.wrapV = Texture.WRAP_ADDRESSMODE;
    texturesOut.push(emissiveTex);

    mat.emissiveColor = Color3.FromHexString(ASHEN_PALETTE.ember300);
    mat.emissiveTexture = emissiveTex;
    mat.emissiveIntensity = config.emissiveIntensity ?? 1.8;
  }

  return mat;
}

export function createHeroMaterialSet(
  scene: Scene,
  options: HeroMaterialOptions = {},
): HeroMaterialSet {
  const seed = options.seed ?? 1001;
  const size = options.textureSize ?? 256;
  const prefix = options.namePrefix ?? 'ac-mat-hero';
  const textures: RawTexture[] = [];

  const steel = createPbrFromMaps(
    scene,
    `${prefix}-steel`,
    generateMaterialMaps('steel', size, seed),
    textures,
    { bumpLevel: 0.75, ambientStrength: 0.4 },
  );
  const leather = createPbrFromMaps(
    scene,
    `${prefix}-leather`,
    generateMaterialMaps('leather', size, seed + 19),
    textures,
    { bumpLevel: 0.85, ambientStrength: 0.45 },
  );
  const cloth = createPbrFromMaps(
    scene,
    `${prefix}-cloth`,
    generateMaterialMaps('cloth', size, seed + 37),
    textures,
    { bumpLevel: 0.65, ambientStrength: 0.45, backFaceCulling: false },
  );
  const emberSigil = createPbrFromMaps(
    scene,
    `${prefix}-ember-sigil`,
    generateMaterialMaps('ember-sigil', size, seed + 53),
    textures,
    { bumpLevel: 0.9, emissiveIntensity: 2.1, ambientStrength: 0.3 },
  );
  const visor = createPbrFromMaps(
    scene,
    `${prefix}-visor`,
    generateMaterialMaps('visor', Math.min(size, 128), seed + 71),
    textures,
    { bumpLevel: 0.3, ambientStrength: 0.25 },
  );
  const trim = createPbrFromMaps(
    scene,
    `${prefix}-trim`,
    generateMaterialMaps('trim', size, seed + 97),
    textures,
    { bumpLevel: 0.7, ambientStrength: 0.35 },
  );

  const multiMaterial = new MultiMaterial(`${prefix}-multi`, scene);
  multiMaterial.subMaterials = [steel, leather, cloth, emberSigil, visor, trim];

  return {
    steel,
    leather,
    cloth,
    emberSigil,
    visor,
    trim,
    multiMaterial,
    textures,
    dispose(): void {
      multiMaterial.dispose(false, false);
      steel.dispose(true, false);
      leather.dispose(true, false);
      cloth.dispose(true, false);
      emberSigil.dispose(true, false);
      visor.dispose(true, false);
      trim.dispose(true, false);
      for (const tex of textures) {
        tex.dispose();
      }
    },
  };
}

/**
 * Generates an analytic 6-face procedural sky/ember-horizon reflection cubemap
 * without external HDRI assets (`02-ART-DIRECTION.md`).
 */
export function createProceduralEnvCubemap(scene: Scene, size = 32): RawCubeTexture {
  const faces: Uint8Array[] = [];
  const faceDirs: readonly [
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
  ][] = [
    [
      [1, 0, 0],
      [0, 0, -1],
      [0, -1, 0],
    ], // +X
    [
      [-1, 0, 0],
      [0, 0, 1],
      [0, -1, 0],
    ], // -X
    [
      [0, 1, 0],
      [1, 0, 0],
      [0, 0, 1],
    ], // +Y
    [
      [0, -1, 0],
      [1, 0, 0],
      [0, 0, -1],
    ], // -Y
    [
      [0, 0, 1],
      [1, 0, 0],
      [0, -1, 0],
    ], // +Z
    [
      [0, 0, -1],
      [-1, 0, 0],
      [0, -1, 0],
    ], // -Z
  ];

  for (const [forward, right, down] of faceDirs) {
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y += 1) {
      const ny = ((y + 0.5) / size) * 2 - 1;
      for (let x = 0; x < size; x += 1) {
        const nx = ((x + 0.5) / size) * 2 - 1;
        const dx = forward[0] + right[0] * nx + down[0] * ny;
        const dy = forward[1] + right[1] * nx + down[1] * ny;
        const dz = forward[2] + right[2] * nx + down[2] * ny;
        const inv = 1 / Math.hypot(dx, dy, dz);
        const ux = dx * inv;
        const uy = dy * inv;
        const uz = dz * inv;

        // Cold 6500K overcast zenith vs dark ground vs warm 2800K horizon ember accent
        const skyT = clamp01(uy * 0.5 + 0.5);
        const emberBand =
          Math.exp(-Math.pow((uy - 0.04) / 0.16, 2)) * clamp01(ux * 0.4 + uz * 0.5 + 0.5);
        const r = lerp(24, 148, skyT) + emberBand * 115;
        const g = lerp(26, 166, skyT) + emberBand * 62;
        const b = lerp(30, 192, skyT) + emberBand * 20;
        writeRgba(data, y * size + x, r, g, b);
      }
    }
    faces.push(data);
  }

  const cube = new RawCubeTexture(
    scene,
    faces,
    size,
    Constants.TEXTUREFORMAT_RGBA,
    Constants.TEXTURETYPE_UNSIGNED_BYTE,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  cube.name = 'ac-env-procedural-cubemap';
  return cube;
}
