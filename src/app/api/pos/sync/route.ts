import { NextRequest, NextResponse } from "next/server";
import { can } from "@/lib/permissions";
import { getServerSupabaseAdmin, requirePosSession } from "@/lib/serverSupabase";
import {
  seedAllToSupabase,
  syncDiffToSupabase,
  type PosDataSnapshot,
} from "@/lib/supabaseSync";
import type { Role } from "@/lib/types";

interface SyncRequestBody {
  mode?: "diff" | "seed";
  prev?: PosDataSnapshot;
  next?: PosDataSnapshot;
  seed?: PosDataSnapshot;
}

function listChangedIds<T extends { id: string }>(prev: T[], next: T[]) {
  const prevMap = new Map(prev.map((x) => [x.id, JSON.stringify(x)]));
  const nextIds = new Set(next.map((x) => x.id));
  const upserts = next.filter((x) => prevMap.get(x.id) !== JSON.stringify(x));
  const deletes = prev.filter((x) => !nextIds.has(x.id)).map((x) => x.id);
  return { upserts, deletes };
}

function checkSyncPermissions(
  role: Role,
  prev: PosDataSnapshot,
  next: PosDataSnapshot
): string | null {
  // 1. Restaurant settings (includes UPI ID, GSTIN, FSSAI): Owner/Admin only
  if (JSON.stringify(prev.settings) !== JSON.stringify(next.settings)) {
    if (!can(role, "MANAGE_STAFF")) {
      return "Only Owner/Admin can modify restaurant settings or UPI details.";
    }
  }

  // 2. Zones: Owner/Admin only
  const zonesDiff = listChangedIds(prev.zones, next.zones);
  if ((zonesDiff.upserts.length > 0 || zonesDiff.deletes.length > 0) && !can(role, "MANAGE_TABLES")) {
    return "Only Owner/Admin can modify dining zones.";
  }

  // 3. Dining tables: structural changes (add/delete/rename/seats/zone) require MANAGE_TABLES;
  //    status changes (AVAILABLE/OCCUPIED/BILLED/BLOCKED) allowed for floor/billing staff.
  const tablesDiff = listChangedIds(prev.tables, next.tables);
  if (tablesDiff.deletes.length > 0 && !can(role, "MANAGE_TABLES")) {
    return "Only Owner/Admin can delete dining tables.";
  }
  if (tablesDiff.upserts.length > 0 && !can(role, "MANAGE_TABLES")) {
    const prevById = new Map(prev.tables.map((t) => [t.id, t]));
    for (const t of tablesDiff.upserts) {
      const old = prevById.get(t.id);
      const isStatusOnly =
        old &&
        old.name === t.name &&
        old.seats === t.seats &&
        old.zoneId === t.zoneId;
      if (!isStatusOnly) {
        return "Only Owner/Admin can add or edit dining table layout.";
      }
    }
    if (!can(role, "TAKE_ORDER") && !can(role, "BILLING")) {
      return "You do not have permission to update table status.";
    }
  }

  // 4. Categories, Menu & Recipes: MANAGE_MENU (Admin/Manager)
  const categoriesDiff = listChangedIds(prev.categories, next.categories);
  const menuDiff = listChangedIds(prev.menu, next.menu);
  const recipesChanged = JSON.stringify(prev.recipes) !== JSON.stringify(next.recipes);
  if (
    (categoriesDiff.upserts.length > 0 ||
      categoriesDiff.deletes.length > 0 ||
      menuDiff.upserts.length > 0 ||
      menuDiff.deletes.length > 0 ||
      recipesChanged) &&
    !can(role, "MANAGE_MENU")
  ) {
    return "Only Admin or Manager can modify menu, categories, or recipes.";
  }

  // 5. Inventory: deletions or metadata edits require INVENTORY; stock-only updates also allowed during KOT auto-deduction
  const invDiff = listChangedIds(prev.inventory, next.inventory);
  if (invDiff.deletes.length > 0 && !can(role, "INVENTORY")) {
    return "Only Admin or Manager can delete inventory items.";
  }
  if (invDiff.upserts.length > 0 && !can(role, "INVENTORY")) {
    const prevInvById = new Map(prev.inventory.map((i) => [i.id, i]));
    for (const item of invDiff.upserts) {
      const old = prevInvById.get(item.id);
      const isStockOnly =
        old &&
        old.name === item.name &&
        old.unit === item.unit &&
        old.minStock === item.minStock &&
        old.costPerUnit === item.costPerUnit &&
        old.supplier === item.supplier;
      if (!isStockOnly) {
        return "Only Admin or Manager can edit inventory definitions.";
      }
    }
    if (!can(role, "TAKE_ORDER") && !can(role, "ONLINE_ORDER") && !can(role, "BILLING")) {
      return "You do not have permission to adjust stock.";
    }
  }

  // 6. Bills: BILLING required, and hard-deletes are NEVER permitted
  const billsDiff = listChangedIds(prev.bills, next.bills);
  if (billsDiff.deletes.length > 0) {
    return "Bills are immutable and cannot be hard-deleted.";
  }
  if (billsDiff.upserts.length > 0 && !can(role, "BILLING")) {
    return "You do not have permission to create or update bills.";
  }

  // 7. Expenses: EXPENSES required, and hard-deletes are NEVER permitted
  const expensesDiff = listChangedIds(prev.expenses ?? [], next.expenses ?? []);
  if (expensesDiff.deletes.length > 0) {
    return "Expenses are immutable and cannot be hard-deleted.";
  }
  if (expensesDiff.upserts.length > 0 && !can(role, "EXPENSES")) {
    return "You do not have permission to record or void expenses.";
  }

  // 8. Audit Logs: append-only (hard-deletes are NEVER permitted)
  const auditDiff = listChangedIds(prev.auditLogs ?? [], next.auditLogs ?? []);
  if (auditDiff.deletes.length > 0) {
    return "Audit logs are append-only and cannot be deleted.";
  }

  return null;
}

