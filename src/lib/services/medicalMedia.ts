import "server-only";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { badRequest } from "../api";
import { newMediaKey, storage } from "../storage";

export const MEDICAL_CATEGORIES = ["lab", "rapid_test", "imaging", "microscopy", "progression"] as const;
export type MedicalCategory = (typeof MEDICAL_CATEGORIES)[number];
export const MAX_MEDICAL_BYTES = 20 * 1024 * 1024;

type Kind = { mime: string; ext: string; image: boolean };
/** By content, never by file name. */
function sniff(b: Buffer): Kind | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: "image/jpeg", ext: "jpg", image: true };
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: "image/png", ext: "png", image: true };
  if (b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return { mime: "image/webp", ext: "webp", image: true };
  if (b.subarray(0, 5).toString("latin1") === "%PDF-") return { mime: "application/pdf", ext: "pdf", image: false }; // lab report PDFs
  if (b.length > 132 && b.subarray(128, 132).toString("latin1") === "DICM") return { mime: "application/dicom", ext: "dcm", image: false }; // stored, not previewed
  return null;
}

export type StoredMedia = {
  storage_key: string;
  thumb_key: string | null;
  mime: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  sha256: string;
};

/**
 * Validates and stores one upload. Photos are re-encoded with the EXIF orientation applied and
 * ALL metadata dropped (phone photos carry GPS), plus a 480px WebP thumbnail for galleries.
 * PDF / DICOM are stored byte-for-byte.
 */
export async function storeMedicalUpload(input: Buffer): Promise<StoredMedia> {
  if (!input.length) throw badRequest("ไฟล์ว่าง");
  if (input.length > MAX_MEDICAL_BYTES) throw badRequest("ไฟล์ต้องมีขนาดไม่เกิน 20 MB");
  const kind = sniff(input);
  if (!kind) throw badRequest("รองรับเฉพาะ JPG, PNG, WebP, PDF หรือ DICOM (.dcm)");

  const s = storage();
  let data = input;
  let width: number | null = null;
  let height: number | null = null;
  let thumbKey: string | null = null;
  const key = newMediaKey(kind.ext);

  if (kind.image) {
    try {
      const img = sharp(input, { failOn: "error" }).rotate(); // apply EXIF orientation; output has no metadata
      data = kind.mime === "image/png" ? await img.png().toBuffer() : kind.mime === "image/webp" ? await img.webp({ quality: 92 }).toBuffer() : await img.jpeg({ quality: 92, mozjpeg: true }).toBuffer();
      const meta = await sharp(data).metadata();
      width = meta.width ?? null;
      height = meta.height ?? null;
      const thumb = await sharp(data).resize({ width: 480, height: 480, fit: "inside", withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
      thumbKey = key.replace(/\.[a-z]+$/, "_thumb.webp");
      await s.put(thumbKey, thumb, "image/webp");
    } catch {
      throw badRequest("ไฟล์รูปเสียหรืออ่านไม่ได้");
    }
  }
  await s.put(key, data, kind.mime);
  return {
    storage_key: key,
    thumb_key: thumbKey,
    mime: kind.mime,
    size_bytes: data.length,
    width,
    height,
    sha256: createHash("sha256").update(data).digest("hex"),
  };
}
