import type { LabelItemStatus } from '../../server/labels.ts';
import type { PickingItemStatus } from '../../server/picking.ts';

/**
 * Etiket ekranının iş listesi: her paket tek bir sekmede durur.
 * - yazdirilacak: etiketi alınabilir ve henüz alınmamış
 * - yazdirildi: etiketi alındı (yazdırma penceresine gönderildi)
 * - sorunlu: panelden alınamaz (paketlenmemiş, kargo kodu yok) ya da son deneme başarısız
 */
export type LabelTab = 'yazdirilacak' | 'yazdirildi' | 'sorunlu';

export function labelTabOf(blocked: boolean, status: LabelItemStatus | null, pickFailed = false): LabelTab {
  if (blocked) return 'sorunlu';
  if (status === 'ok') return 'yazdirildi';
  if (status === 'hata' || status === 'belirsiz' || pickFailed) return 'sorunlu';
  return 'yazdirilacak';
}

/**
 * Toplamaya alma sonucu etiketi engeller mi: yalnızca Trendyol açıkça reddettiyse etiket istenmez
 * (Trendyol etiketi toplanmayan pakete vermiyor). Yanıt gelmediyse ya da zaten işleme alınmışsa etiket yine denenir.
 */
export function pickBlocksLabel(status: PickingItemStatus | undefined): boolean {
  return status === 'hata';
}
