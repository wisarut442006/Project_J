"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Logo } from "@/components/AppShell";
import { Icon } from "@/components/icons";
import { Button, cx, Input, Modal, Spinner } from "@/components/ui";
import { api } from "@/lib/client";

/** Two-column auth screen: teal brand panel (desktop) + form column. */
export function AuthLayout({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-gradient-to-br from-teal-600 to-emerald-700 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <Logo light />
        <div className="relative z-10 max-w-md">
          <h1 className="text-4xl font-bold leading-tight text-white">
            ดูแลทุกชีวิตด้วยหัวใจ
            <br />
            และข้อมูลที่แม่นยำ
          </h1>
          <p className="mt-4 text-teal-50">ระบบโรงพยาบาลสัตว์ครบวงจร: เวชระเบียน คิวตรวจ คลังยาแยกล็อต รับฝากเลี้ยง และการเงิน ในที่เดียว</p>
          <div className="mt-8 grid grid-cols-3 gap-3 text-sm">
            {[
              ["stethoscope", "ตรวจรักษา"],
              ["pill", "คลังยา FEFO"],
              ["home", "Pet Hotel"],
            ].map(([i, t]) => (
              <div key={t} className="rounded-xl bg-white/10 p-3 backdrop-blur">
                <Icon name={i} className="mb-2 text-amber-300" />
                {t}
              </div>
            ))}
          </div>
        </div>
        <p className="text-sm text-teal-100">© {new Date().getFullYear()} PetCare Animal Hospital</p>
        <Icon name="paw" size={420} className="absolute -bottom-24 -right-24 text-white/5" />
      </div>

      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <Logo />
          </div>
          <h2 className="text-2xl font-bold text-slate-900">{title}</h2>
          {subtitle && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
          {children}
        </div>
      </div>
    </div>
  );
}

function GoogleLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

/** "Continue with Google". Shown disabled with a setup hint in development when not configured. */
export function GoogleButton({ enabled, next, label = "เข้าสู่ระบบด้วย Google" }: { enabled: boolean | undefined; next?: string | null; label?: string }) {
  if (enabled === undefined) return <div className="h-10" />;
  if (!enabled && process.env.NODE_ENV === "production") return null;
  const href = `/api/auth/google${next ? `?next=${encodeURIComponent(next)}` : ""}`;
  return (
    <div>
      <div className="my-5 flex items-center gap-3 text-xs text-slate-400">
        <span className="h-px flex-1 bg-slate-200" />
        หรือ
        <span className="h-px flex-1 bg-slate-200" />
      </div>
      <a
        href={enabled ? href : undefined}
        aria-disabled={!enabled}
        className={cx(
          "flex h-10 w-full items-center justify-center gap-2.5 rounded-lg bg-white text-sm font-medium text-slate-700 ring-1 ring-slate-200 transition",
          enabled ? "hover:bg-slate-50" : "cursor-not-allowed opacity-50",
        )}
      >
        <GoogleLogo />
        {label}
      </a>
      {!enabled && <p className="mt-1.5 text-center text-xs text-slate-400">ตั้งค่า GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET เพื่อเปิดใช้งาน</p>}
    </div>
  );
}

/** Six single-digit boxes; supports typing, paste of the whole code, and backspace navigation. */
export function OtpInput({
  value,
  onChange,
  disabled,
  status,
}: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  status?: "ok" | "error";
}) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  // latest value, readable before React re-renders (focus moves synchronously after a keystroke)
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  }, [value]);
  const focus = (i: number) => refs.current[Math.max(0, Math.min(5, i))]?.focus();
  const update = (v: string) => {
    latest.current = v;
    onChange(v);
  };

  return (
    <div className="flex justify-between gap-2" role="group" aria-label="รหัส OTP 6 หลัก">
      {Array.from({ length: 6 }, (_, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          value={value[i] ?? ""}
          disabled={disabled}
          inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          autoFocus={i === 0}
          aria-label={`หลักที่ ${i + 1}`}
          onFocus={(e) => {
            if (i > latest.current.length) focus(latest.current.length); // no gaps: jump to the first empty box
            else e.target.select();
          }}
          onChange={(e) => {
            const typed = e.target.value.replace(/\D/g, "");
            const cur = latest.current;
            update((cur.slice(0, i) + typed + cur.slice(i + 1)).replace(/\D/g, "").slice(0, 6));
            if (typed) focus(i + typed.length);
          }}
          onKeyDown={(e) => {
            const cur = latest.current;
            if (e.key === "Backspace" && !cur[i] && i > 0) {
              e.preventDefault();
              update(cur.slice(0, i - 1) + cur.slice(i));
              focus(i - 1);
            } else if (e.key === "ArrowLeft") focus(i - 1);
            else if (e.key === "ArrowRight") focus(i + 1);
          }}
          className={cx(
            "h-12 w-full min-w-0 rounded-lg border-0 text-center text-xl font-semibold text-slate-900 ring-inset outline-none focus:ring-2 focus:ring-teal-600 disabled:cursor-not-allowed",
            status === "ok"
              ? "bg-emerald-50 ring-2 ring-emerald-500"
              : status === "error"
                ? "bg-white ring-2 ring-rose-400"
                : "bg-white ring-1 ring-slate-300 disabled:bg-slate-50",
          )}
        />
      ))}
    </div>
  );
}

