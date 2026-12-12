# Remaks E-Ticaret: Proje Planı

Son güncelleme: 6 Kasım 2026. Yasal gereksinimler ayrı belgede: [YASAL-UYUM.md](YASAL-UYUM.md).

## 1. Netleşen kararlar

| Konu | Karar |
|---|---|
| Ürün verisi | Excel olarak gelecek (1000+ ürün) |
| Satış modeli | Stokta varsa stoktan gönderilir, yoksa üretilir |
| Teslimat | Türkiye geneli, kargo firmalarıyla |
| Muhasebe | Program yok; panel muhasebe yazılımı olmayacak |
| Fatura | Pazaryeri satışları pazaryeri sistemlerinden; site siparişleri için BirFatura (ad teyit edilecek) |
| Satış kanalları | Pazaryerleri mevcut; kendi site eklenecek |
| Ürün tipi | Demonte, MDF ağırlıklı ev mobilyası: dolap, ayakkabılık, kitaplık, TV ünitesi, çalışma masası vb. Koltuk takımı satılmıyor |
| Tasarım | `ui-ux-pro-max` ile: bento ızgara, taş siyahı ve altın, Outfit + Work Sans. İmza öğesi: kapakları açılan, renk değiştiren modüler dolap |
| Geliştirme | Remaks ve Claude birlikte |
| Yasal | Güncel mevzuata göre kurulacak, boşluklar birlikte doldurulacak |
| Kapsam (varsayım) | Yalnızca Remaks; başka firmalara satılan bir platform değil |

## 2. Teknik yapı

Tek uygulama (modüler monolit). 1000+ ürün için mikroservis, Redis veya ayrı arama motoru gerekmiyor; ihtiyaç ölçümle ortaya çıkarsa eklenir.

| Katman | Seçim |
|---|---|
| Site, panel, API | Next.js + TypeScript (tek kod tabanı) |
| Veritabanı | PostgreSQL + Drizzle. Geliştirmede npm ile gelen PostgreSQL, port 5433 (`npm run dev` otomatik açar) |
| Arama ve filtre | PostgreSQL (Türkçe karakter duyarsız arama dahil) |
| Görseller | S3 uyumlu depolama + CDN, otomatik boyutlandırma |
| Ödeme | iyzico veya PayTR (ödeme sayfası sağlayıcıda, kart verisi bizde tutulmaz) |
| Fatura | BirFatura: önce panelden elle, sonra API ile. BirFatura, sistemimizde tanımlanan servislere token ile bağlanıyor; ayrıntılı dokümantasyon destek ekibinden alınacak |
| Sunucu | Türkiye'de VPS + Docker Compose, şifreli ve sunucu dışı günlük yedek |

## 3. Çekirdek iş kuralları

### Stok ve üretim
- Aktif ürün stok bitince de satılır, ancak müşteriye farklı teslim süresi gösterilir: stoktaysa "X günde kargoda", değilse "üretim + Y gün".
- Sipariş satırı parçalanabilir: 3 adet istenip 1 adet stokta varsa `stoktan = 1`, `üretilecek = 2` olarak kaydedilir.
- Stok düşümü veritabanı işlemi içinde yapılır. Aynı son ürünü iki müşteri alırsa biri otomatik olarak üretime düşer ve bu ona ödemeden önce gösterilir.
- Ödeme bekleyen siparişin stok rezervi süre dolunca kendiliğinden bırakılır.
- Panelde basit üretim takibi olur: `sırada → üretimde → hazır → kargoda`. Tam bir üretim planlama sistemi kapsam dışıdır.

### Kargo
- Bir ürün birden fazla koli olabilir (örneğin 3 parçalı dolap). Her kolinin ölçüsü ve ağırlığı ayrı tutulur, desi bunlardan hesaplanır.
- Ücret; desi tablosu, ürüne özel sabit ücret ve ücretsiz kargo kuralıyla belirlenir.
- Bir sipariş birden çok gönderiye bölünebilir (stoktakiler önce, üretilenler sonra).
- İlk sürümde takip numarası panelden elle girilir. Kargo firması API'leri sonraki aşamadadır.

