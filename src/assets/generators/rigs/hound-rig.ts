import { Bone } from '@babylonjs/core/Bones/bone';
import { Skeleton } from '@babylonjs/core/Bones/skeleton';
import { Space } from '@babylonjs/core/Maths/math.axis';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type {
  PoseAdvanceCommand,
  PoseEvaluationPort,
  SocketTransformSample,
  WeaponSweepQuery,
  WeaponSweepSamplerPort,
} from '../../../core/animation/pose-port';
import type { Vec3 } from '../../../core/physics/physics-port';
import {
  IDENTITY_QUAT,
  axisAngleQuat,
  eulerDegToQuat,
  slerpQuat,
  validateSkinWeights,
  type BoneKeyframeDeg,
  type BoneKeyframeRad,
  type ClipEventMarker,
  type EvaluatedPose,
  type Mat4,
  type Quat,
  type SkinWeightValidationResult,
} from './humanoid-rig';

export const HOUND_MAX_JOINTS = 24;
export const HOUND_SHOULDER_HEIGHT_M = 1.1;

export const HOUND_BONE_NAMES = [
  'root',
  'pelvis',
  'spine_01',
  'spine_02',
  'chest',
  'neck',
  'head',
  'jaw',
  'tail_01',
  'tail_02',
  'leg_fl_1',
  'leg_fl_2',
  'leg_fl_3',
  'leg_fr_1',
  'leg_fr_2',
  'leg_fr_3',
  'leg_bl_1',
  'leg_bl_2',
  'leg_bl_3',
  'leg_br_1',
  'leg_br_2',
  'leg_br_3',
] as const;

export type HoundBoneName = (typeof HOUND_BONE_NAMES)[number];

export const HOUND_BONE_INDEX: Readonly<Record<HoundBoneName, number>> = {
  root: 0,
  pelvis: 1,
  spine_01: 2,
  spine_02: 3,
  chest: 4,
  neck: 5,
  head: 6,
  jaw: 7,
  tail_01: 8,
  tail_02: 9,
  leg_fl_1: 10,
  leg_fl_2: 11,
  leg_fl_3: 12,
  leg_fr_1: 13,
  leg_fr_2: 14,
  leg_fr_3: 15,
  leg_bl_1: 16,
  leg_bl_2: 17,
  leg_bl_3: 18,
  leg_br_1: 19,
  leg_br_2: 20,
  leg_br_3: 21,
};

export interface HoundJointDef {
  readonly index: number;
  readonly name: HoundBoneName;
  readonly parentIndex: number | null;
  readonly bindLocalPosition: Vec3;
}

export interface HoundSocketDef {
  readonly id: 'socket_jaw_bite';
  readonly parentBone: HoundBoneName;
  readonly localPosition: Vec3;
  readonly localRotationDeg: readonly [number, number, number];
  readonly baseOffsetLocal: Vec3;
  readonly tipOffsetLocal: Vec3;
  readonly defaultRadiusM: number;
}

export interface HoundRigDefinition {
  readonly id: 'AC-RIG-HOUND';
  readonly maxJoints: number;
  readonly shoulderHeightM: number;
  readonly joints: readonly HoundJointDef[];
  readonly sockets: {
    readonly jawBite: HoundSocketDef;
  };
}

/**
 * 22-bone quadruped Ash Hound rig (<= 24 joints) with 1.10m shoulder height.
 * Coordinate convention (Babylon left-handed): +Z forward, +Y up, +X right, -X left.
 */