/** Seconds-left countdown for the "resend code" button. */
export function useCountdown(): [number, (sec: number) => void] {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((l) => l - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return [left, setLeft];
}

export function ResendLink({ left, onResend, busy }: { left: number; onResend: () => void; busy?: boolean }) {
  return (
    <p className="text-center text-sm text-slate-600">
      ไม่ได้รับรหัส?{" "}
      {left > 0 ? (
        <span className="text-slate-400">ส่งใหม่ได้ใน {left} วินาที</span>
      ) : (
        <button type="button" onClick={onResend} disabled={busy} className="font-medium text-teal-700 hover:underline disabled:opacity-50">
          ส่งรหัสใหม่
        </button>
      )}
    </p>
  );
}

/** Development only: SMTP is not configured, so the API returns the code for testing. */
export function DevOtpNote({ code }: { code: string | null }) {
  if (!code) return null;
  return (
    <div className="flex items-start gap-2 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-200">
      <Icon name="alert" size={18} className="mt-0.5 shrink-0" />
      <span>
        โหมดพัฒนา (ยังไม่ได้ตั้งค่า SMTP): รหัส OTP คือ <b className="font-mono tracking-widest">{code}</b>
      </span>
    </div>
  );
}

export function PasswordInput(p: React.InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input
        {...p}
        type={show ? "text" : "password"}
        className="h-10 w-full rounded-lg border-0 bg-white px-3 pr-16 text-sm text-slate-900 ring-1 ring-inset ring-slate-300 placeholder:text-slate-400 focus:ring-2 focus:ring-teal-600"
      />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        className="absolute inset-y-0 right-0 px-3 text-xs font-medium text-slate-500 hover:text-teal-700"
        tabIndex={-1}
      >
        {show ? "ซ่อน" : "แสดง"}
      </button>
    </div>
  );
}

type OtpStatus = "idle" | "checking" | "ok" | "error";

/**
 * OTP popup: 6 boxes, checks as soon as the 6th digit is typed, shows the status, resend + close.
 * `verify` throws with a user-facing message on a wrong code. On success it shows ✓ briefly,
 * then calls `onVerified`. Remount it (key) when the target e-mail changes.
 */
