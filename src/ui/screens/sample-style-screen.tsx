import { useCallback, useEffect, useRef, useState } from 'react';
import '../tokens/design-tokens.css';
import { DEFAULT_HUD_SAMPLE_DATA, PALETTE, type HudSampleData } from '../tokens/tokens';
import {
  HudSampleOverlay,
  MainMenuSamplePanel,
  ReducedMotionToggle,
  SampleSettingsModal,
} from '../components/sample-ui';

export type SampleViewMode = 'menu' | 'hud';

export interface SampleStyleScreenProps {
  readonly initialMode?: SampleViewMode;
  readonly initialReducedMotion?: boolean;
}

function GothicBackdropSvg({ reducedMotion }: { readonly reducedMotion: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 1920 1080"
      preserveAspectRatio="xMidYMid slice"
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        opacity: reducedMotion ? 0.55 : 0.7,
        transition: 'opacity var(--ac-motion-screen) var(--ac-ease-enter)',
      }}
    >
      <defs>
        <radialGradient id="ac-ember-haze" cx="72%" cy="58%" r="48%">
          <stop offset="0%" stopColor={PALETTE.ember500} stopOpacity="0.16" />
          <stop offset="55%" stopColor={PALETTE.veil500} stopOpacity="0.08" />
          <stop offset="100%" stopColor={PALETTE.ink950} stopOpacity="0" />
        </radialGradient>
        <linearGradient id="ac-sky-band" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={PALETTE.ink950} />
          <stop offset="52%" stopColor={PALETTE.iron900} />
          <stop offset="100%" stopColor={PALETTE.ink950} />
        </linearGradient>
      </defs>

      <rect width="1920" height="1080" fill="url(#ac-sky-band)" />
      <rect width="1920" height="1080" fill="url(#ac-ember-haze)" />

      {/* Distant ruined chapel ridge (far value band) */}
      <path
        d="M0 780 L280 740 L460 760 L720 690 L940 730 L1140 520 L1210 380 L1260 510 L1380 460 L1430 640 L1660 700 L1920 670 L1920 1080 L0 1080 Z"
        fill={PALETTE.elevated850}
        fillOpacity="0.45"
      />

      {/* Midground broken archways */}
      <path
        d="M980 1080 L980 540 Q1050 430 1120 540 L1120 1080 Z"
        fill={PALETTE.iron900}
        fillOpacity="0.72"
      />
      <path
        d="M1480 1080 L1480 470 L1560 440 L1560 1080 Z"
        fill={PALETTE.iron900}
        fillOpacity="0.82"
      />

      {/* Subtle ember shrine beacon in midground */}
      <circle cx="1320" cy="720" r="5" fill={PALETTE.ember300} fillOpacity="0.8" />
      <circle cx="1320" cy="720" r="24" fill={PALETTE.ember500} fillOpacity="0.18" />

      {/* Foreground ground & ruin framing */}
      <path
        d="M0 870 Q480 830 960 885 T1920 845 L1920 1080 L0 1080 Z"
        fill={PALETTE.ink950}
        fillOpacity="0.92"
      />
    </svg>
  );
}

