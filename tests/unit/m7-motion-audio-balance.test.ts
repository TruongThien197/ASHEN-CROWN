import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import {
  BOSS_CLIPS,
  createBossPoseEvaluator,
} from '../../src/assets/generators/animations/boss-clips';
import {
  ENEMY_HUMANOID_CLIPS,
  createEnemyHumanoidPoseEvaluator,
} from '../../src/assets/generators/animations/enemy-humanoid-clips';
import {
  HERO_FULL_CLIPS,
  createHeroFullPoseEvaluator,
} from '../../src/assets/generators/animations/hero-combat-clips';
import {
  HOUND_CLIPS,
  createHoundPoseEvaluator,
} from '../../src/assets/generators/animations/hound-clips';
import { BOSS_RIG_DEF, BOSS_SCALE } from '../../src/assets/generators/boss/hollow-guard-mesh';
import {
  ELITE_RIG_DEF,
  SOLDIER_RIG_DEF,
} from '../../src/assets/generators/enemies/soldier-elite-mesh';
import {
  HOUND_BONE_INDEX,
  type HoundPoseEvaluator,
} from '../../src/assets/generators/rigs/hound-rig';
import {
  HUMANOID_BONE_INDEX,
  MAX_CAPE_ANGLE_RAD,
  type PoseClipAuthoring,
  type PoseEvaluator,
} from '../../src/assets/generators/rigs/humanoid-rig';
import { MAX_CONCURRENT_SFX } from '../../src/core/audio/audio-port';
import {
  createWebAudioEngine,
  getSfxPriority,
  getZoneAmbienceProfile,
} from '../../src/core/audio/web-audio-engine';
import { FIXED_DT_MS, msToTicks } from '../../src/core/clock/simulation-clock';
import type { Vec3 } from '../../src/core/physics/physics-port';
import { createIndexedDbSaveRepository } from '../../src/core/save/indexeddb-save-repository';
import { loadValidatedData, type AttackDefinition } from '../../src/data';
import { createBossStateMachine } from '../../src/game/ai/boss-state-machine';
import { createEnemyStateMachine } from '../../src/game/ai/enemy-state-machine';
import type { CombatActorStepInput, CombatStatsProfile } from '../../src/game/combat/combat-port';
import { createCombatStateMachine } from '../../src/game/combat/combat-state-machine';
import {
  getDodgeWindowTicks,
  getParryWindowTicks,
  resolveIncomingHit,
} from '../../src/game/combat/defense-system';
import { createEmberShieldTracker } from '../../src/game/combat/skills-and-heal';
import { createGameSession } from '../../src/game/rpg/game-session';

const bundle = loadValidatedData().bundle;

const TEN_STEPS = [0.05, 0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.95] as const;

function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function assertFiniteVec3(v: Vec3, label: string): void {
  expect(Number.isFinite(v.x), `${label}.x finite`).toBe(true);
  expect(Number.isFinite(v.y), `${label}.y finite`).toBe(true);
  expect(Number.isFinite(v.z), `${label}.z finite`).toBe(true);
}

