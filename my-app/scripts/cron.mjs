// Local stand-in for a cron service: calls the missed-dose job every 5 minutes.
//   npm run cron            (reads CRON_SECRET from .env; APP_URL defaults to http://localhost:3000)
import "dotenv/config";

const url = `${process.env.APP_URL ?? "http://localhost:3000"}/api/jobs/check-missed`;
const secret = process.env.CRON_SECRET;
const everyMs = Number(process.env.CRON_INTERVAL_MS ?? 5 * 60 * 1000);

if (!secret) {
  console.error("CRON_SECRET is not set in .env");
  process.exit(1);
}

async function tick() {
  try {
    const res = await fetch(url, { method: "POST", headers: { authorization: `Bearer ${secret}` } });
    console.log(new Date().toISOString(), res.status, await res.text());
  } catch (err) {
    console.error(new Date().toISOString(), "job call failed:", err instanceof Error ? err.message : err);
  }
}

await tick();
setInterval(tick, everyMs);
