import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Constants } from '@babylonjs/core/Engines/constants';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { ParticleSystem } from '@babylonjs/core/Particles/particleSystem';
import type { Scene } from '@babylonjs/core/scene';
import { ASHEN_PALETTE } from '../../assets/materials/procedural-pbr';
import type { Vec3 } from '../../core/physics/physics-port';
import {
  getQualityTierConfig,
  type QualityTierConfig,
  type QualityTierId,
} from '../quality/quality-tier';

export const SWORD_TRAIL_FADE_SEC = 0.08;
export const SWORD_TRAIL_MAX_SAMPLES = 16;
export const MAX_COMBAT_VFX_PARTICLES = 280;

export type ImpactSparkKind =
  'light' | 'heavy' | 'parry' | 'perfect-parry' | 'block' | 'guard-break' | 'ashen-strike';

export interface CombatVfxOptions {
  readonly tier?: QualityTierId;
  readonly reducedMotion?: boolean;
  readonly namePrefix?: string;
}

export interface CombatVfxStats {
  readonly tier: QualityTierId;
  readonly reducedMotion: boolean;
  readonly particleScale: number;
  readonly totalParticleCapacity: number;
  readonly activeParticleCount: number;
  readonly maxCombatParticleCap: number;
  readonly swordTrailVisible: boolean;
  readonly swordTrailSampleCount: number;
  readonly swordTrailFadeRemainingSec: number;
  readonly unblockableGlyphVisible: boolean;
  readonly emberShieldActive: boolean;
  readonly healPulseActive: boolean;
}

export interface CombatVfxController {
  readonly root: TransformNode;
  readonly particleSystems: readonly ParticleSystem[];
  readonly trailMesh: Mesh;
  updateSwordTrail(
    isAttackActive: boolean,
    basePos: Vec3 | null,
    tipPos: Vec3 | null,
    dtSec: number,
  ): void;
  spawnImpactSparks(point: Vec3, kind: ImpactSparkKind): void;
  showUnblockableGlyph(worldPos: Vec3, durationSec: number): void;
  hideUnblockableGlyph(): void;
  setEmberShieldActive(centerPos: Vec3, active: boolean): void;
  spawnHealPulse(centerPos: Vec3): void;
  setQualityTier(tierId: QualityTierId): void;
  setReducedMotion(enabled: boolean): void;
  update(dtSec: number): void;
  getStats(): CombatVfxStats;
  dispose(): void;
}

interface TrailSample {
  readonly base: Vector3;
  readonly tip: Vector3;
  ageSec: number;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function hexToRgb(hex: string): readonly [number, number, number] {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

function createSparkTexture(
  scene: Scene,
  name: string,
  innerRgb: readonly [number, number, number],
  outerRgb: readonly [number, number, number],
): RawTexture {
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  const half = (size - 1) * 0.5;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const dist = Math.hypot(dx, dy);
      const t = clamp01(1 - dist);
      // Crisp hot core + fast falloff spark silhouette
      const alpha = Math.pow(t, 2.1);
      const mix = clamp01(dist * 1.25);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(innerRgb[0] * (1 - mix) + outerRgb[0] * mix);
      data[idx + 1] = Math.round(innerRgb[1] * (1 - mix) + outerRgb[1] * mix);
      data[idx + 2] = Math.round(innerRgb[2] * (1 - mix) + outerRgb[2] * mix);
      data[idx + 3] = Math.round(alpha * 255);
    }
  }

  const tex = RawTexture.CreateRGBATexture(
    data,
    size,
    size,
    scene,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
    Constants.TEXTURETYPE_UNSIGNED_BYTE,
  );
  tex.name = name;
  tex.hasAlpha = true;
  return tex;
}

