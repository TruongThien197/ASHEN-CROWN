import { msToTicks } from '../../../core/clock/simulation-clock';
import { loadValidatedData, type AttackDefinition } from '../../../data';
import {
  HUMANOID_RIG_DEF,
  PoseEvaluator,
  type BoneKeyframeDeg,
  type ClipEventMarker,
  type PoseClipAuthoring,
} from '../rigs/humanoid-rig';
import { HERO_LOCOMOTION_CLIPS } from './hero-locomotion-clips';

export interface TimedClipSpec {
  readonly startupMs: number;
  readonly activeMs: number;
  readonly recoveryMs: number;
}

export interface CompiledTimelineSummary {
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

export function computeClipTimeline(spec: TimedClipSpec): CompiledTimelineSummary {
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

function buildTimedMarkers(timeline: CompiledTimelineSummary): readonly ClipEventMarker[] {
  return [
    { id: 'startupEnd', normalizedTime: timeline.startupEnd, phase: 'anticipation' },
    { id: 'activeStart', normalizedTime: timeline.activeStart, phase: 'active' },
    { id: 'activeEnd', normalizedTime: timeline.activeEnd, phase: 'follow_through' },
    { id: 'recoveryEnd', normalizedTime: timeline.recoveryEnd, phase: 'recovery' },
  ];
}

function getAttackTiming(attacks: readonly AttackDefinition[], id: string): TimedClipSpec {
  const found = attacks.find((a) => a.id === id);
  if (!found) {
    throw new Error(`Missing attack definition "${id}" in attacks catalog.`);
  }
  return {
    startupMs: found.startupMs,
    activeMs: found.activeMs,
    recoveryMs: found.recoveryMs,
  };
}

const VALIDATED = loadValidatedData().bundle;
const ATTACKS = VALIDATED.attacks.attacks;
const COMBAT_TUNING = VALIDATED.combatTuning.combat;

// Shared cleared ready pose matching HERO_IDLE_CLIP t=0 (right sword clears right split-cape hem)
const READY_PELVIS: BoneKeyframeDeg['rotDeg'] = [0, 4, 0];
const READY_PELVIS_POS = { x: 0, y: -0.022, z: 0 };
const READY_SPINE1: BoneKeyframeDeg['rotDeg'] = [2, -2, 0];
const READY_SPINE2: BoneKeyframeDeg['rotDeg'] = [3, -2, 0];
const READY_SPINE3: BoneKeyframeDeg['rotDeg'] = [2, 0, 0];
const READY_HEAD: BoneKeyframeDeg['rotDeg'] = [-3, -2, 0];
const READY_ARM_R_UPPER: BoneKeyframeDeg['rotDeg'] = [2, -14, 10];
const READY_ARM_R_LOWER: BoneKeyframeDeg['rotDeg'] = [-30, 0, 0];
const READY_HAND_R: BoneKeyframeDeg['rotDeg'] = [16, -10, 14];
const READY_ARM_L_UPPER: BoneKeyframeDeg['rotDeg'] = [-14, 16, 15];
const READY_ARM_L_LOWER: BoneKeyframeDeg['rotDeg'] = [-44, 18, 0];
const READY_LEG_L_UPPER: BoneKeyframeDeg['rotDeg'] = [-8, -6, 2];
const READY_LEG_L_LOWER: BoneKeyframeDeg['rotDeg'] = [14, 0, 0];
const READY_FOOT_L: BoneKeyframeDeg['rotDeg'] = [-6, 0, -2];
const READY_LEG_R_UPPER: BoneKeyframeDeg['rotDeg'] = [4, 8, -2];
const READY_LEG_R_LOWER: BoneKeyframeDeg['rotDeg'] = [10, 0, 0];
const READY_FOOT_R: BoneKeyframeDeg['rotDeg'] = [-14, 0, 2];
const READY_CAPE1: BoneKeyframeDeg['rotDeg'] = [11, 0, 0];
const READY_CAPE2: BoneKeyframeDeg['rotDeg'] = [8, 0, 0];
const READY_CAPE3: BoneKeyframeDeg['rotDeg'] = [4, 0, 0];

// 1. Light Slash I (180/110/260ms): right-to-left diagonal cleave, cleared ready pose at t=0 and t=1
const TL_LIGHT_1 = computeClipTimeline(getAttackTiming(ATTACKS, 'player-light-1'));
export const HERO_COMBAT_LIGHT_1_CLIP: PoseClipAuthoring = {
  id: 'hero-light-1',
  aliases: ['light_01', 'player-light-1'],
  durationSec: TL_LIGHT_1.durationSec,
  loop: false,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
      {
        t: TL_LIGHT_1.activeStart * 0.5,
        rotDeg: [4, 16, 0],
        posOffset: { x: 0, y: -0.045, z: -0.02 },
      },
      { t: TL_LIGHT_1.activeStart, rotDeg: [6, 10, 0], posOffset: { x: 0, y: -0.055, z: 0.03 } },
      {
        t: (TL_LIGHT_1.activeStart + TL_LIGHT_1.activeEnd) * 0.5,
        rotDeg: [8, -14, 0],
        posOffset: { x: 0, y: -0.06, z: 0.06 },
      },
      { t: TL_LIGHT_1.activeEnd, rotDeg: [6, -24, 0], posOffset: { x: 0, y: -0.05, z: 0.06 } },
      {
        t: TL_LIGHT_1.activeEnd + (1 - TL_LIGHT_1.activeEnd) * 0.5,
        rotDeg: [4, -12, 0],
        posOffset: { x: 0, y: -0.035, z: 0.03 },
      },
      { t: 1.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
    ],
    spine_01: [
      { t: 0.0, rotDeg: READY_SPINE1 },
      { t: TL_LIGHT_1.activeStart * 0.5, rotDeg: [4, 12, -4] },
      { t: TL_LIGHT_1.activeStart, rotDeg: [8, 6, -2] },
      { t: (TL_LIGHT_1.activeStart + TL_LIGHT_1.activeEnd) * 0.5, rotDeg: [10, -14, 3] },
      { t: TL_LIGHT_1.activeEnd, rotDeg: [8, -22, 4] },
      { t: 1.0, rotDeg: READY_SPINE1 },
    ],
    spine_02: [
      { t: 0.0, rotDeg: READY_SPINE2 },
      { t: TL_LIGHT_1.activeStart * 0.5, rotDeg: [2, 16, -4] },
      { t: TL_LIGHT_1.activeStart, rotDeg: [6, 8, 0] },
      { t: (TL_LIGHT_1.activeStart + TL_LIGHT_1.activeEnd) * 0.5, rotDeg: [10, -16, 4] },
      { t: TL_LIGHT_1.activeEnd, rotDeg: [8, -24, 5] },
      { t: 1.0, rotDeg: READY_SPINE2 },
    ],
    spine_03: [
      { t: 0.0, rotDeg: READY_SPINE3 },
      { t: TL_LIGHT_1.activeStart * 0.5, rotDeg: [0, 12, -2] },
      { t: TL_LIGHT_1.activeStart, rotDeg: [4, 6, 0] },
      { t: (TL_LIGHT_1.activeStart + TL_LIGHT_1.activeEnd) * 0.5, rotDeg: [6, -12, 2] },
      { t: TL_LIGHT_1.activeEnd, rotDeg: [5, -18, 2] },
      { t: 1.0, rotDeg: READY_SPINE3 },
    ],
    head: [
      { t: 0.0, rotDeg: READY_HEAD },
      { t: TL_LIGHT_1.activeStart * 0.5, rotDeg: [-2, -28, 0] },
      { t: (TL_LIGHT_1.activeStart + TL_LIGHT_1.activeEnd) * 0.5, rotDeg: [-6, 26, 0] },
      { t: TL_LIGHT_1.activeEnd, rotDeg: [-5, 34, 0] },
      { t: 1.0, rotDeg: READY_HEAD },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_UPPER },
      { t: TL_LIGHT_1.activeStart * 0.55, rotDeg: [-16, 26, 32] },
      { t: TL_LIGHT_1.activeStart, rotDeg: [-42, 28, 22] },
      { t: (TL_LIGHT_1.activeStart + TL_LIGHT_1.activeEnd) * 0.5, rotDeg: [-72, -16, -8] },
      { t: TL_LIGHT_1.activeEnd, rotDeg: [-48, -46, -24] },
      { t: TL_LIGHT_1.activeEnd + (1 - TL_LIGHT_1.activeEnd) * 0.5, rotDeg: [-20, -24, 2] },
      { t: 1.0, rotDeg: READY_ARM_R_UPPER },
    ],
    lower_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_LOWER },
      { t: TL_LIGHT_1.activeStart * 0.55, rotDeg: [-62, 0, 0] },
      { t: TL_LIGHT_1.activeStart, rotDeg: [-24, 0, 0] },
      { t: (TL_LIGHT_1.activeStart + TL_LIGHT_1.activeEnd) * 0.5, rotDeg: [-14, -18, 0] },
      { t: TL_LIGHT_1.activeEnd, rotDeg: [-26, -24, 0] },
      { t: 1.0, rotDeg: READY_ARM_R_LOWER },
    ],
    hand_r: [
      { t: 0.0, rotDeg: READY_HAND_R },
      { t: TL_LIGHT_1.activeStart * 0.55, rotDeg: [14, 0, 14] },
      { t: (TL_LIGHT_1.activeStart + TL_LIGHT_1.activeEnd) * 0.5, rotDeg: [-22, -14, -10] },
      { t: TL_LIGHT_1.activeEnd, rotDeg: [-18, -20, -14] },
      { t: 1.0, rotDeg: READY_HAND_R },
    ],
    upper_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_UPPER },
      { t: TL_LIGHT_1.activeStart * 0.55, rotDeg: [-24, 22, 20] },
      { t: (TL_LIGHT_1.activeStart + TL_LIGHT_1.activeEnd) * 0.5, rotDeg: [8, 8, 28] },
      { t: TL_LIGHT_1.activeEnd, rotDeg: [12, 6, 30] },
      { t: 1.0, rotDeg: READY_ARM_L_UPPER },
    ],
    lower_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_LOWER },
      { t: (TL_LIGHT_1.activeStart + TL_LIGHT_1.activeEnd) * 0.5, rotDeg: [-58, 24, 0] },
      { t: 1.0, rotDeg: READY_ARM_L_LOWER },
    ],
    upper_leg_l: [
      { t: 0.0, rotDeg: READY_LEG_L_UPPER },
      { t: (TL_LIGHT_1.activeStart + TL_LIGHT_1.activeEnd) * 0.5, rotDeg: [-24, 0, 2] },
      { t: 1.0, rotDeg: READY_LEG_L_UPPER },
    ],
    lower_leg_l: [
      { t: 0.0, rotDeg: READY_LEG_L_LOWER },
      { t: (TL_LIGHT_1.activeStart + TL_LIGHT_1.activeEnd) * 0.5, rotDeg: [34, 0, 0] },
      { t: 1.0, rotDeg: READY_LEG_L_LOWER },
    ],
    foot_l: [
      { t: 0.0, rotDeg: READY_FOOT_L },
      { t: (TL_LIGHT_1.activeStart + TL_LIGHT_1.activeEnd) * 0.5, rotDeg: [-10, 0, -2] },
      { t: 1.0, rotDeg: READY_FOOT_L },
    ],
    upper_leg_r: [
      { t: 0.0, rotDeg: READY_LEG_R_UPPER },
      { t: (TL_LIGHT_1.activeStart + TL_LIGHT_1.activeEnd) * 0.5, rotDeg: [22, 12, -2] },
      { t: 1.0, rotDeg: READY_LEG_R_UPPER },
    ],
    lower_leg_r: [
      { t: 0.0, rotDeg: READY_LEG_R_LOWER },
      { t: (TL_LIGHT_1.activeStart + TL_LIGHT_1.activeEnd) * 0.5, rotDeg: [16, 0, 0] },
      { t: 1.0, rotDeg: READY_LEG_R_LOWER },
    ],
    foot_r: [
      { t: 0.0, rotDeg: READY_FOOT_R },
      { t: (TL_LIGHT_1.activeStart + TL_LIGHT_1.activeEnd) * 0.5, rotDeg: [-26, 0, 2] },
      { t: 1.0, rotDeg: READY_FOOT_R },
    ],
    cape_01: [
      { t: 0.0, rotDeg: READY_CAPE1 },
      { t: TL_LIGHT_1.activeStart * 0.5, rotDeg: [14, -12, 0] },
      { t: TL_LIGHT_1.activeEnd, rotDeg: [22, 18, 0] },
      { t: 1.0, rotDeg: READY_CAPE1 },
    ],
    cape_02: [
      { t: 0.0, rotDeg: READY_CAPE2 },
      { t: TL_LIGHT_1.activeEnd, rotDeg: [16, 12, 0] },
      { t: 1.0, rotDeg: READY_CAPE2 },
    ],
    cape_03: [
      { t: 0.0, rotDeg: READY_CAPE3 },
      { t: TL_LIGHT_1.activeEnd, rotDeg: [14, 14, 0] },
      { t: 1.0, rotDeg: READY_CAPE3 },
    ],
  },
  markers: buildTimedMarkers(TL_LIGHT_1),
};

