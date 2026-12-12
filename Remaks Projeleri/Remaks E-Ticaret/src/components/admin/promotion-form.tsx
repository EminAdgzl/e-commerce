"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useFormAction } from "../use-form-action";
import { ImagePicker } from "./storefront-form";
import { createCoupons, savePromotion, suggestCouponCode, updateCouponLimits, type FormState } from "@/app/admin/promotion-actions";

export type PromotionValues = {
  id: number | null;
  name: string;
  description: string;
  imagePath: string | null;
  kind: "automatic" | "coupon";
  discountType: "percent" | "fixed" | "free_shipping" | "buy_x_get_y" | "bundle";
  percent: string;
  fixedAmount: string;
  maxDiscount: string;
  minCart: string;
  minQuantity: string;
  buyQuantity: string;
  getQuantity: string;
  appliesTo: "all" | "categories" | "products";
  categoryIds: number[];
  productSkus: string;
  excludeDiscounted: boolean;
  stackable: boolean;
  priority: string;
  isActive: boolean;
  startsAt: string;
  endsAt: string;
  couponCode: string;
  couponUsageLimit: string;
  couponPerCustomer: string;
  couponFirstOrder: boolean;
  couponShow: boolean;
  customerGroupId: string;
};

const initial: FormState = { error: null };
const int = (value: string) => Number.parseInt(value, 10) || 0;

function Field({ label, hint, children, className }: { label: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={`block text-sm font-medium ${className ?? ""}`}>
      {label}
      <span className="mt-1 block font-normal">{children}</span>
      {hint && <span className="mt-1 block text-[13px] font-normal text-muted">{hint}</span>}
    </label>
  );
}

function Check({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-start gap-2.5 text-sm">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-[18px] shrink-0 accent-brand" />
      <span>
        {label}
        {hint && <span className="block text-[13px] text-muted">{hint}</span>}
      </span>
    </label>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-[20px] border border-line bg-white p-5">
      <h2 className="mb-3 text-lg font-medium">{title}</h2>
      {children}
    </section>
  );
}

