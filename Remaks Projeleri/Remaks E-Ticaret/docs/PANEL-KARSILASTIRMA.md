# Karşılaştırma: Trendyol, Hepsiburada, N11 ve Remaks

Durum tarihi: 6 Kasım 2026.

**Kaynak uyarısı:** Panellerin içine giriş yapmadım. Liste; senin gönderdiğin Trendyol sipariş ve ürün ekranlarına, resmi uygulama mağazası açıklamalarına, üçüncü taraf rehberlere ve yaygın e-ticaret uygulamalarına dayanıyor. Satıcı panellerinden ekran görüntüsü atarsan birebir karşılaştırırız.

**Almadıklarımız:** Komisyon, Buybox, satıcı puanı, ürün limiti ve ödeme takvimi pazaryerine özgü. Tek satıcılı sitede karşılıkları yok.

## Bizde olanlar

| Alan | Var olan |
|---|---|
| Sipariş | Sekmeler, filtreler, satırdan işlem, toplu işlem, Excel indirme, kargo etiketi, gecikme takibi |
| Ürün | Satırdan fiyat/stok/termin, toplu işlem, Excel indirme ve yükleme, varyant, barkod, görsel yükleme, fiyat geçmişi |
| İade | Müşteri talebi, onay/ret, teslim alma, stoğa ekleme, para iadesi kaydı |
| Kampanya | Yüzde, tutar, X al Y öde, ücretsiz kargo, kupon, toplu kod, müşteriye özel kod |
| Müşteri | Üyelik, adres, siparişlerim, sana özel kuponlar, üyeliksiz sipariş, iade talebi |

> **Güncelleme:** Aşağıdaki listelerde pazaryeri entegrasyonu, mobil panel, kargo firması API'si ve BirFatura API'si dışındaki her şey yapıldı. Müşteri grupları ve influencer hesapları da eklendi. Durum için [IS-PLANI.md](IS-PLANI.md) dosyasına bak.

## Yönetim paneli: eksikler

Öncelik: **1** satış için şart, **2** satışı artırır, **3** sonra.

| Öncelik | Özellik | Ne işe yarar | Görüldüğü yer |
|---|---|---|---|
| 1 | Fatura durumu ve BirFatura bağlantısı | Siparişte fatura bekliyor/kesildi takibi | Trendyol ekranın, Hepsiburada |
| 1 | Kargo firması API'si | Takip numarası ve etiket otomatik, teslim durumu kendiliğinden güncellenir | Trendyol ekranın, Hepsiburada |
| 1 | Kategori yönetimi | Panelden kategori ekleme ve düzenleme | Tüm altyapılar |
| 1 | Personel hesapları ve yetki | Şu an tek şifre var; depo, muhasebe, yönetici ayrımı yok | Yaygın uygulama |
| 1 | iyzico'dan panelden para iadesi | Şu an para iyzico panelinden elle iade ediliyor | Yaygın uygulama |
| 2 | Müşteri soruları ekranı | Soruları toplu cevaplama, bildirim | Trendyol, Hepsiburada, N11 |
| 2 | Yorum yönetimi | Yorum onayı ve cevaplama | Trendyol |
| 2 | Satış raporları | Kategori, ürün, kampanya ve il bazında, Excel'e aktarma | Trendyol, Hepsiburada |
| 2 | Satış artırıcı öneriler | Görseli eksik, stoğu biten, çok bakılıp az satan ürünler | Trendyol |
| 2 | Ürün değişiklik geçmişi | Kim neyi ne zaman değiştirdi | Trendyol ürün ekranın |
| 2 | Tablo sütunlarını özelleştirme | Görünecek sütunları seçme | Trendyol ürün ekranın |
| 2 | Bildirimler | Yeni sipariş, iade, soru için anlık uyarı | N11, Hepsiburada uygulamaları |
| 3 | Pazaryeri entegrasyonu | Trendyol, Hepsiburada, N11 stok ve siparişleri tek panelde | IdeaSoft, Ticimax, BirFatura |
| 3 | Mobil panel | Telefondan sipariş ve stok takibi | Trendyol, Hepsiburada, N11 uygulamaları |
| 3 | Görsel ve video merkezi | Tamamlayıcı ürünler, video | Trendyol |
| 3 | SEO araçları | 301 yönlendirme, başlık ve açıklama yönetimi | Ticimax, IdeaSoft |

