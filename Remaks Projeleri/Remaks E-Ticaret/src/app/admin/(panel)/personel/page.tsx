import { asc } from "drizzle-orm";
import type { Metadata } from "next";
import { StaffManager } from "@/components/admin/staff-manager";
import { db } from "@/db";
import { staff } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";

export const metadata: Metadata = { title: "Personel" };

export default async function StaffPage() {
  await requireAdmin("staff");
  const rows = await db.select().from(staff).orderBy(asc(staff.name));
  return (
    <>
      <h1 className="mb-4 font-display text-3xl font-semibold">Personel</h1>
      <StaffManager
        members={rows.map((row) => ({
          id: row.id,
          name: row.name,
          email: row.email,
          role: row.role,
          isActive: row.isActive,
          lastLogin: row.lastLoginAt?.toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Istanbul" }) ?? null,
        }))}
      />
    </>
  );
}