function createTrailRibbonTexture(scene: Scene, name: string): RawTexture {
  const width = 64;
  const height = 32;
  const data = new Uint8Array(width * height * 4);

  for (let y = 0; y < height; y += 1) {
    const v = y / (height - 1); // 0 = base/hilt, 1 = blade tip
    const edgeProfile = clamp01(Math.sin(v * Math.PI * 0.88)) * (0.25 + 0.75 * v);
    for (let x = 0; x < width; x += 1) {
      const u = x / (width - 1); // 0 = tail, 1 = leading blade edge
      const lengthProfile =
        Math.pow(u, 0.75) * (1 - Math.pow(clamp01((u - 0.92) / 0.08), 2) * 0.15);
      const alpha = clamp01(edgeProfile * lengthProfile);
      const idx = (y * width + x) * 4;
      data[idx] = 255;
      data[idx + 1] = 248;
      data[idx + 2] = 236;
      data[idx + 3] = Math.round(alpha * 255);
    }
  }

  const tex = RawTexture.CreateRGBATexture(
    data,
    width,
    height,
    scene,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
    Constants.TEXTURETYPE_UNSIGNED_BYTE,
  );
  tex.name = name;
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

function createUnblockableGlyphTexture(scene: Scene, name: string): RawTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  const blood = hexToRgb(ASHEN_PALETTE.blood600);
  const ember = hexToRgb(ASHEN_PALETTE.ember300);
  const bone = hexToRgb(ASHEN_PALETTE.bone100);

  for (let y = 0; y < size; y += 1) {
    const ny = (y / (size - 1)) * 2 - 1;
    for (let x = 0; x < size; x += 1) {
      const nx = (x / (size - 1)) * 2 - 1;
      const r = Math.hypot(nx, ny);
      const diamond = Math.abs(nx) + Math.abs(ny);

      // Distinct double-shape silhouette (outer crimson ring + inner diamond + 4 cardinal spikes)
      const outerRing = Math.exp(-Math.pow((r - 0.78) / 0.065, 2));
      const innerDiamond = Math.exp(-Math.pow((diamond - 0.62) / 0.06, 2));
      const coreDiamond = clamp01(1 - diamond / 0.24);
      const axisCross =
        (Math.abs(nx) < 0.055 && Math.abs(ny) < 0.92) ||
        (Math.abs(ny) < 0.055 && Math.abs(nx) < 0.92)
          ? Math.exp(-Math.pow(Math.min(Math.abs(nx), Math.abs(ny)) / 0.04, 2)) *
            clamp01(1 - r * 0.85)
          : 0;

      const glow = clamp01(Math.max(outerRing, innerDiamond, coreDiamond * 0.95, axisCross * 0.8));
      const hot = clamp01(coreDiamond * 0.85 + innerDiamond * 0.45);
      const cr = blood[0] * (1 - hot) + ember[0] * hot * 0.75 + bone[0] * hot * 0.25;
      const cg = blood[1] * (1 - hot) + ember[1] * hot * 0.75 + bone[1] * hot * 0.25;
      const cb = blood[2] * (1 - hot) + ember[2] * hot * 0.75 + bone[2] * hot * 0.25;

      const idx = (y * size + x) * 4;
      data[idx] = Math.round(cr);
      data[idx + 1] = Math.round(cg);
      data[idx + 2] = Math.round(cb);
      data[idx + 3] = Math.round(glow * 255);
    }
  }

  const tex = RawTexture.CreateRGBATexture(
    data,
    size,
    size,
    scene,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
    Constants.TEXTURETYPE_UNSIGNED_BYTE,
  );
  tex.name = name;
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

function createShieldVeilTexture(scene: Scene, name: string): RawTexture {
  const width = 64;
  const height = 64;
  const data = new Uint8Array(width * height * 4);
  const ember = hexToRgb(ASHEN_PALETTE.ember500);
  const veil = hexToRgb(ASHEN_PALETTE.veil500);

  for (let y = 0; y < height; y += 1) {
    const v = y / (height - 1);
    const verticalFade = Math.sin(v * Math.PI);
    const rimBand =
      Math.exp(-Math.pow((v - 0.16) / 0.08, 2)) + Math.exp(-Math.pow((v - 0.84) / 0.08, 2));
    for (let x = 0; x < width; x += 1) {
      const u = x / width;
      const runeWave = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 6 + v * Math.PI * 2);
      const alpha = clamp01(verticalFade * (0.22 + 0.28 * runeWave) + rimBand * 0.55);
      const mix = clamp01(rimBand * 0.75 + runeWave * 0.25);
      const idx = (y * width + x) * 4;
      data[idx] = Math.round(veil[0] * (1 - mix) + ember[0] * mix);
      data[idx + 1] = Math.round(veil[1] * (1 - mix) + ember[1] * mix);
      data[idx + 2] = Math.round(veil[2] * (1 - mix) + ember[2] * mix);
      data[idx + 3] = Math.round(alpha * 255);
    }
  }

  const tex = RawTexture.CreateRGBATexture(
    data,
    width,
    height,
    scene,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
    Constants.TEXTURETYPE_UNSIGNED_BYTE,
  );
  tex.name = name;
  tex.hasAlpha = true;
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

function createSoftRingTexture(
  scene: Scene,
  name: string,
  rgb: readonly [number, number, number],
): RawTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const half = (size - 1) * 0.5;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const r = Math.hypot(dx, dy);
      const ring = Math.exp(-Math.pow((r - 0.72) / 0.14, 2));
      const idx = (y * size + x) * 4;
      data[idx] = rgb[0];
      data[idx + 1] = rgb[1];
      data[idx + 2] = rgb[2];
      data[idx + 3] = Math.round(clamp01(ring) * 255);
    }
  }
  const tex = RawTexture.CreateRGBATexture(
    data,
    size,
    size,
    scene,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
    Constants.TEXTURETYPE_UNSIGNED_BYTE,
  );
  tex.name = name;
  tex.hasAlpha = true;
  return tex;
}

