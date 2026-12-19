import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/sessionCookie";

export async function GET(req: NextRequest) {
  const raw = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = verifySessionToken(raw);
  if (!session) {
    return NextResponse.json({ ok: false, staff: null }, { status: 401 });
  }
  return NextResponse.json({
    ok: true,
    staff: {
      id: session.id,
      name: session.name,
      role: session.role,
    },
  });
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
