"use client";
import Link from "next/link";
import { useDeferredValue, useState } from "react";
import { useHasRole } from "@/components/auth";
import { OwnerModal, PetModal } from "@/components/forms";
import { Icon } from "@/components/icons";
import { Badge, Button, Card, Empty, ErrorBox, Loading, PageHeader, SearchInput, Table, Tabs, Td, useToast } from "@/components/ui";
import { api, fmtDate, SEX_LABEL, SPECIES_EMOJI, SPECIES_LABEL, useApi } from "@/lib/client";

export default function PatientsPage() {
  const canEdit = useHasRole("RECEPTIONIST", "MANAGER");
  const toast = useToast();
  const [tab, setTab] = useState<"pets" | "owners">("pets");
  const [q, setQ] = useState("");
  const dq = useDeferredValue(q);
  const pets = useApi<any[]>(tab === "pets" ? `/pets?q=${encodeURIComponent(dq)}` : null);
  const owners = useApi<any[]>(tab === "owners" ? `/owners?q=${encodeURIComponent(dq)}` : null);
  const [ownerModal, setOwnerModal] = useState(false);
  const [petFor, setPetFor] = useState<number | null>(null);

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
      <PageHeader
        title="ทะเบียนเจ้าของและสัตว์เลี้ยง"
        subtitle="ค้นหาด้วยชื่อสัตว์ ชื่อเจ้าของ เบอร์โทร HN หรือไมโครชิป"
        actions={canEdit && <Button icon="plus" onClick={() => setOwnerModal(true)}>ลงทะเบียนเจ้าของใหม่</Button>}
      />
      <Card pad={false}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
          <Tabs value={tab} onChange={setTab} tabs={[{ value: "pets", label: "สัตว์เลี้ยง" }, { value: "owners", label: "เจ้าของ" }]} />
          <div className="w-full sm:w-80"><SearchInput value={q} onChange={setQ} placeholder="ค้นหา..." /></div>
        </div>

        {tab === "pets" && (
          <>
            <ErrorBox error={pets.error} />
            {pets.loading && !pets.data ? <Loading /> : !pets.data?.length ? <Empty /> : (
              <Table head={["สัตว์เลี้ยง", "ชนิด / สายพันธุ์", "เพศ / อายุ", "เจ้าของ", "แพ้ยา", "ตรวจล่าสุด", ""]}>
                {pets.data.map((p) => (
                  <tr key={p.pet_id} className="hover:bg-slate-50">
                    <Td>
                      <Link href={`/patients/${p.pet_id}`} className="flex items-center gap-3">
                        <span className="grid size-9 place-items-center rounded-full bg-teal-50 text-lg">{SPECIES_EMOJI[p.species]}</span>
                        <span>
                          <span className="block font-medium text-slate-900 hover:text-teal-700">{p.name}</span>
                          <span className="text-xs text-slate-500">#{p.pet_id}{p.microchip ? ` · ชิป ${p.microchip}` : ""}</span>
                        </span>
                      </Link>
                    </Td>
                    <Td>{SPECIES_LABEL[p.species]}<span className="block text-xs text-slate-500">{p.breed ?? "-"}</span></Td>
                    <Td>{SEX_LABEL[p.sex]}<span className="block text-xs text-slate-500">{p.age_years != null ? `${p.age_years} ปี` : "-"}{p.weight_kg ? ` · ${p.weight_kg} กก.` : ""}</span></Td>
                    <Td><Link href={`/patients/owners/${p.owner_id}`} className="text-slate-900 hover:text-teal-700">{p.owner_name}</Link><span className="block text-xs text-slate-500">{p.hn} · {p.owner_phone}</span></Td>
                    <Td>{p.allergies ? <Badge tone="rose">{p.allergies}</Badge> : <span className="text-slate-400">-</span>}</Td>
                    <Td>{fmtDate(p.last_visit)}</Td>
                    <Td className="text-right">
                      <div className="flex justify-end gap-2">
                        {canEdit && <Button size="sm" variant="secondary" icon="queue" onClick={() => queue(p.pet_id)}>ออกคิว</Button>}
                        <Link href={`/patients/${p.pet_id}`} className="inline-flex h-8 items-center rounded-lg px-2 text-slate-500 hover:bg-slate-100"><Icon name="chevronRight" size={18} /></Link>
                      </div>
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
          </>
        )}

        {tab === "owners" && (
          <>
            <ErrorBox error={owners.error} />
            {owners.loading && !owners.data ? <Loading /> : !owners.data?.length ? <Empty /> : (
              <Table head={["HN", "เจ้าของ", "ติดต่อ", "จำนวนสัตว์เลี้ยง", "พอร์ทัล", ""]}>
                {owners.data.map((o) => (
                  <tr key={o.owner_id} className="hover:bg-slate-50">
                    <Td className="font-mono text-xs text-slate-500">{o.hn}</Td>
                    <Td><span className="font-medium text-slate-900">{o.full_name}</span><span className="block max-w-xs truncate text-xs text-slate-500">{o.address ?? ""}</span></Td>
                    <Td>{o.phone}<span className="block text-xs text-slate-500">{o.email ?? ""}</span></Td>
                    <Td>
                      {o.pet_count ? (
                        <Link href={`/patients/owners/${o.owner_id}`} className="group block">
                          <span className="flex items-center gap-2">
                            <span className="text-lg font-semibold tabular-nums text-slate-900 group-hover:text-teal-700">{o.pet_count}</span>
                            <span className="text-sm text-slate-600">ตัว</span>
                            <span className="flex gap-1">
                              {Object.entries(o.species_count as Record<string, number>).map(([sp, n]) => (
                                <Badge key={sp} tone="teal">{SPECIES_EMOJI[sp]} {n}</Badge>
                              ))}
                            </span>
                          </span>
                          <span className="block max-w-[220px] truncate text-xs text-slate-500">
                            {o.pet_preview}{o.pet_count > 3 ? ` และอีก ${o.pet_count - 3} ตัว` : ""}
                          </span>
                        </Link>
                      ) : <span className="text-slate-400">ยังไม่มี</span>}
                    </Td>
                    <Td>{o.has_portal ? <Badge tone="emerald">เปิดใช้</Badge> : <span className="text-slate-400">-</span>}</Td>
                    <Td className="text-right">
                      <div className="flex justify-end gap-2">
                        {canEdit && <Button size="sm" variant="secondary" icon="plus" onClick={() => setPetFor(o.owner_id)}>เพิ่มสัตว์</Button>}
                        <Link href={`/patients/owners/${o.owner_id}`} className="inline-flex h-8 items-center gap-1 rounded-lg bg-teal-50 px-3 text-sm font-medium text-teal-700 hover:bg-teal-100">
                          ดูรายละเอียด <Icon name="chevronRight" size={16} />
                        </Link>
                      </div>
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
          </>
        )}
      </Card>

      <OwnerModal
        open={ownerModal}
        onClose={() => setOwnerModal(false)}
        onSaved={(o) => {
          setOwnerModal(false);
          setTab("owners");
          setQ(o.hn);
          setPetFor(o.owner_id);
        }}
      />
      <PetModal
        open={petFor !== null}
        ownerId={petFor ?? undefined}
        onClose={() => setPetFor(null)}
        onSaved={() => {
          setPetFor(null);
          owners.reload();
          pets.reload();
        }}
      />
    </>
  );
}