// 2. Light Slash II (180/110/260ms): backhand left-to-right sweeping arc
const TL_LIGHT_2 = computeClipTimeline(getAttackTiming(ATTACKS, 'player-light-2'));
export const HERO_COMBAT_LIGHT_2_CLIP: PoseClipAuthoring = {
  id: 'hero-light-2',
  aliases: ['light_02', 'player-light-2'],
  durationSec: TL_LIGHT_2.durationSec,
  loop: false,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: [4, -18, 0], posOffset: { x: 0, y: -0.045, z: 0.02 } },
      { t: TL_LIGHT_2.activeStart, rotDeg: [6, -14, 0], posOffset: { x: 0, y: -0.055, z: 0.05 } },
      {
        t: (TL_LIGHT_2.activeStart + TL_LIGHT_2.activeEnd) * 0.5,
        rotDeg: [7, 10, 0],
        posOffset: { x: 0, y: -0.055, z: 0.08 },
      },
      { t: TL_LIGHT_2.activeEnd, rotDeg: [5, 22, 0], posOffset: { x: 0, y: -0.045, z: 0.07 } },
      { t: 1.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
    ],
    spine_01: [
      { t: 0.0, rotDeg: [6, -18, 2] },
      { t: TL_LIGHT_2.activeStart, rotDeg: [8, -16, 2] },
      { t: (TL_LIGHT_2.activeStart + TL_LIGHT_2.activeEnd) * 0.5, rotDeg: [8, 12, -3] },
      { t: TL_LIGHT_2.activeEnd, rotDeg: [6, 20, -4] },
      { t: 1.0, rotDeg: READY_SPINE1 },
    ],
    spine_02: [
      { t: 0.0, rotDeg: [6, -20, 4] },
      { t: TL_LIGHT_2.activeStart, rotDeg: [8, -18, 2] },
      { t: (TL_LIGHT_2.activeStart + TL_LIGHT_2.activeEnd) * 0.5, rotDeg: [8, 14, -4] },
      { t: TL_LIGHT_2.activeEnd, rotDeg: [6, 22, -5] },
      { t: 1.0, rotDeg: READY_SPINE2 },
    ],
    spine_03: [
      { t: 0.0, rotDeg: [4, -14, 2] },
      { t: TL_LIGHT_2.activeEnd, rotDeg: [4, 18, -2] },
      { t: 1.0, rotDeg: READY_SPINE3 },
    ],
    head: [
      { t: 0.0, rotDeg: [-4, 28, 0] },
      { t: TL_LIGHT_2.activeEnd, rotDeg: [-4, -26, 0] },
      { t: 1.0, rotDeg: READY_HEAD },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: [-38, -42, -18] },
      { t: TL_LIGHT_2.activeStart, rotDeg: [-58, -36, -12] },
      { t: (TL_LIGHT_2.activeStart + TL_LIGHT_2.activeEnd) * 0.5, rotDeg: [-68, 18, 14] },
      { t: TL_LIGHT_2.activeEnd, rotDeg: [-26, 46, 28] },
      { t: 1.0, rotDeg: READY_ARM_R_UPPER },
    ],
    lower_arm_r: [
      { t: 0.0, rotDeg: [-34, -20, 0] },
      { t: TL_LIGHT_2.activeStart, rotDeg: [-22, -14, 0] },
      { t: (TL_LIGHT_2.activeStart + TL_LIGHT_2.activeEnd) * 0.5, rotDeg: [-16, 10, 0] },
      { t: TL_LIGHT_2.activeEnd, rotDeg: [-28, 18, 0] },
      { t: 1.0, rotDeg: READY_ARM_R_LOWER },
    ],
    hand_r: [
      { t: 0.0, rotDeg: [-14, -18, -10] },
      { t: (TL_LIGHT_2.activeStart + TL_LIGHT_2.activeEnd) * 0.5, rotDeg: [-16, 16, 12] },
      { t: TL_LIGHT_2.activeEnd, rotDeg: [10, 12, 18] },
      { t: 1.0, rotDeg: READY_HAND_R },
    ],
    upper_arm_l: [
      { t: 0.0, rotDeg: [8, 8, 28] },
      { t: TL_LIGHT_2.activeStart, rotDeg: [12, 6, 30] },
      { t: TL_LIGHT_2.activeEnd, rotDeg: [-22, 20, 18] },
      { t: 1.0, rotDeg: READY_ARM_L_UPPER },
    ],
    lower_arm_l: [
      { t: 0.0, rotDeg: [-54, 20, 0] },
      { t: 1.0, rotDeg: READY_ARM_L_LOWER },
    ],
    upper_leg_l: [
      { t: 0.0, rotDeg: [-18, -4, 2] },
      { t: TL_LIGHT_2.activeEnd, rotDeg: [18, -8, 2] },
      { t: 1.0, rotDeg: READY_LEG_L_UPPER },
    ],
    lower_leg_l: [
      { t: 0.0, rotDeg: [28, 0, 0] },
      { t: TL_LIGHT_2.activeEnd, rotDeg: [18, 0, 0] },
      { t: 1.0, rotDeg: READY_LEG_L_LOWER },
    ],
    foot_l: [
      { t: 0.0, rotDeg: [-10, 0, -2] },
      { t: 1.0, rotDeg: READY_FOOT_L },
    ],
    upper_leg_r: [
      { t: 0.0, rotDeg: [16, 8, -2] },
      { t: TL_LIGHT_2.activeEnd, rotDeg: [-24, 4, -2] },
      { t: 1.0, rotDeg: READY_LEG_R_UPPER },
    ],
    lower_leg_r: [
      { t: 0.0, rotDeg: [16, 0, 0] },
      { t: TL_LIGHT_2.activeEnd, rotDeg: [34, 0, 0] },
      { t: 1.0, rotDeg: READY_LEG_R_LOWER },
    ],
    foot_r: [
      { t: 0.0, rotDeg: [-20, 0, 2] },
      { t: 1.0, rotDeg: READY_FOOT_R },
    ],
    cape_01: [
      { t: 0.0, rotDeg: [18, 12, 0] },
      { t: TL_LIGHT_2.activeEnd, rotDeg: [22, -16, 0] },
      { t: 1.0, rotDeg: READY_CAPE1 },
    ],
    cape_02: [
      { t: 0.0, rotDeg: [14, 10, 0] },
      { t: TL_LIGHT_2.activeEnd, rotDeg: [18, -14, 0] },
      { t: 1.0, rotDeg: READY_CAPE2 },
    ],
    cape_03: [
      { t: 0.0, rotDeg: [10, 8, 0] },
      { t: TL_LIGHT_2.activeEnd, rotDeg: [14, -12, 0] },
      { t: 1.0, rotDeg: READY_CAPE3 },
    ],
  },
  markers: buildTimedMarkers(TL_LIGHT_2),
};

