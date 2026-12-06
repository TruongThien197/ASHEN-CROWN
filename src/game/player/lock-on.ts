import type { PhysicsMovementPort, Vec3 } from '../../core/physics/physics-port';
import { loadValidatedData, type CombatTuningCatalog } from '../../data';

export interface LockOnTargetCandidate {
  readonly id: string;
  readonly position: Vec3;
  readonly aimHeightM?: number;
  readonly alive: boolean;
}

export interface LockOnState {
  readonly locked: boolean;
  readonly targetId: string | null;
  readonly targetPosition: Vec3 | null;
  readonly targetAimPosition: Vec3 | null;
  readonly losOccludedSec: number;
  readonly distanceM: number | null;
}

export interface LockOnControllerOptions {
  readonly tuning?: CombatTuningCatalog;
  readonly defaultAimHeightM?: number;
}

export interface LockOnController {
  toggleLockOn(
    playerPos: Vec3,
    camForward: Vec3,
    targets: readonly LockOnTargetCandidate[],
  ): LockOnState;
  cycleTarget(
    direction: 'left' | 'right',
    playerPos: Vec3,
    camRight: Vec3,
    targets: readonly LockOnTargetCandidate[],
  ): LockOnState;
  update(dtSec: number, playerPos: Vec3, targets: readonly LockOnTargetCandidate[]): LockOnState;
  clearLock(): LockOnState;
  getState(): LockOnState;
}

const DEFAULT_AIM_HEIGHT_M = 1.2;
const LOS_CLEARANCE_EPS_M = 0.18;
const MIN_FORWARD_DOT = 0.15;

