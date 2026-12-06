"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/client";
import type { Role } from "@/lib/roles";
import { Loading } from "./ui";

export type Me = { user_id: number; email: string; full_name: string; phone: string | null; roles: Role[]; owner_id: number | null };

const Ctx = createContext<Me | null>(null);
export const useMe = () => useContext(Ctx)!;
export const useHasRole = (...roles: Role[]) => {
  const me = useMe();
  return me.roles.some((r) => roles.includes(r));
};

export async function logout() {
  await fetch("/api/auth/logout", { method: "POST" });
  window.location.href = "/login";
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    api<Me>("/auth/me").then(setMe).catch(() => {});
  }, []);
  if (!me) return <Loading />;
  return <Ctx.Provider value={me}>{children}</Ctx.Provider>;
}
