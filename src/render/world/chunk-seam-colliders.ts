import { CollisionMask, type StaticColliderDef, type Vec3 } from '../../core/physics/physics-port';
import type { RegionChunkDefinition, ShortcutDefinition } from '../../data';

export interface SeamAnchor {
  readonly id: string;
  readonly chunkA: string;
  readonly chunkB: string;
  readonly center: Vec3;
  readonly spanAxis: 'x' | 'z';
  readonly halfWidthM: number;
}

export const REGION_SEAM_ANCHORS: readonly SeamAnchor[] = [
  {
    id: 'seam-hearth-village',
    chunkA: 'hub-last-hearth',
    chunkB: 'subzone-village',
    center: { x: 16, y: 0, z: 2 },
    spanAxis: 'z',
    halfWidthM: 5,
  },
  {
    id: 'seam-village-woods',
    chunkA: 'subzone-village',
    chunkB: 'subzone-woods',
    center: { x: 56, y: 0, z: 0 },
    spanAxis: 'z',
    halfWidthM: 6,
  },
  {
    id: 'seam-woods-chapel',
    chunkA: 'subzone-woods',
    chunkB: 'subzone-chapel',
    center: { x: 76, y: 0, z: 30 },
    spanAxis: 'x',
    halfWidthM: 6,
  },
  {
    id: 'seam-chapel-crypt',
    chunkA: 'subzone-chapel',
    chunkB: 'dungeon-crypt',
    center: { x: 56, y: -2.4, z: 55 },
    spanAxis: 'z',
    halfWidthM: 7,
  },
  {
    id: 'seam-hearth-crypt',
    chunkA: 'hub-last-hearth',
    chunkB: 'dungeon-crypt',
    center: { x: 9, y: -2, z: 16 },
    spanAxis: 'x',
    halfWidthM: 5,
  },
];

const FLOOR_HALF_THICKNESS_M = 0.5;
const RAMP_THICKNESS_M = 0.8;
const WALL_HALF_THICKNESS_M = 0.4;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function makeFloorBox(
  id: string,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  topY: number,
): StaticColliderDef {
  const hx = Math.max(0.1, (maxX - minX) * 0.5);
  const hz = Math.max(0.1, (maxZ - minZ) * 0.5);
  return {
    id,
    kind: 'box',
    center: {
      x: (minX + maxX) * 0.5,
      y: topY - FLOOR_HALF_THICKNESS_M,
      z: (minZ + maxZ) * 0.5,
    },
    halfExtents: { x: hx, y: FLOOR_HALF_THICKNESS_M, z: hz },
    mask: CollisionMask.ENVIRONMENT,
  };
}

function makeWallBox(
  id: string,
  centerX: number,
  centerZ: number,
  hx: number,
  hz: number,
  bottomY: number,
  topY: number,
): StaticColliderDef {
  const hy = Math.max(0.5, (topY - bottomY) * 0.5);
  return {
    id,
    kind: 'box',
    center: {
      x: centerX,
      y: (bottomY + topY) * 0.5,
      z: centerZ,
    },
    halfExtents: { x: hx, y: hy, z: hz },
    mask: CollisionMask.ENVIRONMENT,
  };
}

/**
 * Builds an inclined ramp box whose top face aligns with `startPoint -> endPoint`
 * at exact Babylon left-handed `RotationYawPitchRoll(yaw, pitch, 0)` orientation.
 */
