import { ArrowLeft, ArrowUpRight, History, LayoutGrid, Search } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { baseMarketplace, storeOf, storesOf, type AnswerLimits, type BaseMarketplace, type Store } from '../../server/domain.ts';
import type { Question } from '../../server/questions.ts';
import type { QuestionSource } from '../../server/sync.ts';
import type { AnswerTemplate } from '../../server/templates.ts';
import { Logo } from './App.tsx';
import { TemplatePanel } from './TemplatePanel.tsx';
import {
  BASE_NAME,
  formatAgo,
  formatDeadline,
  formatFull,
  formatOverdue,
  formatTime,
  groupQuestions,
  isStaleWaiting,
  MARKETPLACE_NAME,
  otherQuestionsOf,
  productLink,
  questionsByCustomer,
  questionMarketCounts,
  searchQuestions,
  STORE_LABEL,
  storeLabel,
} from './view.ts';

type Tab = 'bekleyen' | 'eski' | 'cevaplanan';
type StoreFilter = 'hepsi' | Store;

/** Seçili pazaryerinde olan mağazalar; Violet yalnızca Hepsiburada'da çıkar. */
const storeFiltersOf = (base: BaseMarketplace): { key: StoreFilter; label: string }[] => [
  { key: 'hepsi', label: 'Tüm mağazalar' },
  ...storesOf(base).map((m) => ({ key: storeOf(m), label: STORE_LABEL[storeOf(m)] })),
];

const matchesStore = (q: Question, store: StoreFilter) => store === 'hepsi' || storeOf(q.marketplace) === store;

type PanelSource = QuestionSource & { testEnvironment: boolean };

const PAGE_SIZE = 25;
const POLL_MS = 60_000;

function DeadlineTag({ question, now }: { question: Question; now: number }) {
  if (question.status === 'CEVAPLANDI') return <span className="tag tag-success">Cevaplandı</span>;
  if (question.status === 'KAPANDI') return <span className="tag tag-muted">Kapandı</span>;
  const deadline = question.answerDeadlineAt;
  if (deadline !== null && deadline < now) return <span className="tag tag-danger">{formatOverdue(deadline, now)}</span>;
  const text = formatDeadline(deadline, now);
  return <span className={`tag ${text.startsWith('Bugün') ? 'tag-today' : 'tag-muted'}`}>{text}</span>;
}

