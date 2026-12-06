import { msToTicks } from '../../../core/clock/simulation-clock';
import { loadValidatedData, type AttackDefinition } from '../../../data';
import {
  HUMANOID_RIG_DEF,
  PoseEvaluator,
  type BoneKeyframeDeg,
  type ClipEventMarker,
  type HumanoidRigDefinition,
  type PoseClipAuthoring,
} from '../rigs/humanoid-rig';

export interface EnemyTimedClipSpec {
  readonly startupMs: number;
  readonly activeMs: number;
  readonly recoveryMs: number;
}

export interface EnemyClipTimelineSummary {
  readonly startupTicks: number;
  readonly activeTicks: number;
  readonly recoveryTicks: number;
  readonly totalTicks: number;
  readonly durationSec: number;
  readonly startupEnd: number;
  readonly activeStart: number;
  readonly activeEnd: number;
  readonly recoveryEnd: number;
}

export function computeEnemyClipTimeline(spec: EnemyTimedClipSpec): EnemyClipTimelineSummary {
  const startupTicks = Math.max(1, msToTicks(spec.startupMs));
  const activeTicks = Math.max(1, msToTicks(spec.activeMs));
  const recoveryTicks = Math.max(1, msToTicks(spec.recoveryMs));
  const totalTicks = startupTicks + activeTicks + recoveryTicks;
  const startupEnd = startupTicks / totalTicks;
  const activeEnd = (startupTicks + activeTicks) / totalTicks;
  return {
    startupTicks,
    activeTicks,
    recoveryTicks,
    totalTicks,
    durationSec: totalTicks / 60,
    startupEnd,
    activeStart: startupEnd,
    activeEnd,
    recoveryEnd: 1.0,
  };
}

function buildEnemyAttackMarkers(tl: EnemyClipTimelineSummary): readonly ClipEventMarker[] {
  return [
    { id: 'startupEnd', normalizedTime: tl.startupEnd, phase: 'anticipation' },
    { id: 'activeStart', normalizedTime: tl.activeStart, phase: 'active' },
    { id: 'activeEnd', normalizedTime: tl.activeEnd, phase: 'follow_through' },
    { id: 'recoveryEnd', normalizedTime: tl.recoveryEnd, phase: 'recovery' },
  ];
}

function getEnemyAttackTiming(
  attacks: readonly AttackDefinition[],
  id: string,
): EnemyTimedClipSpec {
  const atk = attacks.find((a) => a.id === id);
  if (!atk) {
    throw new Error(`Missing enemy attack "${id}" in attacks.json.`);
  }
  return {
    startupMs: atk.startupMs,
    activeMs: atk.activeMs,
    recoveryMs: atk.recoveryMs,
  };
}

const BUNDLE = loadValidatedData().bundle;
const ATTACKS = BUNDLE.attacks.attacks;

// Neutral enemy guard/ready pose (weapon arm abducted clear of hip/tabard)
const READY_PELVIS: BoneKeyframeDeg['rotDeg'] = [2, 6, 0];
const READY_PELVIS_POS = { x: 0, y: -0.025, z: 0 };
const READY_SPINE1: BoneKeyframeDeg['rotDeg'] = [4, -3, 0];
const READY_SPINE2: BoneKeyframeDeg['rotDeg'] = [5, -3, 0];
const READY_SPINE3: BoneKeyframeDeg['rotDeg'] = [3, 0, 0];
const READY_HEAD: BoneKeyframeDeg['rotDeg'] = [-6, -2, 0];
const READY_ARM_R_UP: BoneKeyframeDeg['rotDeg'] = [4, -14, 12];
const READY_ARM_R_LO: BoneKeyframeDeg['rotDeg'] = [-34, 0, 0];
const READY_HAND_R: BoneKeyframeDeg['rotDeg'] = [16, -10, 14];
const READY_ARM_L_UP: BoneKeyframeDeg['rotDeg'] = [-18, 18, 16];
const READY_ARM_L_LO: BoneKeyframeDeg['rotDeg'] = [-48, 20, 0];