// 3. Light Slash III (180/110/260ms): heavy diagonal finisher
const TL_LIGHT_3 = computeClipTimeline(getAttackTiming(ATTACKS, 'player-light-3'));
export const HERO_COMBAT_LIGHT_3_CLIP: PoseClipAuthoring = {
  id: 'hero-light-3',
  aliases: ['light_03', 'player-light-3'],
  durationSec: TL_LIGHT_3.durationSec,
  loop: false,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: [4, 18, 0], posOffset: { x: 0, y: -0.04, z: 0 } },
      { t: TL_LIGHT_3.activeStart, rotDeg: [2, 24, 0], posOffset: { x: 0, y: -0.045, z: 0.04 } },
      {
        t: (TL_LIGHT_3.activeStart + TL_LIGHT_3.activeEnd) * 0.5,
        rotDeg: [10, -10, 0],
        posOffset: { x: 0, y: -0.075, z: 0.1 },
      },
      { t: TL_LIGHT_3.activeEnd, rotDeg: [12, -26, 0], posOffset: { x: 0, y: -0.08, z: 0.11 } },
      { t: 1.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
    ],
    spine_01: [
      { t: 0.0, rotDeg: [2, 14, -3] },
      { t: TL_LIGHT_3.activeStart, rotDeg: [-4, 18, -4] },
      { t: TL_LIGHT_3.activeEnd, rotDeg: [14, -22, 5] },
      { t: 1.0, rotDeg: READY_SPINE1 },
    ],
    spine_02: [
      { t: 0.0, rotDeg: [2, 16, -4] },
      { t: TL_LIGHT_3.activeStart, rotDeg: [-6, 20, -4] },
      { t: TL_LIGHT_3.activeEnd, rotDeg: [14, -24, 6] },
      { t: 1.0, rotDeg: READY_SPINE2 },
    ],
    spine_03: [
      { t: 0.0, rotDeg: [2, 12, -2] },
      { t: TL_LIGHT_3.activeEnd, rotDeg: [10, -18, 3] },
      { t: 1.0, rotDeg: READY_SPINE3 },
    ],
    head: [
      { t: 0.0, rotDeg: [-4, -24, 0] },
      { t: TL_LIGHT_3.activeEnd, rotDeg: [-12, 28, 0] },
      { t: 1.0, rotDeg: READY_HEAD },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: [-32, 34, 24] },
      { t: TL_LIGHT_3.activeStart, rotDeg: [-116, 22, 22] },
      { t: (TL_LIGHT_3.activeStart + TL_LIGHT_3.activeEnd) * 0.5, rotDeg: [-66, -12, -4] },
      { t: TL_LIGHT_3.activeEnd, rotDeg: [-22, -44, -22] },
      { t: 1.0, rotDeg: READY_ARM_R_UPPER },
    ],
    lower_arm_r: [
      { t: 0.0, rotDeg: [-42, 0, 0] },
      { t: TL_LIGHT_3.activeStart, rotDeg: [-46, 0, 0] },
      { t: (TL_LIGHT_3.activeStart + TL_LIGHT_3.activeEnd) * 0.5, rotDeg: [-14, -10, 0] },
      { t: TL_LIGHT_3.activeEnd, rotDeg: [-22, -20, 0] },
      { t: 1.0, rotDeg: READY_ARM_R_LOWER },
    ],
    hand_r: [
      { t: 0.0, rotDeg: [14, 0, 12] },
      { t: TL_LIGHT_3.activeStart, rotDeg: [10, 0, 12] },
      { t: TL_LIGHT_3.activeEnd, rotDeg: [-20, -16, -12] },
      { t: 1.0, rotDeg: READY_HAND_R },
    ],
    upper_arm_l: [
      { t: 0.0, rotDeg: [-20, 20, 18] },
      { t: TL_LIGHT_3.activeEnd, rotDeg: [16, 6, 32] },
      { t: 1.0, rotDeg: READY_ARM_L_UPPER },
    ],
    lower_arm_l: [
      { t: 0.0, rotDeg: [-50, 20, 0] },
      { t: 1.0, rotDeg: READY_ARM_L_LOWER },
    ],
    upper_leg_l: [
      { t: 0.0, rotDeg: [-12, -4, 2] },
      { t: TL_LIGHT_3.activeEnd, rotDeg: [-30, 0, 2] },
      { t: 1.0, rotDeg: READY_LEG_L_UPPER },
    ],
    lower_leg_l: [
      { t: 0.0, rotDeg: [20, 0, 0] },
      { t: TL_LIGHT_3.activeEnd, rotDeg: [46, 0, 0] },
      { t: 1.0, rotDeg: READY_LEG_L_LOWER },
    ],
    foot_l: [
      { t: 0.0, rotDeg: [-8, 0, -2] },
      { t: TL_LIGHT_3.activeEnd, rotDeg: [-16, 0, -2] },
      { t: 1.0, rotDeg: READY_FOOT_L },
    ],
    upper_leg_r: [
      { t: 0.0, rotDeg: [10, 8, -2] },
      { t: TL_LIGHT_3.activeEnd, rotDeg: [26, 12, -2] },
      { t: 1.0, rotDeg: READY_LEG_R_UPPER },
    ],
    lower_leg_r: [
      { t: 0.0, rotDeg: [14, 0, 0] },
      { t: TL_LIGHT_3.activeEnd, rotDeg: [20, 0, 0] },
      { t: 1.0, rotDeg: READY_LEG_R_LOWER },
    ],
    foot_r: [
      { t: 0.0, rotDeg: [-18, 0, 2] },
      { t: 1.0, rotDeg: READY_FOOT_R },
    ],
    cape_01: [
      { t: 0.0, rotDeg: [15, -10, 0] },
      { t: TL_LIGHT_3.activeEnd, rotDeg: [24, 18, 0] },
      { t: 1.0, rotDeg: READY_CAPE1 },
    ],
    cape_02: [
      { t: 0.0, rotDeg: [12, -8, 0] },
      { t: TL_LIGHT_3.activeEnd, rotDeg: [20, 14, 0] },
      { t: 1.0, rotDeg: READY_CAPE2 },
    ],
    cape_03: [
      { t: 0.0, rotDeg: [8, 0, 0] },
      { t: TL_LIGHT_3.activeEnd, rotDeg: [16, 12, 0] },
      { t: 1.0, rotDeg: READY_CAPE3 },
    ],
  },
  markers: buildTimedMarkers(TL_LIGHT_3),
};

