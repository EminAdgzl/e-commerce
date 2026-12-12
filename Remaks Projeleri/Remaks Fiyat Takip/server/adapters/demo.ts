/**
 * Örnek veri: pazaryerlerine bağlanmadan arayüzü ve fiyat gönderim akışını denemek için.
 * Gönderilen fiyatlar bellekteki kataloğa yazılır; sonraki çekimde "doğrulandı" görünür.
 */
import { canWritePrice, canWriteStock, hasBuybox, HAS_LIST_PRICE, marketplaceOf, type Adapter, type BuyboxInfo, type Listing, type Store } from '../domain.ts';

const NAMES = [
  ['RMKDEM-1P-1122', 'Helena Çamaşır Makinesi Dolabı 2 Raflı Beyaz'],
  ['RMKDEM-PORT-170', 'Metal Gövdeli Ayaklı Portmanto 170 cm Siyah'],
  ['RMKM-KTP-5R', 'Modüler Kitaplık 5 Raflı Meşe'],
  ['RMKM-TV-160', 'Sinem Televizyon Ünitesi 160 cm Meşe'],
  ['RMKFSN-ZGN-3', 'Jüpiter 3\'lü Zigon Sehpa Ceviz'],
  ['RMOB-KARE-4RAF', 'Plastik Kare Raf 4 Katlı Beyaz'],
  ['RMKM-AYK-80', 'Ayakkabılık 80 cm 3 Kapaklı Beyaz'],
  ['RMKDEM-MT-120', 'Metal Ayaklı Çalışma Masası 120x60'],
  ['RMTY0000131', 'Ada Portmanto Beyaz'],
  ['RMTY0000714', 'Bambi Yaz Sil Çocuk Masa Sandalye Takımı'],
  ['RMKM-KMD-4C', 'Şifonyer 4 Çekmeceli Antrasit'],
  ['RMKDEM-BNK-90', 'Banyo Rafı 90 cm Siyah Metal'],
] as const;

const STORE_LIST: Store[] = ['trendyol', 'trendyol_modaks', 'hepsiburada', 'hepsiburada_modaks', 'n11', 'idefix', 'pazarama', 'koctas', 'pttavm'];
const RIVALS = ['MobilyaDünyası', 'EvimŞık', 'DekorPlus', 'Raf Market', 'Mobilyacım'];

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const state = new Map<Store, Listing[]>();
const pending = new Map<string, { changes: { key: string; newSale: number; newList: number | null }[]; store: Store }>();

function build(): void {
  if (state.size) return;
  const r = rng(42);
  for (const store of STORE_LIST) state.set(store, []);
  for (let i = 0; i < 60; i++) {
    const [baseCode, baseName] = NAMES[i % NAMES.length]!;
    const code = i < NAMES.length ? baseCode : `${baseCode}-${String.fromCharCode(65 + Math.floor(i / NAMES.length))}`;
    const name = i < NAMES.length ? baseName : `${baseName} ${['Beyaz', 'Siyah', 'Meşe', 'Ceviz'][i % 4]}`;
    const base = Math.round((400 + r() * 4000) / 10) * 1000 - 10;
    for (const store of STORE_LIST) {
      if (r() < 0.22) continue;
      const mp = marketplaceOf(store);
      const factor = 1 + (r() - 0.4) * 0.12;
      const sale = Math.round((base * factor) / 100) * 100 - 10;
      const list = HAS_LIST_PRICE[mp] && r() < 0.6 ? Math.round(sale * 1.25 / 100) * 100 : null;
      const qty = r() < 0.1 ? 0 : Math.floor(r() * 300);
      const barcode = `869${String(1000000 + i * 37 + STORE_LIST.indexOf(store)).padStart(10, '0')}`;
      const key = mp === 'hepsiburada' ? `HBCV0000${(i * 7919 + STORE_LIST.indexOf(store)).toString(36).toUpperCase().padStart(6, '0')}` : barcode;
      state.get(store)!.push({
        store,
        key,
        stockCode: r() < 0.03 ? code.toLowerCase() : code,
        barcode: mp === 'hepsiburada' ? '' : barcode,
        title: mp === 'hepsiburada' ? '' : name,
        imageUrl: '',
        productUrl: '',
        salePrice: sale,
        listPrice: list,
        quantity: qty,
        onSale: qty > 0,
        status: qty > 0 ? 'Satışta' : 'Stok yok',
        vatRate: 10,
        commissionRate: mp === 'trendyol' || mp === 'hepsiburada' ? Math.round(12 + r() * 10) : null,
        locked: false,
        lockReason: '',
        ref: { barcode, hepsiburadaSku: key, merchantSku: code, shopSku: code, iskonto: 0, hasDiscount: false, dispatchTime: 1 },
      });
    }
  }
  // Canlıdaki gibi aynı ürünün farklı adlarla açılmış ek ilanları: KOD_1, KOD_2... (panel ana koda bağlar).
  const r2 = rng(7);
  const extra: Array<[Store, number]> = [['n11', 4], ['idefix', 3], ['hepsiburada', 1]];
  for (let i = 0; i < 3; i++) {
    const [baseCode, baseName] = NAMES[i]!;
    for (const [store, count] of extra) {
      for (let n = 1; n <= count; n++) {
        const sale = Math.round((900 + r2() * 1500) / 10) * 1000 - 10;
        const key = `869${String(9000000 + i * 100 + n * 10 + STORE_LIST.indexOf(store)).padStart(10, '0')}`;
        state.get(store)!.push({
          store,
          key,
          stockCode: `${baseCode}_${n}`,
          barcode: key,
          title: store === 'hepsiburada' ? '' : `${['Vera', 'Soft', 'Uludağ', 'Pınar'][n - 1]} ${baseName}`,
          imageUrl: '',
          productUrl: '',
          salePrice: sale,
          listPrice: null,
          quantity: 50,
          onSale: true,
          status: 'Satışta',
          vatRate: 10,
          commissionRate: null,
          locked: false,
          lockReason: '',
          ref: { barcode: key, hepsiburadaSku: key, merchantSku: `${baseCode}_${n}`, shopSku: `${baseCode}_${n}`, iskonto: 0, hasDiscount: false, dispatchTime: 1 },
        });
      }
    }
  }
}

