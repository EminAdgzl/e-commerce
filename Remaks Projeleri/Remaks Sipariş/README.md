# Remaks sipariş paneli

Trendyol, Hepsiburada, n11, İdefix, Pazarama, Koçtaş ve PttAVM siparişlerini, her pazaryerinde Remaks ve Modaks mağazaları ayrı olmak üzere, tek ekranda stok koduna göre toplar. Geciken ve bugün çıkması gereken siparişleri gösterir, Onay bekliyor ile İşlemde adetlerini ayırır. Tabloyu Excel ve PDF olarak indirir.

Siparişlerde kendiliğinden hiçbir şey yazmaz: sipariş onaylamaz, statü değiştirmez. İstisnalar, kullanıcının Etiket yazdır ekranında onaylayıp gönderdiği Trendyol "toplamaya al" (Picking) bildirimi ve PttAVM barkod açmadır (aşağıda "Kargo etiketi ve toplamaya alma"). Pazarama'ya giden POST istekleri de yalnızca token alma ve sipariş listeleme içindir. Pazaryerine yazılan iki şey vardır: kullanıcının Soru-Cevap ekranından onaylayıp gönderdiği cevap ve İadeler ekranından onaylayıp gönderdiği iade onayı ya da reddi.

## Ekran düzeni

Üstte siyah marka çubuğu: Remaks logosu, ana menü (Siparişler, İadeler, Soru-Cevap, Raporlar, Üretim planı), bağlantı durumu, **Şimdi yenile**, **API bağlantıları** (yalnızca yönetici) ve en sağda giriş yapan kullanıcı. Siparişler, Raporlar ve Üretim planı sayfalarında seçimler aynı biçimde, solda etiketli bir filtre kutusunda durur. Logo dosyaları `web/public/brand` klasöründedir.

İş ekranları (Etiket yazdır, Kargo değiştir, Paket böl) aynı düzeni paylaşır (`web/src/Workflow.tsx`): üstte sipariş numarası okutma kutusu (Enter seçime ekler, birden çok numara yapıştırılabilir), iş durumuna göre sekmeler, tablo ve altta hep görünen işlem çubuğunda tek ana düğme. İşlemden sonra sonuç kutusu ne yapıldığını ve yapılamayanların sebebini gösterir. Bu ekranlarda sipariş filtre kutusu kapalı durur; üstteki "Filtre" satırından açılır. İadeler ve Soru-Cevap listeden seç, sağda karar ver düzenindedir; işlemden sonra sıradaki kendiliğinden açılır.

## Açma

Node.js 24 veya üzeri gerekir.

- **Gerçek siparişler:** `Baslat.bat` dosyasına çift tıklayın. Panel zaten açıksa yalnızca tarayıcıyı açar; arayüz dosyaları değiştiyse kendisi yeniden derler. Açılan pencereyi kapatınca panel de kapanır.
- **Örnek veri:** `Ornek-Veriyle-Ac.bat` dosyasına çift tıklayın. Ayrı veritabanı kullanır, pazaryerlerine bağlanmaz. Önce gerçek panelin penceresini kapatın, ikisi aynı anda çalışmaz.

Panel `http://127.0.0.1:4310` adresinde açılır. Terminalden açmak için `npm start` veya `npm run demo` kullanılır.

- **Windows açılışında başlatma:** `Otomatik-Baslatmayi-Ac.bat` Başlangıç klasörüne kısayol koyar; panel girişte küçültülmüş pencerede açılır. `Otomatik-Baslatmayi-Kapat.bat` kısayolu siler.
- **Günlük yedek:** Panel açıldıktan bir dakika sonra ve sonra saatte bir, o günün yedeği yoksa `data/yedek` klasörüne veritabanının (`remaks-YYYY-AA-GG.db`) ve API bilgilerinin (`api-bilgileri-YYYY-AA-GG.json`, şifresiz) kopyasını alır. Son 14 gün saklanır. `.env` içinde `YEDEK_KLASORU` ile başka bir diske (OneDrive, USB) yönlendirilebilir, `YEDEK_GUN` ile süre değişir. Son yedeğin zamanı API bağlantıları sayfasında yazar. Geri dönmek için panel kapalıyken yedek dosyasını `data/remaks.db` adıyla kopyalayın.
- **Kopan bağlantı:** Bir mağazadan art arda 3 çekim (5 dakikalık aralıkla yaklaşık 15 dakika) hata verirse her sayfanın en üstünde kapatılamayan kırmızı bir kart çıkar: "n11 Remaks siparişleri 40 saattir panele gelmiyor", sebebi sade dille (anahtar reddedildi, pazaryeri sunucusu hata veriyor, internet yok, bozuk yanıt), ne yapılacağı ve ekrandaki verinin hangi saate ait olduğu. Çözüm kullanıcıdaysa (anahtar yenileme) yöneticiye **API bağlantılarını aç** düğmesi görünür, diğer kullanıcılara "yöneticiye haber verin" yazar. Tek seferlik hata kart açmaz; panel zaten yeniden dener. Üst çubuktaki durum da yalnızca kopukluğu sayar ("1 bağlantı koptu"). Mantık `web/src/connectionAlert.ts`; hata dizisi `sync_runs` tablosundan hesaplanır (`failCount`, `failingSince`).
- **Bildirimler:** Üst çubuktaki **Bildirimleri aç** düğmesiyle izin verilirse yeni geciken sipariş, yeni müşteri sorusu, kopan ve düzelen mağaza bağlantısı Windows bildirimi olarak gelir (panel bir tarayıcı sekmesinde açıkken). Menüde Siparişler'in yanında toplanacak ve gecikmiş sipariş, Soru-Cevap'ın yanında bekleyen soru sayısı yazar; süresine 3 saatten az kalan soru varsa sayı kırmızıdır. Sekme başlığında gecikmiş sipariş sayısı görünür.

**Çekim sıklığı:** Her 5 dakikada bir çekilir. Trendyol ve n11'de bu çekim yalnızca açık statüleri (toplanacak, ödemesi beklenen) ister; listeden çıkan açık kalem "Listeden çıktı" olur. Tüm statüler saatte bir ve **Şimdi yenile** düğmesine basınca çekilir. Böylece Trendyol çekimi kısalır ve pazaryerinin istek sınırına takılma riski azalır. Sunucu yanıtları sıkıştırılarak gönderilir.

## API bilgilerini girme

1. Sağ üstteki **API bağlantıları** düğmesine basın.
2. Pazaryerinin bilgilerini girin. Trendyol ve Hepsiburada için Canlı ya da Test ortamını seçin.
3. **Bağlantıyı test et** ile kontrol edin. Test bilgileri kaydetmez.
4. **Kaydet** deyin. Siparişler hemen çekilmeye başlar.

