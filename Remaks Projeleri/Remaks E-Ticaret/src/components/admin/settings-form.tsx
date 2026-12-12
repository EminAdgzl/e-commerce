"use client";

import { Plus, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { deleteRedirectAction, saveRedirectAction, saveSettingsAction } from "@/app/admin/settings-actions";
import { kurusToInput, parseTlToKurus } from "@/lib/money";
import { orderEarnKurus } from "@/lib/points";
import type { SiteSettings } from "@/lib/settings";

function Section({ id, title, hint, children }: { id: string; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 rounded-[20px] border border-line bg-white p-5">
      <h2 className="text-lg font-medium">{title}</h2>
      {hint && <p className="mt-0.5 text-[13px] text-muted">{hint}</p>}
      <div className="mt-3 space-y-2">{children}</div>
    </section>
  );
}

// Sol menüdeki bölüm listesi: uzun sayfada aranan ayara tek tıkla gidilir.
const SECTION_LINKS: [string, string][] = [
  ["kargo", "Kargo ücretleri"],
  ["taksit", "Taksit tablosu"],
  ["havale", "Havale/EFT"],
  ["kargo-firmalari", "Kargo firmaları"],
  ["puan", "Puan ve cüzdan"],
  ["sms", "SMS bildirimleri (Netgsm)"],
  ["reklam", "Reklam ve analiz"],
  ["firma", "Firma bilgileri"],
  ["seo", "Arama motoru (SEO)"],
  ["yonlendirme", "Yönlendirmeler (301)"],
];

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block text-[13px] font-medium">
      {label}
      <span className="mt-1 block font-normal">{children}</span>
    </label>
  );
}

const money = (kurus: number) => kurusToInput(kurus);

