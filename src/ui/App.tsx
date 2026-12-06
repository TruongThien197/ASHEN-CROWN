import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import './tokens/design-tokens.css';
import { HudSampleOverlay, ReducedMotionToggle } from './components/sample-ui';
import { BootScreen, MainMenuScreen } from './screens/boot-and-menu-screens';
import { FullGameHud } from './screens/full-game-hud';
import {
  CharacterSkillsScreen,
  InventoryScreen,
  PauseScreen,
  QuestLogScreen,
  RegionMapScreen,
} from './screens/rpg-panels';
import { SampleStyleScreen, type SampleViewMode } from './screens/sample-style-screen';
import {
  CompletionScreen,
  DeathScreen,
  DialogueModal,
  ErrorModal,
  SettingsModal,
  ShrineModal,
  SmithModal,
} from './screens/world-modals';
import { useGameUiStore } from './state/game-ui-store';
import { DEFAULT_HUD_SAMPLE_DATA, type HudSampleData } from './tokens/tokens';

export type AppRouteMode =
  'scaffold' | 'qa-ui' | 'qa-feasibility' | 'qa-m1' | 'qa-m2' | 'qa-m3' | 'qa-m4' | 'game';

export interface M1UiOverlayState {
  readonly paused: boolean;
  readonly requiresExplicitResume: boolean;
  readonly pauseReason: string | null;
  readonly gait: string;
  readonly speedMps: number;
  readonly lockedTargetId: string | null;
  readonly lockedTargetLabel: string | null;
  readonly cameraOccluded: boolean;
  readonly cameraDistanceM: number;
}

export interface M2UiOverlayState {
  readonly paused: boolean;
  readonly requiresExplicitResume: boolean;
  readonly pauseReason: string | null;
  readonly reducedMotion: boolean;
  readonly hp: number;
  readonly maxHp: number;
  readonly stamina: number;
  readonly maxStamina: number;
  readonly resonance: number;
  readonly maxResonance: number;
  readonly flaskCharges: number;
  readonly maxFlaskCharges: number;
  readonly emberShieldActive: boolean;
  readonly emberShieldAbsorb: number;
  readonly combatState: string;
  readonly gait: string;
  readonly lockedTargetId: string | null;
  readonly dummyHp: number;
  readonly dummyMaxHp: number;
  readonly dummyPoise: number;
  readonly dummyMaxPoise: number;
  readonly dummyAttackPhase: string;
  readonly dummyAttackKind: string | null;
  readonly dummyStaggered: boolean;
  readonly riposteEligible: boolean;
  readonly lastOutcome: string | null;
}

export interface M3UiOverlayState {
  readonly paused: boolean;
  readonly requiresExplicitResume: boolean;
  readonly pauseReason: string | null;
  readonly reducedMotion: boolean;
  readonly hp: number;
  readonly maxHp: number;
  readonly stamina: number;
  readonly maxStamina: number;
  readonly resonance: number;
  readonly maxResonance: number;
  readonly flaskCharges: number;
  readonly maxFlaskCharges: number;
  readonly cinders: number;
  readonly emberShieldActive: boolean;
  readonly emberShieldAbsorb: number;
  readonly combatState: string;
  readonly gait: string;
  readonly lockedTargetId: string | null;
  readonly lastOutcome: string | null;
  readonly targetId: string | null;
  readonly targetName: string | null;
  readonly targetHp: number;
  readonly targetMaxHp: number;
  readonly targetPoise: number;
  readonly targetMaxPoise: number;
  readonly targetState: string;
  readonly targetGuarding: boolean;
  readonly targetUnblockable: boolean;
  readonly targetRiposteEligible: boolean;
  readonly targetHasToken: boolean;
  readonly activeRegularCount: number;
  readonly maxActiveRegular: number;
  readonly tokenHolderCount: number;
  readonly maxAttackTokens: number;
  readonly aliveCount: number;
  readonly totalEnemies: number;
}

export interface M4UiOverlayState {
  readonly paused: boolean;
  readonly requiresExplicitResume: boolean;
  readonly pauseReason: string | null;
  readonly reducedMotion: boolean;
  readonly hp: number;
  readonly maxHp: number;
  readonly stamina: number;
  readonly maxStamina: number;
  readonly resonance: number;
  readonly maxResonance: number;
  readonly flaskCharges: number;
  readonly maxFlaskCharges: number;
  readonly cinders: number;
  readonly emberShieldActive: boolean;
  readonly emberShieldAbsorb: number;
  readonly combatState: string;
  readonly gait: string;
  readonly lockedTargetId: string | null;
  readonly activeChunkId: string;
  readonly activeChunkName: string;
  readonly residentChunkCount: number;
  readonly unlockedShrinesCount: number;
  readonly totalShrines: number;
  readonly openedShortcutsCount: number;
  readonly totalShortcuts: number;
  readonly aliveEncounterCount: number;
  readonly interactPrompt: string | null;
  readonly onboardingPrompt: string | null;
  readonly lastOutcome: string | null;
}

export interface AppProps {
  readonly mode?: AppRouteMode;
  readonly initialUiMode?: SampleViewMode;
  readonly initialReducedMotion?: boolean;
  readonly m1State?: M1UiOverlayState;
  readonly onM1Resume?: () => void;
  readonly m2State?: M2UiOverlayState;
  readonly onM2Resume?: () => void;
  readonly onM2ToggleReducedMotion?: () => void;
  readonly m3State?: M3UiOverlayState;
  readonly onM3Resume?: () => void;
  readonly onM3ToggleReducedMotion?: () => void;
  readonly m4State?: M4UiOverlayState;
  readonly onM4Resume?: () => void;
  readonly onM4ToggleReducedMotion?: () => void;
}

const containerStyle: CSSProperties = {
  minHeight: '100vh',
  margin: 0,
  backgroundColor: '#0A0C0E',
  color: '#E8E2D6',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  fontFamily: 'Georgia, "Times New Roman", serif',
  padding: '24px',
  boxSizing: 'border-box',
  textAlign: 'center',
};

