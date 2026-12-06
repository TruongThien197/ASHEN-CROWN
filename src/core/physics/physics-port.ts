export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export enum CollisionMask {
  ENVIRONMENT = 1 << 0,
  PLAYER = 1 << 1,
  ENEMY = 1 << 2,
  QUERY = 1 << 3,
}

export interface HeightfieldColliderData {
  readonly sizeX: number;
  readonly sizeZ: number;
  readonly samplesX: number;
  readonly samplesZ: number;
  readonly heights: Float32Array;
}

export interface StaticColliderDef {
  readonly id: string;
  readonly kind: 'box' | 'mesh-convex' | 'heightfield';
  readonly center: Vec3;
  readonly halfExtents?: Vec3;
  readonly rotationXRad?: number;
  readonly rotationYRad?: number;
  readonly rotationZRad?: number;
  readonly vertices?: readonly number[];
  readonly indices?: readonly number[];
  readonly heightfield?: HeightfieldColliderData;
  readonly isGate?: boolean;
  readonly mask: number;
}

export interface CharacterMoveRequest {
  readonly entityId: string;
  readonly desiredVelocity: Vec3;
  readonly dtSec: number;
  readonly maxSlopeDeg: number;
  readonly maxStepHeightM: number;
  readonly substeps?: number;
}

export interface CharacterMoveResult {
  readonly position: Vec3;
  readonly velocity: Vec3;
  readonly grounded: boolean;
  readonly collidedWall: boolean;
}

export interface SweptCastResult {
  readonly hit: boolean;
  readonly distanceM: number;
  readonly point?: Vec3;
  readonly entityId?: string;
}

export interface EnvironmentRaycastResult {
  readonly hit: boolean;
  readonly distanceM: number;
  readonly point?: Vec3;
}

export interface PhysicsMovementPort {
  registerChunkColliders(chunkId: string, colliders: readonly StaticColliderDef[]): void;
  unregisterChunkColliders(chunkId: string): void;
  setGateColliderState(gateId: string, blocked: boolean): void;
  createCharacter(
    id: string,
    pos: Vec3,
    radiusM: number,
    heightM: number,
    kind: 'player' | 'enemy',
    collisionGroupMask: number,
  ): void;
  teleportCharacter(id: string, pos: Vec3): void;
  removeCharacter(id: string): void;
  getCharacterPosition(id: string): Vec3 | null;
  setCharacterCollisionFilter(id: string, membershipMask: number, collideMask: number): void;
  moveCharacter(req: CharacterMoveRequest): CharacterMoveResult;
  sweptSphereCast(
    origin: Vec3,
    dir: Vec3,
    maxDistM: number,
    radiusM: number,
    layerMask: number,
  ): SweptCastResult;
  stepWorld(dtSec: number): void;
  getWorldStepCount(): number;
  raycastEnvironment(origin: Vec3, dir: Vec3, maxDistM: number): EnvironmentRaycastResult;
  dispose(): void;
}