// 4. Heavy Cleave (420/150/520ms): high windup overhead cleave
const TL_HEAVY = computeClipTimeline(getAttackTiming(ATTACKS, 'player-heavy'));
export const HERO_COMBAT_HEAVY_CLIP: PoseClipAuthoring = {
  id: 'hero-heavy',
  aliases: ['heavy', 'player-heavy'],
  durationSec: TL_HEAVY.durationSec,
  loop: false,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
      {
        t: TL_HEAVY.activeStart * 0.65,
        rotDeg: [-4, 22, 0],
        posOffset: { x: 0, y: -0.02, z: -0.05 },
      },
      { t: TL_HEAVY.activeStart, rotDeg: [2, 18, 0], posOffset: { x: 0, y: -0.04, z: 0.02 } },
      {
        t: (TL_HEAVY.activeStart + TL_HEAVY.activeEnd) * 0.5,
        rotDeg: [10, -10, 0],
        posOffset: { x: 0, y: -0.085, z: 0.1 },
      },
      { t: TL_HEAVY.activeEnd, rotDeg: [12, -22, 0], posOffset: { x: 0, y: -0.09, z: 0.12 } },
      { t: 1.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
    ],
    spine_01: [
      { t: 0.0, rotDeg: READY_SPINE1 },
      { t: TL_HEAVY.activeStart * 0.65, rotDeg: [-6, 16, -4] },
      { t: TL_HEAVY.activeStart, rotDeg: [-2, 14, -3] },
      { t: TL_HEAVY.activeEnd, rotDeg: [16, -20, 4] },
      { t: 1.0, rotDeg: READY_SPINE1 },
    ],
    spine_02: [
      { t: 0.0, rotDeg: READY_SPINE2 },
      { t: TL_HEAVY.activeStart * 0.65, rotDeg: [-8, 22, -5] },
      { t: TL_HEAVY.activeStart, rotDeg: [-4, 18, -4] },
      { t: TL_HEAVY.activeEnd, rotDeg: [18, -22, 5] },
      { t: 1.0, rotDeg: READY_SPINE2 },
    ],
    spine_03: [
      { t: 0.0, rotDeg: READY_SPINE3 },
      { t: TL_HEAVY.activeStart * 0.65, rotDeg: [-6, 16, -2] },
      { t: TL_HEAVY.activeEnd, rotDeg: [12, -16, 2] },
      { t: 1.0, rotDeg: READY_SPINE3 },
    ],
    head: [
      { t: 0.0, rotDeg: READY_HEAD },
      { t: TL_HEAVY.activeStart * 0.65, rotDeg: [8, -32, 0] },
      { t: TL_HEAVY.activeEnd, rotDeg: [-16, 28, 0] },
      { t: 1.0, rotDeg: READY_HEAD },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_UPPER },
      { t: TL_HEAVY.activeStart * 0.65, rotDeg: [-128, 22, 24] },
      { t: TL_HEAVY.activeStart, rotDeg: [-114, 18, 20] },
      { t: (TL_HEAVY.activeStart + TL_HEAVY.activeEnd) * 0.5, rotDeg: [-68, -8, 0] },
      { t: TL_HEAVY.activeEnd, rotDeg: [-24, -38, -16] },
      { t: TL_HEAVY.activeEnd + (1 - TL_HEAVY.activeEnd) * 0.5, rotDeg: [-14, -22, 4] },
      { t: 1.0, rotDeg: READY_ARM_R_UPPER },
    ],
    lower_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_LOWER },
      { t: TL_HEAVY.activeStart * 0.65, rotDeg: [-46, 0, 0] },
      { t: (TL_HEAVY.activeStart + TL_HEAVY.activeEnd) * 0.5, rotDeg: [-12, -8, 0] },
      { t: TL_HEAVY.activeEnd, rotDeg: [-22, -18, 0] },
      { t: 1.0, rotDeg: READY_ARM_R_LOWER },
    ],
    hand_r: [
      { t: 0.0, rotDeg: READY_HAND_R },
      { t: TL_HEAVY.activeStart * 0.65, rotDeg: [10, 0, 12] },
      { t: TL_HEAVY.activeEnd, rotDeg: [-18, -14, -10] },
      { t: 1.0, rotDeg: READY_HAND_R },
    ],
    upper_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_UPPER },
      { t: TL_HEAVY.activeStart * 0.65, rotDeg: [-32, 24, 20] },
      { t: TL_HEAVY.activeEnd, rotDeg: [18, 8, 32] },
      { t: 1.0, rotDeg: READY_ARM_L_UPPER },
    ],
    lower_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_LOWER },
      { t: 1.0, rotDeg: READY_ARM_L_LOWER },
    ],
    upper_leg_l: [
      { t: 0.0, rotDeg: READY_LEG_L_UPPER },
      { t: TL_HEAVY.activeStart * 0.65, rotDeg: [-10, -4, 2] },
      { t: TL_HEAVY.activeEnd, rotDeg: [-32, 0, 2] },
      { t: 1.0, rotDeg: READY_LEG_L_UPPER },
    ],
    lower_leg_l: [
      { t: 0.0, rotDeg: READY_LEG_L_LOWER },
      { t: TL_HEAVY.activeEnd, rotDeg: [48, 0, 0] },
      { t: 1.0, rotDeg: READY_LEG_L_LOWER },
    ],
    foot_l: [
      { t: 0.0, rotDeg: READY_FOOT_L },
      { t: TL_HEAVY.activeEnd, rotDeg: [-16, 0, -2] },
      { t: 1.0, rotDeg: READY_FOOT_L },
    ],
    upper_leg_r: [
      { t: 0.0, rotDeg: READY_LEG_R_UPPER },
      { t: TL_HEAVY.activeEnd, rotDeg: [28, 12, -2] },
      { t: 1.0, rotDeg: READY_LEG_R_UPPER },
    ],
    lower_leg_r: [
      { t: 0.0, rotDeg: READY_LEG_R_LOWER },
      { t: TL_HEAVY.activeEnd, rotDeg: [22, 0, 0] },
      { t: 1.0, rotDeg: READY_LEG_R_LOWER },
    ],
    foot_r: [
      { t: 0.0, rotDeg: READY_FOOT_R },
      { t: 1.0, rotDeg: READY_FOOT_R },
    ],
    cape_01: [
      { t: 0.0, rotDeg: READY_CAPE1 },
      { t: TL_HEAVY.activeStart * 0.65, rotDeg: [16, -14, 0] },
      { t: TL_HEAVY.activeEnd, rotDeg: [24, 16, 0] },
      { t: 1.0, rotDeg: READY_CAPE1 },
    ],
    cape_02: [
      { t: 0.0, rotDeg: READY_CAPE2 },
      { t: TL_HEAVY.activeEnd, rotDeg: [20, 12, 0] },
      { t: 1.0, rotDeg: READY_CAPE2 },
    ],
    cape_03: [
      { t: 0.0, rotDeg: READY_CAPE3 },
      { t: TL_HEAVY.activeEnd, rotDeg: [18, 10, 0] },
      { t: 1.0, rotDeg: READY_CAPE3 },
    ],
  },
  markers: buildTimedMarkers(TL_HEAVY),
};

