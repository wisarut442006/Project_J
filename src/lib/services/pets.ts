import "server-only";
import { ApiError, badRequest, oneOf, optNum, optStr, reqStr } from "../api";
import type { AuthUser } from "../auth";
import { queryOne } from "../db";

export const SPECIES = ["dog", "cat", "rabbit", "bird", "other"] as const;

export function petFields(b: Record<string, unknown>) {
  const birth = optStr(b.birth_date);
  if (birth && !/^\d{4}-\d{2}-\d{2}$/.test(birth)) throw badRequest("วันเกิดไม่ถูกต้อง");
  return {
    name: reqStr(b.name, "ชื่อสัตว์เลี้ยง"),
    species: oneOf(b.species, SPECIES, "ชนิดสัตว์"),
    breed: optStr(b.breed),
    sex: b.sex ? oneOf(b.sex, ["male", "female", "unknown"] as const, "เพศ") : "unknown",
    neutered: Boolean(b.neutered),
    birth_date: birth,
    weight_kg: optNum(b.weight_kg),
    color: optStr(b.color),
    microchip: optStr(b.microchip),
    allergies: optStr(b.allergies),
    notes: optStr(b.notes),
  };
}

/** Owners may only touch their own pets. Staff may access any pet. */
export async function assertPetAccess(user: AuthUser, petId: number) {
  const pet = await queryOne<{ pet_id: number; owner_id: number }>(`SELECT pet_id, owner_id FROM pets WHERE pet_id = $1`, [petId]);
  if (!pet) throw new ApiError(404, "ไม่พบสัตว์เลี้ยง");
  const isStaff = user.roles.some((r) => r !== "OWNER");
  if (!isStaff && pet.owner_id !== user.ownerId) throw new ApiError(403, "ไม่มีสิทธิ์เข้าถึงข้อมูลสัตว์เลี้ยงนี้");
  return pet;
}
