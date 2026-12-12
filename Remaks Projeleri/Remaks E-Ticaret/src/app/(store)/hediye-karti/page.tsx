import { asc, eq } from "drizzle-orm";
import { Gift, LogIn, Mail, Wallet } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GiftCardForm, GiftCardVisual } from "@/components/gift-card-form";
import { db } from "@/db";
import { addresses, customers, registries } from "@/db/schema";
import { getCurrentCustomer } from "@/lib/customer-auth";
import { GIFT_CARD_MAX, GIFT_CARD_MIN, GIFT_CARD_PRESETS } from "@/lib/gift-cards";
import { formatTry } from "@/lib/money";
import { WALLET_NAME } from "@/lib/points";
import { getSiteSettings } from "@/lib/settings";

export const metadata: Metadata = {
  title: "Hediye kartı ve cüzdan yükleme",
  description: "Remaks hediye kartı: yakınına e-postayla gönder ya da kendi cüzdanına yükle; her yüklemede Remaks'tan bonus RemiPara.",
  alternates: { canonical: "/hediye-karti" },
};

const STEPS = [
  { icon: Gift, title: "Tutarı seç", text: `${formatTry(GIFT_CARD_MIN)} ile ${formatTry(GIFT_CARD_MAX)} arası; kendine yükle ya da hediye et.` },
  { icon: Mail, title: "Cüzdana ya da alıcıya", text: "Kendine yüklediğinde hemen cüzdanında; hediyede kod alıcıya e-postayla gider." },
  { icon: Wallet, title: "Bonusla harca", text: `Yüklenen tutara Remaks bonusu eklenir, ${WALLET_NAME} sepette indirim olur.` },
];

