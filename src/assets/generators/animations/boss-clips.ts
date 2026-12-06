import { msToTicks } from '../../../core/clock/simulation-clock';
import { loadValidatedData, type AttackDefinition } from '../../../data';
import { BOSS_RIG_DEF } from '../boss/hollow-guard-mesh';
import {
  PoseEvaluator,
  type BoneKeyframeDeg,
  type ClipEventMarker,
  type HumanoidRigDefinition,
  type PoseClipAuthoring,
} from '../rigs/humanoid-rig';

export interface BossTimedClipSpec {
  readonly startupMs: number;
  readonly activeMs: number;
  readonly recoveryMs: number;
}

export interface BossAttackTimelineSummary {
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

export interface BossCombo2HitTimelineSummary extends BossAttackTimelineSummary {
  readonly gapTicks: number;
  readonly active2Ticks: number;
  readonly comboGapEnd: number;
  readonly active2Start: number;
  readonly active2End: number;
}

export function computeBossAttackTimeline(spec: BossTimedClipSpec): BossAttackTimelineSummary {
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

export function computeBossCombo2HitTimeline(atk: AttackDefinition): BossCombo2HitTimelineSummary {
  const seg = atk.comboSegments?.[0];
  const startupTicks = Math.max(1, msToTicks(atk.startupMs));
  const activeTicks = Math.max(1, msToTicks(atk.activeMs));
  const gapTicks = Math.max(1, msToTicks(seg?.gapMs ?? 180));
  const active2Ticks = Math.max(1, msToTicks(seg?.activeMs ?? atk.activeMs));
  const recoveryTicks = Math.max(1, msToTicks(atk.recoveryMs));
  const totalTicks = startupTicks + activeTicks + gapTicks + active2Ticks + recoveryTicks;

  const startupEnd = startupTicks / totalTicks;
  const activeEnd = (startupTicks + activeTicks) / totalTicks;
  const comboGapEnd = (startupTicks + activeTicks + gapTicks) / totalTicks;
  const active2End = (startupTicks + activeTicks + gapTicks + active2Ticks) / totalTicks;

  return {
    startupTicks,
    activeTicks,
    gapTicks,
    active2Ticks,
    recoveryTicks,
    totalTicks,
    durationSec: totalTicks / 60,
    startupEnd,
    activeStart: startupEnd,
    activeEnd,
    comboGapEnd,
    active2Start: comboGapEnd,
    active2End,
    recoveryEnd: 1.0,
  };
}

function buildMarkers(tl: BossAttackTimelineSummary): readonly ClipEventMarker[] {
  return [
    { id: 'startupEnd', normalizedTime: tl.startupEnd, phase: 'anticipation' },
    { id: 'activeStart', normalizedTime: tl.activeStart, phase: 'active' },
    { id: 'activeEnd', normalizedTime: tl.activeEnd, phase: 'follow_through' },
    { id: 'recoveryEnd', normalizedTime: tl.recoveryEnd, phase: 'recovery' },
  ];
}

const BUNDLE = loadValidatedData().bundle;
const ATTACKS = BUNDLE.attacks.attacks;
const BOSS_DEF = BUNDLE.enemies.enemies.find((e) => e.id === 'hollow-guard');

function getBossAttack(id: string): AttackDefinition {
  const found = ATTACKS.find((a) => a.id === id);
  if (!found) {
    throw new Error(`Missing boss attack "${id}" in attacks.json.`);
  }
  return found;
}

// Imposing Sentinel Ready Pose (bulwark shield angled forward-left, colossal halberd-greatsword clear right)
const READY_PELVIS: BoneKeyframeDeg['rotDeg'] = [2, 8, 0];
const READY_PELVIS_POS = { x: 0, y: -0.04, z: 0 };
const READY_SPINE1: BoneKeyframeDeg['rotDeg'] = [3, -4, 0];
const READY_SPINE2: BoneKeyframeDeg['rotDeg'] = [4, -4, 0];
const READY_HEAD: BoneKeyframeDeg['rotDeg'] = [-6, -4, 0];
const READY_ARM_R_UP: BoneKeyframeDeg['rotDeg'] = [6, -16, 16];
const READY_ARM_R_LO: BoneKeyframeDeg['rotDeg'] = [-36, 0, 0];
const READY_HAND_R: BoneKeyframeDeg['rotDeg'] = [16, -12, 14];
const READY_ARM_L_UP: BoneKeyframeDeg['rotDeg'] = [-22, 22, 16];
const READY_ARM_L_LO: BoneKeyframeDeg['rotDeg'] = [-54, 22, 0];

export const BOSS_IDLE_CLIP: PoseClipAuthoring = {
  id: 'boss-idle',
  aliases: ['idle'],
  durationSec: 2.6,
  loop: true,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
      { t: 0.5, rotDeg: [2.5, 8, 0], posOffset: { x: 0, y: -0.025, z: 0 } },
      { t: 1.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
    ],
    spine_01: [
      { t: 0.0, rotDeg: READY_SPINE1 },
      { t: 0.5, rotDeg: [2, -4, 0] },
      { t: 1.0, rotDeg: READY_SPINE1 },
    ],
    spine_02: [
      { t: 0.0, rotDeg: READY_SPINE2 },
      { t: 0.5, rotDeg: [2.5, -4, 0] },
      { t: 1.0, rotDeg: READY_SPINE2 },
    ],
    head: [
      { t: 0.0, rotDeg: READY_HEAD },
      { t: 0.5, rotDeg: [-4, -4, 0] },
      { t: 1.0, rotDeg: READY_HEAD },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_UP },
      { t: 0.5, rotDeg: [4, -16, 18] },
      { t: 1.0, rotDeg: READY_ARM_R_UP },
    ],
    lower_arm_r: [{ t: 0.0, rotDeg: READY_ARM_R_LO }],
    hand_r: [{ t: 0.0, rotDeg: READY_HAND_R }],
    upper_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_UP },
      { t: 0.5, rotDeg: [-24, 22, 18] },
      { t: 1.0, rotDeg: READY_ARM_L_UP },
    ],
    lower_arm_l: [{ t: 0.0, rotDeg: READY_ARM_L_LO }],
    upper_leg_l: [{ t: 0.0, rotDeg: [-8, -6, 2] }],
    lower_leg_l: [{ t: 0.0, rotDeg: [14, 0, 0] }],
    upper_leg_r: [{ t: 0.0, rotDeg: [6, 8, -2] }],
    lower_leg_r: [{ t: 0.0, rotDeg: [12, 0, 0] }],
    cape_01: [
      { t: 0.0, rotDeg: [10, 0, 0] },
      { t: 0.5, rotDeg: [13, 1, 0] },
      { t: 1.0, rotDeg: [10, 0, 0] },
    ],
    cape_02: [{ t: 0.0, rotDeg: [7, 0, 0] }],
    cape_03: [{ t: 0.0, rotDeg: [5, 0, 0] }],
  },
};

