"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useState } from "react";
import { AuthLayout, GoogleButton, OtpPopup, PasswordInput, useCountdown } from "@/components/AuthLayout";
import { Icon } from "@/components/icons";
import { Button, cx, ErrorBox, Field, Input, Loading } from "@/components/ui";
import { api, type HttpError, useApi } from "@/lib/client";
import { homeFor, type Role } from "@/lib/roles";

type Sent = { email: string; resend_after: number; dev_otp?: string };


const go = (data: { user: { roles: Role[] } }) => {
  window.location.href = homeFor(data.user.roles);
};

export default function RegisterPage() {
  return (
    <Suspense>
      <RegisterRouter />
    </Suspense>
  );
}

function RegisterRouter() {
  return useSearchParams().get("google") ? <GoogleSignup /> : <EmailSignup />;
}

function BackToLogin() {
  return (
    <p className="mt-6 text-center text-sm text-slate-600">
      มีบัญชีอยู่แล้ว?{" "}
      <Link href="/login" className="font-medium text-teal-700 hover:underline">
        เข้าสู่ระบบ
      </Link>
    </p>
  );
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function EmailSignup() {
  const providers = useApi<{ google: boolean }>("/auth/providers");
  const [form, setForm] = useState({ full_name: "", email: "", phone: "", password: "", confirm: "" });
  // e-mail verification (OTP popup)
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [popup, setPopup] = useState(false);
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [verified, setVerified] = useState(false);
  const [left, setLeft] = useCountdown();
  // submit
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const closePopup = useCallback(() => setPopup(false), []);

  function resetVerification() {
    setSentTo(null);
    setDevOtp(null);
    setVerified(false);
  }

  /** Sends a code to the e-mail in the field (throws on error). */
  async function requestOtp() {
    const email = form.email.trim().toLowerCase();
    const r = await api<Sent>("/auth/register/send-otp", { body: { email } });
    setSentTo(email);
    setDevOtp(r.dev_otp ?? null);
    setLeft(r.resend_after);
  }

  /** Button next to the e-mail: reopen the popup if a code was already sent to this address. */
  async function verifyEmail() {
    if (sentTo && sentTo === form.email.trim().toLowerCase()) return setPopup(true);
    if (!EMAIL_RE.test(form.email.trim())) return setEmailError("กรุณากรอกอีเมลให้ถูกต้องก่อน");
    setSending(true);
    setEmailError(null);
    try {
      await requestOtp();
      setPopup(true);
    } catch (e) {
      setEmailError((e as Error).message);
    } finally {
      setSending(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!verified) return setError("กรุณายืนยันอีเมลด้วยรหัส OTP ก่อน");
    if (form.password !== form.confirm) return setError("ยืนยันรหัสผ่านไม่ตรงกัน");
    setBusy(true);
    try {
      go(await api("/auth/register", { body: { full_name: form.full_name, phone: form.phone, password: form.password } }));
    } catch (err) {
      const he = err as HttpError;
      setError(he.message);
      if (he.status === 401) resetVerification(); // verification expired → verify again
      setBusy(false);
    }
  }

  return (
    <AuthLayout title="สมัครสมาชิก" subtitle="สำหรับเจ้าของสัตว์เลี้ยง ดูประวัติการรักษา วัคซีน และจองนัดหมายออนไลน์">
      <form className="mt-8 space-y-4" onSubmit={submit}>
        <ErrorBox error={error} />

        <div>
          <label htmlFor="reg-email" className="mb-1 block text-sm font-medium text-slate-700">
            อีเมล
          </label>
          <div className="flex gap-2">
            <div className="relative min-w-0 flex-1">
              <Input
                id="reg-email"
                type="email"
                required
                autoComplete="email"
                placeholder="name@example.com"
                value={form.email}
                disabled={verified}
                className={cx(verified && "pr-9 !bg-emerald-50 !text-slate-700")}
                onChange={(e) => {
                  set("email")(e);
                  setEmailError(null);
                  if (sentTo) resetVerification(); // code was sent to the previous address
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !verified) {
                    e.preventDefault();
                    verifyEmail();
                  }
                }}
              />
              {verified && <Icon name="check" size={18} className="absolute right-3 top-1/2 -translate-y-1/2 text-emerald-600" />}
            </div>
            {!verified && (
              <Button type="button" variant="secondary" onClick={verifyEmail} loading={sending} className="shrink-0 whitespace-nowrap">
                {sentTo ? "กรอก OTP" : "ยืนยันอีเมล"}
              </Button>
            )}
          </div>
          {emailError ? (
            <p className="mt-1 text-xs text-rose-600">{emailError}</p>
          ) : verified ? (
            <p className="mt-1 flex items-center gap-1 text-xs font-medium text-emerald-700">
              <Icon name="check" size={14} /> ยืนยันอีเมลแล้ว
            </p>
          ) : sentTo ? (
            <p className="mt-1 text-xs text-amber-700">ส่งรหัสแล้ว แต่ยังไม่ได้ยืนยัน กด &quot;กรอก OTP&quot;</p>
          ) : (
            <p className="mt-1 text-xs text-slate-500">ระบบจะส่งรหัส OTP 6 หลักไปยังอีเมลนี้</p>
          )}
        </div>

        <Field label="ชื่อ-นามสกุล">
          <Input required autoComplete="name" value={form.full_name} onChange={set("full_name")} />
        </Field>
        <Field label="เบอร์โทรศัพท์">
          <Input type="tel" required autoComplete="tel" value={form.phone} onChange={set("phone")} placeholder="08x-xxx-xxxx" />
        </Field>
        <Field label="รหัสผ่าน" hint="อย่างน้อย 8 ตัวอักษร มีทั้งตัวอักษรและตัวเลข">
          <PasswordInput required minLength={8} autoComplete="new-password" value={form.password} onChange={set("password")} />
        </Field>
        <Field label="ยืนยันรหัสผ่าน">
          <PasswordInput required autoComplete="new-password" value={form.confirm} onChange={set("confirm")} />
        </Field>

        <Button type="submit" loading={busy} disabled={!verified} className="w-full">
          สมัครสมาชิก
        </Button>
        {!verified && <p className="-mt-2 text-center text-xs text-slate-400">ยืนยันอีเมลด้วยรหัส OTP ก่อนจึงจะกดสมัครได้</p>}
      </form>
      <GoogleButton enabled={providers.data?.google ?? (providers.error ? false : undefined)} label="สมัครด้วย Google" />
      <BackToLogin />

      {/* outside the <form> so its buttons never submit it */}
      <OtpPopup
        key={sentTo ?? ""}
        open={popup}
        onClose={closePopup}
        email={sentTo}
        devOtp={devOtp}
        verify={async (otp) => {
          await api("/auth/register/verify-otp", { body: { email: sentTo, otp } });
        }}
        onVerified={() => {
          setVerified(true);
          setDevOtp(null);
          setPopup(false);
        }}
        resendLeft={left}
        onResend={requestOtp}
      />
    </AuthLayout>
  );
}

/** Step after Google: e-mail is verified by Google; collect name + phone to open the owner record. */
function GoogleSignup() {
  const pending = useApi<{ email: string; full_name: string }>("/auth/google/pending");
  const [name, setName] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fullName = name ?? pending.data?.full_name ?? "";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      go(await api("/auth/google/complete", { body: { full_name: fullName, phone } }));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <AuthLayout title="สมัครด้วย Google" subtitle="อีกขั้นตอนเดียว กรุณากรอกเบอร์โทรศัพท์สำหรับติดต่อเรื่องนัดหมาย">
      {pending.loading ? (
        <Loading />
      ) : pending.error ? (
        <div className="mt-8 space-y-4">
          <ErrorBox error={pending.error} />
          <Link href="/register" className="block text-center text-sm font-medium text-teal-700 hover:underline">
            กลับไปหน้าสมัครสมาชิก
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} className="mt-8 space-y-4">
          <ErrorBox error={error} />
          <Field label="อีเมล (ยืนยันแล้วโดย Google)">
            <Input value={pending.data?.email ?? ""} disabled />
          </Field>
          <Field label="ชื่อ-นามสกุล">
            <Input required value={fullName} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="เบอร์โทรศัพท์">
            <Input type="tel" required autoFocus autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="08x-xxx-xxxx" />
          </Field>
          <Button type="submit" loading={busy} className="w-full">
            สร้างบัญชี
          </Button>
        </form>
      )}
      <BackToLogin />
    </AuthLayout>
  );
}
