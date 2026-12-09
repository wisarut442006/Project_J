"use client";
import { useState } from "react";
import { api, SPECIES_LABEL } from "@/lib/client";
import { Button, ErrorBox, Field, Input, Modal, Select, Textarea, useToast } from "./ui";

export function OwnerModal({ open, onClose, onSaved, owner }: { open: boolean; onClose: () => void; onSaved: (o: any) => void; owner?: any }) {
  const toast = useToast();
  const empty = { full_name: "", phone: "", email: "", address: "", line_id: "", portal_password: "" };
  const [f, setF] = useState(empty);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setF(owner ? { ...empty, ...Object.fromEntries(Object.keys(empty).map((k) => [k, owner[k] ?? ""])), portal_password: "" } : empty);
      setErr(null);
    }
  }
  const set = (k: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  async function save() {
    setBusy(true);
    try {
      const o = owner
        ? await api(`/owners/${owner.owner_id}`, { method: "PATCH", body: f })
        : await api("/owners", { body: f });
      toast(owner ? "บันทึกข้อมูลเจ้าของแล้ว" : `ลงทะเบียนเจ้าของ ${o.hn} เรียบร้อย`);
      onSaved(o);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open={open} onClose={onClose} title={owner ? `แก้ไขข้อมูลเจ้าของ — ${owner.hn}` : "ลงทะเบียนเจ้าของสัตว์ใหม่"} footer={<><Button variant="secondary" onClick={onClose}>ยกเลิก</Button><Button loading={busy} onClick={save}>บันทึก</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <ErrorBox error={err} />
        <Field label="ชื่อ-นามสกุล *" className="sm:col-span-2"><Input value={f.full_name} onChange={set("full_name")} /></Field>
        <Field label="เบอร์โทรศัพท์ *"><Input value={f.phone} onChange={set("phone")} placeholder="08x-xxx-xxxx" /></Field>
        <Field label="LINE ID"><Input value={f.line_id} onChange={set("line_id")} /></Field>
        <Field label="อีเมล" className="sm:col-span-2"><Input type="email" value={f.email} onChange={set("email")} /></Field>
        <Field label="ที่อยู่" className="sm:col-span-2"><Textarea value={f.address} onChange={set("address")} rows={2} /></Field>
        {!owner && (
          <Field label="รหัสผ่านพอร์ทัลเจ้าของสัตว์ (ถ้าต้องการเปิดบัญชี)" hint="ต้องระบุอีเมลด้วย เจ้าของจะเข้าดูประวัติสัตว์และจองนัดได้เอง" className="sm:col-span-2">
            <Input type="password" value={f.portal_password} onChange={set("portal_password")} />
          </Field>
        )}
      </div>
    </Modal>
  );
}

export function PetModal({ open, onClose, onSaved, ownerId, pet }: { open: boolean; onClose: () => void; onSaved: (p: any) => void; ownerId?: number; pet?: any }) {
  const toast = useToast();
  const empty = { name: "", species: "dog", breed: "", sex: "unknown", neutered: false, birth_date: "", weight_kg: "", color: "", microchip: "", allergies: "", notes: "" };
  const [f, setF] = useState<any>(empty);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setF(pet ? { ...empty, ...Object.fromEntries(Object.entries(pet).map(([k, v]) => [k, v ?? ""])) } : empty);
      setErr(null);
    }
  }
  const set = (k: string) => (e: React.ChangeEvent<any>) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  async function save() {
    setBusy(true);
    try {
      const p = pet
        ? await api(`/pets/${pet.pet_id}`, { method: "PATCH", body: f })
        : await api("/pets", { body: { ...f, owner_id: ownerId } });
      toast(pet ? "แก้ไขข้อมูลแล้ว" : `เพิ่ม ${p.name} เรียบร้อย`);
      onSaved(p);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open={open} onClose={onClose} title={pet ? `แก้ไขข้อมูล ${pet.name}` : "เพิ่มสัตว์เลี้ยง"} wide footer={<><Button variant="secondary" onClick={onClose}>ยกเลิก</Button><Button loading={busy} onClick={save}>บันทึก</Button></>}>
      <div className="grid gap-4 sm:grid-cols-3">
        <ErrorBox error={err} />
        <Field label="ชื่อ *"><Input value={f.name} onChange={set("name")} /></Field>
        <Field label="ชนิด *">
          <Select value={f.species} onChange={set("species")}>
            {Object.entries(SPECIES_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>
        <Field label="สายพันธุ์"><Input value={f.breed} onChange={set("breed")} /></Field>
        <Field label="เพศ">
          <Select value={f.sex} onChange={set("sex")}>
            <option value="male">ผู้</option><option value="female">เมีย</option><option value="unknown">ไม่ระบุ</option>
          </Select>
        </Field>
        <Field label="วันเกิด"><Input type="date" value={f.birth_date} onChange={set("birth_date")} /></Field>
        <Field label="น้ำหนัก (กก.)"><Input type="number" step="0.1" value={f.weight_kg} onChange={set("weight_kg")} /></Field>
        <Field label="สี / ลักษณะ"><Input value={f.color} onChange={set("color")} /></Field>
        <Field label="ไมโครชิป"><Input value={f.microchip} onChange={set("microchip")} /></Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm text-slate-700">
          <input type="checkbox" checked={!!f.neutered} onChange={set("neutered")} className="size-4 rounded accent-teal-600" /> ทำหมันแล้ว
        </label>
        <Field label="ประวัติแพ้ยา / ข้อควรระวัง" className="sm:col-span-3"><Input value={f.allergies} onChange={set("allergies")} placeholder="เช่น แพ้ Penicillin" /></Field>
        <Field label="หมายเหตุ" className="sm:col-span-3"><Textarea value={f.notes} onChange={set("notes")} rows={2} /></Field>
      </div>
    </Modal>
  );
}
