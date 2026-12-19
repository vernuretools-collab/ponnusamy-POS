import type { SupabaseClient } from "@supabase/supabase-js";
import { MASKED_PIN } from "./pinSecurity";
import type {
  AuditAction,
  AuditLog,
  Bill,
  Category,
  DiningTable,
  Expense,
  ExpenseCategory,
  ExpensePaymentSource,
  InventoryItem,
  InventoryUnit,
  KitchenStation,
  KotStatus,
  KotTicket,
  KotTicketItem,
  MenuItem,
  ModifierGroup,
  Order,
  OrderChannel,
  OrderItem,
  OrderStatus,
  PaymentMethod,
  RecipeLine,
  RestaurantSettings,
  Role,
  Staff,
  StockLog,
  TableStatus,
  Zone,
} from "./types";

export interface PosDataSnapshot {
  settings: RestaurantSettings;
  staff: Staff[];
  zones: Zone[];
  tables: DiningTable[];
  categories: Category[];
  menu: MenuItem[];
  inventory: InventoryItem[];
  recipes: Record<string, RecipeLine[]>;
  stockLogs: StockLog[];
  orders: Order[];
  kots: KotTicket[];
  bills: Bill[];
  auditLogs?: AuditLog[];
  expenses?: Expense[];
  nextOrderNumber: number;
  nextKotNumber: number;
  nextBillNumber: number;
}

// ---------- Row <-> Domain mappers ----------

const toSettingsRow = (s: RestaurantSettings) => ({
  id: "default",
  name: s.name,
  address: s.address,
  phone: s.phone,
  gstin: s.gstin,
  fssai: s.fssai,
  gst_percent: s.gstPercent,
  service_charge_percent: s.serviceChargePercent,
  upi_id: s.upiId ?? "",
  upi_payee_name: s.upiPayeeName ?? "",
  upi_lock_amount: Boolean(s.upiLockAmount),
  multi_station_kot_enabled: Boolean(s.multiStationKotEnabled),
  kitchen_stations: s.kitchenStations ?? [],
  updated_at: new Date().toISOString(),
});

const toSettingsRowNoStations = (s: RestaurantSettings) => ({
  id: "default",
  name: s.name,
  address: s.address,
  phone: s.phone,
  gstin: s.gstin,
  fssai: s.fssai,
  gst_percent: s.gstPercent,
  service_charge_percent: s.serviceChargePercent,
  upi_id: s.upiId ?? "",
  upi_payee_name: s.upiPayeeName ?? "",
  upi_lock_amount: Boolean(s.upiLockAmount),
  updated_at: new Date().toISOString(),
});

const toSettingsRowNoLock = (s: RestaurantSettings) => ({
  id: "default",
  name: s.name,
  address: s.address,
  phone: s.phone,
  gstin: s.gstin,
  fssai: s.fssai,
  gst_percent: s.gstPercent,
  service_charge_percent: s.serviceChargePercent,
  upi_id: s.upiId ?? "",
  upi_payee_name: s.upiPayeeName ?? "",
  updated_at: new Date().toISOString(),
});

const toLegacySettingsRow = (s: RestaurantSettings) => ({
  id: "default",
  name: s.name,
  address: s.address,
  phone: s.phone,
  gstin: s.gstin,
  fssai: s.fssai,
  gst_percent: s.gstPercent,
  service_charge_percent: s.serviceChargePercent,
  updated_at: new Date().toISOString(),
});

const SCHEMA_MISMATCH_RE = /schema cache|column .* does not exist|relation .* does not exist|could not find the/i;
const AUDIT_SCHEMA_MISMATCH_RE = /schema cache|column .* does not exist|relation .* does not exist|audit_logs_action_check/i;

function assertOk(res: { error: { message: string } | null }, context: string) {
  if (res.error) {
    throw new Error(`[${context}] ${res.error.message}`);
  }
}

async function upsertSettingsSafe(client: SupabaseClient, s: RestaurantSettings) {
  const res = await client.from("restaurant_settings").upsert([toSettingsRow(s)]);
  if (!res.error) return;
  if (/multi_station_kot_enabled|kitchen_stations|upi_id|upi_payee_name|upi_lock_amount|schema cache|column/i.test(res.error.message)) {
    const res1 = await client.from("restaurant_settings").upsert([toSettingsRowNoStations(s)]);
    if (!res1.error) return;
    if (/upi_id|upi_payee_name|upi_lock_amount|schema cache|column/i.test(res1.error.message)) {
      const res2 = await client.from("restaurant_settings").upsert([toSettingsRowNoLock(s)]);
      if (!res2.error) return;
      if (/upi_id|upi_payee_name|schema cache|column/i.test(res2.error.message)) {
        const res3 = await client.from("restaurant_settings").upsert([toLegacySettingsRow(s)]);
        assertOk(res3, "restaurant_settings");
        return;
      }
      assertOk(res2, "restaurant_settings");
      return;
    }
    assertOk(res1, "restaurant_settings");
    return;
  }
  assertOk(res, "restaurant_settings");
}

