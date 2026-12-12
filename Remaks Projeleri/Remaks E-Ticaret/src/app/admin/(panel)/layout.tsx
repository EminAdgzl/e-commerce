import { eq, isNull, sql } from "drizzle-orm";
import { AdminShell } from "@/components/admin/admin-shell";
import { db } from "@/db";
import { notifications, orders, productQuestions, productReviews, returnRequests, wholesaleRequests } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { ROLE_LABEL } from "@/lib/permissions";
import { logout } from "../actions";

export const dynamic = "force-dynamic";

const count = sql<number>`count(*)::int`;

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
  const [[newOrders], [newReturns], [questions], [reviews], [alerts], [wholesale]] = await Promise.all([
    db.select({ n: count }).from(orders).where(eq(orders.status, "paid")),
    db.select({ n: count }).from(returnRequests).where(eq(returnRequests.status, "requested")),
    db.select({ n: count }).from(productQuestions).where(eq(productQuestions.status, "pending")),
    db.select({ n: count }).from(productReviews).where(eq(productReviews.status, "pending")),
    db.select({ n: count }).from(notifications).where(isNull(notifications.readAt)),
    db.select({ n: count }).from(wholesaleRequests).where(eq(wholesaleRequests.status, "new")),
  ]);
  return (
    <AdminShell
      role={admin.role}
      roleLabel={ROLE_LABEL[admin.role]}
      name={admin.name}
      badges={{ orders: newOrders.n, returns: newReturns.n, content: questions.n + reviews.n, alerts: alerts.n, wholesale: wholesale.n }}
      logout={logout}
    >
      {children}
    </AdminShell>
  );
}
