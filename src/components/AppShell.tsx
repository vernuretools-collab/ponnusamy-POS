"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from "react";
import {
  AlertTriangleIcon,
  BarChartIcon,
  BookOpenIcon,
  BoxesIcon,
  ChefHatIcon,
  ChevronDownIcon,
  CloudIcon,
  CloudOffIcon,
  LockIcon,
  LogOutIcon,
  MoonIcon,
  ReceiptIcon,
  SettingsIcon,
  ShieldUserIcon,
  SunIcon,
  TableIcon,
  TruckIcon,
} from "@/components/Icons";
import { LowStockModal } from "@/components/LowStockModal";
import { can, type Permission } from "@/lib/permissions";
import { useStore } from "@/lib/store";
import { ROLE_LABEL } from "@/lib/types";

interface NavItem {
  href: string;
  label: string;
  description?: string;
  Icon: ComponentType<{ size?: number; className?: string }>;
  perm: Permission;
  group: "primary" | "manage";
}

const NAV_ITEMS: NavItem[] = [
  { href: "/tables", label: "Tables", Icon: TableIcon, perm: "TAKE_ORDER", group: "primary" },
  { href: "/online", label: "Online", Icon: TruckIcon, perm: "ONLINE_ORDER", group: "primary" },
  { href: "/kitchen", label: "Kitchen", Icon: ChefHatIcon, perm: "VIEW_KOT", group: "primary" },
  { href: "/expenses", label: "Expenses", Icon: ReceiptIcon, perm: "EXPENSES", group: "primary" },
  { href: "/admin/inventory", label: "Inventory", Icon: BoxesIcon, perm: "INVENTORY", group: "primary" },
  {
    href: "/admin/menu",
    label: "Menu",
    description: "Dishes, prices & recipes",
    Icon: BookOpenIcon,
    perm: "MANAGE_MENU",
    group: "manage",
  },
  {
    href: "/admin/tables",
    label: "Zones & Tables",
    description: "Floor sections & seating",
    Icon: SettingsIcon,
    perm: "MANAGE_TABLES",
    group: "manage",
  },
  {
    href: "/admin/reports",
    label: "Reports",
    description: "Sales, GST & Z-Reports",
    Icon: BarChartIcon,
    perm: "REPORTS",
    group: "manage",
  },
  {
    href: "/admin/staff",
    label: "Staff & Bill",
    description: "PINs, roles & tax settings",
    Icon: ShieldUserIcon,
    perm: "MANAGE_STAFF",
    group: "manage",
  },
];

