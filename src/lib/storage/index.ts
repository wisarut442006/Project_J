import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";

/**
 * Object storage for medical files. Screens and tables only know a storage *key*
 * (e.g. "medical/2026/12/<uuid>.jpg"), never a path or URL, so switching driver changes nothing else.
 *
 *   STORAGE_DRIVER=local (default) → files under MEDIA_DIR (default <project>/.media, git-ignored)
 *   STORAGE_DRIVER=s3              → phase 2: S3 / Cloudflare R2 central bucket (not implemented yet)
 *
 * Keys never contain the clinic: who may read a file is decided by the database row (RLS),
 * so a referral to another clinic can point at the same immutable object without copying it.
 * Files are served only through authenticated API routes — never from /public.
 */
export interface ObjectStorage {
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
}

const KEY_RE = /^[a-z0-9][a-z0-9/_.-]{0,199}$/;
export function assertKey(key: string) {
  if (!KEY_RE.test(key) || key.includes("..") || key.includes("//")) throw new Error(`invalid storage key: ${key}`);
  return key;
}

/** New immutable key: medical/YYYY/MM/<uuid><suffix>.<ext> */
export function newMediaKey(ext: string, suffix = "", id: string = randomUUID()) {
  const d = new Date();
  return assertKey(`medical/${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${id}${suffix}.${ext}`);
}

function localDriver(root: string): ObjectStorage {
  const base = resolve(root);
  const pathOf = (key: string) => {
    const p = resolve(base, ...assertKey(key).split("/"));
    if (!p.startsWith(base + sep)) throw new Error("storage key escapes MEDIA_DIR");
    return p;
  };
  return {
    async put(key, data) {
      const p = pathOf(key);
      await mkdir(dirname(p), { recursive: true });
      const tmp = `${p}.${randomUUID()}.tmp`; // write-then-rename: readers never see half a file
      await writeFile(tmp, data, { flag: "wx" });
      await rename(tmp, p);
    },
    async get(key) {
      try {
        return await readFile(pathOf(key));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw e;
      }
    },
    async delete(key) {
      await unlink(pathOf(key)).catch((e) => {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      });
    },
  };
}

const g = globalThis as unknown as { objectStorage?: ObjectStorage };

export function storage(): ObjectStorage {
  if (g.objectStorage) return g.objectStorage;
  const driver = process.env.STORAGE_DRIVER ?? "local";
  if (driver === "local") return (g.objectStorage = localDriver(process.env.MEDIA_DIR || join(process.cwd(), ".media")));
  throw new Error(`STORAGE_DRIVER=${driver} is not available yet (phase 2: s3)`);
}