function buildBossWalkClip(): PoseClipAuthoring {
  const steps = 16;
  const pelvis: BoneKeyframeDeg[] = [];
  const spine1: BoneKeyframeDeg[] = [];
  const spine2: BoneKeyframeDeg[] = [];
  const head: BoneKeyframeDeg[] = [];
  const armRU: BoneKeyframeDeg[] = [];
  const armLU: BoneKeyframeDeg[] = [];
  const legLU: BoneKeyframeDeg[] = [];
  const legLL: BoneKeyframeDeg[] = [];
  const footL: BoneKeyframeDeg[] = [];
  const legRU: BoneKeyframeDeg[] = [];
  const legRL: BoneKeyframeDeg[] = [];
  const footR: BoneKeyframeDeg[] = [];
  const cape1: BoneKeyframeDeg[] = [];

  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const ang = ((i % 8) / 8) * Math.PI * 2;
    const s = Math.sin(ang);
    const c = Math.cos(ang);

    pelvis.push({
      t,
      rotDeg: [4, 5 * c, 2.5 * s],
      posOffset: { x: 0, y: -0.065 - 0.02 * Math.abs(c), z: 0 },
    });
    spine1.push({ t, rotDeg: [4, -3 * c, 0] });
    spine2.push({ t, rotDeg: [5, -4 * c, 0] });
    head.push({ t, rotDeg: [-8, 2 * c, 0] });
    armRU.push({ t, rotDeg: [6 - 10 * c, -16, 16] });
    armLU.push({ t, rotDeg: [-26 + 6 * c, 26, 14] });

    const thL = -20 * s;
    const knL = Math.max(6, 18 + 24 * Math.max(0, s));
    const thR = 20 * s;
    const knR = Math.max(6, 18 + 24 * Math.max(0, -s));
    legLU.push({ t, rotDeg: [thL, 0, 0] });
    legLL.push({ t, rotDeg: [knL, 0, 0] });
    footL.push({ t, rotDeg: [-(thL + knL) * 0.85, 0, 0] });
    legRU.push({ t, rotDeg: [thR, 0, 0] });
    legRL.push({ t, rotDeg: [knR, 0, 0] });
    footR.push({ t, rotDeg: [-(thR + knR) * 0.85, 0, 0] });
    cape1.push({ t, rotDeg: [14 + 3 * Math.sin(ang), 0, 0] });
  }

  return {
    id: 'boss-walk',
    aliases: ['walk'],
    durationSec: 1.8,
    loop: true,
    tracks: {
      pelvis,
      spine_01: spine1,
      spine_02: spine2,
      head,
      upper_arm_r: armRU,
      lower_arm_r: [{ t: 0.0, rotDeg: READY_ARM_R_LO }],
      hand_r: [{ t: 0.0, rotDeg: READY_HAND_R }],
      upper_arm_l: armLU,
      lower_arm_l: [{ t: 0.0, rotDeg: READY_ARM_L_LO }],
      upper_leg_l: legLU,
      lower_leg_l: legLL,
      foot_l: footL,
      upper_leg_r: legRU,
      lower_leg_r: legRL,
      foot_r: footR,
      cape_01: cape1,
    },
  };
}

export const BOSS_WALK_CLIP = buildBossWalkClip();

export const BOSS_GUARD_CLIP: PoseClipAuthoring = {
  id: 'boss-guard',
  aliases: ['guard'],
  durationSec: 1.8,
  loop: true,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: [4, 16, 0], posOffset: { x: 0, y: -0.09, z: 0 } },
      { t: 0.5, rotDeg: [4.5, 16, 0], posOffset: { x: 0, y: -0.08, z: 0 } },
      { t: 1.0, rotDeg: [4, 16, 0], posOffset: { x: 0, y: -0.09, z: 0 } },
    ],
    spine_01: [{ t: 0.0, rotDeg: [6, 10, 0] }],
    spine_02: [{ t: 0.0, rotDeg: [6, 12, 0] }],
    head: [{ t: 0.0, rotDeg: [-12, -24, 0] }],
    upper_arm_l: [{ t: 0.0, rotDeg: [-44, 38, 10] }],
    lower_arm_l: [{ t: 0.0, rotDeg: [-66, 24, 0] }],
    upper_arm_r: [{ t: 0.0, rotDeg: [8, -16, 18] }],
    lower_arm_r: [{ t: 0.0, rotDeg: [-40, 0, 0] }],
    hand_r: [{ t: 0.0, rotDeg: [16, -12, 14] }],
    upper_leg_l: [{ t: 0.0, rotDeg: [-20, -6, 2] }],
    lower_leg_l: [{ t: 0.0, rotDeg: [32, 0, 0] }],
    cape_01: [{ t: 0.0, rotDeg: [14, 0, 0] }],
  },
};

