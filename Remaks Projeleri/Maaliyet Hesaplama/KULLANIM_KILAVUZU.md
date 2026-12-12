# Remaks Maliyet & Fiyat Sistemi — Kullanım Kılavuzu

## Başlatma
1. **`BASLAT.bat`** dosyasına çift tıklayın.
2. Tarayıcı **http://localhost:3737** adresinde açılır. Açılmazsa bu adresi elle yazın.
3. Siyah pencere açık kaldığı sürece sistem çalışır. Kapatmak için pencereyi kapatın.

İlk çalıştırmada paketler yüklenir ve veritabanı kurulur (1-2 dakika). Gereken: **Node.js 24 veya üstü** (bu bilgisayarda kurulu).

## İlk giriş
- Kullanıcı adları ve geçici şifreler **`ILK_GIRIS_BILGILERI.txt`** dosyasındadır: admin.emin, patron1, patron2, personel1-3.
- Bu dosyayı **düzenleyip kaydetmeyin**: şifreler veritabanında tutulur, dosyada yapılan değişiklik girişe etki etmez.
- Her kullanıcı ilk girişte şifresini değiştirmek zorundadır.
- İsimleri ve kullanıcı adlarını **Kullanıcılar** ekranından (admin) düzenleyin. Şifreleri ilettikten sonra dosyayı silin.

| Rol | Yapabildikleri |
|---|---|
| Süper Admin | Her şey + kullanıcılar, pazaryeri/kargo/barem ayarları, KDV/stopaj |
| Yönetici | Hammadde/koli ekle-düzenle-sil, toplu fiyat güncelleme, Excel'den yükleme, ürün silme, hedef marj ve oranlar, değişiklik geçmişi |
| Personel | Ürün/reçete girişi ve düzenleme, fiyatları görme, Excel'e aktarma |

## Ekranlar
- **Ürünler & Fiyat:** Üstte özet kutuları (tıklayınca filtreler). Altta liste; **tablo** veya **kart** görünümü seçilebilir (sağ üstteki düğmeler). Arama, kategori ve filtreler (Zararda, Hedef altı, Eksik veri, Desi yok, Satış fiyatı girilmemiş, Fason) buradadır.
  - **Yeni ürün:** ad, kategori, tür ve desiyi girin; reçete sekmesi açılır.
  - Ürüne tıklayınca panel açılır:
    - Üstte ürün görseli ve **Trendyol ilanları** (renk/kategori çipleri). Çipe tıklayınca ilan Trendyol'da açılır. Görseli değiştirmek için görselin altındaki **Görseli değiştir**'e basıp bir https:// bağlantısı yapıştırın.
    - Solda maliyet dökümü, koli desileri ve oranlar
    - **Pazaryeri fiyatları:** her pazaryeri için önerilen fiyat, net kâr ve marj. Kartın altındaki **Mevcut satış fiyatı** ve **Komisyon** ürüne kaydedilir. Raporlar ve "zararda" uyarıları bu fiyatlarla hesaplanır.
    - **Reçete:** Maliyet Excel'indeki gibi satır satır:
      - **Ölçü:** `67,1*29,8` → m² (levha), `114,5` → metre (profil), boş → adet (hırdavat, koli)
      - **Adet**, **Hammadde/koli** (fiyat listeden gelir), **Bant m (parça başı)**
      - Miktar, bant tutarı ve satır toplamı otomatik hesaplanır.
      - Altta Excel'deki gibi Toplam, Paketleme %20, İade %5 ve Maliyet görünür. Gri satır, eski Excel'deki %25 kârlı genel toplamın karşılığıdır.
      - **Excel'den yapıştır:** Maliyet Excel'inizdeki ürün bloğunu (RAF … KOLİ satırları, tüm sütunlarıyla) seçip Ctrl+C yapın, açılan kutuya Ctrl+V ile yapıştırın.
        - Ölçü, bant, adet ve fiyat okunur.
        - Suntalem, profil, arkalık ve tel kendiliğinden bağlanır; tek kodlu koli de bağlanır.
        - Güncel fiyat Excel'dekinden farklıysa önizlemede ikisi de gösterilir.
        - TOPLAM ve % satırları atlanır.
    - **Geçmiş & notlar:** maliyet değişimleri
    - Yöneticiler ürünü kopyalayabilir, pasifleştirebilir veya silebilir.
  - **Excel'den yükle (Yönetici):**
    1. Boş şablonu indirin.
    2. "Ürünler" ve "Reçete" sayfalarını doldurun.
    3. Dosyayı seçin ve önizlemeyi kontrol edin.
    4. **Uygula**'ya basın.

    Kodu veya adı aynı olan ürünler güncellenir. Hatalı satır varsa hiçbir şey kaydedilmez.
  - **Excel'e aktar:** tüm ürünler ve reçeteleri aynı şablon biçiminde iner. Düzenleyip geri yükleyebilirsiniz.
