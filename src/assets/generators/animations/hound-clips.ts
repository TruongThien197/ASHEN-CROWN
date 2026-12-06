import {
  HOUND_RIG_DEF,
  HoundPoseEvaluator,
  type HoundPawPlantMarker,
  type HoundPoseClipAuthoring,
} from '../rigs/hound-rig';
import type { BoneKeyframeDeg } from '../rigs/humanoid-rig';

const RAD_TO_DEG = 180 / Math.PI;
const FORE_L1 = 0.44;
const FORE_L2 = 0.48;
const FORE_SHOULDER_BIND_Y = 1.04;
const FORE_ANKLE_BIND_Y = 0.12;

const BACK_L1 = 0.42;
const BACK_L2 = 0.41;
const BACK_HIP_BIND_Y = 0.94;
const BACK_ANKLE_BIND_Y = 0.11;

/**
 * Exact 2-bone sagittal-plane IK solving `upperX`, `lowerX`, `pawX` (degrees)
 * in Babylon left-handed coordinates (`-X` swings downward limb toward `+Z`).
 * `bendSign = -1` places mid-joint toward `-Z` (canine elbow);
 * `bendSign = +1` places mid-joint toward `+Z` (canine stifle/knee).
 */
function solveHoundLegIkDeg(
  hipBindY: number,
  pelvisOffsetY: number,
  targetZ: number,
  targetY: number,
  l1: number,
  l2: number,
  bendSign: -1 | 1,
): { readonly upperX: number; readonly lowerX: number; readonly pawX: number } {
  const hipY = hipBindY + pelvisOffsetY;
  const dy = hipY - targetY;
  const dz = targetZ;
  const maxReach = l1 + l2 - 0.004;
  const minReach = 0.24;
  const dist = Math.max(minReach, Math.min(maxReach, Math.hypot(dz, dy)));

  const cosKnee = (l1 * l1 + l2 * l2 - dist * dist) / (2 * l1 * l2);
  const interior = Math.acos(Math.max(-1, Math.min(1, cosKnee)));
  const bendRad = Math.PI - interior;

  const cosAlpha = (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist);
  const alpha = Math.acos(Math.max(-1, Math.min(1, cosAlpha)));
  const forwardAngle = Math.atan2(dz, dy);

  const upperForwardRad = bendSign > 0 ? forwardAngle + alpha : forwardAngle - alpha;
  const upperX = -upperForwardRad * RAD_TO_DEG;
  const lowerX = bendSign * bendRad * RAD_TO_DEG;
  const pawX = -(upperX + lowerX);
  return { upperX, lowerX, pawX };
}

