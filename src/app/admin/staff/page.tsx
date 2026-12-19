"use client";

import { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { CheckIcon, ChefHatIcon, CloseIcon, PlusIcon, QrCodeIcon, ShieldUserIcon, StoreIcon } from "@/components/Icons";
import { Modal, modalBtnPrimary, modalBtnSecondary, modalInput } from "@/components/Modal";
import {
  getKitchenStations,
  resolveCategoryStationId,
  STATION_COLOR_PRESETS,
} from "@/lib/stations";
import { useStore } from "@/lib/store";
import { ROLE_LABEL, type KitchenStation, type Role, type Staff } from "@/lib/types";
import { OVERLAY_CLASS, useEscapeKey } from "@/lib/useEscapeKey";
import { buildUpiPaymentUri, generateUpiQrSvg, isValidUpiId } from "@/lib/upi";

const ROLES: Role[] = ["ADMIN", "MANAGER", "CASHIER", "WAITER", "KITCHEN"];

export default function AdminStaffAndSettingsPage() {
  const {
    staff,
    settings,
    categories,
    addStaff,
    updateStaff,
    updateSettings,
    addKitchenStation,
    updateKitchenStation,
    deleteKitchenStation,
    updateCategoryStation,
  } = useStore();
  const [tab, setTab] = useState<"STAFF" | "SETTINGS" | "KITCHEN">("STAFF");

  // Kitchen Stations state
  const [newStationName, setNewStationName] = useState("");
  const [newStationColor, setNewStationColor] = useState<string>(STATION_COLOR_PRESETS[1]);
  const [stationError, setStationError] = useState("");
  const [editingStation, setEditingStation] = useState<KitchenStation | null>(null);
  const [editStationName, setEditStationName] = useState("");
  const [editStationColor, setEditStationColor] = useState<string>(STATION_COLOR_PRESETS[0]);
  const [editStationError, setEditStationError] = useState("");
  useEscapeKey(editingStation !== null, () => setEditingStation(null));
  const kitchenStations = getKitchenStations(settings);
  const multiStationEnabled = Boolean(settings.multiStationKotEnabled);

  // Add Staff modal
  const [showAddStaffModal, setShowAddStaffModal] = useState(false);
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>("WAITER");
  const [pin, setPin] = useState("");
  const [adminConfirmPin, setAdminConfirmPin] = useState("");
  const [staffError, setStaffError] = useState("");
  const [savingStaff, setSavingStaff] = useState(false);

  // Toggle Active / Inactive confirmation modal (with Owner PIN for cloud sync)
  const [togglingStaff, setTogglingStaff] = useState<Staff | null>(null);
  const [toggleAdminPin, setToggleAdminPin] = useState("");
  const [toggleError, setToggleError] = useState("");

  // Confirm Delete Kitchen Station modal
  const [deletingStation, setDeletingStation] = useState<KitchenStation | null>(null);

  // Edit Staff modal
  const [editing, setEditing] = useState<Staff | null>(null);
  useEscapeKey(editing !== null, () => setEditing(null));
  const [editName, setEditName] = useState("");
  const [editRole, setEditRole] = useState<Role>("WAITER");
  const [editPin, setEditPin] = useState("");
  const [editAdminPin, setEditAdminPin] = useState("");
  const [editError, setEditError] = useState("");

  // Restaurant Bill Settings form
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [restName, setRestName] = useState(settings.name);
  const [address, setAddress] = useState(settings.address);
  const [phone, setPhone] = useState(settings.phone);
  const [gstin, setGstin] = useState(settings.gstin);
  const [fssai, setFssai] = useState(settings.fssai);
  const [gstPercent, setGstPercent] = useState(String(settings.gstPercent));
  const [upiId, setUpiId] = useState(settings.upiId ?? "");
  const [upiPayeeName, setUpiPayeeName] = useState(settings.upiPayeeName ?? "");
  const [upiLockAmount, setUpiLockAmount] = useState(Boolean(settings.upiLockAmount));
  const [upiError, setUpiError] = useState("");
  const [previewQrSvg, setPreviewQrSvg] = useState("");
  const [savedNotice, setSavedNotice] = useState(false);

  // Keep form fields synced when settings hydrate from localStorage / Supabase Realtime (without wiping unsaved edits)
  useEffect(() => {
    if (settingsDirty) return;
    const id = setTimeout(() => {
      setRestName(settings.name);
      setAddress(settings.address);
      setPhone(settings.phone);
      setGstin(settings.gstin);
      setFssai(settings.fssai);
      setGstPercent(String(settings.gstPercent));
      setUpiId(settings.upiId ?? "");
      setUpiPayeeName(settings.upiPayeeName ?? "");
      setUpiLockAmount(Boolean(settings.upiLockAmount));
    }, 0);
    return () => clearTimeout(id);
  }, [settings, settingsDirty]);

  // Allow deep-linking directly to the Restaurant Bill Settings or Kitchen Stations tab
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const t = params.get("tab");
    if (t !== "settings" && t !== "kitchen") return;
    const id = setTimeout(() => {
      if (t === "settings") setTab("SETTINGS");
      if (t === "kitchen") setTab("KITCHEN");
    }, 0);
    return () => clearTimeout(id);
  }, []);

  const sampleBillTotal = Math.round(160 * (1 + (Number(gstPercent) || 0) / 100));

  useEffect(() => {
    let cancelled = false;
    if (!isValidUpiId(upiId)) {
      const id = setTimeout(() => {
        if (!cancelled) setPreviewQrSvg("");
      }, 0);
      return () => {
        cancelled = true;
        clearTimeout(id);
      };
    }
    const uri = buildUpiPaymentUri({
      upiId,
      payeeName: upiPayeeName.trim() || restName.trim() || "Ponnusami Restaurant",
      amount: sampleBillTotal,
      lockAmount: upiLockAmount,
    });
    generateUpiQrSvg(uri, 140)
      .then((svg) => {
        if (!cancelled) setPreviewQrSvg(svg);
      })
      .catch(() => {
        if (!cancelled) setPreviewQrSvg("");
      });
    return () => {
      cancelled = true;
    };
  }, [upiId, upiPayeeName, restName, sampleBillTotal, upiLockAmount]);

  async function handleAddStaff(e: React.FormEvent) {
    e.preventDefault();
    if (savingStaff) return;
    setSavingStaff(true);
    setStaffError("");
    try {
      const res = await addStaff({ name, role, pin, active: true }, adminConfirmPin || undefined);
      if (!res.ok) {
        setStaffError(res.error ?? "Could not add staff.");
        return;
      }
      setName("");
      setPin("");
      setAdminConfirmPin("");
      setRole("WAITER");
      setStaffError("");
      setShowAddStaffModal(false);
    } finally {
      setSavingStaff(false);
    }
  }

  function openEdit(s: Staff) {
    setEditing(s);
    setEditName(s.name);
    setEditRole(s.role);
    setEditPin("");
    setEditAdminPin("");
    setEditError("");
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing || savingStaff) return;
    setSavingStaff(true);
    setEditError("");
    try {
      const patch: Partial<Omit<Staff, "id">> = { name: editName, role: editRole };
      if (editPin.trim()) patch.pin = editPin.trim();
      const res = await updateStaff(editing.id, patch, editAdminPin || undefined);
      if (!res.ok) {
        setEditError(res.error ?? "Could not update staff.");
        return;
      }
      setEditing(null);
    } finally {
      setSavingStaff(false);
    }
  }

  function toggleActive(s: Staff) {
    setTogglingStaff(s);
    setToggleAdminPin("");
    setToggleError("");
  }

  async function confirmToggleActive(e: React.FormEvent) {
    e.preventDefault();
    if (!togglingStaff || savingStaff) return;
    setSavingStaff(true);
    setToggleError("");
    try {
      const res = await updateStaff(
        togglingStaff.id,
        { active: !togglingStaff.active },
        toggleAdminPin || undefined
      );
      if (!res.ok) {
        setToggleError(res.error ?? "Cannot update status.");
        return;
      }
      setTogglingStaff(null);
      setToggleAdminPin("");
    } finally {
      setSavingStaff(false);
    }
  }

  function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    const trimmedUpi = upiId.trim().toLowerCase();
    if (trimmedUpi && !isValidUpiId(trimmedUpi)) {
      setUpiError("Enter a valid UPI ID (e.g. ponnusami@okaxis or 9876543210@ybl).");
      return;
    }
    setUpiError("");
    setUpiId(trimmedUpi);
    updateSettings({
      name: restName.trim() || "Ponnusami Restaurant",
      address: address.trim(),
      phone: phone.trim(),
      gstin: gstin.trim(),
      fssai: fssai.trim(),
      gstPercent: Math.min(28, Math.max(0, Number(gstPercent) || 0)),
      upiId: trimmedUpi,
      upiPayeeName: upiPayeeName.trim(),
      upiLockAmount,
    });
    setSettingsDirty(false);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
  }

  return (
    <AppShell requiredPerm="MANAGE_STAFF">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="text-2xl font-extrabold text-zinc-900 dark:text-zinc-50">Staff PINs &amp; Bill Settings</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Manage staff access PINs and update the restaurant details printed on every 80mm bill.
          </p>
        </div>
        {tab === "STAFF" && (
          <button
            type="button"
            onClick={() => {
              setStaffError("");
              setShowAddStaffModal(true);
            }}
            className="min-h-11 px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 active:scale-[0.98] text-white text-xs sm:text-sm font-bold flex items-center gap-1.5 shadow-xs transition-all"
          >
            <PlusIcon size={15} />
            <span>Add Staff Member</span>
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 mb-5">
        <button
          type="button"
          onClick={() => setTab("STAFF")}
          className={`px-4 py-2 min-h-11 rounded-xl text-sm font-bold flex items-center gap-1.5 ${
            tab === "STAFF" ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 shadow-sm" : "bg-white dark:bg-[#181a20] border border-zinc-200/80 dark:border-white/10 text-zinc-700 dark:text-zinc-200"
          }`}
        >
          <ShieldUserIcon size={16} />
          <span>Staff &amp; PINs ({staff.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setTab("SETTINGS")}
          className={`px-4 py-2 min-h-11 rounded-xl text-sm font-bold flex items-center gap-1.5 ${
            tab === "SETTINGS" ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 shadow-sm" : "bg-white dark:bg-[#181a20] border border-zinc-200/80 dark:border-white/10 text-zinc-700 dark:text-zinc-200"
          }`}
        >
          <StoreIcon size={16} />
          <span>Restaurant Bill Details</span>
        </button>
        <button
          type="button"
          onClick={() => setTab("KITCHEN")}
          className={`px-4 py-2 min-h-11 rounded-xl text-sm font-bold flex items-center gap-1.5 ${
            tab === "KITCHEN" ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 shadow-sm" : "bg-white dark:bg-[#181a20] border border-zinc-200/80 dark:border-white/10 text-zinc-700 dark:text-zinc-200"
          }`}
        >
          <ChefHatIcon size={16} />
          <span>Kitchen Stations</span>
          <span
            className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded-full ${
              multiStationEnabled
                ? "bg-emerald-600 text-white"
                : "bg-zinc-200 dark:bg-white/15 text-zinc-700 dark:text-zinc-200"
            }`}
          >
            {multiStationEnabled ? "Multi" : "Single"}
          </span>
        </button>
      </div>

      {/* TAB 1: STAFF & PINS */}
      {tab === "STAFF" && (
        <div className="space-y-5">
          {/* Production Default-PIN Security Warning */}
          {staff.some((s) => s.active && s.isDemoPin) && (
            <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-500/30 text-amber-950 dark:text-amber-200 text-xs flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-extrabold">Security Notice:</span> One or more active staff accounts still use a starter demo PIN (1111–5555). Tap <span className="font-bold">Edit</span> to set unique real 4-digit PINs before production service.
              </div>
            </div>
          )}

          {/* Add Staff Modal */}
          <Modal
            open={showAddStaffModal}
            onClose={() => setShowAddStaffModal(false)}
            title="Add Staff Member"
            description="Create a staff account with a unique 4-digit login PIN."
            size="sm"
          >
            <form onSubmit={handleAddStaff} autoComplete="off" className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Staff Name</label>
                <input
                  type="text"
                  name="pos_staff_name"
                  autoComplete="off"
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Karthik"
                  className={modalInput}
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Role</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as Role)}
                  className={modalInput}
                >
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABEL[r]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">New 4-Digit PIN</label>
                  <input
                    type="password"
                    name="pos_new_staff_pin"
                    autoComplete="new-password"
                    inputMode="numeric"
                    maxLength={4}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                    placeholder="••••"
                    className={modalInput}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Owner PIN (cloud)</label>
                  <input
                    type="password"
                    name="pos_owner_confirm_pin"
                    autoComplete="new-password"
                    inputMode="numeric"
                    maxLength={4}
                    value={adminConfirmPin}
                    onChange={(e) => setAdminConfirmPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                    placeholder="Confirm PIN"
                    className={modalInput}
                  />
                </div>
              </div>
              {staffError && <p className="text-xs font-semibold text-red-600 dark:text-red-400">{staffError}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowAddStaffModal(false)} className={modalBtnSecondary}>
                  Cancel
                </button>
                <button type="submit" className={modalBtnPrimary}>
                  + Add Staff
                </button>
              </div>
            </form>
          </Modal>

          {/* Staff List */}
          <section className="bg-white dark:bg-[#181a20] rounded-2xl border border-zinc-200/80 dark:border-white/10 p-5 shadow-xs">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-50">All Staff Accounts</h2>
              <span className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                PINs are encrypted &amp; hidden for security
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {staff.map((s) => (
                <div
                  key={s.id}
                  className={`p-4 rounded-2xl border flex flex-col justify-between gap-3 ${
                    s.active ? "bg-white dark:bg-[#181a20] border-zinc-200/80 dark:border-white/10" : "bg-zinc-50/90 dark:bg-[#14161b] border-zinc-200/80 dark:border-white/10 opacity-65"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-extrabold text-zinc-900 dark:text-zinc-50">{s.name}</div>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">{ROLE_LABEL[s.role]}</div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {s.isDemoPin && s.active && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 text-[10px] font-extrabold uppercase">
                          Demo PIN
                        </span>
                      )}
                      <span className="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-white/10 text-zinc-900 dark:text-zinc-50 text-xs font-extrabold tracking-widest">
                        ••••
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-zinc-100 dark:border-white/10">
                    <button
                      type="button"
                      onClick={() => openEdit(s)}
                      className="px-3 py-1.5 min-h-9 rounded-lg bg-zinc-100 dark:bg-white/10 hover:bg-zinc-200 dark:hover:bg-white/15 text-xs font-bold text-zinc-800 dark:text-zinc-100"
                    >
                      Edit / Rotate PIN
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleActive(s)}
                      className={`px-3 py-1.5 min-h-9 rounded-lg text-xs font-bold ml-auto ${
                        s.active
                          ? "bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-200 dark:hover:bg-emerald-500/30"
                          : "bg-zinc-200 dark:bg-white/15 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-300 dark:hover:bg-white/25"
                      }`}
                    >
                      {s.active ? "Active" : "Inactive"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: RESTAURANT BILL SETTINGS */}
      {tab === "SETTINGS" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form
            onSubmit={saveSettings}
            onChange={() => setSettingsDirty(true)}
            className="lg:col-span-7 bg-white dark:bg-[#181a20] rounded-2xl border border-zinc-200/80 dark:border-white/10 p-6 shadow-xs space-y-4"
          >
            <h2 className="text-base font-extrabold text-zinc-900 dark:text-zinc-50">Bill Header &amp; Tax Details</h2>

            <div>
              <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Restaurant Name</label>
              <input
                type="text"
                value={restName}
                onChange={(e) => setRestName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-300 dark:border-white/15 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Address</label>
              <textarea
                rows={2}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-300 dark:border-white/15 text-sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Phone Number</label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-300 dark:border-white/15 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">GST % (Split CGST + SGST)</label>
                <input
                  type="number"
                  min={0}
                  max={28}
                  step="0.5"
                  value={gstPercent}
                  onChange={(e) => setGstPercent(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-300 dark:border-white/15 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">GSTIN</label>
                <input
                  type="text"
                  value={gstin}
                  onChange={(e) => setGstin(e.target.value)}
                  placeholder="33XXXXX0000X1Z5"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-300 dark:border-white/15 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">FSSAI License No.</label>
                <input
                  type="text"
                  value={fssai}
                  onChange={(e) => setFssai(e.target.value)}
                  placeholder="124XXXXXXXXXXX"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-300 dark:border-white/15 text-sm"
                />
              </div>
            </div>

            {/* Dynamic UPI QR Settings */}
            <div className="pt-3 border-t border-zinc-200/80 dark:border-white/10 space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                <QrCodeIcon size={14} />
                <span>Dynamic UPI QR Code (Checkout &amp; 80mm Bills)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">
                    Restaurant UPI ID (VPA)
                  </label>
                  <input
                    type="text"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    value={upiId}
                    onChange={(e) => {
                      setUpiId(e.target.value);
                      if (upiError) setUpiError("");
                    }}
                    placeholder="ponnusami@okaxis"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-300 dark:border-white/15 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">
                    UPI Payee Name (Optional)
                  </label>
                  <input
                    type="text"
                    value={upiPayeeName}
                    onChange={(e) => setUpiPayeeName(e.target.value)}
                    placeholder={restName || "Ponnusami Restaurant"}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-300 dark:border-white/15 text-sm"
                  />
                </div>
              </div>
              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-zinc-50 dark:bg-white/5 border border-zinc-200/80 dark:border-white/10 cursor-pointer">
                <input
                  type="checkbox"
                  checked={upiLockAmount}
                  onChange={(e) => setUpiLockAmount(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-zinc-300 text-red-600 focus:ring-red-500"
                />
                <span className="text-xs leading-snug">
                  <span className="font-bold text-zinc-800 dark:text-zinc-100 block">
                    Pre-fill exact amount in QR (Business / Merchant UPI ID only)
                  </span>
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Leave OFF for personal UPI accounts so BHIM, PhonePe, Paytm, and GPay all accept the QR. Turn ON once you use a Business/Merchant UPI ID.
                  </span>
                </span>
              </label>
              {upiError && <p className="text-xs font-semibold text-red-600 dark:text-red-400">{upiError}</p>}
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 shadow-xs transition-all active:scale-[0.98] text-white text-sm font-bold"
              >
                Save Bill Settings
              </button>
              {savedNotice && (
                <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                  <CheckIcon size={14} /> Saved!
                </span>
              )}
            </div>
          </form>

          {/* Live 80mm Receipt Header Preview */}
          <div className="lg:col-span-5 bg-white dark:bg-[#181a20] rounded-2xl border border-zinc-200/80 dark:border-white/10 p-6 shadow-xs">
            <div className="text-xs font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-3">
              80mm Thermal Bill Preview
            </div>
            <div className="max-w-[290px] mx-auto bg-zinc-50/90 dark:bg-[#14161b] border border-dashed border-zinc-300 dark:border-white/15 rounded-xl p-4 font-mono text-xs text-zinc-900 dark:text-zinc-50 space-y-1">
              <div className="text-center font-bold text-sm">{restName || "Ponnusami Restaurant"}</div>
              <div className="text-center text-[11px]">{address || "Address"}</div>
              <div className="text-center text-[11px]">Ph: {phone || "-"}</div>
              <div className="text-center text-[11px]">GSTIN: {gstin || "-"}</div>
              {fssai && <div className="text-center text-[11px]">FSSAI: {fssai}</div>}
              <div className="border-t border-dashed border-slate-400 my-2" />
              <div className="flex justify-between">
                <span>Masala Dosa x2</span>
                <span>160</span>
              </div>
              <div className="border-t border-dashed border-slate-400 my-2" />
              <div className="flex justify-between text-[11px]">
                <span>CGST ({(Number(gstPercent) || 0) / 2}%)</span>
                <span>Rs.{((160 * (Number(gstPercent) || 0)) / 200).toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-[11px]">
                <span>SGST ({(Number(gstPercent) || 0) / 2}%)</span>
                <span>Rs.{((160 * (Number(gstPercent) || 0)) / 200).toFixed(2)}</span>
              </div>
              <div className="flex justify-between font-bold pt-1 border-t border-dashed border-slate-400">
                <span>TOTAL</span>
                <span>Rs.{sampleBillTotal}</span>
              </div>
              {previewQrSvg && (
                <div className="pt-2 mt-2 border-t border-dashed border-slate-400 text-center space-y-1">
                  <div className="text-[11px] font-bold">Scan &amp; Pay Rs.{sampleBillTotal} via UPI</div>
                  <div
                    className="mx-auto w-[124px] h-[124px] bg-white p-1 rounded-lg border border-zinc-200 [&>svg]:w-full [&>svg]:h-full"
                    dangerouslySetInnerHTML={{ __html: previewQrSvg }}
                  />
                  <div className="text-[10px] text-zinc-600 dark:text-zinc-400">{upiId.trim()}</div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: KITCHEN STATIONS & KDS ROUTING */}
      {tab === "KITCHEN" && (
        <div className="space-y-5">
          {/* Kitchen Mode Switcher */}
          <section className="bg-white dark:bg-[#181a20] rounded-2xl border border-zinc-200/80 dark:border-white/10 p-5 shadow-xs space-y-4">
            <div>
              <h2 className="text-base font-extrabold text-zinc-900 dark:text-zinc-50">
                Kitchen KOT Routing Mode
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Choose whether all dishes go to one kitchen screen or split automatically by preparation counter.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => updateSettings({ multiStationKotEnabled: false })}
                className={`text-left p-4 rounded-2xl border-2 transition min-h-12 ${
                  !multiStationEnabled
                    ? "border-red-700 bg-red-50/70 dark:bg-red-500/10"
                    : "border-zinc-200 dark:border-white/10 hover:border-zinc-300 dark:hover:border-white/20"
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-extrabold text-sm text-zinc-900 dark:text-zinc-50">
                    Single Kitchen Mode
                  </span>
                  {!multiStationEnabled && (
                    <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-red-700 text-white">
                      ACTIVE
                    </span>
                  )}
                </div>
                <p className="text-xs text-zinc-600 dark:text-zinc-400">
                  Best for restaurants with 1 kitchen. Every dish on a table goes onto 1 unified KOT screen.
                </p>
              </button>

              <button
                type="button"
                onClick={() =>
                  updateSettings({
                    multiStationKotEnabled: true,
                    kitchenStations: kitchenStations,
                  })
                }
                className={`text-left p-4 rounded-2xl border-2 transition min-h-12 ${
                  multiStationEnabled
                    ? "border-emerald-600 bg-emerald-50/70 dark:bg-emerald-500/10"
                    : "border-zinc-200 dark:border-white/10 hover:border-zinc-300 dark:hover:border-white/20"
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-extrabold text-sm text-zinc-900 dark:text-zinc-50">
                    Multi-Station Kitchen Routing
                  </span>
                  {multiStationEnabled && (
                    <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-600 text-white">
                      ACTIVE
                    </span>
                  )}
                </div>
                <p className="text-xs text-zinc-600 dark:text-zinc-400">
                  Auto-splits orders by counter (e.g. Tiffin &amp; Dosa, Main Kitchen, Beverages, Desserts) so each cook sees only their dishes.
                </p>
              </button>
            </div>
          </section>

          {multiStationEnabled && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Station Manager */}
              <section className="bg-white dark:bg-[#181a20] rounded-2xl border border-zinc-200/80 dark:border-white/10 p-5 shadow-xs space-y-4">
                <div>
                  <h3 className="text-base font-extrabold text-zinc-900 dark:text-zinc-50">
                    Kitchen Stations ({kitchenStations.length})
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Add counters like Biryani Counter, Tandoor / Grill, or Parcel Packing.
                  </p>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const res = addKitchenStation(newStationName, newStationColor);
                    if (!res.ok) {
                      setStationError(res.error ?? "Could not add station.");
                      return;
                    }
                    setNewStationName("");
                    setStationError("");
                  }}
                  className="space-y-2.5"
                >
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newStationName}
                      onChange={(e) => setNewStationName(e.target.value)}
                      placeholder="New station (e.g. Biryani Counter)"
                      className="flex-1 px-3.5 py-2.5 rounded-xl border border-zinc-300 dark:border-white/15 text-sm bg-transparent"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2.5 min-h-11 rounded-xl bg-red-700 hover:bg-red-800 text-white text-sm font-bold flex items-center gap-1.5"
                    >
                      <PlusIcon size={15} />
                      <span>Add</span>
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400">Badge Color:</span>
                    {STATION_COLOR_PRESETS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setNewStationColor(c)}
                        aria-label={`Select color ${c}`}
                        className={`w-6 h-6 rounded-full border-2 transition ${
                          newStationColor === c
                            ? "border-zinc-900 dark:border-white scale-110"
                            : "border-transparent"
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                  {stationError && <p className="text-xs font-semibold text-red-600">{stationError}</p>}
                </form>

                <div className="divide-y divide-zinc-100 dark:divide-white/10">
                  {kitchenStations.map((st) => (
                    <div key={st.id} className="py-3 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-3.5 h-3.5 rounded-full shrink-0"
                          style={{ backgroundColor: st.color }}
                        />
                        <span className="font-bold text-sm text-zinc-900 dark:text-zinc-50 truncate">
                          {st.name}
                        </span>
                        {st.builtIn && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-white/10 text-zinc-600 dark:text-zinc-300 shrink-0">
                            Default Fallback
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingStation(st);
                            setEditStationName(st.name);
                            setEditStationColor(st.color);
                            setEditStationError("");
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-zinc-100 dark:bg-white/10 hover:bg-zinc-200 dark:hover:bg-white/15 text-xs font-bold text-zinc-700 dark:text-zinc-200"
                        >
                          Edit
                        </button>
                        {!st.builtIn && (
                          <button
                            type="button"
                            onClick={() => setDeletingStation(st)}
                            className="px-2.5 py-1.5 rounded-lg bg-red-50 dark:bg-red-500/15 hover:bg-red-100 dark:hover:bg-red-500/25 text-xs font-bold text-red-700 dark:text-red-300"
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Category to Station Mapping */}
              <section className="bg-white dark:bg-[#181a20] rounded-2xl border border-zinc-200/80 dark:border-white/10 p-5 shadow-xs space-y-4">
                <div>
                  <h3 className="text-base font-extrabold text-zinc-900 dark:text-zinc-50">
                    Category Routing
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Choose the default kitchen station for each menu category. Changes apply immediately.
                  </p>
                </div>

                <div className="space-y-2.5">
                  {categories.map((cat) => {
                    const currentStationId = resolveCategoryStationId(cat, kitchenStations);
                    const currentStation = kitchenStations.find((s) => s.id === currentStationId);
                    return (
                      <div
                        key={cat.id}
                        className="flex items-center justify-between gap-3 p-3 rounded-xl bg-zinc-50 dark:bg-[#22252d] border border-zinc-200/70 dark:border-white/10"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: currentStation?.color ?? "#B91C1C" }}
                          />
                          <span className="font-bold text-sm text-zinc-900 dark:text-zinc-50 truncate">
                            {cat.name}
                          </span>
                        </div>
                        <select
                          value={currentStationId}
                          onChange={(e) => updateCategoryStation(cat.id, e.target.value)}
                          className="px-3 py-2 min-h-10 rounded-xl border border-zinc-300 dark:border-white/15 text-xs font-bold bg-white dark:bg-[#181a20] text-zinc-800 dark:text-zinc-100"
                        >
                          {kitchenStations.map((st) => (
                            <option key={st.id} value={st.id}>
                              {st.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>

                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 bg-zinc-50 dark:bg-white/5 rounded-xl p-3 border border-zinc-200/70 dark:border-white/10">
                  Tip: Need to send one specific dish (like Chicken Biryani) to a separate counter? Open{" "}
                  <span className="font-bold text-zinc-700 dark:text-zinc-200">Admin → Menu → Edit Dish</span> to set a dish-level station override.
                </p>
              </section>
            </div>
          )}
        </div>
      )}

      {/* Edit Kitchen Station Modal */}
      {editingStation && (
        <div
          className={OVERLAY_CLASS}
          role="dialog"
          aria-modal="true"
          aria-label="Edit Kitchen Station"
          onClick={() => setEditingStation(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              const res = updateKitchenStation(editingStation.id, {
                name: editStationName,
                color: editStationColor,
              });
              if (!res.ok) {
                setEditStationError(res.error ?? "Could not update station.");
                return;
              }
              setEditingStation(null);
            }}
            className="w-full max-w-sm bg-white dark:bg-[#181a20] border border-zinc-200/80 dark:border-white/10 rounded-3xl p-6 shadow-2xl space-y-3 pos-modal-in"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-zinc-900 dark:text-zinc-50">Edit Kitchen Station</h3>
              <button
                type="button"
                onClick={() => setEditingStation(null)}
                className="w-11 h-11 rounded-full bg-zinc-100 dark:bg-white/10 flex items-center justify-center text-zinc-600 dark:text-zinc-400"
                aria-label="Close"
              >
                <CloseIcon size={16} />
              </button>
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Station Name</label>
              <input
                type="text"
                value={editStationName}
                onChange={(e) => setEditStationName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-white/15 text-sm bg-transparent"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1.5">Badge Color</label>
              <div className="flex flex-wrap gap-2">
                {STATION_COLOR_PRESETS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Select color ${c}`}
                    onClick={() => setEditStationColor(c)}
                    className={`w-8 h-8 rounded-full border-2 transition ${
                      editStationColor === c
                        ? "border-zinc-900 dark:border-white scale-110"
                        : "border-transparent"
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>
            {editStationError && <p className="text-xs font-semibold text-red-600">{editStationError}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingStation(null)}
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

      {/* Edit Staff Modal */}
      {editing && (
        <div
          className={OVERLAY_CLASS}
          role="dialog"
          aria-modal="true"
          aria-label="Edit Staff"
          onClick={() => setEditing(null)}
        >
          <form
            onSubmit={saveEdit}
            autoComplete="off"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-[#181a20] border border-zinc-200/80 dark:border-white/10 rounded-3xl p-6 shadow-2xl space-y-3 pos-modal-in"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-zinc-900 dark:text-zinc-50">Edit Staff</h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="w-11 h-11 rounded-full bg-zinc-100 dark:bg-white/10 flex items-center justify-center text-zinc-600 dark:text-zinc-400"
                aria-label="Close"
              >
                <CloseIcon size={16} />
              </button>
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Name</label>
              <input
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-white/15 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">Role</label>
              <select
                value={editRole}
                onChange={(e) => setEditRole(e.target.value as Role)}
                className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-white/15 text-sm bg-white dark:bg-[#181a20]"
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">
                New 4-Digit PIN <span className="font-normal text-zinc-400">(leave blank to keep current)</span>
              </label>
              <input
                type="password"
                name="pos_edit_staff_pin"
                autoComplete="new-password"
                inputMode="numeric"
                maxLength={4}
                value={editPin}
                onChange={(e) => setEditPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                placeholder="••••"
                className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-white/15 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">
                Owner/Admin PIN <span className="font-normal text-zinc-400">(for cloud sync)</span>
              </label>
              <input
                type="password"
                name="pos_edit_owner_pin"
                autoComplete="new-password"
                inputMode="numeric"
                maxLength={4}
                value={editAdminPin}
                onChange={(e) => setEditAdminPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                placeholder="Confirm Owner PIN"
                className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-white/15 text-sm"
              />
            </div>
            {editError && <p className="text-xs font-semibold text-red-600 dark:text-red-400">{editError}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="min-h-11 px-4 py-2 rounded-xl bg-zinc-100 dark:bg-white/10 text-sm font-bold text-zinc-700 dark:text-zinc-200"
              >
                Cancel
              </button>
              <button type="submit" disabled={savingStaff} className="min-h-11 px-4 py-2 rounded-xl bg-red-700 disabled:opacity-50 text-white text-sm font-bold">
                {savingStaff ? "Saving..." : "Save"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Toggle Staff Active/Inactive Modal */}
      <Modal
        open={togglingStaff !== null}
        onClose={() => setTogglingStaff(null)}
        title={togglingStaff?.active ? "Deactivate Staff Account" : "Reactivate Staff Account"}
        description={
          togglingStaff
            ? `${togglingStaff.active ? "Disable" : "Re-enable"} POS login for ${togglingStaff.name} (${ROLE_LABEL[togglingStaff.role]}).`
            : undefined
        }
        size="sm"
      >
        <form onSubmit={confirmToggleActive} autoComplete="off" className="space-y-3.5">
          <div>
            <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">
              Owner / Admin PIN <span className="font-normal text-zinc-400">(required for cloud sync)</span>
            </label>
            <input
              type="password"
              name="pos_toggle_owner_pin"
              autoComplete="new-password"
              autoFocus
              inputMode="numeric"
              maxLength={4}
              value={toggleAdminPin}
              onChange={(e) => setToggleAdminPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
              placeholder="Confirm 4-digit Owner PIN"
              className={modalInput}
            />
          </div>
          {toggleError && <p className="text-xs font-semibold text-red-600 dark:text-red-400">{toggleError}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setTogglingStaff(null)} className={modalBtnSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={savingStaff} className={modalBtnPrimary}>
              {savingStaff ? "Saving..." : togglingStaff?.active ? "Deactivate" : "Reactivate"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Confirm Delete Kitchen Station Modal */}
      <Modal
        open={deletingStation !== null}
        onClose={() => setDeletingStation(null)}
        title="Delete Kitchen Station"
        description={
          deletingStation
            ? `Remove "${deletingStation.name}"? Mapped categories will fall back to the main kitchen.`
            : undefined
        }
        size="sm"
      >
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={() => setDeletingStation(null)} className={modalBtnSecondary}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              if (!deletingStation) return;
              const res = deleteKitchenStation(deletingStation.id);
              if (!res.ok) setStationError(res.error ?? "Could not delete station.");
              setDeletingStation(null);
            }}
            className={modalBtnPrimary}
          >
            Delete Station
          </button>
        </div>
      </Modal>
    </AppShell>
  );
}
