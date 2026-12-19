"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangleIcon, CheckIcon, CloseIcon, PrinterIcon, ReceiptIcon } from "@/components/Icons";
import { calcExpectedCashInDrawer, isSameLocalDay } from "@/lib/expenses";
import { escapeHtml, printThermalHtml } from "@/lib/print";
import { getSupabaseClient } from "@/lib/supabase";
import type { Bill, Expense, Order, OrderChannel, PaymentMethod, RestaurantSettings } from "@/lib/types";
import { OVERLAY_CLASS, useEscapeKey } from "@/lib/useEscapeKey";

interface ZReportRecord {
  id: string;
  closedAt: string;
  closedBy: string;
  totalBills: number;
  grossSubtotal?: number;
  totalRevenue: number;
  cashSales: number;
  upiSales: number;
  cardSales: number;
  channelTotals?: Record<OrderChannel, number>;
  totalGst: number;
  totalDiscount: number;
  voidedBillsCount?: number;
  voidedBillsTotal?: number;
  openingFloat: number;
  cashPayouts?: number;
  expectedCash: number;
  countedCash: number;
  variance: number;
  note?: string;
}

const Z_HISTORY_KEY = "ponnusami-pos:z-reports:v1";
const FLOAT_KEY = "ponnusami-pos:last-float";

function readInitialFloat(): string {
  try {
    return localStorage.getItem(FLOAT_KEY) || "1000";
  } catch {
    return "1000";
  }
}

function readInitialHistory(): ZReportRecord[] {
  try {
    const raw = localStorage.getItem(Z_HISTORY_KEY);
    return raw ? (JSON.parse(raw) as ZReportRecord[]) : [];
  } catch {
    return [];
  }
}

function createZReportId(): string {
  return `z-${Date.now().toString(36)}`;
}

interface ZReportModalProps {
  open: boolean;
  bills: Bill[];
  orders?: Order[];
  expenses?: Expense[];
  settings: RestaurantSettings;
  staffName: string;
  onClose: () => void;
}

export function ZReportModal(props: ZReportModalProps) {
  if (!props.open) return null;
  return <ZReportModalInner {...props} />;
}

