import type { Light } from '@babylonjs/core/Lights/light';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import type { Material } from '@babylonjs/core/Materials/material';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { IParticleSystem } from '@babylonjs/core/Particles/IParticleSystem';
import { ParticleSystem } from '@babylonjs/core/Particles/particleSystem';
import { Constants } from '@babylonjs/core/Engines/constants';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import { CollisionMask, type StaticColliderDef } from '../../../core/physics/physics-port';
import { createSeededRng } from '../../../core/rng/seeded-rng';
import type { CancellationToken } from '../../../core/world/chunk-port';
import {
  loadValidatedData,
  type RegionChunkDefinition,
  type ShortcutDefinition,
} from '../../../data';
import { ASHEN_PALETTE, periodicFbm } from '../../materials/procedural-pbr';
import {
  createEnvSharedMaterials,
  createShortcutGateVisual,
  createShrineVisual,
  type ShortcutGateVisualHandle,
  type ShrineVisualHandle,
} from './hub-and-crypt';
import {
  ENV_MATERIAL_SLOT,
  EnvMeshBuilder,
  applyThinInstances,
  createGroundScatterAsset,
  createHouseModule,
  createModularEnvMaterialSet,
  createTwistedAshTree,
  type GeneratedModularMesh,
  type ModularEnvMaterialSet,
} from './modular-env-props';

export interface SurfaceChunkBuildResult {
  readonly colliders?: readonly StaticColliderDef[];
}

