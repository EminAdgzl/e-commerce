import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * Panel içi uyarılar: tarayıcının "onayla" ve "uyarı" pencereleri yerine sağ altta küçük bildirimler ve
 * sayfanın kendi onay penceresi. Bütün sayfalar aynı görünümü kullanır.
 */

export type ToastTone = 'success' | 'error' | 'warning' | 'info';

export interface ToastInput {
  tone: ToastTone;
  title: string;
  text?: string;
  /** Hata bildirimleri kullanıcı kapatana kadar durur; diğerleri birkaç saniye sonra kaybolur. */
  sticky?: boolean;
}

interface Toast extends ToastInput {
  id: number;
}

export interface ConfirmInput {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
}

interface Feedback {
  toast: (input: ToastInput) => void;
  confirm: (input: ConfirmInput) => Promise<boolean>;
}

const FeedbackContext = createContext<Feedback | null>(null);

export function useFeedback(): Feedback {
  const value = useContext(FeedbackContext);
  if (!value) throw new Error('useFeedback FeedbackProvider içinde kullanılmalı');
  return value;
}

const TOAST_ICON = { success: CircleCheck, error: CircleAlert, warning: TriangleAlert, info: Info } as const;
const TOAST_MS = 6_000;
const MAX_TOASTS = 4;

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [pending, setPending] = useState<(ConfirmInput & { resolve: (ok: boolean) => void }) | null>(null);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), []);

  const toast = useCallback(
    (input: ToastInput) => {
      const id = nextId.current++;
      setToasts((list) => [...list, { ...input, id }].slice(-MAX_TOASTS));
      if (!(input.sticky ?? input.tone === 'error')) setTimeout(() => dismiss(id), TOAST_MS);
    },
    [dismiss],
  );

  const confirm = useCallback(
    (input: ConfirmInput) =>
      new Promise<boolean>((resolve) => {
        setPending({ ...input, resolve });
      }),
    [],
  );

  const answer = (ok: boolean) => {
    pending?.resolve(ok);
    setPending(null);
  };

  return (
    <FeedbackContext.Provider value={{ toast, confirm }}>
      {children}
      {pending && <ConfirmDialog input={pending} onAnswer={answer} />}
      <div className="toasts" role="region" aria-label="Bildirimler" aria-live="polite">
        {toasts.map((t) => {
          const Icon = TOAST_ICON[t.tone];
          return (
            <div key={t.id} className={`toast toast-${t.tone}`} role={t.tone === 'error' ? 'alert' : 'status'}>
              <Icon size={20} aria-hidden="true" className="toast-icon" />
              <div className="toast-body">
                <strong>{t.title}</strong>
                {t.text && <span>{t.text}</span>}
              </div>
              <button type="button" className="toast-close" onClick={() => dismiss(t.id)} aria-label="Bildirimi kapat">
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
    </FeedbackContext.Provider>
  );
}

function ConfirmDialog({ input, onAnswer }: { input: ConfirmInput; onAnswer: (ok: boolean) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const answered = useRef(false);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const finish = (ok: boolean) => {
    if (answered.current) return;
    answered.current = true;
    ref.current?.close();
    onAnswer(ok);
  };

  return (
    <dialog ref={ref} className="dialog confirm-dialog" aria-labelledby="confirm-title" onClose={() => finish(false)}>
      <div className="confirm-inner">
        <h2 id="confirm-title">{input.title}</h2>
        <div className="confirm-body">{input.body}</div>
        <div className="dialog-foot">
          <button type="button" className="btn" onClick={() => finish(false)} autoFocus>
            {input.cancelLabel ?? 'Vazgeç'}
          </button>
          <button type="button" className={`btn ${input.tone === 'danger' ? 'btn-danger-solid' : 'btn-primary'}`} onClick={() => finish(true)}>
            {input.confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
