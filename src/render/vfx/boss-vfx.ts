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
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { ParticleSystem } from '@babylonjs/core/Particles/particleSystem';
import type { Scene } from '@babylonjs/core/scene';
import {
  CollisionMask,
  type PhysicsMovementPort,
  type StaticColliderDef,
  type Vec3,
} from '../../core/physics/physics-port';

export const BOSS_ARENA_SEAL_ID_PREFIX = 'boss-arena-seal-';
export const DEFAULT_BOSS_ARENA_CENTER: Vec3 = { x: 16, y: -6, z: 58 };
export const DEFAULT_BOSS_ARENA_RADIUS_M = 11.0;
export const DEFAULT_CURSE_SAFE_OUTSIDE_M = 4.0;
export const BOSS_VFX_MAX_POOL_PARTICLES = 400;
export const BOSS_MAX_SCENE_PARTICLES = 1800;

export interface BossArenaSealColliderOptions {
  readonly center?: Vec3;
  readonly radiusM?: number;
  readonly segmentCount?: number;
  readonly wallHeightM?: number;
  readonly wallThicknessM?: number;
  readonly idPrefix?: string;
}

export interface BossVfxOptions {
  readonly arenaCenter?: Vec3;
  readonly arenaRadiusM?: number;
  readonly sealSegmentCount?: number;
  readonly sealIdPrefix?: string;
  readonly physics?: PhysicsMovementPort;
  readonly particleScale?: number;
  readonly reducedMotion?: boolean;
  readonly namePrefix?: string;
}

export interface BossVfxStats {
  readonly sealActive: boolean;
  readonly sealVisualVisible: boolean;
  readonly sealAlpha: number;
  readonly sealColliderIds: readonly string[];
  readonly curseRingVisible: boolean;
  readonly curseSafeOutsideRadiusM: number;
  readonly curseActiveBurst: boolean;
  readonly phaseBurstActive: boolean;
  readonly overheadFlashActive: boolean;
  readonly reducedMotion: boolean;
  readonly particleScale: number;
  readonly totalParticleCapacity: number;
  readonly activeParticleCount: number;
  readonly bossMaxSceneParticles: number;
}

export interface BossVfxController {
  readonly root: TransformNode;
  readonly sealCurtainMesh: Mesh;
  readonly curseOuterRingMesh: Mesh;
  readonly curseInnerFillMesh: Mesh;
  readonly particleSystems: readonly ParticleSystem[];
  readonly sealColliderIds: readonly string[];
  setSealActive(active: boolean): void;
  showCurseRingTelegraph(
    center: Vec3,
    safeOutsideRadiusM: number | undefined,
    progress01: number,
    activeBurst: boolean,
  ): void;
  hideCurseRingTelegraph(): void;
  triggerPhaseTransitionBurst(pos: Vec3, phase: 2 | 3): void;
  triggerUnblockableOverheadFlash(pos: Vec3): void;
  setReducedMotion(enabled: boolean): void;
  setParticleScale(scale: number): void;
  update(dtSec: number): void;
  getStats(): BossVfxStats;
  dispose(): void;
}

const PALETTE_HEX = {
  bone100: '#D7D1C3',
  ember500: '#C87535',
  ember300: '#E8A15F',
  blood600: '#7D242A',
  veil500: '#46636A',
} as const;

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

/**
 * Generates a deterministic ring of `StaticColliderDef[]` (`kind: 'box'`, `isGate: true`)
 * enclosing the 11m Hollow Guard boss arena (`[16, -6, 58]`).
 * Toggling `physics.setGateColliderState(id, true/false)` seals or opens the arena cleanly.
 */
