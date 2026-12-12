# Remaks fiyat paneli

Trendyol, Hepsiburada, n11, İdefix, Pazarama, Koçtaş ve PttAVM'deki bütün ilanları (Remaks, Modaks ve Violet mağazaları ayrı) **stok koduna göre tek satırda** toplar. Fiyatları yan yana gösterir, tek ekrandan ya da toplu olarak günceller, Trendyol ve Hepsiburada'nın resmî buybox servisleriyle rekabeti izler.

Sipariş panelinden ayrı bir uygulamadır; aynı sunucuda, ayrı bir alt alan adıyla (ör. `fiyat.remaks.com.tr`) çalışır. API bilgileri sipariş panelinden tek düğmeyle alınır.

## Ekranlar

- **Özet:** ürün ve ilan sayıları, buybox oranı, buybox kaybı, pazaryerleri arası fiyat farkı, taban fiyat altı, komisyon sonrası zarar, kilitli ilanlar, mağaza mağaza son çekim. Kartlar ilgili filtreyle Fiyatlar sayfasını açar.
- **Fiyatlar (Prapazar düzeni):** her ürün bir kart; altında her mağaza ilanı bir kutu (logo, mağaza, fiyat, durum, stok, buybox sırası, kural hedefi).
  - **Fiyata tıklayıp yazın, Enter:** değişiklik alttaki "N fiyat değişikliği bekliyor · Önizle ve gönder" çubuğunda birikir; sayfa ve filtre değişse de kaybolmaz. Geri al düğmesi kutunun üstünde.
  - **Sürükle-bırak birleştirme:** bir ilan kutusunu tutup başka ürünün kartına bırakın; onaydan sonra ilan o ürüne bağlanır (`sku_map`). Kutunun ⋮ menüsünde "Ayır" geri alır, "Başka ürüne bağla…" aynı işi klavyeyle (arayarak) yapar. "Tek pazaryerinde (eşleşmemiş)" filtresi birleştirilecek ilanları bulur.
  - ⋮ menüsü: ayrıntı ve fiyat geçmişi, rekabet kuralı, pazaryerinde aç, bağla/ayır. Ürün seçilince alt çubukta toplu fiyat ve toplu rekabet kuralı.
  - Solda arama, durum, pazaryeri ve üretim grubu filtreleri; Excel'e aktarma.
  - **Ürün çekmecesi** (satıra tıklayınca): maliyet, taban ve tavan fiyat; her mağazanın satış/liste fiyatı, stok, komisyon ve komisyon sonrası tutar, buybox sırası, Hepsiburada'da rakip mağazalar (fiyat, kargo süresi, puan), fiyat geçmişi grafiği. Her mağazaya yeni fiyat yazılır ya da "Hepsine aynı fiyat". "Kodu bağla" ile pazaryerinde yanlış yazılmış stok kodu doğru ürüne bağlanır.
  - **Toplu fiyat:** seçili ürünlerde sabit fiyat, yüzde ya da TL artır/azalt, en düşüğe eşitle, buybox'a göre; mağaza seçimi, pazaryeri farkları (Ayarlar) ve ,90 / ,99 / tam TL yuvarlama.
- **Rekabet:** mağaza başına buybox oranı; sekmeler: buybox kaybedilen (öneri: buybox fiyatının 1 TL altı, taban fiyatın altına inmez), **fiyat artırma fırsatı** (buybox sizde ve en yakın rakip belirgin pahalı: rakibin 1 TL altına çıkarak buybox korunur, kâr artar), buybox sizde, tek satıcı. Önerileri seçip tek seferde önizlemeye gönderme.
- **Güncellemeler:** panelden gönderilen her fiyat: kim, ne zaman, eski → yeni, pazaryerinin cevabı ve sonraki çekimde **doğrulandı** mı.
- **Ayarlar:** API bağlantıları (sipariş panelinden al, bağlantı testi), pazaryeri farkları, maliyet/taban Excel yükleme, kullanıcılar, şifre.

## Rekabet kuralı ve otomatik fiyatlandırma

Prapazar'ın "Rekabet Analizi" mantığıyla, ilan başına (Trendyol ve Hepsiburada; buybox bilgisi yalnızca onlarda var):

| Alan | Anlamı |
|---|---|
| Taban fiyat * | Fiyat bunun altına hiç inmez |
| Fiyat basamağı * | Rakibin kaç TL altına/üstüne gidileceği |
| Tavan fiyat | Rakip yoksa fiyat buraya çıkar; üstüne çıkılmaz |
| Hangi fiyata göre | Buybox satıcısı ya da en ucuz rakip |
| < = > | Altına in, eşitle, üstünde kal |
| En düşük rakip puanı | Altındaki rakipler hesaba katılmaz (yalnız Hepsiburada) |
| Hariç tutulacak mağazalar | Bu mağazalarla rekabet edilmez (yalnız Hepsiburada) |

