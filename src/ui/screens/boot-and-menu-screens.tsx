import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from 'react';
import type { BootUiState, MainMenuUiState } from '../../game/rpg/game-session';
import { AshenCrownEmblem } from '../components/sample-ui';
import { PALETTE } from '../tokens/tokens';

export interface BootScreenProps {
  readonly boot: BootUiState;
  readonly onRetry?: () => void;
  readonly onReturnToMenu?: () => void;
}

const backdropWrapperStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 20,
  width: '100vw',
  height: '100vh',
  overflow: 'hidden',
  pointerEvents: 'auto',
  backgroundColor: PALETTE.ink950,
  color: PALETTE.bone100,
};

function MenuChapelBackdropSvg({ reducedMotion }: { readonly reducedMotion: boolean }) {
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
        opacity: reducedMotion ? 0.55 : 0.78,
        transition: 'opacity var(--ac-motion-screen) var(--ac-ease-enter)',
      }}
    >
      <defs>
        <radialGradient id="ac-menu-ember-glow" cx="70%" cy="55%" r="48%">
          <stop offset="0%" stopColor={PALETTE.ember500} stopOpacity="0.22" />
          <stop offset="50%" stopColor={PALETTE.veil500} stopOpacity="0.1" />
          <stop offset="100%" stopColor={PALETTE.ink950} stopOpacity="0" />
        </radialGradient>
        <linearGradient id="ac-menu-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={PALETTE.ink950} />
          <stop offset="56%" stopColor={PALETTE.iron900} />
          <stop offset="100%" stopColor={PALETTE.ink950} />
        </linearGradient>
      </defs>

      <rect width="1920" height="1080" fill="url(#ac-menu-sky)" />
      <rect width="1920" height="1080" fill="url(#ac-menu-ember-glow)" />

      {/* Distant ruined chapel ridge */}
      <path
        d="M0 780 L260 740 L480 760 L720 695 L960 735 L1120 530 L1200 370 L1265 510 L1390 450 L1445 640 L1690 695 L1920 675 L1920 1080 L0 1080 Z"
        fill={PALETTE.elevated850}
        fillOpacity="0.52"
      />

      {/* Midground gothic chapel arch & spire */}
      <path
        d="M1010 1080 L1010 520 Q1080 410 1150 520 L1150 1080 Z"
        fill={PALETTE.iron900}
        fillOpacity="0.78"
      />
      <path
        d="M1500 1080 L1500 455 L1580 420 L1580 1080 Z"
        fill={PALETTE.iron900}
        fillOpacity="0.86"
      />

      {/* Masked Ashen Knight silhouette standing before the shrine */}
      <g transform="translate(1285, 575)" opacity="0.92">
        {/* Tapered cloak */}
        <path d="M22 66 L-12 245 L58 245 L46 66 Z" fill={PALETTE.ink950} />
        {/* Layered armor torso & asymmetric broken left pauldron */}
        <path
          d="M6 72 L-10 88 L2 118 L24 128 L52 118 L58 84 L42 68 Z"
          fill={PALETTE.elevated850}
          stroke={PALETTE.ash700}
          strokeWidth="1.5"
        />
        {/* Masked helm with crown tines */}
        <path
          d="M17 34 L22 14 L29 26 L34 8 L39 26 L46 14 L50 36 L44 64 L22 64 Z"
          fill={PALETTE.iron900}
          stroke={PALETTE.bone100}
          strokeOpacity="0.4"
          strokeWidth="1.2"
        />
        {/* Longsword resting downward */}
        <path d="M58 102 L72 246" stroke={PALETTE.bone100} strokeOpacity="0.55" strokeWidth="2.5" />
        <path d="M48 106 L68 102" stroke={PALETTE.gold500} strokeWidth="2.5" />
      </g>

      {/* Shrine ember beacon */}
      <circle cx="1410" cy="760" r="6" fill={PALETTE.ember300} fillOpacity="0.88" />
      <circle cx="1410" cy="760" r="34" fill={PALETTE.ember500} fillOpacity="0.22" />

      {/* Foreground ruin ground */}
      <path
        d="M0 875 Q480 835 960 885 T1920 845 L1920 1080 L0 1080 Z"
        fill={PALETTE.ink950}
        fillOpacity="0.95"
      />
    </svg>
  );
}