const cardStyle: CSSProperties = {
  maxWidth: '640px',
  width: '100%',
  border: '1px solid #3A322A',
  backgroundColor: '#121519',
  padding: '32px 28px',
  boxSizing: 'border-box',
};

const titleStyle: CSSProperties = {
  margin: '0 0 8px 0',
  fontSize: '2.25rem',
  letterSpacing: '0.14em',
  color: '#E8A15F',
  fontWeight: 600,
};

const subtitleStyle: CSSProperties = {
  margin: '0 0 20px 0',
  fontSize: '0.95rem',
  fontFamily: 'system-ui, -apple-system, sans-serif',
  color: '#B8B0A2',
  letterSpacing: '0.06em',
  textTransform: 'uppercase',
};

const statusRowStyle: CSSProperties = {
  fontFamily: 'system-ui, -apple-system, sans-serif',
  fontSize: '0.9rem',
  color: '#D6CFC2',
  lineHeight: 1.6,
  margin: 0,
};

function FeasibilityHudOverlay({
  initialReducedMotion,
}: {
  readonly initialReducedMotion: boolean;
}) {
  const [hudData, setHudData] = useState<HudSampleData>(DEFAULT_HUD_SAMPLE_DATA);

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
      data-reduced-motion={initialReducedMotion ? 'true' : 'false'}
      data-testid="feasibility-hud-root"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10,
        pointerEvents: 'none',
        fontFamily: 'var(--ac-font-sans)',
        fontSize: 'var(--ac-type-body-size)',
        lineHeight: 'var(--ac-type-body-line)',
        color: 'var(--ac-text-primary)',
        boxSizing: 'border-box',
      }}
    >
      <HudSampleOverlay data={hudData} onInteract={handleInteract} />
    </div>
  );
}

function M1ExplorationHudOverlay({
  initialReducedMotion,
  m1State,
  onResume,
}: {
  readonly initialReducedMotion: boolean;
  readonly m1State: M1UiOverlayState;
  readonly onResume?: () => void;
}) {
  const hudData: HudSampleData = {
    ...DEFAULT_HUD_SAMPLE_DATA,
    objectiveTitle: m1State.lockedTargetLabel ? 'Locked Target' : 'Ashen March',
    objectiveDetail: m1State.lockedTargetLabel
      ? `${m1State.lockedTargetLabel} · [ / ] Cycle · Tab Release`
      : 'WASD Move · Shift Sprint · Tab Lock-On · Click Look',
    interactTarget: m1State.lockedTargetLabel ?? 'Ruined Lane',
  };

  const isPaused = m1State.paused || m1State.requiresExplicitResume;

  return (
    <div
      data-reduced-motion={initialReducedMotion ? 'true' : 'false'}
      data-testid="m1-hud-root"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10,
        pointerEvents: 'none',
        fontFamily: 'var(--ac-font-sans)',
        fontSize: 'var(--ac-type-body-size)',
        lineHeight: 'var(--ac-type-body-line)',
        color: 'var(--ac-text-primary)',
        boxSizing: 'border-box',
      }}
    >
      <HudSampleOverlay data={hudData} />

      <div
        data-testid="m1-hud-status"
        className="ac-panel ac-tabular"
        style={{
          position: 'absolute',
          left: '50%',
          top: 'var(--ac-safe-margin)',
          transform: 'translateX(-50%)',
          padding: '6px 14px',
          fontSize: '12px',
          lineHeight: '16px',
          letterSpacing: '0.06em',
          textTransform: 'uppercase',
          color: '#D7D1C3',
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          pointerEvents: 'none',
        }}
      >
        <span>{m1State.gait}</span>
        <span style={{ color: '#A5AAA7' }}>{m1State.speedMps.toFixed(1)} m/s</span>
        <span style={{ color: m1State.lockedTargetId ? '#E8A15F' : '#A5AAA7' }}>
          {m1State.lockedTargetId ? `Lock: ${m1State.lockedTargetId}` : 'Free Cam'}
        </span>
      </div>

      {isPaused ? (
        <div
          className="ac-modal-backdrop"
          data-testid="m1-pause-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="m1-pause-title"
          style={{ pointerEvents: 'auto' }}
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              onResume?.();
            }
          }}
        >
          <div className="ac-modal" style={{ textAlign: 'center' }}>
            <h2
              id="m1-pause-title"
              className="ac-serif-card"
              style={{ margin: '0 0 8px 0', color: '#E8A15F' }}
            >
              Simulation Paused
            </h2>
            <p
              style={{
                margin: '0 0 18px 0',
                fontSize: '14px',
                lineHeight: '20px',
                color: '#A5AAA7',
              }}
            >
              {m1State.pauseReason === 'visibility-hidden' || m1State.pauseReason === 'window-blur'
                ? 'Window focus lost. Zero catch-up ticks queued.'
                : 'Simulation paused.'}
            </p>
            <button
              type="button"
              className="ac-btn ac-btn--primary"
              data-testid="m1-resume-button"
              style={{ width: '100%', justifyContent: 'center' }}
              onClick={() => onResume?.()}
            >
              Click to Resume
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

const DEFAULT_M1_UI_STATE: M1UiOverlayState = {
  paused: false,
  requiresExplicitResume: false,
  pauseReason: null,
  gait: 'idle',
  speedMps: 0,
  lockedTargetId: null,
  lockedTargetLabel: null,
  cameraOccluded: false,
  cameraDistanceM: 3.6,
};

