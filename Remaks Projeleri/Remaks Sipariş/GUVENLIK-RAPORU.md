# Güvenlik Raporu — Remaks Sipariş Paneli (17 Kasım 2026)

Cloudflare'ın açık kaynak güvenlik tarama yöntemiyle (`security-audit` skill, `.claude/skills/security-audit`) panelin kaynak kodu tarandı, bulunan her şüphe ayrı bir kontrolcüye çürütmesi için verildi, ardından düzeltmeler yapıldı.

**Taramanın sınırları:** Yalnızca kod okundu. API anahtar dosyası, veritabanı, `.env` ve Excel dosyaları açılmadı; pazaryerlerine ve çalışan panele istek gönderilmedi. `quick` (hızlı) profil kullanıldı, yani kısmi bir taramadır. Yöntem, bir açığı "kanıtlanmış" saymak için kodun yalıtılmış bir ortamda çalıştırılmasını şart koşuyor; bu bilgisayarda öyle bir ortam olmadığından şüpheler "doğrulanmalı" olarak kaldı. Düzeltmeler yine de yapıldı ve testlerle doğrulandı.

Taramanın tüm dosyaları (İngilizce kayıtlar, kapsam defteri): `C:\Users\Administrator\security-audit-skill\remaks-siparis\run-1\`

## Genel durum

Temel sağlam: şifreler scrypt ile saklanıyor, oturum anahtarları güçlü ve veritabanında özet olarak duruyor, sayfa yetkileri sunucuda zorlanıyor, bütün veritabanı sorguları güvenli (parametreli), API anahtarları tarayıcıya hiç gönderilmiyor ve kayıtlara yazılmıyor, başka sitelerden panele istek atılamıyor, pazaryerinden gelen yazılar ekranda kod olarak çalışamıyor, Excel'e yazılanlar formül olarak çalışmıyor.

Asıl risk **sunucuya geçişle** ortaya çıkıyordu.

## Bulunan şüpheler ve yapılanlar

| # | Şüphe | Ne olabilirdi | Yapılan |
|---|---|---|---|
| 1 | Panel ağa açılınca bağlantı şifresiz (HTTP) | Aynı ağdaki biri API anahtarlarını, panel parolasını ve 30 günlük oturum çerezini okuyabilirdi | Panel artık ağa **yalnızca HTTPS ile** açılıyor (kendi sertifikası ya da önde HTTPS ara sunucusu + `PANEL_ADRESI`); aksi halde başlamıyor. HTTPS'te oturum çerezi yalnızca şifreli bağlantıda gidiyor, tarayıcıya bir yıl HTTPS zorunluluğu bildiriliyor. |
| 2 | Girişte hatalı kullanıcı adları sınırsız birikiyordu; kilit büyük-küçük harfle aşılabiliyordu | Belleği şişirme, şifre tahmininde kilidin etrafından dolaşma | Kilit artık hesaba bağlı; uzun adlar işlenmiyor; kayıtlar 15 dk sonra siliniyor ve en fazla 2000 tutuluyor; aynı anda en fazla 8 şifre kontrolü yapılıyor; kendi şifresini değiştirmede de kilit var; kurulum bittiyse kurulum isteği anında reddediliyor. |
| 3 | İade reddinde 36 MB'lık istekler için toplam sınır yoktu | Aynı anda çok sayıda büyük istekle panelin belleği dolup kapanabilirdi | Büyük gövdeler için toplam bellek payı (≈72 MB); dolarsa "biraz sonra tekrar deneyin". Bildirilen boyut sınırı aşıyorsa hiç okunmuyor. Yarım kalan istekler 2 dakikada kesiliyor. |
| 4 | Windows'a özgü aygıt adları (`/CON`, `/NUL`) | Kontrolcüye göre büyük olasılıkla zararsız, ama kod garanti etmiyordu | Bu adlar ve `:` içeren yollar hiç açılmıyor; yalnızca gerçek dosyalar okunuyor. |
| 5 | Aynı soruya iki kişi aynı anda cevap verebiliyordu; senkron cevaplanmış soruyu geri "bekliyor" yapabiliyordu | Müşteriye iki cevap yayınlanması | Soru başına kilit; cevaptan önce başlamış bir senkron artık cevaplanmış soruyu geri açmıyor. Cevaplayan kullanıcı kayda yazılıyor. |
| 6 | İade reddi, sebep listesini beklerken başka biri onaylarsa yine gönderiliyordu | Aynı iadeye hem onay hem ret gitmesi | Gönderimden hemen önce talebin hâlâ beklediği ve yakın zamanda işlem yapılmadığı yeniden kontrol ediliyor. |
| 7 | Demo modu canlı API anahtar dosyasına yazabiliyordu, `.env`'deki ağ ayarını kullanıyordu | Sunucuda demo açılırsa biri demo yöneticisi olup gerçek anahtarları değiştirebilirdi | Demo modu artık her zaman yalnızca o bilgisayardan açılıyor. |

## Ek güçlendirmeler

- Panel başka bir sitenin içine gömülemiyor (X-Frame-Options, CSP frame-ancestors); tarayıcı dosya türü tahmin etmiyor; adres başka sitelere gönderilmiyor.
- Panel parolası karşılaştırması parolanın uzunluğunu zamanlamayla ele vermiyor.
- Bozuk bir oturum çerezi artık her isteği hataya düşürmüyor.
- Arka plandaki bir pazaryeri çekiminde yakalanmamış hata paneli kapatmıyor, kayda yazılıyor.
- `Baslat.bat`: panel hatayla durursa 15 saniye sonra kendiliğinden yeniden başlıyor; ilk kurulumda `npm ci` (kilitli paket sürümleri) kullanılıyor.
- `GET /api/claims` yanıtındaki gereksiz hata kaydı düzeltildi.
- `.gitignore` Excel dosyalarını kapsıyor.

## Sizin yapmanız gerekenler (sunucuya geçerken)

1. Sunucuda paneli `HOST=127.0.0.1` ile çalıştırıp önüne HTTPS ara sunucusu koyun (Caddy en kolayı; Cloudflare Tunnel port açmadan çalışır). `.env` örneği README'de "Sunucuya taşıma ve ağa açma" bölümünde.
2. `PANEL_PASSWORD` için uzun, tahmin edilemez bir parola seçin; yalnızca panel kullanıcılarına verin.
3. `data/` klasörüne (API anahtarları, veritabanı, yedekler) yalnızca paneli çalıştıran Windows hesabı erişebilsin.
4. Paneli Windows hizmeti olarak (ör. NSSM) çalıştırın; bilgisayar yeniden başlayınca ve panel durunca kendiliğinden açılır.
5. İnternet bağlantısı olan bir bilgisayarda bir kez `npm audit --omit=dev` çalıştırın (paket açıkları; tarama çevrimdışı olduğu için yapılmadı).

## Sonraki taramaya kalanlar

Hızlı profil 4 alanı taramadı: panel parolasına kaba kuvvet denemesi, arka plan senkronlarındaki hata sonrası tekrar döngüsü, giriş mesajlarından bilgi sızması (kapalı hesapta doğru şifre mesajı) ve `/api/claims/reasons` isteğinin her seferinde pazaryerine gitmesi. Sunucuya geçtikten sonra `standard` profille ikinci bir tarama önerilir.
