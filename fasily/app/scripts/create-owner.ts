import "dotenv/config";
import { createInterface } from "node:readline/promises";
import { createOwner } from "../src/server/staff";
import { pool } from "../src/db/client";

/**
 * Creates the single owner account (D11). Usage:
 *   DOTENV_CONFIG_PATH=.env.local npx tsx scripts/create-owner.ts "الاسم" 05XXXXXXXX
 * The password is read from FASILY_OWNER_PASSWORD or typed at the prompt; it is never a CLI argument
 * (arguments end up in shell history and the process list).
 */
async function main() {
  const [fullName, phone] = process.argv.slice(2);
  if (!fullName || !phone) {
    console.error('usage: create-owner.ts "<full name>" <phone>');
    process.exit(2);
  }
  let password = process.env.FASILY_OWNER_PASSWORD ?? "";
  if (!password) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    password = await rl.question("password (8+ chars, letters and digits): ");
    rl.close();
  }
  const r = await createOwner({ fullName, phone, password });
  if (!r.ok) {
    console.error(`not created: ${r.error}`);
    process.exitCode = 1;
  } else {
    console.log(`owner created: ${r.userId}`);
  }
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
