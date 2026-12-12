/** Yeniden denemenin anlamsız olduğu hata: yanlış anahtar, yanlış adres ya da beklenmeyen yanıt biçimi. */
export class PermanentError extends Error {
  override name = 'PermanentError';
  /** Yazma isteğinde pazaryerinin ret açıklaması (kısaltılmış). Loga yazılmaz; yalnızca kullanıcıya gösterilir. */
  detail?: string;
}

/**
 * Veri okumak içindir. POST token almak ve POST ile çalışan listeleme servisleri için kullanılır.
 * Tek yazma işlemi kullanıcının gönderdiği soru cevabıdır: `once` ile tek deneme yapılır, tekrar gönderilmez.
 * Pazarama cevabı PUT ister.
 */
export type HttpGet = (
  url: string,
  headers: Record<string, string>,
  /**
   * `text`: yanıt JSON değildir (n11 SOAP), metin olarak döner. `method: 'GET'` gövdesiz okumadır; `detail` ile
   * reddedilen okumada da pazaryerinin açıklaması alınır (kargo etiketi: "bu firmada ortak etiket yok" gibi).
   */
  post?: { body: string | Uint8Array; once?: boolean; text?: boolean; method?: 'PUT' | 'GET'; detail?: boolean },
) => Promise<unknown>;

export interface HttpOptions {
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  retries?: number;
  timeoutMs?: number;
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Hata mesajında sorgu parametreleri ve yanıt gövdesi bulunmaz; gövde müşteri verisi içerebilir. */
const safePath = (url: string): string => {
  const parsed = new URL(url);
  return `${parsed.host}${parsed.pathname}`;
};

export function createHttpGet(options: HttpOptions = {}): HttpGet {
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleep = options.sleep ?? realSleep;
  const retries = options.retries ?? 3;
  const timeoutMs = options.timeoutMs ?? 30_000;

  return async (url, headers, post) => {
    let lastError: Error = new Error('İstek yapılamadı');

    const maxRetries = post?.once ? 0 : retries;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (attempt > 0) await sleep(backoffMs(attempt));

      let response: Response;
      try {
        response = await fetchImpl(url, {
          headers: { Accept: 'application/json', ...headers },
          signal: AbortSignal.timeout(timeoutMs),
          ...(post && post.method !== 'GET' ? { method: post.method ?? 'POST', body: post.body as BodyInit } : {}),
        });
      } catch (error) {
        lastError = new Error(`${safePath(url)} bağlantı hatası: ${(error as Error).name}`);
        continue;
      }

      if (response.status === 429) {
        lastError = new Error(`${safePath(url)} istek sınırı aşıldı (429)`);
        const retryAfter = Number(response.headers.get('retry-after'));
        if (retryAfter > 0 && attempt < maxRetries) await sleep(retryAfter * 1000);
        await response.body?.cancel();
        continue;
      }
      if (response.status >= 500) {
        lastError = new Error(`${safePath(url)} sunucu hatası (${response.status})`);
        await response.body?.cancel();
        continue;
      }
      if (!response.ok) {
        // Tek seferlik yazma isteğinde pazaryerinin ret sebebi kullanıcıya gösterilir (ör. iade reddi kuralı).
        const wantDetail = post?.once || post?.detail;
        const detail = wantDetail ? (await response.text().catch(() => '')).slice(0, 400) : '';
        if (!wantDetail) await response.body?.cancel();
        if (response.status === 401) {
          throw new PermanentError('Pazaryeri API bilgilerini kabul etmedi (hata 401). Bilgileri ve seçili ortamı kontrol edin.');
        }
        // 403 yalnız yanlış anahtar değil: mağaza satışa/entegrasyona kapatılınca da gelir (n11, 2026-11 canlı).
        if (response.status === 403) {
          throw new PermanentError('Pazaryeri erişime izin vermedi (hata 403). Mağaza satışa kapalı olabilir ya da API bilgileri geçersiz olabilir; satıcı panelinden mağaza durumunu kontrol edin.');
        }
        const error = new PermanentError(`${safePath(url)} isteği reddetti (${response.status})`);
        if (detail) error.detail = detail;
        throw error;
      }

      if (post?.text) return await response.text();
      try {
        return await response.json();
      } catch {
        // Yazma isteği kabul edildi; gövdesi okunamadı diye başarısız sayılırsa kullanıcı aynı cevabı yeniden gönderir.
        if (post?.once) return null;
        throw new PermanentError(`${safePath(url)} geçerli JSON döndürmedi`);
      }
    }
    throw lastError;
  };
}

function backoffMs(attempt: number): number {
  const base = 1000 * 2 ** (attempt - 1);
  return base + Math.random() * base;
}
