import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { PhysicsRaycastResult } from '@babylonjs/core/Physics/physicsRaycastResult';
import { ProximityCastResult } from '@babylonjs/core/Physics/proximityCastResult';
import { ShapeCastResult } from '@babylonjs/core/Physics/shapeCastResult';
import {
  CharacterSupportedState,
  PhysicsCharacterController,
  type CharacterSurfaceInfo,
} from '@babylonjs/core/Physics/v2/characterController';
import { PhysicsMotionType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { PhysicsBody } from '@babylonjs/core/Physics/v2/physicsBody';
import { PhysicsEngine as PhysicsEngineV2 } from '@babylonjs/core/Physics/v2/physicsEngine';
import {
  type PhysicsShape,
  PhysicsShapeBox,
  PhysicsShapeConvexHull,
  PhysicsShapeHeightField,
  PhysicsShapeSphere,
} from '@babylonjs/core/Physics/v2/physicsShape';
import { HavokPlugin } from '@babylonjs/core/Physics/v2/Plugins/havokPlugin';
import type { Scene } from '@babylonjs/core/scene';
import { FIXED_DT_SEC } from '../../core/clock/simulation-clock';
import {
  CollisionMask,
  type CharacterMoveRequest,
  type CharacterMoveResult,
  type EnvironmentRaycastResult,
  type PhysicsMovementPort,
  type StaticColliderDef,
  type SweptCastResult,
  type Vec3,
} from '../../core/physics/physics-port';

interface StaticBodyRecord {
  readonly id: string;
  readonly def: StaticColliderDef;
  readonly node: TransformNode;
  readonly shape: PhysicsShape;
  readonly body: PhysicsBody;
  blocked: boolean;
}

interface CharacterRecord {
  readonly id: string;
  readonly kind: 'player' | 'enemy';
  readonly radiusM: number;
  readonly heightM: number;
  readonly halfHeightM: number;
  readonly controller: PhysicsCharacterController;
  readonly body: PhysicsBody | null;
  membershipMask: number;
  collideMask: number;
}

export interface HavokPhysicsAdapter extends PhysicsMovementPort {
  readonly scene: Scene;
  readonly stepCount: number;
}

const DEFAULT_GRAVITY_DOWN = new Vector3(0, -1, 0);
const DEFAULT_UP = new Vector3(0, 1, 0);
const STATIC_DEFAULT_COLLIDE_MASK =
  CollisionMask.PLAYER | CollisionMask.ENEMY | CollisionMask.QUERY | CollisionMask.ENVIRONMENT;

function buildStaticShape(def: StaticColliderDef, scene: Scene): PhysicsShape {
  if (def.kind === 'mesh-convex' && def.vertices && def.vertices.length >= 9) {
    const tempMesh = new Mesh(`collider-convex-${def.id}`, scene);
    const vertexData = new VertexData();
    vertexData.positions = Array.from(def.vertices);
    if (def.indices && def.indices.length >= 3) {
      vertexData.indices = Array.from(def.indices);
    }
    vertexData.applyToMesh(tempMesh, false);
    const shape = new PhysicsShapeConvexHull(tempMesh, scene);
    tempMesh.dispose(false, false);
    return shape;
  }

  if (def.kind === 'heightfield' && def.heightfield) {
    const { sizeX, sizeZ, samplesX, samplesZ, heights } = def.heightfield;
    // @babylonjs/havok HP_Shape_CreateHeightField indexes rectangular grids with row stride == samplesX,
    // which drops samples when samplesX !== samplesZ, and Babylon's PhysicsShapeHeightField reads
    // [(n - 1 - z) * n + x] to populate Havok's [x * n + z] buffer.
    // Bilinearly sample onto an n x n square grid (zero-loss when already square) in [(n - 1 - zi) * n + xi].
    const n = Math.max(2, samplesX, samplesZ);
    const bjsHeights = new Float32Array(n * n);
    for (let zi = 0; zi < n; zi += 1) {
      const fz = (zi / (n - 1)) * (samplesZ - 1);
      const z0 = Math.floor(fz);
      const z1 = Math.min(samplesZ - 1, z0 + 1);
      const tz = fz - z0;
      for (let xi = 0; xi < n; xi += 1) {
        const fx = (xi / (n - 1)) * (samplesX - 1);
        const x0 = Math.floor(fx);
        const x1 = Math.min(samplesX - 1, x0 + 1);
        const tx = fx - x0;
        const h00 = heights[z0 * samplesX + x0] ?? 0;
        const h10 = heights[z0 * samplesX + x1] ?? 0;
        const h01 = heights[z1 * samplesX + x0] ?? 0;
        const h11 = heights[z1 * samplesX + x1] ?? 0;
        const h = (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
        bjsHeights[(n - 1 - zi) * n + xi] = h;
      }
    }
    return new PhysicsShapeHeightField(sizeX, sizeZ, n, n, bjsHeights, scene);
  }

  const hx = def.halfExtents?.x ?? 0.5;
  const hy = def.halfExtents?.y ?? 0.5;
  const hz = def.halfExtents?.z ?? 0.5;
  return new PhysicsShapeBox(
    Vector3.Zero(),
    Quaternion.Identity(),
    new Vector3(hx * 2, hy * 2, hz * 2),
    scene,
  );
}

export function createHavokPhysicsAdapter(scene: Scene): HavokPhysicsAdapter {
  const rawEngine = scene.getPhysicsEngine();
  if (!(rawEngine instanceof PhysicsEngineV2)) {
    throw new Error('createHavokPhysicsAdapter requires an active PhysicsEngineV2 on the Scene.');
  }
  const physicsEngine = rawEngine;
  const rawPlugin = physicsEngine.getPhysicsPlugin();
  if (!(rawPlugin instanceof HavokPlugin)) {
    throw new Error('createHavokPhysicsAdapter requires HavokPlugin V2 enabled on the Scene.');
  }
  const havokPlugin = rawPlugin;

  // Enforce strict manual single-step decoupling from Scene.render()
  scene.physicsEnabled = false;
  havokPlugin.setTimeStep(FIXED_DT_SEC);
  physicsEngine.setTimeStep(FIXED_DT_SEC);

  const chunkColliders = new Map<string, StaticBodyRecord[]>();
  const gates = new Map<string, StaticBodyRecord>();
  const characters = new Map<string, CharacterRecord>();
  const bodyToEntityId = new Map<PhysicsBody, string>();
  const sphereQueryCache = new Map<number, PhysicsShapeSphere>();

  const scratchSurfaceInfo: CharacterSurfaceInfo = {
    isSurfaceDynamic: false,
    supportedState: CharacterSupportedState.UNSUPPORTED,
    averageSurfaceNormal: Vector3.Zero(),
    averageSurfaceVelocity: Vector3.Zero(),
    averageAngularSurfaceVelocity: Vector3.Zero(),
  };
  const scratchVel = Vector3.Zero();
  const scratchGravity = new Vector3(0, -9.81, 0);
  const scratchRayFrom = Vector3.Zero();
  const scratchRayTo = Vector3.Zero();
  const scratchRayResult = new PhysicsRaycastResult();
  const scratchCastStart = Vector3.Zero();
  const scratchCastEnd = Vector3.Zero();
  const scratchInputShapeResult = new ShapeCastResult();
  const scratchHitShapeResult = new ShapeCastResult();
  const scratchInputProxResult = new ProximityCastResult();
  const scratchHitProxResult = new ProximityCastResult();
  const scratchStepElevated = Vector3.Zero();
  const scratchStepFwdEnd = Vector3.Zero();
  const scratchStepDownEnd = Vector3.Zero();
  const scratchStepLanding = Vector3.Zero();

  let worldStepCount = 0;
  let disposed = false;

  const getOrCreateSphereQueryShape = (radiusM: number): PhysicsShapeSphere => {
    const safeRadius = Math.max(0.02, radiusM);
    const key = Math.round(safeRadius * 1000);
    let shape = sphereQueryCache.get(key);
    if (!shape) {
      shape = new PhysicsShapeSphere(Vector3.Zero(), key / 1000, scene);
      sphereQueryCache.set(key, shape);
    }
    return shape;
  };

  const applyGateFilter = (record: StaticBodyRecord, blocked: boolean): void => {
    record.blocked = blocked;
    if (blocked) {
      record.shape.filterMembershipMask = record.def.mask;
      record.shape.filterCollideMask = STATIC_DEFAULT_COLLIDE_MASK;
    } else {
      record.shape.filterMembershipMask = 0;
      record.shape.filterCollideMask = 0;
    }
  };

  const unregisterChunk = (chunkId: string): void => {
    const records = chunkColliders.get(chunkId);
    if (!records) {
      return;
    }
    for (const rec of records) {
      if (gates.get(rec.id) === rec) {
        gates.delete(rec.id);
      }
      rec.body.dispose();
      rec.shape.dispose();
      rec.node.dispose();
    }
    chunkColliders.delete(chunkId);
  };

  const removeCharacterInternal = (id: string): void => {
    const rec = characters.get(id);
    if (!rec) {
      return;
    }
    if (rec.body) {
      bodyToEntityId.delete(rec.body);
    }
    rec.controller.dispose();
    characters.delete(id);
  };

  return {
    scene,
    get stepCount(): number {
      return worldStepCount;
    },
    getWorldStepCount(): number {
      return worldStepCount;
    },
    registerChunkColliders(chunkId: string, colliders: readonly StaticColliderDef[]): void {
      if (disposed) {
        throw new Error('Cannot registerChunkColliders on a disposed HavokPhysicsAdapter.');
      }
      unregisterChunk(chunkId);

      const records: StaticBodyRecord[] = [];
      for (const def of colliders) {
        const node = new TransformNode(`static-${chunkId}-${def.id}`, scene);
        node.position.set(def.center.x, def.center.y, def.center.z);
        node.rotationQuaternion = Quaternion.RotationYawPitchRoll(
          def.rotationYRad ?? 0,
          def.rotationXRad ?? 0,
          def.rotationZRad ?? 0,
        );

        const shape = buildStaticShape(def, scene);
        shape.filterMembershipMask = def.mask;
        shape.filterCollideMask = STATIC_DEFAULT_COLLIDE_MASK;

        const body = new PhysicsBody(node, PhysicsMotionType.STATIC, false, scene);
        body.shape = shape;
        body.disablePreStep = false;

        const rec: StaticBodyRecord = {
          id: def.id,
          def,
          node,
          shape,
          body,
          blocked: true,
        };
        records.push(rec);

        if (def.isGate || def.id.startsWith('shortcut-')) {
          gates.set(def.id, rec);
        }
      }
      chunkColliders.set(chunkId, records);
    },
    unregisterChunkColliders(chunkId: string): void {
      unregisterChunk(chunkId);
    },
    setGateColliderState(gateId: string, blocked: boolean): void {
      if (disposed) return;
      const rec = gates.get(gateId);
      if (!rec) {
        throw new Error(`Unknown gate collider "${gateId}".`);
      }
      applyGateFilter(rec, blocked);
    },
    createCharacter(
      id: string,
      pos: Vec3,
      radiusM: number,
      heightM: number,
      kind: 'player' | 'enemy',
      collisionGroupMask: number,
    ): void {
      if (disposed) {
        throw new Error('Cannot createCharacter on a disposed HavokPhysicsAdapter.');
      }
      if (characters.has(id)) {
        removeCharacterInternal(id);
      }

      const halfHeightM = heightM * 0.5;
      const centerPos = new Vector3(pos.x, pos.y + halfHeightM, pos.z);
      const bodiesBefore = new Set(physicsEngine.getBodies());

      const controller = new PhysicsCharacterController(
        centerPos,
        { capsuleRadius: radiusM, capsuleHeight: heightM },
        scene,
      );
      controller.up = DEFAULT_UP.clone();
      controller.maxSlopeCosine = Math.cos((45 * Math.PI) / 180);
      controller.maxStepHeight = 0.25;
      controller.keepDistance = 0.004;
      controller.keepContactTolerance = 0.1;
      controller.penetrationRecoverySpeed = 1.0;
      controller.maxCharacterSpeedForSolver = 20;

      const membershipMask = kind === 'player' ? CollisionMask.PLAYER : CollisionMask.ENEMY;
      const collideMask = collisionGroupMask | CollisionMask.QUERY;
      controller.shape.filterMembershipMask = membershipMask;
      controller.shape.filterCollideMask = collideMask;

      let addedBody: PhysicsBody | null = null;
      for (const body of physicsEngine.getBodies()) {
        if (!bodiesBefore.has(body)) {
          addedBody = body;
          break;
        }
      }
      if (addedBody) {
        bodyToEntityId.set(addedBody, id);
      }

      characters.set(id, {
        id,
        kind,
        radiusM,
        heightM,
        halfHeightM,
        controller,
        body: addedBody,
        membershipMask,
        collideMask,
      });
    },
    teleportCharacter(id: string, pos: Vec3): void {
      if (disposed) return;
      const rec = characters.get(id);
      if (!rec) {
        throw new Error(`Unknown character "${id}".`);
      }
      rec.controller.setPosition(new Vector3(pos.x, pos.y + rec.halfHeightM, pos.z));
      rec.controller.setVelocity(Vector3.Zero());
    },
    removeCharacter(id: string): void {
      removeCharacterInternal(id);
    },
    getCharacterPosition(id: string): Vec3 | null {
      const rec = characters.get(id);
      if (!rec) {
        return null;
      }
      const cPos = rec.controller.getPosition();
      return {
        x: cPos.x,
        y: cPos.y - rec.halfHeightM,
        z: cPos.z,
      };
    },
    setCharacterCollisionFilter(id: string, membershipMask: number, collideMask: number): void {
      const rec = characters.get(id);
      if (!rec) {
        throw new Error(`Unknown character "${id}".`);
      }
      rec.membershipMask = membershipMask;
      rec.collideMask = collideMask;
      rec.controller.shape.filterMembershipMask = membershipMask;
      rec.controller.shape.filterCollideMask = collideMask;
    },
    moveCharacter(req: CharacterMoveRequest): CharacterMoveResult {
      if (disposed) {
        throw new Error('Cannot moveCharacter on a disposed HavokPhysicsAdapter.');
      }
      const rec = characters.get(req.entityId);
      if (!rec) {
        throw new Error(`Unknown character "${req.entityId}".`);
      }

      const { controller } = rec;
      const startPos = controller.getPosition();
      const startX = startPos.x;
      const startY = startPos.y;
      const startZ = startPos.z;

      const clampedSlopeDeg = Math.max(1, Math.min(89, req.maxSlopeDeg));
      const maxSlopeCosine = Math.cos((clampedSlopeDeg * Math.PI) / 180);
      controller.maxSlopeCosine = maxSlopeCosine;
      controller.maxStepHeight = Math.max(0, req.maxStepHeightM);

      const safeDt = Number.isFinite(req.dtSec) && req.dtSec > 0 ? req.dtSec : FIXED_DT_SEC;
      const substeps = Math.max(1, Math.trunc(req.substeps ?? 1));
      const subDt = safeDt / substeps;

      scratchGravity.copyFrom(physicsEngine.gravity);

      let preSupported = false;
      let preNormalY = 1;

      for (let stepIdx = 0; stepIdx < substeps; stepIdx += 1) {
        controller.checkSupportToRef(subDt, DEFAULT_GRAVITY_DOWN, scratchSurfaceInfo);
        const isSupported = scratchSurfaceInfo.supportedState === CharacterSupportedState.SUPPORTED;
        if (stepIdx === 0) {
          preSupported = isSupported;
          preNormalY = isSupported
            ? Math.max(maxSlopeCosine, Math.min(1, scratchSurfaceInfo.averageSurfaceNormal.y))
            : 1;
        }

        const currVel = controller.getVelocity();
        let vx = req.desiredVelocity.x;
        let vy = req.desiredVelocity.y;
        let vz = req.desiredVelocity.z;

        if (isSupported && req.desiredVelocity.y <= 0) {
          const n = scratchSurfaceInfo.averageSurfaceNormal;
          const horizSpeed = Math.hypot(vx, vz);
          if (horizSpeed > 1e-5 && n.y > 0.01 && n.y < 0.9999) {
            // Project horizontal desired velocity onto the walkable surface plane preserving speed
            const slopeVy = -(vx * n.x + vz * n.z) / n.y;
            const slopeLen = Math.hypot(vx, slopeVy, vz);
            if (slopeLen > 1e-5) {
              const scale = horizSpeed / slopeLen;
              vx *= scale;
              vy = slopeVy * scale;
              vz *= scale;
            }
          } else {
            vy = req.desiredVelocity.y;
          }
        } else {
          vy = Math.max(-30, currVel.y + scratchGravity.y * subDt);
        }

        scratchVel.set(vx, vy, vz);
        controller.setVelocity(scratchVel);
        controller.integrate(subDt, scratchSurfaceInfo, scratchGravity);
      }

      // Final support probe after substeps for accurate grounded status
      controller.checkSupportToRef(subDt, DEFAULT_GRAVITY_DOWN, scratchSurfaceInfo);

      let endPos = controller.getPosition();
      let endVel = controller.getVelocity();
      let postSupported = scratchSurfaceInfo.supportedState === CharacterSupportedState.SUPPORTED;
      let postNormalY = postSupported
        ? Math.max(maxSlopeCosine, Math.min(1, scratchSurfaceInfo.averageSurfaceNormal.y))
        : 1;

      const desiredDx = req.desiredVelocity.x * safeDt;
      const desiredDz = req.desiredVelocity.z * safeDt;
      const desiredDist = Math.hypot(desiredDx, desiredDz);

      let steppedUp = false;
      if (
        preSupported &&
        controller.maxStepHeight > 0 &&
        desiredDist > 1e-4 &&
        Math.abs(endPos.y - startY) < 0.01
      ) {
        const dirX = desiredDx / desiredDist;
        const dirZ = desiredDz / desiredDist;
        const preForward = (endPos.x - startX) * dirX + (endPos.z - startZ) * dirZ;
        if (preForward < desiredDist * 0.5) {
          // Sweep capsule up -> forward -> down to climb sharp <= maxStepHeight ledges cleanly
          const stepBudget = controller.maxStepHeight;
          const ignoreOpt = rec.body ? { ignoreBody: rec.body } : {};
          const prevMembership = controller.shape.filterMembershipMask;
          const prevCollide = controller.shape.filterCollideMask;
          controller.shape.filterMembershipMask = CollisionMask.QUERY;
          controller.shape.filterCollideMask = CollisionMask.ENVIRONMENT;

          scratchCastStart.copyFrom(endPos);
          scratchCastEnd.set(endPos.x, endPos.y + stepBudget, endPos.z);
          scratchInputShapeResult.reset();
          scratchHitShapeResult.reset();
          havokPlugin.shapeCast(
            {
              shape: controller.shape,
              rotation: Quaternion.Identity(),
              startPosition: scratchCastStart,
              endPosition: scratchCastEnd,
              shouldHitTriggers: false,
              ...ignoreOpt,
            },
            scratchInputShapeResult,
            scratchHitShapeResult,
          );

          const stepClear = scratchHitShapeResult.hasHit
            ? Math.max(0, scratchHitShapeResult.hitFraction * stepBudget - controller.keepDistance)
            : stepBudget;

          if (stepClear > 0.02) {
            scratchStepElevated.set(endPos.x, endPos.y + stepClear, endPos.z);
            const probeFwd = Math.max(desiredDist, 0.04);
            scratchStepFwdEnd.set(
              scratchStepElevated.x + dirX * probeFwd,
              scratchStepElevated.y,
              scratchStepElevated.z + dirZ * probeFwd,
            );
            scratchInputShapeResult.reset();
            scratchHitShapeResult.reset();
            havokPlugin.shapeCast(
              {
                shape: controller.shape,
                rotation: Quaternion.Identity(),
                startPosition: scratchStepElevated,
                endPosition: scratchStepFwdEnd,
                shouldHitTriggers: false,
                ...ignoreOpt,
              },
              scratchInputShapeResult,
              scratchHitShapeResult,
            );

            const fwdClearDist = scratchHitShapeResult.hasHit
              ? Math.max(0, scratchHitShapeResult.hitFraction * probeFwd - controller.keepDistance)
              : probeFwd;

            if (fwdClearDist >= desiredDist * 0.5) {
              const stepMoveDist = Math.min(desiredDist, fwdClearDist);
              scratchStepFwdEnd.set(
                scratchStepElevated.x + dirX * stepMoveDist,
                scratchStepElevated.y,
                scratchStepElevated.z + dirZ * stepMoveDist,
              );
              const downDist = stepClear + 0.02;
              scratchStepDownEnd.set(
                scratchStepFwdEnd.x,
                scratchStepFwdEnd.y - downDist,
                scratchStepFwdEnd.z,
              );
              scratchInputShapeResult.reset();
              scratchHitShapeResult.reset();
              havokPlugin.shapeCast(
                {
                  shape: controller.shape,
                  rotation: Quaternion.Identity(),
                  startPosition: scratchStepFwdEnd,
                  endPosition: scratchStepDownEnd,
                  shouldHitTriggers: false,
                  ...ignoreOpt,
                },
                scratchInputShapeResult,
                scratchHitShapeResult,
              );

              if (scratchHitShapeResult.hasHit && scratchHitShapeResult.hitFraction > 0) {
                const dropDist = Math.max(
                  0,
                  scratchHitShapeResult.hitFraction * downDist - controller.keepDistance,
                );
                const landingGain = stepClear - dropDist;
                if (landingGain > 0.005 && landingGain <= stepBudget + 0.01) {
                  let walkableLanding = scratchHitShapeResult.hitNormal.y >= maxSlopeCosine;
                  if (!walkableLanding) {
                    const hitPt = scratchHitShapeResult.hitPoint;
                    scratchRayFrom.set(
                      hitPt.x + dirX * 0.015,
                      endPos.y - rec.halfHeightM + stepClear + 0.05,
                      hitPt.z + dirZ * 0.015,
                    );
                    scratchRayTo.set(
                      scratchRayFrom.x,
                      endPos.y - rec.halfHeightM - 0.02,
                      scratchRayFrom.z,
                    );
                    havokPlugin.raycast(scratchRayFrom, scratchRayTo, scratchRayResult, {
                      membership: CollisionMask.QUERY,
                      collideWith: CollisionMask.ENVIRONMENT,
                      shouldHitTriggers: false,
                      ...ignoreOpt,
                    });
                    const startFootY = endPos.y - rec.halfHeightM;
                    if (
                      scratchRayResult.hasHit &&
                      scratchRayResult.hitNormalWorld.y >= maxSlopeCosine &&
                      scratchRayResult.hitPointWorld.y - startFootY <= stepBudget + 0.01
                    ) {
                      walkableLanding = true;
                    }
                  }

                  if (walkableLanding) {
                    scratchStepLanding.set(
                      scratchStepFwdEnd.x,
                      scratchStepFwdEnd.y - dropDist,
                      scratchStepFwdEnd.z,
                    );
                    scratchInputProxResult.reset();
                    scratchHitProxResult.reset();
                    havokPlugin.shapeProximity(
                      {
                        shape: controller.shape,
                        position: scratchStepLanding,
                        rotation: Quaternion.Identity(),
                        maxDistance: 0.001,
                        shouldHitTriggers: false,
                        ...ignoreOpt,
                      },
                      scratchInputProxResult,
                      scratchHitProxResult,
                    );

                    const blockedOverlap =
                      scratchHitProxResult.hasHit &&
                      scratchHitProxResult.hitNormal.y < maxSlopeCosine &&
                      scratchHitProxResult.hitDistance < -controller.keepDistance;

                    if (!blockedOverlap) {
                      controller.setPosition(scratchStepLanding);
                      controller.setVelocity(
                        scratchVel.set(req.desiredVelocity.x, 0, req.desiredVelocity.z),
                      );
                      controller.checkSupportToRef(subDt, DEFAULT_GRAVITY_DOWN, scratchSurfaceInfo);
                      endPos = controller.getPosition();
                      endVel = controller.getVelocity();
                      postSupported =
                        scratchSurfaceInfo.supportedState === CharacterSupportedState.SUPPORTED;
                      postNormalY = postSupported
                        ? Math.max(
                            maxSlopeCosine,
                            Math.min(1, scratchSurfaceInfo.averageSurfaceNormal.y),
                          )
                        : 1;
                      steppedUp = true;
                    }
                  }
                }
              }
            }
          }

          controller.shape.filterMembershipMask = prevMembership;
          controller.shape.filterCollideMask = prevCollide;
        }
      }

      const grounded = postSupported;
      const actualDx = endPos.x - startX;
      const actualDz = endPos.z - startZ;

      let collidedWall = false;
      if (desiredDist > 1e-4 && !steppedUp) {
        const dirX = desiredDx / desiredDist;
        const dirZ = desiredDz / desiredDist;
        const forwardProgress = actualDx * dirX + actualDz * dirZ;
        const expectedSlopeHorizDist = desiredDist * Math.min(preNormalY, postNormalY);
        if (forwardProgress < expectedSlopeHorizDist * 0.85) {
          collidedWall = true;
        }
      }

      return {
        position: {
          x: endPos.x,
          y: endPos.y - rec.halfHeightM,
          z: endPos.z,
        },
        velocity: {
          x: endVel.x,
          y: endVel.y,
          z: endVel.z,
        },
        grounded,
        collidedWall,
      };
    },
    sweptSphereCast(
      origin: Vec3,
      dir: Vec3,
      maxDistM: number,
      radiusM: number,
      layerMask: number,
    ): SweptCastResult {
      if (disposed || maxDistM <= 0) {
        return { hit: false, distanceM: Math.max(0, maxDistM) };
      }

      const len = Math.hypot(dir.x, dir.y, dir.z);
      if (len <= 1e-6) {
        return { hit: false, distanceM: 0 };
      }
      const nx = dir.x / len;
      const ny = dir.y / len;
      const nz = dir.z / len;

      scratchCastStart.set(origin.x, origin.y, origin.z);
      scratchCastEnd.set(
        origin.x + nx * maxDistM,
        origin.y + ny * maxDistM,
        origin.z + nz * maxDistM,
      );

      const queryShape = getOrCreateSphereQueryShape(radiusM);
      queryShape.filterMembershipMask = CollisionMask.QUERY;
      queryShape.filterCollideMask = layerMask;

      scratchInputShapeResult.reset();
      scratchHitShapeResult.reset();

      havokPlugin.shapeCast(
        {
          shape: queryShape,
          rotation: Quaternion.Identity(),
          startPosition: scratchCastStart,
          endPosition: scratchCastEnd,
          shouldHitTriggers: false,
        },
        scratchInputShapeResult,
        scratchHitShapeResult,
      );

      if (!scratchHitShapeResult.hasHit) {
        return { hit: false, distanceM: maxDistM };
      }

      const entityId = scratchHitShapeResult.body
        ? bodyToEntityId.get(scratchHitShapeResult.body)
        : undefined;

      return {
        hit: true,
        distanceM: scratchHitShapeResult.hitFraction * maxDistM,
        point: {
          x: scratchHitShapeResult.hitPoint.x,
          y: scratchHitShapeResult.hitPoint.y,
          z: scratchHitShapeResult.hitPoint.z,
        },
        ...(entityId !== undefined ? { entityId } : {}),
      };
    },
    stepWorld(dtSec: number): void {
      if (disposed) {
        return;
      }
      if (scene.physicsEnabled) {
        scene.physicsEnabled = false;
      }
      const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? dtSec : FIXED_DT_SEC;
      havokPlugin.executeStep(safeDt, physicsEngine.getBodies());
      worldStepCount += 1;
    },
    raycastEnvironment(origin: Vec3, dir: Vec3, maxDistM: number): EnvironmentRaycastResult {
      if (disposed || maxDistM <= 0) {
        return { hit: false, distanceM: Math.max(0, maxDistM) };
      }

      const len = Math.hypot(dir.x, dir.y, dir.z);
      if (len <= 1e-6) {
        return { hit: false, distanceM: 0 };
      }
      const nx = dir.x / len;
      const ny = dir.y / len;
      const nz = dir.z / len;

      scratchRayFrom.set(origin.x, origin.y, origin.z);
      scratchRayTo.set(
        origin.x + nx * maxDistM,
        origin.y + ny * maxDistM,
        origin.z + nz * maxDistM,
      );

      havokPlugin.raycast(scratchRayFrom, scratchRayTo, scratchRayResult, {
        membership: CollisionMask.QUERY,
        collideWith: CollisionMask.ENVIRONMENT,
        shouldHitTriggers: false,
      });

      if (!scratchRayResult.hasHit) {
        return { hit: false, distanceM: maxDistM };
      }

      return {
        hit: true,
        distanceM: scratchRayResult.hitDistance,
        point: {
          x: scratchRayResult.hitPointWorld.x,
          y: scratchRayResult.hitPointWorld.y,
          z: scratchRayResult.hitPointWorld.z,
        },
      };
    },
    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      for (const id of Array.from(characters.keys())) {
        removeCharacterInternal(id);
      }
      for (const chunkId of Array.from(chunkColliders.keys())) {
        unregisterChunk(chunkId);
      }
      for (const shape of sphereQueryCache.values()) {
        shape.dispose();
      }
      sphereQueryCache.clear();
      gates.clear();
      bodyToEntityId.clear();
    },
  };
}