Hesap (`server/rule-target.ts`): referans fiyat ± basamak, taban ile tavan arasına sıkıştırılır. Buybox sizdeyse fiyat ikinci satıcının altına kadar **çıkarılır** (kâr artırma); rakip yoksa tavana çıkar. Trendyol rakip listesi vermediği için buybox sizdeyken fiyat korunur.

**Otomatik:** Ürünler ve buybox 15 dakikada bir çekilir; her buybox sorgusundan sonra kurallı ilanların hedefi hesaplanır ve fark varsa fiyat olağan gönderim yoluyla (önizleme denetimleri, iş kaydı, doğrulama) "Otomatik rekabet" adıyla gönderilir. Rekabet sayfasındaki **Otomatik fiyatlandırma** anahtarını yönetici açar; kapalıyken kurallar yalnızca hedef gösterir. %50'den büyük değişiklik otomatik gönderilmez. Kural kaydedilince ve anahtar açılınca kurallar hemen bir kez çalışır.

Rekabet sayfası sütunları: fiyatınız, buybox fiyatı, durum (kaçıncı sıra, buybox'ın ne kadar üstünde), taban, hedef, değişim ("↓ 57,90 TL iner"), kural ve son otomatik işlem. Seçilen ilanlara toplu kural atanır ya da hedefler elle hemen gönderilir.

## Fiyat gönderimi ve güvenlik

Elle gönderimde ve otomatik rekabet kuralında aynı yol kullanılır (otomatikte önizleme ve onay adımları yerine aynı denetimler sunucuda yapılır; engelli satır gönderilmez). Elle gönderim şu sırayla olur:

1. Yeni fiyatlar girilir (çekmece, toplu fiyat ya da rekabet önerisi).
2. **Önizleme:** eski → yeni fiyat, değişim yüzdesi ve kontrol sonucu. Sunucu her satırı denetler:
   - Gönderilmez: taban fiyatın altı, tavan fiyatın üstü, kilitli ilan, PttAVM'de iskontolu ürün (gönderim iskontoyu sıfırlar), Koçtaş'ta indirimli teklif (fiyat dosyası indirimi siler), Hepsiburada'nın fiyat artışını/düşüşünü kapattığı ürün, aynı ilan için sonucu beklenen gönderim, az önce kabul edilen aynı fiyat, fiyatı zaten aynı olan ilan.
   - Uyarır: komisyon sonrası maliyetin altı, Hepsiburada'da %20'den büyük değişiklik (kategori eşiğini aşarsa Hepsiburada ürünü kilitler).
   - %30'dan büyük değişiklik ayrıca onay kutusu ister.
3. Gönderim pazaryerinin toplu servisine **tek deneme** olarak gider. Pazaryeri reddederse sebebi yazılır; bağlantı koparsa kalem "belirsiz" olur ve tekrar gönderilmez (fiyat iletilmiş olabilir).
4. Panel pazaryerinin işlem sonucunu 20 saniyede bir sorar; kabul edilen mağaza bir dakika sonra yeniden çekilir, fiyat görünürse **doğrulandı**, 3 saat içinde görünmezse **yansımadı** olur.

Fiyat yalnızca **"Fiyat gönderebilir"** yetkisi olan kullanıcılar ve yöneticiler tarafından gönderilir. Diğer kullanıcılar görür, önizler, gönderemez.

## Pazaryerleri

Okuma servisleri 2026-11-23'te canlı hesaplarla denendi (yalnızca okuma). Fiyat yazma servisleri resmî dokümandan yazıldı, **canlıda henüz gönderim yapılmadı**: ilk gerçek gönderimi birkaç üründe yapıp Güncellemeler sayfasında "Doğrulandı" görün.

| Pazaryeri | Ürünler | Fiyat gönderme | Buybox / rakip | Komisyon |
|---|---|---|---|---|
| Trendyol | Onaylı ürün v2 + stok-fiyat servisi (v1 15.10.2026'da kapandı) | `price-and-inventory`, 1000'lik parça, adet gönderilmez; aynı istek 15 dk tekrarlanamaz | Sıra, buybox fiyatı, çok satıcı var mı | Ürün başına |
| Hepsiburada | Listing servisi (ürün adı vermez; ad diğer pazaryerlerinden gelir) | `price-uploads`, 4000'lik parça | Bütün satıcılar: ad, fiyat, kargo süresi, puan | Ürün başına |
| İdefix | Ürün havuzu | `inventory-upload` (barkod, fiyat, karşılaştırma fiyatı). Dokümanda gönderilmeyen stok alanının davranışı yazmıyor: ilk gönderimden sonra stoğu kontrol edin | Yok | Yok |
| PttAVM | Ürün arama (aktif/stok filtreleri birleştirilir; fiyat KDV hariç gelir, KDV dahil hesaplanır) | `stock-prices`, KDV dahil fiyat, iskonto 0; aynı istek 5 dk tekrarlanamaz | Yok | Yok |
| Koçtaş (Mirakl) | Teklif listesi (OF21) | Fiyat dosyası (PRI01). Genel teklif güncellemesi (OF24) gönderilmeyen alanları sıfırladığı için kullanılmaz | Yok | Yok |
| n11 | SOAP ürün listesi (indirimli fiyat satış, indirimsiz fiyat liste fiyatı) | REST `ms/product/tasks/price-stock-update` (developer.n11.com), 1000'lik parça, liste ve satış fiyatı birlikte iki ondalıkla, adet gönderilmez; sonuç `task-details/page-query` | Yok | Yok |
| Pazarama | Ürün listesi | `product/updatePrice-v2` (isortagim.pazarama.com/auth/integration), 3000'lik parça, istekler arası 10 sn; sonuç `listing-state/batch-id`, 4 saate kadar "işleniyor" kalabilir. %70'ten büyük indirim Pazarama'nın onayına gider | Yok | Yok |

## Açma

Node.js 24 veya üzeri gerekir.

- **Gerçek veri:** `Baslat.bat`. İlk açılışta yönetici hesabı oluşturulur. Ayarlar > API bağlantıları > **Sipariş panelinden al**.
- **Örnek veri:** `Ornek-Veriyle-Ac.bat` (ayrı veritabanı, hiçbir pazaryerine bağlanmaz, gönderimler örnek veride denenir).

Panel `http://127.0.0.1:4330` adresinde açılır (sipariş paneli 4310'da). Çekim sıklığı ve buybox 15 dakikadır (`.env`: `FIYAT_CEKIM_DAKIKA`, `BUYBOX_DAKIKA`). Üstteki **Yenile** bütün mağazaları ve buybox'ı hemen çeker.

## Sunucuda alt alan adıyla yayınlama (VDS)

Panel her zaman `HOST=127.0.0.1` ile çalışır; internete önündeki HTTPS ara sunucusu açar. 4330 portunu güvenlik duvarında dışarıya açmayın.

1. **DNS:** alan adı panelinde `fiyat` için sunucunun IP'sine A kaydı.
2. **Dosyalar:** klasörü sunucuya kopyalayın (`node_modules`, `dist`, `data` hariç), `npm ci` ve `npm run build`.
3. **.env:** `.env.example` dosyasını `.env` olarak kopyalayın, `PANEL_ADRESI=https://fiyat.remaks.com.tr` yazın. Sipariş paneli aynı sunucuda başka klasördeyse `SIPARIS_PANELI_API_DOSYASI` yolunu düzeltin.
4. **Hizmet olarak çalıştırma (önerilir):** NSSM ile `nssm install RemaksFiyat "C:\Program Files\nodejs\node.exe" server/main.ts`, çalışma klasörü panel klasörü. Sunucu yeniden başlayınca panel de açılır.
5. **HTTPS ara sunucusu.** Sipariş paneli için kullandığınızla aynısına bir site daha ekleyin:
   - **Caddy** (sertifikayı kendisi alır):
     ```
     fiyat.remaks.com.tr {
       reverse_proxy 127.0.0.1:4330
     }
     ```
   - **nginx:** `server_name fiyat.remaks.com.tr;` ve `location / { proxy_pass http://127.0.0.1:4330; proxy_set_header Host $host; }`, sertifika için certbot.
   - **IIS:** URL Rewrite + ARR ile `fiyat.remaks.com.tr` sitesini `http://127.0.0.1:4330` adresine ters vekil olarak yönlendirin; `Host` başlığını koruyun (ARR'de "preserveHostHeader").
6. Tarayıcıda `https://fiyat.remaks.com.tr` açın, yönetici hesabını oluşturun.

`data/` klasörü (API anahtarları, veritabanı, yedekler) şifrelenmeden durur; sunucuda yalnızca paneli çalıştıran hesap erişebilmeli. Günlük yedek `data/yedek` klasörüne alınır (14 gün). Şifre unutulursa: `npm run sifre-sifirla -- <kullanıcı adı> <yeni şifre>`.

## Stok kodu eşleme

Anahtar, pazaryerinin gönderdiği satıcı stok kodudur (Trendyol `stockCode`, Hepsiburada `merchantSku`, n11 `sellerStockCode`, İdefix `vendorStockCode`, Pazarama `stockCode`, Koçtaş `shop_sku`, PttAVM `urunKodu`). Baş/son boşluk ve büyük/küçük harf fark etmez. Pazaryerinde farklı yazılmış kod, ürün çekmecesinde **Kodu bağla** ile ana koda bağlanır (`sku_map` tablosu).

## Geliştirme

```bash
npm test
```

```bash
npm run typecheck
```

```bash
npm run build
```

Sunucu `server/` (Node, TypeScript, `node:sqlite`), arayüz `web/` (React 19, Vite). Bağdaştırıcılar `server/adapters/`. Fiyat kuralları `server/pricing.ts`, katalog ve rekabet `server/catalog.ts`. Arayüz tasarım kuralları için `.claude/skills/ui-ux-pro-max` kullanıldı (sipariş paneliyle aynı siyah-altın düzen, 16 px taban yazı).
