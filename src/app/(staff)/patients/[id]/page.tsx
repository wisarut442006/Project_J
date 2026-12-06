"use client";
import Link from "next/link";
import { use, useState } from "react";
import { useHasRole } from "@/components/auth";
import { PetModal } from "@/components/forms";
import { Icon } from "@/components/icons";
import { PetProfile } from "@/components/PetProfile";
import { Button, ErrorBox, Loading, useToast } from "@/components/ui";
import { api, useApi } from "@/lib/client";

export default function PetDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: pet, error, reload } = useApi<any>(`/pets/${id}`);
  const canQueue = useHasRole("RECEPTIONIST", "MANAGER");
  const [edit, setEdit] = useState(false);
  const toast = useToast();

  if (error) return <ErrorBox error={error} />;
  if (!pet) return <Loading />;
  return (
    <>
      <Link href="/patients" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-teal-700">
        <Icon name="chevronLeft" size={16} /> กลับไปทะเบียน
      </Link>
      <PetProfile
        pet={pet}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => setEdit(true)}>แก้ไข</Button>
            {canQueue && (
              <Button
                size="sm"
                icon="queue"
                onClick={async () => {
                  try {
                    const v = await api("/visits", { body: { pet_id: pet.pet_id } });
                    toast(`ออกคิวที่ ${v.queue_no} เรียบร้อย`);
                  } catch (e) {
                    toast((e as Error).message, "err");
                  }
                }}
              >
                ออกคิวตรวจ
              </Button>
            )}
          </>
        }
      />
      <PetModal open={edit} pet={pet} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); reload(); }} />
    </>
  );
}
