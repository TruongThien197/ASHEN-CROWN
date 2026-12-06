import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const DIST_DIR = path.resolve(process.cwd(), 'dist');
const DEFAULT_PREVIEW_URL = 'http://localhost:4173';
const EPHEMERAL_PORT = 4176;
const EPHEMERAL_PREVIEW_URL = `http://localhost:${EPHEMERAL_PORT}`;

const VIEWPORTS = [
  { name: '1920x1080', width: 1920, height: 1080 },
  { name: '1440x900', width: 1440, height: 900 },
  { name: '1280x720', width: 1280, height: 720 },
];

function parseArgs(argv) {
  const opts = {
    route: 'qa-scene',
    seed: 1337,
    tier: 'high',
    outDir: 'evidence/M0/M0-03/visual',
    settleTicks: 60,
  };

  for (const arg of argv) {
    if (!arg.startsWith('--')) continue;
    const eqIdx = arg.indexOf('=');
    const key = eqIdx === -1 ? arg.slice(2) : arg.slice(2, eqIdx);
    const val = eqIdx === -1 ? 'true' : arg.slice(eqIdx + 1);
    switch (key) {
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
      case 'out-dir':
        opts.outDir = val;
        break;
      case 'settle-ticks': {
        const parsed = Number(val);
        if (!Number.isFinite(parsed) || parsed < 1) {
          throw new Error(`Invalid --settle-ticks value: ${val}`);
        }
        opts.settleTicks = Math.trunc(parsed);
        break;
      }
      default:
        throw new Error(`Unknown CLI flag "--${key}".`);
    }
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

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(DIST_DIR)) {
    throw new Error(
      `Missing dist build at ${DIST_DIR}. Run "npm run build" before "npm run visual".`,
    );
  }

  const outAbsDir = path.resolve(process.cwd(), opts.outDir);
  fs.mkdirSync(outAbsDir, { recursive: true });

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

  const captures = [];

  try {
    for (const vp of VIEWPORTS) {
      const consoleErrors = [];
      const pageErrors = [];
      const networkErrors = [];

      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
      });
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

      const targetUrl = `${baseUrl}/?route=${encodeURIComponent(opts.route)}&seed=${opts.seed}&tier=${opts.tier}`;
      const res = await page.goto(targetUrl, { waitUntil: 'networkidle' });
      if (!res || res.status() >= 400) {
        throw new Error(
          `Navigation to ${targetUrl} failed with status ${res ? res.status() : 'null'}`,
        );
      }

      await page.waitForFunction(
        (minTicks) =>
          Boolean(
            globalThis.__ASHEN_QA__ &&
            globalThis.__ASHEN_QA__.ready &&
            globalThis.__ASHEN_QA__.tickCount >= minTicks,
          ),
        opts.settleTicks,
        { timeout: 30_000 },
      );

      const snapshot = await page.evaluate(() =>
        globalThis.__ASHEN_QA__.getInstrumentationSnapshot(),
      );
      const fileName = `${opts.route}-${vp.name}.png`;
      const pngPath = path.join(outAbsDir, fileName);
      await page.screenshot({ path: pngPath, fullPage: false });

      await context.close();

      if (consoleErrors.length > 0 || pageErrors.length > 0 || networkErrors.length > 0) {
        throw new Error(
          `Errors at ${vp.name}: console=${consoleErrors.join('; ')}, page=${pageErrors.join('; ')}, network=${networkErrors.join('; ')}`,
        );
      }

      captures.push({
        viewport: vp.name,
        width: vp.width,
        height: vp.height,
        file: fileName,
        tickCount: snapshot.tickCount,
        drawCalls: snapshot.metrics.drawCalls,
        visibleTriangles: snapshot.metrics.visibleTriangles,
        activeParticles: snapshot.metrics.activeParticles,
        estimatedTextureBytes: snapshot.metrics.estimatedTextureBytes,
        renderer: snapshot.renderer,
      });

      console.log(
        `visual: captured ${fileName} (ticks=${snapshot.tickCount}, drawCalls=${snapshot.metrics.drawCalls}, tris=${snapshot.metrics.visibleTriangles})`,
      );
    }

    const manifest = {
      schemaVersion: 1,
      route: opts.route,
      seed: opts.seed,
      tier: opts.tier,
      settleTicks: opts.settleTicks,
      captures,
      capturedAt: new Date().toISOString(),
    };
    fs.writeFileSync(
      path.join(outAbsDir, 'capture-manifest.json'),
      `${JSON.stringify(manifest, null, 2)}\n`,
      'utf8',
    );
  } finally {
    await browser.close();
    if (previewServer) {
      previewServer.kill('SIGTERM');
    }
  }
}

main().catch((err) => {
  console.error(`visual: FAILED — ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
