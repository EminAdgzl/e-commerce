import {
  CARGO_CHANGE_MARKETPLACES,
  cargoProviderName,
  LABEL_MARKETPLACES,
  splitSupportOf,
  type Adapter,
  type CargoOption,
  type LabelFile,
  type LabelRequest,
  type LabelResult,
  type Marketplace,
  type NormalizedLine,
  type SplitGroup,
} from '../domain.ts';
import type { Question } from '../questions.ts';

/** Örnek kargo etiketi (ZPL, 100 × 100 mm): gerçek etiket değildir, yalnızca ekranı denemek içindir. */
function demoLabel(packageId: string, cargoCode: string, box: number, boxes: number): string {
  return [
    '^XA^CI28^PW800^LL800',
    '^FO40,40^A0N,44,44^FDORNEK ETIKET - GECERSIZ^FS',
    '^FO40,110^GB720,4,4^FS',
    `^FO40,140^A0N,34,34^FDPaket: ${packageId}^FS`,
    `^FO40,190^A0N,34,34^FDKoli: ${box}/${boxes}^FS`,
    `^FO80,260^BY3^BCN,200,Y,N,N^FD${cargoCode || packageId}^FS`,
    '^FO40,560^A0N,30,30^FDAlici: Ornek Musteri^FS',
    '^FO40,610^A0N,30,30^FDAdres: Ornek Mah. Deneme Sok. No:1^FS',
    '^FO40,700^GB720,60,60^FS^FO60,712^A0N,40,40^FR^FDREMAKS DEMO^FS',
    '^XZ',
  ].join('\n');
}

/** Hepsiburada'nın canlıda döndürdüğü firma listesi (2026-11-14). */
const HB_CARGO: CargoOption[] = [
  { code: 'YK', name: 'Yurtiçi Kargo' },
  { code: 'AR', name: 'Aras Kargo' },
  { code: 'PK', name: 'PTT Kargo' },
  { code: 'HX', name: 'HepsiJet' },
  { code: 'HL', name: 'HepsiJet XL' },
  { code: 'MK', name: 'DHL eCommerce' },
  { code: 'SK', name: 'Sürat Kargo' },
  { code: 'AY', name: 'Kolay Gelsin' },
  { code: 'HZ', name: 'Horoz Lojistik' },
  { code: 'CL', name: 'CEVA Lojistik' },
];
import { PermanentError } from '../http-client.ts';
import { mutualBarcodeNote } from '../labels.ts';

const HOUR = 3_600_000;

type Row = [
  marketplace: Marketplace,
  packageId: string,
  stockCode: string,
  product: string,
  quantity: number,
  status: string,
  deadlineHours: number | null,
];

