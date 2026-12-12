---
name: prapazar-referans
description: "Kullanıcının örnek aldığı Prapazar'ın rekabet analizi ve ürün listesi mantığı (eğitim videolarından çıkarıldı) ve kullanıcının panel kullanım şikâyeti"
metadata:
  node_type: memory
  type: reference
  originSessionId: 989adaee-c930-484e-b7f8-f32813450c54
  modified: 2026-11-24T06:44:25.074Z
---

2026-11-24 kullanıcı: "panel tasarım olarak iyi ama kullanım kolaylığı kötü", Prapazar'ın listelemesi çok iyi, sürükle-bırak ile ilanları birleştiriyor; rekabette taban fiyat, buybox altı/üstü, kaç TL inecek istiyor.

Prapazar "Rekabet Analizi Ekle" penceresi (ilan başına; prapazar.com/tr/sss-detay/rekabet-analizi, Vimeo 911170301 kareleri):
- Min fiyat (zorunlu), Fiyat indirim basamağı (zorunlu, ör. 0,01), Max fiyat.
- Min. mağaza puanı: altındaki rakipler analize dahil edilmez; boşsa puana bakılmaz.
- Hariç tutulacak mağazalar (virgülle).
- "Buybox fiyatı kullan" anahtarı: açılınca en ucuz satıcıya değil buybox satıcısına göre hesaplar; yanında < = > seçimi (buybox'ın altı/eşiti/üstü).
- Otomatik çalışır, min-max aralığında; pazaryerleri N11, Hepsiburada, Trendyol, Teknosa, Amazon, Pazarama. "Otomatik fiyatlandırma" yalnız Enterprise pakette.

Prapazar ürün listesi: her ürün bir kart (görsel, ad, stok kodu, maliyet); altında her mağaza ilanı ayrı "çip" (pazaryeri logosu, Satışta/Satışa kapalı, fiyat, mağaza adı, ⋮ menü). İlan bağlama: "Yeni Bağlantı" penceresi (mağaza + barkod/stok kodu). Sürükle-bırak birleştirme kamuya açık kaynakta doğrulanamadı (praakademi "Ürün Birleştirme Bağlantı Ekleme" videosu giriş istiyor); kullanıcının anlatımına göre tasarlanacak.

Bizim API sınırı: rakip adı/puanı yalnız Hepsiburada buybox servisinde var; Trendyol yalnız buybox fiyatı ve sıramızı veriyor. Bkz. [[remaks-fiyat-takip]].
