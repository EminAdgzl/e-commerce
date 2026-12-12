"use client";

import { AlertTriangle, Clock, Copy, Printer } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { bankTransferAction, bulkOrderAction, invoiceAction, orderRowAction } from "@/app/admin/order-actions";
import { imageUrl } from "@/lib/media-url";
import { formatTry } from "@/lib/money";
import { FurnitureArt } from "../furniture-art";

export type OrderRow = {
  id: number;
  number: string;
  createdAt: string;
  shipBy: string | null;
  status: string;
  statusLabel: string;
  returnLabel: string | null;
  fullName: string;
  email: string;
  phone: string;
  city: string;
  district: string;
  isMember: boolean;
  note: string;
  subtotalKurus: number;
  discountKurus: number;
  shippingKurus: number;
  totalKurus: number;
  couponCode: string | null;
  carrier: string | null;
  trackingNumber: string | null;
  paymentMethod: string;
  billingType: string;
  billingName: string | null;
  billingTaxOffice: string | null;
  billingTaxNumber: string | null;
  invoiceNumber: string | null;
  items: {
    id: number;
    name: string;
    sku: string;
    barcode: string | null;
    colorName: string;
    colorHex: string;
    sizeLabel: string | null;
    artKind: string;
    imagePath: string | null;
    quantity: number;
    fromStock: number;
    toProduce: number;
    unitPriceKurus: number;
  }[];
};

const dateFormat = new Intl.DateTimeFormat("tr-TR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Istanbul" });

function statusClass(status: string) {
  if (status === "paid") return "bg-accent-tint text-made";
  if (["preparing", "shipped", "delivered"].includes(status)) return "bg-green-50 text-stock";
  if (status === "pending_payment") return "bg-paper text-muted";
  return "bg-red-50 text-danger";
}

function Remaining({ shipBy, status, now }: { shipBy: string | null; status: string; now: number }) {
  if (!shipBy || !["paid", "preparing"].includes(status)) return null;
  const minutes = Math.round((new Date(shipBy).getTime() - now) / 60_000);
  const abs = Math.abs(minutes);
  const days = Math.floor(abs / 1440);
  const hours = Math.floor((abs % 1440) / 60);
  const span = days > 0 ? `${days} gün ${hours} saat` : `${hours} saat ${abs % 60} dk`;
  if (minutes < 0) {
    return (
      <p className="mt-1 flex items-center gap-1 text-[13px] font-medium text-danger">
        <AlertTriangle aria-hidden className="size-3.5" /> {span} gecikti
      </p>
    );
  }
  return (
    <p className={`mt-1 flex items-center gap-1 text-[13px] ${minutes < 1440 ? "font-medium text-made" : "text-muted"}`}>
      <Clock aria-hidden className="size-3.5" /> Kargoya kalan: {span}
    </p>
  );
}

function InvoiceCell({ order }: { order: OrderRow }) {
  const [pending, start] = useTransition();
  const [value, setValue] = useState("");
  if (!["paid", "preparing", "shipped", "delivered"].includes(order.status)) return null;
  return (
    <div className="mt-2 border-t border-line pt-2">
      <p className="font-medium">
        Fatura: {order.billingType === "corporate" ? "Kurumsal" : "Bireysel"}
      </p>
      {order.billingName && <p className="text-muted">{order.billingName}</p>}
      {order.billingTaxNumber && <p className="price text-muted">{order.billingTaxOffice}, {order.billingTaxNumber}</p>}
      {order.invoiceNumber ? (
        <p className="price text-stock">Kesildi: {order.invoiceNumber}</p>
      ) : (
        <form
          className="mt-1 flex gap-1"
          onSubmit={(event) => {
            event.preventDefault();
            start(async () => void (await invoiceAction(order.id, value)));
          }}
        >
          <input required aria-label={`${order.number} fatura numarası`} placeholder="Fatura no" value={value} onChange={(e) => setValue(e.target.value)} className="field !min-h-8 min-w-0 !px-2 !py-0.5 text-[13px]" />
          <button type="submit" disabled={pending} className="btn btn-ghost !min-h-8 !px-2 !py-0.5 !text-[13px]">Kaydet</button>
        </form>
      )}
    </div>
  );
}

