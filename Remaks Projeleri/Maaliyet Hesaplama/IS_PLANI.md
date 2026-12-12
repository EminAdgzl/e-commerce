# Remaks Mobilya: Maliyet & Fiyat Hesaplama Sistemi
**İş Planı · v5 · 17.11.2026**

> **v5:** Eski ürünler kullanıcı isteğiyle silindi (yedek `data/` klasöründe); ürünler elle veya Excel şablonuyla yüklenecek. İlan eşleştirme kaldırıldı; yerine ürün bazında pazaryeri **mevcut satış fiyatı** ve **komisyon** alanları geldi. Hammadde ve koli için ekle/düzenle/sil, Excel içe/dışa aktarma (aynı şablon), pazaryeri logoları ve kart görünümü eklendi.

## Durum (v4)

| Faz | Durum |
|---|---|
| 1 Veri temizleme | ✅ `Faz1_Veri_Temizleme_Raporu.xlsx` |
| 2 İskelet + veri modeli + hesap motoru | ✅ Node 26 + dahili SQLite, `shared/pricing.ts`, 10 birim testi geçiyor |
| 3 Ana ekran (liste + hesap paneli + reçete) | ✅ |
| 4 Hammadde fiyat yönetimi, toplu güncelleme önizlemesi, maliyet geçmişi | ✅ |
| 5 Pazaryeri ayarları, kargo tarifeleri (TY/HB/idefix/N11 + PttAVM 0-95 desi), barem | ✅ (oranlar teyit bekliyor) |
| 6 Kullanıcılar/roller, değişiklik geçmişi, raporlar, Excel dışa aktarma | ✅ |
| 7 VDS'e taşıma | ⏳ Yerel kullanım onaylandıktan sonra |

**Çalıştırma:** `BASLAT.bat` → http://localhost:3737 (3000 portu bu bilgisayarda başka bir uygulamada kullanıldığı için 3737 seçildi). Ayrıntılar `KULLANIM_KILAVUZU.md` dosyasında.

**Yerel teknik kararlar:** Ek bir veritabanı sunucusu gerektirmemek için PostgreSQL yerine Node'un dahili SQLite'ı kullanıldı (6 kullanıcı için yeterli). Next.js yerine Express + Vite/React tercih edildi: VDS'te tek `node server/index.ts` süreci yeterli olacak.

