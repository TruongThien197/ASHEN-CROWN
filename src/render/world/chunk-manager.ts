import type { Light } from '@babylonjs/core/Lights/light';
import type { Material } from '@babylonjs/core/Materials/material';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { IParticleSystem } from '@babylonjs/core/Particles/IParticleSystem';
import type { Scene } from '@babylonjs/core/scene';
import { ASHEN_PALETTE } from '../../assets/materials/procedural-pbr';
import type { PhysicsMovementPort, StaticColliderDef } from '../../core/physics/physics-port';
import {
  createCancellationToken,
  type CancellationToken,
  type ChunkLoadPort,
  type ChunkLoadStatus,
} from '../../core/world/chunk-port';
import {
  loadValidatedData,
  type RegionCatalog,
  type RegionChunkDefinition,
  type ShortcutDefinition,
} from '../../data';
import { buildChunkBaselineColliders } from './chunk-seam-colliders';

export interface ChunkBuildResult {
  readonly colliders?: readonly StaticColliderDef[];
}

export interface ChunkBuildContext {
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

export type ChunkSceneBuilder = (
  ctx: ChunkBuildContext,
) => Promise<ChunkBuildResult | void> | ChunkBuildResult | void;

export interface ChunkResourceRecordStats {
  readonly chunkId: string;
  readonly status: ChunkLoadStatus;
  readonly rootNodeCount: number;
  readonly meshCount: number;
  readonly materialCount: number;
  readonly textureCount: number;
  readonly lightCount: number;
  readonly particleSystemCount: number;
  readonly colliderCount: number;
  readonly disposableCount: number;
}

export interface ChunkManagerResourceStats {
  readonly loadedChunkIds: readonly string[];
  readonly loadedChunkCount: number;
  readonly totalRootNodes: number;
  readonly totalMeshes: number;
  readonly totalMaterials: number;
  readonly totalTextures: number;
  readonly totalLights: number;
  readonly totalParticleSystems: number;
  readonly totalColliders: number;
  readonly byChunk: Readonly<Record<string, ChunkResourceRecordStats>>;
}

export interface ChunkManagerOptions {
  readonly scene?: Scene;
  readonly physics: PhysicsMovementPort;
  readonly region?: RegionCatalog;
  readonly asyncYieldMs?: number;
  readonly createBaselineVisuals?: boolean;
  readonly onStatusChange?: (
    chunkId: string,
    status: ChunkLoadStatus,
    errorReason: string | null,
  ) => void;
}

export interface ChunkManager extends ChunkLoadPort {
  getLoadedChunkIds(): readonly string[];
  getChunkResourceStats(): ChunkManagerResourceStats;
  getChunkResourceStatsFor(chunkId: string): ChunkResourceRecordStats | null;
  retryLoad(chunkId: string, token?: CancellationToken): Promise<void>;
  setChunkBuilder(chunkId: string, builder: ChunkSceneBuilder | null): void;
  injectFailure(chunkId: string, reason: string | null): void;
  setAsyncYieldMs(delayMs: number): void;
  getFailureReason(chunkId: string): string | null;
  dispose(): void;
}

interface TrackedChunkResources {
  root: TransformNode | null;
  readonly meshes: Mesh[];
  readonly materials: Material[];
  readonly textures: BaseTexture[];
  readonly lights: Light[];
  readonly particleSystems: IParticleSystem[];
  readonly disposables: Array<() => void>;
}

interface ChunkRecord {
  readonly chunkId: string;
  status: ChunkLoadStatus;
  generation: number;
  activeToken: CancellationToken | null;
  resources: TrackedChunkResources;
  collidersRegistered: boolean;
  colliderCount: number;
  errorReason: string | null;
}

function createEmptyResources(): TrackedChunkResources {
  return {
    root: null,
    meshes: [],
    materials: [],
    textures: [],
    lights: [],
    particleSystems: [],
    disposables: [],
  };
}

function disposeTrackedResources(res: TrackedChunkResources): void {
  for (const ps of res.particleSystems) {
    try {
      ps.stop();
      ps.dispose(false);
    } catch {
      // Ignore already-disposed particle systems during teardown
    }
  }
  res.particleSystems.length = 0;

  for (const light of res.lights) {
    try {
      light.dispose();
    } catch {
      // Ignore already-disposed light
    }
  }
  res.lights.length = 0;

  for (const mesh of res.meshes) {
    try {
      if (!mesh.isDisposed()) {
        mesh.dispose(false, false);
      }
    } catch {
      // Ignore already-disposed mesh
    }
  }
  res.meshes.length = 0;

  for (const mat of res.materials) {
    try {
      mat.dispose(true, false);
    } catch {
      // Ignore already-disposed material
    }
  }
  res.materials.length = 0;

  for (const tex of res.textures) {
    try {
      tex.dispose();
    } catch {
      // Ignore already-disposed texture
    }
  }
  res.textures.length = 0;

  for (const fn of res.disposables) {
    try {
      fn();
    } catch {
      // Ignore cleanup callback errors on teardown
    }
  }
  res.disposables.length = 0;

  if (res.root) {
    try {
      if (!res.root.isDisposed()) {
        res.root.dispose(false, false);
      }
    } catch {
      // Ignore already-disposed root
    }
    res.root = null;
  }
}

function waitYield(delayMs: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.resolve();
  }
  if (delayMs <= 0) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    const onAbort = (): void => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, delayMs);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function defaultBaselineBuilder(createVisuals: boolean): ChunkSceneBuilder {
  return async (ctx) => {
    await ctx.yieldAsync();
    if (ctx.token.cancelled) {
      return;
    }

    if (createVisuals && ctx.scene && ctx.root) {
      const { chunk } = ctx;
      const sizeX = Math.max(1, chunk.boundsMax.x - chunk.boundsMin.x);
      const sizeZ = Math.max(1, chunk.boundsMax.z - chunk.boundsMin.z);
      const topY = chunk.id === 'dungeon-crypt' ? -4.0 : 0;

      const mat = ctx.trackMaterial(new PBRMaterial(`chunk-baseline-mat-${chunk.id}`, ctx.scene));
      mat.albedoColor = Color3.FromHexString(
        chunk.id === 'dungeon-crypt' ? ASHEN_PALETTE.ink950 : ASHEN_PALETTE.iron900,
      );
      mat.metallic = 0.05;
      mat.roughness = 0.92;

      const slab = ctx.trackMesh(
        CreateBox(
          `chunk-baseline-ground-${chunk.id}`,
          { width: sizeX, height: 0.4, depth: sizeZ },
          ctx.scene,
        ),
      );
      slab.parent = ctx.root;
      slab.position.set(
        (chunk.boundsMin.x + chunk.boundsMax.x) * 0.5,
        topY - 0.2,
        (chunk.boundsMin.z + chunk.boundsMax.z) * 0.5,
      );
      slab.material = mat;
      slab.receiveShadows = true;
      slab.isPickable = false;
    }

    return {
      colliders: buildChunkBaselineColliders(ctx.chunk, ctx.shortcuts),
    };
  };
}

