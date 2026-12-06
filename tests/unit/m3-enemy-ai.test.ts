import { describe, expect, it } from 'vitest';
import { FIXED_DT_SEC, msToTicks } from '../../src/core/clock/simulation-clock';
import type { Vec3 } from '../../src/core/physics/physics-port';
import { loadValidatedData } from '../../src/data';
import type { AttacksCatalog, EnemiesCatalog } from '../../src/data';
import type {
  CoordinatorAgentInput,
  EnemyAgentSnapshot,
  EnemyAgentStepContext,
  EnvironmentLosFn,
  WaypointNode,
} from '../../src/game/ai/ai-port';
import { createEnemyStateMachine } from '../../src/game/ai/enemy-state-machine';
import { createGroupCombatCoordinator } from '../../src/game/ai/group-coordinator';
import {
  buildWaypointGraph,
  createEnemyNavigator,
  findNearestWaypoint,
  findShortestPath,
  MIN_REPLAN_INTERVAL_TICKS,
} from '../../src/game/ai/waypoint-nav';
import { createPoiseTracker, isRiposteEligible } from '../../src/game/combat/defense-system';

const bundle = loadValidatedData().bundle;

function integratePos(pos: Vec3, vel: Vec3): Vec3 {
  return {
    x: pos.x + vel.x * FIXED_DT_SEC,
    y: pos.y + vel.y * FIXED_DT_SEC,
    z: pos.z + vel.z * FIXED_DT_SEC,
  };
}

