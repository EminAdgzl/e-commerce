---
name: feedback-genis-ekran-tasarim
description: "Kullanıcı yaklaşık 2500 piksel genişlikte ekran kullanıyor; dar sütun ve boş kenar istemiyor, sıra dışı tasarımı seviyor"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 63513abe-2154-4d6b-a04a-bf753c2df743
  modified: 2026-11-07T08:53:24.395Z
---

Vitrin tasarımını yaklaşık 2530x1300 ekranda da kontrol et; içeriği dar sütuna sıkıştırma, sıradan şablon yerine siteye özel, sıra dışı bölümler yap.

**Why:** Kullanıcı 1280 piksellik düzende "sağ solu çok boş" dedi ve "marjinal şeyler" istedi.

**How to apply:** Yeni vitrin sayfalarında `.wrap` kullan, 375, 768, 1440 ve 2530 genişliklerinde bak. Sıra dışı olması uydurma veri kullanmayı gerektirmez, bkz. [[project-remaks-eticaret]].
