import { ApiError, badRequest, body, conflict, optStr, reqDate, reqInt, route } from "@/lib/api";
import { withTransaction } from "@/lib/db";

/**
 * POST /api/boardings/check-in — book / check-in a pet into a cage.
 * Concurrency control: the cage row is locked (SELECT ... FOR UPDATE) for the duration of the
 * transaction, overlap is re-checked under the lock, and the DB exclusion constraint `no_cage_overlap`
 * is the final guard against double booking.
 * check_in_date <= today → status checked_in, otherwise reserved.
 */
export const POST = route(
  ["RECEPTIONIST", "MANAGER"],
  async ({ req, user }) => {
    const b = await body(req);
    const petId = reqInt(b.pet_id, "pet_id");
    const cageId = reqInt(b.cage_id, "cage_id");
    const from = reqDate(b.check_in_date, "วันที่เข้าพัก");
    const to = reqDate(b.check_out_date, "วันที่ออก");
    if (to <= from) throw badRequest("วันที่ออกต้องหลังวันที่เข้าพักอย่างน้อย 1 คืน");

    return withTransaction(async (c) => {
      const cage = (await c.query(`SELECT * FROM cages WHERE cage_id = $1 FOR UPDATE`, [cageId])).rows[0];
      if (!cage) throw new ApiError(404, "ไม่พบกรง");
      if (cage.status !== "active") throw conflict(`กรง ${cage.code} ปิดปรับปรุง`);

      const today = (await c.query(`SELECT (now() AT TIME ZONE 'Asia/Bangkok')::date::text AS d`)).rows[0].d as string;
      if (from < today) throw badRequest("ไม่สามารถจองย้อนหลังได้");

      const overlap = (
        await c.query(
          `SELECT b.boarding_id, p.name FROM boardings b JOIN pets p ON p.pet_id = b.pet_id
            WHERE b.cage_id = $1 AND b.status IN ('reserved','checked_in')
              AND daterange(b.check_in_date, b.check_out_date, '[)') && daterange($2::date, $3::date, '[)')`,
          [cageId, from, to],
        )
      ).rows[0];
      if (overlap) throw conflict(`กรง ${cage.code} ไม่ว่างในช่วงวันที่เลือก (จองโดย ${overlap.name})`);

      const petBusy = (
        await c.query(
          `SELECT 1 FROM boardings WHERE pet_id = $1 AND status IN ('reserved','checked_in')
              AND daterange(check_in_date, check_out_date, '[)') && daterange($2::date, $3::date, '[)')`,
          [petId, from, to],
        )
      ).rows[0];
      if (petBusy) throw conflict("สัตว์เลี้ยงนี้มีการฝากเลี้ยงในช่วงเวลาดังกล่าวแล้ว");

      const checkedIn = from <= today;
      const r = await c.query(
        `INSERT INTO boardings (pet_id, cage_id, check_in_date, check_out_date, status, daily_rate, feeding_instructions, care_notes,
                                actual_check_in_at, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8, CASE WHEN $5::varchar = 'checked_in' THEN now() END, $9) RETURNING *`,
        [petId, cageId, from, to, checkedIn ? "checked_in" : "reserved", cage.daily_rate, optStr(b.feeding_instructions),
         optStr(b.care_notes), user.userId],
      );
      return r.rows[0];
    });
  },
  { status: 201 },
);
