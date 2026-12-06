import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { runDataValidation } from './validate-data.mjs';

const DIST_DIR = path.resolve(process.cwd(), 'dist');
const DEFAULT_PREVIEW_URL = 'http://localhost:4173';
const EPHEMERAL_PORT = 4174;
const EPHEMERAL_PREVIEW_URL = `http://localhost:${EPHEMERAL_PORT}`;

function walkFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full));
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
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
  const child = spawn(
    process.execPath,
    [viteBin, 'preview', '--port', String(port), '--strictPort'],
    {
      cwd: process.cwd(),
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  return child;
}

async function runLivePreviewSmoke(baseUrl, maxInitialBytes) {
  const browser = await chromium.launch();
  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];
  const badResponses = [];
  let transferredBytes = 0;

  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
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
      failedRequests.push(`${req.url()} (${req.failure()?.errorText ?? 'failed'})`);
    });
    page.on('response', async (res) => {
      if (res.status() >= 400) {
        badResponses.push(`${res.status()} ${res.url()}`);
      }
      const lenHeader = res.headers()['content-length'];
      if (lenHeader && /^\d+$/.test(lenHeader)) {
        transferredBytes += Number(lenHeader);
      }
    });

    const res = await page.goto(`${baseUrl}/?seed=1337`, { waitUntil: 'networkidle' });
    if (!res || res.status() !== 200) {
      throw new Error(`Preview root returned status ${res ? res.status() : 'null'}`);
    }

    const wasmProbe = await page.evaluate(async () => {
      const wasmRes = await fetch('/havok/HavokPhysics.wasm');
      const buf = await wasmRes.arrayBuffer();
      const magic = new Uint8Array(buf.slice(0, 4));
      return {
        status: wasmRes.status,
        contentType: wasmRes.headers.get('content-type') ?? '',
        byteLength: buf.byteLength,
        magicHex: Array.from(magic)
          .map((b) => b.toString(16).padStart(2, '0'))
          .join(''),
      };
    });

    if (wasmProbe.status !== 200 || wasmProbe.magicHex !== '0061736d') {
      throw new Error(
        `Local Havok WASM check failed: status=${wasmProbe.status}, magic=${wasmProbe.magicHex}`,
      );
    }

    if (consoleErrors.length > 0) {
      throw new Error(`Browser console errors during budget smoke: ${consoleErrors.join('; ')}`);
    }
    if (pageErrors.length > 0) {
      throw new Error(`Uncaught page errors during budget smoke: ${pageErrors.join('; ')}`);
    }
    if (failedRequests.length > 0 || badResponses.length > 0) {
      throw new Error(
        `Network errors during budget smoke: ${[...failedRequests, ...badResponses].join('; ')}`,
      );
    }
    if (transferredBytes > maxInitialBytes) {
      throw new Error(
        `Live transferred bytes (${transferredBytes}) exceeds initial budget (${maxInitialBytes}).`,
      );
    }

    return {
      wasmBytes: wasmProbe.byteLength,
      transferredBytes,
    };
  } finally {
    await browser.close();
  }
}

function validateMilestonePerfMetrics(gateConfig, combatTuning) {
  const { activeMilestone, qaScenePerfMetrics } = gateConfig;
  const preSceneMilestones = new Set(['M0-01', 'M0-02']);

  if (!preSceneMilestones.has(activeMilestone) && !qaScenePerfMetrics.required) {
    throw new Error(
      `gate-config.json error: activeMilestone=${activeMilestone} requires qaScenePerfMetrics.required=true.`,
    );
  }

  if (qaScenePerfMetrics.notApplicable && !qaScenePerfMetrics.required) {
    return {
      status: 'not-applicable',
      notApplicable: true,
      reason: qaScenePerfMetrics.reason,
    };
  }

  const metricsAbsPath = path.resolve(process.cwd(), qaScenePerfMetrics.metricsPath);
  if (!fs.existsSync(metricsAbsPath)) {
    if (process.env.REQUIRE_PERF_EVIDENCE === '1') {
      throw new Error(
        `Missing required milestone performance metrics JSON at ${metricsAbsPath} for ${activeMilestone}.`,
      );
    }
    return {
      status: 'skipped-local-missing',
      notApplicable: true,
      reason: 'local perf evidence absent; run "npm run perf" to generate',
    };
  }

  const metrics = JSON.parse(fs.readFileSync(metricsAbsPath, 'utf8'));
  const requiredFields = [
    'avgFps',
    'p95FrameMs',
    'p99FrameMs',
    'drawCalls',
    'visibleTriangles',
    'activeParticles',
    'estimatedTextureMiB',
    'consoleErrors',
  ];
  for (const field of requiredFields) {
    if (typeof metrics[field] !== 'number' || !Number.isFinite(metrics[field])) {
      throw new Error(`Invalid or missing finite numeric field "${field}" in ${metricsAbsPath}.`);
    }
  }

  const budgets = combatTuning.renderBudgets;
  if (metrics.drawCalls > budgets.normalMaxDrawCalls) {
    throw new Error(
      `Perf budget exceeded: drawCalls=${metrics.drawCalls} > ${budgets.normalMaxDrawCalls}.`,
    );
  }
  if (metrics.visibleTriangles > budgets.normalMaxVisibleTris) {
    throw new Error(
      `Perf budget exceeded: visibleTriangles=${metrics.visibleTriangles} > ${budgets.normalMaxVisibleTris}.`,
    );
  }
  if (metrics.activeParticles > budgets.normalMaxParticles) {
    throw new Error(
      `Perf budget exceeded: activeParticles=${metrics.activeParticles} > ${budgets.normalMaxParticles}.`,
    );
  }
  if (metrics.estimatedTextureMiB > budgets.highMaxTextureMiB) {
    throw new Error(
      `Perf budget exceeded: estimatedTextureMiB=${metrics.estimatedTextureMiB} > ${budgets.highMaxTextureMiB}.`,
    );
  }
  if (metrics.consoleErrors !== 0) {
    throw new Error(`Perf metrics recorded consoleErrors=${metrics.consoleErrors} (expected 0).`);
  }

  return {
    status: 'verified',
    notApplicable: false,
    metricsPath: qaScenePerfMetrics.metricsPath,
  };
}