function buildLocomotionLoop(
  id: string,
  aliases: readonly string[],
  durationSec: number,
  strideDeg: number,
  leanDeg: number,
  armSwingDeg: number,
  shieldRaised: boolean,
): PoseClipAuthoring {
  const steps = 16; // 2 full gait cycles
  const pelvis: BoneKeyframeDeg[] = [];
  const spine1: BoneKeyframeDeg[] = [];
  const spine2: BoneKeyframeDeg[] = [];
  const head: BoneKeyframeDeg[] = [];
  const armRU: BoneKeyframeDeg[] = [];
  const armRL: BoneKeyframeDeg[] = [];
  const handR: BoneKeyframeDeg[] = [];
  const armLU: BoneKeyframeDeg[] = [];
  const armLL: BoneKeyframeDeg[] = [];
  const legLU: BoneKeyframeDeg[] = [];
  const legLL: BoneKeyframeDeg[] = [];
  const footL: BoneKeyframeDeg[] = [];
  const legRU: BoneKeyframeDeg[] = [];
  const legRL: BoneKeyframeDeg[] = [];
  const footR: BoneKeyframeDeg[] = [];

  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const phase = (i % 8) / 8;
    const ang = phase * Math.PI * 2;
    const s = Math.sin(ang);
    const c = Math.cos(ang);

    const drop = -0.045 - 0.02 * Math.abs(c);
    pelvis.push({
      t,
      rotDeg: [leanDeg * 0.4, 5 * c, 2 * s],
      posOffset: { x: 0, y: drop, z: 0 },
    });
    spine1.push({ t, rotDeg: [leanDeg * 0.5, -3 * c, 0] });
    spine2.push({ t, rotDeg: [leanDeg * 0.6, -4 * c, 0] });
    head.push({ t, rotDeg: [-leanDeg * 1.1, 2 * c, 0] });

    armRU.push({ t, rotDeg: [6 - armSwingDeg * c, -14, 14] });
    armRL.push({ t, rotDeg: [-32 - armSwingDeg * 0.3 * c, 0, 0] });
    handR.push({ t, rotDeg: [14, -10, 14] });

    armLU.push({
      t,
      rotDeg: shieldRaised
        ? [-38 + armSwingDeg * 0.2 * c, 30, 12]
        : [-16 + armSwingDeg * 0.5 * c, 18, 16],
    });
    armLL.push({
      t,
      rotDeg: shieldRaised ? [-62, 22, 0] : [-46, 18, 0],
    });

    const thL = -strideDeg * s;
    const knL = Math.max(4, 18 + 26 * Math.max(0, s));
    const thR = strideDeg * s;
    const knR = Math.max(4, 18 + 26 * Math.max(0, -s));

    legLU.push({ t, rotDeg: [thL, 0, 0] });
    legLL.push({ t, rotDeg: [knL, 0, 0] });
    footL.push({ t, rotDeg: [-(thL + knL) * 0.85, 0, 0] });

    legRU.push({ t, rotDeg: [thR, 0, 0] });
    legRL.push({ t, rotDeg: [knR, 0, 0] });
    footR.push({ t, rotDeg: [-(thR + knR) * 0.85, 0, 0] });
  }

  return {
    id,
    aliases,
    durationSec,
    loop: true,
    tracks: {
      pelvis,
      spine_01: spine1,
      spine_02: spine2,
      head,
      upper_arm_r: armRU,
      lower_arm_r: armRL,
      hand_r: handR,
      upper_arm_l: armLU,
      lower_arm_l: armLL,
      upper_leg_l: legLU,
      lower_leg_l: legLL,
      foot_l: footL,
      upper_leg_r: legRU,
      lower_leg_r: legRL,
      foot_r: footR,
    },
  };
}

export const ENEMY_PATROL_CLIP = buildLocomotionLoop(
  'enemy-patrol',
  ['patrol'],
  2.2,
  18,
  4,
  10,
  false,
);
export const ENEMY_CHASE_CLIP = buildLocomotionLoop(
  'enemy-chase',
  ['chase'],
  1.1,
  28,
  10,
  18,
  true,
);

