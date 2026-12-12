"use client";

import { ArrowDown, ArrowUp, ExternalLink, Gift, Image as ImageIcon, ImagePlus, LayoutGrid, LogOut, Megaphone, MessageCircle, PanelTop, Plus, ShieldCheck, Trash2, type LucideIcon } from "lucide-react";
import { useState, useTransition } from "react";
import { saveStorefrontAction } from "@/app/admin/storefront-actions";
import { imageUrl } from "@/lib/media-url";
import type { Storefront, StoreBanner } from "@/lib/storefront";
import { BANNER_TONES, INFO_ICONS } from "@/lib/storefront-shared";
import { ART_KINDS } from "../furniture-art";
import { WheelEditor, type WheelStat } from "./wheel-editor";

const ICON_LABEL: Record<(typeof INFO_ICONS)[number], string> = {
  truck: "Kargo",
  factory: "Üretim",
  package: "Paket",
  shield: "Güvenlik",
  undo: "İade",
  card: "Kart",
  phone: "Telefon",
};

const SECTION_LABELS: { key: keyof Storefront["sections"]; label: string }[] = [
  { key: "serit", label: "Kayan kategori şeridi" },
  { key: "duvar", label: "Duvarını kur" },
  { key: "kartela", label: "Renk kartelası" },
  { key: "kutu", label: "Kutudan çıkar, kendin kur (raf)" },
  { key: "bosluk", label: "Boşluk ölçer ve bütçe" },
  { key: "bulucu", label: "3 soruda mobilya bul" },
  { key: "maskot", label: "Maskot Remi (tüm sayfalarda)" },
];

// Sayfanın bölümleri: soldaki içindekiler bunlardan oluşur, tıklayınca bölüme kayar.
const SECTIONS: { id: string; title: string; Icon: LucideIcon }[] = [
  { id: "duyuru", title: "Duyuru şeridi", Icon: Megaphone },
  { id: "ana-gorsel", title: "Ana görsel", Icon: PanelTop },
  { id: "bannerlar", title: "Bannerlar", Icon: ImageIcon },
  { id: "bilgi", title: "Bilgi kutuları", Icon: ShieldCheck },
  { id: "bolumler", title: "Ana sayfa bölümleri", Icon: LayoutGrid },
  { id: "whatsapp", title: "WhatsApp", Icon: MessageCircle },
  { id: "cikis", title: "Çıkış teklifi", Icon: LogOut },
  { id: "cark", title: "Ödül çarkı", Icon: Gift },
];

function Card({ id, title, hint, children }: { id: string; title: string; hint?: string; children: React.ReactNode }) {
  const Icon = SECTIONS.find((section) => section.id === id)?.Icon ?? LayoutGrid;
  return (
    <section id={id} className="scroll-mt-24 rounded-[20px] border border-line bg-white p-4 md:p-6">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent-tint text-accent"><Icon aria-hidden className="size-5" /></span>
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">{title}</h2>
          {hint && <p className="mt-0.5 max-w-[75ch] text-sm text-muted">{hint}</p>}
        </div>
      </div>
      <div className="mt-4 space-y-3">{children}</div>
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block text-sm font-medium">
      {label}
      <span className="mt-1 block font-normal">{children}</span>
    </label>
  );
}

export function ImagePicker({ value, onChange, label }: { value: string | null; onChange: (path: string | null) => void; label: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.append("dosya", file);
    try {
      const response = await fetch("/api/admin/gorsel", { method: "POST", body: form });
      const data = (await response.json()) as { paths?: string[]; error?: string };
      if (!response.ok || !data.paths?.[0]) setError(data.error ?? "Görsel yüklenemedi.");
      else onChange(data.paths[0]);
    } catch {
      setError("Görsel yüklenemedi. Bağlantını kontrol et.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="text-sm">
      <p className="font-medium">{label}</p>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        {value && (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={imageUrl(value, true)} alt="" className="h-14 w-24 rounded-lg object-cover" />
            <button type="button" onClick={() => onChange(null)} className="btn btn-ghost !min-h-10">Görseli kaldır</button>
          </>
        )}
        <label className={`btn btn-ghost !min-h-10 cursor-pointer ${busy ? "opacity-60" : ""}`}>
          <ImagePlus aria-hidden className="size-4" />
          {busy ? "Yükleniyor" : value ? "Değiştir" : "Görsel yükle"}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void upload(file);
            }}
          />
        </label>
      </div>
      {error && <p role="alert" className="mt-1 text-danger">{error}</p>}
    </div>
  );
}

