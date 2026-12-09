import { route } from "@/lib/api";
import { queryOne } from "@/lib/db";

// GET /api/auth/me — any logged-in role: current profile + roles + clinic (also while the clinic awaits activation)
export const GET = route(
  "any",
  async ({ user }) => {
    const profile = await queryOne(
      `SELECT user_id, email, full_name, phone, last_login_at FROM users WHERE user_id = $1`,
      [user.userId],
    );
    const clinic = await queryOne(`SELECT clinic_id, name, status, clinic_type FROM clinics WHERE clinic_id = $1`, [user.clinicId]);
    return { ...profile, roles: user.roles, owner_id: user.ownerId, clinic };
  },
  { inactiveClinic: true },
);
