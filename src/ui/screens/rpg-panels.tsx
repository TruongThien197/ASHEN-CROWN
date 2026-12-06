import { useState, type CSSProperties } from 'react';
import type { EquipmentSlot, SkillBranch } from '../../data';
import type {
  CharacterAndSkillsUiState,
  GameScreenId,
  InventoryUiState,
  MapUiState,
  PauseUiState,
  QuestsUiState,
  SkillNodeStatus,
  SkillNodeUiEntry,
} from '../../game/rpg/game-session';
import type { HeroAttributeId } from '../../game/rpg/progression-and-skills';
import { PALETTE } from '../tokens/tokens';

const overlayShellStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 30,
  backgroundColor: 'rgba(10, 12, 14, 0.84)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 'var(--ac-safe-margin)',
};

const panelFrameStyle: CSSProperties = {
  width: '100%',
  maxWidth: 'min(1200px, var(--ac-grid-max-width))',
  maxHeight: 'calc(100vh - 2 * var(--ac-safe-margin))',
  overflowY: 'auto',
  padding: 'var(--ac-space-24)',
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--ac-space-16)',
};

const panelHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: 'var(--ac-space-12)',
  paddingBottom: 'var(--ac-space-12)',
  borderBottom: `1px solid ${PALETTE.ash700}`,
};

/* -------------------------------------------------------------------------- */
/* Pause Screen                                                               */
/* -------------------------------------------------------------------------- */

export interface PauseScreenProps {
  readonly pause: PauseUiState;
  readonly onResume: () => void;
  readonly onOpenScreen: (screen: GameScreenId) => void;
  readonly onOpenSettings: () => void;
  readonly onReturnToMainMenu: (saveFirst: boolean) => void;
}

