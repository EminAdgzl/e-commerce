// Veritabanı testleri: sitenin veritabanına dokunmaz. Aynı PostgreSQL içinde ayrı bir "remaks_test"
// veritabanı açar, şemayı günceller, örnek veriyi oraya yükler ve testleri orada çalıştırır.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";

const TEST_DB = "remaks_test";
const TESTS = [
  "src/lib/orders/service.integration.test.ts",
  "src/lib/products/excel.test.ts",
  "src/lib/returns/service.test.ts",
  "src/lib/engagement.test.ts",
  "src/lib/groups-influencers.test.ts",
  "src/lib/mail.test.ts",
  "src/lib/storefront.test.ts",
  "src/lib/wheel-spin.test.ts",
  "src/lib/products/merge.test.ts",
  "src/lib/shipping/service.test.ts",
  "src/lib/wallet.test.ts",
  "src/lib/gift-lots.test.ts",
  "src/lib/notices.test.ts",
  "src/lib/rewards.test.ts",
  "src/lib/sms.test.ts",
  "src/lib/features.test.ts",
  "src/lib/features-unit.test.ts",
];

function siteDatabaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const line = readFileSync(".env.local", "utf8").split(/\r?\n/).find((l) => l.startsWith("DATABASE_URL="));
  if (!line) throw new Error("DATABASE_URL bulunamadı (.env.local).");
  return line.slice("DATABASE_URL=".length).trim();
}

function run(args: string[], env: NodeJS.ProcessEnv) {
  const result = spawnSync(process.execPath, [path.join("node_modules", "tsx", "dist", "cli.mjs"), ...args], { stdio: "inherit", env });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

async function main() {
  run(["scripts/db.ts", "start"], process.env);

  const site = new URL(siteDatabaseUrl());
  const admin = new Client({ connectionString: site.toString() });
  await admin.connect();
  const exists = await admin.query("select 1 from pg_database where datname = $1", [TEST_DB]);
  if (!exists.rowCount) await admin.query(`create database ${TEST_DB}`);
  await admin.end();

  const testUrl = new URL(site.toString());
  testUrl.pathname = `/${TEST_DB}`;
  // Ortamdaki değer .env.local'dakini ezer: alt süreçler yalnızca test veritabanını ve test görsel klasörünü görür.
  const env = { ...process.env, DATABASE_URL: testUrl.toString(), UPLOAD_DIR: path.join(process.cwd(), ".data", "test-uploads") };
  run(["--env-file=.env.local", "scripts/migrate.ts"], env);
  run(["--env-file=.env.local", "scripts/test-seed.ts"], env);
  run(["--env-file=.env.local", "--test", "--test-concurrency=1", "--test-force-exit", ...TESTS], env);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
