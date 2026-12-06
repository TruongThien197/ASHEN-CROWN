import {
  loadValidatedData,
  type EquipmentSlot,
  type ItemDefinition,
  type ItemsCatalog,
} from '../../data';

export const EQUIPMENT_SLOTS: readonly EquipmentSlot[] = [
  'weapon',
  'shield',
  'helm',
  'chest',
  'greaves',
  'cloak',
  'relic',
] as const;

export const STARTER_ACQUISITION_SOURCE_ID = 'starter-loadout';
export const EMBER_FLASK_ITEM_ID = 'flask-ember';
export const ASH_BALM_ITEM_ID = 'balm-ash';
export const DEFAULT_BASE_WEAPON_DAMAGE = 0;
export const DEFAULT_GUARD_DAMAGE_REDUCTION = 0;
export const DEFAULT_GUARD_ARC_DEG = 0;
export const DEFAULT_RELIC_DAMAGE_MULTIPLIER = 1;
export const DEFAULT_SINGLE_QUANTITY = 1;

export interface EquipmentModifiers {
  readonly baseWeaponDamage: number;
  readonly defense: number;
  readonly damageMultiplier: number;
  readonly guardDamageReduction: number;
  readonly guardArcDeg: number;
}

export type AcquireItemFailureReason =
  'UNKNOWN_ITEM' | 'INVALID_QUANTITY' | 'DUPLICATE_ACQUISITION_SOURCE' | 'MAX_STACK_REACHED';

export type AcquireItemResult =
  | {
      readonly ok: true;
      readonly itemId: string;
      readonly quantityAdded: number;
      readonly newQuantity: number;
      readonly maxStack: number;
      readonly acquisitionSourceId: string | null;
    }
  | {
      readonly ok: false;
      readonly itemId: string;
      readonly reason: AcquireItemFailureReason;
      readonly currentQuantity: number;
      readonly maxStack: number;
      readonly acquisitionSourceId: string | null;
    };

export type EquipItemFailureReason = 'UNKNOWN_ITEM' | 'NOT_OWNED' | 'NOT_EQUIPPABLE';

export type EquipItemResult =
  | {
      readonly ok: true;
      readonly itemId: string;
      readonly slot: EquipmentSlot;
      readonly previousItemId: string | null;
      readonly modifiers: EquipmentModifiers;
    }
  | {
      readonly ok: false;
      readonly itemId: string;
      readonly reason: EquipItemFailureReason;
    };

export type UnequipSlotFailureReason = 'INVALID_SLOT' | 'SLOT_LOCKED_STARTER' | 'ALREADY_EMPTY';

export type UnequipSlotResult =
  | {
      readonly ok: true;
      readonly slot: EquipmentSlot;
      readonly removedItemId: string;
      readonly modifiers: EquipmentModifiers;
    }
  | {
      readonly ok: false;
      readonly slot: EquipmentSlot;
      readonly reason: UnequipSlotFailureReason;
    };

export type ConsumeItemFailureReason = 'UNKNOWN_ITEM' | 'OUT_OF_STOCK';

export type ConsumeItemResult =
  | {
      readonly ok: true;
      readonly itemId: string;
      readonly healAmount: number;
      readonly remainingQuantity: number;
    }
  | {
      readonly ok: false;
      readonly itemId: string;
      readonly reason: ConsumeItemFailureReason;
      readonly remainingQuantity: number;
    };

export interface InventorySavedState {
  readonly ownedItems: Readonly<Record<string, number>>;
  readonly equipped: Readonly<Record<string, string | null>>;
  readonly collectedSourceIds: readonly string[];
}

export interface InventoryEquipmentOptions {
  readonly items?: ItemsCatalog;
}

export interface InventoryEquipmentController {
  acquireItem(itemId: string, quantity?: number, acquisitionSourceId?: string): AcquireItemResult;
  equipItem(itemId: string): EquipItemResult;
  unequipSlot(slot: EquipmentSlot): UnequipSlotResult;
  consumeBalm(): ConsumeItemResult;
  consumeFlaskCharge(): ConsumeItemResult;
  refillFlask(): number;
  getEquipmentModifiers(): EquipmentModifiers;
  getOwnedQuantity(itemId: string): number;
  isOwned(itemId: string): boolean;
  getEquippedItemId(slot: EquipmentSlot): string | null;
  getOwnedItems(): Readonly<Record<string, number>>;
  getEquippedSlots(): Readonly<Record<EquipmentSlot, string | null>>;
  getAllItemDefinitions(): readonly ItemDefinition[];
  getItemDefinition(itemId: string): ItemDefinition | null;
  hasCollectedSource(acquisitionSourceId: string): boolean;
  exportState(): InventorySavedState;
  restoreState(
    ownedItems: Readonly<Record<string, number>>,
    equipped: Readonly<Record<string, string | null>>,
    collectedSourceIds?: readonly string[],
  ): void;
  resetToStarter(): void;
}