const fromSettingsRow = (r: Record<string, unknown>): RestaurantSettings => ({
  name: String(r.name ?? ""),
  address: String(r.address ?? ""),
  phone: String(r.phone ?? ""),
  gstin: String(r.gstin ?? ""),
  fssai: String(r.fssai ?? ""),
  gstPercent: Number(r.gst_percent ?? 5),
  serviceChargePercent: Number(r.service_charge_percent ?? 0),
  // Leave undefined when the Supabase DB hasn't run the ALTER TABLE migration yet so localStorage values are preserved
  upiId: "upi_id" in r ? String(r.upi_id ?? "") : undefined,
  upiPayeeName: "upi_payee_name" in r ? String(r.upi_payee_name ?? "") : undefined,
  upiLockAmount: "upi_lock_amount" in r ? Boolean(r.upi_lock_amount) : undefined,
  multiStationKotEnabled:
    "multi_station_kot_enabled" in r ? Boolean(r.multi_station_kot_enabled) : undefined,
  kitchenStations:
    "kitchen_stations" in r && Array.isArray(r.kitchen_stations) && r.kitchen_stations.length > 0
      ? (r.kitchen_stations as KitchenStation[])
      : undefined,
});

const toStaffRow = (s: Staff) => ({
  id: s.id,
  name: s.name,
  role: s.role,
  pin: s.pin,
  active: s.active,
});

const fromStaffRow = (r: Record<string, unknown>): Staff => ({
  id: String(r.id),
  name: String(r.name),
  role: r.role as Role,
  pin: MASKED_PIN,
  active: Boolean(r.active),
});

export async function adminUpsertStaffViaServerApi(
  adminPin: string,
  staff: { id: string; name: string; role: Role; active: boolean },
  newPin?: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch("/api/admin/staff", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        adminPin: adminPin.trim(),
        staff: {
          id: staff.id,
          name: staff.name.trim(),
          role: staff.role,
          active: staff.active,
        },
        newPin: newPin?.trim() || undefined,
      }),
    });
    const payload = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    if (!res.ok || !payload?.ok) {
      return { ok: false, error: payload?.error ?? "Could not update staff account." };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Network error while updating staff account." };
  }
}

export async function syncDiffViaServerApi(
  prev: PosDataSnapshot,
  next: PosDataSnapshot
): Promise<void> {
  const res = await fetch("/api/pos/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify({ mode: "diff", prev, next }),
  });
  if (!res.ok) {
    const payload = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(payload?.error ?? `POS sync failed (${res.status})`);
  }
}

export async function seedAllViaServerApi(seed: PosDataSnapshot): Promise<void> {
  const res = await fetch("/api/pos/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify({ mode: "seed", seed }),
  });
  if (!res.ok && res.status !== 409) {
    const payload = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(payload?.error ?? `POS seed failed (${res.status})`);
  }
}

export async function adminUpsertStaffRpc(
  client: SupabaseClient,
  adminPin: string,
  staff: { id: string; name: string; role: Role; active: boolean },
  newPin?: string
): Promise<{ ok: boolean; error?: string; fallbackRequired?: boolean }> {
  const res = await client.rpc("admin_upsert_staff", {
    p_admin_pin: adminPin.trim(),
    p_id: staff.id,
    p_name: staff.name.trim(),
    p_role: staff.role,
    p_pin: newPin?.trim() || null,
    p_active: staff.active,
  });

  if (res.error) {
    if (/admin_upsert_staff|PGRST202|42883|does not exist/i.test(res.error.message)) {
      return { ok: false, fallbackRequired: true };
    }
    return { ok: false, error: res.error.message };
  }

  const payload = res.data as { ok?: boolean; error?: string } | null;
  if (!payload?.ok) {
    return { ok: false, error: payload?.error ?? "Could not update staff." };
  }
  return { ok: true };
}

const toZoneRow = (z: Zone) => ({
  id: z.id,
  name: z.name,
  built_in: z.builtIn,
  color: z.color,
});

const fromZoneRow = (r: Record<string, unknown>): Zone => ({
  id: String(r.id),
  name: String(r.name),
  builtIn: Boolean(r.built_in),
  color: String(r.color ?? "#2563EB"),
});

const toTableRow = (t: DiningTable) => ({
  id: t.id,
  name: t.name,
  seats: t.seats,
  zone_id: t.zoneId,
  status: t.status,
  blocked_reason: t.blockedReason ?? null,
});

const fromTableRow = (r: Record<string, unknown>): DiningTable => ({
  id: String(r.id),
  name: String(r.name),
  seats: Number(r.seats ?? 4),
  zoneId: String(r.zone_id),
  status: r.status as TableStatus,
  blockedReason: r.blocked_reason ? String(r.blocked_reason) : undefined,
});

