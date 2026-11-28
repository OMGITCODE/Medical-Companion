/** Query params Prisma understands but node-postgres doesn't. */
const PRISMA_ONLY_PARAMS = [
  "schema",
  "connection_limit",
  "connect_timeout",
  "pool_timeout",
  "socket_timeout",
  "max_idle_connection_lifetime",
  "pgbouncer",
  "statement_cache_size",
];

/** DATABASE_URL cleaned for the `pg` driver (Prisma adapter and LangGraph checkpointer). */
export function pgConnectionString(raw = process.env.DATABASE_URL): string {
  if (!raw) throw new Error("DATABASE_URL is not set");
  const url = new URL(raw);
  for (const p of PRISMA_ONLY_PARAMS) url.searchParams.delete(p);
  return url.toString();
}