const DEFAULT_M2_UI_STATE: M2UiOverlayState = {
  paused: false,
  requiresExplicitResume: false,
  pauseReason: null,
  reducedMotion: false,
  hp: 100,
  maxHp: 100,
  stamina: 100,
  maxStamina: 100,
  resonance: 60,
  maxResonance: 100,
  flaskCharges: 3,
  maxFlaskCharges: 3,
  emberShieldActive: false,
  emberShieldAbsorb: 0,
  combatState: 'idle',
  gait: 'idle',
  lockedTargetId: null,
  dummyHp: 250,
  dummyMaxHp: 250,
  dummyPoise: 0,
  dummyMaxPoise: 35,
  dummyAttackPhase: 'idle',
  dummyAttackKind: null,
  dummyStaggered: false,
  riposteEligible: false,
  lastOutcome: null,
};

function M2CombatTrainingHudOverlay({
  m2State,
  onResume,
  onToggleReducedMotion,
}: {
  readonly m2State: M2UiOverlayState;
  readonly onResume?: () => void;
  readonly onToggleReducedMotion?: () => void;
}) {
  const hudData: HudSampleData = {
    ...DEFAULT_HUD_SAMPLE_DATA,
    hp: m2State.hp,
    maxHp: m2State.maxHp,
    stamina: m2State.stamina,
    maxStamina: m2State.maxStamina,
    resonance: m2State.resonance,
    maxResonance: m2State.maxResonance,
    flaskCharges: m2State.flaskCharges,
    objectiveTitle: m2State.riposteEligible ? 'Riposte Ready' : 'Combat Training',
    objectiveDetail: m2State.riposteEligible
      ? 'Press [LMB] inside range to execute Counter Riposte'
      : 'LMB Light · F Heavy · Q Parry · RMB Guard · Space Dodge · 1/2 Skills · R Flask',
    interactTarget: m2State.emberShieldActive
      ? `Ember Shield (${m2State.emberShieldAbsorb})`
      : m2State.lockedTargetId
        ? 'Training Sentinel (Locked)'
        : 'Training Sentinel',
  };

  const dummyHpPct = Math.max(
    0,
    Math.min(100, (m2State.dummyHp / Math.max(1, m2State.dummyMaxHp)) * 100),
  );
  const dummyPoisePct = Math.max(
    0,
    Math.min(100, (m2State.dummyPoise / Math.max(1, m2State.dummyMaxPoise)) * 100),
  );
  const isPaused = m2State.paused || m2State.requiresExplicitResume;

  return (
    <div
      data-reduced-motion={m2State.reducedMotion ? 'true' : 'false'}
      data-testid="m2-hud-root"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10,
        pointerEvents: 'none',
        fontFamily: 'var(--ac-font-sans)',
        fontSize: 'var(--ac-type-body-size)',
        lineHeight: 'var(--ac-type-body-line)',
        color: 'var(--ac-text-primary)',
        boxSizing: 'border-box',
      }}
    >
      <HudSampleOverlay data={hudData} />

      {/* Top-Center Stack: Training Sentinel Panel + Combat Readout */}
      <div
        style={{
          position: 'absolute',
          top: 'var(--ac-safe-margin)',
          left: '50%',
          transform: 'translateX(-50%)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '8px',
          pointerEvents: 'none',
        }}
      >
        {/* Training Sentinel HP, Poise & Telegraph State */}
        <aside
          data-testid="m2-dummy-panel"
          className="ac-panel"
          style={{
            width: '280px',
            padding: 'var(--ac-space-8) var(--ac-space-12)',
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
            <span className="ac-hud-label" style={{ color: '#D7D1C3' }}>
              Training Sentinel
            </span>
            <span
              className="ac-hud-label ac-tabular"
              style={{
                fontSize: '12px',
                color:
                  m2State.dummyAttackKind === 'unblockable' &&
                  m2State.dummyAttackPhase === 'startup'
                    ? '#E8A15F'
                    : m2State.dummyStaggered
                      ? '#E8A15F'
                      : '#A5AAA7',
              }}
            >
              {m2State.dummyStaggered
                ? 'STAGGERED'
                : m2State.dummyAttackPhase !== 'idle'
                  ? `${m2State.dummyAttackKind ?? 'attack'} · ${m2State.dummyAttackPhase}`
                  : `${m2State.dummyHp} / ${m2State.dummyMaxHp}`}
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Training Sentinel Health"
            aria-valuemin={0}
            aria-valuemax={m2State.dummyMaxHp}
            aria-valuenow={m2State.dummyHp}
            style={{
              width: '100%',
              height: '8px',
              backgroundColor: '#0A0C0E',
              border: '1px solid #4C514F',
              overflow: 'hidden',
            }}
          >
            <div style={{ width: `${dummyHpPct}%`, height: '100%', backgroundColor: '#7D242A' }} />
          </div>
          <div
            style={{
              width: '100%',
              height: '5px',
              backgroundColor: '#0A0C0E',
              border: '1px solid #4C514F',
              overflow: 'hidden',
            }}
          >
            <div
              style={{ width: `${dummyPoisePct}%`, height: '100%', backgroundColor: '#9A7B43' }}
            />
          </div>
        </aside>

        {/* Combat Readout + Reduced Motion Toggle */}
        <div
          data-testid="m2-hud-status"
          className="ac-panel ac-tabular"
          style={{
            padding: '6px 12px',
            fontSize: '12px',
            lineHeight: '16px',
            letterSpacing: '0.05em',
            textTransform: 'uppercase',
            color: '#D7D1C3',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            whiteSpace: 'nowrap',
            pointerEvents: 'auto',
          }}
        >
          <span>{m2State.combatState}</span>
          <span data-testid="m2-combat-outcome" style={{ color: '#E8A15F' }}>
            {m2State.lastOutcome ?? 'Ready'}
          </span>
          {onToggleReducedMotion ? (
            <ReducedMotionToggle
              reducedMotion={m2State.reducedMotion}
              onToggle={onToggleReducedMotion}
              compact
            />
          ) : null}
        </div>
      </div>

      {isPaused ? (
        <div
          className="ac-modal-backdrop"
          data-testid="m2-pause-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="m2-pause-title"
          style={{ pointerEvents: 'auto' }}
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              onResume?.();
            }
          }}
        >
          <div className="ac-modal" style={{ textAlign: 'center' }}>
            <h2
              id="m2-pause-title"
              className="ac-serif-card"
              style={{ margin: '0 0 8px 0', color: '#E8A15F' }}
            >
              Simulation Paused
            </h2>
            <p
              style={{
                margin: '0 0 18px 0',
                fontSize: '14px',
                lineHeight: '20px',
                color: '#A5AAA7',
              }}
            >
              {m2State.pauseReason === 'visibility-hidden' || m2State.pauseReason === 'window-blur'
                ? 'Window focus lost. Zero catch-up ticks queued.'
                : 'Combat training paused.'}
            </p>
            <button
              type="button"
              className="ac-btn ac-btn--primary"
              data-testid="m2-resume-button"
              style={{ width: '100%', justifyContent: 'center' }}
              onClick={() => onResume?.()}
            >
              Click to Resume
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

const DEFAULT_M3_UI_STATE: M3UiOverlayState = {
  paused: false,
  requiresExplicitResume: false,
  pauseReason: null,
  reducedMotion: false,
  hp: 100,
  maxHp: 100,
  stamina: 100,
  maxStamina: 100,
  resonance: 60,
  maxResonance: 100,
  flaskCharges: 3,
  maxFlaskCharges: 3,
  cinders: 0,
  emberShieldActive: false,
  emberShieldAbsorb: 0,
  combatState: 'idle',
  gait: 'idle',
  lockedTargetId: null,
  lastOutcome: null,
  targetId: 'hollow-soldier-1',
  targetName: 'Hollow Soldier',
  targetHp: 65,
  targetMaxHp: 65,
  targetPoise: 0,
  targetMaxPoise: 35,
  targetState: 'patrol',
  targetGuarding: false,
  targetUnblockable: false,
  targetRiposteEligible: false,
  targetHasToken: false,
  activeRegularCount: 3,
  maxActiveRegular: 4,
  tokenHolderCount: 0,
  maxAttackTokens: 2,
  aliveCount: 3,
  totalEnemies: 3,
};

function M3EnemiesHudOverlay({
  m3State,
  onResume,
  onToggleReducedMotion,
}: {
  readonly m3State: M3UiOverlayState;
  readonly onResume?: () => void;
  readonly onToggleReducedMotion?: () => void;
}) {
  const hudData: HudSampleData = {
    ...DEFAULT_HUD_SAMPLE_DATA,
    hp: m3State.hp,
    maxHp: m3State.maxHp,
    stamina: m3State.stamina,
    maxStamina: m3State.maxStamina,
    resonance: m3State.resonance,
    maxResonance: m3State.maxResonance,
    flaskCharges: m3State.flaskCharges,
    cinders: m3State.cinders,
    objectiveTitle: m3State.lockedTargetId ? 'Locked Adversary' : 'Ashen Encounter',
    objectiveDetail: m3State.targetUnblockable
      ? 'UNBLOCKABLE — Space Dodge! · LMB Attack · Q Parry'
      : m3State.emberShieldActive
        ? `Ember Shield (${m3State.emberShieldAbsorb} absorb) · ${m3State.aliveCount}/${m3State.totalEnemies} Alive`
        : `Tab Lock · LMB/F Attack · RMB Guard · Q Parry · ${m3State.aliveCount}/${m3State.totalEnemies} Alive`,
    interactTarget: m3State.targetRiposteEligible
      ? 'Riposte Ready [LMB]'
      : (m3State.targetName ?? 'Ruined Lane'),
  };

  const targetHpPct = Math.max(
    0,
    Math.min(100, (m3State.targetHp / Math.max(1, m3State.targetMaxHp)) * 100),
  );
  const targetPoisePct = Math.max(
    0,
    Math.min(100, (m3State.targetPoise / Math.max(1, m3State.targetMaxPoise)) * 100),
  );
  const isPaused = m3State.paused || m3State.requiresExplicitResume;

  return (
    <div
      data-reduced-motion={m3State.reducedMotion ? 'true' : 'false'}
      data-testid="m3-hud-root"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10,
        pointerEvents: 'none',
        fontFamily: 'var(--ac-font-sans)',
        fontSize: 'var(--ac-type-body-size)',
        lineHeight: 'var(--ac-type-body-line)',
        color: 'var(--ac-text-primary)',
        boxSizing: 'border-box',
      }}
    >
      <HudSampleOverlay data={hudData} />

      {/* Top-Center Stack: Focused Enemy Panel + Group Token & Combat Status */}
      <div
        style={{
          position: 'absolute',
          top: 'var(--ac-safe-margin)',
          left: '50%',
          transform: 'translateX(-50%)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '8px',
          pointerEvents: 'none',
        }}
      >
        <aside
          data-testid="m3-target-panel"
          className="ac-panel"
          style={{
            width: '300px',
            padding: 'var(--ac-space-8) var(--ac-space-12)',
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
            <span className="ac-hud-label" style={{ color: '#D7D1C3' }}>
              {m3State.targetName ?? 'No Adversary'}
            </span>
            <span
              data-testid="m3-target-state"
              className="ac-hud-label ac-tabular"
              style={{
                fontSize: '12px',
                color: m3State.targetUnblockable
                  ? '#E8A15F'
                  : m3State.targetRiposteEligible
                    ? '#E8A15F'
                    : m3State.targetGuarding
                      ? '#B8B0A2'
                      : '#A5AAA7',
              }}
            >
              {m3State.targetUnblockable
                ? 'UNBLOCKABLE'
                : m3State.targetRiposteEligible
                  ? 'STAGGERED · RIPOSTE'
                  : m3State.targetGuarding
                    ? `${m3State.targetState} · GUARD`
                    : `${m3State.targetState} · ${m3State.targetHp}/${m3State.targetMaxHp}`}
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Target Enemy Health"
            aria-valuemin={0}
            aria-valuemax={m3State.targetMaxHp}
            aria-valuenow={m3State.targetHp}
            style={{
              width: '100%',
              height: '8px',
              backgroundColor: '#0A0C0E',
              border: '1px solid #4C514F',
              overflow: 'hidden',
            }}
          >
            <div style={{ width: `${targetHpPct}%`, height: '100%', backgroundColor: '#7D242A' }} />
          </div>
          <div
            style={{
              width: '100%',
              height: '5px',
              backgroundColor: '#0A0C0E',
              border: '1px solid #4C514F',
              overflow: 'hidden',
            }}
          >
            <div
              style={{ width: `${targetPoisePct}%`, height: '100%', backgroundColor: '#9A7B43' }}
            />
          </div>
        </aside>

        <div
          data-testid="m3-hud-status"
          className="ac-panel ac-tabular"
          style={{
            padding: '6px 12px',
            fontSize: '12px',
            lineHeight: '16px',
            letterSpacing: '0.05em',
            textTransform: 'uppercase',
            color: '#D7D1C3',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            whiteSpace: 'nowrap',
            pointerEvents: 'auto',
          }}
        >
          <span>{m3State.combatState}</span>
          <span data-testid="m3-group-tokens" style={{ color: '#A5AAA7' }}>
            Act {m3State.activeRegularCount}/{m3State.maxActiveRegular} · Tok{' '}
            {m3State.tokenHolderCount}/{m3State.maxAttackTokens}
          </span>
          <span data-testid="m3-combat-outcome" style={{ color: '#E8A15F' }}>
            {m3State.lastOutcome ?? 'Ready'}
          </span>
          {onToggleReducedMotion ? (
            <ReducedMotionToggle
              reducedMotion={m3State.reducedMotion}
              onToggle={onToggleReducedMotion}
              compact
            />
          ) : null}
        </div>
      </div>

      {isPaused ? (
        <div
          className="ac-modal-backdrop"
          data-testid="m3-pause-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="m3-pause-title"
          style={{ pointerEvents: 'auto' }}
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              onResume?.();
            }
          }}
        >
          <div className="ac-modal" style={{ textAlign: 'center' }}>
            <h2
              id="m3-pause-title"
              className="ac-serif-card"
              style={{ margin: '0 0 8px 0', color: '#E8A15F' }}
            >
              Simulation Paused
            </h2>
            <p
              style={{
                margin: '0 0 18px 0',
                fontSize: '14px',
                lineHeight: '20px',
                color: '#A5AAA7',
              }}
            >
              {m3State.pauseReason === 'visibility-hidden' || m3State.pauseReason === 'window-blur'
                ? 'Window focus lost. Zero catch-up ticks queued.'
                : 'Enemy encounter paused.'}
            </p>
            <button
              type="button"
              className="ac-btn ac-btn--primary"
              data-testid="m3-resume-button"
              style={{ width: '100%', justifyContent: 'center' }}
              onClick={() => onResume?.()}
            >
              Click to Resume
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

const DEFAULT_M4_UI_STATE: M4UiOverlayState = {
  paused: false,
  requiresExplicitResume: false,
  pauseReason: null,
  reducedMotion: false,
  hp: 100,
  maxHp: 100,
  stamina: 100,
  maxStamina: 100,
  resonance: 60,
  maxResonance: 100,
  flaskCharges: 3,
  maxFlaskCharges: 3,
  cinders: 0,
  emberShieldActive: false,
  emberShieldAbsorb: 0,
  combatState: 'idle',
  gait: 'idle',
  lockedTargetId: null,
  activeChunkId: 'hub-last-hearth',
  activeChunkName: 'Last Hearth',
  residentChunkCount: 2,
  unlockedShrinesCount: 1,
  totalShrines: 4,
  openedShortcutsCount: 0,
  totalShortcuts: 3,
  aliveEncounterCount: 0,
  interactPrompt: null,
  onboardingPrompt: null,
  lastOutcome: null,
};

function M4WorldHudOverlay({
  m4State,
  onResume,
  onToggleReducedMotion,
}: {
  readonly m4State: M4UiOverlayState;
  readonly onResume?: () => void;
  readonly onToggleReducedMotion?: () => void;
}) {
  const hudData: HudSampleData = {
    ...DEFAULT_HUD_SAMPLE_DATA,
    hp: m4State.hp,
    maxHp: m4State.maxHp,
    stamina: m4State.stamina,
    maxStamina: m4State.maxStamina,
    resonance: m4State.resonance,
    maxResonance: m4State.maxResonance,
    flaskCharges: m4State.flaskCharges,
    cinders: m4State.cinders,
    objectiveTitle: m4State.activeChunkName,
    objectiveDetail: m4State.lockedTargetId
      ? `Locked: ${m4State.lockedTargetId}`
      : 'E Interact · Tab Lock · 1/2 Skills',
    interactTarget: m4State.interactPrompt ?? 'None in range',
  };

  const isPaused = m4State.paused || m4State.requiresExplicitResume;

  return (
    <div
      data-reduced-motion={m4State.reducedMotion ? 'true' : 'false'}
      data-testid="m4-hud-root"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10,
        pointerEvents: 'none',
        fontFamily: 'var(--ac-font-sans)',
        fontSize: 'var(--ac-type-body-size)',
        lineHeight: 'var(--ac-type-body-line)',
        color: 'var(--ac-text-primary)',
        boxSizing: 'border-box',
      }}
    >
      <HudSampleOverlay data={hudData} />

      {/* Top-Center: Combat & Gait Telemetry */}
      <div
        data-testid="m4-hud-status"
        className="ac-panel ac-tabular"
        style={{
          position: 'absolute',
          top: 'var(--ac-safe-margin)',
          left: '50%',
          transform: 'translateX(-50%)',
          padding: '6px 12px',
          fontSize: '12px',
          lineHeight: '16px',
          letterSpacing: '0.05em',
          textTransform: 'uppercase',
          color: '#D7D1C3',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexWrap: 'wrap',
          maxWidth: 'min(560px, calc(100vw - 640px))',
          gap: '6px 10px',
          pointerEvents: 'none',
        }}
      >
        <span>{m4State.combatState}</span>
        <span style={{ color: '#A5AAA7' }}>{m4State.gait}</span>
        {m4State.lockedTargetId ? (
          <span style={{ color: '#E8A15F' }}>Lock: {m4State.lockedTargetId}</span>
        ) : null}
        <span data-testid="m4-combat-outcome" style={{ color: '#E8A15F' }}>
          {m4State.lastOutcome ?? 'Ready'}
        </span>
      </div>

      {/* Top-Left Buff Badge (separate from proximity interactPrompt) */}
      {m4State.emberShieldActive ? (
        <div
          data-testid="m4-active-buff"
          className="ac-panel ac-tabular"
          role="status"
          style={{
            position: 'absolute',
            top: 'calc(var(--ac-safe-margin) + 148px)',
            left: 'var(--ac-safe-margin)',
            padding: '6px 12px',
            borderColor: '#46636A',
            borderLeft: '2px solid #E8A15F',
            fontSize: '12px',
            lineHeight: '16px',
            letterSpacing: '0.04em',
            textTransform: 'uppercase',
            color: '#D7D1C3',
            pointerEvents: 'none',
          }}
        >
          Ember Shield · {m4State.emberShieldAbsorb} Absorb
        </div>
      ) : null}

      {/* Top-Right Compact World Status Panel (below HudSampleOverlay objective box) */}
      <aside
        data-testid="m4-world-status"
        aria-label="World Status"
        className="ac-panel ac-tabular"
        style={{
          position: 'absolute',
          top: 'calc(var(--ac-safe-margin) + 104px)',
          right: 'var(--ac-safe-margin)',
          width: '280px',
          padding: 'var(--ac-space-12)',
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--ac-space-8)',
          pointerEvents: 'auto',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 'var(--ac-space-8)',
            borderBottom: '1px solid #4C514F',
            paddingBottom: '6px',
          }}
        >
          <span className="ac-hud-label" style={{ color: '#E8A15F' }}>
            {m4State.activeChunkName}
          </span>
          <span style={{ fontSize: '12px', lineHeight: '16px', color: '#A5AAA7' }}>
            Chunks: {m4State.residentChunkCount}
          </span>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '4px 12px',
            fontSize: '13px',
            lineHeight: '18px',
            color: '#D7D1C3',
          }}
        >
          <span>
            Shrines {m4State.unlockedShrinesCount}/{m4State.totalShrines}
          </span>
          <span>
            Shortcuts {m4State.openedShortcutsCount}/{m4State.totalShortcuts}
          </span>
          <span style={{ color: '#A5AAA7', gridColumn: '1 / -1' }}>
            Active Foes: {m4State.aliveEncounterCount}
          </span>
        </div>

        <ReducedMotionToggle
          reducedMotion={m4State.reducedMotion}
          onToggle={() => onToggleReducedMotion?.()}
          compact
        />
      </aside>

      {/* Non-blocking Bottom-Center Onboarding Prompt (positioned cleanly above [E] Interact & hotbar) */}
      {m4State.onboardingPrompt ? (
        <div
          data-testid="m4-onboarding-prompt"
          role="status"
          aria-live="polite"
          className="ac-panel"
          style={{
            position: 'absolute',
            bottom: 'calc(var(--ac-safe-margin) + 148px)',
            left: '50%',
            transform: 'translateX(-50%)',
            maxWidth: 'min(480px, calc(100vw - 2 * var(--ac-safe-margin)))',
            padding: 'var(--ac-space-8) var(--ac-space-16)',
            borderColor: '#9A7B43',
            borderLeft: '2px solid #E8A15F',
            fontSize: '14px',
            lineHeight: '20px',
            color: '#D7D1C3',
            textAlign: 'center',
            pointerEvents: 'none',
          }}
        >
          {m4State.onboardingPrompt}
        </div>
      ) : null}

      {isPaused ? (
        <div
          className="ac-modal-backdrop"
          data-testid="m4-pause-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="m4-pause-title"
          style={{ pointerEvents: 'auto' }}
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              onResume?.();
            }
          }}
        >
          <div className="ac-modal" style={{ textAlign: 'center' }}>
            <h2
              id="m4-pause-title"
              className="ac-serif-card"
              style={{ margin: '0 0 8px 0', color: '#E8A15F' }}
            >
              Simulation Paused
            </h2>
            <p
              style={{
                margin: '0 0 18px 0',
                fontSize: '14px',
                lineHeight: '20px',
                color: '#A5AAA7',
              }}
            >
              {m4State.pauseReason === 'visibility-hidden' || m4State.pauseReason === 'window-blur'
                ? 'Window focus lost. Zero catch-up ticks queued.'
                : 'World exploration paused.'}
            </p>
            <button
              type="button"
              className="ac-btn ac-btn--primary"
              data-testid="m4-resume-button"
              style={{ width: '100%', justifyContent: 'center' }}
              onClick={() => onResume?.()}
            >
              Click to Resume
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

