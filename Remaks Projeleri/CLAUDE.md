# Remaks projeleri: devir notu

Bu dosya, projeyi başka bir bilgisayarda açan Claude Code oturumu için yazıldı. Paketin kök klasöründe `CLAUDE.md` adıyla da durur; Claude Code o klasörde ya da alt klasörlerinde açılınca bu metni kendiliğinden okur. Asıl kopyası `Remaks Ortak/DEVIR.md` dosyasıdır. Proje durumu değişince bu dosyayı güncelleyin.

Son güncelleme: 2026-11-27.

## 1. Bu klasörde ne var

Remaks Mobilya demonte mobilya üretiyor. Ürünlerini yedi pazaryerinde (Trendyol, Hepsiburada, n11, İdefix, Pazarama, Koçtaş, PttAVM) ve kendi sitesinde satıyor. Pazaryerlerinde Remaks ve Modaks iki ayrı mağaza; Hepsiburada'da bir de Violet var. Araya entegratör konmadı; her şey pazaryerlerinin resmî API'leriyle yapılıyor. Dört ayrı uygulama var, hepsi bu bilgisayarda yerelde çalışıyor:

| Klasör | Ne yapar | Adres | Yığın | Başlatma | Ana belge |
|---|---|---|---|---|---|
| `Remaks Sipariş` | Yedi pazaryerinin siparişlerini stok koduna göre tek ekranda toplar. Gecikme, kargo etiketi, kargo değiştirme, paket bölme, iade, müşteri soruları, satış raporu ve üretim planı da burada. | http://127.0.0.1:4310 | Node 24+ (native TS), `node:sqlite`, React 19 + Vite | `Baslat.bat`, örnek veri: `Ornek-Veriyle-Ac.bat` | `README.md`, `GUVENLIK-RAPORU.md` |
| `Remaks Fiyat Takip` | Aynı ürünün bütün mağazalardaki ilanlarını tek kartta gösterir. Yedi pazaryerinde fiyat ve stok görme ve gönderme, buybox ve rekabet kuralları burada. | http://127.0.0.1:4330 | Sipariş paneliyle aynı | `Baslat.bat`, örnek veri: `Ornek-Veriyle-Ac.bat` | `README.md` |
| `Maaliyet Hesaplama` | Ürün reçetesinden (hammadde, koli, işçilik) maliyeti, pazaryeri komisyonu ve kargoyla satış fiyatını hesaplar. | http://localhost:3737 | Express 5, `node:sqlite`, React 19 + Vite + Tailwind 4 | `BASLAT.bat` | `IS_PLANI.md`, `KULLANIM_KILAVUZU.md` |
| `Remaks E-Ticaret` | Remaks'ın kendi sitesi (vitrin) ve yönetim paneli (`/admin`). | http://localhost:3000 (panel: `/admin`) | Next.js 16 (App Router), PostgreSQL (gömülü, port 5433), Drizzle, Tailwind 4 | `Baslat.bat` | `docs/PLAN.md`, `docs/IS-AKISI.md`, `AGENTS.md` |
| `Remaks Ortak` | Dört projenin ortak dosyaları: panel geçiş düğmesi, eşitleme ve paketleme betikleri, bu belge. | | | | bu dosya |

Masaüstünde bu projelerin dışında `Soru Cevap Botu`, `Kurulum Animasyonları` ve `Claude Renderlar` klasörleri de var. Bunlar bu pakete alınmadı.

Komutlar (her projenin kendi klasöründe):

| Proje | Test | Tür denetimi | Derleme |
|---|---|---|---|
| Sipariş | `npm test` (307 test) | `npm run typecheck` | `npm run build` |
| Fiyat Takip | `npm test` (40 test) | `npm run typecheck` | `npm run build` |
| Maliyet | `npm test` (13 test) | `npx tsc --noEmit -p .` | `npm run build` |
| E-Ticaret | `npm test` (67 test), veritabanı testi `npm run test:db` | `npm run typecheck` | `npm run build` |