export const ENEMY_STRAFE_CLIP: PoseClipAuthoring = {
  id: 'enemy-strafe',
  aliases: ['strafe'],
  durationSec: 1.4,
  loop: true,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: [4, 10, 0], posOffset: { x: -0.03, y: -0.055, z: 0 } },
      { t: 0.5, rotDeg: [4, 10, 0], posOffset: { x: 0.03, y: -0.065, z: 0 } },
      { t: 1.0, rotDeg: [4, 10, 0], posOffset: { x: -0.03, y: -0.055, z: 0 } },
    ],
    spine_01: [{ t: 0.0, rotDeg: [6, 6, 0] }],
    spine_02: [{ t: 0.0, rotDeg: [6, 8, 0] }],
    head: [{ t: 0.0, rotDeg: [-10, -20, 0] }],
    upper_arm_l: [
      { t: 0.0, rotDeg: [-40, 32, 12] },
      { t: 0.5, rotDeg: [-42, 34, 14] },
      { t: 1.0, rotDeg: [-40, 32, 12] },
    ],
    lower_arm_l: [{ t: 0.0, rotDeg: [-64, 22, 0] }],
    upper_arm_r: [
      { t: 0.0, rotDeg: [6, -14, 14] },
      { t: 0.5, rotDeg: [4, -14, 16] },
      { t: 1.0, rotDeg: [6, -14, 14] },
    ],
    lower_arm_r: [{ t: 0.0, rotDeg: [-36, 0, 0] }],
    hand_r: [{ t: 0.0, rotDeg: [16, -10, 14] }],
    upper_leg_l: [
      { t: 0.0, rotDeg: [-16, -6, 6] },
      { t: 0.5, rotDeg: [-12, -6, 2] },
      { t: 1.0, rotDeg: [-16, -6, 6] },
    ],
    lower_leg_l: [{ t: 0.0, rotDeg: [28, 0, 0] }],
    upper_leg_r: [
      { t: 0.0, rotDeg: [10, 8, -2] },
      { t: 0.5, rotDeg: [14, 8, -6] },
      { t: 1.0, rotDeg: [10, 8, -2] },
    ],
    lower_leg_r: [{ t: 0.0, rotDeg: [18, 0, 0] }],
  },
};

export const ENEMY_GUARD_CLIP: PoseClipAuthoring = {
  id: 'enemy-guard',
  aliases: ['guard'],
  durationSec: 1.6,
  loop: true,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: [4, 14, 0], posOffset: { x: 0, y: -0.06, z: 0 } },
      { t: 0.5, rotDeg: [4.5, 14, 0], posOffset: { x: 0, y: -0.052, z: 0 } },
      { t: 1.0, rotDeg: [4, 14, 0], posOffset: { x: 0, y: -0.06, z: 0 } },
    ],
    spine_01: [{ t: 0.0, rotDeg: [6, 8, 0] }],
    spine_02: [{ t: 0.0, rotDeg: [6, 10, 0] }],
    head: [{ t: 0.0, rotDeg: [-12, -22, 0] }],
    upper_arm_l: [
      { t: 0.0, rotDeg: [-44, 36, 10] },
      { t: 0.5, rotDeg: [-46, 36, 12] },
      { t: 1.0, rotDeg: [-44, 36, 10] },
    ],
    lower_arm_l: [{ t: 0.0, rotDeg: [-66, 24, 0] }],
    upper_arm_r: [{ t: 0.0, rotDeg: [6, -14, 14] }],
    lower_arm_r: [{ t: 0.0, rotDeg: [-36, 0, 0] }],
    hand_r: [{ t: 0.0, rotDeg: [16, -10, 14] }],
    upper_leg_l: [{ t: 0.0, rotDeg: [-18, -6, 2] }],
    lower_leg_l: [{ t: 0.0, rotDeg: [30, 0, 0] }],
    upper_leg_r: [{ t: 0.0, rotDeg: [12, 8, -2] }],
    lower_leg_r: [{ t: 0.0, rotDeg: [18, 0, 0] }],
  },
};

