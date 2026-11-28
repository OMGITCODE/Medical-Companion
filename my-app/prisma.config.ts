import "dotenv/config";
import { defineConfig, env } from "prisma/config";

/**
 * URL used by `prisma migrate`: DIRECT_URL if set; otherwise DATABASE_URL, except that Supabase's
 * *transaction* pooler (port 6543, used by the app) is swapped for its *session* pooler (port 5432),
 * which schema migrations need. So with Supabase you only maintain one URL.
 */
function migrationUrl(): string {
  if (process.env.DIRECT_URL) return process.env.DIRECT_URL;
  const url = new URL(env("DATABASE_URL"));
  if (url.hostname.endsWith(".pooler.supabase.com") && url.port === "6543") url.port = "5432";
  return url.toString();
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: migrationUrl(),
  },
});