Windows'ta PowerShell betik kısıtlaması `npm.ps1`'i engelleyebilir. O durumda `npm.cmd test` ya da `npm.cmd run build` yazın; bu ayarı değiştirmeyin.

## 2. Kullanıcıyla çalışma kuralları

Bunlar önceki oturumlarda kullanıcının açıkça söyledikleridir.

- **Dil ve iletişim:** Türkçe ve sade dil kullanın, teknik jargondan kaçının. Kısa ve iş odaklı olun. Kullanıcı tek tek onay istemiyor: "işi sıraya al, yap, bitir, sonra özet ver". Fatura, muhasebe ve yasal ayrıntılarda kullanıcı sormadıkça oyalanmayın.
- **API anahtarları:** Kullanıcı bunları "altın niteliğinde" sayıyor.
  - `data/credentials.json` ve `.env.local` dosyalarını okumayın, içeriklerini sohbete yazmayın.
  - Anahtarlar her panelin kendi formundan girilir.
  - Bağlantı denemesi yalnızca panelin "Bağlantıyı test et" düğmesiyle (`/api/credentials/test`) yapılır.
  - Tek seferlik bir betik anahtarları sunucu modülleriyle yükleyebilir, ama ekrana basmaz ve iş bitince silinir.
  - Destek taleplerine anahtar yazılmaz.
- **Kişisel veri:** Müşteri adı, adresi ve telefonu çıktıya, deneme betiğine ya da sohbete yazılmaz. Deneme betiklerinde alanlar tek tek seçilir. Panelde müşteri yalnızca HMAC koduyla eşlenir; müşteri numarası saklanmaz.
- **Canlı pazaryerine yazmak:** Sipariş, fiyat, stok, etiket ya da iade gibi canlı mağazayı değiştiren her istek ancak kullanıcı onayıyla, önizleme gösterilerek ve panelin kendi onay penceresinden gider. Kendi denemelerinizi örnek veri modunda (`--demo`) yapın. Kullanıcının gerçek yönetici şifresini siz oluşturmayın.
- **Arayüz:**
  - Her projede `.claude/skills/ui-ux-pro-max` skill'i kurulu; kullanıcı arayüz işlerinde bunun kullanılmasını istiyor.
  - Yoğun, sıkışık tasarımı reddetti. Okunaklılığı (16 px taban yazı), pazaryeri ve kargo logolarını, siyah-altın Remaks düzenini seviyor.
  - Marka renkleri: koyu `#141414`, altın `#d6b658`.
  - Logolar `Remaks Sipariş/web/public/brand` ve `web/public/logos` klasörlerinde.
  - Kullanıcının ekranı yaklaşık 2500 px genişlikte; sayfalara geniş ekranda da bakın.
  - Tarayıcının kendi `confirm` penceresi yerine panel içi onay penceresi kullanın.
  - Pazaryerinden okunan sabit bilgileri (komisyon, kargo, statü) doğrulanmamış varsayılan olarak işaretleyin ve ayarlardan düzenlenebilir yapın.
- **E-Ticaret'e özel:**
  - Vitrinde temsili çizim yok; her yerde gerçek ürün fotoğrafı kullanılır.
  - Site veritabanına asla örnek veri yüklenmez. Örnek veri yalnızca `npm run test:db` ile ayrı `remaks_test` veritabanına girer.
  - Gerçek ürünler masaüstündeki `Ürün Görselleri` klasöründen gelir: her ürün bir klasör, içinde görseller ve `ürün bilgisi.txt`.
- **Maliyet'e özel:**
  - Reçeteleri kullanıcı elle giriyor.
  - Excel'den toplu ya da tahmini reçete aktarımı önermeyin, yapmayın.
  - `tools/recete_aktar.ts` ve `tools/recete_tahmini.ts` dosyalarını çalıştırmayın. Kullanıcı bu aktarımların ürettiği reçetelerin hepsini yanlış bulup sildirdi.
  - Bütün ürünlerde KDV %10'dur ve satış fiyatı KDV dahildir.
