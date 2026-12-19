import type { Expense, ExpenseCategory, ExpensePaymentSource } from "./types";

export const EXPENSE_CATEGORY_LABEL: Record<ExpenseCategory, string> = {
  INGREDIENTS: "Ingredients & Bazaar",
  UTILITIES: "Gas, Water & Ice",
  STAFF_ADVANCE: "Staff Advance / Wages",
  PACKAGING: "Parcel & Packaging",
  MAINTENANCE: "Repairs & Cleaning",
  OTHER: "Other Petty Cash",
};

export const EXPENSE_SOURCE_LABEL: Record<ExpensePaymentSource, string> = {
  CASH: "Cash Drawer",
  UPI: "UPI",
  BANK: "Bank / Card",
};

export interface ExpensePreset {
  label: string;
  title: string;
  category: ExpenseCategory;
  defaultSource: ExpensePaymentSource;
}

export const EXPENSE_QUICK_PRESETS: ExpensePreset[] = [
  { label: "Vegetables", title: "Fresh Vegetables & Greens", category: "INGREDIENTS", defaultSource: "CASH" },
  { label: "Milk / Curd", title: "Morning Milk & Curd", category: "INGREDIENTS", defaultSource: "CASH" },
  { label: "Gas Cylinder", title: "Commercial LPG Cylinder", category: "UTILITIES", defaultSource: "CASH" },
  { label: "Ice / Water", title: "Drinking Water Cans / Ice", category: "UTILITIES", defaultSource: "CASH" },
  { label: "Parcel Covers", title: "Parcel Boxes & Banana Leaves", category: "PACKAGING", defaultSource: "CASH" },
  { label: "Staff Advance", title: "Staff Cash Advance", category: "STAFF_ADVANCE", defaultSource: "CASH" },
];

export function isSameLocalDay(iso: string, refDate: Date): boolean {
  const d = new Date(iso);
  return (
    d.getFullYear() === refDate.getFullYear() &&
    d.getMonth() === refDate.getMonth() &&
    d.getDate() === refDate.getDate()
  );
}

/**
 * Pure summary of non-voided expenses across payment sources and categories.
 */
export function summarizeExpenses(expenses: Expense[]) {
  const active = expenses.filter((e) => !e.voided);
  let cashDrawerTotal = 0;
  let upiTotal = 0;
  let bankTotal = 0;
  const byCategory: Record<ExpenseCategory, number> = {
    INGREDIENTS: 0,
    UTILITIES: 0,
    STAFF_ADVANCE: 0,
    PACKAGING: 0,
    MAINTENANCE: 0,
    OTHER: 0,
  };

  for (const e of active) {
    const amt = Math.max(0, Math.round(Number(e.amount) || 0));
    if (e.paymentSource === "CASH") cashDrawerTotal += amt;
    else if (e.paymentSource === "UPI") upiTotal += amt;
    else bankTotal += amt;
    byCategory[e.category] = (byCategory[e.category] ?? 0) + amt;
  }

  const nonCashTotal = upiTotal + bankTotal;
  const grandTotal = cashDrawerTotal + nonCashTotal;
  return {
    count: active.length,
    cashDrawerTotal,
    upiTotal,
    bankTotal,
    nonCashTotal,
    grandTotal,
    byCategory,
  };
}

/**
 * Pure Z-Report cash drawer reconciliation formula:
 *   Expected Cash = Opening Float + Today's Cash Sales - Today's Non-Voided Cash Drawer Payouts
 * Non-cash expenses (UPI/Bank) and voided expenses never distort the physical cash drawer.
 */
export function calcExpectedCashInDrawer(
  openingFloat: number,
  cashSales: number,
  todayExpenses: Expense[]
): {
  openingFloat: number;
  cashSales: number;
  cashPayouts: number;
  nonCashExpenses: number;
  expectedCash: number;
} {
  const cleanFloat = Math.max(0, Math.round(Number(openingFloat) || 0));
  const cleanSales = Math.max(0, Math.round(Number(cashSales) || 0));
  const summary = summarizeExpenses(todayExpenses);
  const expectedCash = cleanFloat + cleanSales - summary.cashDrawerTotal;
  return {
    openingFloat: cleanFloat,
    cashSales: cleanSales,
    cashPayouts: summary.cashDrawerTotal,
    nonCashExpenses: summary.nonCashTotal,
    expectedCash,
  };
}

/**
 * Builds a CA-ready CSV export of expenses (including voided rows clearly marked).
 */
export function buildExpensesCsv(expenses: Expense[]): string {
  const esc = (v: string | number | undefined) => {
    const raw = String(v ?? "");
    // Neutralize Excel/Sheets formula injection on leading =, +, -, @
    const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const header = [
    "Date",
    "Title",
    "Category",
    "Payment Source",
    "Amount (INR)",
    "Paid To",
    "Recorded By",
    "Status",
    "Void Reason",
    "Note",
  ];
  const rows = expenses.map((e) => [
    new Date(e.createdAt).toLocaleString("en-IN"),
    e.title,
    EXPENSE_CATEGORY_LABEL[e.category] ?? e.category,
    EXPENSE_SOURCE_LABEL[e.paymentSource] ?? e.paymentSource,
    e.voided ? 0 : e.amount,
    e.paidTo ?? "",
    e.recordedBy,
    e.voided ? "VOIDED" : "ACTIVE",
    e.voidReason ?? "",
    e.note ?? "",
  ]);
  return [header, ...rows].map((r) => r.map(esc).join(",")).join("\n");
}
