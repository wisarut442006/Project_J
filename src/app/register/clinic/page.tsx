"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AuthLayout, PasswordInput, useVerifiedEmail } from "@/components/AuthLayout";
import { Button, cx, ErrorBox, Field, Input, Select, Textarea } from "@/components/ui";
import { api, type HttpError } from "@/lib/client";
import { PROVINCES } from "@/lib/provinces";

/**
 * Clinic sign-up, step 1 of 2: verified e-mail + clinic details + the first manager account.
 * Step 2 (/onboarding) is the mandatory licence upload; the clinic stays locked until it passes.
 */
export default function ClinicSignupPage() {
  const router = useRouter();
  const email = useVerifiedEmail("อีเมลผู้จัดการคลินิก (ใช้เข้าสู่ระบบ)");
  const [clinic, setClinic] = useState({ name: "", clinic_type: "no_overnight", phone: "", address: "", province: "" });
  const [mgr, setMgr] = useState({ full_name: "", phone: "", password: "", confirm: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const setC = (k: keyof typeof clinic) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setClinic((f) => ({ ...f, [k]: e.target.value }));
  const setM = (k: keyof typeof mgr) => (e: React.ChangeEvent<HTMLInputElement>) => setMgr((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!email.verified) return setError("กรุณายืนยันอีเมลด้วยรหัส OTP ก่อน");
    if (mgr.password !== mgr.confirm) return setError("ยืนยันรหัสผ่านไม่ตรงกัน");
    setBusy(true);
    try {
      await api("/auth/register/clinic", { body: { clinic, full_name: mgr.full_name, phone: mgr.phone, password: mgr.password } });
      router.replace("/onboarding");
    } catch (err) {
      const he = err as HttpError;
      setError(he.message);
      if (he.status === 401) email.reset();
      setBusy(false);
    }
  }

  return (
    <AuthLayout title="สมัครใช้งานสำหรับคลินิก" subtitle="ขั้นที่ 1/2 ข้อมูลคลินิกและบัญชีผู้จัดการ — ขั้นถัดไปต้องแนบใบอนุญาต สส.๓ / สส.๔ และใบประกอบวิชาชีพ">
      <form className="mt-8 space-y-4" onSubmit={submit}>
        <ErrorBox error={error} />
        {email.field}

        <fieldset className="space-y-4 rounded-xl p-4 ring-1 ring-slate-200">
          <legend className="px-1 text-sm font-semibold text-slate-900">ข้อมูลสถานพยาบาลสัตว์</legend>
          <Field label="ชื่อสถานพยาบาลสัตว์ (ตามใบอนุญาต)">
            <Input required value={clinic.name} onChange={setC("name")} placeholder="เช่น โรงพยาบาลสัตว์ ..." />
          </Field>
          <Field label="ประเภท">
            <div className="grid grid-cols-2 gap-2">
              {[["no_overnight", "ไม่มีที่พักค้างคืน"], ["overnight", "มีที่พักค้างคืน"]].map(([v, l]) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setClinic((f) => ({ ...f, clinic_type: v }))}
                  className={cx("rounded-lg px-3 py-2 text-sm ring-1", clinic.clinic_type === v ? "bg-teal-600 text-white ring-teal-600" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50")}
                >
                  {l}
                </button>
              ))}
            </div>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="เบอร์โทรคลินิก"><Input type="tel" required value={clinic.phone} onChange={setC("phone")} placeholder="02-xxx-xxxx" /></Field>
            <Field label="จังหวัด">
              <Select required value={clinic.province} onChange={setC("province")}>
                <option value="">— เลือก —</option>
                {PROVINCES.map((p) => <option key={p}>{p}</option>)}
              </Select>
            </Field>
          </div>
          <Field label="ที่อยู่"><Textarea required rows={2} value={clinic.address} onChange={setC("address")} /></Field>
        </fieldset>

        <fieldset className="space-y-4 rounded-xl p-4 ring-1 ring-slate-200">
          <legend className="px-1 text-sm font-semibold text-slate-900">ผู้จัดการคลินิก</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="ชื่อ-นามสกุล"><Input required autoComplete="name" value={mgr.full_name} onChange={setM("full_name")} /></Field>
            <Field label="เบอร์โทรศัพท์"><Input type="tel" required autoComplete="tel" value={mgr.phone} onChange={setM("phone")} placeholder="08x-xxx-xxxx" /></Field>
          </div>
          <Field label="รหัสผ่าน" hint="อย่างน้อย 8 ตัวอักษร มีทั้งตัวอักษรและตัวเลข">
            <PasswordInput required minLength={8} autoComplete="new-password" value={mgr.password} onChange={setM("password")} />
          </Field>
          <Field label="ยืนยันรหัสผ่าน">
            <PasswordInput required autoComplete="new-password" value={mgr.confirm} onChange={setM("confirm")} />
          </Field>
        </fieldset>

        <Button type="submit" loading={busy} disabled={!email.verified} className="w-full">ถัดไป: แนบใบอนุญาต</Button>
        {!email.verified && <p className="-mt-2 text-center text-xs text-slate-400">ยืนยันอีเมลด้วยรหัส OTP ก่อนจึงจะไปขั้นถัดไปได้</p>}
      </form>
      <p className="mt-6 text-center text-sm text-slate-600">
        มีบัญชีอยู่แล้ว? <Link href="/login" className="font-medium text-teal-700 hover:underline">เข้าสู่ระบบ</Link>
        {" · "}
        <Link href="/register" className="font-medium text-teal-700 hover:underline">สมัครสำหรับเจ้าของสัตว์</Link>
      </p>
      {email.popup}
    </AuthLayout>
  );
}
