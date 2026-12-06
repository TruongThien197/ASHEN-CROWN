import {
  CollisionMask,
  type PhysicsMovementPort,
  type Vec3,
} from '../../core/physics/physics-port';
import { loadValidatedData, type CombatTuningCatalog } from '../../data';

export type LocomotionGait = 'idle' | 'walk' | 'run' | 'sprint';

export interface LocomotionInput {
  readonly moveX: number;
  readonly moveZ: number;
  readonly cameraYawRad: number;
  readonly sprintHeld: boolean;
  readonly walkToggle?: boolean;
  readonly canSprint?: boolean;
  readonly lockOnTargetPos?: Vec3 | null;
  readonly movementLocked?: boolean;
  readonly overrideVelocity?: Vec3 | null;
}

export interface PlayerLocomotionState {
  readonly entityId: string;
  readonly position: Vec3;
  readonly velocity: Vec3;
  readonly yawRad: number;
  readonly speedMps: number;
  readonly grounded: boolean;
  readonly collidedWall: boolean;
  readonly gait: LocomotionGait;
}

export interface PlayerLocomotionOptions {
  readonly physics: PhysicsMovementPort;
  readonly entityId?: string;
  readonly initialPosition?: Vec3;
  readonly initialYawRad?: number;
  readonly tuning?: CombatTuningCatalog;
  readonly turnSpeedRadPerSec?: number;
  readonly collisionGroupMask?: number;
}

export interface PlayerLocomotionController {
  readonly entityId: string;
  step(input: LocomotionInput, dtSec: number): PlayerLocomotionState;
  getState(): PlayerLocomotionState;
  teleport(position: Vec3, yawRad?: number): PlayerLocomotionState;
  reset(position: Vec3, yawRad?: number): PlayerLocomotionState;
  dispose(): void;
}

const DEFAULT_TURN_SPEED_RAD_PER_SEC = 12;