// 1. Colossal Sweep (600 / 140 / 650 ms)
const TL_SWEEP = computeBossAttackTimeline(getBossAttack('boss-sweep'));
export const BOSS_SWEEP_CLIP: PoseClipAuthoring = {
  id: 'boss-sweep',
  aliases: ['sweep'],
  durationSec: TL_SWEEP.durationSec,
  loop: false,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
      {
        t: TL_SWEEP.activeStart * 0.72,
        rotDeg: [4, 30, 0],
        posOffset: { x: 0, y: -0.08, z: -0.08 },
      },
      { t: TL_SWEEP.activeStart, rotDeg: [6, 22, 0], posOffset: { x: 0, y: -0.1, z: 0.06 } },
      {
        t: (TL_SWEEP.activeStart + TL_SWEEP.activeEnd) * 0.5,
        rotDeg: [10, -16, 0],
        posOffset: { x: 0, y: -0.12, z: 0.18 },
      },
      { t: TL_SWEEP.activeEnd, rotDeg: [8, -32, 0], posOffset: { x: 0, y: -0.1, z: 0.16 } },
      { t: 1.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
    ],
    spine_01: [
      { t: 0.0, rotDeg: READY_SPINE1 },
      { t: TL_SWEEP.activeStart * 0.72, rotDeg: [6, 24, -4] },
      { t: TL_SWEEP.activeEnd, rotDeg: [10, -26, 5] },
      { t: 1.0, rotDeg: READY_SPINE1 },
    ],
    spine_02: [
      { t: 0.0, rotDeg: READY_SPINE2 },
      { t: TL_SWEEP.activeStart * 0.72, rotDeg: [8, 28, -5] },
      { t: TL_SWEEP.activeEnd, rotDeg: [10, -28, 6] },
      { t: 1.0, rotDeg: READY_SPINE2 },
    ],
    head: [
      { t: 0.0, rotDeg: READY_HEAD },
      { t: TL_SWEEP.activeStart * 0.72, rotDeg: [-6, -34, 0] },
      { t: TL_SWEEP.activeEnd, rotDeg: [-8, 34, 0] },
      { t: 1.0, rotDeg: READY_HEAD },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_UP },
      { t: TL_SWEEP.activeStart * 0.72, rotDeg: [-26, 50, 38] },
      { t: TL_SWEEP.activeStart, rotDeg: [-70, 36, 24] },
      { t: (TL_SWEEP.activeStart + TL_SWEEP.activeEnd) * 0.5, rotDeg: [-82, -10, 4] },
      { t: TL_SWEEP.activeEnd, rotDeg: [-60, -52, -22] },
      { t: 1.0, rotDeg: READY_ARM_R_UP },
    ],
    lower_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_LO },
      { t: TL_SWEEP.activeStart * 0.72, rotDeg: [-32, 0, 0] },
      { t: (TL_SWEEP.activeStart + TL_SWEEP.activeEnd) * 0.5, rotDeg: [-10, -12, 0] },
      { t: TL_SWEEP.activeEnd, rotDeg: [-24, -22, 0] },
      { t: 1.0, rotDeg: READY_ARM_R_LO },
    ],
    hand_r: [
      { t: 0.0, rotDeg: READY_HAND_R },
      { t: (TL_SWEEP.activeStart + TL_SWEEP.activeEnd) * 0.5, rotDeg: [-16, -16, -8] },
      { t: TL_SWEEP.activeEnd, rotDeg: [-22, -22, -12] },
      { t: 1.0, rotDeg: READY_HAND_R },
    ],
    upper_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_UP },
      { t: TL_SWEEP.activeStart * 0.72, rotDeg: [-32, 24, 18] },
      { t: TL_SWEEP.activeEnd, rotDeg: [14, 6, 34] },
      { t: 1.0, rotDeg: READY_ARM_L_UP },
    ],
    lower_arm_l: [{ t: 0.0, rotDeg: READY_ARM_L_LO }],
    cape_01: [
      { t: 0.0, rotDeg: [10, 0, 0] },
      { t: TL_SWEEP.activeEnd, rotDeg: [24, 18, 0] },
      { t: 1.0, rotDeg: [10, 0, 0] },
    ],
  },
  markers: buildMarkers(TL_SWEEP),
};