export const HOUND_RIG_DEF: HoundRigDefinition = {
  id: 'AC-RIG-HOUND',
  maxJoints: HOUND_MAX_JOINTS,
  shoulderHeightM: HOUND_SHOULDER_HEIGHT_M,
  joints: [
    { index: 0, name: 'root', parentIndex: null, bindLocalPosition: { x: 0, y: 0, z: 0 } },
    { index: 1, name: 'pelvis', parentIndex: 0, bindLocalPosition: { x: 0, y: 0.96, z: -0.38 } },
    { index: 2, name: 'spine_01', parentIndex: 1, bindLocalPosition: { x: 0, y: 0.04, z: 0.22 } },
    { index: 3, name: 'spine_02', parentIndex: 2, bindLocalPosition: { x: 0, y: 0.05, z: 0.22 } },
    { index: 4, name: 'chest', parentIndex: 3, bindLocalPosition: { x: 0, y: 0.05, z: 0.24 } },
    { index: 5, name: 'neck', parentIndex: 4, bindLocalPosition: { x: 0, y: 0.04, z: 0.2 } },
    { index: 6, name: 'head', parentIndex: 5, bindLocalPosition: { x: 0, y: 0.06, z: 0.17 } },
    { index: 7, name: 'jaw', parentIndex: 6, bindLocalPosition: { x: 0, y: -0.06, z: 0.07 } },
    { index: 8, name: 'tail_01', parentIndex: 1, bindLocalPosition: { x: 0, y: 0.03, z: -0.12 } },
    { index: 9, name: 'tail_02', parentIndex: 8, bindLocalPosition: { x: 0, y: -0.05, z: -0.26 } },
    // Front Left Leg (attached to chest at y=1.10, z=0.30)
    {
      index: 10,
      name: 'leg_fl_1',
      parentIndex: 4,
      bindLocalPosition: { x: -0.18, y: -0.06, z: 0.02 },
    },
    { index: 11, name: 'leg_fl_2', parentIndex: 10, bindLocalPosition: { x: 0, y: -0.44, z: 0 } },
    { index: 12, name: 'leg_fl_3', parentIndex: 11, bindLocalPosition: { x: 0, y: -0.48, z: 0 } },
    // Front Right Leg
    {
      index: 13,
      name: 'leg_fr_1',
      parentIndex: 4,
      bindLocalPosition: { x: 0.18, y: -0.06, z: 0.02 },
    },
    { index: 14, name: 'leg_fr_2', parentIndex: 13, bindLocalPosition: { x: 0, y: -0.44, z: 0 } },
    { index: 15, name: 'leg_fr_3', parentIndex: 14, bindLocalPosition: { x: 0, y: -0.48, z: 0 } },
    // Back Left Leg (attached to pelvis at y=0.96, z=-0.38)
    {
      index: 16,
      name: 'leg_bl_1',
      parentIndex: 1,
      bindLocalPosition: { x: -0.17, y: -0.02, z: -0.02 },
    },
    { index: 17, name: 'leg_bl_2', parentIndex: 16, bindLocalPosition: { x: 0, y: -0.42, z: 0 } },
    { index: 18, name: 'leg_bl_3', parentIndex: 17, bindLocalPosition: { x: 0, y: -0.41, z: 0 } },
    // Back Right Leg
    {
      index: 19,
      name: 'leg_br_1',
      parentIndex: 1,
      bindLocalPosition: { x: 0.17, y: -0.02, z: -0.02 },
    },
    { index: 20, name: 'leg_br_2', parentIndex: 19, bindLocalPosition: { x: 0, y: -0.42, z: 0 } },
    { index: 21, name: 'leg_br_3', parentIndex: 20, bindLocalPosition: { x: 0, y: -0.41, z: 0 } },
  ],
  sockets: {
    jawBite: {
      id: 'socket_jaw_bite',
      parentBone: 'head',
      localPosition: { x: 0, y: -0.03, z: 0.08 },
      localRotationDeg: [0, 0, 0],
      baseOffsetLocal: { x: 0, y: 0, z: 0.02 },
      tipOffsetLocal: { x: 0, y: -0.03, z: 0.36 },
      defaultRadiusM: 0.24,
    },
  },
};

export function validateHoundSkinWeights(
  matricesIndices: ArrayLike<number>,
  matricesWeights: ArrayLike<number>,
  vertexCount: number,
  tolerance = 1e-4,
): SkinWeightValidationResult {
  return validateSkinWeights(
    matricesIndices,
    matricesWeights,
    HOUND_RIG_DEF.joints.length,
    vertexCount,
    tolerance,
  );
}

