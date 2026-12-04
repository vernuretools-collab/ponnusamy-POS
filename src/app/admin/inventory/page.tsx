"use client";

import { useState } from "react";
import { AppShell } from "@/components/AppShell";
import { AlertTriangleIcon, BoxesIcon, CloseIcon, MinusIcon, PlusIcon, SearchIcon, VegBadge } from "@/components/Icons";
import { useStore } from "@/lib/store";
import type { InventoryItem, InventoryUnit, RecipeLine } from "@/lib/types";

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
      minStock: Math.max(0, Number(minStock) || 1),
      costPerUnit: Math.max(0, Number(costPerUnit) || 0),
      supplier: supplier.trim() || undefined,
    });
    setName("");
    setCurrentStock("");
    setMinStock("");
    setCostPerUnit("");
    setSupplier("");
    setFormError("");
  }

  function submitAdjustment(e: React.FormEvent) {
    e.preventDefault();
    if (!adjusting) return;
    const qty = Number(adjustQty);
    if (!qty || qty <= 0) return;
    const delta = adjusting.mode === "IN" ? qty : -qty;
    adjustStock(
      adjusting.item.id,
      delta,
      adjustReason.trim() || (adjusting.mode === "IN" ? "Restock purchase" : "Kitchen wastage")
    );
    setAdjusting(null);
    setAdjustQty("");
    setAdjustReason("");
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
          <h1 className="text-2xl font-extrabold text-slate-900">Inventory &amp; Recipes</h1>
          <p className="text-sm text-slate-500">
            Track kitchen stock, get low-stock alerts, and auto-deduct ingredients when KOTs are sent.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <div className="bg-white border border-slate-200 rounded-xl px-3.5 py-2 text-xs">
            <span className="text-slate-500">Items: </span>
            <span className="font-extrabold text-slate-900">{inventory.length}</span>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl px-3.5 py-2 text-xs">
            <span className="text-slate-500">Est. Value: </span>
            <span className="font-extrabold text-slate-900">₹{totalStockValue.toLocaleString("en-IN")}</span>
          </div>
          <div
            className={`border rounded-xl px-3.5 py-2 text-xs font-bold flex items-center gap-1.5 ${
              lowStockItems.length > 0
                ? "bg-red-50 border-red-300 text-red-800"
                : "bg-emerald-50 border-emerald-300 text-emerald-800"
            }`}
          >
            <AlertTriangleIcon size={14} />
            <span>Low Stock: {lowStockItems.length}</span>
          </div>
        </div>
      </div>

      {/* Low Stock Alert Banner */}
      {lowStockItems.length > 0 && (
        <div className="mb-5 bg-red-50 border border-red-200 rounded-2xl p-4">
          <div className="flex items-center gap-2 text-red-800 font-extrabold text-sm mb-2">
            <AlertTriangleIcon size={16} />
            <span>Low Stock Alert — Restock Needed</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {lowStockItems.map((item) => (
              <div
                key={item.id}
                className="bg-white border border-red-200 rounded-xl px-3 py-1.5 flex items-center gap-2.5 text-xs"
              >
                <span className="font-bold text-slate-900">{item.name}</span>
                <span className="font-extrabold text-red-700">
                  {item.currentStock} / {item.minStock} {item.unit}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setAdjusting({ item, mode: "IN" });
                    setAdjustQty("");
                    setAdjustReason("Restock purchase");
                  }}
                  className="px-2 py-0.5 rounded-lg bg-red-700 hover:bg-red-800 text-white font-bold"
                >
                  Restock
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-2 mb-5 overflow-x-auto pb-1">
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
            className={`px-4 py-2 rounded-xl text-sm font-bold whitespace-nowrap ${
              tab === t.id ? "bg-slate-900 text-white shadow-sm" : "bg-white border border-slate-200 text-slate-700"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: STOCK LEVELS */}
      {tab === "STOCK" && (
        <div className="space-y-5">
          {/* Add Ingredient Form */}
          <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
            <h2 className="text-base font-bold text-slate-900 mb-3">Add Ingredient</h2>
            <form onSubmit={handleAddIngredient} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5">
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ingredient name"
                className="lg:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
              <select
                value={unit}
                onChange={(e) => setUnit(e.target.value as InventoryUnit)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
              >
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
              <input
                type="number"
                step="0.01"
                min={0}
                value={currentStock}
                onChange={(e) => setCurrentStock(e.target.value)}
                placeholder="Opening stock"
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
              <input
                type="number"
                step="0.01"
                min={0}
                value={minStock}
                onChange={(e) => setMinStock(e.target.value)}
                placeholder="Min alert level"
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
              <input
                type="number"
                min={0}
                value={costPerUnit}
                onChange={(e) => setCostPerUnit(e.target.value)}
                placeholder="Cost ₹ / unit"
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-red-700 hover:bg-red-800 text-white text-sm font-bold flex items-center justify-center gap-1"
              >
                <PlusIcon size={15} />
                <span>Add</span>
              </button>
              <input
                type="text"
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
                placeholder="Supplier name (optional)"
                className="sm:col-span-2 lg:col-span-3 px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </form>
            {formError && <p className="text-xs font-semibold text-red-600 mt-2">{formError}</p>}
          </section>

          {/* Search & Low Filter */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative w-full sm:w-72">
              <SearchIcon size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search ingredients..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-white border border-slate-200 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={() => setLowOnly((v) => !v)}
              className={`px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 ${
                lowOnly ? "bg-red-700 border-red-700 text-white" : "bg-white border-slate-200 text-slate-700"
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
                  className={`bg-white rounded-2xl border p-4 shadow-xs flex flex-col justify-between gap-3 ${
                    isLow ? "border-red-300 bg-red-50/30" : "border-slate-200"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-extrabold text-slate-900">{item.name}</div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        Min alert: {item.minStock} {item.unit} · ₹{item.costPerUnit}/{item.unit}
                      </div>
                      {item.supplier && <div className="text-xs text-slate-500">Supplier: {item.supplier}</div>}
                    </div>
                    <div className="text-right">
                      <div className={`text-xl font-black ${isLow ? "text-red-700" : "text-slate-900"}`}>
                        {item.currentStock} <span className="text-xs font-bold">{item.unit}</span>
                      </div>
                      <span
                        className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          isLow ? "bg-red-100 text-red-800" : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {isLow ? "Low Stock" : "Healthy"}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => {
                        setAdjusting({ item, mode: "IN" });
                        setAdjustQty("");
                        setAdjustReason("Restock purchase");
                      }}
                      className="px-3 py-1.5 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-1"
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
                      className="px-3 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-bold flex items-center gap-1"
                    >
                      <MinusIcon size={13} />
                      <span>Deduct</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const nextMin = prompt(`New min stock alert for ${item.name} (${item.unit}):`, String(item.minStock));
                        if (nextMin !== null && !Number.isNaN(Number(nextMin))) {
                          updateInventoryItem(item.id, { minStock: Math.max(0, Number(nextMin)) });
                        }
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                    >
                      Min
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteInventoryItem(item.id)}
                      className="px-2.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold ml-auto"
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
                className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2">
                      <VegBadge isVeg={dish.isVeg} />
                      <span className="font-bold text-sm text-slate-900">{dish.name}</span>
                    </div>
                    <span className="text-xs font-bold text-slate-500">₹{dish.price}</span>
                  </div>
                  {lines.length === 0 ? (
                    <p className="text-xs text-slate-400">No ingredients mapped yet.</p>
                  ) : (
                    <ul className="space-y-1 text-xs text-slate-700">
                      {lines.map((l, idx) => {
                        const inv = invById[l.inventoryItemId];
                        if (!inv) return null;
                        return (
                          <li key={idx} className="flex justify-between">
                            <span>{inv.name}</span>
                            <span className="font-bold text-slate-900">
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
                  className="w-full py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold"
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
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          {stockLogs.length === 0 ? (
            <div className="p-10 text-center text-slate-500 text-sm">
              <div className="w-12 h-12 mx-auto mb-2 rounded-2xl bg-slate-100 flex items-center justify-center text-slate-600">
                <BoxesIcon size={22} />
              </div>
              No stock movements yet. Restock an item or send a KOT to see automatic deductions logged here.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {stockLogs.map((log) => (
                <div key={log.id} className="px-4 py-3 flex items-center justify-between gap-3 text-sm">
                  <div>
                    <div className="font-bold text-slate-900">{log.itemName}</div>
                    <div className="text-xs text-slate-500">
                      {log.reason} · {log.staffName} · {new Date(log.createdAt).toLocaleString("en-IN")}
                    </div>
                  </div>
                  <div
                    className={`font-extrabold text-sm shrink-0 ${
                      log.delta > 0 ? "text-emerald-700" : "text-red-700"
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
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form onSubmit={submitAdjustment} className="w-full max-w-sm bg-white rounded-2xl p-6 shadow-2xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-slate-900">
                {adjusting.mode === "IN" ? "Restock" : "Deduct"} {adjusting.item.name}
              </h3>
              <button
                type="button"
                onClick={() => setAdjusting(null)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-600"
                aria-label="Close"
              >
                <CloseIcon size={16} />
              </button>
            </div>
            <div className="text-xs text-slate-500">
              Current stock: <strong>{adjusting.item.currentStock} {adjusting.item.unit}</strong>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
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
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Reason</label>
              <input
                type="text"
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAdjusting(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 text-sm font-bold text-slate-700"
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
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-extrabold text-slate-900">Recipe: {editingDish.name}</h3>
                <p className="text-xs text-slate-500">Auto-deducted per 1 plate when KOT is sent</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingDishId(null)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-600"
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
                    className="flex-1 px-2.5 py-2 rounded-xl border border-slate-300 text-xs bg-white"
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
                    className="w-24 px-2.5 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setDraftLines((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-2 rounded-lg bg-red-50 text-red-700"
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
              className="text-xs font-bold text-red-700 hover:underline flex items-center gap-1"
            >
              <PlusIcon size={14} />
              <span>Add Ingredient</span>
            </button>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingDishId(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 text-sm font-bold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setDishRecipe(editingDish.id, draftLines);
                  setEditingDishId(null);
                }}
                className="px-4 py-2 rounded-xl bg-red-700 hover:bg-red-800 text-white text-sm font-bold"
              >
                Save Recipe
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
