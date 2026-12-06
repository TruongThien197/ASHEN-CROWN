import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import {
  BOSS_CLIPS,
  BOSS_PHASE_TRANSITION_CLIP,
  createBossPoseEvaluator,
} from '../../src/assets/generators/animations/boss-clips';
import {
  BOSS_HEIGHT_M,
  BOSS_LOD_TRIANGLE_BUDGETS,
  BOSS_RIG_DEF,
  createHollowGuardAsset,
  getBossBudgetStats,
} from '../../src/assets/generators/boss/hollow-guard-mesh';
import { FIXED_DT_SEC, msToTicks } from '../../src/core/clock/simulation-clock';
import { createEventQueue } from '../../src/core/events/game-events';
import { CollisionMask } from '../../src/core/physics/physics-port';
import { createSeededRng } from '../../src/core/rng/seeded-rng';
import { createIndexedDbSaveRepository } from '../../src/core/save/indexeddb-save-repository';
import { loadValidatedData } from '../../src/data';
import {
  createBossStateMachine,
  selectBossWeightedAttack,
  type BossAttackHistory,
} from '../../src/game/ai/boss-state-machine';
import { calculateDeterministicDamage } from '../../src/game/combat/damage-calculator';
import { createGameSession } from '../../src/game/rpg/game-session';
import { KEEPER_NPC_ID, MAIN_QUEST_ID } from '../../src/game/rpg/quests-and-npcs';
import { createHeadlessPhysicsRuntime } from '../../src/render/engine/babylon-engine';
import { createHavokPhysicsAdapter } from '../../src/render/physics/havok-physics-adapter';
import {
  DEFAULT_BOSS_ARENA_CENTER,
  DEFAULT_BOSS_ARENA_RADIUS_M,
  DEFAULT_CURSE_SAFE_OUTSIDE_M,
  buildBossArenaSealColliders,
  createBossVfx,
} from '../../src/render/vfx/boss-vfx';

const HAVOK_WASM_PATH = resolve(
  process.cwd(),
  'node_modules/@babylonjs/havok/lib/esm/HavokPhysics.wasm',
);
const HAVOK_WASM_BINARY = new Uint8Array(readFileSync(HAVOK_WASM_PATH));
const bundle = loadValidatedData().bundle;