function composeLocalMat4(pos: Vec3, q: Quat): Mat4 {
  const x2 = q.x + q.x;
  const y2 = q.y + q.y;
  const z2 = q.z + q.z;
  const xx = q.x * x2;
  const xy = q.x * y2;
  const xz = q.x * z2;
  const yy = q.y * y2;
  const yz = q.y * z2;
  const zz = q.z * z2;
  const wx = q.w * x2;
  const wy = q.w * y2;
  const wz = q.w * z2;

  return [
    1 - (yy + zz),
    xy + wz,
    xz - wy,
    0,
    xy - wz,
    1 - (xx + zz),
    yz + wx,
    0,
    xz + wy,
    yz - wx,
    1 - (xx + yy),
    0,
    pos.x,
    pos.y,
    pos.z,
    1,
  ];
}

function multiplyMat4(a: Mat4, b: Mat4): Mat4 {
  const out = new Array<number>(16);
  for (let row = 0; row < 4; row += 1) {
    const r = row * 4;
    const a0 = a[r] ?? 0;
    const a1 = a[r + 1] ?? 0;
    const a2 = a[r + 2] ?? 0;
    const a3 = a[r + 3] ?? 0;
    for (let col = 0; col < 4; col += 1) {
      out[r + col] =
        a0 * (b[col] ?? 0) +
        a1 * (b[4 + col] ?? 0) +
        a2 * (b[8 + col] ?? 0) +
        a3 * (b[12 + col] ?? 0);
    }
  }
  return out;
}

function transformPointMat4(p: Vec3, m: Mat4): Vec3 {
  return {
    x: p.x * (m[0] ?? 0) + p.y * (m[4] ?? 0) + p.z * (m[8] ?? 0) + (m[12] ?? 0),
    y: p.x * (m[1] ?? 0) + p.y * (m[5] ?? 0) + p.z * (m[9] ?? 0) + (m[13] ?? 0),
    z: p.x * (m[2] ?? 0) + p.y * (m[6] ?? 0) + p.z * (m[10] ?? 0) + (m[14] ?? 0),
  };
}

export function getHoundBindWorldPositions(
  rig: HoundRigDefinition = HOUND_RIG_DEF,
): Readonly<Record<HoundBoneName, Vec3>> {
  const worldPositions = new Map<number, Vec3>();
  const record: Partial<Record<HoundBoneName, Vec3>> = {};
  for (const joint of rig.joints) {
    const parentPos =
      joint.parentIndex !== null ? worldPositions.get(joint.parentIndex) : undefined;
    const pos: Vec3 = parentPos
      ? {
          x: parentPos.x + joint.bindLocalPosition.x,
          y: parentPos.y + joint.bindLocalPosition.y,
          z: parentPos.z + joint.bindLocalPosition.z,
        }
      : { ...joint.bindLocalPosition };
    worldPositions.set(joint.index, pos);
    record[joint.name] = pos;
  }
  return record as Readonly<Record<HoundBoneName, Vec3>>;
}

export type HoundPawBoneName = 'leg_fl_3' | 'leg_fr_3' | 'leg_bl_3' | 'leg_br_3';

export interface HoundPawPlantMarker {
  readonly paw: HoundPawBoneName;
  readonly diagonalPair: 'FL+BR' | 'FR+BL';
  readonly startNormalized: number;
  readonly endNormalized: number;
}

export interface HoundPoseClipAuthoring {
  readonly id: string;
  readonly aliases?: readonly string[];
  readonly durationSec: number;
  readonly loop: boolean;
  readonly tracks: Partial<Record<HoundBoneName, readonly BoneKeyframeDeg[]>>;
  readonly pawPlantMarkers?: readonly HoundPawPlantMarker[];
  readonly markers?: readonly ClipEventMarker[];
}