function buildIdleClip(): HoundPoseClipAuthoring {
  const samples = 8;
  const pelvisFrames: BoneKeyframeDeg[] = [];
  const chestFrames: BoneKeyframeDeg[] = [];
  const headFrames: BoneKeyframeDeg[] = [];
  const jawFrames: BoneKeyframeDeg[] = [];
  const tail1Frames: BoneKeyframeDeg[] = [];
  const tail2Frames: BoneKeyframeDeg[] = [];
  const fl1: BoneKeyframeDeg[] = [];
  const fl2: BoneKeyframeDeg[] = [];
  const fl3: BoneKeyframeDeg[] = [];
  const fr1: BoneKeyframeDeg[] = [];
  const fr2: BoneKeyframeDeg[] = [];
  const fr3: BoneKeyframeDeg[] = [];
  const bl1: BoneKeyframeDeg[] = [];
  const bl2: BoneKeyframeDeg[] = [];
  const bl3: BoneKeyframeDeg[] = [];
  const br1: BoneKeyframeDeg[] = [];
  const br2: BoneKeyframeDeg[] = [];
  const br3: BoneKeyframeDeg[] = [];

  for (let i = 0; i <= samples; i += 1) {
    const t = i / samples;
    const breath = Math.sin(t * Math.PI * 2);
    const pelvisY = -0.045 + breath * 0.012;

    const fore = solveHoundLegIkDeg(
      FORE_SHOULDER_BIND_Y,
      pelvisY,
      0.02,
      FORE_ANKLE_BIND_Y,
      FORE_L1,
      FORE_L2,
      -1,
    );
    const back = solveHoundLegIkDeg(
      BACK_HIP_BIND_Y,
      pelvisY,
      -0.02,
      BACK_ANKLE_BIND_Y,
      BACK_L1,
      BACK_L2,
      1,
    );

    pelvisFrames.push({ t, rotDeg: [0, 0, 0], posOffset: { x: 0, y: pelvisY, z: 0 } });
    chestFrames.push({ t, rotDeg: [breath * 1.4, 0, 0] });
    headFrames.push({ t, rotDeg: [-4 + breath * 2.2, Math.sin(t * Math.PI * 2) * 3.5, 0] });
    jawFrames.push({ t, rotDeg: [8 + breath * 3.5, 0, 0] });
    tail1Frames.push({ t, rotDeg: [-8 + breath * 4, Math.sin(t * Math.PI * 2) * 9, 0] });
    tail2Frames.push({ t, rotDeg: [10 - breath * 3, Math.cos(t * Math.PI * 2) * 11, 0] });

    fl1.push({ t, rotDeg: [fore.upperX, 0, 0] });
    fl2.push({ t, rotDeg: [fore.lowerX, 0, 0] });
    fl3.push({ t, rotDeg: [fore.pawX, 0, 0] });
    fr1.push({ t, rotDeg: [fore.upperX, 0, 0] });
    fr2.push({ t, rotDeg: [fore.lowerX, 0, 0] });
    fr3.push({ t, rotDeg: [fore.pawX, 0, 0] });

    bl1.push({ t, rotDeg: [back.upperX, 0, 0] });
    bl2.push({ t, rotDeg: [back.lowerX, 0, 0] });
    bl3.push({ t, rotDeg: [back.pawX, 0, 0] });
    br1.push({ t, rotDeg: [back.upperX, 0, 0] });
    br2.push({ t, rotDeg: [back.lowerX, 0, 0] });
    br3.push({ t, rotDeg: [back.pawX, 0, 0] });
  }

  return {
    id: 'hound-idle',
    aliases: ['idle'],
    durationSec: 1.8,
    loop: true,
    tracks: {
      pelvis: pelvisFrames,
      chest: chestFrames,
      head: headFrames,
      jaw: jawFrames,
      tail_01: tail1Frames,
      tail_02: tail2Frames,
      leg_fl_1: fl1,
      leg_fl_2: fl2,
      leg_fl_3: fl3,
      leg_fr_1: fr1,
      leg_fr_2: fr2,
      leg_fr_3: fr3,
      leg_bl_1: bl1,
      leg_bl_2: bl2,
      leg_bl_3: bl3,
      leg_br_1: br1,
      leg_br_2: br2,
      leg_br_3: br3,
    },
  };
}

/**
 * Builds an alternating diagonal quadruped gait (`FL+BR` vs `FR+BL`)
 * with 2-bone sagittal IK so planted paws match horizontal ground stride velocity
 * within <= 0.12m paw slide.
 */