/** Gerçek veri değildir. Yalnızca --demo modunda, ayrı veritabanına yazılır. */
const ROWS: Row[] = [
  ['trendyol', 'TY-1001', 'RMK-KLT-3-GRI', 'Lora 3\'lü Koltuk, Gri', 2, 'Created', -30],
  ['trendyol_modaks', 'TYM-1001', 'RMK-KLT-3-GRI', 'Lora 3\'lü Koltuk, Gri', 1, 'Created', -8],
  ['trendyol_modaks', 'TYM-1002', 'RMK-TV-180-CVZ', 'Selin TV Ünitesi 180 cm, Ceviz', 2, 'Picking', 12],
  ['hepsiburada', 'HB-OPEN-1', 'RMK-KLT-3-GRI', 'Lora 3\'lü Koltuk, Gri', 1, 'Open', -6],
  ['n11', 'N11-2001', 'RMK-KLT-3-GRI', 'Lora Üçlü Koltuk Gri', 1, 'Picking', 4],
  ['trendyol', 'TY-1002', 'RMK-YTK-160-MES', 'Vera Yatak Odası Karyola 160x200, Meşe', 3, 'Picking', 3],
  ['n11', 'N11-2002', 'RMK-YTK-160-MES', 'Vera Karyola 160x200 Meşe', 1, 'Created', 7],
  ['hepsiburada', 'HB-PK-77', 'RMK-TV-180-CVZ', 'Selin TV Ünitesi 180 cm, Ceviz', 2, 'Packaged', 5],
  ['trendyol', 'TY-1003', 'RMK-TV-180-CVZ', 'Selin TV Ünitesi 180 cm, Ceviz', 1, 'Invoiced', 20],
  ['trendyol', 'TY-1004', 'RMK-MSA-6-BYZ', 'Nora Yemek Masası 6 Kişilik, Beyaz', 1, 'Created', 30],
  // Aynı pakette ikinci ürün: paket bölmede çok ürünlü paket örneği.
  ['trendyol', 'TY-1004', 'RMK-SND-4-ANT', 'Mira Sandalye 4\'lü Set, Antrasit', 2, 'Created', 30],
  ['hepsiburada', 'HB-OPEN-2', 'HB:HBV00000DEMO1', 'Nora Yemek Masası 6 Kişilik, Beyaz', 1, 'Open', 34],
  ['n11', 'N11-2003', 'RMK-SND-4-ANT', 'Mira Sandalye 4\'lü Set, Antrasit', 4, 'Created', 52],
  ['trendyol', 'TY-1005', 'RMK-SND-4-ANT', 'Mira Sandalye 4\'lü Set, Antrasit', 2, 'Picking', 76],
  ['trendyol', 'TY-1006', 'RMK-KTP-90-MES', 'Ada Kitaplık 90 cm, Meşe', 1, 'Awaiting', null],
  ['hepsiburada', 'HB-AW-1', 'RMK-GRD-200-BYZ', 'Lina Gardırop 200 cm, Beyaz', 1, 'PaymentAwaiting', null],
  ['n11', 'N11-2004', '', 'Stok kodu girilmemiş ürün', 1, 'Created', 26],
  ['trendyol', 'TY-1007', 'RMK-SHP-120-CVZ', 'Ela Şifonyer 120 cm, Ceviz', 1, 'Repack', 40],
  ['idefix', 'IDF-1', 'RMK-KTP-90-MES', 'Ada Kitaplık 90 cm, Meşe', 1, 'shipment_ready', 6],
  ['idefix', 'IDF-2', 'RMK-SND-4-ANT', 'Mira Sandalye 4\'lü Set, Antrasit', 1, 'shipment_picking', 28],
  // İdefix her adeti ayrı kalem verir: çok ürünlü gönderi örneği.
  ['idefix', 'IDF-2', 'RMK-KTP-90-MES', 'Ada Kitaplık 90 cm, Meşe', 1, 'shipment_picking', 28],
  // n11 yalnızca Picking paketi böler; N11-2003 Created olduğu için bölünemez görünür.
  ['n11', 'N11-2006', 'RMK-KLT-3-GRI', 'Lora Üçlü Koltuk Gri', 2, 'Picking', 40],
  ['pazarama', 'PZR-1', 'RMK-KLT-3-GRI', 'Lora 3\'lü Koltuk, Gri', 1, '3', -2],
  ['pazarama', 'PZR-2', 'RMK-TV-180-CVZ', 'Selin TV Ünitesi 180 cm, Ceviz', 1, '12', 30],
  ['koctas', 'KTS-1', 'RMK-YTK-160-MES', 'Vera Karyola 160x200, Meşe', 1, 'WAITING_ACCEPTANCE', 9],
  ['koctas', 'KTS-2', 'RMK-MSA-6-BYZ', 'Nora Yemek Masası 6 Kişilik, Beyaz', 2, 'SHIPPING', 50],
  ['pttavm', 'PTT-1', 'RMK-TV-180-CVZ', 'Selin TV Ünitesi 180 cm, Ceviz', 1, 'kargo_yapilmasi_bekleniyor', null],
  ['pttavm', 'PTT-2', 'RMK-GRD-200-BYZ', 'Lina Gardırop 200 cm, Beyaz', 1, 'onay_surecinde', null],
  ['hepsiburada_modaks', 'HBM-1', 'RMK-KLT-3-GRI', 'Lora 3\'lü Koltuk, Gri', 1, 'Open', 10],
  ['hepsiburada_violet', 'HBV-1', 'RMK-MSA-6-BYZ', 'Nora Yemek Masası 6 Kişilik, Beyaz', 1, 'Open', 12],
  ['n11_modaks', 'N11M-1', 'RMK-TV-180-CVZ', 'Selin TV Ünitesi 180 cm, Ceviz', 1, 'Created', 15],
  ['idefix_modaks', 'IDFM-1', 'RMK-SND-4-ANT', 'Mira Sandalye 4\'lü Set, Antrasit', 1, 'shipment_ready', 18],
  ['pazarama_modaks', 'PZRM-1', 'RMK-YTK-160-MES', 'Vera Karyola 160x200, Meşe', 1, '3', 24],
  ['koctas_modaks', 'KTSM-1', 'RMK-MSA-6-BYZ', 'Nora Yemek Masası 6 Kişilik, Beyaz', 1, 'SHIPPING', 40],
  ['pttavm_modaks', 'PTTM-1', 'RMK-GRD-200-BYZ', 'Lina Gardırop 200 cm, Beyaz', 1, 'onay_surecinde', null],
];

