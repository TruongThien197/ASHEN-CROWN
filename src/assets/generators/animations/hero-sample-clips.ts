import {
  HUMANOID_RIG_DEF,
  PoseEvaluator,
  type BoneKeyframeDeg,
  type ClipEventMarker,
  type FootPlantMarker,
  type PoseClipAuthoring,
} from '../rigs/humanoid-rig';

const RAD_TO_DEG = 180 / Math.PI;
const UPPER_LEG_LEN = 0.43;
const LOWER_LEG_LEN = 0.41;
const HIP_BIND_Y = 0.92;
const ANKLE_BIND_Y = 0.08;

/**
 * Solves exact sagittal-plane (Y-Z) leg angles in degrees for given target ankle offset
 * relative to pelvis bind height (`pelvisOffsetY`) and local Z distance (`zTarget`).
 * Remember Babylon left-handed sign: -X rotation swings downward limb forward (+Z),
 * +X rotation bends knee backward (-Z).
 */
function solveSagittalLegAnglesDeg(
  pelvisOffsetY: number,
  zTarget: number,
  yAnkleTarget: number,
): { readonly thighX: number; readonly kneeX: number; readonly footX: number } {
  const hipY = HIP_BIND_Y + pelvisOffsetY;
  const dy = hipY - yAnkleTarget; // positive downward distance
  const dz = zTarget;
  const maxReach = UPPER_LEG_LEN + LOWER_LEG_LEN - 0.004;
  const minReach = 0.25;
  const dist = Math.max(minReach, Math.min(maxReach, Math.hypot(dz, dy)));

  const cosKnee =
    (UPPER_LEG_LEN * UPPER_LEG_LEN + LOWER_LEG_LEN * LOWER_LEG_LEN - dist * dist) /
    (2 * UPPER_LEG_LEN * LOWER_LEG_LEN);
  const interiorKnee = Math.acos(Math.max(-1, Math.min(1, cosKnee)));
  const kneeBendRad = Math.PI - interiorKnee; // >= 0

  const cosAlpha =
    (UPPER_LEG_LEN * UPPER_LEG_LEN + dist * dist - LOWER_LEG_LEN * LOWER_LEG_LEN) /
    (2 * UPPER_LEG_LEN * dist);
  const alpha = Math.acos(Math.max(-1, Math.min(1, cosAlpha)));

  // Angle of hip->ankle vector forward (+Z) from straight down (-Y)
  const forwardAngle = Math.atan2(dz, dy);
  // Thigh tilts forward by (forwardAngle + alpha) -> negative X rotation
  const thighForwardRad = forwardAngle + alpha;
  const thighX = -thighForwardRad * RAD_TO_DEG;
  const kneeX = kneeBendRad * RAD_TO_DEG;
  // Keep foot parallel to ground when planted
  const footX = -(thighX + kneeX);

  return { thighX, kneeX, footX };
}

