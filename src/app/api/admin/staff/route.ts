import { NextRequest, NextResponse } from "next/server";
import { isValidFourDigitPin } from "@/lib/pinSecurity";
import { getServerSupabaseAdmin, requirePosSession } from "@/lib/serverSupabase";
import type { Role } from "@/lib/types";

const VALID_ROLES = new Set<Role>(["ADMIN", "MANAGER", "CASHIER", "WAITER", "KITCHEN"]);

interface AdminStaffRequestBody {
  adminPin?: string;
  staff?: {
    id?: string;
    name?: string;
    role?: Role;
    active?: boolean;
  };
  newPin?: string;
}

export async function POST(req: NextRequest) {
  const auth = requirePosSession(req, ["ADMIN"]);
  if (!auth.ok) return auth.response;

  let body: AdminStaffRequestBody;
  try {
    body = (await req.json()) as AdminStaffRequestBody;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request payload." }, { status: 400 });
  }

  const adminPin = String(body.adminPin ?? "").trim();
  if (!isValidFourDigitPin(adminPin)) {
    return NextResponse.json({ ok: false, error: "Owner/Admin PIN must be 4 digits." }, { status: 400 });
  }

  const staffId = String(body.staff?.id ?? "").trim();
  const staffName = String(body.staff?.name ?? "").trim();
  const staffRole = body.staff?.role;
  const staffActive = Boolean(body.staff?.active);
  const newPin = body.newPin !== undefined && body.newPin !== null ? String(body.newPin).trim() : "";

  if (!staffId || !staffName || staffName.length > 80) {
    return NextResponse.json({ ok: false, error: "Valid staff ID and name are required." }, { status: 400 });
  }
  if (!staffRole || !VALID_ROLES.has(staffRole)) {
    return NextResponse.json({ ok: false, error: "Invalid staff role." }, { status: 400 });
  }
  if (newPin && !isValidFourDigitPin(newPin)) {
    return NextResponse.json({ ok: false, error: "Staff PIN must be exactly 4 digits." }, { status: 400 });
  }

  const db = getServerSupabaseAdmin();
  if (!db) {
    return NextResponse.json(
      { ok: false, error: "Server database credentials are not configured." },
      { status: 503 }
    );
  }

  try {
    const res = await db.client.rpc("admin_upsert_staff", {
      p_admin_pin: adminPin,
      p_id: staffId,
      p_name: staffName,
      p_role: staffRole,
      p_pin: newPin || null,
      p_active: staffActive,
    });

    if (res.error) {
      console.error("[POS Admin Staff] RPC error:", res.error.message);
      return NextResponse.json(
        { ok: false, error: "Could not save staff account to database." },
        { status: 500 }
      );
    }

    const payload = res.data as { ok?: boolean; error?: string } | null;
    if (!payload?.ok) {
      return NextResponse.json(
        { ok: false, error: payload?.error ?? "Invalid Owner/Admin PIN or duplicate staff PIN." },
        { status: 400 }
      );
    }

    return NextResponse.json({ ok: true, id: staffId });
  } catch (err) {
    console.error("[POS Admin Staff] Unexpected error:", err);
    return NextResponse.json({ ok: false, error: "Staff update service error." }, { status: 500 });
  }
}
