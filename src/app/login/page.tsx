"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { AuthLayout, GoogleButton, PasswordInput } from "@/components/AuthLayout";
import { Button, ErrorBox, Field, Input } from "@/components/ui";
import { useApi } from "@/lib/client";
import { canAccessPath, homeFor, ROLE_LABEL, type Role } from "@/lib/roles";

const DEMO: { email: string; role: Role }[] = [
  { email: "manager@vet.local", role: "MANAGER" },
  { email: "reception@vet.local", role: "RECEPTIONIST" },
  { email: "vet@vet.local", role: "VET" },
  { email: "owner@vet.local", role: "OWNER" },
];

const OAUTH_ERRORS: Record<string, string> = {
  google_not_configured: "ยังไม่ได้ตั้งค่าการเข้าสู่ระบบด้วย Google",
  google_cancelled: "ยกเลิกการเข้าสู่ระบบด้วย Google แล้ว",
  google_state: "การเข้าสู่ระบบด้วย Google หมดเวลา กรุณาลองอีกครั้ง",
  google_failed: "เข้าสู่ระบบด้วย Google ไม่สำเร็จ กรุณาลองอีกครั้ง",
  google_other_account: "อีเมลนี้เชื่อมกับบัญชี Google อื่นอยู่แล้ว",
  inactive: "บัญชีนี้ถูกระงับการใช้งาน",
};

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const params = useSearchParams();
  const next = params.get("next");
  const providers = useApi<{ google: boolean }>("/auth/providers");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(OAUTH_ERRORS[params.get("error") ?? ""] ?? null);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const r = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error);
      const roles = data.user.roles as Role[];
      window.location.href = next && next.startsWith("/") && canAccessPath(roles, next) ? next : homeFor(roles);
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  }

  return (
    <AuthLayout title="เข้าสู่ระบบ" subtitle="สำหรับเจ้าหน้าที่ สัตวแพทย์ และเจ้าของสัตว์เลี้ยง">
      <form onSubmit={submit} className="mt-8 space-y-4">
        <ErrorBox error={error} />
        <Field label="อีเมล">
          <Input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
        </Field>
        <div>
          <div className="mb-1 flex items-baseline justify-between">
            <label htmlFor="password" className="text-sm font-medium text-slate-700">
              รหัสผ่าน
            </label>
            <Link href="/forgot-password" className="text-xs font-medium text-teal-700 hover:underline">
              ลืมรหัสผ่าน?
            </Link>
          </div>
          <PasswordInput id="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <Button type="submit" loading={loading} className="w-full">
          เข้าสู่ระบบ
        </Button>
      </form>

      <GoogleButton enabled={providers.data?.google ?? (providers.error ? false : undefined)} next={next} />

      <p className="mt-6 text-center text-sm text-slate-600">
        เจ้าของสัตว์เลี้ยงที่ยังไม่มีบัญชี?{" "}
        <Link href="/register" className="font-medium text-teal-700 hover:underline">
          สมัครสมาชิก
        </Link>
      </p>

      <div className="mt-8 rounded-xl bg-white p-4 ring-1 ring-slate-200">
        <p className="mb-2 text-xs font-medium text-slate-500">บัญชีทดลอง (รหัสผ่าน password123)</p>
        <div className="grid grid-cols-2 gap-2">
          {DEMO.map((d) => (
            <button
              key={d.email}
              type="button"
              onClick={() => {
                setEmail(d.email);
                setPassword("password123");
              }}
              className="rounded-lg px-2.5 py-2 text-left text-xs ring-1 ring-slate-200 hover:bg-teal-50 hover:ring-teal-300"
            >
              <span className="block font-medium text-slate-900">{ROLE_LABEL[d.role]}</span>
              <span className="text-slate-500">{d.email}</span>
            </button>
          ))}
        </div>
      </div>
    </AuthLayout>
  );
}
