import { FIXED_DT_SEC } from '../../core/clock/simulation-clock';
import type { Vec3 } from '../../core/physics/physics-port';
import type { EnvironmentLosFn, WaypointGraph, WaypointNode } from './ai-port';

/**
 * Minimum ticks between path replans at 60 Hz: 12 ticks = 5 Hz (<= 5 Hz/enemy).
 */
export const MIN_REPLAN_INTERVAL_TICKS = 12;
export const DEFAULT_STUCK_WINDOW_TICKS = 30;
export const DEFAULT_UNSTUCK_STEER_TICKS = 36;
export const DEFAULT_WAYPOINT_ARRIVAL_RADIUS_M = 0.85;

export function buildWaypointGraph(nodes: readonly WaypointNode[]): WaypointGraph {
  const map = new Map<string, WaypointNode>();
  const list: WaypointNode[] = [];
  for (const node of nodes) {
    map.set(node.id, node);
    list.push(node);
  }
  return {
    nodes: map,
    nodeList: list,
  };
}

function distXZ(a: Vec3, b: Vec3): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

function dist3D(a: Vec3, b: Vec3): number {
  return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
}

export function hasClearLineOfSight(
  from: Vec3,
  to: Vec3,
  raycast?: EnvironmentLosFn,
  eyeHeightM = 1.0,
): boolean {
  if (!raycast) {
    return true;
  }
  const origin: Vec3 = { x: from.x, y: from.y + eyeHeightM, z: from.z };
  const target: Vec3 = { x: to.x, y: to.y + eyeHeightM, z: to.z };
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const dz = target.z - origin.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist <= 0.15) {
    return true;
  }
  const res = raycast(origin, { x: dx / dist, y: dy / dist, z: dz / dist }, dist);
  if (!res.hit) {
    return true;
  }
  return res.distanceM >= dist - 0.18;
}

export function findNearestWaypoint(
  graph: WaypointGraph,
  pos: Vec3,
  agentRadiusM = 0.38,
): WaypointNode | null {
  let bestClear: WaypointNode | null = null;
  let bestClearDist = Number.POSITIVE_INFINITY;
  let bestAny: WaypointNode | null = null;
  let bestAnyDist = Number.POSITIVE_INFINITY;

  for (const node of graph.nodeList) {
    const d = dist3D(pos, node.position);
    if (d < bestAnyDist || (Math.abs(d - bestAnyDist) < 1e-6 && bestAny && node.id < bestAny.id)) {
      bestAnyDist = d;
      bestAny = node;
    }
    if (
      node.clearanceRadiusM >= agentRadiusM &&
      (d < bestClearDist ||
        (Math.abs(d - bestClearDist) < 1e-6 && bestClear && node.id < bestClear.id))
    ) {
      bestClearDist = d;
      bestClear = node;
    }
  }

  return bestClear ?? bestAny;
}

/**
 * Deterministic A* shortest-path over authored WaypointGraph.
 */
export function findShortestPath(
  graph: WaypointGraph,
  startId: string,
  goalId: string,
  agentRadiusM = 0.38,
): readonly WaypointNode[] {
  const startNode = graph.nodes.get(startId);
  const goalNode = graph.nodes.get(goalId);
  if (!startNode || !goalNode) {
    return [];
  }
  if (startId === goalId) {
    return [startNode];
  }

  const openSet = new Set<string>([startId]);
  const cameFrom = new Map<string, string>();
  const gScore = new Map<string, number>([[startId, 0]]);
  const fScore = new Map<string, number>([
    [startId, dist3D(startNode.position, goalNode.position)],
  ]);

  while (openSet.size > 0) {
    let currentId: string | null = null;
    let currentF = Number.POSITIVE_INFINITY;

    for (const candidateId of openSet) {
      const f = fScore.get(candidateId) ?? Number.POSITIVE_INFINITY;
      if (
        f < currentF ||
        (Math.abs(f - currentF) < 1e-6 && currentId !== null && candidateId < currentId)
      ) {
        currentF = f;
        currentId = candidateId;
      }
    }

    if (currentId === null) {
      break;
    }

    if (currentId === goalId) {
      const path: WaypointNode[] = [];
      let cursor: string | undefined = currentId;
      while (cursor !== undefined) {
        const node = graph.nodes.get(cursor);
        if (node) {
          path.push(node);
        }
        cursor = cameFrom.get(cursor);
      }
      path.reverse();
      return path;
    }

    openSet.delete(currentId);
    const currentNode = graph.nodes.get(currentId);
    if (!currentNode) {
      continue;
    }

    const currentG = gScore.get(currentId) ?? Number.POSITIVE_INFINITY;

    for (const neighborId of currentNode.neighborIds) {
      const neighbor = graph.nodes.get(neighborId);
      if (!neighbor) {
        continue;
      }
      const clearancePenalty = neighbor.clearanceRadiusM < agentRadiusM ? 50 : 0;
      const stepCost = dist3D(currentNode.position, neighbor.position) + clearancePenalty;
      const tentativeG = currentG + stepCost;
      const prevG = gScore.get(neighborId) ?? Number.POSITIVE_INFINITY;

      if (tentativeG < prevG) {
        cameFrom.set(neighborId, currentId);
        gScore.set(neighborId, tentativeG);
        fScore.set(neighborId, tentativeG + dist3D(neighbor.position, goalNode.position));
        openSet.add(neighborId);
      }
    }
  }

  return [];
}

