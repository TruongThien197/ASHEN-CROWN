import {
  HUMANOID_RIG_DEF,
  PoseEvaluator,
  type BoneKeyframeDeg,
  type ClipEventMarker,
  type FootPlantMarker,
  type PoseClipAuthoring,
} from '../rigs/humanoid-rig';
import { HERO_IDLE_CLIP, HERO_LIGHT_01_CLIP, HERO_WALK_CLIP } from './hero-sample-clips';

export type HumanoidPoseClip = PoseClipAuthoring;

const RAD_TO_DEG = 180 / Math.PI;
const UPPER_LEG_LEN = 0.43;
const LOWER_LEG_LEN = 0.41;
const HIP_BIND_Y = 0.92;
const ANKLE_BIND_Y = 0.08;

function solveSagittalLegAnglesDeg(
  pelvisOffsetY: number,
  zTarget: number,
  yAnkleTarget: number,
): { readonly thighX: number; readonly kneeX: number; readonly footX: number } {
  const hipY = HIP_BIND_Y + pelvisOffsetY;
  const dy = hipY - yAnkleTarget;
  const dz = zTarget;
  const maxReach = UPPER_LEG_LEN + LOWER_LEG_LEN - 0.004;
  const minReach = 0.24;
  const dist = Math.max(minReach, Math.min(maxReach, Math.hypot(dz, dy)));

  const cosKnee =
    (UPPER_LEG_LEN * UPPER_LEG_LEN + LOWER_LEG_LEN * LOWER_LEG_LEN - dist * dist) /
    (2 * UPPER_LEG_LEN * LOWER_LEG_LEN);
  const interiorKnee = Math.acos(Math.max(-1, Math.min(1, cosKnee)));
  const kneeBendRad = Math.PI - interiorKnee;

  const cosAlpha =
    (UPPER_LEG_LEN * UPPER_LEG_LEN + dist * dist - LOWER_LEG_LEN * LOWER_LEG_LEN) /
    (2 * UPPER_LEG_LEN * dist);
  const alpha = Math.acos(Math.max(-1, Math.min(1, cosAlpha)));

  const forwardAngle = Math.atan2(dz, dy);
  const thighForwardRad = forwardAngle + alpha;
  const thighX = -thighForwardRad * RAD_TO_DEG;
  const kneeX = kneeBendRad * RAD_TO_DEG;
  const footX = -(thighX + kneeX);

  return { thighX, kneeX, footX };
}

interface TenStepLocomotionSpec {
  readonly id: string;
  readonly aliases: readonly string[];
  readonly speedMps: number;
  readonly stepDurationSec: number;
  readonly stanceDuty: number;
  readonly pelvisDropM: number;
  readonly pelvisBounceM: number;
  readonly swingLiftM: number;
  readonly pelvisPitchDeg: number;
  readonly spinePitchDeg: readonly [number, number, number];
  readonly headPitchDeg: number;
  readonly armSwingDeg: number;
  readonly swordSweepBackDeg: number;
  readonly capeBaseDeg: readonly [number, number, number];
}

