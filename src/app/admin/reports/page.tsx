"use client";

import { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { BarChartIcon, DownloadIcon, PrinterIcon, ReceiptIcon, ShieldUserIcon } from "@/components/Icons";
import { ManagerAuthModal } from "@/components/ManagerAuthModal";
import { ZReportModal } from "@/components/ZReportModal";
import { formatModifierSummary } from "@/lib/modifiers";
import { escapeHtml, printThermalHtml } from "@/lib/print";
import { useStore } from "@/lib/store";
import type { AuditAction, Bill, OrderChannel, PaymentMethod } from "@/lib/types";

type Range = "TODAY" | "WEEK" | "ALL";

const CHANNEL_LABEL: Record<OrderChannel, string> = {
  DINE_IN: "Dine-in",
  TAKEAWAY: "Takeaway",
  SWIGGY: "Swiggy",
  ZOMATO: "Zomato",
};

const CHANNEL_BAR: Record<OrderChannel, string> = {
  DINE_IN: "bg-blue-600",
  TAKEAWAY: "bg-teal-600",
  SWIGGY: "bg-orange-500",
  ZOMATO: "bg-red-600",
};

const PAY_BAR: Record<PaymentMethod, string> = {
  UPI: "bg-emerald-600",
  CASH: "bg-amber-600",
  CARD: "bg-indigo-600",
};

export default function ReportsPage() {
  const { bills, orders, expenses, auditLogs, voidBill, settings, currentStaff } = useStore();
  const [range, setRange] = useState<Range>("TODAY");
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [showZReport, setShowZReport] = useState(false);
  const [voidTargetBill, setVoidTargetBill] = useState<Bill | null>(null);
  const [auditFilter, setAuditFilter] = useState<"ALL" | AuditAction>("ALL");

  useEffect(() => {
    const id = setTimeout(() => setNowMs(Date.now()), 0);
    return () => clearTimeout(id);
  }, []);

  const inRange = (iso: string) => {
    if (range === "ALL" || !nowMs) return true;
    const d = new Date(iso);
    const today = new Date(nowMs);
    if (range === "TODAY") {
      return (
        d.getFullYear() === today.getFullYear() &&
        d.getMonth() === today.getMonth() &&
        d.getDate() === today.getDate()
      );
    }
    const diffDays = (nowMs - d.getTime()) / (1000 * 60 * 60 * 24);
    return diffDays <= 7;
  };

  const filteredBills = bills.filter((b) => inRange(b.paidAt));
  const activeBills = filteredBills.filter((b) => !b.voided);

  const filteredAuditLogs = auditLogs.filter(
    (log) => inRange(log.createdAt) && (auditFilter === "ALL" || log.action === auditFilter)
  );
  const auditTotalImpact = filteredAuditLogs.reduce((s, l) => s + l.amount, 0);

  const totalRevenue = activeBills.reduce((s, b) => s + b.total, 0);
  const totalBills = activeBills.length;
  const avgBill = totalBills > 0 ? Math.round(totalRevenue / totalBills) : 0;
  const totalGst = Number(activeBills.reduce((s, b) => s + b.cgst + b.sgst, 0).toFixed(2));

  // Payment breakdown (supports split payments across Cash + UPI + Card, excludes voided bills)
  const payTotals: Record<PaymentMethod, { amount: number; count: number }> = {
    UPI: { amount: 0, count: 0 },
    CASH: { amount: 0, count: 0 },
    CARD: { amount: 0, count: 0 },
  };
  for (const b of activeBills) {
    if (b.paymentSplit) {
      for (const [method, amt] of Object.entries(b.paymentSplit) as [PaymentMethod, number][]) {
        if (amt > 0 && payTotals[method]) {
          payTotals[method].amount += amt;
          payTotals[method].count += 1;
        }
      }
    } else {
      payTotals[b.paymentMethod].amount += b.total;
      payTotals[b.paymentMethod].count += 1;
    }
  }

  // Channel breakdown
  const channelTotals: Record<OrderChannel, { amount: number; count: number }> = {
    DINE_IN: { amount: 0, count: 0 },
    TAKEAWAY: { amount: 0, count: 0 },
    SWIGGY: { amount: 0, count: 0 },
    ZOMATO: { amount: 0, count: 0 },
  };
  for (const b of activeBills) {
    channelTotals[b.channel].amount += b.total;
    channelTotals[b.channel].count += 1;
  }

  // Top-selling dishes
  const dishMap: Record<string, { name: string; qty: number; revenue: number }> = {};
  for (const b of activeBills) {
    for (const item of b.items) {
      if (!dishMap[item.name]) dishMap[item.name] = { name: item.name, qty: 0, revenue: 0 };
      dishMap[item.name].qty += item.qty;
      dishMap[item.name].revenue += item.price * item.qty;
    }
  }
  const topDishes = Object.values(dishMap)
    .sort((a, b) => b.qty - a.qty || b.revenue - a.revenue)
    .slice(0, 10);

  function exportCsv() {
    if (filteredBills.length === 0) return;
    const header = [
      "Bill No",
      "Status",
      "Date",
      "Channel",
      "Table/Ref",
      "Cashier",
      "Payment",
      "Subtotal",
      "Discount",
      "CGST",
      "SGST",
      "Total",
      "Void Reason",
    ];
    const rows = filteredBills.map((b) => [
      `#${b.billNumber}`,
      b.voided ? "VOIDED" : "PAID",
      new Date(b.paidAt).toLocaleString("en-IN"),
      CHANNEL_LABEL[b.channel],
      b.tableName ? `Table ${b.tableName}` : b.externalOrderId ? `#${b.externalOrderId}` : "-",
      b.staffName,
      b.paymentSplit
        ? Object.entries(b.paymentSplit)
            .filter(([, amt]) => (amt ?? 0) > 0)
            .map(([m, amt]) => `${m} Rs.${amt}`)
            .join(" + ")
        : b.paymentMethod,
      b.subtotal,
      b.discountAmount,
      b.cgst.toFixed(2),
      b.sgst.toFixed(2),
      b.total,
      b.voidReason ?? "",
    ]);
    const safeCsvCell = (v: unknown) => {
      const s = String(v ?? "");
      const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${neutralized.replace(/"/g, '""')}"`;
    };
    const csv = [header, ...rows]
      .map((r) => r.map(safeCsvCell).join(","))
      .join("\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${settings.name.toLowerCase().replace(/\s+/g, "-")}-sales-${range.toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function reprintBill(bill: Bill) {
    const sourceTitle =
      bill.channel === "DINE_IN"
        ? `Table ${bill.tableName ?? ""}`.trim()
        : `${CHANNEL_LABEL[bill.channel]}${bill.externalOrderId ? ` #${bill.externalOrderId}` : ""}`;
    const dateStr = new Date(bill.paidAt).toLocaleString("en-IN");
    const itemsHtml = bill.items
      .map((item) => {
        const modText = formatModifierSummary(item.modifiers);
        const modHtml = modText ? `<div class="note" style="font-size:10px;">${escapeHtml(modText)}</div>` : "";
        return `<div class="row"><span>${escapeHtml(item.name)} x${item.qty}</span><span>${item.price * item.qty}</span></div>${modHtml}`;
      })
      .join("");
    const discountHtml =
      bill.discountAmount > 0
        ? `<div class="row"><span>Discount (${bill.discountPercent}%)</span><span>-Rs.${bill.discountAmount}</span></div>`
        : "";
    const fssaiHtml = settings.fssai ? `<div class="center sub">FSSAI: ${escapeHtml(settings.fssai)}</div>` : "";
    const paidLabel = bill.paymentSplit
      ? Object.entries(bill.paymentSplit)
          .filter(([, amt]) => (amt ?? 0) > 0)
          .map(([m, amt]) => `${m} Rs.${amt}`)
          .join(" + ")
      : bill.paymentMethod;
    const voidBannerHtml = bill.voided
      ? `<div class="center bold" style="border:1px solid #000; padding:2px 4px; margin:4px 0;">*** VOIDED BILL ***</div>`
      : `<div class="center sub" style="margin-bottom:2px;">DUPLICATE COPY</div>`;

    printThermalHtml(
      `
      <div class="center title">${escapeHtml(settings.name)}</div>
      <div class="center sub">${escapeHtml(settings.address)}</div>
      <div class="center sub">Ph: ${escapeHtml(settings.phone)}</div>
      <div class="center sub">GSTIN: ${escapeHtml(settings.gstin)}</div>
      ${fssaiHtml}
      ${voidBannerHtml}
      <div class="divider"></div>
      <div class="sub">Bill: #${bill.billNumber} | ${escapeHtml(sourceTitle)}</div>
      <div class="sub">Date: ${escapeHtml(dateStr)}</div>
      <div class="sub">Cashier: ${escapeHtml(bill.staffName)}</div>
      <div class="divider"></div>
      ${itemsHtml}
      <div class="divider"></div>
      <div class="row"><span>Subtotal</span><span>Rs.${bill.subtotal}</span></div>
      ${discountHtml}
      <div class="row"><span>CGST (${
        bill.subtotal - bill.discountAmount > 0
          ? Number(((bill.cgst / (bill.subtotal - bill.discountAmount)) * 100).toFixed(2))
          : settings.gstPercent / 2
      }%)</span><span>Rs.${bill.cgst.toFixed(2)}</span></div>
      <div class="row"><span>SGST (${
        bill.subtotal - bill.discountAmount > 0
          ? Number(((bill.sgst / (bill.subtotal - bill.discountAmount)) * 100).toFixed(2))
          : settings.gstPercent / 2
      }%)</span><span>Rs.${bill.sgst.toFixed(2)}</span></div>
      <div class="row total"><span>TOTAL</span><span>Rs.${bill.total}</span></div>
      <div class="sub" style="margin-top:4px;">Paid via: ${escapeHtml(paidLabel)}</div>
      ${bill.voided && bill.voidReason ? `<div class="sub">Void Reason: ${escapeHtml(bill.voidReason)}</div>` : ""}
      <div class="footer">Thank you! Visit again.</div>
      `,
      `Bill #${bill.billNumber} - ${settings.name}`
    );
  }

  function exportAuditCsv() {
    if (filteredAuditLogs.length === 0) return;
    const header = ["Date & Time", "Action", "Reference", "Details", "Amount (INR)", "Reason", "Requested By", "Approved By"];
    const rows = filteredAuditLogs.map((l) => [
      new Date(l.createdAt).toLocaleString("en-IN"),
      l.action === "VOID_BILL"
        ? "VOID BILL"
        : l.action === "VOID_EXPENSE"
          ? "VOID EXPENSE"
          : l.action === "APPLY_DISCOUNT"
            ? "DISCOUNT"
            : l.action === "STAFF_UPDATED"
              ? "STAFF UPDATED"
              : "CANCEL KOT ITEM",
      l.refLabel,
      l.details,
      l.amount,
      l.reason,
      l.requestedBy,
      l.approvedBy,
    ]);
    const safeCsvCell = (v: unknown) => {
      const s = String(v ?? "");
      const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${neutralized.replace(/"/g, '""')}"`;
    };
    const csv = [header, ...rows]
      .map((r) => r.map(safeCsvCell).join(","))
      .join("\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${settings.name.toLowerCase().replace(/\s+/g, "-")}-audit-log-${range.toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <AppShell requiredPerm="REPORTS">
      {/* Header + Date Filter + Export */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="text-2xl font-extrabold text-zinc-900 dark:text-zinc-50">Sales Reports</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">Revenue, GST summary, payment splits, and top-selling dishes</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: "TODAY", label: "Today" },
              { id: "WEEK", label: "Last 7 Days" },
              { id: "ALL", label: "All Time" },
            ] as const
          ).map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setRange(r.id)}
              className={`px-3.5 py-2 min-h-10 rounded-xl text-xs font-bold ${
                range === r.id
                  ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 shadow-sm"
                  : "bg-white dark:bg-[#181a20] border border-zinc-200/80 dark:border-white/10 text-zinc-700 dark:text-zinc-200"
              }`}
            >
              {r.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setShowZReport(true)}
            className="px-3.5 py-2 rounded-xl bg-zinc-900 dark:bg-white/10 hover:bg-zinc-800 dark:hover:bg-white/15 border border-zinc-800 dark:border-white/10 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs transition-all active:scale-[0.98]"
          >
            <ReceiptIcon size={14} />
            <span>Day-End Z-Report</span>
          </button>
          <button
            type="button"
            disabled={filteredBills.length === 0}
            onClick={exportCsv}
            className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 shadow-xs transition-all active:scale-[0.98] disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5"
          >
            <DownloadIcon size={14} />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      <ZReportModal
        open={showZReport}
        bills={bills}
        orders={orders}
        expenses={expenses}
        settings={settings}
        staffName={currentStaff?.name ?? "Cashier"}
        onClose={() => setShowZReport(false)}
      />

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <div className="bg-white dark:bg-[#181a20] rounded-2xl border border-zinc-200/80 dark:border-white/10 p-4 shadow-xs">
          <div className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">Total Revenue</div>
          <div className="text-2xl font-black text-zinc-900 dark:text-zinc-50 mt-1 tabular-nums">₹{totalRevenue.toLocaleString("en-IN")}</div>
        </div>
        <div className="bg-white dark:bg-[#181a20] rounded-2xl border border-zinc-200/80 dark:border-white/10 p-4 shadow-xs">
          <div className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">Total Bills</div>
          <div className="text-2xl font-black text-zinc-900 dark:text-zinc-50 mt-1 tabular-nums">{totalBills}</div>
        </div>
        <div className="bg-white dark:bg-[#181a20] rounded-2xl border border-zinc-200/80 dark:border-white/10 p-4 shadow-xs">
          <div className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">Avg. Bill Value</div>
          <div className="text-2xl font-black text-zinc-900 dark:text-zinc-50 mt-1 tabular-nums">₹{avgBill.toLocaleString("en-IN")}</div>
        </div>
        <div className="bg-white dark:bg-[#181a20] rounded-2xl border border-zinc-200/80 dark:border-white/10 p-4 shadow-xs">
          <div className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">GST Collected (CGST + SGST)</div>
          <div className="text-2xl font-black text-zinc-900 dark:text-zinc-50 mt-1 tabular-nums">₹{totalGst.toFixed(2)}</div>
        </div>
      </div>

      {filteredBills.length === 0 ? (
        <div className="bg-white dark:bg-[#181a20] rounded-2xl border border-zinc-200/80 dark:border-white/10 p-10 text-center max-w-xl mx-auto shadow-xs">
          <div className="w-12 h-12 mx-auto mb-3 rounded-2xl bg-zinc-100 dark:bg-white/10 text-zinc-600 dark:text-zinc-400 flex items-center justify-center">
            <BarChartIcon size={24} />
          </div>
          <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-50">No Paid Bills in This Period</h2>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
            Settle a table, takeaway, Swiggy, or Zomato bill from the Table Map to see live sales charts and analytics
            here.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Payment & Channel Breakdowns */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="bg-white dark:bg-[#181a20] rounded-2xl border border-zinc-200/80 dark:border-white/10 p-5 shadow-xs space-y-3">
              <h2 className="text-base font-extrabold text-zinc-900 dark:text-zinc-50">Payment Method Split</h2>
              {(["UPI", "CASH", "CARD"] as PaymentMethod[]).map((m) => {
                const { amount, count } = payTotals[m];
                const pct = totalRevenue > 0 ? Math.round((amount / totalRevenue) * 100) : 0;
                return (
                  <div key={m} className="space-y-1">
                    <div className="flex justify-between text-xs font-bold">
                      <span className="text-zinc-700 dark:text-zinc-200">
                        {m} ({count} bills)
                      </span>
                      <span className="text-zinc-900 dark:text-zinc-50">
                        ₹{amount.toLocaleString("en-IN")} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-zinc-100 dark:bg-white/10 overflow-hidden">
                      <div className={`h-full rounded-full ${PAY_BAR[m]}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </section>

            <section className="bg-white dark:bg-[#181a20] rounded-2xl border border-zinc-200/80 dark:border-white/10 p-5 shadow-xs space-y-3">
              <h2 className="text-base font-extrabold text-zinc-900 dark:text-zinc-50">Order Channel Breakdown</h2>
              {(["DINE_IN", "TAKEAWAY", "SWIGGY", "ZOMATO"] as OrderChannel[]).map((ch) => {
                const { amount, count } = channelTotals[ch];
                const pct = totalRevenue > 0 ? Math.round((amount / totalRevenue) * 100) : 0;
                return (
                  <div key={ch} className="space-y-1">
                    <div className="flex justify-between text-xs font-bold">
                      <span className="text-zinc-700 dark:text-zinc-200">
                        {CHANNEL_LABEL[ch]} ({count} orders)
                      </span>
                      <span className="text-zinc-900 dark:text-zinc-50">
                        ₹{amount.toLocaleString("en-IN")} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-zinc-100 dark:bg-white/10 overflow-hidden">
                      <div className={`h-full rounded-full ${CHANNEL_BAR[ch]}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </section>
          </div>

          {/* Top Dishes & Recent Bills */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <section className="min-w-0 lg:col-span-5 bg-white dark:bg-[#181a20] rounded-2xl border border-zinc-200/80 dark:border-white/10 p-5 shadow-xs">
              <h2 className="text-base font-extrabold text-zinc-900 dark:text-zinc-50 mb-3">Top-Selling Dishes</h2>
              <div className="divide-y divide-zinc-100 dark:divide-white/10 text-sm">
                {topDishes.map((d, idx) => (
                  <div key={d.name} className="py-2 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-6 h-6 rounded-lg bg-zinc-100 dark:bg-white/10 text-zinc-700 dark:text-zinc-200 text-xs font-extrabold flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <span className="font-semibold text-zinc-900 dark:text-zinc-50 truncate">{d.name}</span>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-xs font-bold text-zinc-500 dark:text-zinc-400 mr-2">{d.qty} sold</span>
                      <span className="font-extrabold text-zinc-900 dark:text-zinc-50">₹{d.revenue.toLocaleString("en-IN")}</span>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="min-w-0 lg:col-span-7 bg-white dark:bg-[#181a20] rounded-2xl border border-zinc-200/80 dark:border-white/10 p-5 shadow-xs overflow-hidden">
              <h2 className="text-base font-extrabold text-zinc-900 dark:text-zinc-50 mb-3 flex items-center gap-2">
                <ReceiptIcon size={16} />
                <span>Bill History ({filteredBills.length})</span>
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-zinc-200/80 dark:border-white/10 text-zinc-500 dark:text-zinc-400">
                      <th className="py-2 pr-3 font-bold">Bill #</th>
                      <th className="py-2 pr-3 font-bold">Source</th>
                      <th className="py-2 pr-3 font-bold">Payment</th>
                      <th className="py-2 pr-3 font-bold">Time</th>
                      <th className="py-2 pr-3 text-right font-bold">Total</th>
                      <th className="py-2 text-right font-bold">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-white/10">
                    {filteredBills.map((b) => (
                      <tr key={b.id} className={b.voided ? "opacity-60" : ""}>
                        <td className="py-2.5 pr-3 font-extrabold text-zinc-900 dark:text-zinc-50">
                          <span className={b.voided ? "line-through" : ""}>#{b.billNumber}</span>
                          {b.voided && (
                            <span
                              title={b.voidReason ? `Voided by ${b.voidedBy ?? "Manager"}: ${b.voidReason}` : "Voided bill"}
                              className="ml-1.5 px-1.5 py-0.5 rounded-md bg-red-100 dark:bg-red-500/20 text-red-700 dark:text-red-300 text-[10px] font-extrabold"
                            >
                              VOIDED
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 text-zinc-700 dark:text-zinc-200">
                          {b.channel === "DINE_IN"
                            ? `Table ${b.tableName}`
                            : `${CHANNEL_LABEL[b.channel]}${b.externalOrderId ? ` #${b.externalOrderId}` : ""}`}
                        </td>
                        <td className="py-2.5 pr-3">
                          {b.paymentSplit ? (
                            <span className="inline-flex flex-wrap gap-1">
                              {Object.entries(b.paymentSplit)
                                .filter(([, amt]) => (amt ?? 0) > 0)
                                .map(([m, amt]) => (
                                  <span
                                    key={m}
                                    className="px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-white/10 text-zinc-700 dark:text-zinc-200 font-bold text-[10px] tabular-nums"
                                  >
                                    {m} ₹{amt}
                                  </span>
                                ))}
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-white/10 text-zinc-700 dark:text-zinc-200 font-bold">
                              {b.paymentMethod}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 text-zinc-500 dark:text-zinc-400 tabular-nums">
                          {new Date(b.paidAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
                        </td>
                        <td className={`py-2.5 pr-3 text-right font-extrabold text-zinc-900 dark:text-zinc-50 tabular-nums ${b.voided ? "line-through" : ""}`}>
                          ₹{b.total}
                        </td>
                        <td className="py-2.5 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => reprintBill(b)}
                              className="min-w-10 min-h-10 p-2 rounded-lg bg-zinc-100 dark:bg-white/10 hover:bg-zinc-200 dark:hover:bg-white/15 text-zinc-700 dark:text-zinc-200 transition-colors flex items-center justify-center"
                              title={`Reprint Bill #${b.billNumber}`}
                              aria-label={`Reprint Bill #${b.billNumber}`}
                            >
                              <PrinterIcon size={14} />
                            </button>
                            {b.voided ? (
                              <span className="text-[11px] font-semibold text-zinc-400">Logged</span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setVoidTargetBill(b)}
                                className="min-h-10 px-3 py-1.5 rounded-lg bg-red-50 dark:bg-red-500/15 hover:bg-red-100 dark:hover:bg-red-500/25 text-red-700 dark:text-red-300 font-bold text-xs transition-colors"
                              >
                                Void
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* Anti-Theft Void & Cancel Audit Log */}
      <section className="mt-6 min-w-0 overflow-hidden bg-white dark:bg-[#181a20] rounded-2xl border border-zinc-200/80 dark:border-white/10 p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300 flex items-center justify-center shrink-0">
              <ShieldUserIcon size={18} />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-zinc-900 dark:text-zinc-50">
                Void &amp; Cancel Audit Log ({filteredAuditLogs.length})
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Permanent record of Manager-approved KOT cancellations &amp; voided bills
                {auditTotalImpact > 0 && (
                  <span className="ml-1.5 font-extrabold text-red-700 dark:text-red-400 tabular-nums">
                    · ₹{auditTotalImpact.toLocaleString("en-IN")} total impact
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 max-w-full">
            <div className="flex max-w-full overflow-x-auto no-scrollbar bg-zinc-100 dark:bg-white/10 p-1 rounded-xl text-xs font-bold">
              {(
                [
                  ["ALL", "All"],
                  ["CANCEL_KOT_ITEM", "KOT Cancels"],
                  ["VOID_BILL", "Voided Bills"],
                  ["VOID_EXPENSE", "Voided Expenses"],
                  ["APPLY_DISCOUNT", "Discounts"],
                  ["STAFF_UPDATED", "Staff"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setAuditFilter(key)}
                  className={`px-2.5 py-1 rounded-lg transition-colors ${
                    auditFilter === key
                      ? "bg-white dark:bg-[#181a20] text-zinc-900 dark:text-zinc-50 shadow-2xs"
                      : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={filteredAuditLogs.length === 0}
              onClick={exportAuditCsv}
              className="px-3 py-1.5 rounded-xl bg-zinc-900 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-white disabled:opacity-40 text-white dark:text-zinc-900 text-xs font-bold flex items-center gap-1.5 transition-colors"
            >
              <DownloadIcon size={14} />
              <span>Export Audit CSV</span>
            </button>
          </div>
        </div>

        {filteredAuditLogs.length === 0 ? (
          <div className="py-8 text-center text-xs text-zinc-500 dark:text-zinc-400 bg-zinc-50/80 dark:bg-white/5 rounded-xl border border-dashed border-zinc-200 dark:border-white/10">
            No KOT cancellations or voided bills recorded in this period.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-zinc-200/80 dark:border-white/10 text-zinc-500 dark:text-zinc-400">
                  <th className="py-2 pr-3 font-bold">Time</th>
                  <th className="py-2 pr-3 font-bold">Action</th>
                  <th className="py-2 pr-3 font-bold">Reference</th>
                  <th className="py-2 pr-3 font-bold">Details &amp; Reason</th>
                  <th className="py-2 pr-3 font-bold">Requested By</th>
                  <th className="py-2 pr-3 font-bold">Approved By</th>
                  <th className="py-2 text-right font-bold">Impact</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-white/10">
                {filteredAuditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 pr-3 text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString("en-IN", {
                        day: "2-digit",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                          log.action === "VOID_BILL" || log.action === "VOID_EXPENSE"
                            ? "bg-red-100 dark:bg-red-500/20 text-red-700 dark:text-red-300"
                            : log.action === "APPLY_DISCOUNT"
                              ? "bg-sky-100 dark:bg-sky-500/20 text-sky-700 dark:text-sky-300"
                              : log.action === "STAFF_UPDATED"
                                ? "bg-indigo-100 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300"
                                : "bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300"
                        }`}
                      >
                        {log.action === "VOID_BILL"
                          ? "VOID BILL"
                          : log.action === "VOID_EXPENSE"
                            ? "VOID EXPENSE"
                            : log.action === "APPLY_DISCOUNT"
                              ? "DISCOUNT"
                              : log.action === "STAFF_UPDATED"
                                ? "STAFF UPDATED"
                                : "KOT CANCEL"}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 font-bold text-zinc-900 dark:text-zinc-50 whitespace-nowrap">
                      {log.refLabel}
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="font-semibold text-zinc-800 dark:text-zinc-100">{log.details}</div>
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Reason: {log.reason}</div>
                    </td>
                    <td className="py-2.5 pr-3 text-zinc-700 dark:text-zinc-300 whitespace-nowrap">
                      {log.requestedBy}
                    </td>
                    <td className="py-2.5 pr-3 font-bold text-emerald-700 dark:text-emerald-300 whitespace-nowrap">
                      {log.approvedBy}
                    </td>
                    <td className="py-2.5 text-right font-extrabold text-red-700 dark:text-red-400 tabular-nums whitespace-nowrap">
                      ₹{log.amount.toLocaleString("en-IN")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Manager PIN Approval Modal for Voiding a Settled Bill */}
      {voidTargetBill && (
        <ManagerAuthModal
          title={`Void Bill #${voidTargetBill.billNumber}`}
          subtitle={`${
            voidTargetBill.channel === "DINE_IN"
              ? `Table ${voidTargetBill.tableName ?? ""}`
              : CHANNEL_LABEL[voidTargetBill.channel]
          } · Paid via ${voidTargetBill.paymentMethod}`}
          impactLabel={`Void settled bill of ₹${voidTargetBill.total.toLocaleString("en-IN")} (excluded from sales & Z-Report)`}
          quickReasons={[
            "Wrong payment method",
            "Duplicate bill punched",
            "Customer refund issued",
            "Wrong discount applied",
          ]}
          confirmLabel="Approve & Void Bill"
          onConfirm={(reason, pin) => voidBill(voidTargetBill.id, reason, pin)}
          onClose={() => setVoidTargetBill(null)}
        />
      )}
    </AppShell>
  );
}
