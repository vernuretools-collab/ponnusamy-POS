"use client";

import { useState } from "react";
import { AppShell } from "@/components/AppShell";
import { AlertTriangleIcon, BoxesIcon, CloseIcon, MinusIcon, PlusIcon, SearchIcon, VegBadge } from "@/components/Icons";
import { LowStockModal } from "@/components/LowStockModal";
import { Modal, modalBtnPrimary, modalBtnSecondary, modalInput } from "@/components/Modal";
import { useStore } from "@/lib/store";
import type { InventoryItem, InventoryUnit, RecipeLine } from "@/lib/types";
import { OVERLAY_CLASS, useEscapeKey } from "@/lib/useEscapeKey";

const UNITS: InventoryUnit[] = ["kg", "g", "L", "ml", "pcs"];

export default function InventoryPage() {
  const {
    inventory,
    menu,
    recipes,
    stockLogs,
    addInventoryItem,
    updateInventoryItem,
    deleteInventoryItem,
    adjustStock,
    setDishRecipe,
  } = useStore();

  const [tab, setTab] = useState<"STOCK" | "RECIPES" | "LOGS">("STOCK");
  const [search, setSearch] = useState("");
  const [lowOnly, setLowOnly] = useState(false);
  const [showAlertModal, setShowAlertModal] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);

  // Add ingredient form
  const [name, setName] = useState("");
  const [unit, setUnit] = useState<InventoryUnit>("kg");
  const [currentStock, setCurrentStock] = useState("");
  const [minStock, setMinStock] = useState("");
  const [costPerUnit, setCostPerUnit] = useState("");
  const [supplier, setSupplier] = useState("");
  const [formError, setFormError] = useState("");

  // Restock / Adjust modal
  const [adjusting, setAdjusting] = useState<{ item: InventoryItem; mode: "IN" | "OUT" } | null>(null);
  const [adjustQty, setAdjustQty] = useState("");
  const [adjustReason, setAdjustReason] = useState("");

  // Recipe editor modal
  const [editingDishId, setEditingDishId] = useState<string | null>(null);
  const [draftLines, setDraftLines] = useState<RecipeLine[]>([]);
  const [deletingInv, setDeletingInv] = useState<InventoryItem | null>(null);
  const [editingMin, setEditingMin] = useState<InventoryItem | null>(null);
  const [minDraft, setMinDraft] = useState("");
  const [minError, setMinError] = useState("");

  useEscapeKey(showAddModal, () => setShowAddModal(false));
  useEscapeKey(adjusting !== null, () => setAdjusting(null));
  useEscapeKey(editingDishId !== null, () => setEditingDishId(null));
  useEscapeKey(deletingInv !== null, () => setDeletingInv(null));

  function saveMinStock(e?: React.FormEvent) {
    e?.preventDefault();
    if (!editingMin) return;
    const value = Number(minDraft);
    if (minDraft.trim() === "" || Number.isNaN(value) || value < 0) {
      setMinError("Enter a number of 0 or more.");
      return;
    }
    updateInventoryItem(editingMin.id, { minStock: value });
    setEditingMin(null);
  }

  const lowStockItems = inventory.filter((i) => i.currentStock <= i.minStock);
  const totalStockValue = Math.round(inventory.reduce((s, i) => s + i.currentStock * i.costPerUnit, 0));

  const filteredStock = inventory.filter((i) => {
    const matchSearch = !search.trim() || i.name.toLowerCase().includes(search.trim().toLowerCase());
    const matchLow = !lowOnly || i.currentStock <= i.minStock;
    return matchSearch && matchLow;
  });

  const invById = Object.fromEntries(inventory.map((i) => [i.id, i]));

  function handleAddIngredient(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setFormError("Enter an ingredient name.");
      return;
    }
    addInventoryItem({
      name: name.trim(),
      unit,
      currentStock: Math.max(0, Number(currentStock) || 0),
      minStock: minStock.trim() === "" ? 1 : Math.max(0, Number(minStock) || 0),
      costPerUnit: Math.max(0, Number(costPerUnit) || 0),
      supplier: supplier.trim() || undefined,
    });
    setName("");
    setCurrentStock("");
    setMinStock("");
    setCostPerUnit("");
    setSupplier("");
    setFormError("");
    setShowAddModal(false);
  }

  function submitAdjustment(e: React.FormEvent) {
    e.preventDefault();
    if (!adjusting) return;
    const target = adjusting;
    const qty = Number(adjustQty);
    if (!qty || qty <= 0) return;
    // Clear modal immediately so rapid double-taps cannot double-adjust live stock
    setAdjusting(null);
    setAdjustQty("");
    setAdjustReason("");
    const delta = target.mode === "IN" ? qty : -qty;
    adjustStock(
      target.item.id,
      delta,
      adjustReason.trim() || (target.mode === "IN" ? "Restock purchase" : "Kitchen wastage")
    );
  }

  function openRecipeEditor(menuItemId: string) {
    setEditingDishId(menuItemId);
    const existing = recipes[menuItemId] ?? [];
    setDraftLines(existing.length > 0 ? existing.map((l) => ({ ...l })) : [{ inventoryItemId: inventory[0]?.id ?? "", qtyPerDish: 0.1 }]);
  }

  const editingDish = menu.find((m) => m.id === editingDishId);

  return (
    <AppShell requiredPerm="INVENTORY">
      {/* Header + Stats */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="text-2xl font-extrabold text-zinc-900 dark:text-zinc-50">Inventory &amp; Recipes</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Track kitchen stock, get low-stock alerts, and auto-deduct ingredients when KOTs are sent.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <div className="bg-white dark:bg-[#181a20] border border-zinc-200/80 dark:border-white/10 rounded-xl px-3.5 py-2 text-xs">
            <span className="text-zinc-500 dark:text-zinc-400">Items: </span>
            <span className="font-extrabold text-zinc-900 dark:text-zinc-50">{inventory.length}</span>
          </div>
          <div className="bg-white dark:bg-[#181a20] border border-zinc-200/80 dark:border-white/10 rounded-xl px-3.5 py-2 text-xs">
            <span className="text-zinc-500 dark:text-zinc-400">Est. Value: </span>
            <span className="font-extrabold text-zinc-900 dark:text-zinc-50">₹{totalStockValue.toLocaleString("en-IN")}</span>
          </div>
          <button
            type="button"
            disabled={lowStockItems.length === 0}
            onClick={() => setShowAlertModal(true)}
            className={`border rounded-xl px-3.5 py-2 text-xs font-bold flex items-center gap-1.5 transition-all ${
              lowStockItems.length > 0
                ? "bg-red-50 dark:bg-red-500/15 border-red-300 dark:border-red-500/30 text-red-800 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-500/25 cursor-pointer"
                : "bg-emerald-50 dark:bg-emerald-500/15 border-emerald-300 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300 cursor-default"
            }`}
          >
            <AlertTriangleIcon size={14} className={lowStockItems.length > 0 ? "animate-pulse" : ""} />
            <span>Low Stock: {lowStockItems.length}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setFormError("");
              setShowAddModal(true);
            }}
            className="min-h-10 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 active:scale-[0.98] text-white text-xs sm:text-sm font-bold flex items-center gap-1.5 shadow-xs transition-all"
          >
            <PlusIcon size={15} />
            <span>Add Ingredient</span>
          </button>
        </div>
      </div>

      {/* Add Ingredient Modal */}
      <Modal
        open={showAddModal}
        onClose={() => setShowAddModal(false)}
        title="Add Ingredient"
        description="Track opening stock, low-stock threshold, and unit cost."
        size="md"
      >
        <form onSubmit={handleAddIngredient} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Ingredient Name</label>
              <input
                type="text"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Basmati Rice, Pure Ghee"
                className={modalInput}
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Unit</label>
              <select
                value={unit}
                onChange={(e) => setUnit(e.target.value as InventoryUnit)}
                className={modalInput}
              >
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Opening Stock</label>
              <input
                type="number"
                step="0.01"
                min={0}
                value={currentStock}
                onChange={(e) => setCurrentStock(e.target.value)}
                placeholder="e.g., 25"
                className={modalInput}
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Min Alert Level</label>
              <input
                type="number"
                step="0.01"
                min={0}
                value={minStock}
                onChange={(e) => setMinStock(e.target.value)}
                placeholder="e.g., 5"
                className={modalInput}
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Cost (₹ / unit)</label>
              <input
                type="number"
                min={0}
                value={costPerUnit}
                onChange={(e) => setCostPerUnit(e.target.value)}
                placeholder="e.g., 95"
                className={modalInput}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Supplier Name (Optional)</label>
            <input
              type="text"
              value={supplier}
              onChange={(e) => setSupplier(e.target.value)}
              placeholder="e.g., Kaveri Agro Traders"
              className={modalInput}
            />
          </div>

          {formError && <p className="text-xs font-semibold text-red-600 dark:text-red-400">{formError}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowAddModal(false)} className={modalBtnSecondary}>
              Cancel
            </button>
            <button type="submit" className={modalBtnPrimary}>
              + Add Ingredient
            </button>
          </div>
        </form>
      </Modal>

      {/* Stylish Low-Stock Pop-up Modal (replaces plain top banner) */}
      <LowStockModal
        open={showAlertModal}
        items={lowStockItems}
        onClose={() => setShowAlertModal(false)}
        onQuickRestock={(item, addQty) => adjustStock(item.id, addQty, "Quick restock from alert")}
        showInventoryLink={false}
      />

      {/* Tabs */}
      <div className="flex gap-2 mb-5 overflow-x-auto no-scrollbar pb-1">
        {(
          [
            { id: "STOCK", label: `Stock Levels (${inventory.length})` },
            { id: "RECIPES", label: "Dish Recipes (Auto-Deduct)" },
            { id: "LOGS", label: `Stock History (${stockLogs.length})` },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-4 py-2 rounded-xl text-sm font-bold whitespace-nowrap transition-colors ${
              tab === t.id
                ? "bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 shadow-sm"
                : "bg-white dark:bg-[#181a20] border border-zinc-200/80 dark:border-white/10 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-white/10"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: STOCK LEVELS */}
      {tab === "STOCK" && (
        <div className="space-y-4">
          {/* Search & Low Filter */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative w-full sm:w-72">
              <SearchIcon size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search ingredients..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-[#181a20] border border-zinc-200/80 dark:border-white/10 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={() => setLowOnly((v) => !v)}
              className={`px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 ${
                lowOnly ? "bg-red-700 border-red-700 text-white" : "bg-white dark:bg-[#181a20] border-zinc-200/80 dark:border-white/10 text-zinc-700 dark:text-zinc-200"
              }`}
            >
              <AlertTriangleIcon size={14} />
              <span>Low Stock Only ({lowStockItems.length})</span>
            </button>
          </div>

          {/* Stock Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredStock.map((item) => {
              const isLow = item.currentStock <= item.minStock;
              return (
                <div
                  key={item.id}
                  className={`bg-white dark:bg-[#181a20] rounded-2xl border p-4 shadow-xs flex flex-col justify-between gap-3 ${
                    isLow
                      ? "border-red-300 dark:border-red-500/40 bg-red-50/30 dark:bg-red-500/10"
                      : "border-zinc-200/80 dark:border-white/10"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-extrabold text-zinc-900 dark:text-zinc-50">{item.name}</div>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                        Min alert: {item.minStock} {item.unit} · ₹{item.costPerUnit}/{item.unit}
                      </div>
                      {item.supplier && <div className="text-xs text-zinc-500 dark:text-zinc-400">Supplier: {item.supplier}</div>}
                    </div>
                    <div className="text-right tabular-nums">
                      <div className={`text-xl font-black ${isLow ? "text-red-700 dark:text-red-300" : "text-zinc-900 dark:text-zinc-50"}`}>
                        {item.currentStock} <span className="text-xs font-bold">{item.unit}</span>
                      </div>
                      <span
                        className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          isLow ? "bg-red-100 dark:bg-red-500/20 text-red-800 dark:text-red-300" : "bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300"
                        }`}
                      >
                        {isLow ? "Low Stock" : "Healthy"}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-zinc-100 dark:border-white/10">
                    <button
                      type="button"
                      onClick={() => {
                        setAdjusting({ item, mode: "IN" });
                        setAdjustQty("");
                        setAdjustReason("Restock purchase");
                      }}
                      className="px-3 py-1.5 min-h-9 rounded-lg bg-emerald-100 dark:bg-emerald-500/20 hover:bg-emerald-200 dark:hover:bg-emerald-500/30 text-emerald-800 dark:text-emerald-300 text-xs font-bold flex items-center gap-1"
                    >
                      <PlusIcon size={13} />
                      <span>Restock</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAdjusting({ item, mode: "OUT" });
                        setAdjustQty("");
                        setAdjustReason("Kitchen wastage");
                      }}
                      className="px-3 py-1.5 rounded-lg bg-amber-100 dark:bg-amber-500/20 hover:bg-amber-200 dark:hover:bg-amber-500/30 text-amber-900 dark:text-amber-300 text-xs font-bold flex items-center gap-1 transition-colors"
                    >
                      <MinusIcon size={13} />
                      <span>Deduct</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingMin(item);
                        setMinDraft(String(item.minStock));
                        setMinError("");
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-zinc-100 dark:bg-white/10 hover:bg-zinc-200 dark:hover:bg-white/15 text-zinc-700 dark:text-zinc-200 text-xs font-bold"
                    >
                      Min
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingInv(item)}
                      className="px-2.5 py-1.5 min-h-9 rounded-lg bg-red-50 dark:bg-red-500/15 hover:bg-red-100 dark:hover:bg-red-500/25 text-red-700 dark:text-red-300 text-xs font-bold ml-auto"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: DISH RECIPES */}
      {tab === "RECIPES" && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {menu.map((dish) => {
            const lines = recipes[dish.id] ?? [];
            return (
              <div
                key={dish.id}
                className="bg-white dark:bg-[#181a20] rounded-2xl border border-zinc-200/80 dark:border-white/10 p-4 shadow-xs flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2">
                      <VegBadge isVeg={dish.isVeg} />
                      <span className="font-bold text-sm text-zinc-900 dark:text-zinc-50">{dish.name}</span>
                    </div>
                    <span className="text-xs font-bold text-zinc-500 dark:text-zinc-400">₹{dish.price}</span>
                  </div>
                  {lines.length === 0 ? (
                    <p className="text-xs text-zinc-400">No ingredients mapped yet.</p>
                  ) : (
                    <ul className="space-y-1 text-xs text-zinc-700 dark:text-zinc-200">
                      {lines.map((l, idx) => {
                        const inv = invById[l.inventoryItemId];
                        if (!inv) return null;
                        return (
                          <li key={idx} className="flex justify-between">
                            <span>{inv.name}</span>
                            <span className="font-bold text-zinc-900 dark:text-zinc-50">
                              {l.qtyPerDish} {inv.unit}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => openRecipeEditor(dish.id)}
                  className="w-full py-2 rounded-xl bg-zinc-100 dark:bg-white/10 hover:bg-zinc-200 dark:hover:bg-white/15 text-zinc-800 dark:text-zinc-100 text-xs font-bold"
                >
                  {lines.length > 0 ? "Edit Recipe" : "Map Ingredients"}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 3: STOCK HISTORY LOG */}
      {tab === "LOGS" && (
        <div className="pos-card rounded-2xl overflow-hidden">
          {stockLogs.length === 0 ? (
            <div className="p-10 text-center text-zinc-500 dark:text-zinc-400 text-sm">
              <div className="w-12 h-12 mx-auto mb-2 rounded-2xl bg-zinc-100 dark:bg-white/10 flex items-center justify-center text-zinc-600 dark:text-zinc-400">
                <BoxesIcon size={22} />
              </div>
              No stock movements yet. Restock an item or send a KOT to see automatic deductions logged here.
            </div>
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-white/10">
              {stockLogs.map((log) => (
                <div key={log.id} className="px-4 py-3 flex items-center justify-between gap-3 text-sm">
                  <div>
                    <div className="font-bold text-zinc-900 dark:text-zinc-50">{log.itemName}</div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">
                      {log.reason} · {log.staffName} · {new Date(log.createdAt).toLocaleString("en-IN")}
                    </div>
                  </div>
                  <div
                    className={`font-extrabold text-sm shrink-0 ${
                      log.delta > 0 ? "text-emerald-700 dark:text-emerald-300" : "text-red-700 dark:text-red-300"
                    }`}
                  >
                    {log.delta > 0 ? `+${log.delta}` : log.delta} {log.unit}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Restock / Deduct Modal */}
      {adjusting && (
        <div
          className={OVERLAY_CLASS}
          role="dialog"
          aria-modal="true"
          aria-label={`${adjusting.mode === "IN" ? "Restock" : "Deduct"} ${adjusting.item.name}`}
          onClick={() => setAdjusting(null)}
        >
          <form
            onSubmit={submitAdjustment}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-[#181a20] border border-zinc-200/80 dark:border-white/10 rounded-3xl p-6 shadow-2xl space-y-3 pos-modal-in"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-zinc-900 dark:text-zinc-50">
                {adjusting.mode === "IN" ? "Restock" : "Deduct"} {adjusting.item.name}
              </h3>
              <button
                type="button"
                onClick={() => setAdjusting(null)}
                className="w-8 h-8 rounded-full bg-zinc-100 dark:bg-white/10 flex items-center justify-center text-zinc-600 dark:text-zinc-400"
                aria-label="Close"
              >
                <CloseIcon size={16} />
              </button>
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400">
              Current stock: <strong>{adjusting.item.currentStock} {adjusting.item.unit}</strong>
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">
                Quantity ({adjusting.item.unit})
              </label>
              <input
                type="number"
                step="0.01"
                min={0.01}
                autoFocus
                required
                value={adjustQty}
                onChange={(e) => setAdjustQty(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-white/15 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Reason</label>
              <input
                type="text"
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-white/15 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAdjusting(null)}
                className="px-4 py-2 rounded-xl bg-zinc-100 dark:bg-white/10 text-sm font-bold text-zinc-700 dark:text-zinc-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                className={`px-4 py-2 rounded-xl text-white text-sm font-bold ${
                  adjusting.mode === "IN" ? "bg-emerald-600 hover:bg-emerald-700" : "bg-amber-600 hover:bg-amber-700"
                }`}
              >
                Confirm
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Recipe Editor Modal */}
      {editingDish && (
        <div
          className={OVERLAY_CLASS}
          role="dialog"
          aria-modal="true"
          aria-label={`Recipe for ${editingDish.name}`}
          onClick={() => setEditingDishId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#181a20] border border-zinc-200/80 dark:border-white/10 rounded-3xl p-6 shadow-2xl space-y-4 pos-modal-in"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-extrabold text-zinc-900 dark:text-zinc-50">Recipe: {editingDish.name}</h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">Auto-deducted per 1 plate when KOT is sent</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingDishId(null)}
                className="w-8 h-8 rounded-full bg-zinc-100 dark:bg-white/10 flex items-center justify-center text-zinc-600 dark:text-zinc-400"
                aria-label="Close"
              >
                <CloseIcon size={16} />
              </button>
            </div>

            <div className="space-y-2 max-h-64 overflow-y-auto">
              {draftLines.map((line, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <select
                    value={line.inventoryItemId}
                    onChange={(e) =>
                      setDraftLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, inventoryItemId: e.target.value } : l))
                      )
                    }
                    className="flex-1 px-2.5 py-2 rounded-xl border border-zinc-300 dark:border-white/15 text-xs bg-white dark:bg-[#181a20]"
                  >
                    {inventory.map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.name} ({inv.unit})
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step="0.005"
                    min={0}
                    value={line.qtyPerDish}
                    onChange={(e) =>
                      setDraftLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, qtyPerDish: Number(e.target.value) || 0 } : l))
                      )
                    }
                    className="w-24 px-2.5 py-2 rounded-xl border border-zinc-300 dark:border-white/15 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setDraftLines((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-2 rounded-lg bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300"
                    aria-label="Remove ingredient"
                  >
                    <CloseIcon size={14} />
                  </button>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() =>
                setDraftLines((prev) => [...prev, { inventoryItemId: inventory[0]?.id ?? "", qtyPerDish: 0.1 }])
              }
              className="text-xs font-bold text-red-700 dark:text-red-300 hover:underline flex items-center gap-1"
            >
              <PlusIcon size={14} />
              <span>Add Ingredient</span>
            </button>

            <div className="flex justify-end gap-2 pt-2 border-t border-zinc-100 dark:border-white/10">
              <button
                type="button"
                onClick={() => setEditingDishId(null)}
                className="px-4 py-2 rounded-xl bg-zinc-100 dark:bg-white/10 text-sm font-bold text-zinc-700 dark:text-zinc-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setDishRecipe(editingDish.id, draftLines);
                  setEditingDishId(null);
                }}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 shadow-xs transition-all active:scale-[0.98] text-white text-sm font-bold"
              >
                Save Recipe
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Delete Ingredient Confirmation Modal */}
      {deletingInv && (() => {
        const linkedDishesCount = Object.values(recipes).filter((lines) =>
          lines.some((l) => l.inventoryItemId === deletingInv.id)
        ).length;
        return (
          <div
            className={OVERLAY_CLASS}
            role="dialog"
            aria-modal="true"
            aria-label={`Delete ${deletingInv.name}`}
            onClick={() => setDeletingInv(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm bg-white dark:bg-[#181a20] rounded-3xl shadow-2xl border border-zinc-200/80 dark:border-white/10 p-6 space-y-4 pos-modal-in"
            >
              <div>
                <h3 className="text-lg font-extrabold text-zinc-900 dark:text-zinc-50">Delete Ingredient?</h3>
                <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
                  Remove <span className="font-bold text-zinc-900 dark:text-zinc-100">{deletingInv.name}</span> from inventory?
                  {linkedDishesCount > 0 && (
                    <>
                      {" "}It is currently mapped in{" "}
                      <span className="font-bold text-red-700 dark:text-red-400">
                        {linkedDishesCount} dish recipe{linkedDishesCount === 1 ? "" : "s"}
                      </span>{" "}
                      and will be removed from those recipes too.
                    </>
                  )}
                </p>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDeletingInv(null)}
                  className="px-4 min-h-11 py-2 rounded-xl bg-zinc-100 dark:bg-white/10 hover:bg-zinc-200 dark:hover:bg-white/15 text-sm font-bold text-zinc-700 dark:text-zinc-200"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    deleteInventoryItem(deletingInv.id);
                    setDeletingInv(null);
                  }}
                  className="px-4 min-h-11 py-2 rounded-xl bg-red-600 hover:bg-red-700 active:scale-[0.98] text-white text-sm font-extrabold shadow-xs transition-all"
                >
                  Delete Ingredient
                </button>
              </div>
            </div>
          </div>
        );
      })()}
      <Modal
        open={editingMin !== null}
        title="Edit Min Stock Alert"
        description={editingMin ? `${editingMin.name} · current ${editingMin.currentStock} ${editingMin.unit}` : undefined}
        onClose={() => setEditingMin(null)}
        size="sm"
        footer={
          <>
            <button type="button" onClick={() => setEditingMin(null)} className={modalBtnSecondary}>
              Cancel
            </button>
            <button type="button" onClick={() => saveMinStock()} className={modalBtnPrimary}>
              Save
            </button>
          </>
        }
      >
        <form onSubmit={saveMinStock}>
          <label htmlFor="min-stock-input" className="block text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-2">
            Alert when stock falls to
          </label>
          <div className="relative">
            <input
              id="min-stock-input"
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              autoFocus
              value={minDraft}
              onChange={(e) => {
                setMinDraft(e.target.value);
                setMinError("");
              }}
              className={`${modalInput} pr-14 tabular-nums`}
            />
            <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-zinc-400">
              {editingMin?.unit}
            </span>
          </div>
          {minError && <p className="mt-2 text-xs font-semibold text-red-600 dark:text-red-400">{minError}</p>}
        </form>
      </Modal>
    </AppShell>
  );
}
