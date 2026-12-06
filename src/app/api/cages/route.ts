import { body, oneOf, optNum, reqStr, route } from "@/lib/api";
import { queryOne } from "@/lib/db";

// POST /api/cages — Manager: add a cage / room
export const POST = route(
  ["MANAGER"],
  async ({ req }) => {
    const b = await body(req);
    return queryOne(`INSERT INTO cages (code, size, cage_type, daily_rate) VALUES ($1,$2,$3,$4) RETURNING *`, [
      reqStr(b.code, "รหัสกรง").toUpperCase(),
      oneOf(b.size, ["S", "M", "L", "XL"] as const, "ขนาด"),
      oneOf(b.cage_type, ["dog", "cat", "small_pet"] as const, "ประเภท"),
      optNum(b.daily_rate) ?? 0,
    ]);
  },
  { status: 201 },
);
