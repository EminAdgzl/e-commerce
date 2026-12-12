"use client";

import { Check, ExternalLink, LoaderCircle, Pencil } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { bulkProductAction, mergeAsVariants, saveComparePriceInline, saveDaysInline, savePriceInline, saveStockInline } from "@/app/admin/product-actions";
import { imageUrl } from "@/lib/media-url";
import { formatTry, kurusToInput } from "@/lib/money";
import { suggestedMergeName } from "@/lib/products/merge-name";
import { FurnitureArt } from "../furniture-art";

export type ProductRow = {
  variantId: number;
  productId: number;
  name: string;
  slug: string;
  modelCode: string | null;
  sku: string;
  barcode: string | null;
  colorName: string;
  colorHex: string;
  sizeLabel: string | null;
  artKind: string;
  imagePath: string | null;
  status: "draft" | "active" | "archived";
  categoryName: string;
  priceKurus: number;
  comparePriceKurus: number | null;
  stock: number;
  stockShipDays: number;
  productionDays: number;
  sold30: number;
};

function InlineField({
  label,
  initial,
  width,
  inputMode,
  placeholder,
  strike = false,
  onSave,
}: {
  label: string;
  initial: string;
  width: string;
  inputMode: "decimal" | "numeric";
  placeholder?: string;
  strike?: boolean;
  onSave: (value: string) => Promise<string | null>;
}) {
  const [value, setValue] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();

  const commit = () => {
    if (value.trim() === saved) return;
    start(async () => {
      const failure = await onSave(value.trim());
      setError(failure);
      if (failure) return;
      setSaved(value.trim());
      setDone(true);
      setTimeout(() => setDone(false), 1500);
    });
  };

  return (
    <div className={width}>
      <div className="relative">
        <input
          aria-label={label}
          inputMode={inputMode}
          placeholder={placeholder}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError(null);
          }}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.currentTarget.blur();
            }
            if (e.key === "Escape") {
              setValue(saved);
              setError(null);
            }
          }}
          className={`field price !min-h-9 !py-1 pr-7 text-[13px] ${strike && value ? "text-muted line-through decoration-danger/70" : ""} ${error ? "!border-danger" : ""}`}
        />
        <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2">
          {pending && <LoaderCircle aria-hidden className="size-3.5 animate-spin text-muted" />}
          {done && <Check aria-label="Kaydedildi" className="size-3.5 text-stock" />}
        </span>
      </div>
      {error && <p role="alert" className="mt-1 text-[12px] leading-tight text-danger">{error}</p>}
    </div>
  );
}

const STATUS = {
  draft: { label: "Taslak", className: "bg-accent-tint text-made" },
  archived: { label: "Arşivde", className: "bg-paper text-muted" },
};

