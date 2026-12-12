import assert from "node:assert/strict";
import { test } from "node:test";
import { parseDescription } from "./description";

test("açıklama: başlık, madde ve etiketli satırlar ayrılır, metin değişmez", () => {
  const sections = parseDescription(
    "Giriş cümlesi. İkinci cümle!\r\n\r\n🌟 Öne Çıkan Özellikler\n• Dayanıklı Gövde: Uzun ömürlüdür.\n- Etiketsiz madde\n\n📏 Ürün Ölçüleri\nYükseklik: 170 cm\nGenişlik / Taban Çapı: 70 cm\n\nSon söz, hemen al!",
  );
  assert.deepEqual(sections, [
    { heading: null, items: [{ kind: "paragraph", text: "Giriş cümlesi. İkinci cümle!" }] },
    {
      heading: "🌟 Öne Çıkan Özellikler",
      items: [
        { kind: "bullet", label: "Dayanıklı Gövde", text: "Uzun ömürlüdür." },
        { kind: "bullet", label: null, text: "Etiketsiz madde" },
      ],
    },
    {
      heading: "📏 Ürün Ölçüleri",
      items: [
        { kind: "fact", label: "Yükseklik", value: "170 cm" },
        { kind: "fact", label: "Genişlik / Taban Çapı", value: "70 cm" },
      ],
    },
    { heading: null, items: [{ kind: "paragraph", text: "Son söz, hemen al!" }] },
  ]);
});

test("açıklama: noktayla biten veya tek satırlık blok başlık sayılmaz, boş metin boş döner", () => {
  assert.deepEqual(parseDescription("Bu bir cümle.\nDevamı da var."), [
    { heading: null, items: [{ kind: "paragraph", text: "Bu bir cümle." }, { kind: "paragraph", text: "Devamı da var." }] },
  ]);
  assert.deepEqual(parseDescription("Kısa başlık gibi"), [{ heading: null, items: [{ kind: "paragraph", text: "Kısa başlık gibi" }] }]);
  assert.deepEqual(parseDescription("  \n\n "), []);
});

test("açıklama: tek satıra sıkışmış pazaryeri listesi ve baştaki ölçüler ayrılır", () => {
  const sections = parseDescription(
    "YÜKSEKLİK: 169 cm -GENİŞLİK: 93 cm -DERİNLİK: 20,5 cm -Koli içinde gelir.; -Ürün 18mm levhadır.; -E1 standardındadır.\n\nÜrün Özellikleri • Marka: Remaks • Ürün Tipi: Kitaplık • Kolay temizlenir",
  );
  assert.deepEqual(sections, [
    {
      heading: "Özellikler",
      items: [
        { kind: "bullet", label: null, text: "Koli içinde gelir." },
        { kind: "bullet", label: null, text: "Ürün 18mm levhadır." },
        { kind: "bullet", label: null, text: "E1 standardındadır." },
      ],
    },
    {
      heading: "Ölçüler",
      items: [
        { kind: "fact", label: "Yükseklik", value: "169 cm" },
        { kind: "fact", label: "Genişlik", value: "93 cm" },
        { kind: "fact", label: "Derinlik", value: "20,5 cm" },
      ],
    },
    {
      heading: "Ürün Özellikleri",
      items: [
        { kind: "bullet", label: "Marka", text: "Remaks" },
        { kind: "bullet", label: "Ürün Tipi", text: "Kitaplık" },
        { kind: "bullet", label: null, text: "Kolay temizlenir" },
      ],
    },
  ]);
});
