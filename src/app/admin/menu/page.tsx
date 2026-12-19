"use client";

import { useState } from "react";
import { AppShell } from "@/components/AppShell";
import { DishImage } from "@/components/DishImage";
import { CheckIcon, PlusIcon, VegBadge } from "@/components/Icons";
import { Modal, modalBtnPrimary, modalBtnSecondary, modalInput } from "@/components/Modal";
import {
  calcDishFoodCost,
  makeHalfFullPreset,
  makePaidAddonsPreset,
  makeSpiceLevelPreset,
} from "@/lib/modifiers";
import { getKitchenStations, resolveCategoryStationId, resolveStationById } from "@/lib/stations";
import { useStore } from "@/lib/store";
import type { MenuItem, ModifierGroup, ModifierGroupKind, ModifierOption } from "@/lib/types";
import { OVERLAY_CLASS, useEscapeKey } from "@/lib/useEscapeKey";

/** Resize a user-uploaded food photo to a compact JPEG data URL for fast offline storage. */
function resizePhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read file"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image"));
      img.onload = () => {
        const maxW = 480;
        const scale = Math.min(1, maxW / img.width);
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        if (!ctx) return reject(new Error("Canvas unavailable"));
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.78));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export default function AdminMenuPage() {
  const { settings, categories, menu, inventory, recipes, addMenuItem, updateMenuItem, deleteMenuItem } = useStore();
  const kitchenStations = getKitchenStations(settings);
  const [selectedCat, setSelectedCat] = useState("ALL");
  const [search, setSearch] = useState("");

  // Add modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState(categories[0]?.id ?? "c-tiffin");
  const [price, setPrice] = useState("");
  const [isVeg, setIsVeg] = useState(true);
  const [imageUrl, setImageUrl] = useState("");
  const [formError, setFormError] = useState("");

  // Edit modal
  const [editing, setEditing] = useState<MenuItem | null>(null);
  const [deletingDish, setDeletingDish] = useState<MenuItem | null>(null);
  useEscapeKey(showAddModal, () => setShowAddModal(false));
  useEscapeKey(editing !== null, () => setEditing(null));
  useEscapeKey(deletingDish !== null, () => setDeletingDish(null));
  const [editName, setEditName] = useState("");
  const [editPrice, setEditPrice] = useState("");
  const [editCat, setEditCat] = useState("");
  const [editVeg, setEditVeg] = useState(true);
  const [editImageUrl, setEditImageUrl] = useState("");
  const [editModifiers, setEditModifiers] = useState<ModifierGroup[]>([]);
  const [editStationId, setEditStationId] = useState("");

  const catById = Object.fromEntries(categories.map((c) => [c.id, c]));

  const filtered = menu.filter((m) => {
    const matchCat = selectedCat === "ALL" || m.categoryId === selectedCat;
    const matchSearch = !search.trim() || m.name.toLowerCase().includes(search.trim().toLowerCase());
    return matchCat && matchSearch;
  });

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const numPrice = Number(price);
    if (!name.trim() || !numPrice || numPrice <= 0) {
      setFormError("Enter a valid dish name and price.");
      return;
    }
    addMenuItem({
      name: name.trim(),
      categoryId,
      price: numPrice,
      isVeg,
      available: true,
      imageUrl: imageUrl.trim() || undefined,
    });
    setName("");
    setPrice("");
    setImageUrl("");
    setFormError("");
    setShowAddModal(false);
  }

  function openEdit(m: MenuItem) {
    setEditing(m);
    setEditName(m.name);
    setEditPrice(String(m.price));
    setEditCat(m.categoryId);
    setEditVeg(m.isVeg);
    setEditImageUrl(m.imageUrl ?? "");
    setEditModifiers(JSON.parse(JSON.stringify(m.modifierGroups ?? [])) as ModifierGroup[]);
    setEditStationId(m.kitchenStationId ?? "");
  }

  function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const numPrice = Number(editPrice);
    if (!editName.trim() || !numPrice || numPrice <= 0) return;
    const cleanModifiers = editModifiers
      .map((g) => ({
        ...g,
        name: g.name.trim() || "Options",
        options: g.options
          .map((o) => ({ ...o, name: o.name.trim(), priceDelta: Number(o.priceDelta) || 0 }))
          .filter((o) => o.name.length > 0),
      }))
      .filter((g) => g.options.length > 0);
    updateMenuItem(editing.id, {
      name: editName.trim(),
      price: numPrice,
      categoryId: editCat,
      isVeg: editVeg,
      imageUrl: editImageUrl.trim() || undefined,
      modifierGroups: cleanModifiers,
      kitchenStationId: editStationId || undefined,
    });
    setEditing(null);
  }

  function addCustomGroup() {
    const ts = Date.now().toString(36);
    setEditModifiers((prev) => [
      ...prev,
      {
        id: `mg-${ts}`,
        name: "Custom Options",
        kind: "ADDON",
        required: false,
        multiSelect: true,
        options: [{ id: `opt-${ts}-1`, name: "Option 1", priceDelta: 0 }],
      },
    ]);
  }

  function updateGroup(groupId: string, patch: Partial<ModifierGroup>) {
    setEditModifiers((prev) => prev.map((g) => (g.id === groupId ? { ...g, ...patch } : g)));
  }

  function removeGroup(groupId: string) {
    setEditModifiers((prev) => prev.filter((g) => g.id !== groupId));
  }

  function addOption(groupId: string) {
    const ts = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
    setEditModifiers((prev) =>
      prev.map((g) =>
        g.id === groupId
          ? {
              ...g,
              options: [...g.options, { id: `opt-${ts}`, name: "", priceDelta: 0 }],
            }
          : g
      )
    );
  }

  function updateOption(groupId: string, optionId: string, patch: Partial<ModifierOption>) {
    setEditModifiers((prev) =>
      prev.map((g) =>
        g.id === groupId
          ? {
              ...g,
              options: g.options.map((o) => (o.id === optionId ? { ...o, ...patch } : o)),
            }
          : g
      )
    );
  }

  function removeOption(groupId: string, optionId: string) {
    setEditModifiers((prev) =>
      prev.map((g) =>
        g.id === groupId ? { ...g, options: g.options.filter((o) => o.id !== optionId) } : g
      )
    );
  }

  async function handleFileUpload(file: File | undefined, setter: (val: string) => void) {
    if (!file) return;
    try {
      const dataUrl = await resizePhoto(file);
      setter(dataUrl);
    } catch {
      setFormError("Could not process that image file.");
    }
  }

  return (
    <AppShell requiredPerm="MANAGE_MENU">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="text-2xl font-extrabold text-zinc-900 dark:text-zinc-50">Menu Manager</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Add dishes, edit prices, upload real food photos, or toggle out-of-stock status instantly.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setFormError("");
            setShowAddModal(true);
          }}
          className="min-h-11 px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 active:scale-[0.98] text-white text-xs sm:text-sm font-bold flex items-center gap-1.5 shadow-xs transition-all"
        >
          <PlusIcon size={15} />
          <span>Add New Dish</span>
        </button>
      </div>

      {/* Add Dish Modal */}
      <Modal
        open={showAddModal}
        onClose={() => setShowAddModal(false)}
        title="Add New Dish"
        description="Add a menu item with category, price, Veg/Non-Veg badge, and optional photo."
        size="md"
      >
        <form onSubmit={handleAdd} className="space-y-3.5">
          <div>
            <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Dish Name</label>
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Pepper Chicken, Ghee Roast"
              className={modalInput}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Category</label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className={modalInput}
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Price (₹)</label>
              <input
                type="number"
                min={1}
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="e.g. 180"
                className={modalInput}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1.5">Dietary Badge</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setIsVeg(true)}
                className={`min-h-11 px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition-all ${
                  isVeg
                    ? "bg-emerald-50 dark:bg-emerald-500/15 border-emerald-400 dark:border-emerald-500/40 text-emerald-800 dark:text-emerald-300"
                    : "bg-zinc-50 dark:bg-white/5 border-zinc-200 dark:border-white/10 text-zinc-600 dark:text-zinc-400"
                }`}
              >
                <VegBadge isVeg={true} />
                <span>Veg</span>
              </button>
              <button
                type="button"
                onClick={() => setIsVeg(false)}
                className={`min-h-11 px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition-all ${
                  !isVeg
                    ? "bg-red-50 dark:bg-red-500/15 border-red-400 dark:border-red-500/40 text-red-800 dark:text-red-300"
                    : "bg-zinc-50 dark:bg-white/5 border-zinc-200 dark:border-white/10 text-zinc-600 dark:text-zinc-400"
                }`}
              >
                <VegBadge isVeg={false} />
                <span>Non-Veg</span>
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">
              Dish Photo (Optional)
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="Paste photo URL or upload"
                className="flex-1 min-w-[180px] min-h-11 px-3.5 py-2 rounded-xl border border-zinc-300 dark:border-white/15 bg-white dark:bg-[#14161b] text-xs focus:outline-none focus:border-red-600"
              />
              <label className="min-h-11 px-3.5 py-2 rounded-xl bg-zinc-100 dark:bg-white/10 hover:bg-zinc-200 dark:hover:bg-white/15 text-xs font-bold text-zinc-700 dark:text-zinc-200 cursor-pointer flex items-center">
                Upload Photo
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleFileUpload(e.target.files?.[0], setImageUrl)}
                />
              </label>
            </div>
          </div>

          {formError && <p className="text-xs font-semibold text-red-600 dark:text-red-400">{formError}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowAddModal(false)} className={modalBtnSecondary}>
              Cancel
            </button>
            <button type="submit" className={modalBtnPrimary}>
              + Add Dish
            </button>
          </div>
        </form>
      </Modal>

      {/* Filter & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
          <button
            type="button"
            onClick={() => setSelectedCat("ALL")}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap ${
              selectedCat === "ALL" ? "bg-red-700 text-white" : "bg-white dark:bg-[#181a20] border border-zinc-200/80 dark:border-white/10 text-zinc-700 dark:text-zinc-200"
            }`}
          >
            All ({menu.length})
          </button>
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setSelectedCat(c.id)}
              className={`px-3.5 py-1.5 min-h-9 rounded-xl text-xs font-bold whitespace-nowrap ${
                selectedCat === c.id
                  ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900"
                  : "bg-white dark:bg-[#181a20] border border-zinc-200/80 dark:border-white/10 text-zinc-700 dark:text-zinc-200"
              }`}
            >
              {c.name}
            </button>
          ))}
        </div>

        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search dishes..."
          className="px-3.5 py-2 rounded-xl border border-zinc-300 dark:border-white/15 bg-white dark:bg-[#181a20] text-sm w-full sm:w-60"
        />
      </div>

      {/* Menu Items List */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {filtered.map((item) => {
          const modCount = (item.modifierGroups ?? []).filter((g) => g.options.length > 0).length;
          const baseRecipe = recipes[item.id] ?? [];
          const foodCost = baseRecipe.length > 0 ? calcDishFoodCost(baseRecipe, inventory) : 0;
          const foodCostPct = foodCost > 0 && item.price > 0 ? Math.round((foodCost / item.price) * 100) : null;
          return (
          <div
            key={item.id}
            className={`bg-white dark:bg-[#181a20] rounded-2xl border p-4 shadow-xs flex flex-col justify-between gap-3 ${
              item.available ? "border-zinc-200/80 dark:border-white/10" : "border-zinc-200/80 dark:border-white/10 opacity-65 bg-zinc-50/90 dark:bg-[#14161b]"
            }`}
          >
            <div className="flex items-start gap-3">
              <DishImage src={item.imageUrl} alt={item.name} className="w-16 h-16 rounded-xl shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <VegBadge isVeg={item.isVeg} />
                      <span className="font-bold text-zinc-900 dark:text-zinc-50 truncate">{item.name}</span>
                    </div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 flex flex-wrap items-center gap-1.5">
                      <span>{catById[item.categoryId]?.name}</span>
                      {modCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-md bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300 font-bold text-[10px]">
                          {modCount} modifier{modCount > 1 ? "s" : ""}
                        </span>
                      )}
                      {foodCostPct !== null && (
                        <span className="px-1.5 py-0.5 rounded-md bg-zinc-100 dark:bg-white/10 text-zinc-600 dark:text-zinc-300 font-semibold text-[10px] tabular-nums">
                          Cost ₹{foodCost.toFixed(0)} ({foodCostPct}%)
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-lg font-extrabold text-zinc-900 dark:text-zinc-50 shrink-0 tabular-nums">₹{item.price}</div>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2 border-t border-zinc-100 dark:border-white/10">
              <button
                type="button"
                onClick={() => updateMenuItem(item.id, { available: !item.available })}
                className={`px-3 py-1.5 min-h-9 rounded-lg text-xs font-bold flex items-center gap-1 ${
                  item.available
                    ? "bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-200 dark:hover:bg-emerald-500/30"
                    : "bg-zinc-200 dark:bg-white/15 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-300 dark:hover:bg-white/25"
                }`}
              >
                {item.available && <CheckIcon size={13} />}
                <span>{item.available ? "In Stock" : "Out of Stock"}</span>
              </button>
              <button
                type="button"
                onClick={() => openEdit(item)}
                className="px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-white/10 hover:bg-zinc-200 dark:hover:bg-white/15 text-xs font-bold text-zinc-700 dark:text-zinc-200"
              >
                Edit &amp; Modifiers
              </button>
              <button
                type="button"
                onClick={() => setDeletingDish(item)}
                className="px-3 py-1.5 min-h-9 rounded-lg bg-red-50 dark:bg-red-500/15 hover:bg-red-100 dark:hover:bg-red-500/25 text-xs font-bold text-red-700 dark:text-red-300 ml-auto"
              >
                Delete
              </button>
            </div>
          </div>
          );
        })}
      </div>

      {/* Edit Dish & Modifiers Modal */}
      {editing && (
        <div
          className={OVERLAY_CLASS}
          role="dialog"
          aria-modal="true"
          aria-label="Edit Dish & Modifiers"
          onClick={() => setEditing(null)}
        >
          <form
            onSubmit={saveEdit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-white dark:bg-[#181a20] rounded-3xl shadow-2xl border border-zinc-200/80 dark:border-white/10 overflow-hidden pos-modal-in"
          >
            <div className="px-6 py-4 border-b border-zinc-200/80 dark:border-white/10 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-lg font-extrabold text-zinc-900 dark:text-zinc-50">Edit Dish &amp; Modifiers</h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Configure base price, portions (Half/Full), spice levels, and paid add-ons with inventory deductions.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-3 py-1.5 rounded-xl bg-zinc-100 dark:bg-white/10 text-xs font-bold text-zinc-700 dark:text-zinc-200"
              >
                Close
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {/* Basic Dish Fields */}
              <div className="flex items-center gap-3">
                <DishImage src={editImageUrl || undefined} alt={editName} className="w-16 h-16 rounded-xl shrink-0" />
                <div className="flex-1 space-y-1.5">
                  <label className="inline-block px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-white/10 hover:bg-zinc-200 dark:hover:bg-white/15 text-xs font-bold text-zinc-800 dark:text-zinc-100 cursor-pointer">
                    Replace Photo
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleFileUpload(e.target.files?.[0], setEditImageUrl)}
                    />
                  </label>
                  <input
                    type="text"
                    value={editImageUrl}
                    onChange={(e) => setEditImageUrl(e.target.value)}
                    placeholder="Or paste photo URL"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-300 dark:border-white/15 text-xs bg-transparent"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Dish Name</label>
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-white/15 text-sm bg-transparent"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Base Price (₹)</label>
                  <input
                    type="number"
                    min={1}
                    value={editPrice}
                    onChange={(e) => setEditPrice(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-white/15 text-sm bg-transparent tabular-nums"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-end gap-3">
                <div className="flex-1 min-w-[160px]">
                  <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Category</label>
                  <select
                    value={editCat}
                    onChange={(e) => setEditCat(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-white/15 text-sm bg-white dark:bg-[#181a20]"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => setEditVeg((v) => !v)}
                  className={`px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 ${
                    editVeg
                      ? "bg-emerald-50 dark:bg-emerald-500/15 border-emerald-400 text-emerald-800 dark:text-emerald-300"
                      : "bg-red-50 dark:bg-red-500/15 border-red-400 text-red-800 dark:text-red-300"
                  }`}
                >
                  <VegBadge isVeg={editVeg} />
                  <span>{editVeg ? "Veg" : "Non-Veg"}</span>
                </button>
              </div>

              {/* Optional Kitchen Station Override */}
              <div>
                <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">
                  Kitchen Station Override {settings.multiStationKotEnabled ? "(Multi-Station Active)" : "(Used when Multi-Station is ON)"}
                </label>
                <select
                  value={editStationId}
                  onChange={(e) => setEditStationId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-white/15 text-sm bg-white dark:bg-[#181a20]"
                >
                  {(() => {
                    const selectedCategoryObj = categories.find((c) => c.id === editCat);
                    const catDefaultId = selectedCategoryObj
                      ? resolveCategoryStationId(selectedCategoryObj, kitchenStations)
                      : kitchenStations[0]?.id;
                    const catDefaultName = resolveStationById(catDefaultId, kitchenStations).name;
                    return (
                      <option value="">
                        Use Category Default ({catDefaultName})
                      </option>
                    );
                  })()}
                  {kitchenStations.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Modifiers & Variants Builder */}
              <div className="pt-4 border-t border-zinc-200/80 dark:border-white/10 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-extrabold text-zinc-900 dark:text-zinc-50">
                      Item Modifiers &amp; Variants ({editModifiers.length})
                    </h4>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      Chef presets automatically apply 0.6× Half portion scaling and 20ml Ghee inventory deduction.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const suggestedHalfDelta = Math.round((Number(editPrice) || 100) * 0.35);
                        setEditModifiers((prev) => [...prev, makeHalfFullPreset(suggestedHalfDelta)]);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 text-[11px] font-bold flex items-center gap-1"
                    >
                      <PlusIcon size={12} /> Half / Full
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditModifiers((prev) => [...prev, makeSpiceLevelPreset()])}
                      className="px-2.5 py-1.5 rounded-lg bg-amber-100 dark:bg-amber-500/20 text-amber-900 dark:text-amber-200 text-[11px] font-bold flex items-center gap-1"
                    >
                      <PlusIcon size={12} /> Spice Level
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditModifiers((prev) => [...prev, makePaidAddonsPreset()])}
                      className="px-2.5 py-1.5 rounded-lg bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300 text-[11px] font-bold flex items-center gap-1"
                    >
                      <PlusIcon size={12} /> Paid Add-Ons
                    </button>
                    <button
                      type="button"
                      onClick={addCustomGroup}
                      className="px-2.5 py-1.5 rounded-lg bg-zinc-100 dark:bg-white/10 text-zinc-700 dark:text-zinc-200 text-[11px] font-bold flex items-center gap-1"
                    >
                      <PlusIcon size={12} /> Custom
                    </button>
                  </div>
                </div>

                {editModifiers.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-zinc-300 dark:border-white/15 p-4 text-center text-xs text-zinc-500 dark:text-zinc-400">
                    No modifiers configured — this dish adds to cart in 1 tap. Use a preset above to add portions, spice levels, or paid add-ons.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {editModifiers.map((group) => (
                      <div
                        key={group.id}
                        className="rounded-2xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-white/[0.03] p-3.5 space-y-3"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={group.name}
                            onChange={(e) => updateGroup(group.id, { name: e.target.value })}
                            placeholder="Group name (e.g. Portion Size)"
                            className="flex-1 min-w-[140px] px-2.5 py-1.5 rounded-lg border border-zinc-300 dark:border-white/15 bg-white dark:bg-[#181a20] text-xs font-bold"
                          />
                          <select
                            value={group.kind ?? "ADDON"}
                            onChange={(e) => updateGroup(group.id, { kind: e.target.value as ModifierGroupKind })}
                            className="px-2.5 py-1.5 rounded-lg border border-zinc-300 dark:border-white/15 bg-white dark:bg-[#181a20] text-xs font-semibold"
                          >
                            <option value="PORTION">Portion</option>
                            <option value="PREP">Prep / Spice</option>
                            <option value="ADDON">Paid Add-On</option>
                          </select>
                          <label className="flex items-center gap-1 text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={group.required}
                              onChange={(e) => updateGroup(group.id, { required: e.target.checked })}
                            />
                            Required
                          </label>
                          <label className="flex items-center gap-1 text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={group.multiSelect}
                              onChange={(e) => updateGroup(group.id, { multiSelect: e.target.checked })}
                            />
                            Multi
                          </label>
                          <button
                            type="button"
                            onClick={() => removeGroup(group.id)}
                            className="px-2 py-1 rounded-lg bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300 text-[11px] font-bold"
                          >
                            Remove
                          </button>
                        </div>

                        <div className="space-y-2">
                          {group.options.map((opt) => (
                            <div key={opt.id} className="grid grid-cols-12 gap-1.5 items-center">
                              <input
                                type="text"
                                value={opt.name}
                                onChange={(e) => updateOption(group.id, opt.id, { name: e.target.value })}
                                placeholder="Option name"
                                className="col-span-4 px-2.5 py-1.5 rounded-lg border border-zinc-300 dark:border-white/15 bg-white dark:bg-[#181a20] text-xs"
                              />
                              <input
                                type="number"
                                value={opt.priceDelta}
                                onChange={(e) =>
                                  updateOption(group.id, opt.id, { priceDelta: Number(e.target.value) || 0 })
                                }
                                placeholder="₹ +/-"
                                title="Price delta in INR (e.g. -80 for Half, +25 for Extra Ghee)"
                                className="col-span-2 px-2 py-1.5 rounded-lg border border-zinc-300 dark:border-white/15 bg-white dark:bg-[#181a20] text-xs tabular-nums"
                              />
                              {group.kind === "PORTION" ? (
                                <input
                                  type="number"
                                  step="0.1"
                                  min="0.1"
                                  max="3"
                                  value={opt.recipeMultiplier ?? ""}
                                  placeholder="1"
                                  onChange={(e) => {
                                    const raw = e.target.value;
                                    if (raw === "") {
                                      updateOption(group.id, opt.id, { recipeMultiplier: undefined });
                                      return;
                                    }
                                    const parsed = Number(raw);
                                    if (Number.isFinite(parsed) && parsed >= 0) {
                                      updateOption(group.id, opt.id, { recipeMultiplier: parsed });
                                    }
                                  }}
                                  title="Kitchen recipe multiplier (e.g. 0.6 for Half, 1 for Full, 1.5 for Large)"
                                  className="col-span-4 px-2 py-1.5 rounded-lg border border-zinc-300 dark:border-white/15 bg-white dark:bg-[#181a20] text-xs tabular-nums"
                                />
                              ) : (
                                <div className="col-span-4 flex gap-1">
                                  <select
                                    value={opt.extraRecipe?.inventoryItemId ?? ""}
                                    onChange={(e) => {
                                      const invId = e.target.value;
                                      updateOption(group.id, opt.id, {
                                        extraRecipe: invId
                                          ? {
                                              inventoryItemId: invId,
                                              qtyPerDish: opt.extraRecipe?.qtyPerDish ?? 0.02,
                                            }
                                          : undefined,
                                      });
                                    }}
                                    title="Optional extra ingredient deducted on KOT"
                                    className="flex-1 min-w-0 px-1.5 py-1.5 rounded-lg border border-zinc-300 dark:border-white/15 bg-white dark:bg-[#181a20] text-[11px]"
                                  >
                                    <option value="">No stock deduct</option>
                                    {inventory.map((inv) => (
                                      <option key={inv.id} value={inv.id}>
                                        {inv.name} ({inv.unit})
                                      </option>
                                    ))}
                                  </select>
                                  {opt.extraRecipe && (
                                    <input
                                      type="number"
                                      step="0.005"
                                      min="0.001"
                                      value={opt.extraRecipe.qtyPerDish}
                                      onChange={(e) =>
                                        updateOption(group.id, opt.id, {
                                          extraRecipe: {
                                            inventoryItemId: opt.extraRecipe!.inventoryItemId,
                                            qtyPerDish: Number(e.target.value) || 0,
                                          },
                                        })
                                      }
                                      title="Extra quantity per dish in base unit (kg/L/pcs)"
                                      className="w-16 px-1.5 py-1.5 rounded-lg border border-zinc-300 dark:border-white/15 bg-white dark:bg-[#181a20] text-[11px] tabular-nums"
                                    />
                                  )}
                                </div>
                              )}
                              <button
                                type="button"
                                onClick={() => removeOption(group.id, opt.id)}
                                className="col-span-2 py-1.5 rounded-lg bg-zinc-200/80 dark:bg-white/10 hover:bg-red-100 dark:hover:bg-red-500/20 text-zinc-700 dark:text-zinc-200 text-[11px] font-bold"
                              >
                                Del
                              </button>
                            </div>
                          ))}
                          <button
                            type="button"
                            onClick={() => addOption(group.id)}
                            className="text-[11px] font-bold text-red-700 dark:text-red-400 hover:underline flex items-center gap-1 pt-1"
                          >
                            <PlusIcon size={12} /> Add option
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="px-6 py-4 border-t border-zinc-200/80 dark:border-white/10 bg-zinc-50/80 dark:bg-[#14161b] flex justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-4 py-2 rounded-xl bg-zinc-200/80 dark:bg-white/10 text-sm font-bold text-zinc-700 dark:text-zinc-200"
              >
                Cancel
              </button>
              <button type="submit" className="px-5 py-2 rounded-xl bg-red-700 hover:bg-red-800 text-white text-sm font-bold">
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}
      {/* Delete Dish Confirmation Modal */}
      {deletingDish && (
        <div
          className={OVERLAY_CLASS}
          role="dialog"
          aria-modal="true"
          aria-label={`Delete ${deletingDish.name}`}
          onClick={() => setDeletingDish(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-[#181a20] rounded-3xl shadow-2xl border border-zinc-200/80 dark:border-white/10 p-6 space-y-4 pos-modal-in"
          >
            <div>
              <h3 className="text-lg font-extrabold text-zinc-900 dark:text-zinc-50">Delete Dish?</h3>
              <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
                Remove <span className="font-bold text-zinc-900 dark:text-zinc-100">{deletingDish.name}</span> from the menu? Existing bills and reports will remain intact.
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeletingDish(null)}
                className="px-4 min-h-11 py-2 rounded-xl bg-zinc-100 dark:bg-white/10 hover:bg-zinc-200 dark:hover:bg-white/15 text-sm font-bold text-zinc-700 dark:text-zinc-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  deleteMenuItem(deletingDish.id);
                  setDeletingDish(null);
                }}
                className="px-4 min-h-11 py-2 rounded-xl bg-red-600 hover:bg-red-700 active:scale-[0.98] text-white text-sm font-extrabold shadow-xs transition-all"
              >
                Delete Dish
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