### Fiyat ve para
- Tutarlar kuruş olarak tam sayı tutulur. Her ürünün KDV oranı kendi alanındadır.
- Her fiyat değişikliği geçmiş tablosuna yazılır. İndirim gösterimindeki gün sayısı kodda sabit değil, ayardır (bkz. YASAL-UYUM.md).
- Sipariş, ürün adı, fiyat, KDV ve seçenekleri satın alma anındaki haliyle saklar. Sonraki katalog değişiklikleri eski siparişi etkilemez.

### Ödeme
- Sağlayıcı bildirimleri (webhook) imza ile doğrulanır ve tekrar gelirse ikinci kez işlenmez.
- Sipariş ancak sağlayıcıdan doğrulanmış ödeme bilgisiyle "ödendi" olur; tarayıcıdan gelen sonuca güvenilmez.

## 4. Veri modeli

| Alan | Tablolar |
|---|---|
| Katalog | `Category` (ağaç), `Product`, `Variant` (SKU, renk/kumaş/ölçü), `OptionType`, `OptionValue`, `Attribute`, `ProductImage` |
| Takım | `Bundle`, `BundleItem` (parça stoklarından düşer) |
| Fiyat | `Variant.price`, `PriceHistory`, `Campaign`, `Coupon` |
| Stok ve üretim | `StockLevel`, `StockMovement`, `Reservation`, `ProductionJob` |
| Lojistik | `Package` (koli ölçüleri), `ShippingRate`, `Shipment`, `ShipmentItem` |
| Müşteri | `Customer`, `Address`, `Consent` (izin kayıtları) |
| Sipariş | `Cart`, `Order`, `OrderItem`, `OrderEvent`, `Payment`, `Refund`, `ReturnRequest`, `Invoice` |
| Yasal | `LegalDocument` (sürümlü), `OrderLegalAcceptance` (siparişte onaylanan metin ve sürümü) |
| Yönetim | `AdminUser`, `Role`, `AuditLog`, `ImportJob`, `Redirect` |

## 5. Excel'den ürün aktarımı

Aktarım tek seferlik bir script değil, panelde kalıcı bir özellik olacak:

1. Excel yüklenir, kolonlar sistem alanlarıyla eşleştirilir.
2. Satırlar kontrol edilir: eksik fiyat, tekrar eden SKU, geçersiz kategori.
3. Önizleme gösterilir: kaç ürün eklenecek, kaçı güncellenecek, kaç satır hatalı.
4. Onay sonrası SKU'ya göre aktarılır; aynı dosya iki kez yüklenirse ürün çoğalmaz.
5. Hatalı satırlar Excel olarak geri indirilir.

Aynı altyapı toplu fiyat ve stok güncellemesinde de kullanılır. Kesin kolon listesi, gerçek dosya görüldükten sonra belirlenecek.

## 6. Yönetim paneli

| Modül | İçerik |
|---|---|
| Gösterge | Günlük satış, bekleyen sipariş, üretimdekiler, kritik stok |
| Ürünler | Ürün/varyant/takım, kategori, görsel, SEO alanları, Excel aktarımı |
| Siparişler | Durum akışı, gönderi bölme, takip no, iade ve cayma talepleri |
| Stok ve üretim | Stok hareketleri, üretim listesi, teslim süresi ayarları |
| Pazarlama | Kupon, kampanya, banner, ana sayfa içerikleri |
| Müşteriler | Liste, sipariş geçmişi, izin durumu |
| Raporlar | Satış, ürün ve kategori raporu, mali müşavire Excel çıktısı |
| Ayarlar | Personel rolleri, kargo ücretleri, taksit, yasal metinler, işlem kaydı |

## 7. Müşteri sitesi

Ana sayfa, kategori ve filtre (kumaş, renk, ölçü, fiyat, stok durumu), ürün sayfası, takım sayfası, arama, sepet, üyeliksiz ödeme, hesabım ve sipariş takibi, cayma/iade talebi, yasal sayfalar, WhatsApp butonu.

SEO: sunucu tarafı sayfalar, ürün yapısal verisi (schema), site haritası. Eski site varsa URL yönlendirmeleri.

## 8. Yol haritası

Süreler kaba tahmindir ve Remaks tarafının ayırabileceği zamana bağlıdır. Her aşamanın sonunda çalışan, denenebilir bir sürüm olur.