export interface SurfaceChunkBuildContext {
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

export type SurfaceChunkSceneBuilder = (
  ctx: SurfaceChunkBuildContext,
) => Promise<SurfaceChunkBuildResult | void> | SurfaceChunkBuildResult | void;

export interface SurfaceSubzoneBuilderOptions {
  readonly seed?: number;
  readonly textureSize?: 128 | 256 | 512;
  readonly baselineCollidersFactory?: (
    chunk: RegionChunkDefinition,
    shortcuts: readonly ShortcutDefinition[],
  ) => readonly StaticColliderDef[];
  readonly onShrineBuilt?: (handle: ShrineVisualHandle) => void;
  readonly onShortcutGateBuilt?: (handle: ShortcutGateVisualHandle) => void;
  readonly isShrineInitiallyLit?: (shrineId: string) => boolean;
  readonly isShortcutInitiallyOpen?: (shortcutId: string) => boolean;
}

const FLOOR_HALF_THICKNESS_M = 0.5;
const RAMP_THICKNESS_M = 0.8;
const WALL_HALF_THICKNESS_M = 0.4;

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

/**
 * Exact surface ground elevation matching `src/render/world/chunk-seam-colliders.ts`.
 */
export function sampleSurfaceGroundY(chunkId: string, x: number, z: number): number {
  if (chunkId === 'subzone-chapel') {
    if (x >= 56 && x <= 68 && z >= 48 && z <= 62) {
      const t = clamp01((68 - x) / 12);
      return -2.4 * t;
    }
    return 0;
  }
  return 0;
}

function makeFloorBox(
  id: string,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  topY: number,
): StaticColliderDef {
  return {
    id,
    kind: 'box',
    center: {
      x: (minX + maxX) * 0.5,
      y: topY - FLOOR_HALF_THICKNESS_M,
      z: (minZ + maxZ) * 0.5,
    },
    halfExtents: {
      x: Math.max(0.1, (maxX - minX) * 0.5),
      y: FLOOR_HALF_THICKNESS_M,
      z: Math.max(0.1, (maxZ - minZ) * 0.5),
    },
    mask: CollisionMask.ENVIRONMENT,
  };
}

function makeSolidBox(
  id: string,
  x: number,
  z: number,
  hx: number,
  hz: number,
  bottomY: number,
  topY: number,
): StaticColliderDef {
  return {
    id,
    kind: 'box',
    center: { x, y: (bottomY + topY) * 0.5, z },
    halfExtents: { x: hx, y: Math.max(0.5, (topY - bottomY) * 0.5), z: hz },
    mask: CollisionMask.ENVIRONMENT,
  };
}

function makeRampBox(
  id: string,
  startPoint: { readonly x: number; readonly y: number; readonly z: number },
  endPoint: { readonly x: number; readonly y: number; readonly z: number },
  widthM: number,
): StaticColliderDef {
  const dx = endPoint.x - startPoint.x;
  const dz = endPoint.z - startPoint.z;
  const runM = Math.hypot(dx, dz);
  const dropY = startPoint.y - endPoint.y;
  const yawRad = Math.atan2(dx, dz);
  const pitchRad = Math.atan2(dropY, Math.max(1e-4, runM));
  const slopeLengthM = Math.hypot(runM, dropY);
  const halfT = RAMP_THICKNESS_M * 0.5;
  return {
    id,
    kind: 'box',
    center: {
      x: (startPoint.x + endPoint.x) * 0.5 - Math.sin(yawRad) * halfT * Math.sin(pitchRad),
      y: (startPoint.y + endPoint.y) * 0.5 - halfT * Math.cos(pitchRad),
      z: (startPoint.z + endPoint.z) * 0.5 - Math.cos(yawRad) * halfT * Math.sin(pitchRad),
    },
    halfExtents: { x: widthM * 0.5, y: halfT, z: slopeLengthM * 0.5 },
    rotationXRad: pitchRad,
    rotationYRad: yawRad,
    mask: CollisionMask.ENVIRONMENT,
  };
}

function appendSplitBoundaryWalls(
  out: StaticColliderDef[],
  prefix: string,
  axis: 'x' | 'z',
  fixedCoord: number,
  spanMin: number,
  spanMax: number,
  openings: readonly { readonly min: number; readonly max: number }[],
  bottomY: number,
  topY: number,
): void {
  const sorted = [...openings].sort((a, b) => a.min - b.min);
  let cursor = spanMin;
  let segIdx = 0;

  const pushSpan = (segStart: number, segEnd: number): void => {
    if (segEnd - segStart <= 0.25) return;
    segIdx += 1;
    const mid = (segStart + segEnd) * 0.5;
    const halfLen = (segEnd - segStart) * 0.5;
    if (axis === 'x') {
      out.push(
        makeSolidBox(
          `${prefix}-${segIdx}`,
          fixedCoord,
          mid,
          WALL_HALF_THICKNESS_M,
          halfLen,
          bottomY,
          topY,
        ),
      );
    } else {
      out.push(
        makeSolidBox(
          `${prefix}-${segIdx}`,
          mid,
          fixedCoord,
          halfLen,
          WALL_HALF_THICKNESS_M,
          bottomY,
          topY,
        ),
      );
    }
  };

  for (const gap of sorted) {
    const clampedMin = Math.max(spanMin, gap.min);
    const clampedMax = Math.min(spanMax, gap.max);
    if (clampedMin > cursor) {
      pushSpan(cursor, clampedMin);
    }
    cursor = Math.max(cursor, clampedMax);
  }
  if (cursor < spanMax) {
    pushSpan(cursor, spanMax);
  }
}

export function buildSurfaceChunkBaselineColliders(
  chunk: RegionChunkDefinition,
  shortcuts: readonly ShortcutDefinition[] = [],
): StaticColliderDef[] {
  const colliders: StaticColliderDef[] = [];
  const minX = chunk.boundsMin.x;
  const maxX = chunk.boundsMax.x;
  const minZ = chunk.boundsMin.z;
  const maxZ = chunk.boundsMax.z;

  if (chunk.id === 'subzone-village') {
    colliders.push(makeFloorBox('village-floor', minX, maxX, minZ, maxZ, 0));
    appendSplitBoundaryWalls(colliders, 'village-wall-s', 'z', minZ, minX, maxX, [], -2, 4);
    appendSplitBoundaryWalls(colliders, 'village-wall-n', 'z', maxZ, minX, maxX, [], -2, 4);
    appendSplitBoundaryWalls(
      colliders,
      'village-wall-w',
      'x',
      minX,
      minZ,
      maxZ,
      [{ min: -3, max: 7 }],
      -2,
      4,
    );
    appendSplitBoundaryWalls(
      colliders,
      'village-wall-e',
      'x',
      maxX,
      minZ,
      maxZ,
      [{ min: -6, max: 6 }],
      -2,
      4,
    );
  } else if (chunk.id === 'subzone-woods') {
    colliders.push(makeFloorBox('woods-floor', minX, maxX, minZ, maxZ, 0));
    appendSplitBoundaryWalls(colliders, 'woods-wall-s', 'z', minZ, minX, maxX, [], -2, 4);
    appendSplitBoundaryWalls(colliders, 'woods-wall-e', 'x', maxX, minZ, maxZ, [], -2, 4);
    appendSplitBoundaryWalls(
      colliders,
      'woods-wall-w',
      'x',
      minX,
      minZ,
      maxZ,
      [{ min: -6, max: 6 }],
      -2,
      4,
    );
    appendSplitBoundaryWalls(
      colliders,
      'woods-wall-n',
      'z',
      maxZ,
      minX,
      maxX,
      [{ min: 70, max: 82 }],
      -2,
      4,
    );
  } else if (chunk.id === 'subzone-chapel') {
    colliders.push(
      makeFloorBox('chapel-floor-east', 68, maxX, minZ, maxZ, 0),
      makeFloorBox('chapel-floor-south', minX, 68, minZ, 48, 0),
      makeFloorBox('chapel-floor-north', minX, 68, 62, maxZ, 0),
      makeRampBox('chapel-crypt-ramp', { x: 68, y: 0, z: 55 }, { x: 56, y: -2.4, z: 55 }, 14),
    );
    appendSplitBoundaryWalls(colliders, 'chapel-wall-e', 'x', maxX, minZ, maxZ, [], -2, 4);
    appendSplitBoundaryWalls(colliders, 'chapel-wall-n', 'z', maxZ, minX, maxX, [], -2, 4);
    appendSplitBoundaryWalls(
      colliders,
      'chapel-wall-s',
      'z',
      minZ,
      minX,
      maxX,
      [{ min: 70, max: 82 }],
      -2,
      4,
    );
    appendSplitBoundaryWalls(
      colliders,
      'chapel-wall-w',
      'x',
      minX,
      minZ,
      maxZ,
      [{ min: 48, max: 62 }],
      -3.5,
      4,
    );
  }

  for (const shortcut of shortcuts) {
    if (shortcut.chunkId !== chunk.id) continue;
    if (shortcut.id === 'shortcut-village-gate') {
      colliders.push({
        id: shortcut.id,
        kind: 'box',
        center: { x: 16, y: 2.2, z: 2 },
        halfExtents: { x: WALL_HALF_THICKNESS_M, y: 2.5, z: 5.0 },
        isGate: true,
        mask: CollisionMask.ENVIRONMENT,
      });
    } else if (shortcut.id === 'shortcut-chapel-bridge') {
      colliders.push({
        id: shortcut.id,
        kind: 'box',
        center: { x: 76, y: 2.2, z: 30 },
        halfExtents: { x: 6.0, y: 2.5, z: WALL_HALF_THICKNESS_M },
        isGate: true,
        mask: CollisionMask.ENVIRONMENT,
      });
    }
  }

  return colliders;
}

function trackMaterialSet(ctx: SurfaceChunkBuildContext, matSet: ModularEnvMaterialSet): void {
  for (const mat of matSet.materials) {
    ctx.trackMaterial(mat);
  }
  for (const tex of matSet.textures) {
    ctx.trackTexture(tex);
  }
}

function trackModularMesh(ctx: SurfaceChunkBuildContext, asset: GeneratedModularMesh): Mesh {
  for (const m of asset.lods) {
    ctx.trackMesh(m);
    if (ctx.root) {
      m.parent = ctx.root;
    }
  }
  return asset.lods[0];
}

function buildSurfaceTerrainMesh(
  ctx: SurfaceChunkBuildContext,
  materialSet: ModularEnvMaterialSet,
  xSamples: readonly number[],
  zSamples: readonly number[],
  pathDistFn: (x: number, z: number) => number,
  seed: number,
): Mesh {
  const scene = ctx.scene!;
  const cols = xSamples.length;
  const rows = zSamples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (let iz = 0; iz < rows; iz += 1) {
    const z = zSamples[iz]!;
    for (let ix = 0; ix < cols; ix += 1) {
      const x = xSamples[ix]!;
      const y = sampleSurfaceGroundY(ctx.chunk.id, x, z);
      positions.push(x, y, z);
      uvs.push(x * 0.18, z * 0.18);

      const pathDist = pathDistFn(x, z);
      const verge = smoothstepRange(1.8, 4.6, pathDist);
      const fbm = periodicFbm(
        clamp01((x - xSamples[0]!) / 48),
        clamp01((z - zSamples[0]!) / 60),
        5,
        3,
        seed,
      );
      const cr = lerp(0.95, 0.56 + fbm * 0.14, verge);
      const cg = lerp(0.94, 0.62 + fbm * 0.16, verge);
      const cb = lerp(0.92, 0.5 + fbm * 0.12, verge);
      colors.push(cr, cg, cb, 1);
    }
  }

  for (let iz = 0; iz < rows - 1; iz += 1) {
    for (let ix = 0; ix < cols - 1; ix += 1) {
      const a = iz * cols + ix;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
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

  const mesh = ctx.trackMesh(new Mesh(`${ctx.chunk.id}-terrain`, scene));
  vd.applyToMesh(mesh, false);
  mesh.material = materialSet.stone;
  mesh.receiveShadows = true;
  mesh.isPickable = false;
  if (ctx.root) {
    mesh.parent = ctx.root;
  }
  return mesh;
}

function createUniformSampleGrid(min: number, max: number, steps: number): number[] {
  const out: number[] = [];
  for (let i = 0; i <= steps; i += 1) {
    out.push(lerp(min, max, i / steps));
  }
  return out;
}

function appendStoneArch(
  b: EnvMeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  yawRad: number,
  spanWidthM: number,
  springH: number,
  archRiseM: number,
  brokenHalf = false,
): void {
  const rot = Matrix.RotationY(yawRad);
  const halfSpan = spanWidthM * 0.5;

  for (const side of [-1, 1] as const) {
    const pOff = Vector3.TransformCoordinates(new Vector3(side * halfSpan, springH * 0.5, 0), rot);
    b.addBox(
      ENV_MATERIAL_SLOT.STONE,
      rot.multiply(Matrix.Translation(cx + pOff.x, cy + pOff.y, cz + pOff.z)),
      0.85,
      springH,
      0.95,
      { topScale: 0.92, baseDark: 0.7 },
    );
  }

  const segs = 5;
  const buildHalf = (side: -1 | 1, maxS: number): void => {
    for (let s = 0; s < maxS; s += 1) {
      const t0 = s / segs;
      const t1 = (s + 1) / segs;
      const x0 = side * halfSpan * (1 - t0);
      const x1 = side * halfSpan * (1 - t1);
      const y0 = springH + archRiseM * Math.sin(t0 * Math.PI * 0.5);
      const y1 = springH + archRiseM * Math.sin(t1 * Math.PI * 0.5);
      const mx = (x0 + x1) * 0.5;
      const my = (y0 + y1) * 0.5;
      const len = Math.hypot(x1 - x0, y1 - y0) * 1.08;
      const ang = Math.atan2(y1 - y0, x1 - x0);
      const localMat = Matrix.RotationZ(ang).multiply(Matrix.Translation(mx, my, 0));
      const worldMat = localMat.multiply(rot).multiply(Matrix.Translation(cx, cy, cz));
      b.addBox(ENV_MATERIAL_SLOT.STONE, worldMat, len, 0.5, 0.86, { baseDark: 0.85 });
    }
  };

  buildHalf(1, segs);
  buildHalf(-1, brokenHalf ? 2 : segs);
}

function distanceToSegment2D(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq <= 1e-6) return Math.hypot(px - ax, pz - az);
  const t = clamp01(((px - ax) * vx + (pz - az) * vz) / lenSq);
  return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
}

/**
 * M4-02 `subzone-village` (`[16..56, -24..24]`):
 * Ruined timber/stone medieval houses, cobbled road, broken Gothic arches,
 * stone boundary walls, `shrine-village` brazier pad, thin-instanced scatter, and <=1 PointLight.
 */
export function createVillageChunkBuilder(
  options: SurfaceSubzoneBuilderOptions = {},
): SurfaceChunkSceneBuilder {
  const baseSeed = options.seed ?? 4101;
  const texSize = options.textureSize ?? 256;

  return async (ctx) => {
    await ctx.yieldAsync();
    if (ctx.token.cancelled) return;

    const baseline = options.baselineCollidersFactory
      ? [...options.baselineCollidersFactory(ctx.chunk, ctx.shortcuts)]
      : buildSurfaceChunkBaselineColliders(ctx.chunk, ctx.shortcuts);

    const houseColliders: StaticColliderDef[] = [
      makeSolidBox('village-house-nw-col', 26, 13.5, 3.1, 3.6, 0, 5),
      makeSolidBox('village-house-sw-col', 31, -15.5, 2.9, 3.3, 0, 5),
      makeSolidBox('village-house-ne-col', 45, 13.5, 3.1, 3.6, 0, 5),
      makeSolidBox('village-house-se-col', 43, -15.5, 3.1, 3.6, 0, 5),
      makeSolidBox('village-shrine-col', 20, -14, 0.65, 0.65, 0, 1.8),
    ];

    if (!ctx.scene || !ctx.root) {
      return { colliders: [...baseline, ...houseColliders] };
    }

    const scene = ctx.scene;
    const matSet = createModularEnvMaterialSet(scene, {
      seed: baseSeed,
      textureSize: texSize,
      namePrefix: 'ac-village-mat',
    });
    trackMaterialSet(ctx, matSet);

    await ctx.yieldAsync();
    if (ctx.token.cancelled) return;

    // 1. Cobble/dirt terrain grid
    buildSurfaceTerrainMesh(
      ctx,
      matSet,
      createUniformSampleGrid(16, 56, 24),
      createUniformSampleGrid(-24, 24, 28),
      (x, z) =>
        Math.min(
          distanceToSegment2D(x, z, 16, 2, 56, 0),
          distanceToSegment2D(x, z, 20, -14, 34, -2),
        ),
      baseSeed,
    );

    // 2. Ruined timber houses & hearth forge (`AC-ENV-HOUSE`) via thin instances (2 meshes = 2 draw calls)
    const cottageAsset = createHouseModule(scene, 'ruined-cottage', {
      namePrefix: 'village-cottage',
      materialSet: matSet,
    });
    const cottageMesh = trackModularMesh(ctx, cottageAsset);
    applyThinInstances(cottageMesh, [
      Matrix.RotationY(Math.PI).multiply(Matrix.Translation(26, 0, 13.5)),
      Matrix.RotationY(Math.PI).multiply(Matrix.Translation(45, 0, 13.5)),
      Matrix.Translation(43, 0, -15.5),
    ]);

    const forgeAsset = createHouseModule(scene, 'hearth-forge', {
      namePrefix: 'village-forge',
      materialSet: matSet,
    });
    const forgeMesh = trackModularMesh(ctx, forgeAsset);
    forgeMesh.position.set(31, 0, -15.5);

    // 3. Stone perimeter walls, broken Gothic street arches & lane lanterns (1 merged mesh)
    const archB = new EnvMeshBuilder();
    appendStoneArch(archB, 25.0, 0, 0.5, Math.PI * 0.5, 7.6, 3.4, 1.9, true);
    appendStoneArch(archB, 48.0, 0, 0.0, Math.PI * 0.5, 7.8, 3.5, 2.0, false);
    // Boundary stone walls (leaving seam openings clear)
    archB.addBox(ENV_MATERIAL_SLOT.STONE, Matrix.Translation(36, 1.5, -23.4), 39, 3.2, 0.9);
    archB.addBox(ENV_MATERIAL_SLOT.STONE, Matrix.Translation(36, 1.5, 23.4), 39, 3.2, 0.9);
    archB.addBox(ENV_MATERIAL_SLOT.STONE, Matrix.Translation(16.5, 1.4, -14), 0.9, 2.9, 19.5);
    archB.addBox(ENV_MATERIAL_SLOT.STONE, Matrix.Translation(16.5, 1.4, 15.5), 0.9, 2.9, 16.5);

    // Lane lantern posts
    for (const [lx, lz] of [
      [23, -8],
      [34, 4.5],
    ] as const) {
      archB.addBox(ENV_MATERIAL_SLOT.IRON, Matrix.Translation(lx, 1.3, lz), 0.22, 2.6, 0.22);
      archB.addBox(ENV_MATERIAL_SLOT.EMBER, Matrix.Translation(lx, 2.65, lz), 0.3, 0.34, 0.3);
    }

    const archBuilt = archB.buildMesh(scene, 'village-stone-structures', matSet, true);
    ctx.trackMesh(archBuilt.mesh);
    archBuilt.mesh.parent = ctx.root;

    // 3b. Full AC-ENV-SHRINE (`shrine-village`, lit=true) & AC-ENV-GATES (`shortcut-village-gate`)
    const sharedEnv = createEnvSharedMaterials(scene, {
      textureSize: texSize === 512 ? 256 : texSize,
      seed: baseSeed + 13,
      namePrefix: `${ctx.chunk.id}-shrine-gate-env`,
    });
    for (const m of sharedEnv.materials) ctx.trackMaterial(m);
    for (const t of sharedEnv.textures) ctx.trackTexture(t);
    ctx.trackMaterial(sharedEnv.multiMaterial);

    const regionData = loadValidatedData().bundle.region;
    const villageShrineDef = regionData.shrines.find((s) => s.id === 'shrine-village');
    if (villageShrineDef) {
      const shrineHandle = createShrineVisual(ctx, villageShrineDef, {
        lit: options.isShrineInitiallyLit
          ? options.isShrineInitiallyLit(villageShrineDef.id)
          : villageShrineDef.startsUnlocked,
        sharedMaterials: sharedEnv,
      });
      if (shrineHandle) {
        options.onShrineBuilt?.(shrineHandle);
      }
    }

    const villageGateDef =
      ctx.shortcuts.find((s) => s.id === 'shortcut-village-gate') ??
      regionData.shortcuts.find((s) => s.id === 'shortcut-village-gate');
    if (villageGateDef) {
      const gateHandle = createShortcutGateVisual(ctx, villageGateDef, {
        open: options.isShortcutInitiallyOpen
          ? options.isShortcutInitiallyOpen(villageGateDef.id)
          : false,
        sharedMaterials: sharedEnv,
      });
      if (gateHandle) {
        options.onShortcutGateBuilt?.(gateHandle);
      }
    }

    // 4. Thin-instanced ground scatter (`AC-ENV-GROUND`)
    const rng = createSeededRng(baseSeed + 77);
    const rockAsset = createGroundScatterAsset(scene, 'rock', {
      namePrefix: 'village-rock',
      materialSet: matSet,
    });
    const rubbleAsset = createGroundScatterAsset(scene, 'rubble-cluster', {
      namePrefix: 'village-rubble',
      materialSet: matSet,
    });
    const grassAsset = createGroundScatterAsset(scene, 'grass-tuft', {
      namePrefix: 'village-grass',
      materialSet: matSet,
    });
    const graveAsset = createGroundScatterAsset(scene, 'grave-marker', {
      namePrefix: 'village-grave',
      materialSet: matSet,
    });

    const rockMats: Matrix[] = [];
    const rubbleMats: Matrix[] = [];
    const grassMats: Matrix[] = [];
    const graveMats: Matrix[] = [];

    for (const [rx, rz] of [
      [21, 7],
      [33, 9],
      [51, 8],
      [24, -19],
      [50, -10],
    ] as const) {
      rubbleMats.push(
        Matrix.Scaling(1.1, 1.0, 1.1)
          .multiply(Matrix.RotationY(rng.nextRange(0, Math.PI * 2)))
          .multiply(Matrix.Translation(rx, 0, rz)),
      );
    }
    for (const [gx, gz] of [
      [36, 17],
      [38, 18.5],
      [40, 16.5],
      [52, -18],
    ] as const) {
      graveMats.push(
        Matrix.RotationY(rng.nextRange(-0.4, 0.4)).multiply(Matrix.Translation(gx, 0, gz)),
      );
    }
    for (let i = 0; i < 16; i += 1) {
      const px = rng.nextRange(18, 54);
      const pz = i % 2 === 0 ? rng.nextRange(8, 21) : rng.nextRange(-21, -9);
      const s = rng.nextRange(0.75, 1.35);
      rockMats.push(
        Matrix.Scaling(s, s, s)
          .multiply(Matrix.RotationY(rng.nextRange(0, Math.PI * 2)))
          .multiply(Matrix.Translation(px, 0, pz)),
      );
      grassMats.push(
        Matrix.Scaling(s, s, s)
          .multiply(Matrix.RotationY(rng.nextRange(0, Math.PI * 2)))
          .multiply(Matrix.Translation(px + 1.1, 0, pz - 0.8)),
      );
    }

    applyThinInstances(trackModularMesh(ctx, rockAsset), rockMats);
    applyThinInstances(trackModularMesh(ctx, rubbleAsset), rubbleMats);
    applyThinInstances(trackModularMesh(ctx, grassAsset), grassMats);
    applyThinInstances(trackModularMesh(ctx, graveAsset), graveMats);

    // 5. <= 1 unshadowed warm shrine PointLight
    const shrineLight = ctx.trackLight(
      new PointLight('village-shrine-light', new Vector3(20, 1.5, -14), scene),
    );
    shrineLight.diffuse = Color3.FromHexString(ASHEN_PALETTE.ember300);
    shrineLight.specular = Color3.FromHexString(ASHEN_PALETTE.ember500);
    shrineLight.intensity = 8.0;
    shrineLight.range = 14;

    return { colliders: [...baseline, ...houseColliders] };
  };
}

/**
 * M4-02 `subzone-woods` (`[56..104, -30..30]`):
 * Misty twisted-ash forest using all 3 `AC-ENV-TREE` profiles via thin instances,
 * `landmark-woods-tree`, inspectable `landmark-woods-memorial` obelisk, `pickup-woods-balm` plinth,
 * thin-instanced roots/rocks/grass, and subtle low forest mist.
 */
export function createWoodsChunkBuilder(
  options: SurfaceSubzoneBuilderOptions = {},
): SurfaceChunkSceneBuilder {
  const baseSeed = options.seed ?? 4201;
  const texSize = options.textureSize ?? 256;

  return async (ctx) => {
    await ctx.yieldAsync();
    if (ctx.token.cancelled) return;

    const baseline = options.baselineCollidersFactory
      ? [...options.baselineCollidersFactory(ctx.chunk, ctx.shortcuts)]
      : buildSurfaceChunkBaselineColliders(ctx.chunk, ctx.shortcuts);

    const treePositions: readonly {
      readonly x: number;
      readonly z: number;
      readonly profile: 0 | 1 | 2;
      readonly scale: number;
    }[] = [
      { x: 62, z: -18, profile: 0, scale: 1.0 },
      { x: 64, z: 18, profile: 1, scale: 1.05 },
      { x: 70, z: -22, profile: 2, scale: 1.0 },
      { x: 72, z: 22, profile: 0, scale: 1.1 },
      { x: 84, z: -20, profile: 1, scale: 1.0 },
      { x: 88, z: 22, profile: 2, scale: 1.05 },
      { x: 95, z: -14, profile: 0, scale: 1.15 },
      { x: 96, z: -2, profile: 1, scale: 1.1 },
      { x: 97, z: 12, profile: 2, scale: 1.0 },
      { x: 94, z: 23, profile: 0, scale: 1.0 },
      { x: 63, z: -25, profile: 1, scale: 0.95 },
      { x: 86, z: -4, profile: 2, scale: 0.95 },
    ];

    const propColliders: StaticColliderDef[] = [
      makeSolidBox('woods-heart-tree-col', 78, 0, 0.85, 0.85, 0, 6),
      makeSolidBox('woods-memorial-col', 82, 12, 0.72, 0.72, 0, 3.2),
      makeSolidBox('woods-balm-plinth-col', 74, -16, 0.55, 0.55, 0, 1.2),
      ...treePositions.map((t, idx) =>
        makeSolidBox(`woods-tree-col-${idx}`, t.x, t.z, 0.62 * t.scale, 0.62 * t.scale, 0, 5),
      ),
    ];

    if (!ctx.scene || !ctx.root) {
      return { colliders: [...baseline, ...propColliders] };
    }

    const scene = ctx.scene;
    const matSet = createModularEnvMaterialSet(scene, {
      seed: baseSeed,
      textureSize: texSize,
      namePrefix: 'ac-woods-mat',
    });
    trackMaterialSet(ctx, matSet);

    await ctx.yieldAsync();
    if (ctx.token.cancelled) return;

    // 1. Forest floor terrain
    buildSurfaceTerrainMesh(
      ctx,
      matSet,
      createUniformSampleGrid(56, 104, 26),
      createUniformSampleGrid(-30, 30, 32),
      (x, z) =>
        Math.min(
          distanceToSegment2D(x, z, 56, 0, 78, 4),
          distanceToSegment2D(x, z, 78, 4, 76, 30),
          distanceToSegment2D(x, z, 78, 4, 82, 12),
          distanceToSegment2D(x, z, 78, 4, 74, -16),
        ),
      baseSeed,
    );

    // 2. All 3 twisted ash tree profiles (`AC-ENV-TREE`) via thin instances
    const rng = createSeededRng(baseSeed + 31);
    for (const profile of [0, 1, 2] as const) {
      const treeAsset = createTwistedAshTree(scene, profile, {
        seed: baseSeed + profile * 17,
        namePrefix: `woods-tree-p${profile}`,
        materialSet: matSet,
      });
      const mesh = trackModularMesh(ctx, treeAsset);
      const mats = treePositions
        .filter((t) => t.profile === profile)
        .map((t) =>
          Matrix.Scaling(t.scale, t.scale, t.scale)
            .multiply(Matrix.RotationY(rng.nextRange(0, Math.PI * 2)))
            .multiply(Matrix.Translation(t.x, 0, t.z)),
        );
      applyThinInstances(mesh, mats);
    }

    // 3. Landmark Giant Twisted Heart-Tree at (78, 0, 0)
    const heartTreeAsset = createTwistedAshTree(scene, 1, {
      seed: baseSeed + 555,
      namePrefix: 'landmark-woods-tree',
      materialSet: matSet,
    });
    const heartTreeMesh = trackModularMesh(ctx, heartTreeAsset);
    heartTreeMesh.position.set(78, 0, 0);
    heartTreeMesh.scaling.set(1.38, 1.32, 1.38);

    // 4. Inspectable Warden Memorial obelisk `(82, 0, 12)` & Balm pedestal `(74, 0, -16)` & forest gate piers
    const stoneB = new EnvMeshBuilder();
    // Warden Memorial stepped plinth + tapered carved obelisk + three-tine crown crest
    stoneB.addBox(ENV_MATERIAL_SLOT.STONE, Matrix.Translation(82, 0.22, 12), 1.9, 0.44, 1.9, {
      topScale: 0.88,
      baseDark: 0.72,
    });
    stoneB.addBox(ENV_MATERIAL_SLOT.STONE, Matrix.Translation(82, 1.65, 12), 0.76, 2.45, 0.54, {
      topScale: 0.65,
      baseDark: 0.78,
    });
    stoneB.addBox(ENV_MATERIAL_SLOT.EMBER, Matrix.Translation(82, 1.7, 11.71), 0.28, 0.65, 0.08);
    // Balm pickup pedestal
    stoneB.addBox(ENV_MATERIAL_SLOT.STONE, Matrix.Translation(74, 0.35, -16), 0.95, 0.7, 0.95, {
      topScale: 0.82,
    });
    // North forest archway before the chapel bridge gate `(76, 0, 30)`
    appendStoneArch(stoneB, 76, 0, 24.5, 0, 11.2, 3.5, 2.1, true);
    // Perimeter mossy boundary ridges
    stoneB.addBox(ENV_MATERIAL_SLOT.STONE, Matrix.Translation(103.5, 1.3, 0), 1.0, 2.8, 59);
    stoneB.addBox(ENV_MATERIAL_SLOT.STONE, Matrix.Translation(80, 1.3, -29.5), 47, 2.8, 1.0);

    const stoneBuilt = stoneB.buildMesh(scene, 'woods-landmarks-and-walls', matSet, true);
    ctx.trackMesh(stoneBuilt.mesh);
    stoneBuilt.mesh.parent = ctx.root;

    // 5. Thin-instanced ground scatter (`AC-ENV-GROUND`: roots, rocks, grass, graves)
    const rootAsset = createGroundScatterAsset(scene, 'root', {
      namePrefix: 'woods-root',
      materialSet: matSet,
    });
    const rockAsset = createGroundScatterAsset(scene, 'rock', {
      namePrefix: 'woods-rock',
      materialSet: matSet,
    });
    const grassAsset = createGroundScatterAsset(scene, 'grass-tuft', {
      namePrefix: 'woods-grass',
      materialSet: matSet,
    });
    const graveAsset = createGroundScatterAsset(scene, 'grave-marker', {
      namePrefix: 'woods-grave',
      materialSet: matSet,
    });

    const rootMats: Matrix[] = [];
    const rockMats: Matrix[] = [];
    const grassMats: Matrix[] = [];
    const graveMats: Matrix[] = [];

    for (let i = 0; i < 18; i += 1) {
      const px = rng.nextRange(59, 100);
      const pz = rng.nextRange(-26, 26);
      // Keep central path & spawns clean
      if (distanceToSegment2D(px, pz, 56, 0, 78, 4) < 3.2) continue;
      const s = rng.nextRange(0.85, 1.45);
      rootMats.push(
        Matrix.Scaling(s, s, s)
          .multiply(Matrix.RotationY(rng.nextRange(0, Math.PI * 2)))
          .multiply(Matrix.Translation(px, 0, pz)),
      );
      rockMats.push(
        Matrix.Scaling(s, s, s)
          .multiply(Matrix.RotationY(rng.nextRange(0, Math.PI * 2)))
          .multiply(Matrix.Translation(px + 1.5, 0, pz - 1.2)),
      );
      grassMats.push(
        Matrix.Scaling(s, s, s)
          .multiply(Matrix.RotationY(rng.nextRange(0, Math.PI * 2)))
          .multiply(Matrix.Translation(px - 1.1, 0, pz + 1.1)),
      );
    }
    for (const [gx, gz] of [
      [85, 13.5],
      [80, 14.5],
      [66, 16],
    ] as const) {
      graveMats.push(
        Matrix.RotationY(rng.nextRange(-0.3, 0.3)).multiply(Matrix.Translation(gx, 0, gz)),
      );
    }

    applyThinInstances(trackModularMesh(ctx, rootAsset), rootMats);
    applyThinInstances(trackModularMesh(ctx, rockAsset), rockMats);
    applyThinInstances(trackModularMesh(ctx, grassAsset), grassMats);
    applyThinInstances(trackModularMesh(ctx, graveAsset), graveMats);

    // 6. Subtle low forest ground mist (64 particles max)
    const mistData = new Uint8Array(32 * 32 * 4);
    for (let y = 0; y < 32; y += 1) {
      for (let x = 0; x < 32; x += 1) {
        const d = Math.hypot((x - 15.5) / 15.5, (y - 15.5) / 15.5);
        const falloff = Math.pow(clamp01(1 - d), 2);
        const idx = (y * 32 + x) * 4;
        mistData[idx] = Math.round(130 * falloff);
        mistData[idx + 1] = Math.round(150 * falloff);
        mistData[idx + 2] = Math.round(166 * falloff);
        mistData[idx + 3] = Math.round(falloff * 255);
      }
    }
    const mistTex = ctx.trackTexture(
      RawTexture.CreateRGBATexture(
        mistData,
        32,
        32,
        scene,
        false,
        false,
        Texture.BILINEAR_SAMPLINGMODE,
        Constants.TEXTURETYPE_UNSIGNED_BYTE,
      ),
    );
    mistTex.hasAlpha = true;
    mistTex.wrapU = Texture.CLAMP_ADDRESSMODE;
    mistTex.wrapV = Texture.CLAMP_ADDRESSMODE;

    const mistPs = ctx.trackParticleSystem(new ParticleSystem('woods-mist-ps', 64, scene));
    mistPs.particleTexture = mistTex;
    mistPs.emitter = new Vector3(78, 0.45, 0);
    mistPs.minEmitBox = new Vector3(-18, -0.2, -22);
    mistPs.maxEmitBox = new Vector3(18, 0.35, 22);
    mistPs.color1 = new Color4(0.24, 0.3, 0.36, 0.18);
    mistPs.color2 = new Color4(0.18, 0.24, 0.28, 0.12);
    mistPs.colorDead = new Color4(0.14, 0.18, 0.22, 0);
    mistPs.minSize = 1.8;
    mistPs.maxSize = 3.4;
    mistPs.minLifeTime = 4.5;
    mistPs.maxLifeTime = 7.5;
    mistPs.emitRate = 10;
    mistPs.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    mistPs.minEmitPower = 0.05;
    mistPs.maxEmitPower = 0.15;
    mistPs.minAngularSpeed = -0.08;
    mistPs.maxAngularSpeed = 0.08;
    mistPs.applyFog = true;
    mistPs.preWarmCycles = 25;
    mistPs.start();

    return { colliders: [...baseline, ...propColliders] };
  };
}

/**
 * M4-02 `subzone-chapel` (`[56..104, 30..78]`):
 * Tall `landmark-chapel-tower` Gothic belfry spire visible across zones, shattered nave columns/arches,
 * crypt stair portal framing `[56, -2.4, 55]`, `pickup-chapel-warden-relic` altar plinth `(92, 0, 62)`,
 * `shrine-chapel` `(68, 0, 42)` pad, thin-instanced rubble/graves, and <=1 PointLight.
 */
export function createChapelChunkBuilder(
  options: SurfaceSubzoneBuilderOptions = {},
): SurfaceChunkSceneBuilder {
  const baseSeed = options.seed ?? 4301;
  const texSize = options.textureSize ?? 256;

  return async (ctx) => {
    await ctx.yieldAsync();
    if (ctx.token.cancelled) return;

    const baseline = options.baselineCollidersFactory
      ? [...options.baselineCollidersFactory(ctx.chunk, ctx.shortcuts)]
      : buildSurfaceChunkBaselineColliders(ctx.chunk, ctx.shortcuts);

    const chapelColliders: StaticColliderDef[] = [
      // Tall East Apse Belfry Tower kept behind spawn-chapel-elite-1 (88, 0, 60)
      makeSolidBox('chapel-tower-apse-col', 97.5, 58, 3.2, 4.2, 0, 14),
      // Nave column bases flanking courtyard without obstructing (88, 0, 60) or (82, 0, 54)
      makeSolidBox('chapel-col-nw', 80, 65.5, 0.65, 0.65, 0, 5),
      makeSolidBox('chapel-col-sw', 80, 50.5, 0.65, 0.65, 0, 5),
      makeSolidBox('chapel-col-ne', 90, 66.5, 0.65, 0.65, 0, 5),
      makeSolidBox('chapel-col-se', 90, 49.5, 0.65, 0.65, 0, 5),
      // Crypt ramp balustrades framing [56, -2.4, 55] descent
      makeSolidBox('chapel-ramp-rail-s', 62, 47.4, 6.2, 0.45, -2.6, 2.2),
      makeSolidBox('chapel-ramp-rail-n', 62, 62.6, 6.2, 0.45, -2.6, 2.2),
      // Shrine & Relic altar plinths
      makeSolidBox('chapel-shrine-col', 68, 42, 0.65, 0.65, 0, 1.8),
      makeSolidBox('chapel-relic-altar-col', 92, 62, 0.8, 0.8, 0, 1.4),
    ];

    if (!ctx.scene || !ctx.root) {
      return { colliders: [...baseline, ...chapelColliders] };
    }

    const scene = ctx.scene;
    const matSet = createModularEnvMaterialSet(scene, {
      seed: baseSeed,
      textureSize: texSize,
      namePrefix: 'ac-chapel-mat',
    });
    trackMaterialSet(ctx, matSet);

    await ctx.yieldAsync();
    if (ctx.token.cancelled) return;

    // 1. Terrain mesh with exact breakpoints matching the crypt ramp (x=56..68, z=48..62)
    const xSamples = [56, 59, 62, 65, 68, 72, 76, 80, 84, 88, 92, 96, 100, 104];
    const zSamples = [30, 34, 38, 42, 45, 48, 51.5, 55, 58.5, 62, 66, 70, 74, 78];
    buildSurfaceTerrainMesh(
      ctx,
      matSet,
      xSamples,
      zSamples,
      (x, z) =>
        Math.min(
          distanceToSegment2D(x, z, 76, 30, 82, 54),
          distanceToSegment2D(x, z, 82, 54, 56, 55),
          distanceToSegment2D(x, z, 68, 42, 78, 42),
        ),
      baseSeed,
    );

    // 2. Shattered nave columns/arches, crypt stair portal framing, relic altar, boundary walls
    const structB = new EnvMeshBuilder();
    // Relic altar plinth at (92, 0, 62)
    structB.addBox(ENV_MATERIAL_SLOT.STONE, Matrix.Translation(92, 0.45, 62), 1.5, 0.9, 1.2, {
      topScale: 0.85,
      baseDark: 0.72,
    });
    structB.addBox(ENV_MATERIAL_SLOT.EMBER, Matrix.Translation(92, 0.96, 62), 0.48, 0.14, 0.48);

    // Crypt stair portal framing `[56, -2.4, 55]`
    appendStoneArch(structB, 57.2, -2.2, 55, Math.PI * 0.5, 13.0, 4.4, 2.4, false);
    structB.addBox(ENV_MATERIAL_SLOT.STONE, Matrix.Translation(62, -0.1, 47.4), 12.4, 2.8, 0.8);
    structB.addBox(ENV_MATERIAL_SLOT.STONE, Matrix.Translation(62, -0.1, 62.6), 12.4, 2.8, 0.8);

    // Shattered nave Gothic arches & columns framing the courtyard
    appendStoneArch(structB, 80, 0, 58, Math.PI * 0.5, 14.4, 4.2, 2.5, true);
    appendStoneArch(structB, 90, 0, 58, Math.PI * 0.5, 16.4, 4.4, 2.7, false);

    // Perimeter boundary walls (leaving south seam x=70..82 & west crypt portal z=48..62 clear)
    structB.addBox(ENV_MATERIAL_SLOT.STONE, Matrix.Translation(103.5, 1.6, 54), 1.0, 3.4, 47);
    structB.addBox(ENV_MATERIAL_SLOT.STONE, Matrix.Translation(80, 1.6, 77.5), 47, 3.4, 1.0);
    structB.addBox(ENV_MATERIAL_SLOT.STONE, Matrix.Translation(63, 1.5, 30.5), 13.5, 3.1, 0.9);
    structB.addBox(ENV_MATERIAL_SLOT.STONE, Matrix.Translation(93, 1.5, 30.5), 21.5, 3.1, 0.9);
    structB.addBox(ENV_MATERIAL_SLOT.STONE, Matrix.Translation(56.5, 1.5, 39), 0.9, 3.1, 17);
    structB.addBox(ENV_MATERIAL_SLOT.STONE, Matrix.Translation(56.5, 1.5, 70), 0.9, 3.1, 15);

    const structBuilt = structB.buildMesh(scene, 'chapel-structures', matSet, true);
    ctx.trackMesh(structBuilt.mesh);
    structBuilt.mesh.parent = ctx.root;

    // 2b. Full AC-ENV-SHRINE (`shrine-chapel`, lit=false initially) & AC-ENV-GATES (`shortcut-chapel-bridge`)
    const sharedEnv = createEnvSharedMaterials(scene, {
      textureSize: texSize === 512 ? 256 : texSize,
      seed: baseSeed + 29,
      namePrefix: `${ctx.chunk.id}-shrine-gate-env`,
    });
    for (const m of sharedEnv.materials) ctx.trackMaterial(m);
    for (const t of sharedEnv.textures) ctx.trackTexture(t);
    ctx.trackMaterial(sharedEnv.multiMaterial);

    const regionData = loadValidatedData().bundle.region;
    const chapelShrineDef = regionData.shrines.find((s) => s.id === 'shrine-chapel');
    if (chapelShrineDef) {
      const shrineHandle = createShrineVisual(ctx, chapelShrineDef, {
        lit: options.isShrineInitiallyLit
          ? options.isShrineInitiallyLit(chapelShrineDef.id)
          : chapelShrineDef.startsUnlocked,
        sharedMaterials: sharedEnv,
      });
      if (shrineHandle) {
        options.onShrineBuilt?.(shrineHandle);
      }
    }

    const chapelGateDef =
      ctx.shortcuts.find((s) => s.id === 'shortcut-chapel-bridge') ??
      regionData.shortcuts.find((s) => s.id === 'shortcut-chapel-bridge');
    if (chapelGateDef) {
      const gateHandle = createShortcutGateVisual(ctx, chapelGateDef, {
        open: options.isShortcutInitiallyOpen
          ? options.isShortcutInitiallyOpen(chapelGateDef.id)
          : false,
        sharedMaterials: sharedEnv,
      });
      if (gateHandle) {
        options.onShortcutGateBuilt?.(gateHandle);
      }
    }

    // 3. Tall Gothic Belfry Spire Landmark (`landmark-chapel-tower`, visible from Village & Woods)
    const towerB = new EnvMeshBuilder();
    const tx = 97.5;
    const tz = 58;
    towerB.addBox(ENV_MATERIAL_SLOT.STONE, Matrix.Translation(tx, 5.5, tz), 6.2, 11.0, 7.6, {
      topScale: 0.92,
      baseDark: 0.7,
    });
    towerB.addBox(ENV_MATERIAL_SLOT.STONE, Matrix.Translation(tx, 12.6, tz), 4.4, 3.8, 4.4, {
      topScale: 0.62,
    });
    towerB.addBox(ENV_MATERIAL_SLOT.SLATE_ROOF, Matrix.Translation(tx, 16.0, tz), 2.5, 3.8, 2.5, {
      topScale: 0.16,
    });
    // Three-tine crown spire pinnacle
    for (const oz of [-1.0, 0, 1.0]) {
      const h = oz === 0 ? 2.4 : 1.6;
      towerB.addBox(
        ENV_MATERIAL_SLOT.STONE,
        Matrix.Translation(tx, 17.5 + h * 0.45, tz + oz),
        0.36,
        h,
        0.36,
        {
          topScale: 0.35,
        },
      );
    }
    const towerBuilt = towerB.buildMesh(scene, 'landmark-chapel-tower', matSet, true);
    ctx.trackMesh(towerBuilt.mesh);
    towerBuilt.mesh.parent = ctx.root;

    // 4. Thin-instanced ground scatter (`AC-ENV-GROUND`)
    const rng = createSeededRng(baseSeed + 91);
    const rockAsset = createGroundScatterAsset(scene, 'rock', {
      namePrefix: 'chapel-rock',
      materialSet: matSet,
    });
    const rubbleAsset = createGroundScatterAsset(scene, 'rubble-cluster', {
      namePrefix: 'chapel-rubble',
      materialSet: matSet,
    });
    const graveAsset = createGroundScatterAsset(scene, 'grave-marker', {
      namePrefix: 'chapel-grave',
      materialSet: matSet,
    });
    const grassAsset = createGroundScatterAsset(scene, 'grass-tuft', {
      namePrefix: 'chapel-grass',
      materialSet: matSet,
    });

    const rockMats: Matrix[] = [];
    const rubbleMats: Matrix[] = [];
    const graveMats: Matrix[] = [];
    const grassMats: Matrix[] = [];

    for (const [rx, rz] of [
      [78, 67],
      [91, 68],
      [81, 48],
      [64, 38],
      [94, 46],
    ] as const) {
      rubbleMats.push(
        Matrix.Scaling(1.2, 1.0, 1.2)
          .multiply(Matrix.RotationY(rng.nextRange(0, Math.PI * 2)))
          .multiply(Matrix.Translation(rx, 0, rz)),
      );
    }
    for (const [gx, gz] of [
      [64, 68],
      [67, 71],
      [71, 69],
      [74, 72],
      [88, 37],
      [92, 39],
    ] as const) {
      graveMats.push(
        Matrix.RotationY(rng.nextRange(-0.25, 0.25)).multiply(Matrix.Translation(gx, 0, gz)),
      );
    }
    for (let i = 0; i < 14; i += 1) {
      const px = rng.nextRange(60, 100);
      const pz = i % 2 === 0 ? rng.nextRange(66, 75) : rng.nextRange(33, 45);
      const s = rng.nextRange(0.8, 1.3);
      rockMats.push(
        Matrix.Scaling(s, s, s)
          .multiply(Matrix.RotationY(rng.nextRange(0, Math.PI * 2)))
          .multiply(Matrix.Translation(px, 0, pz)),
      );
      grassMats.push(
        Matrix.Scaling(s, s, s)
          .multiply(Matrix.RotationY(rng.nextRange(0, Math.PI * 2)))
          .multiply(Matrix.Translation(px + 0.9, 0, pz - 0.7)),
      );
    }

    applyThinInstances(trackModularMesh(ctx, rockAsset), rockMats);
    applyThinInstances(trackModularMesh(ctx, rubbleAsset), rubbleMats);
    applyThinInstances(trackModularMesh(ctx, graveAsset), graveMats);
    applyThinInstances(trackModularMesh(ctx, grassAsset), grassMats);

    // 5. <= 1 unshadowed warm shrine PointLight
    const shrineLight = ctx.trackLight(
      new PointLight('chapel-shrine-light', new Vector3(68, 1.5, 42), scene),
    );
    shrineLight.diffuse = Color3.FromHexString(ASHEN_PALETTE.ember300);
    shrineLight.specular = Color3.FromHexString(ASHEN_PALETTE.ember500);
    shrineLight.intensity = 8.5;
    shrineLight.range = 15;

    return { colliders: [...baseline, ...chapelColliders] };
  };
}
