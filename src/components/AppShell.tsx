"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ComponentType, type ReactNode } from "react";
import {
  BarChartIcon,
  BookOpenIcon,
  BoxesIcon,
  ChefHatIcon,
  CloudIcon,
  CloudOffIcon,
  LockIcon,
  LogOutIcon,
  SettingsIcon,
  ShieldUserIcon,
  TableIcon,
  TruckIcon,
} from "@/components/Icons";
import { can, type Permission } from "@/lib/permissions";
import { useStore } from "@/lib/store";
import { ROLE_LABEL } from "@/lib/types";

interface NavItem {
  href: string;
  label: string;
  Icon: ComponentType<{ size?: number; className?: string }>;
  perm: Permission;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/tables", label: "Tables", Icon: TableIcon, perm: "TAKE_ORDER" },
  { href: "/online", label: "Online", Icon: TruckIcon, perm: "ONLINE_ORDER" },
  { href: "/kitchen", label: "Kitchen KOT", Icon: ChefHatIcon, perm: "VIEW_KOT" },
  { href: "/admin/inventory", label: "Inventory", Icon: BoxesIcon, perm: "INVENTORY" },
  { href: "/admin/menu", label: "Menu", Icon: BookOpenIcon, perm: "MANAGE_MENU" },
  { href: "/admin/tables", label: "Zones", Icon: SettingsIcon, perm: "MANAGE_TABLES" },
  { href: "/admin/reports", label: "Reports", Icon: BarChartIcon, perm: "REPORTS" },
  { href: "/admin/staff", label: "Staff & Bill", Icon: ShieldUserIcon, perm: "MANAGE_STAFF" },
];

export function AppShell({
  children,
  requiredPerm,
}: {
  children: ReactNode;
  requiredPerm?: Permission;
}) {
  const { ready, syncStatus, pendingOfflineSync, currentStaff, settings, logout } = useStore();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (ready && !currentStaff) {
      router.replace("/");
    }
  }, [ready, currentStaff, router]);

  if (!ready || !currentStaff) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-100 text-slate-500 font-medium">
        Loading Ponnusami POS...
      </div>
    );
  }

  const allowedNav = NAV_ITEMS.filter((item) => can(currentStaff.role, item.perm));
  const hasAccess = !requiredPerm || can(currentStaff.role, requiredPerm);

  return (
    <div className="min-h-screen flex flex-col bg-slate-100 pb-20 md:pb-0">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-red-700 text-white shadow-md">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center font-black text-lg text-amber-200 shrink-0">
              P
            </div>
            <div className="truncate">
              <div className="font-bold text-base leading-tight truncate">{settings.name}</div>
              <div className="text-xs text-red-100 truncate">
                {currentStaff.name} · {ROLE_LABEL[currentStaff.role]}
              </div>
            </div>
          </div>

          {/* Desktop / Tablet Nav */}
          <nav className="hidden md:flex items-center gap-1">
            {allowedNav.map((item) => {
              const active = pathname === item.href;
              const Icon = item.Icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`px-3.5 py-2 rounded-lg text-sm font-semibold transition-colors flex items-center gap-1.5 ${
                    active ? "bg-white text-red-700 shadow-sm" : "text-red-50 hover:bg-white/15"
                  }`}
                >
                  <Icon size={16} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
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
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                syncStatus === "cloud"
                  ? "bg-emerald-500/20 text-emerald-100 border border-emerald-300/30"
                  : syncStatus === "syncing"
                  ? "bg-amber-400/20 text-amber-100 border border-amber-300/30"
                  : "bg-white/15 text-red-100 border border-white/20"
              }`}
            >
              {syncStatus === "cloud" || syncStatus === "syncing" ? (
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
              onClick={() => {
                logout();
                router.replace("/");
              }}
              className="px-3 py-1.5 rounded-lg bg-red-800 hover:bg-red-900 text-xs sm:text-sm font-semibold text-white shrink-0 flex items-center gap-1.5"
            >
              <LogOutIcon size={15} />
              <span>Lock</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 py-5">
        {hasAccess ? (
          children
        ) : (
          <div className="max-w-md mx-auto mt-12 bg-white rounded-2xl p-6 shadow-sm border border-slate-200 text-center">
            <div className="w-12 h-12 mx-auto mb-3 rounded-2xl bg-slate-100 text-slate-700 flex items-center justify-center">
              <LockIcon size={24} />
            </div>
            <h2 className="text-lg font-bold text-slate-900">Access Restricted</h2>
            <p className="text-sm text-slate-600 mt-1">
              Your role ({ROLE_LABEL[currentStaff.role]}) does not have permission to open this screen.
            </p>
          </div>
        )}
      </main>

      {/* Bottom Nav for Android Phones */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 shadow-lg overflow-x-auto">
        <div className="flex min-w-full">
          {allowedNav.map((item) => {
            const active = pathname === item.href;
            const Icon = item.Icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex-1 min-w-[76px] py-2.5 px-1.5 flex flex-col items-center justify-center gap-1 text-[11px] font-semibold whitespace-nowrap ${
                  active ? "text-red-700 bg-red-50" : "text-slate-600"
                }`}
              >
                <Icon size={18} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
