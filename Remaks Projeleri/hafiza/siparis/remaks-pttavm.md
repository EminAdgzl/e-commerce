---
name: remaks-pttavm
description: "PttAVM siparişleri: \"gönderime hazır\" API'de gonderilmis geliyor ve kargodakinden ayrılamıyor (2026-11-23'ten beri kapanmış sayılıyor); son tarih 3 iş günü kuralıyla hesaplanıyor"
metadata:
  node_type: memory
  type: project
  originSessionId: bdd5751f-0422-45ef-b589-32dd5746cc91
  modified: 2026-11-23T06:27:50.058Z
---

Canlı bulgular (Remaks PttAVM mağazası):
- Satıcı panelindeki "Gönderime hazır" (kargo barkodu oluşmuş, kargoya verilmemiş) siparişler `/api/v1/orders/search` yanıtında `siparisDurumu: gonderilmis` geliyor; `barcodes` dizisinde KARGO barkodu var, `kargoBarkod` boş.
- 2026-11-23: 23 `gonderilmis` siparişin (6'sı gönderime hazır, 17'si kargoda) sipariş, sipariş detay ve `/api/v1/orders/{siparisNo}/cargo-infos` yanıtları birebir aynıydı (inCargo KargoDagitimda, currentState gonderilmis, deliveryInfo null). Kargo entegrasyonu servisleri (barcode-status, update-no-shipping-order) de ayrım vermiyor. PTT gönderi takibi ayrı site, kullanılmadı.
- Karar geçmişi: 2026-11-18 kullanıcı `gonderilmis` → İşlemde dedi; panel 43 gösterince (satıcı paneli hazırlık 20 + gönderime hazır 6) 2026-11-23'te `gonderilmis` → KAPANDI seçti. Panel artık yalnızca `kargo_yapilmasi_bekleniyor` (= satıcı panelinde "Hazırlık aşamasında") gösteriyor; "Gönderime hazır" görünmüyor, kullanıcı bunu bilerek seçti.
- Son tarih alanı yok: siparişte yok, `/api/v1/products/search` içindeki `tahminiKargoSuresi` 433 üründe de null. Kullanıcı kararı: sipariş tarihinden sonraki 3. iş gününün sonu (İstanbul, cumartesi/pazar sayılmaz, tatiller bilinmiyor). Kod: `server/adapters/pttavm.ts` `pttavmDeadline`.
- developers.pttavm.com otomatik çekmeye 403 veriyor; uygulama içi tarayıcıyla okunuyor. products/search yalnızca `categoryId=0&subCategoryId=0&merchantCategoryId=0&searchPage=0` ile tüm ürünleri döndü.

**Why:** PttAVM statüsü fiziksel kargoyu yansıtmıyor; kurallar kullanıcıdan geldi, API'den değil. İki kez yön değişti, tekrar sormadan geri çevirme.
**How to apply:** Kullanıcı "gönderime hazır görünmüyor" derse bu kararı hatırlat; ayrım için PttAVM'den API alanı istemek ya da elle "kargoya verildi" işareti tek yol. Kullanıcı süreyi değiştirirse `PTTAVM_SHIP_WORKDAYS`. Bkz. [[remaks-onay-statusu]], [[remaks-marketplaces]].
