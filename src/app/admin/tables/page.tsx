"use client";

import { useState } from "react";
import { AppShell } from "@/components/AppShell";
import { PlusIcon, UsersIcon } from "@/components/Icons";
import { Modal, modalBtnPrimary, modalBtnSecondary, modalInput } from "@/components/Modal";
import { useStore } from "@/lib/store";
import type { DiningTable, Zone } from "@/lib/types";
import { OVERLAY_CLASS, useEscapeKey } from "@/lib/useEscapeKey";

const ZONE_COLORS = ["#2563EB", "#EA580C", "#16A34A", "#7C3AED", "#DB2777", "#0D9488", "#CA8A04", "#334155"];

export default function AdminTablesPage() {
  const {
    zones,
    tables,
    addZone,
    updateZone,
    deleteZone,
    addTable,
    updateTable,
    deleteTable,
    blockTable,
    unblockTable,
  } = useStore();

  // Add modals
  const [showZoneModal, setShowZoneModal] = useState(false);
  const [showTableModal, setShowTableModal] = useState(false);

  // Zone form
  const [zoneName, setZoneName] = useState("");
  const [zoneColor, setZoneColor] = useState(ZONE_COLORS[3]);
  const [zoneError, setZoneError] = useState("");
  const [zoneActionError, setZoneActionError] = useState("");

  // Table form
  const [tableName, setTableName] = useState("");
  const [tableSeats, setTableSeats] = useState("4");
  const [tableZoneId, setTableZoneId] = useState(zones[0]?.id ?? "z-ac");
  const [tableError, setTableError] = useState("");
  const [filterZone, setFilterZone] = useState("ALL");

  // Edit / Block modals
  const [editingTable, setEditingTable] = useState<DiningTable | null>(null);
  const [editName, setEditName] = useState("");
  const [editSeats, setEditSeats] = useState("4");
  const [editZoneId, setEditZoneId] = useState("");
  const [editError, setEditError] = useState("");

  const [blockingTable, setBlockingTable] = useState<DiningTable | null>(null);
  const [blockReason, setBlockReason] = useState("");

  const [renamingZone, setRenamingZone] = useState<Zone | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [renameError, setRenameError] = useState("");

  useEscapeKey(showZoneModal, () => setShowZoneModal(false));
  useEscapeKey(showTableModal, () => setShowTableModal(false));
  useEscapeKey(editingTable !== null, () => setEditingTable(null));
  useEscapeKey(blockingTable !== null, () => setBlockingTable(null));

  function saveRename(e?: React.FormEvent) {
    e?.preventDefault();
    if (!renamingZone) return;
    const next = renameDraft.trim();
    if (!next) {
      setRenameError("Zone name cannot be empty.");
      return;
    }
    if (next.length > 30) {
      setRenameError("Keep the name under 30 characters.");
      return;
    }
    if (zones.some((z) => z.id !== renamingZone.id && z.name.toLowerCase() === next.toLowerCase())) {
      setRenameError("Another zone already uses this name.");
      return;
    }
    updateZone(renamingZone.id, { name: next });
    setRenamingZone(null);
  }

  const zoneById = Object.fromEntries(zones.map((z) => [z.id, z]));
  const visibleTables = filterZone === "ALL" ? tables : tables.filter((t) => t.zoneId === filterZone);

  function handleAddZone(e: React.FormEvent) {
    e.preventDefault();
    const clean = zoneName.trim();
    if (!clean) {
      setZoneError("Enter a zone name (e.g. Family Hall, Rooftop).");
      return;
    }
    if (zones.some((z) => z.name.trim().toLowerCase() === clean.toLowerCase())) {
      setZoneError(`Zone "${clean}" already exists.`);
      return;
    }
    addZone(clean, zoneColor);
    setZoneName("");
    setZoneError("");
    setShowZoneModal(false);
  }

  function handleAddTable(e: React.FormEvent) {
    e.preventDefault();
    const seatsNum = Math.max(1, Number(tableSeats) || 4);
    const res = addTable({ name: tableName, seats: seatsNum, zoneId: tableZoneId || zones[0]?.id });
    if (!res.ok) {
      setTableError(res.error ?? "Could not add table.");
      return;
    }
    setTableName("");
    setTableSeats("4");
    setTableError("");
    setShowTableModal(false);
  }

  function openEdit(t: DiningTable) {
    setEditingTable(t);
    setEditName(t.name);
    setEditSeats(String(t.seats));
    setEditZoneId(t.zoneId);
    setEditError("");
  }

  function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingTable) return;
    const res = updateTable(editingTable.id, {
      name: editName,
      seats: Math.max(1, Number(editSeats) || 4),
      zoneId: editZoneId,
    });
    if (!res.ok) {
      setEditError(res.error ?? "Could not update table.");
      return;
    }
    setEditingTable(null);
  }

  return (
    <AppShell requiredPerm="MANAGE_TABLES">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="text-2xl font-extrabold text-zinc-900 dark:text-zinc-50">Zones &amp; Tables Admin</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Manage AC, Non-AC, Garden, or custom zones — add, edit, or block tables anytime.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setZoneError("");
              setShowZoneModal(true);
            }}
            className="min-h-11 px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#181a20] border border-zinc-200/90 dark:border-white/10 hover:bg-zinc-50 dark:hover:bg-white/10 text-zinc-800 dark:text-zinc-100 text-xs sm:text-sm font-bold flex items-center gap-1.5 shadow-2xs transition-all"
          >
            <PlusIcon size={15} />
            <span>Add Zone</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTableError("");
              setShowTableModal(true);
            }}
            className="min-h-11 px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 active:scale-[0.98] text-white text-xs sm:text-sm font-bold flex items-center gap-1.5 shadow-xs transition-all"
          >
            <PlusIcon size={15} />
            <span>Add Table</span>
          </button>
        </div>
      </div>

      {/* Compact Dining Zones Strip */}
      <section className="bg-white dark:bg-[#181a20] rounded-2xl border border-zinc-200/80 dark:border-white/10 p-4 shadow-xs mb-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mr-1">
            Dining Zones:
          </span>
          {zones.map((z) => {
            const count = tables.filter((t) => t.zoneId === z.id).length;
            return (
              <div
                key={z.id}
                className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50/90 dark:bg-[#14161b]"
              >
                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: z.color }} />
                <span className="font-bold text-xs sm:text-sm text-zinc-800 dark:text-zinc-100">{z.name}</span>
                <span className="text-xs text-zinc-500 dark:text-zinc-400">({count})</span>
                <button
                  type="button"
                  onClick={() => {
                    setRenamingZone(z);
                    setRenameDraft(z.name);
                    setRenameError("");
                  }}
                  className="text-xs text-blue-700 dark:text-blue-400 hover:underline font-semibold ml-0.5"
                >
                  Rename
                </button>
                {!z.builtIn && (
                  <button
                    type="button"
                    onClick={() => {
                      const res = deleteZone(z.id);
                      if (!res.ok) setZoneActionError(res.error ?? "Cannot delete zone.");
                      else setZoneActionError("");
                    }}
                    className="text-xs text-red-600 dark:text-red-400 hover:underline font-semibold"
                  >
                    Delete
                  </button>
                )}
              </div>
            );
          })}
        </div>
        {zoneActionError && <p className="text-xs font-semibold text-red-600 dark:text-red-400 mt-2">{zoneActionError}</p>}
      </section>

      {/* Add Custom Zone Modal */}
      <Modal
        open={showZoneModal}
        onClose={() => setShowZoneModal(false)}
        title="Add Custom Zone"
        description="Create a new dining section (e.g., Family Hall, Rooftop, VIP)."
        size="sm"
      >
        <form onSubmit={handleAddZone} className="space-y-3.5">
          <div>
            <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Zone Name</label>
            <input
              type="text"
              autoFocus
              value={zoneName}
              onChange={(e) => setZoneName(e.target.value)}
              placeholder="e.g. Family Hall, Rooftop"
              className={modalInput}
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1.5">Zone Color</label>
            <div className="flex flex-wrap items-center gap-2">
              {ZONE_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setZoneColor(c)}
                  className={`w-8 h-8 rounded-full border-2 transition-transform ${
                    zoneColor === c ? "border-zinc-900 dark:border-white scale-110" : "border-transparent"
                  }`}
                  style={{ backgroundColor: c }}
                  aria-label={`Color ${c}`}
                />
              ))}
            </div>
          </div>
          {zoneError && <p className="text-xs font-semibold text-red-600 dark:text-red-400">{zoneError}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowZoneModal(false)} className={modalBtnSecondary}>
              Cancel
            </button>
            <button type="submit" className={modalBtnPrimary}>
              + Add Zone
            </button>
          </div>
        </form>
      </Modal>

      {/* Add New Table Modal */}
      <Modal
        open={showTableModal}
        onClose={() => setShowTableModal(false)}
        title="Add New Table"
        description="Assign a table name, seat capacity, and dining zone."
        size="sm"
      >
        <form onSubmit={handleAddTable} className="space-y-3.5">
          <div>
            <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Table Name</label>
            <input
              type="text"
              autoFocus
              value={tableName}
              onChange={(e) => setTableName(e.target.value)}
              placeholder="e.g. T17, VIP1"
              className={modalInput}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Seats</label>
              <input
                type="number"
                min={1}
                max={30}
                value={tableSeats}
                onChange={(e) => setTableSeats(e.target.value)}
                placeholder="4"
                className={modalInput}
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Dining Zone</label>
              <select
                value={tableZoneId}
                onChange={(e) => setTableZoneId(e.target.value)}
                className={modalInput}
              >
                {zones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {tableError && <p className="text-xs font-semibold text-red-600 dark:text-red-400">{tableError}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowTableModal(false)} className={modalBtnSecondary}>
              Cancel
            </button>
            <button type="submit" className={modalBtnPrimary}>
              + Add Table
            </button>
          </div>
        </form>
      </Modal>

      {/* Manage Tables List */}
      <section className="bg-white dark:bg-[#181a20] rounded-2xl border border-zinc-200/80 dark:border-white/10 p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-50">All Tables ({visibleTables.length})</h2>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setFilterZone("ALL")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                filterZone === "ALL" ? "bg-red-700 text-white" : "bg-zinc-100 dark:bg-white/10 text-zinc-700 dark:text-zinc-200"
              }`}
            >
              All
            </button>
            {zones.map((z) => (
              <button
                key={z.id}
                type="button"
                onClick={() => setFilterZone(z.id)}
                className={`px-3 py-1.5 min-h-9 rounded-lg text-xs font-bold ${
                  filterZone === z.id
                    ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900"
                    : "bg-zinc-100 dark:bg-white/10 text-zinc-700 dark:text-zinc-200"
                }`}
              >
                {z.name}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {visibleTables.map((t) => {
            const z = zoneById[t.zoneId];
            const isBlocked = t.status === "BLOCKED";
            return (
              <div
                key={t.id}
                className={`p-4 rounded-2xl border flex flex-col justify-between gap-3 ${
                  isBlocked ? "bg-zinc-100 dark:bg-white/10 border-zinc-300 dark:border-white/15" : "bg-white dark:bg-[#181a20] border-zinc-200/80 dark:border-white/10"
                }`}
              >
                <div className="flex items-start justify-between">
                  <div>
                    <div className="text-lg font-extrabold text-zinc-900 dark:text-zinc-50">{t.name}</div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400 flex items-center gap-1">
                      <UsersIcon size={13} />
                      <span>{t.seats} seats</span>
                    </div>
                    {isBlocked && (
                      <div className="text-xs font-semibold text-red-700 dark:text-red-300 mt-1">
                        Blocked{t.blockedReason ? `: ${t.blockedReason}` : ""}
                      </div>
                    )}
                  </div>
                  {z && (
                    <span
                      className="text-[11px] font-bold px-2.5 py-0.5 rounded-full text-white"
                      style={{ backgroundColor: z.color }}
                    >
                      {z.name}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap gap-2 pt-2 border-t border-zinc-100 dark:border-white/10">
                  <a
                    href={`/table-menu/${t.id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-xs font-bold text-white"
                  >
                    Tablet Menu
                  </a>
                  <button
                    type="button"
                    onClick={() => openEdit(t)}
                    className="px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-white/10 hover:bg-zinc-200 dark:hover:bg-white/15 text-xs font-bold text-zinc-800 dark:text-zinc-100"
                  >
                    Edit
                  </button>
                  {isBlocked ? (
                    <button
                      type="button"
                      onClick={() => unblockTable(t.id)}
                      className="px-3 py-1.5 min-h-9 rounded-lg bg-emerald-100 dark:bg-emerald-500/20 hover:bg-emerald-200 dark:hover:bg-emerald-500/30 text-xs font-bold text-emerald-800 dark:text-emerald-300"
                    >
                      Unblock
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={t.status !== "AVAILABLE"}
                      onClick={() => {
                        setBlockingTable(t);
                        setBlockReason("");
                      }}
                      className="px-3 py-1.5 min-h-9 rounded-lg bg-amber-100 dark:bg-amber-500/20 hover:bg-amber-200 dark:hover:bg-amber-500/30 disabled:opacity-40 text-xs font-bold text-amber-900 dark:text-amber-300"
                    >
                      Block Table
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const res = deleteTable(t.id);
                      if (!res.ok) setTableError(res.error ?? "Could not delete table.");
                    }}
                    className="px-3 py-1.5 min-h-9 rounded-lg bg-red-50 dark:bg-red-500/15 hover:bg-red-100 dark:hover:bg-red-500/25 text-xs font-bold text-red-700 dark:text-red-300 ml-auto"
                  >
                    Delete
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Edit Table Modal */}
      {editingTable && (
        <div
          className={OVERLAY_CLASS}
          role="dialog"
          aria-modal="true"
          aria-label={`Edit Table ${editingTable.name}`}
          onClick={() => setEditingTable(null)}
        >
          <form
            onSubmit={saveEdit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-[#181a20] border border-zinc-200/80 dark:border-white/10 rounded-3xl p-6 shadow-2xl space-y-3 pos-modal-in"
          >
            <h3 className="text-lg font-extrabold text-zinc-900 dark:text-zinc-50">Edit Table {editingTable.name}</h3>
            <div>
              <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Table Name</label>
              <input
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-white/15 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Seats</label>
              <input
                type="number"
                min={1}
                max={30}
                value={editSeats}
                onChange={(e) => setEditSeats(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-white/15 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Zone</label>
              <select
                value={editZoneId}
                onChange={(e) => setEditZoneId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-white/15 text-sm bg-white dark:bg-[#181a20]"
              >
                {zones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name}
                  </option>
                ))}
              </select>
            </div>
            {editError && <p className="text-xs font-semibold text-red-600">{editError}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingTable(null)}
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

      {/* Block Table Modal */}
      {blockingTable && (
        <div
          className={OVERLAY_CLASS}
          role="dialog"
          aria-modal="true"
          aria-label={`Block Table ${blockingTable.name}`}
          onClick={() => setBlockingTable(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-[#181a20] border border-zinc-200/80 dark:border-white/10 rounded-3xl p-6 shadow-2xl space-y-3 pos-modal-in"
          >
            <h3 className="text-lg font-extrabold text-zinc-900 dark:text-zinc-50">Block Table {blockingTable.name}</h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">Blocked tables cannot receive new orders until unblocked.</p>
            <input
              type="text"
              value={blockReason}
              onChange={(e) => setBlockReason(e.target.value)}
              placeholder="Reason (optional, e.g. Reserved, Cleaning)"
              className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-white/15 text-sm"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setBlockingTable(null)}
                className="px-4 py-2 rounded-xl bg-zinc-100 dark:bg-white/10 text-sm font-bold text-zinc-700 dark:text-zinc-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  blockTable(blockingTable.id, blockReason);
                  setBlockingTable(null);
                }}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold"
              >
                Confirm Block
              </button>
            </div>
          </div>
        </div>
      )}
      <Modal
        open={renamingZone !== null}
        title="Rename Zone"
        description={renamingZone ? `Currently "${renamingZone.name}"` : undefined}
        onClose={() => setRenamingZone(null)}
        size="sm"
        footer={
          <>
            <button type="button" onClick={() => setRenamingZone(null)} className={modalBtnSecondary}>
              Cancel
            </button>
            <button type="button" onClick={() => saveRename()} className={modalBtnPrimary}>
              Save
            </button>
          </>
        }
      >
        <form onSubmit={saveRename}>
          <label htmlFor="rename-zone-input" className="block text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-2">
            Zone name
          </label>
          <input
            id="rename-zone-input"
            type="text"
            autoFocus
            maxLength={30}
            value={renameDraft}
            onChange={(e) => {
              setRenameDraft(e.target.value);
              setRenameError("");
            }}
            placeholder="e.g. Family Hall"
            className={modalInput}
          />
          {renameError && <p className="mt-2 text-xs font-semibold text-red-600 dark:text-red-400">{renameError}</p>}
        </form>
      </Modal>
    </AppShell>
  );
}