function buildDiagonalGaitClip(config: {
  readonly id: string;
  readonly aliases: readonly string[];
  readonly durationSec: number;
  readonly halfStrideZ: number;
  readonly liftHeightM: number;
  readonly baseDropY: number;
  readonly bounceAmpY: number;
  readonly jawOpenDeg: number;
  readonly lateralYawDeg: number;
}): HoundPoseClipAuthoring {
  const samples = 24;
  const pelvisFrames: BoneKeyframeDeg[] = [];
  const spine1Frames: BoneKeyframeDeg[] = [];
  const spine2Frames: BoneKeyframeDeg[] = [];
  const neckFrames: BoneKeyframeDeg[] = [];
  const headFrames: BoneKeyframeDeg[] = [];
  const jawFrames: BoneKeyframeDeg[] = [];
  const tail1Frames: BoneKeyframeDeg[] = [];
  const tail2Frames: BoneKeyframeDeg[] = [];

  const fl1: BoneKeyframeDeg[] = [];
  const fl2: BoneKeyframeDeg[] = [];
  const fl3: BoneKeyframeDeg[] = [];
  const fr1: BoneKeyframeDeg[] = [];
  const fr2: BoneKeyframeDeg[] = [];
  const fr3: BoneKeyframeDeg[] = [];
  const bl1: BoneKeyframeDeg[] = [];
  const bl2: BoneKeyframeDeg[] = [];
  const bl3: BoneKeyframeDeg[] = [];
  const br1: BoneKeyframeDeg[] = [];
  const br2: BoneKeyframeDeg[] = [];
  const br3: BoneKeyframeDeg[] = [];

  for (let i = 0; i <= samples; i += 1) {
    const t = i / samples;
    const cyclePhase = t % 1;
    const pairAPlanted = cyclePhase < 0.5; // FL + BR planted in [0, 0.5), FR + BL in [0.5, 1)
    const stepPhase = (cyclePhase * 2) % 1;

    const pelvisY = config.baseDropY + config.bounceAmpY * Math.sin(Math.PI * stepPhase);
    const bodyYaw = config.lateralYawDeg + Math.cos(cyclePhase * Math.PI * 2) * 3.0;

    // Planted pair moves smoothly -Z relative to body; swing pair arcs +Z with ground clearance
    const plantedZ = config.halfStrideZ - 2 * config.halfStrideZ * stepPhase;
    const swingEase = 0.5 - 0.5 * Math.cos(Math.PI * stepPhase);
    const swingZ = -config.halfStrideZ + 2 * config.halfStrideZ * swingEase;
    const swingLift = config.liftHeightM * Math.sin(Math.PI * stepPhase);

    const zFL = pairAPlanted ? plantedZ : swingZ;
    const yFL = pairAPlanted ? FORE_ANKLE_BIND_Y : FORE_ANKLE_BIND_Y + swingLift;
    const zFR = pairAPlanted ? swingZ : plantedZ;
    const yFR = pairAPlanted ? FORE_ANKLE_BIND_Y + swingLift : FORE_ANKLE_BIND_Y;

    const zBR = pairAPlanted ? plantedZ : swingZ;
    const yBR = pairAPlanted ? BACK_ANKLE_BIND_Y : BACK_ANKLE_BIND_Y + swingLift;
    const zBL = pairAPlanted ? swingZ : plantedZ;
    const yBL = pairAPlanted ? BACK_ANKLE_BIND_Y + swingLift : BACK_ANKLE_BIND_Y;

    const ikFL = solveHoundLegIkDeg(FORE_SHOULDER_BIND_Y, pelvisY, zFL, yFL, FORE_L1, FORE_L2, -1);
    const ikFR = solveHoundLegIkDeg(FORE_SHOULDER_BIND_Y, pelvisY, zFR, yFR, FORE_L1, FORE_L2, -1);
    const ikBL = solveHoundLegIkDeg(BACK_HIP_BIND_Y, pelvisY, zBL, yBL, BACK_L1, BACK_L2, 1);
    const ikBR = solveHoundLegIkDeg(BACK_HIP_BIND_Y, pelvisY, zBR, yBR, BACK_L1, BACK_L2, 1);

    const swingPawPitch = Math.sin(Math.PI * stepPhase) * 14;

    pelvisFrames.push({
      t,
      rotDeg: [0, bodyYaw * 0.4, 0],
      posOffset: { x: 0, y: pelvisY, z: 0 },
    });
    spine1Frames.push({ t, rotDeg: [0, -bodyYaw * 0.25, 0] });
    spine2Frames.push({ t, rotDeg: [0, -bodyYaw * 0.2, 0] });
    neckFrames.push({ t, rotDeg: [4, -bodyYaw * 0.35, 0] });
    headFrames.push({ t, rotDeg: [-4, -bodyYaw * 0.4, 0] });
    jawFrames.push({
      t,
      rotDeg: [config.jawOpenDeg + Math.sin(cyclePhase * Math.PI * 2) * 3, 0, 0],
    });
    tail1Frames.push({ t, rotDeg: [-10, Math.sin(cyclePhase * Math.PI * 2) * 14, 0] });
    tail2Frames.push({ t, rotDeg: [12, Math.cos(cyclePhase * Math.PI * 2) * 18, 0] });

    fl1.push({ t, rotDeg: [ikFL.upperX, 0, 0] });
    fl2.push({ t, rotDeg: [ikFL.lowerX, 0, 0] });
    fl3.push({ t, rotDeg: [pairAPlanted ? ikFL.pawX : ikFL.pawX + swingPawPitch, 0, 0] });

    fr1.push({ t, rotDeg: [ikFR.upperX, 0, 0] });
    fr2.push({ t, rotDeg: [ikFR.lowerX, 0, 0] });
    fr3.push({ t, rotDeg: [pairAPlanted ? ikFR.pawX + swingPawPitch : ikFR.pawX, 0, 0] });

    bl1.push({ t, rotDeg: [ikBL.upperX, 0, 0] });
    bl2.push({ t, rotDeg: [ikBL.lowerX, 0, 0] });
    bl3.push({ t, rotDeg: [pairAPlanted ? ikBL.pawX + swingPawPitch : ikBL.pawX, 0, 0] });

    br1.push({ t, rotDeg: [ikBR.upperX, 0, 0] });
    br2.push({ t, rotDeg: [ikBR.lowerX, 0, 0] });
    br3.push({ t, rotDeg: [pairAPlanted ? ikBR.pawX : ikBR.pawX + swingPawPitch, 0, 0] });
  }

  const pawPlantMarkers: readonly HoundPawPlantMarker[] = [
    { paw: 'leg_fl_3', diagonalPair: 'FL+BR', startNormalized: 0.0, endNormalized: 0.5 },
    { paw: 'leg_br_3', diagonalPair: 'FL+BR', startNormalized: 0.0, endNormalized: 0.5 },
    { paw: 'leg_fr_3', diagonalPair: 'FR+BL', startNormalized: 0.5, endNormalized: 1.0 },
    { paw: 'leg_bl_3', diagonalPair: 'FR+BL', startNormalized: 0.5, endNormalized: 1.0 },
  ];

  return {
    id: config.id,
    aliases: [...config.aliases],
    durationSec: config.durationSec,
    loop: true,
    pawPlantMarkers,
    tracks: {
      pelvis: pelvisFrames,
      spine_01: spine1Frames,
      spine_02: spine2Frames,
      neck: neckFrames,
      head: headFrames,
      jaw: jawFrames,
      tail_01: tail1Frames,
      tail_02: tail2Frames,
      leg_fl_1: fl1,
      leg_fl_2: fl2,
      leg_fl_3: fl3,
      leg_fr_1: fr1,
      leg_fr_2: fr2,
      leg_fr_3: fr3,
      leg_bl_1: bl1,
      leg_bl_2: bl2,
      leg_bl_3: bl3,
      leg_br_1: br1,
      leg_br_2: br2,
      leg_br_3: br3,
    },
  };
}

