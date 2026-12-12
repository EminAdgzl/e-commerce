import { CircleAlert, CircleCheck, CircleHelp, Eye, EyeOff, FileText, PackageCheck, Printer, RotateCcw, Tag } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import type { BoardGroup } from '../../server/board.ts';
import type { LabelFetchRecord, LabelItemResult, LabelItemStatus } from '../../server/labels.ts';
import type { PickingItemResult, PickingItemStatus, PickingRecord } from '../../server/picking.ts';
import { LABEL_MARKETPLACES, LABEL_UNSUPPORTED_NOTE, LINE_PACKAGE_PREFIX } from '../../server/domain.ts';
import { Logo } from './App.tsx';
import { carrierKey, carrierLabel, Pager, storeName, summarizeCarriers, useNow } from './CargoPanel.tsx';
import {
  canPick,
  keyOf,
  packagesForCargo,
  PAGE_SIZES,
  pageWindow,
  pickStateOf,
  shortCargo,
  type CargoRow,
  type PageSize,
  type PickState,
} from './cargoView.ts';
import { CargoLogo } from './CargoLogo.tsx';
import { OrderNo } from './CopyButton.tsx';
import { useFeedback } from './feedback.tsx';
import { LABEL_PAPERS, printLabels, releaseLabels, renderLabels, type LabelPaper, type RenderedLabel } from './labelRender.ts';
import { labelTabOf, pickBlocksLabel, type LabelTab } from './labelFlow.ts';
import { scanRows, type ScanOutcome } from './scan.ts';
import { ActionBar, BarProgress, HelpNote, ResultCard, ScanBox, ScanResult, WorkTabs } from './Workflow.tsx';
import { formatDeadline, formatFull } from './view.ts';

/** Sunucu tek istekte en fazla 10 paket kabul eder; büyük seçim parça parça istenir, ilerleme görünür. */
const BATCH = 10;
/** Toplamaya alma bildirimi sunucuya en fazla 20'şer paket gider. */
const PICK_BATCH = 20;
const MAX_BOXES = 30;
const PAGE_SIZE_KEY = 'remaks-etiket-sayfa';
const PAPER_KEY = 'remaks-etiket-kagit';

interface Attempt {
  status: LabelItemStatus;
  message: string;
  at: number;
  actor: string | null;
  count: number;
  /** Etiket geldi ama eksik (Hepsiburada ortak kargo barkodu kapalı). */
  note: string | null;
}

/** Paketin son toplamaya alma bildirimi: bu oturumda gönderilen ya da kayıttaki. */
interface PickAttempt {
  status: PickingItemStatus;
  message: string;
  at: number;
  actor: string | null;
}

/** Hazırlanan bir paketin etiketleri, seçim sırasıyla. */
interface Prepared {
  key: string;
  row: CargoRow;
  labels: RenderedLabel[];
  note: string | null;
}

/** Son "Yazdır" işleminin sonucu: yazdırılanlar yeniden basılabilir, alınamayanlar sebebiyle listelenir. */
interface RunResult {
  at: number;
  prepared: Prepared[];
  failed: Array<{ row: CargoRow; message: string }>;
  /** İstek yarıda kaldıysa sebebi; kalan paketler istenmedi. */
  stopped: string | null;
}

type Step = { step: 'toplama' | 'etiket' | 'yazdir'; done: number; total: number };
type View = LabelTab | 'secili' | 'tumu';

const TABS: Array<{ key: View; label: string; empty: string }> = [
  { key: 'yazdirilacak', label: 'Yazdırılacak', empty: 'Yazdırılacak paket yok. Yeni siparişler geldikçe burada görünür.' },
  { key: 'yazdirildi', label: 'Yazdırıldı', empty: 'Son 3 günde etiketi yazdırılan paket yok.' },
  { key: 'sorunlu', label: 'Alınamayan', empty: 'Etiketi alınamayan paket yok.' },
  { key: 'tumu', label: 'Tümü', empty: 'Paket yok.' },
];

/** Etiketi panelden alınamayan paketin sebebi; alınabiliyorsa null. */
export function labelBlock(row: Pick<CargoRow, 'base' | 'packageId' | 'cargoCode'>): string | null {
  if (row.packageId.startsWith(LINE_PACKAGE_PREFIX)) return 'Paketlenmemiş. Hepsiburada etiketi paket için verir; önce siparişi paketleyin.';
  if (row.base === 'trendyol' && !row.cargoCode) return 'Trendyol henüz kargo kodu vermemiş; birkaç dakika sonra liste yenilenince alınabilir.';
  return null;
}

