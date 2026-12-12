import { asc, eq, sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { AddMembersForm, DeleteGroupButton, GroupForm, RemoveMemberButton } from "@/components/admin/customer-groups";
import { GiftWalletButton } from "@/components/admin/gift-wallet-button";
import { db } from "@/db";
import { customerGroupMembers, customerGroups, customers, promotions } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";

export const metadata: Metadata = { title: "Müşteri grupları" };

const MEMBER_LIMIT = 200;

export default async function CustomerGroupsPage({ searchParams }: { searchParams: Promise<{ grup?: string }> }) {
  await requireAdmin("customers");
  const selectedId = Number.parseInt(String((await searchParams).grup), 10);

  const [groups, memberCounts, deals] = await Promise.all([
    db.select().from(customerGroups).orderBy(asc(customerGroups.name)),
    db.select({ id: customerGroupMembers.groupId, n: sql<number>`count(*)::int` }).from(customerGroupMembers).groupBy(customerGroupMembers.groupId),
    db.select({ id: promotions.id, name: promotions.name, groupId: promotions.customerGroupId }).from(promotions).where(sql`${promotions.customerGroupId} is not null`),
  ]);
  const selected = groups.find((group) => group.id === selectedId);
  const members = selected
    ? await db
        .select({ id: customers.id, email: customers.email, firstName: customers.firstName, lastName: customers.lastName })
        .from(customerGroupMembers)
        .innerJoin(customers, eq(customers.id, customerGroupMembers.customerId))
        .where(eq(customerGroupMembers.groupId, selected.id))
        .orderBy(asc(customers.email))
        .limit(MEMBER_LIMIT)
    : [];
  const countOf = (id: number) => memberCounts.find((row) => row.id === id)?.n ?? 0;

  return (
    <>
      <h1 className="font-display text-3xl font-semibold">Müşteri grupları</h1>
      <p className="mt-1 max-w-[70ch] text-[15px] text-muted">
        Bayi veya toptan müşterilere özel fiyat için grup aç, sonra kampanya formunda "Kimler yararlansın?" alanından grubu seç.
      </p>

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          <ul className="divide-y divide-line rounded-[20px] border border-line bg-white">
            {groups.map((group) => (
              <li key={group.id} className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm ${group.id === selected?.id ? "bg-brand-tint" : ""}`}>
                <div className="min-w-0">
                  <Link href={`/admin/musteri-gruplari?grup=${group.id}`} className="font-medium hover:underline">{group.name}</Link>
                  <p className="price text-[13px] text-muted">{countOf(group.id)} üye</p>
                  {deals.filter((deal) => deal.groupId === group.id).map((deal) => (
                    <Link key={deal.id} href={`/admin/kampanyalar/${deal.id}`} className="block text-[13px] underline">{deal.name}</Link>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  {countOf(group.id) > 0 && <GiftWalletButton target="group" id={group.id} name={group.name} count={countOf(group.id)} />}
                  <DeleteGroupButton id={group.id} name={group.name} />
                </div>
              </li>
            ))}
            {groups.length === 0 && <li className="px-4 py-10 text-center text-sm text-muted">Henüz grup yok. Yandan ilk grubu aç.</li>}
          </ul>

          {selected && (
            <section className="rounded-[20px] border border-line bg-white p-5">
              <h2 className="text-lg font-medium">{selected.name} üyeleri</h2>
              <div className="mt-3"><AddMembersForm groupId={selected.id} /></div>
              {members.length > 0 && (
                <ul className="mt-4 divide-y divide-line text-sm">
                  {members.map((member) => (
                    <li key={member.id} className="flex items-center justify-between gap-3 py-2">
                      <span className="min-w-0">{member.firstName} {member.lastName}<span className="block text-[13px] text-muted">{member.email}</span></span>
                      <RemoveMemberButton groupId={selected.id} customerId={member.id} />
                    </li>
                  ))}
                </ul>
              )}
              {countOf(selected.id) > MEMBER_LIMIT && <p className="mt-2 text-[13px] text-muted">İlk {MEMBER_LIMIT} üye gösteriliyor.</p>}
            </section>
          )}
        </div>
        <div className="space-y-4">
          {selected && <GroupForm key={selected.id} group={selected} />}
          <GroupForm key="yeni" />
        </div>
      </div>
    </>
  );
}
