# Remaks E-Ticaret: İş Akışı

Sırayla ilerlenir, her adım bitince bir sonrakine geçilir. Yeni istekler "Sıradakiler" listesine eklenir.

## Tamamlananlar

| Adım | İçerik |
|---|---|
| Site ve panel temeli | Vitrin, kategori, filtre, arama, ürün sayfası, ürün yönetimi |
| Ürün yapısı ve tasarım | Demonte mobilya kategorileri, açılan dolap tasarımı |
| Ödeme akışı | Sepet, ödeme sayfası, sipariş, stok/üretim ayrımı, kargo ücreti, test ödeme sağlayıcısı |
| Kampanya ve kupon | Otomatik kampanya, kupon, birleşme kuralları, toplu kod, müşteriye özel kod |
| Kullanıcı girişi | Üyelik, giriş, şifre yenileme, adresler, siparişlerim, sana özel kuponlar |
| Sipariş yönetimi | Sipariş listesi, durum akışı, kargo takip, iptal, müşteri listesi |

## Müşteri grubu ve influencer

**Müşteri grubu:** Panelde grup açılır, üyeler e-postayla eklenir. Kampanya formunda grup seçilirse indirim yalnızca üyelere uygulanır ve herkese açık kampanya listesinde görünmez. Kampanyası olan grup silinemez.

**Influencer:** Hesap açılır, kupon kodu bağlanır. Komisyon kargosuz ve iade düşülmüş tutardan, sipariş anındaki oranla hesaplanır. Teslimden 14 gün sonra kesinleşir. Ödeme kaydı parayı göndermez, yalnızca kaydeder ve kesinleşen bakiyeyi aşamaz. Influencer gizli bağlantıyla kendi rakamlarını görür, müşteri bilgisi görmez.

## Kampanya kurgusu

**İndirim türleri:** yüzde, sabit tutar, X al Y öde, ücretsiz kargo.

**Koşullar:** asgari sepet, asgari adet, azami indirim, kategori veya ürün kapsamı, indirimli ürünleri hariç tutma, başlangıç ve bitiş tarihi.

**Kupon koşulları:** toplam kullanım, müşteri başına kullanım, yalnızca ilk sipariş, yalnızca belirli müşteri.

**İndirimler birleşirken:**
- Kupon yoksa: birleşebilen kampanyaların toplamı ile tek başına kampanyalardan müşteri için en avantajlısı uygulanır.
- Birleşebilen kupon: birleşebilen kampanyaların üstüne eklenir.
- Birleşemeyen kupon: tek başına uygulanır. Sepetteki kampanyalar daha avantajlıysa kupon kullanılmaz, müşteriye nedeni söylenir.

| Panel iyileştirmeleri | Zengin gösterge, sipariş ekranı, ürün görseli yükleme, kupon kodu alanı, kampanya düzenleme |
| Giriş ekranı karakteri | E-postaya eğilen, şifrede gözlerini kapatan dolap |
| Ürünler ekranı | Satırdan fiyat, stok ve termin; sekmeler ve filtreler |
| Toplu ürün işlemleri | Seçili satırlarda fiyat, stok, süre, durum; Excel indirme ve önizlemeli yükleme |
| İade yönetimi | Müşteri talebi, onay/ret, teslim alma, stoğa ekleme, para iadesi kaydı |

## Sıradakiler

Trendyol, Hepsiburada ve altyapılarla karşılaştırma ve önerilen sıra: [PANEL-KARSILASTIRMA.md](PANEL-KARSILASTIRMA.md)

