"use client";

import { Ban, ExternalLink, Loader2, Printer, RefreshCw, Truck } from "lucide-react";
import { useState, useTransition } from "react";
import { cancelShipmentAction, createShipmentAction, saveProductBoxesAction, shipmentQuotesAction, syncShipmentAction } from "@/app/admin/shipment-actions";
import { formatTry } from "@/lib/money";
// Panel > Siparişler > sipariş sayfasının en üstünde görünür.

type Missing = { productId: number; name: string };

/** Kolisi tanımlı olmayan ürün için tek koli ölçüsü girişi; ürüne kaydedilir. */
function BoxForm({ item, onSaved }: { item: Missing; onSaved: () => void }) {
  const [box, setBox] = useState({ w: "", d: "", h: "", kg: "" });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const n = (value: string) => Number(value.replace(",", "."));
  const valid = [box.w, box.d, box.h, box.kg].every((value) => value.trim() !== "" && n(value) > 0);
  const field = (key: keyof typeof box, label: string) => (
    <label className="block text-[12px] font-medium">
      {label}
      <input inputMode="decimal" value={box[key]} onChange={(e) => setBox({ ...box, [key]: e.target.value })} className="field price mt-0.5 !min-h-10 font-normal" />
    </label>
  );
  return (
    <div className="rounded-xl border border-line p-3">
      <p className="text-sm font-medium">{item.name}</p>
      <div className="mt-2 grid grid-cols-4 gap-1.5">
        {field("w", "En cm")}
        {field("d", "Boy cm")}
        {field("h", "Yük. cm")}
        {field("kg", "Ağırlık kg")}
      </div>
      {error && <p role="alert" className="mt-1.5 text-[13px] text-danger">{error}</p>}
      <button
        type="button"
        disabled={pending || !valid}
        onClick={() =>
          start(async () => {
            setError(null);
            const result = await saveProductBoxesAction(item.productId, [
              { widthCm: Math.round(n(box.w)), depthCm: Math.round(n(box.d)), heightCm: Math.round(n(box.h)), weightGrams: Math.round(n(box.kg) * 1000) },
            ]);
            if (result) setError(result);
            else onSaved();
          })
        }
        className="btn btn-ghost mt-2 min-h-10 w-full text-sm"
      >
        {pending ? "Kaydediliyor" : valid ? "Koliyi kaydet" : "Dört ölçüyü de yaz"}
      </button>
      <p className="mt-1 text-[12px] text-muted">Birden çok kolisi varsa ürün sayfasındaki Koliler bölümünden ekle.</p>
    </div>
  );
}

type Quote = { handlerCode: string; name: string; logo: string | null; priceKurus: number; days: number | null; disabled: boolean };

export type PanelShipment = {
  id: number;
  barcode: string | null;
  handlerName: string | null;
  trackingCode: string | null;
  status: string;
  statusLabel: string;
  lastState: string | null;
  priceKurus: number | null;
  desi: number | null;
  trackingUrl: string | null;
  canCancel: boolean;
  syncedAt: string | null;
};

/**
 * Siparişin kargo bölümü. Gönderi yoksa: Basit Kargo'dan firmaların fiyatı alınır, biri seçilip barkod açılır.
 * Gönderi varsa: barkod, takip no, durum, etiket yazdırma, durumu yenileme ve (şubeye verilmemişse) iptal.
 */
