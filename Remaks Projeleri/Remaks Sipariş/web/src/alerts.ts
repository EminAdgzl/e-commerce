import { useEffect, useRef, useState } from 'react';
import type { Board } from '../../server/board.ts';
import type { ClaimSummary } from '../../server/claims.ts';
import type { QuestionSummary } from '../../server/questions.ts';
import { downStores } from './connectionAlert.ts';
import { MARKETPLACE_NAME } from './view.ts';

/**
 * Ekrana bakmadan haberdar olmak için: yeni geciken sipariş ya da yeni müşteri sorusu gelince Windows
 * bildirimi. Bildirim yalnızca panel bir tarayıcı sekmesinde açıkken çalışır; izin kullanıcıdan istenir.
 * İlk yüklemede bildirim gönderilmez, yalnızca sonradan eklenenler bildirilir.
 */

const isActive = (status: string) => status === 'ONAY_BEKLIYOR' || status === 'ISLEMDE';

/** Gecikmiş açık siparişler; pazaryeri panelleri gibi paket başına bir sayılır. */
export function lateOrderKeys(board: Board): Set<string> {
  const keys = new Set<string>();
  for (const group of board.groups) {
    for (const line of group.lines) {
      if (isActive(line.panelStatus) && line.urgency === 'GECIKMIS') keys.add(`${line.marketplace}|${line.packageId || line.orderNumber}`);
    }
  }
  return keys;
}

export type NotifyPermission = 'unsupported' | 'default' | 'granted' | 'denied';

const currentPermission = (): NotifyPermission => ('Notification' in window ? Notification.permission : 'unsupported');

function notify(title: string, body: string, tag: string, hash: string): void {
  if (currentPermission() !== 'granted') return;
  const n = new Notification(title, { body, tag, icon: '/brand/favicon.png' });
  n.onclick = () => {
    window.focus();
    location.hash = hash;
    n.close();
  };
}

export function useAlerts(board: Board | null, questions: QuestionSummary | null, claims: ClaimSummary | null = null) {
  const [permission, setPermission] = useState<NotifyPermission>(currentPermission);
  const lateBefore = useRef<Set<string> | null>(null);
  const newestBefore = useRef<number | null | undefined>(undefined);
  const claimBefore = useRef<number | null | undefined>(undefined);
  const downBefore = useRef<Set<string> | null>(null);

  useEffect(() => {
    if (!board) return;
    const late = lateOrderKeys(board);
    const before = lateBefore.current;
    if (before) {
      const added = [...late].filter((k) => !before.has(k)).length;
      if (added > 0) notify(`${added} sipariş gecikti`, `Toplam ${late.size} gecikmiş sipariş var. Siparişler ekranında Gecikmiş'e bakın.`, 'remaks-gecikme', '#/');
    }
    lateBefore.current = late;
  }, [board]);

  useEffect(() => {
    if (!questions) return;
    const before = newestBefore.current;
    if (before !== undefined && questions.newestAskedAt !== null && (before === null || questions.newestAskedAt > before)) {
      notify('Yeni müşteri sorusu', `${questions.waiting} soru cevap bekliyor.`, 'remaks-soru', '#/sorular');
    }
    newestBefore.current = questions.newestAskedAt;
  }, [questions]);

  // Mağaza bağlantısı koptuğunda ve düzeldiğinde; siparişleri gelmeyen mağaza fark edilmezse sipariş kaçar.
  useEffect(() => {
    if (!board || board.demo) return;
    const down = downStores(board.health);
    const now = new Set(down.map((d) => d.marketplace as string));
    const before = downBefore.current;
    if (before) {
      for (const d of down) {
        if (!before.has(d.marketplace)) notify(`${MARKETPLACE_NAME[d.marketplace]} bağlantısı koptu`, `Siparişler panele gelmiyor. ${d.cause}`, `remaks-baglanti-${d.marketplace}`, '#/');
      }
      for (const m of before) {
        if (!now.has(m)) notify(`${MARKETPLACE_NAME[m as keyof typeof MARKETPLACE_NAME]} bağlantısı düzeldi`, 'Siparişler yeniden çekiliyor.', `remaks-baglanti-${m}`, '#/');
      }
    }
    downBefore.current = now;
  }, [board]);

  // Ürünü depoya ulaşan iade onay beklemeye düşünce; Trendyol 48 saatte kendisi kabul ediyor.
  useEffect(() => {
    if (!claims) return;
    const before = claimBefore.current;
    if (before !== undefined && claims.newestAt !== null && (before === null || claims.newestAt > before)) {
      notify('İade onay bekliyor', `${claims.waiting} iade onay ya da ret bekliyor.`, 'remaks-iade', '#/iadeler');
    }
    claimBefore.current = claims.newestAt;
  }, [claims]);

  const lateCount = board ? lateOrderKeys(board).size : 0;
  useEffect(() => {
    document.title = lateCount > 0 ? `(${lateCount} gecikmiş) Remaks Siparişleri` : 'Remaks Siparişleri';
  }, [lateCount]);

  const askPermission = async () => {
    if (!('Notification' in window)) return;
    setPermission(await Notification.requestPermission());
  };

  return { lateCount, permission, askPermission };
}