// Soldier Slash: 420 / 110 / 450 ms -> unmistakable high telegraph raise -> slash -> recovery
const TL_SOLDIER_SLASH = computeEnemyClipTimeline(getEnemyAttackTiming(ATTACKS, 'soldier-slash'));
export const ENEMY_SOLDIER_SLASH_CLIP: PoseClipAuthoring = {
  id: 'enemy-soldier-slash',
  aliases: ['soldier-slash'],
  durationSec: TL_SOLDIER_SLASH.durationSec,
  loop: false,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
      {
        t: TL_SOLDIER_SLASH.activeStart * 0.72,
        rotDeg: [-2, 20, 0],
        posOffset: { x: 0, y: -0.04, z: -0.04 },
      },
      {
        t: TL_SOLDIER_SLASH.activeStart,
        rotDeg: [4, 16, 0],
        posOffset: { x: 0, y: -0.055, z: 0.02 },
      },
      {
        t: (TL_SOLDIER_SLASH.activeStart + TL_SOLDIER_SLASH.activeEnd) * 0.5,
        rotDeg: [10, -12, 0],
        posOffset: { x: 0, y: -0.07, z: 0.08 },
      },
      {
        t: TL_SOLDIER_SLASH.activeEnd,
        rotDeg: [10, -24, 0],
        posOffset: { x: 0, y: -0.065, z: 0.09 },
      },
      { t: 1.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
    ],
    spine_01: [
      { t: 0.0, rotDeg: READY_SPINE1 },
      { t: TL_SOLDIER_SLASH.activeStart * 0.72, rotDeg: [-4, 16, -4] },
      { t: TL_SOLDIER_SLASH.activeEnd, rotDeg: [12, -20, 4] },
      { t: 1.0, rotDeg: READY_SPINE1 },
    ],
    spine_02: [
      { t: 0.0, rotDeg: READY_SPINE2 },
      { t: TL_SOLDIER_SLASH.activeStart * 0.72, rotDeg: [-6, 20, -4] },
      { t: TL_SOLDIER_SLASH.activeEnd, rotDeg: [14, -22, 5] },
      { t: 1.0, rotDeg: READY_SPINE2 },
    ],
    spine_03: [
      { t: 0.0, rotDeg: READY_SPINE3 },
      { t: TL_SOLDIER_SLASH.activeStart * 0.72, rotDeg: [-4, 14, -2] },
      { t: TL_SOLDIER_SLASH.activeEnd, rotDeg: [8, -16, 2] },
      { t: 1.0, rotDeg: READY_SPINE3 },
    ],
    head: [
      { t: 0.0, rotDeg: READY_HEAD },
      { t: TL_SOLDIER_SLASH.activeStart * 0.72, rotDeg: [4, -28, 0] },
      { t: TL_SOLDIER_SLASH.activeEnd, rotDeg: [-12, 26, 0] },
      { t: 1.0, rotDeg: READY_HEAD },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_UP },
      // High readable 420ms telegraph raise
      { t: TL_SOLDIER_SLASH.activeStart * 0.72, rotDeg: [-122, 24, 26] },
      { t: TL_SOLDIER_SLASH.activeStart, rotDeg: [-108, 22, 20] },
      {
        t: (TL_SOLDIER_SLASH.activeStart + TL_SOLDIER_SLASH.activeEnd) * 0.5,
        rotDeg: [-66, -12, -4],
      },
      { t: TL_SOLDIER_SLASH.activeEnd, rotDeg: [-26, -42, -20] },
      { t: 1.0, rotDeg: READY_ARM_R_UP },
    ],
    lower_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_LO },
      { t: TL_SOLDIER_SLASH.activeStart * 0.72, rotDeg: [-48, 0, 0] },
      {
        t: (TL_SOLDIER_SLASH.activeStart + TL_SOLDIER_SLASH.activeEnd) * 0.5,
        rotDeg: [-12, -10, 0],
      },
      { t: TL_SOLDIER_SLASH.activeEnd, rotDeg: [-24, -18, 0] },
      { t: 1.0, rotDeg: READY_ARM_R_LO },
    ],
    hand_r: [
      { t: 0.0, rotDeg: READY_HAND_R },
      { t: TL_SOLDIER_SLASH.activeStart * 0.72, rotDeg: [10, 0, 12] },
      { t: TL_SOLDIER_SLASH.activeEnd, rotDeg: [-18, -14, -10] },
      { t: 1.0, rotDeg: READY_HAND_R },
    ],
    upper_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_UP },
      { t: TL_SOLDIER_SLASH.activeStart * 0.72, rotDeg: [-28, 22, 18] },
      { t: TL_SOLDIER_SLASH.activeEnd, rotDeg: [14, 8, 30] },
      { t: 1.0, rotDeg: READY_ARM_L_UP },
    ],
    lower_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_LO },
      { t: 1.0, rotDeg: READY_ARM_L_LO },
    ],
    upper_leg_l: [
      { t: 0.0, rotDeg: [-10, -6, 2] },
      { t: TL_SOLDIER_SLASH.activeEnd, rotDeg: [-26, 0, 2] },
      { t: 1.0, rotDeg: [-10, -6, 2] },
    ],
    lower_leg_l: [
      { t: 0.0, rotDeg: [16, 0, 0] },
      { t: TL_SOLDIER_SLASH.activeEnd, rotDeg: [38, 0, 0] },
      { t: 1.0, rotDeg: [16, 0, 0] },
    ],
    upper_leg_r: [
      { t: 0.0, rotDeg: [6, 8, -2] },
      { t: TL_SOLDIER_SLASH.activeEnd, rotDeg: [24, 12, -2] },
      { t: 1.0, rotDeg: [6, 8, -2] },
    ],
    lower_leg_r: [
      { t: 0.0, rotDeg: [12, 0, 0] },
      { t: TL_SOLDIER_SLASH.activeEnd, rotDeg: [18, 0, 0] },
      { t: 1.0, rotDeg: [12, 0, 0] },
    ],
  },
  markers: buildEnemyAttackMarkers(TL_SOLDIER_SLASH),
};

