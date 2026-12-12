---
name: remaks-etiket
description: "Kargo etiketi yazdırma (Trendyol ortak etiket, Hepsiburada ortak barkod, PttAVM barkod): servisler, ZPL çizimi; n11/İdefix/Pazarama/Koçtaş'ta etiket servisi yok"
metadata:
  node_type: memory
  type: project
  originSessionId: bdd5751f-0422-45ef-b589-32dd5746cc91
  modified: 2026-11-30T15:40:50.974Z
---

2026-11-17: Siparişler > "Etiket yazdır" eklendi (yalnızca Trendyol ve Hepsiburada; kullanıcı "bunlar yeter" dedi). Sipariş numarası kutusu, fareyle/Shift seçim, kargo firması kartlarıyla süzme, "Etiketi alınmamış" kartı, Trendyol için satır başına koli sayısı.

Servisler:
- Trendyol (v2 dokümanı): POST `apigw.trendyol.com/integration/sellers/{id}/common-label/{cargoTrackingNumber}` `{"format":"ZPL","boxQuantity":n}`, sonra aynı adrese GET → `{"data":[{"label":"^XA..","format":"ZPL"}]}`. Yalnızca ZPL. Doküman: TEX ve Aras (Trendyol öder). v3 dokümanı PDF adresi örneği gösteriyor (yurt dışı); adres gelirse yalnızca trendyol/dsmcdn alan adlarından indirilir.
- Hepsiburada: GET `/packages/merchantid/{m}/packagenumber/{pkg}/labels?format=ZPL` → `{data: string[], format, hasMerchantMutualBarcode}`. format değerleri dokümanda yok (topluluk istemcisi: zpl, base64zpl, pdf, png, jpg). Yalnızca HepsiJet ve Aras (ChannelEngine rehberi). Paketlenmemiş kalemin etiketi yok.

ZPL panelde `zpl-renderer-js` 5.0.0 (MIT, WASM, dışarıya istek atmaz) ile resme çevrilir; tarayıcıdan yazdırılır, @page boyutu ^PW/^LL'den (8 nokta/mm). Adres verisi panelde tutulmadığı için ([[remaks-kullanici-excel]] gizlilik kuralı) kendi etiketimizi üretmiyoruz.