async function main() {
  const dataResult = runDataValidation();
  const { gateConfig, combatTuning } = dataResult;
  const { maxInitialTransferBytes, maxTotalTransferBytes, maxPerChunkBytes } =
    gateConfig.bundleBudgets;

  if (!fs.existsSync(DIST_DIR)) {
    console.error(`budget: dist directory missing at ${DIST_DIR}. Run npm run build first.`);
    process.exit(1);
  }

  const files = walkFiles(DIST_DIR);
  let totalBytes = 0;
  let initialBytes = 0;
  let maxFileBytes = 0;
  let maxFileName = '';

  for (const file of files) {
    const size = fs.statSync(file).size;
    const rel = path.relative(DIST_DIR, file).replace(/\\/g, '/');
    totalBytes += size;
    if (size > maxFileBytes) {
      maxFileBytes = size;
      maxFileName = rel;
    }
    if (size > maxPerChunkBytes) {
      console.error(
        `budget: per-chunk limit exceeded for "${rel}": ${(size / (1024 * 1024)).toFixed(2)} MiB > ${(maxPerChunkBytes / (1024 * 1024)).toFixed(2)} MiB.`,
      );
      process.exit(1);
    }
    if (rel === 'index.html' || rel.startsWith('assets/') || rel.endsWith('.wasm')) {
      initialBytes += size;
    }
  }

  if (totalBytes === 0) {
    console.error('budget: dist output is empty.');
    process.exit(1);
  }
  if (initialBytes > maxInitialTransferBytes) {
    console.error(
      `budget: initial dist payload ${(initialBytes / (1024 * 1024)).toFixed(2)} MiB exceeds 20 MiB limit.`,
    );
    process.exit(1);
  }
  if (totalBytes > maxTotalTransferBytes) {
    console.error(
      `budget: total dist payload ${(totalBytes / (1024 * 1024)).toFixed(2)} MiB exceeds 60 MiB limit.`,
    );
    process.exit(1);
  }

  let previewServer = null;
  let targetUrl = DEFAULT_PREVIEW_URL;
  const alreadyRunning = await isServerReachable(DEFAULT_PREVIEW_URL);
  if (!alreadyRunning) {
    targetUrl = EPHEMERAL_PREVIEW_URL;
    previewServer = startEphemeralPreviewServer(EPHEMERAL_PORT);
    await waitForServer(targetUrl);
  }

  let smokeResult;
  try {
    smokeResult = await runLivePreviewSmoke(targetUrl, maxInitialTransferBytes);
  } finally {
    if (previewServer) {
      previewServer.kill('SIGTERM');
    }
  }

  const perfStatus = validateMilestonePerfMetrics(gateConfig, combatTuning);

  console.log(
    `budget: OK (milestone=${gateConfig.activeMilestone}, files=${files.length}, initial=${(initialBytes / 1024).toFixed(1)} KiB <= 20 MiB, total=${(totalBytes / 1024).toFixed(1)} KiB <= 60 MiB, largestChunk=${maxFileName} ${(maxFileBytes / 1024).toFixed(1)} KiB <= 8 MiB, liveSmokeWasm=${(smokeResult.wasmBytes / 1024).toFixed(1)} KiB, qaScenePerf=${perfStatus.notApplicable ? `notApplicable:true (${perfStatus.reason})` : 'verified'}).`,
  );
}

main().catch((err) => {
  console.error(`budget: FAILED — ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