function buildTenStepLocomotionClip(spec: TenStepLocomotionSpec): HumanoidPoseClip {
  const cycles = 5; // 5 * 2 = 10 steps
  const cycleDurationSec = spec.stepDurationSec * 2;
  const totalDurationSec = cycles * cycleDurationSec;

  // Dense phase samples per step hitting exact stance end boundary for zero interpolation drift
  const d = spec.stanceDuty;
  const stepPhases: readonly number[] = [0, d * 0.25, d * 0.5, d * 0.75, d, d + (1 - d) * 0.5];
  const samplesPerCycle = stepPhases.length * 2;
  const totalSamples = cycles * samplesPerCycle;

  const stepDistM = spec.speedMps * spec.stepDurationSec;
  const stanceTravelM = stepDistM * spec.stanceDuty;
  const halfStanceZ = stanceTravelM * 0.5;
  const flightExtraZ = 0.045;

  const pelvisFrames: BoneKeyframeDeg[] = [];
  const spine1Frames: BoneKeyframeDeg[] = [];
  const spine2Frames: BoneKeyframeDeg[] = [];
  const spine3Frames: BoneKeyframeDeg[] = [];
  const headFrames: BoneKeyframeDeg[] = [];
  const upperArmLFrames: BoneKeyframeDeg[] = [];
  const lowerArmLFrames: BoneKeyframeDeg[] = [];
  const upperArmRFrames: BoneKeyframeDeg[] = [];
  const lowerArmRFrames: BoneKeyframeDeg[] = [];
  const handRFrames: BoneKeyframeDeg[] = [];
  const upperLegLFrames: BoneKeyframeDeg[] = [];
  const lowerLegLFrames: BoneKeyframeDeg[] = [];
  const footLFrames: BoneKeyframeDeg[] = [];
  const upperLegRFrames: BoneKeyframeDeg[] = [];
  const lowerLegRFrames: BoneKeyframeDeg[] = [];
  const footRFrames: BoneKeyframeDeg[] = [];
  const cape1Frames: BoneKeyframeDeg[] = [];
  const cape2Frames: BoneKeyframeDeg[] = [];
  const cape3Frames: BoneKeyframeDeg[] = [];

  const evalLegTarget = (
    stepPhase: number,
    isActiveStanceLeg: boolean,
  ): { readonly z: number; readonly y: number; readonly planted: boolean } => {
    if (isActiveStanceLeg) {
      if (stepPhase <= d) {
        const s = stepPhase / d;
        return {
          z: halfStanceZ - stanceTravelM * s,
          y: ANKLE_BIND_Y,
          planted: true,
        };
      }
      // Late toe-off push into flight
      const u = (stepPhase - d) / (1 - d);
      const lift = Math.sin(u * Math.PI * 0.65) * spec.swingLiftM * 0.55;
      return {
        z: -halfStanceZ - flightExtraZ * Math.sin(u * Math.PI * 0.8),
        y: ANKLE_BIND_Y + lift,
        planted: false,
      };
    }

    // Opposite leg: finishes rear toe-off then drives forward into next heel strike (+halfStanceZ)
    if (stepPhase <= d) {
      const s = stepPhase / d;
      const smooth = 0.5 - 0.5 * Math.cos(Math.PI * s);
      const zStart = -halfStanceZ - flightExtraZ * 0.65;
      return {
        z: zStart + (halfStanceZ + 0.04 - zStart) * smooth,
        y: ANKLE_BIND_Y + spec.swingLiftM * Math.sin(Math.PI * Math.pow(s, 0.85)),
        planted: false,
      };
    }
    const u = (stepPhase - d) / (1 - d);
    return {
      z: halfStanceZ + 0.04 * (1 - u),
      y: ANKLE_BIND_Y + 0.035 * (1 - u),
      planted: false,
    };
  };

  for (let i = 0; i <= totalSamples; i += 1) {
    const cycleIdx = Math.floor(i / samplesPerCycle);
    const localSample = i % samplesPerCycle;
    const isSecondHalf = localSample >= stepPhases.length;
    const phaseInStep = stepPhases[localSample % stepPhases.length] ?? 0;

    const cycleFrac = (isSecondHalf ? 0.5 : 0) + phaseInStep * 0.5;
    const tNorm = Math.min(1, (cycleIdx + cycleFrac) / cycles);
    const leftActive = !isSecondHalf;

    // Vertical pelvis bounce: dipped during stance, rising smoothly in brief flight
    const stanceU = Math.min(1, phaseInStep / d);
    const flightU = phaseInStep > d ? (phaseInStep - d) / (1 - d) : 0;
    const pelvisOffsetY =
      phaseInStep <= d
        ? -spec.pelvisDropM + spec.pelvisBounceM * 0.35 * Math.sin(Math.PI * stanceU)
        : -spec.pelvisDropM + spec.pelvisBounceM * Math.sin(Math.PI * flightU);

    const cycleAngle = Math.PI * 2 * cycleFrac;
    const pelvisYawDeg = 6.0 * Math.cos(cycleAngle);
    const pelvisRollDeg = 2.8 * Math.sin(cycleAngle);
    const torsoYaw = -pelvisYawDeg * 0.7;

    const leftTarget = evalLegTarget(phaseInStep, leftActive);
    const rightTarget = evalLegTarget(phaseInStep, !leftActive);

    const legL = solveSagittalLegAnglesDeg(pelvisOffsetY, leftTarget.z, leftTarget.y);
    const legR = solveSagittalLegAnglesDeg(pelvisOffsetY, rightTarget.z, rightTarget.y);

    const footLPitch = leftTarget.planted ? legL.footX : legL.footX + 12 * Math.sin(cycleAngle);
    const footRPitch = rightTarget.planted ? legR.footX : legR.footX - 12 * Math.sin(cycleAngle);

    const armOsc = spec.armSwingDeg * Math.cos(cycleAngle);

    pelvisFrames.push({
      t: tNorm,
      rotDeg: [spec.pelvisPitchDeg, pelvisYawDeg, pelvisRollDeg],
      posOffset: { x: 0, y: pelvisOffsetY, z: 0 },
    });
    spine1Frames.push({ t: tNorm, rotDeg: [spec.spinePitchDeg[0], torsoYaw * 0.35, 0] });
    spine2Frames.push({ t: tNorm, rotDeg: [spec.spinePitchDeg[1], torsoYaw * 0.55, 0] });
    spine3Frames.push({ t: tNorm, rotDeg: [spec.spinePitchDeg[2], torsoYaw * 0.45, 0] });
    headFrames.push({ t: tNorm, rotDeg: [spec.headPitchDeg, -torsoYaw * 0.85, 0] });

    // Right arm abducted +Z (10..15 deg) so sword cleanly clears cape/hip
    upperArmRFrames.push({
      t: tNorm,
      rotDeg: [spec.swordSweepBackDeg - armOsc, -14, 12],
    });
    lowerArmRFrames.push({
      t: tNorm,
      rotDeg: [-32 - armOsc * 0.35, 0, 0],
    });
    handRFrames.push({
      t: tNorm,
      rotDeg: [14, -10, 14],
    });

    // Left shield arm pumping tightly forward-left
    upperArmLFrames.push({
      t: tNorm,
      rotDeg: [-18 + armOsc * 0.75, 18, 17],
    });
    lowerArmLFrames.push({
      t: tNorm,
      rotDeg: [-54 + armOsc * 0.25, 20, 0],
    });

    upperLegLFrames.push({ t: tNorm, rotDeg: [legL.thighX - spec.pelvisPitchDeg, 0, 0] });
    lowerLegLFrames.push({ t: tNorm, rotDeg: [legL.kneeX, 0, 0] });
    footLFrames.push({ t: tNorm, rotDeg: [footLPitch, 0, 0] });

    upperLegRFrames.push({ t: tNorm, rotDeg: [legR.thighX - spec.pelvisPitchDeg, 0, 0] });
    lowerLegRFrames.push({ t: tNorm, rotDeg: [legR.kneeX, 0, 0] });
    footRFrames.push({ t: tNorm, rotDeg: [footRPitch, 0, 0] });

    // Dynamic cape flow strictly <= 25 deg
    const capeOsc = 2.5 * Math.sin(cycleAngle);
    cape1Frames.push({
      t: tNorm,
      rotDeg: [spec.capeBaseDeg[0] + capeOsc, torsoYaw * 0.25, 0],
    });
    cape2Frames.push({
      t: tNorm,
      rotDeg: [spec.capeBaseDeg[1] - capeOsc * 0.7, torsoYaw * 0.35, 0],
    });
    cape3Frames.push({
      t: tNorm,
      rotDeg: [spec.capeBaseDeg[2] + capeOsc * 0.5, 0, 0],
    });
  }

  const footPlantMarkers: FootPlantMarker[] = [];
  const markers: ClipEventMarker[] = [];
  for (let step = 0; step < 10; step += 1) {
    const stepStart = step / 10;
    const stepEnd = stepStart + (spec.stanceDuty * 0.96) / 10;
    const foot = step % 2 === 0 ? 'foot_l' : 'foot_r';
    footPlantMarkers.push({
      foot,
      startNormalized: stepStart,
      endNormalized: stepEnd,
    });
    markers.push({
      id: `${spec.id}_step_${step + 1}_${foot}`,
      normalizedTime: stepStart,
      phase: 'foot_plant',
    });
  }

  return {
    id: spec.id,
    aliases: spec.aliases,
    durationSec: totalDurationSec,
    loop: true,
    tracks: {
      pelvis: pelvisFrames,
      spine_01: spine1Frames,
      spine_02: spine2Frames,
      spine_03: spine3Frames,
      head: headFrames,
      upper_arm_l: upperArmLFrames,
      lower_arm_l: lowerArmLFrames,
      upper_arm_r: upperArmRFrames,
      lower_arm_r: lowerArmRFrames,
      hand_r: handRFrames,
      upper_leg_l: upperLegLFrames,
      lower_leg_l: lowerLegLFrames,
      foot_l: footLFrames,
      upper_leg_r: upperLegRFrames,
      lower_leg_r: lowerLegRFrames,
      foot_r: footRFrames,
      cape_01: cape1Frames,
      cape_02: cape2Frames,
      cape_03: cape3Frames,
    },
    footPlantMarkers,
    markers,
  };
}