export async function POST(req: NextRequest) {
  let body: SyncRequestBody;
  try {
    body = (await req.json()) as SyncRequestBody;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid sync payload." }, { status: 400 });
  }

  const db = getServerSupabaseAdmin();
  if (!db) {
    return NextResponse.json(
      { ok: false, error: "Server database credentials are not configured." },
      { status: 503 }
    );
  }

  // First-time empty DB bootstrap: allowed ONLY if both staff & zones tables are completely empty
  if (body.mode === "seed") {
    if (!body.seed) {
      return NextResponse.json({ ok: false, error: "Missing seed snapshot." }, { status: 400 });
    }
    try {
      const [staffCheck, zoneCheck] = await Promise.all([
        db.client.from("staff").select("id").limit(1),
        db.client.from("zones").select("id").limit(1),
      ]);
      if ((staffCheck.data?.length ?? 0) > 0 || (zoneCheck.data?.length ?? 0) > 0) {
        return NextResponse.json(
          { ok: false, error: "Database is already initialized." },
          { status: 409 }
        );
      }
      await seedAllToSupabase(db.client, body.seed);
      return NextResponse.json({ ok: true, mode: "seed" });
    } catch (err) {
      console.error("[POS Sync] Seed error:", err);
      return NextResponse.json({ ok: false, error: "Database initialization failed." }, { status: 500 });
    }
  }

  // Standard incremental sync: requires verified signed POS session cookie
  const auth = requirePosSession(req);
  if (!auth.ok) return auth.response;

  if (!body.prev || !body.next) {
    return NextResponse.json({ ok: false, error: "Missing prev/next sync snapshots." }, { status: 400 });
  }

  const permError = checkSyncPermissions(auth.session.role, body.prev, body.next);
  if (permError) {
    return NextResponse.json({ ok: false, error: permError }, { status: 403 });
  }

  try {
    // Strip staff mutations from general sync (staff must go through /api/admin/staff)
    const sanitizedNext: PosDataSnapshot = {
      ...body.next,
      staff: body.prev.staff,
    };
    await syncDiffToSupabase(db.client, body.prev, sanitizedNext);
    return NextResponse.json({ ok: true, mode: "diff" });
  } catch (err) {
    console.error("[POS Sync] Diff sync error:", err);
    return NextResponse.json({ ok: false, error: "Cloud sync failed." }, { status: 500 });
  }
}
