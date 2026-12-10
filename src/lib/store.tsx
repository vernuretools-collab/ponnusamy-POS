"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  SEED_CATEGORIES,
  SEED_INVENTORY,
  SEED_MENU,
  SEED_RECIPES,
  SEED_SETTINGS,
  SEED_STAFF,
  SEED_TABLES,
  SEED_ZONES,
} from "./seed";
import { getSupabaseClient, isSupabaseConfigured } from "./supabase";
import {
  fetchAllFromSupabase,
  REALTIME_TABLES,
  seedAllToSupabase,
  syncDiffToSupabase,
  type PosDataSnapshot,
} from "./supabaseSync";
import type {
  AuditLog,
  Bill,
  Category,
  DiningTable,
  InventoryItem,
  KotStatus,
  KotTicket,
  MenuItem,
  Order,
  OrderChannel,
  OrderItem,
  PaymentMethod,
  RecipeLine,
  RestaurantSettings,
  Staff,
  StockLog,
  WaiterCall,
  WaiterCallReason,
  Zone,
} from "./types";

export type SyncStatus = "cloud" | "syncing" | "offline" | "local";

type Data = PosDataSnapshot;

const SEED: Data = {
  settings: SEED_SETTINGS,
  staff: SEED_STAFF,
  zones: SEED_ZONES,
  tables: SEED_TABLES,
  categories: SEED_CATEGORIES,
  menu: SEED_MENU,
  inventory: SEED_INVENTORY,
  recipes: SEED_RECIPES,
  stockLogs: [],
  orders: [],
  kots: [],
  bills: [],
  auditLogs: [],
  nextOrderNumber: 101,
  nextKotNumber: 1,
  nextBillNumber: 1001,
};

const DATA_KEY = "ponnusami-pos:data:v2";
const OFFLINE_BASE_KEY = "ponnusami-pos:offline-base:v1";
const WAITER_CALLS_KEY = "ponnusami-pos:waiter-calls:v1";
const SESSION_KEY = "ponnusami-pos:session";

export const uid = (p: string) => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function getUnbilledItems(order: Order): OrderItem[] {
  return order.items
    .map((item) => {
      const remaining = Math.max(0, item.qty - (item.billedQty ?? 0));
      return remaining > 0 ? { ...item, qty: remaining } : null;
    })
    .filter((i): i is OrderItem => i !== null);
}

export function calcItemsTotals(
  items: Pick<OrderItem, "price" | "qty">[],
  discountPercent: number,
  gstPercent: number
) {
  const subtotal = items.reduce((sum, item) => sum + item.price * item.qty, 0);
  const discountAmount = Math.round((subtotal * (discountPercent || 0)) / 100);
  const taxable = Math.max(0, subtotal - discountAmount);
  const halfGst = Number(((taxable * (gstPercent / 2)) / 100).toFixed(2));
  const total = Math.round(taxable + halfGst * 2);
  return { subtotal, discountAmount, taxable, cgst: halfGst, sgst: halfGst, total };
}

export function calcTotals(order: Order, gstPercent: number) {
  return calcItemsTotals(getUnbilledItems(order), order.discountPercent || 0, gstPercent);
}

interface Store extends Data {
  ready: boolean;
  syncStatus: SyncStatus;
  pendingOfflineSync: boolean;
  currentStaff: Staff | null;
  login: (pin: string) => Staff | null;
  logout: () => void;

  addZone: (name: string, color: string) => void;
  updateZone: (id: string, patch: Partial<Omit<Zone, "id" | "builtIn">>) => void;
  deleteZone: (id: string) => { ok: boolean; error?: string };

  addTable: (t: Omit<DiningTable, "id" | "status">) => { ok: boolean; error?: string };
  updateTable: (id: string, patch: Partial<Omit<DiningTable, "id">>) => { ok: boolean; error?: string };
  deleteTable: (id: string) => { ok: boolean; error?: string };
  blockTable: (id: string, reason: string) => void;
  unblockTable: (id: string) => void;

  addMenuItem: (m: Omit<MenuItem, "id">) => void;
  updateMenuItem: (id: string, patch: Partial<Omit<MenuItem, "id">>) => void;
  deleteMenuItem: (id: string) => void;

  // Inventory & Recipes
  addInventoryItem: (item: Omit<InventoryItem, "id">) => void;
  updateInventoryItem: (id: string, patch: Partial<Omit<InventoryItem, "id">>) => void;
  deleteInventoryItem: (id: string) => void;
  adjustStock: (id: string, delta: number, reason: string) => void;
  setDishRecipe: (menuItemId: string, lines: RecipeLine[]) => void;

  // Orders, KOT & Billing
  openTableOrder: (tableId: string) => string | null;
  createQuickOrder: (channel: Exclude<OrderChannel, "DINE_IN">, externalOrderId?: string) => string;
  addItemToOrder: (orderId: string, menuItem: MenuItem) => void;
  updateOrderItemQty: (orderId: string, itemId: string, delta: number) => void;
  updateOrderItemNote: (orderId: string, itemId: string, note: string) => void;
  setOrderDiscount: (orderId: string, discountPercent: number) => void;
  sendKot: (orderId: string) => { ok: boolean; ticket?: KotTicket; error?: string };
  updateKotStatus: (kotId: string, status: KotStatus) => void;
  markOrderBilled: (orderId: string) => void;
  transferTable: (orderId: string, targetTableId: string) => { ok: boolean; tableName?: string; error?: string };
  settleOrder: (
    orderId: string,
    method: PaymentMethod,
    paymentSplit?: Partial<Record<PaymentMethod, number>>
  ) => { ok: boolean; bill?: Bill; error?: string };
  settlePartialOrder: (
    orderId: string,
    selectedQtyByItemId: Record<string, number>,
    method: PaymentMethod,
    paymentSplit?: Partial<Record<PaymentMethod, number>>
  ) => { ok: boolean; bill?: Bill; orderClosed?: boolean; error?: string };
  cancelEmptyOrder: (orderId: string) => void;
  importOnlineOrder: (order: Order, kot: KotTicket) => void;

  // Anti-Theft Void / Cancel KOT & Bill Audit Log
  auditLogs: AuditLog[];
  cancelKotItem: (
    orderId: string,
    itemId: string,
    reason: string,
    managerPin: string,
    cancelQty?: number
  ) => { ok: boolean; error?: string; approvedBy?: string; cancelledQty?: number };
  voidBill: (
    billId: string,
    reason: string,
    managerPin: string
  ) => { ok: boolean; error?: string; approvedBy?: string };

