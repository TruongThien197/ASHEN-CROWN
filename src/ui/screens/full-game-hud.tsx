import { useEffect, useState, type CSSProperties } from 'react';
import type { GameScreenId, HudUiState } from '../../game/rpg/game-session';
import { PALETTE } from '../tokens/tokens';

const OBJECTIVE_AUTO_COLLAPSE_MS = 6000;

export interface FullGameHudProps {
  readonly hud: HudUiState;
  readonly reducedMotion: boolean;
  readonly showNumericBoss?: boolean;
  readonly onToggleObjective?: () => void;
  readonly onOpenScreen?: (screen: GameScreenId) => void;
  readonly onUseItem?: (itemId: string) => void;
}

const srOnlyStyle: CSSProperties = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  padding: 0,
  margin: '-1px',
  overflow: 'hidden',
  clip: 'rect(0, 0, 0, 0)',
  whiteSpace: 'nowrap',
  border: 0,
};

export function FullGameHud({
  hud,
  reducedMotion,
  showNumericBoss = true,
  onToggleObjective,
  onOpenScreen,
  onUseItem,
}: FullGameHudProps) {
  const [collapsedForText, setCollapsedForText] = useState<string | null>(null);
  const [manualOverride, setManualOverride] = useState<{
    readonly text: string;
    readonly expanded: boolean;
  } | null>(null);

  useEffect(() => {
    if (!hud.objectiveExpanded) {
      return;
    }
    const timerId = window.setTimeout(() => {
      setCollapsedForText(hud.objectiveText);
    }, OBJECTIVE_AUTO_COLLAPSE_MS);
    return () => {
      window.clearTimeout(timerId);
    };
  }, [hud.objectiveExpanded, hud.objectiveText]);

  const hasManualForCurrentText = manualOverride?.text === hud.objectiveText;
  const isObjectiveExpanded = hasManualForCurrentText
    ? manualOverride.expanded
    : hud.objectiveExpanded && collapsedForText !== hud.objectiveText;

  const handleToggleObjective = () => {
    const nextExpanded = !isObjectiveExpanded;
    setManualOverride({ text: hud.objectiveText, expanded: nextExpanded });
    if (hud.objectiveExpanded !== nextExpanded) {
      onToggleObjective?.();
    }
  };

  const hpPct = Math.max(0, Math.min(100, (hud.hp / Math.max(1, hud.maxHp)) * 100));
  const hpTrailPct = Math.max(hpPct, Math.min(100, hud.hpTrailPct));
  const staPct = Math.max(0, Math.min(100, (hud.stamina / Math.max(1, hud.maxStamina)) * 100));
  const resPct = Math.max(0, Math.min(100, (hud.resonance / Math.max(1, hud.maxResonance)) * 100));

  const ashenStrikeUnlocked = hud.unlockedActiveSkills.includes('ashen-strike');
  const emberShieldUnlocked = hud.unlockedActiveSkills.includes('ember-shield');

  const bossActive = Boolean(hud.boss?.active);
  const interactBottom = bossActive
    ? 'calc(var(--ac-safe-margin) + 132px)'
    : 'calc(var(--ac-safe-margin) + 68px)';
  const onboardingBottom = bossActive
    ? 'calc(var(--ac-safe-margin) + 186px)'
    : 'calc(var(--ac-safe-margin) + 124px)';

  return (
    <div
      data-testid="game-hud"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10,
        pointerEvents: 'none',
        padding: 'var(--ac-safe-margin)',
      }}
    >
      {/* ARIA-live ONLY for discrete ariaAnnouncement (never per-frame HP/stamina) */}
      <div role="status" aria-live="polite" style={srOnlyStyle} data-testid="hud-aria-live">
        {hud.ariaAnnouncement ?? ''}
      </div>

      {/* Top-Left: HP (with damage trail), Stamina, Veil Resonance + Dedicated Ember Shield Badge */}
      <div
        style={{
          position: 'absolute',
          top: 'var(--ac-safe-margin)',
          left: 'var(--ac-safe-margin)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          gap: 'var(--ac-space-8)',
        }}
      >
        <div
          data-hud-box="status-bars"
          className="ac-panel"
          style={{
            padding: 'var(--ac-space-12)',
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--ac-space-8)',
            pointerEvents: 'auto',
          }}
        >
          {/* HP Bar (240px crimson + damage trail <=250ms) */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                width: 'var(--ac-hud-hp-width)',
              }}
            >
              <span className="ac-hud-label" style={{ color: PALETTE.bone100 }}>
                HP
              </span>
              <span className="ac-tabular" style={{ fontSize: '13px', color: PALETTE.bone100 }}>
                {Math.round(hud.hp)} / {hud.maxHp}
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="Health"
              aria-valuemin={0}
              aria-valuemax={hud.maxHp}
              aria-valuenow={Math.round(hud.hp)}
              style={{
                position: 'relative',
                width: 'var(--ac-hud-hp-width)',
                height: '14px',
                backgroundColor: PALETTE.ink950,
                border: `1px solid ${PALETTE.muted400}`,
                borderRadius: 'var(--ac-radius-sm)',
                overflow: 'hidden',
              }}
            >
              <div
                data-testid="hud-hp-trail"
                style={{
                  position: 'absolute',
                  inset: 0,
                  width: `${hpTrailPct}%`,
                  backgroundColor: PALETTE.ember500,
                  transition: reducedMotion ? 'none' : 'width 240ms ease-out',
                }}
              />
              <div
                style={{
                  position: 'relative',
                  width: `${hpPct}%`,
                  height: '100%',
                  backgroundColor: PALETTE.blood600,
                  borderRight: hpPct > 0 && hpPct < 100 ? `1px solid ${PALETTE.bone100}` : 'none',
                }}
              />
            </div>
          </div>

          {/* Stamina Bar (200px muted gold) */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                width: 'var(--ac-hud-stamina-width)',
              }}
            >
              <span className="ac-hud-label" style={{ color: PALETTE.muted400 }}>
                STA
              </span>
              <span className="ac-tabular" style={{ fontSize: '12px', color: PALETTE.bone100 }}>
                {Math.round(hud.stamina)} / {hud.maxStamina}
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="Stamina"
              aria-valuemin={0}
              aria-valuemax={hud.maxStamina}
              aria-valuenow={Math.round(hud.stamina)}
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
                style={{ width: `${staPct}%`, height: '100%', backgroundColor: PALETTE.gold500 }}
              />
            </div>
          </div>

          {/* Veil Resonance Bar (160px #46636A with bone outline) */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                width: 'var(--ac-hud-resonance-width)',
              }}
            >
              <span className="ac-hud-label" style={{ color: PALETTE.bone100 }}>
                RES
              </span>
              <span className="ac-tabular" style={{ fontSize: '12px', color: PALETTE.bone100 }}>
                {Math.round(hud.resonance)} / {hud.maxResonance}
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="Veil Resonance"
              aria-valuemin={0}
              aria-valuemax={hud.maxResonance}
              aria-valuenow={Math.round(hud.resonance)}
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
                style={{ width: `${resPct}%`, height: '100%', backgroundColor: PALETTE.veil500 }}
              />
            </div>
          </div>
        </div>

        {/* Dedicated Ember Shield Active Buff Badge */}
        {hud.emberShieldActive ? (
          <div
            data-testid="hud-ember-shield-badge"
            className="ac-panel ac-tabular"
            style={{
              padding: '6px 12px',
              borderColor: PALETTE.veil500,
              borderLeft: `2px solid ${PALETTE.ember300}`,
              fontSize: '12px',
              lineHeight: '16px',
              letterSpacing: '0.04em',
              textTransform: 'uppercase',
              color: PALETTE.bone100,
            }}
          >
            Ember Shield · {hud.emberShieldAbsorb} Absorb
          </div>
        ) : null}
      </div>

      {/* Top-Center: Lock-On Target Bar (only when locked) */}
      {hud.lockOnTarget ? (
        <aside
          data-testid="hud-lock-on"
          className="ac-panel"
          aria-label={`Locked Target: ${hud.lockOnTarget.label}`}
          style={{
            position: 'absolute',
            top: 'var(--ac-safe-margin)',
            left: '50%',
            transform: 'translateX(-50%)',
            width: 'min(280px, calc(100vw - 600px))',
            padding: 'var(--ac-space-8) var(--ac-space-12)',
            display: 'flex',
            flexDirection: 'column',
            gap: '5px',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <strong className="ac-hud-label" style={{ color: PALETTE.bone100 }}>
              {hud.lockOnTarget.label}
            </strong>
            <span className="ac-tabular" style={{ fontSize: '12px', color: PALETTE.muted400 }}>
              {hud.lockOnTarget.distanceM.toFixed(1)}m
            </span>
          </div>
          {hud.lockOnTarget.unblockable || hud.lockOnTarget.staggered ? (
            <div className="ac-hud-label" style={{ fontSize: '11px', color: PALETTE.ember300 }}>
              {hud.lockOnTarget.unblockable ? '▲ UNBLOCKABLE — DODGE' : '◆ STAGGERED — RIPOSTE'}
            </div>
          ) : null}
          <div
            style={{
              width: '100%',
              height: '7px',
              backgroundColor: PALETTE.ink950,
              border: `1px solid ${PALETTE.ash700}`,
            }}
          >
            <div
              style={{
                width: `${Math.max(0, Math.min(100, (hud.lockOnTarget.hp / Math.max(1, hud.lockOnTarget.maxHp)) * 100))}%`,
                height: '100%',
                backgroundColor: PALETTE.blood600,
              }}
            />
          </div>
          <div
            style={{
              width: '100%',
              height: '4px',
              backgroundColor: PALETTE.ink950,
              border: `1px solid ${PALETTE.ash700}`,
            }}
          >
            <div
              style={{
                width: `${Math.max(0, Math.min(100, (hud.lockOnTarget.poise / Math.max(1, hud.lockOnTarget.maxPoise)) * 100))}%`,
                height: '100%',
                backgroundColor: PALETTE.gold500,
              }}
            />
          </div>
        </aside>
      ) : null}

      {/* Top-Right: Collapsible Objective + [J] / [M] / [Esc] Shortcuts */}
      <aside
        data-hud-box="objective"
        data-testid="hud-objective"
        aria-label="Active Objective"
        className="ac-panel"
        style={{
          position: 'absolute',
          top: 'var(--ac-safe-margin)',
          right: 'var(--ac-safe-margin)',
          maxWidth: '280px',
          padding: 'var(--ac-space-12)',
          borderRight: `2px solid ${PALETTE.gold500}`,
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
          pointerEvents: 'auto',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <span className="ac-hud-label" style={{ color: PALETTE.ember300 }}>
            {hud.activeChunkName}
          </span>
          <button
            type="button"
            className="ac-btn ac-btn--compact"
            style={{ minHeight: '44px', padding: '6px 10px', fontSize: '11px' }}
            onClick={handleToggleObjective}
            data-testid="hud-objective-toggle"
          >
            {isObjectiveExpanded ? 'Collapse' : 'Objective'}
          </button>
        </div>

        {isObjectiveExpanded ? (
          <p style={{ margin: 0, fontSize: '13px', lineHeight: '18px', color: PALETTE.bone100 }}>
            {hud.objectiveText}
          </p>
        ) : null}

        <div
          style={{
            display: 'flex',
            gap: '6px',
            flexWrap: 'wrap',
            fontSize: '11px',
            color: PALETTE.muted400,
          }}
        >
          <button
            type="button"
            className="ac-btn ac-btn--compact"
            style={{ minHeight: '44px', padding: '6px 8px', fontSize: '11px' }}
            onClick={() => onOpenScreen?.('quests')}
            data-testid="hud-open-quests"
          >
            [J] Quests
          </button>
          <button
            type="button"
            className="ac-btn ac-btn--compact"
            style={{ minHeight: '44px', padding: '6px 8px', fontSize: '11px' }}
            onClick={() => onOpenScreen?.('map')}
            data-testid="hud-open-map"
          >
            [M] Map
          </button>
          <button
            type="button"
            className="ac-btn ac-btn--compact"
            style={{ minHeight: '44px', padding: '6px 8px', fontSize: '11px' }}
            onClick={() => onOpenScreen?.('pause')}
            data-testid="hud-open-pause"
          >
            [Esc] Pause
          </button>
        </div>
      </aside>

      {/* Non-Blocking Onboarding Prompt */}
      {hud.onboardingPrompt?.visible && hud.onboardingPrompt.prompt ? (
        <div
          data-testid="hud-onboarding-prompt"
          className="ac-panel"
          style={{
            position: 'absolute',
            bottom: onboardingBottom,
            left: '50%',
            transform: 'translateX(-50%)',
            maxWidth: 'min(480px, calc(100vw - 2 * var(--ac-safe-margin)))',
            padding: 'var(--ac-space-8) var(--ac-space-16)',
            borderColor: PALETTE.gold500,
            borderLeft: `2px solid ${PALETTE.ember300}`,
            textAlign: 'center',
          }}
        >
          <div className="ac-hud-label" style={{ fontSize: '12px', color: PALETTE.ember300 }}>
            {hud.onboardingPrompt.prompt.title}
          </div>
          <div style={{ fontSize: '13px', lineHeight: '18px', color: PALETTE.bone100 }}>
            {hud.onboardingPrompt.prompt.message}
          </div>
          <div style={{ fontSize: '12px', color: PALETTE.muted400, marginTop: '2px' }}>
            {hud.onboardingPrompt.prompt.controlsHint}
          </div>
        </div>
      ) : null}

      {/* Strictly Proximity-Only Context [E] Interact Prompt */}
      {hud.interactPrompt ? (
        <div
          data-hud-box="interact"
          data-testid="hud-interact-prompt"
          className="ac-panel"
          style={{
            position: 'absolute',
            bottom: interactBottom,
            left: '50%',
            transform: 'translateX(-50%)',
            padding: 'var(--ac-space-8) var(--ac-space-16)',
            borderColor: PALETTE.ember500,
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--ac-space-8)',
          }}
        >
          <span className="ac-keycap">E</span>
          <span style={{ fontSize: '14px', color: PALETTE.bone100 }}>{hud.interactPrompt}</span>
        </div>
      ) : null}

      {/* Boss Bar across Lower Center (excluded from 18% HUD occlusion rule) */}
      {hud.boss?.active ? (
        <section
          data-testid="hud-boss-bar"
          aria-label={`Boss: ${hud.boss.name}`}
          className="ac-panel"
          style={{
            position: 'absolute',
            bottom: 'calc(var(--ac-safe-margin) + 64px)',
            left: '50%',
            transform: 'translateX(-50%)',
            width: 'min(560px, calc(100vw - 2 * var(--ac-safe-margin)))',
            padding: 'var(--ac-space-8) var(--ac-space-16)',
            borderColor: PALETTE.blood600,
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <strong
                className="ac-serif-card"
                style={{
                  fontSize: '17px',
                  color: PALETTE.bone100,
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                }}
              >
                {hud.boss.name}
              </strong>
              <span className="ac-hud-label" style={{ fontSize: '12px', color: PALETTE.ember300 }}>
                Phase {hud.boss.phase}
                {hud.boss.staggered ? ' · STAGGERED' : ''}
              </span>
            </div>
            {showNumericBoss ? (
              <span className="ac-tabular" style={{ fontSize: '13px', color: PALETTE.bone100 }}>
                {Math.round(hud.boss.hp)} / {hud.boss.maxHp}
              </span>
            ) : null}
          </div>

          <div
            role="progressbar"
            aria-label={`${hud.boss.name} Health`}
            aria-valuemin={0}
            aria-valuemax={hud.boss.maxHp}
            aria-valuenow={Math.round(hud.boss.hp)}
            style={{
              position: 'relative',
              width: '100%',
              height: '14px',
              backgroundColor: PALETTE.ink950,
              border: `1px solid ${PALETTE.bone100}`,
              borderRadius: 'var(--ac-radius-sm)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                width: `${Math.max(0, Math.min(100, (hud.boss.hp / Math.max(1, hud.boss.maxHp)) * 100))}%`,
                height: '100%',
                backgroundColor: PALETTE.blood600,
              }}
            />
            {/* Phase Threshold Markers: 30% & 65% */}
            {hud.boss.phaseThresholdsPct.map((pct) => (
              <div
                key={pct}
                aria-hidden="true"
                data-testid={`boss-marker-${pct}`}
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: `${pct}%`,
                  width: '2px',
                  backgroundColor: PALETTE.bone100,
                }}
              />
            ))}
          </div>
          <div
            className="ac-tabular"
            style={{
              position: 'relative',
              height: '14px',
              fontSize: '11px',
              color: PALETTE.muted400,
            }}
          >
            <span style={{ position: 'absolute', left: '30%', transform: 'translateX(-50%)' }}>
              30%
            </span>
            <span style={{ position: 'absolute', left: '65%', transform: 'translateX(-50%)' }}>
              65%
            </span>
          </div>
        </section>
      ) : null}

      {/* Bottom-Left: Flask [R], Ash Balm [B], Skill [1], Skill [2] */}
      <div
        data-hud-box="abilities"
        style={{
          position: 'absolute',
          bottom: 'var(--ac-safe-margin)',
          left: 'var(--ac-safe-margin)',
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 'var(--ac-space-8)',
          pointerEvents: 'auto',
        }}
      >
        <button
          type="button"
          className="ac-btn ac-btn--compact"
          aria-disabled={hud.flaskCharges <= 0}
          onClick={() => {
            if (hud.flaskCharges > 0) {
              onUseItem?.('flask-ember');
            }
          }}
          data-testid="hud-flask-slot"
        >
          <span className="ac-keycap">R</span>
          <span>Flask</span>
          <span className="ac-tabular" style={{ color: PALETTE.ember300 }}>
            &times;{hud.flaskCharges}
          </span>
        </button>

        <button
          type="button"
          className="ac-btn ac-btn--compact"
          aria-disabled={hud.balmCount <= 0}
          onClick={() => {
            if (hud.balmCount > 0) {
              onUseItem?.('balm-ash');
            }
          }}
          data-testid="hud-balm-slot"
        >
          <span className="ac-keycap">B</span>
          <span>Balm</span>
          <span className="ac-tabular" style={{ color: PALETTE.muted400 }}>
            &times;{hud.balmCount}
          </span>
        </button>

        <div
          className="ac-panel"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '6px 10px',
            minHeight: 'var(--ac-button-min-height)',
            borderColor: ashenStrikeUnlocked ? PALETTE.ember500 : PALETTE.ash700,
            borderStyle: ashenStrikeUnlocked ? 'solid' : 'dashed',
          }}
          data-testid="hud-skill-1"
        >
          <span className="ac-keycap">1</span>
          <div style={{ display: 'flex', flexDirection: 'column', lineHeight: '15px' }}>
            <span style={{ fontSize: '12px', fontWeight: 600, color: PALETTE.bone100 }}>
              Ashen Strike
            </span>
            <span className="ac-tabular" style={{ fontSize: '11px', color: PALETTE.muted400 }}>
              {ashenStrikeUnlocked ? '40 Res' : 'Locked'}
            </span>
          </div>
        </div>

        <div
          className="ac-panel"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '6px 10px',
            minHeight: 'var(--ac-button-min-height)',
            borderColor: emberShieldUnlocked ? PALETTE.veil500 : PALETTE.ash700,
            borderStyle: emberShieldUnlocked ? 'solid' : 'dashed',
          }}
          data-testid="hud-skill-2"
        >
          <span className="ac-keycap">2</span>
          <div style={{ display: 'flex', flexDirection: 'column', lineHeight: '15px' }}>
            <span style={{ fontSize: '12px', fontWeight: 600, color: PALETTE.bone100 }}>
              Ember Shield
            </span>
            <span className="ac-tabular" style={{ fontSize: '11px', color: PALETTE.muted400 }}>
              {emberShieldUnlocked ? '50 Res' : 'Locked'}
            </span>
          </div>
        </div>
      </div>

      {/* Bottom-Right: Cinders Counter */}
      <div
        data-hud-box="cinders"
        data-testid="hud-cinders"
        className="ac-panel"
        style={{
          position: 'absolute',
          bottom: 'var(--ac-safe-margin)',
          right: 'var(--ac-safe-margin)',
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--ac-space-8)',
          padding: 'var(--ac-space-8) var(--ac-space-16)',
          minHeight: 'var(--ac-button-min-height)',
        }}
      >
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
          {hud.cinders}
        </span>
      </div>
    </div>
  );
}