const toCategoryRow = (c: Category) => ({
  id: c.id,
  name: c.name,
  sort: c.sort,
  kitchen_station_id: c.kitchenStationId ?? null,
});

const toLegacyCategoryRow = (c: Category) => ({
  id: c.id,
  name: c.name,
  sort: c.sort,
});

async function upsertCategoriesSafe(client: SupabaseClient, cats: Category[]) {
  if (cats.length === 0) return;
  const res = await client.from("categories").upsert(cats.map(toCategoryRow));
  if (!res.error) return;
  if (/kitchen_station_id|schema cache|column/i.test(res.error.message)) {
    const res2 = await client.from("categories").upsert(cats.map(toLegacyCategoryRow));
    assertOk(res2, "categories");
    return;
  }
  assertOk(res, "categories");
}

const fromCategoryRow = (r: Record<string, unknown>): Category => ({
  id: String(r.id),
  name: String(r.name),
  sort: Number(r.sort ?? 0),
  kitchenStationId:
    "kitchen_station_id" in r
      ? r.kitchen_station_id
        ? String(r.kitchen_station_id)
        : undefined
      : undefined,
});

const toMenuRow = (m: MenuItem) => ({
  id: m.id,
  name: m.name,
  category_id: m.categoryId,
  price: m.price,
  is_veg: m.isVeg,
  available: m.available,
  image_url: m.imageUrl ?? null,
  modifier_groups: m.modifierGroups ?? [],
  kitchen_station_id: m.kitchenStationId ?? null,
});

const toMenuRowNoStation = (m: MenuItem) => ({
  id: m.id,
  name: m.name,
  category_id: m.categoryId,
  price: m.price,
  is_veg: m.isVeg,
  available: m.available,
  image_url: m.imageUrl ?? null,
  modifier_groups: m.modifierGroups ?? [],
});

const toLegacyMenuRow = (m: MenuItem) => ({
  id: m.id,
  name: m.name,
  category_id: m.categoryId,
  price: m.price,
  is_veg: m.isVeg,
  available: m.available,
  image_url: m.imageUrl ?? null,
});

async function upsertMenuSafe(client: SupabaseClient, items: MenuItem[]) {
  if (items.length === 0) return;
  const res = await client.from("menu_items").upsert(items.map(toMenuRow));
  if (!res.error) return;
  if (/kitchen_station_id|modifier_groups|schema cache|column/i.test(res.error.message)) {
    const res2 = await client.from("menu_items").upsert(items.map(toMenuRowNoStation));
    if (!res2.error) return;
    if (/modifier_groups|schema cache|column/i.test(res2.error.message)) {
      const res3 = await client.from("menu_items").upsert(items.map(toLegacyMenuRow));
      assertOk(res3, "menu_items");
      return;
    }
    assertOk(res2, "menu_items");
    return;
  }
  assertOk(res, "menu_items");
}

const fromMenuRow = (r: Record<string, unknown>): MenuItem => ({
  id: String(r.id),
  name: String(r.name),
  categoryId: String(r.category_id),
  price: Number(r.price ?? 0),
  isVeg: Boolean(r.is_veg),
  available: Boolean(r.available),
  imageUrl: r.image_url ? String(r.image_url) : undefined,
  modifierGroups:
    "modifier_groups" in r && Array.isArray(r.modifier_groups)
      ? (r.modifier_groups as ModifierGroup[])
      : undefined,
  kitchenStationId:
    "kitchen_station_id" in r
      ? r.kitchen_station_id
        ? String(r.kitchen_station_id)
        : undefined
      : undefined,
});

const toInventoryRow = (i: InventoryItem) => ({
  id: i.id,
  name: i.name,
  unit: i.unit,
  current_stock: i.currentStock,
  min_stock: i.minStock,
  cost_per_unit: i.costPerUnit,
  supplier: i.supplier ?? null,
  updated_at: new Date().toISOString(),
});

const fromInventoryRow = (r: Record<string, unknown>): InventoryItem => ({
  id: String(r.id),
  name: String(r.name),
  unit: r.unit as InventoryUnit,
  currentStock: Number(r.current_stock ?? 0),
  minStock: Number(r.min_stock ?? 0),
  costPerUnit: Number(r.cost_per_unit ?? 0),
  supplier: r.supplier ? String(r.supplier) : undefined,
});

const toStockLogRow = (l: StockLog) => ({
  id: l.id,
  inventory_item_id: l.inventoryItemId,
  item_name: l.itemName,
  delta: l.delta,
  unit: l.unit,
  reason: l.reason,
  created_at: l.createdAt,
  staff_name: l.staffName,
});

const fromStockLogRow = (r: Record<string, unknown>): StockLog => ({
  id: String(r.id),
  inventoryItemId: String(r.inventory_item_id),
  itemName: String(r.item_name),
  delta: Number(r.delta ?? 0),
  unit: r.unit as InventoryUnit,
  reason: String(r.reason ?? ""),
  createdAt: String(r.created_at),
  staffName: String(r.staff_name ?? "Staff"),
});