function buildTenStepWalkClip(): PoseClipAuthoring {
  const cycles = 5; // 5 cycles * 2 steps = 10 steps
  const cycleDurationSec = 0.7; // 1.40m per cycle / 2.0 m/s = 0.70s
  const totalDurationSec = cycles * cycleDurationSec; // 3.50s
  const samplesPerCycle = 8;
  const totalSamples = cycles * samplesPerCycle;

  const pelvisFrames: BoneKeyframeDeg[] = [];
  const spine1Frames: BoneKeyframeDeg[] = [];
  const spine2Frames: BoneKeyframeDeg[] = [];
  const spine3Frames: BoneKeyframeDeg[] = [];
  const headFrames: BoneKeyframeDeg[] = [];
  const upperArmLFrames: BoneKeyframeDeg[] = [];
  const lowerArmLFrames: BoneKeyframeDeg[] = [];
  const upperArmRFrames: BoneKeyframeDeg[] = [];
  const lowerArmRFrames: BoneKeyframeDeg[] = [];
  const upperLegLFrames: BoneKeyframeDeg[] = [];
  const lowerLegLFrames: BoneKeyframeDeg[] = [];
  const footLFrames: BoneKeyframeDeg[] = [];
  const upperLegRFrames: BoneKeyframeDeg[] = [];
  const lowerLegRFrames: BoneKeyframeDeg[] = [];
  const footRFrames: BoneKeyframeDeg[] = [];
  const cape1Frames: BoneKeyframeDeg[] = [];
  const cape2Frames: BoneKeyframeDeg[] = [];
  const cape3Frames: BoneKeyframeDeg[] = [];

  const halfStrideZ = 0.35; // 0.70m per step at 2.0 m/s -> 0.35s per step

  for (let i = 0; i <= totalSamples; i += 1) {
    const tNorm = i / totalSamples;
    const cyclePhase = (i % samplesPerCycle) / samplesPerCycle; // [0, 1)
    const stepPhase = (cyclePhase * 2) % 1; // [0, 1) within current step
    const leftPlanted = cyclePhase < 0.5;

    // Smooth vertical pelvis bounce (lowest at heel strike/double support, highest at mid-stance)
    const pelvisOffsetY = -0.068 + 0.032 * Math.sin(Math.PI * stepPhase);
    const pelvisYawDeg = 4.5 * Math.cos(Math.PI * 2 * cyclePhase);
    const pelvisRollDeg = 2.0 * Math.sin(Math.PI * 2 * cyclePhase);

    // Planted foot moves backward linearly at exact -2.0 m/s in character space
    // Swing foot moves forward smoothly from -halfStrideZ to +halfStrideZ with toe clearance
    const plantedZ = halfStrideZ - 2 * halfStrideZ * stepPhase;
    const swingSmooth = 0.5 - 0.5 * Math.cos(Math.PI * stepPhase);
    const swingZ = -halfStrideZ + 2 * halfStrideZ * swingSmooth;
    const swingLiftY = ANKLE_BIND_Y + 0.085 * Math.sin(Math.PI * stepPhase);

    const zL = leftPlanted ? plantedZ : swingZ;
    const yL = leftPlanted ? ANKLE_BIND_Y : swingLiftY;
    const zR = leftPlanted ? swingZ : plantedZ;
    const yR = leftPlanted ? swingLiftY : ANKLE_BIND_Y;

    const legL = solveSagittalLegAnglesDeg(pelvisOffsetY, zL, yL);
    const legR = solveSagittalLegAnglesDeg(pelvisOffsetY, zR, yR);

    // Slight ankle pitch during swing toe-off/heel-strike, zero pitch when planted
    const swingPitchOffset = Math.sin(Math.PI * stepPhase) * 8;
    const footLPitch = leftPlanted ? legL.footX : legL.footX + swingPitchOffset;
    const footRPitch = leftPlanted ? legR.footX + swingPitchOffset : legR.footX;

    const torsoYaw = -pelvisYawDeg * 0.65;
    const armSwingDeg = 16 * Math.cos(Math.PI * 2 * cyclePhase);

    pelvisFrames.push({
      t: tNorm,
      rotDeg: [2, pelvisYawDeg, pelvisRollDeg],
      posOffset: { x: 0, y: pelvisOffsetY, z: 0 },
    });
    spine1Frames.push({ t: tNorm, rotDeg: [2.5, torsoYaw * 0.4, 0] });
    spine2Frames.push({ t: tNorm, rotDeg: [3.0, torsoYaw * 0.6, 0] });
    spine3Frames.push({ t: tNorm, rotDeg: [2.0, torsoYaw * 0.5, 0] });
    headFrames.push({ t: tNorm, rotDeg: [-4.5, -torsoYaw * 0.8, 0] });

    // Arms counter-swing naturally while shield stays slightly raised
    upperArmRFrames.push({
      t: tNorm,
      rotDeg: [6 - armSwingDeg, -8, -14],
    });
    lowerArmRFrames.push({
      t: tNorm,
      rotDeg: [-28 - armSwingDeg * 0.35, 0, 0],
    });
    upperArmLFrames.push({
      t: tNorm,
      rotDeg: [-14 + armSwingDeg * 0.55, 16, 15],
    });
    lowerArmLFrames.push({
      t: tNorm,
      rotDeg: [-44 + armSwingDeg * 0.25, 18, 0],
    });

    upperLegLFrames.push({ t: tNorm, rotDeg: [legL.thighX, 0, 0] });
    lowerLegLFrames.push({ t: tNorm, rotDeg: [legL.kneeX, 0, 0] });
    footLFrames.push({ t: tNorm, rotDeg: [footLPitch, 0, 0] });

    upperLegRFrames.push({ t: tNorm, rotDeg: [legR.thighX, 0, 0] });
    lowerLegRFrames.push({ t: tNorm, rotDeg: [legR.kneeX, 0, 0] });
    footRFrames.push({ t: tNorm, rotDeg: [footRPitch, 0, 0] });

    // Damped cape flow strictly <= 25 deg
    const capeOsc = 3 * Math.sin(Math.PI * 2 * cyclePhase);
    cape1Frames.push({ t: tNorm, rotDeg: [14 + capeOsc, torsoYaw * 0.3, 0] });
    cape2Frames.push({ t: tNorm, rotDeg: [11 - capeOsc * 0.8, torsoYaw * 0.4, 0] });
    cape3Frames.push({ t: tNorm, rotDeg: [8 + capeOsc * 0.6, 0, 0] });
  }

  const footPlantMarkers: FootPlantMarker[] = [];
  const markers: ClipEventMarker[] = [];
  for (let step = 0; step < 10; step += 1) {
    const startNormalized = step / 10;
    const endNormalized = (step + 1) / 10;
    const foot = step % 2 === 0 ? 'foot_l' : 'foot_r';
    footPlantMarkers.push({ foot, startNormalized, endNormalized });
    markers.push({
      id: `step_${step + 1}_${foot}`,
      normalizedTime: startNormalized,
      phase: 'foot_plant',
    });
  }

  return {
    id: 'hero-walk',
    aliases: ['walk'],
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

export const HERO_IDLE_CLIP: PoseClipAuthoring = {
  id: 'hero-idle',
  aliases: ['idle'],
  durationSec: 2.4,
  loop: true,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: [0, 4, 0], posOffset: { x: 0, y: -0.022, z: 0 } },
      { t: 0.5, rotDeg: [0.5, 4, 0], posOffset: { x: 0, y: -0.015, z: 0 } },
      { t: 1.0, rotDeg: [0, 4, 0], posOffset: { x: 0, y: -0.022, z: 0 } },
    ],
    spine_01: [
      { t: 0.0, rotDeg: [2, -2, 0] },
      { t: 0.5, rotDeg: [1, -2, 0] },
      { t: 1.0, rotDeg: [2, -2, 0] },
    ],
    spine_02: [
      { t: 0.0, rotDeg: [3, -2, 0] },
      { t: 0.5, rotDeg: [1.5, -2, 0] },
      { t: 1.0, rotDeg: [3, -2, 0] },
    ],
    spine_03: [
      { t: 0.0, rotDeg: [2, 0, 0] },
      { t: 0.5, rotDeg: [0.5, 0, 0] },
      { t: 1.0, rotDeg: [2, 0, 0] },
    ],
    head: [
      { t: 0.0, rotDeg: [-3, -2, 0] },
      { t: 0.5, rotDeg: [-1.5, -2, 0] },
      { t: 1.0, rotDeg: [-3, -2, 0] },
    ],
    clavicle_l: [
      { t: 0.0, rotDeg: [0, 0, 2] },
      { t: 0.5, rotDeg: [0, 0, 4] },
      { t: 1.0, rotDeg: [0, 0, 2] },
    ],
    upper_arm_l: [
      { t: 0.0, rotDeg: [-14, 16, 15] },
      { t: 0.5, rotDeg: [-16, 16, 17] },
      { t: 1.0, rotDeg: [-14, 16, 15] },
    ],
    lower_arm_l: [
      { t: 0.0, rotDeg: [-44, 18, 0] },
      { t: 0.5, rotDeg: [-46, 18, 0] },
      { t: 1.0, rotDeg: [-44, 18, 0] },
    ],
    clavicle_r: [
      { t: 0.0, rotDeg: [0, 0, -2] },
      { t: 0.5, rotDeg: [0, 0, -4] },
      { t: 1.0, rotDeg: [0, 0, -2] },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: [2, -14, 10] },
      { t: 0.5, rotDeg: [0, -14, 12] },
      { t: 1.0, rotDeg: [2, -14, 10] },
    ],
    lower_arm_r: [
      { t: 0.0, rotDeg: [-30, 0, 0] },
      { t: 0.5, rotDeg: [-32, 0, 0] },
      { t: 1.0, rotDeg: [-30, 0, 0] },
    ],
    hand_r: [
      { t: 0.0, rotDeg: [16, -10, 14] },
      { t: 0.5, rotDeg: [14, -10, 16] },
      { t: 1.0, rotDeg: [16, -10, 14] },
    ],
    upper_leg_l: [{ t: 0.0, rotDeg: [-8, -6, 2] }],
    lower_leg_l: [{ t: 0.0, rotDeg: [14, 0, 0] }],
    foot_l: [{ t: 0.0, rotDeg: [-6, 0, -2] }],
    upper_leg_r: [{ t: 0.0, rotDeg: [4, 8, -2] }],
    lower_leg_r: [{ t: 0.0, rotDeg: [10, 0, 0] }],
    foot_r: [{ t: 0.0, rotDeg: [-14, 0, 2] }],
    cape_01: [
      { t: 0.0, rotDeg: [11, 0, 0] },
      { t: 0.5, rotDeg: [14, 1, 0] },
      { t: 1.0, rotDeg: [11, 0, 0] },
    ],
    cape_02: [
      { t: 0.0, rotDeg: [8, 0, 0] },
      { t: 0.5, rotDeg: [11, -1, 0] },
      { t: 1.0, rotDeg: [8, 0, 0] },
    ],
    cape_03: [
      { t: 0.0, rotDeg: [4, 0, 0] },
      { t: 0.5, rotDeg: [7, 1, 0] },
      { t: 1.0, rotDeg: [4, 0, 0] },
    ],
  },
};

