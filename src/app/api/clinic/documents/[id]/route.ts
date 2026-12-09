import { notFound, reqInt, route } from "@/lib/api";
import { queryOne } from "@/lib/db";

// GET /api/clinic/documents/:id — Manager: view an uploaded licence file (own clinic only, via RLS)
export const GET = route<{ id: string }>(
  ["MANAGER"],
  async ({ params }) => {
    const doc = await queryOne<{ filename: string; mime: string; data: Buffer }>(
      `SELECT filename, mime, data FROM clinic_documents WHERE doc_id = $1`,
      [reqInt(params.id, "doc_id")],
    );
    if (!doc) throw notFound("ไม่พบเอกสาร");
    return new Response(new Uint8Array(doc.data), {
      headers: {
        "Content-Type": doc.mime,
        "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(doc.filename)}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  },
  { inactiveClinic: true },
);