// 2. Iron Bulwark Shield Bash (550 / 130 / 600 ms)
const TL_SHIELD_BASH = computeBossAttackTimeline(getBossAttack('boss-shield-bash'));
export const BOSS_SHIELD_BASH_CLIP: PoseClipAuthoring = {
  id: 'boss-shield-bash',
  aliases: ['shield-bash'],
  durationSec: TL_SHIELD_BASH.durationSec,
  loop: false,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
      {
        t: TL_SHIELD_BASH.activeStart * 0.75,
        rotDeg: [-4, -18, 0],
        posOffset: { x: 0, y: -0.06, z: -0.08 },
      },
      {
        t: TL_SHIELD_BASH.activeStart,
        rotDeg: [4, -10, 0],
        posOffset: { x: 0, y: -0.09, z: 0.06 },
      },
      {
        t: (TL_SHIELD_BASH.activeStart + TL_SHIELD_BASH.activeEnd) * 0.5,
        rotDeg: [14, 24, 0],
        posOffset: { x: 0, y: -0.11, z: 0.24 },
      },
      { t: TL_SHIELD_BASH.activeEnd, rotDeg: [12, 28, 0], posOffset: { x: 0, y: -0.1, z: 0.22 } },
      { t: 1.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
    ],
    spine_01: [
      { t: 0.0, rotDeg: READY_SPINE1 },
      { t: TL_SHIELD_BASH.activeStart * 0.75, rotDeg: [-2, -16, 4] },
      { t: TL_SHIELD_BASH.activeEnd, rotDeg: [14, 22, -4] },
      { t: 1.0, rotDeg: READY_SPINE1 },
    ],
    spine_02: [
      { t: 0.0, rotDeg: READY_SPINE2 },
      { t: TL_SHIELD_BASH.activeStart * 0.75, rotDeg: [-2, -20, 5] },
      { t: TL_SHIELD_BASH.activeEnd, rotDeg: [16, 26, -5] },
      { t: 1.0, rotDeg: READY_SPINE2 },
    ],
    upper_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_UP },
      { t: TL_SHIELD_BASH.activeStart * 0.75, rotDeg: [-14, -12, 34] },
      { t: (TL_SHIELD_BASH.activeStart + TL_SHIELD_BASH.activeEnd) * 0.5, rotDeg: [-62, 34, 8] },
      { t: TL_SHIELD_BASH.activeEnd, rotDeg: [-58, 42, 6] },
      { t: 1.0, rotDeg: READY_ARM_L_UP },
    ],
    lower_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_LO },
      { t: TL_SHIELD_BASH.activeStart * 0.75, rotDeg: [-42, 10, 0] },
      { t: TL_SHIELD_BASH.activeEnd, rotDeg: [-56, 24, 0] },
      { t: 1.0, rotDeg: READY_ARM_L_LO },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_UP },
      { t: TL_SHIELD_BASH.activeEnd, rotDeg: [24, -22, 22] },
      { t: 1.0, rotDeg: READY_ARM_R_UP },
    ],
    lower_arm_r: [{ t: 0.0, rotDeg: READY_ARM_R_LO }],
    hand_r: [{ t: 0.0, rotDeg: READY_HAND_R }],
    cape_01: [
      { t: 0.0, rotDeg: [10, 0, 0] },
      { t: TL_SHIELD_BASH.activeEnd, rotDeg: [24, -14, 0] },
      { t: 1.0, rotDeg: [10, 0, 0] },
    ],
  },
  markers: buildMarkers(TL_SHIELD_BASH),
};

// 3. Crowned Sundering Overhead (600 / 140 / 650 ms, unblockable)
const TL_OVERHEAD = computeBossAttackTimeline(getBossAttack('boss-overhead'));
export const BOSS_OVERHEAD_CLIP: PoseClipAuthoring = {
  id: 'boss-overhead',
  aliases: ['overhead'],
  durationSec: TL_OVERHEAD.durationSec,
  loop: false,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
      {
        t: TL_OVERHEAD.activeStart * 0.75,
        rotDeg: [-8, 4, 0],
        posOffset: { x: 0, y: 0.02, z: -0.08 },
      },
      { t: TL_OVERHEAD.activeStart, rotDeg: [-2, 4, 0], posOffset: { x: 0, y: -0.02, z: 0.04 } },
      {
        t: (TL_OVERHEAD.activeStart + TL_OVERHEAD.activeEnd) * 0.5,
        rotDeg: [18, 0, 0],
        posOffset: { x: 0, y: -0.18, z: 0.18 },
      },
      { t: TL_OVERHEAD.activeEnd, rotDeg: [24, -4, 0], posOffset: { x: 0, y: -0.22, z: 0.2 } },
      { t: 1.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
    ],
    spine_01: [
      { t: 0.0, rotDeg: READY_SPINE1 },
      { t: TL_OVERHEAD.activeStart * 0.75, rotDeg: [-10, 0, 0] },
      { t: TL_OVERHEAD.activeEnd, rotDeg: [20, 0, 0] },
      { t: 1.0, rotDeg: READY_SPINE1 },
    ],
    spine_02: [
      { t: 0.0, rotDeg: READY_SPINE2 },
      { t: TL_OVERHEAD.activeStart * 0.75, rotDeg: [-12, 0, 0] },
      { t: TL_OVERHEAD.activeEnd, rotDeg: [22, 0, 0] },
      { t: 1.0, rotDeg: READY_SPINE2 },
    ],
    head: [
      { t: 0.0, rotDeg: READY_HEAD },
      { t: TL_OVERHEAD.activeStart * 0.75, rotDeg: [14, 0, 0] },
      { t: TL_OVERHEAD.activeEnd, rotDeg: [-24, 0, 0] },
      { t: 1.0, rotDeg: READY_HEAD },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_UP },
      { t: TL_OVERHEAD.activeStart * 0.75, rotDeg: [-148, 8, 14] },
      { t: TL_OVERHEAD.activeStart, rotDeg: [-140, 8, 12] },
      { t: (TL_OVERHEAD.activeStart + TL_OVERHEAD.activeEnd) * 0.5, rotDeg: [-72, 0, 6] },
      { t: TL_OVERHEAD.activeEnd, rotDeg: [-24, -8, 6] },
      { t: 1.0, rotDeg: READY_ARM_R_UP },
    ],
    lower_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_LO },
      { t: TL_OVERHEAD.activeStart * 0.75, rotDeg: [-28, 0, 0] },
      { t: TL_OVERHEAD.activeEnd, rotDeg: [-8, 0, 0] },
      { t: 1.0, rotDeg: READY_ARM_R_LO },
    ],
    hand_r: [
      { t: 0.0, rotDeg: READY_HAND_R },
      { t: TL_OVERHEAD.activeStart * 0.75, rotDeg: [12, 0, 0] },
      { t: TL_OVERHEAD.activeEnd, rotDeg: [28, 0, 0] },
      { t: 1.0, rotDeg: READY_HAND_R },
    ],
    upper_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_UP },
      { t: TL_OVERHEAD.activeStart * 0.75, rotDeg: [-122, -10, -8] },
      { t: TL_OVERHEAD.activeEnd, rotDeg: [-24, 18, 22] },
      { t: 1.0, rotDeg: READY_ARM_L_UP },
    ],
    lower_arm_l: [{ t: 0.0, rotDeg: READY_ARM_L_LO }],
    cape_01: [
      { t: 0.0, rotDeg: [10, 0, 0] },
      { t: TL_OVERHEAD.activeEnd, rotDeg: [24, 0, 0] },
      { t: 1.0, rotDeg: [10, 0, 0] },
    ],
  },
  markers: buildMarkers(TL_OVERHEAD),
};

