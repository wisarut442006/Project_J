"use client";
import Link from "next/link";
import { useCallback, useState } from "react";
import { AuthLayout, OtpPopup, PasswordInput, useCountdown } from "@/components/AuthLayout";
import { Icon } from "@/components/icons";
import { Button, ErrorBox, Field, Input } from "@/components/ui";
import { api, type HttpError } from "@/lib/client";
import { homeFor, type Role } from "@/lib/roles";

type Sent = { message: string; resend_after: number; dev_otp?: string };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function ForgotPasswordPage() {
  const [step, setStep] = useState<"email" | "reset">("email");
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [popup, setPopup] = useState(false);
  const [left, setLeft] = useCountdown();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const closePopup = useCallback(() => setPopup(false), []);

  /** Sends a reset code (throws on error, e.g. 429 cooldown). */
  async function requestOtp() {
    const target = email.trim().toLowerCase();
    const r = await api<Sent>("/auth/forgot-password", { body: { email: target } });
    setSentTo(target);
    setDevOtp(r.dev_otp ?? null);
    setLeft(r.resend_after);
  }

  async function start(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (sentTo && sentTo === email.trim().toLowerCase()) return setPopup(true); // code already sent → reopen
    if (!EMAIL_RE.test(email.trim())) return setError("กรุณากรอกอีเมลให้ถูกต้อง");
    setBusy(true);
    try {
      await requestOtp();
      setPopup(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function reset(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password !== confirm) return setError("ยืนยันรหัสผ่านไม่ตรงกัน");
    setBusy(true);
    try {
      const data = await api<{ user: { roles: Role[] } }>("/auth/reset-password", { body: { new_password: password } });
      window.location.href = homeFor(data.user.roles);
    } catch (err) {
      const he = err as HttpError;
      setError(he.message);
      if (he.status === 401) {
        // verification expired / already used → start over
        setStep("email");
        setSentTo(null);
      }
      setBusy(false);
    }
  }

  return (
    <AuthLayout
      title={step === "email" ? "ลืมรหัสผ่าน" : "ตั้งรหัสผ่านใหม่"}
      subtitle={step === "email" ? "กรอกอีเมลที่ใช้สมัคร ระบบจะส่งรหัส OTP เพื่อยืนยันว่าเป็นเจ้าของบัญชี" : "ยืนยันตัวตนแล้ว ตั้งรหัสผ่านใหม่สำหรับบัญชีของคุณ"}
    >
      {step === "email" ? (
        <form onSubmit={start} className="mt-8 space-y-4">
          <ErrorBox error={error} />
          <Field label="อีเมล">
            <Input
              type="email"
              required
              autoFocus
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (sentTo) setSentTo(null); // a different address needs a new code
              }}
              placeholder="name@example.com"
            />
          </Field>
          <Button type="submit" loading={busy} className="w-full">
            {sentTo ? "กรอกรหัส OTP" : "ส่งรหัส OTP"}
          </Button>
          {sentTo && <p className="text-center text-xs text-slate-500">หากอีเมลนี้มีบัญชีอยู่ ระบบได้ส่งรหัส OTP ไปแล้ว</p>}
        </form>
      ) : (
        <form onSubmit={reset} className="mt-8 space-y-4">
          <ErrorBox error={error} />
          <div>
            <span className="mb-1 block text-sm font-medium text-slate-700">อีเมล</span>
            <div className="relative">
              <Input value={sentTo ?? ""} disabled className="pr-9 !bg-emerald-50 !text-slate-700" />
              <Icon name="check" size={18} className="absolute right-3 top-1/2 -translate-y-1/2 text-emerald-600" />
            </div>
            <p className="mt-1 flex items-center gap-1 text-xs font-medium text-emerald-700">
              <Icon name="check" size={14} /> ยืนยันรหัส OTP แล้ว (ตั้งรหัสใหม่ได้ภายใน 15 นาที)
            </p>
          </div>
          <Field label="รหัสผ่านใหม่" hint="อย่างน้อย 8 ตัวอักษร มีทั้งตัวอักษรและตัวเลข">
            <PasswordInput required autoFocus minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Field label="ยืนยันรหัสผ่านใหม่">
            <PasswordInput required autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </Field>
          <Button type="submit" loading={busy} className="w-full">
            บันทึกรหัสผ่านใหม่และเข้าสู่ระบบ
          </Button>
          <p className="text-center text-xs text-slate-400">อุปกรณ์อื่นที่เข้าสู่ระบบค้างไว้จะถูกออกจากระบบ</p>
        </form>
      )}

      <p className="mt-6 text-center text-sm text-slate-600">
        จำรหัสผ่านได้แล้ว?{" "}
        <Link href="/login" className="font-medium text-teal-700 hover:underline">
          เข้าสู่ระบบ
        </Link>
      </p>

      <OtpPopup
        key={sentTo ?? ""}
        open={popup}
        onClose={closePopup}
        email={sentTo}
        devOtp={devOtp}
        verify={async (otp) => {
          await api("/auth/forgot-password/verify-otp", { body: { email: sentTo, otp } });
        }}
        onVerified={() => {
          setPopup(false);
          setDevOtp(null);
          setError(null);
          setStep("reset");
        }}
        resendLeft={left}
        onResend={requestOtp}
      />
    </AuthLayout>
  );
}