/**
 * Hound Pounce clip (`enemy-hound-pounce` / `hound-pounce`):
 * - `0..400ms` (`t = 0.000..0.357`): unmistakable deep crouch coil & jaw flare (>= 350ms telegraph),
 * - `400..520ms` (`t = 0.357..0.464`): 120ms explosive lunge forward with forepaws & snapping jaw,
 * - `520..1120ms` (`t = 0.464..1.000`): 600ms landing absorb & recovery.
 */
function buildPounceClip(): HoundPoseClipAuthoring {
  const totalSec = 1.12; // 400ms + 120ms + 600ms
  const tStart = 0;
  const tCoilPeak = 0.31; // ~347ms deep crouch hold before release
  const tActiveStart = 400 / 1120; // ~0.3571
  const tActiveMid = 460 / 1120; // ~0.4107
  const tActiveEnd = 520 / 1120; // ~0.4643
  const tLand = 0.64;
  const tEnd = 1.0;

  return {
    id: 'hound-pounce',
    aliases: ['pounce', 'enemy-hound-pounce'],
    durationSec: totalSec,
    loop: false,
    markers: [
      { id: 'pounce-telegraph-crouch', normalizedTime: tStart, phase: 'anticipation' },
      { id: 'pounce-lunge-active', normalizedTime: tActiveStart, phase: 'active' },
      { id: 'pounce-bite-snap', normalizedTime: tActiveEnd, phase: 'follow_through' },
      { id: 'pounce-recover', normalizedTime: tLand, phase: 'recovery' },
    ],
    tracks: {
      pelvis: [
        { t: tStart, rotDeg: [0, 0, 0], posOffset: { x: 0, y: -0.04, z: 0 } },
        { t: tCoilPeak, rotDeg: [16, 0, 0], posOffset: { x: 0, y: -0.34, z: -0.14 } },
        { t: tActiveStart, rotDeg: [14, 0, 0], posOffset: { x: 0, y: -0.28, z: -0.1 } },
        { t: tActiveMid, rotDeg: [-18, 0, 0], posOffset: { x: 0, y: 0.24, z: 0.22 } },
        { t: tActiveEnd, rotDeg: [-10, 0, 0], posOffset: { x: 0, y: 0.14, z: 0.28 } },
        { t: tLand, rotDeg: [8, 0, 0], posOffset: { x: 0, y: -0.18, z: 0.08 } },
        { t: tEnd, rotDeg: [0, 0, 0], posOffset: { x: 0, y: -0.04, z: 0 } },
      ],
      spine_01: [
        { t: tStart, rotDeg: [0, 0, 0] },
        { t: tCoilPeak, rotDeg: [-12, 0, 0] },
        { t: tActiveMid, rotDeg: [10, 0, 0] },
        { t: tLand, rotDeg: [-6, 0, 0] },
        { t: tEnd, rotDeg: [0, 0, 0] },
      ],
      chest: [
        { t: tStart, rotDeg: [0, 0, 0] },
        { t: tCoilPeak, rotDeg: [-16, 0, 0] },
        { t: tActiveMid, rotDeg: [12, 0, 0] },
        { t: tLand, rotDeg: [-5, 0, 0] },
        { t: tEnd, rotDeg: [0, 0, 0] },
      ],
      neck: [
        { t: tStart, rotDeg: [0, 0, 0] },
        { t: tCoilPeak, rotDeg: [18, 0, 0] },
        { t: tActiveMid, rotDeg: [-12, 0, 0] },
        { t: tEnd, rotDeg: [0, 0, 0] },
      ],
      head: [
        { t: tStart, rotDeg: [0, 0, 0] },
        { t: tCoilPeak, rotDeg: [-14, 0, 0] },
        { t: tActiveStart, rotDeg: [-18, 0, 0] },
        { t: tActiveMid, rotDeg: [6, 0, 0] },
        { t: tActiveEnd, rotDeg: [10, 0, 0] },
        { t: tEnd, rotDeg: [-4, 0, 0] },
      ],
      jaw: [
        { t: tStart, rotDeg: [6, 0, 0] },
        { t: tCoilPeak, rotDeg: [38, 0, 0] }, // wide snarling telegraph
        { t: tActiveStart, rotDeg: [42, 0, 0] },
        { t: tActiveMid, rotDeg: [28, 0, 0] },
        { t: tActiveEnd, rotDeg: [2, 0, 0] }, // jaws snap shut at bite impact
        { t: tLand, rotDeg: [14, 0, 0] },
        { t: tEnd, rotDeg: [8, 0, 0] },
      ],
      tail_01: [
        { t: tStart, rotDeg: [-8, 0, 0] },
        { t: tCoilPeak, rotDeg: [-28, 0, 0] },
        { t: tActiveMid, rotDeg: [24, 0, 0] },
        { t: tEnd, rotDeg: [-8, 0, 0] },
      ],
      leg_fl_1: [
        { t: tStart, rotDeg: [10, 0, 0] },
        { t: tCoilPeak, rotDeg: [42, 0, -6] },
        { t: tActiveMid, rotDeg: [-58, 0, -4] },
        { t: tActiveEnd, rotDeg: [-44, 0, 0] },
        { t: tLand, rotDeg: [-18, 0, 0] },
        { t: tEnd, rotDeg: [10, 0, 0] },
      ],
      leg_fl_2: [
        { t: tStart, rotDeg: [-22, 0, 0] },
        { t: tCoilPeak, rotDeg: [-72, 0, 0] },
        { t: tActiveMid, rotDeg: [-12, 0, 0] },
        { t: tLand, rotDeg: [-45, 0, 0] },
        { t: tEnd, rotDeg: [-22, 0, 0] },
      ],
      leg_fr_1: [
        { t: tStart, rotDeg: [10, 0, 0] },
        { t: tCoilPeak, rotDeg: [42, 0, 6] },
        { t: tActiveMid, rotDeg: [-58, 0, 4] },
        { t: tActiveEnd, rotDeg: [-44, 0, 0] },
        { t: tLand, rotDeg: [-18, 0, 0] },
        { t: tEnd, rotDeg: [10, 0, 0] },
      ],
      leg_fr_2: [
        { t: tStart, rotDeg: [-22, 0, 0] },
        { t: tCoilPeak, rotDeg: [-72, 0, 0] },
        { t: tActiveMid, rotDeg: [-12, 0, 0] },
        { t: tLand, rotDeg: [-45, 0, 0] },
        { t: tEnd, rotDeg: [-22, 0, 0] },
      ],
      leg_bl_1: [
        { t: tStart, rotDeg: [-12, 0, 0] },
        { t: tCoilPeak, rotDeg: [-52, 0, 0] },
        { t: tActiveMid, rotDeg: [48, 0, 0] },
        { t: tLand, rotDeg: [-22, 0, 0] },
        { t: tEnd, rotDeg: [-12, 0, 0] },
      ],
      leg_bl_2: [
        { t: tStart, rotDeg: [24, 0, 0] },
        { t: tCoilPeak, rotDeg: [88, 0, 0] },
        { t: tActiveMid, rotDeg: [12, 0, 0] },
        { t: tLand, rotDeg: [46, 0, 0] },
        { t: tEnd, rotDeg: [24, 0, 0] },
      ],
      leg_br_1: [
        { t: tStart, rotDeg: [-12, 0, 0] },
        { t: tCoilPeak, rotDeg: [-52, 0, 0] },
        { t: tActiveMid, rotDeg: [48, 0, 0] },
        { t: tLand, rotDeg: [-22, 0, 0] },
        { t: tEnd, rotDeg: [-12, 0, 0] },
      ],
      leg_br_2: [
        { t: tStart, rotDeg: [24, 0, 0] },
        { t: tCoilPeak, rotDeg: [88, 0, 0] },
        { t: tActiveMid, rotDeg: [12, 0, 0] },
        { t: tLand, rotDeg: [46, 0, 0] },
        { t: tEnd, rotDeg: [24, 0, 0] },
      ],
    },
  };
}