export function SettingsForm({ initial, redirects }: { initial: SiteSettings; redirects: { id: number; fromPath: string; toPath: string }[] }) {
  const [form, setForm] = useState(initial);
  const [freeMin, setFreeMin] = useState(money(initial.shipping.freeMinKurus));
  const [overLimit, setOverLimit] = useState(money(initial.shipping.overLimitPerDesiKurus));
  const [rates, setRates] = useState(initial.shipping.rates.map((r) => ({ maxDesi: String(r.maxDesi), price: money(r.priceKurus) })));
  // Puan kademeleri: "üst sınır" boşsa son kademe (üzeri) demektir.
  const [tiers, setTiers] = useState(initial.loyalty.earnTiers.map((t) => ({ upTo: t.upToKurus === null ? "" : money(t.upToKurus), percent: String(t.percent).replace(".", ",") })));
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [redirectError, setRedirectError] = useState<string | null>(null);

  const update = <K extends keyof SiteSettings>(key: K, value: SiteSettings[K]) => setForm((current) => ({ ...current, [key]: value }));

  const save = () => {
    const parsedRates = rates.map((r) => ({ maxDesi: Number(r.maxDesi), priceKurus: parseTlToKurus(r.price) }));
    const freeMinKurus = parseTlToKurus(freeMin);
    const overLimitPerDesiKurus = parseTlToKurus(overLimit);
    if (parsedRates.some((r) => !r.maxDesi || r.priceKurus === null) || freeMinKurus === null || overLimitPerDesiKurus === null) {
      setMessage({ ok: false, text: "Kargo tutarlarını kontrol et. Örnek: 149,90" });
      return;
    }
    const earnTiers = tiers.map((t) => ({ upToKurus: t.upTo.trim() ? parseTlToKurus(t.upTo) : null, percent: Number(t.percent.replace(",", ".")) }));
    if (earnTiers.some((t, i) => (t.upToKurus === null && tiers[i].upTo.trim() !== "") || !Number.isFinite(t.percent) || t.percent < 0 || t.percent > 50)) {
      setMessage({ ok: false, text: "Puan kademelerini kontrol et. Tutar örneği: 999,90; yüzde 0–50 arası." });
      return;
    }
    if (earnTiers.filter((t) => t.upToKurus === null).length > 1) {
      setMessage({ ok: false, text: "Puan kademelerinde yalnızca son satırın üst sınırı boş olabilir." });
      return;
    }
    start(async () => {
      const error = await saveSettingsAction({
        ...form,
        shipping: { freeMinKurus, overLimitPerDesiKurus, rates: parsedRates },
        loyalty: { ...form.loyalty, earnTiers },
      });
      setMessage(error ? { ok: false, text: error } : { ok: true, text: "Ayarlar kaydedildi." });
    });
  };

  return (
    <div className="grid items-start gap-5 pb-20 xl:grid-cols-[220px_minmax(0,1fr)]">
      <nav aria-label="Ayar bölümleri" className="sticky top-24 hidden rounded-[20px] border border-line bg-white p-2 xl:block">
        {SECTION_LINKS.map(([id, title]) => (
          <a key={id} href={`#${id}`} className="flex min-h-10 items-center rounded-xl px-3 text-sm font-medium text-ink/80 hover:bg-paper hover:text-ink">{title}</a>
        ))}
      </nav>
      <div className="min-w-0 max-w-5xl space-y-4">
      <Section id="kargo" title="Kargo ücretleri" hint="Sepetin toplam desisine göre hesaplanır.">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Ücretsiz kargo alt sınırı (TL)"><input value={freeMin} onChange={(e) => setFreeMin(e.target.value)} inputMode="decimal" className="field" /></Field>
          <Field label="Son dilimi aşan her desi (TL)"><input value={overLimit} onChange={(e) => setOverLimit(e.target.value)} inputMode="decimal" className="field" /></Field>
        </div>
        {rates.map((rate, index) => (
          <div key={index} className="flex items-end gap-2">
            <Field label="En fazla desi"><input value={rate.maxDesi} inputMode="numeric" onChange={(e) => setRates(rates.map((r, i) => (i === index ? { ...r, maxDesi: e.target.value } : r)))} className="field" /></Field>
            <Field label="Ücret (TL)"><input value={rate.price} inputMode="decimal" onChange={(e) => setRates(rates.map((r, i) => (i === index ? { ...r, price: e.target.value } : r)))} className="field" /></Field>
            <button type="button" aria-label="Dilimi sil" onClick={() => setRates(rates.filter((_, i) => i !== index))} className="flex size-11 shrink-0 items-center justify-center text-danger"><Trash2 aria-hidden className="size-4" /></button>
          </div>
        ))}
        <button type="button" onClick={() => setRates([...rates, { maxDesi: "", price: "" }])} className="btn btn-ghost !text-[13px]"><Plus aria-hidden className="size-4" /> Dilim ekle</button>
      </Section>

      <Section id="taksit" title="Taksit tablosu" hint="Ürün sayfasında bilgi amaçlı gösterilir. Kesin tutarı ödeme kuruluşu belirler; oranları iyzico sözleşmene göre gir.">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.installments.enabled} onChange={(e) => update("installments", { ...form.installments, enabled: e.target.checked })} className="size-4 accent-brand" />
          Taksit tablosunu göster
        </label>
        {form.installments.rows.map((row, index) => (
          <div key={index} className="flex items-end gap-2">
            <Field label="Taksit"><input value={row.months} inputMode="numeric" onChange={(e) => update("installments", { ...form.installments, rows: form.installments.rows.map((r, i) => (i === index ? { ...r, months: Number(e.target.value) || 0 } : r)) })} className="field" /></Field>
            <Field label="Vade farkı (%)"><input value={row.markupPercent} inputMode="decimal" onChange={(e) => update("installments", { ...form.installments, rows: form.installments.rows.map((r, i) => (i === index ? { ...r, markupPercent: Number(e.target.value.replace(",", ".")) || 0 } : r)) })} className="field" /></Field>
            <button type="button" aria-label="Taksiti sil" onClick={() => update("installments", { ...form.installments, rows: form.installments.rows.filter((_, i) => i !== index) })} className="flex size-11 shrink-0 items-center justify-center text-danger"><Trash2 aria-hidden className="size-4" /></button>
          </div>
        ))}
        <button type="button" onClick={() => update("installments", { ...form.installments, rows: [...form.installments.rows, { months: 2, markupPercent: 0 }] })} className="btn btn-ghost !text-[13px]"><Plus aria-hidden className="size-4" /> Taksit ekle</button>
        <Field label="Tablonun altındaki not"><input value={form.installments.note} onChange={(e) => update("installments", { ...form.installments, note: e.target.value })} className="field" /></Field>
      </Section>

      <Section id="havale" title="Havale/EFT" hint="Müşteri siparişi verir, IBAN'a öder; ödeme gelince sipariş ekranından onaylarsın.">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.bankTransfer.enabled} onChange={(e) => update("bankTransfer", { ...form.bankTransfer, enabled: e.target.checked })} className="size-4 accent-brand" />
          Havale/EFT ile ödemeyi aç
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Ödeme süresi (saat)"><input value={form.bankTransfer.expiryHours} inputMode="numeric" onChange={(e) => update("bankTransfer", { ...form.bankTransfer, expiryHours: Number(e.target.value) || 1 })} className="field max-w-40" /></Field>
          <Field label="Havale/EFT indirimi (%)"><input value={form.bankTransfer.discountPercent} inputMode="decimal" onChange={(e) => update("bankTransfer", { ...form.bankTransfer, discountPercent: Math.min(50, Math.max(0, Number(e.target.value.replace(",", ".")) || 0)) })} className="field price max-w-40" /></Field>
        </div>
        <p className="text-[13px] text-muted">İndirim sıfırdan büyükse ürün sayfasında yeşil &quot;Havale/EFT fiyatı&quot; görünür ve havale seçen müşterinin sepetinden düşülür.</p>
        {form.bankTransfer.accounts.map((account, index) => (
          <div key={index} className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_1.5fr_auto]">
            {(["bank", "holder", "iban"] as const).map((key) => (
              <Field key={key} label={{ bank: "Banka", holder: "Hesap sahibi", iban: "IBAN" }[key]}>
                <input value={account[key]} onChange={(e) => update("bankTransfer", { ...form.bankTransfer, accounts: form.bankTransfer.accounts.map((a, i) => (i === index ? { ...a, [key]: e.target.value } : a)) })} className="field" />
              </Field>
            ))}
            <button type="button" aria-label="Hesabı sil" onClick={() => update("bankTransfer", { ...form.bankTransfer, accounts: form.bankTransfer.accounts.filter((_, i) => i !== index) })} className="flex size-11 items-center justify-center text-danger"><Trash2 aria-hidden className="size-4" /></button>
          </div>
        ))}
        <button type="button" onClick={() => update("bankTransfer", { ...form.bankTransfer, accounts: [...form.bankTransfer.accounts, { bank: "", holder: "", iban: "" }] })} className="btn btn-ghost !text-[13px]"><Plus aria-hidden className="size-4" /> Hesap ekle</button>
      </Section>

      <Section id="kargo-firmalari" title="Kargo firmaları" hint="Takip bağlantısına {kod} yaz, müşterinin takip numarası oraya gelir. Örnek: https://firma.com/takip?no={kod}. Boşsa müşteri yalnızca numarayı görür.">
        {form.carriers.map((carrier, index) => (
          <div key={index} className="grid items-end gap-2 sm:grid-cols-[1fr_2fr_auto]">
            <Field label="Firma"><input value={carrier.name} onChange={(e) => update("carriers", form.carriers.map((c, i) => (i === index ? { ...c, name: e.target.value } : c)))} className="field" /></Field>
            <Field label="Takip bağlantısı"><input value={carrier.trackingUrl} onChange={(e) => update("carriers", form.carriers.map((c, i) => (i === index ? { ...c, trackingUrl: e.target.value } : c)))} className="field" /></Field>
            <button type="button" aria-label="Firmayı sil" onClick={() => update("carriers", form.carriers.filter((_, i) => i !== index))} className="flex size-11 items-center justify-center text-danger"><Trash2 aria-hidden className="size-4" /></button>
          </div>
        ))}
        <button type="button" onClick={() => update("carriers", [...form.carriers, { name: "", trackingUrl: "" }])} className="btn btn-ghost !text-[13px]"><Plus aria-hidden className="size-4" /> Firma ekle</button>
      </Section>

      <Section id="puan" title="Puan ve cüzdan" hint="1 puan = 1 TL. Müşteri puanını sepette indirim olarak kullanır. Sipariş puanları sipariş teslim edildiğinde yüklenir; iptal edilen siparişe verilmez.">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.loyalty.enabled} onChange={(e) => update("loyalty", { ...form.loyalty, enabled: e.target.checked })} className="size-4 accent-brand" />
          Puan sistemini aç
        </label>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Field label="Üye olana (puan)"><input value={form.loyalty.signupPoints} inputMode="numeric" onChange={(e) => update("loyalty", { ...form.loyalty, signupPoints: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} className="field price" /></Field>
          <Field label="İlk alışverişe ek (puan)"><input value={form.loyalty.firstOrderPoints} inputMode="numeric" onChange={(e) => update("loyalty", { ...form.loyalty, firstOrderPoints: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} className="field price" /></Field>
          <Field label="Her alışverişte sabit (puan)"><input value={form.loyalty.perOrderPoints} inputMode="numeric" onChange={(e) => update("loyalty", { ...form.loyalty, perOrderPoints: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} className="field price" /></Field>
        </div>
        <div className="space-y-2 rounded-2xl bg-paper p-3">
          <p className="text-sm font-semibold">Ödüller</p>
          <p className="text-[13px] text-muted">Yorum ve davet ödülü kalıcı RemiPara'dır. Doğum günü hediyesi 7 gün geçerlidir. Davet ödülü, davetle gelenin ilk siparişi teslim edilince ikisine de yüklenir. 0 yazarsan o ödül verilmez.</p>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <Field label="Onaylanan yorum (RemiPara)"><input value={form.loyalty.reviewPoints} inputMode="numeric" onChange={(e) => update("loyalty", { ...form.loyalty, reviewPoints: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} className="field price" /></Field>
            <Field label="Fotoğraflı yoruma ek"><input value={form.loyalty.reviewPhotoPoints} inputMode="numeric" onChange={(e) => update("loyalty", { ...form.loyalty, reviewPhotoPoints: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} className="field price" /></Field>
            <Field label="Davet eden kazanır"><input value={form.loyalty.referralPoints} inputMode="numeric" onChange={(e) => update("loyalty", { ...form.loyalty, referralPoints: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} className="field price" /></Field>
            <Field label="Davetle gelen kazanır"><input value={form.loyalty.referralFriendPoints} inputMode="numeric" onChange={(e) => update("loyalty", { ...form.loyalty, referralFriendPoints: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} className="field price" /></Field>
            <Field label="Hediye kartı yükleme bonusu (%)"><input value={form.loyalty.giftCardBonusPercent} inputMode="decimal" onChange={(e) => update("loyalty", { ...form.loyalty, giftCardBonusPercent: Math.min(20, Math.max(0, Number(e.target.value.replace(",", ".")) || 0)) })} className="field price" /></Field>
            <Field label="Doğum günü hediyesi (7 gün)"><input value={form.loyalty.birthdayPoints} inputMode="numeric" onChange={(e) => update("loyalty", { ...form.loyalty, birthdayPoints: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} className="field price" /></Field>
          </div>
        </div>
        <div className="space-y-2 rounded-2xl bg-paper p-3">
          <p className="text-sm font-semibold">Sepet tutarına göre puan oranı</p>
          <p className="text-[13px] text-muted">Siparişin ürün tutarı (kargo hariç) hangi aralıktaysa o yüzde tutarın tamamına uygulanır. Son satırın üst sınırını boş bırak: &quot;ve üzeri&quot; demektir.</p>
          {tiers.map((tier, index) => (
            <div key={index} className="flex items-end gap-2">
              <Field label="Bu tutara kadar (TL)">
                <input value={tier.upTo} placeholder="ve üzeri" inputMode="decimal" onChange={(e) => setTiers(tiers.map((t, i) => (i === index ? { ...t, upTo: e.target.value } : t)))} className="field price" />
              </Field>
              <Field label="Puan (%)">
                <input value={tier.percent} inputMode="decimal" onChange={(e) => setTiers(tiers.map((t, i) => (i === index ? { ...t, percent: e.target.value } : t)))} className="field price" />
              </Field>
              <button type="button" aria-label="Kademeyi sil" onClick={() => setTiers(tiers.filter((_, i) => i !== index))} className="flex size-11 shrink-0 items-center justify-center text-danger"><Trash2 aria-hidden className="size-4" /></button>
            </div>
          ))}
          {tiers.length < 8 && (
            <button type="button" onClick={() => setTiers([...tiers, { upTo: "", percent: "1" }])} className="btn btn-ghost !text-[13px]"><Plus aria-hidden className="size-4" /> Kademe ekle</button>
          )}
        </div>
        <p className="text-[13px] text-muted">
          Örnek: 2.000 TL&apos;lik ilk siparişte {form.loyalty.firstOrderPoints + orderEarnKurus(200_000, { ...form.loyalty, earnTiers: tiers.map((t) => ({ upToKurus: t.upTo.trim() ? (parseTlToKurus(t.upTo) ?? 0) : null, percent: Number(t.percent.replace(",", ".")) || 0 })) }) / 100} puan kazanır, bu da sonraki alışverişte aynı tutarda TL indirim demek. Sıfır yazdığın kalem verilmez.
        </p>
      </Section>

      <Section id="sms" title="SMS bildirimleri (Netgsm)" hint="Müşterinin sipariş telefonuna bilgilendirme SMS'i gider. Netgsm abone numarası, API alt kullanıcı şifresi ve onaylı mesaj başlığı .env.local dosyasına yazılır (NETGSM_USERCODE, NETGSM_PASSWORD, NETGSM_HEADER). Bilgilendirme mesajı olduğu için İYS izni gerekmez.">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.sms.enabled} onChange={(e) => update("sms", { ...form.sms, enabled: e.target.checked })} className="size-4 accent-brand" />
          SMS bildirimlerini aç
        </label>
        <div className="grid gap-2 sm:grid-cols-3">
          {(
            [
              ["shipped", "Kargoya verildi (takip no ve bağlantı)"],
              ["outForDelivery", "Dağıtıma çıktı (Basit Kargo'dan)"],
              ["delivered", "Teslim edildi (yorum hatırlatmasıyla)"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-start gap-2 rounded-xl bg-paper p-2.5 text-sm">
              <input type="checkbox" disabled={!form.sms.enabled} checked={form.sms[key]} onChange={(e) => update("sms", { ...form.sms, [key]: e.target.checked })} className="mt-0.5 size-4 accent-brand" />
              {label}
            </label>
          ))}
        </div>
      </Section>

      <Section id="reklam" title="Reklam ve analiz" hint="Kimlikleri yazınca Google Analytics ve Meta Pixel, çerez izni veren ziyaretçilerde çalışır: ürün görüntüleme, sepete ekleme, ödemeye geçiş ve satın alma olayları gider. Boş bırakırsan hiçbir takip kodu yüklenmez.">
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Google Analytics 4 kimliği (G-XXXXXXX)"><input value={form.tracking.ga4Id} onChange={(e) => update("tracking", { ...form.tracking, ga4Id: e.target.value.trim().toUpperCase() })} placeholder="G-..." className="field price" /></Field>
          <Field label="Meta Pixel kimliği (yalnızca rakam)"><input value={form.tracking.metaPixelId} inputMode="numeric" onChange={(e) => update("tracking", { ...form.tracking, metaPixelId: e.target.value.replace(/\D/g, "") })} className="field price" /></Field>
        </div>
        <div className="space-y-1.5 rounded-2xl bg-paper p-3 text-sm">
          <p className="font-semibold">Ürün kataloğu adresleri</p>
          <p className="text-[13px] text-muted">Google Merchant Center &gt; Ürünler &gt; Feed ekle &gt; &quot;Planlanmış getirme&quot;; Meta Commerce Manager &gt; Katalog &gt; Veri kaynağı &gt; &quot;Planlanmış besleme&quot; adımlarında bu adresleri yapıştır. Her renk/ölçü ayrı ürün olarak, saatte bir güncellenir.</p>
          {[
            { label: "Google", path: "/feeds/google.xml" },
            { label: "Meta (Facebook/Instagram)", path: "/feeds/meta.xml" },
          ].map((feed) => (
            <p key={feed.path} className="flex flex-wrap items-center gap-2">
              <span className="w-44 shrink-0 text-muted">{feed.label}</span>
              <code suppressHydrationWarning className="rounded-lg bg-white px-2 py-1 text-[13px]">{typeof window === "undefined" ? feed.path : `${window.location.origin}${feed.path}`}</code>
              <a href={feed.path} target="_blank" rel="noreferrer" className="text-[13px] font-medium underline">Aç</a>
            </p>
          ))}
        </div>
      </Section>

      <Section id="firma" title="Firma bilgileri" hint="Sözleşmelerde, İletişim sayfasında ve sayfa altında görünür. iyzico ve PayTR başvurusunda yazdığın unvanla birebir aynı olmalı.">
        <div className="grid gap-3 md:grid-cols-2">
          {(
            [
              ["legalName", "Ticari unvan (şahıs şirketinde ad soyad)"],
              ["address", "Açık adres"],
              ["phone", "Telefon"],
              ["email", "E-posta"],
              ["kep", "KEP adresi"],
              ["taxOffice", "Vergi dairesi"],
              ["taxNumber", "Vergi / TC kimlik numarası"],
              ["mersis", "MERSİS numarası (varsa)"],
              ["workingHours", "Çalışma saatleri"],
            ] as const
          ).map(([key, label]) => (
            <Field key={key} label={label}>
              <input value={form.company[key]} onChange={(e) => update("company", { ...form.company, [key]: e.target.value })} className="field" />
            </Field>
          ))}
        </div>
      </Section>

      <Section id="seo" title="Arama motoru (SEO)">
        <Field label="Site başlığı"><input value={form.seo.siteTitle} onChange={(e) => update("seo", { ...form.seo, siteTitle: e.target.value })} className="field" /></Field>
        <Field label="Site açıklaması"><input value={form.seo.siteDescription} onChange={(e) => update("seo", { ...form.seo, siteDescription: e.target.value })} className="field" /></Field>
      </Section>

      <Section id="yonlendirme" title="Yönlendirmeler (301)" hint="Eski site adresleri arama sıralamasını kaybetmesin diye yeni adrese gider.">
        <ul className="divide-y divide-line text-sm">
          {redirects.map((redirect) => (
            <li key={redirect.id} className="flex items-center justify-between gap-3 py-1.5">
              <span className="min-w-0 break-all">{redirect.fromPath} → {redirect.toPath}</span>
              <button type="button" onClick={() => void deleteRedirectAction(redirect.id)} className="shrink-0 text-danger underline">Sil</button>
            </li>
          ))}
        </ul>
        <div className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <Field label="Eski adres"><input value={from} onChange={(e) => setFrom(e.target.value)} placeholder="/eski-urun" className="field" /></Field>
          <Field label="Yeni adres"><input value={to} onChange={(e) => setTo(e.target.value)} placeholder="/urun/yeni-urun" className="field" /></Field>
          <button
            type="button"
            onClick={() =>
              start(async () => {
                const error = await saveRedirectAction(from, to);
                setRedirectError(error);
                if (!error) {
                  setFrom("");
                  setTo("");
                }
              })
            }
            className="btn btn-ghost"
          >
            Ekle
          </button>
        </div>
        {redirectError && <p role="alert" className="text-sm font-medium text-danger">{redirectError}</p>}
      </Section>
      </div>

      <div className="fixed right-0 bottom-0 left-0 z-20 flex items-center justify-end gap-4 border-t border-line bg-white px-4 py-3 lg:left-[264px]">
        {message && <p role={message.ok ? "status" : "alert"} className={`flex-1 text-sm font-medium ${message.ok ? "text-stock" : "text-danger"}`}>{message.text}</p>}
        <button type="button" disabled={pending} onClick={save} className="btn btn-primary">{pending ? "Kaydediliyor" : "Ayarları kaydet"}</button>
      </div>
    </div>
  );
}
