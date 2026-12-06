import type { Vec3 } from '../physics/physics-port';

export interface SocketTransformSample {
  readonly base: Vec3;
  readonly tip: Vec3;
  readonly radiusM: number;
}

export interface PoseAdvanceCommand {
  readonly entityId: string;
  readonly clipId: string;
  readonly normalizedTime: number;
  readonly blendWeight: number;
  readonly frozenByHitStop: boolean;
}

export interface WeaponSweepQuery {
  readonly attackInstanceId: string;
  readonly attackerId: string;
  readonly prevBase: Vec3;
  readonly prevTip: Vec3;
  readonly currBase: Vec3;
  readonly currTip: Vec3;
  readonly radiusM: number;
}

export interface PoseEvaluationPort {
  stepEntityPose(cmd: PoseAdvanceCommand): void;
  sampleWeaponSocket(entityId: string, weaponId: string): SocketTransformSample;
}

export interface WeaponSweepSamplerPort {
  sampleTickSweep(
    attackInstanceId: string,
    attackerId: string,
    weaponId: string,
    radiusM: number,
  ): WeaponSweepQuery;
}
