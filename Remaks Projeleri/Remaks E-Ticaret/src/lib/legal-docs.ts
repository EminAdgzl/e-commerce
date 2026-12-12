// Yasal metinler: firma bilgileri ve kargo/teslim kuralları ayarlardan gelir, panelde değişince metin de değişir.
// Metinler genel e-ticaret mevzuatına göre hazırlanmıştır; yayından önce bir hukukçuya okutulması önerilir.
import { formatTry } from "./money";
import type { SiteSettings } from "./settings";

export type LegalDoc = { title: string; sections: { heading?: string; paragraphs: string[] }[] };

export const LEGAL_LINKS = [
  { slug: "mesafeli-satis", title: "Mesafeli satış sözleşmesi" },
  { slug: "on-bilgilendirme", title: "Ön bilgilendirme formu" },
  { slug: "iptal-iade", title: "İptal ve iade koşulları" },
  { slug: "teslimat", title: "Teslimat ve kargo koşulları" },
  { slug: "gizlilik", title: "Gizlilik ve güvenlik politikası" },
  { slug: "aydinlatma", title: "KVKK aydınlatma metni" },
  { slug: "cerez", title: "Çerez politikası" },
  { slug: "uyelik", title: "Üyelik sözleşmesi" },
] as const;

/** Satıcı bilgisi satırları: yalnızca girilmiş alanlar. */
export function sellerLines(company: SiteSettings["company"]) {
  return [
    company.legalName && `Unvan: ${company.legalName}`,
    company.address && `Adres: ${company.address}`,
    company.phone && `Telefon: ${company.phone}`,
    company.email && `E-posta: ${company.email}`,
    company.kep && `KEP: ${company.kep}`,
    (company.taxOffice || company.taxNumber) && `Vergi dairesi / numarası: ${[company.taxOffice, company.taxNumber].filter(Boolean).join(" / ")}`,
    company.mersis && `MERSİS: ${company.mersis}`,
  ].filter((line): line is string => Boolean(line));
}

