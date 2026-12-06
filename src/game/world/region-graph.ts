import type { EventQueue } from '../../core/events/game-events';
import type { Vec3 } from '../../core/physics/physics-port';
import {
  createCancellationToken,
  type CancellationToken,
  type ChunkLoadPort,
  type ChunkLoadStatus,
} from '../../core/world/chunk-port';
import {
  EXPECTED_CHUNK_IDS,
  EXPECTED_SHORTCUT_IDS,
  EXPECTED_SHRINE_IDS,
  loadValidatedData,
  type RegionCatalog,
  type RegionChunkDefinition,
} from '../../data';

export const SEAM_HYSTERESIS_M = 1.0;
export const SAFE_BORDER_INSET_M = 0.25;
export const SEAM_OVERLAP_EPS_M = 0.05;
export const CRYPT_ELEVATION_THRESHOLD_Y_M = -1.8;

export interface SafeBoundaryResult {
  readonly blocked: boolean;
  readonly targetChunkId: string;
  readonly clampedPos: Vec3;
  readonly reason: 'ok' | 'chunk-failed' | 'chunk-not-ready' | 'out-of-world';
}

export interface RegionConnectivityReport {
  readonly ok: boolean;
  readonly issues: readonly string[];
  readonly physicalSeams: readonly (readonly [string, string])[];
}

export interface RegionGraph {
  readonly regionId: string;
  readonly regionName: string;
  readonly initialSpawnShrineId: string;
  getChunk(chunkId: string): RegionChunkDefinition | null;
  getAllChunks(): readonly RegionChunkDefinition[];
  resolveChunkAtPosition(pos: Vec3, currentChunkId?: string | null): string;
  getDesiredResidentChunkIds(activeChunkId: string): readonly string[];
  areChunksAdjacent(a: string, b: string): boolean;
  evaluateSafeBoundary(
    fromChunkId: string,
    desiredPos: Vec3,
    getStatus: (chunkId: string) => ChunkLoadStatus,
  ): SafeBoundaryResult;
}

function isInsideBounds(pos: Vec3, chunk: RegionChunkDefinition, marginM = 0): boolean {
  return (
    pos.x >= chunk.boundsMin.x - marginM &&
    pos.x <= chunk.boundsMax.x + marginM &&
    pos.y >= chunk.boundsMin.y - marginM &&
    pos.y <= chunk.boundsMax.y + marginM &&
    pos.z >= chunk.boundsMin.z - marginM &&
    pos.z <= chunk.boundsMax.z + marginM
  );
}

function isInsideBoundsXZ(pos: Vec3, chunk: RegionChunkDefinition, marginM = 0): boolean {
  return (
    pos.x >= chunk.boundsMin.x - marginM &&
    pos.x <= chunk.boundsMax.x + marginM &&
    pos.z >= chunk.boundsMin.z - marginM &&
    pos.z <= chunk.boundsMax.z + marginM
  );
}

function clampPosToChunk(pos: Vec3, chunk: RegionChunkDefinition, insetM: number): Vec3 {
  const safeInsetX = Math.min(insetM, (chunk.boundsMax.x - chunk.boundsMin.x) * 0.25);
  const safeInsetZ = Math.min(insetM, (chunk.boundsMax.z - chunk.boundsMin.z) * 0.25);
  return {
    x: Math.max(chunk.boundsMin.x + safeInsetX, Math.min(chunk.boundsMax.x - safeInsetX, pos.x)),
    y: Math.max(chunk.boundsMin.y, Math.min(chunk.boundsMax.y, pos.y)),
    z: Math.max(chunk.boundsMin.z + safeInsetZ, Math.min(chunk.boundsMax.z - safeInsetZ, pos.z)),
  };
}

function distanceToChunkAabb(pos: Vec3, chunk: RegionChunkDefinition): number {
  const dx =
    pos.x < chunk.boundsMin.x
      ? chunk.boundsMin.x - pos.x
      : pos.x > chunk.boundsMax.x
        ? pos.x - chunk.boundsMax.x
        : 0;
  const dy =
    pos.y < chunk.boundsMin.y
      ? chunk.boundsMin.y - pos.y
      : pos.y > chunk.boundsMax.y
        ? pos.y - chunk.boundsMax.y
        : 0;
  const dz =
    pos.z < chunk.boundsMin.z
      ? chunk.boundsMin.z - pos.z
      : pos.z > chunk.boundsMax.z
        ? pos.z - chunk.boundsMax.z
        : 0;
  return Math.hypot(dx, dy, dz);
}

