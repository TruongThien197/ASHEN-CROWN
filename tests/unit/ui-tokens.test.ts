import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SampleStyleScreen } from '../../src/ui/screens/sample-style-screen';
import {
  CANONICAL_CONTRAST_PAIRS,
  DEFAULT_HUD_SAMPLE_DATA,
  LAYOUT,
  MOTION_MS,
  PALETTE,
  SPACING_PX,
  TYPOGRAPHY,
  computeContrastRatio,
} from '../../src/ui/tokens/tokens';

describe('M0-06 Gothic Editorial UI Tokens & Accessibility Contracts', () => {
  it('matches the locked palette tokens from 02-ART-DIRECTION.md and 03-UI-UX-SPEC.md', () => {
    expect(PALETTE).toEqual({
      ink950: '#0A0C0E',
      iron900: '#15191C',
      elevated850: '#22282A',
      ash700: '#4C514F',
      bone100: '#D7D1C3',
      muted400: '#A5AAA7',
      ember500: '#C87535',
      ember300: '#E8A15F',
      blood600: '#7D242A',
      veil500: '#46636A',
      moss600: '#4E5D45',
      gold500: '#9A7B43',
    });
  });

  it('passes WCAG 2.1 contrast thresholds across all 16 canonical foreground/background pairs', () => {
    expect(CANONICAL_CONTRAST_PAIRS).toHaveLength(16);

    for (const pair of CANONICAL_CONTRAST_PAIRS) {
      const ratio = computeContrastRatio(pair.fg, pair.bg);
      const expectedMin = pair.category === 'normal-text' ? 4.5 : 3.0;
      expect(pair.minRatio).toBeGreaterThanOrEqual(expectedMin);
      expect(
        ratio,
        `Contrast pair "${pair.id}" (${pair.fg} on ${pair.bg}) measured ${ratio.toFixed(2)}:1 < ${pair.minRatio}:1`,
      ).toBeGreaterThanOrEqual(pair.minRatio);
    }
  });

  it('enforces typography, spacing, layout, motion, and zero external font CDN contracts', () => {
    expect(TYPOGRAPHY.fontSerif).toContain('Georgia');
    expect(TYPOGRAPHY.fontSans).toContain('system-ui');
    expect(SPACING_PX).toEqual([4, 8, 12, 16, 24, 32, 48, 64]);

    expect(LAYOUT.buttonMinHeightPx).toBeGreaterThanOrEqual(44);
    expect(LAYOUT.focusRingWidthPx).toBe(2);
    expect(LAYOUT.focusRingOffsetPx).toBe(2);
    expect(LAYOUT.hudMaxOcclusionRatio).toBeLessThanOrEqual(0.18);

    expect(MOTION_MS.reducedMotionMax).toBeLessThanOrEqual(80);
    expect(MOTION_MS.control).toBe(90);
    expect(MOTION_MS.panel).toBe(160);
    expect(MOTION_MS.modal).toBe(210);
    expect(MOTION_MS.screen).toBe(300);

    expect(DEFAULT_HUD_SAMPLE_DATA.maxHp).toBeGreaterThan(0);
    expect(DEFAULT_HUD_SAMPLE_DATA.flaskCharges).toBe(3);
    expect(typeof SampleStyleScreen).toBe('function');

    const cssPath = path.resolve(process.cwd(), 'src/ui/tokens/design-tokens.css');
    const cssText = fs.readFileSync(cssPath, 'utf8');
    expect(cssText).not.toMatch(/https?:\/\//i);
    expect(cssText).toContain('prefers-reduced-motion: reduce');
    expect(cssText).toContain('80ms');
  });
});