const toOrderRow = (o: Order) => ({
  id: o.id,
  order_number: o.orderNumber,
  channel: o.channel,
  table_id: o.tableId ?? null,
  table_name: o.tableName ?? null,
  external_order_id: o.externalOrderId ?? null,
  items: o.items,
  status: o.status,
  discount_percent: o.discountPercent,
  created_at: o.createdAt,
  staff_name: o.staffName,
});

const fromOrderRow = (r: Record<string, unknown>): Order => ({
  id: String(r.id),
  orderNumber: Number(r.order_number ?? 101),
  channel: r.channel as OrderChannel,
  tableId: r.table_id ? String(r.table_id) : undefined,
  tableName: r.table_name ? String(r.table_name) : undefined,
  externalOrderId: r.external_order_id ? String(r.external_order_id) : undefined,
  items: Array.isArray(r.items) ? (r.items as OrderItem[]) : [],
  status: r.status as OrderStatus,
  discountPercent: Number(r.discount_percent ?? 0),
  createdAt: String(r.created_at),
  staffName: String(r.staff_name ?? "Staff"),
});

const toKotRow = (k: KotTicket) => ({
  id: k.id,
  kot_number: k.kotNumber,
  order_id: k.orderId,
  order_number: k.orderNumber,
  channel: k.channel,
  table_name: k.tableName ?? null,
  external_order_id: k.externalOrderId ?? null,
  station_id: k.stationId ?? null,
  station_name: k.stationName ?? null,
  items: k.items,
  status: k.status,
  created_at: k.createdAt,
  updated_at: k.updatedAt,
});

const toLegacyKotRow = (k: KotTicket) => ({
  id: k.id,
  kot_number: k.kotNumber,
  order_id: k.orderId,
  order_number: k.orderNumber,
  channel: k.channel,
  table_name: k.tableName ?? null,
  external_order_id: k.externalOrderId ?? null,
  items: k.items,
  status: k.status,
  created_at: k.createdAt,
  updated_at: k.updatedAt,
});

async function upsertKotsSafe(client: SupabaseClient, kots: KotTicket[]) {
  if (kots.length === 0) return;
  const res = await client.from("kot_tickets").upsert(kots.map(toKotRow));
  if (!res.error) return;
  if (/station_id|station_name|schema cache|column/i.test(res.error.message)) {
    const res2 = await client.from("kot_tickets").upsert(kots.map(toLegacyKotRow));
    assertOk(res2, "kot_tickets");
    return;
  }
  assertOk(res, "kot_tickets");
}

const fromKotRow = (r: Record<string, unknown>): KotTicket => ({
  id: String(r.id),
  kotNumber: Number(r.kot_number ?? 1),
  orderId: String(r.order_id),
  orderNumber: Number(r.order_number ?? 101),
  channel: r.channel as OrderChannel,
  tableName: r.table_name ? String(r.table_name) : undefined,
  externalOrderId: r.external_order_id ? String(r.external_order_id) : undefined,
  stationId: r.station_id ? String(r.station_id) : undefined,
  stationName: r.station_name ? String(r.station_name) : undefined,
  items: Array.isArray(r.items) ? (r.items as KotTicketItem[]) : [],
  status: r.status as KotStatus,
  createdAt: String(r.created_at),
  updatedAt: String(r.updated_at),
});

const toBillRow = (b: Bill) => ({
  id: b.id,
  bill_number: b.billNumber,
  order_id: b.orderId,
  channel: b.channel,
  table_name: b.tableName ?? null,
  external_order_id: b.externalOrderId ?? null,
  items: b.items,
  subtotal: b.subtotal,
  discount_percent: b.discountPercent,
  discount_amount: b.discountAmount,
  cgst: b.cgst,
  sgst: b.sgst,
  total: b.total,
  payment_method: b.paymentMethod,
  payment_split: b.paymentSplit ?? null,
  paid_at: b.paidAt,
  staff_name: b.staffName,
  voided: Boolean(b.voided),
  void_reason: b.voidReason ?? null,
  voided_by: b.voidedBy ?? null,
  voided_at: b.voidedAt ?? null,
});

const toLegacyBillRow = (b: Bill) => ({
  id: b.id,
  bill_number: b.billNumber,
  order_id: b.orderId,
  channel: b.channel,
  table_name: b.tableName ?? null,
  external_order_id: b.externalOrderId ?? null,
  items: b.items,
  subtotal: b.subtotal,
  discount_percent: b.discountPercent,
  discount_amount: b.discountAmount,
  cgst: b.cgst,
  sgst: b.sgst,
  total: b.total,
  payment_method: b.paymentMethod,
  paid_at: b.paidAt,
  staff_name: b.staffName,
});

