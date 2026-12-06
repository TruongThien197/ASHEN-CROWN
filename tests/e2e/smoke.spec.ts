import { expect, test } from '@playwright/test';

const VIEWPORTS = [
  { name: '1920x1080', width: 1920, height: 1080 },
  { name: '1440x900', width: 1440, height: 900 },
  { name: '1280x720', width: 1280, height: 720 },
] as const;

for (const vp of VIEWPORTS) {
  test(`production preview boot shell and local Havok WASM at ${vp.name}`, async ({ page }) => {
    test.setTimeout(120_000);
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedResponses: string[] = [];
    const failedRequests: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    page.on('response', (response) => {
      if (response.status() >= 400) {
        failedResponses.push(`${response.status()} ${response.url()}`);
      }
    });

    page.on('requestfailed', (request) => {
      failedRequests.push(`${request.url()} (${request.failure()?.errorText ?? 'unknown'})`);
    });

    await page.setViewportSize({ width: vp.width, height: vp.height });

    // 1. Verify /?qa=scaffold preserves the M0-01 Foundation Scaffold contract
    const entryResponse = await page.goto('/?qa=scaffold', { waitUntil: 'networkidle' });
    expect(entryResponse).not.toBeNull();
    expect(entryResponse?.status()).toBe(200);

    const root = page.getByTestId('scaffold-root');
    await expect(root).toBeVisible();

    const heading = page.getByRole('heading', { name: 'ASHEN CROWN' });
    await expect(heading).toBeVisible();

    const subtitle = page.getByText('M0-01 Foundation Scaffold');
    await expect(subtitle).toBeVisible();

    const checkViewportOverflowAndClip = async () =>
      page.evaluate(() => {
        const docEl = document.documentElement;
        const horizontalOverflow = docEl.scrollWidth > window.innerWidth;
        const verticalOverflow = docEl.scrollHeight > window.innerHeight;

        const textSelectors = ['h1', 'p'];
        const clippedElements: string[] = [];
        for (const selector of textSelectors) {
          for (const el of document.querySelectorAll(selector)) {
            const rect = el.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) continue;
            if (
              rect.left < 0 ||
              rect.right > window.innerWidth ||
              rect.top < 0 ||
              rect.bottom > window.innerHeight
            ) {
              clippedElements.push(`${selector}:out-of-viewport`);
            }
            if (el.scrollWidth > el.clientWidth + 1) {
              clippedElements.push(`${selector}:horizontal-clip`);
            }
          }
        }

        return {
          horizontalOverflow,
          verticalOverflow,
          scrollWidth: docEl.scrollWidth,
          innerWidth: window.innerWidth,
          clippedElements,
        };
      });

    const scaffoldLayout = await checkViewportOverflowAndClip();
    expect(scaffoldLayout.horizontalOverflow).toBe(false);
    expect(scaffoldLayout.verticalOverflow).toBe(false);
    expect(scaffoldLayout.clippedElements).toEqual([]);

    // Verify local HavokPhysics.wasm asset is served cleanly with HTTP 200 and valid WASM header.
    const wasmProbe = await page.evaluate(async () => {
      const res = await fetch('/havok/HavokPhysics.wasm');
      const buf = await res.arrayBuffer();
      const magic = new Uint8Array(buf.slice(0, 4));
      return {
        status: res.status,
        contentType: res.headers.get('content-type') ?? '',
        byteLength: buf.byteLength,
        magicHex: Array.from(magic)
          .map((b) => b.toString(16).padStart(2, '0'))
          .join(''),
      };
    });

    expect(wasmProbe.status).toBe(200);
    expect(wasmProbe.contentType).toContain('application/wasm');
    expect(wasmProbe.byteLength).toBeGreaterThan(100_000);
    expect(wasmProbe.magicHex).toBe('0061736d'); // \0asm

    // 2. Verify '/' launches the full playable ASHEN CROWN game into main-menu with 0 overflow/errors
    const playResponse = await page.goto('/', { waitUntil: 'networkidle' });
    expect(playResponse).not.toBeNull();
    expect(playResponse?.status()).toBe(200);
    await page.waitForFunction(
      () => Boolean(window.__ASHEN_GAME__ && window.__ASHEN_GAME__.ready),
      {
        timeout: 90_000,
      },
    );
    await expect(page.getByTestId('main-menu')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'ASHEN CROWN' })).toBeVisible();

    const playLayout = await checkViewportOverflowAndClip();
    expect(playLayout.horizontalOverflow).toBe(false);
    expect(playLayout.verticalOverflow).toBe(false);
    expect(playLayout.clippedElements).toEqual([]);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(failedResponses).toEqual([]);
    expect(failedRequests).toEqual([]);
  });
}
