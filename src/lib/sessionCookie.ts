import crypto from "crypto";
import type { Role } from "@/lib/types";

export const SESSION_COOKIE_NAME = "ponnusami_pos_session";
export const SESSION_MAX_AGE_SEC = 60 * 60 * 14; // 14-hour restaurant shift

export interface SessionStaffPayload {
  id: string;
  role: Role;
  name: string;
  iat: number;
}

function resolveSessionSecret(): string | null {
  const configured = process.env.POS_SESSION_SECRET?.trim() || "";
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") return null;
  return "ponnusami-local-dev-secret";
}

export function isSessionSecretConfigured(): boolean {
  return resolveSessionSecret() !== null;
}

export function signSessionToken(payload: { id: string; role: Role; name: string }): string | null {
  const secret = resolveSessionSecret();
  if (!secret) return null;
  const body = Buffer.from(
    JSON.stringify({ ...payload, iat: Date.now() }),
    "utf8"
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): SessionStaffPayload | null {
  if (!token || !token.includes(".")) return null;
  const secret = resolveSessionSecret();
  if (!secret) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expectedSig = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Partial<SessionStaffPayload>;
    if (!parsed.id || !parsed.role || !parsed.name || typeof parsed.iat !== "number") return null;
    if (Date.now() - parsed.iat > SESSION_MAX_AGE_SEC * 1000) return null;
    return {
      id: String(parsed.id),
      role: parsed.role as Role,
      name: String(parsed.name),
      iat: parsed.iat,
    };
  } catch {
    return null;
  }
}