// Fallen Knight Sweep: 550 / 140 / 600 ms -> wide heavy greatsword horizontal cleave
const TL_ELITE_SWEEP = computeEnemyClipTimeline(getEnemyAttackTiming(ATTACKS, 'elite-sweep'));
export const ENEMY_ELITE_SWEEP_CLIP: PoseClipAuthoring = {
  id: 'enemy-elite-sweep',
  aliases: ['elite-sweep'],
  durationSec: TL_ELITE_SWEEP.durationSec,
  loop: false,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
      {
        t: TL_ELITE_SWEEP.activeStart * 0.72,
        rotDeg: [4, 28, 0],
        posOffset: { x: 0, y: -0.055, z: -0.05 },
      },
      {
        t: TL_ELITE_SWEEP.activeStart,
        rotDeg: [6, 22, 0],
        posOffset: { x: 0, y: -0.065, z: 0.04 },
      },
      {
        t: (TL_ELITE_SWEEP.activeStart + TL_ELITE_SWEEP.activeEnd) * 0.5,
        rotDeg: [10, -14, 0],
        posOffset: { x: 0, y: -0.08, z: 0.12 },
      },
      {
        t: TL_ELITE_SWEEP.activeEnd,
        rotDeg: [8, -30, 0],
        posOffset: { x: 0, y: -0.07, z: 0.12 },
      },
      { t: 1.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
    ],
    spine_01: [
      { t: 0.0, rotDeg: READY_SPINE1 },
      { t: TL_ELITE_SWEEP.activeStart * 0.72, rotDeg: [6, 22, -4] },
      { t: TL_ELITE_SWEEP.activeEnd, rotDeg: [10, -24, 5] },
      { t: 1.0, rotDeg: READY_SPINE1 },
    ],
    spine_02: [
      { t: 0.0, rotDeg: READY_SPINE2 },
      { t: TL_ELITE_SWEEP.activeStart * 0.72, rotDeg: [8, 26, -5] },
      { t: TL_ELITE_SWEEP.activeEnd, rotDeg: [10, -26, 6] },
      { t: 1.0, rotDeg: READY_SPINE2 },
    ],
    head: [
      { t: 0.0, rotDeg: READY_HEAD },
      { t: TL_ELITE_SWEEP.activeStart * 0.72, rotDeg: [-6, -34, 0] },
      { t: TL_ELITE_SWEEP.activeEnd, rotDeg: [-8, 34, 0] },
      { t: 1.0, rotDeg: READY_HEAD },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_UP },
      { t: TL_ELITE_SWEEP.activeStart * 0.72, rotDeg: [-24, 48, 36] },
      { t: TL_ELITE_SWEEP.activeStart, rotDeg: [-68, 34, 24] },
      {
        t: (TL_ELITE_SWEEP.activeStart + TL_ELITE_SWEEP.activeEnd) * 0.5,
        rotDeg: [-80, -10, 4],
      },
      { t: TL_ELITE_SWEEP.activeEnd, rotDeg: [-60, -50, -22] },
      { t: 1.0, rotDeg: READY_ARM_R_UP },
    ],
    lower_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_LO },
      { t: TL_ELITE_SWEEP.activeStart * 0.72, rotDeg: [-32, 0, 0] },
      {
        t: (TL_ELITE_SWEEP.activeStart + TL_ELITE_SWEEP.activeEnd) * 0.5,
        rotDeg: [-10, -12, 0],
      },
      { t: TL_ELITE_SWEEP.activeEnd, rotDeg: [-22, -22, 0] },
      { t: 1.0, rotDeg: READY_ARM_R_LO },
    ],
    hand_r: [
      { t: 0.0, rotDeg: READY_HAND_R },
      {
        t: (TL_ELITE_SWEEP.activeStart + TL_ELITE_SWEEP.activeEnd) * 0.5,
        rotDeg: [-16, -16, -8],
      },
      { t: TL_ELITE_SWEEP.activeEnd, rotDeg: [-22, -22, -12] },
      { t: 1.0, rotDeg: READY_HAND_R },
    ],
    upper_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_UP },
      { t: TL_ELITE_SWEEP.activeStart * 0.72, rotDeg: [-32, 24, 18] },
      { t: TL_ELITE_SWEEP.activeEnd, rotDeg: [16, 4, 34] },
      { t: 1.0, rotDeg: READY_ARM_L_UP },
    ],
    lower_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_LO },
      { t: 1.0, rotDeg: READY_ARM_L_LO },
    ],
    upper_leg_l: [
      { t: 0.0, rotDeg: [-10, -6, 2] },
      { t: TL_ELITE_SWEEP.activeEnd, rotDeg: [-28, 0, 2] },
      { t: 1.0, rotDeg: [-10, -6, 2] },
    ],
    lower_leg_l: [
      { t: 0.0, rotDeg: [16, 0, 0] },
      { t: TL_ELITE_SWEEP.activeEnd, rotDeg: [42, 0, 0] },
      { t: 1.0, rotDeg: [16, 0, 0] },
    ],
  },
  markers: buildEnemyAttackMarkers(TL_ELITE_SWEEP),
};

