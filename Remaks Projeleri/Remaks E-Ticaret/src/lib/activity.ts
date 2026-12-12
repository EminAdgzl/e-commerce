import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "@/db/schema";
import { auditLogs, notifications } from "@/db/schema";

type Conn = Pick<NodePgDatabase<typeof schema>, "insert">;

/** Panel bildirimi: işlemin içinde yazılır, işlem geri alınırsa bildirim de kalmaz. */
export async function notifyAdmins(conn: Conn, kind: string, message: string, link: string) {
  await conn.insert(notifications).values({ kind, message, link });
}

/** Değişiklik geçmişi: kim, neyi, ne yaptı. */
export async function logAudit(conn: Conn, actor: string, entity: string, entityId: number | null, action: string) {
  await conn.insert(auditLogs).values({ actor, entity, entityId, action: action.slice(0, 500) });
}
