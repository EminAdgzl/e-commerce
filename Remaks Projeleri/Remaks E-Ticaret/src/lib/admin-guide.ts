import type { Permission } from "./permissions";

/**
 * Panelin bölümleri ve her bölümün kullanım rehberi. Kenar menü, üst çubuk ve "Nasıl kullanılır?"
 * penceresi buradan beslenir; yeni personel tek tek anlatılmadan paneli kendi öğrenebilsin diye yazıldı.
 */
export type GuideSection = {
  href: string;
  label: string;
  group: "Satış" | "Katalog" | "Pazarlama" | "Müşteriler" | "Yönetim";
  permission?: Permission;
  badge?: "orders" | "returns" | "content" | "alerts" | "wholesale";
  exact?: boolean;
  /** Üst çubukta başlığın altında görünen tek cümle. */
  summary: string;
  /** Rehber penceresindeki adımlar: sırayla yapılacak işler. */
  steps: string[];
  /** Sık yapılan hatalar ve kısayollar. */
  tips?: string[];
};

export const GUIDE_GROUPS: GuideSection["group"][] = ["Satış", "Katalog", "Pazarlama", "Müşteriler", "Yönetim"];

export const GUIDE: GuideSection[] = [
  {
    href: "/admin",
    label: "Ana sayfa",
    group: "Satış",
    exact: true,
    summary: "Bugün yapılacak işler ve satışın genel durumu.",
    steps: [
      "Üstteki renkli kutular bugün bekleyen işlerindir. Sayı varsa kutuya tıkla, ilgili liste açılır.",
      "Kırmızı kutu geciken siparişleri gösterir: önce onlarla ilgilen.",
      "Satış rakamlarını yalnızca rapor yetkisi olanlar görür. Dönemi sağ üstten 7, 30 veya 90 gün seçebilirsin.",
      "Stoğu azalan ürünler listesinden ürüne tıklayıp stoğu hemen güncelleyebilirsin.",
    ],
    tips: ["Sayılar dakikada bir kendiliğinden yenilenir, sayfayı yenilemene gerek yok."],
  },
  {
    href: "/admin/siparisler",
    label: "Siparişler",
    group: "Satış",
    permission: "orders",
    badge: "orders",
    summary: "Gelen siparişleri hazırla, kargoya ver ve takip et.",
    steps: [
      "\"Yeni\" sekmesi ödemesi alınmış, işlem bekleyen siparişlerdir. Siparişe tıklayıp ürünleri kontrol et.",
      "Paketlemeye başlayınca durumu \"Hazırlanıyor\" yap. Birden çok sipariş için soldaki kutuları işaretleyip toplu değiştirebilirsin.",
      "Kargo için siparişi aç, \"Kargo fiyatlarını getir\"e bas, firmayı seç ve \"Barkod oluştur\" de. \"Etiketi yazdır\" ile etiketi koliye yapıştır. Kargo firması paketi alınca sipariş kendiliğinden \"Kargoda\", teslimde \"Teslim edildi\" olur; müşteriye e-posta gider.",
      "Müşteri teslim alınca durumu \"Teslim edildi\" yap. Puan bu adımda müşteriye yüklenir.",
      "Havale siparişlerinde para hesaba geçince listedeki \"Havale geldi\" düğmesine bas; gelmezse \"Havale gelmedi\".",
    ],
    tips: [
      "Etiket yazdırmak için sipariş sayfasındaki yazdır düğmesini kullan.",
      "Sipariş numarası, müşteri adı veya takip numarasıyla üstteki arama kutusundan da arayabilirsin.",
      "İptal yalnızca kargoya verilmeden yapılabilir. Kart ödemelerinde para iadesini ayrıca iyzico'dan yapman gerekir.",
    ],
  },
  {
    href: "/admin/iadeler",
    label: "İadeler",
    group: "Satış",
    permission: "returns",
    badge: "returns",
    summary: "Müşterinin açtığı iade taleplerini onayla, ürünü teslim al, parayı iade et.",
    steps: [
      "Yeni talebi oku: neden ve fotoğraf varsa kontrol et. Uygunsa \"Onayla\", değilse gerekçe yazıp \"Reddet\".",
      "Ürün depoya ulaşınca \"Ürün teslim alındı\" düğmesine bas.",
      "Kartla ödenmiş siparişte \"iyzico'dan iade et\" düğmesi parayı müşterinin kartına gönderir.",
      "Parayı başka yoldan (havale) gönderdiysen \"Elle iade edildi olarak işaretle\" yalnızca kaydı tutar, para göndermez.",
    ],
    tips: ["Müşterinin kullandığı puanlar ve kazandığı puanlar iade tutarına göre kendiliğinden düzeltilir."],
  },
  {
    href: "/admin/toptan",
    label: "Toptan teklifler",
    group: "Satış",
    permission: "orders",
    badge: "wholesale",
    summary: "Firmaların toptan fiyat talepleri: teklif hazırla, gönder, sonucunu işaretle.",
    steps: [
      "\"Yeni\" sekmesindeki talebe tıkla. Firma, istenen ürünler ve adetler açılır.",
      "Her satıra toptan birim fiyatı yaz. Site fiyatı yanında görünür; \"Hepsine % indirim\" ile tek seferde doldurabilirsin.",
      "Kargo, teslim süresi, ödeme şekli ve geçerlilik tarihini yaz, istersen müşteriye not ekle.",
      "\"Teklifi gönder\" müşteriye e-posta ile teklif bağlantısını yollar. Müşteri bağlantıdan onaylarsa sana bildirim gelir.",
      "Satış gerçekleşince \"Satışa döndü\", olmazsa \"Olmadı\" olarak işaretle.",
    ],
    tips: [
      "Teklifi düzeltip yeniden gönderebilirsin; müşteri her zaman son teklifi görür.",
      "İç notlar müşteriye görünmez: arama sonucunu, pazarlığı buraya yaz.",
    ],
  },
  {
    href: "/admin/bildirimler",
    label: "Bildirimler",
    group: "Satış",
    badge: "alerts",
    summary: "Yeni sipariş, iade ve inceleme gerektiren durumların listesi.",
    steps: ["Bildirime tıklayınca ilgili siparişe veya iadeye gidersin.", "İşini bitirdiğinde \"Tümünü okundu yap\" ile listeyi temizle."],
  },
  {
    href: "/admin/urunler",
    label: "Ürünler",
    group: "Katalog",
    permission: "products",
    summary: "Ürün ekle, fiyat ve stok güncelle, toplu işlem yap.",
    steps: [
      "Fiyat, eski fiyat, stok ve süreleri listede doğrudan değiştirebilirsin: kutuya yaz, Enter'a bas. Yeşil tik kaydedildi demek.",
      "\"Eski fiyat\" yazarsan sitede üstü çizili görünür ve fark indirim olarak gösterilir. Boş bırakırsan indirim görünmez.",
      "Ürünün tüm bilgileri, görselleri ve renkleri için satırdaki \"Düzenle\"ye tıkla.",
      "Birden çok ürünü işaretleyip üstteki toplu işlemle fiyatı yüzde artırabilir, stoğu veya durumu değiştirebilirsin.",
      "Aynı ürünün renkleri ayrı ayrı görünüyorsa hepsini işaretleyip \"Renkleri tek üründe birleştir\" seç.",
    ],
    tips: ["Yeni ürün eklemek için sağ üstteki \"Yeni ürün\"ü, çok sayıda ürün için Excel ile içe aktarmayı kullan.", "Taslak ürünler sitede görünmez; hazır olunca durumu \"Yayında\" yap."],
  },
  {
    href: "/admin/kategoriler",
    label: "Kategoriler",
    group: "Katalog",
    permission: "products",
    summary: "Sitedeki menü ve kategori yapısı.",
    steps: ["Ana kategori menüde görünür, alt kategoriler onun altında listelenir.", "Adını değiştirdiğin kategori sitede hemen güncellenir. İçinde ürün olan kategoriyi silmeden önce ürünleri taşı."],
  },
  {
    href: "/admin/gorseller",
    label: "Görsel merkezi",
    group: "Katalog",
    permission: "products",
    summary: "Görselleri toplu yükle, ürünlere eşleştir, görseli eksik ürünleri bul.",
    steps: [
      "\"Toplu görsel yükle\" ile çok sayıda fotoğrafı bir kerede yükle.",
      "Dosya adında stok kodu veya barkod varsa görsel o ürüne kendiliğinden eşleşir.",
      "Görseli olmayan ürünler listede ayrı sekmede görünür; önce onları tamamla.",
    ],
    tips: ["Fotoğraflar otomatik olarak sıkıştırılır ve konum gibi gizli bilgileri silinir."],
  },
  {
    href: "/admin/oneriler",
    label: "Öneriler",
    group: "Katalog",
    permission: "products",
    summary: "Çok bakılan ama az satan ürünler gibi satışı artıracak fikirler.",
    steps: ["Listedeki her öneri son 30 ve 90 günün verisinden hesaplanır.", "Öneriye tıklayıp ürünün fiyatını, görselini veya açıklamasını güncelle."],
  },
  {
    href: "/admin/kampanyalar",
    label: "Kampanyalar",
    group: "Pazarlama",
    permission: "promotions",
    summary: "İndirim kampanyaları ve kupon kodları.",
    steps: [
      "\"Yeni kampanya\" ile indirim türünü seç: yüzde, tutar, kargo bedava veya X al Y öde.",
      "Kampanya kuponsuz ise koşulu tutan her sepete kendiliğinden uygulanır. Kuponlu ise müşteri kodu girer.",
      "Başlangıç ve bitiş tarihini, en az sepet tutarını ve hangi ürün/kategorilerde geçerli olduğunu ayarla.",
      "Kampanya sayfasında kaç kez kullanıldığını ve ne kadar indirim verildiğini görürsün.",
    ],
    tips: ["Bir kuponu tek kişiye özel yapabilir veya kullanım sayısını sınırlayabilirsin."],
  },
  {
    href: "/admin/kampanyalar/cark",
    label: "Çark sonuçları",
    group: "Pazarlama",
    permission: "promotions",
    summary: "Ödül çarkını kim çevirdi, ne çıktı, kodunu kullandı mı.",
    steps: [
      "Her çevirmede müşteriye özel, tek kullanımlık bir kod üretilir. Bu kodlar kampanya listesinde görünmez, burada listelenir.",
      "Üstteki sekmelerle kullanılan, kullanılmayı bekleyen ve süresi dolan kodları ayırabilirsin.",
      "Kod bir siparişte kullanıldıysa sipariş numarasına tıklayıp siparişi açabilirsin.",
      "Ödüllerin oranlarını değiştirmek için \"Çark ödüllerini düzenle\" ile Vitrin'e git.",
    ],
  },
  {
    href: "/admin/influencerlar",
    label: "Influencerlar",
    group: "Pazarlama",
    permission: "promotions",
    summary: "Influencer ortaklar, kupon kodları ve komisyon ödemeleri.",
    steps: [
      "Ortağı ekle, komisyon oranını yaz ve ona özel kupon kodu bağla.",
      "Ortağın satışları ve komisyonu 14 günlük cayma süresi geçince \"kesinleşti\" olur. Açık iadesi olan sipariş kesinleşmez.",
      "Ödeme yaptığında tutarı \"Ödemeyi kaydet\" ile gir; bakiye kendiliğinden düşer.",
      "Ortağa kendi satışlarını görebileceği portal bağlantısını gönderebilirsin.",
    ],
  },
  {
    href: "/admin/odalar",
    label: "Kombin odalar",
    group: "Pazarlama",
    permission: "promotions",
    summary: "Ürünlerinden hazır oda takımları: müşteri tek tıkla hepsini sepete ekler.",
    steps: [
      "\"Yeni oda\" ile adını ve kısa açıklamasını yaz, en az 2 ürün ekle.",
      "Kapak için ürünlerden birinin fotoğrafını seç.",
      "İndirim istersen Kampanyalar'da \"Takımı tamamla\" kampanyası aç ve burada seç.",
    ],
  },
  {
    href: "/admin/rehber",
    label: "Rehber yazıları",
    group: "Pazarlama",
    permission: "content",
    summary: "Blog yazıları: Google'dan ziyaretçi getirir, yazının içine ürün kartı konur.",
    steps: [
      "\"Yeni yazı\" ile başlığı ve özeti yaz.",
      "Araç çubuğundan başlık, liste, ipucu ve görsel ekle; \"Yazıya ürün kartı ekle\" ile ürün seç.",
      "\"Önizle\" ile kontrol et, \"Yayınla\" de.",
    ],
  },
  {
    href: "/admin/bildirim-gonder",
    label: "Uygulama bildirimi",
    group: "Pazarlama",
    permission: "promotions",
    summary: "Bildirim açan müşterilerin telefonuna kampanya ve duyuru gönder.",
    steps: [
      "Başlık ve kısa metin yaz, dokununca açılacak sayfayı seç.",
      "Önce önizlemeyi kontrol et, sonra gönder. Çok sık gönderme: haftada 1-2 bildirim yeterli.",
    ],
  },
  {
    href: "/admin/hediye-kartlari",
    label: "Hediye kartları",
    group: "Müşteriler",
    permission: "customers",
    summary: "Satılan dijital hediye kartları ve kullanılma durumları.",
    steps: ["Ödeme alınınca kod alıcıya e-postayla gider.", "Kod kullanılınca tutar müşterinin RemiPara cüzdanına yüklenir."],
  },
  {
    href: "/admin/vitrin",
    label: "Vitrin",
    group: "Pazarlama",
    permission: "settings",
    summary: "Ana sayfa bannerları, duyuru şeridi, ödül çarkı ve maskot.",
    steps: [
      "Duyuru şeridine kısa mesajlar ekle (örneğin kargo bedava sınırı).",
      "Bannerlara görsel, başlık ve bağlantı ver; sıralamayı değiştirebilirsin.",
      "Ödül çarkında dilimleri, şanslarını ve ödülleri düzenle. Çarkı ve maskotu buradan kapatıp açabilirsin.",
    ],
    tips: ["Kaydettiğin değişiklik sitede hemen görünür; önce siteyi açıp kontrol et."],
  },
  {
    href: "/admin/soru-yorum",
    label: "Soru ve yorum",
    group: "Müşteriler",
    permission: "content",
    badge: "content",
    summary: "Ürün soruları, özel ölçü talepleri ve müşteri yorumları.",
    steps: [
      "Bekleyen sorulara cevap yaz. Cevap ürün sayfasında ve müşterinin Hesabım > Sorularım sayfasında görünür.",
      "Özel ölçü raf talepleri de burada soru olarak gelir; fiyatı cevap olarak yaz.",
      "Yorumları okuyup uygunsa yayınla, uygunsuzsa reddet.",
    ],
  },
  {
    href: "/admin/musteriler",
    label: "Müşteriler",
    group: "Müşteriler",
    permission: "customers",
    summary: "Üye müşteriler, siparişleri ve puanları.",
    steps: ["Müşteriyi adı, e-postası veya telefonuyla ara.", "Müşteriye tıklayınca siparişlerini, adreslerini ve puan bakiyesini görürsün."],
  },
  {
    href: "/admin/musteri-gruplari",
    label: "Müşteri grupları",
    group: "Müşteriler",
    permission: "customers",
    summary: "Belirli müşterilere özel kampanya yapmak için gruplar.",
    steps: ["Grup oluştur ve e-posta adreslerini yapıştırarak üye ekle.", "Kampanya oluştururken bu grubu seçersen indirim yalnızca grup üyelerine uygulanır."],
  },
  {
    href: "/admin/raporlar",
    label: "Raporlar",
    group: "Yönetim",
    permission: "reports",
    summary: "Ciro, ürün ve kampanya raporları; Excel'e aktarma.",
    steps: ["Tarih aralığını seç, rapor tabloları güncellenir.", "Her tablonun yanındaki \"CSV\" düğmesiyle raporu Excel'de açılabilen dosya olarak indir."],
  },
  {
    href: "/admin/personel",
    label: "Personel",
    group: "Yönetim",
    permission: "staff",
    summary: "Panel hesapları ve yetkileri.",
    steps: [
      "Her çalışana ayrı hesap aç; şifre paylaşımı yapma.",
      "Rolü işe göre seç: depo yalnızca sipariş ve iade, pazarlama kampanya ve içerik, muhasebe raporlar.",
      "İşten ayrılan kişinin hesabını kapat; açık oturumları hemen düşer.",
    ],
  },
  {
    href: "/admin/ayarlar",
    label: "Ayarlar",
    group: "Yönetim",
    permission: "settings",
    summary: "Kargo, taksit, havale, puan sistemi, firma bilgileri ve yönlendirmeler.",
    steps: [
      "Kargo ücretini ve kargo bedava sınırını ayarla.",
      "Havale/EFT için banka hesaplarını ve havale indirim oranını gir.",
      "Puan sisteminde üyelik, ilk alışveriş ve her alışveriş puanlarını belirle (1 puan = 1 TL).",
      "Firma bilgileri sitenin alt kısmında ve yasal metinlerde kullanılır.",
    ],
  },
];

/** Adrese karşılık gelen bölüm: en uzun eşleşen yol seçilir (örneğin /admin/urunler/12 → Ürünler). */
export function guideFor(pathname: string): GuideSection {
  const matches = GUIDE.filter((section) => (section.exact ? pathname === section.href : pathname === section.href || pathname.startsWith(`${section.href}/`)));
  return matches.sort((a, b) => b.href.length - a.href.length)[0] ?? GUIDE[0];
}