function move<T>(list: T[], index: number, delta: number) {
  const next = [...list];
  const target = index + delta;
  if (target < 0 || target >= next.length) return list;
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

function RowTools({ index, count, onMove, onRemove, label }: { index: number; count: number; onMove: (delta: number) => void; onRemove: () => void; label: string }) {
  return (
    <div className="flex items-center gap-1">
      <button type="button" disabled={index === 0} aria-label={`${label} yukarı al`} onClick={() => onMove(-1)} className="flex size-10 items-center justify-center rounded-full hover:bg-paper disabled:opacity-30"><ArrowUp aria-hidden className="size-4" /></button>
      <button type="button" disabled={index === count - 1} aria-label={`${label} aşağı al`} onClick={() => onMove(1)} className="flex size-10 items-center justify-center rounded-full hover:bg-paper disabled:opacity-30"><ArrowDown aria-hidden className="size-4" /></button>
      <button type="button" aria-label={`${label} sil`} onClick={onRemove} className="flex size-10 items-center justify-center rounded-full text-danger hover:bg-paper"><Trash2 aria-hidden className="size-4" /></button>
    </div>
  );
}

export function StorefrontForm({ initial, wheelStats = [] }: { initial: Storefront; wheelStats?: WheelStat[] }) {
  const [value, setValue] = useState(initial);
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const patch = (next: Partial<Storefront>) => setValue((current) => ({ ...current, ...next }));
  const patchBanner = (index: number, next: Partial<StoreBanner>) =>
    patch({ banners: value.banners.map((banner, i) => (i === index ? { ...banner, ...next } : banner)) });

  return (
    <form
      className="grid items-start gap-5 pb-24 xl:grid-cols-[220px_minmax(0,1fr)]"
      onSubmit={(event) => {
        event.preventDefault();
        setMessage(null);
        start(async () => {
          const error = await saveStorefrontAction(value);
          setMessage(error ? { ok: false, text: error } : { ok: true, text: "Vitrin kaydedildi." });
        });
      }}
    >
      <nav aria-label="Vitrin bölümleri" className="sticky top-24 hidden rounded-[20px] border border-line bg-white p-2 xl:block">
        {SECTIONS.map(({ id, title, Icon }) => (
          <a key={id} href={`#${id}`} className="flex min-h-10 items-center gap-2.5 rounded-xl px-3 text-sm font-medium text-ink/80 hover:bg-paper hover:text-ink">
            <Icon aria-hidden className="size-4 text-muted" /> {title}
          </a>
        ))}
        <a href="/" target="_blank" rel="noreferrer" className="mt-1 flex min-h-10 items-center gap-2.5 rounded-xl border-t border-line px-3 pt-1 text-sm font-medium text-accent hover:bg-paper">
          <ExternalLink aria-hidden className="size-4" /> Siteyi aç
        </a>
      </nav>

      <div className="min-w-0 space-y-4">
      <Card id="duyuru" title="Üst duyuru şeridi" hint="Metinde {kargo} yazarsan ücretsiz kargo tutarı, {taksit} yazarsan vade farksız taksit Ayarlar'dan otomatik gelir.">
        {value.announcements.map((item, index) => (
          <div key={index} className="grid gap-2 border-b border-line pb-3 md:grid-cols-[1fr_180px_auto]">
            <Field label="Duyuru">
              <input className="field" value={item.text} onChange={(event) => patch({ announcements: value.announcements.map((a, i) => (i === index ? { ...a, text: event.target.value } : a)) })} />
            </Field>
            <Field label="Bağlantı">
              <input className="field" value={item.href} placeholder="/arama" onChange={(event) => patch({ announcements: value.announcements.map((a, i) => (i === index ? { ...a, href: event.target.value } : a)) })} />
            </Field>
            <div className="self-end">
              <RowTools index={index} count={value.announcements.length} label="Duyuruyu" onMove={(delta) => patch({ announcements: move(value.announcements, index, delta) })} onRemove={() => patch({ announcements: value.announcements.filter((_, i) => i !== index) })} />
            </div>
          </div>
        ))}
        {value.announcements.length < 5 && (
          <button type="button" onClick={() => patch({ announcements: [...value.announcements, { text: "", href: "" }] })} className="btn btn-ghost"><Plus aria-hidden className="size-4" /> Duyuru ekle</button>
        )}
      </Card>

      <Card id="ana-gorsel" title="Ana görsel" hint="Boş bırakırsan fotoğrafı olan en çok satan 3 ürün buraya kendiliğinden gelir. 3 fotoğraflı ürün yoksa oda çizimi görünür. Görsel yüklersen hepsinin yerine o geçer.">

        <Field label="Başlık">
          <input className="field" value={value.hero.title} maxLength={70} onChange={(event) => patch({ hero: { ...value.hero, title: event.target.value } })} />
        </Field>
        <Field label="Metin">
          <textarea className="field" rows={2} value={value.hero.text} maxLength={180} onChange={(event) => patch({ hero: { ...value.hero, text: event.target.value } })} />
        </Field>
        <ImagePicker label="Arka plan görseli (yatay, en az 1600 piksel genişlik)" value={value.hero.imagePath} onChange={(imagePath) => patch({ hero: { ...value.hero, imagePath } })} />
      </Card>

      <Card id="bannerlar" title="Bannerlar" hint="Ana görselin yanında en fazla 2 banner görünür. Sayfa ortasındakiler geniş görünür.">
        {value.banners.map((banner, index) => (
          <fieldset key={banner.id} className="space-y-3 rounded-2xl bg-paper p-3">
            <legend className="sr-only">{banner.title || "Yeni banner"}</legend>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex min-h-10 items-center gap-2 text-sm font-medium">
                <input type="checkbox" checked={banner.isActive} onChange={(event) => patchBanner(index, { isActive: event.target.checked })} className="size-[18px] accent-brand" />
                Yayında
              </label>
              <RowTools index={index} count={value.banners.length} label="Bannerı" onMove={(delta) => patch({ banners: move(value.banners, index, delta) })} onRemove={() => patch({ banners: value.banners.filter((_, i) => i !== index) })} />
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Başlık"><input className="field" value={banner.title} maxLength={90} onChange={(event) => patchBanner(index, { title: event.target.value })} /></Field>
              <Field label="Metin"><input className="field" value={banner.text} maxLength={180} onChange={(event) => patchBanner(index, { text: event.target.value })} /></Field>
              <Field label="Düğme yazısı"><input className="field" value={banner.buttonLabel} maxLength={40} onChange={(event) => patchBanner(index, { buttonLabel: event.target.value })} /></Field>
              <Field label="Bağlantı"><input className="field" value={banner.href} placeholder="/arama?indirim=1" onChange={(event) => patchBanner(index, { href: event.target.value })} /></Field>
              <Field label="Yeri">
                <select className="field" value={banner.placement} onChange={(event) => patchBanner(index, { placement: event.target.value as StoreBanner["placement"] })}>
                  <option value="yan">Ana görselin yanı</option>
                  <option value="orta">Sayfa ortası, geniş</option>
                </select>
              </Field>
              <Field label="Renk">
                <select className="field" value={banner.tone} onChange={(event) => patchBanner(index, { tone: event.target.value as StoreBanner["tone"] })}>
                  {Object.entries(BANNER_TONES).map(([key, tone]) => <option key={key} value={key}>{tone.label}</option>)}
                </select>
              </Field>
              <Field label="Çizim (görsel yoksa)">
                <select className="field" value={banner.artKind} onChange={(event) => patchBanner(index, { artKind: event.target.value })}>
                  <option value="">Çizim yok</option>
                  {Object.entries(ART_KINDS).map(([key, kind]) => <option key={key} value={key}>{kind.label}</option>)}
                </select>
              </Field>
              <Field label="Bitiş tarihi (boşsa süresiz)"><input type="date" className="field" value={banner.endsOn} onChange={(event) => patchBanner(index, { endsOn: event.target.value })} /></Field>
            </div>
            <ImagePicker label="Banner görseli" value={banner.imagePath} onChange={(imagePath) => patchBanner(index, { imagePath })} />
          </fieldset>
        ))}
        {value.banners.length < 8 && (
          <button
            type="button"
            onClick={() => patch({ banners: [...value.banners, { id: crypto.randomUUID().slice(0, 12), isActive: true, placement: "orta", title: "", text: "", buttonLabel: "İncele", href: "/arama", tone: "tas", imagePath: null, artKind: "cabinet", endsOn: "" }] })}
            className="btn btn-ghost"
          >
            <Plus aria-hidden className="size-4" /> Banner ekle
          </button>
        )}
      </Card>

      <Card id="bilgi" title="Bilgi kutuları" hint="Ana görselin altındaki güven şeridi. En fazla 4 kutu. Sadece gerçekten verdiğin sözleri yaz.">
        {value.infoBoxes.map((box, index) => (
          <div key={index} className="grid gap-2 border-b border-line pb-3 md:grid-cols-[120px_1fr_1fr_auto]">
            <Field label="Simge">
              <select className="field" value={box.icon} onChange={(event) => patch({ infoBoxes: value.infoBoxes.map((b, i) => (i === index ? { ...b, icon: event.target.value as typeof box.icon } : b)) })}>
                {INFO_ICONS.map((icon) => <option key={icon} value={icon}>{ICON_LABEL[icon]}</option>)}
              </select>
            </Field>
            <Field label="Başlık"><input className="field" value={box.title} maxLength={50} onChange={(event) => patch({ infoBoxes: value.infoBoxes.map((b, i) => (i === index ? { ...b, title: event.target.value } : b)) })} /></Field>
            <Field label="Metin"><input className="field" value={box.text} maxLength={110} onChange={(event) => patch({ infoBoxes: value.infoBoxes.map((b, i) => (i === index ? { ...b, text: event.target.value } : b)) })} /></Field>
            <div className="self-end">
              <RowTools index={index} count={value.infoBoxes.length} label="Kutuyu" onMove={(delta) => patch({ infoBoxes: move(value.infoBoxes, index, delta) })} onRemove={() => patch({ infoBoxes: value.infoBoxes.filter((_, i) => i !== index) })} />
            </div>
          </div>
        ))}
        {value.infoBoxes.length < 4 && (
          <button type="button" onClick={() => patch({ infoBoxes: [...value.infoBoxes, { icon: "truck", title: "", text: "" }] })} className="btn btn-ghost"><Plus aria-hidden className="size-4" /> Kutu ekle</button>
        )}
      </Card>

      <Card id="bolumler" title="Ana sayfa özel bölümleri" hint="Kapattığın bölüm ana sayfada görünmez. Ürün listeleri ve bannerlar bundan etkilenmez.">
        <div className="grid gap-1 sm:grid-cols-2">
          {SECTION_LABELS.map(({ key, label }) => (
            <label key={key} className="flex min-h-10 items-center gap-2 text-sm font-medium">
              <input type="checkbox" checked={value.sections[key]} onChange={(event) => patch({ sections: { ...value.sections, [key]: event.target.checked } })} className="size-[18px] accent-brand" />
              {label}
            </label>
          ))}
        </div>
      </Card>

      <Card id="whatsapp" title="WhatsApp" hint="Numara yazarsan sitede WhatsApp düğmesi çıkar. Boş bırakırsan görünmez.">
        <Field label="Numara">
          <input className="field max-w-xs" inputMode="numeric" value={value.whatsapp} placeholder="905xxxxxxxxx" onChange={(event) => patch({ whatsapp: event.target.value.replace(/\D/g, "") })} />
        </Field>
      </Card>

      <Card id="cikis" title="Çıkış teklifi" hint="Masaüstünde müşteri sayfadan çıkmaya yönelince oturumda bir kez gösterilir. Kapalıyken yalnızca sepeti dolu olana sepetini hatırlatır.">
        <label className="flex min-h-10 items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={value.exitOffer.enabled} onChange={(event) => patch({ exitOffer: { ...value.exitOffer, enabled: event.target.checked } })} className="size-[18px] accent-brand" />
          Kupon teklifini göster
        </label>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Başlık"><input className="field" value={value.exitOffer.title} maxLength={70} onChange={(event) => patch({ exitOffer: { ...value.exitOffer, title: event.target.value } })} /></Field>
          <Field label="Kupon kodu"><input className="field uppercase" value={value.exitOffer.couponCode} maxLength={40} onChange={(event) => patch({ exitOffer: { ...value.exitOffer, couponCode: event.target.value } })} /></Field>
        </div>
        <Field label="Metin"><input className="field" value={value.exitOffer.text} maxLength={160} onChange={(event) => patch({ exitOffer: { ...value.exitOffer, text: event.target.value } })} /></Field>
      </Card>

      <Card id="cark" title="Ödül çarkı" hint="Üye müşteri günde bir kez çevirir, kişiye özel tek kullanımlık kupon kazanır. Oranlar müşteriye açıkça gösterilir. Kimin ne kazandığı Kampanyalar > Çark sonuçları sayfasında.">
        <WheelEditor value={value.wheel} onChange={(wheel) => patch({ wheel })} stats={wheelStats} />
        <a href="/admin/kampanyalar/cark" className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-accent underline">Çark sonuçlarını gör</a>
      </Card>

      <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-white/95 p-3 shadow-lg shadow-black/5 backdrop-blur">
        <button type="submit" disabled={pending} className="btn btn-primary min-h-11 px-6">{pending ? "Kaydediliyor" : "Vitrini kaydet"}</button>
        {message ? (
          <p role={message.ok ? "status" : "alert"} className={`text-[15px] font-medium ${message.ok ? "text-stock" : "text-danger"}`}>{message.text}</p>
        ) : (
          <p className="text-[13px] text-muted">Değişiklikler kaydedince sitede hemen görünür.</p>
        )}
      </div>
      </div>
    </form>
  );
}