- [x] iyzico Ödeme Formu kodu: `src/lib/payments/iyzico.ts` (sahte sunucuyla test edildi)
- [ ] iyzico sandbox denemesi: anahtarlar `.env.local` dosyasına eklenince yapılacak
- [ ] iyzico panelinde webhook adresi: `https://ALAN-ADI/api/odeme/webhook/iyzico`
- [ ] Basit Kargo: `.env.local` içine `BASITKARGO_TOKEN` ve rastgele `BASITKARGO_WEBHOOK_KEY` (24+ karakter) yaz.
- [ ] Basit Kargo paneli > Ayarlar > Webhook: `https://ALAN-ADI/api/kargo/basitkargo?anahtar=<BASITKARGO_WEBHOOK_KEY>`, "Durum değişikliği" ve "Kargo hareketi" seçili.
- [ ] Ürünlerin koli ölçüleri (en, boy, yükseklik, ağırlık) panelde dolu olmalı: barkod fiyatı ve desi bunlardan hesaplanır.
- [ ] `npm run jobs` zamanlanmış görev olarak çalışmalı (açık kargoları yarım saatte bir günceller).
- [ ] iyzico'ya sorulacak: T.C. kimlik numarası toplamadan sabit değer göndermek uygun mu?
- [ ] Gerçek e-posta: kod hazır, `SMTP_URL` ve `MAIL_FROM` yazılınca çalışır
- [ ] Excel'den ürün aktarımı ve ürün fotoğrafları
- [ ] Gerçek kargo tarifesi: panelde Ayarlar > Kargo ücretleri, şu an örnek değerler var
- [ ] Taksit oranları: panelde Ayarlar > Taksit tablosu, iyzico sözleşmesine göre girilecek
- [ ] Havale hesabı ve kargo takip bağlantıları: panelde Ayarlar
- [ ] BirFatura API'si: şu an fatura numarası panelden girilir
- [ ] Kargo firması API'si: şu an takip numarası panelden girilir

## Yayından önce mutlaka

- [ ] iyzico canlı anahtarları ve `IYZICO_BASE_URL=https://api.iyzipay.com` tanımlı, `APP_URL` https
- [ ] Küçük tutarlı gerçek ödeme denenmiş
- [ ] Panelden iyzico iadesi sandbox'ta denenmiş
- [ ] `SMTP_URL` ve `MAIL_FROM` tanımlı, gerçek bir e-posta denenmiş (şifre yenileme buna bağlı)
- [ ] Yasal metinler tamamlanmış: `src/app/(store)/yasal/[slug]/page.tsx` şu an taslak
- [ ] Site `npm run build` sonra `npm start` ile açılıyor (`Baslat.bat` / `npm run dev` değil). Ortamda `NODE_ENV=production` ve `PAYMENT_PROVIDER=iyzico` var; test ödeme sayfası `/odeme/test` 404 veriyor
- [ ] Sunucu önündeki nginx gerçek adresi yazıyor: `proxy_set_header X-Real-IP $remote_addr;` ve `proxy_set_header X-Forwarded-For $remote_addr;`. Giriş kilidi, kupon/çark sınırı ve sayaç adresi buradan okur; istemci bunu taklit edememeli
- [ ] nginx yalnızca kendi alan adına gelen istekleri siteye iletiyor (`server_name` dışındaki Host'lar reddediliyor) ve http'yi https'e yönlendiriyor
- [ ] Zamanlayıcı kurulmuş: 15 dakikada bir `POST /api/gorevler`, başlık `Authorization: Bearer CRON_SECRET`. Süresi dolan sipariş, fiyat alarmı, sepet hatırlatması ve e-posta kuyruğu buna bağlı
- [ ] Panel şifresi ve anahtarlar yayın ortamı için yeniden üretilmiş
- [ ] Uygulama bildirimi anahtarları (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`) yayın ortamına geliştirmedekiyle aynı taşınmış (değişirse eski bildirim abonelikleri çalışmaz); `VAPID_SUBJECT` https alan adı. Bildirim ve "uygulamayı yükle" yalnızca https'te çalışır
- [ ] Ürünlere kurulum süresi/kişi ve video eklenmiş, kolilere "Kurulum etiketi" (QR) yapıştırılmış; QR, `APP_URL` adresini kullandığı için etiketler yayın adresiyle basılmış

## Geliştirme komutları

```bash
npm run dev
```

```bash
npm test
```

```bash
npm run test:db
```

`test:db` ayrı bir test veritabanında (remaks_test) çalışır: örnek ürünleri oraya yükler, sitenin verisine dokunmaz. Sitede örnek veri yoktur; ürünler panelden veya Excel ile eklenir.