// 4. Shattered Twin Cleave (500ms startup / 120ms active1 / 180ms gap / 120ms active2 / 600ms recovery)
const TL_COMBO_2HIT = computeBossCombo2HitTimeline(getBossAttack('boss-combo-2hit'));
export const BOSS_COMBO_2HIT_CLIP: PoseClipAuthoring = {
  id: 'boss-combo-2hit',
  aliases: ['combo-2hit'],
  durationSec: TL_COMBO_2HIT.durationSec,
  loop: false,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
      {
        t: TL_COMBO_2HIT.activeStart * 0.75,
        rotDeg: [4, 26, 0],
        posOffset: { x: 0, y: -0.07, z: -0.05 },
      },
      { t: TL_COMBO_2HIT.activeEnd, rotDeg: [8, -28, 0], posOffset: { x: 0, y: -0.1, z: 0.14 } },
      { t: TL_COMBO_2HIT.active2Start, rotDeg: [8, -24, 0], posOffset: { x: 0, y: -0.1, z: 0.16 } },
      { t: TL_COMBO_2HIT.active2End, rotDeg: [6, 28, 0], posOffset: { x: 0, y: -0.09, z: 0.24 } },
      { t: 1.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
    ],
    spine_01: [
      { t: 0.0, rotDeg: READY_SPINE1 },
      { t: TL_COMBO_2HIT.activeStart * 0.75, rotDeg: [6, 22, -4] },
      { t: TL_COMBO_2HIT.activeEnd, rotDeg: [10, -24, 4] },
      { t: TL_COMBO_2HIT.active2End, rotDeg: [8, 24, -4] },
      { t: 1.0, rotDeg: READY_SPINE1 },
    ],
    spine_02: [
      { t: 0.0, rotDeg: READY_SPINE2 },
      { t: TL_COMBO_2HIT.activeStart * 0.75, rotDeg: [8, 24, -5] },
      { t: TL_COMBO_2HIT.activeEnd, rotDeg: [10, -26, 5] },
      { t: TL_COMBO_2HIT.active2End, rotDeg: [8, 26, -5] },
      { t: 1.0, rotDeg: READY_SPINE2 },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_UP },
      { t: TL_COMBO_2HIT.activeStart * 0.75, rotDeg: [-24, 46, 34] },
      { t: TL_COMBO_2HIT.activeStart, rotDeg: [-64, 32, 22] },
      { t: (TL_COMBO_2HIT.activeStart + TL_COMBO_2HIT.activeEnd) * 0.5, rotDeg: [-78, -12, 2] },
      { t: TL_COMBO_2HIT.activeEnd, rotDeg: [-48, -48, -20] },
      { t: TL_COMBO_2HIT.active2Start, rotDeg: [-58, -42, -16] },
      { t: (TL_COMBO_2HIT.active2Start + TL_COMBO_2HIT.active2End) * 0.5, rotDeg: [-72, 16, 16] },
      { t: TL_COMBO_2HIT.active2End, rotDeg: [-26, 48, 28] },
      { t: 1.0, rotDeg: READY_ARM_R_UP },
    ],
    lower_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_LO },
      { t: TL_COMBO_2HIT.activeEnd, rotDeg: [-22, -20, 0] },
      { t: TL_COMBO_2HIT.active2End, rotDeg: [-24, 18, 0] },
      { t: 1.0, rotDeg: READY_ARM_R_LO },
    ],
    hand_r: [
      { t: 0.0, rotDeg: READY_HAND_R },
      { t: TL_COMBO_2HIT.activeEnd, rotDeg: [-20, -18, -12] },
      { t: TL_COMBO_2HIT.active2End, rotDeg: [10, 14, 18] },
      { t: 1.0, rotDeg: READY_HAND_R },
    ],
    upper_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_UP },
      { t: TL_COMBO_2HIT.activeEnd, rotDeg: [14, 8, 32] },
      { t: TL_COMBO_2HIT.active2End, rotDeg: [-24, 22, 18] },
      { t: 1.0, rotDeg: READY_ARM_L_UP },
    ],
    lower_arm_l: [{ t: 0.0, rotDeg: READY_ARM_L_LO }],
    cape_01: [
      { t: 0.0, rotDeg: [10, 0, 0] },
      { t: TL_COMBO_2HIT.activeEnd, rotDeg: [24, 18, 0] },
      { t: TL_COMBO_2HIT.active2End, rotDeg: [24, -18, 0] },
      { t: 1.0, rotDeg: [10, 0, 0] },
    ],
  },
  markers: [
    { id: 'startupEnd', normalizedTime: TL_COMBO_2HIT.startupEnd, phase: 'anticipation' },
    { id: 'activeStart', normalizedTime: TL_COMBO_2HIT.activeStart, phase: 'active' },
    { id: 'activeEnd', normalizedTime: TL_COMBO_2HIT.activeEnd, phase: 'follow_through' },
    { id: 'comboGapEnd', normalizedTime: TL_COMBO_2HIT.comboGapEnd, phase: 'anticipation' },
    { id: 'active2Start', normalizedTime: TL_COMBO_2HIT.active2Start, phase: 'active' },
    { id: 'active2End', normalizedTime: TL_COMBO_2HIT.active2End, phase: 'follow_through' },
    { id: 'recoveryEnd', normalizedTime: TL_COMBO_2HIT.recoveryEnd, phase: 'recovery' },
  ],
};

