import { route } from "@/lib/api";
import { query } from "@/lib/db";

// GET /api/boardings?status=active|all — stays list with latest care logs
export const GET = route(["RECEPTIONIST", "MANAGER"], async ({ url }) => {
  const all = url.searchParams.get("status") === "all";
  return query(
    `SELECT b.*, p.name AS pet_name, p.species, p.breed, p.allergies, o.full_name AS owner_name, o.phone AS owner_phone,
            c.code AS cage_code, c.size AS cage_size,
            ((now() AT TIME ZONE 'Asia/Bangkok')::date - b.check_in_date) AS nights_so_far,
            (b.check_out_date - b.check_in_date) AS planned_nights,
            COALESCE((SELECT json_agg(l ORDER BY l.log_date DESC, l.log_id DESC)
                        FROM (SELECT bl.*, u.full_name AS staff_name FROM boarding_logs bl LEFT JOIN users u ON u.user_id = bl.staff_id
                               WHERE bl.boarding_id = b.boarding_id) l), '[]') AS logs
       FROM boardings b
       JOIN pets p ON p.pet_id = b.pet_id
       JOIN owners o ON o.owner_id = p.owner_id
       JOIN cages c ON c.cage_id = b.cage_id
      WHERE $1::boolean OR b.status IN ('reserved','checked_in')
      ORDER BY (b.status = 'checked_in') DESC, b.check_in_date
      LIMIT 200`,
    [all],
  );
});