function Status({ row }: { row: ProductRow }) {
  if (row.status !== "active") {
    const status = STATUS[row.status];
    return <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${status.className}`}>{status.label}</span>;
  }
  if (row.stock > 0) return <span className="rounded-full bg-green-50 px-2.5 py-1 text-xs font-medium text-stock">Satışta</span>;
  return (
    <span className="block">
      <span className="rounded-full bg-accent-tint px-2.5 py-1 text-xs font-medium text-made">Stok bitti</span>
      <span className="mt-1 block text-[12px] leading-tight text-muted">Üretimle satılıyor</span>
    </span>
  );
}

function BulkPanel({ selected, rows, onDone }: { selected: number[]; rows: ProductRow[]; onDone: () => void }) {
  const [type, setType] = useState("price");
  const [priceMode, setPriceMode] = useState("percent-up");
  const [value, setValue] = useState("");
  const [round90, setRound90] = useState(false);
  const [stockMode, setStockMode] = useState("set");
  const [status, setStatus] = useState("active");
  const [shipDays, setShipDays] = useState("");
  const [prodDays, setProdDays] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  // Birleştirme: seçili satırların ürünleri. Ana ürün en çok rengi olan (eşitse ilk seçilen).
  const chosen = rows.filter((row) => selected.includes(row.variantId));
  const groups = [...new Map(chosen.map((row) => [row.productId, row])).values()].map((row) => ({
    productId: row.productId,
    name: row.name,
    colors: chosen.filter((item) => item.productId === row.productId).map((item) => item.colorName),
  }));
  const [mainId, setMainId] = useState<number | null>(null);
  const main = groups.find((group) => group.productId === mainId) ?? [...groups].sort((a, b) => b.colors.length - a.colors.length)[0];
  const [mergeName, setMergeName] = useState<string | null>(null);
  const proposedName = main ? suggestedMergeName(main.name, groups.flatMap((group) => group.colors)) : "";

  const merge = () => {
    if (!main || groups.length < 2) {
      setMessage({ ok: false, text: "Birleştirmek için en az iki farklı ürün seç." });
      return;
    }
    const name = (mergeName ?? proposedName).trim();
    if (!window.confirm(`${groups.length} ürün "${name}" adıyla tek ürün olacak; renkleri: ${groups.flatMap((g) => g.colors).join(", ")}. Diğer ürün sayfaları bu ürüne yönlenir. Onaylıyor musun?`)) return;
    start(async () => {
      const result = await mergeAsVariants(main.productId, selected, name);
      if ("error" in result) {
        setMessage({ ok: false, text: result.error });
        return;
      }
      setMessage({ ok: true, text: `${result.merged + 1} ürün tek ürün oldu.` });
      setMainId(null);
      setMergeName(null);
      onDone();
    });
  };

  const apply = () => {
    if (type === "merge") {
      merge();
      return;
    }
    const [mode, direction] = priceMode.split("-");
    const op =
      type === "price"
        ? { type, mode, direction: direction ?? "up", value, round90 }
        : type === "stock"
          ? { type, mode: stockMode, value: Number(value) }
          : type === "status"
            ? { type, status }
            : {
                type: "days",
                stockShipDays: shipDays.trim() === "" ? null : Number(shipDays),
                productionDays: prodDays.trim() === "" ? null : Number(prodDays),
              };
    if (!window.confirm(`${selected.length} satıra bu işlem uygulansın mı?`)) return;
    start(async () => {
      const result = await bulkProductAction(selected, op);
      if ("error" in result) {
        setMessage({ ok: false, text: result.error });
        return;
      }
      setMessage({ ok: true, text: `${result.changed} kayıt güncellendi.` });
      setValue("");
      onDone();
    });
  };

  const small = "field !min-h-9 w-auto !py-1 text-[13px]";
  return (
    <div className="mb-2 flex min-h-11 flex-wrap items-center gap-2 rounded-2xl border border-line bg-white p-2.5 text-[13px]">
      <span className="price font-medium">{selected.length} seçili</span>
      <select aria-label="Toplu işlem" value={type} onChange={(e) => setType(e.target.value)} className={small}>
        <option value="price">Fiyat değiştir</option>
        <option value="stock">Stok değiştir</option>
        <option value="days">Teslim süresi değiştir</option>
        <option value="status">Durum değiştir</option>
        <option value="merge">Renkleri tek üründe birleştir</option>
      </select>

      {type === "price" && (
        <>
          <select aria-label="Fiyat işlemi" value={priceMode} onChange={(e) => setPriceMode(e.target.value)} className={small}>
            <option value="percent-up">Yüzde artır</option>
            <option value="percent-down">Yüzde azalt</option>
            <option value="amount-up">Tutar ekle</option>
            <option value="amount-down">Tutar düş</option>
            <option value="set-up">Fiyatı şu yap</option>
          </select>
          <input aria-label="Değer" inputMode="decimal" placeholder={priceMode.startsWith("percent") ? "%" : "TL"} value={value} onChange={(e) => setValue(e.target.value)} className={`${small} !w-24`} />
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={round90} onChange={(e) => setRound90(e.target.checked)} className="size-4 accent-brand" />
            ,90'a yuvarla
          </label>
        </>
      )}
      {type === "stock" && (
        <>
          <select aria-label="Stok işlemi" value={stockMode} onChange={(e) => setStockMode(e.target.value)} className={small}>
            <option value="set">Stoğu şu yap</option>
            <option value="add">Ekle veya çıkar (-5)</option>
          </select>
          <input aria-label="Adet" inputMode="numeric" placeholder="Adet" value={value} onChange={(e) => setValue(e.target.value)} className={`${small} !w-24`} />
        </>
      )}
      {type === "days" && (
        <>
          <input aria-label="Stoktan kargo süresi" inputMode="numeric" placeholder="Stoktan kargo" value={shipDays} onChange={(e) => setShipDays(e.target.value)} className={`${small} !w-32`} />
          <input aria-label="Üretim süresi" inputMode="numeric" placeholder="Üretim süresi" value={prodDays} onChange={(e) => setProdDays(e.target.value)} className={`${small} !w-32`} />
          <span className="text-muted">Boş bırakılan değişmez.</span>
        </>
      )}
      {type === "status" && (
        <select aria-label="Yeni durum" value={status} onChange={(e) => setStatus(e.target.value)} className={small}>
          <option value="active">Yayına al</option>
          <option value="draft">Taslağa al</option>
          <option value="archived">Arşivle</option>
        </select>
      )}
      {type === "merge" && (
        <>
          <label className="flex items-center gap-1.5">
            Ana ürün
            <select aria-label="Ana ürün" value={main?.productId ?? ""} onChange={(e) => { setMainId(Number(e.target.value)); setMergeName(null); }} className={`${small} max-w-[260px]`}>
              {groups.map((group) => <option key={group.productId} value={group.productId}>{group.name}</option>)}
            </select>
          </label>
          <input aria-label="Birleşen ürünün adı" value={mergeName ?? proposedName} onChange={(e) => setMergeName(e.target.value)} className={`${small} !w-72`} />
          <span className="text-muted">{groups.length < 2 ? "En az iki farklı ürün seç." : `${groups.length} ürün, ${groups.flatMap((g) => g.colors).length} renk tek sayfada toplanır.`}</span>
        </>
      )}
      <button type="button" disabled={pending || selected.length === 0} onClick={apply} className="btn btn-primary !min-h-9 !py-1 !text-[13px] disabled:opacity-40">
        {pending ? "Uygulanıyor" : "Uygula"}
      </button>
      {message && (
        <p role={message.ok ? "status" : "alert"} className={`font-medium ${message.ok ? "text-stock" : "text-danger"}`}>{message.text}</p>
      )}
    </div>
  );
}

const COLUMNS = [
  { key: "status", label: "Durum" },
  { key: "category", label: "Kategori" },
  { key: "compare", label: "Eski fiyat" },
  { key: "price", label: "Satış fiyatı" },
  { key: "stock", label: "Stok" },
  { key: "ship", label: "Stoktan kargo" },
  { key: "production", label: "Üretim süresi" },
  { key: "sold", label: "30 gün satış" },
] as const;
type ColumnKey = (typeof COLUMNS)[number]["key"];
const COLUMNS_STORAGE = "remaks-urun-sutunlari";

/** Gizlenen sütunlar bu tarayıcıda hatırlanır. */
function useHiddenColumns() {
  const [hidden, setHidden] = useState<ColumnKey[]>([]);
  useEffect(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(COLUMNS_STORAGE) ?? "[]");
      if (Array.isArray(saved)) {
        // Tarayıcıda tutulan tercih ilk çizimden sonra okunur: sunucu çıktısıyla çakışmaz.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setHidden(saved.filter((key): key is ColumnKey => COLUMNS.some((column) => column.key === key)));
      }
    } catch {
      // Bozuk tercih yok sayılır, tüm sütunlar görünür.
    }
  }, []);
  const toggle = (key: ColumnKey) => {
    const next = hidden.includes(key) ? hidden.filter((item) => item !== key) : [...hidden, key];
    setHidden(next);
    localStorage.setItem(COLUMNS_STORAGE, JSON.stringify(next));
  };
  return { hidden, toggle };
}

export function ProductTable({ rows }: { rows: ProductRow[] }) {
  const { hidden, toggle } = useHiddenColumns();
  const show = (key: ColumnKey) => !hidden.includes(key);
  const [selected, setSelected] = useState<number[]>([]);
  const visible = selected.filter((id) => rows.some((row) => row.variantId === id));
  const allSelected = rows.length > 0 && rows.every((row) => selected.includes(row.variantId));

  return (
    <>
      <BulkPanel selected={visible} rows={rows} onDone={() => setSelected([])} />
      <details className="relative mb-2 inline-block text-[13px]">
        <summary className="btn btn-ghost !min-h-9 cursor-pointer list-none !py-1 !text-[13px]">Sütunları seç</summary>
        <div className="absolute z-20 mt-1 w-52 rounded-2xl border border-line bg-white p-2 shadow-xl shadow-black/10">
          {COLUMNS.map((column) => (
            <label key={column.key} className="flex min-h-9 cursor-pointer items-center gap-2 rounded-lg px-2 hover:bg-paper">
              <input type="checkbox" checked={show(column.key)} onChange={() => toggle(column.key)} className="size-4 accent-brand" />
              {column.label}
            </label>
          ))}
        </div>
      </details>
      <div className="overflow-x-auto rounded-[20px] border border-line bg-white">
        <table className="w-full min-w-[1100px] table-fixed text-[13px]">
          <thead className="border-b border-line bg-paper text-left text-muted">
            <tr>
              <th className="w-10 px-3 py-2.5">
                <input
                  type="checkbox"
                  aria-label="Tümünü seç"
                  checked={allSelected}
                  onChange={(e) => setSelected(e.target.checked ? rows.map((row) => row.variantId) : [])}
                  className="size-4 accent-brand"
                />
              </th>
              <th className="px-3 py-2.5 font-medium">Ürün bilgisi</th>
              {show("status") && <th className="w-[96px] px-3 py-2.5 font-medium">Durum</th>}
              {show("category") && <th className="hidden w-[130px] 2xl:table-cell px-3 py-2.5 font-medium">Kategori</th>}
              {show("compare") && <th className="w-[128px] px-3 py-2.5 font-medium">Eski fiyat</th>}
              {show("price") && <th className="w-[128px] px-3 py-2.5 font-medium">Satış fiyatı</th>}
              {show("stock") && <th className="w-[100px] px-3 py-2.5 font-medium">Stok</th>}
              {show("ship") && <th className="w-[84px] px-3 py-2.5 font-medium" title="Stoktaysa kargoya verilme (iş günü)">Kargo günü</th>}
              {show("production") && <th className="w-[84px] px-3 py-2.5 font-medium" title="Stokta yoksa üretim + kargo (iş günü)">Üretim günü</th>}
              {show("sold") && <th className="hidden w-[72px] 2xl:table-cell px-3 py-2.5 text-right font-medium">30 gün satış</th>}
              <th className="w-[92px] px-3 py-2.5 font-medium">İşlem</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line align-top">
            {rows.map((row) => (
              <tr key={row.variantId} className={selected.includes(row.variantId) ? "bg-brand-tint" : ""}>
                <td className="px-3 py-3">
                  <input
                    type="checkbox"
                    aria-label={`${row.sku} seç`}
                    checked={selected.includes(row.variantId)}
                    onChange={(e) => setSelected((current) => (e.target.checked ? [...current, row.variantId] : current.filter((id) => id !== row.variantId)))}
                    className="size-4 accent-brand"
                  />
                </td>
                <td className="px-3 py-2.5">
                  <div className="flex gap-3">
                    <Link href={`/admin/urunler/${row.productId}`} aria-hidden tabIndex={-1} className="size-12 shrink-0 rounded-lg bg-paper p-0.5">
                      {row.imagePath ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={imageUrl(row.imagePath, true)} alt="" loading="lazy" className="size-full object-contain" />
                      ) : (
                        <FurnitureArt kind={row.artKind} color={row.colorHex} className="size-full" />
                      )}
                    </Link>
                    <div className="min-w-0">
                      <Link href={`/admin/urunler/${row.productId}`} title={row.name} className="line-clamp-2 font-medium text-ink hover:underline">{row.name}</Link>
                      <p className="truncate text-muted" title={`Stok kodu: ${row.sku}${row.modelCode ? `, model: ${row.modelCode}` : ""}${row.barcode ? `, barkod: ${row.barcode}` : ""}`}>
                        {row.colorName}
                        {row.sizeLabel && `, ${row.sizeLabel} cm`}
                        <span className="price"> · {row.sku}</span>
                        {row.barcode && <span className="price"> · {row.barcode}</span>}
                      </p>
                      {/* Dar ekranda kategori ve satış sütunları gizlenir, bilgisi burada kalır. */}
                      <p className="truncate text-muted 2xl:hidden">
                        {show("category") && row.categoryName}
                        {show("sold") && <span className="price">{show("category") ? " · " : ""}30 günde {row.sold30} satış</span>}
                      </p>
                    </div>
                  </div>
                </td>
                {show("status") && <td className="px-3 py-3"><Status row={row} /></td>}
                {show("category") && <td className="hidden px-3 py-3 2xl:table-cell">{row.categoryName}</td>}
                {show("compare") && (
                  <td className="px-3 py-3">
                    <InlineField
                      key={`e${row.comparePriceKurus}-${row.priceKurus}`}
                      label={`${row.sku} eski fiyat (üstü çizili)`}
                      initial={row.comparePriceKurus ? kurusToInput(row.comparePriceKurus) : ""}
                      placeholder="Yok"
                      strike
                      width="w-[104px]"
                      inputMode="decimal"
                      onSave={(value) => saveComparePriceInline(row.variantId, value)}
                    />
                    {row.comparePriceKurus && row.comparePriceKurus > row.priceKurus && (
                      <p className="price mt-1 text-[12px] font-semibold text-stock">
                        {formatTry(row.comparePriceKurus - row.priceKurus)} indirim (%{Math.round(((row.comparePriceKurus - row.priceKurus) / row.comparePriceKurus) * 100)})
                      </p>
                    )}
                  </td>
                )}
                {show("price") && (
                  <td className="px-3 py-3">
                  <InlineField
                    key={`f${row.priceKurus}`}
                    label={`${row.sku} satış fiyatı`}
                    initial={kurusToInput(row.priceKurus)}
                    width="w-[104px]"
                    inputMode="decimal"
                    onSave={(value) => savePriceInline(row.variantId, value)}
                  />
                </td>
                )}
                {show("stock") && (
                  <td className="px-3 py-3">
                  <InlineField
                    key={`s${row.stock}`}
                    label={`${row.sku} stok`}
                    initial={String(row.stock)}
                    width="w-[76px]"
                    inputMode="numeric"
                    onSave={(value) => (/^\d+$/.test(value) ? saveStockInline(row.variantId, Number(value), row.stock) : Promise.resolve("Tam sayı gir."))}
                  />
                </td>
                )}
                {show("ship") && (
                  <td className="px-3 py-3">
                  <InlineField
                    key={`k${row.stockShipDays}`}
                    label={`${row.sku} stoktan kargo süresi, iş günü`}
                    initial={String(row.stockShipDays)}
                    width="w-[64px]"
                    inputMode="numeric"
                    onSave={(value) => (/^\d+$/.test(value) ? saveDaysInline(row.productId, "stockShipDays", Number(value)) : Promise.resolve("Tam sayı gir."))}
                  />
                </td>
                )}
                {show("production") && (
                  <td className="px-3 py-3">
                  <InlineField
                    key={`u${row.productionDays}`}
                    label={`${row.sku} üretim süresi, iş günü`}
                    initial={String(row.productionDays)}
                    width="w-[64px]"
                    inputMode="numeric"
                    onSave={(value) => (/^\d+$/.test(value) ? saveDaysInline(row.productId, "productionDays", Number(value)) : Promise.resolve("Tam sayı gir."))}
                  />
                </td>
                )}
                {show("sold") && <td className="price hidden px-3 py-3 text-right 2xl:table-cell">{row.sold30}</td>}
                <td className="px-3 py-3">
                  <div className="space-y-1.5">
                    <Link href={`/admin/urunler/${row.productId}`} className="flex items-center gap-1 underline">
                      <Pencil aria-hidden className="size-3.5" /> Düzenle
                    </Link>
                    {row.status === "active" && (
                      <Link href={`/urun/${row.slug}`} target="_blank" className="flex items-center gap-1 underline">
                        <ExternalLink aria-hidden className="size-3.5" /> Sitede
                      </Link>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={11 - hidden.length} className="px-4 py-14 text-center text-muted">Bu sekmede veya filtrelerde ürün yok.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