async function upsertBillsSafe(client: SupabaseClient, bills: Bill[]) {
  if (!bills.length) return;
  const res = await client.from("bills").upsert(bills.map(toBillRow));
  if (!res.error) return;
  if (/payment_split|voided|void_reason|voided_by|voided_at|schema cache|column/i.test(res.error.message)) {
    const res2 = await client.from("bills").upsert(bills.map(toLegacyBillRow));
    assertOk(res2, "bills");
    return;
  }
  assertOk(res, "bills");
}

const fromBillRow = (r: Record<string, unknown>): Bill => ({
  id: String(r.id),
  billNumber: Number(r.bill_number ?? 1001),
  orderId: String(r.order_id),
  channel: r.channel as OrderChannel,
  tableName: r.table_name ? String(r.table_name) : undefined,
  externalOrderId: r.external_order_id ? String(r.external_order_id) : undefined,
  items: Array.isArray(r.items) ? (r.items as OrderItem[]) : [],
  subtotal: Number(r.subtotal ?? 0),
  discountPercent: Number(r.discount_percent ?? 0),
  discountAmount: Number(r.discount_amount ?? 0),
  cgst: Number(r.cgst ?? 0),
  sgst: Number(r.sgst ?? 0),
  total: Number(r.total ?? 0),
  paymentMethod: r.payment_method as PaymentMethod,
  paymentSplit:
    "payment_split" in r && r.payment_split && typeof r.payment_split === "object" && !Array.isArray(r.payment_split)
      ? (r.payment_split as Partial<Record<PaymentMethod, number>>)
      : undefined,
  paidAt: String(r.paid_at),
  staffName: String(r.staff_name ?? "Cashier"),
  voided: "voided" in r ? Boolean(r.voided) : undefined,
  voidReason: "void_reason" in r && r.void_reason ? String(r.void_reason) : undefined,
  voidedBy: "voided_by" in r && r.voided_by ? String(r.voided_by) : undefined,
  voidedAt: "voided_at" in r && r.voided_at ? String(r.voided_at) : undefined,
});

const toAuditLogRow = (a: AuditLog) => ({
  id: a.id,
  action: a.action,
  ref_label: a.refLabel,
  details: a.details,
  amount: a.amount,
  reason: a.reason,
  requested_by: a.requestedBy,
  approved_by: a.approvedBy,
  created_at: a.createdAt,
});

const fromAuditLogRow = (r: Record<string, unknown>): AuditLog => ({
  id: String(r.id),
  action: r.action as AuditAction,
  refLabel: String(r.ref_label ?? ""),
  details: String(r.details ?? ""),
  amount: Number(r.amount ?? 0),
  reason: String(r.reason ?? ""),
  requestedBy: String(r.requested_by ?? "Staff"),
  approvedBy: String(r.approved_by ?? "Manager"),
  createdAt: String(r.created_at),
});

const toExpenseRow = (e: Expense) => ({
  id: e.id,
  title: e.title,
  category: e.category,
  amount: e.amount,
  payment_source: e.paymentSource,
  paid_to: e.paidTo ?? null,
  note: e.note ?? null,
  created_at: e.createdAt,
  recorded_by: e.recordedBy,
  voided: Boolean(e.voided),
  void_reason: e.voidReason ?? null,
  voided_by: e.voidedBy ?? null,
  voided_at: e.voidedAt ?? null,
});

const fromExpenseRow = (r: Record<string, unknown>): Expense => ({
  id: String(r.id),
  title: String(r.title ?? ""),
  category: (r.category as ExpenseCategory) ?? "OTHER",
  amount: Number(r.amount ?? 0),
  paymentSource: (r.payment_source as ExpensePaymentSource) ?? "CASH",
  paidTo: r.paid_to ? String(r.paid_to) : undefined,
  note: r.note ? String(r.note) : undefined,
  createdAt: String(r.created_at),
  recordedBy: String(r.recorded_by ?? "Cashier"),
  voided: Boolean(r.voided),
  voidReason: r.void_reason ? String(r.void_reason) : undefined,
  voidedBy: r.voided_by ? String(r.voided_by) : undefined,
  voidedAt: r.voided_at ? String(r.voided_at) : undefined,
});

// ---------- Fetch & Auto-Seed ----------

