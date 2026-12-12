---
name: remaks-trendyol-kargo
description: "Trendyol kargo firması değiştirme: servis, kodlar, canlı bulgular (5 dk kilit retten sonra da), logolar, panel içi uyarılar"
metadata:
  node_type: memory
  type: project
  originSessionId: bdd5751f-0422-45ef-b589-32dd5746cc91
  modified: 2026-11-16T05:36:12.778Z
---

2026-11-14: Siparişler ekranında "Trendyol kargo değiştir" (yalnızca Trendyol Remaks/Modaks; kullanıcı yalnız Trendyol istedi). Seçerek ya da toplu; hata sebebi satırda görünmeli. İlk sürümü kullanıcı "çok sığ" buldu; ikinci sürümde: firma logoları (web/public/cargo, firmaların kendi sitelerinden; Ceva/Horoz harfli rozet), firma kartları, panel içi seçim penceresi, doğrulama (kabulden sonra listede yeni firma görülünce "Değişti"), 5 dk kilit, Shift ile aralık seçme, son işlemler kaydı.

Kullanıcı tarayıcının confirm/alert pencerelerini istemiyor: panelin her yerinde `useFeedback()` (web/src/feedback.tsx) ile sağ altta küçük bildirim ve panel içi onay penceresi kullanılır.

Servis: PUT `.../order/sellers/{sellerId}/shipment-packages/{packageId}/cargo-providers`, gövde `{"cargoProvider":"ARASMP"}`. Kodlar: TEXMP, ARASMP, YKMP, SURATMP, DHLECOMMP, PTTMP, KOLAYGELSINMP, CEVAMP, HOROZMP. developers.trendyol.com otomatik okumaya bot doğrulaması gösteriyor.

Canlı bulgular (2026-11-14, ReadyToShip paketler):
- Kolay Gelsin → Aras kabul edildi ve listeye yansıdı.
- TEX'e geçiş 409 ile reddedildi: "adres veya limit kaynaklı TEX ile taşınamadığı için".
- Retten 14 sn sonra başka firmayla deneme de 409 aldı: "Kısa süre önce paket bazlı kargo değişikliği yaptınız... 5 dakika sonra". Yani 5 dk kilit reddedilen denemeden sonra da geçerli; panel artık her denemeden sonra kilitliyor.
- Hata gövdesi `{"errors":[{"message":...}]}` biçiminde; `marketplaceErrorText` doğru ayrıştırıyor.

2026-11-14 paket bölme eklendi (Siparişler > Paket böl): POST `.../shipment-packages/{id}/split-packages`, `{"splitPackages":[{"packageDetails":[{"orderLineId", "quantities"}]}]}`; Paket 1 (kalan) gönderilmez. Kaynak: Trendyol dokümanı + trendyol-go istemcisi. orderLineId = v2 yanıtındaki lineId (panelde line_id, sayısal). Canlıda HENÜZ denenmedi: Trendyol'un kalanı gerçekten ayrı pakete koyup koymadığı, hangi statülerde (ReadyToShip/Picking) kabul ettiği ilk denemede package_splits kaydından kontrol edilmeli.

2026-11-16: Kullanıcı bölmeyi tüm pazaryerlerine, kargo değiştirmeyi yalnızca Hepsiburada'ya ekletti. Bölme: Hepsiburada `/packages/merchantid/{id}/packagenumber/{pkg}/split` (yalnız Packaged, tüm paketler gönderilir), n11 `rest/delivery/v1/splitPackageByQuantity` (yalnız Picking), İdefix `oms/{vendor}/{shipment}/split-package` (kalem bazlı). Pazarama/PttAVM/Koçtaş'ta servis bulunamadı. Hepsiburada kargo: paketli `changecargocompany`, paketsiz kalem `lineitems/.../orderlineid/{id}/cargocompany`, liste `changablecargocompanies` canlıda okundu: `[{Id,Name,ShortName,LogoUrl,IsActive,...}]`, 11 firma (YK, AR, PK, HX, HL, MK, SK, AY, HZ, CT, CL). Hepsiburada dokümanı developers.hepsiburada.com (SPA, tarayıcıda okunur); n11 developer.n11.com. HB/n11/İdefix yazma işlemleri canlıda denenmedi; Hepsiburada yeni modeller için test ortamı onayı isteyebilir ([[remaks-marketplaces]]).

**Why:** Kural ve hata biçimleri canlıda doğrulandı; logolar elle düzenlendi (TEX logosu koyu zeminden ayrıldı, PTT 186. yıl logosundan kırpıldı).
**How to apply:** Kargo sorunu olursa önce cargo_changes kayıtlarına bak. Yeni onay/uyarı eklerken tarayıcı penceresi kullanma. Bkz. [[remaks-marketplaces]], [[remaks-kullanici-excel]], [[remaks-arayuz-tercihi]].
