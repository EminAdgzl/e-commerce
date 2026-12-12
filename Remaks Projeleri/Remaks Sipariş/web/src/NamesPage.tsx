import { Check, Pencil, Search, Trash2, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import type { ImportResult, MissingCode, ProductName } from '../../server/names.ts';
import { nameKey, parseNameSheets, type NameSheet } from '../../server/nameTemplate.ts';
import { Logo } from './App.tsx';
import { postJson } from './Auth.tsx';
import { MARKETPLACE_NAME } from './view.ts';

interface NamesResponse {
  names: ProductName[];
  missing: MissingCode[];
  result?: ImportResult;
}

const count = (n: number) => n.toLocaleString('tr-TR');
const dateFormat = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Istanbul' });
/** Tanımlı isimler listesinde bir kerede gösterilen satır; arama daraltır. */
const LIST_LIMIT = 200;

/**
 * Ürün isimleri: stok kodlarının depodaki gerçek adları. Sipariş Excel'inde "İsim" sütunu ve pivot tablo buradan dolar.
 * Üstte ismi olmayan kodlar (Excel'de "Yok" çıkanlar), altta tanımlı bütün isimler durur.
 */
export function NamesPage() {
  const [data, setData] = useState<NamesResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [rowError, setRowError] = useState<{ code: string; message: string } | null>(null);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string; details: string[] } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = async () => {
    try {
      const response = await fetch('/api/names');
      if (!response.ok) throw new Error();
      setData((await response.json()) as NamesResponse);
      setError(null);
    } catch {
      setError('İsim listesi alınamadı. Sayfayı yenileyip tekrar deneyin.');
    }
  };

  useEffect(() => {
    void load();
  }, []);

  /** Aynı isim farklı kodlara verildiğinde yazım birliği için öneri listesi. */
  const knownNames = useMemo(() => [...new Set((data?.names ?? []).map((n) => n.name))].sort((a, b) => a.localeCompare(b, 'tr')), [data]);

  const filtered = useMemo(() => {
    const names = data?.names ?? [];
    const q = query.trim().toLocaleLowerCase('tr');
    if (!q) return names;
    const qKey = nameKey(query);
    return names.filter((n) => n.code.includes(qKey) || n.name.toLocaleLowerCase('tr').includes(q));
  }, [data, query]);

  const save = async (code: string, value: string) => {
    const name = value.replace(/\s+/g, ' ').trim();
    if (!name) {
      setRowError({ code, message: 'İsim yazın.' });
      return;
    }
    setBusy(code);
    setRowError(null);
    try {
      setData(await postJson<NamesResponse>('/api/names', { code, name }));
      setDrafts(({ [code]: _, ...rest }) => rest);
      setEditing(null);
    } catch (e) {
      setRowError({ code, message: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const remove = async (code: string) => {
    setBusy(code);
    setRowError(null);
    try {
      setData(await postJson<NamesResponse>('/api/names/delete', { code }));
    } catch (e) {
      setRowError({ code, message: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const onKey = (event: KeyboardEvent<HTMLInputElement>, code: string) => {
    if (event.key === 'Enter') void save(code, event.currentTarget.value);
    if (event.key === 'Escape') {
      setDrafts(({ [code]: _, ...rest }) => rest);
      setEditing(null);
    }
  };

  const importTemplate = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setImporting(true);
    setNotice(null);
    try {
      const { newWorkbook } = await import('./export/excel.ts');
      const workbook = await newWorkbook(Date.now());
      await workbook.xlsx.load(await file.arrayBuffer());
      const sheets: NameSheet[] = workbook.worksheets.map((sheet) => {
        const rows: unknown[][] = [];
        sheet.eachRow({ includeEmpty: true }, (row) => rows.push((row.values as unknown[]).slice(1)));
        return { name: sheet.name, rows };
      });
      const parsed = parseNameSheets(sheets);
      if (parsed.rows.length === 0) {
        setNotice({ ok: false, text: 'Dosyada "KOD" ve "ürün ismi" başlıklı sütun bulunamadı. Şablonun ilk sayfalarından birinde bu iki başlık olmalı.', details: [] });
        return;
      }
      const response = await postJson<NamesResponse>('/api/names/import', { rows: parsed.rows });
      setData(response);
      const r = response.result!;
      const details = [
        `${count(r.added)} yeni, ${count(r.changed)} değişen, ${count(r.removed)} şablondan çıkarılan isim.`,
        ...(r.keptManual > 0 ? [`${count(r.keptManual)} kodun panelde elle yazılan ismi korundu.`] : []),
        ...r.conflicts.slice(0, 8).map((c) => `${c.code} şablonda iki farklı isimle geçiyor; "${c.kept}" kullanıldı, "${c.ignored}" atlandı.`),
        ...(r.conflicts.length > 8 ? [`… ve ${count(r.conflicts.length - 8)} çakışma daha.`] : []),
      ];
      setNotice({ ok: true, text: `Şablon yüklendi: ${parsed.sheets.join(', ')} sayfasından ${count(r.read)} kod okundu.`, details });
    } catch (e) {
      setNotice({ ok: false, text: `Şablon yüklenemedi: ${(e as Error).message}`, details: [] });
    } finally {
      setImporting(false);
    }
  };

  const missing = data?.missing ?? [];
  const openMissing = missing.reduce((sum, m) => sum + m.openQty, 0);
  const shown = filtered.slice(0, LIST_LIMIT);

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Ürün isimleri</h1>
          <p className="page-sub">Sipariş Excel'indeki "İsim" sütunu ve pivot tablo bu listeden dolar</p>
        </div>
        <div className="actions">
          <button type="button" className="btn" disabled={importing} onClick={() => fileInput.current?.click()} title="KOD ve ürün ismi sütunları olan şablon Excel'i">
            <Upload size={18} aria-hidden="true" />
            {importing ? 'Yükleniyor' : 'Şablonu yükle'}
          </button>
          <input ref={fileInput} type="file" accept=".xlsx" hidden onChange={(e) => void importTemplate(e)} />
        </div>
      </header>

      {error && <p className="banner banner-error" role="alert">{error}</p>}
      {notice && (
        <div className={`banner ${notice.ok ? 'banner-success' : 'banner-error'}`} role="status">
          <span>
            {notice.text}
            {notice.details.length > 0 && (
              <ul className="import-details">
                {notice.details.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            )}
          </span>
        </div>
      )}

      {!data && !error && <p className="loading-note">İsimler yükleniyor…</p>}

      {data && (
        <>
          <section className="kpis kpis-3" aria-label="Özet">
            <div className={`kpi kpi-hero ${missing.length > 0 ? 'kpi-warn' : ''}`}>
              <p className="kpi-label">İsmi olmayan stok kodu</p>
              <p className="kpi-value">{count(missing.length)}</p>
              <p className="kpi-foot">Excel'de "Yok" yazılır; aşağıdan isim verin</p>
            </div>
            <div className="kpi">
              <p className="kpi-label">Açık siparişte isimsiz</p>
              <p className="kpi-value">{count(openMissing)} adet</p>
              <p className="kpi-foot">Onay bekleyen ve işlemdeki kalemler</p>
            </div>
            <div className="kpi">
              <p className="kpi-label">Tanımlı isim</p>
              <p className="kpi-value">{count(data.names.length)}</p>
              <p className="kpi-foot">{count(data.names.filter((n) => n.source === 'elle').length)} tanesi panelde yazıldı</p>
            </div>
          </section>

          <datalist id="bilinen-isimler">
            {knownNames.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>

          <section className="card">
            <div className="card-head">
              <h2 className="card-title">İsmi olmayan stok kodları</h2>
            </div>
            <p className="card-note">
              Son 60 günün ve açık siparişlerin stok kodları. İsim yazıp Enter'a basın; bir sonraki Excel'de doğru gelir. Sonundaki "_1", "_2" ekleri aynı ürün sayılır.
            </p>
            {missing.length === 0 ? (
              <p className="empty-note">Bütün stok kodlarının ismi var.</p>
            ) : (
              <div className="table-wrap">
                <table className="rank-table names-table missing-table">
                  <thead>
                    <tr>
                      <th scope="col">Stok kodu ve pazaryerindeki ad</th>
                      <th scope="col">Pazaryeri</th>
                      <th scope="col" className="num">Açık adet</th>
                      <th scope="col" className="num">60 gün</th>
                      <th scope="col" className="col-name">İsim</th>
                    </tr>
                  </thead>
                  <tbody>
                    {missing.map((m) => {
                      const value = drafts[m.code] ?? '';
                      return (
                        <tr key={m.code}>
                          <td>
                            <span className="sku">{m.code}</span>
                            <span className="product product-flat">{m.productName}</span>
                          </td>
                          <td>
                            <span className="names-logos">
                              {m.marketplaces.map((mp) => (
                                <span key={mp} title={MARKETPLACE_NAME[mp]}>
                                  <Logo code={mp} name={MARKETPLACE_NAME[mp]} size={22} />
                                </span>
                              ))}
                            </span>
                          </td>
                          <td className="num">{m.openQty > 0 ? <strong>{count(m.openQty)}</strong> : <span className="none">0</span>}</td>
                          <td className="num">{count(m.qty)}</td>
                          <td className="col-name">
                            <div className="name-edit">
                              <input
                                className="name-input"
                                list="bilinen-isimler"
                                placeholder="Gerçek ürün adı"
                                aria-label={`${m.code} ismi`}
                                value={value}
                                maxLength={200}
                                onChange={(e) => setDrafts((d) => ({ ...d, [m.code]: e.target.value }))}
                                onKeyDown={(e) => onKey(e, m.code)}
                                disabled={busy === m.code}
                              />
                              <button type="button" className="btn btn-icon" disabled={busy === m.code || !value.trim()} onClick={() => void save(m.code, value)} aria-label={`${m.code} ismini kaydet`} title="Kaydet">
                                <Check size={18} aria-hidden="true" />
                              </button>
                            </div>
                            {rowError?.code === m.code && <small className="note-danger">{rowError.message}</small>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card">
            <div className="card-head">
              <h2 className="card-title">Tanımlı isimler</h2>
              <div className="card-tools">
                <label className="search search-sm">
                  <Search size={18} aria-hidden="true" />
                  <span className="visually-hidden">İsim ya da stok kodu ara</span>
                  <input type="search" placeholder="Stok kodu ya da isim ara" value={query} onChange={(e) => setQuery(e.target.value)} />
                </label>
              </div>
            </div>
            {filtered.length > LIST_LIMIT && (
              <p className="card-note">{count(filtered.length)} sonuçtan ilk {LIST_LIMIT} tanesi gösteriliyor; aramayla daraltın.</p>
            )}
            {shown.length === 0 ? (
              <p className="empty-note">{query ? 'Aramaya uyan isim yok.' : 'Henüz isim yok. "Şablonu yükle" ile başlayın.'}</p>
            ) : (
              <div className="table-wrap">
                <table className="rank-table names-table defined-table">
                  <thead>
                    <tr>
                      <th scope="col">Stok kodu</th>
                      <th scope="col" className="col-name">İsim</th>
                      <th scope="col">Kaynak</th>
                      <th scope="col" className="col-actions"><span className="visually-hidden">İşlem</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((n) => (
                      <tr key={n.code}>
                        <td><span className="sku">{n.code}</span></td>
                        <td className="col-name">
                          {editing === n.code ? (
                            <div className="name-edit">
                              <input
                                className="name-input"
                                list="bilinen-isimler"
                                aria-label={`${n.code} ismi`}
                                autoFocus
                                maxLength={200}
                                value={drafts[n.code] ?? n.name}
                                onChange={(e) => setDrafts((d) => ({ ...d, [n.code]: e.target.value }))}
                                onKeyDown={(e) => onKey(e, n.code)}
                                disabled={busy === n.code}
                              />
                              <button type="button" className="btn btn-icon" disabled={busy === n.code} onClick={() => void save(n.code, drafts[n.code] ?? n.name)} aria-label="Kaydet" title="Kaydet">
                                <Check size={18} aria-hidden="true" />
                              </button>
                            </div>
                          ) : (
                            n.name
                          )}
                          {rowError?.code === n.code && <small className="note-danger">{rowError.message}</small>}
                        </td>
                        <td>
                          {n.source === 'sablon' ? 'Şablon' : 'Elle'}
                          <small className="muted-line">
                            {n.source === 'elle' && n.updatedBy ? `${n.updatedBy}, ` : ''}
                            {dateFormat.format(n.updatedAt)}
                          </small>
                        </td>
                        <td className="col-actions">
                          {editing !== n.code && (
                            <span className="row-actions">
                              <button type="button" className="btn btn-quiet btn-icon" onClick={() => setEditing(n.code)} aria-label={`${n.code} ismini düzelt`} title="Düzelt">
                                <Pencil size={17} aria-hidden="true" />
                              </button>
                              {n.source === 'elle' && (
                                <button type="button" className="btn btn-quiet btn-icon" disabled={busy === n.code} onClick={() => void remove(n.code)} aria-label={`${n.code} ismini sil`} title="Sil">
                                  <Trash2 size={17} aria-hidden="true" />
                                </button>
                              )}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}