**Faz 7 (VDS) için yapılacaklar:** Node 24+ kurulumu · proje kopyası · `HOST=0.0.0.0` veya Nginx ters vekil + HTTPS (Let's Encrypt) · PM2/servis olarak çalıştırma · `data/remaks.db` için günlük yedek (cron) · oturum çerezine `secure` bayrağı.

> **Kararlar (v3):** Kargo firması **Aras Kargo** (varsayılan) · Çakışmada **en yeni dosya kazanır** ✅ · **Koçtaş pasif** · Fason alış fiyat listesi bekleniyor · N11 tarifesi alındı
> **Faz 1 sonucu:** `Faz1_Veri_Temizleme_Raporu.xlsx` (603 blok → 371 model, 232 kopya elendi; 894 ilan için eşleştirme önerisi)

---

## 1. Eldeki veri

### 1.1 Eski maliyet Excel'leri (`Maaliyet Eski Veri Karmaşası/`)
**24 dosya, 77 sayfa, yaklaşık 430 maliyet bloğu, tahminen 250-300 benzersiz model.**

Maliyet bir **reçete (parça listesi)** olarak hesaplanıyor:
- **Sunta parçaları:** ölçü1 × ölçü2 → m² × adet × suntalem m² fiyatı + bant metresi × bant fiyatı (+ kesim parası)
- **Metal parçalar:** profil, çapraz, tel → metre × adet × birim fiyat
- **Hırdavat:** ürüne özel set (`HIRDAVAT GRUBU.xlsx`)
- **Koli:** Kutsal koli fiyat listesinden, koli kodu = ürün kodu (örn. 1057)
- **Yeni format (2025-26):** Toplam × (1 + %20 + %25 + %5) = **Toplam × 1,50**
- **Eski format (2024):** paketleme işçiliği, iade maliyeti, koli ve işletme kârı ayrı satırlarda TL olarak yazılmış

**Tespit edilen sorunlar:**

| Sorun | Örnek |
|---|---|
| İki nesil dosya | `N_Remaks Maliyet X_z` (2024) ↔ `Maliyet X` (2025-26). Dilek Kitaplık: 1.605 → 3.675 TL |
| Kopya ama farklı dosyalar | `MASALAR_z` ↔ `MASALAR_z (1)`. Tekerlekli Katlanır Masa: 628 ↔ 1.505 TL |
| Eski/yeni sayfa aynı dosyada | `PORTMANTO` ↔ `PORTMANTO 07 05 2025`, `KİTAPLIK ESKİ` |
| **Kırık hırdavat bağlantıları** | 5 Raflı Metal Kitaplık'ta hırdavat = **0 TL** (başka dosyaya bağlı hücre, bağlantı kopmuş). **Maliyet olduğundan düşük görünüyor.** |
| İsim tutarsızlığı | "Vestiyer Remaks Ada Portmanto Beyaz" ↔ "ADA" |
| Etiketsiz oranlar | %20 / %25 / %5'in ne olduğu hiçbir dosyada yazmıyor; bir üründe %22 kullanılmış |

### 1.2 Trendyol ürün listesi (`ürünler-trendyoldan aktif ürünler çekildi.xlsx`)
- **894 aktif ilan**, **567 farklı tedarikçi stok kodu**. 877'si Remaks markalı, kalanlar diğer marka mağazalarında açılmış ilanlar.
- **Stok kodu yapısı:** `RMKDEM-2P-1065` → ön ek + **paket sayısı** + ürün kodu. ⚠️ v3 düzeltmesi: ürün kodu koli koduyla **örtüşmüyor**, bu yüzden eşleştirme ürün adındaki ayırt edici kelimelerle yapılıyor ve onaya sunuluyor.

| Ön ek | İlan sayısı | Tahmini anlam |
|---|---|---|
| RMKM | 396 | Remaks mobilya, kendi üretim |
| RMKDEM | 167 | Demonte |
| **RMKFSN** | **106** | **Fason (dışarıdan alınan ürün → maliyet = alış fiyatı)** |
| RMOB | ~160 | Metal ve saksılık serisi |

- **Paket sayısı:** 1P: 459, 2P: 163, 3P: 32, 4P: 15 ilan. **Kargo her paket için ayrı ücretleniyor**, bu yüzden sistem paket bazında desi tutacak.
- **Komisyon ilan bazında geliyor:** 864 ilan %14,5, diğerleri %9 – %17,5. Komisyon her ilan için bu listeden alınacak; blogdaki "%20-23" rakamları geçersiz.
- **Desi:** sadece 180 ilanda dolu. Eksik desiler koli ölçülerinden hesaplanacak (en × boy × yükseklik cm / 3000).
- **Fiyat:** medyan 1.616 TL. Sadece 6 ilan 400 TL'nin altında, yani barem az sayıda ürünü etkiliyor.

### 1.3 Kargo tarifeleri (`Kargo Fiyatları/`)

| Pazaryeri | Durum | İçerik |
|---|---|---|
| Trendyol | ✅ okundu | 5 Ekim 2026 tarifesi, KDV hariç, 9 firma (Aras, DHL, Kolay Gelsin, PTT, Sürat, TEX, Yurtiçi, CEVA, Horoz), 0-500 desi + ek bedeller (ağır kargo, AT dışı, başarısız teslimat) |
| Hepsiburada | ✅ okundu | 5 Ekim 2026 tarifesi, KDV hariç, 11 firma (hepsiJET, hepsiJET XL, Ceva, Horoz…), 0-4500 desi |
| idefix | ✅ okundu | 9 Kasım 2026 tarifesi, KDV hariç (posta bedeli dahil), 10 firma, 0-1000 desi. Lojistik firmalarında **en az 30 desi** ücretlendiriliyor; ek bedeller var |
| PttAVM | ⚠️ resim formatında | **KDV dahil**, tek tarife. Metin olarak okunamıyor, resimden elle aktarılacak |
| N11 | ✅ okundu | 6 firma (Aras, Sürat, PTT, Yurtiçi, Kolay Gelsin, DHL), 0-100 desi + 100 desi üstü her desi için ek ücret (Aras +12,57). KDV durumu yazmıyor, Trendyol ile benzer olduğu için muhtemelen KDV hariç → **teyit edilecek** |
| Koçtaş | ⏸ pasif | Şimdilik sistemde kapalı, ileride açılabilir |

---

## 2. Barem (düşük tutarlı sipariş kargo desteği)

Belirli bir sipariş tutarının altında, kargo desi tablosundan değil **sabit barem fiyatından** ücretleniyor. Kurallar pazaryerine göre değişiyor:

| Pazaryeri | Barem kuralı (ikincil kaynaklardan, **teyit edilmeli**) |
|---|---|
| Trendyol | 0 – 199,99 TL ve 200 – 349,99 TL iki kademe. Trendyol Express 1 günde ≈ 38,74 TL + KDV (alt kademe); üst kademe ≈ 70 TL + KDV. Termin süresine ve kargo firmasına göre değişiyor |
| Hepsiburada | 0 – 199,99 TL ≈ 43,99 TL + KDV, 200 – 399,99 TL ≈ 75,99 TL + KDV. HepsiJET/Sürat ve 0-1 gün kargoya verme şartı var. Eylül 2026'dan beri barem gönderilerine de 10,99 TL + KDV hizmet bedeli ekleniyor |
| idefix | "Platform Öder" profilinde, desi fiyatından indirim: 0 – 149,99 TL → −50 TL, 150 – 299,99 TL → −20 TL |
| N11 | Şartlı kargoda 300 TL altı sabit barem, desi sınırı 5 mi 10 mu, kaynaklar çelişiyor |
| PttAVM | Kaynaklar çelişiyor (250 TL barem / barem yok) |
| Koçtaş | Bilgi bulunamadı |

**Sistemde barem nasıl çalışacak:**
- Her pazaryeri için düzenlenebilir bir **barem kuralları tablosu**: fiyat aralığı → sabit kargo ücreti veya indirim tutarı, ayrıca desi sınırı, kargo firması ve termin şartı.
- Hesap motoru, satış fiyatı barem aralığına düşüyorsa desi tarifesi yerine barem fiyatını kullanır.
- **Eşik uyarısı:** örneğin "fiyatı 359 TL'den 349,99 TL'ye çekersen kargo 200 TL'den 46 TL'ye düşer, net kârın +X TL artar."

---

## 3. Hesaplama mantığı

```
1) ÜRETİM MALİYETİ (KDV hariç)
   Kendi üretim: Σ parçalar + hırdavat + koli
                 + Ek oranlar: [İşçilik %20] [Genel gider %25] [Fire/İade %5]  ← adları teyit edilecek
   Fason:        alış fiyatı (+ isteğe bağlı ek oran)

2) PAZARYERİ KESİNTİLERİ (S = KDV dahil satış fiyatı)
   Komisyon      = S × ilan komisyon oranı          (+%20 KDV)
   Kargo         = Σ her paket için: desi tarifesi[firma][paket desisi]
                   veya barem fiyatı (S barem aralığındaysa)  (+%20 KDV)
   Hizmet bedeli = pazaryerine göre sabit TL veya %  (+%20 KDV)
   Stopaj        = (S / 1,10) × %1

3) SATIŞ KDV'si  = S × 10/110

4) NET KÂR = S − Satış KDV − Kesintiler − Üretim maliyeti
   Kâr marjı = Net kâr / (S / 1,10)

5) ÖNERİLEN FİYAT = hedef marjı sağlayan S geriye doğru çözülür
   (barem eşikleri kontrol edilir) → yuvarlama (…,90 / …,99)
```

**Ek oranlar: Faz 1'de çözüldü**

| Oran | Anlamı | Kanıt |
|---|---|---|
| %20 | **Paketleme işçiliği** | 8 üründe "PAKETLEME İŞÇİLİK" etiketiyle ara toplamın tam %20'si. %20 satırı olan 70 üründe ayrı paketleme kalemi yok; paketleme kalemi olan 90 üründe %20 satırı yok. |
| %25 | **Kâr** | "HOOK BEYAZ" bloğunda "KAAR" etiketli |
| %5 | **İade payı** | "HOOK BEYAZ" bloğunda "İADE" etiketli |

→ **Excel'deki "genel toplam" maliyet değil, %25 kâr eklenmiş fiyat.** Yeni sistemde maliyet şöyle hesaplanacak: **malzeme + koli + paketleme (%20) + iade (%5)**. Kâr sadece hedef marjdan gelecek, böylece iki kez sayılmayacak. Oranlar ayarlardan düzenlenebilir olacak.

---

## 4. Kullanıcılar ve yetkiler (6 kişi)

| Rol | Kim | Yetkiler |
|---|---|---|
| **Süper Admin** | Siz (1) | Her şey: kullanıcı yönetimi, sistem ayarları, pazaryeri/kargo/barem tarifeleri, yedekleme, silme, değişiklik geçmişi |
| **Yönetici** | 2 patron | Tüm maliyet ve kâr verilerini görme, ürün/reçete/fiyat düzenleme, hedef marj ve ek oranları değiştirme, raporlar, Excel dışa aktarma |
| **Personel** | 3 kişi | Ürün arama ve listeleme, reçete/maliyet girişi ve güncelleme, önerilen fiyatı görme. **Kâr marjı ayarları, kullanıcılar ve tarifeler yalnızca görüntüleme.** İsterseniz net kâr da gizlenebilir |

- Her değişiklik kayıt altına alınır: kim, ne zaman, hangi alanı, eski → yeni değer.
- Toplu güncelleme (örneğin hammadde fiyatı değişikliği) sadece Yönetici ve Süper Admin yapabilir.

---

## 5. Teknik mimari

| Katman | Seçim | Neden |
|---|---|---|
| Uygulama | **Next.js + TypeScript**, tek proje (arayüz + API) | Tek kod tabanı, VDS'e kolay taşınır |
| Arayüz | Tailwind CSS + shadcn/ui + TanStack Table | 900+ satırda anlık arama, sıralama, filtreleme |
| Tasarım | **UI UX Pro Max** skill'i (`.claude/skills/ui-ux-pro-max`) | Tasarım sistemi, erişilebilirlik ve UX kuralları |
| Veritabanı | **SQLite** (yerelde) → VDS'te PostgreSQL | Kurulum gerektirmez. Prisma ile geçiş tek ayar |
| Giriş | E-posta/kullanıcı adı + şifre, rol tabanlı yetki | 6 kullanıcı için yeterli |
| Veri göçü | Python + openpyxl / pdfplumber (tek seferlik betikler) | Excel formülleri ve PDF tabloları |
| Test | Hesap motoru birim testleri | Excel sonuçlarıyla birebir doğrulama |
| Yayın | VDS: Node + PM2 + Nginx + HTTPS + günlük yedek | |

---

## 6. Fazlar

### Faz 1: Veri temizleme ve göç ✅ (onay bekliyor)
- Betikler: `tools/faz1_parse.py` (Excel → JSON), `tools/faz1_build.py` (ayıklama, eşleştirme, rapor)
- **Çıktı: `Faz1_Veri_Temizleme_Raporu.xlsx`** (8 sekme: Özet, Modeller, Reçete Kalemleri, Çakışmalar, İlan Eşleştirme, Koli Listesi, Hammadde Fiyatları, Hırdavat Setleri)
- 603 blok → **371 model** (renk varyantları ayrı model). 232 kopya elendi; bunların **103'ünde tutar farkı %20'den fazla**.
- Merkezi hammadde fiyatları tutarlı: suntalem **373,69 TL/m²** (2.500 TL plaka / 6,69 m²), bant 15 TL/m, arkalık 89 TL
- **Model uyarıları:** hırdavat 0 TL (69 model), hırdavat kalemi yok (23), koli fiyatı yok veya 0 (62), paketleme yok (80), boş tutarlı parça (20), Excel toplamı hesaplanmamış (7)
- **İlan eşleştirme (894):** güçlü öneri 246 · zayıf öneri 279 · eşleşmedi 263 · fason 106
- ⚠️ **Eşleşmeyen 263 ilanın çoğunun eski Excel'lerde reçetesi yok.** Saksılık 63, Çamaşır Makinesi Dolabı 27, Çok Amaçlı Dolap 25, Banyo Rafları 24… (Lyon, Helena, Scala, Thor gibi modeller). Bu modellerin maliyeti ya başka bir dosyada ya da hiç hesaplanmamış.
- **Kullanıcıdan beklenen:** "İlan Eşleştirme" sekmesinde Onay sütununu doldurmak (E / H / doğru Model ID)

### Faz 2: İskelet + veri modeli + hesap motoru
- Tablolar: Model, Parça, Hammadde, HırdavatSeti, Koli, Paket (desi), İlan (barkod + pazaryeri + komisyon), Pazaryeri, KargoTarifesi, BaremKuralı, EkOran, Kullanıcı, DeğişiklikGeçmişi
- Hesap motoru + testler

### Faz 3: Ana ekran
- Üstte hesap paneli, altta aranabilir ve filtrelenebilir ürün listesi
- Ürüne tıklayınca reçete düzenleyici açılır, maliyet canlı güncellenir
- 6 pazaryeri kartı yan yana: önerilen fiyat, net kâr, marj, barem uyarısı
- Zarardaki ve düşük marjlı ürünler renkle işaretlenir

### Faz 4: Fiyat yönetimi
- Hammadde fiyat ekranı ve toplu güncelleme önizlemesi ("312 ürün etkilenir, ortalama +%8")
- Maliyet ve fiyat geçmişi

### Faz 5: Pazaryeri ayarları
- Kargo tarifelerinin PDF'lerden aktarılması (Trendyol, HB, idefix hazır; PttAVM resimden; N11 ve Koçtaş bekleniyor)
- Barem kuralları, hizmet bedelleri, stopaj
- Her ilan için hangi kargo firmasıyla gönderildiği seçimi

### Faz 6: Kullanıcılar, raporlar, dışa aktarma
- Giriş ekranı, roller, değişiklik geçmişi
- Excel dışa aktarma; "zarardakiler", "marjı düşükler", "barem eşiğine yakınlar" raporları

### Faz 7: VDS'e taşıma
- Kurulum, alan adı + HTTPS, otomatik yedekleme

---

## 7. Açık sorular

- [x] %20 / %25 / %5 → paketleme / kâr / iade (Faz 1'de Excel'den çözüldü; patronlara teyit ettirilebilir)
- [x] En yeni dosya kazanır → onaylandı
- [x] Kargo firması → Aras Kargo
- [x] Koçtaş → pasif
- [ ] **Fason alış fiyat listesi** (106 ilan) → bulununca gönderilecek
- [ ] **Reçetesi olmayan modeller** (Saksılık, Lyon, Helena, Scala…) → başka maliyet dosyası var mı, yoksa sistemde sıfırdan mı girilecek?
- [ ] İlan Eşleştirme sekmesinin onaylanması
- [ ] N11 tarifesi KDV hariç mi?
- [ ] Hammadde fiyatları **KDV hariç** mi?
- [ ] Gider KDV'leri (%20) muhasebede **indiriliyor** mu?
- [ ] Hedef kâr marjı: tek oran mı (Excel'de fiilen %25 kullanılmış), kategori veya pazaryeri bazında mı?
- [ ] Diğer pazaryerlerinin ürün listeleri (ilan bazında komisyon için, Faz 5'te gerekli)
