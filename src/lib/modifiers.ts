import type {
  InventoryItem,
  MenuItem,
  ModifierGroup,
  ModifierGroupKind,
  RecipeLine,
  SelectedModifier,
} from "./types";

const KIND_PRIORITY: Record<ModifierGroupKind, number> = {
  PORTION: 0,
  PREP: 1,
  ADDON: 2,
};

/**
 * Sorts selected modifiers into strict rush-hour KOT priority:
 * 1. PORTION (Half/Full/Large)
 * 2. PREP (Spice level / Less oil / No sugar)
 * 3. ADDON (Paid extras like Extra Ghee, Extra Chicken)
 */
export function sortModifiersForDisplay(modifiers?: SelectedModifier[]): SelectedModifier[] {
  if (!modifiers || modifiers.length === 0) return [];
  return [...modifiers].sort((a, b) => {
    const pa = KIND_PRIORITY[a.kind ?? "ADDON"] ?? 2;
    const pb = KIND_PRIORITY[b.kind ?? "ADDON"] ?? 2;
    if (pa !== pb) return pa - pb;
    return a.groupName.localeCompare(b.groupName) || a.optionName.localeCompare(b.optionName);
  });
}

/**
 * Deterministic key so two orders of the exact same dish + modifiers merge into 1 cart line,
 * while different customizations stay separate lines for KOT, Cancel KOT, and Split Bill.
 */
export function buildModifierKey(modifiers?: SelectedModifier[]): string {
  if (!modifiers || modifiers.length === 0) return "";
  return modifiers
    .map((m) => `${m.groupId}:${m.optionId}`)
    .sort()
    .join("|");
}

/**
 * Pure, exact money math for unit price with modifiers.
 * Clamps at 0 so misconfigured negative deltas never produce a negative price.
 */
export function calcUnitPriceWithModifiers(basePrice: number, modifiers?: SelectedModifier[]): number {
  const deltaSum = (modifiers ?? []).reduce((sum, m) => sum + (Number(m.priceDelta) || 0), 0);
  return Math.max(0, Math.round(basePrice + deltaSum));
}

/**
 * Formats a compact, readable modifier summary for Cart, Receipts, WhatsApp, and KOT slips.
 * Example: "[Half] · Extra Spicy · +Extra Pure Ghee (20ml)"
 */
export function formatModifierSummary(modifiers?: SelectedModifier[]): string {
  const sorted = sortModifiersForDisplay(modifiers);
  if (sorted.length === 0) return "";
  return sorted
    .map((m) => {
      if (m.kind === "PORTION") return `[${m.optionName}]`;
      if (m.kind === "ADDON" || m.priceDelta > 0) return `+${m.optionName}`;
      return m.optionName;
    })
    .join(" · ");
}

/**
 * Computes the combined base recipe portion multiplier from selected modifiers (default 1).
 * Example: Half Biryani (0.6x) -> 0.6; Large Filter Coffee (1.5x) -> 1.5.
 */
export function getRecipeMultiplier(modifiers?: SelectedModifier[]): number {
  if (!modifiers || modifiers.length === 0) return 1;
  const mult = modifiers.reduce((acc, m) => {
    const factor = typeof m.recipeMultiplier === "number" && m.recipeMultiplier > 0 ? m.recipeMultiplier : 1;
    return acc * factor;
  }, 1);
  return Number(mult.toFixed(4));
}

/**
 * Computes exact per-dish ingredient requirements combining:
 *   baseRecipe * portionMultiplier + sum(extraRecipe from selected add-ons)
 * Returns merged map of inventoryItemId -> qtyPerDish (rounded to 4 decimals).
 */
export function calcEffectiveRecipeLines(
  baseRecipe: RecipeLine[],
  modifiers?: SelectedModifier[]
): RecipeLine[] {
  const totals = new Map<string, number>();
  const mult = getRecipeMultiplier(modifiers);

  for (const line of baseRecipe) {
    if (line.qtyPerDish <= 0) continue;
    const scaled = line.qtyPerDish * mult;
    totals.set(line.inventoryItemId, (totals.get(line.inventoryItemId) ?? 0) + scaled);
  }

  for (const mod of modifiers ?? []) {
    if (mod.extraRecipe && mod.extraRecipe.qtyPerDish > 0) {
      const id = mod.extraRecipe.inventoryItemId;
      totals.set(id, (totals.get(id) ?? 0) + mod.extraRecipe.qtyPerDish);
    }
  }

  return Array.from(totals.entries()).map(([inventoryItemId, qty]) => ({
    inventoryItemId,
    qtyPerDish: Number(qty.toFixed(4)),
  }));
}

