"use client";
import { useState } from "react";
import { useMe } from "@/components/auth";
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Modal, PageHeader, Select, Table, Tabs, Td, cx, useToast } from "@/components/ui";
import { api, baht, fmtDateTime, useApi } from "@/lib/client";
import { ALL_ROLES, NAV, ROLE_LABEL, type Role } from "@/lib/roles";

export default function SettingsPage() {
  const [tab, setTab] = useState<"users" | "roles" | "services" | "cages">("users");
  return (
    <>
      <PageHeader title="ผู้ใช้งานและการตั้งค่าระบบ" subtitle="จัดการบัญชี สิทธิ์การเข้าถึง (RBAC) ค่าบริการ และห้องพัก" />
      <div className="mb-4 overflow-x-auto">
        <Tabs value={tab} onChange={setTab} tabs={[{ value: "users", label: "บัญชีผู้ใช้" }, { value: "roles", label: "บทบาทและสิทธิ์" }, { value: "services", label: "ค่าบริการ" }, { value: "cages", label: "ห้องพัก/กรง" }]} />
      </div>
      {tab === "users" && <Users />}
      {tab === "roles" && <Roles />}
      {tab === "services" && <Services />}
      {tab === "cages" && <Cages />}
    </>
  );
}

function Users() {
  const me = useMe();
  const { data, reload } = useApi<any[]>("/users");
  const [edit, setEdit] = useState<any>(null);
  return (
    <Card pad={false} title="บัญชีผู้ใช้งาน" action={<Button size="sm" icon="plus" onClick={() => setEdit({})}>เพิ่มผู้ใช้</Button>}>
      {!data ? <Loading /> : (
        <Table head={["ชื่อ", "อีเมล", "บทบาท", "สถานะ", "เข้าระบบล่าสุด", ""]}>
          {data.map((u) => (
            <tr key={u.user_id} className={cx(!u.is_active && "opacity-50")}>
              <Td className="font-medium text-slate-900">{u.full_name}{u.user_id === me.user_id && <span className="ml-1 text-xs text-teal-600">(คุณ)</span>}<span className="block text-xs font-normal text-slate-500">{u.phone ?? ""}</span></Td>
              <Td>{u.email}</Td>
              <Td><div className="flex flex-wrap gap-1">{u.roles.map((r: Role) => <Badge key={r} tone={r === "MANAGER" ? "violet" : r === "VET" ? "teal" : r === "RECEPTIONIST" ? "sky" : "amber"}>{ROLE_LABEL[r]}</Badge>)}</div></Td>
              <Td>{u.is_active ? <Badge tone="emerald">ใช้งาน</Badge> : <Badge>ระงับ</Badge>}</Td>
              <Td className="text-xs">{fmtDateTime(u.last_login_at)}</Td>
              <Td><Button size="sm" variant="ghost" onClick={() => setEdit(u)}>แก้ไข</Button></Td>
            </tr>
          ))}
        </Table>
      )}
      <UserModal user={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />
    </Card>
  );
}

function UserModal({ user, onClose, onSaved }: { user: any; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState<any>({});
  const [err, setErr] = useState<string | null>(null);
  const [last, setLast] = useState<any>(undefined);
  if (user !== last) {
    setLast(user);
    if (user) {
      setF({ full_name: "", email: "", phone: "", is_active: true, roles: ["RECEPTIONIST"], ...user, password: "" });
      setErr(null);
    }
  }
  const editing = !!user?.user_id;
  async function save() {
    try {
      await api(editing ? `/users/${user.user_id}` : "/users", { method: editing ? "PATCH" : "POST", body: f });
      toast("บันทึกผู้ใช้แล้ว");
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  const toggle = (r: Role) => setF({ ...f, roles: f.roles.includes(r) ? f.roles.filter((x: Role) => x !== r) : [...f.roles, r] });
  return (
    <Modal open={!!user} onClose={onClose} title={editing ? "แก้ไขผู้ใช้" : "เพิ่มผู้ใช้"} footer={<><Button variant="secondary" onClick={onClose}>ยกเลิก</Button><Button onClick={save}>บันทึก</Button></>}>
      {user && (
        <div className="grid gap-4 sm:grid-cols-2">
          <ErrorBox error={err} />
          <Field label="ชื่อ-นามสกุล *" className="sm:col-span-2"><Input value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} /></Field>
          <Field label="อีเมล *"><Input type="email" disabled={editing} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label="เบอร์โทร"><Input value={f.phone ?? ""} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <Field label={editing ? "ตั้งรหัสผ่านใหม่ (เว้นว่างถ้าไม่เปลี่ยน)" : "รหัสผ่าน * (อย่างน้อย 8 ตัว)"} className="sm:col-span-2">
            <Input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
          </Field>
          <Field label="บทบาท" className="sm:col-span-2">
            <div className="grid grid-cols-2 gap-2">
              {ALL_ROLES.map((r) => (
                <label key={r} className={cx("flex items-center gap-2 rounded-lg px-3 py-2 text-sm ring-1", f.roles.includes(r) ? "bg-teal-50 ring-teal-300" : "ring-slate-200")}>
                  <input type="checkbox" className="size-4 accent-teal-600" checked={f.roles.includes(r)} onChange={() => toggle(r)} />
                  {ROLE_LABEL[r]}
                </label>
              ))}
            </div>
          </Field>
          {editing && (
            <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
              <input type="checkbox" className="size-4 accent-teal-600" checked={f.is_active} onChange={(e) => setF({ ...f, is_active: e.target.checked })} /> เปิดใช้งานบัญชี (ปิด = ระงับและบังคับออกจากระบบ)
            </label>
          )}
        </div>
      )}
    </Modal>
  );
}

function Roles() {
  const { data } = useApi<any[]>("/roles");
  const screens = [{ href: "/portal", label: "พอร์ทัลเจ้าของสัตว์", roles: ["OWNER"] as Role[] }, ...NAV];
  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {(data ?? []).map((r) => (
          <Card key={r.role_id}>
            <div className="flex items-center justify-between"><p className="font-semibold text-slate-900">{r.name_th}</p><Badge>{r.users} คน</Badge></div>
            <p className="mt-1 font-mono text-xs text-slate-500">{r.code}</p>
            <p className="mt-2 text-sm">{r.description}</p>
          </Card>
        ))}
      </div>
      <Card title="สิทธิ์การเข้าถึงหน้าจอ (Access Matrix)" pad={false}>
        <Table head={["หน้าจอ", ...ALL_ROLES.map((r) => ROLE_LABEL[r])]}>
          {screens.map((s) => (
            <tr key={s.href}>
              <Td className="text-slate-900">{s.label}</Td>
              {ALL_ROLES.map((r) => <Td key={r}>{s.roles.includes(r) ? <span className="font-bold text-teal-600">✓</span> : <span className="text-slate-300">—</span>}</Td>)}
            </tr>
          ))}
        </Table>
        <p className="border-t border-slate-100 px-4 py-3 text-xs text-slate-500">ทุก API ตรวจสอบสิทธิ์ซ้ำที่ฝั่งเซิร์ฟเวอร์ (RBAC Middleware) — เรียกนอกสิทธิ์จะได้ 403 Forbidden</p>
      </Card>
    </div>
  );
}

function Services() {
  const toast = useToast();
  const { data, reload } = useApi<any[]>("/services?all=1");
  const [nw, setNw] = useState({ code: "", name: "", category: "procedure", price: "" });
  async function update(s: any, patch: any) {
    try {
      await api(`/services/${s.service_id}`, { method: "PATCH", body: { ...s, ...patch } });
      reload();
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }
  async function create() {
    try {
      await api("/services", { body: nw });
      setNw({ code: "", name: "", category: "procedure", price: "" });
      reload();
      toast("เพิ่มบริการแล้ว");
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }
  return (
    <Card pad={false} title="ค่าบริการและหัตถการ">
      {!data ? <Loading /> : (
        <Table head={["รหัส", "ชื่อบริการ", "หมวด", "ราคา (บาท)", "เปิดใช้"]}>
          {data.map((s) => (
            <tr key={s.service_id}>
              <Td className="font-mono text-xs">{s.code}</Td>
              <Td className="text-slate-900">{s.name}</Td>
              <Td>{s.category}</Td>
              <Td><Input type="number" className="w-28" defaultValue={s.price} onBlur={(e) => Number(e.target.value) !== s.price && update(s, { price: Number(e.target.value) })} /></Td>
              <Td><input type="checkbox" className="size-4 accent-teal-600" checked={s.is_active} onChange={(e) => update(s, { is_active: e.target.checked })} /></Td>
            </tr>
          ))}
        </Table>
      )}
      <div className="flex flex-wrap items-end gap-2 border-t border-slate-100 p-4">
        <Field label="รหัส"><Input className="w-28" value={nw.code} onChange={(e) => setNw({ ...nw, code: e.target.value })} /></Field>
        <Field label="ชื่อบริการ" className="min-w-48 flex-1"><Input value={nw.name} onChange={(e) => setNw({ ...nw, name: e.target.value })} /></Field>
        <Field label="หมวด">
          <Select value={nw.category} onChange={(e) => setNw({ ...nw, category: e.target.value })}>
            {["exam", "procedure", "lab", "grooming", "other"].map((c) => <option key={c}>{c}</option>)}
          </Select>
        </Field>
        <Field label="ราคา"><Input type="number" className="w-28" value={nw.price} onChange={(e) => setNw({ ...nw, price: e.target.value })} /></Field>
        <Button icon="plus" onClick={create} disabled={!nw.code || !nw.name}>เพิ่ม</Button>
      </div>
    </Card>
  );
}

function Cages() {
  const toast = useToast();
  const { data, reload } = useApi<any[]>("/boardings/cages");
  const [nw, setNw] = useState({ code: "", size: "M", cage_type: "dog", daily_rate: "" });
  async function update(c: any, patch: any) {
    try {
      await api(`/cages/${c.cage_id}`, { method: "PATCH", body: { daily_rate: c.daily_rate, status: c.status, ...patch } });
      reload();
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }
  async function create() {
    try {
      await api("/cages", { body: nw });
      setNw({ code: "", size: "M", cage_type: "dog", daily_rate: "" });
      reload();
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }
  return (
    <Card pad={false} title="ห้องพัก / กรง">
      {!data ? <Loading /> : (
        <Table head={["รหัส", "ประเภท", "ขนาด", "ราคา/คืน", "สถานะ"]}>
          {data.map((c) => (
            <tr key={c.cage_id}>
              <Td className="font-semibold text-slate-900">{c.code}</Td>
              <Td>{c.cage_type}</Td>
              <Td>{c.size}</Td>
              <Td><Input type="number" className="w-28" defaultValue={c.daily_rate} onBlur={(e) => Number(e.target.value) !== c.daily_rate && update(c, { daily_rate: Number(e.target.value) })} /> <span className="text-xs text-slate-400">{baht(c.daily_rate)}</span></Td>
              <Td>
                <Select value={c.status} className="w-40" onChange={(e) => update(c, { status: e.target.value })}>
                  <option value="active">พร้อมใช้งาน</option>
                  <option value="maintenance">ปิดปรับปรุง</option>
                </Select>
              </Td>
            </tr>
          ))}
        </Table>
      )}
      <div className="flex flex-wrap items-end gap-2 border-t border-slate-100 p-4">
        <Field label="รหัสกรง"><Input className="w-28" value={nw.code} onChange={(e) => setNw({ ...nw, code: e.target.value })} /></Field>
        <Field label="ประเภท"><Select value={nw.cage_type} onChange={(e) => setNw({ ...nw, cage_type: e.target.value })}><option value="dog">สุนัข</option><option value="cat">แมว</option><option value="small_pet">สัตว์เล็ก</option></Select></Field>
        <Field label="ขนาด"><Select value={nw.size} onChange={(e) => setNw({ ...nw, size: e.target.value })}>{["S", "M", "L", "XL"].map((s) => <option key={s}>{s}</option>)}</Select></Field>
        <Field label="ราคา/คืน"><Input type="number" className="w-28" value={nw.daily_rate} onChange={(e) => setNw({ ...nw, daily_rate: e.target.value })} /></Field>
        <Button icon="plus" onClick={create} disabled={!nw.code}>เพิ่มกรง</Button>
      </div>
    </Card>
  );
}
