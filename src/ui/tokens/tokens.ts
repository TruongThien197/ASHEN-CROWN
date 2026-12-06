export const PALETTE = {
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
} as const;

export const SURFACE_ALPHA = {
  panelOpacity: 0.92,
  elevatedOpacity: 0.94,
  scrimOpacity: 0.86,
  disabledTextOpacity: 0.88,
  disabledBorderOpacity: 0.55,
  controlBorderOpacity: 0.62,
} as const;

export const TYPOGRAPHY = {
  fontSerif: 'Georgia, "Palatino Linotype", "Book Antiqua", Times, serif',
  fontSans:
    'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  scalePx: {
    title: { size: 48, lineHeight: 56 },
    section: { size: 30, lineHeight: 36 },
    card: { size: 20, lineHeight: 26 },
    body: { size: 16, lineHeight: 24 },
    hudLabel: { size: 14, lineHeight: 20 },
  },
} as const;

export const SPACING_PX = [4, 8, 12, 16, 24, 32, 48, 64] as const;

export const LAYOUT = {
  gridMaxWidthPx: 1440,
  gridGutterPx: 24,
  menuMaxWidthPx: 420,
  buttonMinHeightPx: 44,
  focusRingWidthPx: 2,
  focusRingOffsetPx: 2,
  hudMaxOcclusionRatio: 0.18,
  hudBarWidth1080pPx: {
    hp: 240,
    stamina: 200,
    resonance: 160,
  },
} as const;

export const MOTION_MS = {
  control: 90,
  panel: 160,
  modal: 210,
  screen: 300,
  reducedMotionMax: 80,
} as const;

export interface RgbaColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

/**
 * Parses #RGB, #RGBA, #RRGGBB, or #RRGGBBAA hex color strings into 0..255 RGB + 0..1 alpha.
 */
export function parseHexColor(hex: string): RgbaColor {
  const normalized = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]+$/.test(normalized)) {
    throw new Error(`Invalid hex color: "${hex}"`);
  }

  if (normalized.length === 3 || normalized.length === 4) {
    const rChar = normalized.charAt(0);
    const gChar = normalized.charAt(1);
    const bChar = normalized.charAt(2);
    const aChar = normalized.length === 4 ? normalized.charAt(3) : 'f';
    return {
      r: Number.parseInt(rChar + rChar, 16),
      g: Number.parseInt(gChar + gChar, 16),
      b: Number.parseInt(bChar + bChar, 16),
      a: Number.parseInt(aChar + aChar, 16) / 255,
    };
  }

  if (normalized.length === 6 || normalized.length === 8) {
    return {
      r: Number.parseInt(normalized.slice(0, 2), 16),
      g: Number.parseInt(normalized.slice(2, 4), 16),
      b: Number.parseInt(normalized.slice(4, 6), 16),
      a: normalized.length === 8 ? Number.parseInt(normalized.slice(6, 8), 16) / 255 : 1,
    };
  }

  throw new Error(`Unsupported hex color length: "${hex}"`);
}

function toHexByte(value: number): string {
  return Math.round(Math.max(0, Math.min(255, value)))
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
}

/**
 * Composites an opaque or translucent foreground hex color over an opaque background hex color.
 * Returns an opaque #RRGGBB string.
 */