/** Örnek birim fiyatlar, TL. */
const PRICE: Record<string, number> = {
  'RMK-KLT-3-GRI': 8_499,
  'RMK-YTK-160-MES': 6_250,
  'RMK-TV-180-CVZ': 3_199,
  'RMK-MSA-6-BYZ': 4_890,
  'RMK-SND-4-ANT': 2_740,
  'RMK-KTP-90-MES': 1_399,
  'RMK-GRD-200-BYZ': 7_350,
  'RMK-SHP-120-CVZ': 2_999,
};

/** Rapor ekranı boş kalmasın diye geçmiş 120 güne yayılmış örnek satışlar; aynı tohumla hep aynı sonuç. */
const PAST_STATUS: Partial<Record<Marketplace, { done: string; cancel?: string; weight: number }>> = {
  trendyol: { done: 'Delivered', cancel: 'Cancelled', weight: 6 },
  trendyol_modaks: { done: 'Delivered', cancel: 'Cancelled', weight: 3 },
  n11: { done: 'Delivered', cancel: 'Cancelled', weight: 1 },
  idefix: { done: 'shipment_delivered', weight: 1 },
  koctas: { done: 'CLOSED', weight: 1 },
  pttavm: { done: 'tamamlandi', cancel: 'iptal', weight: 1 },
};

const DEMO_CUSTOMERS = ['Örnek Müşteri', 'Deneme Alıcı', 'Test Kullanıcı', 'Örnek Firma Ltd.'];
const DEMO_CARGO = ['Aras Kargo', 'Yurtiçi Kargo', 'Trendyol Express', 'PTT Kargo'];

function pastLines(marketplace: Marketplace, anchorMs: number): NormalizedLine[] {
  const plan = PAST_STATUS[marketplace];
  if (!plan) return [];
  const skus = Object.keys(PRICE);
  let seed = marketplace.length * 7919;
  const random = () => {
    seed = (seed * 16_807) % 2_147_483_647;
    return seed / 2_147_483_647;
  };
  const lines: NormalizedLine[] = [];
  for (let day = 1; day <= 120; day++) {
    // Hafta sonu ve son haftalarda biraz daha fazla satış.
    const date = new Date(anchorMs - day * 24 * HOUR);
    const weekend = date.getUTCDay() === 0 || date.getUTCDay() === 6 ? 1.4 : 1;
    const orders = Math.round(random() * plan.weight * weekend * (1.6 - day / 200));
    for (let o = 0; o < orders; o++) {
      const sku = skus[Math.floor(Math.pow(random(), 1.6) * skus.length)]!;
      const quantity = random() < 0.85 ? 1 : 2;
      const id = `${marketplace}-P${day}-${o}`;
      const cancelled = plan.cancel && random() < 0.06;
      const orderDate = anchorMs - day * 24 * HOUR + Math.floor(random() * 12) * HOUR;
      // Gönderilenler ekranı için: ertesi gün kargoya verilir, 1-3 gün sonra teslim edilir; son günlerdekiler yolda.
      const shippedAt = Math.min(orderDate + (14 + Math.floor(random() * 14)) * HOUR, anchorMs - HOUR);
      const trendyol = marketplace.startsWith('trendyol');
      const deliveredAt = shippedAt + (24 + Math.floor(random() * 48)) * HOUR;
      // Yalnızca Trendyol'da "yolda" statüsü var; diğerlerinde sipariş teslim edilmiş sayılır.
      const inTransit = !cancelled && trendyol && deliveredAt > anchorMs;
      const returned = !cancelled && !inTransit && marketplace.startsWith('trendyol') && random() < 0.03;
      const status = cancelled ? plan.cancel! : inTransit && marketplace.startsWith('trendyol') ? 'Shipped' : returned ? 'UnDeliveredAndReturned' : plan.done;
      lines.push({
        marketplace,
        packageId: id,
        lineId: `${id}-1`,
        orderNumber: `DEMO-${id}`,
        rawStockCode: sku,
        productName: ROWS.find((r) => r[2] === sku)?.[3] ?? sku,
        customerName: DEMO_CUSTOMERS[o % DEMO_CUSTOMERS.length]!,
        cargoCompany: DEMO_CARGO[(day + o) % DEMO_CARGO.length]!,
        cargoCode: `7330${String(day * 100 + o).padStart(6, '0')}`,
        quantity,
        amountKurus: Math.round(PRICE[sku]! * quantity * (0.92 + random() * 0.1)) * 100,
        rawStatus: status,
        deadlineAt: null,
        extensionDeadlineAt: null,
        orderDate,
        sourceModifiedAt: anchorMs - HOUR,
        shippedAt: cancelled ? null : shippedAt,
        deliveredAt: cancelled || inTransit || returned ? null : Math.min(deliveredAt, anchorMs - HOUR / 2),
      });
    }
  }
  return lines;
}

