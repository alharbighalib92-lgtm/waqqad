import "dotenv/config";
import { runMigrations } from "../src/db/migrate";

runMigrations()
  .then(() => {
    console.log("migrations applied");
    process.exit(0);
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
