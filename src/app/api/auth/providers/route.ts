import { NextResponse } from "next/server";
import { googleConfigured } from "@/lib/services/google";
import { smtpConfigured } from "@/lib/services/mail";

// GET /api/auth/providers — Public: which sign-in options are configured
export function GET() {
  return NextResponse.json({ google: googleConfigured(), email_delivery: smtpConfigured() });
}