export function buildBossArenaSealColliders(
  options: BossArenaSealColliderOptions = {},
): readonly StaticColliderDef[] {
  const center = options.center ?? DEFAULT_BOSS_ARENA_CENTER;
  const radiusM = Math.max(2.0, options.radiusM ?? DEFAULT_BOSS_ARENA_RADIUS_M);
  const segmentCount = Math.max(8, Math.floor(options.segmentCount ?? 16));
  const wallHeightM = Math.max(2.0, options.wallHeightM ?? 6.0);
  const wallThicknessM = Math.max(0.3, options.wallThicknessM ?? 0.8);
  const idPrefix = options.idPrefix ?? BOSS_ARENA_SEAL_ID_PREFIX;

  const halfThickness = wallThicknessM * 0.5;
  const effectiveRadius = radiusM + halfThickness;
  const halfAngle = Math.PI / segmentCount;
  const segmentHalfLength = radiusM * Math.tan(halfAngle) + 0.18;
  const halfHeight = wallHeightM * 0.5;

  const colliders: StaticColliderDef[] = [];
  for (let i = 0; i < segmentCount; i += 1) {
    const theta = (i / segmentCount) * Math.PI * 2;
    colliders.push({
      id: `${idPrefix}${i}`,
      kind: 'box',
      center: {
        x: center.x + Math.cos(theta) * effectiveRadius,
        y: center.y + halfHeight,
        z: center.z + Math.sin(theta) * effectiveRadius,
      },
      halfExtents: {
        x: halfThickness,
        y: halfHeight,
        z: segmentHalfLength,
      },
      rotationYRad: -theta,
      isGate: true,
      mask: CollisionMask.ENVIRONMENT,
    });
  }

  return colliders;
}