- **Sunucuya taşıma:** Kullanıcının kararıyla bütün projeler ileride birlikte firmanın VDS sunucusuna, alt alan adlarıyla taşınacak. HTTPS orada zorunlu. Şimdilik bu işe girmeyin.
- **SaaS:** Kullanıcı ileride bu panelleri satılabilir bir hizmete çevirmek istiyor. Şimdilik bunun için çalışma yapılmayacak; bölüm 7'deki notlar yalnızca ileride hatırlansın diye var.

## 3. Paneller birbirine nasıl bağlı

### Panel geçiş düğmesi (sağ alt)

Dört panelin her ekranında sağ altta siyah-altın bir düğme var. Düğmenin simgesi 2x2 bir harita; bulunduğunuz panelin karesi dolu.

- **Açılma:** Fareyle üzerine gelince, tıklayınca ya da klavyeyle odaklanınca menü açılır.
- **Menü içeriği:**
  - Dört panel kartı: ad, kısa açıklama, Açık/Kapalı durumu. Kapalı panelin kartında hangi `.bat` dosyasıyla açılacağı yazar.
  - Bulunduğunuz panel "Buradasınız" olarak işaretli.
  - Altta "Mağaza sitesini aç" bağlantısı.
- **Kısayol:** **Alt + 1..4** doğrudan panele geçer. Sıra: 1 Siparişler, 2 Fiyat Takip, 3 Maliyet, 4 E-Ticaret.
- **Sekme davranışı:** Her panel kendi adlı sekmesinde açılır (`remaks-siparis`, `remaks-fiyat`, `remaks-maliyet`, `remaks-eticaret`). Panel o tarayıcıda zaten açıksa yeni sekme açılmaz, o sekme kullanılır.
- **Durum yoklaması:** Menü açılınca diğer panellerin hafif bir adresine çerezsiz, içeriği okunmayan (`no-cors`) istek atılır. Yanıt gelirse "Açık", gelmezse "Kapalı" yazar. Yoklama 15 saniyede bir yinelenebilir.
- **Ekrana uyum:** Sayfanın altında sabit bir çubuk ya da bildirim varsa düğme onun üstüne çıkar. Ekranı kaplayan pencere ya da çekmece açıkken düğme gizlenir. Baskıda görünmez. Bu sayede etiket yazdırmayı etkilemez.
- **Giriş ekranı:** Düğme yalnızca giriş yapılmışken görünür.
- **Stiller:** Gölge DOM içinde durur; Tailwind ya da panellerin CSS'i düğmeyi bozmaz.

Dosyalar:

- **Ana kopya:** `Remaks Ortak/panel-gecis.ts`. Bağımlılığı yoktur, React'e de bağlı değildir.
- **Projelerdeki kopyalar** (birebir aynı, elle değiştirmeyin):
  - `Remaks Sipariş/web/src/panel-gecis.ts`
  - `Remaks Fiyat Takip/web/src/panel-gecis.ts`
  - `Maaliyet Hesaplama/web/src/panel-gecis.ts`
  - `Remaks E-Ticaret/src/lib/panel-gecis.ts`
- **Değişiklik akışı:**
  1. Ana kopyayı düzenleyin.
  2. Kök klasörde `node "Remaks Ortak/esitle.mjs"` çalıştırın; dört kopya güncellenir.
  3. `node "Remaks Ortak/esitle.mjs" --kontrol` yalnızca farkı söyler.
  4. Ardından Vite panellerini (`npm run build`) yeniden derleyin. E-Ticaret `npm run dev` ile çalışırken değişikliği kendisi alır.
