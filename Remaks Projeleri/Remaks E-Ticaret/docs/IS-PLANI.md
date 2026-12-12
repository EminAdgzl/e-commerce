# Remaks: İş planı

Sırayla yapılır. Pazaryeri entegrasyonu ve mobil panel bu planın dışındadır.
Durum: [ ] bekliyor, [x] bitti, [~] kod hazır, dış bilgi bekliyor.

## Aşama 1: Satış için şart

1. [x] Temel altyapı: ayarlar, zamanlanmış görevler, panel bildirimleri, değişiklik kaydı
2. [x] Personel hesapları ve yetkiler
3. [x] Kategori yönetimi
4. [~] Fatura bilgileri (müşteri) ve fatura durumu (panel): numara elle girilir, BirFatura bekliyor
5. [~] Kargo takibi: müşteriye adımlar ve takip bağlantısı: numara elle girilir, kargo API'si bekliyor
6. [x] Taksit tablosu: ürün ve ödeme sayfası
7. [x] Havale/EFT ile ödeme
8. [~] iyzico'dan panelden para iadesi: kod ve testler hazır, sandbox anahtarı bekliyor

## Aşama 2: Satışı artıranlar

9. [x] Ürün soruları: müşteri sorar, panelden cevaplanır
10. [x] Yorum ve puan: satın alan yorumlar, panelden onaylanır
11. [~] Favoriler ve fiyat alarmı: hazır, e-posta bilgisi ve zamanlayıcı bekliyor
12. [~] Terk edilen sepet hatırlatması: hazır, e-posta bilgisi ve zamanlayıcı bekliyor
13. [x] Birlikte alınan ve son bakılan ürünler
14. [x] Satış raporları
15. [x] Satış artırıcı öneriler
16. [x] Ürün değişiklik geçmişi
17. [x] Tablo sütunlarını özelleştirme

## Aşama 3: Sonra

18. [x] Ölçüye göre filtre
19. [x] Ürün karşılaştırma
20. [x] Montaj şeması ve ürün videosu
21. [x] Görsel merkezi
22. [x] SEO araçları: yönlendirme, başlık, site haritası, yapısal veri
23. [x] Puan ve cüzdan

## Aşama 4: Özel kurgular ve yayın hazırlığı

24. [x] Kupon denemesine sınır: adres başına 15 dakikada 20 yanlış kod
25. [x] Müşteri grupları ve gruba özel kampanya, kupon
26. [x] Influencer hesapları: kupon bağlama, komisyon, ödeme kaydı, kendi satış ekranı
27. [~] Gerçek e-posta: SMTP bağlantısı hazır, servis bilgisi bekliyor

## Aşama 5: Satışa dönük vitrin

Gösterilen her sayı gerçek veriden gelir; uydurma "şu an bakıyor", sahte geri sayım veya sahte stok yok.

28. [x] Yeni ana sayfa: renge göre değişen oda sahnesi, gerçek fiyat etiketleri, bannerlar, güven şeridi
29. [x] Küçük görseller: fotoğraf yokken ürün, duvar ve zemin olan sahnede durur
30. [x] Ürün kartı: taksit, ücretsiz kargo, gerçek "son adet", ölçü, sepete ekle düğmesi
31. [x] Sepet çekmecesi: ücretsiz kargoya kalan tutar, uyan ürünler, ödeme düğmesi
32. [x] Ürün sayfası: kargoya veriliş tarihi, "Evine sığar mı?", ölçü çizimi, sabit satın alma çubuğu, sık sorulanlar
33. [x] Arama önerileri, ölçüye ve bütçeye göre bulma, boş sonuç ve boş sepette alternatif ürünler
34. [x] Panelde Vitrin ekranı: duyuru, ana görsel, banner, bilgi kutusu, WhatsApp, çıkış teklifi
35. [ ] Gerçek ürün fotoğrafları gelince ana görsel ve bannerlara yükleme (panelden, kod gerekmez)
36. [x] Geniş ekran: liste, ürün ve ana sayfa ekranı doldurur; ana görsel ve özel bölümler kenardan kenara
37. [x] Duvarını kur: ölçekli çizim, sığma hesabı, toplam tutar, tek düğmeyle hepsini sepete ekleme
38. [x] Kutudan çıkan dolap, renk kartelası, kayan kategori şeridi, sıralı çok satanlar
39. [x] Boşluk ölçer ve 3 soruda mobilya bulucu: canlı model sayısı arama sayfasıyla aynı filtreden gelir
40. [x] Panelde özel bölümleri tek tek açıp kapatma
41. [x] Ürün görseli standardı 1200x1800: yükleme, küçük görsel, kart ve galeri bu orana göre
42. [x] Kompakt ürün detayı: üç sütun, özellik kutuları, açılır bölümler, ürüne uygulanan kampanyalar
43. [x] Mobil alt menü ve kategori paneli; mobilde kısaltılmış ana sayfa ve ürün sayfası
44. [x] Fotoğraflı vitrin: en çok satan 3 fotoğraflı ürün ve kategori kapakları kendiliğinden gelir
45. [x] Şimdi al düğmesi, görseller arasında oklu geçiş
46. [x] Yeni sepet: Kolay Gelsin logolu kargo bedava barı, gerçek kazancı gösteren kupon önerileri
47. [x] Kupona "Müşteriye göster" ayarı: varsayılan kapalı, influencer kodu gösterilemez
48. [x] Ürün bilgileri sekmeleri: açıklama, özellikler, kutu ve kargo, sorular, yorumlar
49. [x] El ayaklı ipucu dolabı: üründeki gerçek kupon ve kampanyayı söyler, panelden kapatılır
50. [x] Dolaba komut verme: düğmeyle veya yazarak, komuta göre komik tepki
51. [x] Dolapta teklif, ipucu ve komut ayrımı: üçü ayrı görünür; komut ekranı gruplu düğmelerle, kaydırmasız
52. [x] Sitede örnek veri yok; veritabanı testleri ayrı test veritabanında çalışır
53. [x] Ödül çarkı: oranlar açıkça yazar, dilimler oranla orantılı; e-posta başına bir çevirme, kişiye özel tek kullanımlık kupon; hediye ödülü siparişte uyarı olarak görünür; ödüller ve oranlar Vitrin'den yönetilir
54. [x] Varyant birleştirme: ürün listesinde seçilen ürünler tek ürünün renkleri olur; görseller rengine bağlanır, yorum ve sorular taşınır, eski sayfalar yönlenir
55. [x] Trendyol değerlendirmeleri: satıcı panelinden indirilen dosyadan, kaynağı yazılarak ve düşük puanlılar dahil

## Dış bilgi gerektirenler

Bu işlerin kodu elle çalışacak şekilde kurulur, dış bilgi gelince bağlanır:

- **BirFatura API'si:** Belge veya test hesabı gerekiyor. O zamana kadar fatura numarası panelden girilir.
- **Kargo firması API'si:** Firma sözleşmesi ve anahtarı gerekiyor. O zamana kadar takip numarası panelden girilir.
- **Gerçek e-posta servisi:** `.env.local` dosyasına `SMTP_URL` ve `MAIL_FROM` yazılır, kod değişmez. O zamana kadar geliştirmede günlüğe yazılır, yayında kuyrukta bekler.
- **iyzico anahtarları:** Ödeme ve para iadesi gerçek test ortamında denenecek.
