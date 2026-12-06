import { route } from "@/lib/api";
import { query } from "@/lib/db";

export const GET = route(["MANAGER"], async () =>
  query(
    `SELECT r.*, count(ur.user_id)::int AS users FROM roles r LEFT JOIN user_roles ur ON ur.role_id = r.role_id
      GROUP BY r.role_id ORDER BY r.role_id`,
  ),
);
