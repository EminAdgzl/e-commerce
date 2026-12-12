---
name: project-remaks-eticaret
description: "Remaks için tek satıcılı e-ticaret sitesi ve yönetim paneli; demonte MDF ev mobilyası satıyor, koltuk takımı satmıyor"
metadata:
  node_type: memory
  type: project
  originSessionId: 63513abe-2154-4d6b-a04a-bf753c2df743
  modified: 2026-11-09T13:13:34.566Z
---

Remaks, 1000+ ürünlü bir mobilya firması. Kendi e-ticaret sitesini ve yönetim panelini kullanıcıyla birlikte geliştiriyoruz. Ürünler bofigo.com'dakilere benziyor: demonte, MDF ağırlıklı dolap, ayakkabılık, askılık, banyo dolabı, kitaplık, TV ünitesi, çalışma masası gibi. Koltuk takımı satmıyorlar. Stokta varsa stoktan, yoksa üretimle satılıyor; Türkiye geneli kargo ile gönderiliyor. 2026-11-09'dan beri sitede örnek veri istenmiyor: gerçek ürünler masaüstündeki "Ürün Görselleri" klasöründen (her ürün bir klasör, görseller + "ürün bilgisi.txt") yükleniyor. Örnek veri yalnızca `npm run test:db` ile ayrı `remaks_test` veritabanına giriyor; site veritabanına asla örnek veri yükleme. Metal ürünler de var (ayaklı askılık), hepsi MDF değil.

**Why:** Kendi satış kanalını kurmak istiyorlar; pazaryerlerinde de satış yapıyorlar.

**How to apply:** Ayrıntılı plan `docs/PLAN.md` içinde. Bofigo ürün yapısı için örnek; içeriği ve görselleri kopyalanmaz. Kullanıcı "çok modern, şık, görülmemiş" tasarım istiyor ve tasarımda `.claude/skills/ui-ux-pro-max` kullanılmasını istedi. Bkz. [[feedback-yan-konulara-takilma]].
