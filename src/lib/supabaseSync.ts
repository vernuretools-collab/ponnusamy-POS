import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  AuditAction,
  AuditLog,
  Bill,
  Category,
  DiningTable,
  InventoryItem,
  InventoryUnit,
  KotStatus,
  KotTicket,
  KotTicketItem,
  MenuItem,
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

async function upsertSettingsSafe(client: SupabaseClient, s: RestaurantSettings) {
  const res = await client.from("restaurant_settings").upsert([toSettingsRow(s)]);
  if (!res.error) return;
  if (/upi_id|upi_payee_name|upi_lock_amount|schema cache|column/i.test(res.error.message)) {
    // Step 2: retry with upi_id + upi_payee_name (in case only upi_lock_amount column is missing)
    const res2 = await client.from("restaurant_settings").upsert([toSettingsRowNoLock(s)]);
    if (!res2.error) return;
    if (/upi_id|upi_payee_name|schema cache|column/i.test(res2.error.message)) {
      // Step 3: legacy schema without any UPI columns
      await client.from("restaurant_settings").upsert([toLegacySettingsRow(s)]);
    }
  }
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
  pin: String(r.pin),
  active: Boolean(r.active),
});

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
});

const fromCategoryRow = (r: Record<string, unknown>): Category => ({
  id: String(r.id),
  name: String(r.name),
  sort: Number(r.sort ?? 0),
});

const toMenuRow = (m: MenuItem) => ({
  id: m.id,
  name: m.name,
  category_id: m.categoryId,
  price: m.price,
  is_veg: m.isVeg,
  available: m.available,
  image_url: m.imageUrl ?? null,
});

const fromMenuRow = (r: Record<string, unknown>): MenuItem => ({
  id: String(r.id),
  name: String(r.name),
  categoryId: String(r.category_id),
  price: Number(r.price ?? 0),
  isVeg: Boolean(r.is_veg),
  available: Boolean(r.available),
  imageUrl: r.image_url ? String(r.image_url) : undefined,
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
  items: k.items,
  status: k.status,
  created_at: k.createdAt,
  updated_at: k.updatedAt,
});

