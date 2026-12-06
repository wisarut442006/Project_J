"use client";
import { AuthProvider } from "@/components/auth";

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return <AuthProvider>{children}</AuthProvider>;
}
