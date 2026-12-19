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
  adminUpsertStaffViaServerApi,
  fetchAllFromSupabase,
  REALTIME_TABLES,
  seedAllViaServerApi,
  syncDiffViaServerApi,
  type PosDataSnapshot,
} from "./supabaseSync";
import {
  hashPinForLocal,
  isDemoPinValue,
  isValidFourDigitPin,
  MASKED_PIN,
  verifyPinLocally,
} from "./pinSecurity";
import { can } from "./permissions";
import {
  buildModifierKey,
  calcEffectiveRecipeLines,
  calcUnitPriceWithModifiers,
  formatModifierSummary,
  sortModifiersForDisplay,
} from "./modifiers";
import { getKitchenStations, MAIN_KITCHEN_STATION_ID, resolveMenuItemStation } from "./stations";
import type {
  AuditLog,
  Bill,
  DiningTable,
  Expense,
  ExpenseCategory,
  ExpensePaymentSource,
  InventoryItem,
  KitchenStation,
  KotStatus,
  KotTicket,
  KotTicketItem,
  MenuItem,
  Order,
  OrderChannel,
  OrderItem,
  PaymentMethod,
  RecipeLine,
  RestaurantSettings,
  SelectedModifier,
  Staff,
  StockLog,
  WaiterCall,
  WaiterCallReason,
  Zone,
} from "./types";

export type SyncStatus = "cloud" | "syncing" | "offline" | "local";

type Data = PosDataSnapshot;

function sanitizeStaffList(list: Staff[]): Staff[] {
  return list.map((s) => {
    if (s.pin && s.pin !== MASKED_PIN && isValidFourDigitPin(s.pin)) {
      return {
        ...s,
        pinHash: hashPinForLocal(s.id, s.pin),
        isDemoPin: isDemoPinValue(s.pin),
        pin: MASKED_PIN,
      };
    }
    return { ...s, pin: MASKED_PIN };
  });
}

const SEED_RAW_FOR_DB: Data = {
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
  expenses: [],
  nextOrderNumber: 101,
  nextKotNumber: 1,
  nextBillNumber: 1001,
};

