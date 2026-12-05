"use client";

import { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { BarChartIcon, DownloadIcon, ReceiptIcon } from "@/components/Icons";
import { ZReportModal } from "@/components/ZReportModal";
import { useStore } from "@/lib/store";
import type { OrderChannel, PaymentMethod } from "@/lib/types";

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
  const { bills, settings, currentStaff } = useStore();
  const [range, setRange] = useState<Range>("TODAY");
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [showZReport, setShowZReport] = useState(false);

  useEffect(() => {
    setNowMs(Date.now());
  }, []);

  const filteredBills = bills.filter((b) => {
    if (range === "ALL" || !nowMs) return true;
    const paidDate = new Date(b.paidAt);
    const today = new Date(nowMs);
    if (range === "TODAY") {
      return (
        paidDate.getFullYear() === today.getFullYear() &&
        paidDate.getMonth() === today.getMonth() &&
        paidDate.getDate() === today.getDate()
      );
    }
    const diffDays = (nowMs - paidDate.getTime()) / (1000 * 60 * 60 * 24);
    return diffDays <= 7;
  });

  const totalRevenue = filteredBills.reduce((s, b) => s + b.total, 0);
  const totalBills = filteredBills.length;
  const avgBill = totalBills > 0 ? Math.round(totalRevenue / totalBills) : 0;
  const totalGst = Number(filteredBills.reduce((s, b) => s + b.cgst + b.sgst, 0).toFixed(2));

  // Payment breakdown (supports split payments across Cash + UPI + Card)
  const payTotals: Record<PaymentMethod, { amount: number; count: number }> = {
    UPI: { amount: 0, count: 0 },
    CASH: { amount: 0, count: 0 },
    CARD: { amount: 0, count: 0 },
  };
  for (const b of filteredBills) {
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
  for (const b of filteredBills) {
    channelTotals[b.channel].amount += b.total;
    channelTotals[b.channel].count += 1;
  }

  // Top-selling dishes
  const dishMap: Record<string, { name: string; qty: number; revenue: number }> = {};
  for (const b of filteredBills) {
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
    const header = ["Bill No", "Date", "Channel", "Table/Ref", "Cashier", "Payment", "Subtotal", "Discount", "CGST", "SGST", "Total"];
    const rows = filteredBills.map((b) => [
      `#${b.billNumber}`,
      new Date(b.paidAt).toLocaleString("en-IN"),
      CHANNEL_LABEL[b.channel],
      b.tableName ? `Table ${b.tableName}` : b.externalOrderId ? `#${b.externalOrderId}` : "-",
      b.staffName,
      b.paymentMethod,
      b.subtotal,
      b.discountAmount,
      b.cgst.toFixed(2),
      b.sgst.toFixed(2),
      b.total,
    ]);
    const csv = [header, ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))
      .join("\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${settings.name.toLowerCase().replace(/\s+/g, "-")}-sales-${range.toLowerCase()}.csv`;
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
              className={`px-3.5 py-2 rounded-xl text-xs font-bold ${
                range === r.id ? "bg-zinc-900 text-white shadow-sm" : "bg-white dark:bg-[#181a20] border border-zinc-200/80 dark:border-white/10 text-zinc-700 dark:text-zinc-200"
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
        settings={settings}
        staffName={currentStaff?.name ?? "Cashier"}
        onClose={() => setShowZReport(false)}
      />

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <div className="bg-white dark:bg-[#181a20] rounded-2xl border border-zinc-200/80 dark:border-white/10 p-4 shadow-xs">
          <div className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">Total Revenue</div>
          <div className="text-2xl font-black text-zinc-900 dark:text-zinc-50 mt-1">₹{totalRevenue.toLocaleString("en-IN")}</div>
        </div>
        <div className="bg-white dark:bg-[#181a20] rounded-2xl border border-zinc-200/80 dark:border-white/10 p-4 shadow-xs">
          <div className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">Total Bills</div>
          <div className="text-2xl font-black text-zinc-900 dark:text-zinc-50 mt-1">{totalBills}</div>
        </div>
        <div className="bg-white dark:bg-[#181a20] rounded-2xl border border-zinc-200/80 dark:border-white/10 p-4 shadow-xs">
          <div className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">Avg. Bill Value</div>
          <div className="text-2xl font-black text-zinc-900 dark:text-zinc-50 mt-1">₹{avgBill.toLocaleString("en-IN")}</div>
        </div>
        <div className="bg-white dark:bg-[#181a20] rounded-2xl border border-zinc-200/80 dark:border-white/10 p-4 shadow-xs">
          <div className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">GST Collected (CGST + SGST)</div>
          <div className="text-2xl font-black text-zinc-900 dark:text-zinc-50 mt-1">₹{totalGst.toFixed(2)}</div>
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
            <section className="lg:col-span-5 bg-white dark:bg-[#181a20] rounded-2xl border border-zinc-200/80 dark:border-white/10 p-5 shadow-xs">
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

            <section className="lg:col-span-7 bg-white dark:bg-[#181a20] rounded-2xl border border-zinc-200/80 dark:border-white/10 p-5 shadow-xs">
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
                      <th className="py-2 text-right font-bold">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-white/10">
                    {filteredBills.map((b) => (
                      <tr key={b.id}>
                        <td className="py-2.5 pr-3 font-extrabold text-zinc-900 dark:text-zinc-50">#{b.billNumber}</td>
                        <td className="py-2.5 pr-3 text-zinc-700 dark:text-zinc-200">
                          {b.channel === "DINE_IN"
                            ? `Table ${b.tableName}`
                            : `${CHANNEL_LABEL[b.channel]}${b.externalOrderId ? ` #${b.externalOrderId}` : ""}`}
                        </td>
                        <td className="py-2.5 pr-3">
                          <span className="px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-white/10 text-zinc-700 dark:text-zinc-200 font-bold">
                            {b.paymentMethod}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 text-zinc-500 dark:text-zinc-400">
                          {new Date(b.paidAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
                        </td>
                        <td className="py-2.5 text-right font-extrabold text-zinc-900 dark:text-zinc-50">₹{b.total}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      )}
    </AppShell>
  );
}