function savedPaper(): LabelPaper {
  try {
    const value = localStorage.getItem(PAPER_KEY);
    return LABEL_PAPERS.some((p) => p.key === value) ? (value as LabelPaper) : '150x100';
  } catch {
    return '150x100';
  }
}

function savedPageSize(): PageSize {
  try {
    const value = Number(localStorage.getItem(PAGE_SIZE_KEY));
    return (PAGE_SIZES as readonly number[]).includes(value) ? (value as PageSize) : 25;
  } catch {
    return 25;
  }
}

function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Tercih saklanamazsa yalnızca bu oturumda geçerli olur.
  }
}

const imagesOf = (prepared: Prepared[]) =>
  prepared.flatMap((p) => p.labels.filter((l): l is Extract<RenderedLabel, { kind: 'image' }> => l.kind === 'image'));

/**
 * Trendyol, Hepsiburada ve PttAVM kargo etiketleri. Akış: paketleri seç (tıklayarak ya da sipariş numarası okutarak),
 * "Yazdır"a bas. Panel gerekiyorsa Trendyol paketini toplamaya alır, etiketleri ister ve yazdırma penceresini açar.
 * groups: ekrandaki filtrelerden geçen siparişler; allGroups: bütün açık siparişler (numarayla seçim filtreden bağımsız).
 */