export interface CompiledHoundPoseClip {
  readonly id: string;
  readonly aliases: readonly string[];
  readonly durationSec: number;
  readonly loop: boolean;
  readonly tracks: ReadonlyMap<number, readonly BoneKeyframeRad[]>;
  readonly pawPlantMarkers: readonly HoundPawPlantMarker[];
  readonly markers: readonly ClipEventMarker[];
}

export function compileHoundPoseClip(
  authored: HoundPoseClipAuthoring,
  rig: HoundRigDefinition = HOUND_RIG_DEF,
): CompiledHoundPoseClip {
  const tracks = new Map<number, readonly BoneKeyframeRad[]>();
  const indexByName = new Map<string, number>();
  for (const joint of rig.joints) {
    indexByName.set(joint.name, joint.index);
  }

  for (const [boneName, frames] of Object.entries(authored.tracks)) {
    if (!frames || frames.length === 0) continue;
    const boneIdx = indexByName.get(boneName);
    if (boneIdx === undefined) {
      throw new Error(`Unknown hound bone "${boneName}" in clip "${authored.id}".`);
    }
    const sorted = [...frames]
      .sort((a, b) => a.t - b.t)
      .map((f) => ({
        t: f.t,
        rot: eulerDegToQuat(f.rotDeg[0], f.rotDeg[1], f.rotDeg[2]),
        posOffset: f.posOffset ?? { x: 0, y: 0, z: 0 },
      }));
    tracks.set(boneIdx, sorted);
  }

  return {
    id: authored.id,
    aliases: authored.aliases ?? [],
    durationSec: authored.durationSec,
    loop: authored.loop,
    tracks,
    pawPlantMarkers: authored.pawPlantMarkers ?? [],
    markers: authored.markers ?? [],
  };
}

interface HoundEntityPoseState {
  pose: EvaluatedPose;
  worldPosition: Vec3;
  yawRad: number;
  prevJawSocket: SocketTransformSample;
  currJawSocket: SocketTransformSample;
}

function sampleTrackAt(
  frames: readonly BoneKeyframeRad[],
  normalizedTime: number,
): { readonly rot: Quat; readonly posOffset: Vec3 } {
  const first = frames[0];
  if (!first) {
    return { rot: IDENTITY_QUAT, posOffset: { x: 0, y: 0, z: 0 } };
  }
  if (frames.length === 1 || normalizedTime <= first.t) {
    return { rot: first.rot, posOffset: first.posOffset };
  }
  const last = frames[frames.length - 1] ?? first;
  if (normalizedTime >= last.t) {
    return { rot: last.rot, posOffset: last.posOffset };
  }
  for (let i = 0; i < frames.length - 1; i += 1) {
    const a = frames[i];
    const b = frames[i + 1];
    if (!a || !b) continue;
    if (normalizedTime >= a.t && normalizedTime <= b.t) {
      const span = b.t - a.t;
      const alpha = span > 1e-8 ? (normalizedTime - a.t) / span : 0;
      return {
        rot: slerpQuat(a.rot, b.rot, alpha),
        posOffset: {
          x: a.posOffset.x + (b.posOffset.x - a.posOffset.x) * alpha,
          y: a.posOffset.y + (b.posOffset.y - a.posOffset.y) * alpha,
          z: a.posOffset.z + (b.posOffset.z - a.posOffset.z) * alpha,
        },
      };
    }
  }
  return { rot: last.rot, posOffset: last.posOffset };
}

export class HoundPoseEvaluator implements PoseEvaluationPort, WeaponSweepSamplerPort {
  readonly rig: HoundRigDefinition;
  private readonly clips = new Map<string, CompiledHoundPoseClip>();
  private readonly entities = new Map<string, HoundEntityPoseState>();
  private readonly jawSocketLocalMat: Mat4;