function AnswerForm({
  question,
  limits,
  draft,
  setDraft,
  onSent,
}: {
  question: Question;
  limits: AnswerLimits;
  draft: string;
  setDraft: (text: string) => void;
  onSent: () => Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const id = `cevap-${question.marketplace}-${question.questionId}`;
  const length = draft.trim().length;
  const valid = length >= limits.min && length <= limits.max;

  // Şablon seçilince metin değişir; önceki metne verilen gönderme onayı geçerli kalmasın.
  useEffect(() => setConfirming(false), [draft]);

  const send = async () => {
    setSending(true);
    setProblem(null);
    try {
      const response = await fetch('/api/questions/answer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ marketplace: question.marketplace, questionId: question.questionId, text: draft }),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        setProblem(data.error ?? 'Cevap gönderilemedi.');
        setConfirming(false);
        return;
      }
      setDraft('');
      await onSent();
    } catch {
      setProblem('Panel sunucusuna ulaşılamadı. Cevap gönderilmedi.');
      setConfirming(false);
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <div className="field">
        <label htmlFor={id}>Cevabınız</label>
        <textarea
          id={id}
          rows={5}
          maxLength={limits.max}
          value={draft}
          disabled={sending}
          onChange={(e) => { setDraft(e.target.value); setConfirming(false); }}
        />
        <small>{length} / {limits.max} karakter{limits.min > 1 && `, en az ${limits.min}`}</small>
      </div>
      {problem && <p className="field-error" role="alert">{problem}</p>}
      {confirming ? (
        <div className="qconfirm" role="group" aria-label="Gönderme onayı">
          <p>Cevap {MARKETPLACE_NAME[question.marketplace]} üzerinden müşteriye gider ve geri alınamaz.</p>
          <div>
            <button type="button" className="btn btn-primary" disabled={sending} onClick={() => void send()}>
              {sending ? 'Gönderiliyor' : 'Evet, gönder'}
            </button>
            <button type="button" className="btn" disabled={sending} onClick={() => setConfirming(false)}>Vazgeç</button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn btn-primary" disabled={!valid} onClick={() => setConfirming(true)}>Cevabı gönder</button>
      )}
    </>
  );
}

/** Grup başlığı günü söylediği için satırda yalnızca saat ya da durum kalır. */
function itemTime(question: Question, now: number): { text: string; late: boolean } {
  if (question.status === 'CEVAPLANDI') return { text: 'Cevaplandı', late: false };
  if (question.status === 'KAPANDI') return { text: 'Kapandı', late: false };
  const deadline = question.answerDeadlineAt;
  if (deadline === null) return { text: '', late: false };
  return deadline < now ? { text: formatOverdue(deadline, now), late: true } : { text: formatTime(deadline), late: false };
}

function QuestionItem({
  question,
  now,
  selected,
  onSelect,
  others,
}: {
  question: Question;
  now: number;
  selected: boolean;
  onSelect: () => void;
  /** Aynı müşterinin diğer soru sayısı. */
  others: number;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const time = itemTime(question, now);

  // Cevap gönderilince sıradaki soru seçilir; listede görünür kalsın.
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  return (
    <li>
      <button ref={ref} type="button" className="qitem" aria-current={selected ? 'true' : undefined} onClick={onSelect}>
        <Logo code={question.marketplace} name="" size={22} />
        <span className="qitem-main">
          <span className="qitem-text">{question.text}</span>
          <span className="qitem-meta">
            <span>{storeLabel(question.marketplace)}</span>
            {question.stockCode && <span className="qitem-code">{question.stockCode}</span>}
            {others > 0 && (
              <span className="qitem-repeat" title="Bu müşteri daha önce de soru sordu">
                <History size={13} aria-hidden="true" /> {others} soru daha
              </span>
            )}
          </span>
        </span>
        <span className={`qitem-time ${time.late ? 'text-danger' : ''}`}>{time.text}</span>
      </button>
    </li>
  );
}

const HISTORY_STATUS: Record<Question['status'], { label: string; className: string }> = {
  BEKLIYOR: { label: 'Cevap bekliyor', className: 'tag tag-warn' },
  CEVAPLANDI: { label: 'Cevaplandı', className: 'tag tag-success' },
  KAPANDI: { label: 'Kapandı', className: 'tag tag-muted' },
};
const HISTORY_FIRST = 3;

/**
 * Aynı müşterinin diğer soruları (cevaplananlar ve diğer mağazadakiler dahil). Müşteri pazaryerinin verdiği numaradan
 * üretilen geri çevrilemez kodla eşlenir; kim olduğu panelde tutulmaz.
 */
function CustomerHistory({ history }: { history: Question[] }) {
  const [all, setAll] = useState(false);
  if (history.length === 0) return null;
  const shown = all ? history : history.slice(0, HISTORY_FIRST);
  return (
    <section className="qd-history" aria-label="Bu müşterinin diğer soruları">
      <h3>
        <History size={18} aria-hidden="true" /> Bu müşterinin diğer soruları <span>{history.length}</span>
      </h3>
      <ul>
        {shown.map((q) => {
          const status = HISTORY_STATUS[q.status];
          return (
            <li key={`${q.marketplace}|${q.questionId}`} className="qh-item">
              <div className="qh-meta">
                <Logo code={q.marketplace} name="" size={18} />
                <span>{storeLabel(q.marketplace)}</span>
                <span>{formatFull(q.askedAt)}</span>
                <span className={status.className}>{status.label}</span>
              </div>
              {q.productName && <p className="qh-product">{q.productName}</p>}
              <p className="qh-question">{q.text}</p>
              {q.answerText && (
                <p className="qh-answer">
                  <strong>Cevap:</strong> {q.answerText}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {history.length > HISTORY_FIRST && (
        <button type="button" className="btn btn-quiet" onClick={() => setAll((v) => !v)}>
          {all ? 'Daha az göster' : `Tümünü göster (${history.length})`}
        </button>
      )}
    </section>
  );
}

/** Ürünün pazaryerindeki sayfası yeni sekmede açılır; sayfa adresi bilinmiyorsa pazaryerinde ürün adıyla arama açılır. */
function ProductLink({ question }: { question: Question }) {
  const link = productLink(question);
  if (!link) return null;
  const market = BASE_NAME[baseMarketplace(question.marketplace)];
  return (
    <a
      className="qd-product-link"
      href={link.url}
      target="_blank"
      rel="noopener noreferrer"
      title={link.exact ? `Ürünün ${market} sayfasını yeni sekmede açar` : `Ürün sayfasının adresi gelmedi; ${market} içinde ürün adıyla arama açılır`}
    >
      {link.exact ? 'Ürüne git' : 'Ürünü ara'}
      {link.exact ? <ArrowUpRight size={15} aria-hidden="true" /> : <Search size={14} aria-hidden="true" />}
    </a>
  );
}

function QuestionDetail({
  question,
  now,
  limits,
  draft,
  setDraft,
  onSent,
  onBack,
  templates,
  setTemplates,
  history,
}: {
  question: Question;
  now: number;
  /** Aynı müşterinin diğer soruları, en yeni önce. */
  history: Question[];
  limits: AnswerLimits | null;
  draft: string;
  setDraft: (text: string) => void;
  onSent: () => Promise<void>;
  onBack: () => void;
  templates: AnswerTemplate[];
  setTemplates: (list: AnswerTemplate[]) => void;
}) {
  return (
    <section className="qdetail" aria-label="Seçili soru">
      <button type="button" className="btn btn-quiet qback" onClick={onBack}>
        <ArrowLeft size={18} aria-hidden="true" /> Listeye dön
      </button>
      <header className="qd-head">
        <Logo code={question.marketplace} name="" size={32} />
        <div className="qd-product">
          <p className="qd-product-name">
            <strong>{question.productName}</strong>
            <ProductLink question={question} />
          </p>
          <span>
            {MARKETPLACE_NAME[question.marketplace]}
            {question.stockCode && <code>{question.stockCode}</code>}
          </span>
        </div>
        <DeadlineTag question={question} now={now} />
      </header>

      <div className="qd-columns">
      <div className="qd-main">
      <p className="qd-question">{question.text}</p>
      <p className="qd-dates">
        Soruldu: {formatFull(question.askedAt)}
        {question.status === 'BEKLIYOR' && question.answerDeadlineAt !== null && (
          <>
            <br />
            <span>Son cevap: {formatFull(question.answerDeadlineAt)}</span>
            {baseMarketplace(question.marketplace) === 'trendyol' && (
              <>
                <br />
                <span>12 mesai saati (08.00-20.00, pazar hariç) üzerinden hesaplandı. Süre geçse de soru 3 iş günü içinde cevaplanabilir.</span>
              </>
            )}
          </>
        )}
      </p>

      {question.status === 'BEKLIYOR' &&
        (limits ? (
          <AnswerForm question={question} limits={limits} draft={draft} setDraft={setDraft} onSent={onSent} />
        ) : (
          <p className="qd-note">Bu pazaryerinde cevap henüz panelden gönderilmiyor. Cevabı pazaryerinin kendi panelinden yazın.</p>
        ))}
      {question.status === 'CEVAPLANDI' && (
        <div className="qd-answer">
          <strong>Cevap</strong>
          <p>{question.answerText ?? 'Cevap metni yok'}</p>
          {question.answeredAt !== null && <p className="qd-dates">Cevaplandı: {formatFull(question.answeredAt)}</p>}
        </div>
      )}
      {question.status === 'KAPANDI' && <p className="qd-dates">Bu soru kapandı, artık cevaplanamaz.</p>}
      <CustomerHistory history={history} />
      </div>
      {question.status === 'BEKLIYOR' && limits && (
        <TemplatePanel templates={templates} setTemplates={setTemplates} maxLength={limits.max} onPick={setDraft} />
      )}
      </div>
    </section>
  );
}

const WIDE_SCREEN = '(min-width: 961px)';

function useWideScreen(): boolean {
  const [wide, setWide] = useState(() => matchMedia(WIDE_SCREEN).matches);
  useEffect(() => {
    const media = matchMedia(WIDE_SCREEN);
    const onChange = () => setWide(media.matches);
    // Bazı tarayıcılarda pencere büyütülünce change olayı gelmiyor; boyut değişimi de dinlenir.
    media.addEventListener('change', onChange);
    addEventListener('resize', onChange);
    return () => {
      media.removeEventListener('change', onChange);
      removeEventListener('resize', onChange);
    };
  }, []);
  return wide;
}

const keyOf = (q: Question) => `${q.marketplace}|${q.questionId}`;

function sourceSummary(sources: QuestionSource[], now: number): string {
  const fetched = sources.filter((s) => s.lastSuccessAt !== null);
  if (sources.length === 0) return 'API bilgileri girilince sorular buraya gelir.';
  if (fetched.length === 0) return 'Sorular çekiliyor.';
  const latest = Math.max(...fetched.map((s) => s.lastSuccessAt!));
  return `${fetched.length} mağazanın soruları ${formatAgo(latest, now)}.`;
}

export function QuestionsPage() {
  const [questions, setQuestions] = useState<Question[] | null>(null);
  const [sources, setSources] = useState<PanelSource[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [templates, setTemplates] = useState<AnswerTemplate[]>([]);

  useEffect(() => {
    void fetch('/api/templates')
      .then((r) => (r.ok ? r.json() : { templates: [] }))
      .then((data: { templates: AnswerTemplate[] }) => setTemplates(data.templates))
      .catch(() => setTemplates([]));
  }, []);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('bekleyen');
  const [market, setMarket] = useState<BaseMarketplace | null>(null);
  const [store, setStore] = useState<StoreFilter>('hepsi');
  const [query, setQuery] = useState('');
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE_SIZE);
  const [now, setNow] = useState(() => Date.now());
  const wide = useWideScreen();

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/questions');
      if (!response.ok) throw new Error();
      const data = (await response.json()) as { questions: Question[]; sources: PanelSource[] };
      setQuestions(data.questions);
      setSources(data.sources);
      setNow(Date.now());
      setError(null);
    } catch {
      setError('Sorular okunamadı. Sunucu penceresinin açık olduğunu kontrol edin.');
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  const searched = useMemo(() => searchQuestions(questions ?? [], query), [questions, query]);
  // Filtrelerden bağımsız: müşterinin bütün soruları (cevaplanan ve başka mağazadakiler dahil).
  const byCustomer = useMemo(() => questionsByCustomer(questions ?? []), [questions]);
  const isConnected = (base: BaseMarketplace) => sources.some((s) => baseMarketplace(s.marketplace) === base);
  // Test hesabının sayısı canlı mağazanın sayısı sanılmasın.
  const isTest = (base: BaseMarketplace) => sources.some((s) => baseMarketplace(s.marketplace) === base && s.testEnvironment);
  const inMarket = market ? searched.filter((q) => baseMarketplace(q.marketplace) === market) : searched;
  const inStore = inMarket.filter((q) => matchesStore(q, store));
  // Pazaryerinin 30 günden uzun süredir "bekliyor" gösterdiği sorular ayrı durur; asıl sayıyı şişirmesin.
  const tabOf = (q: Question): Tab => (q.status !== 'BEKLIYOR' ? 'cevaplanan' : isStaleWaiting(q, now) ? 'eski' : 'bekleyen');
  const waiting = inStore.filter((q) => tabOf(q) === 'bekleyen');
  const stale = inStore.filter((q) => tabOf(q) === 'eski');
  const answered = inStore.filter((q) => tabOf(q) === 'cevaplanan');
  const inTab = tab === 'bekleyen' ? waiting : tab === 'eski' ? stale : answered;
  const isInTab = (q: Question) => tabOf(q) === tab;
  // Pazaryeri sayıları seçili pazaryerinden etkilenmez; başka pazaryerine geçince ne bulunacağı görünür.
  const tabAll = searched.filter(isInTab);
  const markets = questionMarketCounts(tabAll);
  const marketInTab = inMarket.filter(isInTab);
  const visible = inTab.slice(0, shown);

  const resetPaging = () => {
    setShown(PAGE_SIZE);
    setOpenKey(null);
  };
  const chooseMarket = (next: BaseMarketplace | null) => {
    setMarket(next);
    setStore('hepsi');
    resetPaging();
  };
  const filtered = market !== null || query.trim() !== '';

  // Geniş ekranda ilk soru hazır açık gelir; telefonda önce liste görünür.
  const selected = visible.find((q) => keyOf(q) === openKey) ?? (wide ? (visible[0] ?? null) : null);

  /** Cevaplanan soru listeden çıkar, sıradaki açılır. */
  const sentAndNext = async () => {
    const index = selected ? visible.findIndex((q) => keyOf(q) === keyOf(selected)) : -1;
    const next = visible[index + 1] ?? visible[index - 1];
    setOpenKey(next ? keyOf(next) : null);
    await load();
  };

  return (
    <>
      <header className="page-head">
        <div className="page-title">
          <div>
            <h1>Soru-Cevap</h1>
            <p className="page-sub">{sourceSummary(sources, now)}</p>
          </div>
        </div>
      </header>

      {error && <p className="banner banner-error" role="alert">{error}</p>}

      {sources.filter((s) => s.error).map((s) => (
        <p key={s.marketplace} className="banner banner-error" role="alert">
          {MARKETPLACE_NAME[s.marketplace]} soruları çekilemedi: {s.error}
        </p>
      ))}

      <div className="tabs" role="group" aria-label="Soru durumu">
        <button type="button" className="tab tab-onay" aria-pressed={tab === 'bekleyen'} onClick={() => { setTab('bekleyen'); resetPaging(); }}>
          Cevap bekleyen <span className="tab-count">{waiting.length}</span>
        </button>
        {(stale.length > 0 || tab === 'eski') && (
          <button type="button" className="tab" aria-pressed={tab === 'eski'} onClick={() => { setTab('eski'); resetPaging(); }}>
            30 günden eski <span className="tab-count">{stale.length}</span>
          </button>
        )}
        <button type="button" className="tab" aria-pressed={tab === 'cevaplanan'} onClick={() => { setTab('cevaplanan'); resetPaging(); }}>
          Cevaplanan ve kapanan <span className="tab-count">{answered.length}</span>
        </button>
      </div>

      {tab === 'eski' && (
        <p className="hint">
          Bu sorular 30 günden eski ama pazaryeri hâlâ "cevap bekliyor" gösteriyor. Çoğu artık önemini yitirmiştir; birkaçını pazaryeri
          panelinden kontrol edin. Cevap göndermek yine mümkündür.
        </p>
      )}

      <div className="qfilters">
        <label className="search">
          <span className="visually-hidden">Stok kodu, ürün veya soru ara</span>
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            placeholder="Stok kodu, ürün veya soru ara"
            value={query}
            onChange={(e) => { setQuery(e.target.value); resetPaging(); }}
          />
        </label>
        <div className="chips" role="group" aria-label="Pazaryeri">
          <button type="button" className="chip qchip" aria-pressed={market === null} onClick={() => chooseMarket(null)}>
            <LayoutGrid size={16} aria-hidden="true" /> Tümü <b>{tabAll.length}</b>
          </button>
          {markets.map(({ base, count }) => (
            <button
              key={base}
              type="button"
              className={`chip qchip ${isConnected(base) ? '' : 'is-off'}`}
              aria-pressed={market === base}
              onClick={() => chooseMarket(market === base ? null : base)}
            >
              <Logo code={base} name="" size={18} /> {BASE_NAME[base]} {isTest(base) && <span>Test</span>} {isConnected(base) ? <b>{count}</b> : <span>Bağlı değil</span>}
            </button>
          ))}
        </div>
        {market && isConnected(market) && (
          <div className="seg qstores" role="group" aria-label={`${BASE_NAME[market]} mağazası`}>
            {storeFiltersOf(market).map(({ key, label }) => (
              <button key={key} type="button" aria-pressed={store === key} onClick={() => { setStore(key); resetPaging(); }}>
                {label} <b>{marketInTab.filter((q) => matchesStore(q, key)).length}</b>
              </button>
            ))}
          </div>
        )}
      </div>

      {market && !isConnected(market) ? (
        <div className="empty">
          <h2>{BASE_NAME[market]} soruları panele bağlı değil</h2>
          <p>API bilgileri girilmemiş ya da bu pazaryerinin soru servisi panelde yok.</p>
        </div>
      ) : market && isTest(market) && inTab.length === 0 ? (
        <div className="empty">
          <h2>{BASE_NAME[market]} şu an test ortamından okunuyor</h2>
          <p>Bu sayı test hesabına ait. Canlı mağazanızın soruları, canlı API bilgileri girilince gelir.</p>
        </div>
      ) : questions !== null && inTab.length === 0 ? (
        <div className="empty">
          <h2>{filtered ? 'Bu filtrelere uyan soru yok' : tab === 'bekleyen' ? 'Cevap bekleyen soru yok' : tab === 'eski' ? '30 günden eski bekleyen soru yok' : 'Cevaplanan ya da kapanan soru yok'}</h2>
          {filtered && (
            <button type="button" className="btn" onClick={() => { chooseMarket(null); setQuery(''); }}>Filtreleri temizle</button>
          )}
        </div>
      ) : (
        <div className={`qinbox ${selected ? 'has-selection' : ''}`}>
          <div className="qlist-pane">
            {groupQuestions(visible, now).map((group) => (
              <section key={group.key}>
                <h2 className={`qgroup qgroup-${group.tone}`}>
                  {group.label} <span>{group.questions.length}</span>
                </h2>
                <ul>
                  {group.questions.map((q) => (
                    <QuestionItem
                      key={keyOf(q)}
                      question={q}
                      now={now}
                      selected={selected !== null && keyOf(selected) === keyOf(q)}
                      onSelect={() => setOpenKey(keyOf(q))}
                      others={otherQuestionsOf(byCustomer, q).length}
                    />
                  ))}
                </ul>
              </section>
            ))}
            {inTab.length > 0 && (
              <div className="qmore">
                <span>{inTab.length} sorudan {visible.length} tanesi gösteriliyor</span>
                {visible.length < inTab.length && (
                  <button type="button" className="btn" onClick={() => setShown((n) => n + PAGE_SIZE)}>Daha fazla göster</button>
                )}
              </div>
            )}
          </div>
          {selected && (
            <QuestionDetail
              key={keyOf(selected)}
              question={selected}
              now={now}
              limits={sources.find((s) => s.marketplace === selected.marketplace)?.answerLimits ?? null}
              draft={drafts[keyOf(selected)] ?? ''}
              setDraft={(text) => setDrafts((current) => ({ ...current, [keyOf(selected)]: text }))}
              onSent={sentAndNext}
              onBack={() => setOpenKey(null)}
              templates={templates}
              setTemplates={setTemplates}
              history={otherQuestionsOf(byCustomer, selected)}
            />
          )}
        </div>
      )}
    </>
  );
}
