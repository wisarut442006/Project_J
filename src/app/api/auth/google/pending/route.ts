import { NextResponse } from "next/server";
import { readCookie, SIGNUP_COOKIE, verifySignupTicket } from "@/lib/auth";

// GET /api/auth/google/pending — Public: profile of a Google sign-up waiting for the phone number
export async function GET(req: Request) {
  const t = await verifySignupTicket(readCookie(req, SIGNUP_COOKIE));
  if (!t) return NextResponse.json({ error: "หมดเวลาการสมัครด้วย Google กรุณาเริ่มใหม่" }, { status: 404 });
  return NextResponse.json({ email: t.email, full_name: t.name });
}