- **Bağlandığı yerler** (her projede tek satır):
  - Sipariş: `web/src/App.tsx` içindeki `Panel` bileşeni.
  - Fiyat Takip: `web/src/App.tsx` içindeki `Shell`.
  - Maliyet: `web/src/App.tsx` içindeki `App`, giriş ve zorunlu şifre değişikliği sonrasında.
  - E-Ticaret: `src/components/admin/admin-shell.tsx`, yalnızca yönetim panelinde; vitrinde görünmez.
- **Test:** `Remaks Sipariş/web/src/panel-gecis.test.ts` (kısayol ve alt çubuktan kaçma hesabı).
- **Yeni panel eklemek:** `PANELS` listesine bir satır ekleyin. İki sütunlu menü 4 karta göre tasarlandı; 5. panelde 3 sütuna geçmek gerekebilir. Ardından eşitleyin ve yeni projenin giriş yapılmış ekranında `mountPanelSwitcher('<id>')` çağırın.
- **Sunucuya taşınınca:** Yalnızca `PANELS` içindeki `url` ve `ping` adresleri değişir.

### Oturum çerezleri

Tarayıcı çerezleri porta göre ayırmaz: `127.0.0.1:4310` ile `127.0.0.1:3737` aynı çerezleri görür. Bu yüzden her panelin çerez adı farklı olmalı:

| Panel | Çerez | Adres |
|---|---|---|
| Sipariş | `remaks_oturum` | 127.0.0.1 |
| Fiyat Takip | `remaks_fiyat_oturum` | 127.0.0.1 |
| Maliyet | `remaks_maliyet_oturum` | localhost |
| E-Ticaret yönetim | `remaks_admin` | localhost |
| E-Ticaret müşteri | `remaks_oturum` | localhost |

Maliyet eskiden `remaks_oturum` kullanıyordu. Bu, e-ticaret sitesinin müşteri girişiyle aynı adres ve aynı addı; birine giriş ötekinden çıkarabiliyordu. 2026-11-27'de `remaks_maliyet_oturum` yapıldı.

Sipariş paneli ile e-ticaret müşteri çerezi hâlâ aynı adı taşıyor. Ayrı adreslerde (127.0.0.1 ve localhost) çalıştıkları için çakışmıyorlar. Adresleri değiştirirken buna dikkat edin.

127.0.0.1 ile localhost tarayıcıya göre farklı sitelerdir. `SameSite=Strict` çerezli paneller sayfayı açtıktan sonra kendi API'lerine istek attıkları için bu geçişte oturum düşmez. E-Ticaret yönetimi sunucuda çizildiği için `Lax` kullanıyor; o da geçişte çalışır.

### Veri bağlantıları

- **Fiyat Takip ← Sipariş:** Fiyat Takip, API bilgilerini sipariş panelinin `data/credentials.json` dosyasından "Sipariş panelinden al" düğmesiyle kopyalar.
- **Maliyet ← Sipariş:** Maliyet, pazaryeri logolarını ve marka dosyalarını sipariş panelinden almıştır (kopya).
- **Henüz bağlı olmayanlar:**
  - Maliyetteki maliyet ve taban fiyat, Fiyat Takip'in rekabet kurallarına bağlı değil. Fiyat Takip'te "Maliyet şablonu" ile Excel üzerinden elle giriliyor.
  - E-Ticaret siparişleri sipariş panelinde görünmüyor.
  - Bunlar kullanıcı isterse yapılacak işler.

## 4. Başka bilgisayarda ilk kurulum

Gereken: **Node.js 24 veya üstü** (bu bilgisayarda 26.13.0 var) ve internet (ilk `npm` kurulumu için). Paketi bir klasöre açın; dört proje ve `Remaks Ortak` aynı klasörde yan yana durmalı. `esitle.mjs` ve `paketle.ps1` bu düzene göre çalışır.

**Pakette olmayanlar.** Bunlar bilerek dışarıda bırakıldı:

| Dışarıda kalan | Neden ve nasıl yerine konur |
|---|---|
| `node_modules`, `dist`, `.next`, `web/dist`, `tsconfig.tsbuildinfo` | `npm ci` / `npm install` ve derleme yeniden üretir. `.bat` dosyaları ilk açılışta kendileri kurar. |
| `Remaks Sipariş/data`, `Remaks Fiyat Takip/data` | API anahtarları (`credentials.json`), sipariş veritabanı (müşteri adları içerir), günlük yedekler. Anahtarlar panelin **API bağlantıları** formundan yeniden girilir. Fiyat Takip'te "Sipariş panelinden al" kullanılır. |
| `Maaliyet Hesaplama/data`, `ILK_GIRIS_BILGILERI.txt` | Maliyet veritabanı ve ilk şifreler. `BASLAT.bat` boş veritabanı kurar ve yeni giriş bilgilerini yazar. |
| `Maaliyet Hesaplama/Maaliyet Eski Veri Karmaşası` (219 MB) | Eski maliyet Excel'leri. Geliştirme için gerekmez; gerekirse elle kopyalanır. |
| `Remaks E-Ticaret/.env.local`, `.data` | Gizli ayarlar ve gömülü PostgreSQL veritabanı ile yüklenen görseller (475 MB). |
| `.claude/settings.local.json` | Kişisel Claude Code izinleri. |

Gerçek verilerle çalışmak gerekirse bu klasörler (`data`, `.data`, `.env.local`) elle, güvenli bir yoldan (USB) taşınır. Bulut ya da e-postayla gönderilmez.

**Proje proje ilk açılış:**

- **Sipariş:**
  - `Ornek-Veriyle-Ac.bat` örnek veriyle açar; pazaryerine bağlanmaz.
  - `Baslat.bat` gerçek moddur. İlk açılışta yönetici hesabı istenir, sonra API bilgileri girilir.
- **Fiyat Takip:**
  - `Ornek-Veriyle-Ac.bat` örnek veriyle açar.
  - `Baslat.bat` gerçek moddur. İlk açılışta yönetici hesabı istenir, sonra Ayarlar > API bağlantıları > "Sipariş panelinden al".
