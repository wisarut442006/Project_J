import { route } from "@/lib/api";
import { query } from "@/lib/db";

// GET /api/doctors — list active veterinarians (used by booking forms)
export const GET = route("any", async () =>
  query(
    `SELECT u.user_id, u.full_name FROM users u
       JOIN user_roles ur ON ur.user_id = u.user_id JOIN roles r ON r.role_id = ur.role_id
      WHERE r.code = 'VET' AND u.is_active ORDER BY u.full_name`,
  ),
);
