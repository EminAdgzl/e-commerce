import { ArrowRight, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, CircleHelp, CircleMinus, Clock, Copy, History, LoaderCircle, Lock, Truck } from 'lucide-react';
import { CopyButton, OrderNo } from './CopyButton.tsx';
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import type { BoardGroup } from '../../server/board.ts';
import type { CargoChangeRecord, CargoItemResult, CargoItemStatus } from '../../server/cargo.ts';
import {
  BASE_LABEL,
  CARGO_CHANGE_BASES,
  CARGO_PROVIDERS,
  cargoProviderOf,
  sameCarrier,
  type BaseMarketplace,
  type CargoOption,
  type Marketplace,
} from '../../server/domain.ts';
import {
  changedCodes,
  codesText,
  keyOf,
  packagesForCargo,
  PAGE_SIZES,
  pageWindow,
  PROBLEM_KINDS,
  rowStateOf,
  shortCargo,
  type Attempt,
  type CargoRow,
  type PageSize,
  type RowKind,
  type RowState,
} from './cargoView.ts';
import { Logo } from './App.tsx';
import { CargoLogo } from './CargoLogo.tsx';
import { useFeedback } from './feedback.tsx';
import { formatDeadline, formatFull, formatTime, MARKETPLACE_NAME } from './view.ts';
import { scanRows, type ScanOutcome } from './scan.ts';
import { ActionBar, BarProgress, HelpNote, ResultCard, ScanBox, ScanResult, WorkTabs } from './Workflow.tsx';

/** Sunucu tek istekte en fazla 20 paket kabul eder; büyük seçim parça parça gider, ilerleme görünür. */
const BATCH = 20;
const KIND_VIEW: Record<RowKind, { label: string; tone: string; Icon: typeof CircleCheck }> = {
  verified: { label: 'Değişti', tone: 'ok', Icon: CircleCheck },
  waiting: { label: 'Pazaryerine iletildi', tone: 'info', Icon: LoaderCircle },
  mismatch: { label: 'Listede değişmedi', tone: 'warn', Icon: CircleHelp },
  hata: { label: 'Değiştirilemedi', tone: 'bad', Icon: CircleAlert },
  belirsiz: { label: 'Sonuç belli değil', tone: 'warn', Icon: CircleHelp },
  atlandi: { label: 'Gönderilmedi', tone: 'muted', Icon: CircleMinus },
};

/** Mağaza adı, pazaryeri adı olmadan ("Remaks", "Violet"); pazaryeri logosu yanında durur. */
export const storeName = (m: Marketplace) => MARKETPLACE_NAME[m].replace(/^(Trendyol|Hepsiburada|n11|İdefix|Pazarama|Koçtaş|PttAVM) /, '');

/** Satırın firma grubu: bilinen firma kodu ya da (HepsiJet gibi) adı. */
export const carrierKey = (row: Pick<CargoRow, 'carrier' | 'cargoCompany'>) => row.carrier ?? `ad:${shortCargo(row.cargoCompany) || 'Kargo yok'}`;
export const carrierLabel = (row: Pick<CargoRow, 'carrier' | 'cargoCompany'>) =>
  row.carrier ? (CARGO_PROVIDERS.find((p) => p.code === row.carrier)?.name ?? row.carrier) : shortCargo(row.cargoCompany) || 'Kargo yok';
const PAGE_SIZE_KEY = 'remaks-kargo-sayfa';

function savedPageSize(): PageSize {
  try {
    const value = Number(localStorage.getItem(PAGE_SIZE_KEY));
    return (PAGE_SIZES as readonly number[]).includes(value) ? (value as PageSize) : 25;
  } catch {
    return 25;
  }
}

/** Toplu numara seçiminin sonucu; kutunun altında bir sonraki seçime kadar durur. */
/** Son "Kargoyu değiştir" gönderiminin özeti. */
interface SendResult {
  at: number;
  provider: CargoOption;
  total: number;
  ok: number;
  failed: number;
  skipped: number;
  /** İstek yarıda kaldıysa sebebi. */
  stopped: string | null;
}

type CargoView = 'liste' | 'sorunlu' | 'gonderilen' | 'secili';

export function useNow(intervalMs: number): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

/**
 * groups: ekrandaki filtrelerden geçen siparişler (liste ve kartlar). allGroups: bütün açık siparişler;
 * toplu sipariş numarası araması ve seçili paketler filtreden bağımsızdır.
 */
