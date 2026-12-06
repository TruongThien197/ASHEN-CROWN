import { useEffect, useRef, type CSSProperties } from 'react';
import { PALETTE, type HudSampleData } from '../tokens/tokens';

export type { HudSampleData };

interface IconProps {
  readonly size?: number;
  readonly className?: string;
}

/**
 * Original Gothic Editorial emblem combining three split crown tines and a circular ember sigil.
 */
export function AshenCrownEmblem({ size = 44, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <circle cx="32" cy="36" r="20" stroke={PALETTE.ash700} strokeWidth="1.5" />
      <circle
        cx="32"
        cy="36"
        r="14"
        stroke={PALETTE.gold500}
        strokeWidth="1.25"
        strokeDasharray="3 3"
      />
      <path
        d="M15 39L19 20L27 30L32 10L37 30L45 20L49 39"
        stroke={PALETTE.bone100}
        strokeWidth="2"
        strokeLinejoin="miter"
      />
      <path d="M13 43H51" stroke={PALETTE.bone100} strokeWidth="1.75" />
      <path d="M18 47H46" stroke={PALETTE.ember500} strokeWidth="1.5" />
      <circle cx="32" cy="36" r="4.5" fill={PALETTE.ember500} stroke={PALETTE.ember300} />
    </svg>
  );
}

function FlaskSvgIcon({ size = 20 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M9 3H15M10 3V7.5L5.8 14.4C4.9 15.9 6 18 7.8 18H16.2C18 18 19.1 15.9 18.2 14.4L14 7.5V3"
        stroke={PALETTE.bone100}
        strokeWidth="1.75"
        strokeLinecap="square"
      />
      <path d="M7.5 14H16.5L15.4 16.5H8.6L7.5 14Z" fill={PALETTE.ember500} />
    </svg>
  );
}

function SwordSkillSvgIcon({ size = 20 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M18 4L10.5 11.5M18 4L16.5 9L10.5 11.5M18 4L13 5.5L10.5 11.5"
        stroke={PALETTE.ember300}
        strokeWidth="1.75"
      />
      <path d="M7 12L12 17M8.5 15.5L5 19" stroke={PALETTE.bone100} strokeWidth="1.75" />
    </svg>
  );
}

function ShieldSkillSvgIcon({ size = 20 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 3L19 6V11.5C19 15.8 15.9 19.4 12 21C8.1 19.4 5 15.8 5 11.5V6L12 3Z"
        stroke={PALETTE.bone100}
        strokeWidth="1.75"
      />
      <circle cx="12" cy="11.5" r="2.5" fill={PALETTE.veil500} stroke={PALETTE.bone100} />
    </svg>
  );
}

function CindersSigilSvgIcon({ size = 18 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 3L15.5 9.5L21 12L15.5 14.5L12 21L8.5 14.5L3 12L8.5 9.5L12 3Z"
        stroke={PALETTE.ember300}
        strokeWidth="1.6"
        fill={PALETTE.ember500}
        fillOpacity="0.35"
      />
      <circle cx="12" cy="12" r="2.2" fill={PALETTE.bone100} />
    </svg>
  );
}

function ObjectiveDiamondIcon({ size = 14 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M8 1.5L14.5 8L8 14.5L1.5 8L8 1.5Z"
        stroke={PALETTE.gold500}
        strokeWidth="1.5"
        fill={PALETTE.ember500}
        fillOpacity="0.4"
      />
    </svg>
  );
}

export interface MainMenuSamplePanelProps {
  readonly onNewJourney: () => void;
  readonly onOpenSettings: () => void;
  readonly onContinue?: () => void;
  readonly continueAvailable?: boolean;
  readonly continueReason?: string;
  readonly statusMessage?: string;
  readonly settingsButtonRef?: React.RefObject<HTMLButtonElement | null>;
}

const menuCardStyle: CSSProperties = {
  width: '100%',
  maxWidth: 'var(--ac-menu-max-width)',
  padding: 'var(--ac-space-24)',
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--ac-space-24)',
};

const menuHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 'var(--ac-space-16)',
  paddingBottom: 'var(--ac-space-16)',
  borderBottom: `1px solid ${PALETTE.ash700}`,
};

const menuNavStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--ac-space-12)',
};

const menuFooterStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--ac-space-8)',
  paddingTop: 'var(--ac-space-12)',
  borderTop: `1px solid ${PALETTE.ash700}`,
  fontSize: 'var(--ac-type-hud-size)',
  lineHeight: 'var(--ac-type-hud-line)',
  color: 'var(--ac-text-muted)',
};

export function MainMenuSamplePanel({
  onNewJourney,
  onOpenSettings,
  onContinue,
  continueAvailable = false,
  continueReason = 'Unavailable — no local save record in Slot A/B',
  statusMessage,
  settingsButtonRef,
}: MainMenuSamplePanelProps) {
  return (
    <section
      className="ac-panel"
      style={menuCardStyle}
      aria-labelledby="ac-menu-title"
      data-testid="sample-main-menu"
    >
      <header style={menuHeaderStyle}>
        <AshenCrownEmblem size={48} />
        <div>
          <p
            className="ac-hud-label"
            style={{ margin: '0 0 4px 0', color: 'var(--ac-text-accent)' }}
          >
            Ashen March · Vertical Slice
          </p>
          <h1
            id="ac-menu-title"
            className="ac-serif-title"
            style={{ fontSize: 'clamp(28px, 2.5vw, 38px)' }}
          >
            ASHEN CROWN
          </h1>
        </div>
      </header>

      <nav style={menuNavStyle} aria-label="Main Menu">
        <button
          type="button"
          className="ac-btn ac-btn--primary"
          onClick={onNewJourney}
          data-testid="menu-new-journey"
        >
          <span>New journey</span>
          <span className="ac-hud-label" style={{ color: 'var(--ac-text-accent)' }}>
            Enter
          </span>
        </button>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--ac-space-4)' }}>
          <button
            type="button"
            className="ac-btn"
            aria-disabled={!continueAvailable}
            aria-describedby="ac-continue-reason"
            onClick={() => {
              if (continueAvailable && onContinue) {
                onContinue();
              }
            }}
            data-testid="menu-continue"
          >
            <span>Continue</span>
            <span className="ac-hud-label" style={{ color: 'var(--ac-text-disabled)' }}>
              {continueAvailable ? 'Resume' : 'Locked'}
            </span>
          </button>
          <p
            id="ac-continue-reason"
            style={{
              margin: 0,
              paddingLeft: 'var(--ac-space-4)',
              fontSize: '13px',
              lineHeight: '18px',
              color: 'var(--ac-text-muted)',
            }}
          >
            {continueReason}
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
          <span className="ac-hud-label" style={{ color: 'var(--ac-text-muted)' }}>
            Audio · Motion
          </span>
        </button>
      </nav>

      {statusMessage ? (
        <div
          role="status"
          aria-live="polite"
          style={{
            padding: 'var(--ac-space-8) var(--ac-space-12)',
            backgroundColor: 'rgba(10, 12, 14, 0.72)',
            borderLeft: `2px solid ${PALETTE.ember300}`,
            fontSize: '14px',
            lineHeight: '20px',
            color: 'var(--ac-text-primary)',
          }}
        >
          {statusMessage}
        </div>
      ) : null}

      <footer style={menuFooterStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--ac-space-8)' }}>
          <span className="ac-tabular">Build v0.1.0 · M0 Style</span>
          <span>KBM Baseline</span>
        </div>
        <span>Navigate: Tab / Shift+Tab · Activate: Enter · Back: Esc</span>
      </footer>
    </section>
  );
}

export interface ReducedMotionToggleProps {
  readonly reducedMotion: boolean;
  readonly onToggle: () => void;
  readonly compact?: boolean;
}

export function ReducedMotionToggle({
  reducedMotion,
  onToggle,
  compact = false,
}: ReducedMotionToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={reducedMotion}
      className={`ac-btn ${compact ? 'ac-btn--compact' : ''} ${reducedMotion ? 'ac-btn--active' : ''}`}
      onClick={onToggle}
      data-testid="toggle-reduced-motion"
    >
      <span>Reduced Motion</span>
      <span
        className="ac-hud-label ac-tabular"
        style={{ color: reducedMotion ? 'var(--ac-text-accent)' : 'var(--ac-text-muted)' }}
      >
        {reducedMotion ? 'ON · <=80ms' : 'OFF'}
      </span>
    </button>
  );
}