function chunksSharePhysicalSeam(a: RegionChunkDefinition, b: RegionChunkDefinition): boolean {
  const xOverlap = Math.min(a.boundsMax.x, b.boundsMax.x) - Math.max(a.boundsMin.x, b.boundsMin.x);
  const yOverlap = Math.min(a.boundsMax.y, b.boundsMax.y) - Math.max(a.boundsMin.y, b.boundsMin.y);
  const zOverlap = Math.min(a.boundsMax.z, b.boundsMax.z) - Math.max(a.boundsMin.z, b.boundsMin.z);

  if (
    xOverlap < -SEAM_OVERLAP_EPS_M ||
    yOverlap < -SEAM_OVERLAP_EPS_M ||
    zOverlap < -SEAM_OVERLAP_EPS_M
  ) {
    return false;
  }

  // At least two axes must overlap meaningfully (face contact) or touch on a boundary plane
  const meaningfulAxes =
    (xOverlap > SEAM_OVERLAP_EPS_M ? 1 : 0) +
    (yOverlap > SEAM_OVERLAP_EPS_M ? 1 : 0) +
    (zOverlap > SEAM_OVERLAP_EPS_M ? 1 : 0);
  return meaningfulAxes >= 2;
}

export function createRegionGraph(explicitCatalog?: RegionCatalog): RegionGraph {
  const catalog = explicitCatalog ?? loadValidatedData().bundle.region;
  const chunkMap = new Map<string, RegionChunkDefinition>();
  for (const chunk of catalog.chunks) {
    chunkMap.set(chunk.id, chunk);
  }

  function pickBestOverlappingChunk(
    matches: readonly RegionChunkDefinition[],
    pos: Vec3,
    preferredId?: string | null,
  ): RegionChunkDefinition | null {
    if (matches.length === 0) {
      return null;
    }
    if (matches.length === 1) {
      return matches[0] ?? null;
    }

    const preferDungeon = pos.y < CRYPT_ELEVATION_THRESHOLD_Y_M;
    const elevationFiltered = matches.filter((c) =>
      preferDungeon ? c.kind === 'dungeon' : c.kind !== 'dungeon',
    );
    const pool = elevationFiltered.length > 0 ? elevationFiltered : matches;

    if (preferredId) {
      const preferred = pool.find((c) => c.id === preferredId);
      if (preferred) {
        return preferred;
      }
    }
    return pool[0] ?? null;
  }

  function resolveRawChunk(pos: Vec3, preferredId?: string | null): string | null {
    const inside3D = catalog.chunks.filter((c) => isInsideBounds(pos, c, 0));
    const best3D = pickBestOverlappingChunk(inside3D, pos, preferredId);
    if (best3D) {
      return best3D.id;
    }

    const insideXZ = catalog.chunks.filter((c) => isInsideBoundsXZ(pos, c, 0));
    const bestXZ = pickBestOverlappingChunk(insideXZ, pos, preferredId);
    return bestXZ ? bestXZ.id : null;
  }

  return {
    regionId: catalog.id,
    regionName: catalog.name,
    initialSpawnShrineId: catalog.initialSpawnShrineId,

    getChunk(chunkId: string): RegionChunkDefinition | null {
      return chunkMap.get(chunkId) ?? null;
    },

    getAllChunks(): readonly RegionChunkDefinition[] {
      return catalog.chunks;
    },

    resolveChunkAtPosition(pos: Vec3, currentChunkId?: string | null): string {
      if (currentChunkId) {
        const curr = chunkMap.get(currentChunkId);
        if (curr && isInsideBounds(pos, curr, SEAM_HYSTERESIS_M)) {
          return curr.id;
        }
      }

      const raw = resolveRawChunk(pos, currentChunkId);
      if (raw !== null) {
        return raw;
      }

      let nearest = catalog.chunks[0];
      let nearestDist = Number.POSITIVE_INFINITY;
      for (const chunk of catalog.chunks) {
        const d = distanceToChunkAabb(pos, chunk);
        if (d < nearestDist) {
          nearestDist = d;
          nearest = chunk;
        }
      }
      if (!nearest) {
        throw new Error('RegionCatalog contains zero chunks.');
      }
      return nearest.id;
    },

    getDesiredResidentChunkIds(activeChunkId: string): readonly string[] {
      const chunk = chunkMap.get(activeChunkId);
      if (!chunk) {
        return [];
      }
      const seen = new Set<string>([chunk.id]);
      const result: string[] = [chunk.id];
      for (const neighborId of chunk.connectedChunkIds) {
        if (chunkMap.has(neighborId) && !seen.has(neighborId)) {
          seen.add(neighborId);
          result.push(neighborId);
        }
      }
      return result;
    },

    areChunksAdjacent(a: string, b: string): boolean {
      if (a === b) return false;
      const chunkA = chunkMap.get(a);
      const chunkB = chunkMap.get(b);
      if (!chunkA || !chunkB) {
        return false;
      }
      return chunkA.connectedChunkIds.includes(b) && chunkB.connectedChunkIds.includes(a);
    },

    evaluateSafeBoundary(
      fromChunkId: string,
      desiredPos: Vec3,
      getStatus: (chunkId: string) => ChunkLoadStatus,
    ): SafeBoundaryResult {
      const fromChunk = chunkMap.get(fromChunkId);
      if (!fromChunk) {
        return {
          blocked: true,
          targetChunkId: fromChunkId,
          clampedPos: { ...desiredPos },
          reason: 'out-of-world',
        };
      }

      if (isInsideBounds(desiredPos, fromChunk, 0)) {
        return {
          blocked: false,
          targetChunkId: fromChunkId,
          clampedPos: { ...desiredPos },
          reason: 'ok',
        };
      }

      const targetChunkId = resolveRawChunk(desiredPos, null);
      if (targetChunkId === null) {
        return {
          blocked: true,
          targetChunkId: fromChunkId,
          clampedPos: clampPosToChunk(desiredPos, fromChunk, SAFE_BORDER_INSET_M),
          reason: 'out-of-world',
        };
      }

      if (targetChunkId === fromChunkId) {
        return {
          blocked: false,
          targetChunkId: fromChunkId,
          clampedPos: { ...desiredPos },
          reason: 'ok',
        };
      }

      const status = getStatus(targetChunkId);
      if (status !== 'ready') {
        return {
          blocked: true,
          targetChunkId,
          clampedPos: clampPosToChunk(desiredPos, fromChunk, SAFE_BORDER_INSET_M),
          reason: status === 'failed' ? 'chunk-failed' : 'chunk-not-ready',
        };
      }

      return {
        blocked: false,
        targetChunkId,
        clampedPos: { ...desiredPos },
        reason: 'ok',
      };
    },
  };
}

