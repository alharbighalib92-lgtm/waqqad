import "dotenv/config";
import { expireDocuments } from "../src/server/accounts";
import { pool } from "../src/db/client";

/** Run once a day (e.g. 00:05 Asia/Riyadh) from the hosting scheduler. */
expireDocuments(new Date())
  .then(async (n) => {
    console.log(`accounts moved to documents_required: ${n}`);
    await pool.end();
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
