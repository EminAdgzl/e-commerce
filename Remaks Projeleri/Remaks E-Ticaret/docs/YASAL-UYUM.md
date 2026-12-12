# Remaks E-Ticaret: Yasal Uyum Listesi

Durum tarihi: 6 Kasım 2026. Bu belge hukuki veya mali görüş değil, yazılım gereksinim listesidir. Yayından önce avukat ve mali müşavir onayı gerekir.

**Kaynak durumu**

- **İkincil kaynak:** Hukuk bürosu, haber veya sektör kaynağında bulundu; resmi metinle henüz karşılaştırılmadı.
- **Doğrulanacak:** Kaynaklar çelişiyor, tek kaynağa dayanıyor veya araştırmada doğrulanamadı.

## 1. Önce netleştirilecek 5 konu

| # | Konu | Neden önemli | Kim |
|---|---|---|---|
| 1 | Cayma durumunda iade kargosu kime ait? | Mobilyada koli başına ciddi maliyet; fiyatlamayı değiştirir | Avukat |
| 2 | "Stokta yoksa üretilen" ürünlerde cayma hakkı | Yanlış uygulanırsa tüketici hakkı ihlali olur | Avukat |
| 3 | E-fatura mükellefiyeti | 2025 cirosu eşiği aştıysa geçiş tarihi geçmiş olabilir | Mali müşavir |
| 4 | İndirim öncesi fiyat: 10 gün mü, 30 gün mü? | Her kampanya sayfasını etkiler | Avukat |
| 5 | Danıştay'ın cayma hakkı kararları iddiası | Doğruysa istisna kuralları değişmiş olabilir | Avukat |

## 2. Ayrıntılar

### Cayma hakkı ve iade
- **İade masrafı (ikincil kaynak):** 24 Mayıs 2025 değişikliğine göre 1 Ocak 2026'dan itibaren cayma durumunda iade masrafı tüketiciye yüklenemiyor. Yazılım kargo bedelini müşteriye iade kesintisi olarak yansıtmayacak.
- **Ön bilgilendirme (ikincil kaynak):** Aynı değişiklikle iade süreçleri ve ön bilgilendirme formu güncellenmeli; metinlerde arabuluculuk bilgisi yer almalı.
- **Kişiye özel üretim istisnası (ikincil kaynak):** Yönetmelik m.15/1-b, tüketicinin isteği veya kişisel ihtiyacına göre hazırlanan malları kapsar; tüketicinin seçtiği ölçüde yapılan mobilya örnek gösteriliyor.
- **Değerlendirme (doğrulanacak):** Stok bittiği için üretilen standart katalog ürünü, sırf sipariş sonrası üretildi diye bu istisnaya girmeyebilir. Katalogdan kumaş seçimi de belirsizdir. Kaynaklar bunu kesinleştirmiyor.
- **Yazılım kararı:** Varsayılan olarak her ürün cayma hakkına tabidir. İstisna yalnızca gerçekten özel siparişlerde (örneğin özel ölçü) elle işaretlenir ve müşteriye siparişten önce gösterilir. Bu, işletme lehine değil, güvenli taraftaki seçimdir.
- **Danıştay iddiası (doğrulanacak):** Tek ve ayrıntısız bir haber, e-ticarette cayma hakkını kısıtlayan bazı hükümlerin artık geçersiz olduğunu öne sürüyor. Karar ve kapsam belirsiz; buna göre işlem yapılmadı.
- **Süreler (genel bilgi, doğrulanacak):** 14 günlük cayma süresi, cayma bildiriminden sonra 14 gün içinde bedel iadesi, en geç 30 gün teslimat. Üretilen ürünler için 30 gün sınırı özellikle önemli.

### Fiyat ve indirim
- **Reklam tarafı (ikincil kaynak):** 1 Temmuz 2026 tarihli, 33297 sayılı Resmî Gazete'de yayımlanan değişiklikle, 1 Ağustos 2026'dan itibaren indirimli satış reklamlarında önceki fiyat olarak son 10 gündeki en düşük fiyat gösterilecek.
- **Etiket tarafı (doğrulanacak):** Fiyat Etiketi Yönetmeliği'nin 2022 değişikliğinde 30 günlük ölçüt vardı. Hâlâ geçerli olup olmadığı ve iki kuralın site sayfalarına nasıl uygulanacağı netleştirilmeli.
- **Yazılım kararı:** Fiyat geçmişi ilk günden tutulur, gün sayısı panelden ayarlanır. Önceki fiyat elle girilemez, geçmişten hesaplanır. Fiyat geçmişi aynı zamanda ispat kaydıdır.

