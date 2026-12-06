import { Constants } from '@babylonjs/core/Engines/constants';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { ParticleSystem } from '@babylonjs/core/Particles/particleSystem';
import type { Scene } from '@babylonjs/core/scene';
import { ASHEN_PALETTE } from '../../assets/materials/procedural-pbr';
import {
  getQualityTierConfig,
  type QualityTierConfig,
  type QualityTierId,
} from '../quality/quality-tier';

export const MAX_VFX_PARTICLES = 1500;

export interface EmberVfxOptions {
  readonly tier?: QualityTierId;
  readonly brazierPositions?: readonly Vector3[];
  readonly laneCenterZ?: number;
  readonly namePrefix?: string;
}

export interface EmberVfxStats {
  readonly assetId: 'AC-VFX-01';
  readonly tier: QualityTierId;
  readonly particleScale: number;
  readonly totalParticleCapacity: number;
  readonly activeParticleCount: number;
  readonly maxParticleCap: number;
  readonly particleSystemCount: number;
  readonly lightShaftCount: number;
}

export interface EmberVfxController {
  readonly id: 'AC-VFX-01';
  readonly root: TransformNode;
  readonly particleSystems: readonly ParticleSystem[];
  readonly shaftMeshes: readonly Mesh[];
  setQualityTier(tierId: QualityTierId): void;
  update(elapsedSec: number): void;
  getStats(): EmberVfxStats;
  dispose(): void;
}

interface ScaledParticleEntry {
  readonly system: ParticleSystem;
  readonly baseEmitRate: number;
  readonly baseCapacity: number;
}

interface ShaftEntry {
  readonly mesh: Mesh;
  readonly material: StandardMaterial;
  readonly baseAlpha: number;
  readonly phase: number;
}