function auditHumanoidClipsTenStep(
  label: string,
  clips: readonly { readonly id: string; readonly loop: boolean; readonly durationSec: number }[],
  evaluator: PoseEvaluator,
  scale: number,
): void {
  expect(clips.length).toBeGreaterThan(0);

  for (const clip of clips) {
    let maxFootCrossConsecutive = 0;
    let curFootCrossConsecutive = 0;
    let maxHandCrossConsecutive = 0;
    let curHandCrossConsecutive = 0;
    let maxWeaponTorsoConsecutive = 0;
    let curWeaponTorsoConsecutive = 0;

    const footLYs: number[] = [];
    const footRYs: number[] = [];
    const footLZs: number[] = [];
    const footRZs: number[] = [];

    const isDeathClip = clip.id.includes('death');
    const isCollapseClip = isDeathClip || clip.id.includes('stagger');
    const isMobilityOrAttackClip =
      clip.id.includes('dodge') ||
      clip.id.includes('pounce') ||
      clip.id.includes('lunge') ||
      clip.id.includes('phase');
    const minFootY = isDeathClip
      ? -0.35 * scale
      : isCollapseClip || isMobilityOrAttackClip
        ? -0.15 * scale
        : -0.1 * scale;

    for (const t of TEN_STEPS) {
      const pose = evaluator.evaluateClipPose(clip.id, t);
      expect(pose.characterBonePositions.length, `${label}:${clip.id} bones`).toBe(24);
      for (let j = 0; j < pose.characterBonePositions.length; j += 1) {
        assertFiniteVec3(pose.characterBonePositions[j]!, `${label}:${clip.id}:joint[${j}]`);
        const q = pose.localRotations[j]!;
        const qLen = Math.hypot(q.x, q.y, q.z, q.w);
        expect(Math.abs(qLen - 1), `${label}:${clip.id}:quat[${j}]`).toBeLessThan(1e-3);
      }

      for (const capeBone of ['cape_01', 'cape_02', 'cape_03'] as const) {
        const rot = pose.localRotations[HUMANOID_BONE_INDEX[capeBone]]!;
        const angle = 2 * Math.acos(Math.min(1, Math.abs(rot.w)));
        expect(angle, `${label}:${clip.id}:${capeBone}`).toBeLessThanOrEqual(
          MAX_CAPE_ANGLE_RAD + 1e-4,
        );
      }

      const footL = pose.characterBonePositions[HUMANOID_BONE_INDEX.foot_l]!;
      const footR = pose.characterBonePositions[HUMANOID_BONE_INDEX.foot_r]!;
      const handL = pose.characterBonePositions[HUMANOID_BONE_INDEX.hand_l]!;
      const handR = pose.characterBonePositions[HUMANOID_BONE_INDEX.hand_r]!;
      const spine2 = pose.characterBonePositions[HUMANOID_BONE_INDEX.spine_02]!;
      const spine3 = pose.characterBonePositions[HUMANOID_BONE_INDEX.spine_03]!;
      const pelvis = pose.characterBonePositions[HUMANOID_BONE_INDEX.pelvis]!;

      footLYs.push(footL.y);
      footRYs.push(footR.y);
      footLZs.push(footL.z);
      footRZs.push(footR.z);

      expect(footL.y, `${label}:${clip.id} foot_l.y @t=${t}`).toBeGreaterThanOrEqual(minFootY);
      expect(footR.y, `${label}:${clip.id} foot_r.y @t=${t}`).toBeGreaterThanOrEqual(minFootY);
      if (!isCollapseClip && !isMobilityOrAttackClip) {
        expect(pelvis.y, `${label}:${clip.id} pelvis.y @t=${t}`).toBeGreaterThanOrEqual(
          0.45 * scale,
        );
      }

      evaluator.setEntityWorldTransform('audit-actor', { x: 0, y: 0, z: 0 }, 0);
      evaluator.stepEntityPose({
        entityId: 'audit-actor',
        clipId: clip.id,
        normalizedTime: t,
        blendWeight: 1,
        frozenByHitStop: false,
      });
      const wpnSample = evaluator.sampleWeaponSocket('audit-actor', 'sword-ashen');
      assertFiniteVec3(wpnSample.base, `${label}:${clip.id} weapon.base`);
      assertFiniteVec3(wpnSample.tip, `${label}:${clip.id} weapon.tip`);
      const wpnMid: Vec3 = {
        x: (wpnSample.base.x + wpnSample.tip.x) * 0.5,
        y: (wpnSample.base.y + wpnSample.tip.y) * 0.5,
        z: (wpnSample.base.z + wpnSample.tip.z) * 0.5,
      };

      if (dist3(footL, footR) < 0.06 * scale) {
        curFootCrossConsecutive += 1;
        maxFootCrossConsecutive = Math.max(maxFootCrossConsecutive, curFootCrossConsecutive);
      } else {
        curFootCrossConsecutive = 0;
      }

      if (dist3(handL, handR) < 0.06 * scale) {
        curHandCrossConsecutive += 1;
        maxHandCrossConsecutive = Math.max(maxHandCrossConsecutive, curHandCrossConsecutive);
      } else {
        curHandCrossConsecutive = 0;
      }

      const wpnTorsoDist = Math.min(dist3(wpnMid, spine2), dist3(wpnMid, spine3));
      if (wpnTorsoDist < 0.07 * scale) {
        curWeaponTorsoConsecutive += 1;
        maxWeaponTorsoConsecutive = Math.max(maxWeaponTorsoConsecutive, curWeaponTorsoConsecutive);
      } else {
        curWeaponTorsoConsecutive = 0;
      }
    }

    expect(maxFootCrossConsecutive, `${label}:${clip.id} foot overlap`).toBeLessThanOrEqual(2);
    expect(maxHandCrossConsecutive, `${label}:${clip.id} hand overlap`).toBeLessThanOrEqual(2);
    expect(
      maxWeaponTorsoConsecutive,
      `${label}:${clip.id} weapon-torso overlap`,
    ).toBeLessThanOrEqual(2);

    if (
      clip.id === 'walk' ||
      clip.id === 'run' ||
      clip.id === 'sprint' ||
      clip.id === 'enemy-patrol' ||
      clip.id === 'enemy-chase' ||
      clip.id === 'boss-walk'
    ) {
      // Also sample across 1 stride cycle (avoids stroboscopic aliasing on 5-cycle 10-step clips)
      const cycleWindow = clip.id === 'run' || clip.id === 'sprint' ? 0.2 : 1.0;
      const cycleYs: number[] = [];
      const cycleZs: number[] = [];
      for (const step of TEN_STEPS) {
        const pose = evaluator.evaluateClipPose(clip.id, step * cycleWindow);
        cycleYs.push(pose.characterBonePositions[HUMANOID_BONE_INDEX.foot_l]!.y);
        cycleZs.push(pose.characterBonePositions[HUMANOID_BONE_INDEX.foot_l]!.z);
      }
      const spanL = Math.max(...cycleZs) - Math.min(...cycleZs);
      const liftL = Math.max(...cycleYs) - Math.min(...cycleYs);
      expect(spanL, `${label}:${clip.id} foot stride Z`).toBeGreaterThan(0.05 * scale);
      expect(liftL, `${label}:${clip.id} foot lift Y`).toBeGreaterThan(0.02 * scale);
    }
  }
}

