import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import type { KotTicket, Order, OrderChannel, OrderItem, StockLog } from "@/lib/types";

interface UrbanPiperItem {
  id?: string | number;
  merchant_id?: string;
  title?: string;
  name?: string;
  quantity?: number;
  qty?: number;
  price?: number;
  food_type?: string | number; // UrbanPiper: 1 = Veg, 2 = Non-Veg
  isVeg?: boolean;
  instructions?: string;
  note?: string;
}

interface UrbanPiperPayload {
  // Standard UrbanPiper Order Relay envelope
  order?: {
    details?: {
      id?: string | number;
      channel?: string;
      ext_platforms?: Array<{ id?: string; name?: string }>;
      instructions?: string;
      discount?: number;
    };
    items?: UrbanPiperItem[];
  };
  // Simplified direct / simulator payload
  channel?: string;
  externalOrderId?: string;
  items?: UrbanPiperItem[];
  customerName?: string;
}

function uid(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

function normalizeChannel(raw?: string): Exclude<OrderChannel, "DINE_IN" | "TAKEAWAY"> {
  const up = (raw ?? "").toUpperCase();
  if (up.includes("ZOMATO")) return "ZOMATO";
  return "SWIGGY";
}

function parsePayload(body: UrbanPiperPayload) {
  const details = body.order?.details;
  const ext = details?.ext_platforms?.[0];
  const channel = normalizeChannel(ext?.name ?? details?.channel ?? body.channel);
  const externalOrderId = String(
    ext?.id ?? details?.id ?? body.externalOrderId ?? `${channel.slice(0, 3)}-${Math.floor(100000 + Math.random() * 900000)}`
  ).trim();
  const rawItems = body.order?.items ?? body.items ?? [];

  return { channel, externalOrderId, rawItems };
}

export async function GET() {
  const supabaseConfigured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  );
  return NextResponse.json({
    ok: true,
    service: "Ponnusami POS — UrbanPiper Swiggy/Zomato Webhook",
    supabaseConfigured,
    secretProtected: Boolean(process.env.URBANPIPER_WEBHOOK_SECRET?.trim()),
  });
}