export const HERO_RUN_CLIP: HumanoidPoseClip = buildTenStepLocomotionClip({
  id: 'run',
  aliases: ['hero-run'],
  speedMps: 4.2,
  stepDurationSec: 0.28,
  stanceDuty: 0.6,
  pelvisDropM: 0.11,
  pelvisBounceM: 0.042,
  swingLiftM: 0.15,
  pelvisPitchDeg: 4,
  spinePitchDeg: [4, 5, 4],
  headPitchDeg: -12,
  armSwingDeg: 22,
  swordSweepBackDeg: 6,
  capeBaseDeg: [18, 15, 11],
});

export const HERO_SPRINT_CLIP: HumanoidPoseClip = buildTenStepLocomotionClip({
  id: 'sprint',
  aliases: ['hero-sprint'],
  speedMps: 6.0,
  stepDurationSec: 0.24,
  stanceDuty: 0.48,
  pelvisDropM: 0.125,
  pelvisBounceM: 0.052,
  swingLiftM: 0.19,
  pelvisPitchDeg: 6,
  spinePitchDeg: [6, 7, 5],
  headPitchDeg: -17,
  armSwingDeg: 26,
  swordSweepBackDeg: 18,
  capeBaseDeg: [22, 19, 15],
});

export const HERO_LOCOMOTION_CLIPS: readonly HumanoidPoseClip[] = [
  HERO_IDLE_CLIP,
  HERO_WALK_CLIP,
  HERO_RUN_CLIP,
  HERO_SPRINT_CLIP,
  HERO_LIGHT_01_CLIP,
];

export function createLocomotionPoseEvaluator(): PoseEvaluator {
  return new PoseEvaluator(HERO_LOCOMOTION_CLIPS, HUMANOID_RIG_DEF);
}