### Fatura
- **E-fatura eşiği (ikincil kaynak, iki sektör kaynağı):** Kendi sitesinden satış yapanlar için 500.000 TL brüt satış hasılatı. 2025 cirosu için geçiş tarihi 1 Temmuz 2026, 2026 cirosu için 1 Temmuz 2027.
- **Doğrulanacak:** Eşiğin yalnızca e-ticaret cirosuna mı toplam ciroya mı uygulandığı; yeni başlayan e-ticaret faaliyetinin durumu.
- **E-arşiv (doğrulanacak):** Alıcı e-fatura mükellefi değilse e-arşiv düzenlenir. Tutar sınırları ve şirket türüne göre istisnalar için kaynaklar çelişiyor.
- **Mevcut durum:** Pazaryeri satışları pazaryerlerinin sistemlerinden, gerektiğinde diğer faturalar BirFatura'dan kesiliyor (ad teyit edilecek).
- **Değişecek nokta:** Pazaryeri sistemleri kendi sitedeki satışları kapsamaz. Sitede her sipariş için fatura kesilmesi gerekir; "gerektiğinde" yöntemi yeterli olmaz.
- **Yazılım kararı:** Site siparişlerinin faturası BirFatura üzerinden kesilir: önce elle, Aşama 5'ten sonra API ile. Şirket ve bireysel fatura bilgileri ödeme adımında alınır. Fatura numarası siparişe kaydedilir.
- **Mali müşavire sorulacak:** Şirketin e-fatura mükellefi olup olmadığı; pazaryeri cirosunun 500.000 TL eşiğine dahil olup olmadığı.

### ETBİS
- **Kayıt (ikincil kaynak):** Kendi sitesinde satış yapanlar için zorunlu; faaliyete başlamadan önce `etbis.ticaret.gov.tr` üzerinden yapılır. Bildirimler için 30 günlük süre belirtiliyor.
- **Doğrulanacak:** Güncel ceza tutarları (kaynaklar çelişiyor). 6563 sayılı Kanun'un lisans eşiklerinin Remaks'ı etkileyip etkilemediği araştırmada doğrulanamadı.

### KVKK
- **Sipariş verisi (ikincil kaynak):** Sözleşmenin ifası dayanağıyla işlenir, açık rıza aranmaz. Pazarlama için ayrı açık rıza gerekir.
- **Çerezler (ikincil kaynak):** Zorunlu çerezler dışındakiler için onay mekanizması. Analitik ve pazarlama çerezleri onaydan önce çalışmaz.
- **Yurt dışı aktarım (ikincil kaynak):** 2024 sonrası rejim yeterlilik kararı, standart sözleşme, BCR veya sınırlı istisnalardan oluşuyor. Standart sözleşmenin Kurul'a bildirim süresi 5 iş günü olarak geçiyor, resmi metinle doğrulanacak.
- **Yazılım kararı:** Müşteri verisi Türkiye'deki sunucuda tutulur. Yurt dışı servisler (e-posta, analitik, reklam pikselleri) tek tek listelenip değerlendirilir. Ürün görselleri kişisel veri içermediğinden CDN'de tutulabilir.
- **Ek (genel bilgi, doğrulanacak):** Aydınlatma metni, ilgili kişi başvuru kanalı, saklama-imha politikası, VERBİS muafiyet kontrolü.

### Ticari elektronik ileti (İYS)
- **Doğrulanacak:** Araştırmada birincil kaynak bulunamadı. Genel bilgiye göre pazarlama SMS/e-postası için önceden onay ve İYS kaydı gerekir; sipariş bilgilendirmeleri bu kapsamda değildir.
- **Yazılım kararı:** Pazarlama izni varsayılan olarak işaretsiz gelir, kanal bazında ve zaman damgasıyla kaydedilir. Sipariş iletileri ile pazarlama iletileri ayrı altyapıdan gider.

### Garanti ve satış sonrası
- **Doğrulanacak:** Mobilya için garanti belgesi, kullanım ömrü ve satış sonrası hizmet yükümlülükleri araştırılmadı; ayrıca kontrol edilecek.

## 3. Yazılımda yapılacaklar

