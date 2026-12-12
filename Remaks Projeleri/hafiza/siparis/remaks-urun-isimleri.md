---
name: remaks-urun-isimleri
description: "Sipariş Excel'inde \"İsim\" sütunu, Ürün isimleri sayfası, pivot ve dosya adı kuralı (2026-12-02)"
metadata:
  node_type: memory
  type: project
  originSessionId: bdd5751f-0422-45ef-b589-32dd5746cc91
  modified: 2026-12-02T09:01:10.946Z
---

2026-12-02: Depo, sipariş Excel'ine elle DÜŞEYARA ile "İsim" sütunu ekliyordu (kaynak `Desktop\Exceller\şablon.xlsx`, "çoklu parça" sayfası: KOD / ürün ismi / BARKOD NO). Bu iş otomatikleşti:
- `product_names` tablosu (source 'sablon' | 'elle'). Şablon 2026-12-02'de canlıya yüklendi: 2262 kod, 47 çakışma (DÜŞEYARA gibi ilk isim kazanır).
- Yeni "Ürün isimleri" sayfası (`#/isimler`, yetkisi 'siparisler'). İsmi olmayan kodlar pazaryeri ürün adıyla listelenir, kullanıcı ismi bir kez yazar. Şablon yeniden yüklenince elle yazılanlar korunur.
- Excel'de yalnız "Sipariş kalemleri" sayfası kalır. "Son tarih"in solunda "İsim" sütunu var, tanımsız kod "Yok" yazılır. M sütunundan itibaren İsim + Toplam Adet pivotu vardır.
- Dosya adı seçilen mağazalardan oluşur, örneğin `TY-modaks-remaks-<tarih>.xlsx`. Birden fazla pazaryeri `_` ile birleşir.

Kullanıcı kararı: "Yok" çıkanlar zamanla panelden tanımlanacak.

**Why:** Kullanıcı DÜŞEYARA'nın uzun sürdüğünü söyledi ve pivotta yalnız İsim ile Adet istedi.

**How to apply:**
- `nameResolver`, `server/nameTemplate.ts` içinde durmalı. Çünkü `board.ts` tarayıcı paketine de giriyor; `names.ts` → `db.ts` zinciri build'i kırar.
- Excel'e başka sayfa ya da pivot alanı ekleme.

Bkz. [[remaks-kullanici-excel]].