## Müşteri tarafı: eksikler

| Öncelik | Özellik | Ne işe yarar | Görüldüğü yer |
|---|---|---|---|
| 1 | Taksit seçenekleri | Ürün ve ödeme sayfasında banka bazında taksit tablosu; mobilyada kararı etkiler | Hepsiburada |
| 1 | Kargo takibi | Siparişte takip bağlantısı ve kargo adımları | Hepsiburada |
| 1 | Fatura bilgileri | Bireysel ve kurumsal fatura seçimi | Yaygın uygulama |
| 1 | Havale/EFT | Kart istemeyen müşteri için, havale indirimi eklenebilir | Hepsiburada |
| 2 | Favoriler | Ürünü kaydetme, fiyat düşünce haber | Trendyol |
| 2 | Yorum ve puan | Satın alanın fotoğraflı yorumu | Trendyol, Hepsiburada |
| 2 | Ürün soruları | Sayfada soru sorma, cevapları herkes görür | Trendyol, Hepsiburada, N11 |
| 2 | Stoğa gelince veya fiyat düşünce haber ver | Üretim modelimizde stok düşse de satış sürer; asıl değeri fiyat alarmında | Yaygın uygulama |
| 2 | Terk edilen sepet hatırlatması | İzinli müşteriye e-posta | Yaygın uygulama |
| 2 | Birlikte alınan ürünler | "Bunu alan şunu da aldı" | Trendyol (tamamlayıcı ürünler) |
| 2 | Son bakılan ürünler | Geri dönen müşteri için | Yaygın uygulama |
| 3 | Ölçüye göre filtre | Genişlik, derinlik ve yükseklik aralığı; mobilyada çok işe yarar | Mobilya siteleri |
| 3 | Ürün karşılaştırma | İki dolabı yan yana görme | Yaygın uygulama |
| 3 | Montaj videoları ve şemaları | Ürün sayfasında indirilebilir şema | Bofigo (montaj şemalı) |
| 3 | Puan veya cüzdan | Sadakat programı | Hepsiburada |

## Önerilen sıra

1. Kargo takibi ve taksit gösterimi: müşterinin en çok sorduğu iki konu.
2. Kategori yönetimi ve personel yetkileri: gerçek ürünler ve ekip gelmeden önce.
3. Yorum, soru-cevap ve favoriler: satışa başlayınca güven sağlar.
4. Influencer hesapları ve müşteri grupları: senin özel kurgun.
5. Pazaryeri entegrasyonu: en büyük iş, satış oturunca.

## Kaynaklar

- [Trendyol satıcı paneli (BirFatura)](https://birfatura.com/trendyol-satici-paneli-girisi/)
- [Trendyol Canlı Performansım (Webrazzi)](https://webrazzi.com/2021/08/16/trendyoldan-saticilara-ozel-veri-kontrol-merkezi-canli-performansim/)
- [Trendyol takipçi ve favori (Ticimax)](https://www.ticimax.com/blog/trendyol-takipci-ve-favori-artirma-nedir-nasil-calisir)
- [Hepsiburada entegrasyon rehberi (Zunapro)](https://www.zunapro.com/turkey/tr/blog/hepsiburada-entegrasyon-api-rehberi-satici-kilavuzu)
- [Hepsiburada İş Ortağım uygulaması](https://apps.apple.com/ba/app/hepsiburada-i-%C5%9F-orta%C4%9F%C4%B1m/id1547526664)
- [Hepsiburada uygulaması (Tamindir)](https://www.tamindir.com/android/hepsiburada/)
- [Hepsiburada'da taksitli alışveriş (Webrazzi)](https://webrazzi.com/2023/10/06/hepsiburadada-taksitle-alisveris-yapmanin-avantajlari-nelerdir/)
- [n11 İş Ortağım uygulaması](https://apps.apple.com/us/app/-/id6756290765)
- [n11 Mağaza Yönetim Paneli uygulaması](https://apps.apple.com/us/app/id1533253005)
- [Ticimax özellikleri](https://www.ticimax.com/ozellikler/)
- [IdeaSoft sipariş yönetimi](https://www.ideasoft.com.tr/ozellikler/siparis-yonetimi/)