// 5. Hollow Spear Lunge (650 / 150 / 650 ms)
const TL_LUNGE = computeBossAttackTimeline(getBossAttack('boss-lunge'));
export const BOSS_LUNGE_CLIP: PoseClipAuthoring = {
  id: 'boss-lunge',
  aliases: ['lunge'],
  durationSec: TL_LUNGE.durationSec,
  loop: false,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
      {
        t: TL_LUNGE.activeStart * 0.78,
        rotDeg: [8, 26, 0],
        posOffset: { x: 0, y: -0.16, z: -0.14 },
      },
      { t: TL_LUNGE.activeStart, rotDeg: [12, 16, 0], posOffset: { x: 0, y: -0.14, z: 0.06 } },
      {
        t: (TL_LUNGE.activeStart + TL_LUNGE.activeEnd) * 0.5,
        rotDeg: [14, -8, 0],
        posOffset: { x: 0, y: -0.15, z: 0.34 },
      },
      { t: TL_LUNGE.activeEnd, rotDeg: [14, -14, 0], posOffset: { x: 0, y: -0.15, z: 0.36 } },
      { t: 1.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
    ],
    spine_01: [
      { t: 0.0, rotDeg: READY_SPINE1 },
      { t: TL_LUNGE.activeStart * 0.78, rotDeg: [8, 18, 0] },
      { t: TL_LUNGE.activeEnd, rotDeg: [14, -10, 0] },
      { t: 1.0, rotDeg: READY_SPINE1 },
    ],
    spine_02: [
      { t: 0.0, rotDeg: READY_SPINE2 },
      { t: TL_LUNGE.activeStart * 0.78, rotDeg: [10, 22, 0] },
      { t: TL_LUNGE.activeEnd, rotDeg: [14, -12, 0] },
      { t: 1.0, rotDeg: READY_SPINE2 },
    ],
    head: [
      { t: 0.0, rotDeg: READY_HEAD },
      { t: TL_LUNGE.activeStart * 0.78, rotDeg: [-12, -26, 0] },
      { t: TL_LUNGE.activeEnd, rotDeg: [-22, 14, 0] },
      { t: 1.0, rotDeg: READY_HEAD },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_UP },
      { t: TL_LUNGE.activeStart * 0.78, rotDeg: [18, 14, 18] },
      { t: TL_LUNGE.activeStart, rotDeg: [-22, 8, 10] },
      { t: (TL_LUNGE.activeStart + TL_LUNGE.activeEnd) * 0.5, rotDeg: [-78, -4, 6] },
      { t: TL_LUNGE.activeEnd, rotDeg: [-82, -8, 6] },
      { t: 1.0, rotDeg: READY_ARM_R_UP },
    ],
    lower_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_LO },
      { t: TL_LUNGE.activeStart * 0.78, rotDeg: [-78, 0, 0] },
      { t: TL_LUNGE.activeEnd, rotDeg: [-8, 0, 0] },
      { t: 1.0, rotDeg: READY_ARM_R_LO },
    ],
    hand_r: [
      { t: 0.0, rotDeg: READY_HAND_R },
      { t: TL_LUNGE.activeStart * 0.78, rotDeg: [66, 0, 8] },
      { t: TL_LUNGE.activeEnd, rotDeg: [20, 0, 4] },
      { t: 1.0, rotDeg: READY_HAND_R },
    ],
    upper_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_UP },
      { t: TL_LUNGE.activeEnd, rotDeg: [16, 10, 30] },
      { t: 1.0, rotDeg: READY_ARM_L_UP },
    ],
    lower_arm_l: [{ t: 0.0, rotDeg: READY_ARM_L_LO }],
    cape_01: [
      { t: 0.0, rotDeg: [10, 0, 0] },
      { t: TL_LUNGE.activeEnd, rotDeg: [24, 6, 0] },
      { t: 1.0, rotDeg: [10, 0, 0] },
    ],
  },
  markers: buildMarkers(TL_LUNGE),
};

