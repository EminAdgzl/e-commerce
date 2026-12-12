---
name: remaks-arayuz-tercihi
description: "Remaks panelinde kullanıcı okunabilirlik ve sade düzen istiyor; yoğun ve özgün görünümlü tasarımı reddetti, pazaryerleri logolarla net ayrılmalı"
metadata:
  node_type: memory
  type: feedback
  originSessionId: bdd5751f-0422-45ef-b589-32dd5746cc91
  modified: 2026-12-02T09:19:27.647Z
---

Kullanıcı ilk panel tasarımını "berbat, okunması zor, çorba" diye reddetti (2026-11-06). Sol menü, logolu pazaryerleri, büyük yazı (en az 16 px), sekmeli statüler ve sade tablo istiyor; arayüz projedeki UI UX Pro Max kurallarına göre yeniden yapıldı.

2026-11-11: Kullanıcı sol kayan menüyü kullanması zor buldu, sayfalar arası düzeni öğrenmekte zorlandı. Düzen değişti: üstte siyah çubukta Remaks logosu (altın/siyah, masaüstündeki logo.jpg'den kesildi), ana menü, bağlantı durumu, yenile ve API bağlantıları; pazaryeri seçimi Siparişler sayfasına logolu düğmeler olarak taşındı; her sayfada aynı etiketli filtre kutusu.

2026-11-25: Kullanıcı yeni etiket ekranını ("seç, tek düğmeyle yazdır") beğendi ve aynı kolaylığı her sayfaya istedi. Ortak iş düzeni kuruldu (`web/src/Workflow.tsx`): numara okutma kutusu, iş durumuna göre sekmeler, altta sabit işlem çubuğunda tek ana düğme, sonuç kutusu, kapalı yardım notu. Etiket, Kargo değiştir, Paket böl bu düzende; iş ekranlarında sipariş filtre kutusu kapalı ("Filtre" satırı). Yeni bir toplu işlem ekranı da bu parçalarla yapılmalı.

2026-12-02: Kullanıcı, yeni menü öğesi eklenince üst çubuğun iç içe geçtiğini kendisi yakalayıp kızdı ("bunu sana söyleyip uyarmama gerek var mı?"). Üst çubuk iki satıra ayrıldı:
- Üst satır: logo, her sayfada "Sipariş ara" (`/` kısayolu, `web/src/QuickSearch.tsx`) ve araçlar.
- Alt satır: sabit sayfa menüsü (`--nav-h`).
- Selam kartı yalnız ilk sayfada görünür.
Arayüz değişikliğinden sonra gerçek veri uzunluklarıyla (4 haneli sayaçlar, "Bildirimleri aç", "1 bağlantı koptu") geniş, dar ve telefon genişliğinde kontrol et. Sabit piksel kırılım noktasına güvenme.

**Why:** Panel depo ve operasyon ekibinin günlük aracı. Özgün görsel fikirler (adet blokları gibi) anlaşılırlığın önüne geçmemeli.

**How to apply:** Arayüz değişikliklerinde önce okunabilirlik ve alışılmış düzen. Tasarım kararları için `.claude/skills/ui-ux-pro-max` kullanılır. Kullanıcının beklediği işlevleri baştan düşün: panelden API bilgisi girişi, Excel ve PDF. Kapsam: [[remaks-marketplaces]].
