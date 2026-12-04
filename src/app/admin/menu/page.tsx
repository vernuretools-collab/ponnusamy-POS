"use client";

import { useState } from "react";
import { AppShell } from "@/components/AppShell";
import { DishImage } from "@/components/DishImage";
import { CheckIcon, VegBadge } from "@/components/Icons";
import { useStore } from "@/lib/store";
import type { MenuItem } from "@/lib/types";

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
  const { categories, menu, addMenuItem, updateMenuItem, deleteMenuItem } = useStore();
  const [selectedCat, setSelectedCat] = useState("ALL");
  const [search, setSearch] = useState("");

  // Add form
  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState(categories[0]?.id ?? "c-tiffin");
  const [price, setPrice] = useState("");
  const [isVeg, setIsVeg] = useState(true);
  const [imageUrl, setImageUrl] = useState("");
  const [formError, setFormError] = useState("");

  // Edit modal
  const [editing, setEditing] = useState<MenuItem | null>(null);
  const [editName, setEditName] = useState("");
  const [editPrice, setEditPrice] = useState("");
  const [editCat, setEditCat] = useState("");
  const [editVeg, setEditVeg] = useState(true);
  const [editImageUrl, setEditImageUrl] = useState("");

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
  }

  function openEdit(m: MenuItem) {
    setEditing(m);
    setEditName(m.name);
    setEditPrice(String(m.price));
    setEditCat(m.categoryId);
    setEditVeg(m.isVeg);
    setEditImageUrl(m.imageUrl ?? "");
  }

  function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const numPrice = Number(editPrice);
    if (!editName.trim() || !numPrice || numPrice <= 0) return;
    updateMenuItem(editing.id, {
      name: editName.trim(),
      price: numPrice,
      categoryId: editCat,
      isVeg: editVeg,
      imageUrl: editImageUrl.trim() || undefined,
    });
    setEditing(null);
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
      <div className="mb-5">
        <h1 className="text-2xl font-extrabold text-zinc-900 dark:text-zinc-50">Menu Manager</h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Add dishes, edit prices, upload real food photos, or toggle out-of-stock status instantly.
        </p>
      </div>

      {/* Add Dish Form */}
      <section className="bg-white dark:bg-[#181a20] rounded-2xl border border-zinc-200/80 dark:border-white/10 p-5 shadow-xs mb-6">
        <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-50 mb-3">Add New Dish</h2>
        <form onSubmit={handleAdd} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Dish name (e.g. Pepper Chicken)"
              className="sm:col-span-2 px-3.5 py-2.5 rounded-xl border border-zinc-300 dark:border-white/15 text-sm focus:outline-none focus:border-red-600"
            />
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="px-3.5 py-2.5 rounded-xl border border-zinc-300 dark:border-white/15 text-sm bg-white dark:bg-[#181a20]"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="Price (₹)"
              className="px-3.5 py-2.5 rounded-xl border border-zinc-300 dark:border-white/15 text-sm focus:outline-none focus:border-red-600"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setIsVeg((v) => !v)}
                className={`px-3 py-2.5 rounded-xl border text-xs font-bold shrink-0 flex items-center gap-1.5 ${
                  isVeg
                    ? "bg-emerald-50 dark:bg-emerald-500/15 border-emerald-400 text-emerald-800 dark:text-emerald-300"
                    : "bg-red-50 dark:bg-red-500/15 border-red-400 text-red-800 dark:text-red-300"
                }`}
              >
                <VegBadge isVeg={isVeg} />
                <span>{isVeg ? "Veg" : "Non-Veg"}</span>
              </button>
              <button
                type="submit"
                className="flex-1 px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 shadow-xs transition-all active:scale-[0.98] text-white text-sm font-bold"
              >
                + Add
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <input
              type="text"
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              placeholder="Optional photo URL (or upload a photo)"
              className="flex-1 min-w-[220px] px-3.5 py-2 rounded-xl border border-zinc-300 dark:border-white/15 text-xs focus:outline-none focus:border-red-600"
            />
            <label className="px-3.5 py-2 rounded-xl bg-zinc-100 dark:bg-white/10 hover:bg-zinc-200 dark:hover:bg-white/15 text-xs font-bold text-zinc-700 dark:text-zinc-200 cursor-pointer">
              Upload Photo
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleFileUpload(e.target.files?.[0], setImageUrl)}
              />
            </label>
          </div>
        </form>
        {formError && <p className="text-xs font-semibold text-red-600 mt-2">{formError}</p>}
      </section>

      {/* Filter & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex gap-1.5 overflow-x-auto pb-1">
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
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap ${
                selectedCat === c.id ? "bg-zinc-900 text-white" : "bg-white dark:bg-[#181a20] border border-zinc-200/80 dark:border-white/10 text-zinc-700 dark:text-zinc-200"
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
        {filtered.map((item) => (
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
                    <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">{catById[item.categoryId]?.name}</div>
                  </div>
                  <div className="text-lg font-extrabold text-zinc-900 dark:text-zinc-50 shrink-0">₹{item.price}</div>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2 border-t border-zinc-100">
              <button
                type="button"
                onClick={() => updateMenuItem(item.id, { available: !item.available })}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 ${
                  item.available
                    ? "bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-200"
                    : "bg-zinc-200 dark:bg-white/15 text-zinc-700 dark:text-zinc-200 hover:bg-slate-300"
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
                Edit
              </button>
              <button
                type="button"
                onClick={() => deleteMenuItem(item.id)}
                className="px-3 py-1.5 rounded-lg bg-red-50 dark:bg-red-500/15 hover:bg-red-100 text-xs font-bold text-red-700 dark:text-red-300 ml-auto"
              >
                Delete
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Edit Dish Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-zinc-950/45 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={saveEdit} className="w-full max-w-sm bg-white dark:bg-[#181a20] rounded-2xl p-6 shadow-2xl space-y-3">
            <h3 className="text-lg font-extrabold text-zinc-900 dark:text-zinc-50">Edit Dish</h3>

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
                  className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-300 dark:border-white/15 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Dish Name</label>
              <input
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-white/15 text-sm"
              />
            </div>
            <div>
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
            <div>
              <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Price (₹)</label>
              <input
                type="number"
                min={1}
                value={editPrice}
                onChange={(e) => setEditPrice(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-white/15 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={() => setEditVeg((v) => !v)}
              className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 ${
                editVeg
                  ? "bg-emerald-50 dark:bg-emerald-500/15 border-emerald-400 text-emerald-800 dark:text-emerald-300"
                  : "bg-red-50 dark:bg-red-500/15 border-red-400 text-red-800 dark:text-red-300"
              }`}
            >
              <VegBadge isVeg={editVeg} />
              <span>{editVeg ? "Veg" : "Non-Veg"}</span>
            </button>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-4 py-2 rounded-xl bg-zinc-100 dark:bg-white/10 text-sm font-bold text-zinc-700 dark:text-zinc-200"
              >
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-red-700 text-white text-sm font-bold">
                Save
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