- [ ] Yasal metinler sürümlü tutulur; her siparişte onaylanan sürüm kaydedilir
- [ ] Ön bilgilendirme ve mesafeli satış metni sipariş verilerinden otomatik doldurulur, e-postayla gönderilir
- [ ] Ödeme adımında toplam tutar açıkça gösterilir, ödeme yükümlülüğü belirten onay butonu bulunur
- [ ] Sipariş öncesi teslim süresi ürün bazında gösterilir
- [ ] Hesapta cayma talebi formu, üyeliksiz sipariş için bağlantılı form
- [ ] İade kargo bedeli müşteriden kesilmez, iade tutarı ve tarihi kaydedilir
- [ ] Cayma istisnası olan ürünlerde sipariş öncesi açık uyarı
- [ ] Altbilgide unvan, MERSİS, adres, telefon, e-posta, ETBİS bilgisi
- [ ] Çerez onay paneli ve onay kaydı
- [ ] Fiyat geçmişi ve hesaplanan indirim gösterimi
- [ ] Pazarlama izinlerinin zaman damgalı kaydı

## 4. Remaks'ın yapacakları

- [ ] Avukatla 1. bölümdeki 1, 2, 4 ve 5. konuları netleştirmek
- [ ] Mali müşavirle e-fatura durumunu netleştirmek (acil, tarih geçmiş olabilir)
- [ ] ETBİS kaydı (yayından önce)
- [ ] İYS kaydı (pazarlama iletisi göndermeden önce)
- [ ] Yasal metin taslaklarının avukat onayı (taslaklar Aşama 4'te hazırlanacak)

## 5. Kaynaklar

**Cayma ve mesafeli satış**
- [Mesafeli Sözleşmeler Yönetmeliğinde Değişiklik (yürürlük 1/1/2026)](https://www.mevzuat.net/demo/tuketici/mesafeli_sozlesmeler_ynt20250524.aspx)
- [Turkish Law Blog: iade masrafları](https://turkishlawblog.com/insights/detail/mesafeli-sozlesmeler-yonetmeliginde-degisiklik-cayma-hakkinda-iade-masraflari-artik-tuketicilere-yuklenemeyecek)
- [KK Hukuk bilgi notu](https://www.kkhukuk.com/wp-content/uploads/2025/06/Mesafeli-Sozlesmeler-Hakkinda-Yonetmelik-Degisikligi-Bilgi-Notu.pdf)
- [Cayma hakkı istisnaları](https://hukukcularevi.com/mesafeli-sozlesme-cayma-hakki-istisnalari/)
- [Danıştay iddiasını içeren haber (doğrulanmadı)](https://www.srthaber.com/2026/09/mesafeli-sozlesmelerde-cayma-hakkinda-onemli-degisiklikler/)

**Fiyat ve indirim**
- [Son 10 gün kuralı](https://www.istiklal.com.tr/ekonomi/indirimli-satislarda-yeni-kural-1-agustosta-zorunlu-olacak-1100500h)
- [Bakanlık: 10 günlük fiyat kuralı](https://www.24saatgazetesi.com/ticaret-bakanligi-indirim-reklamlarinda-10-gunluk-fiyat-kurali-uygulanacak)
- [Fiyat Etiketi Yönetmeliği değişikliği, 2022](https://www.alomaliye.com/2022/02/18/fiyat-etiketi-yonetmeliginde-degisiklik-18-02-2022/)

**Fatura**
- [Paraşüt: e-fatura ve e-arşiv zorunluluğu](https://www.parasut.com/blog/e-fatura-ve-e-arsiv-zorunlulugu)
- [Müşavirler Kulübü: 2026 ciro limitleri](https://musavirlerkulubu.com.tr/makale/e-fatura-zorunluluk-siniri-2026-ciro-limitleri-sektor-ayrimlari-ve-gecis-sureci)
- [BirFatura API entegrasyonu](https://birfatura.com/birfatura-api-entegrasyonu/)

**ETBİS**
- [ETBİS kayıt zorunluluğu 2026](https://halilbakirci.av.tr/etbis-kayit-zorunlulugu-kimler-kaydolmak-zorunda-2026/)
- [ETBİS kaydı ve bildirim süreleri](https://ornekfirma.com.tr/e-ticaret/yasal-yukumlulukler/etbis-kaydi)

**KVKK**
- [E-ticaret KVKK rehberi 2026](https://www.ffkpartnerhukuk.com.tr/e-ticaret-kvkk-rehberi-2026-e-ticaret-siteleri-icin-kvkk-uyum-sureci/)
- [Yurt dışı veri aktarımı (m.9)](https://bilalalyar.av.tr/kvkk-uluslararasi-veri-aktarimi/)
- [Standart sözleşme bildirim yükümlülüğü](https://www.cottgroup.com/en/blog/item/standart-sozlesme-bildirim-yukumlulugu-ve-yaptirimlari)
