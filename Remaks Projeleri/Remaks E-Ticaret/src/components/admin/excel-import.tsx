"use client";

import { Download, FileSpreadsheet } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

type Line = { rowNumber: number; sku: string; kind: "update" | "create" | "unchanged" | "error"; message: string };
type Result = { updated: number; created: number; unchanged: number; errors: Line[] };

const KIND = {
  update: { label: "Güncellenecek", className: "bg-accent-tint text-made" },
  create: { label: "Yeni", className: "bg-green-50 text-stock" },
  unchanged: { label: "Değişiklik yok", className: "bg-paper text-muted" },
  error: { label: "Hatalı", className: "bg-red-50 text-danger" },
};

const LIST_LIMIT = 300;

export function ExcelImport() {
  const [file, setFile] = useState<File | null>(null);
  const [lines, setLines] = useState<Line[] | null>(null);
  const [recognized, setRecognized] = useState<string[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function send(selected: File, mode: "onizle" | "uygula") {
    const form = new FormData();
    form.set("dosya", selected);
    form.set("mod", mode);
    const response = await fetch("/api/admin/urun-excel", { method: "POST", body: form });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? "Dosya işlenemedi.");
    return data;
  }

  async function preview(selected: File | null) {
    setFile(selected);
    setLines(null);
    setResult(null);
    setError(null);
    if (!selected) return;
    setBusy(true);
    try {
      const data = await send(selected, "onizle");
      setLines(data.lines);
      setRecognized(data.recognized);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    if (!file || !window.confirm("Değişiklikler ürünlere uygulansın mı?")) return;
    setBusy(true);
    setError(null);
    try {
      const data = await send(file, "uygula");
      setResult(data.result);
      setLines(null);
      setFile(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const count = (kind: Line["kind"]) => lines?.filter((line) => line.kind === kind).length ?? 0;
  const applicable = count("update") + count("create");

  return (
    <div className="space-y-4">
      <section className="rounded-[20px] border border-line bg-white p-5">
        <h2 className="text-lg font-medium">Nasıl çalışır?</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
          <li>Stok kodu sistemde varsa o satır güncellenir, yoksa yeni ürün olarak eklenir.</li>
          <li>Boş bırakılan hücreler değiştirilmez. Yalnızca fiyat ve stok sütunuyla da yükleyebilirsin.</li>
          <li>Aynı model koduna sahip satırlar tek ürünün renkleri olur. Yeni ürünler taslak olarak eklenir, sen yayına alırsın.</li>
          <li>Önce ne olacağını görürsün, onaylamadan hiçbir şey değişmez.</li>
        </ul>
        <div className="mt-3 flex flex-wrap gap-2">
          <a href="/admin/urunler/disa-aktar?sablon=1" className="btn btn-ghost !text-[13px]"><Download aria-hidden className="size-4" /> Boş şablonu indir</a>
          <a href="/admin/urunler/disa-aktar?sekme=tum" className="btn btn-ghost !text-[13px]"><Download aria-hidden className="size-4" /> Mevcut ürünleri indir</a>
        </div>
      </section>

      <label className="flex min-h-32 cursor-pointer flex-col items-center justify-center gap-1 rounded-[20px] border-2 border-dashed border-line bg-white p-6 text-center hover:border-ink">
        <FileSpreadsheet aria-hidden className="size-7 text-muted" />
        <span className="font-medium">{busy ? "Dosya işleniyor" : file ? file.name : "Excel dosyası seç (.xlsx)"}</span>
        <span className="text-[13px] text-muted">En fazla 10.000 satır, 20 MB</span>
        <input
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          disabled={busy}
          onChange={(e) => void preview(e.target.files?.[0] ?? null)}
          className="sr-only"
        />
      </label>

      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-medium text-danger">{error}</p>}

      {result && (
        <section role="status" className="rounded-[20px] bg-green-50 p-5">
          <h2 className="text-lg font-medium text-stock">Excel uygulandı.</h2>
          <p className="price mt-1 text-sm">
            {result.updated} satır güncellendi, {result.created} yeni satır eklendi, {result.unchanged} satır aynı kaldı
            {result.errors.length > 0 && `, ${result.errors.length} hatalı satır atlandı`}.
          </p>
          <Link href="/admin/urunler?sekme=taslak" className="btn btn-primary mt-3 !text-[13px]">Taslak ürünlere git</Link>
          {result.errors.length > 0 && <LineTable lines={result.errors} />}
        </section>
      )}

      {lines && (
        <section className="rounded-[20px] border border-line bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-medium">Önizleme</h2>
            <button type="button" disabled={busy || applicable === 0} onClick={() => void apply()} className="btn btn-primary disabled:opacity-40">
              {applicable} satırı uygula
            </button>
          </div>
          <p className="price mt-1 text-sm text-muted">
            {count("update")} güncellenecek, {count("create")} yeni, {count("unchanged")} değişmeyecek, {count("error")} hatalı.
            Tanınan sütunlar: {recognized.join(", ")}.
          </p>
          {count("error") > 0 && <p className="mt-1 text-sm font-medium text-danger">Hatalı satırlar uygulanmaz, diğerleri uygulanır.</p>}
          <LineTable lines={[...lines].sort((a, b) => Number(b.kind === "error") - Number(a.kind === "error"))} />
        </section>
      )}
    </div>
  );
}

function LineTable({ lines }: { lines: Line[] }) {
  return (
    <div className="mt-3 max-h-[480px] overflow-auto rounded-xl border border-line bg-white">
      <table className="w-full text-[13px]">
        <thead className="sticky top-0 bg-paper text-left text-muted">
          <tr>
            <th className="px-3 py-2 font-medium">Satır</th>
            <th className="px-3 py-2 font-medium">Stok kodu</th>
            <th className="px-3 py-2 font-medium">Sonuç</th>
            <th className="px-3 py-2 font-medium">Ayrıntı</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {lines.slice(0, LIST_LIMIT).map((line) => (
            <tr key={line.rowNumber}>
              <td className="price px-3 py-1.5">{line.rowNumber}</td>
              <td className="px-3 py-1.5">{line.sku || "Yok"}</td>
              <td className="px-3 py-1.5"><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${KIND[line.kind].className}`}>{KIND[line.kind].label}</span></td>
              <td className="px-3 py-1.5">{line.message}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {lines.length > LIST_LIMIT && <p className="p-2 text-[13px] text-muted">İlk {LIST_LIMIT} satır gösteriliyor.</p>}
    </div>
  );
}