function RowActions({ order, carriers }: { order: OrderRow; carriers: string[] }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [carrier, setCarrier] = useState(carriers[0] ?? "");
  const [tracking, setTracking] = useState("");

  const run = (next: string, shipCarrier?: string, shipTracking?: string) =>
    start(async () => {
      setError(await orderRowAction(order.id, next, shipCarrier, shipTracking));
    });

  return (
    <div className="space-y-2">
      <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-medium ${statusClass(order.status)}`}>{order.statusLabel}</span>
      {order.returnLabel && (
        <Link href="/admin/iadeler" className="block rounded-lg bg-red-50 px-2 py-1 text-xs font-medium text-danger">İade: {order.returnLabel}</Link>
      )}

      {order.status === "pending_payment" && order.paymentMethod === "bank_transfer" && (
        <>
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              if (window.confirm(`${formatTry(order.totalKurus)} hesabına geçti mi? Sipariş ödendi olarak işaretlenir.`)) {
                start(async () => setError(await bankTransferAction(order.id, true)));
              }
            }}
            className="btn btn-primary w-full !min-h-9 !py-1 !text-[13px]"
          >
            Havale geldi
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              if (window.confirm("Havale gelmedi olarak işaretlensin mi? Stok ve kupon geri verilir.")) {
                start(async () => setError(await bankTransferAction(order.id, false)));
              }
            }}
            className="btn btn-ghost w-full !min-h-9 !py-1 !text-[13px]"
          >
            Havale gelmedi
          </button>
        </>
      )}

      {order.status === "paid" && (
        <button type="button" disabled={pending} onClick={() => run("preparing")} className="btn btn-primary w-full !min-h-9 !py-1 !text-[13px]">
          İşleme al
        </button>
      )}

      {order.status === "preparing" && (
        <form
          className="space-y-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            run("shipped", carrier, tracking);
          }}
        >
          <select aria-label={`${order.number} kargo firması`} value={carrier} onChange={(e) => setCarrier(e.target.value)} className="field !min-h-9 !py-1 text-[13px]">
            {carriers.map((name) => <option key={name}>{name}</option>)}
          </select>
          <input
            required
            aria-label={`${order.number} takip numarası`}
            placeholder="Takip numarası"
            value={tracking}
            onChange={(e) => setTracking(e.target.value)}
            className="field !min-h-9 !py-1 text-[13px]"
          />
          <button type="submit" disabled={pending} className="btn btn-primary w-full !min-h-9 !py-1 !text-[13px]">Kargoya ver</button>
        </form>
      )}

      {order.status === "shipped" && (
        <button type="button" disabled={pending} onClick={() => run("delivered")} className="btn btn-primary w-full !min-h-9 !py-1 !text-[13px]">
          Teslim edildi
        </button>
      )}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
        <Link href={`/admin/siparisler/${order.id}`} className="underline">Detay</Link>
        {["paid", "preparing", "shipped"].includes(order.status) && (
          <Link href={`/admin/siparisler/etiket?ids=${order.id}`} target="_blank" className="flex items-center gap-1 underline">
            <Printer aria-hidden className="size-3.5" /> Etiket
          </Link>
        )}
        {["paid", "preparing"].includes(order.status) && (
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              if (window.confirm(`${order.number} iptal edilsin mi? Stok ve kupon geri verilir, ücret iadesini ayrıca yapman gerekir.`)) run("cancelled");
            }}
            className="text-danger underline"
          >
            İptal
          </button>
        )}
      </div>
      {error && <p role="alert" className="text-[13px] font-medium text-danger">{error}</p>}
    </div>
  );
}

export function OrderTable({ orders, now, carriers }: { orders: OrderRow[]; now: number; carriers: string[] }) {
  const [selected, setSelected] = useState<number[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const allSelected = orders.length > 0 && orders.every((order) => selected.includes(order.id));
  const visibleSelected = selected.filter((id) => orders.some((order) => order.id === id));

  const bulk = (next: string) =>
    start(async () => {
      const { done, failed } = await bulkOrderAction(visibleSelected, next);
      setMessage(`${done} sipariş güncellendi.${failed ? ` ${failed} sipariş bu duruma geçemediği için atlandı.` : ""}`);
      setSelected([]);
    });

  return (
    <>
      <div className="mb-2 flex min-h-11 flex-wrap items-center gap-2">
        <span className="price text-sm text-muted">{visibleSelected.length} seçili</span>
        <button type="button" disabled={pending || !visibleSelected.length} onClick={() => bulk("preparing")} className="btn btn-ghost !min-h-9 !py-1 !text-[13px] disabled:opacity-40">
          Seçilenleri işleme al
        </button>
        <button type="button" disabled={pending || !visibleSelected.length} onClick={() => bulk("delivered")} className="btn btn-ghost !min-h-9 !py-1 !text-[13px] disabled:opacity-40">
          Teslim edildi yap
        </button>
        {visibleSelected.length > 0 ? (
          <Link href={`/admin/siparisler/etiket?ids=${visibleSelected.join(",")}`} target="_blank" className="btn btn-ghost !min-h-9 !py-1 !text-[13px]">
            <Printer aria-hidden className="size-3.5" /> Etiket yazdır
          </Link>
        ) : (
          <span className="btn btn-ghost !min-h-9 cursor-not-allowed !py-1 !text-[13px] opacity-40">
            <Printer aria-hidden className="size-3.5" /> Etiket yazdır
          </span>
        )}
        {message && <p role="status" className="text-sm font-medium text-stock">{message}</p>}
      </div>

      {/* Telefon: her sipariş bir kart; tablo yana kaymaz. */}
      <ul className="space-y-2 md:hidden">
        {orders.map((order) => (
          <li key={order.id} className={`rounded-[20px] border border-line p-3 ${selected.includes(order.id) ? "bg-brand-tint" : "bg-white"}`}>
            <div className="flex items-start gap-3">
              <input
                type="checkbox"
                aria-label={`${order.number} seç`}
                checked={selected.includes(order.id)}
                onChange={(e) => setSelected((current) => (e.target.checked ? [...current, order.id] : current.filter((id) => id !== order.id)))}
                className="mt-1 size-5 accent-brand"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <Link href={`/admin/siparisler/${order.id}`} className="price font-semibold hover:underline">{order.number}</Link>
                  <span className="price font-display font-semibold">{formatTry(order.totalKurus)}</span>
                </div>
                <p className="text-[13px] text-muted">{order.fullName} · {order.district} / {order.city}</p>
                <p className="price text-[12px] text-muted">{dateFormat.format(new Date(order.createdAt))}</p>
                <ul className="mt-2 flex gap-1.5">
                  {order.items.slice(0, 4).map((item) => (
                    <li key={item.id} className="relative size-11 shrink-0 rounded-lg bg-paper p-0.5" title={item.name}>
                      {item.imagePath ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={imageUrl(item.imagePath, true)} alt={item.name} loading="lazy" className="size-full object-contain" />
                      ) : (
                        <FurnitureArt kind={item.artKind} color={item.colorHex} className="size-full" />
                      )}
                      {item.quantity > 1 && <span className="price absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full bg-brand text-[10px] font-semibold text-white">{item.quantity}</span>}
                    </li>
                  ))}
                  {order.items.length > 4 && <li className="price flex size-11 items-center justify-center rounded-lg bg-paper text-[12px] font-semibold">+{order.items.length - 4}</li>}
                </ul>
                {order.note && <p className="mt-2 line-clamp-2 rounded-lg bg-accent-tint px-2 py-1 text-[13px] break-words">Not: {order.note}</p>}
                <div className="mt-2 border-t border-line pt-2">
                  <RowActions order={order} carriers={carriers} />
                </div>
              </div>
            </div>
          </li>
        ))}
        {orders.length === 0 && <li className="rounded-[20px] border border-line bg-white px-4 py-10 text-center text-sm text-muted">Bu sekmede veya filtrelerde sipariş yok.</li>}
      </ul>

      <div className="hidden overflow-x-auto rounded-[20px] border border-line bg-white md:block">
        <table className="w-full min-w-[980px] text-sm">
          <thead className="border-b border-line bg-paper text-left text-[13px] text-muted">
            <tr>
              <th className="w-10 px-3 py-2.5">
                <input
                  type="checkbox"
                  aria-label="Tümünü seç"
                  checked={allSelected}
                  onChange={(e) => setSelected(e.target.checked ? orders.map((order) => order.id) : [])}
                  className="size-4 accent-brand"
                />
              </th>
              <th className="w-[180px] px-3 py-2.5 font-medium">Sipariş</th>
              <th className="w-[170px] px-3 py-2.5 font-medium">Alıcı</th>
              <th className="px-3 py-2.5 font-medium">Ürünler</th>
              <th className="w-[170px] px-3 py-2.5 font-medium">Tutar ve fatura</th>
              <th className="w-[200px] px-3 py-2.5 font-medium">Durum, kargo ve işlem</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line align-top">
            {orders.map((order) => (
              <tr key={order.id} className={selected.includes(order.id) ? "bg-brand-tint" : ""}>
                <td className="px-3 py-3">
                  <input
                    type="checkbox"
                    aria-label={`${order.number} seç`}
                    checked={selected.includes(order.id)}
                    onChange={(e) => setSelected((current) => (e.target.checked ? [...current, order.id] : current.filter((id) => id !== order.id)))}
                    className="size-4 accent-brand"
                  />
                </td>
                <td className="px-3 py-3">
                  <div className="flex items-center gap-1">
                    <Link href={`/admin/siparisler/${order.id}`} className="price font-medium hover:underline">{order.number}</Link>
                    <button
                      type="button"
                      aria-label={`${order.number} kopyala`}
                      onClick={() => void navigator.clipboard?.writeText(order.number)}
                      className="flex size-7 items-center justify-center rounded-md text-muted hover:bg-paper"
                    >
                      <Copy aria-hidden className="size-3.5" />
                    </button>
                  </div>
                  <p className="price text-[13px] text-muted">{dateFormat.format(new Date(order.createdAt))}</p>
                  <Remaining shipBy={order.shipBy} status={order.status} now={now} />
                </td>
                <td className="px-3 py-3">
                  <p className="font-medium">{order.fullName}</p>
                  <p className="text-[13px] text-muted">{order.district} / {order.city}</p>
                  <p className="price text-[13px] text-muted">{order.phone}</p>
                  <p className="text-[13px] text-muted">{order.isMember ? "Üye" : "Üyeliksiz"}</p>
                  {order.note && <p className="mt-1 line-clamp-3 rounded-lg bg-accent-tint px-2 py-1 text-[13px] break-words" title={order.note}>Not: {order.note}</p>}
                </td>
                <td className="px-3 py-3">
                  <ul className="space-y-2">
                    {order.items.map((item) => (
                      <li key={item.id} className="flex gap-2.5">
                        <span className="relative size-12 shrink-0 rounded-lg bg-paper p-0.5">
                          {item.imagePath ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={imageUrl(item.imagePath, true)} alt="" loading="lazy" className="size-full object-contain" />
                          ) : (
                            <FurnitureArt kind={item.artKind} color={item.colorHex} className="size-full" />
                          )}
                          <span className="price absolute -top-1.5 -left-1.5 flex size-5 items-center justify-center rounded-full bg-brand text-[11px] font-semibold text-white">{item.quantity}</span>
                        </span>
                        <span className="min-w-0 text-[13px]">
                          <span className="line-clamp-2 font-medium text-ink" title={item.name}>{item.name}</span>
                          <span className="block truncate text-muted" title={`Stok kodu: ${item.sku}${item.barcode ? `, barkod: ${item.barcode}` : ""}`}>
                            {item.colorName}
                            {item.sizeLabel && `, ${item.sizeLabel} cm`}
                            <span className="price"> · {item.sku}</span>
                          </span>
                          <span className="price block">
                            {formatTry(item.unitPriceKurus)}
                            {item.fromStock > 0 && <span className="text-stock">, {item.fromStock} stoktan</span>}
                            {item.toProduce > 0 && <span className="text-made">, {item.toProduce} üretilecek</span>}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </td>
                <td className="price px-3 py-3 text-[13px]">
                  <p className="font-display text-base font-semibold">{formatTry(order.totalKurus)}</p>
                  {order.discountKurus > 0 && <p className="text-stock">İndirim: {formatTry(order.discountKurus)}</p>}
                  {order.couponCode && <p className="text-muted">Kupon: {order.couponCode}</p>}
                  <p className="text-muted">Kargo: {order.shippingKurus ? formatTry(order.shippingKurus) : "Ücretsiz"}</p>
                  {order.paymentMethod === "bank_transfer" && <p className="font-medium text-made">Havale</p>}
                  <InvoiceCell order={order} />
                </td>
                <td className="px-3 py-3">
                  {order.trackingNumber && (
                    <p className="mb-2 text-[13px]">
                      <span className="font-medium">{order.carrier}</span>
                      <span className="price block break-all text-muted">{order.trackingNumber}</span>
                    </p>
                  )}
                  <RowActions order={order} carriers={carriers} />
                </td>
              </tr>
            ))}
            {orders.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-14 text-center text-muted">Bu sekmede veya filtrelerde sipariş yok.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
