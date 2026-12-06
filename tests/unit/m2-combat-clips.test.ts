import { describe, expect, it } from 'vitest';
import {
  HERO_FULL_CLIPS,
  createHeroFullPoseEvaluator,
} from '../../src/assets/generators/animations/hero-combat-clips';
import {
  HUMANOID_BONE_INDEX,
  MAX_CAPE_ANGLE_RAD,
} from '../../src/assets/generators/rigs/humanoid-rig';
import { FIXED_DT_MS, msToTicks } from '../../src/core/clock/simulation-clock';
import { loadValidatedData } from '../../src/data';
import type { CombatActorStepInput, HurtboxState } from '../../src/game/combat/combat-port';
import { createCombatStateMachine } from '../../src/game/combat/combat-state-machine';
import { evaluateWeaponSweepHits } from '../../src/game/combat/damage-calculator';
import { createCombatAnimator } from '../../src/render/animation/combat-animator';

const bundle = loadValidatedData().bundle;

const EXPECTED_17_CLIP_IDS = [
  'idle',
  'walk',
  'run',
  'sprint',
  'hero-light-1',
  'hero-light-2',
  'hero-light-3',
  'hero-heavy',
  'hero-riposte',
  'hero-ashen-strike',
  'hero-ember-shield',
  'hero-dodge',
  'hero-parry',
  'hero-guard',
  'hero-heal',
  'hero-stagger',
  'hero-death',
] as const;

const ATTACK_CLIP_MAPPINGS = [
  { attackId: 'player-light-1', clipId: 'hero-light-1' },
  { attackId: 'player-light-2', clipId: 'hero-light-2' },
  { attackId: 'player-light-3', clipId: 'hero-light-3' },
  { attackId: 'player-heavy', clipId: 'hero-heavy' },
  { attackId: 'player-riposte', clipId: 'hero-riposte' },
  { attackId: 'player-ashen-strike', clipId: 'hero-ashen-strike' },
  { attackId: 'player-ember-shield', clipId: 'hero-ember-shield' },
] as const;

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
    lockOnTargetPosition: null,
    ...overrides,
  };
}