export function OtpPopup({
  open,
  onClose,
  email,
  devOtp,
  verify,
  onVerified,
  resendLeft,
  onResend,
  closeLabel = "แก้ไขอีเมล",
}: {
  open: boolean;
  onClose: () => void;
  email: string | null;
  devOtp: string | null;
  verify: (code: string) => Promise<void>;
  onVerified: () => void;
  resendLeft: number;
  onResend: () => Promise<void>;
  closeLabel?: string;
}) {
  const [otp, setOtp] = useState("");
  const [status, setStatus] = useState<OtpStatus>("idle");
  const [msg, setMsg] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const ok = status === "ok";

  async function check(code: string) {
    setStatus("checking");
    setMsg(null);
    try {
      await verify(code);
      setStatus("ok");
      setMsg("ยืนยันรหัสเรียบร้อย");
      setTimeout(onVerified, 900); // let the success state show briefly
    } catch (e) {
      setStatus("error");
      setMsg((e as Error).message);
      setOtp("");
    }
  }

  async function resend() {
    setResending(true);
    try {
      await onResend();
      setOtp("");
      setStatus("idle");
      setMsg(null);
    } catch (e) {
      setStatus("error");
      setMsg((e as Error).message);
    } finally {
      setResending(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="ยืนยันรหัส OTP">
      <div className="space-y-5 pb-1">
        <div className="flex flex-col items-center text-center">
          <div className={cx("mb-3 grid size-12 place-items-center rounded-full", ok ? "bg-emerald-100 text-emerald-600" : "bg-amber-100 text-amber-600")}>
            <Icon name={ok ? "check" : "bell"} size={24} />
          </div>
          <p className="text-sm text-slate-600">
            กรอกรหัส 6 หลักที่ส่งไปยัง
            <br />
            <b className="text-slate-900">{email}</b>
          </p>
        </div>
        {!ok && <DevOtpNote code={devOtp} />}
        <OtpInput
          value={otp}
          disabled={ok || status === "checking"}
          status={ok ? "ok" : status === "error" && !otp ? "error" : undefined}
          onChange={(v) => {
            setOtp(v);
            if (status === "error") setStatus("idle");
            if (v.length === 6) check(v);
          }}
        />
        <div className="min-h-6 text-center text-sm">
          {status === "checking" ? (
            <span className="flex items-center justify-center gap-1.5 text-slate-500">
              <Spinner size={16} /> กำลังตรวจสอบรหัส…
            </span>
          ) : ok ? (
            <span className="flex items-center justify-center gap-1.5 font-medium text-emerald-700">
              <Icon name="check" size={18} /> {msg}
            </span>
          ) : status === "error" ? (
            <span className="flex items-start justify-center gap-1.5 text-rose-600">
              <Icon name="alert" size={16} className="mt-0.5 shrink-0" /> {msg}
            </span>
          ) : (
            <span className="text-slate-400">กรอกครบ 6 หลักแล้วระบบจะตรวจสอบทันที (รหัสใช้ได้ 10 นาที)</span>
          )}
        </div>
        {!ok && (
          <div className="space-y-2 border-t border-slate-100 pt-4">
            <ResendLink left={resendLeft} busy={resending} onResend={resend} />
            <button type="button" onClick={onClose} className="block w-full text-center text-sm text-slate-500 hover:text-slate-700">
              {closeLabel}
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
type Sent = { email: string; resend_after: number; dev_otp?: string };

/**
 * E-mail field with an "ยืนยันอีเมล" button: sends an OTP to the typed address, verifies it in a popup,
 * then locks the field. Used by owner and clinic sign-up (both use /auth/register/send-otp + verify-otp,
 * which leave the e-mail ticket cookie that the final sign-up call needs).
 * Render `field` inside the form and `popup` outside it (its buttons must not submit the form).
 */
export function useVerifiedEmail(label = "อีเมล") {
  const [value, setValue] = useState("");
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [verified, setVerified] = useState(false);
  const [left, setLeft] = useCountdown();
  const close = useCallback(() => setOpen(false), []);

  function reset() {
    setSentTo(null);
    setDevOtp(null);
    setVerified(false);
  }
  async function requestOtp() {
    const email = value.trim().toLowerCase();
    const r = await api<Sent>("/auth/register/send-otp", { body: { email } });
    setSentTo(email);
    setDevOtp(r.dev_otp ?? null);
    setLeft(r.resend_after);
  }
  async function verify() {
    if (sentTo && sentTo === value.trim().toLowerCase()) return setOpen(true);
    if (!EMAIL_RE.test(value.trim())) return setError("กรุณากรอกอีเมลให้ถูกต้องก่อน");
    setSending(true);
    setError(null);
    try {
      await requestOtp();
      setOpen(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  }

  const field = (
    <div>
      <label htmlFor="reg-email" className="mb-1 block text-sm font-medium text-slate-700">{label}</label>
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Input
            id="reg-email"
            type="email"
            required
            autoComplete="email"
            placeholder="name@example.com"
            value={value}
            disabled={verified}
            className={cx(verified && "pr-9 !bg-emerald-50 !text-slate-700")}
            onChange={(e) => {
              setValue(e.target.value);
              setError(null);
              if (sentTo) reset(); // the code went to the previous address
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !verified) {
                e.preventDefault();
                verify();
              }
            }}
          />
          {verified && <Icon name="check" size={18} className="absolute right-3 top-1/2 -translate-y-1/2 text-emerald-600" />}
        </div>
        {!verified && (
          <Button type="button" variant="secondary" onClick={verify} loading={sending} className="shrink-0 whitespace-nowrap">
            {sentTo ? "กรอก OTP" : "ยืนยันอีเมล"}
          </Button>
        )}
      </div>
      {error ? (
        <p className="mt-1 text-xs text-rose-600">{error}</p>
      ) : verified ? (
        <p className="mt-1 flex items-center gap-1 text-xs font-medium text-emerald-700"><Icon name="check" size={14} /> ยืนยันอีเมลแล้ว</p>
      ) : sentTo ? (
        <p className="mt-1 text-xs text-amber-700">ส่งรหัสแล้ว แต่ยังไม่ได้ยืนยัน กด &quot;กรอก OTP&quot;</p>
      ) : (
        <p className="mt-1 text-xs text-slate-500">ระบบจะส่งรหัส OTP 6 หลักไปยังอีเมลนี้</p>
      )}
    </div>
  );

  const popup = (
    <OtpPopup
      key={sentTo ?? ""}
      open={open}
      onClose={close}
      email={sentTo}
      devOtp={devOtp}
      verify={async (otp) => {
        await api("/auth/register/verify-otp", { body: { email: sentTo, otp } });
      }}
      onVerified={() => {
        setVerified(true);
        setDevOtp(null);
        setOpen(false);
      }}
      resendLeft={left}
      onResend={requestOtp}
    />
  );

  return { email: value.trim().toLowerCase(), verified, field, popup, reset };
}
