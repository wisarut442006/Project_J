"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { AuthLayout, GoogleButton, PasswordInput, useVerifiedEmail } from "@/components/AuthLayout";
import { Button, ErrorBox, Field, Input, Loading, Select } from "@/components/ui";
import { api, type HttpError, useApi } from "@/lib/client";
import { homeFor, type Role } from "@/lib/roles";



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


type PublicClinic = { clinic_id: number; name: string; province: string | null };

/** Which clinic the pet owner registers with. ?clinic=<id> preselects (a clinic can share that link). */
function useClinicChoice() {
  const clinics = useApi<PublicClinic[]>("/clinics/public");
  const fromLink = Number(useSearchParams().get("clinic")) || null;
  const [picked, setPicked] = useState<number | null>(null);
  const list = clinics.data ?? [];
  const clinicId = picked ?? (fromLink && list.some((c) => c.clinic_id === fromLink) ? fromLink : list.length === 1 ? list[0].clinic_id : null);
  const field = (
    <Field label="คลินิก / โรงพยาบาลสัตว์ที่ใช้บริการ">
      <Select required value={clinicId ?? ""} onChange={(e) => setPicked(Number(e.target.value) || null)}>
        <option value="">— เลือกคลินิก —</option>
        {list.map((c) => (
          <option key={c.clinic_id} value={c.clinic_id}>{c.name}{c.province ? ` (${c.province})` : ""}</option>
        ))}
      </Select>
    </Field>
  );
  return { clinicId, field };
}

function ClinicSignupLink() {
  return (
    <p className="mt-2 text-center text-sm text-slate-600">
      เป็นคลินิก/โรงพยาบาลสัตว์?{" "}
      <Link href="/register/clinic" className="font-medium text-teal-700 hover:underline">สมัครเปิดใช้งานระบบสำหรับคลินิก</Link>
    </p>
  );
}

function EmailSignup() {
  const providers = useApi<{ google: boolean }>("/auth/providers");
  const clinic = useClinicChoice();
  const email = useVerifiedEmail();
  const [form, setForm] = useState({ full_name: "", phone: "", password: "", confirm: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!email.verified) return setError("กรุณายืนยันอีเมลด้วยรหัส OTP ก่อน");
    if (form.password !== form.confirm) return setError("ยืนยันรหัสผ่านไม่ตรงกัน");
    setBusy(true);
    try {
      go(await api("/auth/register", { body: { clinic_id: clinic.clinicId, full_name: form.full_name, phone: form.phone, password: form.password } }));
    } catch (err) {
      const he = err as HttpError;
      setError(he.message);
      if (he.status === 401) email.reset(); // verification expired → verify again
      setBusy(false);
    }
  }

  return (
    <AuthLayout title="สมัครสมาชิก" subtitle="สำหรับเจ้าของสัตว์เลี้ยง ดูประวัติการรักษา วัคซีน และจองนัดหมายออนไลน์">
      <form className="mt-8 space-y-4" onSubmit={submit}>
        <ErrorBox error={error} />
        {email.field}
        {clinic.field}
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

        <Button type="submit" loading={busy} disabled={!email.verified} className="w-full">
          สมัครสมาชิก
        </Button>
        {!email.verified && <p className="-mt-2 text-center text-xs text-slate-400">ยืนยันอีเมลด้วยรหัส OTP ก่อนจึงจะกดสมัครได้</p>}
      </form>
      <GoogleButton enabled={providers.data?.google ?? (providers.error ? false : undefined)} label="สมัครด้วย Google" />
      <BackToLogin />
      <ClinicSignupLink />
      {email.popup}
    </AuthLayout>
  );
}

/** Step after Google: e-mail is verified by Google; collect name + phone to open the owner record. */
function GoogleSignup() {
  const pending = useApi<{ email: string; full_name: string }>("/auth/google/pending");
  const clinic = useClinicChoice();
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
      go(await api("/auth/google/complete", { body: { clinic_id: clinic.clinicId, full_name: fullName, phone } }));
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
          {clinic.field}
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
