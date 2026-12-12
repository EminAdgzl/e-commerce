---
name: remaks-marketplaces
description: Remaks mobilya firmasının aktif pazaryerleri ve entegratör durumu (panel kapsamı)
metadata:
  node_type: memory
  type: project
  originSessionId: bdd5751f-0422-45ef-b589-32dd5746cc91
  modified: 2026-11-10T13:53:33.390Z
---

Remaks (mobilya) şu pazaryerlerinde satış yapıyor: Trendyol, Hepsiburada, n11, PttAVM, İdefix, Pazarama, Koçtaş. Her pazaryerinde iki ayrı mağaza var: Remaks ve Modaks (kullanıcı kararı, 2026-11-07; 14 kayıt); panelde ayrı tutuluyorlar, aynı stok kodları tek satırda toplanıyor. Mevcut bir entegratörleri yok (kullanıcı beyanı, 2026-11-05). Hepsiburada panelinde `entegra_dev` ve `uyumsoft_dev` aktif görünüyor, ama kullanıcı bunların kullanılmadığını söyledi (2026-11-06).

Hepsiburada destek yanıtı (2026-11-07): `ozelyazilim_dev` başka bir entegratörün kullanıcısı, anlaşma olmadan kullanmak hukuki sonuç doğurabilir. Kendi yazılımı için Hepsiburada mağazaya özel bilgi veriyor: önce test ortamı, testler bitince canlı. Panelde bu kullanıcı ve anahtarı kullanılmamalı. Kullanıcı ileride panele paketleme ve paket bölme de eklemek istiyor (2026-11-07); siparişlerde panel şimdilik salt okunur.

Hepsiburada test bilgileri geldi (2026-11-07). Destek: sipariş entegrasyonunda test siparişi oluşturmak ve API ile listelemek zorunlu; yalnızca canlıda kullanılacak modeller test edilir, paketleme testleri sonraya kalabilir; `merchantSku` dönüyor. Test Username'i Merchant ID ile aynı, User-Agent developer username. Test siparişi 2026-11-07'de açıldı (0942936602) ve panel API'den listeledi. Hepsiburada canlı bilgileri tanımladı (2026-11-07): kullanıcı satıcı panelinde Entegratör Bilgileri'nde "remaks_dev"e yetki verip Servis Anahtarı'nı alacak; panele Canlı, kullanıcı adı = Merchant ID, User-Agent = remaks_dev ile girecek. Modaks için ayrı ticket gerekiyor (Hepsiburada teyit etti). Hepsiburada'da bir de Violet mağazası var (2026-11-09); kullanıcı önce Violet, sonra Modaks için canlı bilgi talebi gönderiyor. Panele `hepsiburada_violet` olarak eklendi (2026-11-09, 15 mağaza); bilgileri henüz girilmedi. Kullanıcı kararı: Violet remaks_dev'i paylaşmaz, kendi geliştirici kullanıcısını (ör. violet_dev) alır. Hepsiburada (2026-11-09) Remaks'ta test yapılmış olsa da her mağaza için testi zorunlu tuttu, Violet test mağazası açılıyor; test siparişi listeleme ve soru-cevap Remaks'taki gibi tekrarlanacak. Test siparişi adresi: `POST oms-stub-external-sit.hepsiburada.com/orders/merchantId/{id}`, sipariş numarası rakam olmalı. Violet testleri bitti (2026-11-10): test sorusu panelden cevaplandı; Hepsiburada test ürünü tanımlayınca test siparişi açıldı (HBV000010D8JG; kullanıcının ilettiği "HB000010D8JF" listede yoktu, yazım hatasıydı) ve panel `0865883414` olarak listeledi. Hepsiburada Violet canlı bilgilerini tanımladı (2026-11-10): kullanıcı Violet satıcı panelinde "theviolet_dev"e yetki verip Servis Anahtarı'nı alacak; panele Canlı, kullanıcı adı = Violet canlı Merchant ID, User-Agent = theviolet_dev.

Soru-Cevap (2026-11-07): Trendyol, Hepsiburada, n11, Pazarama, Koçtaş, İdefix çekiliyor ve panelden cevaplanıyor. PttAVM dokümanında soru servisi yok, destekten sorulmalı. Kullanıcı örnek veri istemiyor: bağlı değilse "Bağlı değil", sorusu yoksa 0 yazmalı. Trendyol süresi kullanıcıya göre 12 saat, mesai dışı sayılmıyor; Akademi 08.00-20.00 diyor. Pazar hariç sayıldı; cumartesi ve resmî tatil net değil, kullanıcının panel sayacıyla doğrulanacak. Hepsiburada süreyi `expireDate` ile veriyor; diğerlerinde resmî kural bulunamadı. Trendyol'a yazılan tek şey kullanıcının onaylayıp gönderdiği cevap. Kullanıcı panelden denedi ve iyi çalıştığını söyledi (2026-11-07).

Kullanıcı kararı (2026-11-07): siparişlerde müşteri adı ve kargo firması da çekilir, panelde aranır, Excel ve PDF'e yazılır. Adres, telefon, T.C. numarası alınmaz; sorularda müşteri adı tutulmaz.

PttAVM (2026-11-10): Remaks için Api Key + Access Token geldi, kullanıcı panele girdi, siparişler çekiliyor (2 açık sipariş, kargo_yapilmasi_bekleniyor). Resmî doküman developers.pttavm.com/tr (Cloudflare kontrolü var, kullanıcı geçmeli); sipariş servisi panel koduyla birebir uyuşuyor. Dokümanda soru-cevap servisi yok; kullanıcı istedi, PttAVM'ye sorulacak. Uydurma adresle canlı cevap gönderilmez.

**Why:** Sipariş panelinin kapsamı bu yedi pazaryeri. Entegratör olmadığı için API anahtarları başka yazılımla paylaşılmıyor, ama stok kodu eşleme işi de hazır gelmiyor.

**How to apply:** Amazon ve Çiçeksepeti'ni kapsama alma. PttAVM için resmi doküman okunamadı, kategori yöneticisinden istenmesi gerekiyor. Statü kararı için bkz. [[remaks-onay-statusu]].
