import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ALL_BINDABLE_INPUT_IDS, type BindableInputId } from '../../core/input/input-bindings';
import type {
  CompletionUiState,
  DeathUiState,
  DialogueUiState,
  ErrorModalUiState,
  SettingsDraftPatch,
  SettingsUiState,
  ShrineUiState,
  SmithUiState,
} from '../../game/rpg/game-session';
import { ReducedMotionToggle } from '../components/sample-ui';
import { PALETTE } from '../tokens/tokens';

const modalBackdropStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 40,
  backgroundColor: 'rgba(10, 12, 14, 0.8)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 'var(--ac-safe-margin)',
};

/* -------------------------------------------------------------------------- */
/* Dialogue Modal (Lower-Third)                                               */
/* -------------------------------------------------------------------------- */

export interface DialogueModalProps {
  readonly dialogue: DialogueUiState;
  readonly onNext: () => void;
  readonly onLeave: () => void;
  readonly onOpenCharacterSkills?: () => void;
  readonly onOpenSmith?: () => void;
}

export function DialogueModal({
  dialogue,
  onNext,
  onLeave,
  onOpenCharacterSkills,
  onOpenSmith,
}: DialogueModalProps) {
  const currentLine = dialogue.lines[dialogue.lineIndex] ?? dialogue.completedText ?? '';
  const hasMoreLines = dialogue.lineIndex + 1 < dialogue.lines.length;
  const offersLevelUp =
    dialogue.services.includes('level-up') || dialogue.services.includes('skills');
  const offersSmith =
    dialogue.services.includes('weapon-upgrade') || dialogue.services.includes('smith');

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.defaultPrevented) {
        return;
      }
      if (event.code === 'KeyE') {
        event.preventDefault();
        event.stopPropagation();
        onNext();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [onNext]);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 35,
        background:
          'linear-gradient(to top, rgba(10, 12, 14, 0.9) 0%, rgba(10, 12, 14, 0.45) 45%, rgba(10, 12, 14, 0.1) 100%)',
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
        padding: 'var(--ac-safe-margin)',
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="ac-dialogue-npc"
      data-testid="dialogue-modal"
    >
      <section
        className="ac-panel"
        style={{
          width: '100%',
          maxWidth: '760px',
          maxHeight: 'calc(100vh - 2 * var(--ac-safe-margin))',
          overflowY: 'auto',
          padding: 'var(--ac-space-24)',
          borderTop: `2px solid ${PALETTE.ember500}`,
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--ac-space-12)',
        }}
      >
        <header
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'baseline',
            gap: '12px',
          }}
        >
          <div>
            <h1 id="ac-dialogue-npc" className="ac-serif-card" style={{ color: PALETTE.ember300 }}>
              {dialogue.npcName}
            </h1>
            <span className="ac-hud-label" style={{ fontSize: '12px', color: PALETTE.muted400 }}>
              {dialogue.npcTitle}
            </span>
          </div>
          <span className="ac-tabular" style={{ fontSize: '12px', color: PALETTE.muted400 }}>
            {Math.min(dialogue.lineIndex + 1, Math.max(1, dialogue.lines.length))} /{' '}
            {Math.max(1, dialogue.lines.length)}
          </span>
        </header>

        <p style={{ margin: 0, fontSize: '16px', lineHeight: '24px', color: PALETTE.bone100 }}>
          {currentLine}
        </p>

        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 'var(--ac-space-8)',
            justifyContent: 'flex-end',
          }}
        >
          {offersLevelUp && onOpenCharacterSkills ? (
            <button
              type="button"
              className="ac-btn ac-btn--compact"
              onClick={onOpenCharacterSkills}
              data-testid="dialogue-open-skills"
            >
              Level &amp; Skills
            </button>
          ) : null}
          {offersSmith && onOpenSmith ? (
            <button
              type="button"
              className="ac-btn ac-btn--compact"
              onClick={onOpenSmith}
              data-testid="dialogue-open-smith"
            >
              Open Forge
            </button>
          ) : null}
          <button
            type="button"
            className="ac-btn ac-btn--primary ac-btn--compact"
            onClick={hasMoreLines ? onNext : onLeave}
            data-testid="dialogue-continue"
          >
            {hasMoreLines ? 'Continue [E]' : 'Finish'}
          </button>
          <button
            type="button"
            className="ac-btn ac-btn--compact"
            onClick={onLeave}
            data-testid="dialogue-leave"
          >
            Leave [Esc]
          </button>
        </div>
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Smith Upgrade Modal                                                        */
/* -------------------------------------------------------------------------- */