  constructor(
    clips: readonly HoundPoseClipAuthoring[] = [],
    rig: HoundRigDefinition = HOUND_RIG_DEF,
  ) {
    this.rig = rig;
    for (const clip of clips) {
      this.registerClip(clip);
    }
    const js = rig.sockets.jawBite;
    this.jawSocketLocalMat = composeLocalMat4(
      js.localPosition,
      eulerDegToQuat(js.localRotationDeg[0], js.localRotationDeg[1], js.localRotationDeg[2]),
    );
  }

  registerClip(clip: HoundPoseClipAuthoring): CompiledHoundPoseClip {
    const compiled = compileHoundPoseClip(clip, this.rig);
    this.clips.set(compiled.id, compiled);
    for (const alias of compiled.aliases) {
      this.clips.set(alias, compiled);
    }
    return compiled;
  }

  getClip(clipId: string): CompiledHoundPoseClip | undefined {
    return this.clips.get(clipId);
  }

  setEntityWorldTransform(entityId: string, position: Vec3, yawRad: number): void {
    const state = this.getOrCreateEntity(entityId);
    state.worldPosition = { ...position };
    state.yawRad = yawRad;
  }

  createBindPose(): EvaluatedPose {
    const localPositions: Vec3[] = [];
    const localRotations: Quat[] = [];
    const characterBoneMatrices: Mat4[] = [];
    const characterBonePositions: Vec3[] = [];

    for (const joint of this.rig.joints) {
      const lp = { ...joint.bindLocalPosition };
      const lr = IDENTITY_QUAT;
      localPositions.push(lp);
      localRotations.push(lr);
      const localMat = composeLocalMat4(lp, lr);
      const parentMat =
        joint.parentIndex !== null ? characterBoneMatrices[joint.parentIndex] : undefined;
      const absMat = parentMat ? multiplyMat4(localMat, parentMat) : localMat;
      characterBoneMatrices.push(absMat);
      characterBonePositions.push({
        x: absMat[12] ?? 0,
        y: absMat[13] ?? 0,
        z: absMat[14] ?? 0,
      });
    }

    return {
      localPositions,
      localRotations,
      characterBoneMatrices,
      characterBonePositions,
    };
  }

  evaluateClipPose(clipId: string, normalizedTime: number): EvaluatedPose {
    const clip = this.clips.get(clipId);
    if (!clip) {
      return this.createBindPose();
    }
    const t = clip.loop ? ((normalizedTime % 1) + 1) % 1 : Math.max(0, Math.min(1, normalizedTime));

    const localPositions: Vec3[] = [];
    const localRotations: Quat[] = [];
    const characterBoneMatrices: Mat4[] = [];
    const characterBonePositions: Vec3[] = [];

    for (const joint of this.rig.joints) {
      const track = clip.tracks.get(joint.index);
      const sampled = track
        ? sampleTrackAt(track, t)
        : { rot: IDENTITY_QUAT, posOffset: { x: 0, y: 0, z: 0 } };
      const pos: Vec3 = {
        x: joint.bindLocalPosition.x + sampled.posOffset.x,
        y: joint.bindLocalPosition.y + sampled.posOffset.y,
        z: joint.bindLocalPosition.z + sampled.posOffset.z,
      };
      localPositions.push(pos);
      localRotations.push(sampled.rot);

      const localMat = composeLocalMat4(pos, sampled.rot);
      const parentMat =
        joint.parentIndex !== null ? characterBoneMatrices[joint.parentIndex] : undefined;
      const absMat = parentMat ? multiplyMat4(localMat, parentMat) : localMat;
      characterBoneMatrices.push(absMat);
      characterBonePositions.push({
        x: absMat[12] ?? 0,
        y: absMat[13] ?? 0,
        z: absMat[14] ?? 0,
      });
    }

    return {
      localPositions,
      localRotations,
      characterBoneMatrices,
      characterBonePositions,
    };
  }