export interface SampleSettingsModalProps {
  readonly open: boolean;
  readonly reducedMotion: boolean;
  readonly showNumericHud: boolean;
  readonly onToggleReducedMotion: () => void;
  readonly onToggleNumericHud: () => void;
  readonly onClose: () => void;
}

export function SampleSettingsModal({
  open,
  reducedMotion,
  showNumericHud,
  onToggleReducedMotion,
  onToggleNumericHud,
  onClose,
}: SampleSettingsModalProps) {
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (open) {
      closeRef.current?.focus();
    }
  }, [open]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="ac-modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="ac-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ac-settings-modal-title"
        data-testid="sample-settings-modal"
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 'var(--ac-space-16)',
            paddingBottom: 'var(--ac-space-12)',
            borderBottom: `1px solid ${PALETTE.ash700}`,
          }}
        >
          <h2 id="ac-settings-modal-title" className="ac-serif-card">
            Accessibility & Motion
          </h2>
          <button
            ref={closeRef}
            type="button"
            className="ac-btn ac-btn--compact"
            onClick={onClose}
            data-testid="settings-close"
          >
            Close [Esc]
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--ac-space-12)' }}>
          <ReducedMotionToggle reducedMotion={reducedMotion} onToggle={onToggleReducedMotion} />

          <button
            type="button"
            role="switch"
            aria-checked={showNumericHud}
            className={`ac-btn ${showNumericHud ? 'ac-btn--active' : ''}`}
            onClick={onToggleNumericHud}
            data-testid="toggle-hud-numbers"
          >
            <span>HUD Numeric Values</span>
            <span className="ac-hud-label ac-tabular">
              {showNumericHud ? 'VISIBLE' : 'COMPACT'}
            </span>
          </button>

          <p
            style={{
              margin: 'var(--ac-space-4) 0 0 0',
              fontSize: '14px',
              lineHeight: '20px',
              color: 'var(--ac-text-muted)',
            }}
          >
            Reduced Motion limits UI transitions to opacity changes &le;80ms and suppresses shake,
            parallax, and menu ember drift.
          </p>
        </div>
      </div>
    </div>
  );
}

export interface HudSampleOverlayProps {
  readonly data: HudSampleData;
  readonly onInteract?: () => void;
}

