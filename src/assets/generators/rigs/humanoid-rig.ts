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

export const HUMANOID_MAX_JOINTS = 32;
export const MAX_CAPE_ANGLE_DEG = 25;
export const MAX_CAPE_ANGLE_RAD = (MAX_CAPE_ANGLE_DEG * Math.PI) / 180;

export const HUMANOID_BONE_NAMES = [
  'root',
  'pelvis',
  'spine_01',
  'spine_02',
  'spine_03',
  'neck',
  'head',
  'clavicle_l',
  'upper_arm_l',
  'lower_arm_l',
  'hand_l',
  'clavicle_r',
  'upper_arm_r',
  'lower_arm_r',
  'hand_r',
  'upper_leg_l',
  'lower_leg_l',
  'foot_l',
  'upper_leg_r',
  'lower_leg_r',
  'foot_r',
  'cape_01',
  'cape_02',
  'cape_03',
] as const;

export type HumanoidBoneName = (typeof HUMANOID_BONE_NAMES)[number];

export const HUMANOID_BONE_INDEX: Readonly<Record<HumanoidBoneName, number>> = {
  root: 0,
  pelvis: 1,
  spine_01: 2,
  spine_02: 3,
  spine_03: 4,
  neck: 5,
  head: 6,
  clavicle_l: 7,
  upper_arm_l: 8,
  lower_arm_l: 9,
  hand_l: 10,
  clavicle_r: 11,
  upper_arm_r: 12,
  lower_arm_r: 13,
  hand_r: 14,
  upper_leg_l: 15,
  lower_leg_l: 16,
  foot_l: 17,
  upper_leg_r: 18,
  lower_leg_r: 19,
  foot_r: 20,
  cape_01: 21,
  cape_02: 22,
  cape_03: 23,
};

