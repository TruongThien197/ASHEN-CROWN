import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { describe, expect, it } from 'vitest';
import { FIXED_DT_SEC } from '../../src/core/clock/simulation-clock';
import { CollisionMask, type Vec3 } from '../../src/core/physics/physics-port';
import { createCancellationToken } from '../../src/core/world/chunk-port';
import { loadValidatedData } from '../../src/data';
import { createPlayerLocomotion } from '../../src/game/player/locomotion';
import { createHeadlessPhysicsRuntime } from '../../src/render/engine/babylon-engine';
import { createHavokPhysicsAdapter } from '../../src/render/physics/havok-physics-adapter';
import { createChunkManager } from '../../src/render/world/chunk-manager';
import {
  REGION_SEAM_ANCHORS,
  sampleChunkGroundY,
} from '../../src/render/world/chunk-seam-colliders';

const HAVOK_WASM_PATH = resolve(
  process.cwd(),
  'node_modules/@babylonjs/havok/lib/esm/HavokPhysics.wasm',
);
const HAVOK_WASM_BINARY = new Uint8Array(readFileSync(HAVOK_WASM_PATH));
const bundle = loadValidatedData().bundle;

function stepTowards(
  locomotion: ReturnType<typeof createPlayerLocomotion>,
  adapter: ReturnType<typeof createHavokPhysicsAdapter>,
  target: Vec3,
  maxTicks: number,
  toleranceM = 0.75,
): {
  readonly reached: boolean;
  readonly finalPos: Vec3;
  readonly allGrounded: boolean;
  readonly minY: number;
} {
  let finalPos = locomotion.getState().position;
  let allGrounded = true;
  let minY = finalPos.y;

  for (let tick = 0; tick < maxTicks; tick += 1) {
    const dx = target.x - finalPos.x;
    const dz = target.z - finalPos.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= toleranceM) {
      return { reached: true, finalPos, allGrounded, minY };
    }
    const yaw = Math.atan2(dx, dz);
    const state = locomotion.step(
      {
        moveX: 0,
        moveZ: 1,
        cameraYawRad: yaw,
        sprintHeld: false,
        canSprint: true,
        lockOnTargetPos: null,
        movementLocked: false,
      },
      FIXED_DT_SEC,
    );
    adapter.stepWorld(FIXED_DT_SEC);
    finalPos = state.position;
    if (!state.grounded) {
      allGrounded = false;
    }
    if (finalPos.y < minY) {
      minY = finalPos.y;
    }
  }

  return {
    reached: Math.hypot(target.x - finalPos.x, target.z - finalPos.z) <= toleranceM,
    finalPos,
    allGrounded,
    minY,
  };
}