// 5. Counter Riposte (200/120/400ms): coiled hip -> piercing forward thrust lunge
const TL_RIPOSTE = computeClipTimeline(getAttackTiming(ATTACKS, 'player-riposte'));
export const HERO_COMBAT_RIPOSTE_CLIP: PoseClipAuthoring = {
  id: 'hero-riposte',
  aliases: ['riposte', 'player-riposte'],
  durationSec: TL_RIPOSTE.durationSec,
  loop: false,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
      {
        t: TL_RIPOSTE.activeStart * 0.7,
        rotDeg: [4, 24, 0],
        posOffset: { x: 0, y: -0.055, z: -0.04 },
      },
      { t: TL_RIPOSTE.activeStart, rotDeg: [8, 14, 0], posOffset: { x: 0, y: -0.065, z: 0.04 } },
      {
        t: (TL_RIPOSTE.activeStart + TL_RIPOSTE.activeEnd) * 0.5,
        rotDeg: [10, -8, 0],
        posOffset: { x: 0, y: -0.085, z: 0.16 },
      },
      { t: TL_RIPOSTE.activeEnd, rotDeg: [10, -14, 0], posOffset: { x: 0, y: -0.085, z: 0.18 } },
      { t: 1.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
    ],
    spine_01: [
      { t: 0.0, rotDeg: READY_SPINE1 },
      { t: TL_RIPOSTE.activeStart * 0.7, rotDeg: [6, 18, 0] },
      { t: TL_RIPOSTE.activeEnd, rotDeg: [12, -10, 0] },
      { t: 1.0, rotDeg: READY_SPINE1 },
    ],
    spine_02: [
      { t: 0.0, rotDeg: READY_SPINE2 },
      { t: TL_RIPOSTE.activeStart * 0.7, rotDeg: [8, 22, 0] },
      { t: TL_RIPOSTE.activeEnd, rotDeg: [12, -12, 0] },
      { t: 1.0, rotDeg: READY_SPINE2 },
    ],
    spine_03: [
      { t: 0.0, rotDeg: READY_SPINE3 },
      { t: TL_RIPOSTE.activeEnd, rotDeg: [8, -8, 0] },
      { t: 1.0, rotDeg: READY_SPINE3 },
    ],
    head: [
      { t: 0.0, rotDeg: READY_HEAD },
      { t: TL_RIPOSTE.activeStart * 0.7, rotDeg: [-6, -28, 0] },
      { t: TL_RIPOSTE.activeEnd, rotDeg: [-14, 16, 0] },
      { t: 1.0, rotDeg: READY_HEAD },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_UPPER },
      { t: TL_RIPOSTE.activeStart * 0.7, rotDeg: [14, 12, 16] },
      { t: TL_RIPOSTE.activeStart, rotDeg: [-18, 6, 10] },
      { t: (TL_RIPOSTE.activeStart + TL_RIPOSTE.activeEnd) * 0.5, rotDeg: [-74, -4, 6] },
      { t: TL_RIPOSTE.activeEnd, rotDeg: [-80, -8, 6] },
      { t: 1.0, rotDeg: READY_ARM_R_UPPER },
    ],
    lower_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_LOWER },
      { t: TL_RIPOSTE.activeStart * 0.7, rotDeg: [-74, 0, 0] },
      { t: (TL_RIPOSTE.activeStart + TL_RIPOSTE.activeEnd) * 0.5, rotDeg: [-12, 0, 0] },
      { t: TL_RIPOSTE.activeEnd, rotDeg: [-8, 0, 0] },
      { t: 1.0, rotDeg: READY_ARM_R_LOWER },
    ],
    hand_r: [
      { t: 0.0, rotDeg: READY_HAND_R },
      { t: TL_RIPOSTE.activeStart * 0.7, rotDeg: [62, 0, 8] },
      { t: (TL_RIPOSTE.activeStart + TL_RIPOSTE.activeEnd) * 0.5, rotDeg: [22, 0, 4] },
      { t: TL_RIPOSTE.activeEnd, rotDeg: [18, 0, 4] },
      { t: 1.0, rotDeg: READY_HAND_R },
    ],
    upper_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_UPPER },
      { t: TL_RIPOSTE.activeEnd, rotDeg: [16, 10, 28] },
      { t: 1.0, rotDeg: READY_ARM_L_UPPER },
    ],
    lower_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_LOWER },
      { t: 1.0, rotDeg: READY_ARM_L_LOWER },
    ],
    upper_leg_l: [
      { t: 0.0, rotDeg: READY_LEG_L_UPPER },
      { t: TL_RIPOSTE.activeEnd, rotDeg: [-32, 0, 2] },
      { t: 1.0, rotDeg: READY_LEG_L_UPPER },
    ],
    lower_leg_l: [
      { t: 0.0, rotDeg: READY_LEG_L_LOWER },
      { t: TL_RIPOSTE.activeEnd, rotDeg: [48, 0, 0] },
      { t: 1.0, rotDeg: READY_LEG_L_LOWER },
    ],
    foot_l: [
      { t: 0.0, rotDeg: READY_FOOT_L },
      { t: TL_RIPOSTE.activeEnd, rotDeg: [-16, 0, -2] },
      { t: 1.0, rotDeg: READY_FOOT_L },
    ],
    upper_leg_r: [
      { t: 0.0, rotDeg: READY_LEG_R_UPPER },
      { t: TL_RIPOSTE.activeEnd, rotDeg: [28, 12, -2] },
      { t: 1.0, rotDeg: READY_LEG_R_UPPER },
    ],
    lower_leg_r: [
      { t: 0.0, rotDeg: READY_LEG_R_LOWER },
      { t: TL_RIPOSTE.activeEnd, rotDeg: [18, 0, 0] },
      { t: 1.0, rotDeg: READY_LEG_R_LOWER },
    ],
    foot_r: [
      { t: 0.0, rotDeg: READY_FOOT_R },
      { t: 1.0, rotDeg: READY_FOOT_R },
    ],
    cape_01: [
      { t: 0.0, rotDeg: READY_CAPE1 },
      { t: TL_RIPOSTE.activeEnd, rotDeg: [24, 8, 0] },
      { t: 1.0, rotDeg: READY_CAPE1 },
    ],
    cape_02: [
      { t: 0.0, rotDeg: READY_CAPE2 },
      { t: TL_RIPOSTE.activeEnd, rotDeg: [20, 6, 0] },
      { t: 1.0, rotDeg: READY_CAPE2 },
    ],
    cape_03: [
      { t: 0.0, rotDeg: READY_CAPE3 },
      { t: TL_RIPOSTE.activeEnd, rotDeg: [16, 4, 0] },
      { t: 1.0, rotDeg: READY_CAPE3 },
    ],
  },
  markers: buildTimedMarkers(TL_RIPOSTE),
};

// 6. Ashen Strike (250/140/450ms): wide sweeping ember cleave
const TL_ASHEN_STRIKE = computeClipTimeline(getAttackTiming(ATTACKS, 'player-ashen-strike'));
export const HERO_COMBAT_ASHEN_STRIKE_CLIP: PoseClipAuthoring = {
  id: 'hero-ashen-strike',
  aliases: ['ashen_strike', 'player-ashen-strike'],
  durationSec: TL_ASHEN_STRIKE.durationSec,
  loop: false,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
      {
        t: TL_ASHEN_STRIKE.activeStart * 0.7,
        rotDeg: [6, 28, 0],
        posOffset: { x: 0, y: -0.06, z: -0.04 },
      },
      {
        t: TL_ASHEN_STRIKE.activeStart,
        rotDeg: [8, 20, 0],
        posOffset: { x: 0, y: -0.07, z: 0.05 },
      },
      {
        t: (TL_ASHEN_STRIKE.activeStart + TL_ASHEN_STRIKE.activeEnd) * 0.5,
        rotDeg: [10, -14, 0],
        posOffset: { x: 0, y: -0.085, z: 0.14 },
      },
      {
        t: TL_ASHEN_STRIKE.activeEnd,
        rotDeg: [8, -32, 0],
        posOffset: { x: 0, y: -0.075, z: 0.14 },
      },
      { t: 1.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
    ],
    spine_01: [
      { t: 0.0, rotDeg: READY_SPINE1 },
      { t: TL_ASHEN_STRIKE.activeStart * 0.7, rotDeg: [8, 22, -4] },
      { t: TL_ASHEN_STRIKE.activeEnd, rotDeg: [10, -24, 5] },
      { t: 1.0, rotDeg: READY_SPINE1 },
    ],
    spine_02: [
      { t: 0.0, rotDeg: READY_SPINE2 },
      { t: TL_ASHEN_STRIKE.activeStart * 0.7, rotDeg: [8, 28, -5] },
      { t: TL_ASHEN_STRIKE.activeEnd, rotDeg: [10, -28, 6] },
      { t: 1.0, rotDeg: READY_SPINE2 },
    ],
    spine_03: [
      { t: 0.0, rotDeg: READY_SPINE3 },
      { t: TL_ASHEN_STRIKE.activeStart * 0.7, rotDeg: [6, 18, -2] },
      { t: TL_ASHEN_STRIKE.activeEnd, rotDeg: [6, -20, 3] },
      { t: 1.0, rotDeg: READY_SPINE3 },
    ],
    head: [
      { t: 0.0, rotDeg: READY_HEAD },
      { t: TL_ASHEN_STRIKE.activeStart * 0.7, rotDeg: [-6, -34, 0] },
      { t: TL_ASHEN_STRIKE.activeEnd, rotDeg: [-8, 36, 0] },
      { t: 1.0, rotDeg: READY_HEAD },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_UPPER },
      { t: TL_ASHEN_STRIKE.activeStart * 0.7, rotDeg: [-22, 48, 34] },
      { t: TL_ASHEN_STRIKE.activeStart, rotDeg: [-72, 34, 24] },
      {
        t: (TL_ASHEN_STRIKE.activeStart + TL_ASHEN_STRIKE.activeEnd) * 0.5,
        rotDeg: [-82, -12, 4],
      },
      { t: TL_ASHEN_STRIKE.activeEnd, rotDeg: [-62, -52, -22] },
      { t: 1.0, rotDeg: READY_ARM_R_UPPER },
    ],
    lower_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_LOWER },
      { t: TL_ASHEN_STRIKE.activeStart * 0.7, rotDeg: [-32, 0, 0] },
      { t: (TL_ASHEN_STRIKE.activeStart + TL_ASHEN_STRIKE.activeEnd) * 0.5, rotDeg: [-10, -14, 0] },
      { t: TL_ASHEN_STRIKE.activeEnd, rotDeg: [-22, -24, 0] },
      { t: 1.0, rotDeg: READY_ARM_R_LOWER },
    ],
    hand_r: [
      { t: 0.0, rotDeg: READY_HAND_R },
      {
        t: (TL_ASHEN_STRIKE.activeStart + TL_ASHEN_STRIKE.activeEnd) * 0.5,
        rotDeg: [-16, -16, -8],
      },
      { t: TL_ASHEN_STRIKE.activeEnd, rotDeg: [-22, -22, -12] },
      { t: 1.0, rotDeg: READY_HAND_R },
    ],
    upper_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_UPPER },
      { t: TL_ASHEN_STRIKE.activeStart * 0.7, rotDeg: [-28, 22, 18] },
      { t: TL_ASHEN_STRIKE.activeEnd, rotDeg: [16, 4, 34] },
      { t: 1.0, rotDeg: READY_ARM_L_UPPER },
    ],
    lower_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_LOWER },
      { t: 1.0, rotDeg: READY_ARM_L_LOWER },
    ],
    upper_leg_l: [
      { t: 0.0, rotDeg: READY_LEG_L_UPPER },
      { t: TL_ASHEN_STRIKE.activeEnd, rotDeg: [-30, 0, 2] },
      { t: 1.0, rotDeg: READY_LEG_L_UPPER },
    ],
    lower_leg_l: [
      { t: 0.0, rotDeg: READY_LEG_L_LOWER },
      { t: TL_ASHEN_STRIKE.activeEnd, rotDeg: [46, 0, 0] },
      { t: 1.0, rotDeg: READY_LEG_L_LOWER },
    ],
    foot_l: [
      { t: 0.0, rotDeg: READY_FOOT_L },
      { t: TL_ASHEN_STRIKE.activeEnd, rotDeg: [-16, 0, -2] },
      { t: 1.0, rotDeg: READY_FOOT_L },
    ],
    upper_leg_r: [
      { t: 0.0, rotDeg: READY_LEG_R_UPPER },
      { t: TL_ASHEN_STRIKE.activeEnd, rotDeg: [26, 14, -2] },
      { t: 1.0, rotDeg: READY_LEG_R_UPPER },
    ],
    lower_leg_r: [
      { t: 0.0, rotDeg: READY_LEG_R_LOWER },
      { t: TL_ASHEN_STRIKE.activeEnd, rotDeg: [20, 0, 0] },
      { t: 1.0, rotDeg: READY_LEG_R_LOWER },
    ],
    foot_r: [
      { t: 0.0, rotDeg: READY_FOOT_R },
      { t: 1.0, rotDeg: READY_FOOT_R },
    ],
    cape_01: [
      { t: 0.0, rotDeg: READY_CAPE1 },
      { t: TL_ASHEN_STRIKE.activeStart * 0.7, rotDeg: [16, -16, 0] },
      { t: TL_ASHEN_STRIKE.activeEnd, rotDeg: [24, 22, 0] },
      { t: 1.0, rotDeg: READY_CAPE1 },
    ],
    cape_02: [
      { t: 0.0, rotDeg: READY_CAPE2 },
      { t: TL_ASHEN_STRIKE.activeEnd, rotDeg: [20, 18, 0] },
      { t: 1.0, rotDeg: READY_CAPE2 },
    ],
    cape_03: [
      { t: 0.0, rotDeg: READY_CAPE3 },
      { t: TL_ASHEN_STRIKE.activeEnd, rotDeg: [16, 14, 0] },
      { t: 1.0, rotDeg: READY_CAPE3 },
    ],
  },
  markers: buildTimedMarkers(TL_ASHEN_STRIKE),
};