export interface EnemyNavigatorOptions {
  readonly graph?: WaypointGraph;
  readonly agentRadiusM?: number;
  readonly replanIntervalTicks?: number;
  readonly waypointArrivalRadiusM?: number;
}

export interface NavigationSteerResult {
  readonly desiredVelocity: Vec3;
  readonly steeringTarget: Vec3;
  readonly lastReplanTick: number;
  readonly replanCount: number;
  readonly stuckTicks: number;
  readonly unstuckActive: boolean;
}

export interface EnemyNavigator {
  computeSteering(
    tick: number,
    currentPos: Vec3,
    goalPos: Vec3,
    speedMps: number,
    raycast?: EnvironmentLosFn,
  ): NavigationSteerResult;
  reset(): void;
  getLastReplanTick(): number;
  getReplanCount(): number;
  getStuckTicks(): number;
}

export function createEnemyNavigator(options: EnemyNavigatorOptions = {}): EnemyNavigator {
  const graph = options.graph;
  const agentRadiusM = options.agentRadiusM ?? 0.38;
  // Strictly enforce >= 12 ticks (<= 5 Hz at 60 Hz)
  const replanIntervalTicks = Math.max(
    MIN_REPLAN_INTERVAL_TICKS,
    Math.ceil(options.replanIntervalTicks ?? MIN_REPLAN_INTERVAL_TICKS),
  );
  const arrivalRadiusM = options.waypointArrivalRadiusM ?? DEFAULT_WAYPOINT_ARRIVAL_RADIUS_M;

  let lastReplanTick = Number.NEGATIVE_INFINITY;
  let replanCount = 0;
  let cachedPath: WaypointNode[] = [];
  let pathIndex = 0;
  let lastPlannedGoal: Vec3 | null = null;

  let stuckWindowAnchorPos: Vec3 | null = null;
  let stuckWindowTicks = 0;
  let totalStuckTicks = 0;
  let unstuckRemainingTicks = 0;
  let unstuckSideSign: 1 | -1 = 1;

  function reset(): void {
    lastReplanTick = Number.NEGATIVE_INFINITY;
    cachedPath = [];
    pathIndex = 0;
    lastPlannedGoal = null;
    stuckWindowAnchorPos = null;
    stuckWindowTicks = 0;
    totalStuckTicks = 0;
    unstuckRemainingTicks = 0;
  }

  function updateStuckDetector(currentPos: Vec3, speedMps: number): void {
    if (speedMps <= 0.05) {
      stuckWindowAnchorPos = { ...currentPos };
      stuckWindowTicks = 0;
      totalStuckTicks = 0;
      unstuckRemainingTicks = 0;
      return;
    }

    if (unstuckRemainingTicks > 0) {
      unstuckRemainingTicks -= 1;
    }

    if (!stuckWindowAnchorPos) {
      stuckWindowAnchorPos = { ...currentPos };
      stuckWindowTicks = 0;
      return;
    }

    stuckWindowTicks += 1;
    const movedM = distXZ(stuckWindowAnchorPos, currentPos);

    if (movedM >= 0.12) {
      stuckWindowAnchorPos = { ...currentPos };
      stuckWindowTicks = 0;
      totalStuckTicks = 0;
      return;
    }

    if (stuckWindowTicks >= DEFAULT_STUCK_WINDOW_TICKS) {
      const minExpectedProgress = Math.max(
        0.05,
        speedMps * FIXED_DT_SEC * DEFAULT_STUCK_WINDOW_TICKS * 0.08,
      );
      if (movedM < minExpectedProgress) {
        totalStuckTicks += stuckWindowTicks;
        unstuckRemainingTicks = DEFAULT_UNSTUCK_STEER_TICKS;
        unstuckSideSign = unstuckSideSign === 1 ? -1 : 1;
        // Force advance waypoint if stuck trying to reach the current waypoint
        if (pathIndex + 1 < cachedPath.length) {
          pathIndex += 1;
        }
      }
      stuckWindowAnchorPos = { ...currentPos };
      stuckWindowTicks = 0;
    }
  }

  return {
    computeSteering(
      tick: number,
      currentPos: Vec3,
      goalPos: Vec3,
      speedMps: number,
      raycast?: EnvironmentLosFn,
    ): NavigationSteerResult {
      if (speedMps <= 0) {
        updateStuckDetector(currentPos, 0);
        return {
          desiredVelocity: { x: 0, y: 0, z: 0 },
          steeringTarget: { ...goalPos },
          lastReplanTick,
          replanCount,
          stuckTicks: totalStuckTicks,
          unstuckActive: false,
        };
      }

      updateStuckDetector(currentPos, speedMps);

      const directLos = hasClearLineOfSight(currentPos, goalPos, raycast);
      let steeringTarget: Vec3 = goalPos;

      if (!directLos && graph && graph.nodeList.length > 0) {
        const goalShifted = !lastPlannedGoal || dist3D(lastPlannedGoal, goalPos) > 1.2;
        const canReplan =
          tick - lastReplanTick >= replanIntervalTicks &&
          (cachedPath.length === 0 || pathIndex >= cachedPath.length || goalShifted);

        if (canReplan) {
          const startNode = findNearestWaypoint(graph, currentPos, agentRadiusM);
          const goalNode = findNearestWaypoint(graph, goalPos, agentRadiusM);
          if (startNode && goalNode) {
            cachedPath = [...findShortestPath(graph, startNode.id, goalNode.id, agentRadiusM)];
            pathIndex = 0;
            // Skip start node if we are already close to it and have LOS to node 1
            if (cachedPath.length > 1) {
              const first = cachedPath[0];
              const second = cachedPath[1];
              if (
                first &&
                second &&
                (distXZ(currentPos, first.position) <= arrivalRadiusM ||
                  hasClearLineOfSight(currentPos, second.position, raycast))
              ) {
                pathIndex = 1;
              }
            }
          } else {
            cachedPath = [];
            pathIndex = 0;
          }
          lastReplanTick = tick;
          replanCount += 1;
          lastPlannedGoal = { ...goalPos };
        }

        // Advance along cached path when reaching nodes or acquiring LOS to later nodes
        while (pathIndex < cachedPath.length) {
          const wp = cachedPath[pathIndex];
          if (!wp) break;
          if (distXZ(currentPos, wp.position) <= arrivalRadiusM) {
            pathIndex += 1;
          } else {
            break;
          }
        }

        const currentWp = cachedPath[pathIndex];
        if (currentWp) {
          steeringTarget = currentWp.position;
        }
      } else if (directLos) {
        cachedPath = [];
        pathIndex = 0;
      }

      const dx = steeringTarget.x - currentPos.x;
      const dz = steeringTarget.z - currentPos.z;
      const dist = Math.hypot(dx, dz);

      if (dist <= 1e-4) {
        return {
          desiredVelocity: { x: 0, y: 0, z: 0 },
          steeringTarget,
          lastReplanTick,
          replanCount,
          stuckTicks: totalStuckTicks,
          unstuckActive: unstuckRemainingTicks > 0,
        };
      }

      let dirX = dx / dist;
      let dirZ = dz / dist;

      if (unstuckRemainingTicks > 0) {
        // Blend tangential sideways slide (75% lateral + 25% forward) to clear snag within < 3s
        const perpX = -dirZ * unstuckSideSign;
        const perpZ = dirX * unstuckSideSign;
        const blendX = dirX * 0.25 + perpX * 0.95;
        const blendZ = dirZ * 0.25 + perpZ * 0.95;
        const blendLen = Math.hypot(blendX, blendZ);
        if (blendLen > 1e-4) {
          dirX = blendX / blendLen;
          dirZ = blendZ / blendLen;
        }
      }

      return {
        desiredVelocity: {
          x: dirX * speedMps,
          y: 0,
          z: dirZ * speedMps,
        },
        steeringTarget,
        lastReplanTick,
        replanCount,
        stuckTicks: totalStuckTicks,
        unstuckActive: unstuckRemainingTicks > 0,
      };
    },

    reset,

    getLastReplanTick(): number {
      return lastReplanTick;
    },

    getReplanCount(): number {
      return replanCount;
    },

    getStuckTicks(): number {
      return totalStuckTicks;
    },
  };
}