// 6. Ring of Hollow Curse (900 / 160 / 800 ms, unblockable ritual raise -> ground slam AoE)
const TL_CURSE_RING = computeBossAttackTimeline(getBossAttack('boss-curse-ring'));
export const BOSS_CURSE_RING_CLIP: PoseClipAuthoring = {
  id: 'boss-curse-ring',
  aliases: ['curse-ring'],
  durationSec: TL_CURSE_RING.durationSec,
  loop: false,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
      {
        t: TL_CURSE_RING.activeStart * 0.65,
        rotDeg: [-8, 0, 0],
        posOffset: { x: 0, y: 0.02, z: 0 },
      },
      { t: TL_CURSE_RING.activeStart, rotDeg: [4, 0, 0], posOffset: { x: 0, y: -0.04, z: 0.04 } },
      {
        t: (TL_CURSE_RING.activeStart + TL_CURSE_RING.activeEnd) * 0.5,
        rotDeg: [22, 0, 0],
        posOffset: { x: 0, y: -0.26, z: 0.1 },
      },
      { t: TL_CURSE_RING.activeEnd, rotDeg: [24, 0, 0], posOffset: { x: 0, y: -0.28, z: 0.1 } },
      { t: 1.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
    ],
    spine_01: [
      { t: 0.0, rotDeg: READY_SPINE1 },
      { t: TL_CURSE_RING.activeStart * 0.65, rotDeg: [-12, 0, 0] },
      { t: TL_CURSE_RING.activeEnd, rotDeg: [20, 0, 0] },
      { t: 1.0, rotDeg: READY_SPINE1 },
    ],
    spine_02: [
      { t: 0.0, rotDeg: READY_SPINE2 },
      { t: TL_CURSE_RING.activeStart * 0.65, rotDeg: [-14, 0, 0] },
      { t: TL_CURSE_RING.activeEnd, rotDeg: [22, 0, 0] },
      { t: 1.0, rotDeg: READY_SPINE2 },
    ],
    head: [
      { t: 0.0, rotDeg: READY_HEAD },
      { t: TL_CURSE_RING.activeStart * 0.65, rotDeg: [24, 0, 0] },
      { t: TL_CURSE_RING.activeEnd, rotDeg: [-26, 0, 0] },
      { t: 1.0, rotDeg: READY_HEAD },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_UP },
      { t: TL_CURSE_RING.activeStart * 0.65, rotDeg: [-152, 8, 18] },
      { t: TL_CURSE_RING.activeStart, rotDeg: [-142, 6, 14] },
      { t: TL_CURSE_RING.activeEnd, rotDeg: [-32, -8, 10] },
      { t: 1.0, rotDeg: READY_ARM_R_UP },
    ],
    lower_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_LO },
      { t: TL_CURSE_RING.activeStart * 0.65, rotDeg: [-22, 0, 0] },
      { t: TL_CURSE_RING.activeEnd, rotDeg: [-10, 0, 0] },
      { t: 1.0, rotDeg: READY_ARM_R_LO },
    ],
    hand_r: [
      { t: 0.0, rotDeg: READY_HAND_R },
      { t: TL_CURSE_RING.activeEnd, rotDeg: [28, 0, 0] },
      { t: 1.0, rotDeg: READY_HAND_R },
    ],
    upper_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_UP },
      { t: TL_CURSE_RING.activeStart * 0.65, rotDeg: [-136, -12, -14] },
      { t: TL_CURSE_RING.activeEnd, rotDeg: [-38, 22, 16] },
      { t: 1.0, rotDeg: READY_ARM_L_UP },
    ],
    lower_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_LO },
      { t: TL_CURSE_RING.activeStart * 0.65, rotDeg: [-28, 0, 0] },
      { t: TL_CURSE_RING.activeEnd, rotDeg: [-54, 22, 0] },
      { t: 1.0, rotDeg: READY_ARM_L_LO },
    ],
    upper_leg_l: [
      { t: 0.0, rotDeg: [-8, -6, 2] },
      { t: TL_CURSE_RING.activeEnd, rotDeg: [-36, -8, 4] },
      { t: 1.0, rotDeg: [-8, -6, 2] },
    ],
    lower_leg_l: [
      { t: 0.0, rotDeg: [14, 0, 0] },
      { t: TL_CURSE_RING.activeEnd, rotDeg: [56, 0, 0] },
      { t: 1.0, rotDeg: [14, 0, 0] },
    ],
    cape_01: [
      { t: 0.0, rotDeg: [10, 0, 0] },
      { t: TL_CURSE_RING.activeEnd, rotDeg: [24, 0, 0] },
      { t: 1.0, rotDeg: [10, 0, 0] },
    ],
  },
  markers: buildMarkers(TL_CURSE_RING),
};

// 7. Boss Phase Transition (1000ms = 60 ticks: kneel + plate-shatter raise)
const PHASE_TRANSITION_MS = BOSS_DEF?.bossPhases?.[1]?.transitionInvulnMs ?? 1000;
const PHASE_TRANSITION_TICKS = Math.max(1, msToTicks(PHASE_TRANSITION_MS));
export const BOSS_PHASE_TRANSITION_CLIP: PoseClipAuthoring = {
  id: 'boss-phase-transition',
  aliases: ['phase-transition'],
  durationSec: PHASE_TRANSITION_TICKS / 60,
  loop: false,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
      { t: 0.35, rotDeg: [18, 4, 0], posOffset: { x: 0, y: -0.42, z: 0.06 } },
      { t: 0.58, rotDeg: [-6, 0, 0], posOffset: { x: 0, y: -0.04, z: 0 } },
      { t: 1.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
    ],
    spine_01: [
      { t: 0.0, rotDeg: READY_SPINE1 },
      { t: 0.35, rotDeg: [14, 0, 0] },
      { t: 0.58, rotDeg: [-14, 0, 0] },
      { t: 1.0, rotDeg: READY_SPINE1 },
    ],
    spine_02: [
      { t: 0.0, rotDeg: READY_SPINE2 },
      { t: 0.35, rotDeg: [16, 0, 0] },
      { t: 0.58, rotDeg: [-18, 0, 0] },
      { t: 1.0, rotDeg: READY_SPINE2 },
    ],
    head: [
      { t: 0.0, rotDeg: READY_HEAD },
      { t: 0.35, rotDeg: [14, 0, 0] },
      { t: 0.58, rotDeg: [28, 0, 0] },
      { t: 1.0, rotDeg: READY_HEAD },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_UP },
      { t: 0.35, rotDeg: [-10, -24, 14] },
      { t: 0.58, rotDeg: [-128, 22, 36] },
      { t: 1.0, rotDeg: READY_ARM_R_UP },
    ],
    lower_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_LO },
      { t: 0.58, rotDeg: [-18, 0, 0] },
      { t: 1.0, rotDeg: READY_ARM_R_LO },
    ],
    upper_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_UP },
      { t: 0.35, rotDeg: [-20, 24, 12] },
      { t: 0.58, rotDeg: [-118, -22, -30] },
      { t: 1.0, rotDeg: READY_ARM_L_UP },
    ],
    lower_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_LO },
      { t: 0.58, rotDeg: [-24, 12, 0] },
      { t: 1.0, rotDeg: READY_ARM_L_LO },
    ],
    upper_leg_l: [
      { t: 0.0, rotDeg: [-8, -6, 2] },
      { t: 0.35, rotDeg: [-58, -6, 2] },
      { t: 1.0, rotDeg: [-8, -6, 2] },
    ],
    lower_leg_l: [
      { t: 0.0, rotDeg: [14, 0, 0] },
      { t: 0.35, rotDeg: [96, 0, 0] },
      { t: 1.0, rotDeg: [14, 0, 0] },
    ],
    cape_01: [
      { t: 0.0, rotDeg: [10, 0, 0] },
      { t: 0.58, rotDeg: [25, 0, 0] },
      { t: 1.0, rotDeg: [10, 0, 0] },
    ],
  },
  markers: [
    { id: 'kneelPeak', normalizedTime: 0.35, phase: 'anticipation' },
    { id: 'plateShatter', normalizedTime: 0.55, phase: 'active' },
    { id: 'recoveryEnd', normalizedTime: 1.0, phase: 'recovery' },
  ],
};