function buildStaggerClip(): HoundPoseClipAuthoring {
  return {
    id: 'hound-stagger',
    aliases: ['stagger', 'hit'],
    durationSec: 0.65,
    loop: false,
    tracks: {
      pelvis: [
        { t: 0, rotDeg: [0, 0, 0], posOffset: { x: 0, y: -0.04, z: 0 } },
        { t: 0.25, rotDeg: [-14, 10, -8], posOffset: { x: 0, y: -0.14, z: -0.1 } },
        { t: 0.65, rotDeg: [-6, 6, -4], posOffset: { x: 0, y: -0.08, z: -0.04 } },
        { t: 1.0, rotDeg: [0, 0, 0], posOffset: { x: 0, y: -0.04, z: 0 } },
      ],
      chest: [
        { t: 0, rotDeg: [0, 0, 0] },
        { t: 0.25, rotDeg: [-18, -12, 8] },
        { t: 1.0, rotDeg: [0, 0, 0] },
      ],
      head: [
        { t: 0, rotDeg: [0, 0, 0] },
        { t: 0.25, rotDeg: [-28, -18, 12] },
        { t: 1.0, rotDeg: [-4, 0, 0] },
      ],
      jaw: [
        { t: 0, rotDeg: [8, 0, 0] },
        { t: 0.25, rotDeg: [34, 0, 0] },
        { t: 1.0, rotDeg: [8, 0, 0] },
      ],
      leg_fl_1: [
        { t: 0, rotDeg: [10, 0, 0] },
        { t: 0.25, rotDeg: [-18, 0, -14] },
        { t: 1.0, rotDeg: [10, 0, 0] },
      ],
      leg_fr_1: [
        { t: 0, rotDeg: [10, 0, 0] },
        { t: 0.25, rotDeg: [22, 0, 14] },
        { t: 1.0, rotDeg: [10, 0, 0] },
      ],
    },
  };
}

