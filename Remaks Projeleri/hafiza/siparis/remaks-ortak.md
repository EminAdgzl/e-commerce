---
name: remaks-ortak
description: "Dört Remaks projesi (Sipariş, Fiyat Takip, Maliyet, E-Ticaret) arasındaki ortak katman: panel geçiş düğmesi, çerez adları, devir notu ve zip paketi; SaaS şimdilik yok"
metadata:
  node_type: memory
  type: project
  originSessionId: bdd5751f-0422-45ef-b589-32dd5746cc91
  modified: 2026-11-27T06:32:52.264Z
---

2026-11-27: Kullanıcı dört paneli birbirine bağlamamı istedi.
- **Geçiş düğmesi:** Sağ altta panel geçiş düğmesi eklendi. Ana kopya `Desktop\Remaks Ortak\panel-gecis.ts`; `node "Remaks Ortak/esitle.mjs"` dört projeye kopyalar. Projelerdeki kopyalar elle değiştirilmez.
- **Çerez çakışması:** Maliyet'in çerezi `remaks_oturum` → `remaks_maliyet_oturum` yapıldı. Eski ad, localhost'ta e-ticaret müşteri çereziyle çakışıyordu.
- **Başka bilgisayar:** Kullanıcı projeyi başka bilgisayarda da Claude Code ile geliştirecek.
  - Devir notu `Remaks Ortak\DEVIR.md`. Zip'in kökünde `CLAUDE.md` olarak durur.
  - Paket `Remaks Ortak\paketle.ps1` ile yapılır; masaüstüne `Remaks-Projeleri-<tarih>.zip` yazar.
  - API anahtarları, veritabanları ve müşteri verisi pakete girmez.

Kullanıcı ileride SaaS'a çevirmek istiyor, ama "şimdi SaaS için çalışma yapma" dedi.

**Why:** Paneller ayrı portlarda ayrı uygulamalar; kullanıcı aralarında tek tıkla geçmek ve projeyi taşınabilir tutmak istiyor.

**How to apply:**
- Yapılan önemli değişiklikten sonra DEVIR.md'deki durum bölümünü güncelle ve paketi yeniden almayı öner.
- Yeni panel eklenirse `PANELS` listesine ekle.
- Çerez adlarını eşsiz tut. Bkz. [[remaks-guvenlik]].