// Fallen Knight Overhead (unblockable): 650 / 150 / 700 ms -> high overhead telegraph -> ground slam
const TL_ELITE_OVERHEAD = computeEnemyClipTimeline(getEnemyAttackTiming(ATTACKS, 'elite-overhead'));
export const ENEMY_ELITE_OVERHEAD_CLIP: PoseClipAuthoring = {
  id: 'enemy-elite-overhead',
  aliases: ['elite-overhead'],
  durationSec: TL_ELITE_OVERHEAD.durationSec,
  loop: false,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
      {
        t: TL_ELITE_OVERHEAD.activeStart * 0.75,
        rotDeg: [-6, 4, 0],
        posOffset: { x: 0, y: 0.01, z: -0.05 },
      },
      {
        t: TL_ELITE_OVERHEAD.activeStart,
        rotDeg: [-2, 4, 0],
        posOffset: { x: 0, y: -0.01, z: 0.02 },
      },
      {
        t: (TL_ELITE_OVERHEAD.activeStart + TL_ELITE_OVERHEAD.activeEnd) * 0.5,
        rotDeg: [16, 0, 0],
        posOffset: { x: 0, y: -0.1, z: 0.1 },
      },
      {
        t: TL_ELITE_OVERHEAD.activeEnd,
        rotDeg: [22, -4, 0],
        posOffset: { x: 0, y: -0.12, z: 0.12 },
      },
      { t: 1.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
    ],
    spine_01: [
      { t: 0.0, rotDeg: READY_SPINE1 },
      { t: TL_ELITE_OVERHEAD.activeStart * 0.75, rotDeg: [-8, 0, 0] },
      { t: TL_ELITE_OVERHEAD.activeEnd, rotDeg: [18, 0, 0] },
      { t: 1.0, rotDeg: READY_SPINE1 },
    ],
    spine_02: [
      { t: 0.0, rotDeg: READY_SPINE2 },
      { t: TL_ELITE_OVERHEAD.activeStart * 0.75, rotDeg: [-10, 0, 0] },
      { t: TL_ELITE_OVERHEAD.activeEnd, rotDeg: [22, 0, 0] },
      { t: 1.0, rotDeg: READY_SPINE2 },
    ],
    spine_03: [
      { t: 0.0, rotDeg: READY_SPINE3 },
      { t: TL_ELITE_OVERHEAD.activeStart * 0.75, rotDeg: [-8, 0, 0] },
      { t: TL_ELITE_OVERHEAD.activeEnd, rotDeg: [14, 0, 0] },
      { t: 1.0, rotDeg: READY_SPINE3 },
    ],
    head: [
      { t: 0.0, rotDeg: READY_HEAD },
      { t: TL_ELITE_OVERHEAD.activeStart * 0.75, rotDeg: [12, 0, 0] },
      { t: TL_ELITE_OVERHEAD.activeEnd, rotDeg: [-24, 0, 0] },
      { t: 1.0, rotDeg: READY_HEAD },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_UP },
      // High overhead telegraph above crown crest (650ms)
      { t: TL_ELITE_OVERHEAD.activeStart * 0.75, rotDeg: [-144, 6, 12] },
      { t: TL_ELITE_OVERHEAD.activeStart, rotDeg: [-138, 6, 10] },
      {
        t: (TL_ELITE_OVERHEAD.activeStart + TL_ELITE_OVERHEAD.activeEnd) * 0.5,
        rotDeg: [-72, 0, 6],
      },
      { t: TL_ELITE_OVERHEAD.activeEnd, rotDeg: [-28, -8, 6] },
      { t: 1.0, rotDeg: READY_ARM_R_UP },
    ],
    lower_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_LO },
      { t: TL_ELITE_OVERHEAD.activeStart * 0.75, rotDeg: [-32, 0, 0] },
      { t: TL_ELITE_OVERHEAD.activeEnd, rotDeg: [-10, 0, 0] },
      { t: 1.0, rotDeg: READY_ARM_R_LO },
    ],
    hand_r: [
      { t: 0.0, rotDeg: READY_HAND_R },
      { t: TL_ELITE_OVERHEAD.activeStart * 0.75, rotDeg: [12, 0, 0] },
      { t: TL_ELITE_OVERHEAD.activeEnd, rotDeg: [24, 0, 0] },
      { t: 1.0, rotDeg: READY_HAND_R },
    ],
    upper_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_UP },
      { t: TL_ELITE_OVERHEAD.activeStart * 0.75, rotDeg: [-120, -10, -8] },
      { t: TL_ELITE_OVERHEAD.activeEnd, rotDeg: [-24, 16, 20] },
      { t: 1.0, rotDeg: READY_ARM_L_UP },
    ],
    lower_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_LO },
      { t: TL_ELITE_OVERHEAD.activeStart * 0.75, rotDeg: [-36, 10, 0] },
      { t: TL_ELITE_OVERHEAD.activeEnd, rotDeg: [-48, 20, 0] },
      { t: 1.0, rotDeg: READY_ARM_L_LO },
    ],
    upper_leg_l: [
      { t: 0.0, rotDeg: [-10, -6, 2] },
      { t: TL_ELITE_OVERHEAD.activeEnd, rotDeg: [-36, 0, 2] },
      { t: 1.0, rotDeg: [-10, -6, 2] },
    ],
    lower_leg_l: [
      { t: 0.0, rotDeg: [16, 0, 0] },
      { t: TL_ELITE_OVERHEAD.activeEnd, rotDeg: [52, 0, 0] },
      { t: 1.0, rotDeg: [16, 0, 0] },
    ],
    upper_leg_r: [
      { t: 0.0, rotDeg: [6, 8, -2] },
      { t: TL_ELITE_OVERHEAD.activeEnd, rotDeg: [22, 10, -2] },
      { t: 1.0, rotDeg: [6, 8, -2] },
    ],
    lower_leg_r: [
      { t: 0.0, rotDeg: [12, 0, 0] },
      { t: TL_ELITE_OVERHEAD.activeEnd, rotDeg: [24, 0, 0] },
      { t: 1.0, rotDeg: [12, 0, 0] },
    ],
  },
  markers: buildEnemyAttackMarkers(TL_ELITE_OVERHEAD),
};