  private blendPoses(
    fromPose: EvaluatedPose,
    toPose: EvaluatedPose,
    weight: number,
  ): EvaluatedPose {
    const w = Math.max(0, Math.min(1, weight));
    if (w >= 0.9999) return toPose;
    if (w <= 0.0001) return fromPose;

    const localPositions: Vec3[] = [];
    const localRotations: Quat[] = [];
    const characterBoneMatrices: Mat4[] = [];
    const characterBonePositions: Vec3[] = [];

    for (const joint of this.rig.joints) {
      const pA = fromPose.localPositions[joint.index] ?? joint.bindLocalPosition;
      const pB = toPose.localPositions[joint.index] ?? joint.bindLocalPosition;
      const rA = fromPose.localRotations[joint.index] ?? IDENTITY_QUAT;
      const rB = toPose.localRotations[joint.index] ?? IDENTITY_QUAT;

      const pos: Vec3 = {
        x: pA.x + (pB.x - pA.x) * w,
        y: pA.y + (pB.y - pA.y) * w,
        z: pA.z + (pB.z - pA.z) * w,
      };
      const rot = slerpQuat(rA, rB, w);
      localPositions.push(pos);
      localRotations.push(rot);

      const localMat = composeLocalMat4(pos, rot);
      const parentMat =
        joint.parentIndex !== null ? characterBoneMatrices[joint.parentIndex] : undefined;
      const absMat = parentMat ? multiplyMat4(localMat, parentMat) : localMat;
      characterBoneMatrices.push(absMat);
      characterBonePositions.push({
        x: absMat[12] ?? 0,
        y: absMat[13] ?? 0,
        z: absMat[14] ?? 0,
      });
    }

    return {
      localPositions,
      localRotations,
      characterBoneMatrices,
      characterBonePositions,
    };
  }

  private computeJawSocketWorldSample(
    pose: EvaluatedPose,
    worldPosition: Vec3,
    yawRad: number,
    radiusOverride?: number,
  ): SocketTransformSample {
    const js = this.rig.sockets.jawBite;
    const boneIdx = HOUND_BONE_INDEX[js.parentBone];
    const boneAbsMat = pose.characterBoneMatrices[boneIdx];
    const entityWorldMat = composeLocalMat4(worldPosition, axisAngleQuat(0, 1, 0, yawRad));
    const socketCharMat = boneAbsMat
      ? multiplyMat4(this.jawSocketLocalMat, boneAbsMat)
      : this.jawSocketLocalMat;
    const socketWorldMat = multiplyMat4(socketCharMat, entityWorldMat);

    return {
      base: transformPointMat4(js.baseOffsetLocal, socketWorldMat),
      tip: transformPointMat4(js.tipOffsetLocal, socketWorldMat),
      radiusM: radiusOverride ?? js.defaultRadiusM,
    };
  }

  private getOrCreateEntity(entityId: string): HoundEntityPoseState {
    let state = this.entities.get(entityId);
    if (!state) {
      const bind = this.createBindPose();
      const zeroPos: Vec3 = { x: 0, y: 0, z: 0 };
      const jawSample = this.computeJawSocketWorldSample(bind, zeroPos, 0);
      state = {
        pose: bind,
        worldPosition: zeroPos,
        yawRad: 0,
        prevJawSocket: jawSample,
        currJawSocket: jawSample,
      };
      this.entities.set(entityId, state);
    }
    return state;
  }

  stepEntityPose(cmd: PoseAdvanceCommand): void {
    const state = this.getOrCreateEntity(cmd.entityId);
    state.prevJawSocket = state.currJawSocket;

    if (cmd.frozenByHitStop) {
      return;
    }

    const targetPose = this.evaluateClipPose(cmd.clipId, cmd.normalizedTime);
    state.pose =
      cmd.blendWeight >= 0.9999
        ? targetPose
        : this.blendPoses(state.pose, targetPose, cmd.blendWeight);

    state.currJawSocket = this.computeJawSocketWorldSample(
      state.pose,
      state.worldPosition,
      state.yawRad,
    );
  }

  sampleWeaponSocket(entityId: string, _weaponId: string): SocketTransformSample {
    return this.getOrCreateEntity(entityId).currJawSocket;
  }