| # | Aşama | Tamamlanma ölçütü | Tahmin |
|---|---|---|---|
| 0 | Hazırlık | Proje iskeleti kuruldu, örnek ürünler hazır, tasarım yönü seçildi | 1 hafta |
| 1 | Temel ve katalog | Panele giriş, ürün yönetimi, Excel aktarımı çalışıyor. Gerçek Excel geldiğinde 1000+ ürün aktarılır, veri modeli gerekirse düzeltilir | 3 hafta |
| 2 | Vitrin | Müşteri ürünleri arayıp filtreleyebiliyor, mobilde sorunsuz | 3 hafta |
| 3 | Satış | Test ortamında sepetten ödemeye sipariş, stok/üretim ayrımı, kargo ücreti, e-posta | 3-4 hafta |
| 4 | Operasyon | Sipariş yönetimi, gönderi, iade, kupon, raporlar, yasal metin kayıtları | 2-3 hafta |
| 5 | Fatura ve ölçüm | Site siparişleri BirFatura'ya otomatik aktarılıyor, fatura numarası panele dönüyor; Google/Meta ölçümleme, SMS | 1-2 hafta |
| 6 | Yayın | Güvenlik kontrolü, yük testi, yedekten geri dönüş denemesi, gerçek kartla küçük tutarlı sipariş | 1-2 hafta |

**Toplam:** yaklaşık 14-18 hafta.

**Geçici fatura yöntemi:** API bağlanana kadar her site siparişi için fatura BirFatura panelinden elle kesilir; panelde fatura numarası girilmeden sipariş kargoya verilmiş sayılmaz.

**İlk sürüm sonrası:** kargo API'leri, pazaryeri stok ve sipariş entegrasyonları (hangi pazaryerleri olduğu teyit edilecek), Google Merchant ürün akışı, kayıp sepet hatırlatma, B2B fiyat listesi, teklif isteme.

## 9. Riskler

| Risk | Önlem |
|---|---|
| Excel verisi dağınık (renkler ayrı ürün gibi girilmiş olabilir) | Aşama 0'da dosyayı incele, varyant gruplama kuralı çıkar |
| Ürün görselleri eksik veya düşük kaliteli | Excel ile birlikte görsel envanteri çıkar |
| Cayma durumunda iade kargosu maliyeti | Fiyatlamaya yansıt, kategori bazında hesapla (bkz. YASAL-UYUM.md) |
| Taşımada hasar | Teslimde hasar süreci, fotoğraflı talep, kargo sigortası kararı |
| Üretim süresinin yasal teslim süresini aşması | Ürün bazlı süre, aşınca panelde uyarı |
| Aynı stok hem sitede hem pazaryerlerinde satılıyor | Entegrasyon gelene kadar stok elle eşitlenir; satılan son ürün üretime düşer ve müşteriye gecikme bildirilir |
| Gerçek Excel, örnek veriyle kurulan modele uymuyor | Aktarımı Aşama 1'de gerçek dosyayla test et, modeli yayından önce düzelt |
| Yayın sonrası bakım tek kişiye bağlı | Otomatik yedek, hata izleme, belgeli kurulum, kritik akış testleri |

Test önceliği sipariş, stok, ödeme ve iade akışlarıdır; yüzde hedefi yerine bu akışların bozulmaması esas alınır.

## 10. Remaks'tan beklenenler

- [ ] Ürün Excel dosyası, en geç Aşama 1 sonunda (projeye `data/` altında; müşteri verisi içermemeli). Elde hazır dosya yoksa pazaryeri panellerinden ürün listesi dışa aktarılabilir mi bakılacak
- [ ] Satış yapılan pazaryerlerinin listesi; aylık sipariş dağılımı
- [ ] BirFatura hesabı var mı, API için destek ekibinden dokümantasyon
- [ ] Ürün görselleri ve Excel ile nasıl eşleştiği
- [ ] Şirket türü, unvan, vergi/MERSİS bilgileri ve geçen yılın cirosu (e-fatura yükümlülüğü için)
- [ ] Mali müşavir görüşmesi
- [ ] Çalışılan kargo firmaları ve desi fiyat listeleri
- [ ] Ortalama üretim süreleri (kategori bazında)
- [ ] Varsa mevcut site adresi; alan adı bilgisi
- [ ] Logo ve marka renkleri
- [ ] Sanal POS tercihi (iyzico/PayTR başvurusu şirket adına yapılmalı)