- **Trendyol ürün listesi (ilk kurulum, 18.11.2026):** `ürünler-trendyoldan aktif ürünler çekildi.xlsx` dosyasındaki 894 ilan, renk ve kategori kopyaları birleştirilerek tek ürün kartlarına dönüştürüldü (ör. 10 Raflı Kitaplık'ın Kitaplık ve Mutfak Dolabı ilanları, tüm renkleri tek kart). Daha önce elle açılmış ürünler (5 Raflı ve 3 Raflı Kitaplık) yeniden açılmadı; yalnızca görsel ve ilanları eklendi. Aktarım aracı: `node tools/trendyol_import.ts tools/out/trendyol_urunler.json --uygula` (aynı adlı ürün varsa yenisini açmaz).
- **Reçeteler (26.11.2026):** Eski Excel'lerden ve benzer ürünlerden otomatik aktarılan reçeteler kullanıcı isteğiyle silindi; reçeteler elle girilecek. Yalnızca elle girilen 5 Raflı ve 3 Raflı Kitaplık reçeteleri duruyor. `tools/recete_aktar.ts` ve `tools/recete_tahmini.ts` **çalıştırılmamalı** (boş ürünlere yeniden reçete yazarlar). Silme öncesi yedek: `data/yedek_recete_silme_oncesi_20261126_1618.db`.
- **Hammaddeler:** kategori bazlı kartlar. Ekle, düzenle (ad, birim, fiyat, kategori), sil. Fiyat değişikliğinde önce "Etkiyi önizle". Kullanımdaki bir hammadde silinirse o kalemler son fiyatla sabitlenir.
- **Koliler:** ekle, düzenle, sil. Desi, ölçüden (mm) otomatik hesaplanır.
- **Pazaryerleri:** komisyon, hizmet bedeli, kargo firması, barem kuralları, tarife sorgulama
- **Raporlar:** pazaryeri bazında zarar edenler, hedef altı, önerilen ↔ mevcut fiyat farkı, barem, eksik veri, fason
- **Ayarlar:** paketleme %20, iade %5, hedef marj %20, yuvarlama (…9,90), KDV/stopaj

## Hesaplama
```
Maliyet      = (malzeme + hırdavat + koli) × (1 + paketleme %20 + iade %5)        [KDV hariç, kâr YOK]
Net satış    = Satış fiyatı ÷ 1,10
Net kâr      = Net satış − maliyet − komisyon − kargo − hizmet bedeli − stopaj %1  [giderler KDV hariç]
Marj         = Net kâr ÷ Net satış
Önerilen     = hedef marjı sağlayan en düşük fiyat (barem kademeleri denenir), sonra …9,90'a yukarı yuvarlanır
```
- Eski Excel'deki **%25 kârdı**. Sistemde kâr yalnızca hedef marjdan gelir, böylece iki kez sayılmaz.
- Çok paketli ürünlerde her koli ayrı kargolanır ve barem uygulanmaz.
- "Gider KDV'si indirilir" varsayılan olarak açık. Muhasebeciniz farklı söylerse Ayarlar ekranından değiştirin.

## Teyit edilmesi gerekenler (satıcı panelinden)
- Pazaryeri **varsayılan komisyon oranları** (ürün bazında farklıysa ürün kartına girin)
- **Barem tutarları:** Trendyol 38,74 / 70,41 TL, HB 43,99 / 75,99 TL (HepsiJET/Sürat şartı), idefix −50 / −20 TL
- N11 tarifesinin KDV durumu. PttAVM tarifesi yalnızca 0-95 desi aktarıldı.

## Sorun giderme
| Durum | Çözüm |
|---|---|
| "Node.js bulunamadı" | nodejs.org'dan LTS sürümü kurun |
| Sayfa açılmıyor | Siyah pencerede hata var mı bakın; tarayıcıda http://localhost:3737 adresini deneyin |
| "Sunucuya ulaşılamıyor" / "Failed to fetch" | Siyah BASLAT penceresi kapanmış. `BASLAT.bat`'ı yeniden çalıştırıp sayfayı yenileyin (F5). |
| Arayüz kodu değişti | `ARAYUZU_DERLE.bat` çalıştırın |
| "Kullanıcı adı veya şifre hatalı" | `SIFRE_SIFIRLA.bat` herkese yeni geçici şifre üretip dosyayı açar (tek kişi için: `SIFRE_SIFIRLA.bat kullaniciadi`). Admin, Kullanıcılar ekranından da sıfırlayabilir. |
| "Çok fazla deneme" | 5 dakika bekleyin veya BASLAT penceresini kapatıp yeniden açın |
| Veritabanını sıfırdan kurmak | Komut satırında `node server/seed.ts --force`. Eski veritabanı `data/` klasörüne yedeklenir, **yeni şifreler** üretilir. |
| Yedek almak | Sistem kapalıyken `data/remaks.db` dosyasını kopyalayın |

## Dosya yapısı
```
BASLAT.bat               sistemi başlatır
data/remaks.db           TÜM VERİ (yedekleyin)
server/                  API sunucusu (Node + SQLite)
shared/pricing.ts        hesap motoru (testleri: npm test)
web/                     arayüz (React)
tools/                   Excel/PDF aktarım betikleri (Faz 1)
Faz1_Veri_Temizleme_Raporu.xlsx   eski Excel'lerin temizlik raporu
```