export function HudSampleOverlay({ data, onInteract }: HudSampleOverlayProps) {
  const hpPct = Math.max(0, Math.min(100, (data.hp / Math.max(1, data.maxHp)) * 100));
  const staPct = Math.max(0, Math.min(100, (data.stamina / Math.max(1, data.maxStamina)) * 100));
  const resPct = Math.max(
    0,
    Math.min(100, (data.resonance / Math.max(1, data.maxResonance)) * 100),
  );

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        padding: 'var(--ac-safe-margin)',
        pointerEvents: 'none',
        display: 'grid',
        gridTemplateColumns: '1fr auto',
        gridTemplateRows: 'auto 1fr auto',
        gap: 'var(--ac-space-16)',
      }}
      data-testid="sample-hud-overlay"
    >
      {/* Top-Left: HP (240px), Stamina (200px), Veil Resonance (160px) */}
      <div
        data-hud-box="status-bars"
        style={{
          gridColumn: '1',
          gridRow: '1',
          alignSelf: 'start',
          justifySelf: 'start',
          pointerEvents: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--ac-space-8)',
          padding: 'var(--ac-space-12)',
          backgroundColor: 'var(--ac-surface-panel)',
          border: `1px solid ${PALETTE.ash700}`,
          borderRadius: 'var(--ac-radius-sm)',
          boxShadow: 'var(--ac-shadow-panel)',
        }}
      >
        {/* HP Bar: 240px crimson #7D242A */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              width: 'var(--ac-hud-hp-width)',
              gap: 'var(--ac-space-8)',
            }}
          >
            <span className="ac-hud-label" style={{ color: PALETTE.bone100 }}>
              HP
            </span>
            {data.showNumericHud ? (
              <span
                className="ac-tabular"
                style={{ fontSize: '13px', lineHeight: '16px', color: PALETTE.bone100 }}
              >
                {data.hp} / {data.maxHp}
              </span>
            ) : null}
          </div>
          <div
            role="progressbar"
            aria-label="Health"
            aria-valuemin={0}
            aria-valuemax={data.maxHp}
            aria-valuenow={data.hp}
            style={{
              width: 'var(--ac-hud-hp-width)',
              height: '14px',
              backgroundColor: PALETTE.ink950,
              border: `1px solid ${PALETTE.muted400}`,
              borderRadius: 'var(--ac-radius-sm)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                width: `${hpPct}%`,
                height: '100%',
                backgroundColor: PALETTE.blood600,
                borderRight: hpPct > 0 && hpPct < 100 ? `1px solid ${PALETTE.bone100}` : 'none',
              }}
            />
          </div>
        </div>

        {/* Stamina Bar: 200px muted gold #9A7B43 */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              width: 'var(--ac-hud-stamina-width)',
              gap: 'var(--ac-space-8)',
            }}
          >
            <span className="ac-hud-label" style={{ color: PALETTE.muted400 }}>
              STA
            </span>
            {data.showNumericHud ? (
              <span
                className="ac-tabular"
                style={{ fontSize: '12px', lineHeight: '16px', color: PALETTE.bone100 }}
              >
                {data.stamina} / {data.maxStamina}
              </span>
            ) : null}
          </div>
          <div
            role="progressbar"
            aria-label="Stamina"
            aria-valuemin={0}
            aria-valuemax={data.maxStamina}
            aria-valuenow={data.stamina}
            style={{
              width: 'var(--ac-hud-stamina-width)',
              height: '10px',
              backgroundColor: PALETTE.ink950,
              border: `1px solid ${PALETTE.ash700}`,
              borderRadius: 'var(--ac-radius-sm)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                width: `${staPct}%`,
                height: '100%',
                backgroundColor: PALETTE.gold500,
              }}
            />
          </div>
        </div>

        {/* Veil Resonance Bar: 160px #46636A with bone #D7D1C3 outline */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              width: 'var(--ac-hud-resonance-width)',
              gap: 'var(--ac-space-8)',
            }}
          >
            <span className="ac-hud-label" style={{ color: PALETTE.bone100 }}>
              RES
            </span>
            {data.showNumericHud ? (
              <span
                className="ac-tabular"
                style={{ fontSize: '12px', lineHeight: '16px', color: PALETTE.bone100 }}
              >
                {data.resonance} / {data.maxResonance}
              </span>
            ) : null}
          </div>
          <div
            role="progressbar"
            aria-label="Veil Resonance"
            aria-valuemin={0}
            aria-valuemax={data.maxResonance}
            aria-valuenow={data.resonance}
            data-testid="hud-resonance-bar"
            style={{
              width: 'var(--ac-hud-resonance-width)',
              height: '10px',
              backgroundColor: PALETTE.ink950,
              border: `1px solid ${PALETTE.bone100}`,
              borderRadius: 'var(--ac-radius-sm)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                width: `${resPct}%`,
                height: '100%',
                backgroundColor: PALETTE.veil500,
              }}
            />
          </div>
        </div>
      </div>

      {/* Top-Right: Compact Objective */}
      <aside
        data-hud-box="objective"
        aria-label="Active Objective"
        style={{
          gridColumn: '2',
          gridRow: '1',
          alignSelf: 'start',
          justifySelf: 'end',
          maxWidth: '280px',
          padding: 'var(--ac-space-12)',
          backgroundColor: 'var(--ac-surface-panel)',
          border: `1px solid ${PALETTE.ash700}`,
          borderRight: `2px solid ${PALETTE.gold500}`,
          borderRadius: 'var(--ac-radius-sm)',
          boxShadow: 'var(--ac-shadow-panel)',
          pointerEvents: 'auto',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 'var(--ac-space-8)',
            marginBottom: '4px',
          }}
        >
          <span
            className="ac-hud-label"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              color: PALETTE.ember300,
            }}
          >
            <ObjectiveDiamondIcon />
            {data.objectiveTitle}
          </span>
          <span className="ac-hud-label" style={{ fontSize: '12px', color: PALETTE.muted400 }}>
            [J] Log
          </span>
        </div>
        <p
          style={{
            margin: 0,
            fontSize: '14px',
            lineHeight: '20px',
            color: PALETTE.bone100,
          }}
        >
          {data.objectiveDetail}
        </p>
      </aside>

      {/* Center-Lower Context Interact Prompt */}
      <div
        data-hud-box="interact"
        style={{
          gridColumn: '1 / -1',
          gridRow: '2',
          alignSelf: 'end',
          justifySelf: 'center',
          marginBottom: 'var(--ac-space-16)',
          pointerEvents: 'auto',
        }}
      >
        <button
          type="button"
          className="ac-btn ac-btn--compact"
          onClick={onInteract}
          data-testid="hud-interact-prompt"
          style={{
            backgroundColor: 'var(--ac-surface-panel)',
            borderColor: PALETTE.ember500,
          }}
        >
          <span className="ac-keycap">E</span>
          <span>Interact</span>
          <span style={{ color: PALETTE.muted400 }}>· {data.interactTarget}</span>
        </button>
      </div>

      {/* Bottom-Left: Flask R x3 + Skill 1 / 2 slots */}
      <div
        data-hud-box="abilities"
        style={{
          gridColumn: '1',
          gridRow: '3',
          alignSelf: 'end',
          justifySelf: 'start',
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 'var(--ac-space-8)',
          pointerEvents: 'auto',
        }}
      >
        <div
          className="ac-panel"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--ac-space-8)',
            padding: 'var(--ac-space-8) var(--ac-space-12)',
            minHeight: 'var(--ac-button-min-height)',
            borderColor: PALETTE.ember500,
          }}
          aria-label={`Ember Flask, ${data.flaskCharges} charges, hotkey R`}
        >
          <span className="ac-keycap">R</span>
          <FlaskSvgIcon />
          <span className="ac-tabular" style={{ fontWeight: 700, color: PALETTE.bone100 }}>
            &times;{data.flaskCharges}
          </span>
        </div>

        <div
          className="ac-panel"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--ac-space-8)',
            padding: 'var(--ac-space-8) var(--ac-space-12)',
            minHeight: 'var(--ac-button-min-height)',
          }}
          aria-label="Skill 1: Ashen Strike, 40 Resonance, hotkey 1"
        >
          <span className="ac-keycap">1</span>
          <SwordSkillSvgIcon />
          <div style={{ display: 'flex', flexDirection: 'column', lineHeight: '16px' }}>
            <span style={{ fontSize: '13px', fontWeight: 600, color: PALETTE.bone100 }}>
              Ashen Strike
            </span>
            <span className="ac-tabular" style={{ fontSize: '12px', color: PALETTE.muted400 }}>
              40 Res
            </span>
          </div>
        </div>

        <div
          className="ac-panel"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--ac-space-8)',
            padding: 'var(--ac-space-8) var(--ac-space-12)',
            minHeight: 'var(--ac-button-min-height)',
          }}
          aria-label="Skill 2: Ember Shield, 50 Resonance, hotkey 2"
        >
          <span className="ac-keycap">2</span>
          <ShieldSkillSvgIcon />
          <div style={{ display: 'flex', flexDirection: 'column', lineHeight: '16px' }}>
            <span style={{ fontSize: '13px', fontWeight: 600, color: PALETTE.bone100 }}>
              Ember Shield
            </span>
            <span className="ac-tabular" style={{ fontSize: '12px', color: PALETTE.muted400 }}>
              50 Res
            </span>
          </div>
        </div>
      </div>

      {/* Bottom-Right: Cinders Counter */}
      <div
        data-hud-box="cinders"
        className="ac-panel"
        style={{
          gridColumn: '2',
          gridRow: '3',
          alignSelf: 'end',
          justifySelf: 'end',
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--ac-space-8)',
          padding: 'var(--ac-space-8) var(--ac-space-16)',
          minHeight: 'var(--ac-button-min-height)',
          pointerEvents: 'auto',
        }}
        aria-label={`Cinders: ${data.cinders}`}
      >
        <CindersSigilSvgIcon />
        <span className="ac-hud-label" style={{ color: PALETTE.muted400 }}>
          Cinders
        </span>
        <span
          className="ac-tabular"
          style={{
            fontFamily: 'var(--ac-font-serif)',
            fontSize: '20px',
            lineHeight: '24px',
            fontWeight: 600,
            color: PALETTE.ember300,
          }}
        >
          {data.cinders}
        </span>
      </div>
    </div>
  );
}
