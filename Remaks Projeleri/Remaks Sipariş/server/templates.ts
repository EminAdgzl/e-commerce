import type { DatabaseSync } from 'node:sqlite';
import { inTransaction } from './db.ts';

export interface AnswerTemplate {
  id: number;
  title: string;
  body: string;
  /** "Seç" ile kaç kez kullanıldı (sıralama özelliğinden sonra sayılmaya başladı). */
  useCount: number;
}

export const TEMPLATE_TITLE_MAX = 80;
export const TEMPLATE_BODY_MAX = 2000;
const TEMPLATE_LIMIT = 200;

/** Kullanıcının belirlediği sırayla (sürükle-bırak ya da "kullanıma göre diz"). */
export function listTemplates(db: DatabaseSync): AnswerTemplate[] {
  return db
    .prepare('SELECT id, title, body, use_count AS useCount FROM answer_templates ORDER BY position, id')
    .all() as unknown as AnswerTemplate[];
}

/** Başlık boşsa metnin başından üretilir. Yeni şablon listenin sonuna eklenir. Hata varsa kullanıcıya gösterilecek metni döner. */
export function addTemplate(db: DatabaseSync, input: unknown, nowMs: number): string | null {
  if (typeof input !== 'object' || input === null) return 'Geçersiz istek';
  const { title, body } = input as Record<string, unknown>;
  const text = typeof body === 'string' ? body.trim() : '';
  if (!text) return 'Şablon metni boş olamaz.';
  if (text.length > TEMPLATE_BODY_MAX) return `Şablon en fazla ${TEMPLATE_BODY_MAX} karakter olabilir.`;
  const name = (typeof title === 'string' ? title.trim() : '') || text.replace(/\s+/g, ' ').slice(0, 40);
  if (name.length > TEMPLATE_TITLE_MAX) return `Başlık en fazla ${TEMPLATE_TITLE_MAX} karakter olabilir.`;
  const count = (db.prepare('SELECT COUNT(*) AS n FROM answer_templates').get() as { n: number }).n;
  if (count >= TEMPLATE_LIMIT) return `En fazla ${TEMPLATE_LIMIT} şablon kaydedilebilir.`;
  db.prepare(
    'INSERT INTO answer_templates (title, body, created_at, position) VALUES (?, ?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM answer_templates))',
  ).run(name, text, nowMs);
  return null;
}

const idOf = (input: unknown): number | null => {
  const id = typeof input === 'object' && input !== null ? (input as Record<string, unknown>).id : undefined;
  return typeof id === 'number' && Number.isInteger(id) ? id : null;
};

export function deleteTemplate(db: DatabaseSync, input: unknown): string | null {
  const id = idOf(input);
  if (id === null) return 'Geçersiz istek';
  db.prepare('DELETE FROM answer_templates WHERE id = ?').run(id);
  return null;
}

/**
 * Yeni sıra: bütün şablonların numaraları, istenen sırayla. Liste eksik ya da fazlaysa (bu arada başka biri şablon
 * eklemiş ya da silmiş) hiçbir şey değişmez; ekran güncel listeyi alır.
 */
export function reorderTemplates(db: DatabaseSync, input: unknown): string | null {
  const ids = typeof input === 'object' && input !== null ? (input as Record<string, unknown>).ids : undefined;
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'number' && Number.isInteger(id)) || new Set(ids).size !== ids.length) {
    return 'Geçersiz istek';
  }
  const current = (db.prepare('SELECT id FROM answer_templates').all() as Array<{ id: number }>).map((r) => r.id);
  if (current.length !== ids.length || !current.every((id) => ids.includes(id))) {
    return 'Şablon listesi bu arada değişmiş. Liste yenilendi; sıralamayı tekrar yapın.';
  }
  const update = db.prepare('UPDATE answer_templates SET position = ? WHERE id = ?');
  inTransaction(db, () => (ids as number[]).forEach((id, index) => update.run(index, id)));
  return null;
}

/** "Seç" ile kullanıldı. Silinmiş şablon sessizce atlanır. */
export function countTemplateUse(db: DatabaseSync, input: unknown): string | null {
  const id = idOf(input);
  if (id === null) return 'Geçersiz istek';
  db.prepare('UPDATE answer_templates SET use_count = use_count + 1 WHERE id = ?').run(id);
  return null;
}
