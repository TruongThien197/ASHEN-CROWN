export type QualityTierId = 'high' | 'low';

export interface QualityTierConfig {
  readonly id: QualityTierId;
  readonly label: string;
  readonly renderScale: 1 | 0.75;
  readonly shadowMapSize: 2048 | 1024;
  readonly aoEnabled: boolean;
  readonly bloomEnabled: boolean;
  readonly particleScale: 1 | 0.5;
  readonly maxTextureMiB: 512 | 256;
  readonly targetFps: 60 | 30;
  readonly antialias: boolean;
}

export const QUALITY_TIERS: Readonly<Record<QualityTierId, QualityTierConfig>> = {
  high: {
    id: 'high',
    label: 'High',
    renderScale: 1,
    shadowMapSize: 2048,
    aoEnabled: true,
    bloomEnabled: true,
    particleScale: 1,
    maxTextureMiB: 512,
    targetFps: 60,
    antialias: true,
  },
  low: {
    id: 'low',
    label: 'Low',
    renderScale: 0.75,
    shadowMapSize: 1024,
    aoEnabled: false,
    bloomEnabled: false,
    particleScale: 0.5,
    maxTextureMiB: 256,
    targetFps: 30,
    antialias: true,
  },
};

export function parseQualityTier(value: string | null | undefined): QualityTierId {
  if (value === 'low') {
    return 'low';
  }
  return 'high';
}

export function getQualityTierConfig(tier: QualityTierId): QualityTierConfig {
  return QUALITY_TIERS[tier];
}