export interface SmithModalProps {
  readonly smith: SmithUiState;
  readonly onUpgrade: () => void;
  readonly onBack: () => void;
}

export function SmithModal({ smith, onUpgrade, onBack }: SmithModalProps) {
  const isMaxed = smith.upgradeLevel >= smith.maxUpgradeLevel;

  return (
    <div
      style={modalBackdropStyle}
      role="dialog"
      aria-modal="true"
      aria-labelledby="ac-smith-title"
      data-testid="smith-modal"
    >
      <section
        className="ac-modal"
        style={{
          maxWidth: '560px',
          maxHeight: 'calc(100vh - 2 * var(--ac-safe-margin))',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--ac-space-16)',
        }}
      >
        <header
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 'var(--ac-space-16)',
            paddingBottom: 'var(--ac-space-12)',
            borderBottom: `1px solid ${PALETTE.ash700}`,
          }}
        >
          <div>
            <p className="ac-hud-label" style={{ margin: '0 0 2px 0', color: PALETTE.ember300 }}>
              Last Hearth Forge
            </p>
            <h1 id="ac-smith-title" className="ac-serif-card">
              SMITH — ASHEN LONGSWORD
            </h1>
          </div>
          <button
            type="button"
            className="ac-btn ac-btn--compact"
            onClick={onBack}
            data-testid="smith-back"
          >
            Back [Esc]
          </button>
        </header>

        <div
          className="ac-panel ac-tabular"
          style={{
            padding: 'var(--ac-space-12)',
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '8px 16px',
            fontSize: '14px',
          }}
        >
          <div>
            <div style={{ color: PALETTE.muted400 }}>Weapon Tier</div>
            <strong>
              +{smith.upgradeLevel} {isMaxed ? '(MAX)' : `→ +${smith.upgradeLevel + 1}`}
            </strong>
          </div>
          <div>
            <div style={{ color: PALETTE.muted400 }}>Bonus Damage</div>
            <strong>
              +{smith.currentBonusDamage}{' '}
              {smith.nextBonusDamage !== null ? `→ +${smith.nextBonusDamage}` : ''}
            </strong>
          </div>
          <div>
            <div style={{ color: PALETTE.muted400 }}>Upgrade Cost</div>
            <strong style={{ color: PALETTE.ember300 }}>
              {smith.costCinders !== null ? `${smith.costCinders} Cinders` : 'Maxed'}
            </strong>
          </div>
          <div>
            <div style={{ color: PALETTE.muted400 }}>Your Cinders</div>
            <strong>{smith.cinders}</strong>
          </div>
        </div>

        {smith.disabledReason ? (
          <p style={{ margin: 0, fontSize: '13px', color: PALETTE.muted400 }}>
            {smith.disabledReason}
          </p>
        ) : null}

        <button
          type="button"
          className="ac-btn ac-btn--primary"
          aria-disabled={!smith.canUpgrade}
          onClick={() => {
            if (smith.canUpgrade) {
              onUpgrade();
            }
          }}
          data-testid="smith-upgrade-btn"
        >
          <span>{isMaxed ? 'Maximum Upgrade Reached' : 'Forge Upgrade'}</span>
          <span className="ac-hud-label ac-tabular">
            {smith.costCinders !== null ? `${smith.costCinders} Cinders` : '+2'}
          </span>
        </button>
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Ember Shrine Modal                                                         */
/* -------------------------------------------------------------------------- */

export interface ShrineModalProps {
  readonly shrine: ShrineUiState;
  readonly onRest: () => void;
  readonly onFastTravel: (shrineId: string) => void;
  readonly onOpenCharacterSkills: () => void;
  readonly onOpenInventory: () => void;
  readonly onBack: () => void;
}