export function SampleStyleScreen({
  initialMode = 'menu',
  initialReducedMotion = false,
}: SampleStyleScreenProps) {
  const [viewMode, setViewMode] = useState<SampleViewMode>(initialMode);
  const [reducedMotion, setReducedMotion] = useState<boolean>(initialReducedMotion);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [hudData, setHudData] = useState<HudSampleData>(DEFAULT_HUD_SAMPLE_DATA);
  const [menuStatus, setMenuStatus] = useState<string>('');

  const settingsBtnRef = useRef<HTMLButtonElement | null>(null);
  const menuModeBtnRef = useRef<HTMLButtonElement | null>(null);

  const closeSettings = useCallback(() => {
    setSettingsOpen(false);
    queueMicrotask(() => {
      settingsBtnRef.current?.focus();
    });
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') {
        return;
      }
      if (settingsOpen) {
        event.preventDefault();
        closeSettings();
        return;
      }
      if (viewMode === 'hud') {
        event.preventDefault();
        setViewMode('menu');
        queueMicrotask(() => {
          menuModeBtnRef.current?.focus();
        });
        return;
      }
      if (menuStatus) {
        event.preventDefault();
        setMenuStatus('');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [closeSettings, menuStatus, settingsOpen, viewMode]);

  const handleToggleReducedMotion = useCallback(() => {
    setReducedMotion((prev) => !prev);
  }, []);

  const handleToggleNumericHud = useCallback(() => {
    setHudData((prev) => ({
      ...prev,
      showNumericHud: !prev.showNumericHud,
    }));
  }, []);

  const handleNewJourney = useCallback(() => {
    setMenuStatus('');
    setViewMode('hud');
  }, []);

  const handleInteract = useCallback(() => {
    setHudData((prev) => ({
      ...prev,
      hp: prev.maxHp,
      stamina: prev.maxStamina,
      flaskCharges: 3,
      interactTarget: 'Ember Shrine (Rested)',
    }));
  }, []);

  return (
    <div
      className="ac-root"
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
      data-testid="sample-style-screen"
    >
      <GothicBackdropSvg reducedMotion={reducedMotion} />

      {/* Top-center compact showcase bar (fits inside safe margin between HUD corners) */}
      <header
        aria-label="UI Style Showcase Controls"
        style={{
          position: 'fixed',
          top: 'var(--ac-safe-margin)',
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 30,
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          justifyContent: 'center',
          gap: 'var(--ac-space-8)',
          padding: 'var(--ac-space-4)',
          backgroundColor: 'var(--ac-surface-scrim)',
          border: `1px solid ${PALETTE.ash700}`,
          borderRadius: 'var(--ac-radius-md)',
          boxShadow: 'var(--ac-shadow-panel)',
          maxWidth: 'calc(100vw - 2 * var(--ac-safe-margin))',
        }}
      >
        <button
          ref={menuModeBtnRef}
          type="button"
          className={`ac-btn ac-btn--compact ${viewMode === 'menu' ? 'ac-btn--active' : ''}`}
          aria-pressed={viewMode === 'menu'}
          onClick={() => setViewMode('menu')}
          data-testid="mode-menu-preview"
        >
          Menu Preview
        </button>
        <button
          type="button"
          className={`ac-btn ac-btn--compact ${viewMode === 'hud' ? 'ac-btn--active' : ''}`}
          aria-pressed={viewMode === 'hud'}
          onClick={() => setViewMode('hud')}
          data-testid="mode-hud-preview"
        >
          HUD Preview
        </button>
        <ReducedMotionToggle
          reducedMotion={reducedMotion}
          onToggle={handleToggleReducedMotion}
          compact
        />
      </header>

      {/* Main content region */}
      <main
        style={{
          position: 'relative',
          zIndex: 10,
          width: '100%',
          height: '100%',
        }}
      >
        {viewMode === 'menu' ? (
          <div
            style={{
              width: '100%',
              maxWidth: 'var(--ac-grid-max-width)',
              height: '100%',
              margin: '0 auto',
              padding: 'var(--ac-safe-margin)',
              paddingTop: 'calc(var(--ac-safe-margin) + 64px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-start',
            }}
          >
            <MainMenuSamplePanel
              onNewJourney={handleNewJourney}
              onOpenSettings={() => setSettingsOpen(true)}
              continueAvailable={false}
              continueReason="Unavailable — no local save chronicle in Slot A/B"
              statusMessage={menuStatus}
              settingsButtonRef={settingsBtnRef}
            />
          </div>
        ) : (
          <HudSampleOverlay data={hudData} onInteract={handleInteract} />
        )}
      </main>

      <SampleSettingsModal
        open={settingsOpen}
        reducedMotion={reducedMotion}
        showNumericHud={hudData.showNumericHud}
        onToggleReducedMotion={handleToggleReducedMotion}
        onToggleNumericHud={handleToggleNumericHud}
        onClose={closeSettings}
      />
    </div>
  );
}