const MODAL_SCREENS = new Set([
  'pause',
  'inventory',
  'character-skills',
  'quests',
  'map',
  'dialogue',
  'smith',
  'shrine',
  'death',
  'completion',
  'settings',
  'error',
]);

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const candidates = container.querySelectorAll<HTMLElement>(
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
  );
  return [...candidates].filter((el) => el.offsetParent !== null || el.getClientRects().length > 0);
}

function GameAppRoot() {
  const snapshot = useGameUiStore((state) => state.snapshot);
  const commands = useGameUiStore((state) => state.commands);
  const [showNumericBoss, setShowNumericBoss] = useState(true);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const prevOverlayKeyRef = useRef<string | null>(null);

  const reducedMotion = snapshot.settings.draft.reducedMotion;
  const activeOverlayKey = snapshot.errorModal
    ? 'error-modal'
    : MODAL_SCREENS.has(snapshot.screen)
      ? snapshot.screen
      : null;

  // Modal focus capture & opener focus restoration
  useEffect(() => {
    const prevKey = prevOverlayKeyRef.current;
    prevOverlayKeyRef.current = activeOverlayKey;

    if (prevKey === null && activeOverlayKey !== null) {
      const active = document.activeElement;
      openerRef.current = active instanceof HTMLElement ? active : null;
    }

    if (activeOverlayKey !== null) {
      queueMicrotask(() => {
        const root = rootRef.current;
        if (!root) {
          return;
        }
        const dialogs = root.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"]');
        const topDialog = dialogs[dialogs.length - 1];
        if (!topDialog) {
          return;
        }
        if (document.activeElement && topDialog.contains(document.activeElement)) {
          return;
        }
        const focusables = getFocusableElements(topDialog);
        if (focusables[0]) {
          focusables[0].focus();
        }
      });
    } else if (prevKey !== null && activeOverlayKey === null) {
      const opener = openerRef.current;
      openerRef.current = null;
      if (opener && opener.isConnected) {
        queueMicrotask(() => {
          opener.focus();
        });
      }
    }
  }, [activeOverlayKey]);

  // Global Esc handler + Modal Tab Focus Trap
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (event.defaultPrevented) {
          return;
        }
        const listeningEl = document.querySelector('[data-key-listening="true"]');
        if (listeningEl) {
          return;
        }
        if (snapshot.screen === 'hud' && !snapshot.errorModal) {
          return;
        }
        if (
          snapshot.screen === 'main-menu' &&
          snapshot.mainMenu.confirmNewGameOverwrite &&
          !snapshot.errorModal
        ) {
          return;
        }
        if (snapshot.errorModal || MODAL_SCREENS.has(snapshot.screen)) {
          event.preventDefault();
          commands?.goBackOneLevel();
        }
        return;
      }

      if (event.key === 'Tab') {
        if (event.defaultPrevented) {
          return;
        }
        const root = rootRef.current;
        if (!root) {
          return;
        }
        const dialogs = root.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"]');
        const topDialog = dialogs[dialogs.length - 1];
        if (!topDialog) {
          return;
        }
        const focusables = getFocusableElements(topDialog);
        if (focusables.length === 0) {
          return;
        }
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        const active = document.activeElement;

        if (event.shiftKey) {
          if (active === first || !topDialog.contains(active)) {
            event.preventDefault();
            last.focus();
          }
        } else if (active === last || !topDialog.contains(active)) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    activeOverlayKey,
    commands,
    snapshot.errorModal,
    snapshot.mainMenu.confirmNewGameOverwrite,
    snapshot.screen,
  ]);

  const showHudUnderneath =
    snapshot.screen === 'hud' ||
    snapshot.screenStack.includes('hud') ||
    (snapshot.screen !== 'boot' &&
      snapshot.screen !== 'main-menu' &&
      !(snapshot.screen === 'settings' && snapshot.settings.openedFrom === 'main-menu'));

  const showMainMenuUnderneath =
    snapshot.screen === 'main-menu' ||
    (snapshot.screen === 'settings' && snapshot.settings.openedFrom === 'main-menu');

  return (
    <div
      ref={rootRef}
      className={reducedMotion ? 'ac-root ac-reduced-motion' : 'ac-root'}
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
      data-testid="game-app-root"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10,
        width: '100vw',
        height: '100vh',
        overflow: 'hidden',
        backgroundColor: 'transparent',
        pointerEvents: snapshot.screen === 'hud' && !snapshot.errorModal ? 'none' : 'auto',
      }}
    >
      {snapshot.screen === 'boot' ? (
        <BootScreen
          boot={snapshot.boot}
          onRetry={() => {
            void commands?.retryLastFailed();
          }}
          onReturnToMenu={() => commands?.openScreen('main-menu')}
        />
      ) : null}

      {showMainMenuUnderneath ? (
        <MainMenuScreen
          mainMenu={snapshot.mainMenu}
          reducedMotion={reducedMotion}
          onNewJourney={(confirmed) => {
            void commands?.newJourney(confirmed);
          }}
          onContinue={() => {
            void commands?.continueJourney();
          }}
          onOpenSettings={() => commands?.openSettings('main-menu')}
        />
      ) : null}

      {showHudUnderneath ? (
        <FullGameHud
          hud={snapshot.hud}
          reducedMotion={reducedMotion}
          showNumericBoss={showNumericBoss}
          onToggleObjective={() => commands?.toggleObjectiveLog()}
          onOpenScreen={(screen) => commands?.openScreen(screen)}
          onUseItem={(itemId) => commands?.equipOrUseItem(itemId)}
        />
      ) : null}

      {snapshot.screen === 'pause' ? (
        <PauseScreen
          pause={snapshot.pause}
          onResume={() => commands?.resumeGameplay()}
          onOpenScreen={(screen) => commands?.openScreen(screen)}
          onOpenSettings={() => commands?.openSettings('pause')}
          onReturnToMainMenu={(saveFirst) => {
            void commands?.returnToMainMenu(saveFirst);
          }}
        />
      ) : null}

      {snapshot.screen === 'inventory' ? (
        <InventoryScreen
          inventory={snapshot.inventory}
          cinders={snapshot.hud.cinders}
          onSetTab={(tab) => commands?.setInventoryTab?.(tab)}
          onSelectItem={(itemId) => commands?.selectInventoryItem?.(itemId)}
          onEquipOrUse={(itemId) => commands?.equipOrUseItem(itemId)}
          onUnequipSlot={(slot) => commands?.unequipSlot(slot)}
          onBack={() => commands?.goBackOneLevel()}
        />
      ) : null}

      {snapshot.screen === 'character-skills' ? (
        <CharacterSkillsScreen
          data={snapshot.characterAndSkills}
          onLevelUp={(attr) => commands?.levelUpAttribute(attr)}
          onSelectNode={(nodeId) => commands?.selectSkillNode?.(nodeId)}
          onUnlockNode={(nodeId) => commands?.unlockSkillNode(nodeId)}
          onBack={() => commands?.goBackOneLevel()}
        />
      ) : null}

      {snapshot.screen === 'quests' ? (
        <QuestLogScreen
          quests={snapshot.quests}
          onSetFilter={(filter) => commands?.setQuestFilter?.(filter)}
          onSelectQuest={(questId) => commands?.selectQuest?.(questId)}
          onBack={() => commands?.goBackOneLevel()}
        />
      ) : null}

      {snapshot.screen === 'map' ? (
        <RegionMapScreen map={snapshot.map} onBack={() => commands?.goBackOneLevel()} />
      ) : null}

      {snapshot.screen === 'dialogue' ? (
        <DialogueModal
          dialogue={snapshot.dialogue}
          onNext={() => commands?.dialogueNext()}
          onLeave={() => commands?.dialogueLeave()}
          onOpenCharacterSkills={() => commands?.openScreen('character-skills')}
          onOpenSmith={() => commands?.openScreen('smith')}
        />
      ) : null}

      {snapshot.screen === 'smith' ? (
        <SmithModal
          smith={snapshot.smith}
          onUpgrade={() => commands?.smithUpgradeWeapon()}
          onBack={() => commands?.goBackOneLevel()}
        />
      ) : null}

      {snapshot.screen === 'shrine' ? (
        <ShrineModal
          shrine={snapshot.shrine}
          onRest={() => {
            void commands?.shrineRest();
          }}
          onFastTravel={(shrineId) => commands?.shrineFastTravel(shrineId)}
          onOpenCharacterSkills={() => commands?.openScreen('character-skills')}
          onOpenInventory={() => commands?.openScreen('inventory')}
          onBack={() => commands?.goBackOneLevel()}
        />
      ) : null}

      {snapshot.screen === 'death' ? (
        <DeathScreen
          death={snapshot.death}
          onReturnToShrine={() => {
            void commands?.respawnAtShrine();
          }}
          onReturnToMainMenu={() => {
            void commands?.returnToMainMenu(false);
          }}
        />
      ) : null}

      {snapshot.screen === 'completion' ? (
        <CompletionScreen
          completion={snapshot.completion}
          onContinue={() => commands?.resumeGameplay()}
          onReturnToMainMenu={() => {
            void commands?.returnToMainMenu(false);
          }}
        />
      ) : null}

      {snapshot.screen === 'settings' ? (
        <SettingsModal
          settings={snapshot.settings}
          showNumericBoss={showNumericBoss}
          onToggleNumericBoss={() => setShowNumericBoss((prev) => !prev)}
          onUpdateDraft={(patch) => commands?.updateSettingsDraft(patch)}
          onApply={() => {
            void commands?.applySettings();
          }}
          onReset={() => commands?.resetSettingsToDefault()}
          onBack={() => commands?.goBackOneLevel()}
        />
      ) : null}

      {snapshot.errorModal ? (
        <ErrorModal
          error={snapshot.errorModal}
          onRetry={() => {
            void commands?.retryLastFailed();
          }}
          onDismiss={() => commands?.dismissError()}
        />
      ) : null}
    </div>
  );
}