function createSealCurtainTexture(scene: Scene, name: string): RawTexture {
  const width = 64;
  const height = 64;
  const data = new Uint8Array(width * height * 4);
  const veil = hexToRgb(PALETTE_HEX.veil500);
  const bone = hexToRgb(PALETTE_HEX.bone100);

  for (let y = 0; y < height; y += 1) {
    const v = y / (height - 1);
    const verticalFade = Math.sin(v * Math.PI) * Math.pow(1 - v * 0.45, 1.2);
    const groundRim = Math.exp(-Math.pow((v - 0.08) / 0.05, 2));
    for (let x = 0; x < width; x += 1) {
      const u = x / width;
      const pillarWave = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 8);
      const alpha = clamp01(verticalFade * (0.28 + 0.34 * pillarWave) + groundRim * 0.55);
      const mix = clamp01(groundRim * 0.65 + pillarWave * 0.25);
      const idx = (y * width + x) * 4;
      data[idx] = Math.round((veil[0] * (1 - mix) + bone[0] * mix) * alpha);
      data[idx + 1] = Math.round((veil[1] * (1 - mix) + bone[1] * mix) * alpha);
      data[idx + 2] = Math.round((veil[2] * (1 - mix) + bone[2] * mix) * alpha);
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

function createCurseBorderTexture(scene: Scene, name: string): RawTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  const half = (size - 1) * 0.5;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const r = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);

      // Sharp outer safe-radius ring at r=0.92..0.98 + dashed inner warning tick ring
      const outerRing = Math.exp(-Math.pow((r - 0.94) / 0.036, 2));
      const innerRing =
        Math.exp(-Math.pow((r - 0.84) / 0.022, 2)) * (0.45 + 0.55 * Math.sin(angle * 12));
      const innerGlow = clamp01(1 - Math.abs(r - 0.89) / 0.14) * 0.28;
      const alpha = r <= 1.0 ? clamp01(Math.max(outerRing, innerRing, innerGlow)) : 0;

      const idx = (y * size + x) * 4;
      data[idx] = Math.round(255 * alpha);
      data[idx + 1] = Math.round(255 * alpha);
      data[idx + 2] = Math.round(255 * alpha);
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
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

function createCurseInnerFillTexture(scene: Scene, name: string): RawTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  const half = (size - 1) * 0.5;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const r = Math.hypot(dx, dy);
      const rim = Math.exp(-Math.pow((r - 0.93) / 0.045, 2));
      const body = r <= 0.96 ? 0.22 + 0.35 * Math.pow(clamp01(r), 1.6) : 0;
      const alpha = r <= 1.0 ? clamp01(Math.max(rim, body)) : 0;

      const idx = (y * size + x) * 4;
      data[idx] = Math.round(255 * alpha);
      data[idx + 1] = Math.round(255 * alpha);
      data[idx + 2] = Math.round(255 * alpha);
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
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

function createSparkParticleTexture(scene: Scene, name: string): RawTexture {
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  const half = (size - 1) * 0.5;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const d = Math.hypot((x - half) / half, (y - half) / half);
      const falloff = Math.pow(clamp01(1 - d), 2.0);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(255 * falloff);
      data[idx + 1] = Math.round(255 * falloff);
      data[idx + 2] = Math.round(255 * falloff);
      data[idx + 3] = Math.round(255 * falloff);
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

function createOverheadFlareTexture(scene: Scene, name: string): RawTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    const ny = (y / (size - 1)) * 2 - 1;
    for (let x = 0; x < size; x += 1) {
      const nx = (x / (size - 1)) * 2 - 1;
      const diamond = Math.abs(nx) + Math.abs(ny);
      const r = Math.hypot(nx, ny);
      const star = Math.exp(-Math.pow(diamond / 0.45, 2));
      const ring = Math.exp(-Math.pow((r - 0.72) / 0.08, 2));
      const alpha = clamp01(Math.max(star, ring * 0.9));
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(255 * alpha);
      data[idx + 1] = Math.round(255 * alpha);
      data[idx + 2] = Math.round(255 * alpha);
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

/**
 * Creates the M6-01 Hollow Guard boss arena seal & phase/curse VFX controller:
 * - Translucent arena veil-curtain matching `buildBossArenaSealColliders` (`radiusM = 11.0`),
 * - `showCurseRingTelegraph(center, safeOutsideRadiusM = 4.0, progress01, activeBurst)`,
 * - `triggerPhaseTransitionBurst(pos, phase)` & `triggerUnblockableOverheadFlash(pos)`
 *   with pooled particle bursts respecting `bossMaxParticles <= 1800` & `reducedMotion`.
 */
export function createBossVfx(scene: Scene, options: BossVfxOptions = {}): BossVfxController {
  const prefix = options.namePrefix ?? 'ac-boss-vfx';
  const arenaCenter = options.arenaCenter ?? DEFAULT_BOSS_ARENA_CENTER;
  const arenaRadiusM = Math.max(2.0, options.arenaRadiusM ?? DEFAULT_BOSS_ARENA_RADIUS_M);
  const sealSegs = Math.max(8, Math.floor(options.sealSegmentCount ?? 16));
  const sealIdPrefix = options.sealIdPrefix ?? BOSS_ARENA_SEAL_ID_PREFIX;
  const physics = options.physics ?? null;
  let particleScale = Math.max(0.25, Math.min(1.0, options.particleScale ?? 1.0));
  let reducedMotion = options.reducedMotion ?? false;

  const sealColliderIds = Array.from({ length: sealSegs }, (_, i) => `${sealIdPrefix}${i}`);

  const root = new TransformNode(`${prefix}-root`, scene);
  const textures: RawTexture[] = [];
  const materials: StandardMaterial[] = [];
  const meshes: Mesh[] = [];
  const particleSystems: ParticleSystem[] = [];

  const sealTex = createSealCurtainTexture(scene, `${prefix}-seal-tex`);
  const curseBorderTex = createCurseBorderTexture(scene, `${prefix}-curse-border-tex`);
  const curseFillTex = createCurseInnerFillTexture(scene, `${prefix}-curse-fill-tex`);
  const sparkTex = createSparkParticleTexture(scene, `${prefix}-spark-tex`);
  const flareTex = createOverheadFlareTexture(scene, `${prefix}-overhead-tex`);
  textures.push(sealTex, curseBorderTex, curseFillTex, sparkTex, flareTex);

  // 1. Arena Seal Curtain Mesh
  const sealCurtainMesh = CreateCylinder(
    `${prefix}-seal-curtain`,
    {
      diameterTop: arenaRadiusM * 2,
      diameterBottom: arenaRadiusM * 2,
      height: 4.2,
      tessellation: 32,
      cap: Mesh.NO_CAP,
    },
    scene,
  );
  sealCurtainMesh.parent = root;
  sealCurtainMesh.position.set(arenaCenter.x, arenaCenter.y + 2.0, arenaCenter.z);
  sealCurtainMesh.isPickable = false;
  sealCurtainMesh.isVisible = false;

  const sealMat = new StandardMaterial(`${prefix}-seal-mat`, scene);
  sealMat.diffuseColor = Color3.Black();
  sealMat.specularColor = Color3.Black();
  sealMat.emissiveColor = Color3.FromHexString(PALETTE_HEX.veil500);
  sealMat.emissiveTexture = sealTex;
  sealMat.opacityTexture = sealTex;
  sealMat.alpha = 0;
  sealMat.alphaMode = Constants.ALPHA_ADD;
  sealMat.disableLighting = true;
  sealMat.backFaceCulling = false;
  sealMat.disableDepthWrite = true;
  sealCurtainMesh.material = sealMat;
  materials.push(sealMat);
  meshes.push(sealCurtainMesh);

  let sealActive = false;
  let sealAlpha = 0;

  // 2. Curse Ring Telegraph (exact outer 4.0m safe border + inner charging fill)
  const curseOuterRingMesh = CreateDisc(
    `${prefix}-curse-outer-ring`,
    { radius: 1.0, tessellation: 48 },
    scene,
  );
  curseOuterRingMesh.parent = root;
  curseOuterRingMesh.rotation.x = Math.PI * 0.5;
  curseOuterRingMesh.isPickable = false;
  curseOuterRingMesh.isVisible = false;

  const curseOuterMat = new StandardMaterial(`${prefix}-curse-outer-mat`, scene);
  curseOuterMat.diffuseColor = Color3.Black();
  curseOuterMat.specularColor = Color3.Black();
  curseOuterMat.emissiveColor = Color3.FromHexString(PALETTE_HEX.veil500).scale(1.65);
  curseOuterMat.emissiveTexture = curseBorderTex;
  curseOuterMat.opacityTexture = curseBorderTex;
  curseOuterMat.alpha = 0.9;
  curseOuterMat.alphaMode = Constants.ALPHA_ADD;
  curseOuterMat.disableLighting = true;
  curseOuterMat.backFaceCulling = false;
  curseOuterMat.disableDepthWrite = true;
  curseOuterRingMesh.material = curseOuterMat;
  materials.push(curseOuterMat);
  meshes.push(curseOuterRingMesh);

  const curseInnerFillMesh = CreateDisc(
    `${prefix}-curse-inner-fill`,
    { radius: 1.0, tessellation: 48 },
    scene,
  );
  curseInnerFillMesh.parent = root;
  curseInnerFillMesh.rotation.x = Math.PI * 0.5;
  curseInnerFillMesh.isPickable = false;
  curseInnerFillMesh.isVisible = false;

  const curseInnerMat = new StandardMaterial(`${prefix}-curse-inner-mat`, scene);
  curseInnerMat.diffuseColor = Color3.Black();
  curseInnerMat.specularColor = Color3.Black();
  curseInnerMat.emissiveColor = Color3.FromHexString(PALETTE_HEX.veil500);
  curseInnerMat.emissiveTexture = curseFillTex;
  curseInnerMat.opacityTexture = curseFillTex;
  curseInnerMat.alpha = 0.45;
  curseInnerMat.alphaMode = Constants.ALPHA_ADD;
  curseInnerMat.disableLighting = true;
  curseInnerMat.backFaceCulling = false;
  curseInnerMat.disableDepthWrite = true;
  curseInnerFillMesh.material = curseInnerMat;
  materials.push(curseInnerMat);
  meshes.push(curseInnerFillMesh);

  let curseRingVisible = false;
  let curseSafeRadiusM = DEFAULT_CURSE_SAFE_OUTSIDE_M;
  let wasCurseBurst = false;

  // 3. Phase Transition Shockwave Ring & Pooled Particle Systems (<= 400 total pool)
  const phaseRingMesh = CreateDisc(
    `${prefix}-phase-ring`,
    { radius: 1.0, tessellation: 40 },
    scene,
  );
  phaseRingMesh.parent = root;
  phaseRingMesh.rotation.x = Math.PI * 0.5;
  phaseRingMesh.isPickable = false;
  phaseRingMesh.isVisible = false;

  const phaseRingMat = new StandardMaterial(`${prefix}-phase-ring-mat`, scene);
  phaseRingMat.diffuseColor = Color3.Black();
  phaseRingMat.specularColor = Color3.Black();
  phaseRingMat.emissiveColor = Color3.FromHexString(PALETTE_HEX.ember300);
  phaseRingMat.emissiveTexture = curseBorderTex;
  phaseRingMat.opacityTexture = curseBorderTex;
  phaseRingMat.alpha = 0;
  phaseRingMat.alphaMode = Constants.ALPHA_ADD;
  phaseRingMat.disableLighting = true;
  phaseRingMat.backFaceCulling = false;
  phaseRingMat.disableDepthWrite = true;
  phaseRingMesh.material = phaseRingMat;
  materials.push(phaseRingMat);
  meshes.push(phaseRingMesh);

  let phaseBurstRemainingSec = 0;
  const PHASE_BURST_DURATION_SEC = 0.45;

  const shockEmitter = new Vector3(arenaCenter.x, arenaCenter.y + 0.3, arenaCenter.z);
  const shockPool = new ParticleSystem(
    `${prefix}-phase-shockwave`,
    Math.max(16, Math.round(180 * particleScale)),
    scene,
  );
  shockPool.particleTexture = sparkTex;
  shockPool.emitter = shockEmitter;
  shockPool.minEmitBox = new Vector3(-0.35, 0, -0.35);
  shockPool.maxEmitBox = new Vector3(0.35, 0.35, 0.35);
  shockPool.color1 = new Color4(0.91, 0.63, 0.37, 1.0);
  shockPool.color2 = new Color4(0.27, 0.39, 0.42, 0.9);
  shockPool.colorDead = new Color4(0.1, 0.14, 0.16, 0.0);
  shockPool.minSize = 0.08;
  shockPool.maxSize = 0.24;
  shockPool.minLifeTime = 0.25;
  shockPool.maxLifeTime = 0.55;
  shockPool.emitRate = 0;
  shockPool.blendMode = ParticleSystem.BLENDMODE_ADD;
  shockPool.direction1 = new Vector3(-4.5, 0.3, -4.5);
  shockPool.direction2 = new Vector3(4.5, 1.4, 4.5);
  shockPool.minEmitPower = 2.6;
  shockPool.maxEmitPower = 6.2;
  shockPool.gravity = new Vector3(0, -1.8, 0);
  shockPool.applyFog = false;
  shockPool.start();
  particleSystems.push(shockPool);

  const shardEmitter = new Vector3(arenaCenter.x, arenaCenter.y + 1.4, arenaCenter.z);
  const shardPool = new ParticleSystem(
    `${prefix}-armor-shards`,
    Math.max(16, Math.round(140 * particleScale)),
    scene,
  );
  shardPool.particleTexture = sparkTex;
  shardPool.emitter = shardEmitter;
  shardPool.minEmitBox = new Vector3(-0.45, -0.4, -0.45);
  shardPool.maxEmitBox = new Vector3(0.45, 0.6, 0.45);
  shardPool.color1 = new Color4(0.84, 0.82, 0.76, 1.0);
  shardPool.color2 = new Color4(0.78, 0.46, 0.21, 0.95);
  shardPool.colorDead = new Color4(0.08, 0.1, 0.12, 0.0);
  shardPool.minSize = 0.06;
  shardPool.maxSize = 0.18;
  shardPool.minLifeTime = 0.35;
  shardPool.maxLifeTime = 0.75;
  shardPool.emitRate = 0;
  shardPool.blendMode = ParticleSystem.BLENDMODE_ADD;
  shardPool.direction1 = new Vector3(-3.2, 1.6, -3.2);
  shardPool.direction2 = new Vector3(3.2, 4.8, 3.2);
  shardPool.minEmitPower = 2.2;
  shardPool.maxEmitPower = 5.4;
  shardPool.gravity = new Vector3(0, -10.5, 0);
  shardPool.applyFog = false;
  shardPool.start();
  particleSystems.push(shardPool);

  // 4. Unblockable Overhead Flash Mesh + Small Spark Pool (80 cap)
  const overheadFlareMesh = CreatePlane(`${prefix}-overhead-flare`, { size: 1.45 }, scene);
  overheadFlareMesh.parent = root;
  overheadFlareMesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
  overheadFlareMesh.isPickable = false;
  overheadFlareMesh.isVisible = false;

  const overheadMat = new StandardMaterial(`${prefix}-overhead-mat`, scene);
  overheadMat.diffuseColor = Color3.Black();
  overheadMat.specularColor = Color3.Black();
  overheadMat.emissiveColor = Color3.FromHexString(PALETTE_HEX.blood600).scale(1.9);
  overheadMat.emissiveTexture = flareTex;
  overheadMat.opacityTexture = flareTex;
  overheadMat.alpha = 0;
  overheadMat.alphaMode = Constants.ALPHA_ADD;
  overheadMat.disableLighting = true;
  overheadMat.backFaceCulling = false;
  overheadMat.disableDepthWrite = true;
  overheadFlareMesh.material = overheadMat;
  materials.push(overheadMat);
  meshes.push(overheadFlareMesh);

  const overheadEmitter = new Vector3(arenaCenter.x, arenaCenter.y + 2.8, arenaCenter.z);
  const overheadPool = new ParticleSystem(
    `${prefix}-overhead-sparks`,
    Math.max(12, Math.round(80 * particleScale)),
    scene,
  );
  overheadPool.particleTexture = sparkTex;
  overheadPool.emitter = overheadEmitter;
  overheadPool.minEmitBox = new Vector3(-0.1, -0.1, -0.1);
  overheadPool.maxEmitBox = new Vector3(0.1, 0.1, 0.1);
  overheadPool.color1 = new Color4(0.91, 0.63, 0.37, 1.0);
  overheadPool.color2 = new Color4(0.49, 0.14, 0.16, 0.95);
  overheadPool.colorDead = new Color4(0.2, 0.06, 0.08, 0.0);
  overheadPool.minSize = 0.05;
  overheadPool.maxSize = 0.12;
  overheadPool.minLifeTime = 0.18;
  overheadPool.maxLifeTime = 0.36;
  overheadPool.emitRate = 0;
  overheadPool.blendMode = ParticleSystem.BLENDMODE_ADD;
  overheadPool.direction1 = new Vector3(-1.8, -0.6, -1.8);
  overheadPool.direction2 = new Vector3(1.8, 2.2, 1.8);
  overheadPool.minEmitPower = 1.4;
  overheadPool.maxEmitPower = 3.6;
  overheadPool.gravity = new Vector3(0, -4.0, 0);
  overheadPool.applyFog = false;
  overheadPool.start();
  particleSystems.push(overheadPool);

  let overheadRemainingSec = 0;
  const OVERHEAD_FLASH_DURATION_SEC = 0.42;

  let disposed = false;

  const syncSealGatePhysics = (active: boolean): void => {
    if (!physics) return;
    for (const id of sealColliderIds) {
      try {
        physics.setGateColliderState(id, active);
      } catch {
        // Ignore if boss chunk colliders are not yet registered or already unloaded
      }
    }
  };

  return {
    root,
    sealCurtainMesh,
    curseOuterRingMesh,
    curseInnerFillMesh,
    particleSystems,
    sealColliderIds,

    setSealActive(active: boolean): void {
      if (disposed) return;
      sealActive = active;
      syncSealGatePhysics(active);
      if (active) {
        sealCurtainMesh.isVisible = true;
        if (sealAlpha < 0.08) {
          sealAlpha = 0.32;
          sealMat.alpha = sealAlpha;
        }
      }
    },

    showCurseRingTelegraph(
      center: Vec3,
      safeOutsideRadiusM: number | undefined,
      progress01: number,
      activeBurst: boolean,
    ): void {
      if (disposed) return;
      const safeR =
        safeOutsideRadiusM !== undefined &&
        Number.isFinite(safeOutsideRadiusM) &&
        safeOutsideRadiusM > 0
          ? safeOutsideRadiusM
          : DEFAULT_CURSE_SAFE_OUTSIDE_M;
      const prog = clamp01(progress01);

      curseSafeRadiusM = safeR;
      curseRingVisible = true;

      curseOuterRingMesh.position.set(center.x, center.y + 0.05, center.z);
      curseOuterRingMesh.scaling.set(safeR, safeR, 1);
      curseOuterRingMesh.isVisible = true;

      const innerR = Math.max(0.15, safeR * prog);
      curseInnerFillMesh.position.set(center.x, center.y + 0.04, center.z);
      curseInnerFillMesh.scaling.set(innerR, innerR, 1);
      curseInnerFillMesh.isVisible = true;

      if (activeBurst) {
        curseOuterMat.emissiveColor = Color3.FromHexString(PALETTE_HEX.ember300).scale(2.1);
        curseInnerMat.emissiveColor = Color3.FromHexString(PALETTE_HEX.ember500).scale(1.9);
        curseOuterMat.alpha = 0.96;
        curseInnerMat.alpha = 0.72;
        if (!wasCurseBurst) {
          shockEmitter.set(center.x, center.y + 0.25, center.z);
          shockPool.color1 = new Color4(0.91, 0.63, 0.37, 1.0);
          shockPool.color2 = new Color4(0.27, 0.39, 0.42, 0.95);
          const count = Math.max(8, Math.round((reducedMotion ? 16 : 64) * particleScale));
          shockPool.manualEmitCount += count;
        }
      } else {
        curseOuterMat.emissiveColor = Color3.FromHexString(PALETTE_HEX.veil500).scale(1.65);
        curseInnerMat.emissiveColor = Color3.FromHexString(PALETTE_HEX.veil500).scale(1.1);
        curseOuterMat.alpha = 0.88;
        curseInnerMat.alpha = 0.36 + prog * 0.22;
      }
      wasCurseBurst = activeBurst;
    },

    hideCurseRingTelegraph(): void {
      if (disposed) return;
      curseRingVisible = false;
      wasCurseBurst = false;
      curseOuterRingMesh.isVisible = false;
      curseInnerFillMesh.isVisible = false;
    },

    triggerPhaseTransitionBurst(pos: Vec3, phase: 2 | 3): void {
      if (disposed) return;
      const motionMul = reducedMotion ? 0.25 : 1.0;

      shockEmitter.set(pos.x, pos.y + 0.3, pos.z);
      shardEmitter.set(pos.x, pos.y + 1.4, pos.z);

      if (phase === 3) {
        shockPool.color1 = new Color4(0.27, 0.39, 0.42, 1.0);
        shockPool.color2 = new Color4(0.91, 0.63, 0.37, 0.95);
        phaseRingMat.emissiveColor = Color3.FromHexString(PALETTE_HEX.veil500).scale(1.8);
      } else {
        shockPool.color1 = new Color4(0.91, 0.63, 0.37, 1.0);
        shockPool.color2 = new Color4(0.84, 0.82, 0.76, 0.9);
        phaseRingMat.emissiveColor = Color3.FromHexString(PALETTE_HEX.ember300).scale(1.8);
      }

      shockPool.manualEmitCount += Math.max(8, Math.round(90 * particleScale * motionMul));
      shardPool.manualEmitCount += Math.max(6, Math.round(68 * particleScale * motionMul));

      phaseRingMesh.position.set(pos.x, pos.y + 0.12, pos.z);
      phaseRingMesh.scaling.set(0.8, 0.8, 1);
      phaseRingMat.alpha = reducedMotion ? 0.35 : 0.82;
      phaseRingMesh.isVisible = true;
      phaseBurstRemainingSec = PHASE_BURST_DURATION_SEC;
    },

    triggerUnblockableOverheadFlash(pos: Vec3): void {
      if (disposed) return;
      overheadFlareMesh.position.set(pos.x, pos.y, pos.z);
      overheadFlareMesh.scaling.set(1.0, 1.0, 1.0);
      overheadMat.alpha = reducedMotion ? 0.68 : 0.94;
      overheadFlareMesh.isVisible = true;
      overheadRemainingSec = OVERHEAD_FLASH_DURATION_SEC;

      overheadEmitter.set(pos.x, pos.y, pos.z);
      const motionMul = reducedMotion ? 0.35 : 1.0;
      overheadPool.manualEmitCount += Math.max(4, Math.round(28 * particleScale * motionMul));
    },

    setReducedMotion(enabled: boolean): void {
      if (disposed) return;
      reducedMotion = enabled;
    },

    setParticleScale(scale: number): void {
      if (disposed) return;
      particleScale = Math.max(0.25, Math.min(1.0, Number.isFinite(scale) ? scale : 1.0));
    },

    update(dtSec: number): void {
      if (disposed) return;
      const dt = Number.isFinite(dtSec) && dtSec > 0 ? dtSec : 0;

      // Smoothly fade arena seal curtain when opened or closed
      const targetSealAlpha = sealActive ? 0.32 : 0.0;
      const fadeStep = dt * 1.1;
      if (sealAlpha < targetSealAlpha) {
        sealAlpha = Math.min(targetSealAlpha, sealAlpha + fadeStep);
      } else if (sealAlpha > targetSealAlpha) {
        sealAlpha = Math.max(targetSealAlpha, sealAlpha - fadeStep);
      }
      sealMat.alpha = sealAlpha;
      sealCurtainMesh.isVisible = sealAlpha > 0.005;

      // Phase transition expanding ground ring
      if (phaseBurstRemainingSec > 0) {
        phaseBurstRemainingSec = Math.max(0, phaseBurstRemainingSec - dt);
        if (phaseBurstRemainingSec <= 0) {
          phaseRingMesh.isVisible = false;
          phaseRingMat.alpha = 0;
        } else {
          const prog = 1 - phaseBurstRemainingSec / PHASE_BURST_DURATION_SEC;
          const r = reducedMotion ? 2.2 : 0.8 + prog * 4.8;
          phaseRingMesh.scaling.set(r, r, 1);
          phaseRingMat.alpha = (1 - prog) * (reducedMotion ? 0.35 : 0.82);
        }
      }

      // Unblockable overhead flash decay
      if (overheadRemainingSec > 0) {
        overheadRemainingSec = Math.max(0, overheadRemainingSec - dt);
        if (overheadRemainingSec <= 0) {
          overheadFlareMesh.isVisible = false;
          overheadMat.alpha = 0;
        } else {
          const prog = 1 - overheadRemainingSec / OVERHEAD_FLASH_DURATION_SEC;
          const s = reducedMotion ? 1.0 : 0.9 + Math.sin(prog * Math.PI) * 0.45;
          overheadFlareMesh.scaling.set(s, s, 1);
          overheadMat.alpha = (1 - prog) * (reducedMotion ? 0.68 : 0.94);
        }
      }
    },

    getStats(): BossVfxStats {
      let totalCap = 0;
      let activeCount = 0;
      for (const ps of particleSystems) {
        totalCap += ps.getCapacity();
        activeCount += ps.getActiveCount();
      }
      return {
        sealActive,
        sealVisualVisible: sealCurtainMesh.isVisible,
        sealAlpha: Number(sealAlpha.toFixed(4)),
        sealColliderIds,
        curseRingVisible,
        curseSafeOutsideRadiusM: curseSafeRadiusM,
        curseActiveBurst: wasCurseBurst,
        phaseBurstActive: phaseBurstRemainingSec > 0,
        overheadFlashActive: overheadRemainingSec > 0,
        reducedMotion,
        particleScale,
        totalParticleCapacity: totalCap,
        activeParticleCount: activeCount,
        bossMaxSceneParticles: BOSS_MAX_SCENE_PARTICLES,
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
      root.dispose(false, false);
    },
  };
}
