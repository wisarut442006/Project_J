import { publicRoute } from "@/lib/api";
import { query } from "@/lib/db";

// GET /api/clinics/public — Public: active clinics, for the pet-owner sign-up form
export const GET = publicRoute(async () =>
  query(`SELECT clinic_id, name, province, clinic_type FROM clinics WHERE status = 'active' ORDER BY name`),
);