export function compositeColorOver(fgHex: string, bgHex: string, alphaOverride?: number): string {
  const fg = parseHexColor(fgHex);
  const bg = parseHexColor(bgHex);
  const alpha = alphaOverride !== undefined ? Math.max(0, Math.min(1, alphaOverride)) : fg.a;
  const inv = 1 - alpha;

  const r = fg.r * alpha + bg.r * inv;
  const g = fg.g * alpha + bg.g * inv;
  const b = fg.b * alpha + bg.b * inv;

  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

function linearizeChannel(channel8Bit: number): number {
  const srgb = channel8Bit / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

/**
 * Computes WCAG 2.1 relative luminance in [0, 1] for an opaque (or alpha-parsed) hex color.
 */
export function computeRelativeLuminance(hex: string): number {
  const { r, g, b } = parseHexColor(hex);
  const rLin = linearizeChannel(r);
  const gLin = linearizeChannel(g);
  const bLin = linearizeChannel(b);
  return 0.2126 * rLin + 0.7152 * gLin + 0.0722 * bLin;
}

/**
 * Computes WCAG 2.1 contrast ratio (>= 1.0, up to 21.0) between foreground and background hex colors.
 * If hexBg has alpha < 1, it is composited over ink950 (#0A0C0E) first.
 * If hexFg has alpha < 1, it is composited over the resolved background before calculating contrast.
 */
export function computeContrastRatio(hexFg: string, hexBg: string): number {
  const bgParsed = parseHexColor(hexBg);
  const resolvedBg = bgParsed.a < 1 ? compositeColorOver(hexBg, PALETTE.ink950, bgParsed.a) : hexBg;

  const fgParsed = parseHexColor(hexFg);
  const resolvedFg = fgParsed.a < 1 ? compositeColorOver(hexFg, resolvedBg, fgParsed.a) : hexFg;

  const lFg = computeRelativeLuminance(resolvedFg);
  const lBg = computeRelativeLuminance(resolvedBg);
  const lighter = Math.max(lFg, lBg);
  const darker = Math.min(lFg, lBg);
  return (lighter + 0.05) / (darker + 0.05);
}

export interface ContrastAuditEntry {
  readonly id: string;
  readonly fg: string;
  readonly bg: string;
  readonly minRatio: number;
  readonly category: 'normal-text' | 'large-text-or-control';
}

export const COMPOSITED_SURFACES = {
  panelOverInk: compositeColorOver(PALETTE.iron900, PALETTE.ink950, SURFACE_ALPHA.panelOpacity),
  elevatedOverInk: compositeColorOver(
    PALETTE.elevated850,
    PALETTE.ink950,
    SURFACE_ALPHA.elevatedOpacity,
  ),
  disabledTextOverPanel: compositeColorOver(
    PALETTE.muted400,
    compositeColorOver(PALETTE.iron900, PALETTE.ink950, SURFACE_ALPHA.panelOpacity),
    SURFACE_ALPHA.disabledTextOpacity,
  ),
  controlBorderOverPanel: compositeColorOver(
    PALETTE.muted400,
    compositeColorOver(PALETTE.iron900, PALETTE.ink950, SURFACE_ALPHA.panelOpacity),
    SURFACE_ALPHA.controlBorderOpacity,
  ),
  disabledBorderOverPanel: compositeColorOver(
    PALETTE.muted400,
    compositeColorOver(PALETTE.iron900, PALETTE.ink950, SURFACE_ALPHA.panelOpacity),
    SURFACE_ALPHA.disabledBorderOpacity,
  ),
} as const;

export const CANONICAL_CONTRAST_PAIRS: readonly ContrastAuditEntry[] = [
  {
    id: 'bone-on-ink',
    fg: PALETTE.bone100,
    bg: PALETTE.ink950,
    minRatio: 4.5,
    category: 'normal-text',
  },
  {
    id: 'bone-on-panel',
    fg: PALETTE.bone100,
    bg: COMPOSITED_SURFACES.panelOverInk,
    minRatio: 4.5,
    category: 'normal-text',
  },
  {
    id: 'bone-on-elevated',
    fg: PALETTE.bone100,
    bg: COMPOSITED_SURFACES.elevatedOverInk,
    minRatio: 4.5,
    category: 'normal-text',
  },
  {
    id: 'muted-on-panel',
    fg: PALETTE.muted400,
    bg: COMPOSITED_SURFACES.panelOverInk,
    minRatio: 4.5,
    category: 'normal-text',
  },
  {
    id: 'muted-on-elevated',
    fg: PALETTE.muted400,
    bg: COMPOSITED_SURFACES.elevatedOverInk,
    minRatio: 4.5,
    category: 'normal-text',
  },
  {
    id: 'disabled-text-on-panel',
    fg: COMPOSITED_SURFACES.disabledTextOverPanel,
    bg: COMPOSITED_SURFACES.panelOverInk,
    minRatio: 4.5,
    category: 'normal-text',
  },
  {
    id: 'ember300-focus-on-panel',
    fg: PALETTE.ember300,
    bg: COMPOSITED_SURFACES.panelOverInk,
    minRatio: 4.5,
    category: 'normal-text',
  },
  {
    id: 'ember300-focus-on-elevated',
    fg: PALETTE.ember300,
    bg: COMPOSITED_SURFACES.elevatedOverInk,
    minRatio: 4.5,
    category: 'normal-text',
  },
  {
    id: 'ink950-on-ember500-badge',
    fg: PALETTE.ink950,
    bg: PALETTE.ember500,
    minRatio: 4.5,
    category: 'normal-text',
  },
  {
    id: 'bone-on-blood600-hp',
    fg: PALETTE.bone100,
    bg: PALETTE.blood600,
    minRatio: 4.5,
    category: 'normal-text',
  },
  {
    id: 'gold500-stamina-on-ink',
    fg: PALETTE.gold500,
    bg: PALETTE.ink950,
    minRatio: 3.0,
    category: 'large-text-or-control',
  },
  {
    id: 'veil500-resonance-on-ink',
    fg: PALETTE.veil500,
    bg: PALETTE.ink950,
    minRatio: 3.0,
    category: 'large-text-or-control',
  },
  {
    id: 'bone-outline-on-veil500',
    fg: PALETTE.bone100,
    bg: PALETTE.veil500,
    minRatio: 3.0,
    category: 'large-text-or-control',
  },
  {
    id: 'ember500-border-on-panel',
    fg: PALETTE.ember500,
    bg: COMPOSITED_SURFACES.panelOverInk,
    minRatio: 3.0,
    category: 'large-text-or-control',
  },
  {
    id: 'control-border-on-panel',
    fg: COMPOSITED_SURFACES.controlBorderOverPanel,
    bg: COMPOSITED_SURFACES.panelOverInk,
    minRatio: 3.0,
    category: 'large-text-or-control',
  },
  {
    id: 'ember300-focus-ring-on-ink',
    fg: PALETTE.ember300,
    bg: PALETTE.ink950,
    minRatio: 3.0,
    category: 'large-text-or-control',
  },
] as const;

export interface HudSampleData {
  readonly hp: number;
  readonly maxHp: number;
  readonly stamina: number;
  readonly maxStamina: number;
  readonly resonance: number;
  readonly maxResonance: number;
  readonly flaskCharges: number;
  readonly cinders: number;
  readonly objectiveTitle: string;
  readonly objectiveDetail: string;
  readonly interactTarget: string;
  readonly showNumericHud: boolean;
}

export const DEFAULT_HUD_SAMPLE_DATA: HudSampleData = {
  hp: 84,
  maxHp: 100,
  stamina: 72,
  maxStamina: 100,
  resonance: 60,
  maxResonance: 100,
  flaskCharges: 3,
  cinders: 42,
  objectiveTitle: 'Last Hearth',
  objectiveDetail: 'Speak with the Keeper beyond the ruined lane',
  interactTarget: 'Ember Shrine',
  showNumericHud: true,
};
