---
name: remaks-gonderilenler
description: "Gönderilenler sayfası (2026-12-02) — son 30 gün kargoya verilenler, kargolama/teslim saatinin kaynağı pazaryerine göre"
metadata:
  node_type: memory
  type: project
  originSessionId: bdd5751f-0422-45ef-b589-32dd5746cc91
  modified: 2026-12-02T10:49:37.060Z
---

2026-12-02: Kullanıcı geçmiş siparişler için "hangi kargoyla, ne zaman kargolandı, ne zaman teslim edildi, müşteri, ürün" istedi. Panelde "Gönderilenler" sayfası açıldı (Siparişler yetkisiyle, `/api/sent`, `server/shipped.ts`). Siparişler zaten silinmiyor (rapor için ~7 ay duruyor); sayfa son 24 saat / 7 / 30 günü gösterir.

Saatlerin kaynağı (canlıda doğrulandı):
- Trendyol: packageHistories Shipped/Delivered. Saat kaymıyor; orderDate'teki 3 saat kayması burada yok, kargolamalar 09-18 arası.
- İdefix: histories[].state + createdAt.
- Koçtaş: kalemde shipped_date ve received_date.
- n11: kod Trendyol gibi okuyor ama canlıda doğrulanmadı, çünkü anahtar 403 veriyor.
- Hepsiburada, PttAVM, Pazarama: saat vermiyor. Panelin siparişi kapanmış ya da listeden çıkmış gördüğü an (closed_seen_at) "≈" ile gösterilir. Hepsiburada'da teslim bilgisi yok.

Gerçek veride ilk sürüm 170 saniye sürdü; (marketplace, line_id) dizini eklenince 0,16 saniyeye indi. Yeni sorgu yazınca gerçek veri kopyasında süre ölç.

Aynı gün yapılan diğer değişiklik: Siparişler tablosunda stok kodunun yanında parantez içinde [[remaks-urun-isimleri]] adı görünür; adı olmayanlarda hiçbir şey yazmaz.
