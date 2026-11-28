import { readFileSync } from "node:fs";
import type { PoolConfig } from "pg";

/** Query params Prisma or libpq understand but we handle ourselves for node-postgres. */
const STRIP_PARAMS = [
  "schema",
  "connection_limit",
  "connect_timeout",
  "pool_timeout",
  "socket_timeout",
  "max_idle_connection_lifetime",
  "pgbouncer",
  "statement_cache_size",
  "sslmode",
  "sslrootcert",
  "uselibpqcompat",
];

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/** DATABASE_URL cleaned for the `pg` driver (Prisma adapter and LangGraph checkpointer). */
export function pgConnectionString(raw = process.env.DATABASE_URL): string {
  if (!raw) throw new Error("DATABASE_URL is not set");
  const url = new URL(raw);
  for (const p of STRIP_PARAMS) url.searchParams.delete(p);
  return url.toString();
}

/**
 * TLS settings for node-postgres:
 *  - local databases (or `sslmode=disable`): no TLS;
 *  - remote (Supabase, Neon, …): always encrypted. With PG_SSL_CA (a PEM file path or the PEM
 *    text, e.g. Supabase's "prod-ca-2021.crt") the server certificate is fully verified;
 *    without it the connection is encrypted but the certificate isn't checked, because
 *    Supabase's CA isn't in Node's default trust store.
 */
function sslFor(raw: string): PoolConfig["ssl"] {
  const url = new URL(raw);
  if (url.searchParams.get("sslmode") === "disable" || LOCAL_HOSTS.has(url.hostname)) return false;
  const ca = process.env.PG_SSL_CA?.trim();
  if (ca) {
    const pem = ca.startsWith("-----BEGIN") ? ca : readFileSync(ca, "utf8");
    return { ca: pem, rejectUnauthorized: true };
  }
  return { rejectUnauthorized: false };
}

/** Full pool config (connection string without TLS params + explicit `ssl`). */
export function pgPoolConfig(raw = process.env.DATABASE_URL): PoolConfig {
  if (!raw) throw new Error("DATABASE_URL is not set");
  return { connectionString: pgConnectionString(raw), ssl: sslFor(raw) };
}
