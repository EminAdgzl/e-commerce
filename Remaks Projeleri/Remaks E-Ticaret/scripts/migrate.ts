import { migrate } from "drizzle-orm/node-postgres/migrator";
import path from "node:path";
import { db } from "../src/db";

async function main() {
  await migrate(db, { migrationsFolder: path.join(process.cwd(), "src", "db", "migrations") });
  console.log("Veritabanı güncellendi.");
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
