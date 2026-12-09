"use client";
import Link from "next/link";
import { use, useState } from "react";
import { useHasRole } from "@/components/auth";
import { OwnerModal, PetModal } from "@/components/forms";
import { Icon } from "@/components/icons";
import { Badge, Button, Card, Empty, ErrorBox, Loading, SearchInput, Stat, Table, Tabs, Td, useToast } from "@/components/ui";
import { api, baht, bkkDate, fmtDate, fmtDateTime, SEX_LABEL, SPECIES_EMOJI, SPECIES_LABEL, useApi } from "@/lib/client";

/** Owner detail: contact info, billing summary and every pet the owner has (searchable/filterable). */
export default function OwnerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: o, error, reload } = useApi<any>(`/owners/${id}`);
  const canEdit = useHasRole("RECEPTIONIST", "MANAGER");
  const toast = useToast();
  const [edit, setEdit] = useState(false);
  const [addPet, setAddPet] = useState(false);
  const [q, setQ] = useState("");
  const [species, setSpecies] = useState("all");

  if (error) return <ErrorBox error={error} />;
  if (!o) return <Loading />;

  const speciesList = [...new Set<string>(o.pets.map((p: any) => p.species))];
  const needle = q.trim().toLowerCase();
  const pets = o.pets.filter((p: any) =>
    (species === "all" || p.species === species) &&
    (!needle || [p.name, p.breed, p.microchip, p.pet_id].some((x) => String(x ?? "").toLowerCase().includes(needle))));
  const today = bkkDate();
  const vaccineDue = o.pets.filter((p: any) => p.next_vaccine_due && p.next_vaccine_due <= today).length;

  async function queue(petId: number) {
    try {
      const v = await api("/visits", { body: { pet_id: petId } });
      toast(`ออกคิวที่ ${v.queue_no} เรียบร้อย`);
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }

  return (
    <>
      <Link href="/patients" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-teal-700">
        <Icon name="chevronLeft" size={16} /> กลับไปทะเบียน
      </Link>

      <Card className="mb-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <span className="grid size-14 place-items-center rounded-full bg-teal-50 text-teal-700"><Icon name="user" size={28} /></span>
            <div>
              <p className="font-mono text-xs text-slate-500">{o.hn}</p>
              <h1 className="text-xl font-bold text-slate-900">{o.full_name}</h1>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
                <a href={`tel:${o.phone}`} className="inline-flex items-center gap-1 hover:text-teal-700"><Icon name="phone" size={14} /> {o.phone}</a>
                {o.email && <span>{o.email}</span>}
                {o.line_id && <span>LINE: {o.line_id}</span>}
                {o.has_portal ? <Badge tone="emerald">พอร์ทัลเปิดใช้</Badge> : <Badge>ไม่มีบัญชีพอร์ทัล</Badge>}
              </div>
              {o.address && <p className="mt-1 max-w-xl text-sm text-slate-500">{o.address}</p>}
            </div>
          </div>
          {canEdit && (
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" onClick={() => setEdit(true)}>แก้ไขข้อมูล</Button>
              <Button size="sm" icon="plus" onClick={() => setAddPet(true)}>เพิ่มสัตว์เลี้ยง</Button>
            </div>
          )}
        </div>
      </Card>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat icon="paw" label="สัตว์เลี้ยงทั้งหมด" value={o.pets.length} hint={o.pets.length !== o.pets.filter((p: any) => !p.is_deceased).length ? `ยังมีชีวิต ${o.pets.filter((p: any) => !p.is_deceased).length} ตัว` : undefined} />
        <Stat icon="syringe" tone="rose" label="วัคซีนถึง/เลยกำหนด" value={vaccineDue} />
        <Stat icon="receipt" tone="amber" label="ยอดค้างชำระ" value={o.stats.pending_total != null ? baht(o.stats.pending_total) : "-"}
          hint={o.stats.pending_invoice_id ? <Link href="/billing" className="text-teal-700 hover:underline">ไปหน้าชำระเงิน</Link> : undefined} />
        <Stat icon="chart" tone="sky" label="ยอดชำระสะสม" value={baht(o.stats.lifetime_paid)} hint={`${o.stats.paid_count} บิล`} />
      </div>

      <Card pad={false}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
          <Tabs
            value={species}
            onChange={setSpecies}
            tabs={[
              { value: "all", label: `ทั้งหมด (${o.pets.length})` },
              ...speciesList.map((sp) => ({ value: sp, label: `${SPECIES_EMOJI[sp]} ${SPECIES_LABEL[sp]} (${o.pets.filter((p: any) => p.species === sp).length})` })),
            ]}
          />
          <div className="w-full sm:w-72"><SearchInput value={q} onChange={setQ} placeholder="ค้นหาชื่อ / สายพันธุ์ / ชิป" /></div>
        </div>
        {!pets.length ? <Empty text={o.pets.length ? "ไม่พบสัตว์เลี้ยงที่ตรงกับเงื่อนไข" : "ยังไม่มีสัตว์เลี้ยง"} /> : (
          <Table head={["สัตว์เลี้ยง", "ชนิด / สายพันธุ์", "เพศ / อายุ", "แพ้ยา", "ตรวจล่าสุด", "วัคซีนถัดไป", "นัดถัดไป", ""]}>
            {pets.map((p: any) => (
              <tr key={p.pet_id} className={p.is_deceased ? "bg-slate-50 opacity-60" : "hover:bg-slate-50"}>
                <Td>
                  <Link href={`/patients/${p.pet_id}`} className="flex items-center gap-3">
                    <span className="grid size-9 place-items-center rounded-full bg-teal-50 text-lg">{SPECIES_EMOJI[p.species]}</span>
                    <span>
                      <span className="block font-medium text-slate-900 hover:text-teal-700">
                        {p.name} {p.is_deceased && <Badge>เสียชีวิต</Badge>} {p.is_boarding && <Badge tone="violet">ฝากโรงแรม</Badge>}
                      </span>
                      <span className="text-xs text-slate-500">#{p.pet_id}{p.microchip ? ` · ชิป ${p.microchip}` : ""} · มา {p.visit_count} ครั้ง</span>
                    </span>
                  </Link>
                </Td>
                <Td>{SPECIES_LABEL[p.species]}<span className="block text-xs text-slate-500">{p.breed ?? "-"}</span></Td>
                <Td>{SEX_LABEL[p.sex]}<span className="block text-xs text-slate-500">{p.age_years != null ? `${p.age_years} ปี` : "-"}{p.weight_kg ? ` · ${p.weight_kg} กก.` : ""}</span></Td>
                <Td>{p.allergies ? <Badge tone="rose">{p.allergies}</Badge> : <span className="text-slate-400">-</span>}</Td>
                <Td>{fmtDate(p.last_visit)}</Td>
                <Td>
                  {p.next_vaccine_due
                    ? <Badge tone={p.next_vaccine_due < today ? "rose" : p.next_vaccine_due === today ? "amber" : "teal"}>{fmtDate(p.next_vaccine_due)}</Badge>
                    : <span className="text-slate-400">-</span>}
                </Td>
                <Td className="text-xs">{p.next_appointment ? fmtDateTime(p.next_appointment) : <span className="text-slate-400">-</span>}</Td>
                <Td className="text-right">
                  <div className="flex justify-end gap-2">
                    {canEdit && !p.is_deceased && <Button size="sm" variant="secondary" icon="queue" onClick={() => queue(p.pet_id)}>ออกคิว</Button>}
                    <Link href={`/patients/${p.pet_id}`} className="inline-flex h-8 items-center rounded-lg px-2 text-slate-500 hover:bg-slate-100"><Icon name="chevronRight" size={18} /></Link>
                  </div>
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <OwnerModal open={edit} owner={o} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); reload(); }} />
      <PetModal open={addPet} ownerId={o.owner_id} onClose={() => setAddPet(false)} onSaved={() => { setAddPet(false); reload(); }} />
    </>
  );
}