// 7. Ember Shield (150/100/300ms): raised shield ward surge
const TL_EMBER_SHIELD = computeClipTimeline(getAttackTiming(ATTACKS, 'player-ember-shield'));
export const HERO_COMBAT_EMBER_SHIELD_CLIP: PoseClipAuthoring = {
  id: 'hero-ember-shield',
  aliases: ['ember_shield', 'player-ember-shield'],
  durationSec: TL_EMBER_SHIELD.durationSec,
  loop: false,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
      {
        t: (TL_EMBER_SHIELD.activeStart + TL_EMBER_SHIELD.activeEnd) * 0.5,
        rotDeg: [6, 12, 0],
        posOffset: { x: 0, y: -0.07, z: 0.02 },
      },
      { t: 1.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
    ],
    spine_01: [
      { t: 0.0, rotDeg: READY_SPINE1 },
      { t: TL_EMBER_SHIELD.activeStart, rotDeg: [8, 10, 0] },
      { t: 1.0, rotDeg: READY_SPINE1 },
    ],
    spine_02: [
      { t: 0.0, rotDeg: READY_SPINE2 },
      { t: TL_EMBER_SHIELD.activeStart, rotDeg: [8, 12, 0] },
      { t: 1.0, rotDeg: READY_SPINE2 },
    ],
    upper_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_UPPER },
      { t: TL_EMBER_SHIELD.activeStart, rotDeg: [-48, 38, 12] },
      { t: TL_EMBER_SHIELD.activeEnd, rotDeg: [-52, 42, 10] },
      { t: 1.0, rotDeg: READY_ARM_L_UPPER },
    ],
    lower_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_LOWER },
      { t: TL_EMBER_SHIELD.activeStart, rotDeg: [-66, 26, 0] },
      { t: TL_EMBER_SHIELD.activeEnd, rotDeg: [-68, 28, 0] },
      { t: 1.0, rotDeg: READY_ARM_L_LOWER },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_UPPER },
      { t: TL_EMBER_SHIELD.activeStart, rotDeg: [12, -16, 18] },
      { t: 1.0, rotDeg: READY_ARM_R_UPPER },
    ],
    lower_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_LOWER },
      { t: 1.0, rotDeg: READY_ARM_R_LOWER },
    ],
    hand_r: [
      { t: 0.0, rotDeg: READY_HAND_R },
      { t: 1.0, rotDeg: READY_HAND_R },
    ],
    upper_leg_l: [
      { t: 0.0, rotDeg: READY_LEG_L_UPPER },
      { t: TL_EMBER_SHIELD.activeStart, rotDeg: [-18, -6, 4] },
      { t: 1.0, rotDeg: READY_LEG_L_UPPER },
    ],
    lower_leg_l: [
      { t: 0.0, rotDeg: READY_LEG_L_LOWER },
      { t: TL_EMBER_SHIELD.activeStart, rotDeg: [30, 0, 0] },
      { t: 1.0, rotDeg: READY_LEG_L_LOWER },
    ],
    foot_l: [
      { t: 0.0, rotDeg: READY_FOOT_L },
      { t: TL_EMBER_SHIELD.activeStart, rotDeg: [-12, 0, -4] },
      { t: 1.0, rotDeg: READY_FOOT_L },
    ],
    cape_01: [
      { t: 0.0, rotDeg: READY_CAPE1 },
      { t: TL_EMBER_SHIELD.activeEnd, rotDeg: [20, 0, 0] },
      { t: 1.0, rotDeg: READY_CAPE1 },
    ],
    cape_02: [
      { t: 0.0, rotDeg: READY_CAPE2 },
      { t: TL_EMBER_SHIELD.activeEnd, rotDeg: [16, 0, 0] },
      { t: 1.0, rotDeg: READY_CAPE2 },
    ],
  },
  markers: buildTimedMarkers(TL_EMBER_SHIELD),
};