function buildDeathClip(): HoundPoseClipAuthoring {
  return {
    id: 'hound-death',
    aliases: ['death', 'dead'],
    durationSec: 0.95,
    loop: false,
    tracks: {
      pelvis: [
        { t: 0, rotDeg: [0, 0, 0], posOffset: { x: 0, y: -0.04, z: 0 } },
        { t: 0.35, rotDeg: [10, 6, 32], posOffset: { x: 0, y: -0.42, z: -0.05 } },
        { t: 1.0, rotDeg: [4, 12, 84], posOffset: { x: 0, y: -0.78, z: -0.08 } },
      ],
      spine_01: [
        { t: 0, rotDeg: [0, 0, 0] },
        { t: 1.0, rotDeg: [14, -8, 6] },
      ],
      head: [
        { t: 0, rotDeg: [0, 0, 0] },
        { t: 0.5, rotDeg: [24, 12, 18] },
        { t: 1.0, rotDeg: [30, 18, 12] },
      ],
      jaw: [
        { t: 0, rotDeg: [8, 0, 0] },
        { t: 1.0, rotDeg: [22, 0, 0] },
      ],
      leg_fl_1: [
        { t: 0, rotDeg: [10, 0, 0] },
        { t: 1.0, rotDeg: [44, 0, -28] },
      ],
      leg_fr_1: [
        { t: 0, rotDeg: [10, 0, 0] },
        { t: 1.0, rotDeg: [-24, 0, 22] },
      ],
      leg_bl_1: [
        { t: 0, rotDeg: [-12, 0, 0] },
        { t: 1.0, rotDeg: [36, 0, -22] },
      ],
      leg_br_1: [
        { t: 0, rotDeg: [-12, 0, 0] },
        { t: 1.0, rotDeg: [-26, 0, 26] },
      ],
    },
  };
}