function normalizeAngleRad(rad: number): number {
  let angle = rad;
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

function stepAngleTowards(currentRad: number, targetRad: number, maxStepRad: number): number {
  const delta = normalizeAngleRad(targetRad - currentRad);
  if (Math.abs(delta) <= maxStepRad) {
    return normalizeAngleRad(targetRad);
  }
  return normalizeAngleRad(currentRad + Math.sign(delta) * maxStepRad);
}

function computeGait(
  speedMps: number,
  walkSpeedMps: number,
  runSpeedMps: number,
  sprintActive: boolean,
): LocomotionGait {
  if (speedMps < 0.15) {
    return 'idle';
  }
  if (sprintActive && speedMps > runSpeedMps + 0.35) {
    return 'sprint';
  }
  if (speedMps <= walkSpeedMps + 0.35) {
    return 'walk';
  }
  return 'run';
}

export function createPlayerLocomotion(
  options: PlayerLocomotionOptions,
): PlayerLocomotionController {
  const tuning = options.tuning ?? loadValidatedData().bundle.combatTuning;
  const heroTuning = tuning.hero;
  const entityId = options.entityId ?? heroTuning.id;
  const turnSpeedRadPerSec = options.turnSpeedRadPerSec ?? DEFAULT_TURN_SPEED_RAD_PER_SEC;
  const collisionGroupMask =
    options.collisionGroupMask ?? CollisionMask.ENVIRONMENT | CollisionMask.ENEMY;

  const initialPos: Vec3 = options.initialPosition
    ? { ...options.initialPosition }
    : { x: 0, y: 0, z: 0 };
  let yawRad = normalizeAngleRad(options.initialYawRad ?? 0);

  options.physics.createCharacter(
    entityId,
    initialPos,
    heroTuning.radiusM,
    heroTuning.heightM,
    'player',
    collisionGroupMask,
  );

  let state: PlayerLocomotionState = {
    entityId,
    position: initialPos,
    velocity: { x: 0, y: 0, z: 0 },
    yawRad,
    speedMps: 0,
    grounded: true,
    collidedWall: false,
    gait: 'idle',
  };

  let disposed = false;
  let planarVx = 0;
  let planarVz = 0;

  return {
    entityId,
    step(input: LocomotionInput, dtSec: number): PlayerLocomotionState {
      if (disposed) {
        return state;
      }
      const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? dtSec : 0;
      if (safeDt === 0) {
        return state;
      }

      const rawMoveX = Number.isFinite(input.moveX) ? input.moveX : 0;
      const rawMoveZ = Number.isFinite(input.moveZ) ? input.moveZ : 0;
      const camYaw = Number.isFinite(input.cameraYawRad) ? input.cameraYawRad : 0;

      // Babylon left-handed XZ basis: forward=(sin(yaw), 0, cos(yaw)), right=(cos(yaw), 0, -sin(yaw))
      const sinCam = Math.sin(camYaw);
      const cosCam = Math.cos(camYaw);
      const worldMoveX = cosCam * rawMoveX + sinCam * rawMoveZ;
      const worldMoveZ = -sinCam * rawMoveX + cosCam * rawMoveZ;
      const inputMag = Math.hypot(worldMoveX, worldMoveZ);

      const hasMoveInput = !input.movementLocked && inputMag > 1e-4;
      const clampedMag = Math.min(1, inputMag);
      const dirX = hasMoveInput ? worldMoveX / inputMag : 0;
      const dirZ = hasMoveInput ? worldMoveZ / inputMag : 0;

      const sprintAllowed = input.sprintHeld && (input.canSprint ?? true);
      let targetSpeed = 0;
      if (hasMoveInput) {
        if (sprintAllowed) {
          targetSpeed = heroTuning.sprintSpeedMps * clampedMag;
        } else if (input.walkToggle) {
          targetSpeed = heroTuning.walkSpeedMps * clampedMag;
        } else {
          targetSpeed = heroTuning.runSpeedMps * clampedMag;
        }
      }

      let desiredVx: number;
      let desiredVy: number;
      let desiredVz: number;

      if (input.overrideVelocity) {
        desiredVx = input.overrideVelocity.x;
        // Zero jump / coyote time: never inject upward jump impulse from locomotion
        desiredVy = Math.min(0, input.overrideVelocity.y);
        desiredVz = input.overrideVelocity.z;
      } else {
        const targetVx = dirX * targetSpeed;
        const targetVz = dirZ * targetSpeed;
        const currSpeed = Math.hypot(planarVx, planarVz);

        const dvx = targetVx - planarVx;
        const dvz = targetVz - planarVz;
        const dvLen = Math.hypot(dvx, dvz);

        const isAccelerating = targetSpeed > 0 && targetSpeed >= currSpeed - 1e-4;
        const rate = isAccelerating ? heroTuning.accelMps2 : heroTuning.decelMps2;
        const maxDelta = rate * safeDt;

        if (dvLen <= maxDelta || dvLen <= 1e-6) {
          desiredVx = targetVx;
          desiredVz = targetVz;
        } else {
          const scale = maxDelta / dvLen;
          desiredVx = planarVx + dvx * scale;
          desiredVz = planarVz + dvz * scale;
        }
        desiredVy = 0;
      }

      if (input.lockOnTargetPos && !input.movementLocked) {
        const toTargetX = input.lockOnTargetPos.x - state.position.x;
        const toTargetZ = input.lockOnTargetPos.z - state.position.z;
        if (Math.hypot(toTargetX, toTargetZ) > 1e-4) {
          const targetYaw = Math.atan2(toTargetX, toTargetZ);
          yawRad = stepAngleTowards(yawRad, targetYaw, turnSpeedRadPerSec * safeDt);
        }
      } else if (hasMoveInput) {
        const targetYaw = Math.atan2(dirX, dirZ);
        yawRad = stepAngleTowards(yawRad, targetYaw, turnSpeedRadPerSec * safeDt);
      }

      const moveRes = options.physics.moveCharacter({
        entityId,
        desiredVelocity: { x: desiredVx, y: desiredVy, z: desiredVz },
        dtSec: safeDt,
        maxSlopeDeg: heroTuning.maxSlopeDeg,
        maxStepHeightM: heroTuning.maxStepHeightM,
      });

      if (moveRes.collidedWall || input.overrideVelocity) {
        planarVx = moveRes.velocity.x;
        planarVz = moveRes.velocity.z;
      } else {
        planarVx = desiredVx;
        planarVz = desiredVz;
      }

      const horizSpeed = Math.hypot(moveRes.velocity.x, moveRes.velocity.z);
      const speedMps =
        moveRes.grounded && horizSpeed > 1e-3
          ? Math.hypot(moveRes.velocity.x, moveRes.velocity.y, moveRes.velocity.z)
          : horizSpeed;
      state = {
        entityId,
        position: moveRes.position,
        velocity: moveRes.velocity,
        yawRad,
        speedMps,
        grounded: moveRes.grounded,
        collidedWall: moveRes.collidedWall,
        gait: computeGait(speedMps, heroTuning.walkSpeedMps, heroTuning.runSpeedMps, sprintAllowed),
      };
      return state;
    },
    getState(): PlayerLocomotionState {
      return state;
    },
    teleport(position: Vec3, nextYawRad?: number): PlayerLocomotionState {
      if (disposed) {
        return state;
      }
      options.physics.teleportCharacter(entityId, position);
      if (nextYawRad !== undefined && Number.isFinite(nextYawRad)) {
        yawRad = normalizeAngleRad(nextYawRad);
      }
      planarVx = 0;
      planarVz = 0;
      state = {
        ...state,
        position: { ...position },
        velocity: { x: 0, y: 0, z: 0 },
        yawRad,
        speedMps: 0,
        collidedWall: false,
        gait: 'idle',
      };
      return state;
    },
    reset(position: Vec3, nextYawRad?: number): PlayerLocomotionState {
      return this.teleport(position, nextYawRad);
    },
    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      options.physics.removeCharacter(entityId);
    },
  };
}