const SEED: Data = {
  ...SEED_RAW_FOR_DB,
  staff: sanitizeStaffList(SEED_STAFF),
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

/**
 * Deducts recipe stock for items settled directly on a bill without having been sent to KOT.
 * Never double-deducts items already sent to KOT or billed on earlier split bills, and clamps
 * stock at 0 so a minor inventory drift never blocks customer payment at the register.
 */
function applyDirectBillStockDeductions(
  inventory: InventoryItem[],
  stockLogs: StockLog[],
  orderItems: OrderItem[],
  nextBilledQtyById: Record<string, number>,
  recipes: Record<string, RecipeLine[]>,
  billNumber: number,
  now: string,
  staffName: string
): { inventory: InventoryItem[]; stockLogs: StockLog[] } {
  const deductions: Record<string, number> = {};
  for (const oi of orderItems) {
    const prevDeducted = Math.max(oi.kotSentQty, oi.billedQty ?? 0);
    const nextBilled = nextBilledQtyById[oi.id] ?? (oi.billedQty ?? 0);
    const nextDeducted = Math.max(oi.kotSentQty, nextBilled);
    const deltaToDeduct = Math.max(0, nextDeducted - prevDeducted);
    if (deltaToDeduct <= 0) continue;

    const baseRecipe = recipes[oi.menuItemId] ?? [];
    const effectiveLines = calcEffectiveRecipeLines(baseRecipe, oi.modifiers);
    for (const line of effectiveLines) {
      deductions[line.inventoryItemId] =
        (deductions[line.inventoryItemId] ?? 0) + line.qtyPerDish * deltaToDeduct;
    }
  }

  if (Object.keys(deductions).length === 0) {
    return { inventory, stockLogs };
  }

  const newLogs: StockLog[] = [];
  const nextInventory = inventory.map((inv) => {
    const used = deductions[inv.id];
    if (!used) return inv;
    const roundedUsed = Number(used.toFixed(4));
    const nextStock = Math.max(0, Number((inv.currentStock - roundedUsed).toFixed(4)));
    newLogs.push({
      id: uid("log"),
      inventoryItemId: inv.id,
      itemName: inv.name,
      delta: -roundedUsed,
      unit: inv.unit,
      reason: `Auto-deduct (Direct Bill #${billNumber})`,
      createdAt: now,
      staffName,
    });
    return { ...inv, currentStock: nextStock };
  });

  return {
    inventory: nextInventory,
    stockLogs: [...newLogs, ...stockLogs].slice(0, 150),
  };
}

interface Store extends Data {
  ready: boolean;
  syncStatus: SyncStatus;
  pendingOfflineSync: boolean;
  currentStaff: Staff | null;
  login: (pin: string) => Staff | null;
  loginWithPin: (pin: string) => Promise<{ ok: boolean; staff?: Staff; error?: string }>;
  verifyManagerPin: (pin: string) => Promise<{ ok: boolean; approver?: Staff; error?: string }>;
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
  updateCategoryStation: (categoryId: string, stationId: string) => void;
  addKitchenStation: (name: string, color: string) => { ok: boolean; error?: string };
  updateKitchenStation: (
    id: string,
    patch: Partial<Pick<KitchenStation, "name" | "color">>
  ) => { ok: boolean; error?: string };
  deleteKitchenStation: (id: string) => { ok: boolean; error?: string };

  // Inventory & Recipes
  addInventoryItem: (item: Omit<InventoryItem, "id">) => void;
  updateInventoryItem: (id: string, patch: Partial<Omit<InventoryItem, "id">>) => void;
  deleteInventoryItem: (id: string) => void;
  adjustStock: (id: string, delta: number, reason: string) => void;
  setDishRecipe: (menuItemId: string, lines: RecipeLine[]) => void;

  // Orders, KOT & Billing
  openTableOrder: (tableId: string) => string | null;
  createQuickOrder: (channel: Exclude<OrderChannel, "DINE_IN">, externalOrderId?: string) => string;
  addItemToOrder: (
    orderId: string,
    menuItem: MenuItem,
    modifiers?: SelectedModifier[],
    qty?: number,
    note?: string
  ) => void;
  updateOrderItemQty: (orderId: string, itemId: string, delta: number) => void;
  updateOrderItemNote: (orderId: string, itemId: string, note: string) => void;
  setOrderDiscount: (orderId: string, discountPercent: number) => void;
  sendKot: (orderId: string) => { ok: boolean; ticket?: KotTicket; tickets?: KotTicket[]; error?: string };
  updateKotStatus: (kotId: string, status: KotStatus) => void;
  clearPaidKots: () => number;
  markOrderBilled: (orderId: string) => void;
  transferTable: (orderId: string, targetTableId: string) => { ok: boolean; tableName?: string; error?: string };
  mergeTables: (
    targetOrderId: string,
    sourceOrderIds: string[]
  ) => { ok: boolean; mergedTableNames?: string[]; mergedItemCount?: number; error?: string };
  splitOrderToTable: (
    sourceOrderId: string,
    targetTableId: string,
    moveQtyByItemId: Record<string, number>
  ) => { ok: boolean; newOrderId?: string; tableName?: string; movedItemCount?: number; error?: string };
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
  cancelUnsentOrder: (orderId: string) => { ok: boolean; error?: string };
  importOnlineOrder: (order: Order, kot: KotTicket) => void;

  // Anti-Theft Void / Cancel KOT & Bill Audit Log
  auditLogs: AuditLog[];
  cancelKotItem: (
    orderId: string,
    itemId: string,
    reason: string,
    managerPin: string,
    cancelQty?: number,
    restoreStock?: boolean
  ) => {
    ok: boolean;
    error?: string;
    approvedBy?: string;
    cancelledQty?: number;
    orderCancelled?: boolean;
    stockRestored?: boolean;
  };
  voidBill: (
    billId: string,
    reason: string,
    managerPin: string
  ) => { ok: boolean; error?: string; approvedBy?: string };

  // Daily Expenses & Petty Cash Ledger
  expenses: Expense[];
  addExpense: (input: {
    title: string;
    category: ExpenseCategory;
    amount: number;
    paymentSource: ExpensePaymentSource;
    paidTo?: string;
    note?: string;
  }) => { ok: boolean; expense?: Expense; error?: string };
  voidExpense: (
    expenseId: string,
    reason: string,
    managerPin: string
  ) => { ok: boolean; error?: string; approvedBy?: string };

  // Staff & Restaurant Settings
  addStaff: (member: Omit<Staff, "id">, adminPin?: string) => Promise<{ ok: boolean; error?: string }>;
  updateStaff: (id: string, patch: Partial<Omit<Staff, "id">>, adminPin?: string) => Promise<{ ok: boolean; error?: string }>;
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
  const actionLockRef = useRef<Set<string>>(new Set());
  const callChannelRef = useRef<ReturnType<NonNullable<ReturnType<typeof getSupabaseClient>>["channel"]> | null>(null);

  const acquireActionLock = (key: string, cooldownMs = 450): boolean => {
    if (actionLockRef.current.has(key)) return false;
    actionLockRef.current.add(key);
    setTimeout(() => {
      actionLockRef.current.delete(key);
    }, cooldownMs);
    return true;
  };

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
      const seedModById = Object.fromEntries(SEED.menu.map((m) => [m.id, m.modifierGroups]));
      return savedMenu.map((m) => ({
        ...m,
        imageUrl: m.imageUrl ?? seedImgById[m.id],
        modifierGroups: m.modifierGroups !== undefined ? m.modifierGroups : seedModById[m.id],
      }));
    };

    const applyRemoteSnapshot = (
      snapshot: Data,
      opts?: { hasCategoryStationCol?: boolean; hasMenuStationCol?: boolean }
    ) => {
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
        multiStationKotEnabled:
          snapshot.settings.multiStationKotEnabled !== undefined
            ? snapshot.settings.multiStationKotEnabled
            : localSettings.multiStationKotEnabled,
        kitchenStations:
          snapshot.settings.kitchenStations !== undefined && snapshot.settings.kitchenStations.length > 0
            ? snapshot.settings.kitchenStations
            : localSettings.kitchenStations,
      };
      const localStaffById = new Map(latestDataRef.current.staff.map((s) => [s.id, s]));
      const mergedStaff = sanitizeStaffList(snapshot.staff).map((s) => {
        const local = localStaffById.get(s.id);
        return {
          ...s,
          // Never keep stale local pinHash for deactivated accounts
          pinHash: s.active ? (s.pinHash ?? local?.pinHash) : undefined,
          isDemoPin: s.active ? (s.isDemoPin ?? local?.isDemoPin) : false,
        };
      });
      const localCatById = new Map(latestDataRef.current.categories.map((c) => [c.id, c]));
      const mergedCategories = snapshot.categories.map((c) =>
        opts?.hasCategoryStationCol === false && c.kitchenStationId === undefined
          ? { ...c, kitchenStationId: localCatById.get(c.id)?.kitchenStationId }
          : c
      );
      const localMenuById = new Map(latestDataRef.current.menu.map((m) => [m.id, m]));
      const mergedMenu = snapshot.menu.map((m) =>
        opts?.hasMenuStationCol === false && m.kitchenStationId === undefined
          ? { ...m, kitchenStationId: localMenuById.get(m.id)?.kitchenStationId }
          : m
      );
      const localKotById = new Map(latestDataRef.current.kots.map((k) => [k.id, k]));
      const mergedKots = snapshot.kots.map((k) => {
        if (k.stationId !== undefined) return k;
        const local = localKotById.get(k.id);
        return local?.stationId
          ? { ...k, stationId: local.stationId, stationName: local.stationName }
          : k;
      });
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
      const mergedExpenses =
        snapshot.expenses !== undefined ? snapshot.expenses : (latestDataRef.current.expenses ?? []);
      const fresh: Data = {
        ...snapshot,
        staff: mergedStaff,
        settings: mergedSettings,
        categories: mergedCategories,
        menu: mergedMenu,
        kots: mergedKots,
        bills: mergedBills,
        auditLogs: mergedAuditLogs,
        expenses: mergedExpenses,
      };
      lastRemoteRef.current = fresh;
      prevDataRef.current = fresh;
      latestDataRef.current = fresh;
      setData(fresh);
    };

    const readCachedLocalData = (): Data => {
      try {
        const raw = localStorage.getItem(DATA_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<Data>;
          return {
            ...SEED,
            ...parsed,
            staff: sanitizeStaffList(parsed.staff ?? SEED.staff),
            menu: mergeSeedMenuImages(parsed.menu),
          };
        }
      } catch {
        /* ignore corrupted storage */
      }
      return SEED;
    };

    // Hydrate refs synchronously BEFORE pullFromSupabase / flushOfflineQueue so a queued offline
    // diff is NEVER computed against SEED on page reload (prevents wiping live DB rows).
    const initialCached = readCachedLocalData();
    prevDataRef.current = initialCached;
    latestDataRef.current = initialCached;

    const hydrateTimer = setTimeout(() => {
      if (!active) return;
      applyRemoteSnapshot(initialCached);
      setPendingOfflineSync(Boolean(readOfflineBase()));
      setStaffId(sessionStorage.getItem(SESSION_KEY));
      setReady(true);

      // Verify server-signed HttpOnly session cookie when online so sessionStorage spoofing cannot bypass login
      if (isSupabaseConfigured && typeof navigator !== "undefined" && navigator.onLine) {
        void fetch("/api/auth/session", { credentials: "same-origin" })
          .then(async (res) => {
            if (!active) return;
            if (res.ok) {
              const payload = (await res.json()) as { ok?: boolean; staff?: { id?: string } };
              if (payload.ok && payload.staff?.id) {
                sessionStorage.setItem(SESSION_KEY, payload.staff.id);
                setStaffId(payload.staff.id);
              }
            } else if (res.status === 401) {
              sessionStorage.removeItem(SESSION_KEY);
              setStaffId(null);
            }
          })
          .catch(() => {
            /* preserve offline shift session if network drops */
          });
      }
    }, 0);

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
      return () => {
        active = false;
        clearTimeout(hydrateTimer);
        window.removeEventListener("storage", onStorage);
      };
    }

    // Push any queued offline edits to Supabase BEFORE pulling remote state
    const flushOfflineQueue = async (): Promise<boolean> => {
      const offlineBase = readOfflineBase();
      if (!offlineBase) return true;
      if (typeof navigator !== "undefined" && !navigator.onLine) return false;
      try {
        setSyncStatus("syncing");
        await syncDiffViaServerApi(offlineBase, latestDataRef.current);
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
        const {
          data: remoteData,
          isEmptyDb,
          hasCategoryStationCol,
          hasMenuStationCol,
        } = await fetchAllFromSupabase(client, SEED);
        // Re-check guards after async fetch so in-flight local edits are never overwritten
        if (!active || inFlightWritesRef.current > 0 || readOfflineBase()) return;
        if (isEmptyDb && allowSeed) {
          await seedAllViaServerApi(SEED_RAW_FOR_DB);
          if (!active || inFlightWritesRef.current > 0 || readOfflineBase()) return;
          applyRemoteSnapshot(SEED);
        } else {
          applyRemoteSnapshot(remoteData, { hasCategoryStationCol, hasMenuStationCol });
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
      clearTimeout(hydrateTimer);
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

    const mutationPrev = prev;
    const nextSnapshot = data;
    writeQueueRef.current = writeQueueRef.current
      .then(() => {
        // Read OFFLINE_BASE_KEY at execution time (not enqueue time) so if an earlier queued
        // mutation failed and saved S0, this run diffs (S0 -> nextSnapshot) and never drops S0->S1.
        const effectiveBase = readOfflineBase() ?? mutationPrev;
        return syncDiffViaServerApi(effectiveBase, nextSnapshot).then(
          () => {
            clearOfflineBase();
            inFlightWritesRef.current = Math.max(0, inFlightWritesRef.current - 1);
            if (inFlightWritesRef.current === 0) setSyncStatus("cloud");
          },
          (err) => {
            console.warn("[POS Sync] Failed to push update — queued for reconnect:", err);
            markOfflineBaseIfUnset(effectiveBase);
            inFlightWritesRef.current = Math.max(0, inFlightWritesRef.current - 1);
            setSyncStatus("offline");
          }
        );
      });
  }, [data, ready]);

  const nameTaken = useCallback(
    (name: string, exceptId?: string) =>
      data.tables.some((t) => t.id !== exceptId && t.name.trim().toLowerCase() === name.trim().toLowerCase()),
    [data.tables]
  );

  // Sync live Customer "Call Waiter" alerts across devices (Supabase Realtime Broadcast) + tabs (localStorage)
  useEffect(() => {
    const callsInitTimer = setTimeout(() => {
      try {
        const raw = localStorage.getItem(WAITER_CALLS_KEY);
        if (raw) setWaiterCalls(JSON.parse(raw) as WaiterCall[]);
      } catch {
        /* ignore */
      }
    }, 0);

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
      clearTimeout(callsInitTimer);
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
        const cleanPin = pin.trim();
        const cur = latestDataRef.current;
        const s = cur.staff.find((x) => x.active && verifyPinLocally(x, cleanPin)) ?? null;
        if (s) {
          sessionStorage.setItem(SESSION_KEY, s.id);
          setStaffId(s.id);
        }
        return s;
      },
      async loginWithPin(pin) {
        const cleanPin = pin.trim();
        if (!isValidFourDigitPin(cleanPin)) {
          return { ok: false, error: "Enter a 4-digit PIN." };
        }
        // Try server-side rate-limited + pgcrypto bcrypt verification first when online & Supabase is configured
        if (isSupabaseConfigured && (typeof navigator === "undefined" || navigator.onLine)) {
          try {
            const res = await fetch("/api/auth/pin", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ pin: cleanPin, setSession: true }),
            });
            const payload = (await res.json()) as {
              ok?: boolean;
              mode?: string;
              staff?: { id: string; name: string; role: Staff["role"]; active: boolean };
              error?: string;
            };
            if (res.status === 429) {
              return { ok: false, error: payload.error ?? "Too many failed attempts. Please wait." };
            }
            if (payload.ok && payload.staff) {
              const matched: Staff = {
                id: payload.staff.id,
                name: payload.staff.name,
                role: payload.staff.role,
                active: payload.staff.active,
                pin: MASKED_PIN,
                pinHash: hashPinForLocal(payload.staff.id, cleanPin),
                isDemoPin: isDemoPinValue(cleanPin),
              };
              // Cache salted local verifier for seamless offline fallback
              setData((d) => ({
                ...d,
                staff: d.staff.some((x) => x.id === matched.id)
                  ? d.staff.map((x) =>
                      x.id === matched.id
                        ? { ...x, pinHash: matched.pinHash, isDemoPin: matched.isDemoPin, pin: MASKED_PIN }
                        : x
                    )
                  : [...d.staff, matched],
              }));
              sessionStorage.setItem(SESSION_KEY, matched.id);
              setStaffId(matched.id);
              return { ok: true, staff: matched };
            }
            if (payload.mode !== "local") {
              return { ok: false, error: payload.error ?? "Invalid PIN. Try again." };
            }
          } catch {
            // Network error — fall through to salted local offline verifier
          }
        }
        // Offline / Local fallback via salted SHA-256 hash
        const cur = latestDataRef.current;
        const localMatch = cur.staff.find((x) => x.active && verifyPinLocally(x, cleanPin)) ?? null;
        if (!localMatch) {
          return { ok: false, error: "Invalid PIN. Try again." };
        }
        sessionStorage.setItem(SESSION_KEY, localMatch.id);
        setStaffId(localMatch.id);
        return { ok: true, staff: localMatch };
      },
      async verifyManagerPin(pin) {
        const cleanPin = pin.trim();
        if (!isValidFourDigitPin(cleanPin)) {
          return { ok: false, error: "Enter a 4-digit Manager or Owner PIN." };
        }
        if (isSupabaseConfigured && (typeof navigator === "undefined" || navigator.onLine)) {
          try {
            const res = await fetch("/api/auth/pin", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                pin: cleanPin,
                requiredRoles: ["ADMIN", "MANAGER"],
                setSession: false,
              }),
            });
            const payload = (await res.json()) as {
              ok?: boolean;
              mode?: string;
              staff?: { id: string; name: string; role: Staff["role"]; active: boolean };
              error?: string;
            };
            if (res.status === 429) {
              return { ok: false, error: payload.error ?? "Too many failed attempts. Please wait." };
            }
            if (payload.ok && payload.staff) {
              const verifiedHash = hashPinForLocal(payload.staff.id, cleanPin);
              const approver: Staff = {
                id: payload.staff.id,
                name: payload.staff.name,
                role: payload.staff.role,
                active: payload.staff.active,
                pin: MASKED_PIN,
                pinHash: verifiedHash,
                isDemoPin: isDemoPinValue(cleanPin),
              };
              // Update latestDataRef synchronously (appending newly added Managers if not yet in local cache)
              const existsInRef = latestDataRef.current.staff.some((x) => x.id === approver.id);
              latestDataRef.current = {
                ...latestDataRef.current,
                staff: existsInRef
                  ? latestDataRef.current.staff.map((x) =>
                      x.id === approver.id
                        ? { ...x, pinHash: verifiedHash, isDemoPin: approver.isDemoPin, pin: MASKED_PIN }
                        : x
                    )
                  : [...latestDataRef.current.staff, approver],
              };
              setData((d) => ({
                ...d,
                staff: d.staff.some((x) => x.id === approver.id)
                  ? d.staff.map((x) =>
                      x.id === approver.id
                        ? { ...x, pinHash: verifiedHash, isDemoPin: approver.isDemoPin, pin: MASKED_PIN }
                        : x
                    )
                  : [...d.staff, approver],
              }));
              return { ok: true, approver };
            }
            if (payload.mode !== "local") {
              return { ok: false, error: payload.error ?? "Invalid Manager / Owner PIN." };
            }
          } catch {
            // Fall through to local offline verifier
          }
        }
        const cur = latestDataRef.current;
        const localApprover =
          cur.staff.find(
            (s) => s.active && (s.role === "ADMIN" || s.role === "MANAGER") && verifyPinLocally(s, cleanPin)
          ) ?? null;
        if (!localApprover) {
          return { ok: false, error: "Invalid Manager / Owner PIN." };
        }
        return { ok: true, approver: localApprover };
      },
      logout() {
        sessionStorage.removeItem(SESSION_KEY);
        setStaffId(null);
        if (typeof fetch !== "undefined") {
          void fetch("/api/auth/pin", { method: "DELETE" }).catch(() => {});
        }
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
        const cleanName = patch.name !== undefined ? patch.name.trim() : undefined;
        if (cleanName !== undefined) {
          if (!cleanName) return { ok: false, error: "Table name is required." };
          if (nameTaken(cleanName, id)) return { ok: false, error: `Table "${cleanName}" already exists.` };
        }
        const now = new Date().toISOString();
        setData((d) => {
          const nextPatch = cleanName !== undefined ? { ...patch, name: cleanName } : patch;
          const activeOrderIds =
            cleanName !== undefined
              ? new Set(
                  d.orders
                    .filter((o) => o.tableId === id && (o.status === "OPEN" || o.status === "BILLED"))
                    .map((o) => o.id)
                )
              : null;
          return {
            ...d,
            tables: d.tables.map((t) => (t.id === id ? { ...t, ...nextPatch } : t)),
            orders:
              cleanName !== undefined
                ? d.orders.map((o) =>
                    o.tableId === id && (o.status === "OPEN" || o.status === "BILLED")
                      ? { ...o, tableName: cleanName }
                      : o
                  )
                : d.orders,
            kots:
              cleanName !== undefined && activeOrderIds && activeOrderIds.size > 0
                ? d.kots.map((k) =>
                    activeOrderIds.has(k.orderId) && k.status !== "SERVED"
                      ? { ...k, tableName: cleanName, updatedAt: now }
                      : k
                  )
                : d.kots,
          };
        });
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
      updateCategoryStation(categoryId, stationId) {
        setData((d) => ({
          ...d,
          categories: d.categories.map((c) =>
            c.id === categoryId ? { ...c, kitchenStationId: stationId || MAIN_KITCHEN_STATION_ID } : c
          ),
        }));
      },
      addKitchenStation(name, color) {
        const clean = name.trim();
        if (!clean) return { ok: false, error: "Station name is required." };
        const existing = getKitchenStations(data.settings);
        if (existing.some((s) => s.name.trim().toLowerCase() === clean.toLowerCase())) {
          return { ok: false, error: `Station "${clean}" already exists.` };
        }
        const nextSort = existing.reduce((m, s) => Math.max(m, s.sort), 0) + 1;
        const created: KitchenStation = {
          id: uid("st"),
          name: clean,
          color: color || "#EA580C",
          builtIn: false,
          sort: nextSort,
        };
        setData((d) => ({
          ...d,
          settings: {
            ...d.settings,
            kitchenStations: [...getKitchenStations(d.settings), created],
          },
        }));
        return { ok: true };
      },
      updateKitchenStation(id, patch) {
        const existing = getKitchenStations(data.settings);
        const target = existing.find((s) => s.id === id);
        if (!target) return { ok: false, error: "Station not found." };
        const nextName = patch.name !== undefined ? patch.name.trim() : target.name;
        if (!nextName) return { ok: false, error: "Station name is required." };
        if (
          existing.some(
            (s) => s.id !== id && s.name.trim().toLowerCase() === nextName.toLowerCase()
          )
        ) {
          return { ok: false, error: `Station "${nextName}" already exists.` };
        }
        const nextList = existing.map((s) =>
          s.id === id ? { ...s, name: nextName, color: patch.color ?? s.color } : s
        );
        setData((d) => ({
          ...d,
          settings: {
            ...d.settings,
            kitchenStations: nextList,
          },
        }));
        return { ok: true };
      },
      deleteKitchenStation(id) {
        const existing = getKitchenStations(data.settings);
        const target = existing.find((s) => s.id === id);
        if (!target) return { ok: false, error: "Station not found." };
        if (target.builtIn || target.id === MAIN_KITCHEN_STATION_ID) {
          return { ok: false, error: "Main Kitchen is the default fallback and cannot be deleted (you can rename it)." };
        }
        const remaining = existing.filter((s) => s.id !== id);
        setData((d) => ({
          ...d,
          settings: {
            ...d.settings,
            kitchenStations: remaining,
          },
          categories: d.categories.map((c) =>
            c.kitchenStationId === id ? { ...c, kitchenStationId: MAIN_KITCHEN_STATION_ID } : c
          ),
          menu: d.menu.map((m) =>
            m.kitchenStationId === id ? { ...m, kitchenStationId: undefined } : m
          ),
        }));
        return { ok: true };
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
        if (!can(currentStaff?.role, "INVENTORY")) return;
        const now = new Date().toISOString();
        setData((d) => {
          const target = d.inventory.find((i) => i.id === id);
          if (!target) return d;
          const nextStock = Math.max(0, Number((target.currentStock + delta).toFixed(4)));
          const actualDelta = Number((nextStock - target.currentStock).toFixed(4));
          if (actualDelta === 0) return d;
          const log: StockLog = {
            id: uid("log"),
            inventoryItemId: target.id,
            itemName: target.name,
            delta: actualDelta,
            unit: target.unit,
            reason: reason.trim() || (actualDelta > 0 ? "Restock" : "Manual Adjustment"),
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
        const cur = latestDataRef.current;
        const table = cur.tables.find((t) => t.id === tableId);
        if (!table || table.status === "BLOCKED") return null;

        const existing = cur.orders.find(
          (o) => o.tableId === tableId && (o.status === "OPEN" || o.status === "BILLED")
        );
        if (existing) return existing.id;

        if (!acquireActionLock(`openTable:${tableId}`, 500)) return null;

        const id = uid("ord");
        const order: Order = {
          id,
          orderNumber: cur.nextOrderNumber,
          channel: "DINE_IN",
          tableId: table.id,
          tableName: table.name,
          items: [],
          status: "OPEN",
          discountPercent: 0,
          createdAt: new Date().toISOString(),
          staffName: currentStaff?.name ?? "Staff",
        };
        setData((d) => {
          if (d.orders.some((o) => o.tableId === tableId && (o.status === "OPEN" || o.status === "BILLED"))) {
            return d;
          }
          return {
            ...d,
            orders: [order, ...d.orders],
            nextOrderNumber: Math.max(d.nextOrderNumber, order.orderNumber) + 1,
            tables: d.tables.map((t) => (t.id === tableId ? { ...t, status: "OCCUPIED" } : t)),
          };
        });
        return id;
      },

      createQuickOrder(channel, externalOrderId) {
        const cleanExt = externalOrderId?.trim() || undefined;
        if (!acquireActionLock(`quickOrder:${channel}:${cleanExt ?? ""}`, 500)) {
          const existing = latestDataRef.current.orders.find(
            (o) => o.channel === channel && o.status === "OPEN" && o.items.length === 0
          );
          if (existing) return existing.id;
        }
        const cur = latestDataRef.current;
        const id = uid("ord");
        const orderNumber = cur.nextOrderNumber;
        const order: Order = {
          id,
          orderNumber,
          channel,
          externalOrderId: cleanExt,
          items: [],
          status: "OPEN",
          discountPercent: 0,
          createdAt: new Date().toISOString(),
          staffName: currentStaff?.name ?? "Staff",
        };
        setData((d) => {
          const safeOrderNum = Math.max(d.nextOrderNumber, orderNumber);
          return {
            ...d,
            orders: [{ ...order, orderNumber: safeOrderNum }, ...d.orders],
            nextOrderNumber: safeOrderNum + 1,
          };
        });
        return id;
      },

      addItemToOrder(orderId, menuItem, modifiers, qty = 1, note) {
        const cleanQty = Math.max(1, Math.floor(qty || 1));
        const sortedMods = sortModifiersForDisplay(modifiers);
        const modKey = buildModifierKey(sortedMods);
        const unitPrice = calcUnitPriceWithModifiers(menuItem.price, sortedMods);
        const cleanNote = note?.trim() || undefined;

        setData((d) => {
          const targetOrder = d.orders.find((o) => o.id === orderId);
          if (!targetOrder || targetOrder.status === "PAID" || targetOrder.status === "CANCELLED") return d;
          const reopenBilled = targetOrder.status === "BILLED";
          return {
            ...d,
            orders: d.orders.map((o) => {
              if (o.id !== orderId) return o;
              const existing = o.items.find(
                (i) =>
                  i.menuItemId === menuItem.id &&
                  (i.modifierKey ?? "") === modKey &&
                  (i.note ?? "").trim() === (cleanNote ?? "")
              );
              const nextItems = existing
                ? o.items.map((i) => (i.id === existing.id ? { ...i, qty: i.qty + cleanQty } : i))
                : [
                    ...o.items,
                    {
                      id: uid("oi"),
                      menuItemId: menuItem.id,
                      name: menuItem.name,
                      price: unitPrice,
                      qty: cleanQty,
                      isVeg: menuItem.isVeg,
                      ...(cleanNote ? { note: cleanNote } : {}),
                      ...(sortedMods.length > 0 ? { modifiers: sortedMods, modifierKey: modKey } : {}),
                      kotSentQty: 0,
                    },
                  ];
              return { ...o, status: reopenBilled ? "OPEN" : o.status, items: nextItems };
            }),
            tables:
              reopenBilled && targetOrder.tableId
                ? d.tables.map((t) =>
                    t.id === targetOrder.tableId && t.status === "BILLED" ? { ...t, status: "OCCUPIED" } : t
                  )
                : d.tables,
          };
        });
      },

      updateOrderItemQty(orderId, itemId, delta) {
        setData((d) => {
          const targetOrder = d.orders.find((o) => o.id === orderId);
          if (!targetOrder || targetOrder.status === "PAID" || targetOrder.status === "CANCELLED") return d;
          const reopenBilled = delta > 0 && targetOrder.status === "BILLED";
          return {
            ...d,
            orders: d.orders.map((o) => {
              if (o.id !== orderId) return o;
              const nextItems = o.items
                .map((i) => {
                  if (i.id !== itemId) return i;
                  const nextQty = i.qty + delta;
                  // Never reduce below already-sent KOT qty or already-billed qty silently
                  const minQty = Math.max(i.kotSentQty, i.billedQty ?? 0);
                  return { ...i, qty: Math.max(minQty, nextQty) };
                })
                .filter((i) => i.qty > 0);
              return { ...o, status: reopenBilled ? "OPEN" : o.status, items: nextItems };
            }),
            tables:
              reopenBilled && targetOrder.tableId
                ? d.tables.map((t) =>
                    t.id === targetOrder.tableId && t.status === "BILLED" ? { ...t, status: "OCCUPIED" } : t
                  )
                : d.tables,
          };
        });
      },

      updateOrderItemNote(orderId, itemId, note) {
        setData((d) => ({
          ...d,
          orders: d.orders.map((o) =>
            o.id !== orderId || o.status === "PAID" || o.status === "CANCELLED"
              ? o
              : { ...o, items: o.items.map((i) => (i.id === itemId ? { ...i, note } : i)) }
          ),
        }));
      },

      setOrderDiscount(orderId, discountPercent) {
        const clamped = Math.min(50, Math.max(0, Number(discountPercent) || 0));
        const cur = latestDataRef.current;
        const target = cur.orders.find((o) => o.id === orderId);
        if (!target || target.status === "PAID" || target.status === "CANCELLED") return;
        if (target.discountPercent === clamped) return;

        const now = new Date().toISOString();
        const actorName = currentStaff?.name ?? "Staff";
        const actorBadge = currentStaff ? `${currentStaff.name} (${currentStaff.role})` : "Staff";
        const refLabel =
          target.channel === "DINE_IN"
            ? `Order #${target.orderNumber} · Table ${target.tableName ?? ""}`.trim()
            : `Order #${target.orderNumber} · ${target.channel}`;
        const previewTotals = calcItemsTotals(getUnbilledItems(target), clamped, cur.settings.gstPercent);

        const auditEntry: AuditLog | null =
          clamped > 0
            ? {
                id: uid("aud"),
                action: "APPLY_DISCOUNT",
                refLabel,
                details: `Applied ${clamped}% discount (-₹${previewTotals.discountAmount} on ₹${previewTotals.subtotal} subtotal)`,
                amount: previewTotals.discountAmount,
                reason: `Bill discount (${clamped}%)`,
                requestedBy: actorName,
                approvedBy: actorBadge,
                createdAt: now,
              }
            : null;

        setData((d) => ({
          ...d,
          orders: d.orders.map((o) => (o.id === orderId ? { ...o, discountPercent: clamped } : o)),
          auditLogs: auditEntry ? [auditEntry, ...(d.auditLogs ?? [])].slice(0, 300) : d.auditLogs,
        }));
      },

      sendKot(orderId) {
        if (!acquireActionLock(`kot:${orderId}`, 500)) {
          return { ok: false, error: "KOT is already being sent..." };
        }
        const cur = latestDataRef.current;
        const order = cur.orders.find((o) => o.id === orderId);
        if (!order) return { ok: false, error: "Order not found." };
        if (order.status === "PAID" || order.status === "CANCELLED") {
          return { ok: false, error: "Closed orders cannot send KOTs." };
        }

        // Account for both kotSentQty AND direct-billed billedQty so already-paid direct-billed
        // units are never fired to the kitchen or double-deducted from inventory.
        const pendingOrderItems = order.items.filter(
          (i) => i.qty > Math.max(i.kotSentQty, i.billedQty ?? 0)
        );
        if (pendingOrderItems.length === 0) {
          return { ok: false, error: "No new items to send to kitchen." };
        }

        // Compute automatic ingredient deductions atomically across the FULL order BEFORE creating any KOTs
        const deductions: Record<string, number> = {};
        for (const oi of pendingOrderItems) {
          const deltaQty = oi.qty - Math.max(oi.kotSentQty, oi.billedQty ?? 0);
          const baseRecipe = cur.recipes[oi.menuItemId] ?? [];
          const effectiveLines = calcEffectiveRecipeLines(baseRecipe, oi.modifiers);
          for (const line of effectiveLines) {
            deductions[line.inventoryItemId] =
              (deductions[line.inventoryItemId] ?? 0) + line.qtyPerDish * deltaQty;
          }
        }

        // Block KOT if any required recipe ingredient has insufficient stock
        const shortages: string[] = [];
        for (const [invId, needed] of Object.entries(deductions)) {
          const inv = cur.inventory.find((x) => x.id === invId);
          if (!inv) continue;
          const roundedNeeded = Number(needed.toFixed(4));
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

        const now = new Date().toISOString();
        const toKotItem = (i: OrderItem): KotTicketItem => ({
          name: i.name,
          qty: i.qty - Math.max(i.kotSentQty, i.billedQty ?? 0),
          isVeg: i.isVeg,
          note: i.note?.trim() || undefined,
          ...(i.modifiers && i.modifiers.length > 0
            ? { modifiers: i.modifiers, modifierKey: i.modifierKey ?? buildModifierKey(i.modifiers) }
            : {}),
        });

        const updatedTickets: KotTicket[] = [];
        const replacedIds = new Set<string>();
        let nextKotNumber = cur.nextKotNumber;

        if (cur.settings.multiStationKotEnabled) {
          const stations = getKitchenStations(cur.settings);
          const grouped = new Map<string, { station: KitchenStation; items: KotTicketItem[] }>();
          for (const oi of pendingOrderItems) {
            const st = resolveMenuItemStation(oi.menuItemId, cur.menu, cur.categories, stations);
            const bucket = grouped.get(st.id) ?? { station: st, items: [] };
            bucket.items.push(toKotItem(oi));
            grouped.set(st.id, bucket);
          }
          const orderedGroups = Array.from(grouped.values()).sort(
            (a, b) => a.station.sort - b.station.sort
          );

          for (const { station, items: stationItems } of orderedGroups) {
            // Only merge add-ons into an ACTIVE (non-SERVED) KOT so served courses are never reopened as NEW
            const existingKot = cur.kots.find(
              (k) => k.orderId === order.id && k.stationId === station.id && k.status !== "SERVED"
            );
            if (existingKot) {
              replacedIds.add(existingKot.id);
              updatedTickets.push({
                ...existingKot,
                tableName: order.tableName,
                stationId: station.id,
                stationName: station.name,
                items: [
                  ...existingKot.items,
                  ...stationItems.map((pi) => ({ ...pi, isAddOn: true, addedAt: now })),
                ],
                status: "NEW",
                updatedAt: now,
              });
            } else {
              const kotNumber = nextKotNumber;
              nextKotNumber += 1;
              updatedTickets.push({
                id: uid("kot"),
                kotNumber,
                orderId: order.id,
                orderNumber: order.orderNumber,
                channel: order.channel,
                tableName: order.tableName,
                externalOrderId: order.externalOrderId,
                stationId: station.id,
                stationName: station.name,
                items: stationItems,
                status: "NEW",
                createdAt: now,
                updatedAt: now,
              });
            }
          }
        } else {
          // Single Kitchen Mode (default): 1 unified active KOT card per table/order session; mint fresh KOT if prior course was already SERVED
          const pendingItems = pendingOrderItems.map(toKotItem);
          const existingKot = cur.kots.find((k) => k.orderId === order.id && k.status !== "SERVED");
          if (existingKot) {
            replacedIds.add(existingKot.id);
            updatedTickets.push({
              ...existingKot,
              tableName: order.tableName,
              items: [
                ...existingKot.items,
                ...pendingItems.map((pi) => ({ ...pi, isAddOn: true, addedAt: now })),
              ],
              status: "NEW",
              updatedAt: now,
            });
          } else {
            const kotNumber = nextKotNumber;
            nextKotNumber += 1;
            updatedTickets.push({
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
            });
          }
        }

        const kotLabel = updatedTickets.map((t) => `#${t.kotNumber}`).join(", ");

        setData((d) => {
          const liveOrder = d.orders.find((o) => o.id === orderId);
          if (
            !liveOrder ||
            liveOrder.status === "PAID" ||
            liveOrder.status === "CANCELLED" ||
            !liveOrder.items.some((i) => i.qty > Math.max(i.kotSentQty, i.billedQty ?? 0))
          ) {
            return d;
          }
          const newLogs: StockLog[] = [];
          const nextInventory = d.inventory.map((inv) => {
            const used = deductions[inv.id];
            if (!used) return inv;
            const roundedUsed = Number(used.toFixed(4));
            const nextStock = Math.max(0, Number((inv.currentStock - roundedUsed).toFixed(4)));
            newLogs.push({
              id: uid("log"),
              inventoryItemId: inv.id,
              itemName: inv.name,
              delta: -roundedUsed,
              unit: inv.unit,
              reason: `Auto-deduct (KOT ${kotLabel})`,
              createdAt: now,
              staffName: currentStaff?.name ?? "System",
            });
            return { ...inv, currentStock: nextStock };
          });

          return {
            ...d,
            kots: [...updatedTickets, ...d.kots.filter((k) => !replacedIds.has(k.id))],
            nextKotNumber: Math.max(d.nextKotNumber, nextKotNumber),
            inventory: nextInventory,
            stockLogs: [...newLogs, ...d.stockLogs].slice(0, 150),
            orders: d.orders.map((o) =>
              o.id !== orderId
                ? o
                : {
                    ...o,
                    items: o.items.map((i) => {
                      const sentDelta = Math.max(0, i.qty - Math.max(i.kotSentQty, i.billedQty ?? 0));
                      return sentDelta > 0 ? { ...i, kotSentQty: i.kotSentQty + sentDelta } : i;
                    }),
                  }
            ),
          };
        });

        return { ok: true, ticket: updatedTickets[0], tickets: updatedTickets };
      },

      updateKotStatus(kotId, status) {
        const now = new Date().toISOString();
        setData((d) => ({
          ...d,
          kots: d.kots.map((k) => (k.id === kotId ? { ...k, status, updatedAt: now } : k)),
        }));
      },

      clearPaidKots() {
        const closedOrderIds = new Set(
          data.orders.filter((o) => o.status === "PAID" || o.status === "CANCELLED").map((o) => o.id)
        );
        const existingOrderIds = new Set(data.orders.map((o) => o.id));
        const staleIds = new Set(
          data.kots
            .filter((k) => k.status !== "SERVED" && (closedOrderIds.has(k.orderId) || !existingOrderIds.has(k.orderId)))
            .map((k) => k.id)
        );
        if (staleIds.size === 0) return 0;
        const now = new Date().toISOString();
        setData((d) => ({
          ...d,
          kots: d.kots.map((k) => (staleIds.has(k.id) ? { ...k, status: "SERVED" as const, updatedAt: now } : k)),
        }));
        return staleIds.size;
      },

      markOrderBilled(orderId) {
        const cur = latestDataRef.current;
        const order = cur.orders.find((o) => o.id === orderId);
        if (!order || order.status !== "OPEN") return;
        setData((d) => {
          const live = d.orders.find((o) => o.id === orderId);
          if (!live || live.status !== "OPEN") return d;
          return {
            ...d,
            orders: d.orders.map((o) => (o.id === orderId ? { ...o, status: "BILLED" } : o)),
            tables: live.tableId
              ? d.tables.map((t) => (t.id === live.tableId ? { ...t, status: "BILLED" } : t))
              : d.tables,
          };
        });
      },

      transferTable(orderId, targetTableId) {
        if (!acquireActionLock(`transfer:${orderId}`, 600)) {
          return { ok: false, error: "Transfer is already in progress..." };
        }
        const cur = latestDataRef.current;
        const order = cur.orders.find((o) => o.id === orderId);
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
        const target = cur.tables.find((t) => t.id === targetTableId);
        if (!target) return { ok: false, error: "Target table not found." };
        if (target.status !== "AVAILABLE") {
          return { ok: false, error: `Table ${target.name} is not available.` };
        }

        const now = new Date().toISOString();

        setData((d) => {
          const liveOrder = d.orders.find((o) => o.id === orderId);
          const liveTarget = d.tables.find((t) => t.id === targetTableId);
          if (
            !liveOrder ||
            liveOrder.status === "PAID" ||
            liveOrder.status === "CANCELLED" ||
            !liveOrder.tableId ||
            !liveTarget ||
            liveTarget.status !== "AVAILABLE"
          ) {
            return d;
          }
          const oldTableId = liveOrder.tableId;
          const nextStatus = liveOrder.status === "BILLED" ? "BILLED" : "OCCUPIED";
          return {
            ...d,
            tables: d.tables.map((t) => {
              if (t.id === oldTableId) return { ...t, status: "AVAILABLE" };
              if (t.id === liveTarget.id) return { ...t, status: nextStatus };
              return t;
            }),
            orders: d.orders.map((o) =>
              o.id === orderId ? { ...o, tableId: liveTarget.id, tableName: liveTarget.name } : o
            ),
            kots: d.kots.map((k) =>
              k.orderId === orderId && k.status !== "SERVED"
                ? { ...k, tableName: liveTarget.name, updatedAt: now }
                : k
            ),
          };
        });

        return { ok: true, tableName: target.name };
      },

      mergeTables(targetOrderId, sourceOrderIds) {
        if (!acquireActionLock(`merge:${targetOrderId}`, 700)) {
          return { ok: false, error: "Merge is already in progress..." };
        }
        const uniqueSourceIds = Array.from(new Set(sourceOrderIds)).filter((id) => id && id !== targetOrderId);
        if (uniqueSourceIds.length === 0) {
          return { ok: false, error: "Select at least one other occupied table to merge." };
        }
        const cur = latestDataRef.current;
        const targetOrder = cur.orders.find((o) => o.id === targetOrderId);
        if (!targetOrder || targetOrder.channel !== "DINE_IN") {
          return { ok: false, error: "Target dine-in order was not found." };
        }
        if (targetOrder.status === "PAID" || targetOrder.status === "CANCELLED") {
          return { ok: false, error: "Target table must have an active open order." };
        }

        const sourceOrders = uniqueSourceIds
          .map((id) => cur.orders.find((o) => o.id === id))
          .filter((o): o is Order => Boolean(o));

        if (sourceOrders.length !== uniqueSourceIds.length) {
          return { ok: false, error: "One or more selected tables are no longer open." };
        }
        for (const srcOrder of sourceOrders) {
          if (srcOrder.channel !== "DINE_IN" || srcOrder.status === "PAID" || srcOrder.status === "CANCELLED") {
            return { ok: false, error: "All selected tables must be active dine-in orders." };
          }
        }

        const mergedItemCount = sourceOrders.reduce(
          (sum, o) => sum + o.items.reduce((s, i) => s + i.qty, 0),
          0
        );
        const now = new Date().toISOString();

        setData((d) => {
          const liveTarget = d.orders.find((o) => o.id === targetOrderId);
          if (!liveTarget || liveTarget.status === "PAID" || liveTarget.status === "CANCELLED") return d;
          const liveSources = uniqueSourceIds
            .map((id) => d.orders.find((o) => o.id === id))
            .filter(
              (o): o is Order =>
                o !== undefined && o.channel === "DINE_IN" && o.status !== "PAID" && o.status !== "CANCELLED"
            );
          if (liveSources.length === 0) return d;

          const mergedItems: OrderItem[] = liveTarget.items.map((i) => ({ ...i }));
          for (const srcOrder of liveSources) {
            for (const src of srcOrder.items) {
              const srcNote = (src.note ?? "").trim();
              const srcModKey = src.modifierKey ?? buildModifierKey(src.modifiers);
              const existing = mergedItems.find(
                (i) =>
                  i.menuItemId === src.menuItemId &&
                  (i.note ?? "").trim() === srcNote &&
                  (i.modifierKey ?? buildModifierKey(i.modifiers)) === srcModKey
              );
              if (existing) {
                existing.qty += src.qty;
                existing.kotSentQty += src.kotSentQty;
                const totalBilled = (existing.billedQty ?? 0) + (src.billedQty ?? 0);
                if (totalBilled > 0) existing.billedQty = totalBilled;
              } else {
                mergedItems.push({ ...src });
              }
            }
          }

          const sourceIdSet = new Set(liveSources.map((o) => o.id));
          const freedTableIdSet = new Set(
            liveSources.map((o) => o.tableId).filter((tid): tid is string => Boolean(tid))
          );

          return {
            ...d,
            orders: d.orders.map((o) => {
              if (o.id === targetOrderId) {
                return { ...o, items: mergedItems, status: "OPEN" };
              }
              if (sourceIdSet.has(o.id)) {
                return { ...o, items: [], status: "CANCELLED" };
              }
              return o;
            }),
            tables: d.tables.map((t) => {
              if (freedTableIdSet.has(t.id)) {
                return { ...t, status: "AVAILABLE" };
              }
              if (liveTarget.tableId && t.id === liveTarget.tableId) {
                return { ...t, status: "OCCUPIED" };
              }
              return t;
            }),
            kots: d.kots.map((k) =>
              sourceIdSet.has(k.orderId) && k.status !== "SERVED"
                ? {
                    ...k,
                    orderId: liveTarget.id,
                    orderNumber: liveTarget.orderNumber,
                    tableName: liveTarget.tableName,
                    updatedAt: now,
                  }
                : k
            ),
            bills: d.bills.map((b) =>
              sourceIdSet.has(b.orderId) ? { ...b, orderId: liveTarget.id } : b
            ),
          };
        });

        return {
          ok: true,
          mergedTableNames: sourceOrders.map((o) => o.tableName ?? `#${o.orderNumber}`),
          mergedItemCount,
        };
      },

      splitOrderToTable(sourceOrderId, targetTableId, moveQtyByItemId) {
        if (!acquireActionLock(`split:${sourceOrderId}:${targetTableId}`, 700)) {
          return { ok: false, error: "Unmerge is already in progress..." };
        }
        const cur = latestDataRef.current;
        const sourceOrder = cur.orders.find((o) => o.id === sourceOrderId);
        if (!sourceOrder || sourceOrder.channel !== "DINE_IN") {
          return { ok: false, error: "Only dine-in orders can be unmerged to another table." };
        }
        if (sourceOrder.status === "PAID" || sourceOrder.status === "CANCELLED") {
          return { ok: false, error: "This order is already closed." };
        }
        const targetTable = cur.tables.find((t) => t.id === targetTableId);
        if (!targetTable || targetTable.status !== "AVAILABLE") {
          return { ok: false, error: "Pick an available table to unmerge items into." };
        }

        const movedItems: OrderItem[] = [];
        const remainingSourceItems: OrderItem[] = [];
        let movedItemCount = 0;

        for (const item of sourceOrder.items) {
          const requested = Math.max(0, Math.floor(Number(moveQtyByItemId[item.id]) || 0));
          const billedQty = item.billedQty ?? 0;
          const movableMax = Math.max(0, item.qty - billedQty);

          if (requested > movableMax) {
            return {
              ok: false,
              error: `Only ${movableMax} unbilled unit(s) of ${item.name} can be moved.`,
            };
          }

          if (requested > 0) {
            // Preserve kotSentQty across both tables so already-sent dishes are never cooked twice
            const unbilledKotSent = Math.max(0, item.kotSentQty - billedQty);
            const movedKotSent = Math.min(requested, unbilledKotSent);
            movedItemCount += requested;
            movedItems.push({
              id: uid("oi"),
              menuItemId: item.menuItemId,
              name: item.name,
              price: item.price,
              qty: requested,
              isVeg: item.isVeg,
              note: item.note,
              ...(item.modifiers && item.modifiers.length > 0
                ? { modifiers: item.modifiers, modifierKey: item.modifierKey }
                : {}),
              kotSentQty: movedKotSent,
            });
            const leftQty = item.qty - requested;
            if (leftQty > 0) {
              remainingSourceItems.push({
                ...item,
                qty: leftQty,
                kotSentQty: Math.max(0, item.kotSentQty - movedKotSent),
              });
            }
          } else {
            remainingSourceItems.push(item);
          }
        }

        if (movedItems.length === 0) {
          return { ok: false, error: "Select at least one dish to move to the new table." };
        }
        if (remainingSourceItems.length === 0) {
          return {
            ok: false,
            error: "Leave at least one item here, or use Transfer Table to move the entire order.",
          };
        }

        const newOrderId = uid("ord");
        const now = new Date().toISOString();

        setData((d) => {
          const liveSource = d.orders.find((o) => o.id === sourceOrderId);
          const liveTargetTable = d.tables.find((t) => t.id === targetTableId);
          if (
            !liveSource ||
            liveSource.status === "PAID" ||
            liveSource.status === "CANCELLED" ||
            !liveTargetTable ||
            liveTargetTable.status !== "AVAILABLE"
          ) {
            return d;
          }

          const newOrderNumber = d.nextOrderNumber;
          const newOrder: Order = {
            id: newOrderId,
            orderNumber: newOrderNumber,
            channel: "DINE_IN",
            tableId: liveTargetTable.id,
            tableName: liveTargetTable.name,
            items: movedItems,
            status: "OPEN",
            discountPercent: liveSource.discountPercent,
            createdAt: now,
            staffName: currentStaff?.name ?? liveSource.staffName,
          };

          // Transfer already-sent active KOT items from source table's active KOT(s) to target table's linked KOT
          // so the kitchen never sees or double-cooks moved dishes on both tables.
          const movedKotItems = movedItems.filter((mi) => mi.kotSentQty > 0);
          let nextKotNumber = d.nextKotNumber;
          const addedKots: KotTicket[] = [];
          const deductPool = new Map<string, number>();
          for (const mi of movedKotItems) {
            const key = `${mi.name}|${mi.modifierKey ?? ""}`;
            deductPool.set(key, (deductPool.get(key) ?? 0) + mi.kotSentQty);
          }

          let updatedExistingKots = d.kots;
          if (movedKotItems.length > 0 && d.kots.some((k) => k.orderId === sourceOrderId && k.status !== "SERVED")) {
            const existingActiveKot = d.kots.find((k) => k.orderId === sourceOrderId && k.status !== "SERVED");
            updatedExistingKots = d.kots
              .map((k) => {
                if (k.orderId !== sourceOrderId || k.status === "SERVED") return k;
                const nextItems = k.items
                  .map((ki) => {
                    const key = `${ki.name}|${ki.modifierKey ?? ""}`;
                    const toDeduct = deductPool.get(key) ?? 0;
                    if (toDeduct <= 0) return ki;
                    const activeQty = Math.max(0, ki.qty - (ki.cancelledQty ?? 0));
                    const take = Math.min(activeQty, toDeduct);
                    if (take <= 0) return ki;
                    deductPool.set(key, toDeduct - take);
                    const nextQty = ki.qty - take;
                    return nextQty > 0 ? { ...ki, qty: nextQty } : null;
                  })
                  .filter((x): x is NonNullable<typeof x> => x !== null);
                if (nextItems.length === 0) return null;
                return { ...k, items: nextItems, updatedAt: now };
              })
              .filter((k): k is KotTicket => k !== null);

            addedKots.push({
              id: uid("kot"),
              kotNumber: nextKotNumber,
              orderId: newOrderId,
              orderNumber: newOrderNumber,
              channel: "DINE_IN",
              tableName: liveTargetTable.name,
              stationId: existingActiveKot?.stationId,
              stationName: existingActiveKot?.stationName,
              items: movedKotItems.map((mi) => ({
                name: mi.name,
                qty: mi.kotSentQty,
                isVeg: mi.isVeg,
                note: mi.note,
                ...(mi.modifiers && mi.modifiers.length > 0
                  ? { modifiers: mi.modifiers, modifierKey: mi.modifierKey }
                  : {}),
              })),
              status: existingActiveKot?.status ?? "PREPARING",
              createdAt: now,
              updatedAt: now,
            });
            nextKotNumber += 1;
          }

          return {
            ...d,
            orders: [
              newOrder,
              ...d.orders.map((o) =>
                o.id === sourceOrderId ? { ...o, items: remainingSourceItems, status: "OPEN" as const } : o
              ),
            ],
            kots: addedKots.length > 0 ? [...addedKots, ...updatedExistingKots] : updatedExistingKots,
            nextOrderNumber: newOrderNumber + 1,
            nextKotNumber,
            tables: d.tables.map((t) => {
              if (t.id === liveTargetTable.id) return { ...t, status: "OCCUPIED" };
              if (liveSource.tableId && t.id === liveSource.tableId && t.status === "BILLED") {
                return { ...t, status: "OCCUPIED" };
              }
              return t;
            }),
          };
        });

        return {
          ok: true,
          newOrderId,
          tableName: targetTable.name,
          movedItemCount,
        };
      },

      settleOrder(orderId, method, paymentSplit) {
        if (!acquireActionLock(`settle:${orderId}`, 800)) {
          return { ok: false, error: "Payment is already being processed..." };
        }
        const cur = latestDataRef.current;
        const order = cur.orders.find((o) => o.id === orderId);
        if (!order) return { ok: false, error: "Order not found." };
        if (order.status === "PAID" || order.status === "CANCELLED") {
          return { ok: false, error: "This order is already settled or cancelled." };
        }
        const unbilledItems = getUnbilledItems(order);
        if (unbilledItems.length === 0) return { ok: false, error: "All items in this order are already billed." };

        const totals = calcItemsTotals(unbilledItems, order.discountPercent || 0, cur.settings.gstPercent);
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

        const priorBillsCount = cur.bills.filter((b) => b.orderId === order.id && !b.voided).length;
        const billTableName =
          priorBillsCount > 0 && order.tableName
            ? `${order.tableName} · Split ${priorBillsCount + 1}`
            : order.tableName;

        const now = new Date().toISOString();
        const bill: Bill = {
          id: uid("bill"),
          billNumber: cur.nextBillNumber,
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
          paidAt: now,
          staffName: currentStaff?.name ?? "Cashier",
        };

        const nextBilledQtyById = Object.fromEntries(order.items.map((i) => [i.id, i.qty]));

        setData((d) => {
          const liveOrder = d.orders.find((o) => o.id === orderId);
          if (!liveOrder || liveOrder.status === "PAID" || liveOrder.status === "CANCELLED") {
            return d;
          }
          const stockUpdate = applyDirectBillStockDeductions(
            d.inventory,
            d.stockLogs,
            liveOrder.items,
            nextBilledQtyById,
            d.recipes,
            bill.billNumber,
            now,
            bill.staffName
          );
          return {
            ...d,
            bills: [bill, ...d.bills],
            nextBillNumber: Math.max(d.nextBillNumber, bill.billNumber) + 1,
            inventory: stockUpdate.inventory,
            stockLogs: stockUpdate.stockLogs,
            orders: d.orders.map((o) =>
              o.id === orderId
                ? {
                    ...o,
                    status: "PAID",
                    items: o.items.map((i) => ({ ...i, billedQty: i.qty })),
                  }
                : o
            ),
            kots: d.kots.map((k) =>
              k.orderId === orderId && k.status !== "SERVED"
                ? { ...k, status: "SERVED" as const, updatedAt: now }
                : k
            ),
            tables: order.tableId
              ? d.tables.map((t) => (t.id === order.tableId ? { ...t, status: "AVAILABLE" } : t))
              : d.tables,
          };
        });

        return { ok: true, bill };
      },

      settlePartialOrder(orderId, selectedQtyByItemId, method, paymentSplit) {
        if (!acquireActionLock(`settle:${orderId}`, 800)) {
          return { ok: false, error: "Payment is already being processed..." };
        }
        const cur = latestDataRef.current;
        const order = cur.orders.find((o) => o.id === orderId);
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

        const totals = calcItemsTotals(selectedItems, order.discountPercent || 0, cur.settings.gstPercent);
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

        const priorBillsCount = cur.bills.filter((b) => b.orderId === order.id && !b.voided).length;
        const isSplitBill = !allItemsBilled || priorBillsCount > 0;
        const billTableName =
          isSplitBill && order.tableName
            ? `${order.tableName} · Split ${priorBillsCount + 1}`
            : order.tableName;

        const now = new Date().toISOString();
        const bill: Bill = {
          id: uid("bill"),
          billNumber: cur.nextBillNumber,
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
          paidAt: now,
          staffName: currentStaff?.name ?? "Cashier",
        };

        setData((d) => {
          const liveOrder = d.orders.find((o) => o.id === orderId);
          if (!liveOrder || liveOrder.status === "PAID" || liveOrder.status === "CANCELLED") {
            return d;
          }
          // Re-verify unbilled qty against liveOrder.items so concurrent item additions or kotSentQty updates are preserved
          const liveNextItems = liveOrder.items.map((i) => {
            const addBilled = validatedQty[i.id] ?? 0;
            if (addBilled <= 0) return i;
            const safeBilled = Math.min(i.qty, (i.billedQty ?? 0) + addBilled);
            return { ...i, billedQty: safeBilled };
          });
          const liveAllBilled = liveNextItems.every((i) => (i.billedQty ?? 0) >= i.qty);
          const liveBilledMap = Object.fromEntries(liveNextItems.map((i) => [i.id, i.billedQty ?? 0]));

          const stockUpdate = applyDirectBillStockDeductions(
            d.inventory,
            d.stockLogs,
            liveOrder.items,
            liveBilledMap,
            d.recipes,
            bill.billNumber,
            now,
            bill.staffName
          );
          return {
            ...d,
            bills: [bill, ...d.bills],
            nextBillNumber: Math.max(d.nextBillNumber, bill.billNumber) + 1,
            inventory: stockUpdate.inventory,
            stockLogs: stockUpdate.stockLogs,
            orders: d.orders.map((o) =>
              o.id === orderId
                ? {
                    ...o,
                    items: liveNextItems,
                    status: liveAllBilled ? "PAID" : "OPEN",
                  }
                : o
            ),
            kots: liveAllBilled
              ? d.kots.map((k) =>
                  k.orderId === orderId && k.status !== "SERVED"
                    ? { ...k, status: "SERVED" as const, updatedAt: now }
                    : k
                )
              : d.kots,
            tables: liveOrder.tableId
              ? d.tables.map((t) =>
                  t.id === liveOrder.tableId
                    ? { ...t, status: liveAllBilled ? "AVAILABLE" : "OCCUPIED" }
                    : t
                )
              : d.tables,
          };
        });

        return { ok: true, bill, orderClosed: allItemsBilled };
      },

      cancelEmptyOrder(orderId) {
        const cur = latestDataRef.current;
        const order = cur.orders.find((o) => o.id === orderId);
        if (!order || order.items.length > 0) return;
        setData((d) => {
          const live = d.orders.find((o) => o.id === orderId);
          if (!live || live.items.length > 0 || live.status === "PAID" || live.status === "CANCELLED") {
            return d;
          }
          return {
            ...d,
            orders: d.orders.filter((o) => o.id !== orderId),
            tables: live.tableId
              ? d.tables.map((t) => (t.id === live.tableId ? { ...t, status: "AVAILABLE" } : t))
              : d.tables,
          };
        });
      },

      cancelUnsentOrder(orderId) {
        if (!acquireActionLock(`cancelUnsent:${orderId}`, 600)) {
          return { ok: false, error: "Cancellation already in progress..." };
        }
        const cur = latestDataRef.current;
        const order = cur.orders.find((o) => o.id === orderId);
        if (!order || order.status === "PAID" || order.status === "CANCELLED") {
          return { ok: false, error: "Order is already closed." };
        }
        if (order.items.some((i) => i.kotSentQty > 0)) {
          return { ok: false, error: "Items already sent to Kitchen require Manager PIN cancellation." };
        }
        if (cur.bills.some((b) => b.orderId === orderId && !b.voided)) {
          return { ok: false, error: "Order has settled split bills and cannot be cancelled directly." };
        }
        setData((d) => {
          const live = d.orders.find((o) => o.id === orderId);
          if (
            !live ||
            live.status === "PAID" ||
            live.status === "CANCELLED" ||
            live.items.some((i) => i.kotSentQty > 0) ||
            d.bills.some((b) => b.orderId === orderId && !b.voided)
          ) {
            return d;
          }
          return {
            ...d,
            orders: d.orders.map((o) => (o.id === orderId ? { ...o, items: [], status: "CANCELLED" } : o)),
            tables: live.tableId
              ? d.tables.map((t) => (t.id === live.tableId ? { ...t, status: "AVAILABLE" } : t))
              : d.tables,
          };
        });
        return { ok: true };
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

      cancelKotItem(orderId, itemId, reason, managerPin, cancelQty = 1, restoreStock = false) {
        const cleanReason = reason.trim();
        if (!cleanReason) return { ok: false, error: "Please enter a reason for cancellation." };

        if (!acquireActionLock(`cancelKot:${orderId}:${itemId}`, 700)) {
          return { ok: false, error: "Cancellation is already being processed..." };
        }

        const cur = latestDataRef.current;
        const approver = cur.staff.find(
          (s) => s.active && (s.role === "ADMIN" || s.role === "MANAGER") && verifyPinLocally(s, managerPin)
        );
        if (!approver) {
          return { ok: false, error: "Invalid Manager / Owner PIN." };
        }

        const order = cur.orders.find((o) => o.id === orderId);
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

        const modSummary = formatModifierSummary(targetItem.modifiers);
        const targetModKey = targetItem.modifierKey ?? buildModifierKey(targetItem.modifiers);
        const targetNote = (targetItem.note ?? "").trim();

        const nextOrderItemsPreview = order.items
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
        const hasSettledSplit = cur.bills.some((b) => b.orderId === orderId && !b.voided);
        const shouldCancelEmptyOrder = nextOrderItemsPreview.length === 0 && !hasSettledSplit;
        const shouldCloseFullyBilledOrder =
          nextOrderItemsPreview.length > 0 &&
          hasSettledSplit &&
          nextOrderItemsPreview.every((i) => (i.billedQty ?? 0) >= i.qty);

        const baseRecipe = cur.recipes[targetItem.menuItemId] ?? [];
        const effectiveRestoreLines = restoreStock
          ? calcEffectiveRecipeLines(baseRecipe, targetItem.modifiers)
          : [];
        const willRestoreStock = restoreStock && effectiveRestoreLines.length > 0;

        const auditEntry: AuditLog = {
          id: uid("aud"),
          action: "CANCEL_KOT_ITEM",
          refLabel,
          details: `Cancelled ${actualCancelQty}x ${targetItem.name}${modSummary ? ` (${modSummary})` : ""} (₹${targetItem.price * actualCancelQty})${willRestoreStock ? " · Stock restored" : ""}`,
          amount: targetItem.price * actualCancelQty,
          reason: cleanReason,
          requestedBy: currentStaff?.name ?? "Staff",
          approvedBy: `${approver.name} (${approver.role})`,
          createdAt: now,
        };

        setData((d) => {
          const liveOrder = d.orders.find((o) => o.id === orderId);
          if (!liveOrder || liveOrder.status === "PAID" || liveOrder.status === "CANCELLED") return d;
          const liveItem = liveOrder.items.find((i) => i.id === itemId);
          if (!liveItem) return d;
          const liveCancellable = Math.max(0, liveItem.kotSentQty - (liveItem.billedQty ?? 0));
          if (liveCancellable <= 0) return d;
          const liveCancelQty = Math.min(actualCancelQty, liveCancellable);

          const liveNextItems = liveOrder.items
            .map((i) =>
              i.id === itemId
                ? {
                    ...i,
                    qty: Math.max(0, i.qty - liveCancelQty),
                    kotSentQty: Math.max(0, i.kotSentQty - liveCancelQty),
                  }
                : i
            )
            .filter((i) => i.qty > 0);
          const liveHasSettledSplit = d.bills.some((b) => b.orderId === orderId && !b.voided);
          const liveShouldCancel = liveNextItems.length === 0 && !liveHasSettledSplit;
          const liveShouldClosePaid =
            liveNextItems.length > 0 &&
            liveHasSettledSplit &&
            liveNextItems.every((i) => (i.billedQty ?? 0) >= i.qty);

          // Mark cancelled units across active KOTs for this order (matching note + modifierKey)
          let remainingToCancel = liveCancelQty;
          const nextKots = d.kots.map((k) => {
            if (k.orderId !== orderId || k.status === "SERVED") return k;
            let changedInTicket = false;
            const nextKotItems = k.items.map((ki) => {
              const alreadyCancelled = ki.cancelledQty ?? 0;
              const availableToCancel = ki.qty - alreadyCancelled;
              const kiModKey = ki.modifierKey ?? buildModifierKey(ki.modifiers);
              const kiNote = (ki.note ?? "").trim();
              if (
                remainingToCancel > 0 &&
                ki.name === liveItem.name &&
                kiModKey === targetModKey &&
                kiNote === targetNote &&
                availableToCancel > 0
              ) {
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
            if (liveShouldClosePaid) {
              return { ...k, items: nextKotItems, status: "SERVED" as const, updatedAt: now };
            }
            if (changedInTicket) {
              return { ...k, items: nextKotItems, updatedAt: now };
            }
            return k;
          });

          // Optionally restore deducted recipe ingredients when item was cancelled before cooking
          let nextInventory = d.inventory;
          let nextStockLogs = d.stockLogs;
          if (willRestoreStock) {
            const restores: Record<string, number> = {};
            for (const line of effectiveRestoreLines) {
              restores[line.inventoryItemId] =
                (restores[line.inventoryItemId] ?? 0) + line.qtyPerDish * liveCancelQty;
            }
            const restoreLogs: StockLog[] = [];
            nextInventory = d.inventory.map((inv) => {
              const added = restores[inv.id];
              if (!added) return inv;
              const roundedAdded = Number(added.toFixed(4));
              const nextStock = Number((inv.currentStock + roundedAdded).toFixed(4));
              restoreLogs.push({
                id: uid("log"),
                inventoryItemId: inv.id,
                itemName: inv.name,
                delta: roundedAdded,
                unit: inv.unit,
                reason: `Restock (Cancelled KOT · ${liveItem.name})`,
                createdAt: now,
                staffName: approver.name,
              });
              return { ...inv, currentStock: nextStock };
            });
            nextStockLogs = [...restoreLogs, ...d.stockLogs].slice(0, 150);
          }

          const freeTable = liveShouldCancel || liveShouldClosePaid;

          return {
            ...d,
            inventory: nextInventory,
            stockLogs: nextStockLogs,
            orders: d.orders.map((o) =>
              o.id !== orderId
                ? o
                : {
                    ...o,
                    items: liveNextItems,
                    status: liveShouldCancel ? "CANCELLED" : liveShouldClosePaid ? "PAID" : o.status,
                  }
            ),
            tables:
              freeTable && liveOrder.tableId
                ? d.tables.map((t) => (t.id === liveOrder.tableId ? { ...t, status: "AVAILABLE" } : t))
                : d.tables,
            kots: nextKots,
            auditLogs: [auditEntry, ...(d.auditLogs ?? [])].slice(0, 300),
          };
        });

        return {
          ok: true,
          approvedBy: approver.name,
          cancelledQty: actualCancelQty,
          orderCancelled: shouldCancelEmptyOrder || shouldCloseFullyBilledOrder,
          stockRestored: willRestoreStock,
        };
      },

      voidBill(billId, reason, managerPin) {
        const cleanReason = reason.trim();
        if (!cleanReason) return { ok: false, error: "Please enter a reason for voiding this bill." };

        const cur = latestDataRef.current;
        const approver = cur.staff.find(
          (s) => s.active && (s.role === "ADMIN" || s.role === "MANAGER") && verifyPinLocally(s, managerPin)
        );
        if (!approver) {
          return { ok: false, error: "Invalid Manager / Owner PIN." };
        }

        const bill = cur.bills.find((b) => b.id === billId);
        if (!bill) return { ok: false, error: "Bill not found." };
        if (bill.voided) return { ok: false, error: "This bill is already voided." };

        if (!acquireActionLock(`voidBill:${billId}`, 800)) {
          return { ok: false, error: "Void is already being processed..." };
        }

        const parentOrder = cur.orders.find((o) => o.id === bill.orderId);
        const unlocksOpenSplit = Boolean(
          parentOrder && (parentOrder.status === "OPEN" || parentOrder.status === "BILLED")
        );

        const now = new Date().toISOString();
        const sourceLabel =
          bill.channel === "DINE_IN"
            ? `Table ${bill.tableName ?? ""}`.trim()
            : `${bill.channel}${bill.externalOrderId ? ` #${bill.externalOrderId}` : ""}`;

        const auditEntry: AuditLog = {
          id: uid("aud"),
          action: "VOID_BILL",
          refLabel: `Bill #${bill.billNumber} · ${sourceLabel}`,
          details: `Voided settled bill (${bill.items.reduce((s, i) => s + i.qty, 0)} items · ${bill.paymentMethod})${
            unlocksOpenSplit ? " · Unlocked items for re-billing" : ""
          }`,
          amount: bill.total,
          reason: cleanReason,
          requestedBy: currentStaff?.name ?? "Staff",
          approvedBy: `${approver.name} (${approver.role})`,
          createdAt: now,
        };

        setData((d) => {
          const liveBill = d.bills.find((b) => b.id === billId);
          if (!liveBill || liveBill.voided) return d;

          const directBillRestores: Record<string, number> = {};
          let reopenedTableId: string | undefined;

          // If the parent order is still OPEN or BILLED (partial split bill void), roll back billedQty
          // so items can be re-billed, restore any direct-billed (un-KOT'd) stock, and revert table to OCCUPIED.
          const nextOrders = d.orders.map((o) => {
            if (o.id !== bill.orderId || (o.status !== "OPEN" && o.status !== "BILLED")) return o;
            if (o.status === "BILLED" && o.tableId) reopenedTableId = o.tableId;
            const toRollbackById = new Map<string, number>();
            const toRollbackBySig = new Map<string, number>();
            for (const bi of bill.items) {
              toRollbackById.set(bi.id, (toRollbackById.get(bi.id) ?? 0) + bi.qty);
              const sig = `${bi.menuItemId}|${bi.modifierKey ?? buildModifierKey(bi.modifiers)}|${(bi.note ?? "").trim()}`;
              toRollbackBySig.set(sig, (toRollbackBySig.get(sig) ?? 0) + bi.qty);
            }
            const nextItems = o.items.map((oi) => {
              const curBilled = oi.billedQty ?? 0;
              if (curBilled <= 0) return oi;
              let take = 0;
              let dec = toRollbackById.get(oi.id) ?? 0;
              if (dec > 0) {
                take = Math.min(curBilled, dec);
                toRollbackById.set(oi.id, dec - take);
                const sig = `${oi.menuItemId}|${oi.modifierKey ?? buildModifierKey(oi.modifiers)}|${(oi.note ?? "").trim()}`;
                toRollbackBySig.set(sig, Math.max(0, (toRollbackBySig.get(sig) ?? 0) - take));
              } else {
                const sig = `${oi.menuItemId}|${oi.modifierKey ?? buildModifierKey(oi.modifiers)}|${(oi.note ?? "").trim()}`;
                dec = toRollbackBySig.get(sig) ?? 0;
                if (dec > 0) {
                  take = Math.min(curBilled, dec);
                  toRollbackBySig.set(sig, dec - take);
                }
              }
              if (take <= 0) return oi;

              const nextBilled = curBilled - take;
              // Restore stock only for units that were direct-billed (above kotSentQty) so re-billing/KOT won't double-deduct
              const prevDirectDeducted = Math.max(0, curBilled - oi.kotSentQty);
              const nextDirectDeducted = Math.max(0, nextBilled - oi.kotSentQty);
              const directRollbackQty = Math.max(0, prevDirectDeducted - nextDirectDeducted);
              if (directRollbackQty > 0) {
                const effectiveLines = calcEffectiveRecipeLines(d.recipes[oi.menuItemId] ?? [], oi.modifiers);
                for (const line of effectiveLines) {
                  directBillRestores[line.inventoryItemId] =
                    (directBillRestores[line.inventoryItemId] ?? 0) + line.qtyPerDish * directRollbackQty;
                }
              }
              return { ...oi, billedQty: nextBilled > 0 ? nextBilled : undefined };
            });
            return { ...o, items: nextItems, status: "OPEN" as const };
          });

          let nextInventory = d.inventory;
          let nextStockLogs = d.stockLogs;
          if (Object.keys(directBillRestores).length > 0) {
            const restoreLogs: StockLog[] = [];
            nextInventory = d.inventory.map((inv) => {
              const added = directBillRestores[inv.id];
              if (!added) return inv;
              const roundedAdded = Number(added.toFixed(4));
              const nextStock = Number((inv.currentStock + roundedAdded).toFixed(4));
              restoreLogs.push({
                id: uid("log"),
                inventoryItemId: inv.id,
                itemName: inv.name,
                delta: roundedAdded,
                unit: inv.unit,
                reason: `Restock (Voided Direct Bill #${bill.billNumber})`,
                createdAt: now,
                staffName: approver.name,
              });
              return { ...inv, currentStock: nextStock };
            });
            nextStockLogs = [...restoreLogs, ...d.stockLogs].slice(0, 150);
          }

          return {
            ...d,
            inventory: nextInventory,
            stockLogs: nextStockLogs,
            orders: nextOrders,
            tables: reopenedTableId
              ? d.tables.map((t) => (t.id === reopenedTableId && t.status === "BILLED" ? { ...t, status: "OCCUPIED" } : t))
              : d.tables,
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
          };
        });

        return { ok: true, approvedBy: approver.name };
      },

      expenses: data.expenses ?? [],

      addExpense(input) {
        if (!can(currentStaff?.role, "EXPENSES")) {
          return { ok: false, error: "You do not have permission to record expenses." };
        }
        const cleanTitle = input.title.trim();
        const cleanAmount = Math.round(Number(input.amount) || 0);
        if (!cleanTitle) return { ok: false, error: "Please enter an expense description." };
        if (cleanAmount <= 0) return { ok: false, error: "Amount must be greater than ₹0." };
        if (!acquireActionLock(`expense:${cleanTitle.toLowerCase()}:${cleanAmount}:${input.paymentSource}`, 700)) {
          return { ok: false, error: "Expense is already being recorded..." };
        }

        const expense: Expense = {
          id: uid("exp"),
          title: cleanTitle,
          category: input.category,
          amount: cleanAmount,
          paymentSource: input.paymentSource,
          paidTo: input.paidTo?.trim() || undefined,
          note: input.note?.trim() || undefined,
          createdAt: new Date().toISOString(),
          recordedBy: currentStaff?.name ?? "Cashier",
        };

        setData((d) => ({
          ...d,
          expenses: [expense, ...(d.expenses ?? [])].slice(0, 500),
        }));

        return { ok: true, expense };
      },

      voidExpense(expenseId, reason, managerPin) {
        const cleanReason = reason.trim();
        if (!cleanReason) return { ok: false, error: "Please enter a reason for voiding this expense." };

        if (!acquireActionLock(`voidExpense:${expenseId}`, 800)) {
          return { ok: false, error: "Void is already being processed..." };
        }

        const cur = latestDataRef.current;
        const approver = cur.staff.find(
          (s) => s.active && (s.role === "ADMIN" || s.role === "MANAGER") && verifyPinLocally(s, managerPin)
        );
        if (!approver) {
          return { ok: false, error: "Invalid Manager / Owner PIN." };
        }

        const target = (cur.expenses ?? []).find((e) => e.id === expenseId);
        if (!target) return { ok: false, error: "Expense entry not found." };
        if (target.voided) return { ok: false, error: "This expense is already voided." };

        const now = new Date().toISOString();
        const auditEntry: AuditLog = {
          id: uid("aud"),
          action: "VOID_EXPENSE",
          refLabel: `Expense · ${target.paymentSource}`,
          details: `Voided "${target.title}" (₹${target.amount} · ${target.paymentSource})`,
          amount: target.amount,
          reason: cleanReason,
          requestedBy: currentStaff?.name ?? "Staff",
          approvedBy: `${approver.name} (${approver.role})`,
          createdAt: now,
        };

        setData((d) => {
          const live = (d.expenses ?? []).find((e) => e.id === expenseId);
          if (!live || live.voided) return d;
          return {
            ...d,
            expenses: (d.expenses ?? []).map((e) =>
              e.id === expenseId
                ? {
                    ...e,
                    voided: true,
                    voidReason: cleanReason,
                    voidedBy: `${approver.name} (${approver.role})`,
                    voidedAt: now,
                  }
                : e
            ),
            auditLogs: [auditEntry, ...(d.auditLogs ?? [])].slice(0, 300),
          };
        });

        return { ok: true, approvedBy: approver.name };
      },

      async addStaff(member, adminPin) {
        if (!can(currentStaff?.role, "MANAGE_STAFF")) {
          return { ok: false, error: "Only Owner / Admin can manage staff accounts." };
        }
        const cur = latestDataRef.current;
        const cleanName = member.name.trim();
        const cleanPin = member.pin.trim();
        if (!cleanName) return { ok: false, error: "Staff name is required." };
        if (!isValidFourDigitPin(cleanPin)) return { ok: false, error: "PIN must be exactly 4 digits." };
        if (cur.staff.some((s) => s.active && verifyPinLocally(s, cleanPin))) {
          return { ok: false, error: "This 4-digit PIN is already used by another active staff member." };
        }
        const newId = uid("s");
        const now = new Date().toISOString();
        const newStaff: Staff = {
          id: newId,
          name: cleanName,
          role: member.role,
          active: member.active,
          pin: MASKED_PIN,
          pinHash: hashPinForLocal(newId, cleanPin),
          isDemoPin: isDemoPinValue(cleanPin),
        };
        const client = getSupabaseClient();
        if (client) {
          const cleanAdminPin = (adminPin ?? "").trim();
          if (!isValidFourDigitPin(cleanAdminPin)) {
            return { ok: false, error: "Enter your 4-digit Owner/Admin PIN to save to cloud." };
          }
          const res = await adminUpsertStaffViaServerApi(cleanAdminPin, newStaff, cleanPin);
          if (!res.ok) {
            return { ok: false, error: res.error ?? "Cloud staff update failed. Check Owner PIN." };
          }
        }
        const auditEntry: AuditLog = {
          id: uid("aud"),
          action: "STAFF_UPDATED",
          refLabel: `Staff · ${cleanName}`,
          details: `Added ${member.role} account for ${cleanName}`,
          amount: 0,
          reason: "Staff account created",
          requestedBy: currentStaff?.name ?? "Admin",
          approvedBy: currentStaff ? `${currentStaff.name} (${currentStaff.role})` : "Admin",
          createdAt: now,
        };
        setData((d) => {
          if (d.staff.some((s) => s.id === newId)) return d;
          return {
            ...d,
            staff: [...d.staff, newStaff],
            auditLogs: [auditEntry, ...(d.auditLogs ?? [])].slice(0, 300),
          };
        });
        return { ok: true };
      },

      async updateStaff(id, patch, adminPin) {
        if (!can(currentStaff?.role, "MANAGE_STAFF")) {
          return { ok: false, error: "Only Owner / Admin can manage staff accounts." };
        }
        const cur = latestDataRef.current;
        const existing = cur.staff.find((s) => s.id === id);
        if (!existing) return { ok: false, error: "Staff member not found." };

        const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
        const rawNewPin =
          patch.pin !== undefined && patch.pin.trim() !== "" && patch.pin.trim() !== MASKED_PIN
            ? patch.pin.trim()
            : undefined;
        const nextRole = patch.role ?? existing.role;
        const nextActive = patch.active ?? existing.active;

        if (!nextName) return { ok: false, error: "Staff name is required." };
        if (rawNewPin !== undefined) {
          if (!isValidFourDigitPin(rawNewPin)) return { ok: false, error: "PIN must be exactly 4 digits." };
          if (nextActive && cur.staff.some((s) => s.id !== id && s.active && verifyPinLocally(s, rawNewPin))) {
            return { ok: false, error: "This 4-digit PIN is already used by another active staff member." };
          }
        }

        // Prevent locking out the last active Owner / Admin
        const otherActiveAdmins = cur.staff.filter((s) => s.id !== id && s.active && s.role === "ADMIN").length;
        if (existing.role === "ADMIN" && (!nextActive || nextRole !== "ADMIN") && otherActiveAdmins === 0) {
          return { ok: false, error: "At least one active Owner / Admin account is required." };
        }

        const client = getSupabaseClient();
        if (client) {
          const cleanAdminPin = (adminPin ?? "").trim();
          if (!isValidFourDigitPin(cleanAdminPin)) {
            return { ok: false, error: "Enter your 4-digit Owner/Admin PIN to save to cloud." };
          }
          const res = await adminUpsertStaffViaServerApi(
            cleanAdminPin,
            { id, name: nextName, role: nextRole, active: nextActive },
            rawNewPin
          );
          if (!res.ok) {
            return { ok: false, error: res.error ?? "Cloud staff update failed. Check Owner PIN." };
          }
        }

        const now = new Date().toISOString();
        const auditEntry: AuditLog = {
          id: uid("aud"),
          action: "STAFF_UPDATED",
          refLabel: `Staff · ${nextName}`,
          details: `Updated ${nextName} (${nextRole}, ${nextActive ? "Active" : "Inactive"}${rawNewPin ? ", PIN rotated" : ""})`,
          amount: 0,
          reason: "Staff account updated",
          requestedBy: currentStaff?.name ?? "Admin",
          approvedBy: currentStaff ? `${currentStaff.name} (${currentStaff.role})` : "Admin",
          createdAt: now,
        };

        setData((d) => {
          const liveExisting = d.staff.find((s) => s.id === id);
          if (!liveExisting) return d;
          const liveOtherAdmins = d.staff.filter((s) => s.id !== id && s.active && s.role === "ADMIN").length;
          if (liveExisting.role === "ADMIN" && (!nextActive || nextRole !== "ADMIN") && liveOtherAdmins === 0) {
            return d;
          }
          return {
            ...d,
            staff: d.staff.map((s) =>
              s.id === id
                ? {
                    ...s,
                    name: nextName,
                    role: nextRole,
                    active: nextActive,
                    pin: MASKED_PIN,
                    pinHash: nextActive ? (rawNewPin ? hashPinForLocal(id, rawNewPin) : s.pinHash) : undefined,
                    isDemoPin: nextActive ? (rawNewPin ? isDemoPinValue(rawNewPin) : s.isDemoPin) : false,
                  }
                : s
            ),
            auditLogs: [auditEntry, ...(d.auditLogs ?? [])].slice(0, 300),
          };
        });

        return { ok: true };
      },

      updateSettings(patch) {
        if (!can(currentStaff?.role, "MANAGE_STAFF")) return;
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
        if (!can(currentStaff?.role, "MANAGE_STAFF")) return;
        // Never wipe live cloud production data when Supabase is connected
        if (isSupabaseConfigured) return;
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