export const ENEMY_STAGGER_CLIP: PoseClipAuthoring = {
  id: 'enemy-stagger',
  aliases: ['stagger'],
  durationSec: 0.65,
  loop: false,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
      { t: 0.25, rotDeg: [-14, -10, 0], posOffset: { x: 0, y: -0.06, z: -0.08 } },
      { t: 0.65, rotDeg: [-8, -4, 0], posOffset: { x: 0, y: -0.045, z: -0.04 } },
      { t: 1.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
    ],
    spine_01: [
      { t: 0.0, rotDeg: READY_SPINE1 },
      { t: 0.25, rotDeg: [-14, -8, -4] },
      { t: 1.0, rotDeg: READY_SPINE1 },
    ],
    spine_02: [
      { t: 0.0, rotDeg: READY_SPINE2 },
      { t: 0.25, rotDeg: [-16, -10, -5] },
      { t: 1.0, rotDeg: READY_SPINE2 },
    ],
    head: [
      { t: 0.0, rotDeg: READY_HEAD },
      { t: 0.25, rotDeg: [-26, 16, 0] },
      { t: 1.0, rotDeg: READY_HEAD },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_UP },
      { t: 0.25, rotDeg: [18, -26, 30] },
      { t: 1.0, rotDeg: READY_ARM_R_UP },
    ],
    upper_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_UP },
      { t: 0.25, rotDeg: [14, 10, 34] },
      { t: 1.0, rotDeg: READY_ARM_L_UP },
    ],
  },
};

