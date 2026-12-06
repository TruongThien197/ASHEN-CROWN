import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { PhysicsMotionType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { PhysicsBody } from '@babylonjs/core/Physics/v2/physicsBody';
import { PhysicsShapeBox } from '@babylonjs/core/Physics/v2/physicsShape';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { describe, expect, it } from 'vitest';
import { FIXED_DT_SEC } from '../../src/core/clock/simulation-clock';
import { CollisionMask } from '../../src/core/physics/physics-port';
import { createPlayerLocomotion } from '../../src/game/player/locomotion';
import { createHeadlessPhysicsRuntime } from '../../src/render/engine/babylon-engine';
import { createHavokPhysicsAdapter } from '../../src/render/physics/havok-physics-adapter';

const HAVOK_WASM_PATH = resolve(
  process.cwd(),
  'node_modules/@babylonjs/havok/lib/esm/HavokPhysics.wasm',
);
const HAVOK_WASM_BINARY = new Uint8Array(readFileSync(HAVOK_WASM_PATH));

async function createTestPhysicsHarness(): Promise<{
  runtime: Awaited<ReturnType<typeof createHeadlessPhysicsRuntime>>;
  adapter: ReturnType<typeof createHavokPhysicsAdapter>;
}> {
  const runtime = await createHeadlessPhysicsRuntime({ wasmBinary: HAVOK_WASM_BINARY });
  const adapter = createHavokPhysicsAdapter(runtime.scene);
  return { runtime, adapter };
}

describe('M1-02 Havok Movement & Collision Adapter Integration', () => {
  it('enforces scene.physicsEnabled === false, prevents scene.render() double-stepping, and increments getWorldStepCount() by 1 per stepWorld', async () => {
    const { runtime, adapter } = await createTestPhysicsHarness();

    try {
      expect(runtime.scene.physicsEnabled).toBe(false);
      expect(adapter.getWorldStepCount()).toBe(0);
      expect(adapter.stepCount).toBe(0);

      // Add a dynamic rigid body at y=10 to verify scene.render() never advances Havok
      const fallingNode = new TransformNode('test-dynamic-drop', runtime.scene);
      fallingNode.position.set(0, 10, 0);
      const fallingShape = new PhysicsShapeBox(
        Vector3.Zero(),
        Quaternion.Identity(),
        new Vector3(1, 1, 1),
        runtime.scene,
      );
      const fallingBody = new PhysicsBody(
        fallingNode,
        PhysicsMotionType.DYNAMIC,
        false,
        runtime.scene,
      );
      fallingBody.shape = fallingShape;
      fallingBody.setMassProperties({ mass: 1 });

      // Attach a dummy camera so Scene.render() executes its full frame loop
      const testCam = new FreeCamera('test-cam', new Vector3(0, 2, -5), runtime.scene);
      for (let i = 0; i < 10; i += 1) {
        runtime.scene.render();
      }
      testCam.dispose();
      expect(runtime.scene.physicsEnabled).toBe(false);
      expect(adapter.getWorldStepCount()).toBe(0);
      expect(fallingNode.position.y).toBeCloseTo(10, 5);

      // Explicit fixed-step calls increment getWorldStepCount() by exactly 1 each and step Havok
      for (let expected = 1; expected <= 5; expected += 1) {
        adapter.stepWorld(FIXED_DT_SEC);
        expect(adapter.getWorldStepCount()).toBe(expected);
        expect(adapter.stepCount).toBe(expected);
        expect(runtime.scene.physicsEnabled).toBe(false);
      }
      expect(fallingNode.position.y).toBeLessThan(10);

      fallingBody.dispose();
      fallingShape.dispose();
      fallingNode.dispose();
    } finally {
      adapter.dispose();
      runtime.dispose();
    }
  });

  it('traverses a <=45deg ramp (30deg box + heightfield) and steps up a <=0.25m ledge (0.20m) cleanly while blocking steep slopes', async () => {
    const { runtime, adapter } = await createTestPhysicsHarness();

    try {
      // Build a 30-degree inclined box ramp starting near z=2 (y=0) rising along +Z
      const rampAngleRad = (30 * Math.PI) / 180;
      const rampLength = 6;
      const rampHalfThickness = 0.25;
      // Rotate around X by -rampAngleRad so +Z rises toward +Y in Babylon left-handed coords
      const rampCenterZ = 5.0;
      const rampCenterY =
        Math.sin(rampAngleRad) * (rampLength * 0.5) - Math.cos(rampAngleRad) * rampHalfThickness;

      // Also build a gentle heightfield slope along +X (samples along X and Z)
      const hfSamplesX = 16;
      const hfSamplesZ = 4;
      const hfSizeX = 6;
      const hfSizeZ = 4;
      const hfHeights = new Float32Array(hfSamplesX * hfSamplesZ);
      for (let z = 0; z < hfSamplesZ; z += 1) {
        for (let x = 0; x < hfSamplesX; x += 1) {
          const t = x / (hfSamplesX - 1);
          // 0 -> 1.8m over 6m (~16.7 deg <= 45 deg)
          hfHeights[z * hfSamplesX + x] = t * 1.8;
        }
      }

      adapter.registerChunkColliders('chunk-traversal', [
        {
          id: 'ground',
          kind: 'box',
          center: { x: 0, y: -0.5, z: 0 },
          halfExtents: { x: 30, y: 0.5, z: 30 },
          mask: CollisionMask.ENVIRONMENT,
        },
        {
          id: 'ramp-30deg',
          kind: 'box',
          center: { x: 0, y: rampCenterY, z: rampCenterZ },
          halfExtents: { x: 2.0, y: rampHalfThickness, z: rampLength * 0.5 },
          rotationXRad: -rampAngleRad,
          mask: CollisionMask.ENVIRONMENT,
        },
        {
          id: 'step-20cm',
          kind: 'box',
          center: { x: -8, y: 0.1, z: 4.5 },
          halfExtents: { x: 2.0, y: 0.1, z: 2.5 },
          mask: CollisionMask.ENVIRONMENT,
        },
        {
          id: 'heightfield-ramp',
          kind: 'heightfield',
          center: { x: 10, y: 0, z: 0 },
          heightfield: {
            sizeX: hfSizeX,
            sizeZ: hfSizeZ,
            samplesX: hfSamplesX,
            samplesZ: hfSamplesZ,
            heights: hfHeights,
          },
          mask: CollisionMask.ENVIRONMENT,
        },
        {
          id: 'steep-60deg',
          kind: 'box',
          center: { x: 0, y: 1.5, z: -6.0 },
          halfExtents: { x: 2.0, y: 0.25, z: 3.0 },
          rotationXRad: (60 * Math.PI) / 180,
          mask: CollisionMask.ENVIRONMENT,
        },
      ]);
      adapter.stepWorld(FIXED_DT_SEC);

      // Verify raycast confirms our 30deg box ramp rises along +Z
      const rayLow = adapter.raycastEnvironment({ x: 0, y: 5, z: 3.5 }, { x: 0, y: -1, z: 0 }, 10);
      const rayHigh = adapter.raycastEnvironment({ x: 0, y: 5, z: 6.5 }, { x: 0, y: -1, z: 0 }, 10);
      expect(rayLow.hit).toBe(true);
      expect(rayHigh.hit).toBe(true);
      expect(rayHigh.point!.y - rayLow.point!.y).toBeGreaterThan(1.4);

      const locomotion = createPlayerLocomotion({
        physics: adapter,
        initialPosition: { x: 0, y: 0.05, z: 0.5 },
      });

      // 1. Step up onto the 0.20m platform (<= 0.25m maxStepHeightM)
      locomotion.teleport({ x: -8, y: 0.05, z: 0.8 });
      adapter.stepWorld(FIXED_DT_SEC);

      for (let tick = 0; tick < 60; tick += 1) {
        locomotion.step({ moveX: 0, moveZ: 1, cameraYawRad: 0, sprintHeld: false }, FIXED_DT_SEC);
        adapter.stepWorld(FIXED_DT_SEC);
      }
      const afterStep = locomotion.getState();
      expect(afterStep.position.z).toBeGreaterThan(2.4);
      expect(afterStep.position.y).toBeGreaterThanOrEqual(0.18);
      expect(afterStep.grounded).toBe(true);

      // 2. Traverse the heightfield slope along +X
      locomotion.teleport({ x: 7.5, y: 0.15, z: 0 });
      adapter.stepWorld(FIXED_DT_SEC);

      for (let tick = 0; tick < 90; tick += 1) {
        locomotion.step({ moveX: 1, moveZ: 0, cameraYawRad: 0, sprintHeld: false }, FIXED_DT_SEC);
        adapter.stepWorld(FIXED_DT_SEC);
      }
      const afterHeightfield = locomotion.getState();
      expect(afterHeightfield.position.x).toBeGreaterThan(10.5);
      expect(afterHeightfield.position.y).toBeGreaterThan(0.5);

      // 3. Walk up the 30deg box ramp without stalling or false wall collision
      locomotion.reset({ x: 0, y: 0.05, z: 0.5 });
      adapter.stepWorld(FIXED_DT_SEC);
      for (let tick = 0; tick < 90; tick += 1) {
        locomotion.step({ moveX: 0, moveZ: 1, cameraYawRad: 0, sprintHeld: false }, FIXED_DT_SEC);
        adapter.stepWorld(FIXED_DT_SEC);
      }
      const afterRamp = locomotion.getState();
      expect(afterRamp.position.z).toBeGreaterThan(4.5);
      expect(afterRamp.position.y).toBeGreaterThan(1.0);
      expect(afterRamp.grounded).toBe(true);
      expect(afterRamp.collidedWall).toBe(false);

      // 4. Steep 60deg slope (>45deg maxSlopeDeg) blocks upward traversal
      locomotion.reset({ x: 0, y: 0.05, z: -2.0 });
      adapter.stepWorld(FIXED_DT_SEC);
      for (let tick = 0; tick < 60; tick += 1) {
        locomotion.step({ moveX: 0, moveZ: -1, cameraYawRad: 0, sprintHeld: false }, FIXED_DT_SEC);
        adapter.stepWorld(FIXED_DT_SEC);
      }
      const afterSteep = locomotion.getState();
      expect(afterSteep.position.y).toBeLessThan(0.35);

      locomotion.dispose();
    } finally {
      adapter.dispose();
      runtime.dispose();
    }
  });

  it('runs 20 angled/velocity wall approaches with zero capsule penetrations > 0.03m', async () => {
    const { runtime, adapter } = await createTestPhysicsHarness();

    try {
      const wallHalfThickness = 0.5;
      const northWallFaceZ = 5.0;
      const eastWallFaceX = 5.0;
      const westWallFaceX = -5.0;
      const southWallFaceZ = -5.0;

      adapter.registerChunkColliders('chunk-arena', [
        {
          id: 'floor',
          kind: 'box',
          center: { x: 0, y: -0.5, z: 0 },
          halfExtents: { x: 10, y: 0.5, z: 10 },
          mask: CollisionMask.ENVIRONMENT,
        },
        {
          id: 'wall-north',
          kind: 'box',
          center: { x: 0, y: 1.5, z: northWallFaceZ + wallHalfThickness },
          halfExtents: { x: 10, y: 1.5, z: wallHalfThickness },
          mask: CollisionMask.ENVIRONMENT,
        },
        {
          id: 'wall-south',
          kind: 'box',
          center: { x: 0, y: 1.5, z: southWallFaceZ - wallHalfThickness },
          halfExtents: { x: 10, y: 1.5, z: wallHalfThickness },
          mask: CollisionMask.ENVIRONMENT,
        },
        {
          id: 'wall-east',
          kind: 'box',
          center: { x: eastWallFaceX + wallHalfThickness, y: 1.5, z: 0 },
          halfExtents: { x: wallHalfThickness, y: 1.5, z: 10 },
          mask: CollisionMask.ENVIRONMENT,
        },
        {
          id: 'wall-west',
          kind: 'box',
          center: { x: westWallFaceX - wallHalfThickness, y: 1.5, z: 0 },
          halfExtents: { x: wallHalfThickness, y: 1.5, z: 10 },
          mask: CollisionMask.ENVIRONMENT,
        },
      ]);
      adapter.stepWorld(FIXED_DT_SEC);

      const capsuleRadius = 0.35;
      const maxAllowedPenetrationM = 0.03;
      const locomotion = createPlayerLocomotion({
        physics: adapter,
        initialPosition: { x: 0, y: 0.05, z: 3.5 },
      });

      // 20 distinct wall-approach runs: varying walls, angles, run & sprint speeds
      const scenarios: Array<{
        start: { x: number; y: number; z: number };
        angleDeg: number;
        sprint: boolean;
      }> = [];

      const northAngles = [0, 10, -10, 22, -22, 35, -35, 48, -48, 60];
      for (let i = 0; i < northAngles.length; i += 1) {
        scenarios.push({
          start: { x: -2 + i * 0.4, y: 0.05, z: 3.6 },
          angleDeg: northAngles[i]!,
          sprint: i % 2 === 0,
        });
      }
      const otherApproaches = [
        { start: { x: 3.6, y: 0.05, z: 0 }, angleDeg: 90, sprint: true },
        { start: { x: 3.6, y: 0.05, z: 1 }, angleDeg: 75, sprint: false },
        { start: { x: 3.6, y: 0.05, z: -1 }, angleDeg: 105, sprint: true },
        { start: { x: -3.6, y: 0.05, z: 0 }, angleDeg: -90, sprint: true },
        { start: { x: -3.6, y: 0.05, z: 1 }, angleDeg: -75, sprint: false },
        { start: { x: -3.6, y: 0.05, z: -1 }, angleDeg: -105, sprint: true },
        { start: { x: 0, y: 0.05, z: -3.6 }, angleDeg: 180, sprint: true },
        { start: { x: 1, y: 0.05, z: -3.6 }, angleDeg: 160, sprint: false },
        { start: { x: -1, y: 0.05, z: -3.6 }, angleDeg: -160, sprint: true },
        { start: { x: 3.8, y: 0.05, z: 3.8 }, angleDeg: 45, sprint: true }, // corner impact
      ];
      scenarios.push(...otherApproaches);
      expect(scenarios).toHaveLength(20);

      let worstObservedPenetration = 0;

      for (const scenario of scenarios) {
        locomotion.reset(scenario.start);
        adapter.stepWorld(FIXED_DT_SEC);

        const rad = (scenario.angleDeg * Math.PI) / 180;
        const moveX = Math.sin(rad);
        const moveZ = Math.cos(rad);
        let sawWallCollision = false;

        for (let tick = 0; tick < 60; tick += 1) {
          const st = locomotion.step(
            {
              moveX,
              moveZ,
              cameraYawRad: 0,
              sprintHeld: scenario.sprint,
            },
            FIXED_DT_SEC,
          );
          adapter.stepWorld(FIXED_DT_SEC);

          if (st.collidedWall) {
            sawWallCollision = true;
          }

          const penNorth = st.position.z - (northWallFaceZ - capsuleRadius);
          const penSouth = southWallFaceZ + capsuleRadius - st.position.z;
          const penEast = st.position.x - (eastWallFaceX - capsuleRadius);
          const penWest = westWallFaceX + capsuleRadius - st.position.x;
          const maxPen = Math.max(0, penNorth, penSouth, penEast, penWest);
          if (maxPen > worstObservedPenetration) {
            worstObservedPenetration = maxPen;
          }
          expect(maxPen).toBeLessThanOrEqual(maxAllowedPenetrationM);
        }

        expect(sawWallCollision).toBe(true);
      }

      expect(worstObservedPenetration).toBeLessThanOrEqual(maxAllowedPenetrationM);
      locomotion.dispose();
    } finally {
      adapter.dispose();
      runtime.dispose();
    }
  });

  it('toggles gate colliders, raycasts environment ignoring characters, unregisters chunks, and disposes cleanly', async () => {
    const { runtime, adapter } = await createTestPhysicsHarness();

    try {
      adapter.registerChunkColliders('chunk-gate', [
        {
          id: 'floor',
          kind: 'box',
          center: { x: 0, y: -0.5, z: 0 },
          halfExtents: { x: 20, y: 0.5, z: 20 },
          mask: CollisionMask.ENVIRONMENT,
        },
        {
          id: 'shortcut-gate-1',
          kind: 'box',
          center: { x: 0, y: 1.5, z: 3.0 },
          halfExtents: { x: 4, y: 1.5, z: 0.25 },
          isGate: true,
          mask: CollisionMask.ENVIRONMENT,
        },
      ]);

      // Place an enemy capsule directly between raycast origin (z=0) and gate (z=2.75)
      adapter.createCharacter(
        'enemy-hollow-1',
        { x: 0, y: 0.05, z: 1.5 },
        0.35,
        1.85,
        'enemy',
        CollisionMask.ENVIRONMENT | CollisionMask.PLAYER,
      );
      adapter.stepWorld(FIXED_DT_SEC);

      // Environment raycast MUST ignore the character capsule at z=1.5 and hit the gate at z=2.75
      const rayBlocked = adapter.raycastEnvironment(
        { x: 0, y: 1.0, z: 0 },
        { x: 0, y: 0, z: 1 },
        10,
      );
      expect(rayBlocked.hit).toBe(true);
      expect(rayBlocked.distanceM).toBeGreaterThan(2.5);
      expect(rayBlocked.distanceM).toBeLessThan(3.0);

      // Swept sphere cast against ENEMY mask DOES hit the character capsule
      const enemySweep = adapter.sweptSphereCast(
        { x: 0, y: 1.0, z: 0 },
        { x: 0, y: 0, z: 1 },
        10,
        0.15,
        CollisionMask.ENEMY,
      );
      expect(enemySweep.hit).toBe(true);
      expect(enemySweep.entityId).toBe('enemy-hollow-1');
      expect(enemySweep.distanceM).toBeLessThan(2.0);

      // Player moving at x=2 (offset from enemy) is blocked by gate while blocked=true
      const locomotion = createPlayerLocomotion({
        physics: adapter,
        initialPosition: { x: 2, y: 0.05, z: 1.5 },
      });
      for (let tick = 0; tick < 45; tick += 1) {
        locomotion.step({ moveX: 0, moveZ: 1, cameraYawRad: 0, sprintHeld: false }, FIXED_DT_SEC);
        adapter.stepWorld(FIXED_DT_SEC);
      }
      expect(locomotion.getState().position.z).toBeLessThan(2.75 - 0.35 + 0.03);
      expect(locomotion.getState().collidedWall).toBe(true);

      // Open gate -> raycast passes through and player crosses z=3.0
      adapter.setGateColliderState('shortcut-gate-1', false);
      const rayOpen = adapter.raycastEnvironment({ x: 0, y: 1.0, z: 0 }, { x: 0, y: 0, z: 1 }, 10);
      expect(rayOpen.hit).toBe(false);

      for (let tick = 0; tick < 45; tick += 1) {
        locomotion.step({ moveX: 0, moveZ: 1, cameraYawRad: 0, sprintHeld: false }, FIXED_DT_SEC);
        adapter.stepWorld(FIXED_DT_SEC);
      }
      expect(locomotion.getState().position.z).toBeGreaterThan(3.6);

      // Re-close gate -> raycast hits gate again
      adapter.setGateColliderState('shortcut-gate-1', true);
      const rayReblocked = adapter.raycastEnvironment(
        { x: 0, y: 1.0, z: 0 },
        { x: 0, y: 0, z: 1 },
        10,
      );
      expect(rayReblocked.hit).toBe(true);

      // Register and unregister extra chunk colliders
      const bodiesBeforeExtra = runtime.physicsEngine.getBodies().length;
      adapter.registerChunkColliders('chunk-extra', [
        {
          id: 'extra-wall',
          kind: 'box',
          center: { x: 0, y: 1.5, z: 7.0 },
          halfExtents: { x: 3, y: 1.5, z: 0.25 },
          mask: CollisionMask.ENVIRONMENT,
        },
      ]);
      expect(runtime.physicsEngine.getBodies().length).toBe(bodiesBeforeExtra + 1);
      const rayExtra = adapter.raycastEnvironment(
        { x: 0, y: 1.0, z: 5.0 },
        { x: 0, y: 0, z: 1 },
        5,
      );
      expect(rayExtra.hit).toBe(true);

      adapter.unregisterChunkColliders('chunk-extra');
      expect(runtime.physicsEngine.getBodies().length).toBe(bodiesBeforeExtra);
      const rayAfterUnregister = adapter.raycastEnvironment(
        { x: 0, y: 1.0, z: 5.0 },
        { x: 0, y: 0, z: 1 },
        5,
      );
      expect(rayAfterUnregister.hit).toBe(false);

      // Dispose cleans up characters, chunks, and stops world stepping
      const stepsBeforeDispose = adapter.getWorldStepCount();
      adapter.dispose();
      expect(adapter.getCharacterPosition('enemy-hollow-1')).toBeNull();
      expect(adapter.getCharacterPosition(locomotion.entityId)).toBeNull();
      adapter.stepWorld(FIXED_DT_SEC);
      expect(adapter.getWorldStepCount()).toBe(stepsBeforeDispose);
      expect(() => adapter.registerChunkColliders('chunk-after-dispose', [])).toThrow();
    } finally {
      adapter.dispose();
      runtime.dispose();
    }
  });

  it('enforces camera-relative basis, walk=2.0 / run=4.2 / sprint=6.0 speeds, accel=12 / decel=16, and zero jump or coyote time', async () => {
    const { runtime, adapter } = await createTestPhysicsHarness();

    try {
      adapter.registerChunkColliders('chunk-flat', [
        {
          id: 'platform',
          kind: 'box',
          center: { x: 0, y: -0.5, z: 0 },
          halfExtents: { x: 25, y: 0.5, z: 10 },
          mask: CollisionMask.ENVIRONMENT,
        },
      ]);
      adapter.stepWorld(FIXED_DT_SEC);

      const locomotion = createPlayerLocomotion({
        physics: adapter,
        initialPosition: { x: 0, y: 0.05, z: 0 },
      });

      // 1. Acceleration = 12 m/s^2 on first tick from idle
      const tick1 = locomotion.step(
        { moveX: 0, moveZ: 1, cameraYawRad: 0, sprintHeld: false },
        FIXED_DT_SEC,
      );
      adapter.stepWorld(FIXED_DT_SEC);
      expect(tick1.speedMps).toBeCloseTo(12 * FIXED_DT_SEC, 2);

      // 2. Steady-state run = 4.2 m/s
      for (let i = 0; i < 40; i += 1) {
        locomotion.step({ moveX: 0, moveZ: 1, cameraYawRad: 0, sprintHeld: false }, FIXED_DT_SEC);
        adapter.stepWorld(FIXED_DT_SEC);
      }
      const runState = locomotion.getState();
      expect(runState.speedMps).toBeCloseTo(4.2, 1);
      expect(runState.gait).toBe('run');
      expect(runState.velocity.z).toBeCloseTo(4.2, 1);
      expect(Math.abs(runState.velocity.x)).toBeLessThan(1e-3);

      // 3. Deceleration = 16 m/s^2 on release
      const decelTick1 = locomotion.step(
        { moveX: 0, moveZ: 0, cameraYawRad: 0, sprintHeld: false },
        FIXED_DT_SEC,
      );
      adapter.stepWorld(FIXED_DT_SEC);
      expect(decelTick1.speedMps).toBeCloseTo(4.2 - 16 * FIXED_DT_SEC, 2);

      for (let i = 0; i < 20; i += 1) {
        locomotion.step({ moveX: 0, moveZ: 0, cameraYawRad: 0, sprintHeld: false }, FIXED_DT_SEC);
        adapter.stepWorld(FIXED_DT_SEC);
      }
      expect(locomotion.getState().speedMps).toBeCloseTo(0, 3);
      expect(locomotion.getState().gait).toBe('idle');

      // 4. Walk = 2.0 m/s
      locomotion.reset({ x: 0, y: 0.05, z: 0 });
      for (let i = 0; i < 30; i += 1) {
        locomotion.step(
          { moveX: 0, moveZ: 1, cameraYawRad: 0, sprintHeld: false, walkToggle: true },
          FIXED_DT_SEC,
        );
        adapter.stepWorld(FIXED_DT_SEC);
      }
      expect(locomotion.getState().speedMps).toBeCloseTo(2.0, 1);
      expect(locomotion.getState().gait).toBe('walk');

      // 5. Sprint = 6.0 m/s, and cameraYawRad = PI/2 rotates forward (+moveZ) to +X
      locomotion.reset({ x: 0, y: 0.05, z: 0 });
      for (let i = 0; i < 45; i += 1) {
        locomotion.step(
          {
            moveX: 0,
            moveZ: 1,
            cameraYawRad: Math.PI / 2,
            sprintHeld: true,
            canSprint: true,
          },
          FIXED_DT_SEC,
        );
        adapter.stepWorld(FIXED_DT_SEC);
      }
      const sprintState = locomotion.getState();
      expect(sprintState.speedMps).toBeCloseTo(6.0, 1);
      expect(sprintState.gait).toBe('sprint');
      expect(sprintState.velocity.x).toBeCloseTo(6.0, 1);
      expect(Math.abs(sprintState.velocity.z)).toBeLessThan(1e-2);

      // 6. Zero jump: positive Y overrideVelocity is clamped to 0 (no upward jump impulse)
      locomotion.reset({ x: 0, y: 0.05, z: 0 });
      const groundedY = locomotion.getState().position.y;
      const jumpAttempt = locomotion.step(
        {
          moveX: 0,
          moveZ: 0,
          cameraYawRad: 0,
          sprintHeld: false,
          overrideVelocity: { x: 0, y: 8.0, z: 0 },
        },
        FIXED_DT_SEC,
      );
      expect(jumpAttempt.velocity.y).toBeLessThanOrEqual(0.05);
      expect(jumpAttempt.position.y).toBeLessThanOrEqual(groundedY + 0.02);

      // 7. Zero coyote time: stepping off platform edge (z > 10) drops grounded -> false immediately
      locomotion.reset({ x: 0, y: 0.05, z: 9.8 });
      for (let i = 0; i < 25; i += 1) {
        locomotion.step(
          { moveX: 0, moveZ: 1, cameraYawRad: 0, sprintHeld: true, canSprint: true },
          FIXED_DT_SEC,
        );
        adapter.stepWorld(FIXED_DT_SEC);
      }
      const offLedge = locomotion.getState();
      expect(offLedge.position.z).toBeGreaterThan(10.4);
      expect(offLedge.grounded).toBe(false);
      expect(offLedge.velocity.y).toBeLessThan(-0.1);

      locomotion.dispose();
    } finally {
      adapter.dispose();
      runtime.dispose();
    }
  });
});