function auditHoundClipsTenStep(evaluator: HoundPoseEvaluator): void {
  expect(HOUND_CLIPS).toHaveLength(7);
  for (const clip of HOUND_CLIPS) {
    let maxPawPairOverlap = 0;
    let curPawPairOverlap = 0;
    const flYs: number[] = [];
    const flZs: number[] = [];

    const isDeath = clip.id === 'hound-death';
    const isPounce = clip.id === 'hound-pounce';
    const minPawY = isDeath ? -0.45 : isPounce ? -0.25 : -0.09;

    for (const t of TEN_STEPS) {
      const pose = evaluator.evaluateClipPose(clip.id, t);
      expect(pose.characterBonePositions).toHaveLength(22);
      for (let j = 0; j < pose.characterBonePositions.length; j += 1) {
        assertFiniteVec3(pose.characterBonePositions[j]!, `hound:${clip.id}:joint[${j}]`);
      }

      const fl = pose.characterBonePositions[HOUND_BONE_INDEX.leg_fl_3]!;
      const fr = pose.characterBonePositions[HOUND_BONE_INDEX.leg_fr_3]!;
      const bl = pose.characterBonePositions[HOUND_BONE_INDEX.leg_bl_3]!;
      const br = pose.characterBonePositions[HOUND_BONE_INDEX.leg_br_3]!;
      flYs.push(fl.y);
      flZs.push(fl.z);

      expect(fl.y, `hound:${clip.id} fl.y`).toBeGreaterThanOrEqual(minPawY);
      expect(fr.y, `hound:${clip.id} fr.y`).toBeGreaterThanOrEqual(minPawY);
      expect(bl.y, `hound:${clip.id} bl.y`).toBeGreaterThanOrEqual(minPawY);
      expect(br.y, `hound:${clip.id} br.y`).toBeGreaterThanOrEqual(minPawY);

      const minPawDist = Math.min(dist3(fl, fr), dist3(bl, br), dist3(fl, bl), dist3(fr, br));
      if (minPawDist < 0.06) {
        curPawPairOverlap += 1;
        maxPawPairOverlap = Math.max(maxPawPairOverlap, curPawPairOverlap);
      } else {
        curPawPairOverlap = 0;
      }
    }

    expect(maxPawPairOverlap, `hound:${clip.id} paw overlap`).toBeLessThanOrEqual(2);
    if (clip.id === 'hound-patrol' || clip.id === 'hound-chase' || clip.id === 'hound-flank') {
      expect(Math.max(...flZs) - Math.min(...flZs)).toBeGreaterThan(0.12);
      expect(Math.max(...flYs) - Math.min(...flYs)).toBeGreaterThan(0.04);
    }
  }
}

interface MockAudioTrace {
  readonly oscCount: number;
  readonly noiseCount: number;
  readonly pannerCount: number;
  readonly masterGains: number[];
  readonly sfxGains: number[];
  readonly ambienceGains: number[];
  readonly resumeCalls: number;
  readonly suspendCalls: number;
  readonly closeCalls: number;
}

function createMockAudioContext(): {
  readonly ctx: AudioContext;
  readonly trace: MockAudioTrace;
  setNow(sec: number): void;
} {
  let nowSec = 0;
  let oscCount = 0;
  let noiseCount = 0;
  let pannerCount = 0;
  let resumeCalls = 0;
  let suspendCalls = 0;
  let closeCalls = 0;
  const masterGains: number[] = [];
  const sfxGains: number[] = [];
  const ambienceGains: number[] = [];
  let gainIndex = 0;

  const makeParam = (onSet?: (val: number) => void) => ({
    value: 0,
    setValueAtTime: (val: number) => {
      onSet?.(val);
    },
    linearRampToValueAtTime: () => undefined,
    exponentialRampToValueAtTime: () => undefined,
  });

  const ctx = {
    state: 'suspended',
    sampleRate: 44100,
    get currentTime() {
      return nowSec;
    },
    destination: {},
    createGain: () => {
      const idx = gainIndex++;
      const sink =
        idx === 0 ? masterGains : idx === 1 ? sfxGains : idx === 2 ? ambienceGains : null;
      return {
        gain: makeParam((val) => {
          sink?.push(val);
        }),
        connect: () => undefined,
        disconnect: () => undefined,
      };
    },
    createOscillator: () => {
      oscCount += 1;
      return {
        type: 'sine',
        frequency: makeParam(),
        connect: () => undefined,
        disconnect: () => undefined,
        start: () => undefined,
        stop: () => undefined,
      };
    },
    createBuffer: (_channels: number, length: number) => ({
      getChannelData: () => new Float32Array(length),
    }),
    createBufferSource: () => {
      noiseCount += 1;
      return {
        buffer: null,
        loop: false,
        connect: () => undefined,
        disconnect: () => undefined,
        start: () => undefined,
        stop: () => undefined,
      };
    },
    createBiquadFilter: () => ({
      type: 'lowpass',
      frequency: makeParam(),
      Q: makeParam(),
      connect: () => undefined,
      disconnect: () => undefined,
    }),
    createStereoPanner: () => {
      pannerCount += 1;
      return {
        pan: makeParam(),
        connect: () => undefined,
        disconnect: () => undefined,
      };
    },
    resume: () => {
      resumeCalls += 1;
      (ctx as { state: string }).state = 'running';
      return Promise.resolve();
    },
    suspend: () => {
      suspendCalls += 1;
      (ctx as { state: string }).state = 'suspended';
      return Promise.resolve();
    },
    close: () => {
      closeCalls += 1;
      (ctx as { state: string }).state = 'closed';
      return Promise.resolve();
    },
  } as unknown as AudioContext;

  return {
    ctx,
    setNow: (sec: number) => {
      nowSec = sec;
    },
    trace: {
      get oscCount() {
        return oscCount;
      },
      get noiseCount() {
        return noiseCount;
      },
      get pannerCount() {
        return pannerCount;
      },
      masterGains,
      sfxGains,
      ambienceGains,
      get resumeCalls() {
        return resumeCalls;
      },
      get suspendCalls() {
        return suspendCalls;
      },
      get closeCalls() {
        return closeCalls;
      },
    },
  };
}

