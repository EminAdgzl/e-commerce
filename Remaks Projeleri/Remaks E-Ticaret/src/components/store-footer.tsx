import { Clock, Mail, MapPin, MessageCircle, Phone } from "lucide-react";
import Link from "next/link";
import { LEGAL_LINKS } from "@/lib/legal-docs";
import type { SiteSettings } from "@/lib/settings";
import { PaymentBadges } from "./payment-badges";
import { Logo } from "./store-header";

type Parent = { id: number; name: string; slug: string };

const SHOP_LINKS = [
  { href: "/kampanyalar", label: "Kampanyalar" },
  { href: "/arama?indirim=1", label: "İndirimdekiler" },
  { href: "/arama?stok=1", label: "Hemen kargoda" },
  { href: "/arama?sirala=cok-satan", label: "En çok satanlar" },
  { href: "/olcuye-gore", label: "Ölçüye göre bul" },
  { href: "/odalar", label: "Remi'nin odaları" },
  { href: "/hediye-karti", label: "Hediye kartı" },
  { href: "/ozel-olcu-raf", label: "Özel ölçü raf" },
  { href: "/toptan", label: "Toptan satış" },
  { href: "/karsilastir", label: "Karşılaştır" },
];
const ACCOUNT_LINKS = [
  { href: "/hesabim", label: "Siparişlerim" },
  { href: "/hesabim/favorilerim", label: "Favorilerim" },
  { href: "/hesabim/ev-listem", label: "Ev listem" },
  { href: "/yasal/iptal-iade", label: "İade ve iptal" },
  { href: "/yasal/teslimat", label: "Kargo ve teslimat" },
];
const CORPORATE_LINKS = [
  { href: "/hakkimizda", label: "Hakkımızda" },
  { href: "/iletisim", label: "İletişim" },
  { href: "/rehber", label: "Rehber" },
];

function Column({ title, links }: { title: string; links: { href: string; label: string }[] }) {
  return (
    <div>
      <p className="text-[13px] font-semibold tracking-wide text-[#e0a93b] uppercase">{title}</p>
      <ul className="mt-3 space-y-2">
        {links.map((link) => (
          <li key={link.href}>
            <Link href={link.href} className="text-[15px] text-white/80 transition-colors hover:text-white">{link.label}</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Sayfa altı: marka ve iletişim, link sütunları, güvenli ödeme bandı ve satıcı satırı. Firma bilgileri ayarlardan gelir. */
export function StoreFooter({ parents, company, whatsapp }: { parents: Parent[]; company: SiteSettings["company"]; whatsapp: string }) {
  const contact = [
    company.phone && { Icon: Phone, text: company.phone, href: `tel:${company.phone.replace(/[^\d+]/g, "")}` },
    company.email && { Icon: Mail, text: company.email, href: `mailto:${company.email}` },
    company.address && { Icon: MapPin, text: company.address },
    company.workingHours && { Icon: Clock, text: company.workingHours },
  ].filter(Boolean) as { Icon: typeof Phone; text: string; href?: string }[];

  return (
    <footer className="mt-10 bg-[#141210] pb-[calc(60px+env(safe-area-inset-bottom))] text-white md:mt-16 md:pb-0">
      <div className="wrap grid gap-8 py-10 md:py-14 lg:grid-cols-[minmax(260px,1.3fr)_repeat(4,minmax(0,1fr))] lg:gap-10">
        <div>
          <Logo light className="h-10 md:h-12" />
          <p className="mt-4 max-w-[36ch] text-[15px] leading-relaxed text-white/75">Stokta varsa 2 iş gününde, yoksa senin için üretip Türkiye&apos;nin her yerine gönderiyoruz.</p>
          {contact.length > 0 && (
            <ul className="mt-5 space-y-2.5">
              {contact.map(({ Icon, text, href }) => (
                <li key={text} className="flex items-start gap-2.5 text-[14px] text-white/80">
                  <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-[#e0a93b]" />
                  {href ? <a href={href} className="hover:text-white">{text}</a> : <span>{text}</span>}
                </li>
              ))}
            </ul>
          )}
          {whatsapp && (
            <a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noreferrer" className="btn mt-5 min-h-11 bg-[#25d366] text-[#0b2e13] hover:bg-[#3ee07a]">
              <MessageCircle aria-hidden className="size-4" /> WhatsApp&apos;tan yaz
            </a>
          )}
        </div>

        <div className="grid grid-cols-2 gap-8 sm:grid-cols-4 lg:col-span-4">
          <Column title="Kategoriler" links={parents.map((parent) => ({ href: `/kategori/${parent.slug}`, label: parent.name }))} />
          <Column title="Alışveriş" links={SHOP_LINKS} />
          <div className="space-y-8">
            <Column title="Hesabım" links={ACCOUNT_LINKS} />
            <Column title="Kurumsal" links={CORPORATE_LINKS} />
          </div>
          <Column title="Yasal" links={LEGAL_LINKS.map((link) => ({ href: `/yasal/${link.slug}`, label: link.title }))} />
        </div>
      </div>

      <div className="border-t border-white/10">
        <div className="wrap flex flex-col gap-3 py-6 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="text-[15px] font-semibold">Güvenli ödeme</p>
            <p className="text-[13px] text-white/60">Kart bilgilerin bize ulaşmaz; ödeme lisanslı ödeme kuruluşunda 3D Secure ile alınır.</p>
          </div>
          <PaymentBadges dark />
        </div>
      </div>

      <div className="border-t border-white/10">
        <div className="wrap flex flex-col gap-1 py-4 text-[12px] text-white/50 md:flex-row md:justify-between">
          <p>© {new Date().getFullYear()} {company.legalName || "Remaks Mobilya"}. Tüm hakları saklıdır.</p>
          {(company.taxOffice || company.taxNumber || company.mersis) && (
            <p>
              {[company.taxOffice && `${company.taxOffice} V.D.`, company.taxNumber && `VKN/TCKN ${company.taxNumber}`, company.mersis && `MERSİS ${company.mersis}`].filter(Boolean).join(" · ")}
            </p>
          )}
        </div>
      </div>
    </footer>
  );
}
