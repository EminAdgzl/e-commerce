---
name: remaks-iade
description: "İade modülü (2026-11-11): Trendyol, HB, n11, İdefix, Pazarama canlı; pazaryeri bazında iade API kuralları ve canlı bulgular"
metadata:
  node_type: memory
  type: project
  originSessionId: bdd5751f-0422-45ef-b589-32dd5746cc91
  modified: 2026-11-11T13:59:18.823Z
---

Kullanıcı kararı (2026-11-11): ağırlık Trendyol'da, sonra Hepsiburada, diğerleri "olduğu kadar". İadeler sayfası (#/iadeler) beş pazaryerini listeler, onay/ret panelden; dosyalı ret yalnız Trendyol'da.

- Trendyol: getClaims (sayfa 200 çalışır, 1000 reddedilir; tarih süzgeci son değişiklik, 28 gün tek sorguda çalışır). Onay PUT .../items/approve; ret POST .../issue (query + multipart `files`, 5 MB/dosya; 1651/451/2101 dışında dosya zorunlu; açıklama 500). Yalnız WaitingInAction; 48 saatte otomatik kabul. Müşteri fotoğrafı API'de yok. Not yoksa `customerNote` 8 haneli hex kod geliyor.
- Hepsiburada: /claims/merchantId/{id}/status/{status} + tarihli tüm talepler (30 gün çalışır, limit 500 reddedilir). accept `{}`; reject {ClaimRejectionReason, MerchantStatement}; görsel yalnız URL. Müşteri fotoğrafı `Reports[].ImageUrl`. Ürün adı yok. RenewProduct/değişim/MissingInvoice HB panelinden.
- n11: SOAP ReturnService (WSDL: claimReturnId long, `approvalRemainingTime` "1 Gün 3 Saat"); stok kodu yok → siparişten. Ret CAMPAIGN geri gönderimle, sebep 41'de gönderimsiz. Tur sebepleri (23-25) gizli.
- İdefix: claim-list `page`/`limit`, `lastUpdatedAt` süzgeci çalışıyor; durum `waiting_vendor_approve`'da işlem.
- Pazarama: getRefund tarihsiz hata verir, 1 yıl çalışır; son bir yılda iade yoktu. updateRefund status 2/3 + RefundRejectType; hata durumunda da 200 + success:false.
- Koçtaş Mirakl iade modülü kapalı; PttAVM'de iade API'si yok.

**Why:** Onay/ret geri alınamaz finansal işlem.
**How to apply:** Tek deneme, onay penceresi, `claim_actions` kaydı, aynı kaleme 30 dk tekrar engeli korunmalı. Panelden henüz canlı onay/ret gönderilmedi; ilk gerçek işlemde sonucu doğrula (özellikle n11 CAMPAIGN reddi ve İdefix kimlik türleri belgeden tahmin). Bkz. [[remaks-marketplaces]].