// 8. Dodge (70/110/350ms): low forward dash/evade stance
const TL_DODGE = computeClipTimeline({
  startupMs: COMBAT_TUNING.dodge.startupMs,
  activeMs: COMBAT_TUNING.dodge.activeIframeMs,
  recoveryMs: COMBAT_TUNING.dodge.recoveryMs,
});
export const HERO_COMBAT_DODGE_CLIP: PoseClipAuthoring = {
  id: 'hero-dodge',
  aliases: ['dodge'],
  durationSec: TL_DODGE.durationSec,
  loop: false,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
      { t: TL_DODGE.activeStart, rotDeg: [16, 8, 0], posOffset: { x: 0, y: -0.19, z: 0.06 } },
      {
        t: (TL_DODGE.activeStart + TL_DODGE.activeEnd) * 0.5,
        rotDeg: [22, 10, 0],
        posOffset: { x: 0, y: -0.23, z: 0.1 },
      },
      { t: TL_DODGE.activeEnd, rotDeg: [18, 6, 0], posOffset: { x: 0, y: -0.18, z: 0.08 } },
      { t: 1.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
    ],
    spine_01: [
      { t: 0.0, rotDeg: READY_SPINE1 },
      { t: (TL_DODGE.activeStart + TL_DODGE.activeEnd) * 0.5, rotDeg: [14, -6, 0] },
      { t: 1.0, rotDeg: READY_SPINE1 },
    ],
    spine_02: [
      { t: 0.0, rotDeg: READY_SPINE2 },
      { t: (TL_DODGE.activeStart + TL_DODGE.activeEnd) * 0.5, rotDeg: [16, -6, 0] },
      { t: 1.0, rotDeg: READY_SPINE2 },
    ],
    spine_03: [
      { t: 0.0, rotDeg: READY_SPINE3 },
      { t: (TL_DODGE.activeStart + TL_DODGE.activeEnd) * 0.5, rotDeg: [12, 0, 0] },
      { t: 1.0, rotDeg: READY_SPINE3 },
    ],
    head: [
      { t: 0.0, rotDeg: READY_HEAD },
      { t: (TL_DODGE.activeStart + TL_DODGE.activeEnd) * 0.5, rotDeg: [-32, 0, 0] },
      { t: 1.0, rotDeg: READY_HEAD },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_UPPER },
      { t: (TL_DODGE.activeStart + TL_DODGE.activeEnd) * 0.5, rotDeg: [24, -18, 20] },
      { t: 1.0, rotDeg: READY_ARM_R_UPPER },
    ],
    lower_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_LOWER },
      { t: (TL_DODGE.activeStart + TL_DODGE.activeEnd) * 0.5, rotDeg: [-24, 0, 0] },
      { t: 1.0, rotDeg: READY_ARM_R_LOWER },
    ],
    hand_r: [
      { t: 0.0, rotDeg: READY_HAND_R },
      { t: (TL_DODGE.activeStart + TL_DODGE.activeEnd) * 0.5, rotDeg: [12, -10, 16] },
      { t: 1.0, rotDeg: READY_HAND_R },
    ],
    upper_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_UPPER },
      { t: (TL_DODGE.activeStart + TL_DODGE.activeEnd) * 0.5, rotDeg: [-36, 30, 14] },
      { t: 1.0, rotDeg: READY_ARM_L_UPPER },
    ],
    lower_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_LOWER },
      { t: (TL_DODGE.activeStart + TL_DODGE.activeEnd) * 0.5, rotDeg: [-66, 20, 0] },
      { t: 1.0, rotDeg: READY_ARM_L_LOWER },
    ],
    upper_leg_l: [
      { t: 0.0, rotDeg: READY_LEG_L_UPPER },
      { t: (TL_DODGE.activeStart + TL_DODGE.activeEnd) * 0.5, rotDeg: [-58, -6, 2] },
      { t: 1.0, rotDeg: READY_LEG_L_UPPER },
    ],
    lower_leg_l: [
      { t: 0.0, rotDeg: READY_LEG_L_LOWER },
      { t: (TL_DODGE.activeStart + TL_DODGE.activeEnd) * 0.5, rotDeg: [76, 0, 0] },
      { t: 1.0, rotDeg: READY_LEG_L_LOWER },
    ],
    foot_l: [
      { t: 0.0, rotDeg: READY_FOOT_L },
      { t: (TL_DODGE.activeStart + TL_DODGE.activeEnd) * 0.5, rotDeg: [-18, 0, -2] },
      { t: 1.0, rotDeg: READY_FOOT_L },
    ],
    upper_leg_r: [
      { t: 0.0, rotDeg: READY_LEG_R_UPPER },
      { t: (TL_DODGE.activeStart + TL_DODGE.activeEnd) * 0.5, rotDeg: [18, 8, -2] },
      { t: 1.0, rotDeg: READY_LEG_R_UPPER },
    ],
    lower_leg_r: [
      { t: 0.0, rotDeg: READY_LEG_R_LOWER },
      { t: (TL_DODGE.activeStart + TL_DODGE.activeEnd) * 0.5, rotDeg: [46, 0, 0] },
      { t: 1.0, rotDeg: READY_LEG_R_LOWER },
    ],
    foot_r: [
      { t: 0.0, rotDeg: READY_FOOT_R },
      { t: (TL_DODGE.activeStart + TL_DODGE.activeEnd) * 0.5, rotDeg: [-24, 0, 2] },
      { t: 1.0, rotDeg: READY_FOOT_R },
    ],
    cape_01: [
      { t: 0.0, rotDeg: READY_CAPE1 },
      { t: (TL_DODGE.activeStart + TL_DODGE.activeEnd) * 0.5, rotDeg: [24, 0, 0] },
      { t: 1.0, rotDeg: READY_CAPE1 },
    ],
    cape_02: [
      { t: 0.0, rotDeg: READY_CAPE2 },
      { t: (TL_DODGE.activeStart + TL_DODGE.activeEnd) * 0.5, rotDeg: [22, 0, 0] },
      { t: 1.0, rotDeg: READY_CAPE2 },
    ],
    cape_03: [
      { t: 0.0, rotDeg: READY_CAPE3 },
      { t: (TL_DODGE.activeStart + TL_DODGE.activeEnd) * 0.5, rotDeg: [20, 0, 0] },
      { t: 1.0, rotDeg: READY_CAPE3 },
    ],
  },
  markers: buildTimedMarkers(TL_DODGE),
};

// 9. Parry (90/180/360ms): crisp shield sweep deflection
const TL_PARRY = computeClipTimeline({
  startupMs: COMBAT_TUNING.parry.startupMs,
  activeMs: COMBAT_TUNING.parry.activeMs,
  recoveryMs: COMBAT_TUNING.parry.recoveryMs,
});
export const HERO_COMBAT_PARRY_CLIP: PoseClipAuthoring = {
  id: 'hero-parry',
  aliases: ['parry'],
  durationSec: TL_PARRY.durationSec,
  loop: false,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
      { t: TL_PARRY.activeStart, rotDeg: [4, -12, 0], posOffset: { x: 0, y: -0.045, z: 0 } },
      { t: TL_PARRY.activeEnd, rotDeg: [6, 16, 0], posOffset: { x: 0, y: -0.05, z: 0.04 } },
      { t: 1.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
    ],
    spine_01: [
      { t: 0.0, rotDeg: READY_SPINE1 },
      { t: TL_PARRY.activeStart, rotDeg: [4, -10, 2] },
      { t: TL_PARRY.activeEnd, rotDeg: [6, 14, -3] },
      { t: 1.0, rotDeg: READY_SPINE1 },
    ],
    spine_02: [
      { t: 0.0, rotDeg: READY_SPINE2 },
      { t: TL_PARRY.activeStart, rotDeg: [4, -14, 3] },
      { t: TL_PARRY.activeEnd, rotDeg: [6, 18, -4] },
      { t: 1.0, rotDeg: READY_SPINE2 },
    ],
    upper_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_UPPER },
      { t: TL_PARRY.activeStart, rotDeg: [-42, 46, 6] },
      { t: (TL_PARRY.activeStart + TL_PARRY.activeEnd) * 0.5, rotDeg: [-52, 8, 22] },
      { t: TL_PARRY.activeEnd, rotDeg: [-44, -26, 36] },
      { t: 1.0, rotDeg: READY_ARM_L_UPPER },
    ],
    lower_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_LOWER },
      { t: TL_PARRY.activeStart, rotDeg: [-68, 26, 0] },
      { t: TL_PARRY.activeEnd, rotDeg: [-38, 12, 0] },
      { t: 1.0, rotDeg: READY_ARM_L_LOWER },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_UPPER },
      { t: TL_PARRY.activeEnd, rotDeg: [10, -18, 16] },
      { t: 1.0, rotDeg: READY_ARM_R_UPPER },
    ],
    lower_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_LOWER },
      { t: 1.0, rotDeg: READY_ARM_R_LOWER },
    ],
    hand_r: [
      { t: 0.0, rotDeg: READY_HAND_R },
      { t: 1.0, rotDeg: READY_HAND_R },
    ],
    cape_01: [
      { t: 0.0, rotDeg: READY_CAPE1 },
      { t: TL_PARRY.activeEnd, rotDeg: [18, -12, 0] },
      { t: 1.0, rotDeg: READY_CAPE1 },
    ],
  },
  markers: buildTimedMarkers(TL_PARRY),
};

// 10. Guard (looping shield brace)
export const HERO_COMBAT_GUARD_CLIP: PoseClipAuthoring = {
  id: 'hero-guard',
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
    spine_03: [{ t: 0.0, rotDeg: [4, 6, 0] }],
    head: [{ t: 0.0, rotDeg: [-12, -22, 0] }],
    upper_arm_l: [
      { t: 0.0, rotDeg: [-44, 34, 10] },
      { t: 0.5, rotDeg: [-46, 34, 12] },
      { t: 1.0, rotDeg: [-44, 34, 10] },
    ],
    lower_arm_l: [
      { t: 0.0, rotDeg: [-66, 22, 0] },
      { t: 0.5, rotDeg: [-68, 22, 0] },
      { t: 1.0, rotDeg: [-66, 22, 0] },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: [6, -14, 14] },
      { t: 0.5, rotDeg: [4, -14, 16] },
      { t: 1.0, rotDeg: [6, -14, 14] },
    ],
    lower_arm_r: [{ t: 0.0, rotDeg: [-36, 0, 0] }],
    hand_r: [{ t: 0.0, rotDeg: [16, -10, 14] }],
    upper_leg_l: [{ t: 0.0, rotDeg: [-18, -6, 2] }],
    lower_leg_l: [{ t: 0.0, rotDeg: [30, 0, 0] }],
    foot_l: [{ t: 0.0, rotDeg: [-12, 0, -2] }],
    upper_leg_r: [{ t: 0.0, rotDeg: [12, 8, -2] }],
    lower_leg_r: [{ t: 0.0, rotDeg: [16, 0, 0] }],
    foot_r: [{ t: 0.0, rotDeg: [-22, 0, 2] }],
    cape_01: [{ t: 0.0, rotDeg: [14, 0, 0] }],
    cape_02: [{ t: 0.0, rotDeg: [10, 0, 0] }],
    cape_03: [{ t: 0.0, rotDeg: [6, 0, 0] }],
  },
};