const DEFAULT_BRAZIER_EMBERS: readonly Vector3[] = [
  new Vector3(-2.2, 1.32, 4.1),
  new Vector3(2.25, 1.38, 11.4),
];

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function createRadialGlowTexture(
  scene: Scene,
  name: string,
  size: number,
  innerRgb: readonly [number, number, number],
  outerRgb: readonly [number, number, number],
  falloffPower: number,
): RawTexture {
  const data = new Uint8Array(size * size * 4);
  const half = (size - 1) * 0.5;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const r = Math.hypot(dx, dy);
      const t = clamp01(1 - r);
      const alpha = Math.pow(t, falloffPower);
      const mixT = clamp01(r * 1.15);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(innerRgb[0] * (1 - mixT) + outerRgb[0] * mixT);
      data[idx + 1] = Math.round(innerRgb[1] * (1 - mixT) + outerRgb[1] * mixT);
      data[idx + 2] = Math.round(innerRgb[2] * (1 - mixT) + outerRgb[2] * mixT);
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

function createVolumetricShaftTexture(scene: Scene, name: string): RawTexture {
  const width = 64;
  const height = 128;
  const data = new Uint8Array(width * height * 4);

  for (let y = 0; y < height; y += 1) {
    const v = y / (height - 1);
    // Smooth top/bottom vertical fade (strongest near upper-mid shaft, fading cleanly at ends)
    const vertical = Math.sin(v * Math.PI) * Math.pow(1 - v * 0.55, 1.35);
    for (let x = 0; x < width; x += 1) {
      const u = (x / (width - 1)) * 2 - 1;
      const lateral = Math.pow(clamp01(1 - Math.abs(u)), 2.2);
      const alpha = clamp01(vertical * lateral);
      const idx = (y * width + x) * 4;
      data[idx] = 210;
      data[idx + 1] = 224;
      data[idx + 2] = 240;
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

function hexToRgb(hex: string): readonly [number, number, number] {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

/**
 * Creates the M0-05 `AC-VFX-01` atmospheric VFX sample:
 * - Rising ember sparks from braziers,
 * - Drifting lane-wide ash motes,
 * - Low ground fog wisps reinforcing near-ground height haze,
 * - Subtle translucent volumetric moonlit shafts & ember glow cones,
 * - Scaled cleanly by `QualityTier.particleScale` and capped strictly <= 1,500 particles.
 */
export function createEmberVfx(scene: Scene, options: EmberVfxOptions = {}): EmberVfxController {
  let tierConfig: QualityTierConfig = getQualityTierConfig(options.tier ?? 'high');
  const prefix = options.namePrefix ?? 'ac-vfx';
  const laneCenterZ = options.laneCenterZ ?? 11;
  const braziers = (options.brazierPositions ?? DEFAULT_BRAZIER_EMBERS).slice(0, 2);

  const root = new TransformNode(`${prefix}-root`, scene);
  const textures: RawTexture[] = [];
  const entries: ScaledParticleEntry[] = [];
  const shafts: ShaftEntry[] = [];

  const emberRgb = hexToRgb(ASHEN_PALETTE.ember300);
  const emberCoreRgb = [255, 224, 178] as const;
  const ashRgb = hexToRgb(ASHEN_PALETTE.bone100);
  const mistRgb = [132, 152, 170] as const;

  const sparkTex = createRadialGlowTexture(
    scene,
    `${prefix}-spark-tex`,
    64,
    emberCoreRgb,
    emberRgb,
    2.2,
  );
  const ashTex = createRadialGlowTexture(
    scene,
    `${prefix}-ash-tex`,
    64,
    ashRgb,
    [92, 98, 102],
    1.8,
  );
  const mistTex = createRadialGlowTexture(
    scene,
    `${prefix}-mist-tex`,
    64,
    mistRgb,
    [52, 66, 78],
    1.55,
  );
  const shaftTex = createVolumetricShaftTexture(scene, `${prefix}-shaft-tex`);
  textures.push(sparkTex, ashTex, mistTex, shaftTex);

  const computeScaledCapacity = (baseCap: number, runningTotal: number): number => {
    const remainingBudget = Math.max(16, MAX_VFX_PARTICLES - runningTotal);
    return Math.min(remainingBudget, Math.max(16, Math.round(baseCap * tierConfig.particleScale)));
  };

  let allocatedCapacity = 0;

  // 1. Rising ember sparks per brazier (base 170 each => 340 max)
  braziers.forEach((pos, idx) => {
    const baseCapacity = 170;
    const baseEmitRate = 36;
    const cap = computeScaledCapacity(baseCapacity, allocatedCapacity);
    allocatedCapacity += cap;

    const ps = new ParticleSystem(`${prefix}-embers-${idx}`, cap, scene);
    ps.particleTexture = sparkTex;
    ps.emitter = pos.clone();
    ps.minEmitBox = new Vector3(-0.2, -0.05, -0.2);
    ps.maxEmitBox = new Vector3(0.2, 0.08, 0.2);
    ps.color1 = new Color4(1.0, 0.72, 0.36, 0.95);
    ps.color2 = new Color4(0.84, 0.45, 0.2, 0.82);
    ps.colorDead = new Color4(0.22, 0.12, 0.08, 0.0);
    ps.minSize = 0.025;
    ps.maxSize = 0.075;
    ps.minLifeTime = 1.1;
    ps.maxLifeTime = 2.4;
    ps.emitRate = Math.max(4, Math.round(baseEmitRate * tierConfig.particleScale));
    ps.blendMode = ParticleSystem.BLENDMODE_ADD;
    ps.direction1 = new Vector3(-0.22, 0.8, -0.22);
    ps.direction2 = new Vector3(0.22, 1.55, 0.22);
    ps.minEmitPower = 0.35;
    ps.maxEmitPower = 0.95;
    ps.gravity = new Vector3(0.08, 0.18, 0.04);
    ps.minAngularSpeed = -1.2;
    ps.maxAngularSpeed = 1.2;
    ps.applyFog = false;
    ps.preWarmCycles = 35;
    ps.preWarmStepOffset = 2;
    ps.start();

    entries.push({ system: ps, baseEmitRate, baseCapacity });
  });

  // 2. Drifting ash motes across the lane (base 420)
  {
    const baseCapacity = 420;
    const baseEmitRate = 72;
    const cap = computeScaledCapacity(baseCapacity, allocatedCapacity);
    allocatedCapacity += cap;

    const ash = new ParticleSystem(`${prefix}-ash-motes`, cap, scene);
    ash.particleTexture = ashTex;
    ash.emitter = new Vector3(0, 1.85, laneCenterZ);
    ash.minEmitBox = new Vector3(-5.5, -1.35, -13);
    ash.maxEmitBox = new Vector3(5.5, 2.2, 17);
    ash.color1 = new Color4(0.84, 0.82, 0.76, 0.32);
    ash.color2 = new Color4(0.45, 0.48, 0.5, 0.22);
    ash.colorDead = new Color4(0.18, 0.2, 0.22, 0.0);
    ash.minSize = 0.022;
    ash.maxSize = 0.062;
    ash.minLifeTime = 4.0;
    ash.maxLifeTime = 7.2;
    ash.emitRate = Math.max(8, Math.round(baseEmitRate * tierConfig.particleScale));
    ash.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    ash.direction1 = new Vector3(0.12, -0.06, -0.18);
    ash.direction2 = new Vector3(0.38, 0.14, 0.12);
    ash.minEmitPower = 0.12;
    ash.maxEmitPower = 0.34;
    ash.gravity = new Vector3(0.02, -0.015, 0);
    ash.applyFog = true;
    ash.preWarmCycles = 45;
    ash.preWarmStepOffset = 3;
    ash.start();

    entries.push({ system: ash, baseEmitRate, baseCapacity });
  }

  // 3. Low ground fog wisps hugging the lane floor (base 180)
  {
    const baseCapacity = 180;
    const baseEmitRate = 18;
    const cap = computeScaledCapacity(baseCapacity, allocatedCapacity);
    allocatedCapacity += cap;

    const fogWisps = new ParticleSystem(`${prefix}-ground-fog-wisps`, cap, scene);
    fogWisps.particleTexture = mistTex;
    fogWisps.emitter = new Vector3(0, 0.48, laneCenterZ + 5);
    fogWisps.minEmitBox = new Vector3(-4.2, -0.18, -10);
    fogWisps.maxEmitBox = new Vector3(4.2, 0.35, 19);
    fogWisps.color1 = new Color4(0.24, 0.3, 0.36, 0.09);
    fogWisps.color2 = new Color4(0.18, 0.24, 0.29, 0.06);
    fogWisps.colorDead = new Color4(0.15, 0.19, 0.23, 0.0);
    fogWisps.minSize = 1.65;
    fogWisps.maxSize = 3.2;
    fogWisps.minLifeTime = 5.5;
    fogWisps.maxLifeTime = 9.0;
    fogWisps.emitRate = Math.max(3, Math.round(baseEmitRate * tierConfig.particleScale));
    fogWisps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    fogWisps.direction1 = new Vector3(0.06, 0.01, -0.08);
    fogWisps.direction2 = new Vector3(0.18, 0.04, 0.08);
    fogWisps.minEmitPower = 0.06;
    fogWisps.maxEmitPower = 0.16;
    fogWisps.gravity = Vector3.Zero();
    fogWisps.minAngularSpeed = -0.08;
    fogWisps.maxAngularSpeed = 0.08;
    fogWisps.applyFog = true;
    fogWisps.preWarmCycles = 40;
    fogWisps.preWarmStepOffset = 4;
    fogWisps.start();

    entries.push({ system: fogWisps, baseEmitRate, baseCapacity });
  }

  // 4. Subtle volumetric moonlit light-cone cards/shafts & warm ember plume cones
  const createLightShaftCard = (
    name: string,
    position: Vector3,
    width: number,
    height: number,
    rotX: number,
    rotY: number,
    rotZ: number,
    emissiveHex: string,
    baseAlpha: number,
    phase: number,
  ): void => {
    const plane = CreatePlane(name, { width, height }, scene);
    plane.position = position;
    plane.rotation = new Vector3(rotX, rotY, rotZ);
    plane.parent = root;
    plane.isPickable = false;

    const mat = new StandardMaterial(`${name}-mat`, scene);
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.emissiveColor = Color3.FromHexString(emissiveHex);
    mat.emissiveTexture = shaftTex;
    mat.opacityTexture = shaftTex;
    mat.alpha = baseAlpha;
    mat.alphaMode = Constants.ALPHA_ADD;
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    plane.material = mat;

    shafts.push({ mesh: plane, material: mat, baseAlpha, phase });
  };

  // Cool moonlit god-ray cards angled along the directional moonlight key
  createLightShaftCard(
    `${prefix}-moon-shaft-1`,
    new Vector3(-1.1, 4.4, 5.4),
    2.6,
    8.2,
    0.22,
    0.34,
    -0.46,
    '#7F9BB8',
    0.065,
    0.0,
  );
  createLightShaftCard(
    `${prefix}-moon-shaft-2`,
    new Vector3(0.4, 4.9, 13.8),
    3.1,
    8.8,
    0.22,
    0.3,
    -0.46,
    '#7F9BB8',
    0.075,
    1.7,
  );
  createLightShaftCard(
    `${prefix}-moon-shaft-3`,
    new Vector3(-0.6, 5.2, 20.4),
    3.4,
    9.2,
    0.2,
    0.28,
    -0.44,
    '#7F9BB8',
    0.055,
    3.1,
  );

  // Subtle warm volumetric ember glow cones above braziers
  braziers.forEach((pos, idx) => {
    const cone = CreateCylinder(
      `${prefix}-ember-cone-${idx}`,
      {
        diameterTop: 1.35,
        diameterBottom: 0.42,
        height: 2.25,
        tessellation: 12,
        cap: Mesh.NO_CAP,
      },
      scene,
    );
    cone.position = new Vector3(pos.x, pos.y + 1.05, pos.z);
    cone.parent = root;
    cone.isPickable = false;

    const mat = new StandardMaterial(`${prefix}-ember-cone-mat-${idx}`, scene);
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.emissiveColor = Color3.FromHexString(ASHEN_PALETTE.ember500);
    mat.emissiveTexture = shaftTex;
    mat.opacityTexture = shaftTex;
    mat.alpha = 0.08;
    mat.alphaMode = Constants.ALPHA_ADD;
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    cone.material = mat;

    shafts.push({ mesh: cone, material: mat, baseAlpha: 0.08, phase: idx * 2.4 });
  });

  const applyQualityTierToVfx = (): void => {
    const scale = tierConfig.particleScale;
    for (const entry of entries) {
      entry.system.emitRate = Math.max(2, Math.round(entry.baseEmitRate * scale));
    }
    const shaftScale = tierConfig.id === 'high' ? 1.0 : 0.72;
    for (const shaft of shafts) {
      shaft.material.alpha = shaft.baseAlpha * shaftScale;
    }
  };
  applyQualityTierToVfx();

  let disposed = false;

  return {
    id: 'AC-VFX-01',
    root,
    particleSystems: entries.map((e) => e.system),
    shaftMeshes: shafts.map((s) => s.mesh),
    setQualityTier(tierId: QualityTierId): void {
      if (disposed) return;
      tierConfig = getQualityTierConfig(tierId);
      applyQualityTierToVfx();
    },
    update(elapsedSec: number): void {
      if (disposed) return;
      const t = Number.isFinite(elapsedSec) ? elapsedSec : 0;
      const shaftScale = tierConfig.id === 'high' ? 1.0 : 0.72;
      for (const shaft of shafts) {
        const pulse = 1 + Math.sin(t * 1.65 + shaft.phase) * 0.14;
        shaft.material.alpha = shaft.baseAlpha * shaftScale * pulse;
      }
    },
    getStats(): EmberVfxStats {
      let totalCap = 0;
      let activeCount = 0;
      for (const entry of entries) {
        totalCap += entry.system.getCapacity();
        activeCount += entry.system.getActiveCount();
      }
      return {
        assetId: 'AC-VFX-01',
        tier: tierConfig.id,
        particleScale: tierConfig.particleScale,
        totalParticleCapacity: totalCap,
        activeParticleCount: activeCount,
        maxParticleCap: MAX_VFX_PARTICLES,
        particleSystemCount: entries.length,
        lightShaftCount: shafts.length,
      };
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      for (const entry of entries) {
        entry.system.stop();
        entry.system.dispose(false);
      }
      for (const shaft of shafts) {
        shaft.mesh.dispose(false, false);
        shaft.material.dispose(true, false);
      }
      for (const tex of textures) {
        tex.dispose();
      }
      root.dispose(false, false);
    },
  };
}