export function PromotionForm({
  values,
  categories,
  groups,
  saved,
}: {
  values: PromotionValues;
  categories: { id: number; name: string; parentName: string | null }[];
  groups: { id: number; name: string }[];
  saved: boolean;
}) {
  const { state, onSubmit, pending } = useFormAction(savePromotion, initial);
  const [form, setForm] = useState(values);
  const set = <K extends keyof PromotionValues>(key: K, value: PromotionValues[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const payload = JSON.stringify({
    ...form,
    percent: int(form.percent),
    minQuantity: int(form.minQuantity),
    buyQuantity: int(form.buyQuantity),
    getQuantity: int(form.getQuantity),
    priority: int(form.priority),
    customerGroupId: form.customerGroupId ? Number(form.customerGroupId) : null,
  });

  const type = form.discountType;

  return (
    <form onSubmit={onSubmit} className="pb-20">
      <input type="hidden" name="payload" value={payload} />
      <Link href="/admin/kampanyalar" className="text-sm underline">Kampanyalara dön</Link>
      <h1 className="font-display text-3xl font-semibold">{form.id ? values.name : "Yeni kampanya"}</h1>

      <div className="mt-4 grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          <Section title="Kampanya">
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Kampanya adı" hint="Müşteri sepette bu adı görür." className="md:col-span-2">
                <input required value={form.name} onChange={(e) => set("name", e.target.value)} className="field" />
              </Field>
              <Field label="Açıklama" hint="Kampanyalar sayfasında ve kuponlarda görünür." className="md:col-span-2">
                <input value={form.description} onChange={(e) => set("description", e.target.value)} className="field" />
              </Field>
              <div className="md:col-span-2">
                <ImagePicker
                  label="Kampanya görseli (isteğe bağlı, yatay). Yüklemezsen kampanyanın kategorisinden veya ürününden fotoğraf kullanılır."
                  value={form.imagePath}
                  onChange={(imagePath) => set("imagePath", imagePath)}
                />
              </div>
              <Field label="Nasıl uygulansın?">
                <select value={form.kind} disabled={form.id !== null} onChange={(e) => set("kind", e.target.value as PromotionValues["kind"])} className="field">
                  <option value="automatic">Otomatik: koşul sağlanınca</option>
                  <option value="coupon">Kuponla: kod girilince</option>
                </select>
              </Field>
              {form.id === null && form.kind === "coupon" && (
                <div className="grid gap-3 rounded-2xl bg-accent-tint p-4 md:col-span-2 md:grid-cols-3">
                  <Field label="Kupon kodu" hint="Müşterinin sepette yazacağı kod. Türkçe karakter otomatik düzeltilir." className="md:col-span-3">
                    <span className="flex gap-2">
                      <input required value={form.couponCode} onChange={(e) => set("couponCode", e.target.value.toUpperCase())} placeholder="YAZ25" autoComplete="off" className="field" />
                      <button
                        type="button"
                        onClick={async () => set("couponCode", await suggestCouponCode())}
                        className="btn btn-ghost whitespace-nowrap"
                      >
                        Kod üret
                      </button>
                    </span>
                  </Field>
                  <Field label="Toplam kullanım" hint="Boşsa sınırsız.">
                    <input inputMode="numeric" value={form.couponUsageLimit} onChange={(e) => set("couponUsageLimit", e.target.value)} className="field" />
                  </Field>
                  <Field label="Müşteri başına" hint="Boşsa sınırsız.">
                    <input inputMode="numeric" value={form.couponPerCustomer} onChange={(e) => set("couponPerCustomer", e.target.value)} className="field" />
                  </Field>
                  <div className="self-center">
                    <Check label="Yalnızca ilk sipariş" checked={form.couponFirstOrder} onChange={(v) => set("couponFirstOrder", v)} />
                  </div>
                  <div className="md:col-span-3">
                    <Check label="Müşteriye göster" hint="Kod sepette ve ürün sayfasında önerilir, dolap da hatırlatır. Kapalıysa kodu yalnızca bilen kullanır." checked={form.couponShow} onChange={(v) => set("couponShow", v)} />
                  </div>
                  <p className="text-[13px] text-muted md:col-span-3">
                    Kampanyayı kaydettikten sonra başka kodlar veya toplu kod da ekleyebilirsin.
                  </p>
                </div>
              )}
              <Field label="İndirim türü">
                <select value={type} onChange={(e) => set("discountType", e.target.value as PromotionValues["discountType"])} className="field">
                  <option value="percent">Yüzde indirim</option>
                  <option value="fixed">Sabit tutar indirim</option>
                  <option value="buy_x_get_y">X al Y öde</option>
                  <option value="bundle">Takımı tamamla (set indirimi)</option>
                  <option value="free_shipping">Ücretsiz kargo</option>
                </select>
              </Field>

              {type === "bundle" && (
                <div className="space-y-2 md:col-span-2">
                  <Field label="Sette indirim yüzdesi" hint="Set tamamlanınca setteki ürünlere uygulanır. Örnek: 10">
                    <input inputMode="numeric" value={form.percent} onChange={(e) => set("percent", e.target.value)} className="field" />
                  </Field>
                  <p className="rounded-xl bg-accent-tint p-3 text-[13px] text-ink/80">
                    Kapsamdan &quot;Seçili ürünler&quot;i seç ve setin ürünlerinin stok kodlarını yaz (dolap, ayakkabılık, portmanto gibi). &quot;Asgari adet&quot; setten kaç farklı ürün alınınca indirim başlayacağıdır; boş bırakırsan setin hepsi gerekir. Ürün sayfasında &quot;Takımı tamamla&quot; kartı çıkar.
                  </p>
                </div>
              )}
              {type === "percent" && (
                <Field label="İndirim yüzdesi">
                  <input inputMode="numeric" value={form.percent} onChange={(e) => set("percent", e.target.value)} className="field" />
                </Field>
              )}
              {type === "fixed" && (
                <Field label="İndirim tutarı (TL)">
                  <input inputMode="decimal" value={form.fixedAmount} onChange={(e) => set("fixedAmount", e.target.value)} className="field" />
                </Field>
              )}
              {type === "buy_x_get_y" && (
                <div className="grid grid-cols-3 gap-3 md:col-span-2">
                  <Field label="Ücretli adet" hint="3 al 2 öde: 2">
                    <input inputMode="numeric" value={form.buyQuantity} onChange={(e) => set("buyQuantity", e.target.value)} className="field" />
                  </Field>
                  <Field label="Hediye adet" hint="3 al 2 öde: 1">
                    <input inputMode="numeric" value={form.getQuantity} onChange={(e) => set("getQuantity", e.target.value)} className="field" />
                  </Field>
                  <Field label="Hediyede indirim %" hint="Bedava için 100">
                    <input inputMode="numeric" value={form.percent} onChange={(e) => set("percent", e.target.value)} className="field" />
                  </Field>
                </div>
              )}
              {type !== "free_shipping" && (
                <Field label="Azami indirim (TL)" hint="Boş bırakılırsa sınır yok.">
                  <input inputMode="decimal" value={form.maxDiscount} onChange={(e) => set("maxDiscount", e.target.value)} className="field" />
                </Field>
              )}
            </div>
          </Section>

          <Section title="Kapsam ve koşullar">
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Hangi ürünlerde?" className="md:col-span-2">
                <select value={form.appliesTo} onChange={(e) => set("appliesTo", e.target.value as PromotionValues["appliesTo"])} className="field">
                  <option value="all">Tüm ürünler</option>
                  <option value="categories">Seçili kategoriler</option>
                  <option value="products">Seçili ürünler</option>
                </select>
              </Field>
              {form.appliesTo === "categories" && (
                <fieldset className="md:col-span-2">
                  <legend className="text-sm font-medium">Kategoriler</legend>
                  <div className="mt-1 grid gap-x-3 sm:grid-cols-2 lg:grid-cols-3">
                    {categories.map((category) => (
                      <label key={category.id} className="flex min-h-9 items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={form.categoryIds.includes(category.id)}
                          onChange={(e) =>
                            set("categoryIds", e.target.checked ? [...form.categoryIds, category.id] : form.categoryIds.filter((id) => id !== category.id))
                          }
                          className="size-4 accent-brand"
                        />
                        {category.parentName ? `${category.parentName} / ${category.name}` : `${category.name} (tümü)`}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              {form.appliesTo === "products" && (
                <Field label="Stok kodları" hint="Her satıra veya virgülle bir stok kodu. Kod ürünün tüm renklerini kapsar." className="md:col-span-2">
                  <textarea rows={4} value={form.productSkus} onChange={(e) => set("productSkus", e.target.value)} className="field" />
                </Field>
              )}
              <Field label="Kimler yararlansın?" hint="Gruba özel kampanya yalnızca üyelerine uygulanır, herkese açık listede görünmez. Bayiye özel fiyat için bunu kullan." className="md:col-span-2">
                <select value={form.customerGroupId} onChange={(e) => set("customerGroupId", e.target.value)} className="field">
                  <option value="">Tüm müşteriler</option>
                  {groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
                </select>
              </Field>
              <Field label="Asgari sepet (TL)" hint="Kapsamdaki ürünlerin toplamı.">
                <input inputMode="decimal" value={form.minCart} onChange={(e) => set("minCart", e.target.value)} className="field" />
              </Field>
              <Field label={type === "bundle" ? "Setten kaç farklı ürün?" : "Asgari adet"} hint={type === "bundle" ? "Boşsa setin tamamı gerekir." : undefined}>
                <input inputMode="numeric" value={form.minQuantity} onChange={(e) => set("minQuantity", e.target.value)} className="field" />
              </Field>
              <div className="md:col-span-2">
                <Check label="İndirimli ürünleri hariç tut" hint="Zaten indirim etiketi olan ürünlere uygulanmaz." checked={form.excludeDiscounted} onChange={(v) => set("excludeDiscounted", v)} />
              </div>
            </div>
          </Section>
        </div>

        <div className="space-y-4">
          <Section title="Yayın">
            <div className="space-y-3">
              <Check label="Kampanya açık" checked={form.isActive} onChange={(v) => set("isActive", v)} />
              <Field label="Başlangıç" hint="Boşsa hemen başlar.">
                <input type="datetime-local" value={form.startsAt} onChange={(e) => set("startsAt", e.target.value)} className="field" />
              </Field>
              <Field label="Bitiş" hint="Boşsa süresiz.">
                <input type="datetime-local" value={form.endsAt} onChange={(e) => set("endsAt", e.target.value)} className="field" />
              </Field>
            </div>
          </Section>
          <Section title="Birleşme kuralı">
            <div className="space-y-3">
              <Check
                label="Diğer indirimlerle birleşebilir"
                hint="Kapalıysa tek başına uygulanır; müşteriye en avantajlı seçenek verilir."
                checked={form.stackable}
                onChange={(v) => set("stackable", v)}
              />
              <Field label="Öncelik" hint="Birleşen indirimlerde büyük sayı önce uygulanır.">
                <input inputMode="numeric" value={form.priority} onChange={(e) => set("priority", e.target.value)} className="field" />
              </Field>
            </div>
          </Section>
        </div>
      </div>

      <div className="fixed right-0 bottom-0 left-0 z-20 border-t border-line bg-white px-4 py-3 lg:left-[264px]">
        <div className="flex items-center justify-end gap-4">
          {state.error && <p role="alert" className="flex-1 text-sm font-medium text-danger">{state.error}</p>}
          {!state.error && saved && !pending && <p role="status" className="flex-1 text-sm font-medium text-stock">Kampanya kaydedildi.</p>}
          <button type="submit" disabled={pending} className="btn btn-primary">{pending ? "Kaydediliyor" : "Kampanyayı kaydet"}</button>
        </div>
      </div>
    </form>
  );
}

/** Kupon tablosunda satır içi limit düzenleme. */
export function CouponLimitsForm({ id, usageLimit, perCustomerLimit }: { id: number; usageLimit: number | null; perCustomerLimit: number | null }) {
  const { state, onSubmit, pending } = useFormAction(updateCouponLimits, initial);
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <input name="usageLimit" aria-label="Toplam kullanım" inputMode="numeric" placeholder="Sınırsız" defaultValue={usageLimit ?? ""} className="field price w-24" />
      <input name="perCustomerLimit" aria-label="Müşteri başına" inputMode="numeric" placeholder="Sınırsız" defaultValue={perCustomerLimit ?? ""} className="field price w-24" />
      <button type="submit" disabled={pending} className="btn btn-ghost">Kaydet</button>
      {state.error && <span role="alert" className="text-[13px] text-danger">{state.error}</span>}
      {!state.error && state.done && <span role="status" className="text-[13px] text-stock">{state.done}</span>}
    </form>
  );
}

export function CouponCreator({ promotionId }: { promotionId: number }) {
  const { state, onSubmit, pending } = useFormAction(createCoupons, initial);
  const [mode, setMode] = useState<"single" | "bulk">("single");
  const formRef = useRef<HTMLFormElement>(null);
  // Başarıdan sonra form boşalır: müşteri kısıtı bir sonraki kupona yanlışlıkla geçmesin.
  useEffect(() => {
    if (state.done) formRef.current?.reset();
  }, [state]);
  return (
    <form ref={formRef} onSubmit={onSubmit} className="grid gap-3 md:grid-cols-3">
      <input type="hidden" name="promotionId" value={promotionId} />
      <Field label="Kupon oluştur">
        <select name="mode" value={mode} onChange={(e) => setMode(e.target.value as "single" | "bulk")} className="field">
          <option value="single">Tek kod (herkes aynı kodu kullanır)</option>
          <option value="bulk">Toplu kod (herkese ayrı kod)</option>
        </select>
      </Field>
      {mode === "single" ? (
        <Field label="Kupon kodu" className="md:col-span-2">
          <input name="code" required className="field uppercase" placeholder="YAZ25" />
        </Field>
      ) : (
        <>
          <Field label="Adet"><input name="count" inputMode="numeric" required className="field" placeholder="100" /></Field>
          <Field label="Ön ek (isteğe bağlı)"><input name="prefix" className="field uppercase" placeholder="YAZ" /></Field>
        </>
      )}
      <Field label="Toplam kullanım" hint={mode === "bulk" ? "Kod başına. Tek kullanımlık için 1." : "Boşsa sınırsız."}>
        <input name="usageLimit" inputMode="numeric" defaultValue={mode === "bulk" ? "1" : ""} key={mode} className="field" />
      </Field>
      <Field label="Müşteri başına kullanım" hint="Boşsa sınırsız.">
        <input name="perCustomerLimit" inputMode="numeric" className="field" />
      </Field>
      <Field label="Yalnızca bu müşteri" hint="Kayıtlı müşteri e-postası. Boşsa herkes.">
        <input name="customerEmail" type="email" className="field" />
      </Field>
      <label className="flex items-center gap-2.5 text-sm md:col-span-3">
        <input type="checkbox" name="firstOrderOnly" className="size-[18px] accent-brand" />
        Yalnızca ilk siparişte geçerli
      </label>
      {mode === "single" && (
        <label className="flex items-center gap-2.5 text-sm md:col-span-3">
          <input type="checkbox" name="showToCustomers" className="size-[18px] accent-brand" />
          Müşteriye göster: sepette ve ürün sayfasında önerilsin
        </label>
      )}
      <div className="flex flex-wrap items-center gap-3 md:col-span-3">
        <button type="submit" disabled={pending} className="btn btn-primary">{pending ? "Oluşturuluyor" : "Kupon oluştur"}</button>
        {state.error && <p role="alert" className="text-sm font-medium text-danger">{state.error}</p>}
        {!state.error && state.done && <p role="status" className="text-sm font-medium text-stock">{state.done}</p>}
      </div>
    </form>
  );
}