  // Staff & Restaurant Settings
  addStaff: (member: Omit<Staff, "id">) => { ok: boolean; error?: string };
  updateStaff: (id: string, patch: Partial<Omit<Staff, "id">>) => { ok: boolean; error?: string };
  updateSettings: (patch: Partial<RestaurantSettings>) => void;

  // Live Customer Table Tablet -> Waiter Call Bell
  waiterCalls: WaiterCall[];
  callWaiter: (tableId: string, reason?: WaiterCallReason) => WaiterCall | null;
  dismissWaiterCall: (callId: string) => void;

  resetDemoData: () => void;
}

const Ctx = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Data>(SEED);
  const [staffId, setStaffId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(isSupabaseConfigured ? "syncing" : "local");
  const [pendingOfflineSync, setPendingOfflineSync] = useState(false);
  const [waiterCalls, setWaiterCalls] = useState<WaiterCall[]>([]);

  const prevDataRef = useRef<Data | null>(null);
  const lastRemoteRef = useRef<Data | null>(null);
  const latestDataRef = useRef<Data>(SEED);
  const writeQueueRef = useRef<Promise<void>>(Promise.resolve());
  const inFlightWritesRef = useRef(0);
  const callChannelRef = useRef<ReturnType<NonNullable<ReturnType<typeof getSupabaseClient>>["channel"]> | null>(null);

  const readOfflineBase = (): Data | null => {
    try {
      const raw = localStorage.getItem(OFFLINE_BASE_KEY);
      return raw ? (JSON.parse(raw) as Data) : null;
    } catch {
      return null;
    }
  };

  const markOfflineBaseIfUnset = (baseSnapshot: Data) => {
    try {
      if (!localStorage.getItem(OFFLINE_BASE_KEY)) {
        localStorage.setItem(OFFLINE_BASE_KEY, JSON.stringify(baseSnapshot));
      }
      setPendingOfflineSync(true);
    } catch {
      /* ignore storage quota errors */
    }
  };

  const clearOfflineBase = () => {
    try {
      localStorage.removeItem(OFFLINE_BASE_KEY);
    } catch {
      /* ignore */
    }
    setPendingOfflineSync(false);
  };

  // Load localStorage cache first for instant startup, then hydrate & subscribe via Supabase Realtime
  useEffect(() => {
    let active = true;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;

    const mergeSeedMenuImages = (savedMenu?: MenuItem[]): MenuItem[] => {
      if (!savedMenu) return SEED.menu;
      const seedImgById = Object.fromEntries(SEED.menu.map((m) => [m.id, m.imageUrl]));
      return savedMenu.map((m) => (m.imageUrl ? m : { ...m, imageUrl: seedImgById[m.id] }));
    };

    const applyRemoteSnapshot = (snapshot: Data) => {
      const localSettings = latestDataRef.current.settings;
      const mergedSettings = {
        ...snapshot.settings,
        upiId: snapshot.settings.upiId !== undefined ? snapshot.settings.upiId : localSettings.upiId,
        upiPayeeName:
          snapshot.settings.upiPayeeName !== undefined
            ? snapshot.settings.upiPayeeName
            : localSettings.upiPayeeName,
        upiLockAmount:
          snapshot.settings.upiLockAmount !== undefined
            ? snapshot.settings.upiLockAmount
            : localSettings.upiLockAmount,
      };
      const localBillsById = new Map(latestDataRef.current.bills.map((b) => [b.id, b]));
      const mergedBills = snapshot.bills.map((b) => {
        if (b.voided !== undefined) return b;
        const local = localBillsById.get(b.id);
        return local?.voided
          ? {
              ...b,
              voided: local.voided,
              voidReason: local.voidReason,
              voidedBy: local.voidedBy,
              voidedAt: local.voidedAt,
            }
          : b;
      });
      const mergedAuditLogs =
        snapshot.auditLogs !== undefined ? snapshot.auditLogs : (latestDataRef.current.auditLogs ?? []);
      const fresh: Data = {
        ...snapshot,
        settings: mergedSettings,
        bills: mergedBills,
        auditLogs: mergedAuditLogs,
      };
      lastRemoteRef.current = fresh;
      prevDataRef.current = fresh;
      latestDataRef.current = fresh;
      setData(fresh);
    };

    const loadLocalCache = () => {
      try {
        const raw = localStorage.getItem(DATA_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<Data>;
          const merged: Data = { ...SEED, ...parsed, menu: mergeSeedMenuImages(parsed.menu) };
          applyRemoteSnapshot(merged);
          return merged;
        }
      } catch {
        /* ignore corrupted storage */
      }
      prevDataRef.current = SEED;
      latestDataRef.current = SEED;
      return SEED;
    };

    loadLocalCache();
    setPendingOfflineSync(Boolean(readOfflineBase()));
    setStaffId(sessionStorage.getItem(SESSION_KEY));
    setReady(true);

    // Cross-tab sync on the same device
    const onStorage = (e: StorageEvent) => {
      if (e.key === DATA_KEY && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue) as Partial<Data>;
          applyRemoteSnapshot({ ...SEED, ...parsed, menu: mergeSeedMenuImages(parsed.menu) });
        } catch {
          /* ignore */
        }
      }
    };
    window.addEventListener("storage", onStorage);

    // Supabase initial fetch + Realtime multi-device sync
    const client = getSupabaseClient();
    if (!client) {
      return () => window.removeEventListener("storage", onStorage);
    }

    // Push any queued offline edits to Supabase BEFORE pulling remote state
    const flushOfflineQueue = async (): Promise<boolean> => {
      const offlineBase = readOfflineBase();
      if (!offlineBase) return true;
      if (typeof navigator !== "undefined" && !navigator.onLine) return false;
      try {
        setSyncStatus("syncing");
        await syncDiffToSupabase(client, offlineBase, latestDataRef.current);
        clearOfflineBase();
        return true;
      } catch (err) {
        console.warn("[POS Sync] Still offline — queued edits preserved locally:", err);
        if (active) setSyncStatus("offline");
        return false;
      }
    };

    const pullFromSupabase = async (allowSeed: boolean) => {
      if (!active) return;
      // Never overwrite un-uploaded offline edits
      const flushed = await flushOfflineQueue();
      if (!flushed || !active) return;
      try {
        const { data: remoteData, isEmptyDb } = await fetchAllFromSupabase(client, SEED);
        if (!active) return;
        if (isEmptyDb && allowSeed) {
          await seedAllToSupabase(client, SEED);
          if (!active) return;
          applyRemoteSnapshot(SEED);
        } else {
          applyRemoteSnapshot(remoteData);
        }
        setSyncStatus("cloud");
      } catch (err) {
        console.warn("[POS Sync] Supabase unavailable, using local cache:", err);
        if (active) setSyncStatus("offline");
      }
    };

    void pullFromSupabase(true);

    const scheduleRefresh = () => {
      if (!active) return;
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        if (!active || inFlightWritesRef.current > 0 || readOfflineBase()) return;
        void pullFromSupabase(false);
      }, 350);
    };

    const channel = client.channel("ponnusami-pos-live");
    for (const table of REALTIME_TABLES) {
      channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table },
        () => {
          scheduleRefresh();
        }
      );
    }
    channel.subscribe((status) => {
      if (!active) return;
      if (status === "SUBSCRIBED" && !readOfflineBase()) setSyncStatus("cloud");
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") setSyncStatus("offline");
    });

    const onOnline = () => {
      if (active) {
        setSyncStatus("syncing");
        void pullFromSupabase(false);
      }
    };
    const onOffline = () => {
      if (active) setSyncStatus("offline");
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    return () => {
      active = false;
      if (refreshTimer) clearTimeout(refreshTimer);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      void client.removeChannel(channel);
    };
  }, []);

  // Persist to localStorage + push incremental diffs to Supabase (or queue when offline)
  useEffect(() => {
    latestDataRef.current = data;
    if (!ready) return;
    try {
      localStorage.setItem(DATA_KEY, JSON.stringify(data));
    } catch {
      /* ignore storage quota errors */
    }

    if (lastRemoteRef.current === data) {
      prevDataRef.current = data;
      return;
    }

    const prev = prevDataRef.current;
    prevDataRef.current = data;

    const client = getSupabaseClient();
    if (!client || !prev || prev === data) return;

    // If browser is offline, record baseline snapshot so full diff uploads automatically on reconnect
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      markOfflineBaseIfUnset(prev);
      setSyncStatus("offline");
      return;
    }

    inFlightWritesRef.current += 1;
    setSyncStatus("syncing");

    const prevSnapshot = readOfflineBase() ?? prev;
    const nextSnapshot = data;
    writeQueueRef.current = writeQueueRef.current
      .then(() => syncDiffToSupabase(client, prevSnapshot, nextSnapshot))
      .then(() => {
        clearOfflineBase();
        inFlightWritesRef.current = Math.max(0, inFlightWritesRef.current - 1);
        if (inFlightWritesRef.current === 0) setSyncStatus("cloud");
      })
      .catch((err) => {
        console.warn("[POS Sync] Failed to push update — queued for reconnect:", err);
        markOfflineBaseIfUnset(prevSnapshot);
        inFlightWritesRef.current = Math.max(0, inFlightWritesRef.current - 1);
        setSyncStatus("offline");
      });
  }, [data, ready]);

  const nameTaken = useCallback(
    (name: string, exceptId?: string) =>
      data.tables.some((t) => t.id !== exceptId && t.name.trim().toLowerCase() === name.trim().toLowerCase()),
    [data.tables]
  );

  // Sync live Customer "Call Waiter" alerts across devices (Supabase Realtime Broadcast) + tabs (localStorage)
  useEffect(() => {
    try {
      const raw = localStorage.getItem(WAITER_CALLS_KEY);
      if (raw) setWaiterCalls(JSON.parse(raw) as WaiterCall[]);
    } catch {
      /* ignore */
    }

    const onCallStorage = (e: StorageEvent) => {
      if (e.key === WAITER_CALLS_KEY && e.newValue) {
        try {
          setWaiterCalls(JSON.parse(e.newValue) as WaiterCall[]);
        } catch {
          /* ignore */
        }
      }
    };
    window.addEventListener("storage", onCallStorage);

    const client = getSupabaseClient();
    if (!client) {
      return () => window.removeEventListener("storage", onCallStorage);
    }

    const callChannel = client.channel("ponnusami-pos-calls", {
      config: { broadcast: { self: false } },
    });

    callChannel.on("broadcast", { event: "call_waiter" }, ({ payload }) => {
      const incoming = payload as WaiterCall;
      if (!incoming?.id) return;
      setWaiterCalls((prev) => {
        if (prev.some((c) => c.id === incoming.id)) return prev;
        const next = [incoming, ...prev.filter((c) => !(c.tableId === incoming.tableId && c.reason === incoming.reason))];
        try {
          localStorage.setItem(WAITER_CALLS_KEY, JSON.stringify(next));
        } catch {
          /* ignore */
        }
        return next;
      });
    });

    callChannel.on("broadcast", { event: "dismiss_call" }, ({ payload }) => {
      const { callId } = payload as { callId?: string };
      if (!callId) return;
      setWaiterCalls((prev) => {
        const next = prev.filter((c) => c.id !== callId);
        try {
          localStorage.setItem(WAITER_CALLS_KEY, JSON.stringify(next));
        } catch {
          /* ignore */
        }
        return next;
      });
    });

    callChannel.subscribe();
    callChannelRef.current = callChannel;

    return () => {
      window.removeEventListener("storage", onCallStorage);
      callChannelRef.current = null;
      void client.removeChannel(callChannel);
    };
  }, []);

  const store = useMemo<Store>(() => {
    const currentStaff = data.staff.find((s) => s.id === staffId && s.active) ?? null;
    const patchTables = (fn: (t: DiningTable) => DiningTable) =>
      setData((d) => ({ ...d, tables: d.tables.map(fn) }));

    return {
      ...data,
      ready,
      syncStatus,
      pendingOfflineSync,
      waiterCalls,
      currentStaff,

      login(pin) {
        const s = data.staff.find((x) => x.active && x.pin === pin) ?? null;
        if (s) {
          sessionStorage.setItem(SESSION_KEY, s.id);
          setStaffId(s.id);
        }
        return s;
      },
      logout() {
        sessionStorage.removeItem(SESSION_KEY);
        setStaffId(null);
      },

      addZone(name, color) {
        setData((d) => ({ ...d, zones: [...d.zones, { id: uid("z"), name: name.trim(), color, builtIn: false }] }));
      },
      updateZone(id, patch) {
        setData((d) => ({ ...d, zones: d.zones.map((z) => (z.id === id ? { ...z, ...patch } : z)) }));
      },
      deleteZone(id) {
        const z = data.zones.find((x) => x.id === id);
        if (!z) return { ok: false, error: "Zone not found" };
        if (z.builtIn) return { ok: false, error: "Built-in zones can't be deleted (you can rename them)." };
        if (data.tables.some((t) => t.zoneId === id))
          return { ok: false, error: "Move or delete the tables in this zone first." };
        setData((d) => ({ ...d, zones: d.zones.filter((x) => x.id !== id) }));
        return { ok: true };
      },

      addTable(t) {
        if (!t.name.trim()) return { ok: false, error: "Table name is required." };
        if (nameTaken(t.name)) return { ok: false, error: `Table "${t.name}" already exists.` };
        setData((d) => ({
          ...d,
          tables: [...d.tables, { ...t, name: t.name.trim(), id: uid("t"), status: "AVAILABLE" }],
        }));
        return { ok: true };
      },
      updateTable(id, patch) {
        if (patch.name !== undefined) {
          if (!patch.name.trim()) return { ok: false, error: "Table name is required." };
          if (nameTaken(patch.name, id)) return { ok: false, error: `Table "${patch.name}" already exists.` };
        }
        patchTables((t) => (t.id === id ? { ...t, ...patch } : t));
        return { ok: true };
      },
      deleteTable(id) {
        const t = data.tables.find((x) => x.id === id);
        if (t && (t.status === "OCCUPIED" || t.status === "BILLED"))
          return { ok: false, error: "This table has a running order. Close the bill first." };
        setData((d) => ({ ...d, tables: d.tables.filter((x) => x.id !== id) }));
        return { ok: true };
      },
      blockTable(id, reason) {
        patchTables((t) =>
          t.id === id && t.status === "AVAILABLE" ? { ...t, status: "BLOCKED", blockedReason: reason.trim() || undefined } : t
        );
      },
      unblockTable(id) {
        patchTables((t) => (t.id === id && t.status === "BLOCKED" ? { ...t, status: "AVAILABLE", blockedReason: undefined } : t));
      },

      addMenuItem(m) {
        setData((d) => ({ ...d, menu: [...d.menu, { ...m, id: uid("m") }] }));
      },
      updateMenuItem(id, patch) {
        setData((d) => ({ ...d, menu: d.menu.map((m) => (m.id === id ? { ...m, ...patch } : m)) }));
      },
      deleteMenuItem(id) {
        setData((d) => ({ ...d, menu: d.menu.filter((m) => m.id !== id) }));
      },

      addInventoryItem(item) {
        setData((d) => ({
          ...d,
          inventory: [...d.inventory, { ...item, id: uid("inv"), name: item.name.trim() }],
        }));
      },
      updateInventoryItem(id, patch) {
        setData((d) => ({
          ...d,
          inventory: d.inventory.map((i) => (i.id === id ? { ...i, ...patch } : i)),
        }));
      },
      deleteInventoryItem(id) {
        setData((d) => ({
          ...d,
          inventory: d.inventory.filter((i) => i.id !== id),
          recipes: Object.fromEntries(
            Object.entries(d.recipes).map(([menuId, lines]) => [
              menuId,
              lines.filter((l) => l.inventoryItemId !== id),
            ])
          ),
        }));
      },
      adjustStock(id, delta, reason) {
        if (!delta) return;
        const now = new Date().toISOString();
        setData((d) => {
          const target = d.inventory.find((i) => i.id === id);
          if (!target) return d;
          const nextStock = Math.max(0, Number((target.currentStock + delta).toFixed(3)));
          const log: StockLog = {
            id: uid("log"),
            inventoryItemId: target.id,
            itemName: target.name,
            delta: Number(delta.toFixed(3)),
            unit: target.unit,
            reason: reason.trim() || (delta > 0 ? "Restock" : "Manual Adjustment"),
            createdAt: now,
            staffName: currentStaff?.name ?? "Staff",
          };
          return {
            ...d,
            inventory: d.inventory.map((i) => (i.id === id ? { ...i, currentStock: nextStock } : i)),
            stockLogs: [log, ...d.stockLogs].slice(0, 150),
          };
        });
      },
      setDishRecipe(menuItemId, lines) {
        const clean = lines.filter((l) => l.inventoryItemId && l.qtyPerDish > 0);
        setData((d) => ({
          ...d,
          recipes: { ...d.recipes, [menuItemId]: clean },
        }));
      },

      openTableOrder(tableId) {
        const table = data.tables.find((t) => t.id === tableId);
        if (!table || table.status === "BLOCKED") return null;

        const existing = data.orders.find(
          (o) => o.tableId === tableId && (o.status === "OPEN" || o.status === "BILLED")
        );
        if (existing) return existing.id;

        const id = uid("ord");
        const order: Order = {
          id,
          orderNumber: data.nextOrderNumber,
          channel: "DINE_IN",
          tableId: table.id,
          tableName: table.name,
          items: [],
          status: "OPEN",
          discountPercent: 0,
          createdAt: new Date().toISOString(),
          staffName: currentStaff?.name ?? "Staff",
        };
        setData((d) => ({
          ...d,
          orders: [order, ...d.orders],
          nextOrderNumber: d.nextOrderNumber + 1,
          tables: d.tables.map((t) => (t.id === tableId ? { ...t, status: "OCCUPIED" } : t)),
        }));
        return id;
      },

      createQuickOrder(channel, externalOrderId) {
        const id = uid("ord");
        const order: Order = {
          id,
          orderNumber: data.nextOrderNumber,
          channel,
          externalOrderId: externalOrderId?.trim() || undefined,
          items: [],
          status: "OPEN",
          discountPercent: 0,
          createdAt: new Date().toISOString(),
          staffName: currentStaff?.name ?? "Staff",
        };
        setData((d) => ({
          ...d,
          orders: [order, ...d.orders],
          nextOrderNumber: d.nextOrderNumber + 1,
        }));
        return id;
      },

      addItemToOrder(orderId, menuItem) {
        setData((d) => ({
          ...d,
          orders: d.orders.map((o) => {
            if (o.id !== orderId || o.status === "PAID" || o.status === "CANCELLED") return o;
            const existing = o.items.find((i) => i.menuItemId === menuItem.id);
            if (existing) {
              return {
                ...o,
                items: o.items.map((i) => (i.id === existing.id ? { ...i, qty: i.qty + 1 } : i)),
              };
            }
            return {
              ...o,
              items: [
                ...o.items,
                {
                  id: uid("oi"),
                  menuItemId: menuItem.id,
                  name: menuItem.name,
                  price: menuItem.price,
                  qty: 1,
                  isVeg: menuItem.isVeg,
                  kotSentQty: 0,
                },
              ],
            };
          }),
        }));
      },

      updateOrderItemQty(orderId, itemId, delta) {
        setData((d) => ({
          ...d,
          orders: d.orders.map((o) => {
            if (o.id !== orderId || o.status === "PAID" || o.status === "CANCELLED") return o;
            const nextItems = o.items
              .map((i) => {
                if (i.id !== itemId) return i;
                const nextQty = i.qty + delta;
                // Never reduce below already-sent KOT qty or already-billed qty silently
                const minQty = Math.max(i.kotSentQty, i.billedQty ?? 0);
                return { ...i, qty: Math.max(minQty, nextQty) };
              })
              .filter((i) => i.qty > 0);
            return { ...o, items: nextItems };
          }),
        }));
      },

      updateOrderItemNote(orderId, itemId, note) {
        setData((d) => ({
          ...d,
          orders: d.orders.map((o) =>
            o.id !== orderId
              ? o
              : { ...o, items: o.items.map((i) => (i.id === itemId ? { ...i, note } : i)) }
          ),
        }));
      },

      setOrderDiscount(orderId, discountPercent) {
        const clamped = Math.min(50, Math.max(0, Number(discountPercent) || 0));
        setData((d) => ({
          ...d,
          orders: d.orders.map((o) => (o.id === orderId ? { ...o, discountPercent: clamped } : o)),
        }));
      },

      sendKot(orderId) {
        const order = data.orders.find((o) => o.id === orderId);
        if (!order) return { ok: false, error: "Order not found." };

        const pendingOrderItems = order.items.filter((i) => i.qty > i.kotSentQty);
        const pendingItems = pendingOrderItems.map((i) => ({
          name: i.name,
          qty: i.qty - i.kotSentQty,
          isVeg: i.isVeg,
          note: i.note?.trim() || undefined,
        }));

        if (pendingItems.length === 0) {
          return { ok: false, error: "No new items to send to kitchen." };
        }

        const now = new Date().toISOString();
        const existingKot = data.kots.find((k) => k.orderId === order.id);
        const kotNumber = existingKot ? existingKot.kotNumber : data.nextKotNumber;
        const ticket: KotTicket = existingKot
          ? {
              ...existingKot,
              tableName: order.tableName,
              items: [
                ...existingKot.items,
                ...pendingItems.map((pi) => ({ ...pi, isAddOn: true, addedAt: now })),
              ],
              status: "NEW",
              updatedAt: now,
            }
          : {
              id: uid("kot"),
              kotNumber,
              orderId: order.id,
              orderNumber: order.orderNumber,
              channel: order.channel,
              tableName: order.tableName,
              externalOrderId: order.externalOrderId,
              items: pendingItems,
              status: "NEW",
              createdAt: now,
              updatedAt: now,
            };

        // Compute automatic ingredient deductions from recipes
        const deductions: Record<string, number> = {};
        for (const oi of pendingOrderItems) {
          const deltaQty = oi.qty - oi.kotSentQty;
          const recipe = data.recipes[oi.menuItemId] ?? [];
          for (const line of recipe) {
            deductions[line.inventoryItemId] =
              (deductions[line.inventoryItemId] ?? 0) + line.qtyPerDish * deltaQty;
          }
        }

        // Block KOT if any required recipe ingredient has insufficient stock
        const shortages: string[] = [];
        for (const [invId, needed] of Object.entries(deductions)) {
          const inv = data.inventory.find((x) => x.id === invId);
          if (!inv) continue;
          const roundedNeeded = Number(needed.toFixed(3));
          if (inv.currentStock + 1e-9 < roundedNeeded) {
            shortages.push(
              `${inv.name} (need ${roundedNeeded} ${inv.unit}, left ${inv.currentStock} ${inv.unit})`
            );
          }
        }
        if (shortages.length > 0) {
          return {
            ok: false,
            error: `Insufficient stock: ${shortages.join(", ")}`,
          };
        }

        setData((d) => {
          const newLogs: StockLog[] = [];
          const nextInventory = d.inventory.map((inv) => {
            const used = deductions[inv.id];
            if (!used) return inv;
            const roundedUsed = Number(used.toFixed(3));
            const nextStock = Math.max(0, Number((inv.currentStock - roundedUsed).toFixed(3)));
            newLogs.push({
              id: uid("log"),
              inventoryItemId: inv.id,
              itemName: inv.name,
              delta: -roundedUsed,
              unit: inv.unit,
              reason: `Auto-deduct (KOT #${kotNumber})`,
              createdAt: now,
              staffName: currentStaff?.name ?? "System",
            });
            return { ...inv, currentStock: nextStock };
          });

          return {
            ...d,
            kots: existingKot
              ? [ticket, ...d.kots.filter((k) => k.id !== existingKot.id)]
              : [ticket, ...d.kots],
            nextKotNumber: existingKot ? d.nextKotNumber : d.nextKotNumber + 1,
            inventory: nextInventory,
            stockLogs: [...newLogs, ...d.stockLogs].slice(0, 150),
            orders: d.orders.map((o) =>
              o.id !== orderId
                ? o
                : { ...o, items: o.items.map((i) => ({ ...i, kotSentQty: i.qty })) }
            ),
          };
        });

        return { ok: true, ticket };
      },

      updateKotStatus(kotId, status) {
        const now = new Date().toISOString();
        setData((d) => ({
          ...d,
          kots: d.kots.map((k) => (k.id === kotId ? { ...k, status, updatedAt: now } : k)),
        }));
      },

      markOrderBilled(orderId) {
        const order = data.orders.find((o) => o.id === orderId);
        if (!order) return;
        setData((d) => ({
          ...d,
          orders: d.orders.map((o) => (o.id === orderId && o.status === "OPEN" ? { ...o, status: "BILLED" } : o)),
          tables: order.tableId
            ? d.tables.map((t) => (t.id === order.tableId ? { ...t, status: "BILLED" } : t))
            : d.tables,
        }));
      },

      transferTable(orderId, targetTableId) {
        const order = data.orders.find((o) => o.id === orderId);
        if (!order) return { ok: false, error: "Order not found." };
        if (order.channel !== "DINE_IN" || !order.tableId) {
          return { ok: false, error: "Only dine-in table orders can be transferred." };
        }
        if (order.status === "PAID" || order.status === "CANCELLED") {
          return { ok: false, error: "Closed orders cannot be transferred." };
        }
        if (order.tableId === targetTableId) {
          return { ok: false, error: "Order is already on this table." };
        }
        const target = data.tables.find((t) => t.id === targetTableId);
        if (!target) return { ok: false, error: "Target table not found." };
        if (target.status !== "AVAILABLE") {
          return { ok: false, error: `Table ${target.name} is not available.` };
        }

        const oldTableId = order.tableId;
        const nextStatus = order.status === "BILLED" ? "BILLED" : "OCCUPIED";
        const now = new Date().toISOString();

        setData((d) => ({
          ...d,
          tables: d.tables.map((t) => {
            if (t.id === oldTableId) return { ...t, status: "AVAILABLE" };
            if (t.id === target.id) return { ...t, status: nextStatus };
            return t;
          }),
          orders: d.orders.map((o) =>
            o.id === orderId ? { ...o, tableId: target.id, tableName: target.name } : o
          ),
          kots: d.kots.map((k) =>
            k.orderId === orderId && k.status !== "SERVED"
              ? { ...k, tableName: target.name, updatedAt: now }
              : k
          ),
        }));

        return { ok: true, tableName: target.name };
      },

      settleOrder(orderId, method, paymentSplit) {
        const order = data.orders.find((o) => o.id === orderId);
        if (!order) return { ok: false, error: "Order not found." };
        const unbilledItems = getUnbilledItems(order);
        if (unbilledItems.length === 0) return { ok: false, error: "All items in this order are already billed." };

        const totals = calcItemsTotals(unbilledItems, order.discountPercent || 0, data.settings.gstPercent);
        let cleanSplit: Partial<Record<PaymentMethod, number>> | undefined;
        let primaryMethod: PaymentMethod = method;

        if (paymentSplit) {
          const entries = (Object.entries(paymentSplit) as [PaymentMethod, number][])
            .map(([k, v]) => [k, Math.max(0, Math.round(Number(v) || 0))] as [PaymentMethod, number])
            .filter(([, v]) => v > 0);
          const sum = entries.reduce((s, [, v]) => s + v, 0);
          if (sum !== totals.total) {
            return { ok: false, error: `Split amounts (₹${sum}) must equal Total (₹${totals.total}).` };
          }
          if (entries.length > 1) {
            cleanSplit = Object.fromEntries(entries);
            entries.sort((a, b) => b[1] - a[1]);
            primaryMethod = entries[0][0];
          } else if (entries.length === 1) {
            primaryMethod = entries[0][0];
          }
        }

        const priorBillsCount = data.bills.filter((b) => b.orderId === order.id && !b.voided).length;
        const billTableName =
          priorBillsCount > 0 && order.tableName
            ? `${order.tableName} · Split ${priorBillsCount + 1}`
            : order.tableName;

        const bill: Bill = {
          id: uid("bill"),
          billNumber: data.nextBillNumber,
          orderId: order.id,
          channel: order.channel,
          tableName: billTableName,
          externalOrderId: order.externalOrderId,
          items: unbilledItems,
          subtotal: totals.subtotal,
          discountPercent: order.discountPercent,
          discountAmount: totals.discountAmount,
          cgst: totals.cgst,
          sgst: totals.sgst,
          total: totals.total,
          paymentMethod: primaryMethod,
          paymentSplit: cleanSplit,
          paidAt: new Date().toISOString(),
          staffName: currentStaff?.name ?? "Cashier",
        };

        setData((d) => ({
          ...d,
          bills: [bill, ...d.bills],
          nextBillNumber: d.nextBillNumber + 1,
          orders: d.orders.map((o) =>
            o.id === orderId
              ? {
                  ...o,
                  status: "PAID",
                  items: o.items.map((i) => ({ ...i, billedQty: i.qty })),
                }
              : o
          ),
          tables: order.tableId
            ? d.tables.map((t) => (t.id === order.tableId ? { ...t, status: "AVAILABLE" } : t))
            : d.tables,
        }));

        return { ok: true, bill };
      },

      settlePartialOrder(orderId, selectedQtyByItemId, method, paymentSplit) {
        const order = data.orders.find((o) => o.id === orderId);
        if (!order || order.status === "PAID" || order.status === "CANCELLED") {
          return { ok: false, error: "Order is not open for billing." };
        }

        const selectedItems: OrderItem[] = [];
        const validatedQty: Record<string, number> = {};

        for (const item of order.items) {
          const requested = Math.max(0, Math.floor(Number(selectedQtyByItemId[item.id]) || 0));
          if (requested <= 0) continue;
          const remaining = Math.max(0, item.qty - (item.billedQty ?? 0));
          if (requested > remaining) {
            return {
              ok: false,
              error: `Only ${remaining} unbilled unit(s) left for ${item.name}.`,
            };
          }
          validatedQty[item.id] = requested;
          selectedItems.push({ ...item, qty: requested });
        }

        if (selectedItems.length === 0) {
          return { ok: false, error: "Select at least one item to generate a split bill." };
        }

        const totals = calcItemsTotals(selectedItems, order.discountPercent || 0, data.settings.gstPercent);
        let cleanSplit: Partial<Record<PaymentMethod, number>> | undefined;
        let primaryMethod: PaymentMethod = method;

        if (paymentSplit) {
          const entries = (Object.entries(paymentSplit) as [PaymentMethod, number][])
            .map(([k, v]) => [k, Math.max(0, Math.round(Number(v) || 0))] as [PaymentMethod, number])
            .filter(([, v]) => v > 0);
          const sum = entries.reduce((s, [, v]) => s + v, 0);
          if (sum !== totals.total) {
            return { ok: false, error: `Split amounts (₹${sum}) must equal Total (₹${totals.total}).` };
          }
          if (entries.length > 1) {
            cleanSplit = Object.fromEntries(entries);
            entries.sort((a, b) => b[1] - a[1]);
            primaryMethod = entries[0][0];
          } else if (entries.length === 1) {
            primaryMethod = entries[0][0];
          }
        }

        const nextItems = order.items.map((i) => ({
          ...i,
          billedQty: (i.billedQty ?? 0) + (validatedQty[i.id] ?? 0),
        }));
        const allItemsBilled = nextItems.every((i) => (i.billedQty ?? 0) >= i.qty);

        const priorBillsCount = data.bills.filter((b) => b.orderId === order.id && !b.voided).length;
        const isSplitBill = !allItemsBilled || priorBillsCount > 0;
        const billTableName =
          isSplitBill && order.tableName
            ? `${order.tableName} · Split ${priorBillsCount + 1}`
            : order.tableName;

        const bill: Bill = {
          id: uid("bill"),
          billNumber: data.nextBillNumber,
          orderId: order.id,
          channel: order.channel,
          tableName: billTableName,
          externalOrderId: order.externalOrderId,
          items: selectedItems,
          subtotal: totals.subtotal,
          discountPercent: order.discountPercent,
          discountAmount: totals.discountAmount,
          cgst: totals.cgst,
          sgst: totals.sgst,
          total: totals.total,
          paymentMethod: primaryMethod,
          paymentSplit: cleanSplit,
          paidAt: new Date().toISOString(),
          staffName: currentStaff?.name ?? "Cashier",
        };

        setData((d) => ({
          ...d,
          bills: [bill, ...d.bills],
          nextBillNumber: d.nextBillNumber + 1,
          orders: d.orders.map((o) =>
            o.id === orderId
              ? {
                  ...o,
                  items: nextItems,
                  status: allItemsBilled ? "PAID" : "OPEN",
                }
              : o
          ),
          tables: order.tableId
            ? d.tables.map((t) =>
                t.id === order.tableId
                  ? { ...t, status: allItemsBilled ? "AVAILABLE" : "OCCUPIED" }
                  : t
              )
            : d.tables,
        }));

        return { ok: true, bill, orderClosed: allItemsBilled };
      },

      cancelEmptyOrder(orderId) {
        const order = data.orders.find((o) => o.id === orderId);
        if (!order || order.items.length > 0) return;
        setData((d) => ({
          ...d,
          orders: d.orders.filter((o) => o.id !== orderId),
          tables: order.tableId
            ? d.tables.map((t) => (t.id === order.tableId ? { ...t, status: "AVAILABLE" } : t))
            : d.tables,
        }));
      },

      importOnlineOrder(order, kot) {
        setData((d) => {
          if (d.orders.some((o) => o.id === order.id)) return d;
          return {
            ...d,
            orders: [order, ...d.orders],
            kots: [kot, ...d.kots],
            nextOrderNumber: Math.max(d.nextOrderNumber, order.orderNumber + 1),
            nextKotNumber: Math.max(d.nextKotNumber, kot.kotNumber + 1),
          };
        });
      },

      auditLogs: data.auditLogs ?? [],

      cancelKotItem(orderId, itemId, reason, managerPin, cancelQty = 1) {
        const cleanReason = reason.trim();
        if (!cleanReason) return { ok: false, error: "Please enter a reason for cancellation." };

        const approver = data.staff.find(
          (s) => s.active && (s.role === "ADMIN" || s.role === "MANAGER") && s.pin === managerPin.trim()
        );
        if (!approver) {
          return { ok: false, error: "Invalid Manager / Owner PIN." };
        }

        const order = data.orders.find((o) => o.id === orderId);
        if (!order || order.status === "PAID" || order.status === "CANCELLED") {
          return { ok: false, error: "Order cannot be modified." };
        }
        const targetItem = order.items.find((i) => i.id === itemId);
        if (!targetItem || targetItem.kotSentQty <= 0) {
          return { ok: false, error: "Item has not been sent to kitchen yet." };
        }
        const cancellableSentQty = Math.max(0, targetItem.kotSentQty - (targetItem.billedQty ?? 0));
        if (cancellableSentQty <= 0) {
          return { ok: false, error: "Already billed items cannot be cancelled. Void the bill in Reports instead." };
        }

        const actualCancelQty = Math.min(Math.max(1, Math.round(cancelQty || 1)), cancellableSentQty);
        const now = new Date().toISOString();
        const refLabel =
          order.channel === "DINE_IN"
            ? `Order #${order.orderNumber} · Table ${order.tableName ?? ""}`.trim()
            : `Order #${order.orderNumber} · ${order.channel}`;

        const auditEntry: AuditLog = {
          id: uid("aud"),
          action: "CANCEL_KOT_ITEM",
          refLabel,
          details: `Cancelled ${actualCancelQty}x ${targetItem.name} (₹${targetItem.price * actualCancelQty})`,
          amount: targetItem.price * actualCancelQty,
          reason: cleanReason,
          requestedBy: currentStaff?.name ?? "Staff",
          approvedBy: `${approver.name} (${approver.role})`,
          createdAt: now,
        };

        setData((d) => {
          // Mark cancelled units across active KOTs for this order (newest first) so Kitchen stops cooking immediately
          let remainingToCancel = actualCancelQty;
          const nextKots = d.kots.map((k) => {
            if (remainingToCancel <= 0 || k.orderId !== orderId || k.status === "SERVED") return k;
            let changedInTicket = false;
            const nextKotItems = k.items.map((ki) => {
              const alreadyCancelled = ki.cancelledQty ?? 0;
              const availableToCancel = ki.qty - alreadyCancelled;
              if (remainingToCancel > 0 && ki.name === targetItem.name && availableToCancel > 0) {
                const take = Math.min(remainingToCancel, availableToCancel);
                remainingToCancel -= take;
                changedInTicket = true;
                return {
                  ...ki,
                  cancelledQty: alreadyCancelled + take,
                  cancelReason: cleanReason,
                };
              }
              return ki;
            });
            if (changedInTicket) {
              return { ...k, items: nextKotItems, updatedAt: now };
            }
            return k;
          });

          return {
            ...d,
            orders: d.orders.map((o) => {
              if (o.id !== orderId) return o;
              const nextItems = o.items
                .map((i) =>
                  i.id === itemId
                    ? {
                        ...i,
                        qty: Math.max(0, i.qty - actualCancelQty),
                        kotSentQty: Math.max(0, i.kotSentQty - actualCancelQty),
                      }
                    : i
                )
                .filter((i) => i.qty > 0);
              return { ...o, items: nextItems };
            }),
            kots: nextKots,
            auditLogs: [auditEntry, ...(d.auditLogs ?? [])].slice(0, 300),
          };
        });

        return { ok: true, approvedBy: approver.name, cancelledQty: actualCancelQty };
      },

      voidBill(billId, reason, managerPin) {
        const cleanReason = reason.trim();
        if (!cleanReason) return { ok: false, error: "Please enter a reason for voiding this bill." };

        const approver = data.staff.find(
          (s) => s.active && (s.role === "ADMIN" || s.role === "MANAGER") && s.pin === managerPin.trim()
        );
        if (!approver) {
          return { ok: false, error: "Invalid Manager / Owner PIN." };
        }

        const bill = data.bills.find((b) => b.id === billId);
        if (!bill) return { ok: false, error: "Bill not found." };
        if (bill.voided) return { ok: false, error: "This bill is already voided." };

        const now = new Date().toISOString();
        const sourceLabel =
          bill.channel === "DINE_IN"
            ? `Table ${bill.tableName ?? ""}`.trim()
            : `${bill.channel}${bill.externalOrderId ? ` #${bill.externalOrderId}` : ""}`;

        const auditEntry: AuditLog = {
          id: uid("aud"),
          action: "VOID_BILL",
          refLabel: `Bill #${bill.billNumber} · ${sourceLabel}`,
          details: `Voided settled bill (${bill.items.reduce((s, i) => s + i.qty, 0)} items · ${bill.paymentMethod})`,
          amount: bill.total,
          reason: cleanReason,
          requestedBy: currentStaff?.name ?? "Staff",
          approvedBy: `${approver.name} (${approver.role})`,
          createdAt: now,
        };

        setData((d) => ({
          ...d,
          bills: d.bills.map((b) =>
            b.id === billId
              ? {
                  ...b,
                  voided: true,
                  voidReason: cleanReason,
                  voidedBy: `${approver.name} (${approver.role})`,
                  voidedAt: now,
                }
              : b
          ),
          auditLogs: [auditEntry, ...(d.auditLogs ?? [])].slice(0, 300),
        }));

        return { ok: true, approvedBy: approver.name };
      },

      addStaff(member) {
        const cleanName = member.name.trim();
        const cleanPin = member.pin.trim();
        if (!cleanName) return { ok: false, error: "Staff name is required." };
        if (!/^\d{4}$/.test(cleanPin)) return { ok: false, error: "PIN must be exactly 4 digits." };
        if (data.staff.some((s) => s.active && s.pin === cleanPin)) {
          return { ok: false, error: `PIN ${cleanPin} is already used by another active staff member.` };
        }
        setData((d) => ({
          ...d,
          staff: [...d.staff, { ...member, id: uid("s"), name: cleanName, pin: cleanPin }],
        }));
        return { ok: true };
      },

      updateStaff(id, patch) {
        const existing = data.staff.find((s) => s.id === id);
        if (!existing) return { ok: false, error: "Staff member not found." };

        const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
        const nextPin = patch.pin !== undefined ? patch.pin.trim() : existing.pin;
        const nextRole = patch.role ?? existing.role;
        const nextActive = patch.active ?? existing.active;

        if (!nextName) return { ok: false, error: "Staff name is required." };
        if (!/^\d{4}$/.test(nextPin)) return { ok: false, error: "PIN must be exactly 4 digits." };
        if (nextActive && data.staff.some((s) => s.id !== id && s.active && s.pin === nextPin)) {
          return { ok: false, error: `PIN ${nextPin} is already used by another active staff member.` };
        }

        // Prevent locking out the last active Owner / Admin
        const otherActiveAdmins = data.staff.filter((s) => s.id !== id && s.active && s.role === "ADMIN").length;
        if (existing.role === "ADMIN" && (!nextActive || nextRole !== "ADMIN") && otherActiveAdmins === 0) {
          return { ok: false, error: "At least one active Owner / Admin account is required." };
        }

        setData((d) => ({
          ...d,
          staff: d.staff.map((s) =>
            s.id === id ? { ...s, name: nextName, pin: nextPin, role: nextRole, active: nextActive } : s
          ),
        }));
        return { ok: true };
      },

      updateSettings(patch) {
        setData((d) => ({
          ...d,
          settings: { ...d.settings, ...patch },
        }));
      },

      callWaiter(tableId, reason = "WAITER") {
        const table = data.tables.find((t) => t.id === tableId);
        if (!table) return null;
        const call: WaiterCall = {
          id: uid("call"),
          tableId: table.id,
          tableName: table.name,
          reason,
          createdAt: new Date().toISOString(),
        };
        setWaiterCalls((prev) => {
          const next = [call, ...prev.filter((c) => !(c.tableId === table.id && c.reason === reason))];
          try {
            localStorage.setItem(WAITER_CALLS_KEY, JSON.stringify(next));
          } catch {
            /* ignore */
          }
          return next;
        });
        if (callChannelRef.current) {
          void callChannelRef.current.send({
            type: "broadcast",
            event: "call_waiter",
            payload: call,
          });
        }
        return call;
      },

      dismissWaiterCall(callId) {
        setWaiterCalls((prev) => {
          const next = prev.filter((c) => c.id !== callId);
          try {
            localStorage.setItem(WAITER_CALLS_KEY, JSON.stringify(next));
          } catch {
            /* ignore */
          }
          return next;
        });
        if (callChannelRef.current) {
          void callChannelRef.current.send({
            type: "broadcast",
            event: "dismiss_call",
            payload: { callId },
          });
        }
      },

      resetDemoData() {
        setData(SEED);
      },
    };
  }, [data, ready, syncStatus, pendingOfflineSync, waiterCalls, staffId, nameTaken]);

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error("useStore must be used inside <StoreProvider>");
  return s;
}
