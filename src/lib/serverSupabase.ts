import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import {
  SESSION_COOKIE_NAME,
  verifySessionToken,
  type SessionStaffPayload,
} from "@/lib/sessionCookie";
import type { Role } from "@/lib/types";

export interface ServerSupabaseResult {
  client: SupabaseClient;
  hasServiceRole: boolean;
}

/**
 * Creates a server-only Supabase client using SUPABASE_SERVICE_ROLE_KEY.
 * In production, fails closed (returns null) if SUPABASE_SERVICE_ROLE_KEY is missing.
 * In local development, falls back to NEXT_PUBLIC_SUPABASE_ANON_KEY so local dev still works.
 */
export function getServerSupabaseAdmin(): ServerSupabaseResult | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!url) return null;
  if (serviceKey) {
    return {
      client: createClient(url, serviceKey, { auth: { persistSession: false } }),
      hasServiceRole: true,
    };
  }
  if (process.env.NODE_ENV === "production" || !anonKey) {
    return null;
  }
  return {
    client: createClient(url, anonKey, { auth: { persistSession: false } }),
    hasServiceRole: false,
  };
}

/**
 * Verifies the HTTP-only HMAC-signed POS session cookie and optional role allowlist.
 */
export function requirePosSession(
  req: NextRequest,
  allowedRoles?: readonly Role[]
): { ok: true; session: SessionStaffPayload } | { ok: false; response: NextResponse } {
  const raw = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = verifySessionToken(raw);
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Authentication required. Please unlock POS with your PIN." },
        { status: 401 }
      ),
    };
  }
  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(session.role)) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "You do not have permission to perform this action." },
        { status: 403 }
      ),
    };
  }
  return { ok: true, session };
}