describe('M2-03 Hero Combat Clips, Marker Alignment & 20 Scripted Target Hits', () => {
  it('registers all 17 clips and aligns attack markers (startupEnd/activeStart/activeEnd/recoveryEnd) within +/-1 tick of attacks.json', () => {
    expect(HERO_FULL_CLIPS).toHaveLength(17);
    const evaluator = createHeroFullPoseEvaluator();

    for (const clipId of EXPECTED_17_CLIP_IDS) {
      const clip = evaluator.getClip(clipId);
      expect(clip).toBeDefined();
      const pose = evaluator.evaluateClipPose(clipId, 0.5);
      expect(pose.localRotations).toHaveLength(24);
      for (const capeBone of ['cape_01', 'cape_02', 'cape_03'] as const) {
        const rot = pose.localRotations[HUMANOID_BONE_INDEX[capeBone]]!;
        const angle = 2 * Math.acos(Math.min(1, Math.abs(rot.w)));
        expect(angle).toBeLessThanOrEqual(MAX_CAPE_ANGLE_RAD + 1e-5);
      }
    }

    for (const mapping of ATTACK_CLIP_MAPPINGS) {
      const atkDef = bundle.attacks.attacks.find((a) => a.id === mapping.attackId)!;
      const clip = evaluator.getClip(mapping.clipId)!;
      const startupTicks = Math.max(1, msToTicks(atkDef.startupMs));
      const activeTicks = Math.max(1, msToTicks(atkDef.activeMs));
      const recoveryTicks = Math.max(1, msToTicks(atkDef.recoveryMs));
      const totalTicks = startupTicks + activeTicks + recoveryTicks;

      expect(Math.round(clip.durationSec * 60)).toBe(totalTicks);

      const startupEnd = clip.markers?.find((m) => m.id === 'startupEnd');
      const activeStart = clip.markers?.find((m) => m.id === 'activeStart');
      const activeEnd = clip.markers?.find((m) => m.id === 'activeEnd');
      const recoveryEnd = clip.markers?.find((m) => m.id === 'recoveryEnd');

      expect(startupEnd).toBeDefined();
      expect(activeStart).toBeDefined();
      expect(activeEnd).toBeDefined();
      expect(recoveryEnd).toBeDefined();

      expect(
        Math.abs(Math.round(startupEnd!.normalizedTime * totalTicks) - startupTicks),
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(Math.round(activeStart!.normalizedTime * totalTicks) - startupTicks),
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(Math.round(activeEnd!.normalizedTime * totalTicks) - (startupTicks + activeTicks)),
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(Math.round(recoveryEnd!.normalizedTime * totalTicks) - totalTicks),
      ).toBeLessThanOrEqual(1);
    }
  });

  it('lands 20 scripted target hits across all 6 player attacks with zero startup/recovery sweeps, unique hit per swing, and hit-stop socket freeze', () => {
    const sm = createCombatStateMachine({
      initialStats: {
        vit: 0,
        end: 0,
        str: 5,
        will: 5,
        weaponUpgradeLevel: 1,
        unlockedSkills: ['ashen-strike', 'ember-shield'],
      },
    });
    const animator = createCombatAnimator({ entityId: sm.entityId });

    const targetHurtbox: HurtboxState = {
      entityId: 'dummy-sentinel',
      faction: 'enemy',
      center: { x: 0, y: 0.95, z: 1.0 },
      radiusM: 0.45,
      halfHeightM: 0.65,
      invulnerable: false,
    };

    const scriptedPlan: ReadonlyArray<
      'light1' | 'light2' | 'light3' | 'heavy' | 'riposte' | 'ashen'
    > = [
      'light1',
      'light2',
      'light3',
      'heavy',
      'riposte',
      'ashen',
      'light1',
      'light2',
      'light3',
      'heavy',
      'riposte',
      'ashen',
      'light1',
      'light2',
      'light3',
      'heavy',
      'riposte',
      'ashen',
      'light1',
      'heavy',
    ];
    expect(scriptedPlan).toHaveLength(20);

    let tick = 1;
    let totalLandedHits = 0;

    for (let runIdx = 0; runIdx < scriptedPlan.length; runIdx += 1) {
      const kind = scriptedPlan[runIdx]!;
      sm.resetOnShrineRest();
      sm.grantResonance(100);

      let prevSnap = sm.getSnapshot();
      let currSnap = prevSnap;

      if (kind === 'riposte') {
        expect(
          sm.startRiposte(tick * FIXED_DT_MS, tick, { x: 0, y: 0, z: 0 }, targetHurtbox.center),
        ).toBe(true);
        currSnap = sm.getSnapshot();
      } else {
        const triggerSteps: Array<CombatActorStepInput['pressedActions']> =
          kind === 'light1'
            ? [{ lightAttack: true }]
            : kind === 'light2'
              ? [{ lightAttack: true }, { lightAttack: true }]
              : kind === 'light3'
                ? [{ lightAttack: true }, { lightAttack: true }, { lightAttack: true }]
                : kind === 'heavy'
                  ? [{ heavyAttack: true }]
                  : [{ skill1: true }];

        for (let stepIdx = 0; stepIdx < triggerSteps.length; stepIdx += 1) {
          const isFinalInChain = stepIdx === triggerSteps.length - 1;
          tick += 1;
          prevSnap = currSnap;
          currSnap = sm.step(
            makeStepInput(tick, {
              pressedActions: triggerSteps[stepIdx]!,
              lockOnTargetPosition: targetHurtbox.center,
            }),
          );
          if (!isFinalInChain) {
            // Advance until late recovery combo window and queue next light
            for (let g = 0; g < 80 && !currSnap.canQueueCombo; g += 1) {
              tick += 1;
              prevSnap = currSnap;
              currSnap = sm.step(
                makeStepInput(tick, { lockOnTargetPosition: targetHurtbox.center }),
              );
            }
            expect(currSnap.canQueueCombo).toBe(true);
          }
        }

        // If chaining light2/light3, wait for previous recovery to transition into target startup
        if (triggerSteps.length > 1) {
          // Next queued action was buffered or needs step? Wait: we only queued on stepIdx>0 at canQueueCombo!
          // Actually at loop top stepIdx>0 pressed lightAttack when canQueueCombo was true; advance recovery end:
          for (let g = 0; g < 30 && currSnap.state === 'attack_recovery'; g += 1) {
            tick += 1;
            prevSnap = currSnap;
            currSnap = sm.step(makeStepInput(tick, { lockOnTargetPosition: targetHurtbox.center }));
          }
        }
      }

      expect(currSnap.state).toBe('attack_startup');
      const instanceId = currSnap.attackInstanceId!;
      const alreadyHit = new Set<string>();
      let hitsInThisSwing = 0;

      // Step through entire startup -> active -> recovery lifecycle of this swing
      for (let guard = 0; guard < 120; guard += 1) {
        animator.step({
          snapshot: currSnap,
          position: { x: 0, y: 0, z: 0 },
          yawRad: currSnap.facingYawRad,
        });

        if (currSnap.state === 'attack_startup' || currSnap.state === 'attack_recovery') {
          const nonActiveSweep = animator.sampleActiveWeaponSweep(
            sm.entityId,
            instanceId,
            prevSnap,
            currSnap,
            { x: 0, y: 0, z: 0 },
            currSnap.facingYawRad,
          );
          expect(nonActiveSweep).toBeNull();
        } else if (currSnap.state === 'attack_active') {
          const activeSweep = animator.sampleActiveWeaponSweep(
            sm.entityId,
            instanceId,
            prevSnap,
            currSnap,
            { x: 0, y: 0, z: 0 },
            currSnap.facingYawRad,
          );
          expect(activeSweep).not.toBeNull();

          const sweepRes = evaluateWeaponSweepHits(
            activeSweep!,
            [targetHurtbox],
            alreadyHit,
            'player',
          );
          for (const hit of sweepRes.hits) {
            alreadyHit.add(hit.targetId);
            const landed = sm.recordHitLanded(hit.targetId, 10, false);
            expect(landed.accepted).toBe(true);
            hitsInThisSwing += 1;
          }
        } else {
          break;
        }

        tick += 1;
        prevSnap = currSnap;
        currSnap = sm.step(makeStepInput(tick, { lockOnTargetPosition: targetHurtbox.center }));
      }

      expect(hitsInThisSwing).toBe(1);
      totalLandedHits += hitsInThisSwing;
    }

    expect(totalLandedHits).toBe(20);

    // Hit-stop freezes weapon socket transforms cleanly across frozen animator steps
    sm.resetOnShrineRest();
    tick += 1;
    let snap = sm.step(makeStepInput(tick, { pressedActions: { lightAttack: true } }));
    for (let g = 0; g < 30 && snap.state === 'attack_startup'; g += 1) {
      tick += 1;
      snap = sm.step(makeStepInput(tick));
    }
    expect(snap.state).toBe('attack_active');

    animator.step({ snapshot: snap, position: { x: 0, y: 0, z: 0 }, yawRad: 0 });
    const socketBeforeHitStop = animator.evaluator.sampleWeaponSocket(sm.entityId, 'sword-ashen');

    sm.applyHitStop(70); // 5 ticks
    tick += 1;
    const frozenSnap = sm.step(makeStepInput(tick));
    expect(frozenSnap.hitStopTicksRemaining).toBeGreaterThan(0);

    const animFrozenState = animator.step({
      snapshot: frozenSnap,
      position: { x: 0, y: 0, z: 0 },
      yawRad: 0,
      frozenByHitStop: true,
    });
    expect(animFrozenState.frozenByHitStop).toBe(true);
    const socketDuringHitStop = animator.evaluator.sampleWeaponSocket(sm.entityId, 'sword-ashen');
    expect(socketDuringHitStop).toEqual(socketBeforeHitStop);
  });
});