export async function fetchAllFromSupabase(
  client: SupabaseClient,
  seedFallback: PosDataSnapshot
): Promise<{
  data: PosDataSnapshot;
  isEmptyDb: boolean;
  hasCategoryStationCol?: boolean;
  hasMenuStationCol?: boolean;
}> {
  const [
    settingsRes,
    staffRes,
    zonesRes,
    tablesRes,
    categoriesRes,
    menuRes,
    inventoryRes,
    recipesRes,
    stockLogsRes,
    ordersRes,
    kotsRes,
    billsRes,
    auditRes,
    expensesRes,
  ] = await Promise.all([
    client.from("restaurant_settings").select("*").eq("id", "default").maybeSingle(),
    client.from("staff").select("id, name, role, active, created_at").order("created_at", { ascending: true }),
    client.from("zones").select("*").order("created_at", { ascending: true }),
    client.from("dining_tables").select("*").order("created_at", { ascending: true }),
    client.from("categories").select("*").order("sort", { ascending: true }),
    client.from("menu_items").select("*").order("created_at", { ascending: true }),
    client.from("inventory_items").select("*").order("name", { ascending: true }),
    client.from("dish_recipes").select("*"),
    client.from("stock_logs").select("*").order("created_at", { ascending: false }).limit(150),
    client.from("orders").select("*").order("created_at", { ascending: false }).limit(300),
    client.from("kot_tickets").select("*").order("created_at", { ascending: false }).limit(300),
    client.from("bills").select("*").order("paid_at", { ascending: false }).limit(500),
    client.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(300),
    client.from("expenses").select("*").order("created_at", { ascending: false }).limit(500),
  ]);

  const firstError = [
    settingsRes.error,
    staffRes.error,
    zonesRes.error,
    tablesRes.error,
    categoriesRes.error,
    menuRes.error,
    inventoryRes.error,
    recipesRes.error,
    stockLogsRes.error,
    ordersRes.error,
    kotsRes.error,
    billsRes.error,
  ].find(Boolean);

  if (firstError) {
    throw new Error(firstError.message);
  }

  const staffRows = staffRes.data ?? [];
  const zoneRows = zonesRes.data ?? [];
  if (staffRows.length === 0 && zoneRows.length === 0) {
    return { data: seedFallback, isEmptyDb: true };
  }

  const recipes: Record<string, RecipeLine[]> = {};
  for (const row of recipesRes.data ?? []) {
    const menuId = String(row.menu_item_id);
    if (!recipes[menuId]) recipes[menuId] = [];
    recipes[menuId].push({
      inventoryItemId: String(row.inventory_item_id),
      qtyPerDish: Number(row.qty_per_dish ?? 0),
    });
  }

  const orders = (ordersRes.data ?? []).map(fromOrderRow);
  const kots = (kotsRes.data ?? []).map(fromKotRow);
  const bills = (billsRes.data ?? []).map(fromBillRow);

  const seedImgById = Object.fromEntries(seedFallback.menu.map((m) => [m.id, m.imageUrl]));
  const seedModById = Object.fromEntries(seedFallback.menu.map((m) => [m.id, m.modifierGroups]));
  const menu = (menuRes.data ?? []).map((row) => {
    const item = fromMenuRow(row);
    return {
      ...item,
      imageUrl: item.imageUrl ?? seedImgById[item.id],
      modifierGroups: item.modifierGroups !== undefined ? item.modifierGroups : seedModById[item.id],
    };
  });

  const maxOrderNum = orders.reduce((m, o) => Math.max(m, o.orderNumber), 100);
  const maxKotNum = kots.reduce((m, k) => Math.max(m, k.kotNumber), 0);
  const maxBillNum = bills.reduce((m, b) => Math.max(m, b.billNumber), 1000);

  const zones = zoneRows.map(fromZoneRow);
  const zoneOrder = new Map(zones.map((z, idx) => [z.id, idx]));
  const tables = (tablesRes.data ?? [])
    .map(fromTableRow)
    .sort((a, b) => {
      const za = zoneOrder.get(a.zoneId) ?? 999;
      const zb = zoneOrder.get(b.zoneId) ?? 999;
      if (za !== zb) return za - zb;
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
    });

  const hasCategoryStationCol =
    (categoriesRes.data ?? []).length === 0 ||
    "kitchen_station_id" in ((categoriesRes.data ?? [])[0] as Record<string, unknown>);
  const hasMenuStationCol =
    (menuRes.data ?? []).length === 0 ||
    "kitchen_station_id" in ((menuRes.data ?? [])[0] as Record<string, unknown>);

  return {
    isEmptyDb: false,
    hasCategoryStationCol,
    hasMenuStationCol,
    data: {
      settings: settingsRes.data ? fromSettingsRow(settingsRes.data) : seedFallback.settings,
      staff: staffRows.map(fromStaffRow),
      zones,
      tables,
      categories: (categoriesRes.data ?? []).map(fromCategoryRow),
      menu,
      inventory: (inventoryRes.data ?? []).map(fromInventoryRow),
      recipes,
      stockLogs: (stockLogsRes.data ?? []).map(fromStockLogRow),
      orders,
      kots,
      bills,
      auditLogs: auditRes.error ? undefined : (auditRes.data ?? []).map(fromAuditLogRow),
      expenses: expensesRes.error ? undefined : (expensesRes.data ?? []).map(fromExpenseRow),
      nextOrderNumber: maxOrderNum + 1,
      nextKotNumber: maxKotNum + 1,
      nextBillNumber: maxBillNum + 1,
    },
  };
}