export interface Quat {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

export interface HumanoidJointDef {
  readonly index: number;
  readonly name: HumanoidBoneName;
  readonly parentIndex: number | null;
  readonly bindLocalPosition: Vec3;
  readonly isCapeChain: boolean;
}

export interface WeaponSocketDef {
  readonly id: 'socket_weapon_r' | 'socket_shield_l';
  readonly parentBone: HumanoidBoneName;
  readonly localPosition: Vec3;
  readonly localRotationDeg: readonly [number, number, number];
  readonly baseOffsetLocal: Vec3;
  readonly tipOffsetLocal: Vec3;
  readonly defaultRadiusM: number;
}

export interface HumanoidRigDefinition {
  readonly id: 'AC-RIG-HUMAN';
  readonly maxJoints: number;
  readonly joints: readonly HumanoidJointDef[];
  readonly sockets: {
    readonly weaponRight: WeaponSocketDef;
    readonly shieldLeft: WeaponSocketDef;
  };
}

/**
 * 24-bone humanoid rig (<= 32 joints).
 * Coordinate convention (Babylon left-handed): +Z forward, +Y up, +X right, -X left.
 */
export const HUMANOID_RIG_DEF: HumanoidRigDefinition = {
  id: 'AC-RIG-HUMAN',
  maxJoints: HUMANOID_MAX_JOINTS,
  joints: [
    {
      index: 0,
      name: 'root',
      parentIndex: null,
      bindLocalPosition: { x: 0, y: 0, z: 0 },
      isCapeChain: false,
    },
    {
      index: 1,
      name: 'pelvis',
      parentIndex: 0,
      bindLocalPosition: { x: 0, y: 0.96, z: 0 },
      isCapeChain: false,
    },
    {
      index: 2,
      name: 'spine_01',
      parentIndex: 1,
      bindLocalPosition: { x: 0, y: 0.12, z: 0 },
      isCapeChain: false,
    },
    {
      index: 3,
      name: 'spine_02',
      parentIndex: 2,
      bindLocalPosition: { x: 0, y: 0.16, z: 0 },
      isCapeChain: false,
    },
    {
      index: 4,
      name: 'spine_03',
      parentIndex: 3,
      bindLocalPosition: { x: 0, y: 0.17, z: 0 },
      isCapeChain: false,
    },
    {
      index: 5,
      name: 'neck',
      parentIndex: 4,
      bindLocalPosition: { x: 0, y: 0.14, z: 0 },
      isCapeChain: false,
    },
    {
      index: 6,
      name: 'head',
      parentIndex: 5,
      bindLocalPosition: { x: 0, y: 0.11, z: 0 },
      isCapeChain: false,
    },
    {
      index: 7,
      name: 'clavicle_l',
      parentIndex: 4,
      bindLocalPosition: { x: -0.06, y: 0.08, z: 0 },
      isCapeChain: false,
    },
    {
      index: 8,
      name: 'upper_arm_l',
      parentIndex: 7,
      bindLocalPosition: { x: -0.17, y: -0.02, z: 0 },
      isCapeChain: false,
    },
    {
      index: 9,
      name: 'lower_arm_l',
      parentIndex: 8,
      bindLocalPosition: { x: -0.04, y: -0.27, z: 0 },
      isCapeChain: false,
    },
    {
      index: 10,
      name: 'hand_l',
      parentIndex: 9,
      bindLocalPosition: { x: -0.02, y: -0.25, z: 0.02 },
      isCapeChain: false,
    },
    {
      index: 11,
      name: 'clavicle_r',
      parentIndex: 4,
      bindLocalPosition: { x: 0.06, y: 0.08, z: 0 },
      isCapeChain: false,
    },
    {
      index: 12,
      name: 'upper_arm_r',
      parentIndex: 11,
      bindLocalPosition: { x: 0.17, y: -0.02, z: 0 },
      isCapeChain: false,
    },
    {
      index: 13,
      name: 'lower_arm_r',
      parentIndex: 12,
      bindLocalPosition: { x: 0.04, y: -0.27, z: 0 },
      isCapeChain: false,
    },
    {
      index: 14,
      name: 'hand_r',
      parentIndex: 13,
      bindLocalPosition: { x: 0.02, y: -0.25, z: 0.02 },
      isCapeChain: false,
    },
    {
      index: 15,
      name: 'upper_leg_l',
      parentIndex: 1,
      bindLocalPosition: { x: -0.105, y: -0.04, z: 0 },
      isCapeChain: false,
    },
    {
      index: 16,
      name: 'lower_leg_l',
      parentIndex: 15,
      bindLocalPosition: { x: 0, y: -0.43, z: 0 },
      isCapeChain: false,
    },
    {
      index: 17,
      name: 'foot_l',
      parentIndex: 16,
      bindLocalPosition: { x: 0, y: -0.41, z: 0 },
      isCapeChain: false,
    },
    {
      index: 18,
      name: 'upper_leg_r',
      parentIndex: 1,
      bindLocalPosition: { x: 0.105, y: -0.04, z: 0 },
      isCapeChain: false,
    },
    {
      index: 19,
      name: 'lower_leg_r',
      parentIndex: 18,
      bindLocalPosition: { x: 0, y: -0.43, z: 0 },
      isCapeChain: false,
    },
    {
      index: 20,
      name: 'foot_r',
      parentIndex: 19,
      bindLocalPosition: { x: 0, y: -0.41, z: 0 },
      isCapeChain: false,
    },
    {
      index: 21,
      name: 'cape_01',
      parentIndex: 4,
      bindLocalPosition: { x: 0, y: 0.08, z: -0.14 },
      isCapeChain: true,
    },
    {
      index: 22,
      name: 'cape_02',
      parentIndex: 21,
      bindLocalPosition: { x: 0, y: -0.34, z: -0.03 },
      isCapeChain: true,
    },
    {
      index: 23,
      name: 'cape_03',
      parentIndex: 22,
      bindLocalPosition: { x: 0, y: -0.36, z: -0.03 },
      isCapeChain: true,
    },
  ],
  sockets: {
    weaponRight: {
      id: 'socket_weapon_r',
      parentBone: 'hand_r',
      localPosition: { x: 0, y: -0.05, z: 0.03 },
      localRotationDeg: [-72, 0, 0],
      baseOffsetLocal: { x: 0, y: 0.12, z: 0 },
      tipOffsetLocal: { x: 0, y: 0.91, z: 0 },
      defaultRadiusM: 0.09,
    },
    shieldLeft: {
      id: 'socket_shield_l',
      parentBone: 'lower_arm_l',
      localPosition: { x: -0.075, y: -0.17, z: 0.03 },
      localRotationDeg: [0, -90, 0],
      baseOffsetLocal: { x: 0, y: -0.32, z: 0 },
      tipOffsetLocal: { x: 0, y: 0.33, z: 0 },
      defaultRadiusM: 0.24,
    },
  },
};

export interface SkinWeightValidationResult {
  readonly valid: boolean;
  readonly vertexCount: number;
  readonly maxWeightSumError: number;
  readonly issues: readonly string[];
}

export function validateSkinWeights(
  matricesIndices: ArrayLike<number>,
  matricesWeights: ArrayLike<number>,
  boneCount: number,
  vertexCount: number,
  tolerance = 1e-4,
): SkinWeightValidationResult {
  const issues: string[] = [];
  const expectedLen = vertexCount * 4;
  if (matricesIndices.length !== expectedLen) {
    issues.push(`matricesIndices length ${matricesIndices.length} !== expected ${expectedLen}.`);
  }
  if (matricesWeights.length !== expectedLen) {
    issues.push(`matricesWeights length ${matricesWeights.length} !== expected ${expectedLen}.`);
  }
  if (issues.length > 0) {
    return { valid: false, vertexCount, maxWeightSumError: Number.POSITIVE_INFINITY, issues };
  }

  let maxWeightSumError = 0;
  for (let v = 0; v < vertexCount; v += 1) {
    const base = v * 4;
    let sum = 0;
    for (let k = 0; k < 4; k += 1) {
      const idx = matricesIndices[base + k] ?? -1;
      const w = matricesWeights[base + k] ?? Number.NaN;
      if (!Number.isInteger(idx) || idx < 0 || idx >= boneCount) {
        if (issues.length < 16) {
          issues.push(`Vertex ${v} slot ${k} invalid bone index ${idx} (boneCount=${boneCount}).`);
        }
      }
      if (!Number.isFinite(w) || w < 0) {
        if (issues.length < 16) {
          issues.push(`Vertex ${v} slot ${k} invalid weight ${w}.`);
        }
      } else {
        sum += w;
      }
    }
    const err = Math.abs(sum - 1.0);
    if (err > maxWeightSumError) {
      maxWeightSumError = err;
    }
    if (err > tolerance && issues.length < 16) {
      issues.push(
        `Vertex ${v} weight sum ${sum.toFixed(6)} deviates from 1.0 by ${err.toFixed(6)}.`,
      );
    }
  }

  return {
    valid: issues.length === 0,
    vertexCount,
    maxWeightSumError,
    issues,
  };
}

// ---------- Pure-TS Math Helpers (matching Babylon row-major convention) ----------

export const IDENTITY_QUAT: Quat = { x: 0, y: 0, z: 0, w: 1 };

export function normalizeQuat(q: Quat): Quat {
  const len = Math.hypot(q.x, q.y, q.z, q.w);
  if (len <= 1e-10) {
    return IDENTITY_QUAT;
  }
  const inv = 1 / len;
  return { x: q.x * inv, y: q.y * inv, z: q.z * inv, w: q.w * inv };
}

export function multiplyQuat(a: Quat, b: Quat): Quat {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

export function axisAngleQuat(ax: number, ay: number, az: number, angleRad: number): Quat {
  const half = angleRad * 0.5;
  const s = Math.sin(half);
  return { x: ax * s, y: ay * s, z: az * s, w: Math.cos(half) };
}

/** Converts authored degrees `[rx, ry, rz]` to unit quaternion (`qY * qX * qZ` order). */
export function eulerDegToQuat(rxDeg: number, ryDeg: number, rzDeg: number): Quat {
  const deg2rad = Math.PI / 180;
  const qx = axisAngleQuat(1, 0, 0, rxDeg * deg2rad);
  const qy = axisAngleQuat(0, 1, 0, ryDeg * deg2rad);
  const qz = axisAngleQuat(0, 0, 1, rzDeg * deg2rad);
  return normalizeQuat(multiplyQuat(multiplyQuat(qy, qx), qz));
}

export function slerpQuat(a: Quat, b: Quat, t: number): Quat {
  const clampedT = t < 0 ? 0 : t > 1 ? 1 : t;
  let bx = b.x;
  let by = b.y;
  let bz = b.z;
  let bw = b.w;
  let dot = a.x * bx + a.y * by + a.z * bz + a.w * bw;
  if (dot < 0) {
    dot = -dot;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }
  if (dot > 0.9995) {
    return normalizeQuat({
      x: a.x + (bx - a.x) * clampedT,
      y: a.y + (by - a.y) * clampedT,
      z: a.z + (bz - a.z) * clampedT,
      w: a.w + (bw - a.w) * clampedT,
    });
  }
  const theta0 = Math.acos(Math.min(1, dot));
  const theta = theta0 * clampedT;
  const sinTheta0 = Math.sin(theta0);
  const s0 = Math.cos(theta) - (dot * Math.sin(theta)) / sinTheta0;
  const s1 = Math.sin(theta) / sinTheta0;
  return {
    x: s0 * a.x + s1 * bx,
    y: s0 * a.y + s1 * by,
    z: s0 * a.z + s1 * bz,
    w: s0 * a.w + s1 * bw,
  };
}

export function clampQuatAngle(q: Quat, maxAngleRad: number): Quat {
  const nq = normalizeQuat(q);
  const wClamped = Math.max(-1, Math.min(1, nq.w < 0 ? -nq.w : nq.w));
  const angle = 2 * Math.acos(wClamped);
  if (angle <= maxAngleRad || angle <= 1e-8) {
    return nq;
  }
  const scale = Math.sin(maxAngleRad * 0.5) / Math.sin(angle * 0.5);
  const sign = nq.w < 0 ? -1 : 1;
  return {
    x: nq.x * sign * scale,
    y: nq.y * sign * scale,
    z: nq.z * sign * scale,
    w: Math.cos(maxAngleRad * 0.5),
  };
}

/** 4x4 row-major matrix stored as 16 numbers (`v' = v * M`). */
export type Mat4 = readonly number[];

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

  // Row-major matching Babylon Matrix.ComposeToRef / Quaternion.toRotationMatrix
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

export function getHumanoidBindWorldPositions(
  rig: HumanoidRigDefinition = HUMANOID_RIG_DEF,
): Readonly<Record<HumanoidBoneName, Vec3>> {
  const worldPositions = new Map<number, Vec3>();
  const record: Partial<Record<HumanoidBoneName, Vec3>> = {};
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
  return record as Readonly<Record<HumanoidBoneName, Vec3>>;
}

// ---------- Pose Curve Data Types ----------

export interface BoneKeyframeDeg {
  readonly t: number; // normalized [0, 1]
  readonly rotDeg: readonly [number, number, number];
  readonly posOffset?: Vec3;
}

export interface BoneKeyframeRad {
  readonly t: number;
  readonly rot: Quat;
  readonly posOffset: Vec3;
}

export interface FootPlantMarker {
  readonly foot: 'foot_l' | 'foot_r';
  readonly startNormalized: number;
  readonly endNormalized: number;
}

export interface ClipEventMarker {
  readonly id: string;
  readonly normalizedTime: number;
  readonly phase: 'anticipation' | 'active' | 'follow_through' | 'recovery' | 'foot_plant';
}

export interface PoseClipAuthoring {
  readonly id: string;
  readonly aliases?: readonly string[];
  readonly durationSec: number;
  readonly loop: boolean;
  readonly tracks: Partial<Record<HumanoidBoneName, readonly BoneKeyframeDeg[]>>;
  readonly footPlantMarkers?: readonly FootPlantMarker[];
  readonly markers?: readonly ClipEventMarker[];
}

export interface CompiledPoseClip {
  readonly id: string;
  readonly aliases: readonly string[];
  readonly durationSec: number;
  readonly loop: boolean;
  readonly tracks: ReadonlyMap<number, readonly BoneKeyframeRad[]>;
  readonly footPlantMarkers: readonly FootPlantMarker[];
  readonly markers: readonly ClipEventMarker[];
}

export function compilePoseClip(
  authored: PoseClipAuthoring,
  rig: HumanoidRigDefinition = HUMANOID_RIG_DEF,
): CompiledPoseClip {
  const tracks = new Map<number, readonly BoneKeyframeRad[]>();
  const indexByName = new Map<string, number>();
  for (const joint of rig.joints) {
    indexByName.set(joint.name, joint.index);
  }

  for (const [boneName, frames] of Object.entries(authored.tracks)) {
    if (!frames || frames.length === 0) continue;
    const boneIdx = indexByName.get(boneName);
    if (boneIdx === undefined) {
      throw new Error(`Unknown bone "${boneName}" in clip "${authored.id}".`);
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
    footPlantMarkers: authored.footPlantMarkers ?? [],
    markers: authored.markers ?? [],
  };
}

export interface EvaluatedPose {
  readonly localPositions: readonly Vec3[];
  readonly localRotations: readonly Quat[];
  readonly characterBoneMatrices: readonly Mat4[];
  readonly characterBonePositions: readonly Vec3[];
}

interface EntityPoseRuntimeState {
  pose: EvaluatedPose;
  worldPosition: Vec3;
  yawRad: number;
  prevWeaponSocket: SocketTransformSample;
  currWeaponSocket: SocketTransformSample;
  prevShieldSocket: SocketTransformSample;
  currShieldSocket: SocketTransformSample;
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

export class PoseEvaluator implements PoseEvaluationPort, WeaponSweepSamplerPort {
  readonly rig: HumanoidRigDefinition;
  private readonly clips = new Map<string, CompiledPoseClip>();
  private readonly entities = new Map<string, EntityPoseRuntimeState>();
  private readonly weaponSocketLocalMat: Mat4;
  private readonly shieldSocketLocalMat: Mat4;

  constructor(
    clips: readonly PoseClipAuthoring[] = [],
    rig: HumanoidRigDefinition = HUMANOID_RIG_DEF,
  ) {
    this.rig = rig;
    for (const clip of clips) {
      this.registerClip(clip);
    }

    const ws = rig.sockets.weaponRight;
    this.weaponSocketLocalMat = composeLocalMat4(
      ws.localPosition,
      eulerDegToQuat(ws.localRotationDeg[0], ws.localRotationDeg[1], ws.localRotationDeg[2]),
    );
    const ss = rig.sockets.shieldLeft;
    this.shieldSocketLocalMat = composeLocalMat4(
      ss.localPosition,
      eulerDegToQuat(ss.localRotationDeg[0], ss.localRotationDeg[1], ss.localRotationDeg[2]),
    );
  }

  registerClip(clip: PoseClipAuthoring): CompiledPoseClip {
    const compiled = compilePoseClip(clip, this.rig);
    this.clips.set(compiled.id, compiled);
    for (const alias of compiled.aliases) {
      this.clips.set(alias, compiled);
    }
    return compiled;
  }

  getClip(clipId: string): CompiledPoseClip | undefined {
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
      const rot = joint.isCapeChain ? clampQuatAngle(sampled.rot, MAX_CAPE_ANGLE_RAD) : sampled.rot;
      const pos: Vec3 = {
        x: joint.bindLocalPosition.x + sampled.posOffset.x,
        y: joint.bindLocalPosition.y + sampled.posOffset.y,
        z: joint.bindLocalPosition.z + sampled.posOffset.z,
      };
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
      let rot = slerpQuat(rA, rB, w);
      if (joint.isCapeChain) {
        rot = clampQuatAngle(rot, MAX_CAPE_ANGLE_RAD);
      }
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

  private computeSocketWorldSample(
    pose: EvaluatedPose,
    worldPosition: Vec3,
    yawRad: number,
    socketDef: WeaponSocketDef,
    socketLocalMat: Mat4,
    radiusOverride?: number,
  ): SocketTransformSample {
    const boneIdx = HUMANOID_BONE_INDEX[socketDef.parentBone];
    const boneAbsMat = pose.characterBoneMatrices[boneIdx];
    const entityWorldMat = composeLocalMat4(worldPosition, axisAngleQuat(0, 1, 0, yawRad));
    const socketCharMat = boneAbsMat ? multiplyMat4(socketLocalMat, boneAbsMat) : socketLocalMat;
    const socketWorldMat = multiplyMat4(socketCharMat, entityWorldMat);

    return {
      base: transformPointMat4(socketDef.baseOffsetLocal, socketWorldMat),
      tip: transformPointMat4(socketDef.tipOffsetLocal, socketWorldMat),
      radiusM: radiusOverride ?? socketDef.defaultRadiusM,
    };
  }

  private getOrCreateEntity(entityId: string): EntityPoseRuntimeState {
    let state = this.entities.get(entityId);
    if (!state) {
      const bind = this.createBindPose();
      const zeroPos: Vec3 = { x: 0, y: 0, z: 0 };
      const weapon = this.computeSocketWorldSample(
        bind,
        zeroPos,
        0,
        this.rig.sockets.weaponRight,
        this.weaponSocketLocalMat,
      );
      const shield = this.computeSocketWorldSample(
        bind,
        zeroPos,
        0,
        this.rig.sockets.shieldLeft,
        this.shieldSocketLocalMat,
      );
      state = {
        pose: bind,
        worldPosition: zeroPos,
        yawRad: 0,
        prevWeaponSocket: weapon,
        currWeaponSocket: weapon,
        prevShieldSocket: shield,
        currShieldSocket: shield,
      };
      this.entities.set(entityId, state);
    }
    return state;
  }

  stepEntityPose(cmd: PoseAdvanceCommand): void {
    const state = this.getOrCreateEntity(cmd.entityId);
    state.prevWeaponSocket = state.currWeaponSocket;
    state.prevShieldSocket = state.currShieldSocket;

    if (cmd.frozenByHitStop) {
      return;
    }

    const targetPose = this.evaluateClipPose(cmd.clipId, cmd.normalizedTime);
    state.pose =
      cmd.blendWeight >= 0.9999
        ? targetPose
        : this.blendPoses(state.pose, targetPose, cmd.blendWeight);

    state.currWeaponSocket = this.computeSocketWorldSample(
      state.pose,
      state.worldPosition,
      state.yawRad,
      this.rig.sockets.weaponRight,
      this.weaponSocketLocalMat,
    );
    state.currShieldSocket = this.computeSocketWorldSample(
      state.pose,
      state.worldPosition,
      state.yawRad,
      this.rig.sockets.shieldLeft,
      this.shieldSocketLocalMat,
    );
  }

  sampleWeaponSocket(entityId: string, weaponId: string): SocketTransformSample {
    const state = this.getOrCreateEntity(entityId);
    if (weaponId === 'shield-iron' || weaponId === 'AC-WPN-SHIELD') {
      return state.currShieldSocket;
    }
    return state.currWeaponSocket;
  }

  sampleTickSweep(
    attackInstanceId: string,
    attackerId: string,
    weaponId: string,
    radiusM: number,
  ): WeaponSweepQuery {
    const state = this.getOrCreateEntity(attackerId);
    const isShield = weaponId === 'shield-iron' || weaponId === 'AC-WPN-SHIELD';
    const prev = isShield ? state.prevShieldSocket : state.prevWeaponSocket;
    const curr = isShield ? state.currShieldSocket : state.currWeaponSocket;
    return {
      attackInstanceId,
      attackerId,
      prevBase: prev.base,
      prevTip: prev.tip,
      currBase: curr.base,
      currTip: curr.tip,
      radiusM,
    };
  }

  getEvaluatedPose(entityId: string): EvaluatedPose {
    return this.getOrCreateEntity(entityId).pose;
  }
}

// ---------- Babylon Skeleton Integration ----------

export interface BabylonHumanoidRig {
  readonly skeleton: Skeleton;
  readonly bonesByName: Readonly<Record<HumanoidBoneName, Bone>>;
  readonly weaponSocket: TransformNode;
  readonly shieldSocket: TransformNode;
  attachSocketsToMesh(skinnedMesh: AbstractMesh): void;
  applyPose(pose: EvaluatedPose): void;
  dispose(): void;
}

export function createBabylonHumanoidRig(
  scene: Scene,
  namePrefix = 'ac-rig-human',
  rigDef: HumanoidRigDefinition = HUMANOID_RIG_DEF,
): BabylonHumanoidRig {
  const skeleton = new Skeleton(`${namePrefix}-skeleton`, `${namePrefix}-id`, scene);
  const bones: Bone[] = [];
  const bonesRecord: Partial<Record<HumanoidBoneName, Bone>> = {};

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

  const ws = rigDef.sockets.weaponRight;
  const weaponSocket = new TransformNode(`${namePrefix}-${ws.id}`, scene);
  weaponSocket.position = new Vector3(ws.localPosition.x, ws.localPosition.y, ws.localPosition.z);
  const wq = eulerDegToQuat(ws.localRotationDeg[0], ws.localRotationDeg[1], ws.localRotationDeg[2]);
  weaponSocket.rotationQuaternion = new Quaternion(wq.x, wq.y, wq.z, wq.w);

  const ss = rigDef.sockets.shieldLeft;
  const shieldSocket = new TransformNode(`${namePrefix}-${ss.id}`, scene);
  shieldSocket.position = new Vector3(ss.localPosition.x, ss.localPosition.y, ss.localPosition.z);
  const sq = eulerDegToQuat(ss.localRotationDeg[0], ss.localRotationDeg[1], ss.localRotationDeg[2]);
  shieldSocket.rotationQuaternion = new Quaternion(sq.x, sq.y, sq.z, sq.w);

  const bonesByName = bonesRecord as Readonly<Record<HumanoidBoneName, Bone>>;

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
    weaponSocket,
    shieldSocket,
    attachSocketsToMesh(skinnedMesh: AbstractMesh): void {
      weaponSocket.attachToBone(bonesByName[ws.parentBone], skinnedMesh);
      weaponSocket.position.set(ws.localPosition.x, ws.localPosition.y, ws.localPosition.z);
      weaponSocket.rotationQuaternion = new Quaternion(wq.x, wq.y, wq.z, wq.w);

      shieldSocket.attachToBone(bonesByName[ss.parentBone], skinnedMesh);
      shieldSocket.position.set(ss.localPosition.x, ss.localPosition.y, ss.localPosition.z);
      shieldSocket.rotationQuaternion = new Quaternion(sq.x, sq.y, sq.z, sq.w);
    },
    applyPose,
    dispose(): void {
      weaponSocket.dispose();
      shieldSocket.dispose();
      skeleton.dispose();
    },
  };
}
