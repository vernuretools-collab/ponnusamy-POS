"use client";

import { useMemo, useState } from "react";
import { useEscapeKey } from "@/lib/useEscapeKey";
import { DishImage } from "./DishImage";
import { CloseIcon, MinusIcon, PlusIcon, VegBadge } from "./Icons";
import {
  calcUnitPriceWithModifiers,
  formatChefQty,
  getDefaultModifiers,
  sortModifiersForDisplay,
} from "@/lib/modifiers";
import type { InventoryItem, MenuItem, ModifierGroup, ModifierOption, SelectedModifier } from "@/lib/types";

interface ModifierModalProps {
  item: MenuItem;
  inventory: InventoryItem[];
  onClose: () => void;
  onConfirm: (modifiers: SelectedModifier[], qty: number, note: string) => void;
}

export function ModifierModal({ item, inventory, onClose, onConfirm }: ModifierModalProps) {
  const groups = useMemo(
    () => (item.modifierGroups ?? []).filter((g) => g.options.length > 0),
    [item.modifierGroups]
  );

  const [selected, setSelected] = useState<SelectedModifier[]>(() => getDefaultModifiers(groups));
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const invById = useMemo(() => new Map(inventory.map((i) => [i.id, i])), [inventory]);

  const isSelected = (groupId: string, optionId: string) =>
    selected.some((s) => s.groupId === groupId && s.optionId === optionId);

  const toggleOption = (group: ModifierGroup, opt: ModifierOption) => {
    setError("");
    const entry: SelectedModifier = {
      groupId: group.id,
      groupName: group.name,
      kind: group.kind,
      optionId: opt.id,
      optionName: opt.name,
      priceDelta: opt.priceDelta,
      recipeMultiplier: opt.recipeMultiplier,
      extraRecipe: opt.extraRecipe,
    };

    setSelected((prev) => {
      const exists = prev.some((s) => s.groupId === group.id && s.optionId === opt.id);
      if (group.multiSelect) {
        return exists
          ? prev.filter((s) => !(s.groupId === group.id && s.optionId === opt.id))
          : [...prev, entry];
      }
      // Single-select group
      if (exists && !group.required) {
        return prev.filter((s) => s.groupId !== group.id);
      }
      return [...prev.filter((s) => s.groupId !== group.id), entry];
    });
  };

  const unitPrice = useMemo(
    () => calcUnitPriceWithModifiers(item.price, selected),
    [item.price, selected]
  );
  const lineTotal = unitPrice * qty;
  useEscapeKey(true, onClose);

  const handleConfirm = () => {
    for (const g of groups) {
      if (g.required && !selected.some((s) => s.groupId === g.id)) {
        setError(`Please select an option for ${g.name}.`);
        return;
      }
    }
    onConfirm(sortModifiersForDisplay(selected), qty, note.trim());
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-zinc-950/60 backdrop-blur-sm p-0 sm:p-4 pos-backdrop-in"
      role="dialog"
      aria-modal="true"
      aria-label={`Customize ${item.name}`}
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-2xl overflow-hidden pos-modal-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center gap-3 p-4 border-b border-zinc-200 dark:border-zinc-800">
          <div className="w-14 h-14 rounded-2xl overflow-hidden shrink-0 bg-zinc-100 dark:bg-zinc-800">
            <DishImage src={item.imageUrl} alt={item.name} className="w-full h-full object-cover" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <VegBadge isVeg={item.isVeg} />
              <h3 className="font-bold text-base text-zinc-900 dark:text-zinc-100 truncate">{item.name}</h3>
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums">
              Base ₹{item.price} · Unit ₹{unitPrice}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-w-11 min-h-11 rounded-xl flex items-center justify-center text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <CloseIcon className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable modifier groups */}
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {groups.map((group) => (
            <div key={group.id} className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-zinc-900 dark:text-zinc-100">{group.name}</span>
                <span
                  className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                    group.required
                      ? "bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300"
                      : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400"
                  }`}
                >
                  {group.required ? "Required" : "Optional"} · {group.multiSelect ? "Multi" : "Pick 1"}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {group.options.map((opt) => {
                  const active = isSelected(group.id, opt.id);
                  const extraInv = opt.extraRecipe ? invById.get(opt.extraRecipe.inventoryItemId) : undefined;
                  const deltaLabel =
                    opt.priceDelta === 0
                      ? group.kind === "PORTION"
                        ? `₹${Math.max(0, Math.round(item.price + opt.priceDelta))}`
                        : "Free"
                      : opt.priceDelta > 0
                        ? `+₹${opt.priceDelta}`
                        : `₹${Math.max(0, Math.round(item.price + opt.priceDelta))}`;

                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => toggleOption(group, opt)}
                      className={`min-h-12 px-3.5 py-2.5 rounded-2xl border text-left transition-all flex items-center justify-between gap-2 ${
                        active
                          ? "border-red-600 bg-red-50/90 dark:bg-red-950/40 dark:border-red-500 ring-1 ring-red-600/30"
                          : "border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-800/40 hover:border-zinc-300 dark:hover:border-zinc-700"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 leading-tight">
                          {opt.name}
                        </div>
                        {opt.recipeMultiplier && opt.recipeMultiplier !== 1 ? (
                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                            {Math.round(opt.recipeMultiplier * 100)}% kitchen portion
                          </div>
                        ) : extraInv && opt.extraRecipe ? (
                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                            +{formatChefQty(opt.extraRecipe.qtyPerDish, extraInv.unit)} {extraInv.name}
                          </div>
                        ) : null}
                      </div>
                      <span
                        className={`text-xs font-bold shrink-0 tabular-nums px-2 py-0.5 rounded-lg ${
                          active
                            ? "bg-red-600 text-white"
                            : "bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700"
                        }`}
                      >
                        {deltaLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {/* Optional Kitchen Note */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
              Kitchen Note (Optional)
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g., No onion, serve hot, separate gravy..."
              className="w-full min-h-11 px-3.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/70 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-red-600/30"
            />
          </div>

          {error && (
            <div className="rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-300">
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/90 flex items-center gap-3">
          <div className="flex items-center rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 overflow-hidden">
            <button
              type="button"
              onClick={() => setQty((q) => Math.max(1, q - 1))}
              aria-label="Decrease quantity"
              className="min-w-11 min-h-11 flex items-center justify-center text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-700"
            >
              <MinusIcon className="w-4 h-4" />
            </button>
            <span className="w-8 text-center text-sm font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
              {qty}
            </span>
            <button
              type="button"
              onClick={() => setQty((q) => q + 1)}
              aria-label="Increase quantity"
              className="min-w-11 min-h-11 flex items-center justify-center text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-700"
            >
              <PlusIcon className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleConfirm}
            className="flex-1 min-h-12 px-4 rounded-xl bg-red-700 hover:bg-red-800 active:scale-[0.99] text-white font-bold text-sm flex items-center justify-between shadow-sm transition-all"
          >
            <span>Add to Order</span>
            <span className="tabular-nums">₹{lineTotal}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