export default async function GiftCardPage({ searchParams }: { searchParams: Promise<{ liste?: string; yukle?: string }> }) {
  const site = await getSiteSettings();
  if (!site.loyalty.enabled) notFound();
  const { liste, yukle } = await searchParams;
  const bonusPercent = site.loyalty.giftCardBonusPercent;
  const bonusLabel = `%${bonusPercent.toLocaleString("tr-TR", { maximumFractionDigits: 1 })}`;
  const customer = await getCurrentCustomer();
  const [address] = customer ? await db.select({ city: addresses.city, phone: addresses.phone }).from(addresses).where(eq(addresses.customerId, customer.id)).orderBy(asc(addresses.id)).limit(1) : [];
  const [registry] = liste
    ? await db
        .select({ token: registries.token, title: registries.title, firstName: customers.firstName, isPublic: registries.isPublic })
        .from(registries)
        .innerJoin(customers, eq(customers.id, registries.customerId))
        .where(eq(registries.token, liste.slice(0, 64)))
        .limit(1)
    : [];
  const target = registry?.isPublic ? { token: registry.token, title: registry.title } : null;
  const returnTo = `/hediye-karti${target ? `?liste=${target.token}` : ""}`;

  return (
    <div className="pb-14">
      <section className="band bg-[#1c1917] text-white">
        <div className="wrap grid grid-cols-[minmax(0,1fr)] items-center gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(320px,0.9fr)]">
          <div>
            <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-[#e0a93b]">
              <Gift aria-hidden className="size-4" /> Remaks hediye kartı
              {bonusPercent > 0 && <span className="price rounded-full bg-[#facc15] px-2.5 py-0.5 text-[12px] font-bold text-[#14532d]">Her yüklemede +{bonusLabel} bonus</span>}
            </p>
            <h1 className="mt-2 font-display text-[clamp(32px,4vw,64px)] leading-[1.02] font-semibold">
              {target ? `${target.title} için hediye` : bonusPercent > 0 ? `Yükle, ${bonusLabel} fazlasıyla harca` : "Yeni evine bir parça biz katalım"}
            </h1>
            <p className="mt-3 max-w-[56ch] text-[16px] text-white/75">
              {target
                ? "Ne alacağını düşünme: tutar liste sahibinin cüzdanına yüklenir, ölçüsüne ve zevkine uyanı kendisi seçer."
                : `Kendi cüzdanına yükle ya da sevdiğine hediye et. Yüklenen her tutara Remaks ${bonusLabel} bonus RemiPara ekler; ${formatTry(1000_00)} yüklersen ${formatTry(1000_00 + Math.floor(1000_00 * bonusPercent / 100))} harcarsın.`}
            </p>
            <ol className="mt-6 grid gap-3 sm:grid-cols-3">
              {STEPS.map(({ icon: Icon, title, text }, index) => (
                <li key={title} className="rounded-2xl bg-white/[0.06] p-3">
                  <span className="flex items-center gap-2 text-[15px] font-semibold"><span className="price flex size-6 items-center justify-center rounded-full bg-[#e0a93b] text-[12px] text-ink">{index + 1}</span> {title}</span>
                  <span className="mt-1 flex gap-2 text-[13px] text-white/65"><Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-[#e0a93b]" /> {text}</span>
                </li>
              ))}
            </ol>
          </div>
          <div className="mx-auto w-full max-w-[480px] rotate-[-4deg]">
            <GiftCardVisual amountKurus={GIFT_CARD_PRESETS[1]} to={target?.title ?? "Sevdiğin biri"} from={customer?.firstName ?? "Sen"} message="Yeni evin hayırlı olsun!" bonusPercent={bonusPercent} />
          </div>
        </div>
      </section>

      <div className="wrap mt-8">
        {customer ? (
          <GiftCardForm
            presets={GIFT_CARD_PRESETS}
            min={GIFT_CARD_MIN}
            max={GIFT_CARD_MAX}
            defaults={{ name: `${customer.firstName} ${customer.lastName}`.trim(), phone: customer.phone ?? address?.phone ?? "", city: address?.city ?? "" }}
            registry={target}
            bonusPercent={bonusPercent}
            initialMode={target || yukle === "0" ? "gift" : "self"}
          />
        ) : (
          <div className="mx-auto max-w-xl rounded-[24px] border border-line bg-white p-6 text-center">
            <p className="text-lg font-semibold">Yüklemek ya da hediye etmek için giriş yap</p>
            <p className="mt-1 text-[15px] text-muted">Yüklediğin tutar ve bonus cüzdanına geçer; gönderdiğin kartlar hesabında görünür.</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Link href={`/giris?sonra=${encodeURIComponent(returnTo)}`} className="btn btn-primary min-h-12 px-6"><LogIn aria-hidden className="size-4" /> Giriş yap</Link>
              <Link href={`/kayit?sonra=${encodeURIComponent(returnTo)}`} className="btn btn-ghost min-h-12 px-6">Üye ol</Link>
            </div>
          </div>
        )}

        <section aria-labelledby="sss" className="mx-auto mt-10 max-w-3xl">
          <h2 id="sss" className="section-title">Sık sorulanlar</h2>
          <dl className="mt-3 divide-y divide-line rounded-[20px] border border-line bg-white">
            {[
              ["Bonus nasıl işliyor?", bonusPercent > 0 ? `Kart cüzdana yüklendiği anda Remaks tutarın ${bonusLabel}'i kadar ${WALLET_NAME} ekler: kendine yüklediğinde hemen, hediye ettiğinde alıcı kodu kullanınca.` : "Şu an yükleme bonusu yok."],
              ["Kartın süresi var mı?", `Kod kullanılınca tutar ${WALLET_NAME} olarak cüzdana yüklenir ve orada süresiz kalır.`],
              ["Tutarın bir kısmını kullanabilir mi?", "Evet. Cüzdandaki tutar birden fazla alışverişte kullanılabilir; sepet tutarından fazlası cüzdanda kalır."],
              ["Alıcının üye olması gerekiyor mu?", "Kodu kullanmak için üye olması yeterli; e-postadaki bağlantı onu doğrudan kayıt sayfasına götürür."],
              ["E-posta gelmediyse?", "Hesabım > RemiPara sayfasında gönderdiğin kartların kodunu görürsün; dilediğin yerden iletebilirsin."],
            ].map(([q, a]) => (
              <div key={q} className="p-4">
                <dt className="font-semibold">{q}</dt>
                <dd className="mt-1 text-[15px] text-ink/75">{a}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </div>
  );
}
