import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import {
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SEC,
  signSessionToken,
} from "@/lib/sessionCookie";
import type { Role } from "@/lib/types";

const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const RATE_LIMIT_MAX_FAILURES = 10;
const RATE_LIMIT_MAX_ENTRIES = 500;
const VALID_ROLES = new Set<Role>(["ADMIN", "MANAGER", "CASHIER", "WAITER", "KITCHEN"]);

interface RateEntry {
  failures: number;
  resetAt: number;
}

const ipFailures = new Map<string, RateEntry>();

function pruneExpiredFailures(now: number) {
  if (ipFailures.size <= RATE_LIMIT_MAX_ENTRIES) return;
  for (const [key, entry] of ipFailures) {
    if (now >= entry.resetAt) ipFailures.delete(key);
  }
  if (ipFailures.size > RATE_LIMIT_MAX_ENTRIES) {
    const oldestKey = ipFailures.keys().next().value;
    if (oldestKey) ipFailures.delete(oldestKey);
  }
}

function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim() || "unknown";
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

function checkRateLimit(ip: string): { blocked: boolean; retryAfterSec: number } {
  const now = Date.now();
  const entry = ipFailures.get(ip);
  if (!entry || now >= entry.resetAt) {
    if (entry) ipFailures.delete(ip);
    return { blocked: false, retryAfterSec: 0 };
  }
  if (entry.failures >= RATE_LIMIT_MAX_FAILURES) {
    return { blocked: true, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }
  return { blocked: false, retryAfterSec: 0 };
}

function recordFailure(ip: string) {
  const now = Date.now();
  pruneExpiredFailures(now);
  const entry = ipFailures.get(ip);
  if (!entry || now >= entry.resetAt) {
    ipFailures.set(ip, { failures: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
  } else {
    entry.failures += 1;
  }
}

function clearFailures(ip: string) {
  ipFailures.delete(ip);
}

function getServerSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    (process.env.NODE_ENV !== "production" ? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() : undefined);
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const limit = checkRateLimit(ip);
  if (limit.blocked) {
    return NextResponse.json(
      { ok: false, error: `Too many failed PIN attempts. Try again in ${limit.retryAfterSec}s.` },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
    );
  }

  let body: { pin?: string; requiredRoles?: Role[]; setSession?: boolean };
  try {
    body = (await req.json()) as { pin?: string; requiredRoles?: Role[]; setSession?: boolean };
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request payload." }, { status: 400 });
  }

  const pin = String(body.pin ?? "").trim();
  if (!/^\d{4}$/.test(pin)) {
    recordFailure(ip);
    return NextResponse.json({ ok: false, error: "PIN must be 4 digits." }, { status: 400 });
  }

  const filteredRoles = Array.isArray(body.requiredRoles)
    ? body.requiredRoles.filter((r): r is Role => VALID_ROLES.has(r as Role))
    : [];
  const requiredRoles = filteredRoles.length > 0 ? filteredRoles : null;
  const supabase = getServerSupabase();
  if (!supabase) {
    return NextResponse.json({ ok: false, mode: "local", error: "Supabase not configured." }, { status: 200 });
  }

  try {
    // Primary path: SECURITY DEFINER pgcrypto bcrypt verification RPC
    const rpcRes = await supabase.rpc("verify_staff_pin", {
      p_pin: pin,
      p_required_roles: requiredRoles,
    });

    let matched: { id: string; name: string; role: Role; active: boolean } | null = null;

    if (!rpcRes.error) {
      const row = Array.isArray(rpcRes.data) ? rpcRes.data[0] : rpcRes.data;
      if (row && row.id) {
        matched = {
          id: String(row.id),
          name: String(row.name),
          role: row.role as Role,
          active: Boolean(row.active),
        };
      }
    } else {
      console.error("[POS Auth] verify_staff_pin RPC failed:", rpcRes.error.message);
      return NextResponse.json({ ok: false, error: "Authentication service unavailable." }, { status: 503 });
    }

    if (!matched) {
      recordFailure(ip);
      return NextResponse.json(
        {
          ok: false,
          error: requiredRoles ? "Invalid Manager or Owner PIN." : "Invalid PIN. Try again.",
        },
        { status: 401 }
      );
    }

    clearFailures(ip);
    const res = NextResponse.json({ ok: true, mode: "supabase", staff: matched });
    if (body.setSession !== false) {
      const token = signSessionToken(matched);
      if (!token) {
        return NextResponse.json(
          { ok: false, error: "POS_SESSION_SECRET is not configured in production." },
          { status: 503 }
        );
      }
      res.cookies.set(SESSION_COOKIE_NAME, token, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: SESSION_MAX_AGE_SEC,
      });
    }
    return res;
  } catch (err) {
    console.error("[POS Auth] PIN verification error:", err);
    return NextResponse.json({ ok: false, error: "Authentication service error." }, { status: 500 });
  }
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}