export function PauseScreen({
  pause,
  onResume,
  onOpenScreen,
  onOpenSettings,
  onReturnToMainMenu,
}: PauseScreenProps) {
  const [confirmUnsafeQuit, setConfirmUnsafeQuit] = useState(false);

  return (
    <div
      style={overlayShellStyle}
      role="dialog"
      aria-modal="true"
      aria-labelledby="ac-pause-title"
      data-testid="pause-menu"
    >
      <section
        className="ac-panel"
        style={{
          width: '100%',
          maxWidth: '460px',
          maxHeight: 'calc(100vh - 2 * var(--ac-safe-margin))',
          overflowY: 'auto',
          padding: 'var(--ac-space-24)',
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--ac-space-16)',
        }}
      >
        <header
          style={{
            paddingBottom: 'var(--ac-space-12)',
            borderBottom: `1px solid ${PALETTE.ash700}`,
            textAlign: 'center',
          }}
        >
          <p className="ac-hud-label" style={{ margin: '0 0 4px 0', color: PALETTE.ember300 }}>
            Simulation Suspended
          </p>
          <h1 id="ac-pause-title" className="ac-serif-section">
            PAUSED
          </h1>
          {pause.requiresExplicitResume ? (
            <p
              style={{
                margin: '8px 0 0 0',
                fontSize: '13px',
                lineHeight: '18px',
                color: PALETTE.ember300,
              }}
            >
              {pause.pauseReason === 'visibility-hidden' || pause.pauseReason === 'window-blur'
                ? 'Focus lost — click Resume to continue.'
                : 'Pointer lock released — click Resume to re-engage.'}
            </p>
          ) : null}
        </header>

        <nav
          aria-label="Pause Menu"
          style={{ display: 'flex', flexDirection: 'column', gap: 'var(--ac-space-8)' }}
        >
          <button
            type="button"
            className="ac-btn ac-btn--primary"
            onClick={onResume}
            data-testid="pause-resume"
          >
            <span>Resume</span>
            <span className="ac-hud-label" style={{ color: PALETTE.ember300 }}>
              {pause.requiresExplicitResume ? 'Click' : 'Esc'}
            </span>
          </button>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
              gap: 'var(--ac-space-8)',
            }}
          >
            <button
              type="button"
              className="ac-btn"
              onClick={() => onOpenScreen('inventory')}
              data-testid="pause-inventory"
            >
              <span>Inventory</span>
              <span className="ac-keycap">I</span>
            </button>
            <button
              type="button"
              className="ac-btn"
              onClick={() => onOpenScreen('character-skills')}
              data-testid="pause-skills"
            >
              <span>Skills</span>
              <span className="ac-keycap">K</span>
            </button>
            <button
              type="button"
              className="ac-btn"
              onClick={() => onOpenScreen('quests')}
              data-testid="pause-quests"
            >
              <span>Quests</span>
              <span className="ac-keycap">J</span>
            </button>
            <button
              type="button"
              className="ac-btn"
              onClick={() => onOpenScreen('map')}
              data-testid="pause-map"
            >
              <span>Map</span>
              <span className="ac-keycap">M</span>
            </button>
          </div>

          <button
            type="button"
            className="ac-btn"
            onClick={onOpenSettings}
            data-testid="pause-settings"
          >
            <span>Settings</span>
            <span className="ac-hud-label" style={{ color: PALETTE.muted400 }}>
              Options
            </span>
          </button>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <button
              type="button"
              className="ac-btn"
              aria-disabled={!pause.canSaveAndQuit}
              onClick={() => {
                if (pause.canSaveAndQuit) {
                  onReturnToMainMenu(true);
                }
              }}
              data-testid="pause-save-quit"
            >
              <span>Save &amp; Quit</span>
              <span className="ac-hud-label" style={{ color: PALETTE.muted400 }}>
                {pause.canSaveAndQuit ? 'Safe' : 'Blocked'}
              </span>
            </button>
            {pause.saveQuitDisabledReason ? (
              <p style={{ margin: 0, fontSize: '13px', color: PALETTE.ember300 }}>
                {pause.saveQuitDisabledReason}
              </p>
            ) : null}
          </div>

          {!confirmUnsafeQuit ? (
            <button
              type="button"
              className="ac-btn"
              onClick={() => setConfirmUnsafeQuit(true)}
              data-testid="pause-quit-nosave"
            >
              <span>Quit without Saving</span>
              <span className="ac-hud-label" style={{ color: PALETTE.muted400 }}>
                Menu
              </span>
            </button>
          ) : (
            <div
              className="ac-panel"
              style={{
                padding: 'var(--ac-space-12)',
                borderColor: PALETTE.blood600,
                display: 'flex',
                flexDirection: 'column',
                gap: 'var(--ac-space-8)',
              }}
            >
              <p style={{ margin: 0, fontSize: '13px', color: PALETTE.bone100 }}>
                Return to Main Menu without saving current unsaved changes?
              </p>
              <div
                style={{ display: 'flex', gap: 'var(--ac-space-8)', justifyContent: 'flex-end' }}
              >
                <button
                  type="button"
                  className="ac-btn ac-btn--primary ac-btn--compact"
                  onClick={() => setConfirmUnsafeQuit(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="ac-btn ac-btn--compact"
                  style={{ borderColor: PALETTE.blood600 }}
                  onClick={() => onReturnToMainMenu(false)}
                  data-testid="pause-confirm-quit-nosave"
                >
                  Confirm Quit
                </button>
              </div>
            </div>
          )}
        </nav>
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Inventory & Equipment Screen                                               */
/* -------------------------------------------------------------------------- */

function HeroSilhouetteSvg() {
  return (
    <svg
      width="110"
      height="150"
      viewBox="0 0 110 150"
      fill="none"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <circle
        cx="55"
        cy="75"
        r="50"
        stroke={PALETTE.ash700}
        strokeWidth="1"
        strokeDasharray="3 4"
      />
      <path
        d="M40 34 L45 14 L52 24 L55 8 L58 24 L65 14 L70 34 L65 48 L45 48 Z"
        fill={PALETTE.elevated850}
        stroke={PALETTE.bone100}
        strokeWidth="1.2"
      />
      <path
        d="M24 56 L40 48 L70 48 L86 58 L78 88 L68 92 L42 92 L32 88 Z"
        fill={PALETTE.iron900}
        stroke={PALETTE.ash700}
        strokeWidth="1.4"
      />
      <path
        d="M35 92 L24 140 L86 140 L75 92 Z"
        fill={PALETTE.ink950}
        stroke={PALETTE.ash700}
        strokeWidth="1"
      />
      <path d="M84 64 L96 138" stroke={PALETTE.ember300} strokeWidth="2" />
      <path d="M77 67 L90 64" stroke={PALETTE.gold500} strokeWidth="2" />
      <path
        d="M18 68 L30 62 L32 94 L18 100 Z"
        fill={PALETTE.elevated850}
        stroke={PALETTE.gold500}
        strokeWidth="1.2"
      />
    </svg>
  );
}

export interface InventoryScreenProps {
  readonly inventory: InventoryUiState;
  readonly cinders: number;
  readonly onSetTab: (tab: 'equipment' | 'items') => void;
  readonly onSelectItem: (itemId: string | null) => void;
  readonly onEquipOrUse: (itemId: string) => void;
  readonly onUnequipSlot: (slot: EquipmentSlot) => void;
  readonly onBack: () => void;
}

export function InventoryScreen({
  inventory,
  cinders,
  onSetTab,
  onSelectItem,
  onEquipOrUse,
  onUnequipSlot,
  onBack,
}: InventoryScreenProps) {
  const filteredItems = inventory.items.filter((item) =>
    inventory.activeTab === 'equipment' ? item.kind !== 'consumable' : item.kind === 'consumable',
  );

  const selectedItem =
    filteredItems.find((i) => i.itemId === inventory.selectedItemId) ??
    inventory.items.find((i) => i.itemId === inventory.selectedItemId) ??
    filteredItems[0] ??
    null;

  return (
    <div style={overlayShellStyle} role="dialog" aria-modal="true" aria-labelledby="ac-inv-title">
      <section className="ac-panel" style={panelFrameStyle} data-testid="inventory-panel">
        <header style={panelHeaderStyle}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--ac-space-16)',
              flexWrap: 'wrap',
            }}
          >
            <h1 id="ac-inv-title" className="ac-serif-section">
              INVENTORY
            </h1>
            <div style={{ display: 'flex', gap: 'var(--ac-space-8)' }} role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={inventory.activeTab === 'equipment'}
                className={`ac-btn ac-btn--compact ${inventory.activeTab === 'equipment' ? 'ac-btn--active' : ''}`}
                onClick={() => onSetTab('equipment')}
                data-testid="inventory-tab-equipment"
              >
                Equipment
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inventory.activeTab === 'items'}
                className={`ac-btn ac-btn--compact ${inventory.activeTab === 'items' ? 'ac-btn--active' : ''}`}
                onClick={() => onSetTab('items')}
                data-testid="inventory-tab-items"
              >
                Items
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--ac-space-16)' }}>
            <span className="ac-hud-label ac-tabular" style={{ color: PALETTE.ember300 }}>
              Cinders {cinders}
            </span>
            <button
              type="button"
              className="ac-btn ac-btn--compact"
              onClick={onBack}
              data-testid="inventory-back"
            >
              Back [Esc]
            </button>
          </div>
        </header>

        {/* 7-Slot Equipment Grid */}
        <div
          aria-label="Equipped Gear Slots"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(136px, 1fr))',
            gap: 'var(--ac-space-8)',
          }}
        >
          {inventory.equippedSlots.map((slotEntry) => (
            <div
              key={slotEntry.slot}
              className="ac-panel"
              style={{
                padding: 'var(--ac-space-8) var(--ac-space-12)',
                borderStyle: slotEntry.empty ? 'dashed' : 'solid',
                borderColor: slotEntry.empty ? PALETTE.ash700 : PALETTE.gold500,
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
              }}
              data-testid={`equip-slot-${slotEntry.slot}`}
            >
              <div
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <span
                  className="ac-hud-label"
                  style={{ fontSize: '12px', color: PALETTE.muted400 }}
                >
                  {slotEntry.label}
                </span>
                {!slotEntry.empty && !slotEntry.lockedStarter ? (
                  <button
                    type="button"
                    className="ac-btn ac-btn--compact"
                    style={{ padding: '4px 10px', fontSize: '12px' }}
                    onClick={() => onUnequipSlot(slotEntry.slot)}
                    data-testid={`unequip-${slotEntry.slot}`}
                  >
                    Remove
                  </button>
                ) : null}
              </div>
              <span
                style={{
                  fontSize: '14px',
                  lineHeight: '18px',
                  color: slotEntry.empty ? PALETTE.muted400 : PALETTE.bone100,
                  fontWeight: slotEntry.empty ? 400 : 600,
                }}
              >
                {slotEntry.itemName ?? 'Empty Slot'}
              </span>
            </div>
          ))}
        </div>

        {/* Lower Split: Owned Item List + Hero Silhouette & Compare Stats */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
            gap: 'var(--ac-space-16)',
          }}
        >
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--ac-space-8)',
              maxHeight: '320px',
              overflowY: 'auto',
              padding: '4px 6px',
            }}
          >
            {filteredItems.length === 0 ? (
              <div
                className="ac-panel"
                style={{ padding: 'var(--ac-space-16)', color: PALETTE.muted400 }}
              >
                No items in this category yet.
              </div>
            ) : (
              filteredItems.map((item) => {
                const isSelected = selectedItem?.itemId === item.itemId;
                return (
                  <button
                    key={item.itemId}
                    type="button"
                    className={`ac-btn ${isSelected ? 'ac-btn--active' : ''}`}
                    onClick={() => onSelectItem(item.itemId)}
                    data-testid={`inv-item-${item.itemId}`}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                      <span>{item.name}</span>
                      <span style={{ fontSize: '12px', color: PALETTE.muted400 }}>
                        {item.modifiersSummary}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      {item.equipped ? (
                        <span
                          className="ac-hud-label"
                          style={{ fontSize: '11px', color: PALETTE.ember300 }}
                        >
                          Equipped
                        </span>
                      ) : null}
                      <span
                        className="ac-tabular"
                        style={{ fontSize: '13px', color: PALETTE.muted400 }}
                      >
                        &times;{item.quantity}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <aside
            className="ac-panel"
            style={{
              padding: 'var(--ac-space-16)',
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--ac-space-12)',
            }}
          >
            <div style={{ display: 'flex', gap: 'var(--ac-space-16)', alignItems: 'center' }}>
              <HeroSilhouetteSvg />
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}>
                {selectedItem ? (
                  <>
                    <h2 className="ac-serif-card">{selectedItem.name}</h2>
                    <span
                      className="ac-hud-label"
                      style={{ fontSize: '12px', color: PALETTE.ember300 }}
                    >
                      {selectedItem.kind} {selectedItem.equipped ? '· Equipped' : ''}
                    </span>
                    <p
                      style={{
                        margin: 0,
                        fontSize: '14px',
                        lineHeight: '20px',
                        color: PALETTE.bone100,
                      }}
                    >
                      {selectedItem.description}
                    </p>
                    <p style={{ margin: 0, fontSize: '13px', color: PALETTE.muted400 }}>
                      {selectedItem.modifiersSummary}
                    </p>
                    <div
                      style={{
                        marginTop: '6px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px',
                      }}
                    >
                      <button
                        type="button"
                        className="ac-btn ac-btn--primary"
                        aria-disabled={!(selectedItem.canEquip || selectedItem.canUse)}
                        onClick={() => {
                          if (selectedItem.canEquip || selectedItem.canUse) {
                            onEquipOrUse(selectedItem.itemId);
                          }
                        }}
                        data-testid="inventory-action-btn"
                      >
                        <span>
                          {selectedItem.kind === 'consumable'
                            ? 'Use Item'
                            : selectedItem.equipped
                              ? 'Equipped'
                              : 'Equip'}
                        </span>
                        <span className="ac-hud-label" style={{ fontSize: '12px' }}>
                          {selectedItem.canEquip || selectedItem.canUse ? 'Apply' : 'Locked'}
                        </span>
                      </button>
                      {selectedItem.disabledReason ? (
                        <span style={{ fontSize: '12px', color: PALETTE.muted400 }}>
                          {selectedItem.disabledReason}
                        </span>
                      ) : null}
                    </div>
                  </>
                ) : (
                  <p style={{ margin: 0, color: PALETTE.muted400 }}>Select an item to inspect.</p>
                )}
              </div>
            </div>

            <div
              style={{
                borderTop: `1px solid ${PALETTE.ash700}`,
                paddingTop: 'var(--ac-space-12)',
                display: 'grid',
                gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                gap: 'var(--ac-space-8)',
                fontSize: '13px',
              }}
              className="ac-tabular"
            >
              <div>
                <div style={{ color: PALETTE.muted400 }}>Weapon Power</div>
                <strong>{inventory.compareStats.effectiveWeaponPower}</strong>
              </div>
              <div>
                <div style={{ color: PALETTE.muted400 }}>Defense</div>
                <strong>{inventory.compareStats.defense}</strong>
              </div>
              <div>
                <div style={{ color: PALETTE.muted400 }}>Relic Mult</div>
                <strong>&times;{inventory.compareStats.damageMultiplier.toFixed(2)}</strong>
              </div>
              <div>
                <div style={{ color: PALETTE.muted400 }}>Base Damage</div>
                <strong>{inventory.compareStats.baseWeaponDamage}</strong>
              </div>
              <div>
                <div style={{ color: PALETTE.muted400 }}>Guard Block</div>
                <strong>{Math.round(inventory.compareStats.guardDamageReduction * 100)}%</strong>
              </div>
              <div>
                <div style={{ color: PALETTE.muted400 }}>Guard Arc</div>
                <strong>&plusmn;{inventory.compareStats.guardArcDeg}&deg;</strong>
              </div>
            </div>
          </aside>
        </div>
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Character & 12-Node Skill DAG Screen                                       */
/* -------------------------------------------------------------------------- */

function SkillStatusBadge({ status }: { readonly status: SkillNodeStatus }) {
  if (status === 'unlocked') {
    return (
      <span className="ac-hud-label" style={{ fontSize: '11px', color: PALETTE.ember300 }}>
        &#9670; Unlocked
      </span>
    );
  }
  if (status === 'available') {
    return (
      <span className="ac-hud-label" style={{ fontSize: '11px', color: PALETTE.bone100 }}>
        &#9678; Available
      </span>
    );
  }
  return (
    <span className="ac-hud-label" style={{ fontSize: '11px', color: PALETTE.muted400 }}>
      &#9634; Locked
    </span>
  );
}

export interface CharacterSkillsScreenProps {
  readonly data: CharacterAndSkillsUiState;
  readonly onLevelUp: (attr: HeroAttributeId) => void;
  readonly onSelectNode: (nodeId: string) => void;
  readonly onUnlockNode: (nodeId: string) => void;
  readonly onBack: () => void;
}

const BRANCH_TITLES: Readonly<Record<SkillBranch, string>> = {
  vanguard: 'VANGUARD',
  warden: 'WARDEN',
  ashbound: 'ASHBOUND',
};

export function CharacterSkillsScreen({
  data,
  onLevelUp,
  onSelectNode,
  onUnlockNode,
  onBack,
}: CharacterSkillsScreenProps) {
  const isMaxLevel = data.level >= data.maxLevel;
  const selectedNode =
    data.nodes.find((n) => n.id === data.selectedNodeId) ?? data.nodes[0] ?? null;

  const nodesById = new Map<string, SkillNodeUiEntry>();
  for (const node of data.nodes) {
    nodesById.set(node.id, node);
  }

  const canAffordLevel = data.nextLevelCost !== null && data.cinders >= data.nextLevelCost;
  const canLevelUpNow = data.canSpendHere && !isMaxLevel && canAffordLevel;

  const renderBranchNode = (nodeId: string) => {
    const node = nodesById.get(nodeId);
    if (!node) {
      return null;
    }
    const isSelected = selectedNode?.id === node.id;
    return (
      <button
        key={node.id}
        type="button"
        className={`ac-btn ${isSelected ? 'ac-btn--active' : ''}`}
        style={{
          padding: '8px 10px',
          borderStyle: node.status === 'locked' ? 'dashed' : 'solid',
          borderColor:
            node.status === 'unlocked'
              ? PALETTE.ember500
              : node.status === 'available'
                ? PALETTE.bone100
                : PALETTE.ash700,
          flexDirection: 'column',
          alignItems: 'flex-start',
          gap: '4px',
          width: '100%',
        }}
        onClick={() => onSelectNode(node.id)}
        data-testid={`skill-node-${node.id}`}
      >
        <div
          style={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: '6px' }}
        >
          <strong style={{ fontSize: '13px', lineHeight: '16px' }}>{node.name}</strong>
          <span className="ac-tabular" style={{ fontSize: '11px', color: PALETTE.muted400 }}>
            {node.cost}pt
          </span>
        </div>
        <SkillStatusBadge status={node.status} />
      </button>
    );
  };

  return (
    <div
      style={overlayShellStyle}
      role="dialog"
      aria-modal="true"
      aria-labelledby="ac-skills-title"
    >
      <section className="ac-panel" style={panelFrameStyle} data-testid="skills-panel">
        <header style={panelHeaderStyle}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--ac-space-16)',
              flexWrap: 'wrap',
            }}
          >
            <h1 id="ac-skills-title" className="ac-serif-section">
              CHARACTER &amp; SKILLS
            </h1>
            <span className="ac-hud-label ac-tabular" style={{ color: PALETTE.ember300 }}>
              Level {data.level}/{data.maxLevel} {isMaxLevel ? '· MAX LEVEL' : ''}
            </span>
            <span className="ac-hud-label ac-tabular" style={{ color: PALETTE.bone100 }}>
              Skill Points: {data.skillPoints}
            </span>
            <span className="ac-hud-label ac-tabular" style={{ color: PALETTE.muted400 }}>
              Cinders: {data.cinders}
            </span>
          </div>
          <button
            type="button"
            className="ac-btn ac-btn--compact"
            onClick={onBack}
            data-testid="skills-back"
          >
            Back [Esc]
          </button>
        </header>

        {!data.canSpendHere && data.readOnlyReason ? (
          <div
            role="status"
            data-testid="skills-readonly-banner"
            style={{
              padding: 'var(--ac-space-8) var(--ac-space-12)',
              backgroundColor: 'rgba(70, 99, 106, 0.22)',
              border: `1px solid ${PALETTE.veil500}`,
              borderLeft: `2px solid ${PALETTE.bone100}`,
              fontSize: '14px',
              color: PALETTE.bone100,
            }}
          >
            Read-Only View: {data.readOnlyReason}
          </div>
        ) : null}

        {/* Attributes & Derived Stats */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            gap: 'var(--ac-space-16)',
          }}
        >
          <div
            className="ac-panel"
            style={{
              padding: 'var(--ac-space-12)',
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--ac-space-8)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="ac-hud-label" style={{ color: PALETTE.ember300 }}>
                Attributes
              </span>
              <span className="ac-tabular" style={{ fontSize: '13px', color: PALETTE.muted400 }}>
                {data.nextLevelCost !== null
                  ? `Next Level: ${data.nextLevelCost} Cinders`
                  : 'MAX LEVEL'}
              </span>
            </div>
            {(
              [
                { id: 'vit', label: 'VIT', val: data.stats.vit, formula: '+12 Max HP' },
                { id: 'end', label: 'END', val: data.stats.end, formula: '+8 Max Stamina' },
                { id: 'str', label: 'STR', val: data.stats.str, formula: '+2 Weapon Power' },
                { id: 'will', label: 'WILL', val: data.stats.will, formula: '+6% Skill Damage' },
              ] as const
            ).map((attr) => (
              <div
                key={attr.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 'var(--ac-space-8)',
                }}
              >
                <div>
                  <strong className="ac-tabular">
                    {attr.label} {attr.val}
                  </strong>
                  <span style={{ marginLeft: '8px', fontSize: '12px', color: PALETTE.muted400 }}>
                    ({attr.formula})
                  </span>
                </div>
                <button
                  type="button"
                  className="ac-btn ac-btn--compact"
                  aria-disabled={!canLevelUpNow}
                  onClick={() => {
                    if (canLevelUpNow) {
                      onLevelUp(attr.id);
                    }
                  }}
                  data-testid={`level-up-${attr.id}`}
                >
                  {attr.label} +
                </button>
              </div>
            ))}
          </div>

          <div
            className="ac-panel ac-tabular"
            style={{
              padding: 'var(--ac-space-12)',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))',
              gap: '8px 12px',
              fontSize: '13px',
            }}
          >
            <div>
              <div style={{ color: PALETTE.muted400 }}>HP</div>
              <strong>{data.derivedStats.maxHp}</strong>
            </div>
            <div>
              <div style={{ color: PALETTE.muted400 }}>STA</div>
              <strong>{data.derivedStats.maxStamina}</strong>
            </div>
            <div>
              <div style={{ color: PALETTE.muted400 }}>STR · Power</div>
              <strong>
                {data.stats.str} ({data.derivedStats.effectiveWeaponPower})
              </strong>
            </div>
            <div>
              <div style={{ color: PALETTE.muted400 }}>WILL · Skill</div>
              <strong>
                {data.stats.will} (+{data.derivedStats.totalSkillDamagePct}%)
              </strong>
            </div>
            <div>
              <div style={{ color: PALETTE.muted400 }}>Defense</div>
              <strong>{data.derivedStats.defense}</strong>
            </div>
            <div>
              <div style={{ color: PALETTE.muted400 }}>Flask Heal</div>
              <strong>{data.derivedStats.flaskHealAmount} HP</strong>
            </div>
            <div>
              <div style={{ color: PALETTE.muted400 }}>Dodge Cost</div>
              <strong>{data.derivedStats.dodgeStaminaCost} STA</strong>
            </div>
            <div>
              <div style={{ color: PALETTE.muted400 }}>Resonance</div>
              <strong>{data.derivedStats.maxResonance}</strong>
            </div>
          </div>
        </div>

        {/* 3-Branch 12-Node Skill DAG */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            gap: 'var(--ac-space-12)',
          }}
        >
          {/* VANGUARD: V1 -> V2 -> V3 and V1 -> V4 */}
          <div
            className="ac-panel"
            style={{
              padding: 'var(--ac-space-12)',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <h2 className="ac-hud-label" style={{ margin: 0, color: PALETTE.ember300 }}>
              {BRANCH_TITLES.vanguard}
            </h2>
            {renderBranchNode('skill-v1')}
            <div
              style={{
                paddingLeft: '14px',
                borderLeft: `2px solid ${PALETTE.ash700}`,
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              {renderBranchNode('skill-v2')}
              <div style={{ paddingLeft: '14px', borderLeft: `2px solid ${PALETTE.ash700}` }}>
                {renderBranchNode('skill-v3')}
              </div>
              {renderBranchNode('skill-v4')}
            </div>
          </div>

          {/* WARDEN: W1 -> W2 -> W3 and W1 -> W4 */}
          <div
            className="ac-panel"
            style={{
              padding: 'var(--ac-space-12)',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <h2 className="ac-hud-label" style={{ margin: 0, color: PALETTE.gold500 }}>
              {BRANCH_TITLES.warden}
            </h2>
            {renderBranchNode('skill-w1')}
            <div
              style={{
                paddingLeft: '14px',
                borderLeft: `2px solid ${PALETTE.ash700}`,
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              {renderBranchNode('skill-w2')}
              <div style={{ paddingLeft: '14px', borderLeft: `2px solid ${PALETTE.ash700}` }}>
                {renderBranchNode('skill-w3')}
              </div>
              {renderBranchNode('skill-w4')}
            </div>
          </div>

          {/* ASHBOUND: A1 -> A2 -> A3 -> A4 */}
          <div
            className="ac-panel"
            style={{
              padding: 'var(--ac-space-12)',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <h2 className="ac-hud-label" style={{ margin: 0, color: PALETTE.bone100 }}>
              {BRANCH_TITLES.ashbound}
            </h2>
            {renderBranchNode('skill-a1')}
            <div
              style={{
                paddingLeft: '14px',
                borderLeft: `2px solid ${PALETTE.ash700}`,
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              {renderBranchNode('skill-a2')}
              <div
                style={{
                  paddingLeft: '14px',
                  borderLeft: `2px solid ${PALETTE.ash700}`,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                {renderBranchNode('skill-a3')}
                <div style={{ paddingLeft: '14px', borderLeft: `2px solid ${PALETTE.ash700}` }}>
                  {renderBranchNode('skill-a4')}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Selected Node Inspector */}
        {selectedNode ? (
          <footer
            className="ac-panel"
            style={{
              padding: 'var(--ac-space-12) var(--ac-space-16)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 'var(--ac-space-12)',
            }}
          >
            <div
              style={{ display: 'flex', flexDirection: 'column', gap: '4px', flex: '1 1 320px' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <strong className="ac-serif-card">{selectedNode.name}</strong>
                <SkillStatusBadge status={selectedNode.status} />
                <span className="ac-tabular" style={{ fontSize: '12px', color: PALETTE.muted400 }}>
                  Cost: {selectedNode.cost} pt · Prereq:{' '}
                  {selectedNode.prerequisiteIds.length > 0
                    ? selectedNode.prerequisiteIds
                        .map((id) => nodesById.get(id)?.name ?? id)
                        .join(', ')
                    : 'None'}
                </span>
              </div>
              <p style={{ margin: 0, fontSize: '14px', color: PALETTE.bone100 }}>
                {selectedNode.description}
              </p>
              {selectedNode.unlockDisabledReason ? (
                <p style={{ margin: 0, fontSize: '13px', color: PALETTE.ember300 }}>
                  {selectedNode.unlockDisabledReason}
                </p>
              ) : null}
            </div>

            <button
              type="button"
              className="ac-btn ac-btn--primary"
              aria-disabled={!(data.canSpendHere && selectedNode.status === 'available')}
              onClick={() => {
                if (data.canSpendHere && selectedNode.status === 'available') {
                  onUnlockNode(selectedNode.id);
                }
              }}
              data-testid="skill-unlock-btn"
            >
              <span>
                {selectedNode.status === 'unlocked'
                  ? 'Unlocked'
                  : `Unlock (${selectedNode.cost} pt)`}
              </span>
            </button>
          </footer>
        ) : null}
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Quest Log Screen                                                           */
/* -------------------------------------------------------------------------- */

export interface QuestLogScreenProps {
  readonly quests: QuestsUiState;
  readonly onSetFilter: (filter: 'main' | 'side') => void;
  readonly onSelectQuest: (questId: string) => void;
  readonly onBack: () => void;
}

export function QuestLogScreen({
  quests,
  onSetFilter,
  onSelectQuest,
  onBack,
}: QuestLogScreenProps) {
  const filtered = quests.quests.filter((q) => q.kind === quests.activeFilter);
  const selected = filtered.find((q) => q.id === quests.selectedQuestId) ?? filtered[0] ?? null;

  return (
    <div
      style={overlayShellStyle}
      role="dialog"
      aria-modal="true"
      aria-labelledby="ac-quests-title"
    >
      <section className="ac-panel" style={panelFrameStyle} data-testid="quests-panel">
        <header style={panelHeaderStyle}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--ac-space-16)',
              flexWrap: 'wrap',
            }}
          >
            <h1 id="ac-quests-title" className="ac-serif-section">
              QUEST LOG
            </h1>
            <div style={{ display: 'flex', gap: 'var(--ac-space-8)' }} role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={quests.activeFilter === 'main'}
                className={`ac-btn ac-btn--compact ${quests.activeFilter === 'main' ? 'ac-btn--active' : ''}`}
                onClick={() => onSetFilter('main')}
                data-testid="quests-tab-main"
              >
                Main
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={quests.activeFilter === 'side'}
                className={`ac-btn ac-btn--compact ${quests.activeFilter === 'side' ? 'ac-btn--active' : ''}`}
                onClick={() => onSetFilter('side')}
                data-testid="quests-tab-side"
              >
                Side
              </button>
            </div>
          </div>

          <button
            type="button"
            className="ac-btn ac-btn--compact"
            onClick={onBack}
            data-testid="quests-back"
          >
            Back [Esc]
          </button>
        </header>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            gap: 'var(--ac-space-16)',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--ac-space-8)' }}>
            {filtered.map((quest) => {
              const isSelected = selected?.id === quest.id;
              return (
                <button
                  key={quest.id}
                  type="button"
                  className={`ac-btn ${isSelected ? 'ac-btn--active' : ''}`}
                  onClick={() => onSelectQuest(quest.id)}
                  data-testid={`quest-entry-${quest.id}`}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    <strong>{quest.title}</strong>
                    <span
                      className="ac-tabular"
                      style={{ fontSize: '12px', color: PALETTE.muted400 }}
                    >
                      Steps {quest.completedStepCount}/{quest.totalSteps}
                    </span>
                  </div>
                  <span
                    className="ac-hud-label"
                    style={{
                      fontSize: '11px',
                      color: quest.completed ? PALETTE.ember300 : PALETTE.bone100,
                    }}
                  >
                    {quest.completed ? 'Completed' : 'Active'}
                  </span>
                </button>
              );
            })}
          </div>

          <aside
            className="ac-panel"
            style={{
              padding: 'var(--ac-space-16)',
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--ac-space-12)',
            }}
          >
            {selected ? (
              <>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <h2 className="ac-serif-card">{selected.title}</h2>
                  <span
                    className="ac-hud-label"
                    style={{ fontSize: '12px', color: PALETTE.ember300 }}
                  >
                    {selected.completed ? 'Completed' : 'In Progress'}
                  </span>
                </div>
                <p
                  style={{
                    margin: 0,
                    fontSize: '15px',
                    lineHeight: '22px',
                    color: PALETTE.bone100,
                  }}
                >
                  {selected.summary}
                </p>
                <div
                  style={{
                    padding: 'var(--ac-space-12)',
                    backgroundColor: 'rgba(10, 12, 14, 0.72)',
                    borderLeft: `2px solid ${PALETTE.gold500}`,
                  }}
                >
                  <div
                    className="ac-hud-label"
                    style={{ fontSize: '12px', color: PALETTE.ember300 }}
                  >
                    Current Step: {selected.currentStepTitle}
                  </div>
                  <p style={{ margin: '4px 0 0 0', fontSize: '14px', color: PALETTE.bone100 }}>
                    {selected.currentStepDescription}
                  </p>
                </div>
                <div className="ac-tabular" style={{ fontSize: '13px', color: PALETTE.muted400 }}>
                  Reward: {selected.rewardCinders} Cinders
                  {selected.rewardItemId ? ` · Relic (${selected.rewardItemId})` : ''}
                </div>
              </>
            ) : (
              <p style={{ margin: 0, color: PALETTE.muted400 }}>No quests in this category.</p>
            )}
          </aside>
        </div>
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Authored Schematic Region Map Screen                                       */
/* -------------------------------------------------------------------------- */

export interface RegionMapScreenProps {
  readonly map: MapUiState;
  readonly onBack: () => void;
}

const SCHEMATIC_NODE_COORDS: Readonly<Record<string, { readonly x: number; readonly y: number }>> =
  {
    'hub-last-hearth': { x: 110, y: 180 },
    'subzone-village': { x: 300, y: 275 },
    'subzone-woods': { x: 505, y: 235 },
    'subzone-chapel': { x: 650, y: 120 },
    'dungeon-crypt': { x: 370, y: 68 },
  };

const SHORTCUT_LABEL_OFFSETS: Readonly<
  Record<string, { readonly dx: number; readonly dy: number }>
> = {
  'shortcut-village-gate': { dx: -29, dy: 20 },
  'shortcut-chapel-bridge': { dx: 26, dy: 12 },
  'shortcut-crypt-lift': { dx: -16, dy: -14 },
};

export function RegionMapScreen({ map, onBack }: RegionMapScreenProps) {
  const nodeMap = new Map(map.nodes.map((n) => [n.chunkId, n]));
  const shrinesByChunk = new Map(map.shrines.map((s) => [s.chunkId, s]));

  const primaryEdges: ReadonlyArray<readonly [string, string]> = [
    ['subzone-village', 'subzone-woods'],
    ['subzone-woods', 'subzone-chapel'],
    ['subzone-chapel', 'dungeon-crypt'],
    ['hub-last-hearth', 'subzone-woods'],
  ];

  return (
    <div style={overlayShellStyle} role="dialog" aria-modal="true" aria-labelledby="ac-map-title">
      <section className="ac-panel" style={panelFrameStyle} data-testid="map-panel">
        <header style={panelHeaderStyle}>
          <div>
            <h1 id="ac-map-title" className="ac-serif-section">
              REGION MAP — ASHEN MARCH
            </h1>
            <p style={{ margin: '4px 0 0 0', fontSize: '14px', color: PALETTE.muted400 }}>
              Location: <strong style={{ color: PALETTE.bone100 }}>{map.activeChunkName}</strong> ·
              Objective: <strong style={{ color: PALETTE.ember300 }}>{map.currentObjective}</strong>
            </p>
          </div>
          <button
            type="button"
            className="ac-btn ac-btn--compact"
            onClick={onBack}
            data-testid="map-back"
          >
            Back [Esc]
          </button>
        </header>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 2fr) minmax(240px, 1fr)',
            gap: 'var(--ac-space-16)',
            alignItems: 'start',
          }}
        >
          {/* Top-down SVG Schematic */}
          <div
            className="ac-panel"
            style={{
              padding: 'var(--ac-space-12)',
              backgroundColor: PALETTE.ink950,
            }}
          >
            <svg
              viewBox="0 0 760 340"
              style={{ width: '100%', height: 'auto', display: 'block' }}
              role="img"
              aria-label="Schematic route map of Ashen March connecting Last Hearth, Ruined Village, Ashen Woods, Chapel Ruins, and Hollow Crypt"
            >
              {/* Subtle drafting grid */}
              <rect width="760" height="340" fill={PALETTE.ink950} />
              <line x1="0" y1="170" x2="760" y2="170" stroke={PALETTE.iron900} strokeWidth="1" />
              <line x1="380" y1="0" x2="380" y2="340" stroke={PALETTE.iron900} strokeWidth="1" />

              {/* Primary road edges */}
              {primaryEdges.map(([fromId, toId]) => {
                const a = SCHEMATIC_NODE_COORDS[fromId];
                const b = SCHEMATIC_NODE_COORDS[toId];
                if (!a || !b) {
                  return null;
                }
                const known =
                  (nodeMap.get(fromId)?.discovered ?? false) &&
                  (nodeMap.get(toId)?.discovered ?? false);
                return (
                  <line
                    key={`${fromId}-${toId}`}
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    stroke={known ? PALETTE.bone100 : PALETTE.ash700}
                    strokeOpacity={known ? 0.6 : 0.4}
                    strokeWidth="2"
                  />
                );
              })}

              {/* Shortcut links */}
              {map.shortcuts.map((sc) => {
                const a = SCHEMATIC_NODE_COORDS[sc.connectsChunks[0]];
                const b = SCHEMATIC_NODE_COORDS[sc.connectsChunks[1]];
                if (!a || !b) {
                  return null;
                }
                const offset = SHORTCUT_LABEL_OFFSETS[sc.id] ?? { dx: 0, dy: -16 };
                const labelX = (a.x + b.x) / 2 + offset.dx;
                const labelY = (a.y + b.y) / 2 + offset.dy;
                return (
                  <g key={sc.id}>
                    <line
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke={sc.opened ? PALETTE.ember300 : PALETTE.ash700}
                      strokeWidth={sc.opened ? '2.5' : '1.75'}
                      strokeDasharray={sc.opened ? undefined : '5 5'}
                    />
                    <rect
                      x={labelX - 42}
                      y={labelY - 10}
                      width="84"
                      height="18"
                      rx="3"
                      fill={PALETTE.ink950}
                      stroke={sc.opened ? PALETTE.ember500 : PALETTE.ash700}
                      strokeWidth="1"
                    />
                    <text
                      x={labelX}
                      y={labelY + 3}
                      textAnchor="middle"
                      fill={sc.opened ? PALETTE.ember300 : PALETTE.muted400}
                      fontSize="10"
                      fontFamily="system-ui, sans-serif"
                    >
                      {sc.opened ? 'Shortcut Open' : 'Locked Gate'}
                    </text>
                  </g>
                );
              })}

              {/* Zone Nodes */}
              {map.nodes.map((node) => {
                const coords = SCHEMATIC_NODE_COORDS[node.chunkId];
                if (!coords) {
                  return null;
                }
                const shrine = shrinesByChunk.get(node.chunkId);
                return (
                  <g key={node.chunkId} data-testid={`map-node-${node.chunkId}`}>
                    <rect
                      x={coords.x - 68}
                      y={coords.y - 24}
                      width="136"
                      height="48"
                      rx="3"
                      fill={node.current ? PALETTE.elevated850 : PALETTE.iron900}
                      stroke={
                        node.current
                          ? PALETTE.ember300
                          : node.discovered
                            ? PALETTE.bone100
                            : PALETTE.ash700
                      }
                      strokeWidth={node.current ? '2' : '1'}
                      strokeDasharray={node.discovered ? undefined : '4 3'}
                    />
                    <text
                      x={coords.x}
                      y={coords.y - 4}
                      textAnchor="middle"
                      fill={node.discovered ? PALETTE.bone100 : PALETTE.muted400}
                      fontSize="12"
                      fontWeight="600"
                      fontFamily="Georgia, serif"
                    >
                      {node.name}
                    </text>
                    <text
                      x={coords.x}
                      y={coords.y + 13}
                      textAnchor="middle"
                      fill={node.current ? PALETTE.ember300 : PALETTE.muted400}
                      fontSize="10"
                      fontFamily="system-ui, sans-serif"
                    >
                      {node.current
                        ? '[YOU]'
                        : shrine
                          ? shrine.unlocked
                            ? shrine.activeCheckpoint
                              ? '★ Checkpoint'
                              : '◆ Shrine'
                            : '○ Unlit Shrine'
                          : node.discovered
                            ? 'Explored'
                            : 'Undiscovered'}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Legend & Shrines / Shortcuts Summary */}
          <aside
            className="ac-panel"
            style={{
              padding: 'var(--ac-space-12)',
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--ac-space-12)',
              fontSize: '13px',
            }}
          >
            <div>
              <h2 className="ac-hud-label" style={{ margin: '0 0 6px 0', color: PALETTE.ember300 }}>
                Legend
              </h2>
              <ul
                style={{
                  margin: 0,
                  paddingLeft: '18px',
                  color: PALETTE.bone100,
                  lineHeight: '20px',
                }}
              >
                <li>[YOU] — Current Location</li>
                <li>★ — Active Checkpoint Shrine</li>
                <li>◆ — Unlocked Ember Shrine</li>
                <li>Solid Gold Line — Opened Shortcut</li>
                <li>Dashed Line — Locked Shortcut</li>
                <li>??? — Undiscovered Region</li>
              </ul>
            </div>

            <div style={{ borderTop: `1px solid ${PALETTE.ash700}`, paddingTop: '8px' }}>
              <h2 className="ac-hud-label" style={{ margin: '0 0 6px 0', color: PALETTE.bone100 }}>
                Shrines ({map.shrines.filter((s) => s.unlocked).length}/{map.shrines.length})
              </h2>
              {map.shrines.map((sh) => (
                <div
                  key={sh.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    color: PALETTE.muted400,
                  }}
                >
                  <span>{sh.name}</span>
                  <span style={{ color: sh.unlocked ? PALETTE.ember300 : PALETTE.muted400 }}>
                    {sh.activeCheckpoint ? 'Active' : sh.unlocked ? 'Unlocked' : 'Locked'}
                  </span>
                </div>
              ))}
            </div>

            <div style={{ borderTop: `1px solid ${PALETTE.ash700}`, paddingTop: '8px' }}>
              <h2 className="ac-hud-label" style={{ margin: '0 0 6px 0', color: PALETTE.bone100 }}>
                Shortcuts ({map.shortcuts.filter((s) => s.opened).length}/{map.shortcuts.length})
              </h2>
              {map.shortcuts.map((sc) => (
                <div
                  key={sc.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    color: PALETTE.muted400,
                  }}
                >
                  <span>{sc.name}</span>
                  <span style={{ color: sc.opened ? PALETTE.ember300 : PALETTE.muted400 }}>
                    {sc.opened ? 'Opened' : 'Sealed'}
                  </span>
                </div>
              ))}
            </div>
          </aside>
        </div>
      </section>
    </div>
  );
}
