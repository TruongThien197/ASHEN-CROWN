import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';

const DIST_DIR = path.resolve(process.cwd(), 'dist');
const REGION_JSON_PATH = path.resolve(process.cwd(), 'src/data/content/region.json');
const TUNING_JSON_PATH = path.resolve(process.cwd(), 'src/data/tuning/combat-tuning.json');
const DEFAULT_PREVIEW_URL = 'http://localhost:4173';
const EPHEMERAL_PORT = 4175;
const EPHEMERAL_PREVIEW_URL = `http://localhost:${EPHEMERAL_PORT}`;
const CPU_MODEL = os.cpus()[0]?.model?.trim() || `${os.platform()} ${os.arch()}`;
const TOTAL_RAM_GIB = Math.round(os.totalmem() / 1024 ** 3);
const LOCAL_HARDWARE_LABEL = `${CPU_MODEL} / ${TOTAL_RAM_GIB} GiB RAM (${os.platform()} ${os.arch()})`;
const HARDWARE_TARGET_STATUS =
  'Reference discrete GPU benchmark (GTX 1660-class 60 FPS High / 30 FPS Low) requires verification on target hardware.';

const GAME_ROUTE_ZONES = [
  {
    chunkId: 'hub-last-hearth',
    pos: { x: -1.8, y: 0, z: -4.2 },
    yawRad: 0.35,
    weight: 10 / 60,
    isBoss: false,
  },
  {
    chunkId: 'subzone-village',
    pos: { x: 24, y: 0, z: -6 },
    yawRad: 0.4,
    weight: 15 / 60,
    isBoss: false,
  },
  {
    chunkId: 'subzone-woods',
    pos: { x: 74, y: 0, z: -4 },
    yawRad: 0.3,
    weight: 10 / 60,
    isBoss: false,
  },
  {
    chunkId: 'subzone-chapel',
    pos: { x: 74, y: 0, z: 46 },
    yawRad: 0.4,
    weight: 10 / 60,
    isBoss: false,
  },
  {
    chunkId: 'dungeon-crypt',
    pos: { x: 16, y: -6, z: 49 },
    yawRad: 0,
    weight: 15 / 60,
    isBoss: true,
  },
];

function parseArgs(argv) {
  const opts = {
    mode: 'perf',
    route: 'qa-scene',
    seed: 1337,
    tier: 'high',
    warmupMs: 10_000,
    durationMs: 60_000,
    cycles: 5,
    out: null,
  };

  for (const arg of argv) {
    if (!arg.startsWith('--')) continue;
    const eqIdx = arg.indexOf('=');
    const key = eqIdx === -1 ? arg.slice(2) : arg.slice(2, eqIdx);
    const val = eqIdx === -1 ? 'true' : arg.slice(eqIdx + 1);
    switch (key) {
      case 'mode':
        if (val !== 'perf' && val !== 'leak-cycles') {
          throw new Error(`Invalid --mode value "${val}" (expected "perf" or "leak-cycles").`);
        }
        opts.mode = val;
        break;
      case 'leak-cycles': {
        opts.mode = 'leak-cycles';
        if (val !== 'true') {
          const parsed = Number(val);
          if (!Number.isFinite(parsed) || parsed < 1) {
            throw new Error(`Invalid --leak-cycles value: ${val}`);
          }
          opts.cycles = Math.trunc(parsed);
        }
        break;
      }
      case 'cycles': {
        const parsed = Number(val);
        if (!Number.isFinite(parsed) || parsed < 1) {
          throw new Error(`Invalid --cycles value: ${val}`);
        }
        opts.cycles = Math.trunc(parsed);
        break;
      }
      case 'route':
        opts.route = val;
        break;
      case 'seed': {
        const parsed = Number(val);
        if (!Number.isFinite(parsed)) {
          throw new Error(`Invalid --seed value: ${val}`);
        }
        opts.seed = Math.trunc(parsed) >>> 0;
        break;
      }
      case 'tier':
        if (val !== 'high' && val !== 'low') {
          throw new Error(`Invalid --tier value "${val}" (expected "high" or "low").`);
        }
        opts.tier = val;
        break;
      case 'warmup-ms': {
        const parsed = Number(val);
        if (!Number.isFinite(parsed) || parsed < 0) {
          throw new Error(`Invalid --warmup-ms value: ${val}`);
        }
        opts.warmupMs = parsed;
        break;
      }
      case 'duration-ms': {
        const parsed = Number(val);
        if (!Number.isFinite(parsed) || parsed <= 0) {
          throw new Error(`Invalid --duration-ms value: ${val}`);
        }
        opts.durationMs = parsed;
        break;
      }
      case 'out':
        opts.out = val;
        break;
      default:
        throw new Error(`Unknown CLI flag "--${key}".`);
    }
  }

  if (!opts.out) {
    opts.out =
      opts.mode === 'leak-cycles'
        ? 'evidence/M8/M8-02/leak-5cycles.json'
        : opts.route === 'game'
          ? `evidence/M8/M8-02/perf-${opts.tier}.json`
          : 'evidence/M0/M0-03/perf.json';
  }

  return opts;
}

