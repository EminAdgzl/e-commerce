import { CircleAlert, CircleCheck, CircleHelp, LoaderCircle, ScanBarcode, X } from 'lucide-react';
import { useState, type ClipboardEvent, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { parseOrderNumbers, ORDER_LIST_MAX } from './cargoView.ts';
import { scanSummary, type ScanOutcome } from './scan.ts';

/**
 * Sipariş numarası okutma kutusu: okuyucu ya da klavye ile yazılıp Enter'a basılınca, ya da birden çok numara
 * yapıştırılınca onSubmit çağrılır ve kutu boşalır. Seçim silinmez, eklenir.
 */
export function ScanBox({
  id,
  title = 'Sipariş numarası okutun ya da yazın',
  scope,
  disabled,
  onSubmit,
  children,
}: {
  id: string;
  title?: string;
  /** Nerede aranacağı, ör. "bütün açık Trendyol siparişlerinde". */
  scope: string;
  disabled?: boolean;
  onSubmit: (text: string) => void;
  children?: ReactNode;
}) {
  const [text, setText] = useState('');
  const submit = (value: string) => {
    if (parseOrderNumbers(value).length === 0) return;
    onSubmit(value);
    setText('');
  };
  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      submit(text);
    }
  };
  // Tek satırlık kutu yapıştırılan satır sonlarını siler ve numaralar birleşirdi; çok numaralı yapıştırma doğrudan eklenir.
  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData('text');
    if (parseOrderNumbers(pasted).length > 1) {
      event.preventDefault();
      submit(pasted);
    }
  };
  return (
    <div className="wf-scan card">
      <label htmlFor={id} className="wf-scan-label">
        <ScanBarcode size={22} aria-hidden="true" />
        <span>
          {title}
          <small>
            Enter ile seçime eklenir; birden çok numarayı birlikte yapıştırabilirsiniz (en fazla {ORDER_LIST_MAX}). {scope}
          </small>
        </span>
      </label>
      <div className="wf-scan-row">
        <input
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          spellCheck={false}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          onPaste={onPaste}
          placeholder="ör. 10712345678"
          disabled={disabled}
        />
        <button type="button" className="btn" onClick={() => submit(text)} disabled={disabled || text.trim() === ''}>
          Seçime ekle
        </button>
      </div>
      {children}
    </div>
  );
}

/** Okutmanın sonucu: eklenenler, seçilemeyenler (sebebiyle) ve bulunamayanlar. */
export function ScanResult({ outcome, onClose, missingScope, extra }: { outcome: ScanOutcome; onClose: () => void; missingScope: string; extra?: ReactNode }) {
  const summary = scanSummary(outcome);
  const Icon = summary.tone === 'ok' ? CircleCheck : summary.tone === 'warn' ? CircleHelp : CircleAlert;
  return (
    <div className={`wf-scan-result tone-${summary.tone}`} role="status">
      <p>
        <Icon size={18} aria-hidden="true" /> {summary.text}
        <button type="button" className="link-btn" onClick={onClose}>
          Kapat
        </button>
      </p>
      {outcome.blocked.length > 0 && (
        <ul>
          {outcome.blocked.map((b) => (
            <li key={b.orderNumber}>
              <strong>{b.orderNumber}</strong>: {b.reason}
            </li>
          ))}
        </ul>
      )}
      {outcome.missing.length > 0 && (
        <p className="muted">
          {missingScope} yok (kargoya verilmiş, iptal ya da başka pazaryerinin olabilir): <span className="code">{outcome.missing.join(', ')}</span>
          {extra}
        </p>
      )}
    </div>
  );
}

export interface WorkTab<K extends string> {
  key: K;
  label: string;
  count: number;
  /** Dikkat isteyen sekme kırmızı yazılır (yalnızca seçiliyken değil, sayı varsa). */
  tone?: 'bad' | 'primary';
}

/** İş durumuna göre sekmeler: büyük, sayılı, tek seçimli. */
export function WorkTabs<K extends string>({ label, tabs, value, onChange }: { label: string; tabs: Array<WorkTab<K>>; value: K; onChange: (key: K) => void }) {
  return (
    <div className="seg seg-large wf-tabs" role="group" aria-label={label}>
      {tabs.map((t) => (
        <button key={t.key} type="button" aria-pressed={value === t.key} className={t.tone && t.count > 0 ? `wf-tab-${t.tone}` : undefined} onClick={() => onChange(t.key)}>
          {t.label}
          <small>{t.count} paket</small>
        </button>
      ))}
    </div>
  );
}

/** Altta hep görünen işlem çubuğu: solda seçim özeti, sağda bağlantılar ve tek ana düğme. */
export function ActionBar({ active, label, children }: { active: boolean; label: string; children: ReactNode }) {
  return (
    <div className={`wf-bar ${active ? 'has-selection' : ''}`} role="region" aria-label={label}>
      {children}
    </div>
  );
}

export function BarProgress({ text, done, total }: { text: ReactNode; done: number; total: number }) {
  return (
    <div className="cargo-progress wf-progress" role="status">
      <span className="cargo-progress-text">
        <LoaderCircle size={18} aria-hidden="true" className="spin" />
        {text}
      </span>
      <span className="cargo-progress-track">
        <span style={{ width: `${Math.round((done / Math.max(1, total)) * 100)}%` }} />
      </span>
    </div>
  );
}

/** Son işlemin sonucu: başlık, kısa açıklama, düğmeler ve (varsa) yapılamayanların listesi. */
export function ResultCard({
  tone,
  title,
  subtitle,
  actions,
  onClose,
  refEl,
  children,
}: {
  tone: 'ok' | 'warn' | 'bad';
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  onClose: () => void;
  refEl?: RefObject<HTMLDivElement | null>;
  children?: ReactNode;
}) {
  return (
    <div className={`card wf-result is-${tone}`} ref={refEl} role="status">
      <div className="wf-result-head">
        <div className="wf-result-title">
          {tone === 'bad' ? <CircleAlert size={24} aria-hidden="true" /> : <CircleCheck size={24} aria-hidden="true" />}
          <div>
            <h2>{title}</h2>
            {subtitle && <p className="muted">{subtitle}</p>}
          </div>
        </div>
        <div className="wf-result-actions">
          {actions}
          <button type="button" className="btn btn-quiet" onClick={onClose} aria-label="Sonucu kapat" title="Kapat">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      </div>
      {children}
    </div>
  );
}

/** Yardım metni: kapalı durur, gerekince açılır. */
export function HelpNote({ summary, children }: { summary: string; children: ReactNode }) {
  return (
    <details className="hint wf-help">
      <summary>{summary}</summary>
      {children}
    </details>
  );
}

/** Uzun mağaza listesi taşıyan uyarı: tek satır özet, liste tıklayınca açılır. */
export function ListNote({ icon, text, items }: { icon: ReactNode; text: string; items: string[] }) {
  return (
    <details className="banner banner-note wf-list-note">
      <summary>
        {icon}
        <span>
          {text} <span className="link-btn">Hangileri? ({items.length})</span>
        </span>
      </summary>
      <ul>
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </details>
  );
}