/**
 * Creates M2-04 combat VFX controller on an explicit Babylon `Scene`:
 * - Dynamic sword ribbon active strictly during `attack_active` with clean 80ms fade-out,
 * - Pooled contact & parry sparks (<= 280 combat particle pool within 1,500 scene cap),
 * - Unblockable crimson-amber telegraph glyph (`#7D242A` / `#E8A15F`),
 * - Ember Shield protective aura & Heal rising ember pulse,
 * - Quality-tier particle scaling, reduced-motion safety, and complete `dispose()`.
 */
export function createCombatVfx(scene: Scene, options: CombatVfxOptions = {}): CombatVfxController {
  let tierConfig: QualityTierConfig = getQualityTierConfig(options.tier ?? 'high');
  let reducedMotion = options.reducedMotion ?? false;
  const prefix = options.namePrefix ?? 'ac-combat-vfx';

  const root = new TransformNode(`${prefix}-root`, scene);
  const textures: RawTexture[] = [];
  const materials: StandardMaterial[] = [];
  const meshes: Mesh[] = [];
  const particleSystems: ParticleSystem[] = [];

  const emberRgb = hexToRgb(ASHEN_PALETTE.ember300);
  const emberDeepRgb = hexToRgb(ASHEN_PALETTE.ember500);
  const boneRgb = hexToRgb(ASHEN_PALETTE.bone100);
  const veilRgb = hexToRgb(ASHEN_PALETTE.veil500);

  const emberSparkTex = createSparkTexture(scene, `${prefix}-ember-spark-tex`, boneRgb, emberRgb);
  const parrySparkTex = createSparkTexture(
    scene,
    `${prefix}-parry-spark-tex`,
    [255, 250, 236],
    emberRgb,
  );
  const trailTex = createTrailRibbonTexture(scene, `${prefix}-trail-tex`);
  const glyphTex = createUnblockableGlyphTexture(scene, `${prefix}-unblockable-tex`);
  const shieldTex = createShieldVeilTexture(scene, `${prefix}-shield-tex`);
  const impactRingTex = createSoftRingTexture(scene, `${prefix}-impact-ring-tex`, emberRgb);
  const healRingTex = createSoftRingTexture(scene, `${prefix}-heal-ring-tex`, emberDeepRgb);
  textures.push(
    emberSparkTex,
    parrySparkTex,
    trailTex,
    glyphTex,
    shieldTex,
    impactRingTex,
    healRingTex,
  );

  // 1. Dynamic Sword Trail Ribbon (pre-allocated updatable vertex buffers, 0 heap churn)
  const vertexCount = SWORD_TRAIL_MAX_SAMPLES * 2;
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const colors = new Float32Array(vertexCount * 4);
  const indices: number[] = [];

  for (let i = 0; i < SWORD_TRAIL_MAX_SAMPLES; i += 1) {
    normals[i * 6 + 1] = 1;
    normals[i * 6 + 4] = 1;
    const u = i / (SWORD_TRAIL_MAX_SAMPLES - 1);
    uvs[i * 4] = u;
    uvs[i * 4 + 1] = 0;
    uvs[i * 4 + 2] = u;
    uvs[i * 4 + 3] = 1;
  }
  for (let i = 0; i < SWORD_TRAIL_MAX_SAMPLES - 1; i += 1) {
    const b0 = i * 2;
    const t0 = b0 + 1;
    const b1 = b0 + 2;
    const t1 = b0 + 3;
    indices.push(b0, t0, t1, b0, t1, b1);
  }

  const trailMesh = new Mesh(`${prefix}-sword-trail`, scene);
  trailMesh.parent = root;
  trailMesh.isPickable = false;
  trailMesh.hasVertexAlpha = true;
  trailMesh.isVisible = false;

  const trailVd = new VertexData();
  trailVd.positions = positions;
  trailVd.normals = normals;
  trailVd.uvs = uvs;
  trailVd.colors = colors;
  trailVd.indices = indices;
  trailVd.applyToMesh(trailMesh, true);

  const trailMat = new StandardMaterial(`${prefix}-sword-trail-mat`, scene);
  trailMat.diffuseColor = Color3.White();
  trailMat.specularColor = Color3.Black();
  trailMat.emissiveColor = Color3.Black();
  trailMat.diffuseTexture = trailTex;
  trailMat.diffuseTexture.hasAlpha = true;
  trailMat.useAlphaFromDiffuseTexture = true;
  trailMat.alphaMode = Constants.ALPHA_ADD;
  trailMat.disableLighting = true;
  trailMat.backFaceCulling = false;
  trailMat.disableDepthWrite = true;
  trailMesh.material = trailMat;
  materials.push(trailMat);
  meshes.push(trailMesh);

  const trailSamples: TrailSample[] = Array.from({ length: SWORD_TRAIL_MAX_SAMPLES }, () => ({
    base: new Vector3(),
    tip: new Vector3(),
    ageSec: 0,
  }));
  let trailSampleCount = 0;
  let wasAttackActive = false;
  let trailFadeRemainingSec = 0;

  const syncTrailGeometry = (): void => {
    if (trailSampleCount < 2) {
      trailMesh.isVisible = false;
      return;
    }

    const fadeMul = wasAttackActive ? 1.0 : clamp01(trailFadeRemainingSec / SWORD_TRAIL_FADE_SEC);
    const motionMul = reducedMotion ? 0.48 : 0.92;
    const globalAlpha = fadeMul * motionMul;

    if (globalAlpha <= 0.005) {
      trailSampleCount = 0;
      trailMesh.isVisible = false;
      return;
    }

    const tipR = emberRgb[0] / 255;
    const tipG = emberRgb[1] / 255;
    const tipB = emberRgb[2] / 255;
    const baseR = veilRgb[0] / 255;
    const baseG = veilRgb[1] / 255;
    const baseB = veilRgb[2] / 255;

    for (let i = 0; i < SWORD_TRAIL_MAX_SAMPLES; i += 1) {
      const sampleIdx = Math.min(i, trailSampleCount - 1);
      const sample = trailSamples[sampleIdx]!;
      const pIdx = i * 6;
      positions[pIdx] = sample.base.x;
      positions[pIdx + 1] = sample.base.y;
      positions[pIdx + 2] = sample.base.z;
      positions[pIdx + 3] = sample.tip.x;
      positions[pIdx + 4] = sample.tip.y;
      positions[pIdx + 5] = sample.tip.z;

      const u = i / Math.max(1, trailSampleCount - 1);
      uvs[i * 4] = i < trailSampleCount ? u : 1;
      uvs[i * 4 + 2] = i < trailSampleCount ? u : 1;

      const sampleFade =
        i < trailSampleCount
          ? clamp01(1 - sample.ageSec / (SWORD_TRAIL_FADE_SEC * 1.15)) * (0.25 + 0.75 * u)
          : 0;
      const cIdx = i * 8;
      colors[cIdx] = baseR;
      colors[cIdx + 1] = baseG;
      colors[cIdx + 2] = baseB;
      colors[cIdx + 3] = globalAlpha * sampleFade * 0.28;

      colors[cIdx + 4] = tipR;
      colors[cIdx + 5] = tipG;
      colors[cIdx + 6] = tipB;
      colors[cIdx + 7] = globalAlpha * sampleFade * 0.95;
    }

    trailMesh.updateVerticesData(VertexBuffer.PositionKind, positions, false, false);
    trailMesh.updateVerticesData(VertexBuffer.UVKind, uvs, false, false);
    trailMesh.updateVerticesData(VertexBuffer.ColorKind, colors, false, false);
    trailMesh.isVisible = true;
  };

  // 2. Pooled Contact & Parry Particle Systems (<= 280 total capacity)
  const scaledCap = (base: number): number =>
    Math.max(12, Math.round(base * tierConfig.particleScale));

  const sparkEmitterPos = new Vector3(0, 0, 0);
  const sparkPool = new ParticleSystem(`${prefix}-impact-sparks`, scaledCap(150), scene);
  sparkPool.particleTexture = emberSparkTex;
  sparkPool.emitter = sparkEmitterPos;
  sparkPool.minEmitBox = new Vector3(-0.06, -0.06, -0.06);
  sparkPool.maxEmitBox = new Vector3(0.06, 0.06, 0.06);
  sparkPool.color1 = new Color4(0.95, 0.72, 0.42, 1.0);
  sparkPool.color2 = new Color4(0.84, 0.82, 0.76, 0.9);
  sparkPool.colorDead = new Color4(0.45, 0.22, 0.1, 0.0);
  sparkPool.minSize = 0.035;
  sparkPool.maxSize = 0.095;
  sparkPool.minLifeTime = 0.14;
  sparkPool.maxLifeTime = 0.34;
  sparkPool.emitRate = 0;
  sparkPool.blendMode = ParticleSystem.BLENDMODE_ADD;
  sparkPool.direction1 = new Vector3(-2.6, 0.8, -2.6);
  sparkPool.direction2 = new Vector3(2.6, 3.2, 2.6);
  sparkPool.minEmitPower = 1.6;
  sparkPool.maxEmitPower = 4.4;
  sparkPool.gravity = new Vector3(0, -8.5, 0);
  sparkPool.applyFog = false;
  sparkPool.start();
  particleSystems.push(sparkPool);

  const parryEmitterPos = new Vector3(0, 0, 0);
  const parryPool = new ParticleSystem(`${prefix}-parry-sparks`, scaledCap(70), scene);
  parryPool.particleTexture = parrySparkTex;
  parryPool.emitter = parryEmitterPos;
  parryPool.minEmitBox = new Vector3(-0.04, -0.04, -0.04);
  parryPool.maxEmitBox = new Vector3(0.04, 0.04, 0.04);
  parryPool.color1 = new Color4(1.0, 0.95, 0.82, 1.0);
  parryPool.color2 = new Color4(0.91, 0.63, 0.37, 0.95);
  parryPool.colorDead = new Color4(0.78, 0.46, 0.21, 0.0);
  parryPool.minSize = 0.05;
  parryPool.maxSize = 0.14;
  parryPool.minLifeTime = 0.12;
  parryPool.maxLifeTime = 0.28;
  parryPool.emitRate = 0;
  parryPool.blendMode = ParticleSystem.BLENDMODE_ADD;
  parryPool.direction1 = new Vector3(-3.8, 0.4, -3.8);
  parryPool.direction2 = new Vector3(3.8, 3.6, 3.8);
  parryPool.minEmitPower = 2.4;
  parryPool.maxEmitPower = 5.6;
  parryPool.gravity = new Vector3(0, -6.0, 0);
  parryPool.applyFog = false;
  parryPool.start();
  particleSystems.push(parryPool);

  const healEmitterPos = new Vector3(0, 0, 0);
  const healPool = new ParticleSystem(`${prefix}-heal-embers`, scaledCap(60), scene);
  healPool.particleTexture = emberSparkTex;
  healPool.emitter = healEmitterPos;
  healPool.minEmitBox = new Vector3(-0.36, 0.05, -0.36);
  healPool.maxEmitBox = new Vector3(0.36, 0.4, 0.36);
  healPool.color1 = new Color4(0.96, 0.72, 0.42, 0.95);
  healPool.color2 = new Color4(0.78, 0.46, 0.21, 0.85);
  healPool.colorDead = new Color4(0.25, 0.15, 0.1, 0.0);
  healPool.minSize = 0.045;
  healPool.maxSize = 0.11;
  healPool.minLifeTime = 0.35;
  healPool.maxLifeTime = 0.72;
  healPool.emitRate = 0;
  healPool.blendMode = ParticleSystem.BLENDMODE_ADD;
  healPool.direction1 = new Vector3(-0.35, 1.4, -0.35);
  healPool.direction2 = new Vector3(0.35, 2.4, 0.35);
  healPool.minEmitPower = 0.8;
  healPool.maxEmitPower = 1.75;
  healPool.gravity = new Vector3(0, 0.6, 0);
  healPool.applyFog = false;
  healPool.start();
  particleSystems.push(healPool);

  // Small localized contact flash ring (<= 0.65m world radius, never full-screen)
  const impactRingMesh = CreateDisc(
    `${prefix}-impact-ring`,
    { radius: 0.48, tessellation: 24 },
    scene,
  );
  impactRingMesh.parent = root;
  impactRingMesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
  impactRingMesh.isPickable = false;
  impactRingMesh.isVisible = false;

  const impactRingMat = new StandardMaterial(`${prefix}-impact-ring-mat`, scene);
  impactRingMat.diffuseColor = Color3.Black();
  impactRingMat.specularColor = Color3.Black();
  impactRingMat.emissiveColor = Color3.FromHexString(ASHEN_PALETTE.ember300);
  impactRingMat.emissiveTexture = impactRingTex;
  impactRingMat.opacityTexture = impactRingTex;
  impactRingMat.alpha = 0;
  impactRingMat.alphaMode = Constants.ALPHA_ADD;
  impactRingMat.disableLighting = true;
  impactRingMat.backFaceCulling = false;
  impactRingMat.disableDepthWrite = true;
  impactRingMesh.material = impactRingMat;
  materials.push(impactRingMat);
  meshes.push(impactRingMesh);

  let impactRingRemainingSec = 0;
  let impactRingDurationSec = 0.14;
  let impactRingMaxScale = 1.1;

  // 3. Unblockable Red Telegraph Glyph (distinct crimson ring + diamond rune)
  const unblockableGlyphMesh = CreatePlane(`${prefix}-unblockable-glyph`, { size: 1.05 }, scene);
  unblockableGlyphMesh.parent = root;
  unblockableGlyphMesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
  unblockableGlyphMesh.isPickable = false;
  unblockableGlyphMesh.isVisible = false;

  const unblockableMat = new StandardMaterial(`${prefix}-unblockable-mat`, scene);
  unblockableMat.diffuseColor = Color3.Black();
  unblockableMat.specularColor = Color3.Black();
  unblockableMat.emissiveColor = Color3.FromHexString(ASHEN_PALETTE.blood600).scale(1.8);
  unblockableMat.emissiveTexture = glyphTex;
  unblockableMat.opacityTexture = glyphTex;
  unblockableMat.alpha = 0.92;
  unblockableMat.alphaMode = Constants.ALPHA_ADD;
  unblockableMat.disableLighting = true;
  unblockableMat.backFaceCulling = false;
  unblockableMat.disableDepthWrite = true;
  unblockableGlyphMesh.material = unblockableMat;
  materials.push(unblockableMat);
  meshes.push(unblockableGlyphMesh);

  let glyphRemainingSec = 0;
  let glyphElapsedSec = 0;

  // 4. Ember Shield Aura (subtle protective veil cylinder + ground ring)
  const shieldRoot = new TransformNode(`${prefix}-shield-root`, scene);
  shieldRoot.parent = root;

  const shieldCylinder = CreateCylinder(
    `${prefix}-shield-veil`,
    {
      diameterTop: 1.32,
      diameterBottom: 1.46,
      height: 1.75,
      tessellation: 20,
      cap: Mesh.NO_CAP,
    },
    scene,
  );
  shieldCylinder.parent = shieldRoot;
  shieldCylinder.position.y = 0.92;
  shieldCylinder.isPickable = false;
  shieldCylinder.isVisible = false;

  const shieldMat = new StandardMaterial(`${prefix}-shield-mat`, scene);
  shieldMat.diffuseColor = Color3.Black();
  shieldMat.specularColor = Color3.Black();
  shieldMat.emissiveColor = Color3.FromHexString(ASHEN_PALETTE.ember500);
  shieldMat.emissiveTexture = shieldTex;
  shieldMat.opacityTexture = shieldTex;
  shieldMat.alpha = 0.34;
  shieldMat.alphaMode = Constants.ALPHA_ADD;
  shieldMat.disableLighting = true;
  shieldMat.backFaceCulling = false;
  shieldMat.disableDepthWrite = true;
  shieldCylinder.material = shieldMat;
  materials.push(shieldMat);
  meshes.push(shieldCylinder);

  let emberShieldActive = false;
  let shieldElapsedSec = 0;

  // 5. Heal Pulse Ground Ring
  const healRingMesh = CreateDisc(`${prefix}-heal-ring`, { radius: 0.95, tessellation: 24 }, scene);
  healRingMesh.parent = root;
  healRingMesh.rotation.x = Math.PI * 0.5;
  healRingMesh.isPickable = false;
  healRingMesh.isVisible = false;

  const healRingMat = new StandardMaterial(`${prefix}-heal-ring-mat`, scene);
  healRingMat.diffuseColor = Color3.Black();
  healRingMat.specularColor = Color3.Black();
  healRingMat.emissiveColor = Color3.FromHexString(ASHEN_PALETTE.ember300);
  healRingMat.emissiveTexture = healRingTex;
  healRingMat.opacityTexture = healRingTex;
  healRingMat.alpha = 0;
  healRingMat.alphaMode = Constants.ALPHA_ADD;
  healRingMat.disableLighting = true;
  healRingMat.backFaceCulling = false;
  healRingMat.disableDepthWrite = true;
  healRingMesh.material = healRingMat;
  materials.push(healRingMat);
  meshes.push(healRingMesh);

  let healPulseRemainingSec = 0;
  const HEAL_PULSE_DURATION_SEC = 0.55;

  let disposed = false;

  const updateAnimationsOnly = (dt: number): void => {
    if (impactRingRemainingSec > 0) {
      impactRingRemainingSec = Math.max(0, impactRingRemainingSec - dt);
      if (impactRingRemainingSec <= 0) {
        impactRingMesh.isVisible = false;
        impactRingMat.alpha = 0;
      } else {
        const progress = 1 - impactRingRemainingSec / impactRingDurationSec;
        const scale = 0.45 + progress * impactRingMaxScale;
        impactRingMesh.scaling.set(scale, scale, scale);
        impactRingMat.alpha = (1 - progress) * (reducedMotion ? 0.45 : 0.78);
      }
    }

    if (glyphRemainingSec > 0) {
      glyphRemainingSec = Math.max(0, glyphRemainingSec - dt);
      glyphElapsedSec += dt;
      if (glyphRemainingSec <= 0) {
        unblockableGlyphMesh.isVisible = false;
      } else {
        const pulse = reducedMotion ? 1.0 : 0.92 + 0.14 * Math.sin(glyphElapsedSec * 18);
        unblockableGlyphMesh.scaling.set(pulse, pulse, pulse);
        unblockableMat.alpha = reducedMotion ? 0.85 : 0.78 + 0.18 * Math.sin(glyphElapsedSec * 18);
      }
    }

    if (emberShieldActive) {
      shieldElapsedSec += dt;
      if (!reducedMotion) {
        shieldCylinder.rotation.y = shieldElapsedSec * 0.9;
        shieldMat.alpha = 0.28 + 0.06 * Math.sin(shieldElapsedSec * 5.0);
      } else {
        shieldMat.alpha = 0.26;
      }
    }

    if (healPulseRemainingSec > 0) {
      healPulseRemainingSec = Math.max(0, healPulseRemainingSec - dt);
      if (healPulseRemainingSec <= 0) {
        healRingMesh.isVisible = false;
        healRingMat.alpha = 0;
      } else {
        const progress = 1 - healPulseRemainingSec / HEAL_PULSE_DURATION_SEC;
        const s = 0.55 + progress * 0.75;
        healRingMesh.scaling.set(s, s, s);
        healRingMat.alpha = (1 - progress) * (reducedMotion ? 0.38 : 0.65);
      }
    }
  };

  return {
    root,
    particleSystems,
    trailMesh,
    updateSwordTrail(
      isAttackActive: boolean,
      basePos: Vec3 | null,
      tipPos: Vec3 | null,
      dtSec: number,
    ): void {
      if (disposed) return;
      const dt = Number.isFinite(dtSec) && dtSec > 0 ? dtSec : 0;

      for (let i = 0; i < trailSampleCount; i += 1) {
        trailSamples[i]!.ageSec += dt;
      }

      if (isAttackActive && basePos && tipPos) {
        if (!wasAttackActive && trailFadeRemainingSec <= 0) {
          trailSampleCount = 0;
        }
        wasAttackActive = true;
        trailFadeRemainingSec = SWORD_TRAIL_FADE_SEC;

        const shouldAppend =
          trailSampleCount === 0 ||
          Vector3.DistanceSquared(
            trailSamples[trailSampleCount - 1]!.tip,
            new Vector3(tipPos.x, tipPos.y, tipPos.z),
          ) >= 0.0002;

        if (shouldAppend) {
          if (trailSampleCount < SWORD_TRAIL_MAX_SAMPLES) {
            const target = trailSamples[trailSampleCount]!;
            target.base.set(basePos.x, basePos.y, basePos.z);
            target.tip.set(tipPos.x, tipPos.y, tipPos.z);
            target.ageSec = 0;
            trailSampleCount += 1;
          } else {
            // Shift ring down in place without allocating
            const recycled = trailSamples[0]!;
            for (let i = 0; i < SWORD_TRAIL_MAX_SAMPLES - 1; i += 1) {
              trailSamples[i] = trailSamples[i + 1]!;
            }
            recycled.base.set(basePos.x, basePos.y, basePos.z);
            recycled.tip.set(tipPos.x, tipPos.y, tipPos.z);
            recycled.ageSec = 0;
            trailSamples[SWORD_TRAIL_MAX_SAMPLES - 1] = recycled;
          }
        }
      } else {
        wasAttackActive = false;
        if (trailFadeRemainingSec > 0) {
          trailFadeRemainingSec = Math.max(0, trailFadeRemainingSec - dt);
        }
        if (trailFadeRemainingSec <= 0) {
          trailSampleCount = 0;
        }
      }

      syncTrailGeometry();
    },
    spawnImpactSparks(point: Vec3, kind: ImpactSparkKind): void {
      if (disposed) return;
      const scale = tierConfig.particleScale * (reducedMotion ? 0.65 : 1.0);

      if (kind === 'parry' || kind === 'perfect-parry') {
        parryEmitterPos.set(point.x, point.y, point.z);
        const count = Math.max(4, Math.round((kind === 'perfect-parry' ? 32 : 20) * scale));
        parryPool.manualEmitCount += count;

        impactRingMesh.position.set(point.x, point.y, point.z);
        impactRingMat.emissiveColor = Color3.FromHexString(
          kind === 'perfect-parry' ? ASHEN_PALETTE.bone100 : ASHEN_PALETTE.ember300,
        );
        impactRingDurationSec = kind === 'perfect-parry' ? 0.18 : 0.13;
        impactRingRemainingSec = impactRingDurationSec;
        impactRingMaxScale = kind === 'perfect-parry' ? 1.15 : 0.78;
        impactRingMesh.isVisible = true;
      } else {
        sparkEmitterPos.set(point.x, point.y, point.z);
        let baseCount = 14;
        if (kind === 'heavy') baseCount = 24;
        else if (kind === 'ashen-strike') baseCount = 34;
        else if (kind === 'guard-break') baseCount = 28;
        else if (kind === 'block') baseCount = 16;

        if (kind === 'block') {
          sparkPool.color1 = new Color4(0.84, 0.82, 0.76, 0.95);
          sparkPool.color2 = new Color4(0.55, 0.64, 0.69, 0.85);
        } else if (kind === 'guard-break') {
          sparkPool.color1 = new Color4(0.91, 0.63, 0.37, 1.0);
          sparkPool.color2 = new Color4(0.49, 0.14, 0.16, 0.92);
        } else {
          sparkPool.color1 = new Color4(0.95, 0.72, 0.42, 1.0);
          sparkPool.color2 = new Color4(0.84, 0.82, 0.76, 0.9);
        }

        sparkPool.manualEmitCount += Math.max(4, Math.round(baseCount * scale));

        if (kind === 'heavy' || kind === 'ashen-strike' || kind === 'guard-break') {
          impactRingMesh.position.set(point.x, point.y, point.z);
          impactRingMat.emissiveColor = Color3.FromHexString(
            kind === 'guard-break' ? ASHEN_PALETTE.blood600 : ASHEN_PALETTE.ember500,
          );
          impactRingDurationSec = 0.14;
          impactRingRemainingSec = impactRingDurationSec;
          impactRingMaxScale = kind === 'ashen-strike' ? 1.05 : 0.8;
          impactRingMesh.isVisible = true;
        }
      }
    },
    showUnblockableGlyph(worldPos: Vec3, durationSec: number): void {
      if (disposed) return;
      const safeDuration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0.45;
      unblockableGlyphMesh.position.set(worldPos.x, worldPos.y, worldPos.z);
      unblockableGlyphMesh.isVisible = true;
      glyphRemainingSec = safeDuration;
      glyphElapsedSec = 0;
    },
    hideUnblockableGlyph(): void {
      if (disposed) return;
      glyphRemainingSec = 0;
      unblockableGlyphMesh.isVisible = false;
    },
    setEmberShieldActive(centerPos: Vec3, active: boolean): void {
      if (disposed) return;
      emberShieldActive = active;
      shieldRoot.position.set(centerPos.x, centerPos.y, centerPos.z);
      shieldCylinder.isVisible = active;
      if (!active) {
        shieldElapsedSec = 0;
      }
    },
    spawnHealPulse(centerPos: Vec3): void {
      if (disposed) return;
      const scale = tierConfig.particleScale * (reducedMotion ? 0.65 : 1.0);
      healEmitterPos.set(centerPos.x, centerPos.y + 0.15, centerPos.z);
      healPool.manualEmitCount += Math.max(6, Math.round(28 * scale));

      healRingMesh.position.set(centerPos.x, centerPos.y + 0.06, centerPos.z);
      healRingMesh.isVisible = true;
      healPulseRemainingSec = HEAL_PULSE_DURATION_SEC;
    },
    setQualityTier(tierId: QualityTierId): void {
      if (disposed) return;
      tierConfig = getQualityTierConfig(tierId);
    },
    setReducedMotion(enabled: boolean): void {
      if (disposed) return;
      reducedMotion = enabled;
    },
    update(dtSec: number): void {
      if (disposed) return;
      const dt = Number.isFinite(dtSec) && dtSec > 0 ? dtSec : 0;
      updateAnimationsOnly(dt);
    },
    getStats(): CombatVfxStats {
      let totalCap = 0;
      let activeCount = 0;
      for (const ps of particleSystems) {
        totalCap += ps.getCapacity();
        activeCount += ps.getActiveCount();
      }
      return {
        tier: tierConfig.id,
        reducedMotion,
        particleScale: tierConfig.particleScale,
        totalParticleCapacity: totalCap,
        activeParticleCount: activeCount,
        maxCombatParticleCap: MAX_COMBAT_VFX_PARTICLES,
        swordTrailVisible: trailMesh.isVisible,
        swordTrailSampleCount: trailSampleCount,
        swordTrailFadeRemainingSec: Number(trailFadeRemainingSec.toFixed(4)),
        unblockableGlyphVisible: unblockableGlyphMesh.isVisible,
        emberShieldActive,
        healPulseActive: healPulseRemainingSec > 0,
      };
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      for (const ps of particleSystems) {
        ps.stop();
        ps.dispose(false);
      }
      for (const mesh of meshes) {
        mesh.dispose(false, false);
      }
      for (const mat of materials) {
        mat.dispose(true, false);
      }
      for (const tex of textures) {
        tex.dispose();
      }
      shieldRoot.dispose(false, false);
      root.dispose(false, false);
    },
  };
}
