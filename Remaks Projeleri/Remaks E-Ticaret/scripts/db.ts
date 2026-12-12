// Geliştirme veritabanı: npm ile gelen gerçek PostgreSQL. Sisteme kurulum gerektirmez.
// Kullanım: tsx scripts/db.ts start | stop
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const dataDir = path.join(root, ".data", "postgres");
const logFile = path.join(root, ".data", "postgres.log");
const PORT = "5433";

function binary(name: string) {
  const base = path.join(root, "node_modules", "@embedded-postgres");
  const platform = existsSync(base) ? readdirSync(base)[0] : undefined;
  if (!platform) throw new Error("PostgreSQL paketi bulunamadı. Önce npm install çalıştır.");
  return path.join(base, platform, "native", "bin", name);
}

function run(name: string, args: string[], stdio: "inherit" | "ignore" = "inherit") {
  return spawnSync(binary(name), args, { stdio, windowsHide: true }).status ?? 1;
}

function isRunning() {
  return run("pg_ctl", ["status", "-D", dataDir], "ignore") === 0;
}

function start() {
  mkdirSync(path.dirname(dataDir), { recursive: true });
  if (!existsSync(path.join(dataDir, "PG_VERSION"))) {
    // Yalnızca bu bilgisayardan bağlanılabilen, şifresiz geliştirme veritabanı.
    const status = run("initdb", [
      "-D", dataDir, "-U", "remaks", "--auth=trust", "--encoding=UTF8", "--locale=C",
    ]);
    if (status !== 0) throw new Error("Veritabanı oluşturulamadı.");
  }
  if (isRunning()) {
    console.log("PostgreSQL zaten çalışıyor.");
    return;
  }
  const status = run("pg_ctl", [
    "start", "-w", "-D", dataDir, "-l", logFile,
    "-o", `-p ${PORT} -c listen_addresses=127.0.0.1`,
  ], "ignore");
  if (status !== 0) throw new Error(`PostgreSQL başlatılamadı. Ayrıntı: ${logFile}`);
  console.log(`PostgreSQL çalışıyor (port ${PORT}).`);
}

function stop() {
  if (!isRunning()) {
    console.log("PostgreSQL zaten kapalı.");
    return;
  }
  run("pg_ctl", ["stop", "-w", "-m", "fast", "-D", dataDir]);
}

const command = process.argv[2];
if (command === "start") start();
else if (command === "stop") stop();
else throw new Error("Kullanım: tsx scripts/db.ts start | stop");