Bilgiler bu bilgisayarda şifrelenmeden `data/credentials.json` dosyasında durur. Bu dosyayı paylaşmayın. Kayıtlı şifreler ekrana geri getirilmez; değiştirmek için yenisini yazın. Hesap ya da ortam değişirse o pazaryerinin eski siparişleri panelden silinir, stok kodu eşlemeleri kalır.

Her pazaryerinde Remaks ve Modaks ayrı mağazadır; Hepsiburada'da bir de Violet vardır (`hepsiburada_violet`). Her mağaza kendi API bilgilerini kullanır. Aynı stok kodu birden çok mağazada varsa tek satırda toplanır, adetler mağaza sütunlarında ayrı görünür. Aynı hesap bir pazaryerinin başka bir mağazasına girilemez. Yeni mağaza eklemek için `server/domain.ts` içindeki listeye kod, `server/config.ts` içine bölüm ve `web/public/logos` içine logo eklenir.

Siparişler sayfasındaki pazaryeri seçiminde yalnızca bağlı mağazalar görünür; bağlı olmayanların sayısı yanında yazar. Bağlantı hatası olan mağazanın düğmesinde uyarı işareti, sayfanın üstünde hata metni bulunur. Sağ üstteki durum düğmesi tüm bağlantıların özetini verir ve tıklayınca API bağlantıları sayfasını açar.

### Sunucuya taşıma ve ağa açma

Panel ağa ya da internete yalnızca **şifreli bağlantı (HTTPS) ve panel parolasıyla** açılır; ikisinden biri yoksa başlamaz ve sebebini yazar. Şifresiz HTTP'de API anahtarları, panel parolası ve oturum çerezi ağdan okunabilirdi. İki yol var:

1. **Önerilen: önde HTTPS ara sunucusu.** Panel `HOST=127.0.0.1` ile çalışır; önüne Caddy, nginx ya da Cloudflare Tunnel konur. `.env`:
   ```
   HOST=127.0.0.1
   PANEL_ADRESI=https://panel.ornek.com.tr
   PANEL_PASSWORD=uzun-ve-tahmin-edilemez-bir-parola
   ```
   `PANEL_ADRESI` tarayıcıda yazılan adrestir; panel bu adresten gelen istekleri kabul eder, oturum çerezini yalnızca HTTPS'te gönderir (Secure) ve tarayıcıya bir yıl HTTPS kullanmasını söyler. 4310 portunu güvenlik duvarında dışarıya açmayın.
2. **Panel kendi sertifikasıyla.** `HOST=0.0.0.0`, `TLS_CERT=yol/sertifika.pem`, `TLS_KEY=yol/anahtar.pem`, `PANEL_PASSWORD=...`. Adres `https://sunucu:4310` olur.

Tarayıcı panel parolasında kullanıcı adı sorarsa herhangi bir ad yazabilirsiniz. Diğer korumalar:

- **Demo modu** (`npm run demo`) her zaman yalnızca o bilgisayardan açılır; `.env` içindeki HOST'u dikkate almaz. Demo veritabanında ilk kurulum açık olduğu ve demo yöneticisi gerçek API bilgileri dosyasına yazabildiği için.
- Panel başka bir sitenin içine gömülemez; yanlış giriş kilidi hesaba bağlıdır (büyük-küçük harf değiştirerek aşılmaz), kendi şifresini değiştirirken de geçerlidir.
- Aynı soruya iki kişi aynı anda cevap gönderemez; iade reddi gönderilmeden hemen önce talebin hâlâ beklediği yeniden kontrol edilir.
- Büyük iade dosyaları için toplam bellek payı vardır; dolduğunda yeni yükleme "biraz sonra tekrar deneyin" alır.
- `Baslat.bat` panel hatayla durursa 15 saniye sonra yeniden başlatır. Sunucuda Windows hizmeti (ör. NSSM) olarak çalıştırmak daha sağlamdır.
- `data/` klasörü (API anahtarları, veritabanı, yedekler) şifrelenmeden durur. Sunucuda bu klasöre yalnızca paneli çalıştıran Windows hesabı erişebilmeli; yedek klasörünü (`YEDEK_KLASORU`) bulut ya da USB'ye yönlendirecekseniz anahtarların da oraya düz metin gideceğini unutmayın.
- Son güvenlik taraması: `GUVENLIK-RAPORU.md`.

## Kullanıcılar

