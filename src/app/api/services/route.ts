import { body, oneOf, optNum, reqStr, route } from "@/lib/api";
import { query, queryOne } from "@/lib/db";

const CATS = ["exam", "procedure", "lab", "grooming", "other"] as const;

export const GET = route(["RECEPTIONIST", "VET", "NURSE", "MANAGER"], async ({ url }) =>
  query(
    `SELECT * FROM services WHERE ($1::boolean OR is_active) ORDER BY category, price`,
    [url.searchParams.get("all") === "1"],
  ),
);

export const POST = route(
  ["MANAGER"],
  async ({ req }) => {
    const b = await body(req);
    return queryOne(`INSERT INTO services (code, name, category, price) VALUES ($1,$2,$3,$4) RETURNING *`, [
      reqStr(b.code, "รหัส").toUpperCase(),
      reqStr(b.name, "ชื่อบริการ"),
      oneOf(b.category, CATS, "หมวด"),
      optNum(b.price) ?? 0,
    ]);
  },
  { status: 201 },
);