export function createDemoAdapter(marketplace: Marketplace, anchorMs: number): Adapter {
  const cargoChange = CARGO_CHANGE_MARKETPLACES.includes(marketplace);
  const hb = marketplace.startsWith('hepsiburada');
  const split = splitSupportOf(marketplace) !== null;
  /** Örnek veride kargo değişikliği bellekte tutulur; sonraki çekimde yeni firma görünür. */
  const cargoOverride = new Map<string, string>();
  /** Örnek veride bölünen paketler: eski paket kapanır, gruplar yeni paket numaralarıyla gelir. */
  const splits = new Map<string, SplitGroup[]>();
  /** Örnek veride toplamaya alınan paketler; sonraki çekimde Picking görünür. */
  const picked = new Set<string>();
  /** Örnek sorulara verilen cevaplar (yalnızca bellekte). */
  const demoAnswers = new Map<string, string>();
  const demoCargo = (packageId: string) =>
    cargoOverride.get(packageId) ??
    (hb ? 'Aras Kargo' : cargoChange ? (packageId.endsWith('1') ? 'Aras Kargo Marketplace' : 'Trendyol Express Marketplace') : 'Örnek Kargo');
  return {
    ...(cargoChange && {
      async changeCargo(packageId: string, provider: string) {
        // Hata ekranını denemek için: numarası 2 ile biten paket reddedilir.
        if (packageId.endsWith('2')) {
          const error = new PermanentError('demo isteği reddetti (400)');
          error.detail = JSON.stringify({ errors: [{ message: 'Örnek hata: bu paketin kargo firması şu an değiştirilemez.' }] });
          throw error;
        }
        cargoOverride.set(packageId, hb ? (HB_CARGO.find((c) => c.code === provider)?.name ?? provider) : `${cargoProviderName(provider)} Marketplace`);
      },
      ...(marketplace === 'trendyol' && {
        // Soru-Cevap ekranını ve hazır cevapları denemek için örnek sorular; cevap hiçbir yere gönderilmez.
        answerLimits: { min: 10, max: 2000 },
        async fetchQuestions(nowMs: number) {
          const answered = demoAnswers;
          const questions: Question[] = [
            ['DEMO-S1', 'Lora 3\'lü Koltuk, Gri', 'RMK-KLT-3-GRI', 'Montaj ekibi geliyor mu?', 2],
            ['DEMO-S2', 'Ada Kitaplık 90 cm, Meşe', 'RMK-KTP-90-MES', 'Raflar kaç kilo taşır?', 5],
          ].map(([id, name, code, text, hours]) => ({
            marketplace: 'trendyol' as const,
            questionId: id as string,
            stockCode: code as string,
            productName: name as string,
            productUrl: 'https://www.trendyol.com/sr?q=remaks',
            // İki örnek soru aynı müşteriden: "bu müşterinin diğer soruları" görünsün.
            customerRef: 'demo-musteri-1',
            text: text as string,
            status: answered.has(id as string) ? ('CEVAPLANDI' as const) : ('BEKLIYOR' as const),
            answerText: answered.get(id as string) ?? null,
            askedAt: anchorMs - (hours as number) * HOUR,
            answerDeadlineAt: answered.has(id as string) ? null : anchorMs + 6 * HOUR,
            answeredAt: answered.has(id as string) ? nowMs : null,
          }));
          return { questions, skipped: 0, waitingIsComplete: true };
        },
        async answerQuestion(questionId: string, text: string) {
          demoAnswers.set(questionId, text);
        },
      }),
      ...(!hb && {
        async markPicking(packageId: string) {
          // Hata ekranını denemek için: TYM-1001 reddedilir.
          if (packageId === 'TYM-1001') {
            const error = new PermanentError('demo isteği reddetti (400)');
            error.detail = JSON.stringify({ errors: [{ message: 'Örnek hata: paket statüsü güncellenemedi.' }] });
            throw error;
          }
          picked.add(packageId);
        },
      }),
      ...(hb && {
        async cargoOptions() {
          return HB_CARGO;
        },
      }),
    }),
    ...(LABEL_MARKETPLACES.includes(marketplace) && {
      async fetchLabel({ packageId, cargoCode, boxes }: LabelRequest): Promise<LabelResult> {
        // Hata ekranını denemek için: numarası 3 ile biten paket "bu firmada ortak etiket yok" hatası alır.
        if (packageId.endsWith('3')) {
          const error = new PermanentError('demo isteği reddetti (400)');
          error.detail = JSON.stringify({ errors: [{ message: 'Örnek hata: bu kargo firmasında ortak etiket yok.' }] });
          throw error;
        }
        const files: LabelFile[] = Array.from({ length: hb ? 1 : boxes }, (_, i) => ({ kind: 'zpl' as const, data: demoLabel(packageId, cargoCode, i + 1, hb ? 1 : boxes) }));
        // Hepsiburada'da ortak kargo barkodu kapalı mağaza örneği (canlıdaki durum).
        return { files, note: hb ? mutualBarcodeNote({ hasMerchantMutualBarcode: false, description: 'Merchant kargo barkod aktif değil.' }) : null };
      },
    }),
    ...(split && {
      async splitPackage(packageId: string, plan: SplitGroup[]) {
        // Hata ekranını denemek için: numarası 5 ile biten paket reddedilir.
        if (packageId.endsWith('5')) {
          const error = new PermanentError('demo isteği reddetti (400)');
          error.detail = JSON.stringify({ errors: [{ message: 'Örnek hata: bu paket şu an bölünemez.' }] });
          throw error;
        }
        splits.set(packageId, plan);
      },
    }),
    marketplace,
    isConfigured: () => true,
    async testConnection() {},
    async fetchLines() {
      const base: NormalizedLine[] = ROWS.filter((row) => row[0] === marketplace).map((row) => ({
        marketplace,
        // Hepsiburada'da paketlenmemiş kalemin paket numarası yoktur.
        packageId: hb && row[1].startsWith('HB-OPEN') ? '' : row[1],
        // Trendyol satır numarası gibi sayısal; bölme isteği sayısal numara ister.
        lineId: String(700_000 + ROWS.indexOf(row)),
        orderNumber: `DEMO-${row[1]}`,
        // Örnek veride kargo değişikliği paket ya da (Hepsiburada paketsiz kalemde) kalem üzerinden tutulur.
        rawStockCode: row[2],
        productName: row[3],
        customerName: 'Örnek Müşteri',
        cargoCompany: demoCargo(hb && row[1].startsWith('HB-OPEN') ? `kalem:${700_000 + ROWS.indexOf(row)}` : row[1]),
        // Gerçek pazaryerinde olduğu gibi kargo firması değişince kargo kodu da yenilenir.
        cargoCode: cargoOverride.has(row[1]) ? `DEMO-YENI-${row[1]}` : `DEMO-KARGO-${row[1]}`,
        quantity: row[4],
        amountKurus: PRICE[row[2]] === undefined ? null : PRICE[row[2]]! * row[4] * 100,
        rawStatus: picked.has(row[1]) ? 'Picking' : row[5],
        deadlineAt: row[6] === null ? null : anchorMs + row[6] * HOUR,
        extensionDeadlineAt: row[1] === 'TY-1002' ? anchorMs + 2 * HOUR : null,
        orderDate: anchorMs - 48 * HOUR,
        sourceModifiedAt: anchorMs - HOUR,
      }));
      const lines = base.flatMap((line) => {
        const plan = splits.get(line.packageId);
        if (!plan) return [line];
        const closed = { ...line, rawStatus: 'UnPacked' };
        const parts = plan.flatMap((group, i) =>
          group
            .filter((item) => item.lineId === line.lineId)
            .map((item) => ({
              ...line,
              packageId: `${line.packageId}-${i + 1}`,
              lineId: `${line.lineId}${i + 1}`,
              quantity: item.quantity,
              cargoCode: `DEMO-KARGO-${line.packageId}-${i + 1}`,
            })),
        );
        return [closed, ...parts];
      });
      return { lines: [...lines, ...pastLines(marketplace, anchorMs)], skipped: 0, isSnapshot: false };
    },
  };
}