export function App({
  mode = 'scaffold',
  initialUiMode = 'menu',
  initialReducedMotion = false,
  m1State = DEFAULT_M1_UI_STATE,
  onM1Resume,
  m2State = DEFAULT_M2_UI_STATE,
  onM2Resume,
  onM2ToggleReducedMotion,
  m3State = DEFAULT_M3_UI_STATE,
  onM3Resume,
  onM3ToggleReducedMotion,
  m4State = DEFAULT_M4_UI_STATE,
  onM4Resume,
  onM4ToggleReducedMotion,
}: AppProps) {
  if (mode === 'qa-ui') {
    return (
      <SampleStyleScreen initialMode={initialUiMode} initialReducedMotion={initialReducedMotion} />
    );
  }

  if (mode === 'qa-feasibility') {
    return <FeasibilityHudOverlay initialReducedMotion={initialReducedMotion} />;
  }

  if (mode === 'qa-m1') {
    return (
      <M1ExplorationHudOverlay
        initialReducedMotion={initialReducedMotion}
        m1State={m1State}
        {...(onM1Resume ? { onResume: onM1Resume } : {})}
      />
    );
  }

  if (mode === 'qa-m2') {
    return (
      <M2CombatTrainingHudOverlay
        m2State={m2State}
        {...(onM2Resume ? { onResume: onM2Resume } : {})}
        {...(onM2ToggleReducedMotion ? { onToggleReducedMotion: onM2ToggleReducedMotion } : {})}
      />
    );
  }

  if (mode === 'qa-m3') {
    return (
      <M3EnemiesHudOverlay
        m3State={m3State}
        {...(onM3Resume ? { onResume: onM3Resume } : {})}
        {...(onM3ToggleReducedMotion ? { onToggleReducedMotion: onM3ToggleReducedMotion } : {})}
      />
    );
  }

  if (mode === 'qa-m4') {
    return (
      <M4WorldHudOverlay
        m4State={m4State}
        {...(onM4Resume ? { onResume: onM4Resume } : {})}
        {...(onM4ToggleReducedMotion ? { onToggleReducedMotion: onM4ToggleReducedMotion } : {})}
      />
    );
  }

  if (mode === 'game') {
    return <GameAppRoot />;
  }

  return (
    <main style={containerStyle} data-testid="scaffold-root">
      <section style={cardStyle} aria-label="Ashen Crown Scaffold Status">
        <h1 style={titleStyle}>ASHEN CROWN</h1>
        <p style={subtitleStyle}>M0-01 Foundation Scaffold</p>
        <p style={statusRowStyle}>
          Core ports, strict layer boundaries, and production build tooling initialized.
        </p>
      </section>
    </main>
  );
}
