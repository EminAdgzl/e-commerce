import { Building2, Clock, FileText, Mail, MapPin, MessageCircle, Phone } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getSiteSettings } from "@/lib/settings";
import { getStorefront } from "@/lib/storefront";

export const metadata: Metadata = { title: "İletişim", alternates: { canonical: "/iletisim" } };

/** Satıcı ve iletişim bilgileri: hepsi panelde Ayarlar > Firma bilgileri'nden gelir. */
export default async function ContactPage() {
  const [site, storefront] = await Promise.all([getSiteSettings(), getStorefront()]);
  const c = site.company;
  const rows = [
    c.phone && { Icon: Phone, label: "Telefon", value: c.phone, href: `tel:${c.phone.replace(/[^\d+]/g, "")}` },
    storefront.whatsapp && { Icon: MessageCircle, label: "WhatsApp", value: `+${storefront.whatsapp}`, href: `https://wa.me/${storefront.whatsapp}` },
    c.email && { Icon: Mail, label: "E-posta", value: c.email, href: `mailto:${c.email}` },
    c.address && { Icon: MapPin, label: "Adres", value: c.address, href: `https://www.google.com/maps/search/${encodeURIComponent(c.address)}` },
    c.workingHours && { Icon: Clock, label: "Çalışma saatleri", value: c.workingHours },
  ].filter(Boolean) as { Icon: typeof Phone; label: string; value: string; href?: string }[];
  const legal = [
    c.legalName && ["Ticari unvan", c.legalName],
    c.taxOffice && ["Vergi dairesi", c.taxOffice],
    c.taxNumber && ["Vergi / TC kimlik no", c.taxNumber],
    c.mersis && ["MERSİS no", c.mersis],
    c.kep && ["KEP adresi", c.kep],
  ].filter(Boolean) as [string, string][];

  return (
    <div className="wrap-read pt-8">
      <h1 className="section-title">İletişim</h1>
      <p className="mt-2 max-w-[60ch] text-[clamp(15px,1.05vw,19px)] text-ink/80">Siparişin, ölçü sorun veya iade talebin için bize buradan ulaşabilirsin. Siparişle ilgili yazarken sipariş numaranı eklemen işimizi hızlandırır.</p>

      <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <ul className="grid gap-2 sm:grid-cols-2">
          {rows.map(({ Icon, label, value, href }) => {
            const body = (
              <>
                <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-accent-tint text-accent"><Icon aria-hidden className="size-5" /></span>
                <span className="min-w-0">
                  <span className="block text-[13px] text-muted">{label}</span>
                  <span className="block font-semibold break-words">{value}</span>
                </span>
              </>
            );
            return (
              <li key={label} className={label === "Adres" ? "sm:col-span-2" : ""}>
                {href ? (
                  <a href={href} target={href.startsWith("http") ? "_blank" : undefined} rel="noreferrer" className="flex h-full items-center gap-3 rounded-2xl border border-line bg-white p-4 hover:border-accent">{body}</a>
                ) : (
                  <div className="flex h-full items-center gap-3 rounded-2xl border border-line bg-white p-4">{body}</div>
                )}
              </li>
            );
          })}
          {rows.length === 0 && <li className="rounded-2xl bg-paper p-4 text-muted">İletişim bilgileri yakında eklenecek.</li>}
        </ul>

        <section aria-labelledby="satici" className="rounded-[20px] bg-[#1c1917] p-5 text-white md:p-6">
          <h2 id="satici" className="card-title flex items-center gap-2"><Building2 aria-hidden className="size-6 text-[#e0a93b]" /> Satıcı bilgileri</h2>
          {legal.length > 0 && (
            <dl className="mt-3 divide-y divide-white/10">
              {legal.map(([label, value]) => (
                <div key={label} className="flex flex-wrap justify-between gap-x-4 py-2 text-[15px]">
                  <dt className="text-white/65">{label}</dt>
                  <dd className="font-medium">{value}</dd>
                </div>
              ))}
            </dl>
          )}
          <Link href="/yasal/mesafeli-satis" className="mt-4 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-[#e0a93b] underline">
            <FileText aria-hidden className="size-4" /> Sözleşmeler ve yasal metinler
          </Link>
        </section>
      </div>
    </div>
  );
}
