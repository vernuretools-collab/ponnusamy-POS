import { NextRequest, NextResponse } from "next/server";
import { getServerSupabaseAdmin, requirePosSession } from "@/lib/serverSupabase";

const ALLOWED_ROLES = ["ADMIN", "MANAGER"] as const;

export async function GET(req: NextRequest) {
  const auth = requirePosSession(req, ALLOWED_ROLES);
  if (!auth.ok) return auth.response;

  const db = getServerSupabaseAdmin();
  if (!db) {
    return NextResponse.json(
      { ok: false, error: "Server database credentials are not configured." },
      { status: 503 }
    );
  }

  try {
    const { data, error } = await db.client
      .from("z_reports")
      .select("*")
      .order("closed_at", { ascending: false })
      .limit(30);

    if (error) {
      console.error("[POS Z-Reports] Fetch error:", error.message);
      return NextResponse.json({ ok: false, error: "Could not load Z-Reports." }, { status: 500 });
    }

    return NextResponse.json({ ok: true, data: data ?? [] });
  } catch (err) {
    console.error("[POS Z-Reports] Unexpected GET error:", err);
    return NextResponse.json({ ok: false, error: "Z-Report service error." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = requirePosSession(req, ALLOWED_ROLES);
  if (!auth.ok) return auth.response;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request payload." }, { status: 400 });
  }

  const id = String(body.id ?? "").trim();
  const closedAt = String(body.closedAt ?? "").trim();
  if (!id || !closedAt) {
    return NextResponse.json({ ok: false, error: "Missing Z-Report ID or timestamp." }, { status: 400 });
  }

  const db = getServerSupabaseAdmin();
  if (!db) {
    return NextResponse.json(
      { ok: false, error: "Server database credentials are not configured." },
      { status: 503 }
    );
  }

  try {
    const row = {
      id,
      closed_at: closedAt,
      closed_by: `${auth.session.name} (${auth.session.role})`,
      total_bills: Math.max(0, Math.floor(Number(body.totalBills ?? 0) || 0)),
      gross_subtotal: Number(body.grossSubtotal ?? 0) || 0,
      total_revenue: Number(body.totalRevenue ?? 0) || 0,
      cash_sales: Number(body.cashSales ?? 0) || 0,
      upi_sales: Number(body.upiSales ?? 0) || 0,
      card_sales: Number(body.cardSales ?? 0) || 0,
      channel_totals: body.channelTotals ?? null,
      total_gst: Number(body.totalGst ?? 0) || 0,
      total_discount: Number(body.totalDiscount ?? 0) || 0,
      voided_bills_count: Math.max(0, Math.floor(Number(body.voidedBillsCount ?? 0) || 0)),
      voided_bills_total: Number(body.voidedBillsTotal ?? 0) || 0,
      opening_float: Number(body.openingFloat ?? 0) || 0,
      cash_payouts: Number(body.cashPayouts ?? 0) || 0,
      expected_cash: Number(body.expectedCash ?? 0) || 0,
      counted_cash: Number(body.countedCash ?? 0) || 0,
      variance: Number(body.variance ?? 0) || 0,
      note: body.note ? String(body.note).slice(0, 500) : null,
    };

    const { error } = await db.client.from("z_reports").upsert([row]);
    if (error) {
      console.error("[POS Z-Reports] Upsert error:", error.message);
      return NextResponse.json({ ok: false, error: "Could not save Z-Report." }, { status: 500 });
    }

    return NextResponse.json({ ok: true, id });
  } catch (err) {
    console.error("[POS Z-Reports] Unexpected POST error:", err);
    return NextResponse.json({ ok: false, error: "Z-Report save error." }, { status: 500 });
  }
}