export async function POST(req: NextRequest) {
  try {
    const expectedSecret = process.env.URBANPIPER_WEBHOOK_SECRET?.trim();
    if (expectedSecret) {
      const provided =
        req.headers.get("x-urbanpiper-secret") ||
        req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ||
        req.nextUrl.searchParams.get("secret") ||
        "";
      if (provided !== expectedSecret) {
        return NextResponse.json({ ok: false, error: "Invalid webhook secret." }, { status: 401 });
      }
    }

    const body = (await req.json()) as UrbanPiperPayload;
    const { channel, externalOrderId, rawItems } = parsePayload(body);

    if (!Array.isArray(rawItems) || rawItems.length === 0) {
      return NextResponse.json({ ok: false, error: "Webhook payload must contain at least one item." }, { status: 400 });
    }

    const now = new Date().toISOString();
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "";
    const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() || "";

    // If Supabase isn't configured, build normalized objects for local-only simulator fallback
    if (!supabaseUrl || !supabaseKey) {
      const orderId = uid("ord");
      const items: OrderItem[] = rawItems.map((it) => {
        const qty = Math.max(1, Number(it.quantity ?? it.qty ?? 1));
        return {
          id: uid("oi"),
          menuItemId: String(it.merchant_id ?? it.id ?? uid("ext")),
          name: String(it.title ?? it.name ?? "Online Item"),
          price: Math.max(0, Number(it.price ?? 0)),
          qty,
          isVeg: it.isVeg !== undefined ? Boolean(it.isVeg) : String(it.food_type ?? "1") === "1",
          note: it.instructions?.trim() || it.note?.trim() || undefined,
          kotSentQty: qty,
        };
      });

      const order: Order = {
        id: orderId,
        orderNumber: Math.floor(200 + Math.random() * 700),
        channel,
        externalOrderId,
        items,
        status: "OPEN",
        discountPercent: 0,
        createdAt: now,
        staffName: `${channel === "SWIGGY" ? "Swiggy" : "Zomato"} Auto`,
      };

      const kot: KotTicket = {
        id: uid("kot"),
        kotNumber: Math.floor(10 + Math.random() * 90),
        orderId,
        orderNumber: order.orderNumber,
        channel,
        externalOrderId,
        items: items.map((i) => ({ name: i.name, qty: i.qty, isVeg: i.isVeg, note: i.note })),
        status: "NEW",
        createdAt: now,
        updatedAt: now,
      };

      return NextResponse.json({ ok: true, mode: "local", deduplicated: false, order, kot });
    }

    const supabase = createClient(supabaseUrl, supabaseKey, { auth: { persistSession: false } });

    // Deduplicate webhook retries by external_order_id
    const { data: existingOrder } = await supabase
      .from("orders")
      .select("id, order_number")
      .eq("external_order_id", externalOrderId)
      .maybeSingle();

    if (existingOrder) {
      return NextResponse.json({
        ok: true,
        mode: "supabase",
        deduplicated: true,
        orderId: existingOrder.id,
        orderNumber: existingOrder.order_number,
        message: `Order ${externalOrderId} was already imported.`,
      });
    }

    // Load menu, recipes, inventory, and latest order/KOT numbers in parallel
    const [menuRes, recipesRes, invRes, maxOrderRes, maxKotRes] = await Promise.all([
      supabase.from("menu_items").select("id, name, price, is_veg"),
      supabase.from("dish_recipes").select("menu_item_id, inventory_item_id, qty_per_dish"),
      supabase.from("inventory_items").select("id, name, unit, current_stock"),
      supabase.from("orders").select("order_number").order("order_number", { ascending: false }).limit(1),
      supabase.from("kot_tickets").select("kot_number").order("kot_number", { ascending: false }).limit(1),
    ]);

    const menuRows = menuRes.data ?? [];
    const menuById = new Map(menuRows.map((m) => [String(m.id), m]));
    const menuByName = new Map(menuRows.map((m) => [String(m.name).trim().toLowerCase(), m]));

    const nextOrderNumber = Math.max(101, Number(maxOrderRes.data?.[0]?.order_number ?? 100) + 1);
    const nextKotNumber = Math.max(1, Number(maxKotRes.data?.[0]?.kot_number ?? 0) + 1);

    const items: OrderItem[] = rawItems.map((it) => {
      const qty = Math.max(1, Number(it.quantity ?? it.qty ?? 1));
      const rawName = String(it.title ?? it.name ?? "Online Item").trim();
      const matched =
        (it.merchant_id ? menuById.get(String(it.merchant_id)) : undefined) ??
        menuByName.get(rawName.toLowerCase());

      return {
        id: uid("oi"),
        menuItemId: matched ? String(matched.id) : String(it.merchant_id ?? uid("ext")),
        name: matched ? String(matched.name) : rawName,
        price: Number(it.price ?? matched?.price ?? 0),
        qty,
        isVeg:
          it.isVeg !== undefined
            ? Boolean(it.isVeg)
            : matched
            ? Boolean(matched.is_veg)
            : String(it.food_type ?? "1") === "1",
        note: it.instructions?.trim() || it.note?.trim() || undefined,
        kotSentQty: qty,
      };
    });

    const orderId = uid("ord");
    const staffName = `${channel === "SWIGGY" ? "Swiggy" : "Zomato"} Auto`;

    const orderRow = {
      id: orderId,
      order_number: nextOrderNumber,
      channel,
      table_id: null,
      table_name: null,
      external_order_id: externalOrderId,
      items,
      status: "OPEN",
      discount_percent: 0,
      created_at: now,
      staff_name: staffName,
    };

    const kotId = uid("kot");
    const kotRow = {
      id: kotId,
      kot_number: nextKotNumber,
      order_id: orderId,
      order_number: nextOrderNumber,
      channel,
      table_name: null,
      external_order_id: externalOrderId,
      items: items.map((i) => ({ name: i.name, qty: i.qty, isVeg: i.isVeg, note: i.note })),
      status: "NEW",
      created_at: now,
      updated_at: now,
    };

    const [ordInsert, kotInsert] = await Promise.all([
      supabase.from("orders").insert([orderRow]),
      supabase.from("kot_tickets").insert([kotRow]),
    ]);

    if (ordInsert.error) {
      return NextResponse.json({ ok: false, error: ordInsert.error.message }, { status: 500 });
    }
    if (kotInsert.error) {
      return NextResponse.json({ ok: false, error: kotInsert.error.message }, { status: 500 });
    }

    // Auto-deduct recipe inventory for matched dishes
    const recipesByMenu = new Map<string, Array<{ inventory_item_id: string; qty_per_dish: number }>>();
    for (const r of recipesRes.data ?? []) {
      const mId = String(r.menu_item_id);
      const list = recipesByMenu.get(mId) ?? [];
      list.push({ inventory_item_id: String(r.inventory_item_id), qty_per_dish: Number(r.qty_per_dish ?? 0) });
      recipesByMenu.set(mId, list);
    }

    const deductions: Record<string, number> = {};
    for (const oi of items) {
      for (const line of recipesByMenu.get(oi.menuItemId) ?? []) {
        deductions[line.inventory_item_id] = (deductions[line.inventory_item_id] ?? 0) + line.qty_per_dish * oi.qty;
      }
    }

    const invRows = invRes.data ?? [];
    const stockUpdates: Promise<unknown>[] = [];
    const newLogs: Array<Record<string, unknown>> = [];

    for (const inv of invRows) {
      const used = deductions[String(inv.id)];
      if (!used) continue;
      const roundedUsed = Number(used.toFixed(3));
      const nextStock = Math.max(0, Number((Number(inv.current_stock ?? 0) - roundedUsed).toFixed(3)));
      stockUpdates.push(
        Promise.resolve(
          supabase
            .from("inventory_items")
            .update({ current_stock: nextStock, updated_at: now })
            .eq("id", String(inv.id))
        )
      );
      const logEntry: StockLog = {
        id: uid("log"),
        inventoryItemId: String(inv.id),
        itemName: String(inv.name),
        delta: -roundedUsed,
        unit: inv.unit as StockLog["unit"],
        reason: `Auto-deduct (${channel} KOT #${nextKotNumber})`,
        createdAt: now,
        staffName,
      };
      newLogs.push({
        id: logEntry.id,
        inventory_item_id: logEntry.inventoryItemId,
        item_name: logEntry.itemName,
        delta: logEntry.delta,
        unit: logEntry.unit,
        reason: logEntry.reason,
        created_at: logEntry.createdAt,
        staff_name: logEntry.staffName,
      });
    }

    if (stockUpdates.length) await Promise.all(stockUpdates);
    if (newLogs.length) await supabase.from("stock_logs").insert(newLogs);

    return NextResponse.json({
      ok: true,
      mode: "supabase",
      deduplicated: false,
      orderId,
      orderNumber: nextOrderNumber,
      kotId,
      kotNumber: nextKotNumber,
      channel,
      externalOrderId,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Invalid webhook request.";
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}