/**
 * Computes estimated direct ingredient cost (INR) for a dish + selected modifiers.
 * Useful in Menu Manager for Head Chef food-cost % visibility.
 */
export function calcDishFoodCost(
  baseRecipe: RecipeLine[],
  inventory: InventoryItem[],
  modifiers?: SelectedModifier[]
): number {
  const invMap = new Map(inventory.map((i) => [i.id, i]));
  const effective = calcEffectiveRecipeLines(baseRecipe, modifiers);
  const total = effective.reduce((sum, line) => {
    const inv = invMap.get(line.inventoryItemId);
    return sum + (inv ? inv.costPerUnit * line.qtyPerDish : 0);
  }, 0);
  return Number(total.toFixed(2));
}

/**
 * Formats an inventory quantity in chef-friendly kitchen units (g, ml, pcs).
 */
export function formatChefQty(qty: number, unit: InventoryItem["unit"]): string {
  if (unit === "kg" && qty < 1) return `${Math.round(qty * 1000)}g`;
  if (unit === "L" && qty < 1) return `${Math.round(qty * 1000)}ml`;
  return `${Number(qty.toFixed(3))} ${unit}`;
}

/**
 * Returns true if the menu item has at least one configured modifier group with options.
 */
export function hasModifiers(item: MenuItem): boolean {
  return Boolean(item.modifierGroups && item.modifierGroups.some((g) => g.options.length > 0));
}

/**
 * Computes default selections for a dish's modifier groups (used to pre-select in ModifierModal).
 */
export function getDefaultModifiers(groups: ModifierGroup[]): SelectedModifier[] {
  const selected: SelectedModifier[] = [];
  for (const g of groups) {
    if (g.options.length === 0) continue;
    const defaults = g.options.filter((o) => o.isDefault);
    const chosen = defaults.length > 0 ? (g.multiSelect ? defaults : [defaults[0]]) : g.required ? [g.options[0]] : [];
    for (const opt of chosen) {
      selected.push({
        groupId: g.id,
        groupName: g.name,
        kind: g.kind,
        optionId: opt.id,
        optionName: opt.name,
        priceDelta: opt.priceDelta,
        recipeMultiplier: opt.recipeMultiplier,
        extraRecipe: opt.extraRecipe,
      });
    }
  }
  return selected;
}

/**
 * Chef-crafted reusable preset modifier groups for the Admin Menu editor.
 */
export function makeHalfFullPreset(halfDelta: number): ModifierGroup {
  const ts = Date.now().toString(36);
  return {
    id: `mg-portion-${ts}`,
    name: "Portion Size",
    kind: "PORTION",
    required: true,
    multiSelect: false,
    options: [
      { id: `opt-full-${ts}`, name: "Full", priceDelta: 0, isDefault: true, recipeMultiplier: 1 },
      { id: `opt-half-${ts}`, name: "Half", priceDelta: -Math.abs(halfDelta), recipeMultiplier: 0.6 },
    ],
  };
}

export function makeSpiceLevelPreset(): ModifierGroup {
  const ts = Date.now().toString(36);
  return {
    id: `mg-spice-${ts}`,
    name: "Spice Level",
    kind: "PREP",
    required: true,
    multiSelect: false,
    options: [
      { id: `opt-mild-${ts}`, name: "Mild", priceDelta: 0 },
      { id: `opt-med-${ts}`, name: "Medium", priceDelta: 0, isDefault: true },
      { id: `opt-hot-${ts}`, name: "Extra Spicy", priceDelta: 0 },
    ],
  };
}

export function makePaidAddonsPreset(): ModifierGroup {
  const ts = Date.now().toString(36);
  return {
    id: `mg-addon-${ts}`,
    name: "Paid Add-Ons",
    kind: "ADDON",
    required: false,
    multiSelect: true,
    options: [
      {
        id: `opt-ghee-${ts}`,
        name: "Extra Pure Ghee (20ml)",
        priceDelta: 25,
        extraRecipe: { inventoryItemId: "inv-ghee", qtyPerDish: 0.02 },
      },
      { id: `opt-parcel-${ts}`, name: "Parcel Packing", priceDelta: 15 },
    ],
  };
}
