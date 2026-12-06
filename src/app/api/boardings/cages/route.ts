import { badRequest, route } from "@/lib/api";
import { query } from "@/lib/db";

// GET /api/boardings/cages?from=YYYY-MM-DD&to=YYYY-MM-DD — cage availability for a date range
export const GET = route(["RECEPTIONIST", "MANAGER"], async ({ url }) => {
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  if ((from && !to) || (!from && to)) throw badRequest("ต้องระบุทั้ง from และ to");
  if (from && to && to <= from) throw badRequest("วันที่ออกต้องหลังวันที่เข้า");
  return query(
    `SELECT c.*,
            cur.boarding_id AS current_boarding_id, cur.pet_name AS current_pet, cur.check_out_date AS current_until,
            cur.status AS current_status,
            ($1::date IS NULL OR NOT EXISTS (
               SELECT 1 FROM boardings b WHERE b.cage_id = c.cage_id AND b.status IN ('reserved','checked_in')
                  AND daterange(b.check_in_date, b.check_out_date, '[)') && daterange($1::date, $2::date, '[)')
            )) AND c.status = 'active' AS available,
            COALESCE((SELECT json_agg(json_build_object('boarding_id', b.boarding_id, 'pet_name', p.name, 'from', b.check_in_date,
                                                         'to', b.check_out_date, 'status', b.status) ORDER BY b.check_in_date)
                        FROM boardings b JOIN pets p ON p.pet_id = b.pet_id
                       WHERE b.cage_id = c.cage_id AND b.status IN ('reserved','checked_in')
                         AND b.check_out_date >= CURRENT_DATE), '[]') AS bookings
       FROM cages c
       LEFT JOIN LATERAL (
         SELECT b.boarding_id, b.check_out_date, b.status, p.name AS pet_name
           FROM boardings b JOIN pets p ON p.pet_id = b.pet_id
          WHERE b.cage_id = c.cage_id AND b.status = 'checked_in'
          LIMIT 1
       ) cur ON TRUE
      ORDER BY c.code`,
    [from, to],
  );
});
