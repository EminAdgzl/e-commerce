---
name: remaks-maliyet-projesi
description: "Remaks Mobilya maliyet/fiyat hesaplama sistemi — kapsam, kararlar ve kullanıcı tercihleri"
metadata:
  node_type: memory
  type: project
  originSessionId: 9750e62e-3a7f-46f5-bc86-21f0c0d50a71
  modified: 2026-11-26T13:18:49.649Z
---

Remaks Mobilya için Excel yerine geçecek maliyet + pazaryeri satış fiyatı öneri sistemi (başlangıç 17.11.2026). Plan: `IS_PLANI.md`.

- Pazaryerleri: Trendyol, Hepsiburada, N11, Koçtaş, PttAVM, idefix. Her birinin komisyonu ve kargo tarifesi farklı (kargo PDF'lerini kullanıcı gönderecek).
- Tüm ürünlerde KDV %10, satış fiyatı KDV dahil. Yaklaşık 1.100 ilan var, Excel'de ~250-300 maliyet modeli (reçete/BOM mantığı).
- Önce yerelde çalışacak, sonra firmanın VDS sunucusuna taşınacak.
- Roller: kullanıcı = Süper Admin, 2 patron = Yönetici, 3 personel.
- Kararlar: kargo firması Aras Kargo, çakışmada en yeni dosya kazanır, Koçtaş pasif. Fason alış fiyat listesi daha sonra gelecek.
- Excel'deki %20/%25/%5 = paketleme işçiliği / KÂR / iade payı (Faz 1'de etiketli bloklardan çıkarıldı). Maliyet hesabına kâr dahil edilmeyecek.
- Uygulama 17.11.2026'da tamamlandı (Faz 1-6): Express + node:sqlite + Vite/React, `BASLAT.bat` → port **3737**. 3000 portu bu makinede Remaks E-Ticaret dev sunucusunda kullanılıyor, kullanılmamalı. Marka varlıkları `Desktop\Remaks Sipariş\web\public\brand` (altın #d6b658, koyu #141414).
- 17.11.2026: Kullanıcı eski Excel'den aktarılan ürünleri "çorba" bulup sildirdi. Ürünleri elle veya Excel şablonuyla (`/api/export/models.xlsx?sablon=1`, `POST /api/import/models`) yükleyecek. İlan eşleştirme kaldırıldı; satış fiyatı ve komisyon ürünün `prices`/`commissions` JSON alanlarında tutuluyor. Pazaryeri logoları `Remaks Sipariş/web/public/logos`'tan alındı.
- 18.11.2026: Ürün kartları `ürünler-trendyoldan aktif ürünler çekildi.xlsx`'ten (894 ilan, sadece Kategori/Ad/Trendyol linki) oluşturuldu. Kullanıcı kuralı: renk ve kategori kopyaları tek ürün ("10 RAFLI Kitaplık…" + "10 RAFLI Mutfak Dolabı…" = "10 Raflı Kitaplık"), ilan birleştirme yok, var olan ürün tekrar açılmaz. Görseller Trendyol sayfasından (og:image) çekildi; Trendyol hızlı istekte 429 veriyor, ~4 sn arayla gitmek gerekiyor. `models.image_url` + `variants` JSON alanları.
- 18-19.11.2026: Eski Excel'lerden ve benzer ürünlerden 338 reçete otomatik aktarıldı.
  - 26.11.2026'da kullanıcı "tüm ürünleri yanlış reçetelendirmişsin, sil, ben tek tek yazarım" dedi; hepsi silindi. Yalnız elle girilmiş 5 Raflı ve 3 Raflı Kitaplık reçeteleri kaldı.
  - Reçeteleri kullanıcı elle girecek. Excel'den toplu/tahmini reçete aktarımı bir daha önerilmemeli ya da yapılmamalı (`tools/recete_aktar.ts`, `tools/recete_tahmini.ts` çalıştırılmamalı).
  - **Why:** Ad eşleştirmesi ve benzer ürün tahmini, kullanıcının gözünde yanlış reçeteler üretti.
- Kullanıcı tek tek onay istemiyor: "tüm işleri sıraya al, yap, bitir" dedi. Sonuç ve özet bekliyor.
- Kullanıcı iş planlamasını Claude'a bıraktı ve UI UX Pro Max skill'ini istedi (projeye `.claude/skills/ui-ux-pro-max` olarak kuruldu).

**Why:** Eski Excel'ler birbirinin kopyası, çelişkili ve dağınık hale gelmiş.
**How to apply:** Türkçe iletişim kur. Kodlamadan önce plan ve onay al. Pazaryeri oranlarını doğrulanmamış varsayılan olarak işaretle, ayarlardan düzenlenebilir yap.

- 27.11.2026: Oturum çerezi `remaks_maliyet_oturum` yapıldı (eski `remaks_oturum` localhost'ta e-ticaret müşteri çereziyle çakışıyordu). `web/src/panel-gecis.ts` dört projede ortak dosya; elle değiştirilmez, ana kopya `Desktop/Remaks Ortak/panel-gecis.ts`, devir notu `Remaks Ortak/DEVIR.md`.
