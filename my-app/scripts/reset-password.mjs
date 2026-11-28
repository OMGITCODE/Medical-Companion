// Sets a new website password for an account. The password is typed here (hidden) and stored as a
// bcrypt hash, exactly like sign-up does. Uses DATABASE_URL from .env.
// Usage (from my-app): node scripts/reset-password.mjs you@example.com
import "dotenv/config";
import bcrypt from "bcryptjs";
import pg from "pg";
import readline from "node:readline";

const email = process.argv[2]?.trim().toLowerCase();
if (!email) {
  console.error("Usage: node scripts/reset-password.mjs you@example.com");
  process.exit(1);
}

function askHidden(question) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = text => { if (!rl._muted) rl.output.write(text); };
    rl.question(question, answer => { rl.close(); process.stdout.write("\n"); resolve(answer); });
    rl._muted = true;
  });
}

const first = await askHidden("New password (min 8 characters): ");
const second = await askHidden("Type it again: ");
if (first !== second) { console.error("The passwords did not match. Nothing changed."); process.exit(1); }
if (first.length < 8) { console.error("Use at least 8 characters. Nothing changed."); process.exit(1); }

const db = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await db.connect();
const res = await db.query('UPDATE "User" SET "passwordHash" = $1 WHERE email = $2', [await bcrypt.hash(first, 10), email]);
await db.end();
console.log(res.rowCount ? `Password updated for ${email}. Log in with it now.` : `No account with email ${email}. Nothing changed.`);