export function validateRegionConnectivity(catalog: RegionCatalog): RegionConnectivityReport {
  const issues: string[] = [];
  const chunkMap = new Map<string, RegionChunkDefinition>();
  for (const chunk of catalog.chunks) {
    chunkMap.set(chunk.id, chunk);
  }

  for (const expectedId of EXPECTED_CHUNK_IDS) {
    if (!chunkMap.has(expectedId)) {
      issues.push(`Missing required chunk "${expectedId}".`);
    }
  }
  for (const expectedShrine of EXPECTED_SHRINE_IDS) {
    if (!catalog.shrines.some((s) => s.id === expectedShrine)) {
      issues.push(`Missing required shrine "${expectedShrine}".`);
    }
  }
  for (const expectedShortcut of EXPECTED_SHORTCUT_IDS) {
    if (!catalog.shortcuts.some((s) => s.id === expectedShortcut)) {
      issues.push(`Missing required shortcut "${expectedShortcut}".`);
    }
  }

  // Symmetric chunk connections
  for (const chunk of catalog.chunks) {
    for (const neighborId of chunk.connectedChunkIds) {
      const neighbor = chunkMap.get(neighborId);
      if (!neighbor) {
        issues.push(`Chunk "${chunk.id}" references unknown connectedChunkId "${neighborId}".`);
        continue;
      }
      if (!neighbor.connectedChunkIds.includes(chunk.id)) {
        issues.push(
          `Asymmetric chunk connection: "${chunk.id}" -> "${neighborId}" missing reverse link.`,
        );
      }
    }
  }

  // Build nav lookup and detect physical seams
  const navById = new Map<string, (typeof catalog.navNodes)[number]>();
  for (const node of catalog.navNodes) {
    navById.set(node.id, node);
  }

  const physicalSeams: Array<readonly [string, string]> = [];
  for (let i = 0; i < catalog.chunks.length; i += 1) {
    for (let j = i + 1; j < catalog.chunks.length; j += 1) {
      const a = catalog.chunks[i];
      const b = catalog.chunks[j];
      if (!a || !b) continue;
      // Only check declared connected pairs; non-connected overlapping boxes (e.g., surface over underground crypt) are not seams
      const declaredConnected =
        a.connectedChunkIds.includes(b.id) && b.connectedChunkIds.includes(a.id);
      if (!declaredConnected || !chunksSharePhysicalSeam(a, b)) {
        continue;
      }
      physicalSeams.push([a.id, b.id]);

      const hasCrossBoundaryNavEdge = catalog.navNodes.some((node) => {
        if (node.chunkId !== a.id && node.chunkId !== b.id) return false;
        const otherChunkId = node.chunkId === a.id ? b.id : a.id;
        return node.neighborIds.some((nid) => {
          const target = navById.get(nid);
          return target !== undefined && target.chunkId === otherChunkId;
        });
      });

      if (!hasCrossBoundaryNavEdge) {
        issues.push(
          `Physical seam "${a.id}" <-> "${b.id}" lacks a connected NavNode edge across the boundary.`,
        );
      }
    }
  }

  // Verify all chunks are reachable across navNodes from the first chunk
  if (catalog.navNodes.length > 0) {
    const visitedNodes = new Set<string>();
    const reachableChunks = new Set<string>();
    const queue: string[] = [catalog.navNodes[0]!.id];
    visitedNodes.add(catalog.navNodes[0]!.id);

    while (queue.length > 0) {
      const currentId = queue.shift()!;
      const node = navById.get(currentId);
      if (!node) continue;
      reachableChunks.add(node.chunkId);
      for (const nid of node.neighborIds) {
        if (!visitedNodes.has(nid) && navById.has(nid)) {
          visitedNodes.add(nid);
          queue.push(nid);
        }
      }
    }

    for (const chunk of catalog.chunks) {
      if (!reachableChunks.has(chunk.id)) {
        issues.push(`Chunk "${chunk.id}" is unreachable via NavNode graph.`);
      }
    }
  }

  // Validate shrines, shortcuts, spawns, and bossArena lie inside declared chunk bounds
  for (const shrine of catalog.shrines) {
    const chunk = chunkMap.get(shrine.chunkId);
    if (!chunk || !isInsideBounds(shrine.position, chunk, 0.01)) {
      issues.push(`Shrine "${shrine.id}" lies outside chunk "${shrine.chunkId}" bounds.`);
    }
  }
  for (const shortcut of catalog.shortcuts) {
    const chunk = chunkMap.get(shortcut.chunkId);
    if (!chunk || !isInsideBounds(shortcut.position, chunk, 0.01)) {
      issues.push(`Shortcut "${shortcut.id}" lies outside chunk "${shortcut.chunkId}" bounds.`);
    }
  }
  for (const spawn of catalog.spawns) {
    const chunk = chunkMap.get(spawn.chunkId);
    if (!chunk || !isInsideBounds(spawn.position, chunk, 0.01)) {
      issues.push(`Spawn "${spawn.id}" lies outside chunk "${spawn.chunkId}" bounds.`);
    }
  }
  for (const chunk of catalog.chunks) {
    if (chunk.bossArena) {
      if (!isInsideBounds(chunk.bossArena.center, chunk, 0.01)) {
        issues.push(`Boss arena center lies outside chunk "${chunk.id}" bounds.`);
      }
      if (!isInsideBounds(chunk.bossArena.recoveryDropSafePoint, chunk, 0.01)) {
        issues.push(`Boss recoveryDropSafePoint lies outside chunk "${chunk.id}" bounds.`);
      }
    }
  }

  return {
    ok: issues.length === 0,
    issues,
    physicalSeams,
  };
}