export async function seedAllToSupabase(client: SupabaseClient, seed: PosDataSnapshot): Promise<void> {
  // Parents first (respecting foreign keys)
  await upsertSettingsSafe(client, seed.settings);
  if (seed.staff.length) {
    // Prefer SECURITY DEFINER RPC so seed PINs are immediately bcrypt-hashed on migrated DBs
    let usedFallback = false;
    for (const s of seed.staff) {
      const rpc = await adminUpsertStaffRpc(client, seed.staff[0]?.pin ?? "1111", s, s.pin);
      if (rpc.fallbackRequired) {
        usedFallback = true;
        break;
      }
      if (!rpc.ok) {
        throw new Error(`[seed staff rpc] ${rpc.error ?? "Failed"}`);
      }
    }
    if (usedFallback) {
      assertOk(await client.from("staff").upsert(seed.staff.map(toStaffRow)), "seed staff");
    }
  }
  if (seed.zones.length) assertOk(await client.from("zones").upsert(seed.zones.map(toZoneRow)), "seed zones");
  if (seed.categories.length) await upsertCategoriesSafe(client, seed.categories);
  if (seed.inventory.length) {
    assertOk(await client.from("inventory_items").upsert(seed.inventory.map(toInventoryRow)), "seed inventory_items");
  }

  // Children next
  if (seed.tables.length) {
    assertOk(await client.from("dining_tables").upsert(seed.tables.map(toTableRow)), "seed dining_tables");
  }
  if (seed.menu.length) await upsertMenuSafe(client, seed.menu);

  const recipeRows = Object.entries(seed.recipes).flatMap(([menuItemId, lines]) =>
    lines.map((l) => ({
      menu_item_id: menuItemId,
      inventory_item_id: l.inventoryItemId,
      qty_per_dish: l.qtyPerDish,
    }))
  );
  if (recipeRows.length) assertOk(await client.from("dish_recipes").upsert(recipeRows), "seed dish_recipes");
}

// ---------- Diff-based Incremental Sync ----------

function diffById<T extends { id: string }>(prev: T[], next: T[]) {
  const prevMap = new Map(prev.map((x) => [x.id, JSON.stringify(x)]));
  const nextIds = new Set(next.map((x) => x.id));

  const upserts = next.filter((x) => prevMap.get(x.id) !== JSON.stringify(x));
  const deletes = prev.filter((x) => !nextIds.has(x.id)).map((x) => x.id);
  return { upserts, deletes };
}

