// Usage: npm run db:migrate — applies db/migrations/*.sql in name order (each file is idempotent)
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
else if (existsSync(".env")) process.loadEnvFile(".env");

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  const dir = join(__dirname, "migrations");
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".sql")).sort()) {
    const sql = readFileSync(join(dir, f), "utf8");
    await client.query(sql.charCodeAt(0) === 0xfeff ? sql.slice(1) : sql);
    console.log(`✓ ${f}`);
  }
  await client.end();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