async function isServerReachable(url) {
  try {
    const res = await fetch(url, { method: 'GET' });
    return res.ok;
  } catch {
    return false;
  }
}

async function waitForServer(url, timeoutMs = 20_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await isServerReachable(url)) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for preview server at ${url}`);
}

function startEphemeralPreviewServer(port) {
  const viteBin = path.resolve(process.cwd(), 'node_modules/vite/bin/vite.js');
  if (!fs.existsSync(viteBin)) {
    throw new Error(`Missing Vite binary at ${viteBin}`);
  }
  return spawn(process.execPath, [viteBin, 'preview', '--port', String(port), '--strictPort'], {
    cwd: process.cwd(),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function computePercentile(sortedValues, p) {
  if (sortedValues.length === 0) return 0;
  const idx = Math.min(
    sortedValues.length - 1,
    Math.max(0, Math.ceil(sortedValues.length * p) - 1),
  );
  return sortedValues[idx];
}

function round(val, digits = 3) {
  const factor = 10 ** digits;
  return Math.round(val * factor) / factor;
}

function summarizeSamples(sampleData, renderBudgets, isBossZone = false) {
  const sortedFrames = [...sampleData.frameIntervals].sort((a, b) => a - b);
  const sortedSim = [...sampleData.simTickSamples].sort((a, b) => a - b);
  const sortedDrawCalls = [...sampleData.drawCallSamples].sort((a, b) => a - b);
  const sortedTris = [...sampleData.triangleSamples].sort((a, b) => a - b);
  const sortedParticles = [...sampleData.particleSamples].sort((a, b) => a - b);

  const totalFrameMs = sampleData.frameIntervals.reduce((acc, v) => acc + v, 0);
  const avgFrameMs =
    sampleData.frameIntervals.length > 0 ? totalFrameMs / sampleData.frameIntervals.length : 0;
  const avgFps = avgFrameMs > 0 ? round(1000 / avgFrameMs, 2) : 0;
  const p95FrameMs = round(computePercentile(sortedFrames, 0.95), 3);
  const p99FrameMs = round(computePercentile(sortedFrames, 0.99), 3);
  const missedFrames = sampleData.frameIntervals.filter((ms) => ms > 16.67).length;
  const simTickP95Ms = round(computePercentile(sortedSim, 0.95), 3);
  const drawCalls = Math.round(computePercentile(sortedDrawCalls, 0.95));
  const visibleTriangles = Math.round(computePercentile(sortedTris, 0.95));
  const activeParticles = Math.round(computePercentile(sortedParticles, 0.95));
  const drawCallsMax = sortedDrawCalls.length > 0 ? sortedDrawCalls[sortedDrawCalls.length - 1] : 0;
  const visibleTrianglesMax = sortedTris.length > 0 ? sortedTris[sortedTris.length - 1] : 0;
  const activeParticlesMax =
    sortedParticles.length > 0 ? sortedParticles[sortedParticles.length - 1] : 0;
  const estimatedTextureMiB = round(sampleData.maxTexBytes / (1024 * 1024), 4);

  const maxDrawCalls = isBossZone
    ? renderBudgets.bossMaxDrawCalls
    : renderBudgets.normalMaxDrawCalls;
  const maxVisibleTris = isBossZone
    ? renderBudgets.bossMaxVisibleTris
    : renderBudgets.normalMaxVisibleTris;
  const maxParticles = isBossZone
    ? renderBudgets.bossMaxParticles
    : renderBudgets.normalMaxParticles;

  return {
    sampleCount: sampleData.frameIntervals.length,
    avgFps,
    avgFPS: avgFps,
    avgFrameMs: round(avgFrameMs, 3),
    p95FrameMs,
    p99FrameMs,
    missedFrames,
    simTickP95Ms,
    drawCalls,
    visibleTriangles,
    activeParticles,
    drawCallsMax,
    visibleTrianglesMax,
    activeParticlesMax,
    estimatedTextureMiB,
    budgetLimits: {
      maxDrawCalls,
      maxVisibleTris,
      maxParticles,
    },
    withinRenderBudget:
      drawCallsMax <= maxDrawCalls &&
      visibleTrianglesMax <= maxVisibleTris &&
      activeParticlesMax <= maxParticles,
  };
}

function validateRegionAnchors() {
  const region = JSON.parse(fs.readFileSync(REGION_JSON_PATH, 'utf8'));
  const chunkMap = new Map(region.chunks.map((c) => [c.id, c]));
  for (const zone of GAME_ROUTE_ZONES) {
    const chunk = chunkMap.get(zone.chunkId);
    if (!chunk) {
      throw new Error(`Route zone "${zone.chunkId}" missing from region.json`);
    }
    const { x, y, z } = zone.pos;
    if (
      x < chunk.boundsMin.x ||
      x > chunk.boundsMax.x ||
      y < chunk.boundsMin.y ||
      y > chunk.boundsMax.y ||
      z < chunk.boundsMin.z ||
      z > chunk.boundsMax.z
    ) {
      throw new Error(
        `Route anchor (${x}, ${y}, ${z}) outside chunk "${zone.chunkId}" bounds in region.json`,
      );
    }
  }
}

async function runQaScenePerf(page, baseUrl, opts, consoleErrors, pageErrors, networkErrors) {
  const targetUrl = `${baseUrl}/?route=${encodeURIComponent(opts.route)}&seed=${opts.seed}&tier=${opts.tier}`;
  const res = await page.goto(targetUrl, { waitUntil: 'networkidle' });
  if (!res || res.status() >= 400) {
    throw new Error(`Navigation to ${targetUrl} failed with status ${res ? res.status() : 'null'}`);
  }

  await page.waitForFunction(
    () => Boolean(globalThis.__ASHEN_QA__ && globalThis.__ASHEN_QA__.ready),
    {
      timeout: 30_000,
    },
  );

  const measurement = await page.evaluate(
    async ({ warmupMs, durationMs }) => {
      const waitFrame = () =>
        new Promise((resolve) => {
          globalThis.requestAnimationFrame((ts) => resolve(ts));
        });

      const warmupStart = performance.now();
      while (performance.now() - warmupStart < warmupMs) {
        await waitFrame();
      }

      const startSnapshot = globalThis.__ASHEN_QA__.getInstrumentationSnapshot();
      const startLongTasks = startSnapshot.metrics.longTasks;
      const startTicks = startSnapshot.tickCount;
      const startDroppedMs = startSnapshot.droppedMs;

      const frameIntervals = [];
      const simTickSamples = [];
      const drawCallSamples = [];
      const triangleSamples = [];
      const particleSamples = [];
      let maxTexBytes = startSnapshot.metrics.estimatedTextureBytes;
      let lastHeapBytes = startSnapshot.metrics.jsHeapBytes;
      let lastSnapshot = startSnapshot;

      let prevTs = await waitFrame();
      const measureStart = performance.now();

      while (performance.now() - measureStart < durationMs) {
        const ts = await waitFrame();
        const dt = ts - prevTs;
        prevTs = ts;
        if (Number.isFinite(dt) && dt > 0) {
          frameIntervals.push(dt);
        }

        const snap = globalThis.__ASHEN_QA__.getInstrumentationSnapshot();
        lastSnapshot = snap;
        simTickSamples.push(snap.metrics.simTickMs);
        drawCallSamples.push(snap.metrics.drawCalls);
        triangleSamples.push(snap.metrics.visibleTriangles);
        particleSamples.push(snap.metrics.activeParticles);
        if (snap.metrics.estimatedTextureBytes > maxTexBytes) {
          maxTexBytes = snap.metrics.estimatedTextureBytes;
        }
        if (snap.metrics.jsHeapBytes !== null) {
          lastHeapBytes = snap.metrics.jsHeapBytes;
        }
      }

      const elapsedActualMs = performance.now() - measureStart;
      return {
        elapsedActualMs,
        frameIntervals,
        simTickSamples,
        drawCallSamples,
        triangleSamples,
        particleSamples,
        maxTexBytes,
        lastHeapBytes,
        startLongTasks,
        endLongTasks: lastSnapshot.metrics.longTasks,
        ticksDuringWindow: Math.max(0, lastSnapshot.tickCount - startTicks),
        droppedMsDuringWindow: Math.max(0, lastSnapshot.droppedMs - startDroppedMs),
        physicsEnabledInScene: lastSnapshot.physicsEnabledInScene,
        renderer: lastSnapshot.renderer,
        renderWidth: lastSnapshot.metrics.renderWidth,
        renderHeight: lastSnapshot.metrics.renderHeight,
        hardwareScalingLevel: lastSnapshot.metrics.hardwareScalingLevel,
      };
    },
    { warmupMs: opts.warmupMs, durationMs: opts.durationMs },
  );

  const tuning = JSON.parse(fs.readFileSync(TUNING_JSON_PATH, 'utf8'));
  const summary = summarizeSamples(measurement, tuning.renderBudgets, false);
  const jsHeapMiB =
    measurement.lastHeapBytes !== null ? round(measurement.lastHeapBytes / (1024 * 1024), 3) : null;
  const longTasks =
    measurement.endLongTasks !== null && measurement.startLongTasks !== null
      ? Math.max(0, measurement.endLongTasks - measurement.startLongTasks)
      : null;

  return {
    schemaVersion: 1,
    route: opts.route,
    seed: opts.seed,
    tier: opts.tier,
    viewport: { width: 1920, height: 1080 },
    renderResolution: {
      width: measurement.renderWidth,
      height: measurement.renderHeight,
      hardwareScalingLevel: round(measurement.hardwareScalingLevel, 4),
    },
    warmupMs: opts.warmupMs,
    durationMs: opts.durationMs,
    elapsedActualMs: round(measurement.elapsedActualMs, 2),
    sampleCount: summary.sampleCount,
    tickCount: measurement.ticksDuringWindow,
    droppedMs: round(measurement.droppedMsDuringWindow, 3),
    physicsEnabledInScene: measurement.physicsEnabledInScene,
    avgFps: summary.avgFps,
    avgFPS: summary.avgFPS,
    avgFrameMs: summary.avgFrameMs,
    p95FrameMs: summary.p95FrameMs,
    p99FrameMs: summary.p99FrameMs,
    missedFrames: summary.missedFrames,
    simTickP95Ms: summary.simTickP95Ms,
    drawCalls: summary.drawCalls,
    visibleTriangles: summary.visibleTriangles,
    activeParticles: summary.activeParticles,
    estimatedTextureMiB: summary.estimatedTextureMiB,
    jsHeapMiB,
    longTasks,
    consoleErrors: consoleErrors.length,
    pageErrors: pageErrors.length,
    networkErrors: networkErrors.length,
    consoleErrorMessages: consoleErrors,
    pageErrorMessages: pageErrors,
    networkErrorMessages: networkErrors,
    renderer: measurement.renderer,
    localHardware: LOCAL_HARDWARE_LABEL,
    hardwareTargetStatus: HARDWARE_TARGET_STATUS,
    measuredAt: new Date().toISOString(),
  };
}

async function driveDeterministicInputs(page, durationMs, seed, isBoss) {
  const actions = isBoss
    ? ['KeyA', 'KeyW', 'Space', 'KeyD', 'KeyF', 'KeyS']
    : ['KeyW', 'KeyD', 'KeyA', 'KeyS', 'Space', 'KeyF'];
  const stepMs = 360;
  const startMs = Date.now();
  let stepIdx = 0;

  while (Date.now() - startMs < durationMs - 250) {
    const code = actions[(stepIdx + seed) % actions.length];
    const holdMs = code === 'Space' || code === 'KeyF' ? 90 : 180;
    try {
      await page.keyboard.down(code);
      await new Promise((resolve) => setTimeout(resolve, holdMs));
      await page.keyboard.up(code);
      if (isBoss && stepIdx % 5 === 4) {
        await page.keyboard.press('KeyR');
      }
    } catch {
      break;
    }
    const elapsed = Date.now() - startMs;
    const remaining = durationMs - elapsed - 120;
    if (remaining <= 0) break;
    await new Promise((resolve) => setTimeout(resolve, Math.min(stepMs - holdMs, remaining)));
    stepIdx += 1;
  }
}

async function runGamePerf(page, baseUrl, opts, consoleErrors, pageErrors, networkErrors) {
  validateRegionAnchors();
  const tuning = JSON.parse(fs.readFileSync(TUNING_JSON_PATH, 'utf8'));
  const renderBudgets = tuning.renderBudgets;

  const targetUrl = `${baseUrl}/?seed=${opts.seed}`;
  const res = await page.goto(targetUrl, { waitUntil: 'networkidle' });
  if (!res || res.status() >= 400) {
    throw new Error(`Navigation to ${targetUrl} failed with status ${res ? res.status() : 'null'}`);
  }

  await page.waitForFunction(
    () => Boolean(globalThis.__ASHEN_GAME__ && globalThis.__ASHEN_GAME__.ready),
    {
      timeout: 120_000,
    },
  );

  const setupInfo = await page.evaluate(
    async ({ tier, hubAnchor }) => {
      const game = globalThis.__ASHEN_GAME__;
      game.commands.updateSettingsDraft({ qualityTier: tier });
      const applied = await game.commands.applySettings();
      if (!applied) {
        throw new Error(`Failed to apply qualityTier="${tier}".`);
      }
      const started = await game.commands.newJourney(true);
      if (!started) {
        throw new Error('Failed to start newJourney() for perf run.');
      }
      await game.setPlayerPosition(hubAnchor.pos, hubAnchor.yawRad);
      game.stepSimulationTicks(2);
      await game.waitForStreamingIdle();
      await new Promise((resolve) => {
        globalThis.requestAnimationFrame(() => {
          globalThis.requestAnimationFrame(() => resolve());
        });
      });
      const m = game.getMetrics();
      return {
        renderWidth: m.renderWidth,
        renderHeight: m.renderHeight,
        hardwareScalingLevel: m.hardwareScalingLevel,
        rendererInfo: m.rendererInfo,
      };
    },
    { tier: opts.tier, hubAnchor: GAME_ROUTE_ZONES[0] },
  );

  const expectedScale = opts.tier === 'low' ? 0.75 : 1;
  const expectedWidth = Math.round(1920 * expectedScale);
  const expectedHeight = Math.round(1080 * expectedScale);
  if (
    Math.abs(setupInfo.renderWidth - expectedWidth) > 4 ||
    Math.abs(setupInfo.renderHeight - expectedHeight) > 4
  ) {
    throw new Error(
      `Expected ${expectedWidth}x${expectedHeight} for tier=${opts.tier}, got ${setupInfo.renderWidth}x${setupInfo.renderHeight} (hardwareScalingLevel=${setupInfo.hardwareScalingLevel}).`,
    );
  }

  // Warmup in starting hub/village
  if (opts.warmupMs > 0) {
    await page.evaluate(
      async ({ warmupMs, hubAnchor }) => {
        const game = globalThis.__ASHEN_GAME__;
        await game.setPlayerPosition(hubAnchor.pos, hubAnchor.yawRad);
        await game.waitForStreamingIdle();
        const waitFrame = () =>
          new Promise((resolve) => {
            globalThis.requestAnimationFrame((ts) => resolve(ts));
          });
        const t0 = performance.now();
        while (performance.now() - t0 < warmupMs) {
          await waitFrame();
        }
      },
      { warmupMs: opts.warmupMs, hubAnchor: GAME_ROUTE_ZONES[0] },
    );
  }

  const allFrames = [];
  const allSim = [];
  const allDrawCalls = [];
  const allTris = [];
  const allParticles = [];
  let maxTexBytesOverall = 0;
  let lastHeapBytesOverall = null;
  let totalTicks = 0;
  let totalDroppedMs = 0;
  let totalLongTasks = 0;
  let hasLongTaskSupport = false;
  let totalElapsedActualMs = 0;
  let lastMetricsSnapshot = null;

  const zoneBreakdown = [];

  for (let zi = 0; zi < GAME_ROUTE_ZONES.length; zi += 1) {
    const zone = GAME_ROUTE_ZONES[zi];
    const segDurationMs = Math.max(500, Math.round(opts.durationMs * zone.weight));

    await page.evaluate(async (z) => {
      const game = globalThis.__ASHEN_GAME__;
      await game.setPlayerPosition(z.pos, z.yawRad);
      await game.waitForStreamingIdle();
      if (z.isBoss) {
        game.engageBossForTest();
      }
      await new Promise((resolve) => {
        globalThis.requestAnimationFrame(() => {
          globalThis.requestAnimationFrame(() => resolve());
        });
      });
    }, zone);

    const [segMeasure] = await Promise.all([
      page.evaluate(
        async ({ durationMs, zoneSpec }) => {
          const game = globalThis.__ASHEN_GAME__;
          const waitFrame = () =>
            new Promise((resolve) => {
              globalThis.requestAnimationFrame((ts) => resolve(ts));
            });

          const startSnap = game.getMetrics();
          const startLongTasks = startSnap.longTasks;
          const startTicks = startSnap.tickCount;
          const startDroppedMs = startSnap.droppedMs;

          const frameIntervals = [];
          const simTickSamples = [];
          const drawCallSamples = [];
          const triangleSamples = [];
          const particleSamples = [];
          let maxTexBytes = startSnap.estimatedTextureBytes;
          let lastHeapBytes = startSnap.jsHeapBytes;
          let lastSnap = startSnap;

          let prevTs = await waitFrame();
          const measureStart = performance.now();

          while (performance.now() - measureStart < durationMs) {
            const ts = await waitFrame();
            const dt = ts - prevTs;
            prevTs = ts;
            if (Number.isFinite(dt) && dt > 0) {
              frameIntervals.push(dt);
            }

            const uiSnap = game.getSnapshot();
            if (uiSnap.screen === 'death') {
              await game.commands.respawnAtShrine();
              await game.setPlayerPosition(zoneSpec.pos, zoneSpec.yawRad);
              if (zoneSpec.isBoss) {
                game.engageBossForTest();
              }
            }

            const m = game.getMetrics();
            lastSnap = m;
            simTickSamples.push(m.simTickMs);
            drawCallSamples.push(m.drawCalls);
            triangleSamples.push(m.visibleTriangles);
            particleSamples.push(m.activeParticles);
            if (m.estimatedTextureBytes > maxTexBytes) {
              maxTexBytes = m.estimatedTextureBytes;
            }
            if (m.jsHeapBytes !== null) {
              lastHeapBytes = m.jsHeapBytes;
            }
          }

          const elapsedActualMs = performance.now() - measureStart;
          return {
            elapsedActualMs,
            frameIntervals,
            simTickSamples,
            drawCallSamples,
            triangleSamples,
            particleSamples,
            maxTexBytes,
            lastHeapBytes,
            startLongTasks,
            endLongTasks: lastSnap.longTasks,
            ticksDuringWindow: Math.max(0, lastSnap.tickCount - startTicks),
            droppedMsDuringWindow: Math.max(0, lastSnap.droppedMs - startDroppedMs),
            lastSnap,
          };
        },
        { durationMs: segDurationMs, zoneSpec: zone },
      ),
      driveDeterministicInputs(page, segDurationMs, opts.seed + zi * 31, zone.isBoss),
    ]);

    const segSummary = summarizeSamples(segMeasure, renderBudgets, zone.isBoss);
    const segLongTasks =
      segMeasure.endLongTasks !== null && segMeasure.startLongTasks !== null
        ? Math.max(0, segMeasure.endLongTasks - segMeasure.startLongTasks)
        : null;
    if (segLongTasks !== null) {
      hasLongTaskSupport = true;
      totalLongTasks += segLongTasks;
    }

    zoneBreakdown.push({
      chunkId: zone.chunkId,
      isBoss: zone.isBoss,
      targetDurationMs: segDurationMs,
      elapsedActualMs: round(segMeasure.elapsedActualMs, 2),
      tickCount: segMeasure.ticksDuringWindow,
      droppedMs: round(segMeasure.droppedMsDuringWindow, 3),
      longTasks: segLongTasks,
      activeChunkIdEnd: segMeasure.lastSnap.activeChunkId,
      residentChunkIdsEnd: segMeasure.lastSnap.residentChunkIds,
      ...segSummary,
    });

    allFrames.push(...segMeasure.frameIntervals);
    allSim.push(...segMeasure.simTickSamples);
    allDrawCalls.push(...segMeasure.drawCallSamples);
    allTris.push(...segMeasure.triangleSamples);
    allParticles.push(...segMeasure.particleSamples);
    maxTexBytesOverall = Math.max(maxTexBytesOverall, segMeasure.maxTexBytes);
    if (segMeasure.lastHeapBytes !== null) {
      lastHeapBytesOverall = segMeasure.lastHeapBytes;
    }
    totalTicks += segMeasure.ticksDuringWindow;
    totalDroppedMs += segMeasure.droppedMsDuringWindow;
    totalElapsedActualMs += segMeasure.elapsedActualMs;
    lastMetricsSnapshot = segMeasure.lastSnap;
  }

  const overallSummary = summarizeSamples(
    {
      frameIntervals: allFrames,
      simTickSamples: allSim,
      drawCallSamples: allDrawCalls,
      triangleSamples: allTris,
      particleSamples: allParticles,
      maxTexBytes: maxTexBytesOverall,
    },
    renderBudgets,
    true,
  );

  const tierMaxTextureMiB =
    opts.tier === 'low' ? renderBudgets.lowMaxTextureMiB : renderBudgets.highMaxTextureMiB;
  const allZonesWithinRenderBudget =
    zoneBreakdown.every((z) => z.withinRenderBudget) &&
    overallSummary.estimatedTextureMiB <= tierMaxTextureMiB;

  const jsHeapMiB =
    lastHeapBytesOverall !== null ? round(lastHeapBytesOverall / (1024 * 1024), 3) : null;

  return {
    schemaVersion: 1,
    mode: 'game-5zone-perf',
    route: 'game',
    seed: opts.seed,
    tier: opts.tier,
    viewport: { width: 1920, height: 1080 },
    renderResolution: {
      width: setupInfo.renderWidth,
      height: setupInfo.renderHeight,
      hardwareScalingLevel: round(setupInfo.hardwareScalingLevel, 4),
    },
    warmupMs: opts.warmupMs,
    durationMs: opts.durationMs,
    elapsedActualMs: round(totalElapsedActualMs, 2),
    sampleCount: overallSummary.sampleCount,
    tickCount: totalTicks,
    droppedMs: round(totalDroppedMs, 3),
    avgFps: overallSummary.avgFps,
    avgFPS: overallSummary.avgFPS,
    avgFrameMs: overallSummary.avgFrameMs,
    p95FrameMs: overallSummary.p95FrameMs,
    p99FrameMs: overallSummary.p99FrameMs,
    missedFrames: overallSummary.missedFrames,
    simTickP95Ms: overallSummary.simTickP95Ms,
    drawCalls: overallSummary.drawCalls,
    visibleTriangles: overallSummary.visibleTriangles,
    activeParticles: overallSummary.activeParticles,
    drawCallsMax: overallSummary.drawCallsMax,
    visibleTrianglesMax: overallSummary.visibleTrianglesMax,
    activeParticlesMax: overallSummary.activeParticlesMax,
    estimatedTextureMiB: overallSummary.estimatedTextureMiB,
    tierMaxTextureMiB,
    allZonesWithinRenderBudget,
    jsHeapMiB,
    longTasks: hasLongTaskSupport ? totalLongTasks : null,
    consoleErrors: consoleErrors.length,
    pageErrors: pageErrors.length,
    networkErrors: networkErrors.length,
    consoleErrorMessages: consoleErrors,
    pageErrorMessages: pageErrors,
    networkErrorMessages: networkErrors,
    renderer: lastMetricsSnapshot?.rendererInfo?.renderer ?? setupInfo.rendererInfo.renderer,
    rendererInfo: lastMetricsSnapshot?.rendererInfo ?? setupInfo.rendererInfo,
    localHardware: LOCAL_HARDWARE_LABEL,
    hardwareTargetStatus: HARDWARE_TARGET_STATUS,
    zoneBreakdown,
    measuredAt: new Date().toISOString(),
  };
}

async function runLeakCycles(page, baseUrl, opts, consoleErrors, pageErrors, networkErrors) {
  validateRegionAnchors();
  const targetUrl = `${baseUrl}/?seed=${opts.seed}`;
  const res = await page.goto(targetUrl, { waitUntil: 'networkidle' });
  if (!res || res.status() >= 400) {
    throw new Error(`Navigation to ${targetUrl} failed with status ${res ? res.status() : 'null'}`);
  }

  await page.waitForFunction(
    () => Boolean(globalThis.__ASHEN_GAME__ && globalThis.__ASHEN_GAME__.ready),
    {
      timeout: 120_000,
    },
  );

  await page.evaluate(async (tier) => {
    const game = globalThis.__ASHEN_GAME__;
    game.commands.updateSettingsDraft({ qualityTier: tier });
    await game.commands.applySettings();
    const started = await game.commands.newJourney(true);
    if (!started) {
      throw new Error('Failed to start newJourney() for leak cycle test.');
    }
    await game.setPlayerPosition({ x: -1.8, y: 0, z: -4.2 }, 0.35);
    await game.waitForStreamingIdle();
    await new Promise((resolve) => {
      globalThis.requestAnimationFrame(() => {
        globalThis.requestAnimationFrame(() => resolve());
      });
    });
  }, opts.tier);

  const cyclePoints = [...GAME_ROUTE_ZONES, GAME_ROUTE_ZONES[0]];
  const cycleSnapshots = [];

  for (let cycle = 1; cycle <= opts.cycles; cycle += 1) {
    const snap = await page.evaluate(async (zones) => {
      const game = globalThis.__ASHEN_GAME__;
      for (const z of zones) {
        await game.setPlayerPosition(z.pos, z.yawRad);
        await game.waitForStreamingIdle();
        game.stepSimulationTicks(4);
        await new Promise((resolve) => {
          globalThis.requestAnimationFrame(() => {
            globalThis.requestAnimationFrame(() => resolve());
          });
        });
      }
      await game.waitForStreamingIdle();
      await new Promise((resolve) => {
        globalThis.requestAnimationFrame(() => {
          globalThis.requestAnimationFrame(() => resolve());
        });
      });
      const m = game.getMetrics();
      return {
        activeChunkId: m.activeChunkId,
        residentChunkIds: m.residentChunkIds,
        loadedChunkCount: m.loadedChunkCount,
        drawCalls: m.drawCalls,
        visibleTriangles: m.visibleTriangles,
        activeEnemyMeshes: m.activeEnemyMeshes,
        estimatedTextureBytes: m.estimatedTextureBytes,
        jsHeapBytes: m.jsHeapBytes,
        stepWorldCount: m.stepWorldCount,
        audioActiveVoices: m.audioActiveVoices,
      };
    }, cyclePoints);

    cycleSnapshots.push({
      cycle,
      ...snap,
      estimatedTextureMiB: round(snap.estimatedTextureBytes / (1024 * 1024), 4),
      jsHeapMiB: snap.jsHeapBytes !== null ? round(snap.jsHeapBytes / (1024 * 1024), 3) : null,
    });
  }

  const first = cycleSnapshots[0];
  const last = cycleSnapshots[cycleSnapshots.length - 1];
  const pctDelta = (a, b) =>
    a === 0 && b === 0 ? 0 : round((Math.abs(b - a) / Math.max(1, a)) * 100, 3);

  const deltasPct = {
    drawCalls: pctDelta(first.drawCalls, last.drawCalls),
    visibleTriangles: pctDelta(first.visibleTriangles, last.visibleTriangles),
    loadedChunkCount: pctDelta(first.loadedChunkCount, last.loadedChunkCount),
    activeEnemyMeshes: pctDelta(first.activeEnemyMeshes, last.activeEnemyMeshes),
    estimatedTextureBytes: pctDelta(first.estimatedTextureBytes, last.estimatedTextureBytes),
    jsHeapMiB:
      first.jsHeapMiB !== null && last.jsHeapMiB !== null
        ? pctDelta(first.jsHeapMiB, last.jsHeapMiB)
        : null,
  };

  const within5Pct =
    deltasPct.drawCalls <= 5 &&
    deltasPct.visibleTriangles <= 5 &&
    deltasPct.loadedChunkCount <= 5 &&
    deltasPct.activeEnemyMeshes <= 5 &&
    deltasPct.estimatedTextureBytes <= 5;

  return {
    schemaVersion: 1,
    mode: 'leak-cycles',
    seed: opts.seed,
    tier: opts.tier,
    cycles: opts.cycles,
    routePerCycle: cyclePoints.map((z) => z.chunkId),
    cycleSnapshots,
    cycle1VsFinalDeltaPct: deltasPct,
    within5Pct,
    consoleErrors: consoleErrors.length,
    pageErrors: pageErrors.length,
    networkErrors: networkErrors.length,
    consoleErrorMessages: consoleErrors,
    pageErrorMessages: pageErrors,
    networkErrorMessages: networkErrors,
    localHardware: LOCAL_HARDWARE_LABEL,
    hardwareTargetStatus: HARDWARE_TARGET_STATUS,
    measuredAt: new Date().toISOString(),
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(DIST_DIR)) {
    throw new Error(
      `Missing dist build at ${DIST_DIR}. Run "npm run build" before "npm run perf".`,
    );
  }

  let previewServer = null;
  let baseUrl = DEFAULT_PREVIEW_URL;
  if (!(await isServerReachable(DEFAULT_PREVIEW_URL))) {
    baseUrl = EPHEMERAL_PREVIEW_URL;
    previewServer = startEphemeralPreviewServer(EPHEMERAL_PORT);
    await waitForServer(baseUrl);
  }

  const browser = await chromium.launch({
    args: ['--enable-webgl', '--ignore-gpu-blocklist'],
  });

  const consoleErrors = [];
  const pageErrors = [];
  const networkErrors = [];

  try {
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    const page = await context.newPage();

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });
    page.on('requestfailed', (req) => {
      networkErrors.push(`${req.url()} (${req.failure()?.errorText ?? 'failed'})`);
    });
    page.on('response', (res) => {
      if (res.status() >= 400) {
        networkErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    let report;
    if (opts.mode === 'leak-cycles') {
      report = await runLeakCycles(page, baseUrl, opts, consoleErrors, pageErrors, networkErrors);
    } else if (opts.route === 'game') {
      report = await runGamePerf(page, baseUrl, opts, consoleErrors, pageErrors, networkErrors);
    } else {
      report = await runQaScenePerf(page, baseUrl, opts, consoleErrors, pageErrors, networkErrors);
    }

    const outAbsPath = path.resolve(process.cwd(), opts.out);
    fs.mkdirSync(path.dirname(outAbsPath), { recursive: true });
    fs.writeFileSync(outAbsPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

    if (opts.mode === 'leak-cycles') {
      console.log(
        `perf: wrote ${opts.out} (mode=leak-cycles, cycles=${opts.cycles}, within5Pct=${report.within5Pct}, drawCallsDelta=${report.cycle1VsFinalDeltaPct.drawCalls}%, trisDelta=${report.cycle1VsFinalDeltaPct.visibleTriangles}%, texDelta=${report.cycle1VsFinalDeltaPct.estimatedTextureBytes}%, errors=${consoleErrors.length + pageErrors.length + networkErrors.length})`,
      );
      if (!report.within5Pct) {
        throw new Error(
          `Resource leak check exceeded 5% delta: ${JSON.stringify(report.cycle1VsFinalDeltaPct)}`,
        );
      }
    } else {
      console.log(
        `perf: wrote ${opts.out} (route=${opts.route}, tier=${opts.tier}, seed=${opts.seed}, avgFps=${report.avgFps}, p95=${report.p95FrameMs}ms, p99=${report.p99FrameMs}ms, drawCalls=${report.drawCalls}, tris=${report.visibleTriangles}, particles=${report.activeParticles}, texMiB=${report.estimatedTextureMiB}, errors=${consoleErrors.length + pageErrors.length + networkErrors.length})`,
      );
    }

    if (consoleErrors.length > 0 || pageErrors.length > 0 || networkErrors.length > 0) {
      throw new Error(
        `Runtime errors during perf run: console=${consoleErrors.length}, page=${pageErrors.length}, network=${networkErrors.length}`,
      );
    }
  } finally {
    await browser.close();
    if (previewServer) {
      previewServer.kill('SIGTERM');
    }
  }
}

main().catch((err) => {
  console.error(`perf: FAILED — ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
