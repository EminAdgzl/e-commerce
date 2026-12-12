import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

type Db = NodePgDatabase<typeof schema>;

const globalForDb = globalThis as unknown as { __remaksDb?: Db };

function createDb(): Db {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL tanımlı değil (.env.local)");
  return drizzle({ client: new Pool({ connectionString, max: 5 }), schema });
}

export const db: Db = globalForDb.__remaksDb ?? createDb();
globalForDb.__remaksDb = db;