describe('M6-01 & M6-02 Hollow Guard Boss Asset, Clips, Arena Containment & 3-Phase State Machine', () => {
  it('validates AC-BOSS-01 3.20m scale, 24<=32 joints, skin weights, LOD tri budgets, phase visuals, and clean dispose', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    try {
      const boss = createHollowGuardAsset(scene, { textureSize: 128 });
      const stats = getBossBudgetStats();

      expect(boss.id).toBe('AC-BOSS-01');
      expect(boss.enemyId).toBe('hollow-guard');
      expect(boss.heightM).toBe(BOSS_HEIGHT_M);
      expect(boss.heightM).toBeGreaterThanOrEqual(3.0);

      expect(boss.rigDef.joints.length).toBeGreaterThanOrEqual(24);
      expect(boss.rigDef.joints.length).toBeLessThanOrEqual(32);
      expect(BOSS_RIG_DEF.maxJoints).toBeLessThanOrEqual(32);

      // Bounding height check around 3.20m
      boss.lods[0].computeWorldMatrix(true);
      const bounds = boss.lods[0].getBoundingInfo().boundingBox;
      const measuredHeight = bounds.maximumWorld.y - bounds.minimumWorld.y;
      expect(measuredHeight).toBeGreaterThanOrEqual(3.0);
      expect(measuredHeight).toBeLessThanOrEqual(3.4);

      // Skin weight normalization across all 3 LODs
      for (const v of boss.weightValidations) {
        expect(v.valid).toBe(true);
        expect(v.maxWeightSumError).toBeLessThanOrEqual(1e-4);
        expect(v.issues).toEqual([]);
      }

      // LOD triangle budgets <= [55000, 25000, 10000]
      expect(boss.triangleCounts[0]).toBeGreaterThan(0);
      expect(boss.triangleCounts[0]).toBeLessThanOrEqual(BOSS_LOD_TRIANGLE_BUDGETS[0]);
      expect(boss.triangleCounts[1]).toBeLessThanOrEqual(BOSS_LOD_TRIANGLE_BUDGETS[1]);
      expect(boss.triangleCounts[2]).toBeLessThanOrEqual(BOSS_LOD_TRIANGLE_BUDGETS[2]);
      expect(boss.triangleCounts[0]).toBeGreaterThan(boss.triangleCounts[1]);
      expect(boss.triangleCounts[1]).toBeGreaterThan(boss.triangleCounts[2]);
      expect(stats.withinBudget).toBe(true);

      // Zero primitive capsule/sphere/placeholder silhouettes
      for (const mesh of scene.meshes) {
        const lower = mesh.name.toLowerCase();
        expect(lower).not.toContain('capsule');
        expect(lower).not.toContain('sphere');
        expect(lower).not.toContain('placeholder');
      }

      // Phase visuals: Phase 1 (plates on, fissures/aura off), Phase 2 (plates off, fissures on, aura off), Phase 3 (plates off, fissures/aura on)
      expect(boss.armorPlates.length).toBeGreaterThan(0);
      expect(boss.fissureMeshes.length).toBeGreaterThan(0);

      boss.setPhaseVisual(1);
      expect(boss.getPhaseVisual()).toBe(1);
      expect(boss.armorPlates.every((m) => m.isVisible && m.isEnabled())).toBe(true);
      expect(boss.fissureMeshes.every((m) => !m.isVisible && !m.isEnabled())).toBe(true);
      expect(boss.crownAuraMesh.isVisible).toBe(false);
      expect(boss.crownAuraMesh.isEnabled()).toBe(false);

      boss.setPhaseVisual(2);
      expect(boss.getPhaseVisual()).toBe(2);
      expect(boss.armorPlates.every((m) => !m.isVisible && !m.isEnabled())).toBe(true);
      expect(boss.fissureMeshes.every((m) => m.isVisible && m.isEnabled())).toBe(true);
      expect(boss.crownAuraMesh.isVisible).toBe(false);
      expect(boss.crownAuraMesh.isEnabled()).toBe(false);

      boss.setPhaseVisual(3);
      expect(boss.getPhaseVisual()).toBe(3);
      expect(boss.armorPlates.every((m) => !m.isVisible && !m.isEnabled())).toBe(true);
      expect(boss.fissureMeshes.every((m) => m.isVisible && m.isEnabled())).toBe(true);
      expect(boss.crownAuraMesh.isVisible).toBe(true);
      expect(boss.crownAuraMesh.isEnabled()).toBe(true);

      // Clean dispose leaves 0 meshes / materials / skeletons
      boss.dispose();
      expect(scene.meshes).toHaveLength(0);
      expect(scene.materials).toHaveLength(0);
      expect(scene.skeletons).toHaveLength(0);
    } finally {
      scene.dispose();
      engine.dispose();
    }
  });

  it('validates all 13 boss clips aligned with attacks.json (>=500ms startup, 180ms 2-hit gap, 900/160/800ms curse ring, 1000ms phase transition)', () => {
    expect(BOSS_CLIPS).toHaveLength(13);
    const evaluator = createBossPoseEvaluator();

    const singleAttackIds = [
      'boss-sweep',
      'boss-shield-bash',
      'boss-overhead',
      'boss-lunge',
      'boss-curse-ring',
    ] as const;

    for (const attackId of singleAttackIds) {
      const atk = bundle.attacks.attacks.find((a) => a.id === attackId)!;
      expect(atk).toBeDefined();
      expect(atk.startupMs).toBeGreaterThanOrEqual(500);

      const clip = evaluator.getClip(attackId)!;
      expect(clip).toBeDefined();

      const startupTicks = Math.max(1, msToTicks(atk.startupMs));
      const activeTicks = Math.max(1, msToTicks(atk.activeMs));
      const recoveryTicks = Math.max(1, msToTicks(atk.recoveryMs));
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

    // boss-curse-ring exact 900 / 160 / 800 ms
    const curseRingAtk = bundle.attacks.attacks.find((a) => a.id === 'boss-curse-ring')!;
    expect(curseRingAtk.startupMs).toBe(900);
    expect(curseRingAtk.activeMs).toBe(160);
    expect(curseRingAtk.recoveryMs).toBe(800);
    expect(curseRingAtk.safeOutsideRadiusM).toBe(DEFAULT_CURSE_SAFE_OUTSIDE_M);

    // boss-combo-2hit: startup >= 500ms and 180ms combo gap
    const comboAtk = bundle.attacks.attacks.find((a) => a.id === 'boss-combo-2hit')!;
    expect(comboAtk.startupMs).toBeGreaterThanOrEqual(500);
    expect(comboAtk.comboSegments?.[0]?.gapMs).toBe(180);
    const comboClip = evaluator.getClip('boss-combo-2hit')!;
    expect(comboClip).toBeDefined();

    const seg1Startup = msToTicks(comboAtk.startupMs);
    const seg1Active = msToTicks(comboAtk.activeMs);
    const gapTicks = msToTicks(comboAtk.comboSegments![0]!.gapMs);
    const seg2Active = msToTicks(comboAtk.comboSegments![0]!.activeMs);
    const comboRecovery = msToTicks(comboAtk.recoveryMs);
    const comboTotal = seg1Startup + seg1Active + gapTicks + seg2Active + comboRecovery;

    expect(Math.round(comboClip.durationSec * 60)).toBe(comboTotal);
    const gapMarker = comboClip.markers?.find((m) => m.id === 'comboGapEnd');
    const active2Marker = comboClip.markers?.find((m) => m.id === 'active2End');
    expect(gapMarker).toBeDefined();
    expect(active2Marker).toBeDefined();
    expect(
      Math.abs(
        Math.round(gapMarker!.normalizedTime * comboTotal) - (seg1Startup + seg1Active + gapTicks),
      ),
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(
        Math.round(active2Marker!.normalizedTime * comboTotal) -
          (seg1Startup + seg1Active + gapTicks + seg2Active),
      ),
    ).toBeLessThanOrEqual(1);

    // boss-phase-transition: 1000ms
    expect(Math.round(BOSS_PHASE_TRANSITION_CLIP.durationSec * 60)).toBe(msToTicks(1000));
  });

  it('enforces boss arena seal containment in Havok when setSealActive(true) and opens passage when setSealActive(false)', async () => {
    const runtime = await createHeadlessPhysicsRuntime({ wasmBinary: HAVOK_WASM_BINARY });
    const adapter = createHavokPhysicsAdapter(runtime.scene);
    const bossVfx = createBossVfx(runtime.scene, {
      physics: adapter,
      arenaCenter: DEFAULT_BOSS_ARENA_CENTER,
      arenaRadiusM: DEFAULT_BOSS_ARENA_RADIUS_M,
    });

    try {
      const sealColliders = buildBossArenaSealColliders({
        center: DEFAULT_BOSS_ARENA_CENTER,
        radiusM: DEFAULT_BOSS_ARENA_RADIUS_M,
      });

      adapter.registerChunkColliders('dungeon-crypt-arena-test', [
        {
          id: 'arena-floor',
          kind: 'box',
          center: {
            x: DEFAULT_BOSS_ARENA_CENTER.x,
            y: DEFAULT_BOSS_ARENA_CENTER.y - 0.5,
            z: DEFAULT_BOSS_ARENA_CENTER.z,
          },
          halfExtents: { x: 30, y: 0.5, z: 30 },
          mask: CollisionMask.ENVIRONMENT,
        },
        ...sealColliders,
      ]);

      adapter.createCharacter(
        'test-player',
        {
          x: DEFAULT_BOSS_ARENA_CENTER.x,
          y: DEFAULT_BOSS_ARENA_CENTER.y + 0.05,
          z: DEFAULT_BOSS_ARENA_CENTER.z,
        },
        0.4,
        1.85,
        'player',
        CollisionMask.ENVIRONMENT | CollisionMask.ENEMY,
      );

      bossVfx.setSealActive(true);
      expect(bossVfx.getStats().sealActive).toBe(true);

      // Sprint outward in 4 directions against active seal
      const testAngles = [0, Math.PI / 2, Math.PI, -Math.PI / 4];
      for (const angle of testAngles) {
        adapter.teleportCharacter('test-player', {
          x: DEFAULT_BOSS_ARENA_CENTER.x + Math.sin(angle) * 7.5,
          y: DEFAULT_BOSS_ARENA_CENTER.y + 0.05,
          z: DEFAULT_BOSS_ARENA_CENTER.z + Math.cos(angle) * 7.5,
        });
        adapter.stepWorld(FIXED_DT_SEC);

        for (let tick = 0; tick < 90; tick += 1) {
          const moveRes = adapter.moveCharacter({
            entityId: 'test-player',
            desiredVelocity: {
              x: Math.sin(angle) * 8.0,
              y: -9.8,
              z: Math.cos(angle) * 8.0,
            },
            dtSec: FIXED_DT_SEC,
            maxSlopeDeg: 45,
            maxStepHeightM: 0.35,
          });
          adapter.stepWorld(FIXED_DT_SEC);

          const distFromCenter = Math.hypot(
            moveRes.position.x - DEFAULT_BOSS_ARENA_CENTER.x,
            moveRes.position.z - DEFAULT_BOSS_ARENA_CENTER.z,
          );
          expect(distFromCenter).toBeLessThanOrEqual(DEFAULT_BOSS_ARENA_RADIUS_M + 0.25);
        }
      }

      // Open seal and confirm passage outside > 11.5m
      bossVfx.setSealActive(false);
      expect(bossVfx.getStats().sealActive).toBe(false);

      adapter.teleportCharacter('test-player', {
        x: DEFAULT_BOSS_ARENA_CENTER.x,
        y: DEFAULT_BOSS_ARENA_CENTER.y + 0.05,
        z: DEFAULT_BOSS_ARENA_CENTER.z + 8.5,
      });
      adapter.stepWorld(FIXED_DT_SEC);

      let finalDist = 0;
      for (let tick = 0; tick < 60; tick += 1) {
        const moveRes = adapter.moveCharacter({
          entityId: 'test-player',
          desiredVelocity: { x: 0, y: -9.8, z: 8.0 },
          dtSec: FIXED_DT_SEC,
          maxSlopeDeg: 45,
          maxStepHeightM: 0.35,
        });
        adapter.stepWorld(FIXED_DT_SEC);
        finalDist = Math.hypot(
          moveRes.position.x - DEFAULT_BOSS_ARENA_CENTER.x,
          moveRes.position.z - DEFAULT_BOSS_ARENA_CENTER.z,
        );
      }
      expect(finalDist).toBeGreaterThan(DEFAULT_BOSS_ARENA_RADIUS_M + 0.5);
    } finally {
      bossVfx.dispose();
      adapter.dispose();
      runtime.dispose();
    }
  });

  it('enforces 65%/30% sequential phase clamp, 1000ms invulnerable transition, single BossDefeated & 150 Cinders reward, and reset/restore lifecycle', () => {
    const events = createEventQueue();
    const boss = createBossStateMachine({
      eventQueue: events,
      seed: 602,
      dormantUntilArenaEntry: true,
    });

    const initSnap = boss.getSnapshot();
    expect(initSnap.state).toBe('dormant');
    expect(initSnap.phase).toBe(1);
    expect(initSnap.armorBroken).toBe(false);
    expect(initSnap.maxHp).toBe(520);
    expect(initSnap.rewardCinders).toBe(150);

    boss.activateEncounter();
    expect(boss.getSnapshot().state).toBe('chase');

    // Burst 9999 damage in Phase 1 -> must clamp at 65% (338 HP) and enter Phase 2 invulnerable transition
    const phase2ClampHp = Math.ceil(520 * 0.65);
    const dmg1 = boss.applyIncomingDamage(9999, 200, 1);
    expect(dmg1.clampedForPhaseTransition).toBe(true);
    expect(dmg1.phaseChanged).toBe(true);
    expect(dmg1.newPhase).toBe(2);
    expect(dmg1.killed).toBe(false);
    expect(dmg1.remainingHp).toBe(phase2ClampHp);
    expect(boss.getSnapshot().state).toBe('phase-transition');
    expect(boss.getSnapshot().invulnerable).toBe(true);
    expect(boss.getSnapshot().armorBroken).toBe(true);

    // Damage & poise ignored during 1000ms transition
    const ignored = boss.applyIncomingDamage(500, 300, 10);
    expect(ignored.invulnerableIgnored).toBe(true);
    expect(ignored.damageApplied).toBe(0);
    expect(ignored.staggerTriggered).toBe(false);
    expect(boss.getSnapshot().hp).toBe(phase2ClampHp);

    // Advance 60 ticks (1000ms) until transition ends
    let tick = 2;
    for (let i = 0; i < 60; i += 1) {
      boss.step({
        tick,
        playerPosition: {
          x: DEFAULT_BOSS_ARENA_CENTER.x,
          y: DEFAULT_BOSS_ARENA_CENTER.y,
          z: DEFAULT_BOSS_ARENA_CENTER.z + 2.5,
        },
        playerAlive: true,
      });
      tick += 1;
    }
    expect(boss.getSnapshot().state).not.toBe('phase-transition');
    expect(boss.getSnapshot().invulnerable).toBe(false);

    // Burst 9999 damage in Phase 2 -> must clamp at 30% (156 HP) and enter Phase 3 invulnerable transition
    const phase3ClampHp = Math.ceil(520 * 0.3);
    const dmg2 = boss.applyIncomingDamage(9999, 200, tick);
    expect(dmg2.clampedForPhaseTransition).toBe(true);
    expect(dmg2.phaseChanged).toBe(true);
    expect(dmg2.newPhase).toBe(3);
    expect(dmg2.killed).toBe(false);
    expect(dmg2.remainingHp).toBe(phase3ClampHp);
    expect(boss.getSnapshot().state).toBe('phase-transition');
    expect(boss.getSnapshot().invulnerable).toBe(true);

    // Wait out Phase 3 transition (60 ticks)
    for (let i = 0; i < 61; i += 1) {
      tick += 1;
      boss.step({
        tick,
        playerPosition: {
          x: DEFAULT_BOSS_ARENA_CENTER.x,
          y: DEFAULT_BOSS_ARENA_CENTER.y,
          z: DEFAULT_BOSS_ARENA_CENTER.z + 2.5,
        },
        playerAlive: true,
      });
    }
    expect(boss.getSnapshot().invulnerable).toBe(false);

    // Verify resetForRetry() works before defeat
    boss.resetForRetry();
    const afterRetry = boss.getSnapshot();
    expect(afterRetry.phase).toBe(1);
    expect(afterRetry.hp).toBe(520);
    expect(afterRetry.armorBroken).toBe(false);
    expect(afterRetry.defeated).toBe(false);

    // Drive through Phase 1 -> 2 -> 3 cleanly then kill
    boss.activateEncounter();
    boss.applyIncomingDamage(9999, 0, ++tick);
    for (let i = 0; i < 61; i += 1) {
      boss.step({
        tick: ++tick,
        playerPosition: {
          x: DEFAULT_BOSS_ARENA_CENTER.x,
          y: DEFAULT_BOSS_ARENA_CENTER.y,
          z: DEFAULT_BOSS_ARENA_CENTER.z + 2.5,
        },
        playerAlive: true,
      });
    }
    boss.applyIncomingDamage(9999, 0, ++tick);
    for (let i = 0; i < 61; i += 1) {
      boss.step({
        tick: ++tick,
        playerPosition: {
          x: DEFAULT_BOSS_ARENA_CENTER.x,
          y: DEFAULT_BOSS_ARENA_CENTER.y,
          z: DEFAULT_BOSS_ARENA_CENTER.z + 2.5,
        },
        playerAlive: true,
      });
    }

    // Cannot claim before defeat
    expect(boss.claimCindersReward()).toBe(0);

    // Lethal blow in Phase 3
    events.drain();
    const lethal = boss.applyIncomingDamage(9999, 0, ++tick);
    expect(lethal.killed).toBe(true);
    expect(lethal.remainingHp).toBe(0);
    expect(boss.getSnapshot().defeated).toBe(true);
    expect(boss.getSnapshot().state).toBe('dead');

    // Hitting dead boss does not emit a second BossDefeated event
    boss.applyIncomingDamage(999, 0, tick + 1);
    const drained = events.drain();
    const defeatedEvents = drained.filter((e) => e.type === 'BossDefeated');
    expect(defeatedEvents).toHaveLength(1);

    // Single 150 Cinders reward
    expect(boss.claimCindersReward()).toBe(150);
    expect(boss.claimCindersReward()).toBe(0);

    // resetForRetry() is a no-op once defeated
    boss.resetForRetry();
    expect(boss.getSnapshot().defeated).toBe(true);
    expect(boss.getSnapshot().hp).toBe(0);

    // restoreDefeated() on a fresh instance
    const restored = createBossStateMachine({ dormantUntilArenaEntry: true });
    restored.restoreDefeated(true);
    expect(restored.getSnapshot().defeated).toBe(true);
    expect(restored.getSnapshot().state).toBe('dead');
    expect(restored.getSnapshot().hp).toBe(0);
    expect(restored.claimCindersReward()).toBe(0);
  });

  it('prevents 3 consecutive identical attacks across 300 draws per phase and honors phase weights/cooldowns', () => {
    const bossDef = bundle.enemies.enemies.find((e) => e.id === 'hollow-guard')!;
    const attackById = new Map(bundle.attacks.attacks.map((a) => [a.id, a]));

    for (const phaseDef of bossDef.bossPhases!) {
      const rng = createSeededRng(1000 + phaseDef.phase);
      const history: BossAttackHistory = { lastAttackId: null, consecutiveCount: 0 };
      const cooldownUntilTick = new Map<string, number>();
      const counts = new Map<string, number>();
      let tick = 100;

      for (let i = 0; i < 300; i += 1) {
        const picked = selectBossWeightedAttack(
          phaseDef,
          attackById,
          2.6,
          rng,
          history,
          cooldownUntilTick,
          tick,
          true,
        );
        expect(picked).not.toBeNull();
        expect(history.consecutiveCount).toBeLessThanOrEqual(2);

        const id = picked!.id;
        counts.set(id, (counts.get(id) ?? 0) + 1);
        const weightEntry = phaseDef.attackWeights.find((w) => w.attackId === id)!;
        cooldownUntilTick.set(id, tick + msToTicks(weightEntry.cooldownMs));
        tick += 90;
      }

      // Every configured phase attack should appear across 300 draws
      for (const w of phaseDef.attackWeights) {
        expect(counts.get(w.attackId) ?? 0).toBeGreaterThan(0);
      }
    }
  });

  it('executes boss-combo-2hit with 180ms gap & distinct -seg1/-seg2 swings, boss-curse-ring safe outside 4.0m, and clamps boss inside 11m arena', () => {
    const boss = createBossStateMachine({
      seed: 602,
      dormantUntilArenaEntry: false,
    });

    // Advance to Phase 2 for boss-combo-2hit
    let tick = 1;
    boss.applyIncomingDamage(9999, 0, tick);
    for (let i = 0; i < 61; i += 1) {
      boss.step({
        tick: ++tick,
        playerPosition: {
          x: DEFAULT_BOSS_ARENA_CENTER.x,
          y: DEFAULT_BOSS_ARENA_CENTER.y,
          z: DEFAULT_BOSS_ARENA_CENTER.z + 2.5,
        },
        playerAlive: true,
      });
    }

    // Step until boss-combo-2hit triggers
    let comboSeg1Id: string | null = null;
    let comboSeg2Id: string | null = null;
    let comboGapTotalTicks = 0;
    let comboGapTicksObserved = 0;
    let seg1Hit = false;
    let seg2Hit = false;

    for (let stepIdx = 0; stepIdx < 1200; stepIdx += 1) {
      const snap = boss.step({
        tick: ++tick,
        playerPosition: {
          x: boss.getSnapshot().position.x,
          y: boss.getSnapshot().position.y,
          z: boss.getSnapshot().position.z + 2.4,
        },
        playerAlive: true,
      });

      if (snap.attackIntent.attackId === 'boss-combo-2hit') {
        if (snap.state === 'active' && snap.attackIntent.comboSegmentIndex === 1) {
          comboSeg1Id = snap.attackIntent.attackInstanceId;
          if (!seg1Hit) {
            const eval1 = boss.evaluateAttackHit({
              tick,
              playerPosition: {
                x: snap.position.x,
                y: snap.position.y,
                z: snap.position.z + 2.4,
              },
            });
            if (eval1.hit) {
              seg1Hit = true;
            }
          }
        } else if (snap.state === 'combo-gap') {
          comboGapTotalTicks = snap.stateTotalTicks;
          comboGapTicksObserved += 1;
        } else if (snap.state === 'active' && snap.attackIntent.comboSegmentIndex === 2) {
          comboSeg2Id = snap.attackIntent.attackInstanceId;
          if (!seg2Hit) {
            const eval2 = boss.evaluateAttackHit({
              tick,
              playerPosition: {
                x: snap.position.x,
                y: snap.position.y,
                z: snap.position.z + 2.4,
              },
            });
            if (eval2.hit) {
              seg2Hit = true;
            }
          }
        }
      }

      if (comboSeg1Id && comboSeg2Id && snap.state === 'recover') {
        break;
      }
    }

    expect(comboSeg1Id).not.toBeNull();
    expect(comboSeg1Id!.endsWith('-seg1')).toBe(true);
    expect(comboSeg2Id).not.toBeNull();
    expect(comboSeg2Id!.endsWith('-seg2')).toBe(true);
    expect(comboSeg1Id).not.toBe(comboSeg2Id);
    expect(comboGapTotalTicks).toBe(msToTicks(180));
    expect(comboGapTicksObserved).toBeGreaterThanOrEqual(msToTicks(180));
    expect(seg1Hit).toBe(true);
    expect(seg2Hit).toBe(true);

    // Advance to Phase 3 for boss-curse-ring
    boss.applyIncomingDamage(9999, 0, ++tick);
    for (let i = 0; i < 61; i += 1) {
      boss.step({
        tick: ++tick,
        playerPosition: {
          x: boss.getSnapshot().position.x,
          y: boss.getSnapshot().position.y,
          z: boss.getSnapshot().position.z + 2.5,
        },
        playerAlive: true,
      });
    }

    let testedOutsideSafeRing = false;
    let testedInsideDangerRing = false;

    for (let stepIdx = 0; stepIdx < 1600; stepIdx += 1) {
      const bossPos = boss.getSnapshot().position;
      const snap = boss.step({
        tick: ++tick,
        playerPosition: { x: bossPos.x, y: bossPos.y, z: bossPos.z + 2.5 },
        playerAlive: true,
      });

      if (snap.attackIntent.attackId === 'boss-curse-ring' && snap.state === 'active') {
        expect(snap.attackIntent.safeOutsideRadiusM).toBe(4.0);

        if (!testedOutsideSafeRing) {
          const outside = boss.evaluateAttackHit({
            tick,
            playerPosition: { x: snap.position.x, y: snap.position.y, z: snap.position.z + 4.4 },
            targetId: 'player-outside',
          });
          expect(outside.hit).toBe(false);
          expect(outside.reason).toBe('outside-safe-ring');
          expect(outside.damageApplied).toBe(0);
          testedOutsideSafeRing = true;
        }

        if (!testedInsideDangerRing) {
          const inside = boss.evaluateAttackHit({
            tick,
            playerPosition: { x: snap.position.x, y: snap.position.y, z: snap.position.z + 2.5 },
            targetId: 'player-inside',
          });
          expect(inside.hit).toBe(true);
          expect(inside.reason).toBe('resolved');
          expect(inside.damageApplied).toBeGreaterThan(0);
          testedInsideDangerRing = true;
        }
      }

      if (testedOutsideSafeRing && testedInsideDangerRing) {
        break;
      }
    }

    expect(testedOutsideSafeRing).toBe(true);
    expect(testedInsideDangerRing).toBe(true);

    // Arena radial clamping: lure boss toward player far outside arena (z = +90)
    for (let i = 0; i < 400; i += 1) {
      const snap = boss.step({
        tick: ++tick,
        playerPosition: {
          x: DEFAULT_BOSS_ARENA_CENTER.x,
          y: DEFAULT_BOSS_ARENA_CENTER.y,
          z: DEFAULT_BOSS_ARENA_CENTER.z + 30,
        },
        playerAlive: true,
      });
      expect(snap.distanceFromArenaCenterM).toBeLessThanOrEqual(DEFAULT_BOSS_ARENA_RADIUS_M + 1e-6);
    }
  });

  it('allows base hero with 0 unlocked skills to defeat Hollow Guard, saves atomically before completion, and persists across continue', async () => {
    const idb = new IDBFactory();
    const baseRepo = createIndexedDbSaveRepository({
      indexedDB: idb,
      dbName: 'm6-boss-completion-test',
    });

    const timelineLog: string[] = [];
    const trackedRepo: typeof baseRepo = {
      ...baseRepo,
      async saveAtomic(payload) {
        timelineLog.push('saveAtomic:start');
        const res = await baseRepo.saveAtomic(payload);
        timelineLog.push('saveAtomic:end');
        return res;
      },
    };

    const session = createGameSession({
      saveRepo: trackedRepo,
      initialScreen: 'main-menu',
    });
    session.subscribe((snap) => {
      if (snap.screen === 'completion') {
        timelineLog.push('screen:completion');
      }
    });

    try {
      expect(await session.commands.newJourney(true)).toBe(true);

      const { quests, shortcuts, inventory, progression } = session.getControllers();
      const equipMods = inventory.getEquipmentModifiers();
      const derived = progression.getDerivedStats(equipMods);
      expect(derived.level).toBe(1);
      expect(derived.upgrade).toBe(0);
      expect(derived.unlockedActiveSkills).toEqual([]);

      // Confirm base hero loadout (0 unlocked skills) deals strictly positive damage to Hollow Guard and can defeat it
      const bossDef = bundle.enemies.enemies.find((e) => e.id === 'hollow-guard')!;
      const lightAtk = bundle.attacks.attacks.find((a) => a.id === 'player-light-1')!;
      const baseLightDamage = calculateDeterministicDamage(
        {
          weaponBaseDamage: equipMods.baseWeaponDamage,
          str: derived.stats.str,
          weaponUpgradeLevel: derived.upgrade,
          upgradeBonusDamage: derived.upgradeBonusDamage,
          attackMultiplier: lightAtk.damageMultiplier,
          targetDefense: bossDef.defense,
          relicModifier: derived.relicDamageMultiplier,
          skillBonusMultiplier: 1,
        },
        bundle.combatTuning,
      );
      expect(baseLightDamage).toBeGreaterThan(0);

      const boss = createBossStateMachine({ seed: 602, dormantUntilArenaEntry: false });
      let simTick = 1;
      let swings = 0;
      while (!boss.getSnapshot().defeated && swings < 200) {
        boss.step({
          tick: ++simTick,
          playerPosition: {
            x: DEFAULT_BOSS_ARENA_CENTER.x,
            y: DEFAULT_BOSS_ARENA_CENTER.y,
            z: DEFAULT_BOSS_ARENA_CENTER.z + 2.2,
          },
          playerAlive: true,
        });
        if (!boss.getSnapshot().invulnerable) {
          boss.applyIncomingDamage(baseLightDamage, lightAtk.poiseDamage, simTick);
          swings += 1;
        }
      }
      expect(boss.getSnapshot().defeated).toBe(true);
      expect(swings).toBeLessThan(200);

      // Advance main quest cleanly up to step-main-defeat-boss
      quests.advanceQuestTrigger('reach-zone', 'subzone-village', 10);
      expect(
        quests.interactWithNpc(KEEPER_NPC_ID, { x: -2.5, y: 0, z: 2.0 }, 'hub-last-hearth', 20).ok,
      ).toBe(true);
      quests.advanceQuestTrigger('reach-zone', 'subzone-chapel', 30);
      expect(
        shortcuts.tryUnlockShortcut('shortcut-crypt-lift', { x: 8, y: -4, z: 21.5 }, 40).ok,
      ).toBe(true);
      quests.advanceQuestTrigger('open-shortcut', 'shortcut-crypt-lift', 40);
      expect(quests.getQuest(MAIN_QUEST_ID)?.currentStep.id).toBe('step-main-defeat-boss');

      // Record boss defeat once (+150 Cinders, advances to step-main-return-keeper)
      const cindersBefore = session.getSnapshot().hud.cinders;
      expect(await session.recordBossDefeated(undefined, 50)).toBe(true);
      expect(session.getSnapshot().hud.cinders - cindersBefore).toBe(150);
      expect(quests.getQuest(MAIN_QUEST_ID)?.currentStep.id).toBe('step-main-return-keeper');

      // Duplicate recordBossDefeated is ignored with 0 extra reward
      expect(await session.recordBossDefeated(undefined, 51)).toBe(false);
      expect(session.getSnapshot().hud.cinders - cindersBefore).toBe(150);

      // Speak with The Keeper -> complete dialogue -> atomic save happens strictly BEFORE completion screen
      timelineLog.length = 0;
      expect(session.openDialogue(KEEPER_NPC_ID, 60)).toBe(true);
      expect(quests.isQuestCompleted(MAIN_QUEST_ID)).toBe(true);
      const dialogueLineCount = session.getSnapshot().dialogue.lines.length;
      for (let i = 0; i < dialogueLineCount; i += 1) {
        session.commands.dialogueNext();
      }
      await session.flushPendingPersistence();

      const saveEndIdx = timelineLog.indexOf('saveAtomic:end');
      const completionIdx = timelineLog.indexOf('screen:completion');
      expect(saveEndIdx).toBeGreaterThanOrEqual(0);
      expect(completionIdx).toBeGreaterThan(saveEndIdx);

      const postCompleteSnap = session.getSnapshot();
      expect(postCompleteSnap.screen).toBe('completion');
      expect(postCompleteSnap.completion.bossDefeated).toBe(true);
      expect(postCompleteSnap.completion.completedQuestsCount).toBe(1);
      // 150 (boss) + 60 (quest-main-ember reward) = 210 once
      expect(postCompleteSnap.hud.cinders - cindersBefore).toBe(210);

      // Continue restores live HUD gameplay
      session.commands.continueAfterCompletion?.();
      expect(session.getSnapshot().screen).toBe('hud');
      expect(session.getSnapshot().simulationFrozen).toBe(false);

      // Reload into fresh session -> Continue restores defeated boss & completed main quest
      const reloaded = createGameSession({
        saveRepo: baseRepo,
        initialScreen: 'main-menu',
      });
      await reloaded.refreshMainMenuFromSave();
      expect(reloaded.getSnapshot().mainMenu.hasSave).toBe(true);
      expect(await reloaded.commands.continueJourney()).toBe(true);
      const reloadedControllers = reloaded.getControllers();
      expect(reloadedControllers.encounters.exportState().bossDefeated).toBe(true);
      expect(reloadedControllers.quests.isBossDefeated()).toBe(true);
      expect(reloadedControllers.quests.isQuestCompleted(MAIN_QUEST_ID)).toBe(true);
      expect(reloaded.getSnapshot().hud.cinders).toBe(cindersBefore + 210);
    } finally {
      baseRepo.close();
    }
  });
});
