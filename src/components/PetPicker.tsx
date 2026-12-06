"use client";
import { useDeferredValue, useState } from "react";
import { SPECIES_EMOJI, useApi } from "@/lib/client";
import { Icon } from "./icons";
import { SearchInput } from "./ui";

/** Search & pick a pet (staff). */
export function PetPicker({ value, onChange }: { value: any | null; onChange: (p: any | null) => void }) {
  const [q, setQ] = useState("");
  const dq = useDeferredValue(q);
  const { data } = useApi<any[]>(!value && dq.length >= 1 ? `/pets?q=${encodeURIComponent(dq)}` : null);
  if (value) {
    return (
      <div className="flex items-center gap-3 rounded-lg bg-teal-50 px-3 py-2 ring-1 ring-teal-200">
        <span className="text-xl">{SPECIES_EMOJI[value.species]}</span>
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-medium text-slate-900">{value.name} <span className="font-normal text-slate-500">({value.breed ?? value.species})</span></p>
          <p className="text-xs text-slate-500">{value.owner_name} · {value.owner_phone}</p>
        </div>
        <button onClick={() => onChange(null)} className="rounded p-1 text-slate-400 hover:bg-white hover:text-slate-600" aria-label="เปลี่ยน">
          <Icon name="x" size={16} />
        </button>
      </div>
    );
  }
  return (
    <div className="relative">
      <SearchInput value={q} onChange={setQ} placeholder="พิมพ์ชื่อสัตว์ เจ้าของ หรือเบอร์โทร" />
      {!!data?.length && q && (
        <ul className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-lg bg-white py-1 shadow-lg ring-1 ring-slate-200">
          {data.slice(0, 20).map((p) => (
            <li key={p.pet_id}>
              <button onClick={() => onChange(p)} className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-teal-50">
                <span className="text-lg">{SPECIES_EMOJI[p.species]}</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-slate-900">{p.name}</span>
                  <span className="block truncate text-xs text-slate-500">{p.owner_name} · {p.owner_phone} · {p.hn}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
