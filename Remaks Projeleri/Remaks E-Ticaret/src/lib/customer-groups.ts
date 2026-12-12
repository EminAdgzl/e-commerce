import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { customerGroupMembers, customerGroups, customers, promotions } from "@/db/schema";

/** Kampanyası olan grup silinmez: silinirse indirim herkese açılırdı. */
export async function deleteGroup(groupId: number): Promise<string | null> {
  const attached = await db.select({ name: promotions.name }).from(promotions).where(eq(promotions.customerGroupId, groupId)).limit(1);
  if (attached[0]) return `"${attached[0].name}" kampanyası bu grubu kullanıyor. Önce kampanyadan çıkar.`;
  await db.delete(customerGroups).where(eq(customerGroups.id, groupId));
  return null;
}

/** Yapıştırılan e-postaları gruba ekler; kayıtlı olmayanları geri bildirir. */
export async function addMembersByEmail(groupId: number, emails: string[]) {
  const wanted = [...new Set(emails.map((email) => email.trim().toLowerCase()).filter(Boolean))];
  if (wanted.length === 0) return { added: 0, missing: [] as string[] };
  const found = await db.select({ id: customers.id, email: customers.email }).from(customers).where(inArray(customers.email, wanted));
  const inserted = found.length
    ? await db
        .insert(customerGroupMembers)
        .values(found.map((customer) => ({ groupId, customerId: customer.id })))
        .onConflictDoNothing()
        .returning({ id: customerGroupMembers.customerId })
    : [];
  const known = new Set(found.map((customer) => customer.email));
  return { added: inserted.length, missing: wanted.filter((email) => !known.has(email)) };
}

export async function removeMember(groupId: number, customerId: number) {
  await db.delete(customerGroupMembers).where(and(eq(customerGroupMembers.groupId, groupId), eq(customerGroupMembers.customerId, customerId)));
}