function makeStepInput(
  tick: number,
  overrides: Partial<CombatActorStepInput> = {},
): CombatActorStepInput {
  return {
    tick,
    monotonicMs: tick * FIXED_DT_MS,
    moveMagnitude: 0,
    desiredMoveYawRad: null,
    sprintHeld: false,
    guardHeld: false,
    pressedActions: {},
    actorPosition: { x: 0, y: 0, z: 0 },
    lockOnTargetPosition: { x: 0, y: 0, z: 1.6 },
    ...overrides,
  };
}

interface BossRouteResult {
  readonly ticksToDefeat: number;
  readonly playerHpRemaining: number;
  readonly flasksUsed: number;
  readonly parriesLanded: number;
  readonly ripostesLanded: number;
  readonly skillsUsed: number;
}

function simulateRegularEnemyDuel(
  enemyId: 'hollow-soldier' | 'ash-hound' | 'fallen-knight',
  stats: CombatStatsProfile,
): { readonly defeated: boolean; readonly ticks: number; readonly hpRemaining: number } {
  const playerPos: Vec3 = { x: 0, y: 0, z: 0 };
  const enemyPos: Vec3 = { x: 0, y: 0, z: 1.7 };
  const sm = createCombatStateMachine({ initialStats: stats });
  const enemy = createEnemyStateMachine({
    config: {
      instanceId: `duel-${enemyId}`,
      enemyId,
      homePosition: enemyPos,
      patrolRadiusM: 4,
      patrolWaypoints: [enemyPos],
      seed: 703,
    },
  });

  const enemyDef = bundle.enemies.enemies.find((e) => e.id === enemyId)!;
  const dodgeWin = getDodgeWindowTicks(bundle.combatTuning);
  const maxHp = bundle.combatTuning.hero.baseHp + stats.vit * bundle.combatTuning.hero.hpPerVit;
  let playerHp = maxHp;
  let flasksLeft = bundle.combatTuning.combat.heal.flaskMaxCharges;
  let ticks = 0;
  let dodgeCooldownTick = 0;
  let lastAttackHitId: string | null = null;
  let punishedCurrentRecover = false;

  for (let tick = 1; tick <= 6000; tick += 1) {
    ticks = tick;
    const eSnap = enemy.step({
      tick,
      playerPosition: playerPos,
      playerAlive: true,
      playerSprinting: false,
      hasAttackToken: true,
      currentPosition: enemyPos,
    });
    if (eSnap.state === 'dead') {
      return { defeated: true, ticks, hpRemaining: playerHp };
    }
    if (eSnap.state !== 'recover') {
      punishedCurrentRecover = false;
    }

    const pCur = sm.getSnapshot();
    const shouldDodge =
      eSnap.attackIntent.attacking &&
      eSnap.attackIntent.phase === 'telegraph' &&
      eSnap.stateTotalTicks - eSnap.stateTick <= dodgeWin.startupTicks + 2 &&
      tick >= dodgeCooldownTick &&
      pCur.state !== 'dodge';

    const wantHeal =
      !shouldDodge &&
      playerHp <= maxHp * 0.45 &&
      flasksLeft > 0 &&
      !eSnap.attackIntent.attacking &&
      (pCur.state === 'idle' || pCur.state === 'move');

    const safePunishWindow =
      (eSnap.state === 'recover' && !punishedCurrentRecover) || eSnap.state === 'stagger';

    const canSwing =
      !shouldDodge &&
      !wantHeal &&
      (pCur.state === 'idle' || pCur.state === 'move' || pCur.state === 'guard') &&
      safePunishWindow;

    const wantLight = canSwing && pCur.stamina >= 42;
    if (wantLight) {
      punishedCurrentRecover = true;
    }
    // Only guard as fallback if stamina is too low for a dodge and enemy is about to strike
    const guardHeld =
      !shouldDodge &&
      !wantHeal &&
      !wantLight &&
      eSnap.attackIntent.attacking &&
      eSnap.attackIntent.phase === 'active' &&
      !eSnap.attackIntent.unblockable &&
      pCur.state !== 'dodge';

    const pSnap = sm.step(
      makeStepInput(tick, {
        actorPosition: playerPos,
        lockOnTargetPosition: eSnap.position,
        guardHeld,
        pressedActions: {
          dodge: shouldDodge,
          lightAttack: wantLight,
          heal: wantHeal,
        },
      }),
    );
    if (pSnap.state === 'dodge' && pSnap.stateTick === 1) {
      dodgeCooldownTick = tick + 12;
    }
    if (wantHeal && pSnap.state === 'interact') {
      flasksLeft -= 1;
      playerHp = Math.min(maxHp, playerHp + bundle.combatTuning.combat.heal.flaskHealAmount);
    }

    if (
      eSnap.attackIntent.phase === 'active' &&
      eSnap.attackIntent.attackInstanceId !== lastAttackHitId
    ) {
      lastAttackHitId = eSnap.attackIntent.attackInstanceId;
      const atkDef: AttackDefinition = bundle.attacks.attacks.find(
        (a) => a.id === eSnap.attackIntent.attackId,
      )!;
      const outcome = resolveIncomingHit({
        attack: atkDef,
        incomingDamage: eSnap.attackIntent.damage,
        incomingPoiseDamage: eSnap.attackIntent.poiseDamage,
        defenderState: pSnap.state,
        defenderStateTick: pSnap.stateTick,
        defenderGuarding: pSnap.guarding,
        defenderStamina: pSnap.stamina,
        defenderPosition: playerPos,
        defenderFacingYawRad: pSnap.facingYawRad,
        attackerPosition: eSnap.position,
        tuning: bundle.combatTuning,
      });
      playerHp = Math.max(0, playerHp - outcome.damageApplied);
      if (outcome.staminaDrained > 0) {
        sm.spendStamina(outcome.staminaDrained);
      }
      if (outcome.resonanceGained > 0) {
        sm.grantResonance(outcome.resonanceGained);
      }
      expect(playerHp, `player survived ${enemyId} duel`).toBeGreaterThan(0);
    }

    if (pSnap.state === 'attack_active') {
      const hitRes = sm.recordHitLanded(enemy.instanceId, enemyDef.defense, false);
      if (hitRes.accepted) {
        const report = enemy.applyIncomingDamage(hitRes.damage, hitRes.poiseDamage, tick);
        if (report.killed) {
          return { defeated: true, ticks, hpRemaining: playerHp };
        }
      }
    }
  }

  return { defeated: false, ticks, hpRemaining: playerHp };
}