export async function syncDiffToSupabase(
  client: SupabaseClient,
  prev: PosDataSnapshot,
  next: PosDataSnapshot
): Promise<void> {
  const ops: Promise<unknown>[] = [];

  // 1. Settings
  if (JSON.stringify(prev.settings) !== JSON.stringify(next.settings)) {
    ops.push(upsertSettingsSafe(client, next.settings));
  }

  // 2. Compute diffs for all id-keyed collections
  const staffDiff = diffById(prev.staff, next.staff);
  const zonesDiff = diffById(prev.zones, next.zones);
  const tablesDiff = diffById(prev.tables, next.tables);
  const categoriesDiff = diffById(prev.categories, next.categories);
  const menuDiff = diffById(prev.menu, next.menu);
  const invDiff = diffById(prev.inventory, next.inventory);
  const logsDiff = diffById(prev.stockLogs, next.stockLogs);
  const ordersDiff = diffById(prev.orders, next.orders);
  const kotsDiff = diffById(prev.kots, next.kots);
  const billsDiff = diffById(prev.bills, next.bills);
  const auditDiff = diffById(prev.auditLogs ?? [], next.auditLogs ?? []);
  const expensesDiff = diffById(prev.expenses ?? [], next.expenses ?? []);

  // Upsert parent tables first so FK constraints always succeed
  if (zonesDiff.upserts.length) {
    assertOk(await client.from("zones").upsert(zonesDiff.upserts.map(toZoneRow)), "zones");
  }
  if (categoriesDiff.upserts.length) await upsertCategoriesSafe(client, categoriesDiff.upserts);
  if (invDiff.upserts.length) {
    assertOk(await client.from("inventory_items").upsert(invDiff.upserts.map(toInventoryRow)), "inventory_items");
  }
  if (menuDiff.upserts.length) await upsertMenuSafe(client, menuDiff.upserts);

  // Upsert remaining tables in parallel (throw on any real network/DB failure so offline queue preserves edits)
  // Staff writes are routed through admin_upsert_staff RPC on migrated DBs;
  // only attempt legacy direct upsert if staff rows still carry raw unmasked PINs.
  const legacyStaffUpserts = staffDiff.upserts.filter((s) => s.pin && s.pin !== MASKED_PIN);
  if (legacyStaffUpserts.length) {
    ops.push(
      Promise.resolve(client.from("staff").upsert(legacyStaffUpserts.map(toStaffRow))).then((res) => {
        if (res.error && /permission denied|42501/i.test(res.error.message)) {
          return; // Expected on hardened DBs where staff writes go through admin_upsert_staff RPC
        }
        assertOk(res, "staff");
      })
    );
  }
  if (tablesDiff.upserts.length) {
    ops.push(
      Promise.resolve(client.from("dining_tables").upsert(tablesDiff.upserts.map(toTableRow))).then((res) =>
        assertOk(res, "dining_tables")
      )
    );
  }
  if (logsDiff.upserts.length) {
    ops.push(
      Promise.resolve(client.from("stock_logs").upsert(logsDiff.upserts.map(toStockLogRow))).then((res) =>
        assertOk(res, "stock_logs")
      )
    );
  }
  if (ordersDiff.upserts.length) {
    ops.push(
      Promise.resolve(client.from("orders").upsert(ordersDiff.upserts.map(toOrderRow))).then((res) =>
        assertOk(res, "orders")
      )
    );
  }
  if (kotsDiff.upserts.length) ops.push(upsertKotsSafe(client, kotsDiff.upserts));
  if (billsDiff.upserts.length) ops.push(upsertBillsSafe(client, billsDiff.upserts));
  if (auditDiff.upserts.length) {
    ops.push(
      Promise.resolve(client.from("audit_logs").upsert(auditDiff.upserts.map(toAuditLogRow))).then((res) => {
        if (!res.error) return;
        if (AUDIT_SCHEMA_MISMATCH_RE.test(res.error.message)) {
          console.warn(
            "[POS Sync] audit_logs upsert skipped (ensure audit_logs table & action constraints exist in Supabase):",
            res.error.message
          );
          return;
        }
        assertOk(res, "audit_logs");
      })
    );
  }
  if (expensesDiff.upserts.length) {
    ops.push(
      Promise.resolve(client.from("expenses").upsert(expensesDiff.upserts.map(toExpenseRow))).then((res) => {
        if (!res.error) return;
        if (SCHEMA_MISMATCH_RE.test(res.error.message)) {
          console.warn(
            "[POS Sync] expenses upsert skipped (run pos/supabase/schema.sql in Supabase SQL Editor to create public.expenses):",
            res.error.message
          );
          return;
        }
        assertOk(res, "expenses");
      })
    );
  }

  // Recipes diff (per menuItemId)
  if (JSON.stringify(prev.recipes) !== JSON.stringify(next.recipes)) {
    const allMenuIds = new Set([...Object.keys(prev.recipes), ...Object.keys(next.recipes)]);
    for (const menuItemId of allMenuIds) {
      const prevLines = prev.recipes[menuItemId] ?? [];
      const nextLines = next.recipes[menuItemId] ?? [];
      if (JSON.stringify(prevLines) !== JSON.stringify(nextLines)) {
        assertOk(await client.from("dish_recipes").delete().eq("menu_item_id", menuItemId), "dish_recipes delete");
        if (nextLines.length > 0) {
          assertOk(
            await client.from("dish_recipes").upsert(
              nextLines.map((l) => ({
                menu_item_id: menuItemId,
                inventory_item_id: l.inventoryItemId,
                qty_per_dish: l.qtyPerDish,
              }))
            ),
            "dish_recipes upsert"
          );
        }
      }
    }
  }

  // Delete child rows before parent rows
  if (tablesDiff.deletes.length) {
    assertOk(await client.from("dining_tables").delete().in("id", tablesDiff.deletes), "dining_tables delete");
  }
  if (menuDiff.deletes.length) {
    assertOk(await client.from("menu_items").delete().in("id", menuDiff.deletes), "menu_items delete");
  }
  if (invDiff.deletes.length) {
    assertOk(await client.from("inventory_items").delete().in("id", invDiff.deletes), "inventory_items delete");
  }
  if (zonesDiff.deletes.length) {
    assertOk(await client.from("zones").delete().in("id", zonesDiff.deletes), "zones delete");
  }
  if (categoriesDiff.deletes.length) {
    assertOk(await client.from("categories").delete().in("id", categoriesDiff.deletes), "categories delete");
  }
  if (ordersDiff.deletes.length) {
    ops.push(
      Promise.resolve(client.from("orders").delete().in("id", ordersDiff.deletes)).then((res) =>
        assertOk(res, "orders delete")
      )
    );
  }
  if (kotsDiff.deletes.length) {
    ops.push(
      Promise.resolve(client.from("kot_tickets").delete().in("id", kotsDiff.deletes)).then((res) =>
        assertOk(res, "kot_tickets delete")
      )
    );
  }

  if (ops.length) await Promise.all(ops);
}

export const REALTIME_TABLES = [
  "restaurant_settings",
  "staff",
  "zones",
  "dining_tables",
  "categories",
  "menu_items",
  "inventory_items",
  "dish_recipes",
  "stock_logs",
  "orders",
  "kot_tickets",
  "bills",
  "audit_logs",
  "expenses",
] as const;