const fromKotRow = (r: Record<string, unknown>): KotTicket => ({
  id: String(r.id),
  kotNumber: Number(r.kot_number ?? 1),
  orderId: String(r.order_id),
  orderNumber: Number(r.order_number ?? 101),
  channel: r.channel as OrderChannel,
  tableName: r.table_name ? String(r.table_name) : undefined,
  externalOrderId: r.external_order_id ? String(r.external_order_id) : undefined,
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
  if (res.error && /voided|void_reason|voided_by|voided_at|schema cache|column/i.test(res.error.message)) {
    await client.from("bills").upsert(bills.map(toLegacyBillRow));
  }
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

// ---------- Fetch & Auto-Seed ----------

export async function fetchAllFromSupabase(
  client: SupabaseClient,
  seedFallback: PosDataSnapshot
): Promise<{ data: PosDataSnapshot; isEmptyDb: boolean }> {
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
  ] = await Promise.all([
    client.from("restaurant_settings").select("*").eq("id", "default").maybeSingle(),
    client.from("staff").select("*").order("created_at", { ascending: true }),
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
  const menu = (menuRes.data ?? []).map((row) => {
    const item = fromMenuRow(row);
    return item.imageUrl ? item : { ...item, imageUrl: seedImgById[item.id] };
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

  return {
    isEmptyDb: false,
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
      nextOrderNumber: maxOrderNum + 1,
      nextKotNumber: maxKotNum + 1,
      nextBillNumber: maxBillNum + 1,
    },
  };
}

export async function seedAllToSupabase(client: SupabaseClient, seed: PosDataSnapshot): Promise<void> {
  // Parents first (respecting foreign keys)
  await upsertSettingsSafe(client, seed.settings);
  if (seed.staff.length) await client.from("staff").upsert(seed.staff.map(toStaffRow));
  if (seed.zones.length) await client.from("zones").upsert(seed.zones.map(toZoneRow));
  if (seed.categories.length) await client.from("categories").upsert(seed.categories.map(toCategoryRow));
  if (seed.inventory.length) await client.from("inventory_items").upsert(seed.inventory.map(toInventoryRow));

  // Children next
  if (seed.tables.length) await client.from("dining_tables").upsert(seed.tables.map(toTableRow));
  if (seed.menu.length) await client.from("menu_items").upsert(seed.menu.map(toMenuRow));

  const recipeRows = Object.entries(seed.recipes).flatMap(([menuItemId, lines]) =>
    lines.map((l) => ({
      menu_item_id: menuItemId,
      inventory_item_id: l.inventoryItemId,
      qty_per_dish: l.qtyPerDish,
    }))
  );
  if (recipeRows.length) await client.from("dish_recipes").upsert(recipeRows);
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

  // Upsert parent tables first so FK constraints always succeed
  if (zonesDiff.upserts.length) await client.from("zones").upsert(zonesDiff.upserts.map(toZoneRow));
  if (categoriesDiff.upserts.length) await client.from("categories").upsert(categoriesDiff.upserts.map(toCategoryRow));
  if (invDiff.upserts.length) await client.from("inventory_items").upsert(invDiff.upserts.map(toInventoryRow));
  if (menuDiff.upserts.length) await client.from("menu_items").upsert(menuDiff.upserts.map(toMenuRow));

  // Upsert remaining tables in parallel
  if (staffDiff.upserts.length) ops.push(Promise.resolve(client.from("staff").upsert(staffDiff.upserts.map(toStaffRow))));
  if (tablesDiff.upserts.length) ops.push(Promise.resolve(client.from("dining_tables").upsert(tablesDiff.upserts.map(toTableRow))));
  if (logsDiff.upserts.length) ops.push(Promise.resolve(client.from("stock_logs").upsert(logsDiff.upserts.map(toStockLogRow))));
  if (ordersDiff.upserts.length) ops.push(Promise.resolve(client.from("orders").upsert(ordersDiff.upserts.map(toOrderRow))));
  if (kotsDiff.upserts.length) ops.push(Promise.resolve(client.from("kot_tickets").upsert(kotsDiff.upserts.map(toKotRow))));
  if (billsDiff.upserts.length) ops.push(upsertBillsSafe(client, billsDiff.upserts));
  if (auditDiff.upserts.length) {
    ops.push(
      Promise.resolve(client.from("audit_logs").upsert(auditDiff.upserts.map(toAuditLogRow))).catch(() => {
        /* ignore if audit_logs table not yet created in Supabase */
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
        await client.from("dish_recipes").delete().eq("menu_item_id", menuItemId);
        if (nextLines.length > 0) {
          await client.from("dish_recipes").upsert(
            nextLines.map((l) => ({
              menu_item_id: menuItemId,
              inventory_item_id: l.inventoryItemId,
              qty_per_dish: l.qtyPerDish,
            }))
          );
        }
      }
    }
  }

  // Delete child rows before parent rows
  if (tablesDiff.deletes.length) await client.from("dining_tables").delete().in("id", tablesDiff.deletes);
  if (menuDiff.deletes.length) await client.from("menu_items").delete().in("id", menuDiff.deletes);
  if (invDiff.deletes.length) await client.from("inventory_items").delete().in("id", invDiff.deletes);
  if (zonesDiff.deletes.length) await client.from("zones").delete().in("id", zonesDiff.deletes);
  if (categoriesDiff.deletes.length) await client.from("categories").delete().in("id", categoriesDiff.deletes);
  if (staffDiff.deletes.length) ops.push(Promise.resolve(client.from("staff").delete().in("id", staffDiff.deletes)));
  if (ordersDiff.deletes.length) ops.push(Promise.resolve(client.from("orders").delete().in("id", ordersDiff.deletes)));
  if (kotsDiff.deletes.length) ops.push(Promise.resolve(client.from("kot_tickets").delete().in("id", kotsDiff.deletes)));
  if (billsDiff.deletes.length) ops.push(Promise.resolve(client.from("bills").delete().in("id", billsDiff.deletes)));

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
] as const;
