import { ArrowDown, ArrowUp, ArrowUpDown, Check, GripVertical, Plus, Trash2 } from 'lucide-react';
import { useFeedback } from './feedback.tsx';
import { useRef, useState, type DragEvent, type FormEvent } from 'react';
import type { AnswerTemplate } from '../../server/templates.ts';
import { byUse, moveItem } from './templateOrder.ts';

async function post(path: string, body: unknown): Promise<{ templates?: AnswerTemplate[]; error?: string }> {
  try {
    const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return (await response.json().catch(() => ({ error: 'İstek tamamlanamadı.' }))) as { templates?: AnswerTemplate[]; error?: string };
  } catch {
    return { error: 'Panel sunucusuna ulaşılamadı.' };
  }
}

/**
 * Hazır cevaplar. Seçilen şablon cevap kutusuna yazılır; gönderim yine onayla yapılır. "Sırala" modunda şablonlar
 * sürüklenerek ya da oklarla yer değiştirir; sıra herkes için ortaktır ve hemen kaydedilir.
 */
export function TemplatePanel({
  templates,
  setTemplates,
  maxLength,
  onPick,
}: {
  templates: AnswerTemplate[];
  setTemplates: (list: AnswerTemplate[]) => void;
  maxLength: number;
  onPick: (body: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [sorting, setSorting] = useState(false);
  const { confirm, toast } = useFeedback();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Sürüklenen şablon ve sürükleme sırasındaki geçici sıra (bırakınca kaydedilir). */
  const [dragId, setDragId] = useState<number | null>(null);
  const [preview, setPreview] = useState<AnswerTemplate[] | null>(null);
  const saving = useRef(Promise.resolve());
  const list = preview ?? templates;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const result = await post('/api/templates', { title, body });
    setBusy(false);
    if (!result.templates) {
      setProblem(result.error ?? 'Kaydedilemedi.');
      return;
    }
    setTemplates(result.templates);
    setTitle('');
    setBody('');
    setProblem(null);
    setAdding(false);
  };

  const remove = async (template: AnswerTemplate) => {
    const ok = await confirm({ title: 'Şablon silinsin mi?', body: `"${template.title}" hazır cevabı silinecek.`, confirmLabel: 'Şablonu sil', tone: 'danger' });
    if (!ok) return;
    const result = await post('/api/templates/delete', { id: template.id });
    if (result.templates) setTemplates(result.templates);
    else setProblem(result.error ?? 'Silinemedi.');
  };

  /** Yeni sıra ekranda hemen görünür; kayıt sırayla gider, reddedilirse sunucunun güncel listesine dönülür. */
  const commit = (next: AnswerTemplate[]) => {
    const previous = templates;
    setTemplates(next);
    saving.current = saving.current.then(async () => {
      const result = await post('/api/templates/order', { ids: next.map((t) => t.id) });
      if (result.error) {
        setTemplates(result.templates ?? previous);
        setProblem(result.error);
      } else {
        setProblem(null);
      }
    });
  };

  const move = (index: number, to: number) => {
    if (to < 0 || to >= templates.length || to === index) return;
    commit(moveItem(templates, index, to));
  };

  const sortByUse = () => {
    const next = byUse(templates);
    if (next.every((t, i) => t.id === templates[i]!.id)) {
      toast({ tone: 'info', title: 'Sıra zaten kullanıma göre', text: 'Kullanım sayıları "Seç" düğmesine her basışta artar.' });
      return;
    }
    commit(next);
    toast({ tone: 'success', title: 'En çok kullanılanlar üste alındı' });
  };

  const pick = (template: AnswerTemplate) => {
    onPick(template.body);
    // Kullanım sayısı arka planda artar; sayılamazsa cevap yine kutuya yazılmıştır.
    setTemplates(templates.map((t) => (t.id === template.id ? { ...t, useCount: t.useCount + 1 } : t)));
    void post('/api/templates/use', { id: template.id });
  };

  const onDragStart = (event: DragEvent, id: number) => {
    setDragId(id);
    setPreview(templates);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(id));
  };

  const onDragOver = (event: DragEvent, overIndex: number) => {
    if (dragId === null || !preview) return;
    event.preventDefault();
    const from = preview.findIndex((t) => t.id === dragId);
    if (from !== overIndex && from !== -1) setPreview(moveItem(preview, from, overIndex));
  };

  const onDragEnd = () => {
    const next = preview;
    setDragId(null);
    setPreview(null);
    if (next && next.some((t, i) => t.id !== templates[i]?.id)) commit(next);
  };

  return (
    <aside className="qtemplates" aria-label="Hazır cevaplar">
      <div className="qt-head">
        <h3>Hazır cevaplar <span>{templates.length}</span></h3>
        <div className="qt-head-actions">
          {templates.length > 1 && !adding && (
            <button type="button" className="btn btn-quiet" aria-pressed={sorting} onClick={() => setSorting((v) => !v)}>
              {sorting ? <Check size={18} aria-hidden="true" /> : <ArrowUpDown size={18} aria-hidden="true" />} {sorting ? 'Bitti' : 'Sırala'}
            </button>
          )}
          {!adding && !sorting && (
            <button type="button" className="btn btn-quiet" onClick={() => setAdding(true)}>
              <Plus size={18} aria-hidden="true" /> Yeni
            </button>
          )}
        </div>
      </div>

      {sorting && (
        <div className="qt-sortbar">
          <p>Şablonu tutup sürükleyin ya da oklarla taşıyın. Sıra herkes için kaydedilir.</p>
          <button type="button" className="btn" onClick={sortByUse}>
            En çok kullanılanı üste al
          </button>
        </div>
      )}

      {adding && (
        <form className="qt-form" onSubmit={(e) => void save(e)}>
          <div className="field">
            <label htmlFor="sablon-baslik">Başlık</label>
            <input id="sablon-baslik" value={title} maxLength={80} placeholder="Boş bırakılırsa metinden alınır" onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="sablon-metin">Metin</label>
            <textarea id="sablon-metin" rows={4} value={body} maxLength={2000} required onChange={(e) => setBody(e.target.value)} />
          </div>
          <div className="qt-actions">
            <button type="submit" className="btn btn-primary" disabled={busy || !body.trim()}>{busy ? 'Kaydediliyor' : 'Kaydet'}</button>
            <button type="button" className="btn" onClick={() => { setAdding(false); setProblem(null); }}>Vazgeç</button>
          </div>
        </form>
      )}
      {problem && <p className="field-error" role="alert">{problem}</p>}

      {templates.length === 0 && !adding ? (
        <p className="qt-empty">Henüz şablon yok. Sık verdiğiniz cevapları "Yeni" ile ekleyin, sonra tek tıkla kullanın.</p>
      ) : (
        <ul className={`qt-list ${sorting ? 'is-sorting' : ''}`}>
          {list.map((template, index) => {
            const tooLong = template.body.length > maxLength;
            return (
              <li
                key={template.id}
                className={`qt-item ${dragId === template.id ? 'is-dragging' : ''}`}
                draggable={sorting}
                onDragStart={sorting ? (e) => onDragStart(e, template.id) : undefined}
                onDragOver={sorting ? (e) => onDragOver(e, index) : undefined}
                onDrop={sorting ? (e) => e.preventDefault() : undefined}
                onDragEnd={sorting ? onDragEnd : undefined}
              >
                {sorting ? (
                  <div className="qt-sortrow">
                    <GripVertical size={18} aria-hidden="true" className="qt-grip" />
                    <span className="qt-sorttitle">
                      <strong>{template.title}</strong>
                      <small>{template.useCount > 0 ? `${template.useCount} kez kullanıldı` : 'Henüz kullanılmadı'}</small>
                    </span>
                    <span className="qt-arrows">
                      <button type="button" className="btn btn-quiet" aria-label={`${template.title} yukarı taşı`} disabled={index === 0} onClick={() => move(index, index - 1)}>
                        <ArrowUp size={18} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="btn btn-quiet"
                        aria-label={`${template.title} aşağı taşı`}
                        disabled={index === list.length - 1}
                        onClick={() => move(index, index + 1)}
                      >
                        <ArrowDown size={18} aria-hidden="true" />
                      </button>
                    </span>
                  </div>
                ) : (
                  <>
                    <strong>{template.title}</strong>
                    <p>{template.body}</p>
                    <div className="qt-actions">
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={tooLong}
                        title={tooLong ? `Bu pazaryeri en fazla ${maxLength} karakter kabul ediyor` : undefined}
                        onClick={() => pick(template)}
                      >
                        Seç
                      </button>
                      <button type="button" className="btn btn-quiet qt-delete" aria-label={`${template.title} şablonunu sil`} onClick={() => void remove(template)}>
                        <Trash2 size={18} aria-hidden="true" />
                      </button>
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