- **Maliyet:** `BASLAT.bat` paketleri kurar, arayüzü derler, boş veritabanını kurar ve `ILK_GIRIS_BILGILERI.txt` dosyasını açar.
- **E-Ticaret:**
  1. `.env.example` dosyasını `.env.local` adıyla kopyalayın.
  2. En az `ADMIN_PASSWORD` ve `SESSION_SECRET` (32+ rastgele karakter) değerlerini doldurun. `DATABASE_URL=postgres://remaks@127.0.0.1:5433/postgres`, `APP_URL=http://localhost:3000` ve `PAYMENT_PROVIDER=test` örnekteki gibi kalabilir.
  3. `npm install`
  4. `npm run db:start` (gömülü PostgreSQL'i ilk kez kurar)
  5. `npm run db:migrate`
  6. `Baslat.bat` ya da `npm run dev`
  7. Veritabanı boş açılır. Ürünler panelden ya da `Ürün Görselleri` klasöründen yüklenir.
- **Kendiliğinden başlatma:** Bu bilgisayarda sipariş paneli Windows açılışında kendiliğinden başlıyor (`Otomatik-Baslatmayi-Ac.bat`). Diğer bilgisayarda bunu açmayın; iki bilgisayarın aynı anda canlı mağazadan çekmesi gereksiz.

## 5. Durum ve açık işler (2026-11-27)

### Sipariş paneli

Ekranlar: Siparişler, Gönderilenler, Ürün isimleri, İadeler, Soru-Cevap, Raporlar, Üretim planı, Kullanıcılar, API bağlantıları.

Gönderilenler (2026-12-02):
- Son 24 saat, 7 ya da 30 günde kargoya verilen siparişleri gönderi başına bir satırla gösterir: kargo firması ve kodu, kargolama ve teslim saati, müşteri, ürün. Veri `server/shipped.ts` ve `/api/sent` üzerinden gelir.
- Saatler Trendyol, İdefix ve Koçtaş'ta pazaryerinden gelir. Hepsiburada ve PttAVM saat vermez; onlarda panelin siparişi kapanmış gördüğü an "≈" işaretiyle gösterilir.
- Üstteki "Sipariş ara" açık siparişlerde bulamadığı aramayı Enter ile Gönderilenler'e taşır.
- Siparişler tablosunda stok kodunun yanında, parantez içinde ürün isimlerindeki ad görünür.

Sipariş Excel'i (2026-12-02):
- Yalnız "Sipariş kalemleri" sayfası var. "Son tarih"in solunda "İsim" sütunu bulunur; ismi bulunmayan kod "Yok" yazılır.
- Yanında İsim + Toplam Adet pivotu var.
- İsimler `product_names` tablosundan gelir. Kaynak `Exceller\şablon.xlsx` ya da "Ürün isimleri" sayfasında elle yazılan isimdir.
- Dosya adı seçilen mağazalardan oluşur, örneğin `TY-modaks-remaks-<tarih>.xlsx`.

İş ekranları Etiket yazdır, Kargo değiştir ve Paket böl ortak düzeni kullanıyor (`web/src/Workflow.tsx`).

Açık işler:

- **n11 Remaks:** API anahtarı 2026-11-24'ten beri reddediliyor. Kullanıcı n11 satıcı panelinden yenileyecek. Panel bunu her sayfada kırmızı "bağlantı koptu" kartıyla gösteriyor.
- **Trendyol ortak etiket:**
  - Remaks'ta açık ve çalışıyor.
  - Modaks'ta 2026-11-30'da açıldı; salt okumayla doğrulandı. İlk gerçek Modaks etiketi henüz basılmadı.
- **PttAVM etiketi:**
  - 2026-11-26'da eklendi. Etiket için önce siparişe barkod açılıyor; bu PttAVM'ye yazan bir işlem.
  - Gerçek bir siparişte henüz denenmedi.
  - Basılan etiketin kâğıttaki görünüşü kontrol edilmedi.
- **Diğer pazaryerlerinin etiketi:** n11, İdefix, Pazarama ve Koçtaş'ın API'sinde kargo etiketi servisi yok. Bunlar satıcı panelinden basılır.
- **Trendyol paket bölme:** Canlıda denenmedi.

### Fiyat Takip

- **Durum:**
  - Ekranlar: Özet, Fiyatlar (ürün kartı ve ilan çipleri, sürükle-bırak birleştirme), Rekabet, Güncellemeler, Ayarlar.
  - Stok gönderimi var; kullanıcı canlıda stok gönderdi, sorunsuz çalıştı.
  - Stok kodu sonundaki `_1`, `_2` ekleri aynı ürün sayılır.
- **Rekabet kuralları:** Otomatik rekabet anahtarı yönetici ayarıdır ve varsayılan olarak kapalıdır. %50'nin üstündeki değişiklik otomatik gitmez. Buybox kaybedilirken fiyat yükseltilmez.
- **Açık işler:** Canlıda kural kurulmadı. n11 çekimi 403 veriyordu; sebebi mağazanın satışa kapanması.

### Maliyet

- **Durum:**
  - Faz 1-6 tamam.
  - Ürün kartları Trendyol listesinden açıldı (894 ilan; renk ve kategori kopyaları tek ürün).
  - Pazaryerleri: Trendyol, Hepsiburada, n11, PttAVM, İdefix aktif; Koçtaş pasif.
  - Kargo firması Aras.
  - Roller: Süper Admin, Yönetici, Personel.
- **Açık işler:**
  - Elle girilmiş reçeteler yalnızca 5 Raflı ve 3 Raflı Kitaplık; kalan reçeteleri kullanıcı girecek.
  - Fason alış fiyat listesi bekleniyor.

### E-Ticaret

- **Durum:**
  - Vitrin, sepet, ödeme (iyzico kodu hazır, şu an test ödeme), kampanya, kupon, çark, puan, toptan, influencer, iade, kurulum etiketi (QR) ve yönetim paneli var.
  - Sitede örnek veri yok.
- **Açık işler:** `docs/IS-AKISI.md` içindeki "Sıradakiler" ve "Yayından önce mutlaka" listeleri.
- **Next.js sürümü:** Bu sürüm eğitim verinizdeki Next.js'ten farklı. Kod yazmadan önce `AGENTS.md`'yi ve `node_modules/next/dist/docs/` belgelerini okuyun.

## 6. Hafıza notları

Önceki Claude Code oturumları her proje için hafıza notları tuttu. Bu notlar pazaryeri API'lerinin canlıda görülen davranışını, kullanıcının kararlarını ve tercihlerini içeriyor. Paketlenirken `hafiza/` klasörüne kopyalandılar:

- `hafiza/siparis/`:
  - pazaryerleri ve statüler
  - Trendyol kargo değiştirme ve paket bölme
  - etiket servisleri
  - iade API kuralları
  - PttAVM statü ve süre kuralları
  - raporlama ve kullanıcı kararları
  - güvenlik
- `hafiza/fiyat/`: yedi pazaryerinin fiyat, stok ve buybox servisleri ile sınırları; örnek alınan Prapazar düzeni.
- `hafiza/maliyet/`: kapsam, oranlar, reçete kararları.
- `hafiza/eticaret/`: site kapsamı ve tasarım geri bildirimleri.

Bir projede çalışmaya başlamadan önce o projenin notlarını okuyun. İsterseniz kendi hafızanıza aktarın. Notlarda dosya ya da işlev adı geçiyorsa kullanmadan önce hâlâ var olduğunu kontrol edin.

## 7. İleride SaaS için notlar (şimdi yapılmayacak)

Kullanıcı açıkça "şimdi SaaS için çalışma yapma" dedi. Aşağıdakiler yalnızca o gün geldiğinde hatırlanması gerekenler. Bunlar için şimdiden kod yazmayın, yapıyı değiştirmeyin.

- **Tek giriş:** Şu an her panelin kendi kullanıcı tablosu ve girişi var. SaaS'ta tek giriş (ortak kimlik) ve firma (kiracı) kavramı gerekecek.
- **Bağımsız tasarım:** Panel geçiş düğmesi zaten projeden bağımsız tasarlandı. Adresler `PANELS` listesinde; kiracıya göre üretilebilir.
- **Kiracıya göre ayarlar:** Pazaryeri API bilgileri şu an düz JSON dosyasında. SaaS'ta şifreli saklama ve kiracı başına ayırma şart.
- **Ortak çekirdek:** Sipariş ve Fiyat Takip aynı iskeleti ve aynı pazaryeri bağdaştırıcı mantığını paylaşıyor. Ortak bir pakete ayırmak en büyük kazanç olur.
- **Yapı farkları:** Maliyet Express, E-Ticaret Next.js + PostgreSQL kullanıyor. Diğer ikisi düz Node + SQLite.

## 8. Paketi yeniden oluşturma

Bu bilgisayarda kod değişince yeni paket şöyle alınır (PowerShell, masaüstünde):

```powershell
powershell -ExecutionPolicy Bypass -File "Remaks Ortak\paketle.ps1"
```

Bu paket 2026-11-27'de boş bir klasöre açılıp denendi. Dört proje `npm ci` ile sıfırdan kuruldu, testleri ve tür denetimleri geçti.

Betik dört projeyi ve `Remaks Ortak` klasörünü yukarıdaki dışlama listesine göre geçici bir klasöre kopyalar. Hafıza notlarını `hafiza/` altına alır, bu dosyayı kök klasöre `CLAUDE.md` olarak koyar ve masaüstüne tarihli bir zip yazar. Zip'te Türkçe karakterli dosya adları UTF-8 olarak saklanır.