export function ShipmentPanel({ orderId, canShip, configured, shipment }: { orderId: number; canShip: boolean; configured: boolean; shipment: PanelShipment | null }) {
  const [quotes, setQuotes] = useState<Quote[] | null>(null);
  const [missing, setMissing] = useState<Missing[]>([]);
  const [basis, setBasis] = useState<{ packageCount?: number; desi?: number | null; inCity?: boolean } | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const fetchQuotes = () =>
    start(async () => {
      const result = await shipmentQuotesAction(orderId);
      setQuotes(result.quotes);
      setMissing(result.missingProducts ?? []);
      setBasis("packageCount" in result ? { packageCount: result.packageCount, desi: result.desi, inCity: result.inCity } : null);
      setChosen(result.quotes.find((q) => !q.disabled)?.handlerCode ?? null);
      setMessage(result.error ? { ok: false, text: result.error } : null);
    });

  // Koli kaydedilince listeden düşer; hepsi bitince fiyatlar kendiliğinden yeniden alınır.
  const boxSaved = (productId: number) => {
    const left = missing.filter((m) => m.productId !== productId);
    setMissing(left);
    if (left.length === 0) {
      setMessage({ ok: true, text: "Koli ölçüleri ürüne kaydedildi. Fiyatlar getiriliyor…" });
      fetchQuotes();
    } else {
      setMessage({ ok: true, text: "Koli kaydedildi. Kalan ürünlerin kolisini de yaz." });
    }
  };

  if (!configured) {
    return (
      <div className="stage p-5 text-[15px]">
        <h2 className="flex items-center gap-2 font-medium"><Truck aria-hidden className="size-5 text-accent" /> Basit Kargo</h2>
        <p className="mt-2 text-sm text-muted">Bağlı değil. Basit Kargo panelinde Hesap ayarları &gt; API&apos;den anahtar oluştur, .env.local dosyasına BASITKARGO_TOKEN olarak yaz ve siteyi yeniden başlat.</p>
      </div>
    );
  }

  if (shipment) {
    return (
      <div className="stage space-y-3 p-5 text-[15px]">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-medium"><Truck aria-hidden className="size-5 text-accent" /> Kargo</h2>
          <span className="rounded-full bg-accent-tint px-2.5 py-1 text-[12px] font-semibold text-accent">{shipment.statusLabel}</span>
        </div>
        <dl className="price grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
          <dt className="text-muted">Firma</dt><dd className="font-medium">{shipment.handlerName ?? "-"}</dd>
          <dt className="text-muted">Barkod</dt><dd className="font-medium">{shipment.barcode ?? "-"}</dd>
          <dt className="text-muted">Takip no</dt><dd className="font-medium">{shipment.trackingCode ?? "Kargo teslim alınca gelir"}</dd>
          {shipment.priceKurus !== null && (<><dt className="text-muted">Ücret</dt><dd>{formatTry(shipment.priceKurus)}{shipment.desi ? ` · ${shipment.desi} desi` : ""}</dd></>)}
          {shipment.lastState && (<><dt className="text-muted">Son hareket</dt><dd>{shipment.lastState}</dd></>)}
        </dl>
        <div className="flex flex-wrap gap-2">
          <a href={`/admin/kargo/etiket/${shipment.id}`} target="_blank" rel="noreferrer" className="btn btn-primary min-h-11"><Printer aria-hidden className="size-4" /> Etiketi yazdır</a>
          <button
            type="button"
            disabled={pending}
            onClick={() => start(async () => setMessage(((e) => (e ? { ok: false, text: e } : { ok: true, text: "Durum güncellendi." }))(await syncShipmentAction(shipment.id))))}
            className="btn btn-ghost min-h-11"
          >
            <RefreshCw aria-hidden className={`size-4 ${pending ? "animate-spin" : ""}`} /> Durumu yenile
          </button>
          {shipment.trackingUrl && (
            <a href={shipment.trackingUrl} target="_blank" rel="noreferrer" className="btn btn-ghost min-h-11"><ExternalLink aria-hidden className="size-4" /> Firmada takip</a>
          )}
        </div>
        {shipment.canCancel && (
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              if (!window.confirm("Barkod iptal edilsin mi? Ücret Basit Kargo bakiyene geri döner, sonra yeni barkod açabilirsin.")) return;
              start(async () => setMessage(((e) => (e ? { ok: false, text: e } : { ok: true, text: "Barkod iptal edildi." }))(await cancelShipmentAction(shipment.id))));
            }}
            className="flex min-h-10 items-center gap-1.5 text-sm font-medium text-danger hover:underline"
          >
            <Ban aria-hidden className="size-4" /> Barkodu iptal et
          </button>
        )}
        {message && <p role={message.ok ? "status" : "alert"} className={`text-sm font-medium ${message.ok ? "text-stock" : "text-danger"}`}>{message.text}</p>}
        <p className="text-[12px] text-muted">Durum Basit Kargo&apos;dan kendiliğinden güncellenir; kargo çıkınca sipariş &quot;Kargoda&quot;, teslimde &quot;Teslim edildi&quot; olur ve müşteriye e-posta gider.</p>
      </div>
    );
  }

  if (!canShip) return null;

  return (
    <div className="stage space-y-3 p-5 text-[15px]">
      <h2 className="flex items-center gap-2 font-medium"><Truck aria-hidden className="size-5 text-accent" /> Basit Kargo ile gönder</h2>
      {quotes === null ? (
        <>
          <p className="text-sm text-muted">Koli ölçülerine göre anlaşmalı kargo firmalarının fiyatını getir, birini seç, barkod oluştur.</p>
          <button
            type="button"
            disabled={pending}
            onClick={fetchQuotes}
            className="btn btn-primary min-h-11 w-full"
          >
            {pending ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <Truck aria-hidden className="size-4" />} Kargo fiyatlarını getir
          </button>
        </>
      ) : (
        <>
          {basis?.packageCount ? (
            <p className="price rounded-xl bg-paper px-3 py-2 text-[13px] text-ink/80">
              {basis.packageCount} koli{basis.desi ? ` · toplam ${basis.desi.toLocaleString("tr-TR")} desi` : ""} · {basis.inCity ? "şehir içi fiyat" : "şehirler arası fiyat"}
              {basis.packageCount > 1 && <span className="block text-muted">Her koli ayrı ücretlendirilir.</span>}
            </p>
          ) : null}
          <ul className="space-y-1.5" role="radiogroup" aria-label="Kargo firması">
            {quotes.map((quote, index) => (
              <li key={quote.handlerCode}>
                <label className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 ${chosen === quote.handlerCode ? "border-ink bg-paper" : "border-line"} ${quote.disabled ? "cursor-not-allowed opacity-50" : ""}`}>
                  <input type="radio" name="kargo" disabled={quote.disabled} checked={chosen === quote.handlerCode} onChange={() => setChosen(quote.handlerCode)} className="size-4 accent-brand" />
                  {quote.logo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={quote.logo} alt="" className="h-6 w-14 object-contain" />
                  ) : null}
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{quote.name}{index === 0 && !quote.disabled ? <span className="ml-1.5 rounded-full bg-green-50 px-1.5 py-0.5 text-[11px] font-semibold text-stock">En uygun</span> : null}</span>
                    {quote.days ? <span className="block text-[12px] text-muted">Tahmini {quote.days} gün</span> : null}
                  </span>
                  <span className="price shrink-0 text-sm font-semibold">{formatTry(quote.priceKurus)}</span>
                </label>
              </li>
            ))}
          </ul>
          {quotes.length > 0 && (
            <button
              type="button"
              disabled={pending || !chosen}
              onClick={() =>
                start(async () => {
                  const error = await createShipmentAction(orderId, chosen!);
                  setMessage(error ? { ok: false, text: error } : { ok: true, text: "Barkod oluşturuldu. Etiketi yazdırıp koliye yapıştır." });
                })
              }
              className="btn btn-primary min-h-11 w-full"
            >
              {pending ? "Barkod oluşturuluyor" : "Barkod oluştur"}
            </button>
          )}
          {missing.length > 0 && (
            <div className="space-y-2">
              {missing.map((item) => (
                <BoxForm key={item.productId} item={item} onSaved={() => boxSaved(item.productId)} />
              ))}
            </div>
          )}
          <button type="button" disabled={pending} onClick={fetchQuotes} className="text-sm text-muted underline">
            Fiyatları yeniden getir
          </button>
        </>
      )}
      {message && <p role={message.ok ? "status" : "alert"} className={`text-sm font-medium ${message.ok ? "text-stock" : "text-danger"}`}>{message.text}</p>}
    </div>
  );
}