export const BOSS_HIT_CLIP: PoseClipAuthoring = {
  id: 'boss-hit',
  aliases: ['hit'],
  durationSec: 0.38,
  loop: false,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
      { t: 0.3, rotDeg: [-4, -4, 0], posOffset: { x: 0, y: -0.05, z: -0.04 } },
      { t: 1.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
    ],
    spine_02: [
      { t: 0.0, rotDeg: READY_SPINE2 },
      { t: 0.3, rotDeg: [-8, -8, -3] },
      { t: 1.0, rotDeg: READY_SPINE2 },
    ],
    head: [
      { t: 0.0, rotDeg: READY_HEAD },
      { t: 0.3, rotDeg: [-14, 8, 0] },
      { t: 1.0, rotDeg: READY_HEAD },
    ],
  },
};

const STAGGER_MS = BOSS_DEF?.staggerDurationMs ?? 900;
export const BOSS_STAGGER_CLIP: PoseClipAuthoring = {
  id: 'boss-stagger',
  aliases: ['stagger'],
  durationSec: Math.max(1, msToTicks(STAGGER_MS)) / 60,
  loop: false,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
      { t: 0.25, rotDeg: [-12, -10, 0], posOffset: { x: 0, y: -0.22, z: -0.1 } },
      { t: 0.72, rotDeg: [10, -4, 0], posOffset: { x: 0, y: -0.26, z: -0.04 } },
      { t: 1.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
    ],
    spine_01: [
      { t: 0.0, rotDeg: READY_SPINE1 },
      { t: 0.25, rotDeg: [-10, -8, -4] },
      { t: 0.72, rotDeg: [14, -4, 0] },
      { t: 1.0, rotDeg: READY_SPINE1 },
    ],
    head: [
      { t: 0.0, rotDeg: READY_HEAD },
      { t: 0.25, rotDeg: [-22, 14, 0] },
      { t: 0.72, rotDeg: [16, 0, 0] },
      { t: 1.0, rotDeg: READY_HEAD },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_UP },
      { t: 0.25, rotDeg: [18, -26, 32] },
      { t: 1.0, rotDeg: READY_ARM_R_UP },
    ],
    upper_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_UP },
      { t: 0.25, rotDeg: [14, 12, 34] },
      { t: 1.0, rotDeg: READY_ARM_L_UP },
    ],
  },
};

export const BOSS_DEATH_CLIP: PoseClipAuthoring = {
  id: 'boss-death',
  aliases: ['death'],
  durationSec: 1.8,
  loop: false,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
      { t: 0.35, rotDeg: [18, 6, 0], posOffset: { x: 0, y: -0.42, z: 0.06 } },
      { t: 0.75, rotDeg: [62, 10, 6], posOffset: { x: 0, y: -0.82, z: 0.16 } },
      { t: 1.0, rotDeg: [78, 12, 8], posOffset: { x: 0, y: -0.94, z: 0.2 } },
    ],
    spine_01: [
      { t: 0.0, rotDeg: READY_SPINE1 },
      { t: 0.45, rotDeg: [14, 0, 0] },
      { t: 1.0, rotDeg: [10, 0, 4] },
    ],
    spine_02: [
      { t: 0.0, rotDeg: READY_SPINE2 },
      { t: 0.45, rotDeg: [16, 0, 0] },
      { t: 1.0, rotDeg: [8, 0, 4] },
    ],
    head: [
      { t: 0.0, rotDeg: READY_HEAD },
      { t: 1.0, rotDeg: [22, 12, 0] },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_UP },
      { t: 1.0, rotDeg: [-16, -24, 30] },
    ],
    upper_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_UP },
      { t: 1.0, rotDeg: [-20, 18, 30] },
    ],
    upper_leg_l: [
      { t: 0.0, rotDeg: [-8, -6, 2] },
      { t: 0.4, rotDeg: [-58, -6, 4] },
      { t: 1.0, rotDeg: [-76, -8, 6] },
    ],
    lower_leg_l: [
      { t: 0.0, rotDeg: [14, 0, 0] },
      { t: 0.4, rotDeg: [96, 0, 0] },
      { t: 1.0, rotDeg: [88, 0, 0] },
    ],
    upper_leg_r: [
      { t: 0.0, rotDeg: [6, 8, -2] },
      { t: 0.4, rotDeg: [-44, 8, -4] },
      { t: 1.0, rotDeg: [-68, 10, -6] },
    ],
    lower_leg_r: [
      { t: 0.0, rotDeg: [12, 0, 0] },
      { t: 0.4, rotDeg: [82, 0, 0] },
      { t: 1.0, rotDeg: [76, 0, 0] },
    ],
  },
};

export const BOSS_CLIPS: readonly PoseClipAuthoring[] = [
  BOSS_IDLE_CLIP,
  BOSS_WALK_CLIP,
  BOSS_GUARD_CLIP,
  BOSS_SWEEP_CLIP,
  BOSS_SHIELD_BASH_CLIP,
  BOSS_OVERHEAD_CLIP,
  BOSS_COMBO_2HIT_CLIP,
  BOSS_LUNGE_CLIP,
  BOSS_CURSE_RING_CLIP,
  BOSS_PHASE_TRANSITION_CLIP,
  BOSS_HIT_CLIP,
  BOSS_STAGGER_CLIP,
  BOSS_DEATH_CLIP,
];

export function createBossPoseEvaluator(
  rigDef: HumanoidRigDefinition = BOSS_RIG_DEF,
): PoseEvaluator {
  return new PoseEvaluator(BOSS_CLIPS, rigDef);
}
