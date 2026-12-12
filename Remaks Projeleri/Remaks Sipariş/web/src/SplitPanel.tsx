import { CircleAlert, CircleCheck, CircleHelp, Clock, History, Layers, LoaderCircle, Lock, Minus, PackageOpen, Plus, Scissors, Search, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { BoardGroup } from '../../server/board.ts';
import { BASE_LABEL, SPLIT_SUPPORT, SPLIT_UNSUPPORTED, type BaseMarketplace, type SplitGroup } from '../../server/domain.ts';
import type { SplitRecord } from '../../server/split.ts';
import { Logo } from './App.tsx';
import { Pager, storeName, useNow } from './CargoPanel.tsx';
import { CargoLogo } from './CargoLogo.tsx';
import { PAGE_SIZES, pageWindow, type PageSize } from './cargoView.ts';
import { OrderNo } from './CopyButton.tsx';
import { useFeedback } from './feedback.tsx';
import {
  bulkPlan,
  openSplitPackages,
  planEachLine,
  planEachUnit,
  planProblem,
  planShape,
  planToGroups,
  SPLIT_MAX_PACKAGES,
  splittablePackages,
  startPlan,
  withRemainder,
  type BulkRule,
  type Plan,
  type SplitRow,
} from './splitView.ts';
import { formatDeadline, formatFull } from './view.ts';
import { ActionBar, BarProgress, HelpNote, ResultCard, WorkTabs } from './Workflow.tsx';

/** Kabul edilen bölmeden sonra yeni paketler bu süre içinde listeye gelmezse uyarılır. */
const VERIFY_MS = 10 * 60_000;
/** Sunucudaki tekrar kilidiyle aynı: kabul edilen istekten sonra paket bu süre yeniden bölünmez. */
const REPEAT_MS = 30 * 60_000;
const PAGE_SIZE_KEY = 'remaks-bolme-sayfa';

type Filter = 'hepsi' | 'cok-urun' | 'cok-adet';

/** Son bölme gönderiminin özeti. */
interface SplitResult {
  at: number;
  ok: number;
  failed: number;
  skipped: number;
  firstError: string | null;
}

function savedPageSize(): PageSize {
  try {
    const value = Number(localStorage.getItem(PAGE_SIZE_KEY));
    return (PAGE_SIZES as readonly number[]).includes(value) ? (value as PageSize) : 25;
  } catch {
    return 25;
  }
}

const contentText = (row: SplitRow) => row.lines.map((l) => `${l.quantity > 1 ? `${l.quantity} × ` : ''}${l.productName}`).join(', ');

export function SplitPanel({ groups, allGroups, onReload }: { groups: BoardGroup[]; allGroups: BoardGroup[]; onReload: () => Promise<void> }) {
  const { toast } = useFeedback();
  const now = useNow(15_000);
  const everyRow = useMemo(() => splittablePackages(groups), [groups]);
  // Pazaryeri seçimi: Tümü ya da tek pazaryeri. Bölme kuralları pazaryerine göre değişir.
  const [market, setMarket] = useState<BaseMarketplace | null>(null);
  const markets = (Object.keys(SPLIT_SUPPORT) as BaseMarketplace[]).filter((b) => everyRow.some((r) => r.base === b));
  const rows = useMemo(() => (market ? everyRow.filter((r) => r.base === market) : everyRow), [everyRow, market]);
  const byOrder = useMemo(() => openSplitPackages(allGroups), [allGroups]);
  const openKeys = useMemo(() => new Set([...byOrder.values()].flat().map((r) => r.key)), [byOrder]);
  const [log, setLog] = useState<SplitRecord[]>([]);
  const [filter, setFilter] = useState<Filter>('hepsi');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [pageSize, setPageSize] = useState<PageSize>(savedPageSize);
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<SplitRow | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [lastResult, setLastResult] = useState<SplitResult | null>(null);
  const tableTop = useRef<HTMLDivElement>(null);
  const logRef = useRef<HTMLDetailsElement>(null);

  const loadLog = useCallback(async () => {
    try {
      const response = await fetch('/api/split/log');
      if (!response.ok) throw new Error();
      setLog(((await response.json()) as { log: SplitRecord[] }).log);
    } catch {
      toast({ tone: 'warning', title: 'Önceki bölme işlemleri yüklenemedi', text: 'Bölme yine çalışır; geçmiş sonuçlar görünmez.' });
    }
  }, [toast]);

  useEffect(() => {
    void loadLog();
  }, [loadLog]);

  /** Paketin son bölme denemesi (kayıttan). */
  const lastByPackage = useMemo(() => {
    const map = new Map<string, SplitRecord>();
    for (const r of log) if (!map.has(`${r.marketplace}|${r.packageId}`)) map.set(`${r.marketplace}|${r.packageId}`, r);
    return map;
  }, [log]);
  const lockedOf = (row: SplitRow) => {
    const last = lastByPackage.get(row.key);
    return last && last.result !== 'hata' && now - last.at < REPEAT_MS ? last : null;
  };

  const needle = query.trim().toLocaleLowerCase('tr');
  const shown = rows.filter((row) => {
    if (filter === 'cok-urun' && row.lines.length < 2) return false;
    if (filter === 'cok-adet' && !row.lines.some((l) => l.quantity >= 2)) return false;
    if (!needle) return true;
    return [row.orderNumber, row.packageId, row.customerName, ...row.lines.flatMap((l) => [l.productName, l.sku])].some((t) =>
      t.toLocaleLowerCase('tr').includes(needle),
    );
  });
  const win = pageWindow(shown.length, pageSize, page);
  const pageRows = shown.slice(win.from, win.to);
  const selectable = (row: SplitRow) => !lockedOf(row) && !row.blockReason;
  const pageSelectable = pageRows.filter(selectable);
  const allPageSelected = pageSelectable.length > 0 && pageSelectable.every((r) => selected.has(r.key));
  const selectedRows = rows.filter((r) => selected.has(r.key));
  const busy = progress !== null;

  useEffect(() => setPage(0), [filter, query, pageSize, market]);
  // Bölünen ya da listeden çıkan paket seçimde kalmaz.
  useEffect(() => {
    setSelected((current) => {
      const keep = [...current].filter((key) => rows.some((r) => r.key === key && !lockedOf(r) && !r.blockReason));
      return keep.length === current.size ? current : new Set(keep);
    });
  }, [rows, lastByPackage]);

  const toggle = (key: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  /** Tek paket gönderir; sonucu döndürür. */
  const sendOne = async (row: SplitRow, groupsToSend: SplitGroup[]): Promise<{ status: string; message: string }> => {
    try {
      const response = await fetch('/api/split/package', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ marketplace: row.marketplace, packageId: row.packageId, plan: groupsToSend }),
      });
      const data = (await response.json().catch(() => ({}))) as { status?: string; error?: string };
      if (response.ok) return { status: 'ok', message: '' };
      return { status: data.status ?? 'hata', message: data.error ?? 'Panel sunucusu isteği reddetti.' };
    } catch {
      return { status: 'belirsiz', message: 'Panel sunucusuna ulaşılamadı.' };
    }
  };

  const finish = (totals: { ok: number; hata: number; belirsiz: number; atlandi: number }, firstError: string | null) => {
    void loadLog();
    setLastResult({ at: Date.now(), ok: totals.ok, failed: totals.hata + totals.belirsiz, skipped: totals.atlandi, firstError });
    if (totals.ok > 0) {
      logRef.current?.setAttribute('open', '');
      setTimeout(() => void onReload(), 35_000);
    }
  };

  const submitOne = async (row: SplitRow, plan: Plan) => {
    setEditing(null);
    setLastResult(null);
    setProgress({ done: 0, total: 1 });
    const result = await sendOne(row, planToGroups(plan, row.lines));
    setProgress(null);
    const totals = { ok: 0, hata: 0, belirsiz: 0, atlandi: 0 };
    totals[result.status as keyof typeof totals]++;
    finish(totals, result.message || null);
  };

  const submitBulk = async (rule: BulkRule) => {
    setBulkOpen(false);
    setLastResult(null);
    const plans = selectedRows.map((row) => ({ row, result: bulkPlan(row, rule) }));
    const sendable = plans.filter((p): p is { row: SplitRow; result: { plan: Plan } } => 'plan' in p.result);
    const totals = { ok: 0, hata: 0, belirsiz: 0, atlandi: plans.length - sendable.length };
    let firstError: string | null = null;
    setProgress({ done: 0, total: sendable.length });
    for (const [i, { row, result }] of sendable.entries()) {
      const r = await sendOne(row, planToGroups(result.plan, row.lines));
      totals[r.status as keyof typeof totals]++;
      if (r.message && !firstError) firstError = `${row.orderNumber}: ${r.message}`;
      setProgress({ done: i + 1, total: sendable.length });
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    setProgress(null);
    setSelected(new Set());
    finish(totals, firstError);
  };

  const counts = {
    hepsi: rows.length,
    'cok-urun': rows.filter((r) => r.lines.length >= 2).length,
    'cok-adet': rows.filter((r) => r.lines.some((l) => l.quantity >= 2)).length,
  };

  return (
    <section className="cargo split" aria-label="Paket bölme">
      <div className="market-switch" role="group" aria-label="Pazaryeri">
        <button type="button" aria-pressed={market === null} onClick={() => setMarket(null)} disabled={busy}>
          Tüm pazaryerleri <span className="market-switch-count">{everyRow.length}</span>
        </button>
        {markets.map((b) => (
          <button key={b} type="button" aria-pressed={market === b} onClick={() => setMarket(b)} disabled={busy}>
            <Logo code={b} name="" size={22} />
            {BASE_LABEL[b]}
            <span className="market-switch-count">{everyRow.filter((r) => r.base === b).length}</span>
          </button>
        ))}
        <span className="muted market-switch-note">
          {market === 'n11'
            ? 'n11 yalnızca Toplanıyor (Picking) durumundaki paketi böler.'
            : market === 'idefix'
              ? 'İdefix kalem bazlı böler: bir ürün bütün olarak tek pakete gider.'
              : market === 'hepsiburada'
                ? 'Hepsiburada yalnızca paketlenmiş siparişi böler; bütün paketler yeniden oluşturulur.'
                : `Bölme servisi olmayanlar: ${(Object.keys(SPLIT_UNSUPPORTED) as BaseMarketplace[]).map((b) => BASE_LABEL[b]).join(', ')}.`}
        </span>
      </div>
      {lastResult && (
        <ResultCard
          tone={lastResult.ok === 0 ? 'bad' : lastResult.failed > 0 ? 'warn' : 'ok'}
          title={
            lastResult.ok > 0
              ? lastResult.ok === 1
                ? 'Bölme isteği pazaryerine iletildi'
                : `${lastResult.ok} paketin bölme isteği iletildi`
              : 'Paket bölünemedi'
          }
          subtitle={
            <>
              {lastResult.ok > 0 && 'Pazaryeri yeni paketleri birkaç dakika içinde oluşturur; eski paket listeden kalkar. '}
              {lastResult.failed > 0 && `${lastResult.failed} paket bölünemedi. `}
              {lastResult.skipped > 0 && `${lastResult.skipped} paket gönderilmedi. `}
              {formatFull(lastResult.at)}
            </>
          }
          onClose={() => setLastResult(null)}
          actions={
            <button
              type="button"
              className="btn"
              onClick={() => {
                logRef.current?.setAttribute('open', '');
                logRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
            >
              <History size={18} aria-hidden="true" /> Son bölme işlemleri
            </button>
          }
        >
          {lastResult.firstError && (
            <p className="banner banner-warn">
              <CircleAlert size={18} aria-hidden="true" />
              <span>{lastResult.firstError}</span>
            </p>
          )}
        </ResultCard>
      )}

      <div className="wf-filters" ref={tableTop}>
        <div className="wf-filter-row">
          <WorkTabs<Filter>
            label="Paket türü"
            tabs={[
              { key: 'hepsi', label: 'Bölünebilir', count: counts.hepsi },
              { key: 'cok-urun', label: 'Çok ürünlü', count: counts['cok-urun'] },
              { key: 'cok-adet', label: 'Çok adetli', count: counts['cok-adet'] },
            ]}
            value={filter}
            onChange={setFilter}
          />
          <div className="search split-search">
            <label className="search-input">
              <span className="visually-hidden">Sipariş no, ürün ya da müşteri ara</span>
              <Search size={18} aria-hidden="true" />
              <input type="search" placeholder="Sipariş no, ürün, stok kodu ya da müşteri ara" value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
          </div>
        </div>
      </div>
      <div className="table-wrap">
        <table className="plain cargo-table split-table">
          <thead>
            <tr>
              <th scope="col" className="col-check">
                <input
                  type="checkbox"
                  aria-label="Bu sayfadaki paketleri seç"
                  title="Bu sayfadaki paketleri seç"
                  checked={allPageSelected}
                  disabled={busy || pageSelectable.length === 0}
                  onChange={() =>
                    setSelected((current) => {
                      const next = new Set(current);
                      for (const r of pageSelectable) {
                        if (allPageSelected) next.delete(r.key);
                        else next.add(r.key);
                      }
                      return next;
                    })
                  }
                />
              </th>
              <th scope="col">Sipariş</th>
              <th scope="col">İçerik</th>
              <th scope="col" className="num">Adet</th>
              <th scope="col">Kargo</th>
              <th scope="col">Son tarih</th>
              <th scope="col">Durum</th>
              <th scope="col">
                <span className="sr-only">İşlem</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {pageRows.map((row) => {
              const locked = lockedOf(row);
              const last = lastByPackage.get(row.key);
              return (
                <tr
                  key={row.key}
                  className={`${selected.has(row.key) ? 'is-selected' : ''} ${locked || row.blockReason ? 'is-locked' : ''} ${last?.result === 'hata' ? 'is-failed' : ''}`}
                  onClick={() => !busy && selectable(row) && toggle(row.key)}
                >
                  <td className="col-check">
                    {row.blockReason ? (
                      <span className="cargo-lock" title={row.blockReason}>
                        <Lock size={16} aria-label="Bölünemez" />
                      </span>
                    ) : locked ? (
                      <span className="cargo-lock" title="Bölme isteği gönderildi; pazaryeri yeni paketleri oluşturuyor.">
                        <Lock size={16} aria-label="Kilitli" />
                      </span>
                    ) : (
                      <input
                        type="checkbox"
                        aria-label={`${row.orderNumber} siparişini seç`}
                        checked={selected.has(row.key)}
                        onChange={() => toggle(row.key)}
                        onClick={(e) => e.stopPropagation()}
                        disabled={busy}
                      />
                    )}
                  </td>
                  <td>
                    <span className="cargo-order">
                      <Logo code={row.marketplace} name="" size={22} />
                      <span>
                        <OrderNo value={row.orderNumber} />
                        <small>
                          {storeName(row.marketplace)}, {row.customerName || 'müşteri adı yok'}
                        </small>
                      </span>
                    </span>
                  </td>
                  <td className="split-content">
                    <ul>
                      {row.lines.map((l) => (
                        <li key={l.lineId}>
                          <b>{l.quantity} ×</b> {l.productName}
                        </li>
                      ))}
                    </ul>
                  </td>
                  <td className="num">
                    <strong>{row.units}</strong>
                  </td>
                  <td>
                    <CargoLogo code={row.carrier} name={row.cargoCompany.replace(/\s*marketplace\s*$/i, '') || 'Kargo yok'} />
                  </td>
                  <td className={row.late ? 'text-danger' : undefined}>{formatDeadline(row.deadlineAt, now)}</td>
                  <td className="cargo-result">
                    {row.blockReason ? (
                      <>
                        <span className="cargo-status tone-muted">
                          <Lock size={16} aria-hidden="true" /> Bölünemez
                        </span>
                        <small>{row.blockReason}</small>
                      </>
                    ) : locked ? (
                      <>
                        <span className="cargo-status tone-info">
                          <LoaderCircle size={16} aria-hidden="true" className="spin" /> Bölünüyor
                        </span>
                        <small>{planShape(locked.plan)} olarak gönderildi; yeni paketler bekleniyor.</small>
                      </>
                    ) : last?.result === 'hata' ? (
                      <>
                        <span className="cargo-status tone-bad">
                          <CircleAlert size={16} aria-hidden="true" /> Bölünemedi
                        </span>
                        <small>{last.error}</small>
                      </>
                    ) : (
                      <span className="none">-</span>
                    )}
                  </td>
                  <td className="cargo-row-action">
                    <button
                      type="button"
                      className="btn btn-quiet"
                      disabled={busy || Boolean(locked) || Boolean(row.blockReason)}
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditing(row);
                      }}
                    >
                      <Scissors size={16} aria-hidden="true" /> Böl
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {shown.length === 0 && (
          <p className="cargo-none">{rows.length === 0 ? 'Bölünebilecek açık paket yok (en az 2 adetli paketler listelenir).' : 'Bu aramada paket yok.'}</p>
        )}
      </div>
      <Pager
        win={win}
        pageSize={pageSize}
        onPage={(p) => {
          setPage(p);
          tableTop.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
        }}
        onPageSize={(size) => {
          setPageSize(size);
          try {
            localStorage.setItem(PAGE_SIZE_KEY, String(size));
          } catch {
            // Tercih saklanamazsa yalnızca bu oturumda geçerli olur.
          }
        }}
      />

      <ActionBar active={selected.size > 0} label="Paket bölme">
        {busy ? (
          <BarProgress text={`${progress.done}/${progress.total} paket gönderildi`} done={progress.done} total={progress.total} />
        ) : (
          <>
            <div className="wf-bar-info">
              {selected.size === 0 ? (
                <>
                  <strong>Paket seçin</strong>
                  <span className="muted">Tek paketi istediğiniz gibi bölmek için satırdaki "Böl" düğmesine basın.</span>
                </>
              ) : (
                <>
                  <strong>{selected.size} paket seçili</strong>
                  <span className="muted">{selectedRows.reduce((sum, r) => sum + r.units, 0)} adet</span>
                </>
              )}
            </div>
            <div className="wf-bar-actions">
              {selected.size > 0 && (
                <button type="button" className="link-btn" onClick={() => setSelected(new Set())}>
                  Seçimi temizle
                </button>
              )}
              <button type="button" className="btn btn-primary wf-main" disabled={selected.size === 0} onClick={() => setBulkOpen(true)}>
                <Layers size={20} aria-hidden="true" /> {selected.size > 0 ? `${selected.size} paketi toplu böl` : 'Toplu böl'}
              </button>
            </div>
          </>
        )}
      </ActionBar>

      <HelpNote summary="Paket bölme hakkında">
        <p>
          Yalnızca en az 2 adetli açık paketler listelenir. n11 yalnızca Toplanıyor (Picking) durumundaki paketi böler; İdefix kalem bazlı böler (bir ürün bütün
          olarak tek pakete gider); Hepsiburada yalnızca paketlenmiş siparişi böler ve bütün paketleri yeniden oluşturur. Bölme servisi olmayanlar:{' '}
          {(Object.keys(SPLIT_UNSUPPORTED) as BaseMarketplace[]).map((b) => BASE_LABEL[b]).join(', ')}.
        </p>
      </HelpNote>

      <SplitLog refEl={logRef} log={log} byOrder={byOrder} openKeys={openKeys} now={now} />

      {editing && <SplitEditor row={editing} onCancel={() => setEditing(null)} onConfirm={(plan) => void submitOne(editing, plan)} />}
      {bulkOpen && <BulkSplitDialog rows={selectedRows} onCancel={() => setBulkOpen(false)} onConfirm={(rule) => void submitBulk(rule)} />}
    </section>
  );
}

function useModal(onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null);
  const closed = useRef(false);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const close = () => {
    if (closed.current) return;
    closed.current = true;
    ref.current?.close();
    onClose();
  };
  const finish = (then: () => void) => {
    closed.current = true;
    ref.current?.close();
    then();
  };
  return { ref, close, finish };
}

/** Tek paketin bölme düzenleyicisi: paketler kart kart, her üründen kaç adet hangi pakete gidecek. */
function SplitEditor({ row, onCancel, onConfirm }: { row: SplitRow; onCancel: () => void; onConfirm: (plan: Plan) => void }) {
  const { ref, close, finish } = useModal(onCancel);
  const [plan, setPlan] = useState<Plan>(() => startPlan(row.lines));
  const problem = planProblem(plan, row.lines, row.support.quantity);
  const filled = plan.filter((pkg) => pkg.some((n) => n > 0)).length;
  const eachUnit = planEachUnit(row.lines, row.support.quantity);
  const eachLine = planEachLine(row.lines);
  const canAdd = plan.length < Math.min(SPLIT_MAX_PACKAGES, row.units);

  const change = (pkg: number, line: number, delta: number) =>
    setPlan((current) => {
      const next = current.map((p) => [...p]);
      // Kalem bazlı bölen pazaryerinde (İdefix) ürün bütün olarak taşınır.
      const step = row.support.quantity ? delta : delta * row.lines[line]!.quantity;
      const value = (next[pkg]![line] ?? 0) + step;
      if (value < 0 || (step > 0 && (next[0]![line] ?? 0) < step)) return current;
      next[pkg]![line] = value;
      return withRemainder(next, row.lines);
    });

  return (
    <dialog ref={ref} className="dialog cargo-dialog split-dialog" aria-labelledby="split-title" onClose={close}>
      <div className="cargo-dialog-inner">
        <header className="split-dialog-head">
          <div>
            <h2 id="split-title">
              <Scissors size={20} aria-hidden="true" /> Paketi böl
            </h2>
            <p className="muted">
              <OrderNo value={row.orderNumber} /> · {storeName(row.marketplace)} · {row.customerName || 'müşteri adı yok'} · {row.units} adet, {row.lines.length} ürün
            </p>
          </div>
          <CargoLogo code={row.carrier} name={row.cargoCompany} height={22} />
        </header>

        <div className="split-presets" role="group" aria-label="Hazır bölme">
          <span className="muted">Hızlı seçim:</span>
          <button type="button" className="chip" disabled={!eachUnit} onClick={() => eachUnit && setPlan(eachUnit)} title={eachUnit ? undefined : `En fazla ${SPLIT_MAX_PACKAGES} adet`}>
            Her adet ayrı paket ({row.units})
          </button>
          {row.lines.length >= 2 && (
            <button type="button" className="chip" disabled={!eachLine} onClick={() => eachLine && setPlan(eachLine)}>
              Her ürün ayrı paket ({row.lines.length})
            </button>
          )}
          <button type="button" className="link-btn" onClick={() => setPlan(startPlan(row.lines))}>
            Baştan başla
          </button>
        </div>

        <div className="split-board">
          {plan.map((pkg, i) => {
            const units = pkg.reduce((sum, n) => sum + n, 0);
            return (
              <div key={i} className={`split-pkg ${i === 0 ? 'is-main' : ''} ${units === 0 ? 'is-empty' : ''}`}>
                <div className="split-pkg-head">
                  <span className="split-pkg-title">
                    <PackageOpen size={18} aria-hidden="true" /> Paket {i + 1}
                  </span>
                  {i === 0 ? (
                    <span className="split-pkg-tag">kalanlar</span>
                  ) : (
                    <button
                      type="button"
                      className="toast-close"
                      aria-label={`Paket ${i + 1}'i kaldır`}
                      onClick={() => setPlan((current) => withRemainder(current.filter((_, x) => x !== i), row.lines))}
                    >
                      <X size={16} aria-hidden="true" />
                    </button>
                  )}
                </div>
                <ul className="split-items">
                  {row.lines.map((line, j) => (
                    <li key={line.lineId} className={pkg[j] === 0 ? 'is-zero' : ''}>
                      <span className="split-item-name">
                        {line.productName}
                        <small>{line.sku}</small>
                      </span>
                      {i === 0 ? (
                        <span className="split-count" aria-label={`${pkg[j]} adet`}>
                          {pkg[j]}
                        </span>
                      ) : (
                        <span className="stepper">
                          <button type="button" aria-label="Bir azalt" disabled={pkg[j] === 0} onClick={() => change(i, j, -1)}>
                            <Minus size={14} aria-hidden="true" />
                          </button>
                          <span aria-live="polite">{pkg[j]}</span>
                          <button type="button" aria-label="Bir artır" disabled={(plan[0]![j] ?? 0) <= 0} onClick={() => change(i, j, 1)}>
                            <Plus size={14} aria-hidden="true" />
                          </button>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
                <div className="split-pkg-foot">{units === 0 ? (i === 0 ? 'Bütün ürünler diğer paketlerde' : 'Boş: + ile ürün ekleyin') : `${units} adet`}</div>
              </div>
            );
          })}
          {canAdd && (
            <button type="button" className="split-add" onClick={() => setPlan((current) => [...current, row.lines.map(() => 0)])}>
              <Plus size={20} aria-hidden="true" /> Paket ekle
            </button>
          )}
        </div>

        <p className={`split-summary ${problem ? 'is-bad' : ''}`} role="status">
          {problem ?? (
            <>
              <CircleCheck size={16} aria-hidden="true" /> {filled} paket olacak: {planShape(planToGroups(plan, row.lines))} adet.
            </>
          )}
        </p>
        <p className="cargo-dialog-note">
          Geri alınamaz. {BASE_LABEL[row.base]} eski paketi kapatır ve her pakete yeni paket numarası verir; kargo etiketlerini yeni paketlere göre yazdırın. Yeni paketler birkaç dakika içinde listeye gelir.
          {row.base === 'n11' && ' n11 yalnızca Toplanıyor (Picking) durumundaki paketi böler.'}
          {row.base === 'idefix' && ' İdefix kalem bazlı böler: bir ürün bütün olarak tek pakete gider.'}
        </p>

        <div className="dialog-foot">
          <button type="button" className="btn" onClick={close}>
            Vazgeç
          </button>
          <button type="button" className="btn btn-primary" disabled={Boolean(problem)} onClick={() => finish(() => onConfirm(plan))}>
            <Scissors size={18} aria-hidden="true" /> {problem ? 'Paketleri ayarlayın' : `${filled} pakete böl`}
          </button>
        </div>
      </div>
    </dialog>
  );
}

function BulkSplitDialog({ rows, onCancel, onConfirm }: { rows: SplitRow[]; onCancel: () => void; onConfirm: (rule: BulkRule) => void }) {
  const { ref, close, finish } = useModal(onCancel);
  const [rule, setRule] = useState<BulkRule>('adet');
  const plans = rows.map((row) => ({ row, result: bulkPlan(row, rule) }));
  const ok = plans.filter((p) => 'plan' in p.result);
  const skipped = plans.filter((p) => 'skip' in p.result);
  const newPackages = ok.reduce((sum, p) => sum + ('plan' in p.result ? p.result.plan.length : 0), 0);

  return (
    <dialog ref={ref} className="dialog cargo-dialog" aria-labelledby="bulk-split-title" onClose={close}>
      <div className="cargo-dialog-inner">
        <header className="dialog-head">
          <h2 id="bulk-split-title">{rows.length} paketi toplu böl</h2>
        </header>
        <fieldset className="carrier-pick">
          <legend>Nasıl bölünsün?</legend>
          <div className="split-rules">
            <button type="button" className="carrier-tile" aria-pressed={rule === 'adet'} onClick={() => setRule('adet')}>
              <strong>Her adet ayrı paket</strong>
              <span className="muted">2 koltuk + 1 sehpa → 3 paket</span>
            </button>
            <button type="button" className="carrier-tile" aria-pressed={rule === 'urun'} onClick={() => setRule('urun')}>
              <strong>Her ürün çeşidi ayrı paket</strong>
              <span className="muted">2 koltuk + 1 sehpa → 2 paket (koltuklar birlikte)</span>
            </button>
          </div>
        </fieldset>
        <p className="cargo-dialog-summary">
          <strong>{ok.length} paket</strong> bölünecek, toplam <strong>{newPackages} paket</strong> olacak.
        </p>
        {skipped.length > 0 && (
          <div className="cargo-bulk-result">
            <p className="is-warn">
              <CircleHelp size={16} aria-hidden="true" /> {skipped.length} paket bu kurala uymadığı için gönderilmeyecek:
            </p>
            <ul className="split-skip">
              {skipped.slice(0, 8).map((p) => (
                <li key={p.row.key}>
                  <span className="code">{p.row.orderNumber}</span> {'skip' in p.result ? p.result.skip : ''}
                </li>
              ))}
              {skipped.length > 8 && <li>ve {skipped.length - 8} paket daha</li>}
            </ul>
          </div>
        )}
        <p className="cargo-dialog-note">
          Geri alınamaz. Her paket için pazaryerine tek istek gider; eski paketler kapanır, yeni paket numaraları oluşur. Farklı bir dağılım için paketi satırdaki Böl düğmesiyle tek tek bölün.
        </p>
        <div className="dialog-foot">
          <button type="button" className="btn" onClick={close}>
            Vazgeç
          </button>
          <button type="button" className="btn btn-primary" disabled={ok.length === 0} onClick={() => finish(() => onConfirm(rule))}>
            <Layers size={18} aria-hidden="true" /> {ok.length} paketi böl
          </button>
        </div>
      </div>
    </dialog>
  );
}

/** Son bölme işlemleri: sonuç ve pazaryeri listesinde yeni paketlerin oluşup oluşmadığı. */
function SplitLog({
  refEl,
  log,
  byOrder,
  openKeys,
  now,
}: {
  refEl: RefObject<HTMLDetailsElement | null>;
  log: SplitRecord[];
  byOrder: Map<string, SplitRow[]>;
  openKeys: Set<string>;
  now: number;
}) {
  if (log.length === 0) return null;
  return (
    <details className="card cargo-log" ref={refEl}>
      <summary>
        <History size={18} aria-hidden="true" /> Son bölme işlemleri <span className="muted">(son 3 gün, {log.length} kayıt)</span>
      </summary>
      <div className="table-wrap">
        <table className="plain">
          <thead>
            <tr>
              <th scope="col">Zaman</th>
              <th scope="col">Yapan</th>
              <th scope="col">Sipariş</th>
              <th scope="col">Plan</th>
              <th scope="col">Sonuç</th>
              <th scope="col">Siparişin şu anki paketleri</th>
            </tr>
          </thead>
          <tbody>
            {log.map((entry, i) => {
              const key = `${entry.marketplace}|${entry.packageId}`;
              const packages = (byOrder.get(`${entry.marketplace}|${entry.orderNumber}`) ?? []).filter((p) => p.key !== key);
              const originalOpen = openKeys.has(key);
              let verdict: { tone: string; label: string; Icon: typeof CircleCheck };
              if (entry.result === 'hata') verdict = { tone: 'bad', label: 'Reddedildi', Icon: CircleAlert };
              else if (entry.result === 'belirsiz') verdict = { tone: 'warn', label: 'Yanıt yok', Icon: CircleHelp };
              else if (!originalOpen && packages.length > 0) verdict = { tone: 'ok', label: `Bölündü, ${packages.length} paket`, Icon: CircleCheck };
              else if (!originalOpen) verdict = { tone: 'muted', label: 'Paketler listede yok (kargolanmış olabilir)', Icon: CircleHelp };
              else if (now - entry.at < VERIFY_MS) verdict = { tone: 'info', label: 'Yeni paketler bekleniyor', Icon: Clock };
              else verdict = { tone: 'warn', label: 'Listede değişmedi; satıcı panelinden kontrol edin', Icon: CircleHelp };
              return (
                <tr key={`${entry.at}-${entry.packageId}-${i}`}>
                  <td>{formatFull(entry.at)}</td>
                  <td>{entry.actor}</td>
                  <td>
                    <OrderNo value={entry.orderNumber} />
                    <small className="muted"> {storeName(entry.marketplace)}</small>
                  </td>
                  <td>
                    <span className="split-shape">{planShape(entry.plan)}</span>
                    <small className="muted"> adet</small>
                  </td>
                  <td className="cargo-result">
                    <span className={`cargo-status tone-${verdict.tone}`}>
                      <verdict.Icon size={16} aria-hidden="true" /> {verdict.label}
                    </span>
                    {entry.error && <small>{entry.error}</small>}
                  </td>
                  <td>
                    {packages.length === 0 ? (
                      <span className="none">-</span>
                    ) : (
                      <ul className="split-new">
                        {packages.map((p) => (
                          <li key={p.key}>
                            <span className="code">{p.packageId}</span> <span className="muted">{p.units} adet</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </details>
  );
}
