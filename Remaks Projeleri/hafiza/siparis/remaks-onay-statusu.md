---
name: remaks-onay-statusu
description: "Remaks panelinde \"Onay Bekliyor\" ödeme onayı değil sipariş statüsüdür; resmi onay adımı olmayan pazaryerlerinde yeni siparişler de bu gruba girer"
metadata:
  node_type: memory
  type: project
  originSessionId: bdd5751f-0422-45ef-b589-32dd5746cc91
  modified: 2026-11-06T11:49:25.435Z
---

Panelde "Onay Bekliyor" ödeme onayı anlamına gelmez, sipariş statüsüdür. Kullanıcı 2026-11-05'te resmi onay adımı olmayan pazaryerlerinde de yeni siparişlerin "Onay Bekliyor" sayılmasına karar verdi.

**Why:** Yalnızca n11 (Created → Picking "Onaylandı") ve Koçtaş/Mirakl (WAITING_ACCEPTANCE) gerçek onay adımına sahip, Pazarama'da 3 → 12 zorunlu geçiş var. Kullanıcı tek ekranda ortak bir statü istiyor.

**How to apply:** Eşleme: Trendyol Created ve ReadyToShip (dokümanda yok; 2026-11-06'da paket sayısı satıcı panelindeki "Yeni" sekmesini tuttu, Picking ise "İşleme alınanlar"ı), Hepsiburada Open/Unpacked, İdefix shipment_ready, n11 Created, Koçtaş WAITING_ACCEPTANCE, Pazarama 3 → Onay Bekliyor. Ödeme bekleyenler (Trendyol Awaiting, Hepsiburada paymentawaiting) ve İdefix created bu grubun dışında. PttAVM eşlemesi doküman gelince yapılacak. Kapsam: [[remaks-marketplaces]].