export function AppShell({
  children,
  requiredPerm,
}: {
  children: ReactNode;
  requiredPerm?: Permission;
}) {
  const { ready, syncStatus, pendingOfflineSync, currentStaff, settings, inventory, adjustStock, logout } = useStore();
  const router = useRouter();
  const pathname = usePathname();
  const [darkMode, setDarkMode] = useState(false);
  const [showLowStockPopup, setShowLowStockPopup] = useState(false);
  const [manageMenuOpen, setManageMenuOpen] = useState(false);
  const manageMenuRef = useRef<HTMLDivElement | null>(null);
  const prevStockMapRef = useRef<Map<string, number> | null>(null);

  const canManageInventory = can(currentStaff?.role, "INVENTORY");
  const lowStockItems = useMemo(
    () => inventory.filter((i) => i.currentStock <= i.minStock),
    [inventory]
  );

  // Proactively pop up stylish LowStockModal whenever any ingredient decreases while at/below minStock
  useEffect(() => {
    if (!ready || !canManageInventory) return;

    const currentMap = new Map(inventory.map((i) => [i.id, i.currentStock]));
    if (prevStockMapRef.current === null) {
      prevStockMapRef.current = currentMap;
      if (
        lowStockItems.length > 0 &&
        pathname === "/admin/inventory" &&
        !sessionStorage.getItem("ponnusami-pos:low-stock-seen")
      ) {
        sessionStorage.setItem("ponnusami-pos:low-stock-seen", "1");
        const id = setTimeout(() => setShowLowStockPopup(true), 0);
        return () => clearTimeout(id);
      }
      return;
    }

    const droppedIntoOrWithinLow = inventory.some((item) => {
      const prevQty = prevStockMapRef.current!.get(item.id);
      if (prevQty === undefined) return item.currentStock <= item.minStock;
      return item.currentStock < prevQty && item.currentStock <= item.minStock;
    });

    prevStockMapRef.current = currentMap;
    if (droppedIntoOrWithinLow) {
      const id = setTimeout(() => setShowLowStockPopup(true), 0);
      return () => clearTimeout(id);
    }
  }, [inventory, ready, canManageInventory, pathname, lowStockItems.length]);

  useEffect(() => {
    const saved = window.localStorage.getItem("ponnusami_theme");
    const isDark = saved === "dark";
    document.documentElement.classList.toggle("dark", isDark);
    const id = setTimeout(() => setDarkMode(isDark), 0);
    return () => clearTimeout(id);
  }, []);

  function toggleTheme() {
    const next = !darkMode;
    setDarkMode(next);
    document.documentElement.classList.toggle("dark", next);
    window.localStorage.setItem("ponnusami_theme", next ? "dark" : "light");
  }

  useEffect(() => {
    if (!manageMenuOpen) return;
    function handleOutsideClick(e: MouseEvent) {
      if (manageMenuRef.current && !manageMenuRef.current.contains(e.target as Node)) {
        setManageMenuOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setManageMenuOpen(false);
    }
    document.addEventListener("mousedown", handleOutsideClick);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [manageMenuOpen]);

  useEffect(() => {
    if (ready && !currentStaff) {
      router.replace("/");
    }
  }, [ready, currentStaff, router]);

  if (!ready || !currentStaff) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--background)] text-zinc-500 font-medium">
        <div className="flex items-center gap-3 px-5 py-3 rounded-2xl pos-card">
          <span className="w-2.5 h-2.5 rounded-full bg-red-600 animate-pulse" />
          <span className="text-sm font-semibold text-zinc-700 dark:text-zinc-200">Loading Ponnusami POS...</span>
        </div>
      </div>
    );
  }

  const allowedNav = NAV_ITEMS.filter((item) => can(currentStaff.role, item.perm));
  const primaryNav = allowedNav.filter((item) => item.group === "primary");
  const manageNav = allowedNav.filter((item) => item.group === "manage");
  const activeManageItem = manageNav.find((item) => pathname === item.href);
  const hasAccess = !requiredPerm || can(currentStaff.role, requiredPerm);

  return (
    <div className="min-h-screen flex flex-col bg-[#f6f5f1] dark:bg-[#0f1115] pb-24 md:pb-6 transition-colors duration-200">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white/90 dark:bg-[#14161b]/90 backdrop-blur-md border-b border-zinc-200/80 dark:border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <Link href={allowedNav[0]?.href ?? "/tables"} className="flex items-center gap-3 min-w-0 lg:shrink-0 group">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-red-600 to-red-800 flex items-center justify-center font-extrabold text-lg text-amber-100 shadow-sm shadow-red-900/20 shrink-0 group-hover:scale-[1.03] transition-transform">
              P
            </div>
            <div className="min-w-0">
              <div className="font-extrabold text-[15px] tracking-tight text-zinc-900 dark:text-zinc-50 leading-tight truncate">
                {settings.name}
              </div>
              <div className="text-xs text-zinc-500 dark:text-zinc-400 font-medium truncate">
                {currentStaff.name} ·{" "}
                <span className="text-zinc-700 dark:text-zinc-200 font-semibold">
                  {ROLE_LABEL[currentStaff.role]}
                </span>
              </div>
            </div>
          </Link>

          {/* Desktop Nav (shows at lg: 1024px+ so 768-1023px Android tablets never overflow) */}
          <nav
            aria-label="Primary navigation"
            className="hidden lg:flex items-center gap-1 bg-zinc-100/90 dark:bg-white/5 p-1 rounded-2xl border border-zinc-200/70 dark:border-white/10"
          >
            {primaryNav.map((item) => {
              const active = pathname === item.href;
              const Icon = item.Icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`px-3 py-1.5 rounded-xl text-[13px] font-semibold transition-all flex items-center gap-1.5 whitespace-nowrap ${
                    active
                      ? "bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs ring-1 ring-zinc-900/5 dark:ring-white/10"
                      : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-white/60 dark:hover:bg-white/5"
                  }`}
                >
                  <Icon size={15} className={active ? "text-red-600 dark:text-red-400" : "text-zinc-500 dark:text-zinc-400"} />
                  <span>{item.label}</span>
                  {item.href === "/admin/inventory" && lowStockItems.length > 0 && (
                    <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-red-600 text-white text-[10px] font-black leading-4 tabular-nums">
                      {lowStockItems.length}
                    </span>
                  )}
                </Link>
              );
            })}

            {manageNav.length === 1 && (() => {
              const item = manageNav[0];
              const active = pathname === item.href;
              const Icon = item.Icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`px-3 py-1.5 rounded-xl text-[13px] font-semibold transition-all flex items-center gap-1.5 whitespace-nowrap ${
                    active
                      ? "bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs ring-1 ring-zinc-900/5 dark:ring-white/10"
                      : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-white/60 dark:hover:bg-white/5"
                  }`}
                >
                  <Icon size={15} className={active ? "text-red-600 dark:text-red-400" : "text-zinc-500 dark:text-zinc-400"} />
                  <span>{item.label}</span>
                </Link>
              );
            })()}

            {manageNav.length > 1 && (
              <div ref={manageMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setManageMenuOpen((prev) => !prev)}
                  aria-expanded={manageMenuOpen}
                  aria-haspopup="menu"
                  className={`px-3 py-1.5 rounded-xl text-[13px] font-semibold transition-all flex items-center gap-1.5 whitespace-nowrap ${
                    activeManageItem || manageMenuOpen
                      ? "bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs ring-1 ring-zinc-900/5 dark:ring-white/10"
                      : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-white/60 dark:hover:bg-white/5"
                  }`}
                >
                  <SettingsIcon
                    size={15}
                    className={activeManageItem ? "text-red-600 dark:text-red-400" : "text-zinc-500 dark:text-zinc-400"}
                  />
                  <span>{activeManageItem ? activeManageItem.label : "Manage"}</span>
                  <ChevronDownIcon
                    size={14}
                    className={`transition-transform duration-150 ${manageMenuOpen ? "rotate-180" : ""}`}
                  />
                </button>

                {manageMenuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 mt-2 w-60 rounded-2xl bg-white dark:bg-[#181a20] border border-zinc-200/90 dark:border-white/10 shadow-xl p-1.5 z-50 pos-modal-in"
                  >
                    <div className="px-2.5 py-1.5 text-[10px] font-extrabold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
                      Restaurant Management
                    </div>
                    {manageNav.map((item) => {
                      const active = pathname === item.href;
                      const Icon = item.Icon;
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          role="menuitem"
                          onClick={() => setManageMenuOpen(false)}
                          className={`min-h-11 px-3 py-2 rounded-xl flex items-center gap-3 transition-colors ${
                            active
                              ? "bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300"
                              : "text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100/80 dark:hover:bg-white/10"
                          }`}
                        >
                          <div
                            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                              active
                                ? "bg-red-100 dark:bg-red-500/20 text-red-600 dark:text-red-300"
                                : "bg-zinc-100 dark:bg-white/5 text-zinc-500 dark:text-zinc-400"
                            }`}
                          >
                            <Icon size={16} />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-bold leading-tight truncate">{item.label}</div>
                            {item.description && (
                              <div className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-tight mt-0.5 truncate">
                                {item.description}
                              </div>
                            )}
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {canManageInventory && lowStockItems.length > 0 && (
              <button
                type="button"
                onClick={() => setShowLowStockPopup(true)}
                title={`${lowStockItems.length} low-stock ingredient alert(s)`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[11px] font-extrabold bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-500/30 hover:bg-red-100 dark:hover:bg-red-500/25 transition-colors"
              >
                <AlertTriangleIcon size={13} className="animate-pulse" />
                <span className="tabular-nums">{lowStockItems.length} Low</span>
              </button>
            )}

            <span
              title={
                syncStatus === "cloud"
                  ? "Connected to Supabase Live Sync"
                  : syncStatus === "syncing"
                  ? "Syncing with Supabase..."
                  : syncStatus === "offline"
                  ? "Supabase offline — saved locally"
                  : "Local device mode (add Supabase keys in .env.local for multi-device sync)"
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[11px] font-bold border ${
                syncStatus === "cloud"
                  ? "bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-500/30"
                  : syncStatus === "syncing"
                  ? "bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200/80 dark:border-amber-500/30"
                  : "bg-zinc-100 dark:bg-white/10 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-white/10"
              }`}
            >
              {syncStatus === "cloud" ? (
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              ) : syncStatus === "syncing" ? (
                <CloudIcon size={13} />
              ) : (
                <CloudOffIcon size={13} />
              )}
              <span className="hidden sm:inline">
                {syncStatus === "cloud"
                  ? "Live Sync"
                  : syncStatus === "syncing"
                  ? "Syncing"
                  : syncStatus === "offline"
                  ? pendingOfflineSync
                    ? "Offline · Queued"
                    : "Offline"
                  : "Local"}
              </span>
            </span>

            <button
              type="button"
              onClick={toggleTheme}
              title={darkMode ? "Switch to Light Mode" : "Switch to Dark Mode"}
              aria-label={darkMode ? "Switch to Light Mode" : "Switch to Dark Mode"}
              className="w-11 h-11 rounded-xl bg-zinc-100 dark:bg-white/10 hover:bg-zinc-200 dark:hover:bg-white/15 border border-zinc-200/80 dark:border-white/10 text-zinc-700 dark:text-amber-300 flex items-center justify-center transition-all active:scale-[0.96]"
            >
              {darkMode ? <SunIcon size={16} /> : <MoonIcon size={16} />}
            </button>

            <button
              type="button"
              onClick={() => {
                logout();
                router.replace("/");
              }}
              className="px-3.5 min-h-11 py-2 rounded-xl bg-zinc-900 dark:bg-red-600 hover:bg-zinc-800 dark:hover:bg-red-700 active:scale-[0.98] text-xs sm:text-[13px] font-semibold text-white shrink-0 flex items-center gap-1.5 transition-all shadow-xs"
            >
              <LogOutIcon size={14} />
              <span>Lock</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
        {hasAccess ? (
          children
        ) : (
          <div className="max-w-md mx-auto mt-12 pos-card rounded-3xl p-8 text-center">
            <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-red-50 dark:bg-red-500/15 text-red-600 dark:text-red-400 flex items-center justify-center border border-red-100 dark:border-red-500/20">
              <LockIcon size={24} />
            </div>
            <h2 className="text-lg font-extrabold text-zinc-900 dark:text-white">Access Restricted</h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1.5">
              Your role ({ROLE_LABEL[currentStaff.role]}) does not have permission to open this screen.
            </p>
          </div>
        )}
      </main>

      {/* Bottom Nav for Android Phones & Portrait Tablets */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-[#14161b]/95 backdrop-blur-md border-t border-zinc-200/80 dark:border-white/10 shadow-[0_-4px_20px_rgba(24,24,27,0.06)] overflow-x-auto no-scrollbar">
        <div className="flex min-w-full px-1.5 py-1.5 gap-1">
          {allowedNav.map((item) => {
            const active = pathname === item.href;
            const Icon = item.Icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex-1 min-w-[74px] py-2 px-2 rounded-xl flex flex-col items-center justify-center gap-1 text-[11px] font-bold whitespace-nowrap transition-colors ${
                  active
                    ? "text-red-700 dark:text-red-400 bg-red-50/90 dark:bg-red-500/15"
                    : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-white"
                }`}
              >
                <span className="relative">
                  <Icon size={18} />
                  {item.href === "/admin/inventory" && lowStockItems.length > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white text-[9px] font-black flex items-center justify-center tabular-nums">
                      {lowStockItems.length}
                    </span>
                  )}
                </span>
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      {/* Proactive Stylish Low-Stock Pop-up Modal */}
      {canManageInventory && (
        <LowStockModal
          open={showLowStockPopup}
          items={lowStockItems}
          onClose={() => setShowLowStockPopup(false)}
          onQuickRestock={(item, addQty) => adjustStock(item.id, addQty, "Quick restock from alert")}
          showInventoryLink={pathname !== "/admin/inventory"}
        />
      )}
    </div>
  );
}