export function ShrineModal({
  shrine,
  onRest,
  onFastTravel,
  onOpenCharacterSkills,
  onOpenInventory,
  onBack,
}: ShrineModalProps) {
  return (
    <div
      style={modalBackdropStyle}
      role="dialog"
      aria-modal="true"
      aria-labelledby="ac-shrine-title"
      data-testid="shrine-modal"
    >
      <section
        className="ac-modal"
        style={{
          maxWidth: '540px',
          maxHeight: 'calc(100vh - 2 * var(--ac-safe-margin))',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--ac-space-12)',
        }}
      >
        <header
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingBottom: 'var(--ac-space-12)',
            borderBottom: `1px solid ${PALETTE.ash700}`,
          }}
        >
          <div>
            <p className="ac-hud-label" style={{ margin: '0 0 2px 0', color: PALETTE.ember300 }}>
              Ember Shrine
            </p>
            <h1 id="ac-shrine-title" className="ac-serif-card">
              {shrine.shrineName}
            </h1>
            <span style={{ fontSize: '12px', color: PALETTE.muted400 }}>
              Active Checkpoint: {shrine.checkpointName}
            </span>
          </div>
          <button
            type="button"
            className="ac-btn ac-btn--compact"
            onClick={onBack}
            data-testid="shrine-back"
          >
            Leave [Esc]
          </button>
        </header>

        <p style={{ margin: 0, fontSize: '13px', lineHeight: '18px', color: PALETTE.muted400 }}>
          Resting restores HP, Stamina, and Ember Flask charges, saves progress locally, and
          respawns ordinary enemies across Ashen March.
        </p>

        {shrine.saveError ? (
          <div
            role="alert"
            style={{
              padding: 'var(--ac-space-8) var(--ac-space-12)',
              backgroundColor: 'rgba(125, 36, 42, 0.28)',
              border: `1px solid ${PALETTE.blood600}`,
              fontSize: '13px',
              color: PALETTE.bone100,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <span>{shrine.saveError}</span>
            <button
              type="button"
              className="ac-btn ac-btn--compact"
              onClick={onRest}
              data-testid="shrine-retry-save"
            >
              Retry
            </button>
          </div>
        ) : null}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--ac-space-8)' }}>
          <button
            type="button"
            className="ac-btn ac-btn--primary"
            aria-disabled={shrine.savePending}
            onClick={() => {
              if (!shrine.savePending) {
                onRest();
              }
            }}
            data-testid="shrine-rest-btn"
          >
            <span>{shrine.savePending ? 'Saving Checkpoint...' : 'Rest & Kindle'}</span>
            <span className="ac-hud-label" style={{ color: PALETTE.ember300 }}>
              Save
            </span>
          </button>

          <div
            style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--ac-space-8)' }}
          >
            <button
              type="button"
              className="ac-btn"
              onClick={onOpenCharacterSkills}
              data-testid="shrine-level-skills"
            >
              <span>Level &amp; Skills</span>
            </button>
            <button
              type="button"
              className="ac-btn"
              onClick={onOpenInventory}
              data-testid="shrine-inventory"
            >
              <span>Inventory</span>
            </button>
          </div>
        </div>

        <div style={{ borderTop: `1px solid ${PALETTE.ash700}`, paddingTop: 'var(--ac-space-12)' }}>
          <h2 className="ac-hud-label" style={{ margin: '0 0 8px 0', color: PALETTE.bone100 }}>
            Fast Travel
          </h2>
          {shrine.fastTravelBlockedReason ? (
            <p style={{ margin: 0, fontSize: '13px', color: PALETTE.ember300 }}>
              {shrine.fastTravelBlockedReason}
            </p>
          ) : shrine.fastTravelTargets.length === 0 ? (
            <p style={{ margin: 0, fontSize: '13px', color: PALETTE.muted400 }}>
              No other unlocked shrines available yet.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--ac-space-8)' }}>
              {shrine.fastTravelTargets.map((target) => (
                <button
                  key={target.id}
                  type="button"
                  className="ac-btn"
                  onClick={() => onFastTravel(target.id)}
                  data-testid={`shrine-travel-${target.id}`}
                >
                  <span>{target.name}</span>
                  <span style={{ fontSize: '12px', color: PALETTE.muted400 }}>
                    {target.chunkName}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Death Screen                                                               */
/* -------------------------------------------------------------------------- */

export interface DeathScreenProps {
  readonly death: DeathUiState;
  readonly onReturnToShrine: () => void;
  readonly onReturnToMainMenu: () => void;
}

export function DeathScreen({ death, onReturnToShrine, onReturnToMainMenu }: DeathScreenProps) {
  return (
    <div
      style={{
        ...modalBackdropStyle,
        backgroundColor: 'rgba(10, 12, 14, 0.92)',
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="ac-death-title"
      data-testid="death-screen"
    >
      <section
        className="ac-modal"
        style={{
          maxWidth: '480px',
          maxHeight: 'calc(100vh - 2 * var(--ac-safe-margin))',
          overflowY: 'auto',
          borderTopColor: PALETTE.blood600,
          textAlign: 'center',
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--ac-space-16)',
        }}
      >
        <h1
          id="ac-death-title"
          className="ac-serif-section"
          style={{ color: PALETTE.bone100, letterSpacing: '0.14em' }}
        >
          THE EMBER FADES
        </h1>

        <p className="ac-tabular" style={{ margin: 0, fontSize: '15px', color: PALETTE.ember300 }}>
          {death.droppedCindersAmount > 0
            ? `${death.droppedCindersAmount} Cinders dropped near your fall.`
            : 'No unspent Cinders were lost.'}
        </p>

        <p style={{ margin: 0, fontSize: '14px', color: PALETTE.muted400 }}>
          Checkpoint: <strong style={{ color: PALETTE.bone100 }}>{death.checkpointName}</strong>
        </p>

        {!death.inputReady ? (
          <p role="status" style={{ margin: 0, fontSize: '13px', color: PALETTE.muted400 }}>
            Settling death state...
          </p>
        ) : null}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--ac-space-8)' }}>
          <button
            type="button"
            className="ac-btn ac-btn--primary"
            aria-disabled={!death.inputReady}
            onClick={() => {
              if (death.inputReady) {
                onReturnToShrine();
              }
            }}
            data-testid="death-respawn-btn"
          >
            <span>Return to Shrine</span>
          </button>
          <button
            type="button"
            className="ac-btn"
            aria-disabled={!death.inputReady}
            onClick={() => {
              if (death.inputReady) {
                onReturnToMainMenu();
              }
            }}
            data-testid="death-menu-btn"
          >
            <span>Main Menu</span>
          </button>
        </div>
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Completion Screen                                                          */
/* -------------------------------------------------------------------------- */

export interface CompletionScreenProps {
  readonly completion: CompletionUiState;
  readonly onContinue: () => void;
  readonly onReturnToMainMenu: () => void;
}

export function CompletionScreen({
  completion,
  onContinue,
  onReturnToMainMenu,
}: CompletionScreenProps) {
  return (
    <div
      style={{
        ...modalBackdropStyle,
        backgroundColor: 'rgba(10, 12, 14, 0.9)',
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="ac-completion-title"
      data-testid="completion-screen"
    >
      <section
        className="ac-modal"
        style={{
          maxWidth: '520px',
          maxHeight: 'calc(100vh - 2 * var(--ac-safe-margin))',
          overflowY: 'auto',
          borderTopColor: PALETTE.gold500,
          textAlign: 'center',
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--ac-space-16)',
        }}
      >
        <p className="ac-hud-label" style={{ margin: 0, color: PALETTE.ember300 }}>
          Hollow Guard Vanquished
        </p>
        <h1
          id="ac-completion-title"
          className="ac-serif-section"
          style={{ color: PALETTE.bone100, letterSpacing: '0.1em' }}
        >
          THE FIRST EMBER RESTORED
        </h1>

        <div
          className="ac-panel ac-tabular"
          style={{
            padding: 'var(--ac-space-12)',
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '8px 16px',
            fontSize: '14px',
            textAlign: 'left',
          }}
        >
          <div>
            <div style={{ color: PALETTE.muted400 }}>Boss Status</div>
            <strong style={{ color: PALETTE.ember300 }}>
              {completion.bossDefeated ? 'Defeated' : 'Active'}
            </strong>
          </div>
          <div>
            <div style={{ color: PALETTE.muted400 }}>Quests</div>
            <strong>
              {completion.completedQuestsCount} / {completion.totalQuests}
            </strong>
          </div>
          <div>
            <div style={{ color: PALETTE.muted400 }}>Hero Level</div>
            <strong>Lv. {completion.level}</strong>
          </div>
          <div>
            <div style={{ color: PALETTE.muted400 }}>Cinders</div>
            <strong>{completion.cinders}</strong>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 'var(--ac-space-12)', justifyContent: 'center' }}>
          <button
            type="button"
            className="ac-btn ac-btn--primary"
            onClick={onContinue}
            data-testid="completion-continue"
          >
            Continue
          </button>
          <button
            type="button"
            className="ac-btn"
            onClick={onReturnToMainMenu}
            data-testid="completion-main-menu"
          >
            Main Menu
          </button>
        </div>
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Settings Modal                                                             */
/* -------------------------------------------------------------------------- */

const BINDING_LABELS: Readonly<Record<BindableInputId, string>> = {
  moveForward: 'Move Forward',
  moveBackward: 'Move Backward',
  moveLeft: 'Move Left',
  moveRight: 'Move Right',
  sprint: 'Sprint',
  dodge: 'Dodge',
  lightAttack: 'Light Attack',
  heavyAttack: 'Heavy Attack',
  guard: 'Guard',
  parry: 'Parry',
  lockOn: 'Lock-On',
  interact: 'Interact',
  heal: 'Ember Flask',
  skill1: 'Skill 1 (Ashen Strike)',
  skill2: 'Skill 2 (Ember Shield)',
  cycleTargetLeft: 'Cycle Target Left',
  cycleTargetRight: 'Cycle Target Right',
  menuInventory: 'Inventory',
  menuSkills: 'Skills',
  menuQuest: 'Quest Log',
  menuMap: 'Region Map',
  pause: 'Pause / Back',
};

export interface SettingsModalProps {
  readonly settings: SettingsUiState;
  readonly showNumericBoss?: boolean;
  readonly onToggleNumericBoss?: () => void;
  readonly onUpdateDraft: (patch: SettingsDraftPatch) => void;
  readonly onApply: () => void;
  readonly onReset: () => void;
  readonly onBack: () => void;
}

type SettingsTabId = 'graphics' | 'audio' | 'controls' | 'accessibility';

export function SettingsModal({
  settings,
  showNumericBoss = true,
  onToggleNumericBoss,
  onUpdateDraft,
  onApply,
  onReset,
  onBack,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTabId>('graphics');
  const [listeningAction, setListeningAction] = useState<BindableInputId | null>(null);
  const { draft } = settings;

  useEffect(() => {
    if (!listeningAction) {
      return;
    }

    const handleKey = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') {
        setListeningAction(null);
        return;
      }
      onUpdateDraft({
        keyBindingChange: {
          action: listeningAction,
          code: event.code,
        },
      });
      setListeningAction(null);
    };

    window.addEventListener('keydown', handleKey, true);
    return () => {
      window.removeEventListener('keydown', handleKey, true);
    };
  }, [listeningAction, onUpdateDraft]);

  return (
    <div
      style={modalBackdropStyle}
      role="dialog"
      aria-modal="true"
      aria-labelledby="ac-settings-title"
      data-testid="settings-modal"
    >
      <section
        className="ac-modal"
        style={{
          maxWidth: '680px',
          maxHeight: 'calc(100vh - 2 * var(--ac-safe-margin))',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--ac-space-16)',
        }}
      >
        <header
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 'var(--ac-space-8)',
            paddingBottom: 'var(--ac-space-12)',
            borderBottom: `1px solid ${PALETTE.ash700}`,
          }}
        >
          <h1 id="ac-settings-title" className="ac-serif-card">
            SETTINGS
          </h1>
          <div
            style={{ display: 'flex', gap: 'var(--ac-space-8)', flexWrap: 'wrap' }}
            role="tablist"
          >
            {(
              [
                { id: 'graphics', label: 'Graphics' },
                { id: 'audio', label: 'Audio' },
                { id: 'controls', label: 'Controls' },
                { id: 'accessibility', label: 'Accessibility' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                className={`ac-btn ac-btn--compact ${activeTab === tab.id ? 'ac-btn--active' : ''}`}
                onClick={() => setActiveTab(tab.id)}
                data-testid={`settings-tab-${tab.id}`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </header>

        {settings.conflictWarning ? (
          <div
            role="alert"
            data-testid="settings-conflict-warning"
            style={{
              padding: 'var(--ac-space-8) var(--ac-space-12)',
              backgroundColor: 'rgba(125, 36, 42, 0.28)',
              border: `1px solid ${PALETTE.blood600}`,
              fontSize: '13px',
              color: PALETTE.bone100,
            }}
          >
            {settings.conflictWarning}
          </div>
        ) : null}

        {activeTab === 'graphics' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--ac-space-12)' }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '12px',
              }}
            >
              <div>
                <strong>Render Quality Tier</strong>
                <div style={{ fontSize: '13px', color: PALETTE.muted400 }}>
                  Applies cleanly at safe simulation boundaries.
                </div>
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  className={`ac-btn ac-btn--compact ${draft.qualityTier === 'high' ? 'ac-btn--active' : ''}`}
                  aria-pressed={draft.qualityTier === 'high'}
                  onClick={() => onUpdateDraft({ qualityTier: 'high' })}
                  data-testid="settings-quality-high"
                >
                  High
                </button>
                <button
                  type="button"
                  className={`ac-btn ac-btn--compact ${draft.qualityTier === 'low' ? 'ac-btn--active' : ''}`}
                  aria-pressed={draft.qualityTier === 'low'}
                  onClick={() => onUpdateDraft({ qualityTier: 'low' })}
                  data-testid="settings-quality-low"
                >
                  Low
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {activeTab === 'audio' ? (
          <div
            className="ac-tabular"
            style={{ display: 'flex', flexDirection: 'column', gap: 'var(--ac-space-12)' }}
          >
            {(
              [
                { key: 'master', label: 'Master Volume', value: draft.audio.master },
                { key: 'ambience', label: 'Soundscape / Ambience', value: draft.audio.ambience },
                { key: 'sfx', label: 'SFX Volume', value: draft.audio.sfx },
              ] as const
            ).map((slider) => (
              <label
                key={slider.key}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                }}
              >
                <span>{slider.label}</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={slider.value}
                    onChange={(e) =>
                      onUpdateDraft({ audio: { [slider.key]: Number(e.target.value) } })
                    }
                    data-testid={`settings-audio-${slider.key}`}
                  />
                  <span style={{ minWidth: '42px', textAlign: 'right', color: PALETTE.muted400 }}>
                    {Math.round(slider.value * 100)}%
                  </span>
                </div>
              </label>
            ))}

            <button
              type="button"
              role="switch"
              aria-checked={draft.audio.muted}
              className={`ac-btn ${draft.audio.muted ? 'ac-btn--active' : ''}`}
              onClick={() => onUpdateDraft({ audio: { muted: !draft.audio.muted } })}
              data-testid="settings-audio-mute"
            >
              <span>Mute All Audio</span>
              <span className="ac-hud-label">{draft.audio.muted ? 'MUTED' : 'ACTIVE'}</span>
            </button>
          </div>
        ) : null}

        {activeTab === 'controls' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--ac-space-12)' }}>
            <label
              className="ac-tabular"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
              }}
            >
              <span>Mouse Sensitivity</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <input
                  type="range"
                  min={0.2}
                  max={2.5}
                  step={0.1}
                  value={draft.cameraSensitivity}
                  onChange={(e) => onUpdateDraft({ cameraSensitivity: Number(e.target.value) })}
                  data-testid="settings-sensitivity"
                />
                <span style={{ minWidth: '42px', textAlign: 'right', color: PALETTE.muted400 }}>
                  {draft.cameraSensitivity.toFixed(1)}
                </span>
              </div>
            </label>

            <div
              style={{
                maxHeight: '220px',
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
                padding: '4px 6px',
              }}
            >
              {ALL_BINDABLE_INPUT_IDS.map((actionId) => {
                const isListening = listeningAction === actionId;
                const code = draft.keyBindings[actionId] ?? 'Unbound';
                return (
                  <div
                    key={actionId}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                    }}
                  >
                    <span style={{ fontSize: '14px' }}>{BINDING_LABELS[actionId]}</span>
                    <button
                      type="button"
                      className={`ac-btn ac-btn--compact ${isListening ? 'ac-btn--active' : ''}`}
                      data-key-listening={isListening ? 'true' : 'false'}
                      onClick={() => setListeningAction(isListening ? null : actionId)}
                      data-testid={`rebind-${actionId}`}
                    >
                      {isListening ? 'Press Key (Esc Cancel)...' : code}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {activeTab === 'accessibility' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--ac-space-12)' }}>
            <ReducedMotionToggle
              reducedMotion={draft.reducedMotion}
              onToggle={() => onUpdateDraft({ reducedMotion: !draft.reducedMotion })}
            />
            {onToggleNumericBoss ? (
              <button
                type="button"
                role="switch"
                aria-checked={showNumericBoss}
                className={`ac-btn ${showNumericBoss ? 'ac-btn--active' : ''}`}
                onClick={onToggleNumericBoss}
                data-testid="settings-toggle-numeric"
              >
                <span>Boss &amp; HUD Numerals</span>
                <span className="ac-hud-label">{showNumericBoss ? 'VISIBLE' : 'COMPACT'}</span>
              </button>
            ) : null}
          </div>
        ) : null}

        <footer
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 'var(--ac-space-8)',
            paddingTop: 'var(--ac-space-12)',
            borderTop: `1px solid ${PALETTE.ash700}`,
          }}
        >
          <button
            type="button"
            className="ac-btn ac-btn--compact"
            onClick={() => {
              setListeningAction(null);
              onReset();
            }}
            data-testid="settings-reset-btn"
          >
            Reset Defaults
          </button>

          <div style={{ display: 'flex', gap: 'var(--ac-space-8)' }}>
            <button
              type="button"
              className="ac-btn ac-btn--compact"
              onClick={onBack}
              data-testid="settings-back-btn"
            >
              Back [Esc]
            </button>
            <button
              type="button"
              className="ac-btn ac-btn--primary ac-btn--compact"
              aria-disabled={settings.conflictWarning !== null}
              onClick={() => {
                if (settings.conflictWarning === null) {
                  onApply();
                }
              }}
              data-testid="settings-apply-btn"
            >
              Apply
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Error Modal                                                                */
/* -------------------------------------------------------------------------- */

export interface ErrorModalProps {
  readonly error: ErrorModalUiState;
  readonly onRetry: () => void;
  readonly onDismiss: () => void;
}

export function ErrorModal({ error, onRetry, onDismiss }: ErrorModalProps) {
  const safeDismissRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    safeDismissRef.current?.focus();
  }, []);

  return (
    <div
      style={{ ...modalBackdropStyle, zIndex: 60 }}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="ac-error-title"
      data-testid="error-modal"
    >
      <section
        className="ac-modal"
        style={{
          maxWidth: '500px',
          maxHeight: 'calc(100vh - 2 * var(--ac-safe-margin))',
          overflowY: 'auto',
          borderTopColor: PALETTE.blood600,
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--ac-space-12)',
        }}
      >
        <h1 id="ac-error-title" className="ac-serif-card" style={{ color: PALETTE.ember300 }}>
          {error.title}
        </h1>
        <p style={{ margin: 0, fontSize: '15px', lineHeight: '22px', color: PALETTE.bone100 }}>
          {error.message}
        </p>

        <details style={{ fontSize: '13px', color: PALETTE.muted400 }}>
          <summary style={{ cursor: 'pointer', color: PALETTE.bone100 }}>Technical detail</summary>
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
            {error.technicalDetail}
          </pre>
        </details>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--ac-space-8)' }}>
          {error.retryActionId ? (
            <button
              type="button"
              className="ac-btn ac-btn--primary ac-btn--compact"
              onClick={onRetry}
              data-testid="error-retry-btn"
            >
              Retry
            </button>
          ) : null}
          <button
            ref={safeDismissRef}
            type="button"
            className="ac-btn ac-btn--compact"
            onClick={onDismiss}
            data-testid="error-dismiss-btn"
          >
            Dismiss [Esc]
          </button>
        </div>
      </section>
    </div>
  );
}