// ---------- Region Streaming Coordinator ----------

export interface RegionStreamingCoordinatorOptions {
  readonly graph: RegionGraph;
  readonly chunkPort: ChunkLoadPort;
  readonly eventQueue?: EventQueue;
  readonly initialChunkId?: string;
}

export interface RegionStreamingSnapshot {
  readonly activeChunkId: string;
  readonly desiredResidentChunkIds: readonly string[];
  readonly inFlightChunkIds: readonly string[];
  readonly failedChunkIds: readonly string[];
}

export interface RegionStreamingCoordinator {
  syncForPosition(pos: Vec3, tick: number): string;
  setActiveChunk(chunkId: string, tick: number): void;
  retryChunk(chunkId: string, tick: number): boolean;
  cancelAll(): void;
  dispose(): void;
  getSnapshot(): RegionStreamingSnapshot;
}

export function createRegionStreamingCoordinator(
  options: RegionStreamingCoordinatorOptions,
): RegionStreamingCoordinator {
  const { graph, chunkPort, eventQueue } = options;
  const fallbackChunkId = graph.getAllChunks()[0]?.id ?? 'hub-last-hearth';
  let activeChunkId = options.initialChunkId ?? fallbackChunkId;
  let desiredResidentIds: string[] = [...graph.getDesiredResidentChunkIds(activeChunkId)];
  let latestTick = 0;
  let disposed = false;

  const inFlightTokens = new Map<string, CancellationToken>();

  function issueLoad(chunkId: string): void {
    if (disposed || inFlightTokens.has(chunkId)) {
      return;
    }
    const status = chunkPort.getStatus(chunkId);
    if (status === 'ready' || status === 'loading') {
      return;
    }

    const token = createCancellationToken();
    inFlightTokens.set(chunkId, token);

    void chunkPort
      .requestLoad(chunkId, token)
      .then(() => {
        if (inFlightTokens.get(chunkId) === token) {
          inFlightTokens.delete(chunkId);
        }
        if (disposed || token.cancelled) {
          return;
        }
        const finalStatus = chunkPort.getStatus(chunkId);
        if (finalStatus === 'failed') {
          eventQueue?.push({
            type: 'ChunkLoadFailed',
            tick: latestTick,
            chunkId,
            reason: `Chunk load failed for ${chunkId}`,
          });
          return;
        }
        if (finalStatus === 'ready' && desiredResidentIds.includes(chunkId)) {
          eventQueue?.push({
            type: 'ChunkLoaded',
            tick: latestTick,
            chunkId,
          });
        }
      })
      .catch((err: unknown) => {
        if (inFlightTokens.get(chunkId) === token) {
          inFlightTokens.delete(chunkId);
        }
        if (disposed || token.cancelled) {
          return;
        }
        const reason = err instanceof Error ? err.message : String(err);
        eventQueue?.push({
          type: 'ChunkLoadFailed',
          tick: latestTick,
          chunkId,
          reason,
        });
      });
  }

  function syncResidentSet(nextActiveChunkId: string, tick: number): void {
    if (disposed) {
      return;
    }
    latestTick = tick;
    activeChunkId = nextActiveChunkId;
    desiredResidentIds = [...graph.getDesiredResidentChunkIds(activeChunkId)];
    const desiredSet = new Set(desiredResidentIds);

    // Cancel and unload non-resident chunks
    for (const [id, token] of Array.from(inFlightTokens.entries())) {
      if (!desiredSet.has(id)) {
        token.cancel(`Chunk ${id} left resident set for ${activeChunkId}`);
        inFlightTokens.delete(id);
      }
    }

    for (const chunk of graph.getAllChunks()) {
      if (!desiredSet.has(chunk.id)) {
        const st = chunkPort.getStatus(chunk.id);
        if (st !== 'unloaded') {
          chunkPort.unload(chunk.id);
        }
      }
    }

    // Request load for desired resident chunks (active chunk first)
    for (const id of desiredResidentIds) {
      if (chunkPort.getStatus(id) === 'unloaded') {
        issueLoad(id);
      }
    }
  }

  // Issue initial resident loads
  syncResidentSet(activeChunkId, 0);

  return {
    syncForPosition(pos: Vec3, tick: number): string {
      if (disposed) {
        return activeChunkId;
      }
      latestTick = tick;
      const resolved = graph.resolveChunkAtPosition(pos, activeChunkId);
      if (resolved !== activeChunkId) {
        syncResidentSet(resolved, tick);
      }
      return activeChunkId;
    },

    setActiveChunk(chunkId: string, tick: number): void {
      if (disposed || !graph.getChunk(chunkId)) {
        return;
      }
      syncResidentSet(chunkId, tick);
    },

    retryChunk(chunkId: string, tick: number): boolean {
      if (disposed || !desiredResidentIds.includes(chunkId)) {
        return false;
      }
      latestTick = tick;
      const status = chunkPort.getStatus(chunkId);
      if (status !== 'failed' && status !== 'unloaded') {
        return false;
      }
      issueLoad(chunkId);
      return true;
    },

    cancelAll(): void {
      for (const token of inFlightTokens.values()) {
        token.cancel('Cancelled by streaming coordinator');
      }
      inFlightTokens.clear();
    },

    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      for (const token of inFlightTokens.values()) {
        token.cancel('Streaming coordinator disposed');
      }
      inFlightTokens.clear();
    },

    getSnapshot(): RegionStreamingSnapshot {
      const failedChunkIds: string[] = [];
      for (const id of desiredResidentIds) {
        if (chunkPort.getStatus(id) === 'failed') {
          failedChunkIds.push(id);
        }
      }
      return {
        activeChunkId,
        desiredResidentChunkIds: [...desiredResidentIds],
        inFlightChunkIds: [...inFlightTokens.keys()],
        failedChunkIds,
      };
    },
  };
}