describe('M4-01 Chunk Seam Colliders & Streaming ChunkManager Integration (Havok)', () => {
  it('matches sampleChunkGroundY within <= 0.001m across all 5 region seam boundaries', () => {
    expect(REGION_SEAM_ANCHORS).toHaveLength(5);

    for (const seam of REGION_SEAM_ANCHORS) {
      for (let i = -3; i <= 3; i += 1) {
        const offset = (i / 3) * (seam.halfWidthM - 0.25);
        const x = seam.spanAxis === 'x' ? seam.center.x + offset : seam.center.x;
        const z = seam.spanAxis === 'z' ? seam.center.z + offset : seam.center.z;
        const yA = sampleChunkGroundY(seam.chunkA, x, z);
        const yB = sampleChunkGroundY(seam.chunkB, x, z);
        expect(Math.abs(yA - yB)).toBeLessThanOrEqual(0.001);
        expect(Math.abs(yA - seam.center.y)).toBeLessThanOrEqual(0.001);
      }
    }
  });

  it('walks smoothly across hub<->village, village<->woods, woods<->chapel, and descends into dungeon-crypt without falling or snagging', async () => {
    const runtime = await createHeadlessPhysicsRuntime({ wasmBinary: HAVOK_WASM_BINARY });
    const adapter = createHavokPhysicsAdapter(runtime.scene);
    const chunkManager = createChunkManager({
      scene: runtime.scene,
      physics: adapter,
      region: bundle.region,
      createBaselineVisuals: false,
    });

    try {
      for (const chunk of bundle.region.chunks) {
        await chunkManager.requestLoad(chunk.id, createCancellationToken());
        expect(chunkManager.getStatus(chunk.id)).toBe('ready');
      }

      // Open shortcut gates so full traversal across seams can be verified
      adapter.setGateColliderState('shortcut-village-gate', false);
      adapter.setGateColliderState('shortcut-chapel-bridge', false);
      adapter.setGateColliderState('shortcut-crypt-lift', false);

      const locomotion = createPlayerLocomotion({
        physics: adapter,
        entityId: 'seam-walker',
        initialPosition: { x: 12, y: 0.05, z: 2 },
        initialYawRad: Math.PI / 2,
      });

      // 1. hub-last-hearth -> subzone-village
      const leg1 = stepTowards(locomotion, adapter, { x: 21, y: 0, z: 2 }, 180);
      expect(leg1.reached).toBe(true);
      expect(leg1.allGrounded).toBe(true);
      expect(leg1.minY).toBeGreaterThan(-0.3);

      // 2. subzone-village -> subzone-woods
      locomotion.teleport({ x: 52, y: 0.05, z: 0 }, Math.PI / 2);
      adapter.stepWorld(FIXED_DT_SEC);
      const leg2 = stepTowards(locomotion, adapter, { x: 61, y: 0, z: 0 }, 180);
      expect(leg2.reached).toBe(true);
      expect(leg2.allGrounded).toBe(true);
      expect(leg2.minY).toBeGreaterThan(-0.3);

      // 3. subzone-woods -> subzone-chapel
      locomotion.teleport({ x: 76, y: 0.05, z: 26 }, 0);
      adapter.stepWorld(FIXED_DT_SEC);
      const leg3 = stepTowards(locomotion, adapter, { x: 76, y: 0, z: 35 }, 180);
      expect(leg3.reached).toBe(true);
      expect(leg3.allGrounded).toBe(true);
      expect(leg3.minY).toBeGreaterThan(-0.3);

      // 4. hub-last-hearth -> dungeon-crypt descending -2.0m -> -4.0m ramp
      locomotion.teleport({ x: 9, y: 0.05, z: 7 }, 0);
      adapter.stepWorld(FIXED_DT_SEC);
      const leg4 = stepTowards(locomotion, adapter, { x: 9, y: -4, z: 23 }, 360);
      expect(leg4.reached).toBe(true);
      expect(leg4.finalPos.y).toBeLessThan(-3.4);
      expect(leg4.finalPos.y).toBeGreaterThan(-4.5);

      locomotion.dispose();
    } finally {
      chunkManager.dispose();
      adapter.dispose();
      runtime.dispose();
    }
  });

  it('toggles shortcut gate blocking via setGateColliderState(shortcutId, true/false)', async () => {
    const runtime = await createHeadlessPhysicsRuntime({ wasmBinary: HAVOK_WASM_BINARY });
    const adapter = createHavokPhysicsAdapter(runtime.scene);
    const chunkManager = createChunkManager({
      scene: runtime.scene,
      physics: adapter,
      region: bundle.region,
      createBaselineVisuals: false,
    });

    try {
      await chunkManager.requestLoad('hub-last-hearth', createCancellationToken());
      await chunkManager.requestLoad('subzone-village', createCancellationToken());

      const locomotion = createPlayerLocomotion({
        physics: adapter,
        entityId: 'gate-tester',
        initialPosition: { x: 13.5, y: 0.05, z: 2 },
        initialYawRad: Math.PI / 2,
      });

      // Blocked when gate collider is active (default true)
      adapter.setGateColliderState('shortcut-village-gate', true);
      const blocked = stepTowards(locomotion, adapter, { x: 19, y: 0, z: 2 }, 150);
      expect(blocked.reached).toBe(false);
      expect(blocked.finalPos.x).toBeLessThan(16.0);

      // Opens cleanly when setGateColliderState('shortcut-village-gate', false)
      adapter.setGateColliderState('shortcut-village-gate', false);
      const opened = stepTowards(locomotion, adapter, { x: 19, y: 0, z: 2 }, 150);
      expect(opened.reached).toBe(true);
      expect(opened.finalPos.x).toBeGreaterThan(17.5);

      locomotion.dispose();
    } finally {
      chunkManager.dispose();
      adapter.dispose();
      runtime.dispose();
    }
  });

  it('aborts mid-load on unload/CancellationToken, skips colliders, leaks 0 meshes/materials/physics bodies across cycles, and recovers from injectFailure', async () => {
    const runtime = await createHeadlessPhysicsRuntime({ wasmBinary: HAVOK_WASM_BINARY });
    const adapter = createHavokPhysicsAdapter(runtime.scene);
    const chunkManager = createChunkManager({
      scene: runtime.scene,
      physics: adapter,
      region: bundle.region,
      asyncYieldMs: 25,
      createBaselineVisuals: true,
    });

    try {
      const baselineMeshes = runtime.scene.meshes.length;
      const baselineMaterials = runtime.scene.materials.length;

      chunkManager.setChunkBuilder('subzone-village', async (ctx) => {
        if (ctx.scene && ctx.root) {
          const mat = ctx.trackMaterial(new PBRMaterial('village-temp-mat', ctx.scene));
          const mesh = ctx.trackMesh(CreateBox('village-temp-mesh', { size: 1 }, ctx.scene));
          mesh.parent = ctx.root;
          mesh.material = mat;
        }
        await ctx.yieldAsync();
        if (ctx.token.cancelled) {
          return;
        }
        return {
          colliders: [
            {
              id: 'village-temp-col',
              kind: 'box',
              center: { x: 36, y: -0.5, z: 0 },
              halfExtents: { x: 10, y: 0.5, z: 10 },
              mask: CollisionMask.ENVIRONMENT,
            },
          ],
        };
      });

      // Repeated load -> mid-load cancel/unload cycles: zero resource leaks & zero collider registrations
      for (let cycle = 0; cycle < 5; cycle += 1) {
        const token = createCancellationToken();
        const loadPromise = chunkManager.requestLoad('subzone-village', token);
        await new Promise((r) => setTimeout(r, 5));
        if (cycle % 2 === 0) {
          chunkManager.unload('subzone-village');
        } else {
          token.cancel('caller-cancelled');
        }
        await loadPromise;

        expect(chunkManager.getStatus('subzone-village')).toBe('unloaded');
        expect(chunkManager.getChunkResourceStatsFor('subzone-village')).toBeNull();
        expect(runtime.scene.meshes.length).toBe(baselineMeshes);
        expect(runtime.scene.materials.length).toBe(baselineMaterials);

        const ray = adapter.raycastEnvironment({ x: 36, y: 2, z: 0 }, { x: 0, y: -1, z: 0 }, 5);
        expect(ray.hit).toBe(false);
      }

      // injectFailure + retryLoad recovery
      chunkManager.setChunkBuilder('subzone-woods', null);
      chunkManager.setAsyncYieldMs(0);
      chunkManager.injectFailure('subzone-woods', 'simulated-io-error');

      await chunkManager.requestLoad('subzone-woods', createCancellationToken());
      expect(chunkManager.getStatus('subzone-woods')).toBe('failed');
      expect(chunkManager.getFailureReason('subzone-woods')).toBe('simulated-io-error');

      chunkManager.injectFailure('subzone-woods', null);
      await chunkManager.retryLoad('subzone-woods', createCancellationToken());
      expect(chunkManager.getStatus('subzone-woods')).toBe('ready');
      expect(chunkManager.getFailureReason('subzone-woods')).toBeNull();
      expect(chunkManager.getLoadedChunkIds()).toContain('subzone-woods');

      const woodsRay = adapter.raycastEnvironment({ x: 76, y: 2, z: 0 }, { x: 0, y: -1, z: 0 }, 5);
      expect(woodsRay.hit).toBe(true);
    } finally {
      chunkManager.dispose();
      adapter.dispose();
      runtime.dispose();
    }
  });
});