// 11. Heal (250/100/450ms): raise flask hand toward visor while keeping blade clear
const TL_HEAL = computeClipTimeline({
  startupMs: COMBAT_TUNING.heal.startupMs,
  activeMs: COMBAT_TUNING.heal.activeMs,
  recoveryMs: COMBAT_TUNING.heal.recoveryMs,
});
export const HERO_COMBAT_HEAL_CLIP: PoseClipAuthoring = {
  id: 'hero-heal',
  aliases: ['heal'],
  durationSec: TL_HEAL.durationSec,
  loop: false,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
      { t: TL_HEAL.activeStart, rotDeg: [-2, 4, 0], posOffset: { x: 0, y: -0.03, z: 0 } },
      { t: 1.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
    ],
    head: [
      { t: 0.0, rotDeg: READY_HEAD },
      { t: TL_HEAL.activeStart, rotDeg: [-14, -4, 0] },
      { t: TL_HEAL.activeEnd, rotDeg: [-14, -4, 0] },
      { t: 1.0, rotDeg: READY_HEAD },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_UPPER },
      { t: TL_HEAL.activeStart, rotDeg: [-58, -18, 18] },
      { t: TL_HEAL.activeEnd, rotDeg: [-60, -18, 18] },
      { t: 1.0, rotDeg: READY_ARM_R_UPPER },
    ],
    lower_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_LOWER },
      { t: TL_HEAL.activeStart, rotDeg: [-78, 12, 0] },
      { t: TL_HEAL.activeEnd, rotDeg: [-78, 12, 0] },
      { t: 1.0, rotDeg: READY_ARM_R_LOWER },
    ],
    hand_r: [
      { t: 0.0, rotDeg: READY_HAND_R },
      { t: TL_HEAL.activeStart, rotDeg: [20, -16, 16] },
      { t: TL_HEAL.activeEnd, rotDeg: [20, -16, 16] },
      { t: 1.0, rotDeg: READY_HAND_R },
    ],
    upper_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_UPPER },
      { t: TL_HEAL.activeStart, rotDeg: [-20, 22, 16] },
      { t: 1.0, rotDeg: READY_ARM_L_UPPER },
    ],
    cape_01: [{ t: 0.0, rotDeg: READY_CAPE1 }],
    cape_02: [{ t: 0.0, rotDeg: READY_CAPE2 }],
  },
  markers: buildTimedMarkers(TL_HEAL),
};

// 12. Stagger (650ms recoil)
export const HERO_COMBAT_STAGGER_CLIP: PoseClipAuthoring = {
  id: 'hero-stagger',
  aliases: ['stagger'],
  durationSec: COMBAT_TUNING.poise.basicStaggerMs / 1000,
  loop: false,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
      { t: 0.22, rotDeg: [-10, -8, 0], posOffset: { x: 0, y: -0.055, z: -0.08 } },
      { t: 0.6, rotDeg: [-4, 0, 0], posOffset: { x: 0, y: -0.04, z: -0.03 } },
      { t: 1.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
    ],
    spine_01: [
      { t: 0.0, rotDeg: READY_SPINE1 },
      { t: 0.22, rotDeg: [-10, -6, -4] },
      { t: 1.0, rotDeg: READY_SPINE1 },
    ],
    spine_02: [
      { t: 0.0, rotDeg: READY_SPINE2 },
      { t: 0.22, rotDeg: [-12, -8, -5] },
      { t: 1.0, rotDeg: READY_SPINE2 },
    ],
    spine_03: [
      { t: 0.0, rotDeg: READY_SPINE3 },
      { t: 0.22, rotDeg: [-10, -4, -3] },
      { t: 1.0, rotDeg: READY_SPINE3 },
    ],
    head: [
      { t: 0.0, rotDeg: READY_HEAD },
      { t: 0.22, rotDeg: [-24, 14, 0] },
      { t: 1.0, rotDeg: READY_HEAD },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_UPPER },
      { t: 0.22, rotDeg: [16, -24, 28] },
      { t: 1.0, rotDeg: READY_ARM_R_UPPER },
    ],
    lower_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_LOWER },
      { t: 0.22, rotDeg: [-16, 0, 0] },
      { t: 1.0, rotDeg: READY_ARM_R_LOWER },
    ],
    hand_r: [
      { t: 0.0, rotDeg: READY_HAND_R },
      { t: 1.0, rotDeg: READY_HAND_R },
    ],
    upper_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_UPPER },
      { t: 0.22, rotDeg: [12, 8, 32] },
      { t: 1.0, rotDeg: READY_ARM_L_UPPER },
    ],
    cape_01: [
      { t: 0.0, rotDeg: READY_CAPE1 },
      { t: 0.22, rotDeg: [22, 0, 0] },
      { t: 1.0, rotDeg: READY_CAPE1 },
    ],
  },
};

// 13. Death (1.4s collapse)
export const HERO_COMBAT_DEATH_CLIP: PoseClipAuthoring = {
  id: 'hero-death',
  aliases: ['death'],
  durationSec: 1.4,
  loop: false,
  tracks: {
    pelvis: [
      { t: 0.0, rotDeg: READY_PELVIS, posOffset: READY_PELVIS_POS },
      { t: 0.35, rotDeg: [18, 6, 0], posOffset: { x: 0, y: -0.26, z: 0.06 } },
      { t: 0.75, rotDeg: [58, 10, 6], posOffset: { x: 0, y: -0.62, z: 0.14 } },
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
      { t: 0.4, rotDeg: [12, 8, 0] },
      { t: 1.0, rotDeg: [18, 12, 0] },
    ],
    upper_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_UPPER },
      { t: 0.5, rotDeg: [-28, -22, 24] },
      { t: 1.0, rotDeg: [-14, -26, 28] },
    ],
    lower_arm_r: [
      { t: 0.0, rotDeg: READY_ARM_R_LOWER },
      { t: 1.0, rotDeg: [-14, 0, 0] },
    ],
    hand_r: [
      { t: 0.0, rotDeg: READY_HAND_R },
      { t: 1.0, rotDeg: [12, -10, 14] },
    ],
    upper_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_UPPER },
      { t: 0.5, rotDeg: [-32, 24, 22] },
      { t: 1.0, rotDeg: [-18, 18, 28] },
    ],
    lower_arm_l: [
      { t: 0.0, rotDeg: READY_ARM_L_LOWER },
      { t: 1.0, rotDeg: [-22, 10, 0] },
    ],
    upper_leg_l: [
      { t: 0.0, rotDeg: READY_LEG_L_UPPER },
      { t: 0.4, rotDeg: [-58, -6, 4] },
      { t: 1.0, rotDeg: [-76, -8, 6] },
    ],
    lower_leg_l: [
      { t: 0.0, rotDeg: READY_LEG_L_LOWER },
      { t: 0.4, rotDeg: [96, 0, 0] },
      { t: 1.0, rotDeg: [88, 0, 0] },
    ],
    upper_leg_r: [
      { t: 0.0, rotDeg: READY_LEG_R_UPPER },
      { t: 0.4, rotDeg: [-44, 8, -4] },
      { t: 1.0, rotDeg: [-68, 10, -6] },
    ],
    lower_leg_r: [
      { t: 0.0, rotDeg: READY_LEG_R_LOWER },
      { t: 0.4, rotDeg: [82, 0, 0] },
      { t: 1.0, rotDeg: [76, 0, 0] },
    ],
    cape_01: [
      { t: 0.0, rotDeg: READY_CAPE1 },
      { t: 1.0, rotDeg: [22, 0, 0] },
    ],
    cape_02: [
      { t: 0.0, rotDeg: READY_CAPE2 },
      { t: 1.0, rotDeg: [18, 0, 0] },
    ],
  },
};

export const HERO_COMBAT_CLIPS: readonly PoseClipAuthoring[] = [
  HERO_COMBAT_LIGHT_1_CLIP,
  HERO_COMBAT_LIGHT_2_CLIP,
  HERO_COMBAT_LIGHT_3_CLIP,
  HERO_COMBAT_HEAVY_CLIP,
  HERO_COMBAT_RIPOSTE_CLIP,
  HERO_COMBAT_ASHEN_STRIKE_CLIP,
  HERO_COMBAT_EMBER_SHIELD_CLIP,
  HERO_COMBAT_DODGE_CLIP,
  HERO_COMBAT_PARRY_CLIP,
  HERO_COMBAT_GUARD_CLIP,
  HERO_COMBAT_HEAL_CLIP,
  HERO_COMBAT_STAGGER_CLIP,
  HERO_COMBAT_DEATH_CLIP,
];

export const HERO_FULL_CLIPS: readonly PoseClipAuthoring[] = [
  ...HERO_LOCOMOTION_CLIPS.filter((c) => c.id !== 'hero-light-1'),
  ...HERO_COMBAT_CLIPS,
];

export function createHeroFullPoseEvaluator(): PoseEvaluator {
  return new PoseEvaluator(HERO_FULL_CLIPS, HUMANOID_RIG_DEF);
}