export function legalDoc(slug: string, site: SiteSettings): LegalDoc | null {
  const seller = sellerLines(site.company);
  const sellerSection = { heading: "Satıcı bilgileri", paragraphs: seller.length ? seller : ["Satıcı: Remaks Mobilya."] };
  const name = site.company.legalName || "Remaks Mobilya";
  const contact = [site.company.phone, site.company.email].filter(Boolean).join(" veya ") || "İletişim sayfasındaki kanallar";
  const freeShip = site.shipping.freeMinKurus > 0 ? `${formatTry(site.shipping.freeMinKurus)} ve üzeri siparişlerde kargo ücretsizdir; altındaki siparişlerde kargo ücreti ürünlerin desisine göre hesaplanır ve ödeme adımında gösterilir.` : "Kargo ücreti ürünlerin desisine göre hesaplanır ve ödeme adımında gösterilir.";

  switch (slug) {
    case "on-bilgilendirme":
      return {
        title: "Ön bilgilendirme formu",
        sections: [
          sellerSection,
          { heading: "Ürün ve fiyat", paragraphs: ["Ürünlerin temel özellikleri ürün sayfasında, vergiler dahil toplam fiyatı, kargo ücreti ve teslim süresi sipariş özetinde gösterilir. Fiyatlara KDV dahildir."] },
          { heading: "Ödeme", paragraphs: ["Ödeme, lisanslı ödeme kuruluşunun (iyzico veya PayTR) güvenli sayfasında kredi kartı, banka kartı ya da sunulduğu durumda havale/EFT ile yapılır. Kart bilgileri satıcı tarafından görülmez ve saklanmaz."] },
          { heading: "Teslimat", paragraphs: ["Stokta bulunan ürünler ürün sayfasında belirtilen iş günü içinde, stokta bulunmayan ürünler üretim süresi sonunda kargoya verilir. Kargoya veriliş tarihi sipariş özetinde yazar. Yasal azami teslim süresi 30 gündür."] },
          { heading: "Cayma hakkı", paragraphs: ["Tüketici, ürünü teslim aldığı günden itibaren 14 gün içinde gerekçe göstermeden ve cezai şart ödemeden cayma hakkını kullanabilir. Tüketicinin istekleri doğrultusunda kişiye özel üretilen ürünlerde (örneğin özel ölçüyle kesilen raflar) cayma hakkı kullanılamaz; bu durum siparişten önce belirtilir."] },
          { heading: "Şikâyet ve itiraz", paragraphs: [`Talepler için ${contact} üzerinden bize ulaşabilirsin. Uyuşmazlıklarda, Ticaret Bakanlığınca ilan edilen parasal sınırlar dahilinde Tüketici Hakem Heyetleri, bu sınırların üzerinde Tüketici Mahkemeleri yetkilidir.`] },
        ],
      };
    case "mesafeli-satis":
      return {
        title: "Mesafeli satış sözleşmesi",
        sections: [
          { heading: "1. Taraflar", paragraphs: [...seller, "Alıcı: Siparişi veren ve sipariş sırasında ad, adres ve iletişim bilgilerini bildiren kişidir."] },
          { heading: "2. Konu", paragraphs: ["Bu sözleşme, alıcının sitede elektronik ortamda verdiği siparişe konu ürünlerin satışı ve teslimine ilişkin tarafların hak ve yükümlülüklerini, 6502 sayılı Tüketicinin Korunması Hakkında Kanun ve Mesafeli Sözleşmeler Yönetmeliği hükümlerine göre düzenler."] },
          { heading: "3. Ürün, fiyat ve ödeme", paragraphs: ["Ürünün türü, miktarı, rengi, KDV dahil satış bedeli ve kargo ücreti sipariş özetinde ve alıcıya gönderilen sipariş e-postasında yer alır. Ödeme, ödeme kuruluşunun güvenli sayfasında yapılır. Taksitli ödemelerde vade farkı varsa ödeme adımında gösterilir."] },
          { heading: "4. Teslimat", paragraphs: ["Ürün, alıcının bildirdiği adrese kargo ile teslim edilir. Stokta bulunan ürünler ürün sayfasında belirtilen sürede, stokta bulunmayanlar üretim süresi sonunda kargoya verilir; teslim süresi 30 günü aşamaz. Teslimde paketin hasarlı olması halinde alıcı kargo görevlisine tutanak tutturmalıdır.", freeShip] },
          { heading: "5. Cayma hakkı", paragraphs: ["Alıcı, ürünü teslim aldığı tarihten itibaren 14 gün içinde gerekçe göstermeden cayma hakkını kullanabilir. Talep, hesabımdaki sipariş üzerinden veya iletişim kanallarından iletilir. Ürün, faturası ve mümkünse orijinal ambalajıyla iade edilir. Cayma bildiriminin satıcıya ulaşmasından itibaren 14 gün içinde ödeme, alınan ödeme aracıyla iade edilir.", "Alıcının istekleri veya kişisel ihtiyaçları doğrultusunda hazırlanan ürünlerde (özel ölçü kesim vb.) cayma hakkı kullanılamaz."] },
          { heading: "6. Ayıplı ürün", paragraphs: ["Ürün ayıplı çıkarsa alıcı, 6502 sayılı Kanun'un 11. maddesindeki seçimlik haklarından (bedel iadesi, indirim, ücretsiz onarım veya değişim) birini kullanabilir."] },
          { heading: "7. Uyuşmazlık", paragraphs: ["Uyuşmazlıklarda Tüketici Hakem Heyetleri ve Tüketici Mahkemeleri yetkilidir. Alıcı, siparişi onaylamadan önce bu sözleşmeyi ve ön bilgilendirme formunu okuyup kabul eder."] },
        ],
      };
    case "iptal-iade":
      return {
        title: "İptal ve iade koşulları",
        sections: [
          { heading: "Sipariş iptali", paragraphs: ["Kargoya verilmemiş siparişini hesabındaki sipariş sayfasından veya bize ulaşarak iptal edebilirsin. Ödemen, ödeme kuruluşu üzerinden aynı karta iade edilir; kartına yansıma süresi bankana göre değişir."] },
          { heading: "14 gün cayma hakkı", paragraphs: ["Ürünü teslim aldığın günden itibaren 14 gün içinde gerekçe göstermeden iade edebilirsin. İade talebini hesabındaki siparişin üzerinden açarsın; sana iade kodu ve kargo bilgisi iletilir.", "İade edilen ürün kurulmamış, kullanılmamış ve mümkünse orijinal kolisinde olmalıdır. Ürün bize ulaşıp kontrol edildikten sonra en geç 14 gün içinde ödemen iade edilir."] },
          { heading: "Hasarlı veya eksik ürün", paragraphs: ["Kargo teslimi sırasında koli hasarlıysa kargo görevlisine tutanak tutturup teslim almamanı öneririz. Ürün içinden hasarlı veya eksik parça çıkarsa fotoğrafıyla birlikte bize bildir; parça gönderimi, değişim veya iade masrafsız yapılır."] },
          { heading: "İade edilemeyen ürünler", paragraphs: ["Senin verdiğin ölçüye göre özel olarak kesilen veya üretilen ürünler kişiye özel olduğu için cayma hakkı kapsamında iade edilemez. Ayıplı çıkmaları halinde yasal hakların saklıdır."] },
          { heading: "İletişim", paragraphs: [`İade ve iptal için: ${contact}.`] },
        ],
      };
    case "teslimat":
      return {
        title: "Teslimat ve kargo koşulları",
        sections: [
          { heading: "Kargoya veriliş", paragraphs: [`Stokta bulunan ürünler ${site.company.workingHours ? "iş günlerinde" : ""} ürün sayfasında belirtilen sürede (genellikle 2 iş günü), stokta olmayan ürünler senin için üretilip üretim süresi sonunda kargoya verilir. Tahmini kargoya veriliş tarihi ürün sayfasında ve sipariş özetinde yazar.`] },
          { heading: "Kargo ücreti", paragraphs: [freeShip] },
          { heading: "Teslim", paragraphs: ["Siparişin anlaşmalı kargo firmasıyla adresine teslim edilir. Kargo takip numarası e-postayla ve hesabındaki sipariş sayfasında paylaşılır. Ürünler demonte, montaj şeması ve bağlantı parçalarıyla birlikte gelir.", "Teslim sırasında koliyi kontrol et; hasar varsa kargo görevlisine tutanak tutturmadan teslim alma."] },
          { heading: "Teslimat bölgesi", paragraphs: ["Türkiye'nin tüm illerine gönderim yapılır. Yurt dışına gönderim yapılmamaktadır."] },
        ],
      };
    case "gizlilik":
      return {
        title: "Gizlilik ve güvenlik politikası",
        sections: [
          { heading: "Ödeme güvenliği", paragraphs: ["Kartlı ödemeler BDDK lisanslı ödeme kuruluşları iyzico ve PayTR'nin güvenli altyapısında, 3D Secure doğrulamasıyla yapılır. Kart numaran, son kullanma tarihin ve güvenlik kodun sitemize ulaşmaz ve saklanmaz.", "Sitemizle aranızdaki tüm veri alışverişi SSL sertifikasıyla şifrelenir."] },
          { heading: "Kişisel veriler", paragraphs: ["Sipariş için verdiğin ad, adres, telefon ve e-posta bilgilerin yalnızca siparişini teslim etmek, faturalandırmak ve seninle iletişim kurmak için kullanılır; kargo firması ve ödeme kuruluşu dışında üçüncü kişilerle paylaşılmaz. Ayrıntılar KVKK aydınlatma metninde yer alır."] },
          { heading: "Hesap güvenliği", paragraphs: ["Şifren geri döndürülemez biçimde saklanır, bizim tarafımızdan da görülemez. Şifreni kimseyle paylaşma; hesabında tanımadığın bir işlem görürsen bize hemen bildir."] },
          { heading: "İletişim izni", paragraphs: ["Kampanya e-postaları yalnızca izin verirsen gönderilir; iznini hesabından istediğin zaman geri alabilirsin."] },
        ],
      };
    case "aydinlatma":
      return {
        title: "KVKK aydınlatma metni",
        sections: [
          { heading: "Veri sorumlusu", paragraphs: [`6698 sayılı Kişisel Verilerin Korunması Kanunu kapsamında veri sorumlusu ${name}'dır.`, ...seller.filter((line) => !line.startsWith("Unvan"))] },
          { heading: "İşlenen veriler ve amaçları", paragraphs: ["Kimlik ve iletişim bilgilerin (ad, soyad, e-posta, telefon, adres), sipariş ve işlem bilgilerin; üyeliğini yönetmek, siparişini almak, teslim etmek, faturalandırmak ve yasal yükümlülüklerimizi yerine getirmek amacıyla, sözleşmenin ifası ve hukuki yükümlülük hukuki sebeplerine dayanarak işlenir. Pazarlama iletileri yalnızca açık rızanla gönderilir."] },
          { heading: "Aktarım", paragraphs: ["Veriler; teslimat için kargo firmalarına, ödeme için ödeme kuruluşlarına (iyzico, PayTR), fatura için e-fatura hizmet sağlayıcısına ve yasal talep halinde yetkili kamu kurumlarına aktarılabilir."] },
          { heading: "Saklama süresi", paragraphs: ["Sipariş ve fatura kayıtları ilgili mevzuatın öngördüğü süre (10 yıl) boyunca, üyelik bilgileri üyelik süresince saklanır; süre dolunca silinir veya anonimleştirilir."] },
          { heading: "Hakların", paragraphs: [`KVKK'nın 11. maddesi kapsamında verilerinin işlenip işlenmediğini öğrenme, düzeltilmesini veya silinmesini isteme ve diğer haklarını kullanmak için ${site.company.email || "e-posta"}${site.company.kep ? ` veya KEP adresimiz ${site.company.kep}` : ""} üzerinden başvurabilirsin.`] },
        ],
      };
    case "cerez":
      return {
        title: "Çerez politikası",
        sections: [
          { paragraphs: ["Sitemiz, sepetini ve oturumunu hatırlamak gibi çalışması için zorunlu çerezler kullanır. Bu çerezler olmadan sepet ve ödeme çalışmaz.", "Reklam veya takip amaçlı üçüncü taraf çerezleri kullanılmamaktadır. Kullanılırsa önce senden izin istenir.", "Tarayıcının ayarlarından çerezleri silebilir veya engelleyebilirsin; bu durumda sepet ve giriş gibi işlevler çalışmayabilir."] },
        ],
      };
    case "uyelik":
      return {
        title: "Üyelik sözleşmesi",
        sections: [
          { paragraphs: [`Bu sözleşme, siteye üye olan kişi ile ${name} arasında, üyeliğin koşullarını düzenler.`, "Üye, kayıt sırasında verdiği bilgilerin doğru olduğunu ve hesabının güvenliğinden kendisinin sorumlu olduğunu kabul eder.", "Üyelik ücretsizdir. Üye, dilediği zaman hesabını kapatabilir; yasal saklama yükümlülüğü olan sipariş kayıtları dışındaki bilgileri silinir.", "Üye, siteyi hukuka ve genel ahlaka aykırı amaçlarla kullanamaz. Ürün yorumları ve soruları, yayın kurallarına aykırıysa yayımlanmayabilir.", "Satıcı, kampanya ve çark gibi üyelere özel avantajların koşullarını önceden duyurarak değiştirebilir. Kazanılmış kuponların süresi ve koşulları kupon üzerinde yazdığı gibi geçerlidir."] },
        ],
      };
    default:
      return null;
  }
}