function simulateBossRoute(
  mode: 'dodge-block' | 'parry-riposte' | 'low-gear',
  stats: CombatStatsProfile,
): BossRouteResult {
  const arenaCenter: Vec3 = { x: 16, y: -6, z: 58 };
  const boss = createBossStateMachine({
    arenaCenter,
    seed: 602,
    dormantUntilArenaEntry: false,
  });
  const sm = createCombatStateMachine({ initialStats: stats });
  const shield = createEmberShieldTracker(bundle.combatTuning, bundle.skills);
  const dodgeWin = getDodgeWindowTicks(bundle.combatTuning);
  const parryWin = getParryWindowTicks(bundle.combatTuning);
  const bossDef = bundle.enemies.enemies.find((e) => e.id === 'hollow-guard')!;

  const maxHp = bundle.combatTuning.hero.baseHp + stats.vit * bundle.combatTuning.hero.hpPerVit;
  let playerHp = maxHp;
  let flasksLeft = bundle.combatTuning.combat.heal.flaskMaxCharges;
  let flasksUsed = 0;
  let parriesLanded = 0;
  let ripostesLanded = 0;
  let skillsUsed = 0;

  let playerPos: Vec3 = { x: 16, y: -6, z: 55.6 };
  let bossCurrentPos: Vec3 = { ...arenaCenter };
  let actionCooldownTick = 0;
  let swingsThisRecover = 0;
  let ripostedThisStagger = false;
  let lastHitDebug = '';

  for (let tick = 1; tick <= 18000; tick += 1) {
    shield.stepTick();
    const bPre = boss.getSnapshot();
    const pPre = sm.getSnapshot();

    // Maintain tactical distance: curse ring safe radius >4m, stay clear after dodging until recover
    const targetDist =
      bPre.attackIntent.attackId === 'boss-curse-ring' &&
      (bPre.attackIntent.phase === 'telegraph' || bPre.attackIntent.phase === 'active')
        ? 4.6
        : pPre.state === 'dodge' ||
            (mode !== 'parry-riposte' &&
              (bPre.attackIntent.phase === 'active' || bPre.attackIntent.phase === 'combo-gap') &&
              Math.hypot(playerPos.x - bPre.position.x, playerPos.z - bPre.position.z) > 3.2)
          ? 4.3
          : 2.2;
    const dx = playerPos.x - bPre.position.x;
    const dz = playerPos.z - bPre.position.z;
    const d = Math.max(0.01, Math.hypot(dx, dz));
    const nx = dx / d;
    const nz = dz / d;
    playerPos = {
      x: bPre.position.x + nx * targetDist,
      y: arenaCenter.y,
      z: bPre.position.z + nz * targetDist,
    };

    const bSnap = boss.step({
      tick,
      playerPosition: playerPos,
      playerAlive: playerHp > 0,
      currentPosition: bossCurrentPos,
    });
    bossCurrentPos = {
      x: Math.max(
        arenaCenter.x - 10,
        Math.min(
          arenaCenter.x + 10,
          bSnap.position.x + bSnap.desiredVelocity.x * (FIXED_DT_MS / 1000),
        ),
      ),
      y: arenaCenter.y,
      z: Math.max(
        arenaCenter.z - 10,
        Math.min(
          arenaCenter.z + 10,
          bSnap.position.z + bSnap.desiredVelocity.z * (FIXED_DT_MS / 1000),
        ),
      ),
    };

    if (bSnap.defeated || bSnap.state === 'dead') {
      return {
        ticksToDefeat: tick,
        playerHpRemaining: playerHp,
        flasksUsed,
        parriesLanded,
        ripostesLanded,
        skillsUsed,
      };
    }

    if (bSnap.state !== 'recover') {
      swingsThisRecover = 0;
    }
    if (bSnap.state !== 'stagger') {
      ripostedThisStagger = false;
    }

    const pCur = sm.getSnapshot();
    let pressDodge = false;
    let pressParry = false;
    let pressLight = false;
    let pressHeavy = false;
    let pressSkill1 = false;
    let pressSkill2 = false;
    let pressHeal = false;
    let guardHeld = false;

    const ticksUntilActive = Math.max(0, bSnap.stateTotalTicks - bSnap.stateTick);
    const bossThreatening =
      bSnap.attackIntent.attacking &&
      (bSnap.attackIntent.phase === 'telegraph' || bSnap.attackIntent.phase === 'combo-gap') &&
      bSnap.attackIntent.attackId !== 'boss-curse-ring';

    if (
      mode === 'parry-riposte' &&
      bossThreatening &&
      bSnap.attackIntent.parryable &&
      !bSnap.attackIntent.unblockable &&
      ticksUntilActive <= parryWin.perfectStartTick + 1 &&
      tick >= actionCooldownTick &&
      pCur.state !== 'parry'
    ) {
      pressParry = true;
    } else if (
      bossThreatening &&
      (bSnap.attackIntent.unblockable ||
        mode === 'dodge-block' ||
        mode === 'low-gear' ||
        bSnap.attackIntent.phase === 'combo-gap') &&
      ticksUntilActive <= dodgeWin.startupTicks + 2 &&
      tick >= actionCooldownTick &&
      pCur.state !== 'dodge'
    ) {
      pressDodge = true;
    } else if (
      mode === 'parry-riposte' &&
      bSnap.riposteEligible &&
      !ripostedThisStagger &&
      pCur.stamina >= 30 &&
      (pCur.state === 'idle' || pCur.state === 'move')
    ) {
      if (sm.startRiposte(tick * FIXED_DT_MS, tick, playerPos, bSnap.position)) {
        ripostesLanded += 1;
        ripostedThisStagger = true;
      }
    } else if (
      playerHp <= maxHp * 0.6 &&
      flasksLeft > 0 &&
      (bSnap.state === 'recover' || bSnap.state === 'stagger') &&
      bSnap.stateTick <= 20 &&
      (pCur.state === 'idle' || pCur.state === 'move')
    ) {
      pressHeal = true;
    } else if (
      mode === 'parry-riposte' &&
      stats.unlockedSkills?.includes('ember-shield') &&
      !shield.getState().active &&
      pCur.resonance >= 50 &&
      pCur.stamina >= 38 &&
      bSnap.state === 'recover' &&
      bSnap.stateTotalTicks - bSnap.stateTick >= 15 &&
      swingsThisRecover === 0 &&
      (pCur.state === 'idle' || pCur.state === 'move')
    ) {
      pressSkill2 = true;
      swingsThisRecover = 2;
    } else if (
      mode === 'parry-riposte' &&
      stats.unlockedSkills?.includes('ashen-strike') &&
      pCur.resonance >= 40 &&
      pCur.stamina >= 48 &&
      !bSnap.invulnerable &&
      bSnap.state === 'recover' &&
      bSnap.stateTotalTicks - bSnap.stateTick >= 15 &&
      swingsThisRecover === 0 &&
      (pCur.state === 'idle' || pCur.state === 'move')
    ) {
      pressSkill1 = true;
      swingsThisRecover = 2;
    } else if (
      !bSnap.invulnerable &&
      pCur.stamina >= 44 &&
      ((bSnap.state === 'recover' &&
        bSnap.stateTotalTicks - bSnap.stateTick >= 15 &&
        swingsThisRecover < (mode === 'parry-riposte' ? 1 : 2)) ||
        (bSnap.state === 'stagger' &&
          !ripostedThisStagger &&
          bSnap.stateTotalTicks - bSnap.stateTick >= 15) ||
        (bSnap.attackIntent.attackId === 'boss-curse-ring' &&
          bSnap.attackIntent.phase === 'active')) &&
      (pCur.state === 'idle' || pCur.state === 'move' || pCur.state === 'guard')
    ) {
      if (bSnap.state === 'stagger') {
        pressHeavy = true;
      } else {
        pressLight = true;
        swingsThisRecover += 1;
      }
    } else if (
      (mode === 'dodge-block' || mode === 'parry-riposte') &&
      bSnap.attackIntent.attacking &&
      (bSnap.attackIntent.phase === 'active' ||
        (bSnap.attackIntent.phase === 'telegraph' && ticksUntilActive <= 2)) &&
      !bSnap.attackIntent.unblockable &&
      pCur.state !== 'dodge' &&
      pCur.state !== 'parry' &&
      pCur.stamina >= 25
    ) {
      guardHeld = true;
    }

    const pSnap = sm.step(
      makeStepInput(tick, {
        actorPosition: playerPos,
        lockOnTargetPosition: bSnap.position,
        guardHeld,
        pressedActions: {
          dodge: pressDodge,
          parry: pressParry,
          lightAttack: pressLight,
          heavyAttack: pressHeavy,
          skill1: pressSkill1,
          skill2: pressSkill2,
          heal: pressHeal,
        },
      }),
    );
    if ((pSnap.state === 'dodge' || pSnap.state === 'parry') && pSnap.stateTick === 1) {
      actionCooldownTick = tick + 10;
    }

    if (pressHeal && pSnap.state === 'interact') {
      flasksLeft -= 1;
      flasksUsed += 1;
      playerHp = Math.min(maxHp, playerHp + bundle.combatTuning.combat.heal.flaskHealAmount);
    }
    if (pressSkill1 && pSnap.activeAttackId === 'player-ashen-strike') {
      skillsUsed += 1;
    }
    if (pressSkill2 && pSnap.activeAttackId === 'player-ember-shield') {
      skillsUsed += 1;
      shield.activate();
    }

    const evalHit = boss.evaluateAttackHit({
      tick,
      playerPosition: playerPos,
      playerFacingYawRad: pSnap.facingYawRad,
      playerState: pSnap.state,
      playerStateTick: pSnap.stateTick,
      playerGuarding: pSnap.guarding,
      playerStamina: pSnap.stamina,
      emberShieldAbsorbRemaining: shield.getState().absorbRemaining,
    });
    if (evalHit.reason === 'resolved' && evalHit.outcome) {
      if (evalHit.outcome === 'perfect-parry' || evalHit.outcome === 'normal-parry') {
        parriesLanded += 1;
      }
      if (evalHit.staminaDrained > 0) {
        sm.spendStamina(evalHit.staminaDrained);
      }
      if (evalHit.resonanceGained > 0) {
        sm.grantResonance(evalHit.resonanceGained);
      }
      if (evalHit.damageApplied > 0) {
        lastHitDebug += `[t=${tick} atk=${evalHit.attackId} out=${evalHit.outcome} dmg=${evalHit.damageApplied} p=${pSnap.state}:${pSnap.stateTick} pre=${pCur.state}:${pCur.stateTick} stam=${Math.round(pCur.stamina)}] `;
        const absorbed = shield.absorbDamage(evalHit.damageApplied);
        playerHp = Math.max(0, playerHp - absorbed.damageAfterShield);
      }
      expect(
        playerHp,
        `player survived ${mode} boss route at tick ${tick} (${lastHitDebug})`,
      ).toBeGreaterThan(0);
    }

    if (pSnap.state === 'attack_active' && !bSnap.invulnerable) {
      const hitRes = sm.recordHitLanded(boss.bossId, bossDef.defense, false);
      if (hitRes.accepted) {
        const dmgReport = boss.applyIncomingDamage(hitRes.damage, hitRes.poiseDamage, tick);
        if (dmgReport.killed) {
          return {
            ticksToDefeat: tick,
            playerHpRemaining: playerHp,
            flasksUsed,
            parriesLanded,
            ripostesLanded,
            skillsUsed,
          };
        }
      }
    }
  }

  throw new Error(`Boss balance route "${mode}" exceeded 18000 ticks without victory.`);
}