Panel giriş ister. İlk açılışta **Yönetici hesabını oluşturun** ekranı gelir; ilk hesap yöneticidir. Diğer kullanıcıları yönetici, sağ üstteki adına tıklayıp **Kullanıcılar** sayfasından ekler (#/kullanicilar).

- **Yetkiler:** **Yönetici** kullanıcıları ve API bağlantılarını yönetir; diğer kullanıcılar bu iki bölümü görmez, sunucu da istekleri reddeder. **Patron** işaretli kullanıcı özel karşılanır ve günün kısa özetini görür. Kapatılan hesap giriş yapamaz. En az bir etkin yönetici kalır.
- **Sayfalar:** Yönetici, kullanıcı formundaki **Görebileceği sayfalar** kutularıyla her kullanıcının hangi sayfaları göreceğini seçer (Siparişler, İadeler, Soru-Cevap, Raporlar, Üretim planı; en az biri). Kapalı sayfa menüde görünmez, adresi yazılsa da kullanıcının ilk açık sayfası açılır, sunucu da o sayfanın verisini vermez (403). Siparişler kapalıysa sipariş satırları (müşteri adları) da gönderilmez; bağlantı durumu ve **Şimdi yenile** herkese açıktır. Yönetici her sayfayı görür. Değişiklik kullanıcının açık oturumuna sonraki yenilemede yansır.
- **Selam:** Sayfanın üstünde saate göre selam çıkar: sabah günaydın, 12:00-13:00 arası öğle yemeği sorusu, öğleden sonra kolay gelsin, akşam mesai sonu, gece "hâlâ buradasın". Pazartesi sabahı ve cuma öğleden sonrası ayrı; doğum günü girilmişse bütün gün kutlama. Kapatılan selam aynı saat diliminde tekrar çıkmaz.
- **Kayıt:** Panelden yapılan iade onayı ve reddinde işlemi yapan kullanıcının adı da saklanır ve iade ayrıntısında görünür.
- **Güvenlik:** Şifreler scrypt özetiyle, oturumlar özetlenmiş belirteçle users ve sessions tablolarında durur. Oturum 30 gün açık kalır; çıkış yapan, şifresi değişen ya da kapatılan kullanıcının oturumu kapanır. Aynı kullanıcı adıyla 5 yanlış denemede giriş bir dakika kilitlenir.
- **Şifre unutulursa:** Panelin bulunduğu bilgisayarda `npm run sifre-sifirla -- <kullanıcı adı> <yeni şifre>` çalıştırın. Argümansız çalıştırınca kullanıcı adlarını listeler.

## Excel ve PDF

Siparişler ekranındaki **İndir** düğmesi bir liste açar: hangi pazaryerlerinin dosyaya gireceğini işaretleyip **Excel indir** ya da **PDF indir** deyin. Ekranda seçili filtreler de uygulanır. Dosyalarda müşteri adı, kargo firması ve kargo kodu bulunur, adres ve telefon bulunmaz; bu yüzden dosyaları firma dışına göndermeyin.

- **Excel:** Stok özeti, tüm sipariş kalemleri ve her pazaryeri için ayrı sayfa. Kalem sayfalarında sipariş no, pazaryeri stok kodu, ürün, adet, müşteri, kargo, son tarih ve durum bulunur. Paneldeki her Excel dosyasında hücreler yatay ve dikey ortalıdır.
- **PDF:** Yatay A4; stok özeti ve pazaryerine göre ayrılmış sipariş listesi.

## Kargo değiştirme (Trendyol ve Hepsiburada)

Siparişler ekranının sağ üstündeki seçiciden **Kargo değiştir**. Onay bekleyen ve işlemdeki Trendyol (Remaks, Modaks) ve Hepsiburada (Remaks, Modaks, Violet) paketleri listelenir (ekrandaki filtreler uygulanır). İki pazaryerinin firma kodları farklı olduğu için üstteki seçiciyle bir anda biri seçilir.

- **Hepsiburada:** Firma listesi sabit değil; pencere açılınca Hepsiburada'ya seçili paketler için hangi firmaların seçilebileceği sorulur (`GET .../packagenumber/{paket}/changablecargocompanies`, paketlenmemiş kalemde `GET /delivery/changeablecargocompanies/merchantid/{id}/orderlineid/{kalem}`; mağaza başına en fazla 40 paket). Kutularda "8/10 pakette seçilebilir" yazar. Paketlenmiş sipariş `PUT /packages/merchantid/{id}/packagenumber/{paket}/changecargocompany`, paketlenmemiş ürün `PUT /lineitems/merchantid/{id}/orderlineid/{kalem}/cargocompany` ile değişir; gövde `{"CargoCompanyShortName": "YK"}`. Canlı yanıt (2026-11-14) `[{Id, Name, ShortName, LogoUrl, IsActive, MinDeci, MaxDeci}]`; 11 firma: YK Yurtiçi, AR Aras, PK PTT, HX HepsiJet, HL HepsiJet XL, MK DHL eCommerce, SK Sürat, AY Kolay Gelsin, HZ Horoz, CT/CL Ceva. Hepsiburada'da 5 dakika kuralı yok; çift gönderimi önlemek için paket 2 dakika kilitlenir.

- **Firma kartları:** Üstte her kargo firmasının logosu, paket sayısı ve gecikmiş sayısı durur; karta tıklayınca yalnızca o firmanın paketleri görünür. Değişmeyen paket varsa kırmızı **Sorunlu** kartı çıkar.
- **Sayfalar:** Liste sayfa sayfa gösterilir; altta sayfada 25, 50 ya da 100 satır seçilir (tercih tarayıcıda hatırlanır). Yalnızca görünen sayfanın satırları çizilir.
- **Sipariş numarasıyla seç:** Kutuya sipariş numaralarını yapıştırın (her satıra bir numara ya da virgül, boşluk, noktalı virgülle ayrılmış; en fazla 1000). Enter ya da **Siparişleri seç** o siparişlerin paketlerini işaretler ve **Seçili olanlar** görünümünü açar; Shift+Enter yeni satır açar. Paket numarası da kabul edilir. Arama ekrandaki filtrelerden bağımsız, bütün açık Trendyol siparişlerinde yapılır. Bulunamayan numaralar ve 5 dakika kilidindeki paketler kutunun altında yazar; bulunamayanlar **Kopyala** ile alınabilir. **Mevcut seçime ekle** işaretliyse önceki seçim korunur.
- **Yeni kargo kodları:** Kargo firması değişince pazaryeri yeni kargo kodunu verir; kod "Şu anki kargo" sütununda firmanın altında yazar (yanında kopyala düğmesi). Satırda "Değişti" yazınca listenin üstünde **Kodları kopyala** (her satıra bir kod) ve **Sipariş no ile kopyala** (sipariş no ve kod; Excel'e yapıştırınca iki sütun) çıkar. **Son gönderilenler** görünümünde kodlar yapıştırdığınız numaraların sırasıyla kopyalanır; değiştirilemeyen paketler atlanır, listeye henüz yansımayanlar "bekleniyor" diye sayılır.
- **Seçim:** Satıra ya da kutusuna tıklayın; Shift ile iki satıra tıklamak aradakileri de seçer. Başlıktaki kutu yalnızca o sayfayı seçer; **Listedekilerin hepsini seç** ve **Gecikmişleri seç** bütün sayfaları kapsar. Satırdaki **Değiştir** düğmesi tek paketi açar.
- **Görünümler:** **Seçili olanlar** kartı yalnızca seçilen paketleri, **Son gönderilenler** kartı son gönderimin paketlerini ve sonuçlarını gösterir; gönderimden sonra ekran kendiliğinden ona geçer.
- **Gönderme:** **Kargoyu değiştir** panel içinde bir pencere açar: seçili paketlerin şu anki firmaları, logolarıyla firma seçimi ve kaç paketin gideceği. Büyük seçim 20'lik parçalarla gider, ilerleme çubukta görünür.
- **Sonuç ve doğrulama:** Satırın **Durum** sütunu: Trendyol'a iletildi (kabul edildi, listeye yansıması bekleniyor), Değişti (listede yeni firma görüldü, doğrulandı), Listede değişmedi (kabulden 10 dakika sonra hâlâ eski firma), Değiştirilemedi (Trendyol'un ret sebebiyle), Sonuç belli değil, Gönderilmedi. Özet ve hatalar sağ altta küçük bildirim olarak çıkar; hata bildirimi kapatılana kadar durur.
- **Kilit:** Trendyol aynı pakete 5 dakikada bir istek kabul eder; reddettiği denemeden sonra da 5 dakika bekletir (2026-11-14 canlıda görüldü). Panel bu sürede paketi kilit simgesiyle gösterir, seçtirmez ve göndermez.
- **Son kargo işlemleri:** Sayfanın altında son 3 günün bütün denemeleri: zaman, yapan, eski ve yeni firma logosu, sonuç ve Trendyol'un açıklaması. Kayıtlar `cargo_changes` tablosundadır.
- **Servis:** Trendyol `PUT /integration/order/sellers/{satıcı}/shipment-packages/{paket}/cargo-providers`, gövde `{"cargoProvider": "ARASMP"}`. Kodlar: TEXMP, ARASMP, YKMP, SURATMP, DHLECOMMP, PTTMP, KOLAYGELSINMP, CEVAMP, HOROZMP. Trendyol yalnızca anlaşmalı olunan firmayı kabul eder; Trendyol Express adres ya da limit nedeniyle paketi reddedebilir (409). Kapanmış paket ve zaten seçilen firmayla giden paket gönderilmez. Her paket için tek deneme yapılır.
- **Logolar:** `web/public/cargo` klasöründe, firmaların kendi sitelerinden alındı. Ceva, Horoz ve HepsiJet için logo dosyası yok, harfli rozet gösterilir.
- **Yetki:** Siparişler sayfası açık her kullanıcı kullanabilir.

Panelin bütün onay soruları (kullanıcı silme, API bilgisi silme, hazır cevap silme, kargo değiştirme, paket bölme) tarayıcının penceresi yerine panelin kendi penceresiyle sorulur.

## Paket bölme

Siparişler ekranının sağ üstündeki seçiciden **Paket böl** (yanında **Stok özeti** ve **Kargo değiştir**). En az 2 adetli, onay bekleyen ya da işlemdeki paketler listelenir; ekrandaki filtreler uygulanır. Üstteki seçiciyle tüm pazaryerleri ya da tek pazaryeri gösterilir.

| Pazaryeri | Servis | Kural |
|---|---|---|
| Trendyol | `POST .../shipment-packages/{paket}/split-packages`, `{"splitPackages":[{"packageDetails":[{"orderLineId","quantities"}]}]}` | Ana paket gönderilmez, kalan adetler Trendyol'da ayrı pakete düşer |
| Hepsiburada | `POST /packages/merchantid/{id}/packagenumber/{paket}/split`, `{"packageDetails":[{"parcelQuantity":1,"lines":[{"orderLineId","quantity"}]}]}` | Yalnızca paketlenmiş sipariş (`Packaged`); bütün paketler gönderilir. Paketlenmemiş ürünün paketi yoktur, listede çıkmaz |
| n11 | `POST https://api.n11.com/rest/delivery/v1/splitPackageByQuantity`, Trendyol ile aynı gövde | Yalnızca `Picking` (Created bölünmez, satırda kilit ve sebep görünür); n11 hata durumunda 200 ile `code` döndürebildiği için `code != 200` hata sayılır |
| İdefix | `POST /oms/{satıcı}/{gönderi}/split-package`, `{"splitPackageDetails":[{"items":[{"id"}]}]}` | Kalem bazlı: bir ürün bütün olarak tek pakete gider (İdefix her adeti ayrı kalem verir). Bölünen eski gönderi listede `shipment_split` statüsüyle, kalemsiz döner (canlıda görüldü 2026-11-16); panel onu eksik bilgi saymaz, kayıtlı kalemlerini kapatır |
| Pazarama, Koçtaş, PttAVM | Yok | Pazarama dokümanı Cloudflare arkasında, servis bulunamadı; PttAVM sipariş ve kargo dokümanında bölme yok; Koçtaş (Mirakl) çoklu gönderiyi açıp açmadığı bilinmiyor |

- **Kartlar ve arama:** Bölünebilir, çok ürünlü (farklı ürünler bir arada) ve çok adetli paket sayıları; karta tıklayınca liste süzülür. Arama kutusu sipariş no, paket no, ürün, stok kodu ve müşteriye bakar. Liste 25/50/100 satırlık sayfalarla gelir.
- **Tek paket:** Satırdaki **Böl** bir pencere açar. Paketler kart kart görünür; Paket 1 ana pakettir ve dağıtılmayan adetler ona kalır. Diğer paketlerde her ürünün yanındaki - / + ile adet verilir, **Paket ekle** ile paket eklenir (en fazla adet sayısı kadar, en çok 20). **Her adet ayrı paket** ve **Her ürün ayrı paket** hazır seçimleri var. Alttaki özet "3 paket olacak: 1 + 1 + 1 adet" gibi yazar; en az iki dolu paket yoksa gönderilmez.
- **Toplu:** Satırları seçip **Seçilenleri toplu böl**: her adet ayrı ya da her ürün çeşidi ayrı. Pencere kaç paketin kaç pakete bölüneceğini ve kurala uymadığı için gönderilmeyecekleri (ör. 20'den fazla adet, tek çeşit ürün) gösterir. Paketler sırayla gider, ilerleme çubukta görünür.
- **Sonuç:** Gönderilen paket "Bölünüyor" olur ve 30 dakika yeniden bölünmez. **Son bölme işlemleri** listesi her isteğin planını, sonucunu ve siparişin şu anki paket numaralarını gösterir: Bölündü (eski paket listeden kalktı, yeni paketler geldi), Yeni paketler bekleniyor, Listede değişmedi (10 dakika sonra), Reddedildi (pazaryerinin açıklamasıyla). Kayıtlar `package_splits` tablosundadır.
- **Denetim:** Plan sunucuda paketin kayıtlı kalemlerine ve pazaryeri kuralına göre yeniden denetlenir (her adet tam bir kez, en az iki paket, durum, kalem bazlılık). Eski paket kapanır, yeni paketler yeni numaralarla birkaç dakika içinde oluşur; panel 30 saniye sonra pazaryerini yeniden çeker. Geri alınamaz; kargo etiketleri yeni paketlere göre yazdırılmalı. Hepsiburada, n11 ve İdefix bölmesi canlıda henüz denenmedi.
- **Yetki:** Siparişler sayfası açık her kullanıcı kullanabilir.

## Kargo etiketi ve toplamaya alma (Trendyol, Hepsiburada, PttAVM)

Etiket servisi olan pazaryerleri Trendyol, Hepsiburada ve PttAVM'dir. n11, İdefix ve Pazarama'nın API dokümanında etiket servisi yok; Koçtaş (Mirakl) yalnızca teslimat belgesi (`SYSTEM_DELIVERY_BILL`, PDF) veriyor, kargo etiketi vermiyor (2026-11-26'da tarandı). Bu dördünün etiketi kendi satıcı panellerinden yazdırılır.

Siparişler > **Etiket yazdır** ekranında akış tek düğmedir: paketleri seçin (satıra tıklayarak ya da üstteki kutuya sipariş numarası okutarak; Enter seçime ekler, birden çok numara birlikte yapıştırılabilir) ve alttaki sabit çubuktan **N paketi yazdır**a basın. Panel sırayla (1) gerekiyorsa Trendyol paketlerini toplamaya alır, (2) etiketleri ister, (3) yazdırma penceresini açar. Sonuç kutusunda yazdırılan etiket sayısı, alınamayanların sebebi, **Tekrar yazdır** ve **Etiketleri göster** bulunur; etiketi alınan paket seçimden çıkar, alınamayan seçili kalır. Paketler üç sekmede durur: **Yazdırılacak**, **Yazdırıldı** (son 3 gün), **Alınamayan** (paketlenmemiş, kargo kodu yok, pazaryeri reddetti ya da toplamaya alınamadı). Kağıt boyu çubukta seçilir ve hatırlanır.

Trendyol'un "Yeni" statüsündeki paketler (Created, canlıda ReadyToShip) toplamaya alınmadan etiket istenmez: Trendyol ortak etiketi Picking ya da Invoiced statüsünden sonra istemeyi tavsiye ediyor ve 2026-11-21 tarihli yanıtında "paketleme statüsünün beslenmesi"ni şart koşuyor.

- **Toplamaya al:** Seçimde yeni Trendyol paketi varsa **Yazdır** önce "N Trendyol paketi toplamaya alınacak" onayını sorar. Onaydan sonra her paket tek denemeyle `PUT /integration/order/sellers/{id}/shipment-packages/{paket}` (`{"lines":[{lineId,quantity}],"params":{},"status":"Picking"}`) ile gönderilir. Paketin açık ve yeni olan bütün kalemleri, adetleriyle birlikte gider. Trendyol panelinde "Sipariş işleme alınmıştır" görünür.
- **Geri alınamaz:** Statü geri alınamaz. Trendyol açıkça reddederse o paketin etiketi istenmez, sebebi sonuç kutusunda yazar. Kabul edilen ya da yanıtı gelmeyen paket 30 dakika yeniden gönderilmez; reddedilen hemen yeniden denenebilir. Her deneme `picking_updates` tablosuna yazılır (kim, ne zaman, sonuç, ret sebebi). Panel 15 saniye sonra Trendyol'u yeniden çeker; paket İşlemde'ye geçer.
- **Invoiced gönderilmez:** Fatura numarası istediği için panel Invoiced bildirimi göndermez.
- **Canlıda denenmedi:** Trendyol'un ReadyToShip paketi Picking'e almayı kabul ettiği ilk gerçek gönderimde görülecek.

**PttAVM:** Etiket için önce siparişe PTT Kargo barkodu açılır; bu PttAVM'ye yazan bir işlemdir ve **Yazdır** önce "N PttAVM siparişine barkod açılacak" onayını sorar. Akış (`server/adapters/pttavm.ts`): sipariş detayında (`GET /api/v1/orders/{no}`, `barcodes` dizisi) açılmış barkod varsa yeni barkod açılmaz; yoksa depo (`POST shipment.pttavm.com/api/v1/get-warehouse`, mağazada tek depo olmalı) ile `create-barcode` tek denemeyle gönderilir, `barcode-status` 20 saniye izlenir, sonra her barkod için `get-barcode-tag` (`type: "zpl"`) alınır. Barkod 20 saniyede çıkmazsa işlem numarası saklanır; tekrar basıldığında ikinci barkod açılmaz. Sipariş PttAVM'de "Gönderime hazır"a geçer, API'de `gonderilmis` olur ve panelde kapanır; tekrar basım için PttAVM satıcı panelini kullanın. Canlıda görüldü (2026-11-26, var olan barkodla salt okuma): etiket düz ZPL, 100 × 150 mm (^PW812 ^LL1218), Türkçe harfler ASCII. Barkod açma canlıda denenmedi.

Sipariş tarafında pazaryerine yazılan işler bunlardır: kargo değiştirme, paket bölme, toplamaya alma ve PttAVM barkod açma. Hepsi yalnızca kullanıcı panelde onaylayınca yapılır.

## Kargo kodu

Kalem satırında kargo firmasının altında görünür ve aramayla bulunur. Her pazaryeri farklı alanda verir: Trendyol ve n11 `cargoTrackingNumber` (Trendyol'da kargo firmasının takip numarası olan `cargoSenderNumber` alınmaz), Hepsiburada paket `barcode`, İdefix `cargoKey` (yoksa `cargoTrackingNumber`), Pazarama `cargo.trackingNumber`, Koçtaş `shipping_tracking`, PttAVM `kargoBarkod`. Hepsiburada'da kod paketlenince oluşur, paketlenmemiş kalemde boştur. Pazarama ve PttAVM alanları canlı veriyle henüz görülmedi.

## Üretim grubu

Siparişler, Raporlar ve Üretim planı ekranlarında **Demirhane**, **Modüler**, **Fason**, **Moblen** ve **Diğer** düğmeleri ürünleri stok kodunun önekine göre ayırır (`server/domain.ts`, `productionGroup`):

| Grup | Önek |
|---|---|
| Demirhane | RMKDEM, RMK-DEM |
| Fason | RMKFSN, RMKFASON, RMK-FSN |
| Moblen (plastik) | Kodun herhangi bir yerinde MOB: RMOB-, RMKMOB, RMK-MOB |
| Modüler | RMKM, RMK-M (RMKMOB hariç) |
| Diğer | Geri kalanlar (RMKSNTA, RMTY…) |

Üretim planında düğmelerin altında o grubun üretilecek adedi yazar. Excel ve PDF yalnızca seçili grubu içerir; böylece her atölye kendi listesini alır.

## Stok kodu kontrolü

Raporlar ekranındaki **Stok kodu kontrolü (Excel)** düğmesi (`GET /api/reports/sku-audit`) panelde kayıtlı tüm siparişleri tarar. Panelde yapılan eşleme değil, pazaryerinin gönderdiği stok kodu kullanılır. Dosyada üç liste var:

- **Aynı kod, farklı ad:** Bir stok kodu birden çok ürün adıyla satılmış.
- **Aynı ad, farklı kod:** Bir ürün adı birden çok stok koduyla satılmış.
- **Kodu eksik veya hatalı:** Kod boş, yalnızca Hepsiburada kodu (HB:), "merchantSku" yazısı ya da yalnızca rakam.

"Aynı mağazada" işaretli satırlar kesin hatadır ve listenin başındadır. Büyük/küçük harf, virgül, fazla boşluk ve Trendyol'un eklediği "one size" fark sayılmaz. Pazaryerlerinde düzeltme yaptıktan sonra düğmeye yeniden basarak kontrol edin. Eski adlar geçmiş siparişlerde kaldığı için düzeltilmiş bir kod listede kalabilir; "Son sipariş" sütunu adın en son ne zaman görüldüğünü gösterir.

## Satış raporu

Üst menüde **Raporlar**. Dönem (bugün, dün, son 7 gün, son 30 gün, bu ay, geçen ay, son 3 ay ya da seçilen tarihler), pazaryeri ve mağaza seçilir. Seçilen dönem, hemen önceki aynı uzunluktaki dönemle karşılaştırılır.

**Gün sınırı:** Günler İstanbul saatiyle 00:00-24:00 takvim günüdür, son 24 saat değildir; "Bugün" gece 00:00'dan şu ana kadardır. Sipariş, pazaryerinin verdiği sipariş tarihine göre güne yazılır. Trendyol sipariş tarihini (orderDate) 3 saat ileride veriyor; panel bunu düzeltir (2026-11-14 canlı veriyle doğrulandı, kayıtlı tarihler bir kez düzeltildi; düzeltme öncesi veritabanı kopyası `data/yedek/remaks-trendyol-saat-oncesi-*.db`). Trendyol son tarih, iade ve soru tarihleri doğru geliyor.

- **Özet:** Satılan adet, ciro, sipariş sayısı, ortalama sipariş tutarı.
- **Grafik:** Günlük, haftalık (pazartesi başlar) ya da aylık; adet ya da ciro. Grafiğin altındaki "Tablo olarak göster" aynı değerleri yazar.
- **Pazaryerlerine göre** pay ve **haftanın günlerine göre** bir günün ortalaması.
- **En çok satan ürünler:** Adede ya da ciroya göre sıralanır. Satıra tıklayınca mağaza mağaza dağılımı açılır.
- **Excel ve PDF** seçili dönemi ve filtreyi kullanır (`GET /api/reports/sales`).

Sayım kuralları (`server/domain.ts`, `saleKind`; `server/reports.ts`, `currentRows` ve `applyAdjustments`). Tanımlar Trendyol Satıcı Bilgi Merkezi'ndeki Satış Raporu ile aynıdır: **net satış = brüt − iptal − iade**, net ciro indirimli fiyat üzerinden. Hepsiburada Akademi'nin rapor eğitimleri giriş istediği için okunamadı.
- Tarih sipariş tarihidir, İstanbul gününe göre (iptal ve iade de siparişin gününe yazılır).
- Ödemesi beklenen sipariş sayılmaz. Açık siparişler (onay bekliyor, işlemde) satış sayılır.
- Sipariş sayısı mağaza ve sipariş numarası başına birdir.
- **Her kalem bir kez sayılır** (2026-11-16 düzeltmesi; öncesinde veritabanı kopyası `data/yedek/remaks-rapor-duzeltme-oncesi-*.db`): bölünen paketin eski kaydı (Trendyol/n11 `UnPacked`, İdefix `shipment_split`) ne satış ne iptaldir; Hepsiburada'da paketlenen kalemin paketsiz kaydı ve yeniden paketlenen eski paket atılır. Bu düzeltmeyle son 14 günde Hepsiburada satışı 849'dan 562 adede, Trendyol iptali 1.996'dan 1.306'ya indi.
- **İptal:** Statüden (Trendyol, n11, İdefix, Koçtaş, PttAVM). Hepsiburada iptalleri ayrı listeden saatte bir çekilir (`GET /orders/merchantid/{id}/cancelled`, son 28 gün, `line_cancellations` tablosu) ve kalemden düşülür; önceden iptal edilen kalem listeden düşünce satış sayılıyordu.
- **İade:** Kabul edilen iade talepleri (`claims`, statü KABUL) sipariş ve stok koduyla kaleme bağlanıp satıştan düşülür; Trendyol iade edilen paketi çoğunlukla "Delivered" bıraktığı için statü yetmiyor. Statüsü zaten iade olan adet ikinci kez düşülmez. Talepteki stok kodu siparişte yoksa ve siparişte tek ürün varsa ona yazılır. Panelde siparişi olmayan iadeler (Hepsiburada'da panel açılmadan önceki siparişler) eşleşmez.
- Raporun özet kartında net satış adedinin altında "Brüt N − iptal N − iade N" yazar.

**Ciro**, müşterinin ödediği tutardır: KDV dahil, indirimler düşülmüş, kargo hariç. Her pazaryerinde farklı alandan okunur:

| Pazaryeri | Alan | Doğrulama |
|---|---|---|
| Trendyol | `lineUnitPrice` × adet | Canlı veride, paket toplamını tutuyor |
| Hepsiburada | `totalPrice.amount` | Canlı veride |
| İdefix | `discountedTotalPrice` | Canlı veride |
| Koçtaş | `price` (kalem, kargo hariç) | Canlı veride |
| PttAVM | `kdvDahilToplamTutar` − `indirimToplam` | Canlı veride; indirimli kalem henüz görülmedi |
| n11 | `dueAmount` | Canlı veriyle doğrulanmadı |
| Pazarama | `totalPrice` | Canlı veriyle doğrulanmadı |

Fiyatı gelmeyen adet ciroya eklenmez, ekranda ayrıca yazar.

**Eski siparişler:** Panel her pazaryerinin eski siparişlerini bir kez, arka planda, 28 günlük parçalar hâlinde yaklaşık 7 ay geriye kadar çeker (`history_runs` tablosu). Bir mağazanın geçmişi çekilirken o mağazanın olağan çekimi bekler. Pazaryeri daha eski tarihi vermezse o ana kadar çekilenler kalır. İlk parçada hata alınırsa 6 saat sonra ya da API bilgileri yeniden kaydedilince tekrar denenir. Hepsiburada yalnızca açık siparişleri listelediği için geçmişi yoktur; rapor panelin açıldığı günden başlar. Dönemin başı bir mağaza için panelde yoksa raporun üstünde yazar.

## Üretim planı

Üst menüde **Üretim planı**. Günlük, 3 günlük ya da haftalık plan seçilir.

Üretilecek = açık sipariş + günlük ortalama satış × gün − eldeki stok (en az 0).

- **Açık sipariş:** Onay bekleyen ve işlemdeki siparişlerdir. İşlemdekiler için ürün zaten ayrıldıysa "İşlemdeki siparişleri de üret" işareti kaldırılır.
- **Günlük ortalama:** Bugün hariç son 7, 14, 30, 60 ya da 90 günün satışından hesaplanır. Son 7 gün bu ortalamadan %20'den fazla saparsa satırda yazar.
- **Beklenen satış:** Tam sayıya yuvarlanır, böylece yavaş satan ürün için her gün üretim önerilmez.
- **Eldeki stok:** Satırda elle girilir ve `stock_levels` tablosunda tutulur (`POST /api/stock`). Boş bırakılırsa 0 sayılır. Toplu giriş için **Stok şablonu** Excel'ini indirip "Eldeki stok" sütununu doldurun ve **Excel'den stok yükle** ile geri yükleyin (`POST /api/stock/bulk`). Boş bırakılan hücreye dokunulmaz; tek bir hatalı satır varsa hiçbir stok değiştirilmez ve hatalı satırlar listelenir.
- **Dışa aktarma:** Excel üç sürenin adedini yan yana verir. PDF yalnızca üretilecek ürünleri, atölyede işaretlenecek bir sütunla listeler.

## Soru-Cevap

Trendyol Remaks ve Modaks soruları sipariş çekiminden hemen sonra son 28 gün için çekilir (`GET /api/questions`). Soru çekimi hata verirse siparişler etkilenmez, hata sayfada görünür. Müşteri adı ve numarası saklanmaz. Aynı müşterinin sorularını eşlemek için pazaryerinin müşteri numarası (Trendyol, Hepsiburada, İdefix `customerId`, Pazarama `userId`, n11'de e-posta) yalnızca bellekte, bu bilgisayara özgü gizli anahtarla (`local_secrets`) HMAC-SHA256 koduna çevrilir ve yalnızca kodun ilk 16 hanesi (`questions.customer_key`) saklanır; koddan numaraya dönülemez. Gizlenmiş numaralar (`*` ya da "GIZLI" içeren) eşlenmez. Soru açılınca altında **Bu müşterinin diğer soruları** (cevaplananlar ve aynı pazaryerinin diğer mağazasındakiler dahil, en yeni önce) görünür; listede "N soru daha" işareti çıkar. Kod 2026-11-24'ten sonra çekilen sorularda vardır. Trendyol yanıtında stok kodu yoktur, listede model kodu (`productMainId`) gösterilir. Cevap süresi de alan olarak gelmez; 12 mesai saati (08.00-20.00, pazar hariç) üzerinden hesaplanır. Cumartesi sayılır, resmî tatiller bilinmez.

Hepsiburada, n11, İdefix, Pazarama ve Koçtaş soruları da çekilir ve panelden cevaplanır. Son cevap tarihini yalnızca Hepsiburada (`expireDate`) verir; diğerlerinde resmî bir kural bulunamadığı için "Son tarih yok" yazar. n11 soru listesi dakikada en fazla 1 kez çağrılabildiği için çekim yavaştır. Koçtaş'ta sorular Mirakl mesaj dizileridir. PttAVM'nin geliştirici dokümanında (developers.pttavm.com, 2026-11-10) soru servisi yoktur; yalnızca katalog, listeleme, sipariş ve kargo servisleri var. Soru servisi PttAVM'ye soruldu.

Seçili sorunun başlığında **Ürüne git** düğmesi ürünün pazaryerindeki sayfasını yeni sekmede açar (`questions.product_url`). Adresler 2026-11-19'da canlıda denendi:
- **Trendyol:** Adres soru yanıtında gelir (`webUrl`).
- **Hepsiburada:** Ürün kodundan (`product.sku`, HBCV…) `hepsiburada.com/-p-KOD` olarak kurulur.
- **n11:** Ürün numarasından `urun.n11.com/urun/urun-P123` olarak kurulur; n11 doğru mağaza sayfasına yönlendirir.
- **Pazarama:** Barkoddan `pazarama.com/urun-p-BARKOD` olarak kurulur. Denenen Remaks ürünlerinde Pazarama doğru ürün adına yönlendirdi ama sayfada "Sayfa bulunamadı" yazdı; ürünler satışta değilse böyle oluyor olabilir.
- **İdefix ve Koçtaş:** Ürün numarası gelmez. Düğme **Ürünü ara** olur ve o pazaryerinde ürün adıyla arama açar. Adresi henüz gelmemiş eski sorularda da böyledir.

Yalnızca pazaryerinin kendi alan adındaki https adresleri link olur.

Cevap, panelde ikinci bir onaydan sonra `POST /api/questions/answer` ile tek deneme olarak gönderilir; yayınlanır ve geri alınamaz. Yanıt alınamazsa cevap iletilmiş olabilir, panel yeniden göndermez.

30 günden uzun süredir bekleyen ve son cevap tarihi olmayan sorular **30 günden eski** sekmesinde ayrı durur; bekleyen soru sayısına girmez. Canlı veride Pazarama 2025 başından kalma 184 soruyu hâlâ "bekliyor" listeliyordu.

Cevap kutusunun sağında hazır cevaplar durur (`answer_templates` tablosu, `/api/templates`). "Seç" metni cevap kutusuna yazar; gönderim yine onayla yapılır.

Hazır cevaplar elle sıralanır ve sıra bütün kullanıcılar için ortaktır.
- **Sırala:** Bu düğmeyle şablonlar sürüklenir ya da yukarı/aşağı oklarıyla taşınır. Her değişiklik hemen kaydedilir (`/api/templates/order`).
- **En çok kullanılanı üste al:** "Seç" ile kaç kez kullanıldıklarına (`use_count`, `/api/templates/use`) göre dizer. Sayım bu özellik eklendiğinde (2026-11-21) başladı.
- **Yeni şablonlar** listenin sonuna eklenir.
- **İlk sıra:** Eski alfabetik düzendir.

Demo modunda Trendyol'da iki örnek soru vardır; cevap hiçbir yere gönderilmez.

API bilgisi girilmemiş pazaryerinde filtrede "Bağlı değil" yazar. Örnek veri gösterilmez.

## İadeler

Trendyol, Hepsiburada, n11, İdefix ve Pazarama iade talepleri tek listede (`GET /api/claims`). Sekmeler: **Onay bekleyen** (ürün size ulaştı, süre doluyor), **Yolda** (talep açıldı, ürün gelmedi), **İtirazda** (reddettiniz ya da pazaryeri inceliyor) ve **Sonuçlanan** (son 60 gün). Menüdeki sayı onay bekleyen talep sayısıdır; otomatik kabule 12 saatten az kalan varsa kırmızıdır ve yeni onay bekleyen iade Windows bildirimi verir.

- **Trendyol:** Her 5 dakikada son 3 saatte değişen talepler, saatte bir açık durumların tamamı ve son 28 günde değişenler çekilir (`getClaims`, sayfa 200). Onay `PUT .../claims/{id}/items/approve`, ret `POST .../claims/{id}/issue` ile dosyalı (multipart `files`) gider. Yalnızca "WaitingInAction" durumunda işlem yapılır; 48 saatte otomatik kabul olur. Ret sebepleri Trendyol'dan alınır; 1651, 451 ve 2101 dışındaki sebeplerde dosya zorunludur. Dosya başına 5 MB, en fazla 5 dosya (panel sınırı); jpg, jpeg, png, pdf, tif, tiff, doc, docx, mp4, mov. Açıklama en fazla 500 karakter. Trendyol müşterinin iade fotoğraflarını API'de vermiyor.
- **Hepsiburada:** Her çekimde açık durum listeleri (NewRequest, AwaitingAction, AwaitingPreApproval, InDispute), saatte bir son 30 günün tüm talepleri. Müşteri fotoğrafları (`Reports`) panelde görünür. Onay `POST /claims/number/{n}/accept`, ret `POST /claims/number/{n}/reject` (sebep kodu ve açıklama, en az 5 karakter). Hepsiburada retle görseli yalnızca internet adresi olarak kabul ettiği için panelden fotoğraf gönderilmez. Yeni ürün, değişim ve eksik fatura talepleri Hepsiburada panelinden yanıtlanır. Talepte ürün adı gelmez; aynı stok kodlu siparişten bulunur, bulunamazsa stok kodu yazar.
- **n11:** SOAP `ReturnService` (sayfa 20, sabit). Bekleyenler (REQUESTED, APPROVAL_WAITING, PENDING, PENDED) her çekimde, son 90 günün tümü saatte bir. Kalan süre n11'in `approvalRemainingTime` alanından ("1 Gün 3 Saat"). Stok kodu gelmez, aynı siparişin kaleminden bulunur. Ret açıklaması zorunlu; reddedilen ürün n11 kampanya koduyla geri gönderilir (`returnShipmentType=CAMPAIGN`), "İade ürün mağazaya ulaşmadı" sebebinde geri gönderim yok. Ret görseli yalnızca URL olduğu için panelden gönderilmez; tur sebepleri (23-25) listede gösterilmez.
- **İdefix:** `claim-list` sayfalı (`page`, `limit`); hızlı çekim `lastUpdatedAt` ile son 3 saati, tam çekim hepsini ister. Yalnızca `waiting_vendor_approve` durumunda onay (`claim-approve`) ve ret (`claim-decline-request`, sebep kodu ve açıklama). Müşteri fotoğrafı `claimImages` alanından. Ret görseli URL olduğu için gönderilmez.
- **Pazarama:** `getRefund` son bir yıl (tarihsiz istek hata veriyor), onay/ret `updateRefund` (statü 2/3, ret sebebi `RefundRejectType` 1-12). Retle açıklama ve dosya gitmez. Pazarama hata durumunda da 200 döndüğü için `success: false` yanıtı hata sayılır.
- Koçtaş'ta Mirakl iade modülü kapalı, PttAVM'nin iade servisi yok.

Onay ve ret geri alınamaz: panelde ikinci bir onaydan sonra tek deneme olarak gider (`POST /api/claims/approve`, `/api/claims/reject`) ve `claim_actions` tablosuna kaydedilir. Başarılı ya da sonucu belirsiz işlemden sonra aynı kaleme 30 dakika içinde ikinci işlem gönderilmez. Pazaryeri reddederse açıklaması ekranda gösterilir.

## İlk gerçek bağlantıdan sonra kontrol edin

Aşağıdakiler dokümanda net değildir ve gerçek pazaryeri API'leriyle henüz denenmedi:

1. **Son tarih saati:** Birkaç siparişin saatini satıcı paneliyle karşılaştırın. Fark varsa `.env` içinde `TRENDYOL_DEADLINE_SHIFT_HOURS` veya `N11_DEADLINE_SHIFT_HOURS` ile düzeltin.
2. **Hepsiburada stok kodu:** Paketlenecekler listesi belgede yalnızca HBSKU veriyor. Ürünler `HB:` önekiyle görünürse panelden ana koda bağlayın.
3. **Hepsiburada erişimi:** Kendi yazılımı için Hepsiburada önce test, testler tamamlanınca canlı bilgileri veriyor. Merchant panel, Yardım Merkezi, Talepler bölümünden "API ENTEGRASYON - API Entegratör Yetkilendirme İşlemleri" talebi açılır. Kullanıcı panelde "Aktif" olmadan ve 2 saate kadar süren yetki devreye girmeden bağlantı testi reddedilebilir. Kimlik doğrulama Basic Auth ve User-Agent başlığıyla yapılır.
4. **Hepsiburada paket yanıtı:** Örnek yanıt görülemedi, alan adları belgeye ve üçüncü taraf kaynaklara göre yazıldı.
5. **n11 başlık adları:** Doküman `appKey` ve `appSecret` adlarını kesin başlık adı olarak vermiyor.
6. **Trendyol `Verified` statüsü:** Anlamı belgede açık değil. Panelde "Tanınmayan" olarak görünür.
7. **28 günlük sınır:** Son 28 gün çekilir. Daha eski açık siparişler güncellenmez ve uyarıyla kalır. Koçtaş'ta eski açık siparişler ayrıca sorgulanır.
8. **İdefix adet alanı:** Doküman örneğinde adet alanı yok. Her kalem bir adet sayılır; bir siparişin adedini panelle karşılaştırın. `merchantSku` ve `lastShipmentDate` alanlarının anlamı da belgede açıklanmamış.
9. **Pazarama token yanıtı:** Örnek yanıt belgede görsel olduğu için okunamadı. Token alanı iki olası biçimde aranıyor, Bearer ile gönderiliyor.
10. **Koçtaş anahtarı:** Yetkilendirme biçimi belgede yazmıyor; anahtar `Authorization` başlığında öneksiz gönderiliyor. Sipariş ayrıntıları Mirakl'ın genel belgesinden alındı, Koçtaş'a özel ayar farkı olabilir.
11. **PttAVM stok kodu ve son tarih:** Stok kodu sipariş düzeyinde geliyor. Çok ürünlü siparişlerde barkod kullanılır; aynı ürün iki farklı kodla görünürse panelden birleştirin. Servis son kargo tarihi vermiyor (üründeki `tahminiKargoSuresi` de boş); son tarih sipariş tarihinden sonraki 3. iş gününün sonu olarak hesaplanır, hafta sonu sayılmaz, resmî tatiller bilinmez. Kargo barkodu oluşan sipariş ("Gönderime hazır") servis tarafından hemen `gonderilmis` olarak verilir ve gerçekten kargoya verilenden ayırt edilemez. Sipariş arama, sipariş detay ve kargo bilgi listesi (`cargo-infos`) bütün `gonderilmis` siparişlerde aynı bilgiyi veriyor (2026-11-23). Bu yüzden `gonderilmis` kapanmış sayılır: panelde yalnızca `kargo_yapilmasi_bekleniyor` (satıcı panelinde "Hazırlık aşamasında") görünür, "Gönderime hazır" siparişler görünmez. Arada İşlemde sayıldığında panel 43 gösterdi (satıcı paneli: 20 + 6). `onay_surecinde` statüsünün anlamı belgede açıklanmamış, Onay bekliyor sayılır.

## Statü eşlemesi

| Pazaryeri | Onay bekliyor | İşlemde | Beklemede (listeye girmez) |
|---|---|---|---|
| Trendyol | Created, ReadyToShip | Picking, Invoiced | Awaiting |
| Hepsiburada | Open, Unpacked | Açık paket | PaymentAwaiting |
| n11 | Created | Picking | |
| İdefix | shipment_ready | shipment_picking, shipment_invoiced | created |
| Pazarama | 3 | 12 | 18 (iptal süreci) |
| Koçtaş | WAITING_ACCEPTANCE | SHIPPING | STAGING, WAITING_DEBIT, WAITING_DEBIT_PAYMENT |
| PttAVM | kargo_yapilmasi_bekleniyor, onay_surecinde | Karşılığı yok | havale_onayi_bekleniyor |

Kurallar her pazaryerinin iki mağazası için aynıdır. Tanınmayan statüler gizlenmez, "Tanınmayan" sekmesinde görünür ve toplama adedine eklenmez. Kurallar `server/domain.ts` dosyasındadır.

## Geliştirme

```bash
npm test
```

```bash
npm run typecheck
```

Veriler `data/` klasöründedir. Siparişlerde müşteri adı ve kargo firması veritabanına şifrelenmeden yazılır, bu yüzden `data/` klasörünü paylaşmayın. Adres, telefon ve T.C. numarası yazılmaz. Sorularda müşteri adı da tutulmaz. PttAVM yanıtında kargo firması olmadığı için bu sütun orada boş kalır. Loglar JSON biçiminde konsola yazılır, sağlık kontrolü `/healthz` adresindedir. Arayüz tasarım kuralları için `.claude/skills/ui-ux-pro-max` kullanıldı.
