import pg from "pg";
import { pgConnectionString } from "@/lib/pg-url";

/**
 * One node-postgres pool shared by Prisma (via @prisma/adapter-pg) and the LangGraph
 * checkpointer, so the app holds a single, bounded set of connections.
 *
 * PG_POOL_MAX (default 10). Set it to 1 when using `npx prisma dev`: that server runs
 * PGlite, a single-session engine, and parallel connections can overwrite each other's
 * unnamed prepared statements ("bind message supplies N parameters…").
 */
function poolMax(): number {
  const n = Number(process.env.PG_POOL_MAX ?? "10");
  return Number.isInteger(n) && n > 0 ? n : 10;
}

const globalForPg = globalThis as unknown as { pgPool?: pg.Pool };

export function getPgPool(): pg.Pool {
  if (!globalForPg.pgPool) {
    const pool = new pg.Pool({ connectionString: pgConnectionString(), max: poolMax() });
    pool.on("error", (err) => console.error("[pg] idle client error", err));
    globalForPg.pgPool = pool;
  }
  return globalForPg.pgPool;
}
