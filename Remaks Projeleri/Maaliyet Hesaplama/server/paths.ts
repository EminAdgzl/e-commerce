import fs from "node:fs";
import path from "node:path";

export const ROOT = path.resolve(import.meta.dirname, "..");
export const DATA_DIR = path.join(ROOT, "data");
export const DB_PATH = process.env.REMAKS_DB ?? path.join(DATA_DIR, "remaks.db");

fs.mkdirSync(DATA_DIR, { recursive: true });