export const HOUND_IDLE_CLIP: HoundPoseClipAuthoring = buildIdleClip();

export const HOUND_PATROL_CLIP: HoundPoseClipAuthoring = buildDiagonalGaitClip({
  id: 'hound-patrol',
  aliases: ['patrol', 'walk'],
  durationSec: 0.54, // 0.27s per step * 0.54m step -> 2.0 m/s alternating FL+BR / FR+BL
  halfStrideZ: 0.27,
  liftHeightM: 0.095,
  baseDropY: -0.06,
  bounceAmpY: 0.025,
  jawOpenDeg: 8,
  lateralYawDeg: 0,
});

export const HOUND_CHASE_CLIP: HoundPoseClipAuthoring = buildDiagonalGaitClip({
  id: 'hound-chase',
  aliases: ['chase', 'run'],
  durationSec: 0.28, // 0.14s per step * 0.64m step -> 4.57 m/s fast diagonal bound
  halfStrideZ: 0.32,
  liftHeightM: 0.145,
  baseDropY: -0.085,
  bounceAmpY: 0.04,
  jawOpenDeg: 20,
  lateralYawDeg: 0,
});

export const HOUND_FLANK_CLIP: HoundPoseClipAuthoring = buildDiagonalGaitClip({
  id: 'hound-flank',
  aliases: ['flank', 'strafe'],
  durationSec: 0.36,
  halfStrideZ: 0.24,
  liftHeightM: 0.105,
  baseDropY: -0.11,
  bounceAmpY: 0.024,
  jawOpenDeg: 14,
  lateralYawDeg: 16,
});

export const HOUND_POUNCE_CLIP: HoundPoseClipAuthoring = buildPounceClip();
export const HOUND_STAGGER_CLIP: HoundPoseClipAuthoring = buildStaggerClip();
export const HOUND_DEATH_CLIP: HoundPoseClipAuthoring = buildDeathClip();

export const HOUND_CLIPS: readonly HoundPoseClipAuthoring[] = [
  HOUND_IDLE_CLIP,
  HOUND_PATROL_CLIP,
  HOUND_CHASE_CLIP,
  HOUND_FLANK_CLIP,
  HOUND_POUNCE_CLIP,
  HOUND_STAGGER_CLIP,
  HOUND_DEATH_CLIP,
];

export function createHoundPoseEvaluator(): HoundPoseEvaluator {
  return new HoundPoseEvaluator(HOUND_CLIPS, HOUND_RIG_DEF);
}