export function createChunkManager(options: ChunkManagerOptions): ChunkManager {
  const region = options.region ?? loadValidatedData().bundle.region;
  const scene = options.scene ?? null;
  const { physics } = options;
  const createBaselineVisuals = options.createBaselineVisuals ?? true;
  let asyncYieldMs = Math.max(0, options.asyncYieldMs ?? 0);
  let disposed = false;

  const chunkDefsById = new Map<string, RegionChunkDefinition>();
  for (const chunk of region.chunks) {
    chunkDefsById.set(chunk.id, chunk);
  }

  const builders = new Map<string, ChunkSceneBuilder>();
  const injectedFailures = new Map<string, string>();
  const records = new Map<string, ChunkRecord>();
  const latestGeneration = new Map<string, number>();

  const nextGeneration = (chunkId: string): number => {
    const gen = (latestGeneration.get(chunkId) ?? 0) + 1;
    latestGeneration.set(chunkId, gen);
    return gen;
  };

  const emitStatus = (
    chunkId: string,
    status: ChunkLoadStatus,
    errorReason: string | null,
  ): void => {
    if (!disposed) {
      options.onStatusChange?.(chunkId, status, errorReason);
    }
  };

  const unloadInternal = (chunkId: string): void => {
    nextGeneration(chunkId);
    const record = records.get(chunkId);
    if (!record) {
      physics.unregisterChunkColliders(chunkId);
      return;
    }
    record.activeToken?.cancel('chunk-unloaded');
    record.activeToken = null;
    if (record.collidersRegistered) {
      physics.unregisterChunkColliders(chunkId);
      record.collidersRegistered = false;
      record.colliderCount = 0;
    }
    disposeTrackedResources(record.resources);
    records.delete(chunkId);
    emitStatus(chunkId, 'unloaded', null);
  };

  const requestLoad = async (chunkId: string, token: CancellationToken): Promise<void> => {
    if (disposed || token.cancelled) {
      return;
    }

    const existing = records.get(chunkId);
    if (existing && existing.status === 'ready' && !injectedFailures.has(chunkId)) {
      return;
    }

    if (existing?.status === 'loading') {
      existing.activeToken?.cancel('superseded-by-new-load');
      disposeTrackedResources(existing.resources);
    }

    const chunkDef = chunkDefsById.get(chunkId);
    if (!chunkDef) {
      const reason = `Unknown chunkId "${chunkId}".`;
      const failGen = nextGeneration(chunkId);
      records.set(chunkId, {
        chunkId,
        status: 'failed',
        generation: failGen,
        activeToken: null,
        resources: createEmptyResources(),
        collidersRegistered: false,
        colliderCount: 0,
        errorReason: reason,
      });
      emitStatus(chunkId, 'failed', reason);
      return;
    }

    const gen = nextGeneration(chunkId);
    const localResources = createEmptyResources();
    const record: ChunkRecord = {
      chunkId,
      status: 'loading',
      generation: gen,
      activeToken: token,
      resources: localResources,
      collidersRegistered: false,
      colliderCount: 0,
      errorReason: null,
    };
    records.set(chunkId, record);
    emitStatus(chunkId, 'loading', null);

    const isStaleOrAborted = (): boolean =>
      disposed || token.cancelled || latestGeneration.get(chunkId) !== gen;

    try {
      await waitYield(asyncYieldMs, token.signal);
      if (isStaleOrAborted()) {
        disposeTrackedResources(localResources);
        if (!disposed && latestGeneration.get(chunkId) === gen) {
          records.delete(chunkId);
          emitStatus(chunkId, 'unloaded', null);
        }
        return;
      }

      const injectedReason = injectedFailures.get(chunkId);
      if (injectedReason) {
        throw new Error(injectedReason);
      }

      if (scene) {
        localResources.root = new TransformNode(`chunk-root-${chunkId}`, scene);
      }

      const builder = builders.get(chunkId) ?? defaultBaselineBuilder(createBaselineVisuals);
      const ctx: ChunkBuildContext = {
        chunk: chunkDef,
        shortcuts: region.shortcuts,
        scene,
        root: localResources.root,
        token,
        trackMesh<T extends Mesh>(mesh: T): T {
          localResources.meshes.push(mesh);
          return mesh;
        },
        trackMaterial<T extends Material>(material: T): T {
          localResources.materials.push(material);
          return material;
        },
        trackTexture<T extends BaseTexture>(texture: T): T {
          localResources.textures.push(texture);
          return texture;
        },
        trackLight<T extends Light>(light: T): T {
          localResources.lights.push(light);
          return light;
        },
        trackParticleSystem<T extends IParticleSystem>(particleSystem: T): T {
          localResources.particleSystems.push(particleSystem);
          return particleSystem;
        },
        trackDisposable(disposeFn: () => void): void {
          localResources.disposables.push(disposeFn);
        },
        yieldAsync(): Promise<void> {
          return waitYield(asyncYieldMs, token.signal);
        },
      };

      const built = await builder(ctx);
      await waitYield(0, token.signal);

      if (isStaleOrAborted()) {
        disposeTrackedResources(localResources);
        if (!disposed && latestGeneration.get(chunkId) === gen) {
          records.delete(chunkId);
          emitStatus(chunkId, 'unloaded', null);
        }
        return;
      }

      const colliders =
        built && built.colliders
          ? built.colliders
          : buildChunkBaselineColliders(chunkDef, region.shortcuts);

      physics.registerChunkColliders(chunkId, colliders);
      record.collidersRegistered = true;
      record.colliderCount = colliders.length;
      record.activeToken = null;
      record.status = 'ready';
      record.errorReason = null;
      emitStatus(chunkId, 'ready', null);
    } catch (err: unknown) {
      disposeTrackedResources(localResources);
      if (isStaleOrAborted()) {
        if (!disposed && latestGeneration.get(chunkId) === gen) {
          records.delete(chunkId);
          emitStatus(chunkId, 'unloaded', null);
        }
        return;
      }

      const msg = err instanceof Error ? err.message : String(err);
      record.activeToken = null;
      record.collidersRegistered = false;
      record.colliderCount = 0;
      record.status = 'failed';
      record.errorReason = msg;
      emitStatus(chunkId, 'failed', msg);
    }
  };

  return {
    requestLoad,

    unload(chunkId: string): void {
      if (disposed) {
        return;
      }
      unloadInternal(chunkId);
    },

    getStatus(chunkId: string): ChunkLoadStatus {
      return records.get(chunkId)?.status ?? 'unloaded';
    },

    getLoadedChunkIds(): readonly string[] {
      const ids: string[] = [];
      for (const [id, rec] of records.entries()) {
        if (rec.status === 'ready') {
          ids.push(id);
        }
      }
      return ids;
    },

    getChunkResourceStatsFor(chunkId: string): ChunkResourceRecordStats | null {
      const rec = records.get(chunkId);
      if (!rec) {
        return null;
      }
      return {
        chunkId,
        status: rec.status,
        rootNodeCount: rec.resources.root ? 1 : 0,
        meshCount: rec.resources.meshes.length,
        materialCount: rec.resources.materials.length,
        textureCount: rec.resources.textures.length,
        lightCount: rec.resources.lights.length,
        particleSystemCount: rec.resources.particleSystems.length,
        colliderCount: rec.colliderCount,
        disposableCount: rec.resources.disposables.length,
      };
    },

    getChunkResourceStats(): ChunkManagerResourceStats {
      const loadedChunkIds: string[] = [];
      const byChunk: Record<string, ChunkResourceRecordStats> = {};
      let totalRootNodes = 0;
      let totalMeshes = 0;
      let totalMaterials = 0;
      let totalTextures = 0;
      let totalLights = 0;
      let totalParticleSystems = 0;
      let totalColliders = 0;

      for (const [id, rec] of records.entries()) {
        if (rec.status === 'ready') {
          loadedChunkIds.push(id);
        }
        const entry: ChunkResourceRecordStats = {
          chunkId: id,
          status: rec.status,
          rootNodeCount: rec.resources.root ? 1 : 0,
          meshCount: rec.resources.meshes.length,
          materialCount: rec.resources.materials.length,
          textureCount: rec.resources.textures.length,
          lightCount: rec.resources.lights.length,
          particleSystemCount: rec.resources.particleSystems.length,
          colliderCount: rec.colliderCount,
          disposableCount: rec.resources.disposables.length,
        };
        byChunk[id] = entry;
        totalRootNodes += entry.rootNodeCount;
        totalMeshes += entry.meshCount;
        totalMaterials += entry.materialCount;
        totalTextures += entry.textureCount;
        totalLights += entry.lightCount;
        totalParticleSystems += entry.particleSystemCount;
        totalColliders += entry.colliderCount;
      }

      return {
        loadedChunkIds,
        loadedChunkCount: loadedChunkIds.length,
        totalRootNodes,
        totalMeshes,
        totalMaterials,
        totalTextures,
        totalLights,
        totalParticleSystems,
        totalColliders,
        byChunk,
      };
    },

    async retryLoad(chunkId: string, token?: CancellationToken): Promise<void> {
      if (disposed) {
        return;
      }
      const existing = records.get(chunkId);
      if (existing && existing.status === 'failed') {
        records.delete(chunkId);
      }
      await requestLoad(chunkId, token ?? createCancellationToken());
    },

    setChunkBuilder(chunkId: string, builder: ChunkSceneBuilder | null): void {
      if (builder) {
        builders.set(chunkId, builder);
      } else {
        builders.delete(chunkId);
      }
    },

    injectFailure(chunkId: string, reason: string | null): void {
      if (reason === null) {
        injectedFailures.delete(chunkId);
      } else {
        injectedFailures.set(chunkId, reason);
      }
    },

    setAsyncYieldMs(delayMs: number): void {
      asyncYieldMs = Number.isFinite(delayMs) && delayMs > 0 ? delayMs : 0;
    },

    getFailureReason(chunkId: string): string | null {
      return records.get(chunkId)?.errorReason ?? null;
    },

    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      for (const id of [...records.keys()]) {
        const rec = records.get(id);
        if (!rec) continue;
        nextGeneration(id);
        rec.activeToken?.cancel('chunk-manager-disposed');
        rec.activeToken = null;
        if (rec.collidersRegistered) {
          physics.unregisterChunkColliders(id);
          rec.collidersRegistered = false;
        }
        disposeTrackedResources(rec.resources);
        records.delete(id);
      }
      builders.clear();
      injectedFailures.clear();
      latestGeneration.clear();
    },
  };
}
