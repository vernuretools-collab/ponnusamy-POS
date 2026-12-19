"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { AlertTriangleIcon, CheckIcon, CloseIcon, PlusIcon, ReceiptIcon } from "@/components/Icons";
import { ManagerAuthModal } from "@/components/ManagerAuthModal";
import { OVERLAY_CLASS, useEscapeKey } from "@/lib/useEscapeKey";
import {
  buildExpensesCsv,
  EXPENSE_CATEGORY_LABEL,
  EXPENSE_QUICK_PRESETS,
  EXPENSE_SOURCE_LABEL,
  isSameLocalDay,
  summarizeExpenses,
} from "@/lib/expenses";
import { useStore } from "@/lib/store";
import type { Expense, ExpenseCategory, ExpensePaymentSource } from "@/lib/types";

type RangeKey = "TODAY" | "WEEK" | "ALL";

const CATEGORIES: ExpenseCategory[] = [
  "INGREDIENTS",
  "UTILITIES",
  "STAFF_ADVANCE",
  "PACKAGING",
  "MAINTENANCE",
  "OTHER",
];

const SOURCES: ExpensePaymentSource[] = ["CASH", "UPI", "BANK"];

export default function ExpensesPage() {
  const { expenses, settings, addExpense, voidExpense } = useStore();
  const [range, setRange] = useState<RangeKey>("TODAY");
  const [sourceFilter, setSourceFilter] = useState<"ALL" | ExpensePaymentSource>("ALL");
  const [nowMs, setNowMs] = useState<number | null>(null);

  useEffect(() => {
    const id = setTimeout(() => setNowMs(Date.now()), 0);
    return () => clearTimeout(id);
  }, []);

  // Quick-add form
  const [title, setTitle] = useState("");
  const [amountStr, setAmountStr] = useState("");
  const [category, setCategory] = useState<ExpenseCategory>("INGREDIENTS");
  const [paymentSource, setPaymentSource] = useState<ExpensePaymentSource>("CASH");
  const [paidTo, setPaidTo] = useState("");
  const [note, setNote] = useState("");
  const [toast, setToast] = useState<{ text: string; kind: "ok" | "error" } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [activePreset, setActivePreset] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [voidTarget, setVoidTarget] = useState<Expense | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const recordingRef = useRef(false);
  const amountInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEscapeKey(showAddModal, () => setShowAddModal(false));

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  function flash(text: string, kind: "ok" | "error" = "ok") {
    setToast({ text, kind });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 4000);
  }

  const dateFilteredExpenses = useMemo(() => {
    const now = nowMs ? new Date(nowMs) : null;
    const weekStart = now
      ? new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6).getTime()
      : 0;
    return expenses.filter((e) => {
      if (!now || range === "ALL") return true;
      if (range === "TODAY") return isSameLocalDay(e.createdAt, now);
      if (range === "WEEK") return new Date(e.createdAt).getTime() >= weekStart;
      return true;
    });
  }, [expenses, range, nowMs]);

  const sourceCounts = useMemo(() => {
    const counts: Record<"ALL" | ExpensePaymentSource, number> = {
      ALL: dateFilteredExpenses.length,
      CASH: 0,
      UPI: 0,
      BANK: 0,
    };
    for (const e of dateFilteredExpenses) {
      counts[e.paymentSource] = (counts[e.paymentSource] ?? 0) + 1;
    }
    return counts;
  }, [dateFilteredExpenses]);

  const ledgerExpenses = useMemo(() => {
    if (sourceFilter === "ALL") return dateFilteredExpenses;
    return dateFilteredExpenses.filter((e) => e.paymentSource === sourceFilter);
  }, [dateFilteredExpenses, sourceFilter]);

  const summary = useMemo(() => summarizeExpenses(dateFilteredExpenses), [dateFilteredExpenses]);

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (recordingRef.current) return;
    setFormError(null);
    recordingRef.current = true;
    setIsRecording(true);
    try {
      const res = addExpense({
        title,
        category,
        amount: Number(amountStr),
        paymentSource,
        paidTo,
        note,
      });
      if (!res.ok) {
        const msg = res.error ?? "Could not record expense";
        setFormError(msg);
        flash(msg, "error");
        return;
      }
      if (sourceFilter !== "ALL" && sourceFilter !== paymentSource) {
        setSourceFilter("ALL");
      }
      setTitle("");
      setAmountStr("");
      setPaidTo("");
      setNote("");
      setActivePreset(null);
      setShowAddModal(false);
      flash(
        `Recorded ₹${res.expense?.amount} (${EXPENSE_SOURCE_LABEL[paymentSource]})`,
        "ok"
      );
    } finally {
      setTimeout(() => {
        recordingRef.current = false;
        setIsRecording(false);
      }, 500);
    }
  }

  function handleExportCsv() {
    const csv = buildExpensesCsv(ledgerExpenses);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const slug = (settings.name || "pos").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "pos";
    a.download = `${slug}-expenses-${range.toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <AppShell requiredPerm="EXPENSES">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl sm:text-[26px] font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50">
            Daily Expenses &amp; Petty Cash
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
            Log cash drawer payouts (milk, vegetables, gas, staff advances) so your Day-End Z-Report reconciles cleanly.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex bg-white/90 dark:bg-[#181a20] p-1 rounded-2xl border border-zinc-200/80 dark:border-white/10 shadow-2xs gap-1">
            {(["TODAY", "WEEK", "ALL"] as RangeKey[]).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                  range === r
                    ? "bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 shadow-xs"
                    : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
                }`}
              >
                {r === "TODAY" ? "Today" : r === "WEEK" ? "Last 7 Days" : "All Time"}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={ledgerExpenses.length === 0}
            onClick={handleExportCsv}
            className="min-h-11 px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#181a20] border border-zinc-200/90 dark:border-white/10 hover:bg-zinc-50 dark:hover:bg-white/10 disabled:opacity-40 text-xs font-bold text-zinc-800 dark:text-zinc-100 shadow-2xs transition-all"
          >
            Export CSV
          </button>

          <button
            type="button"
            onClick={() => {
              setFormError(null);
              setShowAddModal(true);
            }}
            className="min-h-11 px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 active:scale-[0.98] text-white text-xs sm:text-sm font-bold flex items-center gap-1.5 shadow-xs transition-all"
          >
            <PlusIcon size={15} />
            <span>Log Payout</span>
          </button>
        </div>
      </div>

      {toast && (
        <div
          role="status"
          className={`fixed bottom-24 md:bottom-5 right-5 z-50 max-w-sm px-4 py-3 rounded-2xl text-xs font-bold flex items-center gap-2 shadow-xl ${
            toast.kind === "error"
              ? "bg-red-600 text-white"
              : "bg-zinc-900 dark:bg-emerald-600 text-white"
          }`}
        >
          {toast.kind === "error" ? <AlertTriangleIcon size={15} /> : <CheckIcon size={15} />}
          <span>{toast.text}</span>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 mb-6">
        <div className="pos-card rounded-2xl p-4">
          <div className="text-xs font-bold text-zinc-500 dark:text-zinc-400">Cash Drawer Payouts</div>
          <div className="text-2xl font-extrabold text-red-700 dark:text-red-400 mt-1 tabular-nums">
            ₹{summary.cashDrawerTotal}
          </div>
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
            Automatically subtracted in Day-End Z-Report
          </div>
        </div>
        <div className="pos-card rounded-2xl p-4">
          <div className="text-xs font-bold text-zinc-500 dark:text-zinc-400">UPI / Bank Payouts</div>
          <div className="text-2xl font-extrabold text-zinc-900 dark:text-zinc-50 mt-1 tabular-nums">
            ₹{summary.nonCashTotal}
          </div>
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums">
            UPI ₹{summary.upiTotal} · Bank ₹{summary.bankTotal}
          </div>
        </div>
        <div className="pos-card rounded-2xl p-4">
          <div className="text-xs font-bold text-zinc-500 dark:text-zinc-400">Total Active Expenses</div>
          <div className="text-2xl font-extrabold text-zinc-900 dark:text-zinc-50 mt-1 tabular-nums">
            ₹{summary.grandTotal}
          </div>
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums">
            {summary.count} active payout{summary.count === 1 ? "" : "s"}
          </div>
        </div>
      </div>

      {/* Full-Width Ledger History & Category Split */}
      <div className="space-y-4">
        <section className="space-y-4">
          {/* Category Breakdown */}
          {summary.grandTotal > 0 && (
            <div className="pos-card rounded-3xl p-5 space-y-3">
              <h3 className="text-sm font-extrabold text-zinc-900 dark:text-zinc-50">Category Breakdown</h3>
              <div className="space-y-2">
                {CATEGORIES.filter((c) => summary.byCategory[c] > 0).map((c) => {
                  const val = summary.byCategory[c];
                  const pct = Math.round((val / summary.grandTotal) * 100);
                  return (
                    <div key={c} className="space-y-1">
                      <div className="flex justify-between text-xs font-semibold">
                        <span className="text-zinc-700 dark:text-zinc-300">{EXPENSE_CATEGORY_LABEL[c]}</span>
                        <span className="text-zinc-900 dark:text-zinc-50 tabular-nums">
                          ₹{val} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-zinc-100 dark:bg-white/10 overflow-hidden">
                        <div className="h-full rounded-full bg-red-600" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Expense Entries List */}
          <div className="pos-card rounded-3xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-zinc-200/80 dark:border-white/10 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-zinc-900 dark:text-zinc-50">
                Payout Ledger ({ledgerExpenses.length})
              </h3>
              <div className="flex flex-wrap gap-1">
                {(["ALL", "CASH", "UPI", "BANK"] as const).map((src) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setSourceFilter(src)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all tabular-nums ${
                      sourceFilter === src
                        ? "bg-zinc-900 dark:bg-white text-white dark:text-zinc-900"
                        : "bg-zinc-100 dark:bg-white/10 text-zinc-600 dark:text-zinc-300"
                    }`}
                  >
                    {src === "ALL" ? "All" : EXPENSE_SOURCE_LABEL[src]} ({sourceCounts[src]})
                  </button>
                ))}
              </div>
            </div>

            {ledgerExpenses.length === 0 ? (
              <div className="p-10 text-center space-y-2.5">
                <div className="text-sm text-zinc-400 font-medium">
                  {sourceFilter !== "ALL" && dateFilteredExpenses.length > 0
                    ? `No ${EXPENSE_SOURCE_LABEL[sourceFilter]} payouts recorded for this period. ${dateFilteredExpenses.length} payout${dateFilteredExpenses.length === 1 ? "" : "s"} exist under other sources.`
                    : "No expenses recorded for this period yet."}
                </div>
                {sourceFilter !== "ALL" && dateFilteredExpenses.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setSourceFilter("ALL")}
                    className="inline-flex items-center px-3.5 py-1.5 rounded-xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 text-xs font-bold shadow-xs hover:opacity-90 transition-opacity"
                  >
                    Show All Sources ({dateFilteredExpenses.length})
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setFormError(null);
                      setShowAddModal(true);
                    }}
                    className="inline-flex items-center gap-1.5 min-h-11 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 active:scale-[0.98] text-white text-xs font-bold shadow-xs transition-all"
                  >
                    <PlusIcon size={14} />
                    <span>Log Daily Payout</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-zinc-100 dark:divide-white/10">
                {ledgerExpenses.map((exp) => (
                  <div
                    key={exp.id}
                    className={`p-4 flex items-start justify-between gap-3 ${exp.voided ? "opacity-60 bg-zinc-50/70 dark:bg-white/[0.02]" : ""}`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`font-bold text-sm ${
                            exp.voided
                              ? "line-through text-zinc-500"
                              : "text-zinc-900 dark:text-zinc-50"
                          }`}
                        >
                          {exp.title}
                        </span>
                        <span
                          className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md ${
                            exp.paymentSource === "CASH"
                              ? "bg-amber-100 dark:bg-amber-500/20 text-amber-900 dark:text-amber-200"
                              : "bg-sky-100 dark:bg-sky-500/20 text-sky-800 dark:text-sky-200"
                          }`}
                        >
                          {EXPENSE_SOURCE_LABEL[exp.paymentSource]}
                        </span>
                        {exp.voided && (
                          <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-red-100 dark:bg-red-500/20 text-red-700 dark:text-red-300">
                            VOIDED
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        {EXPENSE_CATEGORY_LABEL[exp.category]}
                        {exp.paidTo ? ` · Paid to ${exp.paidTo}` : ""}
                        {" · "}By {exp.recordedBy} ·{" "}
                        {new Date(exp.createdAt).toLocaleString("en-IN", {
                          day: "2-digit",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </div>
                      {exp.note && (
                        <div className="text-[11px] text-zinc-600 dark:text-zinc-300">
                          Note: {exp.note}
                        </div>
                      )}
                      {exp.voided && exp.voidReason && (
                        <div className="text-[11px] font-semibold text-red-600 dark:text-red-400">
                          Voided by {exp.voidedBy}: {exp.voidReason}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      <span
                        className={`text-base font-extrabold tabular-nums ${
                          exp.voided
                            ? "line-through text-zinc-400"
                            : "text-zinc-900 dark:text-zinc-50"
                        }`}
                      >
                        ₹{exp.amount}
                      </span>
                      {!exp.voided && (
                        <button
                          type="button"
                          onClick={() => setVoidTarget(exp)}
                          className="px-2.5 py-1 rounded-lg bg-red-50 dark:bg-red-500/15 hover:bg-red-100 dark:hover:bg-red-500/25 text-[11px] font-bold text-red-700 dark:text-red-300 transition-colors"
                        >
                          Void
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Log Daily Payout Modal */}
      {showAddModal && (
        <div
          className={OVERLAY_CLASS}
          role="dialog"
          aria-modal="true"
          aria-labelledby="log-payout-modal-title"
          onClick={() => setShowAddModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white dark:bg-[#181a20] border border-zinc-200/80 dark:border-white/10 rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4 pos-modal-in"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-400 flex items-center justify-center shrink-0">
                  <ReceiptIcon size={18} />
                </div>
                <div>
                  <h2 id="log-payout-modal-title" className="text-base font-extrabold text-zinc-900 dark:text-zinc-50">
                    Log Daily Payout
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">Tap a preset or enter custom details</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="w-11 h-11 rounded-full bg-zinc-100 dark:bg-white/10 hover:bg-zinc-200/70 dark:hover:bg-white/15 flex items-center justify-center text-zinc-600 dark:text-zinc-300 transition-colors"
                aria-label="Close"
              >
                <CloseIcon size={16} />
              </button>
            </div>

            {/* 1-Tap Restaurant Presets */}
            <div className="flex flex-wrap gap-1.5">
              {EXPENSE_QUICK_PRESETS.map((p) => {
                const isSelected = activePreset === p.label;
                return (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setTitle(p.title);
                      setCategory(p.category);
                      setPaymentSource(p.defaultSource);
                      setActivePreset(p.label);
                      setFormError(null);
                      setTimeout(() => amountInputRef.current?.focus(), 0);
                    }}
                    className={`min-h-9 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                      isSelected
                        ? "bg-red-600 text-white shadow-xs"
                        : "bg-zinc-100 dark:bg-white/10 hover:bg-red-50 dark:hover:bg-red-500/20 hover:text-red-700 dark:hover:text-red-300 text-zinc-700 dark:text-zinc-200"
                    }`}
                  >
                    + {p.label}
                  </button>
                );
              })}
            </div>

            <form onSubmit={handleAdd} noValidate className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">
                  Expense Description
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    setActivePreset(null);
                    if (formError) setFormError(null);
                  }}
                  placeholder="e.g., Morning Milk & Curd"
                  className="w-full min-h-11 px-3.5 rounded-xl border border-zinc-300 dark:border-white/15 bg-white dark:bg-[#14161b] text-sm focus:outline-none focus:border-red-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">
                    Amount (₹)
                  </label>
                  <input
                    ref={amountInputRef}
                    type="number"
                    min={1}
                    inputMode="numeric"
                    value={amountStr}
                    onChange={(e) => {
                      setAmountStr(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    placeholder="e.g., 450"
                    className="w-full min-h-11 px-3.5 rounded-xl border border-zinc-300 dark:border-white/15 bg-white dark:bg-[#14161b] text-sm font-bold tabular-nums focus:outline-none focus:border-red-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                    className="w-full min-h-11 px-3 rounded-xl border border-zinc-300 dark:border-white/15 bg-white dark:bg-[#14161b] text-xs font-bold"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {EXPENSE_CATEGORY_LABEL[c]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1.5">
                  Paid From
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {SOURCES.map((src) => (
                    <button
                      key={src}
                      type="button"
                      onClick={() => setPaymentSource(src)}
                      className={`min-h-11 px-2 rounded-xl border text-xs font-extrabold transition-all ${
                        paymentSource === src
                          ? "bg-red-600 border-red-600 text-white shadow-xs"
                          : "bg-zinc-50 dark:bg-white/5 border-zinc-200 dark:border-white/10 text-zinc-700 dark:text-zinc-300"
                      }`}
                    >
                      {EXPENSE_SOURCE_LABEL[src]}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">
                    Paid To (Optional)
                  </label>
                  <input
                    type="text"
                    value={paidTo}
                    onChange={(e) => setPaidTo(e.target.value)}
                    placeholder="Vendor or staff name"
                    className="w-full min-h-11 px-3 rounded-xl border border-zinc-300 dark:border-white/15 bg-white dark:bg-[#14161b] text-xs focus:outline-none focus:border-red-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1">
                    Bill / Note (Optional)
                  </label>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Receipt # or remarks"
                    className="w-full min-h-11 px-3 rounded-xl border border-zinc-300 dark:border-white/15 bg-white dark:bg-[#14161b] text-xs focus:outline-none focus:border-red-600"
                  />
                </div>
              </div>

              {formError && (
                <div
                  role="alert"
                  className="px-3.5 py-2.5 rounded-xl bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-500/30 text-xs font-bold text-red-700 dark:text-red-300 flex items-center gap-2"
                >
                  <AlertTriangleIcon size={14} />
                  <span>{formError}</span>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="min-h-11 px-4 rounded-xl bg-zinc-100 dark:bg-white/10 hover:bg-zinc-200/70 dark:hover:bg-white/15 text-zinc-700 dark:text-zinc-200 font-bold text-sm transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isRecording}
                  className="flex-1 sm:flex-none min-h-11 px-5 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 active:scale-[0.98] text-white font-extrabold text-sm flex items-center justify-center gap-1.5 shadow-sm transition-all"
                >
                  <PlusIcon size={16} />
                  <span>{isRecording ? "Recording..." : "Record Expense"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manager PIN Void Expense Modal */}
      {voidTarget && (
        <ManagerAuthModal
          title="Void Expense Entry"
          subtitle={`${EXPENSE_SOURCE_LABEL[voidTarget.paymentSource]} · ${EXPENSE_CATEGORY_LABEL[voidTarget.category]}`}
          impactLabel={`Void "${voidTarget.title}" (₹${voidTarget.amount}) and record in Audit Log`}
          quickReasons={[
            "Duplicate entry",
            "Wrong amount entered",
            "Paid via owner UPI instead of cash",
            "Purchase cancelled",
          ]}
          confirmLabel="Approve & Void Expense"
          onConfirm={(reason, pin) => {
            const res = voidExpense(voidTarget.id, reason, pin);
            if (res.ok) {
              flash(`Voided "${voidTarget.title}" (approved by ${res.approvedBy})`, "ok");
            }
            return res;
          }}
          onClose={() => setVoidTarget(null)}
        />
      )}
    </AppShell>
  );
}