export function CargoPanel({ groups, allGroups, onReload }: { groups: BoardGroup[]; allGroups: BoardGroup[]; onReload: () => Promise<void> }) {
  const { toast } = useFeedback();
  const everyRow = useMemo(() => packagesForCargo(groups), [groups]);
  const everyOpenRow = useMemo(() => packagesForCargo(allGroups), [allGroups]);
  // Trendyol ve Hepsiburada firma listeleri farklı: ekran bir anda tek pazaryeriyle çalışır.
  const families = CARGO_CHANGE_BASES.filter((b) => everyOpenRow.some((r) => r.base === b));
  const [familyPick, setFamilyPick] = useState<BaseMarketplace | null>(null);
  const family: BaseMarketplace = familyPick && families.includes(familyPick) ? familyPick : (families[0] ?? 'trendyol');
  const rows = useMemo(() => everyRow.filter((r) => r.base === family), [everyRow, family]);
  const allRows = useMemo(() => everyOpenRow.filter((r) => r.base === family), [everyOpenRow, family]);
  const market = BASE_LABEL[family];
  const now = useNow(15_000);
  const [history, setHistory] = useState<Map<string, CargoChangeRecord>>(new Map());
  const [log, setLog] = useState<CargoChangeRecord[]>([]);
  const [session, setSession] = useState<Map<string, Attempt>>(new Map());
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [carrierFilter, setCarrierFilter] = useState<string | null>(null);
  const [dialogKeys, setDialogKeys] = useState<string[] | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number; provider: CargoOption } | null>(null);
  const lastClicked = useRef<number | null>(null);
  /** liste: filtrelenmiş liste; secili: seçili paketler; gonderilen: son gönderimin paketleri ve sonuçları. */
  const [view, setView] = useState<CargoView>('liste');
  const [sentKeys, setSentKeys] = useState<string[]>([]);
  const [pageSize, setPageSize] = useState<PageSize>(savedPageSize);
  const [page, setPage] = useState(0);
  const [scanResult, setScanResult] = useState<ScanOutcome | null>(null);
  const [lastSend, setLastSend] = useState<SendResult | null>(null);
  const tableTop = useRef<HTMLDivElement>(null);

  const loadHistory = useCallback(async () => {
    try {
      const response = await fetch('/api/cargo/changes');
      if (!response.ok) throw new Error();
      const data = (await response.json()) as { changes: CargoChangeRecord[]; log: CargoChangeRecord[] };
      setHistory(new Map(data.changes.map((c) => [keyOf(c.marketplace, c.packageId), c])));
      setLog(data.log);
    } catch {
      toast({ tone: 'warning', title: 'Önceki kargo işlemleri yüklenemedi', text: 'Değiştirme yine çalışır; geçmiş sonuçlar satırlarda görünmez.' });
    }
  }, [toast]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const stateOf = useCallback(
    (row: CargoRow): RowState => {
      const own = session.get(row.key);
      const past = history.get(row.key);
      const attempt: Attempt | null =
        own ??
        (past
          ? {
              status: past.result,
              message: past.result === 'ok' ? '' : (past.error ?? ''),
              at: past.at,
              toProvider: past.toProvider,
              toName: past.toName,
              actor: past.actor,
            }
          : null);
      return rowStateOf(row, attempt, now);
    },
    [session, history, now],
  );

  const states = useMemo(() => new Map(allRows.map((r) => [r.key, stateOf(r)])), [allRows, stateOf]);
  const problemRows = rows.filter((r) => PROBLEM_KINDS.has(states.get(r.key)!.kind));
  const waitingCount = rows.filter((r) => states.get(r.key)!.kind === 'waiting').length;

  const carriers = useMemo(() => {
    const map = new Map<string, { count: number; late: number; name: string; code: CargoRow['carrier'] }>();
    for (const row of rows) {
      const key = carrierKey(row);
      const entry = map.get(key) ?? { count: 0, late: 0, name: carrierLabel(row), code: row.carrier };
      entry.count++;
      if (row.late) entry.late++;
      map.set(key, entry);
    }
    return [...map].sort((a, b) => b[1].count - a[1].count);
  }, [rows]);

  const shown =
    view === 'secili'
      ? allRows.filter((row) => selected.has(row.key))
      : view === 'gonderilen'
        ? // Gönderilenler seçim sırasıyla (yapıştırılan numaraların sırası) durur; kodlar da bu sırayla kopyalanır.
          sentKeys.flatMap((key) => allRows.find((row) => row.key === key) ?? [])
        : rows.filter((row) => {
          if (carrierFilter && carrierKey(row) !== carrierFilter) return false;
          if (view === 'sorunlu' && !PROBLEM_KINDS.has(states.get(row.key)!.kind)) return false;
          return true;
        });
  // Yalnızca görünen sayfanın satırları çizilir; yüzlerce paket bir anda yüklenmez.
  const win = pageWindow(shown.length, pageSize, page);
  const pageRows = shown.slice(win.from, win.to);
  const selectable = (row: CargoRow) => states.get(row.key)!.lockMinutes === 0;
  const shownSelectable = shown.filter(selectable);
  const pageSelectable = pageRows.filter(selectable);
  const allPageSelected = pageSelectable.length > 0 && pageSelectable.every((r) => selected.has(r.key));
  const selectedRows = allRows.filter((r) => selected.has(r.key));
  const lateSelectable = shown.filter((r) => r.late && selectable(r));
  const busy = progress !== null;
  const codes = changedCodes(shown, (row) => states.get(row.key)?.kind ?? null);

  const copyCodes = async (withOrder: boolean) => {
    const text = codesText(codes.ready, withOrder);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Pano izni yoksa eski yöntem denenir.
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.append(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    toast({
      tone: 'success',
      title: `${codes.ready.length} yeni kargo kodu kopyalandı`,
      text: withOrder ? 'Her satırda sipariş numarası ve kod var; Excel\'e yapıştırınca iki sütun olur.' : 'Her satıra bir kod.',
    });
  };

  // Kilitlenen ya da listeden çıkan paket seçimde kalmaz.
  useEffect(() => {
    setSelected((current) => {
      const keep = [...current].filter((key) => states.has(key) && states.get(key)!.lockMinutes === 0);
      return keep.length === current.size ? current : new Set(keep);
    });
  }, [states]);

  // Süzgeç ya da görünüm değişince ilk sayfaya dönülür.
  useEffect(() => {
    setPage(0);
    lastClicked.current = null;
  }, [carrierFilter, view, pageSize]);

  // Seçim boşalınca "Seçili olanlar" görünümü listeye döner.
  useEffect(() => {
    if (view === 'secili' && selected.size === 0) setView('liste');
  }, [view, selected.size]);

  const goPage = (next: number) => {
    setPage(next);
    lastClicked.current = null;
    tableTop.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  const changePageSize = (size: PageSize) => {
    setPageSize(size);
    try {
      localStorage.setItem(PAGE_SIZE_KEY, String(size));
    } catch {
      // Tercih saklanamazsa yalnızca bu oturumda geçerli olur.
    }
  };

  /** Okutulan ya da yapıştırılan numaraları seçime ekler (seçimi silmez). */
  const addNumbers = (text: string) => {
    const lockReason = (row: CargoRow) => {
      const minutes = states.get(row.key)?.lockMinutes ?? 0;
      return minutes > 0 ? `Az önce işlem yapıldı; ${minutes} dakika sonra seçilebilir.` : null;
    };
    const scanned = scanRows(allRows, text, selected, lockReason);
    if (!scanned) return;
    setSelected((current) => new Set([...current, ...scanned.keys]));
    setScanResult(scanned.outcome);
    if (scanned.keys.length > 0) {
      setCarrierFilter(null);
      setView('secili');
    }
  };

  const toggleRow = (index: number, event?: MouseEvent) => {
    const row = pageRows[index];
    if (!row || !selectable(row) || busy) return;
    const willSelect = !selected.has(row.key);
    setSelected((current) => {
      const next = new Set(current);
      // Shift ile tıklanınca önceki tıklanan satırla arası birlikte seçilir.
      if (event?.shiftKey && lastClicked.current !== null) {
        const [from, to] = [Math.min(lastClicked.current, index), Math.max(lastClicked.current, index)];
        for (const r of pageRows.slice(from, to + 1)) {
          if (!selectable(r)) continue;
          if (willSelect) next.add(r.key);
          else next.delete(r.key);
        }
      } else if (willSelect) next.add(row.key);
      else next.delete(row.key);
      return next;
    });
    lastClicked.current = index;
  };

  const selectRows = (list: CargoRow[]) => setSelected(new Set(list.filter(selectable).map((r) => r.key)));

  const switchFamily = (next: BaseMarketplace) => {
    setFamilyPick(next);
    setSelected(new Set());
    setCarrierFilter(null);
    setView('liste');
    setSentKeys([]);
    setScanResult(null);
    setLastSend(null);
  };

  const send = async (keys: string[], provider: CargoOption) => {
    const queue = allRows.filter((r) => keys.includes(r.key)).map((r) => ({ marketplace: r.marketplace, packageId: r.packageId }));
    if (queue.length === 0) return;
    const totals: Record<CargoItemStatus, number> = { ok: 0, hata: 0, belirsiz: 0, atlandi: 0 };
    const finished = new Set<string>();
    setDialogKeys(null);
    setCarrierFilter(null);
    setLastSend(null);
    setScanResult(null);
    // Gönderimden sonra yalnızca bu paketler ve sonuçları görünür; seçim 5 dakika kilit yüzünden boşalsa da kaybolmazlar.
    setSentKeys(keys);
    setView('gonderilen');
    setProgress({ done: 0, total: queue.length, provider });
    let failure: string | null = null;
    try {
      for (let i = 0; i < queue.length; i += BATCH) {
        const response = await fetch('/api/cargo/change', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ provider: provider.code, providerName: provider.name, packages: queue.slice(i, i + BATCH) }),
        });
        const data = (await response.json().catch(() => ({}))) as { results?: CargoItemResult[]; error?: string };
        if (!response.ok || !data.results) throw new Error(data.error ?? 'Panel sunucusuna ulaşılamadı.');
        const at = Date.now();
        setSession((current) => {
          const next = new Map(current);
          for (const r of data.results!) {
            next.set(keyOf(r.marketplace, r.packageId), {
              status: r.status,
              message: r.message,
              at,
              toProvider: r.status === 'atlandi' ? null : provider.code,
              toName: r.status === 'atlandi' ? null : provider.name,
              actor: null,
            });
          }
          return next;
        });
        for (const r of data.results) {
          totals[r.status]++;
          finished.add(keyOf(r.marketplace, r.packageId));
        }
        setProgress({ done: Math.min(i + BATCH, queue.length), total: queue.length, provider });
      }
    } catch (e) {
      failure = (e as Error).message;
    } finally {
      // Gönderilen paketlerin seçimi kalkar (pazaryeri kısa süre kilitliyor); gönderilemeyenler seçili kalır.
      setSelected((current) => new Set([...current].filter((key) => !finished.has(key))));
      setProgress(null);
      void loadHistory();
    }

    setLastSend({ at: Date.now(), provider, total: queue.length, ok: totals.ok, failed: totals.hata + totals.belirsiz, skipped: totals.atlandi, stopped: failure });
    if (totals.ok > 0) setTimeout(() => void onReload(), 25_000);
  };

  if (allRows.length === 0) {
    return (
      <div className="card empty cargo-empty">
        <Truck size={28} aria-hidden="true" />
        <h2>Kargosu değiştirilebilecek sipariş yok</h2>
        <p>Onay bekleyen ya da işlemdeki Trendyol ve Hepsiburada paketleri burada listelenir.</p>
      </div>
    );
  }

  return (
    <section className="cargo" aria-label="Kargo değiştirme">
      {families.length > 1 && (
        <div className="market-switch" role="group" aria-label="Pazaryeri">
          {families.map((b) => (
            <button key={b} type="button" aria-pressed={family === b} onClick={() => switchFamily(b)} disabled={busy}>
              <Logo code={b} name="" size={22} />
              {BASE_LABEL[b]}
              <span className="market-switch-count">{everyOpenRow.filter((r) => r.base === b).length}</span>
            </button>
          ))}
          <span className="muted market-switch-note">
            {family === 'hepsiburada'
              ? 'Hepsiburada her paket için seçilebilecek firmaları kendisi verir; paketlenmemiş ürünler kalem olarak değişir.'
              : 'Trendyol aynı pakete 5 dakikada bir değişiklik kabul eder.'}
          </span>
        </div>
      )}
      <ScanBox id="cargo-scan" scope={`Ekrandaki filtrelerden bağımsız, bütün açık ${market} siparişlerinde aranır.`} disabled={busy} onSubmit={addNumbers}>
        {scanResult && (
          <ScanResult
            outcome={scanResult}
            onClose={() => setScanResult(null)}
            missingScope={`Açık ${market} siparişlerinde`}
            extra={
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  void navigator.clipboard
                    ?.writeText(scanResult.missing.join('\n'))
                    .then(() => toast({ tone: 'info', title: 'Bulunamayan numaralar kopyalandı' }))
                    .catch(() => undefined);
                }}
              >
                Kopyala
              </button>
            }
          />
        )}
      </ScanBox>

      {lastSend && (
        <ResultCard
          tone={lastSend.ok === 0 ? 'bad' : lastSend.failed > 0 || lastSend.stopped ? 'warn' : 'ok'}
          title={
            lastSend.ok > 0 ? (
              <span className="wf-title-logo">
                {lastSend.ok} paketin kargosu
                <CargoLogo code={cargoProviderOf(lastSend.provider.name)} name={lastSend.provider.name} height={22} />
                olarak değişti
              </span>
            ) : (
              'Kargo değiştirilemedi'
            )
          }
          subtitle={
            <>
              {lastSend.total} paket gönderildi.{' '}
              {lastSend.failed > 0 && `${lastSend.failed} paket değiştirilemedi; sebepleri satırlarda. `}
              {lastSend.skipped > 0 && `${lastSend.skipped} paket gönderilmedi (zaten bu firmadaydı ya da kilitliydi). `}
              {lastSend.ok > 0 && `${market} listesine yansıması birkaç dakika sürer; satırda "Değişti" yazınca tamamdır. `}
              {formatFull(lastSend.at)}
            </>
          }
          onClose={() => setLastSend(null)}
          actions={
            view !== 'gonderilen' && (
              <button type="button" className="btn" onClick={() => setView('gonderilen')}>
                Sonuçları göster
              </button>
            )
          }
        >
          {lastSend.stopped && (
            <p className="banner banner-warn">
              <CircleAlert size={18} aria-hidden="true" />
              <span>Gönderim yarıda kaldı: {lastSend.stopped} Gönderilmeyen paketler seçili duruyor.</span>
            </p>
          )}
        </ResultCard>
      )}

      {waitingCount > 0 && (
        <p className="hint cargo-waiting">
          <Clock size={16} aria-hidden="true" /> {waitingCount} paketin değişikliği {market} tarafına iletildi; listeye yansıması bekleniyor. Liste kendiliğinden yenilenir.
        </p>
      )}

      {(codes.ready.length > 0 || (view === 'gonderilen' && codes.pending > 0)) && (
        <div className="card cargo-codes" role="region" aria-label="Yeni kargo kodları">
          <div className="cargo-codes-info">
            <strong>
              {codes.ready.length > 0
                ? `${codes.ready.length} paketin yeni kargo kodu hazır`
                : 'Yeni kargo kodları bekleniyor'}
            </strong>
            <small className="muted">
              {codes.pending > 0
                ? `${codes.pending} paketin kodu ${market} listesine yansıyınca eklenir; liste kendiliğinden yenilenir. `
                : ''}
              {view === 'gonderilen' ? 'Kodlar gönderdiğiniz sırayla kopyalanır.' : 'Bu listede kargosu değişen paketlerin kodları.'}
            </small>
          </div>
          {codes.ready.length > 0 && (
            <div className="cargo-codes-actions">
              <button type="button" className="btn btn-primary" onClick={() => void copyCodes(false)}>
                <Copy size={18} aria-hidden="true" /> Kodları kopyala
              </button>
              <button type="button" className="btn" onClick={() => void copyCodes(true)}>
                <Copy size={18} aria-hidden="true" /> Sipariş no ile kopyala
              </button>
            </div>
          )}
        </div>
      )}

      <div className="wf-filters" ref={tableTop}>
        <WorkTabs<CargoView>
          label="Paket durumu"
          tabs={[
            { key: 'liste', label: 'Tüm paketler', count: rows.length },
            { key: 'sorunlu', label: 'Değişmeyen', count: problemRows.length, tone: 'bad' },
            ...(sentKeys.length > 0 ? [{ key: 'gonderilen' as const, label: 'Son gönderilenler', count: sentKeys.length }] : []),
            ...(selected.size > 0 ? [{ key: 'secili' as const, label: 'Seçilenler', count: selected.size, tone: 'primary' as const }] : []),
          ]}
          value={view}
          onChange={setView}
        />
        {(view === 'liste' || view === 'sorunlu') && carriers.length > 1 && (
          <div className="wf-carriers" role="group" aria-label="Şu anki kargo firmasına göre süz">
            <button type="button" className="chip" aria-pressed={carrierFilter === null} onClick={() => setCarrierFilter(null)}>
              Bütün kargolar
            </button>
            {carriers.map(([code, info]) => (
              <button key={code} type="button" className="chip wf-carrier" aria-pressed={carrierFilter === code} onClick={() => setCarrierFilter((f) => (f === code ? null : code))}>
                <CargoLogo code={info.code} name={info.name} height={18} />
                <b>{info.count}</b>
                {info.late > 0 && <span className="wf-carrier-late">{info.late} gecikmiş</span>}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="table-wrap">
        <table className="plain cargo-table">
          <thead>
            <tr>
              <th scope="col" className="col-check">
                <input
                  type="checkbox"
                  aria-label="Bu sayfadaki paketleri seç"
                  title="Bu sayfadaki paketleri seç"
                  checked={allPageSelected}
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
                  disabled={busy || pageSelectable.length === 0}
                />
              </th>
              <th scope="col">Sipariş</th>
              <th scope="col">Ürün</th>
              <th scope="col">Şu anki kargo</th>
              <th scope="col">Son tarih</th>
              <th scope="col">Durum</th>
              <th scope="col">
                <span className="sr-only">İşlem</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {pageRows.map((row, index) => {
              const state = states.get(row.key)!;
              const isSelected = selected.has(row.key);
              return (
                <tr
                  key={row.key}
                  className={`${isSelected ? 'is-selected' : ''} ${state.kind === 'hata' ? 'is-failed' : ''} ${state.lockMinutes > 0 ? 'is-locked' : ''}`}
                  onClick={(e) => toggleRow(index, e)}
                >
                  <td className="col-check">
                    {state.lockMinutes > 0 ? (
                      <span className="cargo-lock" title={`Az önce işlem yapıldı. ${state.lockMinutes} dakika sonra tekrar seçilebilir.`}>
                        <Lock size={16} aria-label="Kilitli" />
                      </span>
                    ) : (
                      <input
                        type="checkbox"
                        aria-label={`${row.orderNumber} siparişini seç`}
                        checked={isSelected}
                        onChange={() => undefined}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleRow(index, e);
                        }}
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
                  <td className="cargo-products">{row.products}</td>
                  <td>
                    <CargoLogo code={row.carrier} name={shortCargo(row.cargoCompany) || 'Kargo yok'} />
                    {row.cargoCode && (
                      <span className={`order-no cargo-code ${state.kind === 'verified' ? 'is-new' : ''}`}>
                        <small className="code" title={state.kind === 'verified' ? 'Yeni firmanın kargo kodu' : 'Kargo kodu'}>
                          {row.cargoCode}
                        </small>
                        <CopyButton text={row.cargoCode} label="Kargo kodunu kopyala" />
                      </span>
                    )}
                  </td>
                  <td className={row.late ? 'text-danger' : undefined}>{formatDeadline(row.deadlineAt, now)}</td>
                  <td className="cargo-result">
                    <RowStatus state={state} current={row.cargoCompany} />
                  </td>
                  <td className="cargo-row-action">
                    <button
                      type="button"
                      className="btn btn-quiet"
                      disabled={busy || state.lockMinutes > 0}
                      onClick={(e) => {
                        e.stopPropagation();
                        setDialogKeys([row.key]);
                      }}
                    >
                      Değiştir
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {shown.length === 0 && <p className="cargo-none">{view === 'sorunlu' ? 'Değişmeyen paket yok.' : 'Bu seçimde paket yok.'}</p>}
      </div>
      <Pager win={win} pageSize={pageSize} onPage={goPage} onPageSize={changePageSize} />

      <ActionBar active={selected.size > 0} label="Kargo değiştirme">
        {busy ? (
          <BarProgress
            done={progress.done}
            total={progress.total}
            text={
              <>
                {progress.done}/{progress.total} paket gönderildi, yeni firma:
                <CargoLogo code={cargoProviderOf(progress.provider.name)} name={progress.provider.name} height={20} />
              </>
            }
          />
        ) : (
          <>
            <div className="wf-bar-info">
              {selected.size === 0 ? (
                <>
                  <strong>Paket seçin</strong>
                  <span className="muted">Satıra tıklayın ya da sipariş numarası okutun.</span>
                </>
              ) : (
                <>
                  <strong>{selected.size} paket seçili</strong>
                  <span className="cargo-bar-mix">
                    {summarizeCarriers(selectedRows).map((c) => (
                      <span key={c.key} className="cargo-mix-item">
                        <CargoLogo code={c.code} name={c.name} height={18} /> {c.count}
                      </span>
                    ))}
                  </span>
                </>
              )}
            </div>
            <div className="wf-bar-actions">
              {(view === 'liste' || view === 'sorunlu') && shownSelectable.some((r) => !selected.has(r.key)) && (
                <button type="button" className="link-btn" onClick={() => setSelected((current) => new Set([...current, ...shownSelectable.map((r) => r.key)]))}>
                  Listedekilerin hepsini seç ({shownSelectable.length})
                </button>
              )}
              {(view === 'liste' || view === 'sorunlu') && lateSelectable.length > 0 && (
                <button type="button" className="link-btn" onClick={() => selectRows(lateSelectable)}>
                  Gecikmişleri seç ({lateSelectable.length})
                </button>
              )}
              {selected.size > 0 && (
                <button type="button" className="link-btn" onClick={() => setSelected(new Set())}>
                  Seçimi temizle
                </button>
              )}
              <button type="button" className="btn btn-primary wf-main" disabled={selected.size === 0} onClick={() => setDialogKeys([...selected])}>
                <Truck size={20} aria-hidden="true" /> {selected.size > 0 ? `${selected.size} paketin kargosunu değiştir` : 'Kargoyu değiştir'}
              </button>
            </div>
          </>
        )}
      </ActionBar>

      <HelpNote summary="Kargo değiştirme hakkında">
        <p>
          {family === 'hepsiburada'
            ? 'Hepsiburada her paket için seçilebilecek firmaları kendisi verir; paketlenmemiş ürünler kalem olarak değişir. Aynı pakete 2 dakika içinde ikinci istek gönderilmez.'
            : 'Trendyol aynı pakete 5 dakikada bir değişiklik kabul eder; reddettiği denemeden sonra da 5 dakika bekletir.'}{' '}
          Kilit simgesi o paketin henüz yeniden denenemeyeceğini gösterir. Shift tuşuna basılı tutup iki satıra tıklarsanız aradakiler de seçilir.
        </p>
      </HelpNote>

      <CargoLog log={log} />

      {dialogKeys && (
        <CargoDialog
          rows={allRows.filter((r) => dialogKeys.includes(r.key))}
          onCancel={() => setDialogKeys(null)}
          family={family}
          onConfirm={(provider) => void send(dialogKeys, provider)}
        />
      )}
    </section>
  );
}

export function Pager({
  win,
  pageSize,
  onPage,
  onPageSize,
}: {
  win: { page: number; pages: number };
  pageSize: PageSize;
  onPage: (page: number) => void;
  onPageSize: (size: PageSize) => void;
}) {
  // Çok sayfada ilk, son ve geçerli sayfanın çevresi gösterilir.
  const numbers = [...new Set([0, win.page - 1, win.page, win.page + 1, win.pages - 1])]
    .filter((n) => n >= 0 && n < win.pages)
    .sort((a, b) => a - b);
  return (
    <nav className="pager" aria-label="Sayfalar">
      <div className="pager-pages">
        <button type="button" className="btn btn-quiet" onClick={() => onPage(win.page - 1)} disabled={win.page === 0} aria-label="Önceki sayfa">
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
        {numbers.map((n, i) => (
          <span key={n} className="pager-item">
            {i > 0 && n - numbers[i - 1]! > 1 && <span className="pager-gap">…</span>}
            <button type="button" className="pager-num" aria-current={n === win.page ? 'page' : undefined} onClick={() => onPage(n)}>
              {n + 1}
            </button>
          </span>
        ))}
        <button type="button" className="btn btn-quiet" onClick={() => onPage(win.page + 1)} disabled={win.page >= win.pages - 1} aria-label="Sonraki sayfa">
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </div>
      <div className="pager-size" role="group" aria-label="Sayfada gösterilecek satır">
        <span>Sayfada</span>
        {PAGE_SIZES.map((size) => (
          <button key={size} type="button" className="chip" aria-pressed={pageSize === size} onClick={() => onPageSize(size)}>
            {size}
          </button>
        ))}
        <span>satır</span>
      </div>
    </nav>
  );
}

export function summarizeCarriers(rows: CargoRow[]): Array<{ key: string; code: CargoRow['carrier']; name: string; count: number }> {
  const counts = new Map<string, { key: string; code: CargoRow['carrier']; name: string; count: number }>();
  for (const row of rows) {
    const key = carrierKey(row);
    const entry = counts.get(key) ?? { key, code: row.carrier, name: carrierLabel(row), count: 0 };
    entry.count++;
    counts.set(key, entry);
  }
  return [...counts.values()].sort((a, b) => b.count - a.count);
}

function RowStatus({ state, current }: { state: RowState; current: string }) {
  const { kind, attempt, lockMinutes } = state;
  if (!kind || !attempt) return <span className="none">-</span>;
  const view = KIND_VIEW[kind];
  const toName = attempt.toName ?? attempt.toProvider;
  let text = attempt.message;
  if (kind === 'verified') text = 'Pazaryeri listesinde yeni firma görünüyor.';
  if (kind === 'waiting') text = 'Pazaryeri kabul etti. Listeye yansıması bekleniyor.';
  if (kind === 'mismatch') {
    text = `Pazaryeri kabul etmişti ama listede hâlâ ${shortCargo(current) || 'eski firma'} görünüyor. Satıcı panelinden kontrol edin.`;
  }
  return (
    <>
      <span className={`cargo-status tone-${view.tone}`}>
        <view.Icon size={16} aria-hidden="true" className={kind === 'waiting' ? 'spin' : undefined} />
        {view.label}
        {toName && (kind === 'verified' || kind === 'waiting' || kind === 'mismatch') && (
          <>
            <ArrowRight size={14} aria-hidden="true" />
            <CargoLogo code={cargoProviderOf(toName)} name={toName} height={16} />
          </>
        )}
      </span>
      {text && <small>{text}</small>}
      <small className="muted">
        {formatFull(attempt.at)}
        {attempt.actor ? `, ${attempt.actor}` : ''}
        {lockMinutes > 0 && ` · ${lockMinutes} dk sonra yeniden değiştirilebilir`}
      </small>
    </>
  );
}

interface OptionWithCount extends CargoOption {
  /** Seçili paketlerden kaçında bu firma seçilebilir. */
  count: number;
}

/**
 * Yeni firma seçimi. Trendyol'da sabit liste; Hepsiburada her paket için seçilebilecek firmaları verir, panel
 * seçili paketler için sorar ve kaç pakette uygun olduğunu yazar.
 */
function CargoDialog({
  rows,
  family,
  onCancel,
  onConfirm,
}: {
  rows: CargoRow[];
  family: BaseMarketplace;
  onCancel: () => void;
  onConfirm: (provider: CargoOption) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [provider, setProvider] = useState<CargoOption | null>(null);
  const [options, setOptions] = useState<OptionWithCount[] | null>(
    family === 'trendyol' ? CARGO_PROVIDERS.map((p) => ({ code: p.code, name: p.name, count: rows.length })) : null,
  );
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [asked, setAsked] = useState(rows.length);
  const closed = useRef(false);
  const from = summarizeCarriers(rows);
  const same = provider ? rows.filter((r) => sameCarrier(r.cargoCompany, provider.code, provider.name)).length : 0;
  const sendable = rows.length - same;
  const name = BASE_LABEL[family];

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  // Hepsiburada: seçili paketler için seçilebilecek firmalar (mağaza başına en fazla 40 paket sorulur).
  useEffect(() => {
    if (family === 'trendyol') return;
    let cancelled = false;
    void (async () => {
      const byStore = new Map<Marketplace, string[]>();
      for (const r of rows) byStore.set(r.marketplace, [...(byStore.get(r.marketplace) ?? []), r.packageId]);
      const merged = new Map<string, OptionWithCount>();
      let total = 0;
      try {
        for (const [marketplace, ids] of byStore) {
          const query = new URLSearchParams({ marketplace, packages: ids.slice(0, 40).join(',') });
          const response = await fetch(`/api/cargo/options?${query}`);
          const data = (await response.json().catch(() => ({}))) as { options?: OptionWithCount[]; asked?: number; error?: string };
          if (!response.ok || !data.options) throw new Error(data.error ?? 'Kargo firmaları alınamadı.');
          total += data.asked ?? ids.length;
          for (const o of data.options) {
            const entry = merged.get(o.code) ?? { ...o, count: 0 };
            entry.count += o.count;
            merged.set(o.code, entry);
          }
        }
        if (cancelled) return;
        setAsked(total);
        setOptions([...merged.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'tr')));
      } catch (e) {
        if (!cancelled) setOptionsError((e as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [family, rows]);

  const close = () => {
    if (closed.current) return;
    closed.current = true;
    ref.current?.close();
    onCancel();
  };

  return (
    <dialog ref={ref} className="dialog cargo-dialog" aria-labelledby="cargo-dialog-title" onClose={close}>
      <div className="cargo-dialog-inner">
        <header className="dialog-head">
          <h2 id="cargo-dialog-title">{rows.length === 1 ? `${rows[0]!.orderNumber} kargosunu değiştir` : `${rows.length} paketin kargosunu değiştir`}</h2>
        </header>

        <div className="cargo-dialog-from">
          <span>Şu an:</span>
          {from.map((c) => (
            <span key={c.key} className="cargo-mix-item">
              <CargoLogo code={c.code} name={c.name} height={20} /> {c.count} paket
            </span>
          ))}
        </div>

        <fieldset className="carrier-pick">
          <legend>Yeni kargo firması</legend>
          {optionsError ? (
            <p className="banner banner-error" role="alert">
              {optionsError}
            </p>
          ) : !options ? (
            <p className="muted cargo-options-loading">
              <LoaderCircle size={16} aria-hidden="true" className="spin" /> {name} seçilebilecek firmaları veriyor…
            </p>
          ) : (
            <div className="carrier-pick-grid">
              {options.map((p) => {
                const allSame = rows.every((r) => sameCarrier(r.cargoCompany, p.code, p.name));
                const partial = family !== 'trendyol' && p.count < asked;
                return (
                  <button
                    key={p.code}
                    type="button"
                    className="carrier-tile"
                    aria-pressed={provider?.code === p.code}
                    disabled={allSame || p.count === 0}
                    title={allSame ? 'Seçili paketlerin hepsi zaten bu firmada' : p.name}
                    onClick={() => setProvider({ code: p.code, name: p.name })}
                  >
                    <CargoLogo code={cargoProviderOf(p.name) ?? (CARGO_PROVIDERS.some((x) => x.code === p.code) ? (p.code as CargoRow['carrier']) : null)} name={p.name} height={26} />
                    <span>{p.name}</span>
                    {partial && (
                      <small className="muted">
                        {p.count}/{asked} pakette seçilebilir
                      </small>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </fieldset>

        {provider && (
          <p className="cargo-dialog-summary">
            <strong>{sendable} paket</strong> <ArrowRight size={16} aria-hidden="true" />{' '}
            <CargoLogo code={cargoProviderOf(provider.name)} name={provider.name} height={22} />
            {same > 0 && <span className="muted"> {same} paket zaten {provider.name} ile gidiyor, gönderilmeyecek.</span>}
          </p>
        )}
        <p className="cargo-dialog-note">
          {family === 'trendyol'
            ? 'Trendyol aynı pakete 5 dakikada bir değişiklik kabul eder. Anlaşmanızda olmayan firmayı Trendyol reddeder; sebebi satırda görünür. Her paket tek kez gönderilir.'
            : 'Hepsiburada her pakete uygun firmaları kendisi belirler; bir pakette seçilemeyen firmayı reddeder ve sebebi satırda görünür. Her paket tek kez gönderilir.'}
        </p>

        <div className="dialog-foot">
          <button type="button" className="btn" onClick={close}>
            Vazgeç
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!provider || sendable === 0}
            onClick={() => {
              if (!provider) return;
              closed.current = true;
              ref.current?.close();
              onConfirm(provider);
            }}
          >
            <Truck size={18} aria-hidden="true" />
            {provider ? `${sendable} paketin kargosunu değiştir` : 'Önce firma seçin'}
          </button>
        </div>
      </div>
    </dialog>
  );
}

const LOG_RESULT: Record<CargoChangeRecord['result'], { label: string; tone: string }> = {
  ok: { label: 'Kabul edildi', tone: 'ok' },
  hata: { label: 'Reddedildi', tone: 'bad' },
  belirsiz: { label: 'Yanıt yok', tone: 'warn' },
};

function CargoLog({ log }: { log: CargoChangeRecord[] }) {
  if (log.length === 0) return null;
  return (
    <details className="card cargo-log">
      <summary>
        <History size={18} aria-hidden="true" /> Son kargo işlemleri <span className="muted">(son 3 gün, {log.length} kayıt)</span>
      </summary>
      <div className="table-wrap">
        <table className="plain">
          <thead>
            <tr>
              <th scope="col">Zaman</th>
              <th scope="col">Yapan</th>
              <th scope="col">Sipariş</th>
              <th scope="col">Değişiklik</th>
              <th scope="col">Sonuç</th>
            </tr>
          </thead>
          <tbody>
            {log.map((entry, i) => {
              const result = LOG_RESULT[entry.result];
              return (
                <tr key={`${entry.at}-${entry.packageId}-${i}`}>
                  <td>{formatFull(entry.at)}</td>
                  <td>{entry.actor}</td>
                  <td>
                    <OrderNo value={entry.orderNumber || entry.packageId} />
                    <small className="muted"> {storeName(entry.marketplace)}</small>
                  </td>
                  <td>
                    <span className="cargo-change">
                      <CargoLogo code={cargoProviderOf(entry.fromCompany)} name={shortCargo(entry.fromCompany) || '-'} height={18} />
                      <ArrowRight size={14} aria-hidden="true" />
                      <CargoLogo code={cargoProviderOf(entry.toName ?? entry.toProvider)} name={entry.toName ?? entry.toProvider} height={18} />
                    </span>
                  </td>
                  <td className="cargo-result">
                    <span className={`cargo-status tone-${result.tone}`}>{result.label}</span>
                    {entry.error && <small>{entry.error}</small>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="hint">Saat {formatTime(Date.now())} itibarıyla.</p>
    </details>
  );
}