let cachedDefaultItems: ItemsCatalog | null = null;

function resolveItemsCatalog(explicit?: ItemsCatalog): ItemsCatalog {
  if (explicit) {
    return explicit;
  }
  if (!cachedDefaultItems) {
    cachedDefaultItems = loadValidatedData().bundle.items;
  }
  return cachedDefaultItems;
}

function isValidSlot(slot: string): slot is EquipmentSlot {
  return EQUIPMENT_SLOTS.includes(slot as EquipmentSlot);
}

export function createInventoryEquipmentController(
  options: InventoryEquipmentOptions = {},
): InventoryEquipmentController {
  const catalog = resolveItemsCatalog(options.items);

  const itemDefs = new Map<string, ItemDefinition>();
  for (const item of catalog.items) {
    itemDefs.set(item.id, item);
  }

  const owned = new Map<string, number>();
  const equipped = new Map<EquipmentSlot, string | null>();
  const collectedSources = new Set<string>();

  function initStarterState(): void {
    owned.clear();
    for (const slot of EQUIPMENT_SLOTS) {
      equipped.set(slot, null);
    }
    collectedSources.clear();
    collectedSources.add(STARTER_ACQUISITION_SOURCE_ID);

    for (const item of catalog.items) {
      if (item.starter) {
        const starterQty =
          item.kind === 'consumable' && item.modifiers.maxCharges !== undefined
            ? Math.min(item.maxStack, item.modifiers.maxCharges)
            : DEFAULT_SINGLE_QUANTITY;
        owned.set(item.id, starterQty);
        if (item.slot !== null) {
          equipped.set(item.slot, item.id);
        }
      } else {
        owned.set(item.id, 0);
      }
    }
  }

  initStarterState();

  function computeEquipmentModifiers(): EquipmentModifiers {
    let baseWeaponDamage = DEFAULT_BASE_WEAPON_DAMAGE;
    let defense = 0;
    let damageMultiplier = DEFAULT_RELIC_DAMAGE_MULTIPLIER;
    let guardDamageReduction = DEFAULT_GUARD_DAMAGE_REDUCTION;
    let guardArcDeg = DEFAULT_GUARD_ARC_DEG;

    for (const slot of EQUIPMENT_SLOTS) {
      const equippedId = equipped.get(slot);
      if (!equippedId) {
        continue;
      }
      const def = itemDefs.get(equippedId);
      if (!def) {
        continue;
      }
      if (def.modifiers.baseDamage !== undefined && slot === 'weapon') {
        baseWeaponDamage = def.modifiers.baseDamage;
      }
      if (def.modifiers.defense !== undefined) {
        defense += def.modifiers.defense;
      }
      if (def.modifiers.damageMultiplier !== undefined) {
        damageMultiplier *= def.modifiers.damageMultiplier;
      }
      if (def.modifiers.guardDamageReduction !== undefined && slot === 'shield') {
        guardDamageReduction = def.modifiers.guardDamageReduction;
      }
      if (def.modifiers.guardArcDeg !== undefined && slot === 'shield') {
        guardArcDeg = def.modifiers.guardArcDeg;
      }
    }

    return {
      baseWeaponDamage,
      defense,
      damageMultiplier,
      guardDamageReduction,
      guardArcDeg,
    };
  }

  function snapshotOwnedItems(): Record<string, number> {
    const record: Record<string, number> = {};
    for (const item of catalog.items) {
      record[item.id] = owned.get(item.id) ?? 0;
    }
    return record;
  }

  function snapshotEquippedSlots(): Record<EquipmentSlot, string | null> {
    return {
      weapon: equipped.get('weapon') ?? null,
      shield: equipped.get('shield') ?? null,
      helm: equipped.get('helm') ?? null,
      chest: equipped.get('chest') ?? null,
      greaves: equipped.get('greaves') ?? null,
      cloak: equipped.get('cloak') ?? null,
      relic: equipped.get('relic') ?? null,
    };
  }

  return {
    acquireItem(
      itemId: string,
      quantity = DEFAULT_SINGLE_QUANTITY,
      acquisitionSourceId?: string,
    ): AcquireItemResult {
      const normalizedSourceId =
        acquisitionSourceId !== undefined && acquisitionSourceId.trim().length > 0
          ? acquisitionSourceId.trim()
          : null;

      const def = itemDefs.get(itemId);
      if (!def) {
        return {
          ok: false,
          itemId,
          reason: 'UNKNOWN_ITEM',
          currentQuantity: 0,
          maxStack: 0,
          acquisitionSourceId: normalizedSourceId,
        };
      }

      const currentQty = owned.get(itemId) ?? 0;
      if (!Number.isInteger(quantity) || quantity <= 0) {
        return {
          ok: false,
          itemId,
          reason: 'INVALID_QUANTITY',
          currentQuantity: currentQty,
          maxStack: def.maxStack,
          acquisitionSourceId: normalizedSourceId,
        };
      }

      if (normalizedSourceId !== null && collectedSources.has(normalizedSourceId)) {
        return {
          ok: false,
          itemId,
          reason: 'DUPLICATE_ACQUISITION_SOURCE',
          currentQuantity: currentQty,
          maxStack: def.maxStack,
          acquisitionSourceId: normalizedSourceId,
        };
      }

      if (currentQty >= def.maxStack || currentQty + quantity > def.maxStack) {
        return {
          ok: false,
          itemId,
          reason: 'MAX_STACK_REACHED',
          currentQuantity: currentQty,
          maxStack: def.maxStack,
          acquisitionSourceId: normalizedSourceId,
        };
      }

      const nextQty = currentQty + quantity;
      owned.set(itemId, nextQty);
      if (normalizedSourceId !== null) {
        collectedSources.add(normalizedSourceId);
      }

      return {
        ok: true,
        itemId,
        quantityAdded: quantity,
        newQuantity: nextQty,
        maxStack: def.maxStack,
        acquisitionSourceId: normalizedSourceId,
      };
    },

    equipItem(itemId: string): EquipItemResult {
      const def = itemDefs.get(itemId);
      if (!def) {
        return {
          ok: false,
          itemId,
          reason: 'UNKNOWN_ITEM',
        };
      }
      if (def.slot === null) {
        return {
          ok: false,
          itemId,
          reason: 'NOT_EQUIPPABLE',
        };
      }
      const qty = owned.get(itemId) ?? 0;
      if (qty <= 0) {
        return {
          ok: false,
          itemId,
          reason: 'NOT_OWNED',
        };
      }

      const previousItemId = equipped.get(def.slot) ?? null;
      equipped.set(def.slot, itemId);

      return {
        ok: true,
        itemId,
        slot: def.slot,
        previousItemId,
        modifiers: computeEquipmentModifiers(),
      };
    },

    unequipSlot(slot: EquipmentSlot): UnequipSlotResult {
      if (!isValidSlot(slot)) {
        return {
          ok: false,
          slot,
          reason: 'INVALID_SLOT',
        };
      }

      if (slot !== 'relic') {
        return {
          ok: false,
          slot,
          reason: 'SLOT_LOCKED_STARTER',
        };
      }

      const currentItemId = equipped.get(slot) ?? null;
      if (!currentItemId) {
        return {
          ok: false,
          slot,
          reason: 'ALREADY_EMPTY',
        };
      }

      equipped.set(slot, null);
      return {
        ok: true,
        slot,
        removedItemId: currentItemId,
        modifiers: computeEquipmentModifiers(),
      };
    },

    consumeBalm(): ConsumeItemResult {
      const def = itemDefs.get(ASH_BALM_ITEM_ID);
      if (!def) {
        return {
          ok: false,
          itemId: ASH_BALM_ITEM_ID,
          reason: 'UNKNOWN_ITEM',
          remainingQuantity: 0,
        };
      }
      const currentQty = owned.get(ASH_BALM_ITEM_ID) ?? 0;
      if (currentQty <= 0) {
        return {
          ok: false,
          itemId: ASH_BALM_ITEM_ID,
          reason: 'OUT_OF_STOCK',
          remainingQuantity: 0,
        };
      }
      const remainingQuantity = currentQty - DEFAULT_SINGLE_QUANTITY;
      owned.set(ASH_BALM_ITEM_ID, remainingQuantity);
      return {
        ok: true,
        itemId: ASH_BALM_ITEM_ID,
        healAmount: def.modifiers.healAmount ?? 0,
        remainingQuantity,
      };
    },

    consumeFlaskCharge(): ConsumeItemResult {
      const def = itemDefs.get(EMBER_FLASK_ITEM_ID);
      if (!def) {
        return {
          ok: false,
          itemId: EMBER_FLASK_ITEM_ID,
          reason: 'UNKNOWN_ITEM',
          remainingQuantity: 0,
        };
      }
      const currentQty = owned.get(EMBER_FLASK_ITEM_ID) ?? 0;
      if (currentQty <= 0) {
        return {
          ok: false,
          itemId: EMBER_FLASK_ITEM_ID,
          reason: 'OUT_OF_STOCK',
          remainingQuantity: 0,
        };
      }
      const remainingQuantity = currentQty - DEFAULT_SINGLE_QUANTITY;
      owned.set(EMBER_FLASK_ITEM_ID, remainingQuantity);
      return {
        ok: true,
        itemId: EMBER_FLASK_ITEM_ID,
        healAmount: def.modifiers.healAmount ?? 0,
        remainingQuantity,
      };
    },

    refillFlask(): number {
      const def = itemDefs.get(EMBER_FLASK_ITEM_ID);
      if (!def) {
        return 0;
      }
      const fullCharges =
        def.modifiers.maxCharges !== undefined
          ? Math.min(def.maxStack, def.modifiers.maxCharges)
          : def.maxStack;
      owned.set(EMBER_FLASK_ITEM_ID, fullCharges);
      return fullCharges;
    },

    getEquipmentModifiers(): EquipmentModifiers {
      return computeEquipmentModifiers();
    },

    getOwnedQuantity(itemId: string): number {
      return owned.get(itemId) ?? 0;
    },

    isOwned(itemId: string): boolean {
      return (owned.get(itemId) ?? 0) > 0;
    },

    getEquippedItemId(slot: EquipmentSlot): string | null {
      return equipped.get(slot) ?? null;
    },

    getOwnedItems(): Readonly<Record<string, number>> {
      return snapshotOwnedItems();
    },

    getEquippedSlots(): Readonly<Record<EquipmentSlot, string | null>> {
      return snapshotEquippedSlots();
    },

    getAllItemDefinitions(): readonly ItemDefinition[] {
      return catalog.items;
    },

    getItemDefinition(itemId: string): ItemDefinition | null {
      return itemDefs.get(itemId) ?? null;
    },

    hasCollectedSource(acquisitionSourceId: string): boolean {
      return collectedSources.has(acquisitionSourceId);
    },

    exportState(): InventorySavedState {
      return {
        ownedItems: snapshotOwnedItems(),
        equipped: snapshotEquippedSlots(),
        collectedSourceIds: [...collectedSources].sort(),
      };
    },

    restoreState(
      ownedItems: Readonly<Record<string, number>>,
      savedEquipped: Readonly<Record<string, string | null>>,
      collectedSourceIds?: readonly string[],
    ): void {
      initStarterState();

      for (const item of catalog.items) {
        const rawQty = ownedItems[item.id];
        if (rawQty !== undefined && Number.isFinite(rawQty)) {
          const floored = Math.floor(rawQty);
          const minQty = item.starter && item.slot !== null ? DEFAULT_SINGLE_QUANTITY : 0;
          const clamped = Math.max(minQty, Math.min(item.maxStack, floored));
          owned.set(item.id, clamped);
        }
      }

      for (const slot of EQUIPMENT_SLOTS) {
        const candidateId = savedEquipped[slot];
        if (candidateId === null) {
          if (slot === 'relic') {
            equipped.set(slot, null);
          }
          continue;
        }
        if (typeof candidateId === 'string') {
          const def = itemDefs.get(candidateId);
          if (def && def.slot === slot && (owned.get(candidateId) ?? 0) > 0) {
            equipped.set(slot, candidateId);
          }
        }
      }

      if (collectedSourceIds) {
        collectedSources.clear();
        collectedSources.add(STARTER_ACQUISITION_SOURCE_ID);
        for (const src of collectedSourceIds) {
          if (typeof src === 'string' && src.trim().length > 0) {
            collectedSources.add(src.trim());
          }
        }
      }
    },

    resetToStarter(): void {
      initStarterState();
    },
  };
}