function distXZ(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

const clearLos: EnvironmentLosFn = (_origin, _dir, maxDistM) => ({
  hit: false,
  distanceM: maxDistM,
});

function makeWallBlockingAtX(wallX: number): EnvironmentLosFn {
  return (origin, dir, maxDistM) => {
    if (Math.abs(dir.x) < 1e-6) {
      return { hit: false, distanceM: maxDistM };
    }
    const t = (wallX - origin.x) / dir.x;
    if (t > 0 && t <= maxDistM) {
      return { hit: true, distanceM: t };
    }
    return { hit: false, distanceM: maxDistM };
  };
}

describe('M3-01 Enemy AI Core, Navigation, Group Coordinator & Poise Integration', () => {
  describe('10 patrol / detect / chase / search / return / leash / nav / determinism scenarios', () => {
    it('Scenario 1: loops cleanly across patrol waypoints', () => {
      const wps: readonly Vec3[] = [
        { x: 0, y: 0, z: 0 },
        { x: 3, y: 0, z: 0 },
        { x: 3, y: 0, z: 3 },
      ];
      const sm = createEnemyStateMachine({
        config: {
          instanceId: 'patrol-1',
          enemyId: 'hollow-soldier',
          homePosition: { x: 0, y: 0, z: 0 },
          patrolRadiusM: 5,
          patrolWaypoints: wps,
          seed: 101,
        },
      });

      let pos: Vec3 = { x: 0, y: 0, z: 0 };
      const visitedTargets = new Set<string>();
      for (let tick = 1; tick <= 600; tick += 1) {
        const snap = sm.step({
          tick,
          playerPosition: { x: 25, y: 0, z: 25 },
          playerAlive: true,
          playerSprinting: false,
          currentPosition: pos,
          raycastEnvironment: clearLos,
          hasAttackToken: false,
          isActiveInProximity: true,
        });
        expect(snap.state).toBe('patrol');
        if (snap.currentTargetPos) {
          visitedTargets.add(`${snap.currentTargetPos.x},${snap.currentTargetPos.z}`);
        }
        pos = integratePos(pos, snap.desiredVelocity);
      }

      expect(visitedTargets.has('0,0')).toBe(true);
      expect(visitedTargets.has('3,0')).toBe(true);
      expect(visitedTargets.has('3,3')).toBe(true);
    });

    it('Scenario 2: unobstructed sight within 10m triggers detect -> chase', () => {
      const sm = createEnemyStateMachine({
        config: {
          instanceId: 'sight-in-range',
          enemyId: 'hollow-soldier',
          homePosition: { x: 0, y: 0, z: 0 },
          patrolRadiusM: 4,
          seed: 102,
        },
      });

      let pos: Vec3 = { x: 0, y: 0, z: 0 };
      let sawDetect = false;
      let sawChase = false;

      for (let tick = 1; tick <= 60; tick += 1) {
        const snap = sm.step({
          tick,
          playerPosition: { x: 8.5, y: 0, z: 0 },
          playerAlive: true,
          playerSprinting: false,
          currentPosition: pos,
          raycastEnvironment: clearLos,
          hasAttackToken: true,
          isActiveInProximity: true,
        });
        if (snap.state === 'detect') sawDetect = true;
        if (snap.state === 'chase') {
          sawChase = true;
          break;
        }
        pos = integratePos(pos, snap.desiredVelocity);
      }

      expect(sawDetect).toBe(true);
      expect(sawChase).toBe(true);
    });

    it('Scenario 3: sight beyond 10m does not trigger detection', () => {
      const sm = createEnemyStateMachine({
        config: {
          instanceId: 'sight-out-of-range',
          enemyId: 'hollow-soldier',
          homePosition: { x: 0, y: 0, z: 0 },
          patrolRadiusM: 0,
          patrolWaypoints: [{ x: 0, y: 0, z: 0 }],
          seed: 103,
        },
      });

      for (let tick = 1; tick <= 60; tick += 1) {
        const snap = sm.step({
          tick,
          playerPosition: { x: 11.2, y: 0, z: 0 },
          playerAlive: true,
          playerSprinting: false,
          currentPosition: { x: 0, y: 0, z: 0 },
          raycastEnvironment: clearLos,
          hasAttackToken: true,
          isActiveInProximity: true,
        });
        expect(snap.state).toBe('patrol');
        expect(snap.hasPlayerLos).toBe(false);
      }
    });

    it('Scenario 4: wall LOS occlusion inside 10m blocks sight detection', () => {
      const sm = createEnemyStateMachine({
        config: {
          instanceId: 'los-occluded',
          enemyId: 'hollow-soldier',
          homePosition: { x: 0, y: 0, z: 0 },
          patrolRadiusM: 0,
          patrolWaypoints: [{ x: 0, y: 0, z: 0 }],
          seed: 104,
        },
      });

      const occludedRay = makeWallBlockingAtX(3);
      for (let tick = 1; tick <= 60; tick += 1) {
        const snap = sm.step({
          tick,
          playerPosition: { x: 7, y: 0, z: 0 },
          playerAlive: true,
          playerSprinting: false,
          currentPosition: { x: 0, y: 0, z: 0 },
          raycastEnvironment: occludedRay,
          hasAttackToken: true,
          isActiveInProximity: true,
        });
        expect(snap.state).toBe('patrol');
        expect(snap.hasPlayerLos).toBe(false);
      }
    });

    it('Scenario 5: sprint hearing inside 5m detects through blocked LOS; walking inside 5m does not', () => {
      const occludedRay = makeWallBlockingAtX(2);
      const sm = createEnemyStateMachine({
        config: {
          instanceId: 'hearing-test',
          enemyId: 'hollow-soldier',
          homePosition: { x: 0, y: 0, z: 0 },
          patrolRadiusM: 0,
          patrolWaypoints: [{ x: 0, y: 0, z: 0 }],
          seed: 105,
        },
      });

      for (let tick = 1; tick <= 30; tick += 1) {
        const snap = sm.step({
          tick,
          playerPosition: { x: 4.2, y: 0, z: 0 },
          playerAlive: true,
          playerSprinting: false,
          currentPosition: { x: 0, y: 0, z: 0 },
          raycastEnvironment: occludedRay,
          hasAttackToken: true,
          isActiveInProximity: true,
        });
        expect(snap.state).toBe('patrol');
      }

      const heardSnap = sm.step({
        tick: 31,
        playerPosition: { x: 4.2, y: 0, z: 0 },
        playerAlive: true,
        playerSprinting: true,
        currentPosition: { x: 0, y: 0, z: 0 },
        raycastEnvironment: occludedRay,
        hasAttackToken: true,
        isActiveInProximity: true,
      });
      expect(heardSnap.state).toBe('detect');
    });

    it('Scenario 6: LOS lost mid-chase transitions chase -> search at last known pos, then search -> return', () => {
      const sm = createEnemyStateMachine({
        config: {
          instanceId: 'search-return',
          enemyId: 'hollow-soldier',
          homePosition: { x: 0, y: 0, z: 0 },
          patrolRadiusM: 2,
          seed: 106,
        },
      });

      let pos: Vec3 = { x: 0, y: 0, z: 0 };
      const lastKnownPlayer: Vec3 = { x: 8.5, y: 0, z: 0 };

      // 1. Detect and enter chase while LOS is clear
      for (let tick = 1; tick <= 40; tick += 1) {
        const snap = sm.step({
          tick,
          playerPosition: lastKnownPlayer,
          playerAlive: true,
          playerSprinting: false,
          currentPosition: pos,
          raycastEnvironment: clearLos,
          hasAttackToken: true,
          isActiveInProximity: true,
        });
        pos = integratePos(pos, snap.desiredVelocity);
        if (snap.state === 'chase' && tick > 25) break;
      }
      expect(sm.getSnapshot().state).toBe('chase');

      // 2. Occlude player -> after LOS grace (1200ms = 72 ticks) transitions to search,
      //    then after searchDuration (3000ms = 180 ticks) transitions to return.
      const alwaysOccluded: EnvironmentLosFn = () => ({ hit: true, distanceM: 0.5 });
      let enteredSearch = false;
      let searchTarget: Vec3 | null = null;
      let enteredReturn = false;

      for (let tick = 41; tick <= 400; tick += 1) {
        const snap = sm.step({
          tick,
          playerPosition: lastKnownPlayer,
          playerAlive: true,
          playerSprinting: false,
          currentPosition: pos,
          raycastEnvironment: alwaysOccluded,
          hasAttackToken: true,
          isActiveInProximity: true,
        });
        if (snap.state === 'search') {
          enteredSearch = true;
          searchTarget = snap.currentTargetPos;
        }
        if (snap.state === 'return') {
          enteredReturn = true;
          break;
        }
        pos = integratePos(pos, snap.desiredVelocity);
      }

      expect(enteredSearch).toBe(true);
      expect(searchTarget).not.toBeNull();
      expect(searchTarget!.x).toBeCloseTo(lastKnownPlayer.x, 3);
      expect(enteredReturn).toBe(true);
    });

    it('Scenario 7: exceeding 20m leash drops attack token, returns home, and resets HP/aggro on arrival', () => {
      const coordinator = createGroupCombatCoordinator();
      const sm = createEnemyStateMachine({
        config: {
          instanceId: 'leash-agent',
          enemyId: 'hollow-soldier',
          homePosition: { x: 0, y: 0, z: 0 },
          patrolRadiusM: 2,
          seed: 107,
        },
      });

      let pos: Vec3 = { x: 0, y: 0, z: 0 };
      let playerPos: Vec3 = { x: 6, y: 0, z: 0 };

      // Engage player and take damage below max HP
      for (let tick = 1; tick <= 30; tick += 1) {
        const directives = coordinator.evaluate(
          [
            {
              instanceId: 'leash-agent',
              tier: 'basic',
              state: sm.getSnapshot().state,
              position: pos,
              distanceToPlayerM: distXZ(pos, playerPos),
              wantsAttackToken: true,
              inAttackCooldown: false,
            },
          ],
          playerPos,
        );
        const dir = directives.get('leash-agent')!;
        const snap = sm.step({
          tick,
          playerPosition: playerPos,
          playerAlive: true,
          playerSprinting: false,
          currentPosition: pos,
          raycastEnvironment: clearLos,
          hasAttackToken: dir.hasAttackToken,
          isActiveInProximity: dir.isActiveInProximity,
        });
        pos = integratePos(pos, snap.desiredVelocity);
      }

      sm.applyIncomingDamage(20, 10, 31);
      expect(sm.getSnapshot().hp).toBe(45);
      expect(coordinator.getSnapshot().tokenHolderIds).toContain('leash-agent');

      // Place enemy past 20m leash from homePosition
      pos = { x: 20.6, y: 0, z: 0 };
      playerPos = { x: 24, y: 0, z: 0 };
      const leashSnap = sm.step({
        tick: 32,
        playerPosition: playerPos,
        playerAlive: true,
        playerSprinting: false,
        currentPosition: pos,
        raycastEnvironment: clearLos,
        hasAttackToken: true,
        isActiveInProximity: true,
      });
      expect(leashSnap.state).toBe('return');

      // Coordinator immediately drops token once state is 'return'
      const postLeashDirectives = coordinator.evaluate(
        [
          {
            instanceId: 'leash-agent',
            tier: 'basic',
            state: leashSnap.state,
            position: pos,
            distanceToPlayerM: distXZ(pos, playerPos),
            wantsAttackToken: false,
            inAttackCooldown: false,
          },
        ],
        playerPos,
      );
      expect(postLeashDirectives.get('leash-agent')?.hasAttackToken).toBe(false);
      expect(coordinator.getSnapshot().tokenHolderIds).not.toContain('leash-agent');

      // Walk home to <= 1.0m from homePosition
      let resetToPatrol = false;
      for (let tick = 33; tick <= 600; tick += 1) {
        const snap = sm.step({
          tick,
          playerPosition: { x: 30, y: 0, z: 0 },
          playerAlive: true,
          playerSprinting: false,
          currentPosition: pos,
          raycastEnvironment: clearLos,
          hasAttackToken: false,
          isActiveInProximity: true,
        });
        pos = integratePos(pos, snap.desiredVelocity);
        if (snap.state === 'patrol') {
          resetToPatrol = true;
          expect(snap.hp).toBe(snap.maxHp);
          expect(snap.poiseAccumulated).toBe(0);
          break;
        }
      }
      expect(resetToPatrol).toBe(true);
    });

    it('Scenario 8: waypoint A* routes around obstacle nodes and enforces replanIntervalTicks >= 12 (<= 5 Hz)', () => {
      const nodes: readonly WaypointNode[] = [
        {
          id: 'start',
          chunkId: 'c0',
          position: { x: 0, y: 0, z: 0 },
          clearanceRadiusM: 1.0,
          neighborIds: ['detour-a', 'narrow-blocked'],
        },
        {
          id: 'narrow-blocked',
          chunkId: 'c0',
          position: { x: 5, y: 0, z: 0 },
          clearanceRadiusM: 0.25, // Too narrow for agentRadiusM = 0.38
          neighborIds: ['start', 'goal'],
        },
        {
          id: 'detour-a',
          chunkId: 'c0',
          position: { x: 5, y: 0, z: 4 },
          clearanceRadiusM: 1.0,
          neighborIds: ['start', 'goal'],
        },
        {
          id: 'goal',
          chunkId: 'c0',
          position: { x: 10, y: 0, z: 0 },
          clearanceRadiusM: 1.0,
          neighborIds: ['detour-a', 'narrow-blocked'],
        },
      ];
      const graph = buildWaypointGraph(nodes);
      const nearest = findNearestWaypoint(graph, { x: 0.2, y: 0, z: 0.1 }, 0.38);
      expect(nearest?.id).toBe('start');

      const path = findShortestPath(graph, 'start', 'goal', 0.38);
      expect(path.map((n) => n.id)).toEqual(['start', 'detour-a', 'goal']);

      // Replan throttle clamping even if smaller interval requested
      const nav = createEnemyNavigator({
        graph,
        agentRadiusM: 0.38,
        replanIntervalTicks: 3,
      });

      const occluded: EnvironmentLosFn = (_o, _d, _m) => ({ hit: true, distanceM: 1.0 });
      const replanTicks: number[] = [];
      let prevCount = 0;

      for (let tick = 1; tick <= 48; tick += 1) {
        const steer = nav.computeSteering(
          tick,
          { x: 0, y: 0, z: 0 },
          { x: 10, y: 0, z: tick * 0.25 },
          4.0,
          occluded,
        );
        if (steer.replanCount > prevCount) {
          replanTicks.push(tick);
          prevCount = steer.replanCount;
        }
      }

      expect(replanTicks.length).toBeGreaterThanOrEqual(2);
      for (let i = 1; i < replanTicks.length; i += 1) {
        expect(replanTicks[i]! - replanTicks[i - 1]!).toBeGreaterThanOrEqual(
          MIN_REPLAN_INTERVAL_TICKS,
        );
      }
      // At 60 Hz, <= 5 Hz means at most ~4-5 replans in 48 ticks (0.8s)
      expect(replanTicks.length).toBeLessThanOrEqual(4);
    });

    it('Scenario 9: stuck detection + tangential steering resolves a pillar stall in < 3s (< 180 ticks)', () => {
      const nav = createEnemyNavigator({
        agentRadiusM: 0.38,
      });

      const pillarCenter: Vec3 = { x: 2.5, y: 0, z: 0 };
      const pillarRadius = 0.9;
      const goal: Vec3 = { x: 7, y: 0, z: 0 };
      let pos: Vec3 = { x: 0, y: 0, z: 0 };

      let unstuckTriggeredTick: number | null = null;
      let resolvedTick: number | null = null;

      for (let tick = 1; tick <= 179; tick += 1) {
        const steer = nav.computeSteering(tick, pos, goal, 4.0, clearLos);
        if (steer.unstuckActive && unstuckTriggeredTick === null) {
          unstuckTriggeredTick = tick;
        }

        // Integrate and project out of the circular pillar obstacle (simulating wall collision)
        let next = integratePos(pos, steer.desiredVelocity);
        const dx = next.x - pillarCenter.x;
        const dz = next.z - pillarCenter.z;
        const dist = Math.hypot(dx, dz);
        if (dist < pillarRadius && dist > 1e-6) {
          next = {
            x: pillarCenter.x + (dx / dist) * pillarRadius,
            y: 0,
            z: pillarCenter.z + (dz / dist) * pillarRadius,
          };
        }
        pos = next;

        if (pos.x > pillarCenter.x + pillarRadius + 0.5) {
          resolvedTick = tick;
          break;
        }
      }

      expect(unstuckTriggeredTick).not.toBeNull();
      expect(resolvedTick).not.toBeNull();
      expect(resolvedTick!).toBeLessThan(180);
    });

    it('Scenario 10: deterministic seeded RNG reproduces identical state sequences for the same seed', () => {
      const runWithSeed = (seed: number): EnemyAgentSnapshot[] => {
        const sm = createEnemyStateMachine({
          config: {
            instanceId: 'det-knight',
            enemyId: 'fallen-knight',
            homePosition: { x: 0, y: 0, z: 0 },
            patrolRadiusM: 4,
            seed,
          },
        });
        let pos: Vec3 = { x: 0, y: 0, z: 0 };
        const trace: EnemyAgentSnapshot[] = [];
        for (let tick = 1; tick <= 240; tick += 1) {
          const snap = sm.step({
            tick,
            playerPosition: { x: 2.2, y: 0, z: 0.4 },
            playerAlive: true,
            playerSprinting: false,
            currentPosition: pos,
            raycastEnvironment: clearLos,
            hasAttackToken: true,
            isActiveInProximity: true,
          });
          trace.push(snap);
          pos = integratePos(pos, snap.desiredVelocity);
        }
        return trace;
      };

      const runA = runWithSeed(9001);
      const runB = runWithSeed(9001);

      expect(runA.length).toBe(runB.length);
      for (let i = 0; i < runA.length; i += 1) {
        expect(runA[i]!.state).toBe(runB[i]!.state);
        expect(runA[i]!.position).toEqual(runB[i]!.position);
        expect(runA[i]!.facingYawRad).toBe(runB[i]!.facingYawRad);
        expect(runA[i]!.attackIntent).toEqual(runB[i]!.attackIntent);
      }
    });
  });

  describe('Group Combat Coordinator: <= 4 active cap, <= 2 attack tokens, strafe & token handoff', () => {
    it('enforces <= 4 active (sleeping farthest 2), <= 2 simultaneous attackers, and hands off freed tokens on recover end, stagger, and dead', () => {
      const coordinator = createGroupCombatCoordinator();
      const playerPos: Vec3 = { x: 0, y: 0, z: 0 };

      const initialPositions: readonly Vec3[] = [
        { x: 2.0, y: 0, z: 0 },
        { x: 2.2, y: 0, z: 1.5 },
        { x: 4.5, y: 0, z: -2.0 },
        { x: 5.5, y: 0, z: 2.5 },
        { x: 10.0, y: 0, z: 0 },
        { x: 12.0, y: 0, z: 0 },
      ];

      const agents = initialPositions.map((home, idx) => ({
        id: `enemy-${idx + 1}`,
        pos: { ...home },
        cooldownTicks: 0,
        sm: createEnemyStateMachine({
          config: {
            instanceId: `enemy-${idx + 1}`,
            enemyId: 'hollow-soldier',
            homePosition: home,
            patrolRadiusM: 2,
            seed: 500 + idx,
          },
        }),
      }));

      // Step simulation until first 2 attackers enter telegraph/active while others strafe or sleep
      let sawTwoAttackersAndTwoStrafers = false;
      for (let tick = 1; tick <= 120; tick += 1) {
        const inputs: CoordinatorAgentInput[] = agents.map((a) => {
          const snap = a.sm.getSnapshot();
          return {
            instanceId: a.id,
            tier: snap.tier,
            state: snap.state,
            position: a.pos,
            distanceToPlayerM: distXZ(a.pos, playerPos),
            wantsAttackToken:
              a.cooldownTicks === 0 && snap.state !== 'dead' && snap.state !== 'stagger',
            inAttackCooldown: a.cooldownTicks > 0,
          };
        });

        const directives = coordinator.evaluate(inputs, playerPos);
        const coordSnap = coordinator.getSnapshot();
        expect(coordSnap.activeRegularIds.length).toBeLessThanOrEqual(4);
        expect(coordSnap.tokenHolderIds.length).toBeLessThanOrEqual(2);

        for (const a of agents) {
          const dir = directives.get(a.id)!;
          const prevState = a.sm.getSnapshot().state;
          const snap = a.sm.step({
            tick,
            playerPosition: playerPos,
            playerAlive: true,
            playerSprinting: false,
            currentPosition: a.pos,
            raycastEnvironment: clearLos,
            hasAttackToken: dir.hasAttackToken,
            isActiveInProximity: dir.isActiveInProximity,
            strafeDirectionSign: dir.strafeDirectionSign,
          });
          a.pos = integratePos(a.pos, snap.desiredVelocity);
          if (prevState === 'recover' && snap.state !== 'recover') {
            a.cooldownTicks = 30;
          } else if (a.cooldownTicks > 0) {
            a.cooldownTicks -= 1;
          }
        }

        const states = agents.map((a) => a.sm.getSnapshot().state);
        const attackingCount = states.filter(
          (s) => s === 'telegraph' || s === 'active' || s === 'recover',
        ).length;
        const strafingCount = states.filter((s) => s === 'strafe').length;
        const sleepingCount = states.filter((s) => s === 'sleep').length;

        expect(attackingCount).toBeLessThanOrEqual(2);
        if (attackingCount === 2 && strafingCount === 2 && sleepingCount === 2) {
          sawTwoAttackersAndTwoStrafers = true;
          break;
        }
      }

      expect(sawTwoAttackersAndTwoStrafers).toBe(true);
      expect(coordinator.getSnapshot().activeRegularIds).toEqual([
        'enemy-1',
        'enemy-2',
        'enemy-3',
        'enemy-4',
      ]);
      expect(coordinator.getSnapshot().tokenHolderIds).toEqual(['enemy-1', 'enemy-2']);

      // (a) Advance until enemy-1 completes 'recover' and enters cooldown -> token transfers to enemy-3
      let handedOffAfterRecover = false;
      for (let tick = 121; tick <= 260; tick += 1) {
        const inputs: CoordinatorAgentInput[] = agents.map((a) => {
          const snap = a.sm.getSnapshot();
          return {
            instanceId: a.id,
            tier: snap.tier,
            state: snap.state,
            position: a.pos,
            distanceToPlayerM: distXZ(a.pos, playerPos),
            wantsAttackToken:
              a.cooldownTicks === 0 && snap.state !== 'dead' && snap.state !== 'stagger',
            inAttackCooldown: a.cooldownTicks > 0,
          };
        });
        const directives = coordinator.evaluate(inputs, playerPos);
        const holders = coordinator.getSnapshot().tokenHolderIds;
        if (!holders.includes('enemy-1') && holders.includes('enemy-3')) {
          handedOffAfterRecover = true;
          break;
        }
        for (const a of agents) {
          const dir = directives.get(a.id)!;
          const prevState = a.sm.getSnapshot().state;
          const snap = a.sm.step({
            tick,
            playerPosition: playerPos,
            playerAlive: true,
            playerSprinting: false,
            currentPosition: a.pos,
            raycastEnvironment: clearLos,
            hasAttackToken: dir.hasAttackToken,
            isActiveInProximity: dir.isActiveInProximity,
            strafeDirectionSign: dir.strafeDirectionSign,
          });
          a.pos = integratePos(a.pos, snap.desiredVelocity);
          if (prevState === 'recover' && snap.state !== 'recover') {
            a.cooldownTicks = 30;
          } else if (a.cooldownTicks > 0) {
            a.cooldownTicks -= 1;
          }
        }
      }
      expect(handedOffAfterRecover).toBe(true);

      // (b) Stagger a current token holder -> token is immediately released and reassigned to waiting enemy
      const holderToStagger = coordinator.getSnapshot().tokenHolderIds[0]!;
      const staggeredAgent = agents.find((a) => a.id === holderToStagger)!;
      staggeredAgent.sm.applyIncomingDamage(5, 40, 300);
      expect(staggeredAgent.sm.getSnapshot().state).toBe('stagger');

      const postStaggerInputs: CoordinatorAgentInput[] = agents.map((a) => {
        const snap = a.sm.getSnapshot();
        return {
          instanceId: a.id,
          tier: snap.tier,
          state: snap.state,
          position: a.pos,
          distanceToPlayerM: distXZ(a.pos, playerPos),
          wantsAttackToken: true,
          inAttackCooldown: false,
        };
      });
      coordinator.evaluate(postStaggerInputs, playerPos);
      const afterStaggerHolders = coordinator.getSnapshot().tokenHolderIds;
      expect(afterStaggerHolders).not.toContain(holderToStagger);
      expect(afterStaggerHolders.length).toBe(2);

      // (c) Kill a current token holder -> token released & farthest sleeping enemy activates into <= 4 cap
      const holderToKill = afterStaggerHolders[0]!;
      const killedAgent = agents.find((a) => a.id === holderToKill)!;
      killedAgent.sm.applyIncomingDamage(999, 0, 301);
      expect(killedAgent.sm.getSnapshot().state).toBe('dead');

      const postKillInputs: CoordinatorAgentInput[] = agents.map((a) => {
        const snap = a.sm.getSnapshot();
        return {
          instanceId: a.id,
          tier: snap.tier,
          state: snap.state,
          position: a.pos,
          distanceToPlayerM: distXZ(a.pos, playerPos),
          wantsAttackToken: snap.state !== 'dead',
          inAttackCooldown: false,
        };
      });
      coordinator.evaluate(postKillInputs, playerPos);
      const afterKillSnap = coordinator.getSnapshot();
      expect(afterKillSnap.activeRegularIds).not.toContain(holderToKill);
      expect(afterKillSnap.activeRegularIds).toContain('enemy-5');
      expect(afterKillSnap.activeRegularIds.length).toBe(4);
      expect(afterKillSnap.tokenHolderIds).not.toContain(holderToKill);
      expect(afterKillSnap.tokenHolderIds.length).toBe(2);
    });
  });

  describe('Combat timings, poise stagger/cooldown, riposte eligibility & unique attackInstanceId hit set', () => {
    it('enforces telegraph >= 350ms (basic) / >= 450ms (elite) and recover >= 350ms across catalog and rejects violations', () => {
      for (const enemy of bundle.enemies.enemies) {
        const minTelegraph = enemy.tier === 'elite' ? 450 : 350;
        for (const atkId of enemy.attackIds) {
          const atk = bundle.attacks.attacks.find((a) => a.id === atkId);
          expect(atk).toBeDefined();
          expect(atk!.startupMs).toBeGreaterThanOrEqual(minTelegraph);
          expect(atk!.recoveryMs).toBeGreaterThanOrEqual(350);
        }
      }

      const badBasicAttacks: AttacksCatalog = {
        ...bundle.attacks,
        attacks: bundle.attacks.attacks.map((a) =>
          a.id === 'soldier-slash' ? { ...a, startupMs: 300 } : a,
        ),
      };
      expect(() =>
        createEnemyStateMachine({
          config: {
            instanceId: 'bad-basic',
            enemyId: 'hollow-soldier',
            homePosition: { x: 0, y: 0, z: 0 },
            patrolRadiusM: 1,
          },
          attacks: badBasicAttacks,
        }),
      ).toThrow(/startupMs=300/);

      const badEliteAttacks: AttacksCatalog = {
        ...bundle.attacks,
        attacks: bundle.attacks.attacks.map((a) =>
          a.id === 'elite-sweep' ? { ...a, startupMs: 420 } : a,
        ),
      };
      expect(() =>
        createEnemyStateMachine({
          config: {
            instanceId: 'bad-elite',
            enemyId: 'fallen-knight',
            homePosition: { x: 0, y: 0, z: 0 },
            patrolRadiusM: 1,
          },
          attacks: badEliteAttacks,
        }),
      ).toThrow(/startupMs=420/);

      const badRecoveryEnemies: EnemiesCatalog = {
        ...bundle.enemies,
      };
      const badRecoveryAttacks: AttacksCatalog = {
        ...bundle.attacks,
        attacks: bundle.attacks.attacks.map((a) =>
          a.id === 'soldier-slash' ? { ...a, recoveryMs: 300 } : a,
        ),
      };
      expect(() =>
        createEnemyStateMachine({
          config: {
            instanceId: 'bad-rec',
            enemyId: 'hollow-soldier',
            homePosition: { x: 0, y: 0, z: 0 },
            patrolRadiusM: 1,
          },
          enemies: badRecoveryEnemies,
          attacks: badRecoveryAttacks,
        }),
      ).toThrow(/recoveryMs=300/);
    });

    it('tracks poise accumulation, timeout reset, stagger & cooldown immunity, and parry riposte eligibility', () => {
      const poise = createPoiseTracker(35, 650, 4000, 8000, bundle.combatTuning);
      const r1 = poise.applyPoiseDamage(20, 10);
      expect(r1.staggerTriggered).toBe(false);
      expect(r1.accumulatedPoiseDamage).toBe(20);

      // Timeout reset after >= resetDelayMs (4000ms = 240 ticks)
      const r2 = poise.applyPoiseDamage(20, 10 + msToTicks(4000));
      expect(r2.resetDueToTimeout).toBe(true);
      expect(r2.staggerTriggered).toBe(false);
      expect(r2.accumulatedPoiseDamage).toBe(20);

      // Crossing 35 triggers stagger
      const r3 = poise.applyPoiseDamage(18, 260);
      expect(r3.staggerTriggered).toBe(true);
      expect(r3.staggerDurationMs).toBe(650);

      // Immediate re-application during stagger+cooldown is blocked
      const r4 = poise.applyPoiseDamage(50, 300);
      expect(r4.staggerTriggered).toBe(false);
      expect(r4.blockedByCooldown).toBe(true);

      // After stagger + 8s cooldown completes, poise can stagger again
      const afterCooldownTick = 260 + msToTicks(650) + msToTicks(8000);
      const r5 = poise.applyPoiseDamage(40, afterCooldownTick);
      expect(r5.staggerTriggered).toBe(true);

      // Enemy state machine parry stagger & riposte eligibility
      const sm = createEnemyStateMachine({
        config: {
          instanceId: 'parry-target',
          enemyId: 'hollow-soldier',
          homePosition: { x: 0, y: 0, z: 0 },
          patrolRadiusM: 1,
          seed: 77,
        },
      });
      sm.triggerParryStaggered(600, 50);
      const staggeredSnap = sm.getSnapshot();
      expect(staggeredSnap.state).toBe('stagger');
      expect(staggeredSnap.riposteEligible).toBe(true);
      expect(staggeredSnap.attackIntent.attacking).toBe(false);
      expect(
        isRiposteEligible(staggeredSnap.riposteEligible, staggeredSnap.tier === 'boss', 10),
      ).toBe(true);
    });

    it('enforces unique hit per attackInstanceId during active frames and resets on the next attack', () => {
      const sm = createEnemyStateMachine({
        config: {
          instanceId: 'unique-hit-soldier',
          enemyId: 'hollow-soldier',
          homePosition: { x: 0, y: 0, z: 0 },
          patrolRadiusM: 1,
          seed: 88,
        },
      });

      const pos: Vec3 = { x: 0, y: 0, z: 0 };
      const playerPos: Vec3 = { x: 1.5, y: 0, z: 0 };
      const seenAttackIds = new Set<string>();
      const hitResultsPerAttack = new Map<string, boolean[]>();

      for (let tick = 1; tick <= 220; tick += 1) {
        const ctx: EnemyAgentStepContext = {
          tick,
          playerPosition: playerPos,
          playerAlive: true,
          playerSprinting: false,
          currentPosition: pos,
          raycastEnvironment: clearLos,
          hasAttackToken: true,
          isActiveInProximity: true,
        };
        const snap = sm.step(ctx);
        if (snap.state !== 'active') {
          expect(sm.recordHitTarget('player')).toBe(false);
        } else if (snap.attackIntent.attackInstanceId) {
          const atkInst = snap.attackIntent.attackInstanceId;
          seenAttackIds.add(atkInst);
          const list = hitResultsPerAttack.get(atkInst) ?? [];
          list.push(sm.recordHitTarget('player'));
          hitResultsPerAttack.set(atkInst, list);
        }
        if (seenAttackIds.size >= 2 && snap.state === 'recover') {
          break;
        }
      }

      expect(seenAttackIds.size).toBeGreaterThanOrEqual(2);
      for (const [, hits] of hitResultsPerAttack) {
        expect(hits.length).toBeGreaterThan(1);
        expect(hits[0]).toBe(true);
        expect(hits.slice(1).every((v) => v === false)).toBe(true);
      }
    });
  });
});