export function BootScreen({ boot, onRetry, onReturnToMenu }: BootScreenProps) {
  const clampedPct = Math.max(0, Math.min(100, Math.round(boot.progressPct)));
  const isIndeterminate = clampedPct === 0 && !boot.error;

  return (
    <div
      style={{
        ...backdropWrapperStyle,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 'var(--ac-safe-margin)',
      }}
      data-testid="boot-screen"
    >
      <section
        className="ac-panel"
        aria-label="Preparing Ashen Crown"
        style={{
          width: '100%',
          maxWidth: '520px',
          maxHeight: 'calc(100vh - 2 * var(--ac-safe-margin))',
          overflowY: 'auto',
          padding: 'var(--ac-space-32)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 'var(--ac-space-16)',
          textAlign: 'center',
        }}
      >
        <AshenCrownEmblem size={64} />
        <h1 className="ac-serif-title" style={{ fontSize: 'clamp(30px, 3vw, 44px)' }}>
          ASHEN CROWN
        </h1>

        {boot.error ? (
          <div
            role="alert"
            style={{
              width: '100%',
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--ac-space-12)',
              padding: 'var(--ac-space-16)',
              backgroundColor: 'rgba(125, 36, 42, 0.24)',
              border: `1px solid ${PALETTE.blood600}`,
              borderLeft: `2px solid ${PALETTE.ember300}`,
              textAlign: 'left',
            }}
          >
            <h2 className="ac-serif-card" style={{ color: PALETTE.ember300 }}>
              {boot.error.title}
            </h2>
            <p style={{ margin: 0, fontSize: '15px', lineHeight: '22px', color: PALETTE.bone100 }}>
              {boot.error.message}
            </p>
            <details style={{ fontSize: '13px', color: PALETTE.muted400 }}>
              <summary style={{ cursor: 'pointer', color: PALETTE.bone100 }}>
                Technical detail
              </summary>
              <pre
                style={{
                  margin: '8px 0 0 0',
                  padding: '8px',
                  backgroundColor: PALETTE.ink950,
                  border: `1px solid ${PALETTE.ash700}`,
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  fontSize: '12px',
                  color: PALETTE.muted400,
                }}
              >
                {boot.error.technicalDetail}
              </pre>
            </details>
            <div style={{ display: 'flex', gap: 'var(--ac-space-12)', flexWrap: 'wrap' }}>
              {onRetry ? (
                <button
                  type="button"
                  className="ac-btn ac-btn--primary"
                  onClick={onRetry}
                  data-testid="boot-retry"
                >
                  Retry Initialization
                </button>
              ) : null}
              {onReturnToMenu ? (
                <button
                  type="button"
                  className="ac-btn"
                  onClick={onReturnToMenu}
                  data-testid="boot-back-menu"
                >
                  Return to Menu
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          <>
            <div
              role="progressbar"
              aria-label="Loading Ashen March"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={isIndeterminate ? undefined : clampedPct}
              style={{
                width: '100%',
                height: '12px',
                backgroundColor: PALETTE.ink950,
                border: `1px solid ${PALETTE.muted400}`,
                borderRadius: 'var(--ac-radius-sm)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${isIndeterminate ? 18 : clampedPct}%`,
                  height: '100%',
                  backgroundColor: PALETTE.ember500,
                  transition: 'width var(--ac-motion-panel) var(--ac-ease-enter)',
                }}
              />
            </div>

            <div
              style={{
                width: '100%',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 'var(--ac-space-12)',
                fontSize: '14px',
                lineHeight: '20px',
                color: PALETTE.muted400,
              }}
            >
              <span>{boot.taskLabel}</span>
              <span className="ac-tabular" style={{ color: PALETTE.bone100, fontWeight: 600 }}>
                {isIndeterminate ? 'Initializing...' : `${clampedPct}%`}
              </span>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

export interface MainMenuScreenProps {
  readonly mainMenu: MainMenuUiState;
  readonly reducedMotion: boolean;
  readonly onNewJourney: (confirmed?: boolean) => void;
  readonly onContinue: () => void;
  readonly onOpenSettings: () => void;
  readonly settingsButtonRef?: RefObject<HTMLButtonElement | null>;
}

export function MainMenuScreen({
  mainMenu,
  reducedMotion,
  onNewJourney,
  onContinue,
  onOpenSettings,
  settingsButtonRef,
}: MainMenuScreenProps) {
  const [overwriteDismissed, setOverwriteDismissed] = useState(false);
  const newGameBtnRef = useRef<HTMLButtonElement | null>(null);
  const cancelConfirmBtnRef = useRef<HTMLButtonElement | null>(null);
  const overwriteModalRef = useRef<HTMLDivElement | null>(null);

  const showOverwriteModal = mainMenu.confirmNewGameOverwrite && !overwriteDismissed;

  const handleCloseOverwrite = useCallback(() => {
    setOverwriteDismissed(true);
    queueMicrotask(() => {
      newGameBtnRef.current?.focus();
    });
  }, []);

  useEffect(() => {
    if (!showOverwriteModal) {
      return;
    }
    cancelConfirmBtnRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) {
        return;
      }
      if (document.querySelector('[data-testid="error-modal"]')) {
        return;
      }

      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        handleCloseOverwrite();
        return;
      }

      if (event.key === 'Tab') {
        const modalEl = overwriteModalRef.current;
        if (!modalEl) {
          return;
        }
        const focusables = [
          ...modalEl.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
          ),
        ].filter((el) => el.offsetParent !== null || el.getClientRects().length > 0);
        if (focusables.length === 0) {
          return;
        }
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        const active = document.activeElement;

        event.preventDefault();
        event.stopPropagation();
        if (event.shiftKey) {
          if (active === first || !modalEl.contains(active)) {
            last.focus();
          } else {
            const idx = active instanceof HTMLElement ? focusables.indexOf(active) : -1;
            const prev = idx > 0 ? focusables[idx - 1]! : last;
            prev.focus();
          }
        } else if (active === last || !modalEl.contains(active)) {
          first.focus();
        } else {
          const idx = active instanceof HTMLElement ? focusables.indexOf(active) : -1;
          const next = idx >= 0 && idx + 1 < focusables.length ? focusables[idx + 1]! : first;
          next.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [handleCloseOverwrite, showOverwriteModal]);

  const continueSummaryLabel =
    mainMenu.hasSave && mainMenu.saveSummary
      ? `${mainMenu.saveSummary.checkpointName} · Lv.${mainMenu.saveSummary.level} · ${mainMenu.saveSummary.regionName}`
      : (mainMenu.continueDisabledReason ?? 'No saved expedition found.');

  return (
    <div style={backdropWrapperStyle} data-testid="main-menu">
      <MenuChapelBackdropSvg reducedMotion={reducedMotion} />

      <div
        style={{
          position: 'relative',
          zIndex: 10,
          width: '100%',
          maxWidth: 'var(--ac-grid-max-width)',
          height: '100%',
          margin: '0 auto',
          padding: 'var(--ac-safe-margin)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-start',
        }}
      >
        <section
          className="ac-panel"
          aria-labelledby="ac-main-menu-title"
          style={{
            width: '100%',
            maxWidth: 'var(--ac-menu-max-width)',
            maxHeight: 'calc(100vh - 2 * var(--ac-safe-margin))',
            overflowY: 'auto',
            padding: 'var(--ac-space-24)',
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--ac-space-24)',
          }}
        >
          <header
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--ac-space-16)',
              paddingBottom: 'var(--ac-space-16)',
              borderBottom: `1px solid ${PALETTE.ash700}`,
            }}
          >
            <AshenCrownEmblem size={48} />
            <div>
              <p className="ac-hud-label" style={{ margin: '0 0 4px 0', color: PALETTE.ember300 }}>
                Ashen March
              </p>
              <h1
                id="ac-main-menu-title"
                className="ac-serif-title"
                style={{ fontSize: 'clamp(28px, 2.5vw, 38px)' }}
              >
                ASHEN CROWN
              </h1>
            </div>
          </header>

          {mainMenu.recoveredFromFallback ? (
            <div
              role="status"
              style={{
                padding: 'var(--ac-space-8) var(--ac-space-12)',
                backgroundColor: 'rgba(200, 117, 53, 0.14)',
                border: `1px solid ${PALETTE.ember500}`,
                borderLeft: `2px solid ${PALETTE.ember300}`,
                fontSize: '13px',
                lineHeight: '18px',
                color: PALETTE.bone100,
              }}
              data-testid="menu-fallback-warning"
            >
              Backup chronicle restored. The primary local save slot was damaged and skipped.
            </div>
          ) : null}

          <nav
            aria-label="Main Menu"
            style={{ display: 'flex', flexDirection: 'column', gap: 'var(--ac-space-12)' }}
          >
            <button
              ref={newGameBtnRef}
              type="button"
              className="ac-btn ac-btn--primary"
              onClick={() => {
                setOverwriteDismissed(false);
                onNewJourney(false);
              }}
              data-testid="menu-new-game"
            >
              <span>New journey</span>
              <span className="ac-hud-label" style={{ color: PALETTE.ember300 }}>
                Begin
              </span>
            </button>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--ac-space-4)' }}>
              <button
                type="button"
                className="ac-btn"
                aria-disabled={!mainMenu.hasSave}
                aria-describedby="ac-menu-continue-summary"
                onClick={() => {
                  if (mainMenu.hasSave) {
                    onContinue();
                  }
                }}
                data-testid="menu-continue"
              >
                <span>Continue</span>
                <span
                  className="ac-hud-label"
                  style={{ color: mainMenu.hasSave ? PALETTE.ember300 : PALETTE.muted400 }}
                >
                  {mainMenu.hasSave ? 'Resume' : 'Locked'}
                </span>
              </button>
              <p
                id="ac-menu-continue-summary"
                className="ac-tabular"
                style={{
                  margin: 0,
                  paddingLeft: 'var(--ac-space-4)',
                  fontSize: '13px',
                  lineHeight: '18px',
                  color: PALETTE.muted400,
                }}
              >
                {continueSummaryLabel}
              </p>
            </div>

            <button
              ref={settingsButtonRef}
              type="button"
              className="ac-btn"
              onClick={onOpenSettings}
              data-testid="menu-settings"
            >
              <span>Settings</span>
              <span className="ac-hud-label" style={{ color: PALETTE.muted400 }}>
                Graphics · Audio · Controls
              </span>
            </button>
          </nav>

          <footer
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--ac-space-8)',
              paddingTop: 'var(--ac-space-12)',
              borderTop: `1px solid ${PALETTE.ash700}`,
              fontSize: '13px',
              lineHeight: '18px',
              color: PALETTE.muted400,
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: 'var(--ac-space-8)',
              }}
            >
              <span className="ac-tabular">v0.1.0 · Vertical Slice</span>
              <span>Keyboard &amp; Mouse</span>
            </div>
            <span>Tab / Shift+Tab Navigate · Enter Activate · Esc Back</span>
          </footer>
        </section>
      </div>

      {showOverwriteModal ? (
        <div
          className="ac-modal-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              handleCloseOverwrite();
            }
          }}
        >
          <div
            ref={overwriteModalRef}
            className="ac-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ac-overwrite-title"
            data-testid="new-game-confirm-modal"
            style={{
              maxHeight: 'calc(100vh - 2 * var(--ac-safe-margin))',
              overflowY: 'auto',
            }}
          >
            <h2
              id="ac-overwrite-title"
              className="ac-serif-card"
              style={{ marginBottom: 'var(--ac-space-8)', color: PALETTE.ember300 }}
            >
              Overwrite Existing Expedition?
            </h2>
            <p
              style={{
                margin: '0 0 var(--ac-space-16) 0',
                fontSize: '15px',
                lineHeight: '22px',
                color: PALETTE.bone100,
              }}
            >
              Starting a new journey will replace your saved progress at{' '}
              <strong>{mainMenu.saveSummary?.checkpointName ?? 'the current checkpoint'}</strong>.
            </p>
            <div style={{ display: 'flex', gap: 'var(--ac-space-12)', justifyContent: 'flex-end' }}>
              <button
                ref={cancelConfirmBtnRef}
                type="button"
                className="ac-btn ac-btn--primary"
                onClick={handleCloseOverwrite}
                data-testid="new-game-cancel"
              >
                Cancel
              </button>
              <button
                type="button"
                className="ac-btn"
                style={{
                  borderColor: PALETTE.blood600,
                  backgroundColor: 'rgba(125, 36, 42, 0.35)',
                }}
                onClick={() => {
                  setOverwriteDismissed(false);
                  onNewJourney(true);
                }}
                data-testid="new-game-confirm"
              >
                Begin New Journey
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