describe('M7-03 Motion 10-Step Clip Audit, Full WebAudio Mix & 3 Combat Balance Routes', () => {
  it('audits 10 normalized steps across Hero, Soldier, Elite, Boss, and Ash Hound rigs with finite transforms, foot/paw clearance & <=2 penetration frames', () => {
    const heroEval = createHeroFullPoseEvaluator();
    auditHumanoidClipsTenStep('AC-RIG-HUMAN:hero', HERO_FULL_CLIPS, heroEval, 1.0);

    const enemyClipsFiltered: readonly PoseClipAuthoring[] = ENEMY_HUMANOID_CLIPS;
    const soldierEval = createEnemyHumanoidPoseEvaluator(SOLDIER_RIG_DEF);
    auditHumanoidClipsTenStep('AC-RIG-HUMAN:soldier', enemyClipsFiltered, soldierEval, 1.0);

    const eliteEval = createEnemyHumanoidPoseEvaluator(ELITE_RIG_DEF);
    auditHumanoidClipsTenStep('AC-RIG-HUMAN:elite', enemyClipsFiltered, eliteEval, 1.0);

    const bossEval = createBossPoseEvaluator(BOSS_RIG_DEF);
    auditHumanoidClipsTenStep('AC-RIG-HUMAN:boss', BOSS_CLIPS, bossEval, BOSS_SCALE);

    const houndEval = createHoundPoseEvaluator();
    auditHoundClipsTenStep(houndEval);
  });

  it('verifies WebAudio full mix: all SFX cues, 5 zone ambience profiles, MAX_CONCURRENT_SFX eviction & settings bus gains', async () => {
    const mock = createMockAudioContext();
    let simSec = 10;
    const engine = createWebAudioEngine({
      audioContextFactory: () => mock.ctx,
      nowSec: () => simSec,
    });

    expect(engine.isSupported()).toBe(true);
    await engine.unlock();
    expect(engine.isUnlocked()).toBe(true);
    expect(mock.trace.resumeCalls).toBe(1);

    const allCues = [
      'parry-perfect',
      'boss-phase-shatter',
      'boss-curse-pulse',
      'unblockable-cue',
      'boss-victory',
      'parry-normal',
      'enemy-telegraph',
      'guard-break',
      'ashen-strike',
      'ember-shield',
      'hit-heavy',
      'hit-light',
      'shortcut-open',
      'guard-block',
      'heal-flask',
      'quest-update',
      'shrine-rest',
      'dodge-cloth',
      'sword-swing',
      'ui-click',
      'footstep-armor',
      'footstep-leather',
      'ui-hover',
    ] as const;

    for (const cue of allCues) {
      mock.setNow(simSec);
      engine.playSfx(cue, 0.85, 0.25);
      simSec += 2.0; // expire voice cleanly before next cue
    }
    expect(mock.trace.oscCount).toBeGreaterThan(25);
    expect(mock.trace.noiseCount).toBeGreaterThan(10);
    expect(mock.trace.pannerCount).toBe(allCues.length);

    expect(getSfxPriority('boss-phase-shatter')).toBe(98);
    expect(getSfxPriority('boss-curse-pulse')).toBe(96);
    expect(getSfxPriority('boss-victory')).toBe(92);
    expect(getSfxPriority('shortcut-open')).toBe(62);
    expect(getSfxPriority('quest-update')).toBe(52);
    expect(getSfxPriority('ui-hover')).toBe(15);

    // Concurrent SFX cap <= 16 + priority eviction
    for (let i = 0; i < 20; i += 1) {
      engine.playSfx('ui-hover', 0.5, 0);
    }
    expect(engine.getActiveVoiceCount()).toBeLessThanOrEqual(MAX_CONCURRENT_SFX);
    engine.playSfx('boss-phase-shatter', 1.0, 0);
    expect(engine.getActiveVoiceCount()).toBe(MAX_CONCURRENT_SFX);

    // All 5 zone ambience profiles
    const zones = [
      'hub-last-hearth',
      'subzone-village',
      'subzone-woods',
      'subzone-chapel',
      'dungeon-crypt',
    ] as const;
    const seenFreqs = new Set<number>();
    for (const z of zones) {
      const profile = getZoneAmbienceProfile(z);
      seenFreqs.add(profile.baseHz);
      engine.setAmbience(z);
      expect(engine.getCurrentAmbienceZone()).toBe(z);
    }
    expect(seenFreqs.size).toBe(5);

    // Bus gain updates & mute
    engine.applySettings({ master: 0.7, ambience: 0.4, sfx: 0.6, muted: false });
    expect(mock.trace.masterGains.at(-1)).toBeCloseTo(0.7, 4);
    expect(mock.trace.ambienceGains.at(-1)).toBeCloseTo(0.4, 4);
    expect(mock.trace.sfxGains.at(-1)).toBeCloseTo(0.6, 4);

    engine.applySettings({ master: 0.7, ambience: 0.4, sfx: 0.6, muted: true });
    expect(mock.trace.masterGains.at(-1)).toBe(0);

    await engine.suspend();
    expect(mock.trace.suspendCalls).toBe(1);
    await engine.resume();
    expect(mock.trace.resumeCalls).toBe(2);

    engine.dispose();
    expect(mock.trace.closeCalls).toBe(1);
  });

  it('proves 3 scripted 60 Hz combat balance routes (Dodge+Block, Parry+Riposte faster, and Lv.1 +0 Low-Gear) plus <=1 tick input ack and telegraph floors', () => {
    const baseZeroStats: CombatStatsProfile = {
      vit: 0,
      end: 0,
      str: 0,
      will: 0,
      weaponUpgradeLevel: 0,
      lightDamageBonusPct: 0,
      heavyDamageBonusPct: 0,
      poiseDamageBonusPct: 0,
      skillDamageBonusPct: 0,
      dodgeStaminaCostReduction: 0,
      resonanceOnHitBonus: 0,
      skillResonanceCostReduction: 0,
      relicDamageMultiplier: 1,
      unlockedSkills: [],
    };

    // Route 1: Dodge + Block starter kit across Soldier, Hound, Fallen Knight & Hollow Guard
    expect(simulateRegularEnemyDuel('hollow-soldier', baseZeroStats).defeated).toBe(true);
    expect(simulateRegularEnemyDuel('ash-hound', baseZeroStats).defeated).toBe(true);
    expect(simulateRegularEnemyDuel('fallen-knight', baseZeroStats).defeated).toBe(true);
    const dodgeBlockBoss = simulateBossRoute('dodge-block', baseZeroStats);

    // Route 2: Parry + Riposte + Resonance skills beats Hollow Guard faster than Dodge + Block
    const parryBoss = simulateBossRoute('parry-riposte', {
      ...baseZeroStats,
      unlockedSkills: ['ashen-strike', 'ember-shield'],
    });
    expect(parryBoss.parriesLanded).toBeGreaterThanOrEqual(2);
    expect(parryBoss.ripostesLanded).toBeGreaterThanOrEqual(1);
    expect(parryBoss.skillsUsed).toBeGreaterThanOrEqual(1);
    expect(parryBoss.ticksToDefeat).toBeLessThan(dodgeBlockBoss.ticksToDefeat);

    // Route 3: Lv.1 +0, 0 unlocked skills Low-Gear route beats Hollow Guard cleanly
    const lowGearBoss = simulateBossRoute('low-gear', baseZeroStats);
    expect(lowGearBoss.playerHpRemaining).toBeGreaterThan(0);

    console.info(
      `[M7-03 Balance] dodgeBlockTicks=${dodgeBlockBoss.ticksToDefeat} parryRiposteTicks=${parryBoss.ticksToDefeat} lowGearTicks=${lowGearBoss.ticksToDefeat} parries=${parryBoss.parriesLanded} ripostes=${parryBoss.ripostesLanded} skills=${parryBoss.skillsUsed}`,
    );

    // Action input acknowledgment <= 1 tick
    const smAck = createCombatStateMachine();
    const ackSnap = smAck.step(
      makeStepInput(1, {
        pressedActions: { lightAttack: true },
      }),
    );
    expect(ackSnap.state).toBe('attack_startup');

    // Enemy & Boss telegraph floors >= 350 / 450 / 500 ms
    for (const enemy of bundle.enemies.enemies) {
      const minMs = enemy.tier === 'boss' ? 500 : enemy.tier === 'elite' ? 450 : 350;
      for (const atkId of enemy.attackIds) {
        const atk = bundle.attacks.attacks.find((a) => a.id === atkId)!;
        expect(atk.startupMs, `${enemy.id}:${atkId} startupMs`).toBeGreaterThanOrEqual(minMs);
      }
    }
    expect(msToTicks(350)).toBeGreaterThanOrEqual(21);
  });

  it('refills ember flask charges and respawns regular enemies cleanly on GameSession.commands.respawnAtShrine()', async () => {
    const repo = createIndexedDbSaveRepository({
      indexedDB: new IDBFactory(),
      dbName: 'm7-respawn-test',
    });
    const session = createGameSession({ initialScreen: 'hud', saveRepo: repo });
    await session.commands.newJourney(true);

    const controllers = session.getControllers();
    controllers.encounters.markDefeated('spawn-village-soldier-1');
    expect(controllers.encounters.isDefeated('spawn-village-soldier-1')).toBe(true);

    // Drink 2 flasks
    expect(session.commands.equipOrUseItem('flask-ember')).toBe(true);
    expect(session.commands.equipOrUseItem('flask-ember')).toBe(true);
    expect(session.getSnapshot().hud.flaskCharges).toBe(1);

    const ok = await session.commands.respawnAtShrine();
    expect(ok).toBe(true);
    expect(session.getSnapshot().hud.flaskCharges).toBe(session.getSnapshot().hud.maxFlaskCharges);
    expect(controllers.encounters.isDefeated('spawn-village-soldier-1')).toBe(false);

    repo.close();
  });
});