  sampleTickSweep(
    attackInstanceId: string,
    attackerId: string,
    _weaponId: string,
    radiusM: number,
  ): WeaponSweepQuery {
    const state = this.getOrCreateEntity(attackerId);
    return {
      attackInstanceId,
      attackerId,
      prevBase: state.prevJawSocket.base,
      prevTip: state.prevJawSocket.tip,
      currBase: state.currJawSocket.base,
      currTip: state.currJawSocket.tip,
      radiusM,
    };
  }

  getEvaluatedPose(entityId: string): EvaluatedPose {
    return this.getOrCreateEntity(entityId).pose;
  }
}

export interface BabylonHoundRig {
  readonly skeleton: Skeleton;
  readonly bonesByName: Readonly<Record<HoundBoneName, Bone>>;
  readonly jawBiteSocket: TransformNode;
  attachSocketsToMesh(skinnedMesh: AbstractMesh): void;
  applyPose(pose: EvaluatedPose): void;
  dispose(): void;
}

export function createBabylonHoundRig(
  scene: Scene,
  namePrefix = 'ac-rig-hound',
  rigDef: HoundRigDefinition = HOUND_RIG_DEF,
): BabylonHoundRig {
  const skeleton = new Skeleton(`${namePrefix}-skeleton`, `${namePrefix}-id`, scene);
  const bones: Bone[] = [];
  const bonesRecord: Partial<Record<HoundBoneName, Bone>> = {};

  for (const joint of rigDef.joints) {
    const parentBone = joint.parentIndex !== null ? (bones[joint.parentIndex] ?? null) : null;
    const bindMatrix = Matrix.Translation(
      joint.bindLocalPosition.x,
      joint.bindLocalPosition.y,
      joint.bindLocalPosition.z,
    );
    const bone = new Bone(
      joint.name,
      skeleton,
      parentBone,
      bindMatrix,
      bindMatrix.clone(),
      bindMatrix.clone(),
      joint.index,
    );
    bones.push(bone);
    bonesRecord[joint.name] = bone;
  }

  skeleton.prepare(true);

  const js = rigDef.sockets.jawBite;
  const jawBiteSocket = new TransformNode(`${namePrefix}-${js.id}`, scene);
  jawBiteSocket.position = new Vector3(js.localPosition.x, js.localPosition.y, js.localPosition.z);
  const jq = eulerDegToQuat(js.localRotationDeg[0], js.localRotationDeg[1], js.localRotationDeg[2]);
  jawBiteSocket.rotationQuaternion = new Quaternion(jq.x, jq.y, jq.z, jq.w);

  const bonesByName = bonesRecord as Readonly<Record<HoundBoneName, Bone>>;

  const applyPose = (pose: EvaluatedPose): void => {
    for (const joint of rigDef.joints) {
      const bone = bones[joint.index];
      if (!bone) continue;
      const p = pose.localPositions[joint.index] ?? joint.bindLocalPosition;
      const r = pose.localRotations[joint.index] ?? IDENTITY_QUAT;
      bone.setPosition(new Vector3(p.x, p.y, p.z), Space.LOCAL);
      bone.setRotationQuaternion(new Quaternion(r.x, r.y, r.z, r.w), Space.LOCAL);
    }
    skeleton.prepare(true);
  };

  return {
    skeleton,
    bonesByName,
    jawBiteSocket,
    attachSocketsToMesh(skinnedMesh: AbstractMesh): void {
      jawBiteSocket.attachToBone(bonesByName[js.parentBone], skinnedMesh);
      jawBiteSocket.position.set(js.localPosition.x, js.localPosition.y, js.localPosition.z);
      jawBiteSocket.rotationQuaternion = new Quaternion(jq.x, jq.y, jq.z, jq.w);
    },
    applyPose,
    dispose(): void {
      jawBiteSocket.dispose();
      skeleton.dispose();
    },
  };
}