function ZReportModalInner({ bills, orders = [], expenses = [], settings, staffName, onClose }: ZReportModalProps) {
  const [openingFloatStr, setOpeningFloatStr] = useState(readInitialFloat);
  const [countedCashStr, setCountedCashStr] = useState("");
  const [note, setNote] = useState("");
  const [history, setHistory] = useState<ZReportRecord[]>(readInitialHistory);
  const [savedRecord, setSavedRecord] = useState<ZReportRecord | null>(null);
  const [countError, setCountError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [cloudSyncNote, setCloudSyncNote] = useState<string | null>(null);
  const savingRef = useRef(false);
  useEscapeKey(true, onClose);

  // Hydrate Z-Report history via authenticated server API (merging with any offline local records)
  useEffect(() => {
    let active = true;
    const client = getSupabaseClient();
    if (!client) return;
    void (async () => {
      try {
        const res = await fetch("/api/pos/z-reports", { credentials: "same-origin" });
        if (!active || !res.ok) return;
        const json = (await res.json()) as { ok?: boolean; data?: Record<string, unknown>[] };
        const data = json?.data;
        if (!active || !Array.isArray(data)) return;
        const remote: ZReportRecord[] = data.map((row: Record<string, unknown>) => ({
          id: String(row.id),
          closedAt: String(row.closed_at),
          closedBy: String(row.closed_by ?? "Manager"),
          totalBills: Number(row.total_bills ?? 0),
          grossSubtotal: row.gross_subtotal != null ? Number(row.gross_subtotal) : undefined,
          totalRevenue: Number(row.total_revenue ?? 0),
          cashSales: Number(row.cash_sales ?? 0),
          upiSales: Number(row.upi_sales ?? 0),
          cardSales: Number(row.card_sales ?? 0),
          channelTotals: row.channel_totals as Record<OrderChannel, number> | undefined,
          totalGst: Number(row.total_gst ?? 0),
          totalDiscount: Number(row.total_discount ?? 0),
          voidedBillsCount: row.voided_bills_count != null ? Number(row.voided_bills_count) : undefined,
          voidedBillsTotal: row.voided_bills_total != null ? Number(row.voided_bills_total) : undefined,
          openingFloat: Number(row.opening_float ?? 0),
          cashPayouts: row.cash_payouts != null ? Number(row.cash_payouts) : undefined,
          expectedCash: Number(row.expected_cash ?? 0),
          countedCash: Number(row.counted_cash ?? 0),
          variance: Number(row.variance ?? 0),
          note: row.note ? String(row.note) : undefined,
        }));
        setHistory((prev) => {
          const byId = new Map<string, ZReportRecord>();
          for (const r of remote) byId.set(r.id, r);
          for (const l of prev) if (!byId.has(l.id)) byId.set(l.id, l);
          const merged = [...byId.values()]
            .sort((a, b) => new Date(b.closedAt).getTime() - new Date(a.closedAt).getTime())
            .slice(0, 30);
          try {
            localStorage.setItem(Z_HISTORY_KEY, JSON.stringify(merged));
          } catch {
            /* ignore */
          }
          return merged;
        });
      } catch {
        /* stay on local cache offline */
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const today = new Date();
  const todayAllBills = bills.filter((b) => isSameLocalDay(b.paidAt, today));
  const todayBills = todayAllBills.filter((b) => !b.voided);
  const todayVoidedBills = todayAllBills.filter((b) => b.voided);
  const voidedBillsCount = todayVoidedBills.length;
  const voidedBillsTotal = todayVoidedBills.reduce((s, b) => s + b.total, 0);
  const openOrders = orders.filter((o) => o.status === "OPEN" || o.status === "BILLED");

  const totalBills = todayBills.length;
  const grossSubtotal = todayBills.reduce((s, b) => s + b.subtotal, 0);
  const totalDiscount = todayBills.reduce((s, b) => s + b.discountAmount, 0);
  const totalGst = Number(todayBills.reduce((s, b) => s + b.cgst + b.sgst, 0).toFixed(2));
  const totalRevenue = todayBills.reduce((s, b) => s + b.total, 0);

  const payTotals: Record<PaymentMethod, number> = { CASH: 0, UPI: 0, CARD: 0 };
  for (const b of todayBills) {
    if (b.paymentSplit) {
      for (const [m, amt] of Object.entries(b.paymentSplit) as [PaymentMethod, number][]) {
        if (amt > 0 && payTotals[m] !== undefined) payTotals[m] += amt;
      }
    } else {
      payTotals[b.paymentMethod] += b.total;
    }
  }

  const channelTotals: Record<OrderChannel, number> = {
    DINE_IN: 0,
    TAKEAWAY: 0,
    SWIGGY: 0,
    ZOMATO: 0,
  };
  for (const b of todayBills) {
    channelTotals[b.channel] += b.total;
  }

  const todayExpenses = expenses.filter((e) => !e.voided && isSameLocalDay(e.createdAt, today));
  const drawerCalc = calcExpectedCashInDrawer(Number(openingFloatStr) || 0, payTotals.CASH, todayExpenses);
  const openingFloat = drawerCalc.openingFloat;
  const cashPayouts = drawerCalc.cashPayouts;
  const expectedCash = drawerCalc.expectedCash;
  const hasCounted = countedCashStr.trim() !== "";
  const countedCash = hasCounted ? Math.max(0, Math.round(Number(countedCashStr) || 0)) : expectedCash;
  const variance = countedCash - expectedCash;

  function buildRecord(): ZReportRecord {
    return {
      id: createZReportId(),
      closedAt: new Date().toISOString(),
      closedBy: staffName,
      totalBills,
      grossSubtotal,
      totalRevenue,
      cashSales: payTotals.CASH,
      upiSales: payTotals.UPI,
      cardSales: payTotals.CARD,
      channelTotals: { ...channelTotals },
      totalGst,
      totalDiscount,
      voidedBillsCount,
      voidedBillsTotal,
      openingFloat,
      cashPayouts,
      expectedCash,
      countedCash,
      variance,
      note: note.trim() || undefined,
    };
  }

  async function handleSaveClose() {
    if (savingRef.current) return;
    if (!hasCounted) {
      setCountError("Enter the actual cash counted in the drawer before saving.");
      return;
    }
    setCountError("");
    setCloudSyncNote(null);
    savingRef.current = true;
    setIsSaving(true);
    try {
      const rec = buildRecord();
      const next = [rec, ...history].slice(0, 30);
      setHistory(next);
      setSavedRecord(rec);
      try {
        localStorage.setItem(FLOAT_KEY, String(openingFloat));
        localStorage.setItem(Z_HISTORY_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      const client = getSupabaseClient();
      if (client) {
        try {
          const res = await fetch("/api/pos/z-reports", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify(rec),
          });
          setCloudSyncNote(res.ok ? "Synced to Supabase cloud." : "Saved locally (cloud sync pending).");
        } catch {
          setCloudSyncNote("Saved locally (cloud sync pending).");
        }
      }
    } finally {
      setTimeout(() => {
        savingRef.current = false;
        setIsSaving(false);
      }, 600);
    }
  }

  function handlePrint(rec: ZReportRecord, isCounted = true) {
    const closedDate = new Date(rec.closedAt);
    const dateStr = closedDate.toLocaleString("en-IN");
    const printGrossSubtotal =
      rec.grossSubtotal ?? Math.max(0, Math.round(rec.totalRevenue + rec.totalDiscount - rec.totalGst));
    const channelSectionHtml = rec.channelTotals
      ? `
      <div class="divider"></div>
      <div class="bold" style="margin-bottom:2px;">CHANNEL SPLIT</div>
      <div class="row"><span>Dine-in</span><span>Rs.${rec.channelTotals.DINE_IN}</span></div>
      <div class="row"><span>Takeaway</span><span>Rs.${rec.channelTotals.TAKEAWAY}</span></div>
      <div class="row"><span>Swiggy</span><span>Rs.${rec.channelTotals.SWIGGY}</span></div>
      <div class="row"><span>Zomato</span><span>Rs.${rec.channelTotals.ZOMATO}</span></div>
      `
      : "";
    const countedCashStr = isCounted ? `Rs.${rec.countedCash}` : "NOT COUNTED";
    const varianceStr = !isCounted
      ? "PENDING COUNT"
      : rec.variance === 0
        ? "EXACT MATCH (Rs.0)"
        : rec.variance > 0
          ? `EXCESS (+Rs.${rec.variance})`
          : `SHORTAGE (-Rs.${Math.abs(rec.variance)})`;

    printThermalHtml(
      `
      <div class="center title">${escapeHtml(settings.name)}</div>
      <div class="center bold">DAY-END Z-REPORT</div>
      <div class="center sub">${escapeHtml(dateStr)}</div>
      <div class="center sub">Closed By: ${escapeHtml(rec.closedBy)}</div>
      <div class="divider"></div>
      <div class="row"><span>Total Bills</span><span>${rec.totalBills}</span></div>
      <div class="row"><span>Gross Subtotal</span><span>Rs.${printGrossSubtotal}</span></div>
      <div class="row"><span>Discounts</span><span>-Rs.${rec.totalDiscount}</span></div>
      <div class="row"><span>GST (CGST+SGST)</span><span>Rs.${rec.totalGst.toFixed(2)}</span></div>
      ${(rec.voidedBillsCount ?? 0) > 0 ? `<div class="row"><span>Voided Bills (${rec.voidedBillsCount})</span><span>Rs.${rec.voidedBillsTotal ?? 0}</span></div>` : ""}
      <div class="row total"><span>NET SALES</span><span>Rs.${rec.totalRevenue}</span></div>
      <div class="divider"></div>
      <div class="bold" style="margin-bottom:2px;">PAYMENT SPLIT</div>
      <div class="row"><span>Cash Sales</span><span>Rs.${rec.cashSales}</span></div>
      <div class="row"><span>UPI Sales</span><span>Rs.${rec.upiSales}</span></div>
      <div class="row"><span>Card Sales</span><span>Rs.${rec.cardSales}</span></div>
      ${channelSectionHtml}
      <div class="divider"></div>
      <div class="bold" style="margin-bottom:2px;">CASH DRAWER</div>
      <div class="row"><span>Opening Float</span><span>Rs.${rec.openingFloat}</span></div>
      <div class="row"><span>+ Cash Sales</span><span>Rs.${rec.cashSales}</span></div>
      ${(rec.cashPayouts ?? 0) > 0 ? `<div class="row"><span>- Cash Payouts (Expenses)</span><span>-Rs.${rec.cashPayouts}</span></div>` : ""}
      <div class="row bold"><span>Expected Cash</span><span>Rs.${rec.expectedCash}</span></div>
      <div class="row bold"><span>Counted Cash</span><span>${escapeHtml(countedCashStr)}</span></div>
      <div class="row bold"><span>Variance</span><span>${escapeHtml(varianceStr)}</span></div>
      ${rec.note ? `<div class="note" style="margin-top:4px;">Note: ${escapeHtml(rec.note)}</div>` : ""}
      <div class="divider"></div>
      <div class="sub" style="margin-top:14px;">Cashier Sign: ______________</div>
      <div class="sub" style="margin-top:12px;">Owner Sign:   ______________</div>
      `,
      `Z-Report ${closedDate.toLocaleDateString("en-IN")}`
    );
  }

  return (
    <div
      className={OVERLAY_CLASS}
      role="dialog"
      aria-modal="true"
      aria-labelledby="z-report-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-white dark:bg-[#181a20] rounded-3xl shadow-2xl border border-zinc-200/80 dark:border-white/10 overflow-hidden pos-modal-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Clean Solid Header */}
        <div className="px-6 py-4 bg-zinc-900 dark:bg-[#0f1115] dark:border-b dark:border-white/10 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-red-600 flex items-center justify-center shrink-0">
              <ReceiptIcon size={20} />
            </div>
            <div>
              <h2 id="z-report-title" className="text-lg font-extrabold tracking-tight leading-tight">
                Day-End Z-Report (Cash Close)
              </h2>
              <p className="text-xs text-zinc-300">
                Today: {today.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })} · {staffName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
            aria-label="Close Z-Report"
          >
            <CloseIcon size={16} />
          </button>
        </div>

        <div className="p-5 max-h-[72vh] overflow-y-auto space-y-4">
          {openOrders.length > 0 && (
            <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 text-amber-900 dark:text-amber-200 text-xs font-bold flex items-start gap-2">
              <AlertTriangleIcon size={16} className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <span>
                {openOrders.length} active order{openOrders.length > 1 ? "s are" : " is"} still open/unsettled (
                {openOrders
                  .slice(0, 4)
                  .map((o) => (o.tableName ? `Table ${o.tableName}` : `${o.channel} #${o.orderNumber}`))
                  .join(", ")}
                {openOrders.length > 4 ? ` +${openOrders.length - 4} more` : ""}). Settle them before final Day-End Close.
              </span>
            </div>
          )}

          {voidedBillsCount > 0 && (
            <div className="px-3.5 py-2.5 rounded-2xl bg-red-50/90 dark:bg-red-500/15 border border-red-200 dark:border-red-500/30 text-red-800 dark:text-red-300 text-xs font-bold flex items-center justify-between gap-2 tabular-nums">
              <span>Voided Bills Today (Excluded from Net Sales)</span>
              <span>
                {voidedBillsCount} bill{voidedBillsCount > 1 ? "s" : ""} · ₹{voidedBillsTotal.toLocaleString("en-IN")}
              </span>
            </div>
          )}

          {/* Today's Sales Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-white/5 border border-zinc-200/80 dark:border-white/10">
              <div className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">Net Sales</div>
              <div className="text-lg font-black text-zinc-900 dark:text-zinc-50 tabular-nums">
                ₹{totalRevenue.toLocaleString("en-IN")}
              </div>
            </div>
            <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-white/5 border border-zinc-200/80 dark:border-white/10">
              <div className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">Bills Today</div>
              <div className="text-lg font-black text-zinc-900 dark:text-zinc-50 tabular-nums">{totalBills}</div>
            </div>
            <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-white/5 border border-zinc-200/80 dark:border-white/10">
              <div className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">GST Collected</div>
              <div className="text-lg font-black text-zinc-900 dark:text-zinc-50 tabular-nums">₹{totalGst.toFixed(2)}</div>
            </div>
            <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-white/5 border border-zinc-200/80 dark:border-white/10">
              <div className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">Discounts</div>
              <div className="text-lg font-black text-zinc-900 dark:text-zinc-50 tabular-nums">₹{totalDiscount}</div>
            </div>
          </div>

          {/* Payment Split Strip */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="p-3 rounded-2xl bg-amber-50/80 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30">
              <div className="text-[11px] font-bold text-amber-800 dark:text-amber-300">Cash Sales</div>
              <div className="text-base font-black text-zinc-900 dark:text-zinc-50 tabular-nums">
                ₹{payTotals.CASH.toLocaleString("en-IN")}
              </div>
            </div>
            <div className="p-3 rounded-2xl bg-emerald-50/80 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30">
              <div className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300">UPI Sales</div>
              <div className="text-base font-black text-zinc-900 dark:text-zinc-50 tabular-nums">
                ₹{payTotals.UPI.toLocaleString("en-IN")}
              </div>
            </div>
            <div className="p-3 rounded-2xl bg-indigo-50/80 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/30">
              <div className="text-[11px] font-bold text-indigo-800 dark:text-indigo-300">Card Sales</div>
              <div className="text-base font-black text-zinc-900 dark:text-zinc-50 tabular-nums">
                ₹{payTotals.CARD.toLocaleString("en-IN")}
              </div>
            </div>
          </div>

          {/* Cash Drawer Reconciliation */}
          <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-white/5 border border-zinc-200/80 dark:border-white/10 space-y-3">
            <div className="text-xs font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Cash Drawer Reconciliation
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                  Opening Cash Float (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  value={openingFloatStr}
                  onChange={(e) => setOpeningFloatStr(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#181a20] border border-zinc-200 dark:border-white/10 text-sm font-bold text-zinc-900 dark:text-zinc-50 tabular-nums focus:outline-none focus:border-red-600"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                  Actual Cash Counted in Drawer (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  value={countedCashStr}
                  onChange={(e) => setCountedCashStr(e.target.value)}
                  placeholder={`Expected: ${expectedCash}`}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#181a20] border border-zinc-200 dark:border-white/10 text-sm font-bold text-zinc-900 dark:text-zinc-50 tabular-nums focus:outline-none focus:border-red-600"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-200/80 dark:border-white/10 text-sm">
              <div className="space-y-0.5">
                <div className="text-zinc-600 dark:text-zinc-400 font-semibold tabular-nums">
                  Expected in Drawer:{" "}
                  <span className="font-black text-zinc-900 dark:text-zinc-50">
                    ₹{expectedCash.toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                  Float ₹{openingFloat.toLocaleString("en-IN")} + Cash Sales ₹{payTotals.CASH.toLocaleString("en-IN")}
                  {cashPayouts > 0 ? ` − Cash Payouts ₹${cashPayouts.toLocaleString("en-IN")}` : ""}
                </div>
              </div>
              <span
                className={`px-3 py-1 rounded-full text-xs font-extrabold tabular-nums ${
                  !hasCounted
                    ? "bg-zinc-200 dark:bg-white/10 text-zinc-700 dark:text-zinc-300"
                    : variance === 0
                      ? "bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300"
                      : variance > 0
                        ? "bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300"
                        : "bg-red-100 dark:bg-red-500/20 text-red-800 dark:text-red-300"
                }`}
              >
                {!hasCounted
                  ? "Enter cash count"
                  : variance === 0
                    ? "Exact Match (₹0)"
                    : variance > 0
                      ? `Excess +₹${variance.toLocaleString("en-IN")}`
                      : `Shortage -₹${Math.abs(variance).toLocaleString("en-IN")}`}
              </span>
            </div>

            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional closing note (e.g. Cash handed to owner)"
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#181a20] border border-zinc-200 dark:border-white/10 text-xs text-zinc-700 dark:text-zinc-200 placeholder:text-zinc-400 focus:outline-none focus:border-red-600"
            />
          </div>

          {savedRecord && (
            <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300 text-xs font-bold flex items-center gap-2">
              <CheckIcon size={16} />
              <span>
                Day-End Z-Report saved for {new Date(savedRecord.closedAt).toLocaleTimeString("en-IN")}.
                {cloudSyncNote ? ` ${cloudSyncNote}` : ""}
              </span>
            </div>
          )}

          {/* Recent Closing History */}
          {history.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                Recent Z-Report Closings ({history.length})
              </div>
              <div className="space-y-1.5 max-h-36 overflow-y-auto">
                {history.slice(0, 5).map((rec) => (
                  <div
                    key={rec.id}
                    className="px-3 py-2 rounded-xl bg-zinc-50 dark:bg-white/5 border border-zinc-200/70 dark:border-white/10 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-bold text-zinc-900 dark:text-zinc-100">
                        {new Date(rec.closedAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })} ·{" "}
                        {new Date(rec.closedAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
                      </span>
                      <span className="text-zinc-500 dark:text-zinc-400"> · {rec.closedBy}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 tabular-nums">
                      <span className="font-extrabold text-zinc-900 dark:text-zinc-50">₹{rec.totalRevenue}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          rec.variance === 0
                            ? "bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                            : "bg-red-100 dark:bg-red-500/20 text-red-700 dark:text-red-300"
                        }`}
                      >
                        {rec.variance === 0 ? "OK" : rec.variance > 0 ? `+₹${rec.variance}` : `-₹${Math.abs(rec.variance)}`}
                      </span>
                      <button
                        type="button"
                        onClick={() => handlePrint(rec)}
                        className="min-w-10 min-h-10 p-2 rounded-lg bg-white dark:bg-[#181a20] border border-zinc-200 dark:border-white/10 hover:bg-zinc-100 dark:hover:bg-white/10 text-zinc-700 dark:text-zinc-200 transition-colors flex items-center justify-center"
                        title="Reprint this Z-Report"
                        aria-label="Reprint Z-Report"
                      >
                        <PrinterIcon size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-4 bg-zinc-50 dark:bg-[#14161b] border-t border-zinc-200/80 dark:border-white/10 space-y-2">
          {countError && (
            <p className="text-xs font-bold text-red-600 dark:text-red-400">{countError}</p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={!hasCounted}
              onClick={() => handlePrint(buildRecord(), hasCounted)}
              title={!hasCounted ? "Enter actual cash counted in the drawer to print" : undefined}
              className="px-4 py-2.5 min-h-11 rounded-xl bg-white dark:bg-white/10 hover:bg-zinc-100 dark:hover:bg-white/15 disabled:opacity-50 border border-zinc-200 dark:border-white/10 text-zinc-800 dark:text-zinc-100 text-xs sm:text-sm font-bold flex items-center gap-1.5 transition-colors"
            >
              <PrinterIcon size={15} />
              <span>Print 80mm Z-Report</span>
            </button>

            <button
              type="button"
              disabled={isSaving || !hasCounted}
              onClick={handleSaveClose}
              title={!hasCounted ? "Enter actual cash counted in the drawer to save" : undefined}
              className="px-5 py-2.5 min-h-11 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 active:scale-[0.98] text-white text-xs sm:text-sm font-extrabold flex items-center gap-1.5 shadow-xs transition-all"
            >
              <CheckIcon size={15} />
              <span>{isSaving ? "Saving..." : "Save Day-End Close"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
