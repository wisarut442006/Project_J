"use client";
import { AppShell } from "@/components/AppShell";
import { AuthProvider } from "@/components/auth";

export default function StaffLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <AppShell>{children}</AppShell>
    </AuthProvider>
  );
}