function makeRampBox(
  id: string,
  startPoint: Vec3,
  endPoint: Vec3,
  widthM: number,
  thicknessM = RAMP_THICKNESS_M,
): StaticColliderDef {
  const dx = endPoint.x - startPoint.x;
  const dz = endPoint.z - startPoint.z;
  const runM = Math.hypot(dx, dz);
  const dropY = startPoint.y - endPoint.y;
  const yawRad = Math.atan2(dx, dz);
  const pitchRad = Math.atan2(dropY, Math.max(1e-4, runM));
  const slopeLengthM = Math.hypot(runM, dropY);
  const halfT = thicknessM * 0.5;

  const sinPitch = Math.sin(pitchRad);
  const cosPitch = Math.cos(pitchRad);

  return {
    id,
    kind: 'box',
    center: {
      x: (startPoint.x + endPoint.x) * 0.5 - Math.sin(yawRad) * halfT * sinPitch,
      y: (startPoint.y + endPoint.y) * 0.5 - halfT * cosPitch,
      z: (startPoint.z + endPoint.z) * 0.5 - Math.cos(yawRad) * halfT * sinPitch,
    },
    halfExtents: {
      x: widthM * 0.5,
      y: halfT,
      z: slopeLengthM * 0.5,
    },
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
        makeWallBox(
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
        makeWallBox(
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

function buildGateCollider(shortcut: ShortcutDefinition): StaticColliderDef {
  if (shortcut.id === 'shortcut-village-gate') {
    return {
      id: shortcut.id,
      kind: 'box',
      center: { x: 16, y: 2.2, z: 2 },
      halfExtents: { x: WALL_HALF_THICKNESS_M, y: 2.5, z: 5.0 },
      isGate: true,
      mask: CollisionMask.ENVIRONMENT,
    };
  }
  if (shortcut.id === 'shortcut-chapel-bridge') {
    return {
      id: shortcut.id,
      kind: 'box',
      center: { x: 76, y: 2.2, z: 30 },
      halfExtents: { x: 6.0, y: 2.5, z: WALL_HALF_THICKNESS_M },
      isGate: true,
      mask: CollisionMask.ENVIRONMENT,
    };
  }
  // shortcut-crypt-lift
  return {
    id: shortcut.id,
    kind: 'box',
    center: { x: 9, y: -1.8, z: 20 },
    halfExtents: { x: 5.0, y: 3.0, z: WALL_HALF_THICKNESS_M },
    isGate: true,
    mask: CollisionMask.ENVIRONMENT,
  };
}

/**
 * Samples deterministic walkable elevation `y` inside a given chunk so all
 * connected chunk seams share `0.00m` height gap.
 */
export function sampleChunkGroundY(chunkId: string, x: number, z: number): number {
  if (chunkId === 'subzone-village' || chunkId === 'subzone-woods') {
    return 0;
  }

  if (chunkId === 'hub-last-hearth') {
    if (x >= 4 && x <= 14 && z >= 8 && z <= 16) {
      const t = clamp01((z - 8) / 8);
      return -2.0 * t;
    }
    return 0;
  }

  if (chunkId === 'subzone-chapel') {
    if (x >= 56 && x <= 68 && z >= 48 && z <= 62) {
      const t = clamp01((68 - x) / 12);
      return -2.4 * t;
    }
    return 0;
  }

  if (chunkId === 'dungeon-crypt') {
    // Hub crypt-lift seam ramp: z=16 (y=-2.0) -> z=20 (y=-4.0)
    if (x >= 4 && x <= 14 && z >= 16 && z <= 20) {
      const t = clamp01((z - 16) / 4);
      return -2.0 - 2.0 * t;
    }
    // Chapel crypt-entry seam ramp: x=56 (y=-2.4) -> x=46 (y=-4.0)
    if (x >= 46 && x <= 56 && z >= 48 && z <= 62) {
      const t = clamp01((56 - x) / 10);
      return -2.4 - 1.6 * t;
    }
    // Lower boss hall & arena floor: y=-6.0
    if (x >= 2 && x <= 27 && z >= 42 && z <= 74) {
      return -6.0;
    }
    // North descent ramp into boss hall: z=34 (y=-4.0) -> z=42 (y=-6.0)
    if (x >= 2 && x <= 27 && z >= 34 && z <= 42) {
      const t = clamp01((z - 34) / 8);
      return -4.0 - 2.0 * t;
    }
    // East descent ramp into boss arena: x=35 (y=-4.0) -> x=27 (y=-6.0)
    if (x >= 27 && x <= 35 && z >= 42 && z <= 62) {
      const t = clamp01((35 - x) / 8);
      return -4.0 - 2.0 * t;
    }
    return -4.0;
  }

  return 0;
}

/**
 * Derives deterministic ground, ramp, perimeter wall (with seam openings), and
 * shortcut gate `StaticColliderDef[]` entries for any chunk in `region.json`.
 */
export function buildChunkBaselineColliders(
  chunk: RegionChunkDefinition,
  shortcuts: readonly ShortcutDefinition[] = [],
): readonly StaticColliderDef[] {
  const colliders: StaticColliderDef[] = [];
  const minX = chunk.boundsMin.x;
  const maxX = chunk.boundsMax.x;
  const minZ = chunk.boundsMin.z;
  const maxZ = chunk.boundsMax.z;

  if (chunk.id === 'hub-last-hearth') {
    colliders.push(
      makeFloorBox('hub-floor-west', minX, 4, minZ, maxZ, 0),
      makeFloorBox('hub-floor-east', 14, maxX, minZ, maxZ, 0),
      makeFloorBox('hub-floor-south', 4, 14, minZ, 8, 0),
      makeRampBox('hub-crypt-ramp', { x: 9, y: 0, z: 8 }, { x: 9, y: -2, z: 16 }, 10),
    );
    appendSplitBoundaryWalls(colliders, 'hub-wall-w', 'x', minX, minZ, maxZ, [], -2, 4);
    appendSplitBoundaryWalls(colliders, 'hub-wall-s', 'z', minZ, minX, maxX, [], -2, 4);
    appendSplitBoundaryWalls(
      colliders,
      'hub-wall-e',
      'x',
      maxX,
      minZ,
      maxZ,
      [{ min: -3, max: 7 }],
      -2,
      4,
    );
    appendSplitBoundaryWalls(
      colliders,
      'hub-wall-n',
      'z',
      maxZ,
      minX,
      maxX,
      [{ min: 4, max: 14 }],
      -3,
      4,
    );
  } else if (chunk.id === 'subzone-village') {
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
  } else if (chunk.id === 'dungeon-crypt') {
    colliders.push(
      makeFloorBox('crypt-upper-west-lift', minX, 4, minZ, 20, -4),
      makeFloorBox('crypt-upper-east-lift', 14, maxX, minZ, 20, -4),
      makeRampBox('crypt-lift-ramp', { x: 9, y: -2, z: 16 }, { x: 9, y: -4, z: 20 }, 10),
      makeFloorBox('crypt-upper-north-band', minX, 46, 20, 34, -4),
      makeFloorBox('crypt-upper-chapel-south', 46, maxX, 20, 48, -4),
      makeFloorBox('crypt-upper-chapel-north', 46, maxX, 62, maxZ, -4),
      makeRampBox('crypt-chapel-ramp', { x: 56, y: -2.4, z: 55 }, { x: 46, y: -4, z: 55 }, 14),
      makeFloorBox('crypt-upper-east', 35, 46, 34, maxZ, -4),
      makeFloorBox('crypt-upper-mid-ne', 27, 35, 34, 42, -4),
      makeFloorBox('crypt-upper-mid-se', 27, 35, 62, maxZ, -4),
      makeFloorBox('crypt-upper-west', minX, 2, 34, maxZ, -4),
      makeFloorBox('crypt-upper-arena-cap', 2, 27, 74, maxZ, -4),
      makeFloorBox('crypt-arena-floor', 2, 27, 42, 74, -6),
      makeRampBox(
        'crypt-hall-ramp-north',
        { x: 14.5, y: -4, z: 34 },
        { x: 14.5, y: -6, z: 42 },
        25,
      ),
      makeRampBox('crypt-hall-ramp-east', { x: 35, y: -4, z: 52 }, { x: 27, y: -6, z: 52 }, 20),
    );
    appendSplitBoundaryWalls(colliders, 'crypt-wall-w', 'x', minX, minZ, maxZ, [], -7, 2);
    appendSplitBoundaryWalls(colliders, 'crypt-wall-n', 'z', maxZ, minX, maxX, [], -7, 2);
    appendSplitBoundaryWalls(
      colliders,
      'crypt-wall-s',
      'z',
      minZ,
      minX,
      maxX,
      [{ min: 4, max: 14 }],
      -7,
      2,
    );
    appendSplitBoundaryWalls(
      colliders,
      'crypt-wall-e',
      'x',
      maxX,
      minZ,
      maxZ,
      [{ min: 48, max: 62 }],
      -7,
      2,
    );
  } else {
    colliders.push(makeFloorBox(`${chunk.id}-floor`, minX, maxX, minZ, maxZ, 0));
  }

  for (const shortcut of shortcuts) {
    if (shortcut.chunkId === chunk.id) {
      colliders.push(buildGateCollider(shortcut));
    }
  }

  return colliders;
}