export function LabelPanel({ groups, allGroups }: { groups: BoardGroup[]; allGroups: BoardGroup[] }) {
  const { toast, confirm } = useFeedback();
  const rows = useMemo(() => packagesForCargo(groups, LABEL_MARKETPLACES), [groups]);
  const allRows = useMemo(() => packagesForCargo(allGroups, LABEL_MARKETPLACES), [allGroups]);
  const now = useNow(30_000);
  const [history, setHistory] = useState<Map<string, LabelFetchRecord>>(new Map());
  const [session, setSession] = useState<Map<string, Attempt>>(new Map());
  const [pickHistory, setPickHistory] = useState<Map<string, PickingRecord>>(new Map());
  const [pickSession, setPickSession] = useState<Map<string, PickAttempt>>(new Map());
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [carrierFilter, setCarrierFilter] = useState<string | null>(null);
  const [view, setView] = useState<View>('yazdirilacak');
  const [boxes, setBoxes] = useState<Map<string, number>>(new Map());
  const [progress, setProgress] = useState<Step | null>(null);
  const [result, setResult] = useState<RunResult | null>(null);
  const [preview, setPreview] = useState(false);
  const [pageSize, setPageSize] = useState<PageSize>(savedPageSize);
  const [paper, setPaper] = useState<LabelPaper>(savedPaper);
  const [page, setPage] = useState(0);
  const [scanResult, setScanResult] = useState<ScanOutcome | null>(null);
  const lastClicked = useRef<number | null>(null);
  const tableTop = useRef<HTMLDivElement>(null);
  const resultBox = useRef<HTMLDivElement>(null);
  const busy = progress !== null;

  const loadHistory = useCallback(async () => {
    try {
      const response = await fetch('/api/labels/history');
      if (!response.ok) throw new Error();
      const data = (await response.json()) as { fetches: LabelFetchRecord[]; pickings?: PickingRecord[] };
      setHistory(new Map(data.fetches.map((f) => [keyOf(f.marketplace, f.packageId), f])));
      setPickHistory(new Map((data.pickings ?? []).map((p) => [keyOf(p.marketplace, p.packageId), p])));
    } catch {
      toast({ tone: 'warning', title: 'Önceki etiket kayıtları yüklenemedi', text: 'Etiket yine alınır; daha önce yazdırılanlar "Yazdırılacak" listesinde görünebilir.' });
    }
  }, [toast]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  // Hazırlanan etiketlerin geçici adresleri panel kapanınca bırakılır.
  const resultRef = useRef(result);
  resultRef.current = result;
  useEffect(() => () => releaseLabels(resultRef.current?.prepared.flatMap((p) => p.labels) ?? []), []);

  const attemptOf = useCallback(
    (key: string): Attempt | null => {
      const own = session.get(key);
      if (own) return own;
      const past = history.get(key);
      return past
        ? { status: past.result, message: past.result === 'ok' ? '' : (past.error ?? ''), at: past.at, actor: past.actor, count: past.count, note: past.result === 'ok' ? past.error : null }
        : null;
    },
    [session, history],
  );
  const pickAttemptOf = (key: string): PickAttempt | null => {
    const own = pickSession.get(key);
    if (own) return own;
    const past = pickHistory.get(key);
    return past ? { status: past.result, message: past.error ?? '', at: past.at, actor: past.actor } : null;
  };
  const pickState = (row: CargoRow): PickState | null => pickStateOf(row, pickAttemptOf(row.key), now);
  const selectable = (row: CargoRow) => labelBlock(row) === null;
  const tabOf = (row: CargoRow): LabelTab => labelTabOf(!selectable(row), attemptOf(row.key)?.status ?? null, pickState(row) === 'hata');

  const inCarrier = (row: CargoRow) => !carrierFilter || carrierKey(row) === carrierFilter;
  const tabCounts = useMemo(() => {
    const counts: Record<View, number> = { yazdirilacak: 0, yazdirildi: 0, sorunlu: 0, tumu: 0, secili: 0 };
    for (const row of rows) {
      if (!inCarrier(row)) continue;
      counts[tabOf(row)]++;
      counts.tumu++;
    }
    return counts;
  }, [rows, carrierFilter, attemptOf, pickSession, pickHistory, now]);

  const carriers = useMemo(() => {
    const map = new Map<string, { count: number; name: string; code: CargoRow['carrier'] }>();
    for (const row of rows) {
      if (view !== 'tumu' && view !== 'secili' && tabOf(row) !== view) continue;
      const key = carrierKey(row);
      const entry = map.get(key) ?? { count: 0, name: carrierLabel(row), code: row.carrier };
      entry.count++;
      map.set(key, entry);
    }
    return [...map].sort((a, b) => b[1].count - a[1].count);
  }, [rows, view, attemptOf, pickSession, pickHistory, now]);

  const shown =
    view === 'secili'
      ? allRows.filter((row) => selected.has(row.key))
      : rows.filter((row) => inCarrier(row) && (view === 'tumu' || tabOf(row) === view));
  const win = pageWindow(shown.length, pageSize, page);
  const pageRows = shown.slice(win.from, win.to);
  const shownSelectable = shown.filter(selectable);
  const pageSelectable = pageRows.filter(selectable);
  const allPageSelected = pageSelectable.length > 0 && pageSelectable.every((r) => selected.has(r.key));
  const selectedRows = allRows.filter((r) => selected.has(r.key));
  const toPickCount = selectedRows.filter((r) => canPick(pickState(r))).length;

  // Listeden çıkan (kargoya verilen) paket seçimde kalmaz.
  useEffect(() => {
    setSelected((current) => {
      const open = new Set(allRows.map((r) => r.key));
      const keep = [...current].filter((key) => open.has(key));
      return keep.length === current.size ? current : new Set(keep);
    });
  }, [allRows]);

  useEffect(() => {
    setPage(0);
    lastClicked.current = null;
  }, [carrierFilter, view, pageSize]);

  useEffect(() => {
    if (view === 'secili' && selected.size === 0) setView('yazdirilacak');
  }, [view, selected.size]);

  const goPage = (next: number) => {
    setPage(next);
    lastClicked.current = null;
    tableTop.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  const choosePaper = (next: LabelPaper) => {
    setPaper(next);
    remember(PAPER_KEY, next);
  };

  const changePageSize = (size: PageSize) => {
    setPageSize(size);
    remember(PAGE_SIZE_KEY, String(size));
  };

  /** Okutulan ya da yapıştırılan numaraları seçime ekler (seçimi silmez). */
  const addNumbers = (text: string) => {
    const scanned = scanRows(allRows, text, selected, labelBlock);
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

  const boxesOf = (row: CargoRow) => (row.base === 'trendyol' ? (boxes.get(row.key) ?? 1) : undefined);

  const closeResult = () => {
    releaseLabels(result?.prepared.flatMap((p) => p.labels) ?? []);
    setResult(null);
    setPreview(false);
  };

  /** Trendyol paketlerini toplamaya alır; paket başına sonuç döner. */
  const sendPicking = async (queue: CargoRow[]): Promise<Map<string, PickingItemResult>> => {
    const out = new Map<string, PickingItemResult>();
    setProgress({ step: 'toplama', done: 0, total: queue.length });
    for (let i = 0; i < queue.length; i += PICK_BATCH) {
      const chunk = queue.slice(i, i + PICK_BATCH);
      const response = await fetch('/api/labels/picking', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ packages: chunk.map((r) => ({ marketplace: r.marketplace, packageId: r.packageId })) }),
      });
      const data = (await response.json().catch(() => ({}))) as { results?: PickingItemResult[]; error?: string };
      if (!response.ok || !data.results) throw new Error(data.error ?? 'Panel sunucusuna ulaşılamadı.');
      const at = Date.now();
      for (const r of data.results) out.set(keyOf(r.marketplace, r.packageId), r);
      setPickSession((current) => {
        const next = new Map(current);
        for (const r of data.results!) next.set(keyOf(r.marketplace, r.packageId), { status: r.status, message: r.message, at, actor: null });
        return next;
      });
      setProgress({ step: 'toplama', done: Math.min(i + PICK_BATCH, queue.length), total: queue.length });
    }
    return out;
  };

  /** Etiketleri ister ve çizer; alınamayanlar sebebiyle döner. */
  const fetchLabels = async (queue: CargoRow[], failed: RunResult['failed']): Promise<Prepared[]> => {
    const ready: Prepared[] = [];
    setProgress({ step: 'etiket', done: 0, total: queue.length });
    for (let i = 0; i < queue.length; i += BATCH) {
      const chunk = queue.slice(i, i + BATCH);
      const response = await fetch('/api/labels/fetch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ packages: chunk.map((r) => ({ marketplace: r.marketplace, packageId: r.packageId, boxes: boxesOf(r) })) }),
      });
      const data = (await response.json().catch(() => ({}))) as { results?: LabelItemResult[]; error?: string };
      if (!response.ok || !data.results) throw new Error(data.error ?? 'Panel sunucusuna ulaşılamadı.');
      const at = Date.now();
      const attempts = new Map<string, Attempt>();
      for (const item of data.results) {
        const key = keyOf(item.marketplace, item.packageId);
        const row = chunk.find((r) => r.key === key);
        let attempt: Attempt = { status: item.status, message: item.message, at, actor: null, count: item.labels.length, note: item.note ?? null };
        if (item.status === 'ok' && row) {
          try {
            ready.push({ key, row, labels: await renderLabels(item.labels), note: item.note ?? null });
          } catch (error) {
            console.error(error);
            attempt = { ...attempt, status: 'hata', message: 'Etiket pazaryerinden geldi ama ekranda çizilemedi. Sayfayı yenileyip tekrar deneyin.' };
          }
        }
        if (attempt.status !== 'ok' && row) failed.push({ row, message: attempt.message || 'Pazaryeri açıklama vermedi.' });
        attempts.set(key, attempt);
      }
      setSession((current) => new Map([...current, ...attempts]));
      setProgress({ step: 'etiket', done: Math.min(i + BATCH, queue.length), total: queue.length });
    }
    // Seçim sırası korunur: etiketler listedeki sırayla çıkar.
    return ready.sort((a, b) => queue.findIndex((r) => r.key === a.key) - queue.findIndex((r) => r.key === b.key));
  };

  const sendToPrinter = async (prepared: Prepared[]) => {
    const images = imagesOf(prepared);
    if (images.length === 0) return;
    setProgress({ step: 'yazdir', done: 0, total: images.length });
    try {
      await printLabels(images, paper);
    } catch (error) {
      console.error(error);
      toast({ tone: 'error', title: 'Yazdırma penceresi açılamadı', text: 'Etiketler hazır; "Tekrar yazdır" ile yeniden deneyin.' });
    } finally {
      setProgress(null);
    }
  };

  /** Tek düğmeli akış: gerekiyorsa toplamaya al, etiketleri al, yazdırma penceresini aç. */
  const run = async (keys: string[]) => {
    const queue = allRows.filter((r) => keys.includes(r.key) && selectable(r));
    if (queue.length === 0 || busy) return;
    const toPick = queue.filter((r) => canPick(pickState(r)));
    // PttAVM etiketi barkod açılınca gelir; barkod açmak siparişi PttAVM'de "Gönderime hazır"a geçirir.
    const toBarcode = queue.filter((r) => r.base === 'pttavm' && attemptOf(r.key)?.status !== 'ok');
    if (toPick.length > 0 || toBarcode.length > 0) {
      const stores = [...new Set(toPick.map((r) => storeName(r.marketplace)))].join(' ve ');
      const ok = await confirm({
        title: `${queue.length} paketin etiketi yazdırılsın mı?`,
        body: (
          <>
            {toPick.length > 0 && (
              <p>
                Önce <strong>{toPick.length} Trendyol paketi</strong> toplamaya alınacak ({stores}). Trendyol'da "Sipariş işleme alınmıştır" statüsüne geçer; bu adım
                geri alınamaz. Trendyol ortak etiketi ancak bundan sonra veriyor.
              </p>
            )}
            {toBarcode.length > 0 && (
              <p>
                <strong>{toBarcode.length} PttAVM siparişine</strong> PTT Kargo barkodu açılacak. Sipariş PttAVM'de "Gönderime hazır"a geçer ve paneldeki açık
                siparişlerden çıkar; bu adım geri alınamaz. Barkodu önceden açılmış siparişte yeni barkod açılmaz, aynı etiket gelir.
              </p>
            )}
          </>
        ),
        confirmLabel: toPick.length > 0 && toBarcode.length > 0 ? 'Onayla ve yazdır' : toPick.length > 0 ? 'Toplamaya al ve yazdır' : 'Barkod aç ve yazdır',
      });
      if (!ok) return;
    }

    closeResult();
    setScanResult(null);
    const failed: RunResult['failed'] = [];
    let prepared: Prepared[] = [];
    let stopped: string | null = null;
    try {
      let labelQueue = queue;
      if (toPick.length > 0) {
        const picks = await sendPicking(toPick);
        labelQueue = queue.filter((r) => {
          const pick = picks.get(r.key);
          if (!pickBlocksLabel(pick?.status)) return true;
          failed.push({ row: r, message: `Toplamaya alınamadı: ${pick?.message || 'Trendyol açıklama vermedi.'}` });
          return false;
        });
      }
      prepared = await fetchLabels(labelQueue, failed);
    } catch (e) {
      stopped = (e as Error).message;
    } finally {
      setProgress(null);
      void loadHistory();
    }

    setResult({ at: Date.now(), prepared, failed, stopped });
    // Etiketi alınan paket seçimden çıkar; alınamayan seçili kalır, sebebi görünür ve yeniden denenebilir.
    const done = new Set(prepared.map((p) => p.key));
    setSelected((current) => new Set([...current].filter((k) => !done.has(k))));
    requestAnimationFrame(() => resultBox.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
    await sendToPrinter(prepared);
  };

  if (allRows.length === 0) {
    return (
      <div className="card empty cargo-empty">
        <Tag size={28} aria-hidden="true" />
        <h2>Etiketi alınacak sipariş yok</h2>
        <p>Onay bekleyen ya da işlemdeki Trendyol, Hepsiburada ve PttAVM paketleri burada listelenir.</p>
      </div>
    );
  }

  const tabs = selected.size > 0 ? [...TABS.slice(0, 3), { key: 'secili' as View, label: 'Seçilenler', empty: '' }, TABS[3]!] : TABS;
  const resultImages = result ? imagesOf(result.prepared) : [];

  return (
    <section className="cargo labels wf" aria-label="Kargo etiketi yazdır">
      <ScanBox id="label-scan" scope="Ekrandaki filtrelerden bağımsız, bütün açık Trendyol, Hepsiburada ve PttAVM siparişlerinde aranır." disabled={busy} onSubmit={addNumbers}>
        {scanResult && <ScanResult outcome={scanResult} onClose={() => setScanResult(null)} missingScope="Açık Trendyol, Hepsiburada ve PttAVM siparişlerinde" />}
      </ScanBox>

      {result && (
        <ResultCard
          refEl={resultBox}
          tone={result.prepared.length === 0 ? 'bad' : result.failed.length > 0 || result.stopped ? 'warn' : 'ok'}
          title={result.prepared.length > 0 ? `${resultImages.length} etiket yazıcıya gönderildi` : 'Etiket alınamadı'}
          subtitle={
            <>
              {result.prepared.length > 0 && `${result.prepared.length} paket. `}
              {result.failed.length > 0 && `${result.failed.length} paketin etiketi alınamadı; sebepleri aşağıda, paketler seçili kaldı. `}
              {formatFull(result.at)}
            </>
          }
          onClose={closeResult}
          actions={
            resultImages.length > 0 && (
              <>
                <button type="button" className="btn" onClick={() => setPreview((v) => !v)} aria-expanded={preview}>
                  {preview ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />} {preview ? 'Etiketleri gizle' : 'Etiketleri göster'}
                </button>
                <button type="button" className="btn" onClick={() => void sendToPrinter(result.prepared)} disabled={busy}>
                  <RotateCcw size={18} aria-hidden="true" /> Tekrar yazdır
                </button>
              </>
            )
          }
        >
          {result.stopped && (
            <p className="banner banner-warn">
              <CircleAlert size={18} aria-hidden="true" />
              <span>İşlem yarıda kaldı, kalan paketler istenmedi: {result.stopped}</span>
            </p>
          )}
          {[...new Set(result.prepared.map((p) => p.note).filter((n): n is string => Boolean(n)))].map((note) => (
            <p key={note} className="banner banner-warn">
              <CircleAlert size={18} aria-hidden="true" />
              <span>{note}</span>
            </p>
          ))}
          {result.prepared.some((p) => p.labels.some((l) => l.kind === 'pdf')) && (
            <p className="banner">
              <FileText size={18} aria-hidden="true" />
              <span>
                Bazı etiketler PDF geldi; bunları ayrı açıp yazdırın:{' '}
                {result.prepared
                  .flatMap((p) => p.labels.filter((l): l is Extract<RenderedLabel, { kind: 'pdf' }> => l.kind === 'pdf').map((l) => ({ url: l.url, order: p.row.orderNumber })))
                  .map((p, i, all) => (
                    <a key={p.url} href={p.url} target="_blank" rel="noreferrer" className="label-pdf-link">
                      {p.order}
                      {i < all.length - 1 ? ', ' : ''}
                    </a>
                  ))}
              </span>
            </p>
          )}
          {result.failed.length > 0 && (
            <ul className="wf-failed">
              {result.failed.map(({ row, message }) => (
                <li key={row.key}>
                  <Logo code={row.marketplace} name="" size={20} />
                  <strong>{row.orderNumber}</strong>
                  <CargoLogo code={row.carrier} name={shortCargo(row.cargoCompany) || 'Kargo yok'} height={16} />
                  <span>{message}</span>
                </li>
              ))}
            </ul>
          )}
          {preview && (
            <ul className="label-grid">
              {result.prepared.flatMap((p) => {
                const own = p.labels.filter((l): l is Extract<RenderedLabel, { kind: 'image' }> => l.kind === 'image');
                return own.map((label, i) => (
                  <li key={`${p.key}-${i}`} className="label-thumb">
                    <img src={label.src} alt={`${p.row.orderNumber} kargo etiketi`} style={{ aspectRatio: `${label.widthMm} / ${label.heightMm}` }} />
                    <span className="label-thumb-caption">
                      <Logo code={p.row.marketplace} name="" size={18} />
                      <strong>{p.row.orderNumber}</strong>
                      {own.length > 1 && <span className="muted">Koli {i + 1}/{own.length}</span>}
                    </span>
                  </li>
                ));
              })}
            </ul>
          )}
        </ResultCard>
      )}

      <div className="wf-filters" ref={tableTop}>
        <WorkTabs
          label="Etiket durumu"
          tabs={tabs.map((t) => ({ key: t.key, label: t.label, count: t.key === 'secili' ? selected.size : tabCounts[t.key], tone: t.key === 'sorunlu' ? 'bad' : t.key === 'secili' ? 'primary' : undefined }))}
          value={view}
          onChange={setView}
        />
        {view !== 'secili' && carriers.length > 1 && (
          <div className="wf-carriers" role="group" aria-label="Kargo firmasına göre süz">
            <button type="button" className="chip" aria-pressed={carrierFilter === null} onClick={() => setCarrierFilter(null)}>
              Bütün kargolar
            </button>
            {carriers.map(([code, info]) => (
              <button key={code} type="button" className="chip wf-carrier" aria-pressed={carrierFilter === code} onClick={() => setCarrierFilter((f) => (f === code ? null : code))}>
                <CargoLogo code={info.code} name={info.name} height={18} />
                <b>{info.count}</b>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="table-wrap">
        <table className="plain cargo-table label-table">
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
              <th scope="col">Kargo</th>
              <th scope="col" title="Trendyol her koliye ayrı etiket verir">Koli</th>
              <th scope="col">Son tarih</th>
              <th scope="col">Durum</th>
              <th scope="col">
                <span className="sr-only">Tek paketi yazdır</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {pageRows.map((row, index) => {
              const block = labelBlock(row);
              const attempt = attemptOf(row.key);
              const isSelected = selected.has(row.key);
              return (
                <tr
                  key={row.key}
                  className={`${isSelected ? 'is-selected' : ''} ${attempt && (attempt.status === 'hata' || attempt.status === 'belirsiz') ? 'is-failed' : ''} ${block ? 'is-locked' : ''}`}
                  onClick={(e) => toggleRow(index, e)}
                >
                  <td className="col-check">
                    <input
                      type="checkbox"
                      aria-label={`${row.orderNumber} siparişini seç`}
                      title={block ?? undefined}
                      checked={isSelected}
                      onChange={() => undefined}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleRow(index, e);
                      }}
                      disabled={busy || block !== null}
                    />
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
                  </td>
                  <td className="label-boxes" onClick={(e) => e.stopPropagation()}>
                    {row.base === 'trendyol' && !block ? (
                      <input
                        type="number"
                        min={1}
                        max={MAX_BOXES}
                        value={boxes.get(row.key) ?? 1}
                        aria-label={`${row.orderNumber} koli sayısı`}
                        title="Trendyol etiketi ilk kez oluştururken koli sayısını kullanır; daha önce alındıysa aynı etiket gelir."
                        disabled={busy}
                        onChange={(e) => {
                          const value = Math.min(MAX_BOXES, Math.max(1, Math.round(Number(e.target.value) || 1)));
                          setBoxes((current) => new Map(current).set(row.key, value));
                        }}
                      />
                    ) : (
                      <span className="none" title={row.base === 'hepsiburada' ? 'Hepsiburada koli bilgisini kendi kaydından alır' : row.base === 'pttavm' ? 'PttAVM siparişe kendisi barkod açar' : undefined}>
                        -
                      </span>
                    )}
                  </td>
                  <td className={row.late ? 'text-danger' : undefined}>{formatDeadline(row.deadlineAt, now)}</td>
                  <td className="cargo-result">
                    <RowStatus block={block} attempt={attempt} pick={pickState(row)} pickAttempt={pickAttemptOf(row.key)} />
                  </td>
                  <td className="cargo-row-action">
                    <button
                      type="button"
                      className="btn btn-quiet"
                      title="Yalnızca bu paketin etiketini yazdır"
                      disabled={busy || block !== null}
                      onClick={(e) => {
                        e.stopPropagation();
                        void run([row.key]);
                      }}
                    >
                      <Printer size={16} aria-hidden="true" /> Yazdır
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {shown.length === 0 && <p className="cargo-none">{tabs.find((t) => t.key === view)?.empty || 'Bu seçimde paket yok.'}</p>}
      </div>
      <Pager win={win} pageSize={pageSize} onPage={goPage} onPageSize={changePageSize} />

      <ActionBar active={selected.size > 0} label="Yazdırma">
        {busy ? (
          <Progress step={progress} />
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
                  {toPickCount > 0 && (
                    <span className="wf-pick-note" title="Trendyol ortak etiketi toplamaya alınmış pakete veriyor">
                      <PackageCheck size={16} aria-hidden="true" /> {toPickCount} Trendyol paketi önce toplamaya alınacak
                    </span>
                  )}
                </>
              )}
            </div>
            <div className="wf-bar-actions">
              {view !== 'secili' && shownSelectable.some((r) => !selected.has(r.key)) && (
                <button type="button" className="link-btn" onClick={() => setSelected((current) => new Set([...current, ...shownSelectable.map((r) => r.key)]))}>
                  Listedekilerin hepsini seç ({shownSelectable.length})
                </button>
              )}
              {selected.size > 0 && (
                <button type="button" className="link-btn" onClick={() => setSelected(new Set())}>
                  Seçimi temizle
                </button>
              )}
              <label className="wf-paper">
                <span>Kağıt</span>
                <select value={paper} onChange={(e) => choosePaper(e.target.value as LabelPaper)}>
                  {LABEL_PAPERS.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" className="btn btn-primary wf-print" disabled={selected.size === 0} onClick={() => void run([...selected])}>
                <Printer size={20} aria-hidden="true" /> {selected.size > 0 ? `${selected.size} paketi yazdır` : 'Yazdır'}
              </button>
            </div>
          </>
        )}
      </ActionBar>

      <HelpNote summary="Yazıcı ayarı ve etiketler hakkında">
        <summary>Yazıcı ayarı ve etiketler hakkında</summary>
        <p>
          Yazdırma penceresinde etiket yazıcınızı seçin. Kağıt boyutu alttaki "Kağıt" seçimiyle aynı olmalı (şu an{' '}
          {paper === 'auto' ? 'etiketin kendi ölçüsü' : LABEL_PAPERS.find((p) => p.key === paper)!.label}), kenar boşluğu "Yok", ölçek %100. Etiket kağıda oranı bozulmadan
          sığdırılır.
        </p>
        <p>
          Etiketler pazaryerinin ortak etiket servisinden gelir: Trendyol'da Trendyol Express ve Aras, Hepsiburada'da HepsiJet ve Aras, PttAVM'de PTT Kargo. Başka
          firmadaki paketin ret sebebi "Alınamayan" sekmesinde yazar; o etiketi satıcı panelinden yazdırın. Aynı paket tekrar yazdırılırsa aynı etiket gelir. Shift
          tuşuyla iki satıra tıklarsanız aradakiler de seçilir.
        </p>
        <p>
          PttAVM'de etiket için önce siparişe PTT Kargo barkodu açılır; sipariş "Gönderime hazır"a geçer ve birkaç dakika içinde açık siparişlerden çıkar. Tekrar
          basmak gerekirse PttAVM satıcı panelini kullanın.
        </p>
        <p>{LABEL_UNSUPPORTED_NOTE}</p>
      </HelpNote>
    </section>
  );
}

function Progress({ step }: { step: Step }) {
  const text =
    step.step === 'toplama'
      ? `Trendyol paketleri toplamaya alınıyor: ${step.done}/${step.total}`
      : step.step === 'etiket'
        ? `Etiketler alınıyor: ${step.done}/${step.total} paket`
        : `${step.total} etiket yazıcıya hazırlanıyor, yazdırma penceresi açılacak`;
  return <BarProgress text={text} done={step.step === 'yazdir' ? step.total : step.done} total={step.total} />;
}

const PICK_VIEW: Record<PickState, { label: string; tone: string; Icon: typeof CircleCheck } | null> = {
  bekliyor: null,
  gonderildi: { label: 'Toplamaya alındı', tone: 'ok', Icon: PackageCheck },
  'yanit-yok': { label: 'Toplama bildirimine yanıt gelmedi', tone: 'warn', Icon: CircleHelp },
  hata: { label: 'Toplamaya alınamadı', tone: 'bad', Icon: CircleAlert },
};

const STATUS_VIEW: Record<LabelItemStatus, { label: string; tone: string; Icon: typeof CircleCheck }> = {
  ok: { label: 'Yazdırıldı', tone: 'ok', Icon: CircleCheck },
  hata: { label: 'Etiket alınamadı', tone: 'bad', Icon: CircleAlert },
  belirsiz: { label: 'Yanıt gelmedi', tone: 'warn', Icon: CircleHelp },
  atlandi: { label: 'İstenmedi', tone: 'muted', Icon: CircleHelp },
};

/** Satırın tek bakışta durumu: alınamıyorsa sebebi, denendiyse sonucu, yoksa "Bekliyor". */
function RowStatus({ block, attempt, pick, pickAttempt }: { block: string | null; attempt: Attempt | null; pick: PickState | null; pickAttempt: PickAttempt | null }) {
  if (block) return <small className="muted">{block}</small>;
  const pickView = pick ? PICK_VIEW[pick] : null;
  const pickLine = pickView && (
    <span className={`cargo-status tone-${pickView.tone}`}>
      <pickView.Icon size={16} aria-hidden="true" />
      {pickView.label}
    </span>
  );
  if (!attempt) {
    return (
      <>
        {pickLine ?? <span className="none">Bekliyor</span>}
        {pick === 'hata' && pickAttempt?.message && <small>{pickAttempt.message}</small>}
      </>
    );
  }
  const partial = attempt.status === 'ok' && attempt.note;
  const view = partial ? { label: 'Etiket eksik geldi', tone: 'warn', Icon: CircleHelp } : STATUS_VIEW[attempt.status];
  return (
    <>
      <span className={`cargo-status tone-${view.tone}`}>
        <view.Icon size={16} aria-hidden="true" />
        {view.label}
        {attempt.status === 'ok' && attempt.count > 1 && ` (${attempt.count} etiket)`}
      </span>
      {attempt.status !== 'ok' && attempt.message && <small>{attempt.message}</small>}
      {partial && <small>{attempt.note}</small>}
      <small className="muted">
        {formatFull(attempt.at)}
        {attempt.actor ? `, ${attempt.actor}` : ''}
      </small>
    </>
  );
}
