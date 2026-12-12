import type { MarketplaceHealth } from '../../server/board.ts';
import { BASE_LABEL, baseMarketplace, type Marketplace } from '../../server/domain.ts';

/**
 * Mağaza bağlantısı koptuğunda uyarı. Tek seferlik hata (pazaryeri sunucusu bir kez 500 verdi) uyarı sayılmaz;
 * panel birkaç dakika sonra zaten yeniden dener. Art arda hata ya da uzun süre başarılı çekim olmaması kopukluktur.
 */

/** Bu kadar art arda hatalı çekim (5 dakikalık aralıkla yaklaşık 15 dakika) kopukluk sayılır. */
export const DOWN_AFTER_FAILS = 3;

export interface DownStore {
  marketplace: Marketplace;
  /** Siparişlerin en son ne zaman çekilebildiği; hiç çekilmediyse null. */
  lastSuccessAt: number | null;
  /** Kopukluğun başladığı an (ilk hatalı çekim ya da son başarılı çekim). */
  since: number | null;
  cause: string;
  fix: string;
  /** Çözüm kullanıcının elinde mi (anahtar yenileme) yoksa pazaryerinde mi (sunucu hatası). */
  needsAction: boolean;
}

export function downStores(health: MarketplaceHealth[]): DownStore[] {
  return health
    // Yalnızca art arda hata sayılır: panel yeniden açıldığında ilk çekim bitene kadar veri eski görünür, bu kopukluk değildir.
    .filter((h) => h.configured && h.failCount >= DOWN_AFTER_FAILS)
    .map((h) => ({ marketplace: h.marketplace, lastSuccessAt: h.lastSuccessAt, since: h.failingSince ?? h.lastSuccessAt, ...explainSyncError(h.marketplace, h.lastError) }));
}

/** Teknik hata metnini sebep ve yapılacak işe çevirir. */
export function explainSyncError(marketplace: Marketplace, error: string | null): { cause: string; fix: string; needsAction: boolean } {
  const market = BASE_LABEL[baseMarketplace(marketplace)];
  const text = error ?? '';
  const code = /hata (\d{3})|\((\d{3})\)/.exec(text);
  const status = code ? Number(code[1] ?? code[2]) : null;
  if (/API bilgilerini kabul etmedi/.test(text) || status === 401 || status === 403) {
    return {
      cause: `${market} API bilgilerini kabul etmiyor${status ? ` (hata ${status})` : ''}. Anahtar yenilenmiş, silinmiş ya da yetkisi kapatılmış olabilir.`,
      fix: `${market} satıcı panelinden yeni API bilgilerini alıp API bağlantıları sayfasına girin. Anahtarı siz değiştirmediyseniz ${market}'e neden kapandığını sorun.`,
      needsAction: true,
    };
  }
  if (status === 429) {
    return { cause: `${market} istek sınırına takıldı.`, fix: 'Panel kendisi yeniden deniyor. Uzun sürerse aynı anahtarı başka bir programın kullanıp kullanmadığına bakın.', needsAction: false };
  }
  if (status !== null && status >= 500) {
    return { cause: `${market} sunucusu hata veriyor (hata ${status}).`, fix: `Panel birkaç dakikada bir yeniden deniyor; sizin yapacağınız bir şey yok. Saatlerce sürerse ${market} destek hattına bildirin.`, needsAction: false };
  }
  if (/fetch failed|zaman aşımı|timeout|ENOTFOUND|ECONNRE|ETIMEDOUT|ağ hatası/i.test(text)) {
    return { cause: `${market} sunucusuna ulaşılamıyor.`, fix: 'Bu bilgisayarın internet bağlantısını kontrol edin. İnternet çalışıyorsa sorun pazaryerindedir; panel yeniden deniyor.', needsAction: false };
  }
  if (/JSON/.test(text)) {
    return { cause: `${market} bozuk yanıt veriyor.`, fix: 'Genellikle pazaryerinin geçici sorunudur; panel yeniden deniyor. Saatlerce sürerse bize haber verin.', needsAction: false };
  }
  if (!error) {
    return { cause: 'Siparişler bir süredir çekilemiyor.', fix: 'Panel penceresinin açık olduğunu ve internet bağlantısını kontrol edin.', needsAction: false };
  }
  return { cause: `${text.replace(/[.\s]+$/, '')}.`, fix: 'Panel yeniden deniyor. Sürerse API bağlantıları sayfasından bilgileri kontrol edin.', needsAction: true };
}

/** "3 saattir", "2 gündür" gibi süre. */
export function formatDownFor(since: number, now: number): string {
  const minutes = Math.max(1, Math.floor((now - since) / 60_000));
  if (minutes < 60) return `${minutes} dakikadır`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} saattir`;
  return `${Math.floor(hours / 24)} gündür`;
}