export const HERO_WALK_CLIP: PoseClipAuthoring = buildTenStepWalkClip();

/**
 * Player Light Slash I (`player-light-1` / `hero-light-1` / `light_01`):
 * 180ms anticipation -> 110ms active sweep -> 260ms follow-through/recovery (550ms total).
 */
export const HERO_LIGHT_01_CLIP: PoseClipAuthoring = {
  id: 'hero-light-1',
  aliases: ['light_01', 'player-light-1'],
  durationSec: 0.55,
  loop: false,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: [0, 4, 0], posOffset: { x: 0, y: -0.025, z: 0 } },
      { t: 0.16, rotDeg: [4, 16, 0], posOffset: { x: 0, y: -0.045, z: -0.02 } },
      { t: 0.327, rotDeg: [6, 10, 0], posOffset: { x: 0, y: -0.055, z: 0.03 } },
      { t: 0.427, rotDeg: [8, -14, 0], posOffset: { x: 0, y: -0.06, z: 0.06 } },
      { t: 0.527, rotDeg: [6, -24, 0], posOffset: { x: 0, y: -0.05, z: 0.06 } },
      { t: 0.76, rotDeg: [4, -14, 0], posOffset: { x: 0, y: -0.035, z: 0.03 } },
      { t: 1.0, rotDeg: [0, 4, 0], posOffset: { x: 0, y: -0.022, z: 0 } },
    ],
    spine_01: [
      { t: 0.0, rotDeg: [2, -2, 0] },
      { t: 0.16, rotDeg: [4, 12, -4] },
      { t: 0.327, rotDeg: [8, 6, -2] },
      { t: 0.427, rotDeg: [10, -14, 3] },
      { t: 0.527, rotDeg: [8, -22, 4] },
      { t: 0.76, rotDeg: [4, -10, 2] },
      { t: 1.0, rotDeg: [2, -2, 0] },
    ],
    spine_02: [
      { t: 0.0, rotDeg: [3, -2, 0] },
      { t: 0.16, rotDeg: [2, 16, -4] },
      { t: 0.327, rotDeg: [6, 8, 0] },
      { t: 0.427, rotDeg: [10, -16, 4] },
      { t: 0.527, rotDeg: [8, -24, 5] },
      { t: 0.76, rotDeg: [5, -10, 2] },
      { t: 1.0, rotDeg: [3, -2, 0] },
    ],
    spine_03: [
      { t: 0.0, rotDeg: [2, 0, 0] },
      { t: 0.16, rotDeg: [0, 12, -2] },
      { t: 0.327, rotDeg: [4, 6, 0] },
      { t: 0.427, rotDeg: [6, -12, 2] },
      { t: 0.527, rotDeg: [5, -18, 2] },
      { t: 1.0, rotDeg: [2, 0, 0] },
    ],
    head: [
      { t: 0.0, rotDeg: [-3, -2, 0] },
      { t: 0.16, rotDeg: [-2, -28, 0] },
      { t: 0.427, rotDeg: [-6, 26, 0] },
      { t: 0.527, rotDeg: [-5, 34, 0] },
      { t: 1.0, rotDeg: [-3, -2, 0] },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: [5, -10, -15] },
      { t: 0.16, rotDeg: [28, 32, 34] }, // Wind-up high & right
      { t: 0.327, rotDeg: [-36, 28, 22] }, // Active start sweeping forward
      { t: 0.427, rotDeg: [-72, -16, -8] }, // Mid active across chest
      { t: 0.527, rotDeg: [-48, -46, -24] }, // Active end across left hip
      { t: 0.76, rotDeg: [-20, -28, -20] },
      { t: 1.0, rotDeg: [5, -10, -15] },
    ],
    lower_arm_r: [
      { t: 0.0, rotDeg: [-32, 0, 0] },
      { t: 0.16, rotDeg: [-64, 0, 0] },
      { t: 0.327, rotDeg: [-24, 0, 0] },
      { t: 0.427, rotDeg: [-14, -18, 0] },
      { t: 0.527, rotDeg: [-26, -24, 0] },
      { t: 1.0, rotDeg: [-32, 0, 0] },
    ],
    hand_r: [
      { t: 0.0, rotDeg: [0, 0, 0] },
      { t: 0.16, rotDeg: [14, 0, 12] },
      { t: 0.427, rotDeg: [-22, -14, -10] },
      { t: 0.527, rotDeg: [-18, -20, -14] },
      { t: 1.0, rotDeg: [0, 0, 0] },
    ],
    upper_arm_l: [
      { t: 0.0, rotDeg: [-14, 16, 15] },
      { t: 0.16, rotDeg: [-26, 22, 20] },
      { t: 0.427, rotDeg: [8, 8, 28] }, // Shield tucked back-left out of blade arc
      { t: 0.527, rotDeg: [12, 6, 30] },
      { t: 1.0, rotDeg: [-14, 16, 15] },
    ],
    lower_arm_l: [
      { t: 0.0, rotDeg: [-44, 18, 0] },
      { t: 0.427, rotDeg: [-58, 24, 0] },
      { t: 1.0, rotDeg: [-44, 18, 0] },
    ],
    upper_leg_l: [
      { t: 0.0, rotDeg: [-8, -6, 2] },
      { t: 0.16, rotDeg: [-14, -4, 2] },
      { t: 0.427, rotDeg: [-24, 0, 2] },
      { t: 0.527, rotDeg: [-22, 0, 2] },
      { t: 1.0, rotDeg: [-8, -6, 2] },
    ],
    lower_leg_l: [
      { t: 0.0, rotDeg: [14, 0, 0] },
      { t: 0.427, rotDeg: [34, 0, 0] },
      { t: 1.0, rotDeg: [14, 0, 0] },
    ],
    foot_l: [
      { t: 0.0, rotDeg: [-6, 0, -2] },
      { t: 0.427, rotDeg: [-10, 0, -2] },
      { t: 1.0, rotDeg: [-6, 0, -2] },
    ],
    upper_leg_r: [
      { t: 0.0, rotDeg: [4, 8, -2] },
      { t: 0.16, rotDeg: [12, 8, -2] },
      { t: 0.427, rotDeg: [22, 12, -2] },
      { t: 1.0, rotDeg: [4, 8, -2] },
    ],
    lower_leg_r: [
      { t: 0.0, rotDeg: [10, 0, 0] },
      { t: 0.427, rotDeg: [16, 0, 0] },
      { t: 1.0, rotDeg: [10, 0, 0] },
    ],
    foot_r: [
      { t: 0.0, rotDeg: [-14, 0, 2] },
      { t: 0.427, rotDeg: [-26, 0, 2] },
      { t: 1.0, rotDeg: [-14, 0, 2] },
    ],
    cape_01: [
      { t: 0.0, rotDeg: [7, 0, 0] },
      { t: 0.16, rotDeg: [14, -12, 0] },
      { t: 0.427, rotDeg: [20, 14, 0] },
      { t: 0.527, rotDeg: [22, 18, 0] },
      { t: 1.0, rotDeg: [7, 0, 0] },
    ],
    cape_02: [
      { t: 0.0, rotDeg: [5, 0, 0] },
      { t: 0.427, rotDeg: [16, 12, 0] },
      { t: 1.0, rotDeg: [5, 0, 0] },
    ],
    cape_03: [
      { t: 0.0, rotDeg: [4, 0, 0] },
      { t: 0.527, rotDeg: [14, 14, 0] },
      { t: 1.0, rotDeg: [4, 0, 0] },
    ],
  },
  markers: [
    { id: 'anticipation_start', normalizedTime: 0.0, phase: 'anticipation' },
    { id: 'attack_active_start', normalizedTime: 180 / 550, phase: 'active' },
    { id: 'attack_active_end', normalizedTime: 290 / 550, phase: 'follow_through' },
    { id: 'recovery_end', normalizedTime: 1.0, phase: 'recovery' },
  ],
};

export const HERO_SAMPLE_CLIPS: readonly PoseClipAuthoring[] = [
  HERO_IDLE_CLIP,
  HERO_WALK_CLIP,
  HERO_LIGHT_01_CLIP,
];

export function createHeroPoseEvaluator(): PoseEvaluator {
  return new PoseEvaluator(HERO_SAMPLE_CLIPS, HUMANOID_RIG_DEF);
}
