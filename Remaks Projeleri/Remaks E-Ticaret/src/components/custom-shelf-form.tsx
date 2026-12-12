"use client";

import { CheckCircle2, LogIn, Plus, Send, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { askQuestionAction } from "@/app/(store)/engagement-actions";

type Row = { key: number; width: string; depth: string; count: string; color: string };

const MAX_ROWS = 10;
const digits = (value: string) => value.replace(/\D/g, "").slice(0, 3);

/**
 * Özel ölçü raf talebi: müşteri istediği kadar ölçü satırı ekler (genişlik, derinlik, adet, renk).
 * Talep o ürüne tek soru olarak düşer, panelde fiyatla cevaplanır; cevap bu sayfada ve Hesabım > Sorularım'da görünür.
 */
export function CustomShelfForm({ productId, colors, loggedIn }: { productId: number; colors: { name: string; hex: string }[]; loggedIn: boolean }) {
  const firstColor = colors[0]?.name ?? "";
  const [rows, setRows] = useState<Row[]>([{ key: 1, width: "", depth: "", count: "1", color: firstColor }]);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string[] | null>(null);
  const [pending, start] = useTransition();

  const update = (key: number, patch: Partial<Row>) => setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  const addRow = () =>
    setRows((current) => {
      const last = current.at(-1);
      return [...current, { key: (last?.key ?? 0) + 1, width: "", depth: last?.depth ?? "", count: "1", color: last?.color ?? firstColor }];
    });

  const problemOf = (row: Row) => {
    const w = Number(row.width);
    const d = Number(row.depth);
    const n = Number(row.count);
    if (!row.width || !row.depth) return "ölçü eksik";
    if (w < 10 || w > 300) return "genişlik 10–300 cm olmalı";
    if (d < 10 || d > 80) return "derinlik 10–80 cm olmalı";
    if (!Number.isInteger(n) || n < 1 || n > 50) return "adet 1–50 olmalı";
    return null;
  };

  const lineOf = (row: Row) => `${row.width} x ${row.depth} cm, ${row.count} adet${row.color ? `, ${row.color}` : ""}`;
  const totalCount = rows.reduce((sum, row) => sum + (Number(row.count) || 0), 0);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const bad = rows.map((row, index) => ({ index, problem: problemOf(row) })).find((item) => item.problem);
    if (bad) {
      setError(`${bad.index + 1}. ölçü: ${bad.problem}.`);
      return;
    }
    const lines = rows.map(lineOf);
    const text = `Özel ölçü raf talebi: ${lines.length === 1 ? lines[0] : lines.map((line, index) => `${index + 1}) ${line}`).join("; ")}.${note.trim() ? ` Not: ${note.trim()}` : ""}`;
    setError(null);
    start(async () => {
      const result = await askQuestionAction(productId, text);
      if (result.error) {
        setError(result.error);
        return;
      }
      setSent(lines);
    });
  };

  if (sent) {
    return (
      <div role="status" className="rounded-[20px] bg-green-50 p-5 text-stock">
        <CheckCircle2 aria-hidden className="size-8" />
        <p className="card-title mt-2 text-ink">Talebin alındı</p>
        <ul className="mt-2 space-y-0.5 text-[15px] text-ink/80">
          {sent.map((line) => <li key={line}>{line}</li>)}
        </ul>
        <p className="mt-2 text-[15px] text-ink/80">Fiyatı soru-cevap üzerinden yazacağız. Cevap bu sayfada &quot;Senin taleplerin&quot; bölümünde ve Hesabım &gt; Sorularım&apos;da görünür.</p>
        <button
          type="button"
          onClick={() => {
            setSent(null);
            setRows([{ key: 1, width: "", depth: "", count: "1", color: firstColor }]);
            setNote("");
          }}
          className="btn btn-ghost mt-3 min-h-11"
        >
          Yeni talep gönder
        </button>
      </div>
    );
  }

  const field = "field mt-1 !min-h-[48px] text-base font-semibold";
  return (
    <form onSubmit={submit} className="rounded-[20px] bg-white p-4 shadow-xl shadow-black/10 md:p-6">
      <p className="card-title">Ölçülerini yaz, fiyatını gönderelim</p>
      <p className="mt-1 text-[13px] text-muted">Kalınlık 18 mm. Dolabının iç genişliğinden 2–3 mm eksik yazman yeterli, rafı biz ona göre keseriz.</p>

      <ol className="mt-3 space-y-2.5">
        {rows.map((row, index) => (
          <li key={row.key} className="rounded-2xl border border-line bg-paper/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold">{index + 1}. ölçü</span>
              {rows.length > 1 && (
                <button type="button" aria-label={`${index + 1}. ölçüyü sil`} onClick={() => setRows((current) => current.filter((item) => item.key !== row.key))} className="flex size-9 items-center justify-center rounded-full text-danger hover:bg-red-50">
                  <Trash2 aria-hidden className="size-4" />
                </button>
              )}
            </div>
            <div className="mt-1 grid grid-cols-3 gap-2">
              <label className="text-[13px] font-medium">
                Genişlik
                <span className="relative block">
                  <input inputMode="numeric" value={row.width} onChange={(e) => update(row.key, { width: digits(e.target.value) })} placeholder="58" className={field} />
                  <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-[13px] text-muted">cm</span>
                </span>
              </label>
              <label className="text-[13px] font-medium">
                Derinlik
                <span className="relative block">
                  <input inputMode="numeric" value={row.depth} onChange={(e) => update(row.key, { depth: digits(e.target.value) })} placeholder="30" className={field} />
                  <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-[13px] text-muted">cm</span>
                </span>
              </label>
              <label className="text-[13px] font-medium">
                Adet
                <input inputMode="numeric" value={row.count} onChange={(e) => update(row.key, { count: digits(e.target.value) })} className={field} />
              </label>
            </div>
            {colors.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label={`${index + 1}. ölçünün rengi`}>
                {colors.map((option) => (
                  <button
                    key={option.name}
                    type="button"
                    role="radio"
                    aria-label={option.name}
                    aria-checked={option.name === row.color}
                    title={option.name}
                    onClick={() => update(row.key, { color: option.name })}
                    className="swatch h-9 w-8"
                    style={{ "--swatch": option.hex } as React.CSSProperties}
                  />
                ))}
                <span className="ml-1 text-[13px] font-medium">{row.color}</span>
              </div>
            )}
          </li>
        ))}
      </ol>

      {rows.length < MAX_ROWS && (
        <button type="button" onClick={addRow} className="btn btn-ghost mt-2.5 min-h-11 w-full border-2 border-dashed border-line">
          <Plus aria-hidden className="size-4" /> Ölçü ekle
        </button>
      )}

      <label className="mt-3 block text-sm font-medium">
        Not (isteğe bağlı)
        <textarea rows={2} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="Örneğin: köşeleri yuvarlatılmış olsun" className="field mt-1 font-normal" />
      </label>

      {error && <p role="alert" className="mt-2 rounded-xl bg-red-50 p-2.5 text-sm text-danger">{error}</p>}

      {loggedIn ? (
        <button type="submit" disabled={pending} className="btn mt-3 min-h-[52px] w-full bg-accent text-base text-white hover:bg-[#86500a] disabled:opacity-60">
          <Send aria-hidden className="size-5" /> {pending ? "Gönderiliyor" : `Fiyat iste (${rows.length} ölçü, ${totalCount} adet)`}
        </button>
      ) : (
        <Link href="/giris?sonra=%2Fozel-olcu-raf" className="btn mt-3 min-h-[52px] w-full bg-accent text-base text-white hover:bg-[#86500a]">
          <LogIn aria-hidden className="size-5" /> Fiyat istemek için giriş yap
        </Link>
      )}
      <p className="mt-2 text-center text-[13px] text-muted">Fiyatı genellikle aynı gün soru-cevaptan yazarız. Onaylarsan sipariş ürün sayfasından verilir.</p>
    </form>
  );
}
