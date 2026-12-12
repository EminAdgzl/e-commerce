import { Check, Clock, Gift, Link2, ShoppingBag, UserPlus } from "lucide-react";
import type { Metadata } from "next";
import { InviteShare } from "@/components/invite-share";
import { requireCustomer } from "@/lib/customer-auth";
import { formatPoints, KURUS_PER_POINT } from "@/lib/points";
import { referralCodeOf, referralSummary } from "@/lib/rewards";
import { getSiteSettings } from "@/lib/settings";
import { siteUrl } from "@/lib/site-url";

export const metadata: Metadata = { title: "Arkadaşını davet et" };

const STEPS = [
  { Icon: Link2, title: "Bağlantını paylaş", text: "WhatsApp'tan ya da kopyalayıp istediğin yerden gönder." },
  { Icon: UserPlus, title: "Arkadaşın üye olur", text: "Bağlantıyla gelip 30 gün içinde üye olması yeterli." },
  { Icon: ShoppingBag, title: "İlk siparişi teslim edilir", text: "İkiniz de RemiPara kazanırsınız, cüzdana anında yüklenir." },
];

/** Arkadaşını davet et: kişiye özel bağlantı, paylaşma ve davet edilenlerin durumu. */
export default async function InvitePage() {
  const customer = await requireCustomer("/hesabim/davet");
  const [code, friends, site] = await Promise.all([referralCodeOf(customer.id), referralSummary(customer.id), getSiteSettings()]);
  const link = `${siteUrl()}/?davet=${code}`;
  const you = formatPoints(site.loyalty.referralPoints * KURUS_PER_POINT);
  const them = formatPoints(site.loyalty.referralFriendPoints * KURUS_PER_POINT);
  const earned = friends.filter((friend) => friend.delivered > 0).length;

  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-[24px] bg-[#14532d] p-6 text-white md:p-8">
        <span aria-hidden className="absolute -top-20 -right-16 size-64 rounded-full bg-[#facc15]/10" />
        <div className="relative">
          <p className="flex items-center gap-2 text-sm font-semibold text-[#facc15]"><Gift aria-hidden className="size-4" /> Arkadaşını davet et</p>
          <h1 className="mt-2 max-w-[22ch] font-display text-[clamp(26px,3vw,38px)] leading-tight font-semibold">Sen {you}, arkadaşın {them} kazansın</h1>
          <p className="mt-2 max-w-[56ch] text-[15px] text-white/75">Arkadaşın bağlantınla üye olup ilk siparişini teslim alınca ikinize de RemiPara yüklenir. Sınır yok: ne kadar davet, o kadar kazanç.</p>
          {site.loyalty.enabled ? <InviteShare link={link} code={code} /> : <p className="mt-4 rounded-xl bg-white/10 p-3 text-sm">Davet ödülleri şu an kapalı.</p>}
        </div>
      </section>

      <ol className="grid gap-3 md:grid-cols-3">
        {STEPS.map(({ Icon, title, text }, index) => (
          <li key={title} className="flex gap-3 rounded-[20px] bg-white p-4 ring-1 ring-line">
            <span className="price flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#1c1917] font-display font-semibold text-[#e0a93b]">{index + 1}</span>
            <span>
              <span className="flex items-center gap-1.5 font-semibold"><Icon aria-hidden className="size-4 text-accent" /> {title}</span>
              <span className="mt-0.5 block text-[13px] text-muted">{text}</span>
            </span>
          </li>
        ))}
      </ol>

      <section aria-labelledby="davetlerim">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 id="davetlerim" className="font-display text-2xl font-semibold">Davetlerin</h2>
          {friends.length > 0 && <p className="text-sm text-muted">{friends.length} üye oldu · {earned} tanesi ödül kazandırdı</p>}
        </div>
        {friends.length === 0 ? (
          <p className="mt-3 rounded-[20px] bg-white p-6 text-center text-[15px] text-muted ring-1 ring-line">Henüz davetinle üye olan yok. Bağlantını bir arkadaşına gönder, ilk kazancın yolda.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line rounded-[20px] bg-white ring-1 ring-line">
            {friends.map((friend) => (
              <li key={friend.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <span>
                  <span className="block font-medium">{friend.firstName}</span>
                  <span className="text-[13px] text-muted">{friend.createdAt.toLocaleDateString("tr-TR", { day: "numeric", month: "long", timeZone: "Europe/Istanbul" })} tarihinde üye oldu</span>
                </span>
                {friend.delivered > 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2.5 py-1 text-[13px] font-semibold text-stock"><Check aria-hidden className="size-4" /> {you} kazandın</span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-accent-tint px-2.5 py-1 text-[13px] font-semibold text-accent"><Clock aria-hidden className="size-4" /> İlk siparişi bekleniyor</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