export function createLockOnController(
  physics: PhysicsMovementPort,
  options: LockOnControllerOptions = {},
): LockOnController {
  const tuning = options.tuning ?? loadValidatedData().bundle.combatTuning;
  const acquireDistanceM = tuning.camera.lockOnAcquireM;
  const breakDistanceM = tuning.camera.lockOnBreakM;
  const losBreakSec = tuning.camera.lockOnLosGraceMs / 1000;
  const pivotHeightM = tuning.camera.pivotHeightM;
  const defaultAimHeightM = options.defaultAimHeightM ?? DEFAULT_AIM_HEIGHT_M;

  let lockedTargetId: string | null = null;
  let losOccludedSec = 0;
  let lastState: LockOnState = {
    locked: false,
    targetId: null,
    targetPosition: null,
    targetAimPosition: null,
    losOccludedSec: 0,
    distanceM: null,
  };

  function getAimPoint(target: LockOnTargetCandidate): Vec3 {
    return {
      x: target.position.x,
      y: target.position.y + (target.aimHeightM ?? defaultAimHeightM),
      z: target.position.z,
    };
  }

  function hasEnvironmentLos(playerPos: Vec3, target: LockOnTargetCandidate): boolean {
    const eye: Vec3 = {
      x: playerPos.x,
      y: playerPos.y + pivotHeightM,
      z: playerPos.z,
    };
    const aim = getAimPoint(target);
    const dx = aim.x - eye.x;
    const dy = aim.y - eye.y;
    const dz = aim.z - eye.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist <= 0.15) {
      return true;
    }
    const result = physics.raycastEnvironment(
      eye,
      { x: dx / dist, y: dy / dist, z: dz / dist },
      dist,
    );
    if (!result.hit) {
      return true;
    }
    return result.distanceM >= dist - LOS_CLEARANCE_EPS_M;
  }

  function computeDistance(a: Vec3, b: Vec3): number {
    return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  }

  function clearLock(): LockOnState {
    lockedTargetId = null;
    losOccludedSec = 0;
    lastState = {
      locked: false,
      targetId: null,
      targetPosition: null,
      targetAimPosition: null,
      losOccludedSec: 0,
      distanceM: null,
    };
    return lastState;
  }

  function buildLockedState(target: LockOnTargetCandidate, distanceM: number): LockOnState {
    lastState = {
      locked: true,
      targetId: target.id,
      targetPosition: { ...target.position },
      targetAimPosition: getAimPoint(target),
      losOccludedSec,
      distanceM,
    };
    return lastState;
  }

  return {
    toggleLockOn(
      playerPos: Vec3,
      camForward: Vec3,
      targets: readonly LockOnTargetCandidate[],
    ): LockOnState {
      if (lockedTargetId !== null) {
        return clearLock();
      }

      const fwdLen = Math.hypot(camForward.x, camForward.y, camForward.z);
      const fx = fwdLen > 1e-6 ? camForward.x / fwdLen : 0;
      const fy = fwdLen > 1e-6 ? camForward.y / fwdLen : 0;
      const fz = fwdLen > 1e-6 ? camForward.z / fwdLen : 1;

      const eye: Vec3 = {
        x: playerPos.x,
        y: playerPos.y + pivotHeightM,
        z: playerPos.z,
      };

      let bestTarget: LockOnTargetCandidate | null = null;
      let bestDistance = 0;
      let bestScore = Number.NEGATIVE_INFINITY;

      for (const candidate of targets) {
        if (!candidate.alive) {
          continue;
        }
        const dist = computeDistance(playerPos, candidate.position);
        if (dist > acquireDistanceM || dist <= 1e-4) {
          continue;
        }
        const aim = getAimPoint(candidate);
        const vx = aim.x - eye.x;
        const vy = aim.y - eye.y;
        const vz = aim.z - eye.z;
        const vLen = Math.hypot(vx, vy, vz);
        if (vLen <= 1e-4) {
          continue;
        }
        const centerDot = (vx * fx + vy * fy + vz * fz) / vLen;
        if (centerDot < MIN_FORWARD_DOT) {
          continue;
        }
        if (!hasEnvironmentLos(playerPos, candidate)) {
          continue;
        }
        // Strongly prioritize targets closest to screen/camera center, breaking ties by proximity
        const score = centerDot * 10 - (dist / acquireDistanceM) * 0.5;
        if (score > bestScore) {
          bestScore = score;
          bestTarget = candidate;
          bestDistance = dist;
        }
      }

      if (!bestTarget) {
        return clearLock();
      }

      lockedTargetId = bestTarget.id;
      losOccludedSec = 0;
      return buildLockedState(bestTarget, bestDistance);
    },

    cycleTarget(
      direction: 'left' | 'right',
      playerPos: Vec3,
      camRight: Vec3,
      targets: readonly LockOnTargetCandidate[],
    ): LockOnState {
      if (lockedTargetId === null) {
        return lastState;
      }

      const currentTarget = targets.find((t) => t.id === lockedTargetId);
      if (!currentTarget || !currentTarget.alive) {
        return clearLock();
      }

      const rightLen = Math.hypot(camRight.x, camRight.z);
      const rx = rightLen > 1e-6 ? camRight.x / rightLen : 1;
      const rz = rightLen > 1e-6 ? camRight.z / rightLen : 0;

      const projectLateral = (target: LockOnTargetCandidate): number => {
        const dx = target.position.x - playerPos.x;
        const dz = target.position.z - playerPos.z;
        const len = Math.hypot(dx, dz);
        if (len <= 1e-6) return 0;
        return (dx * rx + dz * rz) / len;
      };

      const currentLateral = projectLateral(currentTarget);
      const eligible: Array<{
        readonly target: LockOnTargetCandidate;
        readonly dist: number;
        readonly lateral: number;
      }> = [];

      for (const candidate of targets) {
        if (!candidate.alive || candidate.id === lockedTargetId) {
          continue;
        }
        const dist = computeDistance(playerPos, candidate.position);
        if (dist > acquireDistanceM) {
          continue;
        }
        if (!hasEnvironmentLos(playerPos, candidate)) {
          continue;
        }
        eligible.push({
          target: candidate,
          dist,
          lateral: projectLateral(candidate),
        });
      }

      if (eligible.length === 0) {
        return lastState;
      }

      let chosen: (typeof eligible)[number] | null = null;
      if (direction === 'left') {
        // Nearest candidate strictly to the left of current target; wrap to rightmost if none
        let bestLeft = Number.NEGATIVE_INFINITY;
        for (const item of eligible) {
          if (item.lateral < currentLateral - 1e-4 && item.lateral > bestLeft) {
            bestLeft = item.lateral;
            chosen = item;
          }
        }
        if (!chosen) {
          let maxRight = Number.NEGATIVE_INFINITY;
          for (const item of eligible) {
            if (item.lateral > maxRight) {
              maxRight = item.lateral;
              chosen = item;
            }
          }
        }
      } else {
        // Nearest candidate strictly to the right of current target; wrap to leftmost if none
        let bestRight = Number.POSITIVE_INFINITY;
        for (const item of eligible) {
          if (item.lateral > currentLateral + 1e-4 && item.lateral < bestRight) {
            bestRight = item.lateral;
            chosen = item;
          }
        }
        if (!chosen) {
          let minLeft = Number.POSITIVE_INFINITY;
          for (const item of eligible) {
            if (item.lateral < minLeft) {
              minLeft = item.lateral;
              chosen = item;
            }
          }
        }
      }

      if (!chosen) {
        return lastState;
      }

      lockedTargetId = chosen.target.id;
      losOccludedSec = 0;
      return buildLockedState(chosen.target, chosen.dist);
    },

    update(dtSec: number, playerPos: Vec3, targets: readonly LockOnTargetCandidate[]): LockOnState {
      if (lockedTargetId === null) {
        return lastState;
      }

      const target = targets.find((t) => t.id === lockedTargetId);
      if (!target || !target.alive) {
        return clearLock();
      }

      const distanceM = computeDistance(playerPos, target.position);
      if (distanceM > breakDistanceM) {
        return clearLock();
      }

      const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? dtSec : 0;
      if (hasEnvironmentLos(playerPos, target)) {
        losOccludedSec = 0;
      } else {
        losOccludedSec += safeDt;
        if (losOccludedSec > losBreakSec) {
          return clearLock();
        }
      }

      return buildLockedState(target, distanceM);
    },

    clearLock,

    getState(): LockOnState {
      return lastState;
    },
  };
}