export function createDemoAdapter(store: Store): Adapter {
  build();
  const r = rng(STORE_LIST.indexOf(store) + 7);
  const adapter: Adapter = {
    store,
    isConfigured: () => STORE_LIST.includes(store),
    async testConnection() {},
    async fetchListings() {
      return (state.get(store) ?? []).map((l) => ({ ...l, ref: { ...l.ref } }));
    },
  };
  if (hasBuybox(store)) {
    adapter.fetchBuybox = async (listings) =>
      listings
        .filter((l) => l.onSale && l.salePrice !== null)
        .map((l): BuyboxInfo => {
          const ours = l.salePrice!;
          const rivals = Math.floor(r() * 4);
          const competitors = Array.from({ length: rivals }, (_, i) => ({
            rank: 0,
            merchant: RIVALS[(i + l.key.length) % RIVALS.length]!,
            price: Math.round(ours * (0.9 + r() * 0.2) / 10) * 10,
            dispatchDays: 1 + Math.floor(r() * 3),
            rating: Math.round((8 + r() * 2) * 10) / 10,
            isUs: false,
          }));
          competitors.push({ rank: 0, merchant: 'Remaks', price: ours, dispatchDays: 1, rating: 9.6, isUs: true });
          competitors.sort((a, b) => (a.price ?? 0) - (b.price ?? 0));
          competitors.forEach((c, i) => (c.rank = i + 1));
          const us = competitors.find((c) => c.isUs)!;
          return {
            key: l.key,
            rank: us.rank,
            buyboxPrice: competitors[0]!.price,
            sellerCount: competitors.length,
            hasMultipleSellers: competitors.length > 1,
            competitors: marketplaceOf(store) === 'hepsiburada' ? competitors : [],
          };
        });
  }
  if (canWritePrice(store)) {
    adapter.submitPrices = async (changes) => {
      const batchId = `demo-${store}-${Date.now()}-${Math.floor(r() * 1e6)}`;
      pending.set(batchId, { store, changes: changes.map((c) => ({ key: c.key, newSale: c.newSale, newList: c.newList })) });
      return { batchId };
    };
    adapter.checkBatch = async (batchId, changes) => {
      const job = pending.get(batchId);
      if (!job) return { done: true, results: changes.map((c) => ({ key: c.key, ok: false, message: 'Demo: işlem bulunamadı' })) };
      pending.delete(batchId);
      const listings = state.get(job.store) ?? [];
      return {
        done: true,
        results: job.changes.map((c) => {
          // Örnek bir ret: fiyatı 100 TL'nin altına düşen ürün.
          if (c.newSale < 10_000) return { key: c.key, ok: false, message: 'Demo: pazaryeri bu fiyatı kabul etmedi (alt sınır)' };
          const l = listings.find((x) => x.key === c.key);
          if (l) {
            l.salePrice = c.newSale;
            l.listPrice = c.newList && c.newList > c.newSale ? c.newList : null;
          }
          return { key: c.key, ok: true, message: '' };
        }),
      };
    };
  }
  if (canWriteStock(store)) {
    const stockJobs = new Map<string, { key: string; newQty: number }[]>();
    adapter.submitStock = async (changes) => {
      const batchId = `demo-stok-${store}-${Date.now()}-${Math.floor(r() * 1e6)}`;
      stockJobs.set(batchId, changes.map((c) => ({ key: c.key, newQty: c.newQty })));
      return { batchId };
    };
    adapter.checkStockBatch = async (batchId, changes) => {
      const job = stockJobs.get(batchId);
      if (!job) return { done: true, results: changes.map((c) => ({ key: c.key, ok: false, message: 'Demo: işlem bulunamadı' })) };
      stockJobs.delete(batchId);
      const listings = state.get(store) ?? [];
      return {
        done: true,
        results: job.map((c) => {
          // Örnek bir ret: 9999 adetten fazlası.
          if (c.newQty > 9999) return { key: c.key, ok: false, message: 'Demo: pazaryeri bu stok adedini kabul etmedi' };
          const l = listings.find((x) => x.key === c.key);
          if (l) {
            l.quantity = c.newQty;
            l.onSale = c.newQty > 0 && l.salePrice !== null;
            l.status = c.newQty > 0 ? 'Satışta' : 'Stok yok';
          }
          return { key: c.key, ok: true, message: '' };
        }),
      };
    };
  }
  return adapter;
}