Canlı bulgular (2026-11-17):
- Trendyol (Remaks ve Modaks, TEX ve Kolay Gelsin paketleri): 400 `{"error":{"errors":[{"type":"COMMON_LABEL_NOT_ALLOWED","title":"Bu servisi kullanmak için yetkiniz bulunmamaktadır. Kategori sorumlunuz ile iletişime geçiniz."}]}}`. Hesap düzeyinde kapalı; kullanıcı Trendyol'dan yetki istemeli.
- Hepsiburada: `format=ZPL`/`Zpl` → 500 "Requested value was not found". Çalışanlar: boş (base64zpl), `zpl`, `Pdf`/`PDF`, `Png`. Panel `Png` istiyor (HB'nin kendi çizimi; zebrash yazı tipinde "ğ" yok, yazılar üst üste biniyordu). Resim 1500×1500, etiket (Aras, ~107×64 mm) alt bölümde; panel boşluğu kırpıp seçilen kağıda (100×100 / 100×150 / kendi ölçüsü) sığdırıyor. Etikette alıcı adresi yok, fatura adresi ve teslimat barkodu var.

- Hepsiburada yanıtı aynı paket için: `{"description":"Merchant kargo barkod aktif değil.","code":"102","hasMerchantMutualBarcode":false}`. Yani mağazada ortak kargo barkodu kapalı; gelen yalnızca irsaliye kısmı (logo, alıcı adresi, büyük barkod yok, yazı 2,5 mm). Panel bunu "Etiket eksik geldi" diye gösteriyor. Kullanıcıya HB'den açtırması söylendi.
- 2026-11-17 akşam: kullanıcı HB'de ortak barkodu açtırdı; HB artık satıcı panelindekiyle birebir etiketi veriyor. Trendyol için yetki talebi metni hazırlandı (kullanıcı talep açacak).
- Kullanıcının etiket kağıdı 150 × 100 mm (yatay); varsayılan bu. Baskı 8 nokta/mm'de yeniden çizilip siyah-beyaz yapılıyor (bulanıklık şikayeti).

- 2026-11-21: Trendyol ortak etiket talebine şartlarla döndü: API entegrasyonu, Trendyol anlaşmalı kargo (TEX/Aras, Trendyol öder), etiketle sevk zorunluluğu, Zebra yazıcı, en az 10×12 cm termal mat etiket, "paketleme statüsünün beslenmesi". Şartlar karşılanınca kullanıcı Trendyol'a geri dönecek. Doküman: etiket Picking/Invoiced statüsünden sonra istenmeli.
- Kullanıcı onayıyla Etiket yazdır ekranına "Toplamaya al" (Trendyol Picking, `server/picking.ts`, tablo `picking_updates`) eklendi; panelin "siparişte salt okunur" ilkesine bilinçli istisna. Canlı veride yeni paketler `ReadyToShip`, işleme alınanlar `Picking` (kullanıcı şimdiye kadar satıcı panelinden işleme alıyordu). Canlıda henüz gönderilmedi.

- 2026-11-24: Trendyol "yetkiniz tanımlanmıştır" dedi. Salt okuma (GET) denemesi: Remaks (107554) artık COMMON_LABEL_NOT_ALLOWED değil, `BARCODE_NOT_FOUND_PACKAGE_CREATED` "Kargoda oluşmuş paket için kayıtlı barkod bulunamadı" (yetki açık, etiket henüz oluşturulmamış; POST gerekir). Modaks (1047166) hâlâ COMMON_LABEL_NOT_ALLOWED. Aynı gün kullanıcı onayıyla ilk gerçek etiket: Remaks, Aras, Picking paket, 1 koli → POST + GET çalıştı, tek ZPL (^PW799 ^LL799 = 100×100 mm, ^CI28 yok, Trendyol Türkçe harfleri ASCII'ye çevirmiş: IZMIR, UZAYCAGI). zpl-renderer-js düzgün çizdi (Aras Standart Kargo yerleşimi, yazılar dikey). Kayıt label_fetches'te actor "Claude (ilk deneme)".

- 2026-11-25: Kullanıcı ekranı "seç, hazırla, bas" adımlarıyla kullanması zor buldu. Ekran tek düğmeye indirildi: numara okut/satır seç → alttaki sabit çubukta "N paketi yazdır" (gerekirse tek onayla toplamaya al → etiket al → yazdırma penceresi). Sekmeler Yazdırılacak / Yazdırıldı / Alınamayan; mantık `web/src/labelFlow.ts`. Ayrı "Toplamaya al" ve "Etiketleri hazırla" düğmeleri kaldırıldı; ayrı adımları geri getirme.

- 2026-11-26: Kullanıcı diğer pazaryerlerine de etiket istedi. Dokümanlar tarandı: n11, İdefix, Pazarama'da etiket servisi yok; Koçtaş (Mirakl OR72) yalnızca SYSTEM_DELIVERY_BILL PDF veriyor (kargo etiketi değil, eklenmedi). PttAVM eklendi: sipariş detayında `barcodes` (type KARGO) varsa onu kullan, yoksa `shipment.pttavm.com/api/v1` get-warehouse (Remaks'ta tek depo) → create-barcode (tek deneme, yazma; sipariş "Gönderime hazır" olur ve panelde kapanır, bkz. [[remaks-pttavm]]) → barcode-status → get-barcode-tag type zpl. Salt okumayla doğrulandı: düz ZPL 812×1218 nokta (100×150), Türkçe harf yok. Barkod açma canlıda denenmedi; ekranda "Barkod aç ve yazdır" onayı var.

- 2026-11-30: Trendyol Modaks (1047166) için de "ortak etiket kullanım yetkiniz tanımlanmıştır" dedi. Salt okuma GET ile doğrulandı: iki Modaks Picking/Aras paketi artık `BARCODE_NOT_FOUND_PACKAGE_CREATED` (yetki açık, etiket henüz oluşturulmamış). Panelde Modaks'ı engelleyen kod yok; ilk gerçek Modaks etiketi henüz basılmadı.

**Why:** Trendyol yetkisi açılınca ZPL yolu ilk kez denenecek; Türkçe harf sorunu orada da çıkabilir.
**How to apply:** İlk canlı denemede label_fetches kayıtlarına ve hata metnine bak; Hepsiburada ZPL yerine başka biçim verirse labels.ts parseLabelPayload içerikten türü anlıyor. Bkz. [[remaks-trendyol-kargo]].
