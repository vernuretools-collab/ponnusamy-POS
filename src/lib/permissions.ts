import type { Role } from "./types";

export type Permission =
  | "TAKE_ORDER"
  | "VIEW_KOT"
  | "UPDATE_KOT"
  | "BILLING"
  | "ONLINE_ORDER"
  | "MANAGE_MENU"
  | "MANAGE_TABLES"
  | "MANAGE_STAFF"
  | "INVENTORY"
  | "EXPENSES"
  | "REPORTS";

const MATRIX: Record<Role, Permission[]> = {
  ADMIN: [
    "TAKE_ORDER", "VIEW_KOT", "UPDATE_KOT", "BILLING", "ONLINE_ORDER",
    "MANAGE_MENU", "MANAGE_TABLES", "MANAGE_STAFF", "INVENTORY", "EXPENSES", "REPORTS",
  ],
  MANAGER: ["TAKE_ORDER", "VIEW_KOT", "UPDATE_KOT", "BILLING", "ONLINE_ORDER", "MANAGE_MENU", "INVENTORY", "EXPENSES", "REPORTS"],
  CASHIER: ["TAKE_ORDER", "BILLING", "ONLINE_ORDER", "EXPENSES"],
  WAITER: ["TAKE_ORDER", "VIEW_KOT"],
  KITCHEN: ["VIEW_KOT", "UPDATE_KOT"],
};

export function can(role: Role | undefined, p: Permission): boolean {
  return !!role && MATRIX[role].includes(p);
}

/** Where each role lands after PIN login. */
export function homeFor(role: Role): string {
  if (role === "KITCHEN") return "/kitchen";
  return "/tables";
}
