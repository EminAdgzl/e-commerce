---
name: remaks-raporlama
description: "Satış raporu ve üretim planı için kullanıcı kararları (ciro, elle stok, işlemdeki siparişler)"
metadata:
  node_type: memory
  type: project
  originSessionId: bdd5751f-0422-45ef-b589-32dd5746cc91
  modified: 2026-11-16T05:50:03.885Z
---

Kullanıcı 2026-11-10'da detaylı satış raporu (günlük/haftalık/aylık/3 aylık, ürün ve pazaryeri kırılımı) ve rapordan üretim planı (günlük, 3 günlük, haftalık adet) istedi; "çok detaylı ama okuması kolay" olmalı.

Kararlar (kullanıcı seçti): raporda adet + ciro (TL) birlikte; üretimde talep tahmini + ekranda elle girilen eldeki stok. Ciro = müşterinin ödediği tutar, KDV dahil, kargo hariç. İşlemdeki siparişlerin üretime katılıp katılmayacağı belirsizdi; ekrana işaret kutusu kondu (varsayılan: katılır), kullanıcıya soruldu.

Trendyol satışları canlı veride Eylül sonundan itibaren hızla artıyor; daha eskisi çok az. Bu gerçek mi, kullanıcının satıcı paneliyle karşılaştırması istendi.

2026-11-14: Kullanıcı Trendyol'un gün sınırını 00:00-24:00 ("12.00-12.00") aldığını, raporun son 24 saat mi diye sordu. Rapor zaten İstanbul takvim günü kullanıyordu; asıl hata Trendyol orderDate'in 3 saat ileride gelmesiydi (21:00-24:00 siparişleri ertesi güne düşüyordu). Adaptörde düzeltildi, kayıtlı veri migration 13 ile -3 saat kaydırıldı, öncesi yedek data/yedek/remaks-trendyol-saat-oncesi-*.db. Kontrol yöntemi: first_seen_at - order_date farkı 0-10 dk olmalı. Hepsiburada siparişleri panele 1+ gün geç geldiği için bu yöntemle doğrulanamadı; İdefix soruları 2 örnekte ~3 saat geç görüldü (az örnek, takip edilmeli).

2026-11-16: Kullanıcı raporların yanlış olduğunu söyledi, akademilere bakmamı istedi. Trendyol Satıcı Bilgi Merkezi (akademi.trendyol.com/tr/satici-bilgi-merkezi/detay/satis-raporu, giriş istemez): net satış = brüt − iptal − iade; net ciro indirimli fiyat (lineUnitPrice = gross − satıcı indirimi, canlıda doğrulandı). Hepsiburada Akademi rapor eğitimleri giriş istiyor. Bulunan hatalar ve düzeltme: (1) aynı kalem birden çok kayıtta: HB paketsiz+paketli kayıt ikisi de satış sayılıyordu (14 günde HB 849→562 adet, ~600 bin TL fazla), Trendyol bölünen paketin UnPacked kaydı iptal sayılıyordu (1996→1306); `currentRows` her kalemi bir kez sayar. (2) HB iptali listeden düşünce satış sayılıyordu; `/orders/merchantid/{id}/cancelled` saatte bir `line_cancellations`'a çekiliyor. (3) Trendyol iade edilen paketi Delivered bırakıyor; iade artık kabul edilen taleplerden (claims KABUL) sayılıyor. HB statü listeleri (shipped/delivered) kalem/fiyat vermediği için HB geçmişi bunlarla kurulamaz.

**Why:** Pazaryerleri stok bilgisi vermiyor; üretim adedi ancak elle girilen stokla doğru çıkar.

**How to apply:** Rapor/üretim değişikliklerinde bu tanımları koru; n11 ve Pazarama fiyat alanları canlı veriyle doğrulanınca README tablosunu güncelle. İlgili: [[remaks-marketplaces]], [[remaks-onay-statusu]], [[remaks-arayuz-tercihi]].