export const ENEMY_HIT_CLIP: PoseClipAuthoring = {
  id: 'enemy-hit',
  aliases: ['hit'],
  durationSec: 0.35,
  loop: false,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
      { t: 0.3, rotDeg: [-6, -6, 0], posOffset: { x: 0, y: -0.04, z: -0.04 } },
      { t: 1.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
    ],
    spine_02: [
      { t: 0.0, rotDeg: READY_SPINE2 },
      { t: 0.3, rotDeg: [-10, -8, -3] },
      { t: 1.0, rotDeg: READY_SPINE2 },
    ],
    head: [
      { t: 0.0, rotDeg: READY_HEAD },
      { t: 0.3, rotDeg: [-16, 10, 0] },
      { t: 1.0, rotDeg: READY_HEAD },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_UP },
      { t: 0.3, rotDeg: [10, -18, 22] },
      { t: 1.0, rotDeg: READY_ARM_R_UP },
    ],
  },
};

export const ENEMY_DEATH_CLIP: PoseClipAuthoring = {
  id: 'enemy-death',
  aliases: ['death'],
  durationSec: 1.35,
  loop: false,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
      { t: 0.35, rotDeg: [20, 6, 0], posOffset: { x: 0, y: -0.28, z: 0.06 } },
      { t: 0.75, rotDeg: [60, 10, 6], posOffset: { x: 0, y: -0.64, z: 0.14 } },
      { t: 1.0, rotDeg: [76, 12, 8], posOffset: { x: 0, y: -0.78, z: 0.18 } },
    ],
    spine_01: [
      { t: 0.0, rotDeg: READY_SPINE1 },
      { t: 0.4, rotDeg: [14, 0, 0] },
      { t: 1.0, rotDeg: [10, 0, 4] },
    ],
    spine_02: [
      { t: 0.0, rotDeg: READY_SPINE2 },
      { t: 0.4, rotDeg: [16, 0, 0] },
      { t: 1.0, rotDeg: [8, 0, 4] },
    ],
    head: [
      { t: 0.0, rotDeg: READY_HEAD },
      { t: 1.0, rotDeg: [18, 12, 0] },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_UP },
      { t: 1.0, rotDeg: [-14, -24, 28] },
    ],
    upper_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_UP },
      { t: 1.0, rotDeg: [-18, 18, 28] },
    ],
    upper_leg_l: [
      { t: 0.0, rotDeg: [-8, -6, 2] },
      { t: 0.4, rotDeg: [-56, -6, 4] },
      { t: 1.0, rotDeg: [-74, -8, 6] },
    ],
    lower_leg_l: [
      { t: 0.0, rotDeg: [14, 0, 0] },
      { t: 0.4, rotDeg: [92, 0, 0] },
      { t: 1.0, rotDeg: [86, 0, 0] },
    ],
    upper_leg_r: [
      { t: 0.0, rotDeg: [4, 8, -2] },
      { t: 0.4, rotDeg: [-42, 8, -4] },
      { t: 1.0, rotDeg: [-66, 10, -6] },
    ],
    lower_leg_r: [
      { t: 0.0, rotDeg: [10, 0, 0] },
      { t: 0.4, rotDeg: [80, 0, 0] },
      { t: 1.0, rotDeg: [74, 0, 0] },
    ],
  },
};

export const ENEMY_HUMANOID_CLIPS: readonly PoseClipAuthoring[] = [
  ENEMY_PATROL_CLIP,
  ENEMY_CHASE_CLIP,
  ENEMY_STRAFE_CLIP,
  ENEMY_GUARD_CLIP,
  ENEMY_SOLDIER_SLASH_CLIP,
  ENEMY_ELITE_SWEEP_CLIP,
  ENEMY_ELITE_OVERHEAD_CLIP,
  ENEMY_STAGGER_CLIP,
  ENEMY_HIT_CLIP,
  ENEMY_DEATH_CLIP,
];

export function createEnemyHumanoidPoseEvaluator(
  rigDef: HumanoidRigDefinition = HUMANOID_RIG_DEF,
): PoseEvaluator {
  return new PoseEvaluator(ENEMY_HUMANOID_CLIPS, rigDef);
}
