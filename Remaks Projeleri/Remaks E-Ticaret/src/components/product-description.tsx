import { parseDescription, type DescriptionItem, type DescriptionSection } from "@/lib/description";

type Fact = { label: string; value: string };

// Kısa "Etiket: değer" maddeleri (Marka: Remaks) tablo satırı olur; uzun cümleler madde olarak kalır.
function split(items: DescriptionItem[]) {
  const facts: Fact[] = [];
  const bullets: { label: string | null; text: string }[] = [];
  const paragraphs: string[] = [];
  for (const item of items) {
    if (item.kind === "fact") facts.push({ label: item.label, value: item.value });
    else if (item.kind === "bullet" && item.label && item.text.length <= 48) facts.push({ label: item.label, value: item.text });
    else if (item.kind === "bullet") bullets.push(item);
    else paragraphs.push(item.text);
  }
  return { facts, bullets, paragraphs };
}

/** Bilgi tablosu (ölçüler, ürün özellikleri). Tek başına geniş alana yayıldığında sütunlara bölünür. */
function Facts({ facts, wide }: { facts: Fact[]; wide?: boolean }) {
  return (
    <dl className={wide ? "grid gap-x-10 sm:grid-cols-2 xl:grid-cols-3" : ""}>
      {facts.map((fact) => (
        <div key={fact.label + fact.value} className="flex justify-between gap-4 border-b border-line py-2 text-[15px] last:border-b-0">
          <dt className="text-muted">{fact.label}</dt>
          <dd className="price text-right font-semibold">{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Madde listesi: geniş alanda sütunlara akar, kart dar ve uzun kalmaz. */
function Bullets({ bullets, wide }: { bullets: { label: string | null; text: string }[]; wide?: boolean }) {
  return (
    <ul className={wide && bullets.length > 3 ? "gap-x-10 md:columns-2 2xl:columns-3" : ""}>
      {bullets.map((item) => (
        <li key={item.text} className="mb-2 flex break-inside-avoid gap-2.5 text-[15px] leading-relaxed">
          <span aria-hidden className="mt-[9px] size-1.5 shrink-0 rounded-full bg-accent" />
          <span>
            {item.label && <strong className="font-semibold">{item.label}: </strong>}
            {item.text}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Card({ section, wide }: { section: DescriptionSection; wide: boolean }) {
  const { facts, bullets, paragraphs } = split(section.items);
  return (
    <section className={`space-y-3 rounded-2xl bg-paper p-4 md:p-5 ${wide ? "md:col-span-full" : ""}`}>
      <h3 className="font-display text-base font-semibold md:text-lg">{section.heading}</h3>
      {paragraphs.map((text) => <p key={text} className="max-w-[90ch] text-[15px] leading-relaxed">{text}</p>)}
      {bullets.length > 0 && <Bullets bullets={bullets} wide={wide} />}
      {facts.length > 0 && <Facts facts={facts} wide={wide} />}
    </section>
  );
}

/** Kart kısa bir bilgi kutusu mu (ölçüler, özellik tablosu), yoksa uzun bir madde listesi mi? */
const isCompact = (section: DescriptionSection) => {
  const { bullets, paragraphs } = split(section.items);
  return bullets.length <= 3 && paragraphs.length === 0;
};

/**
 * Panele yazılan açıklama. Başlıksız giriş düz metin; başlıklı bölümler kart. Uzun madde listeleri tam
 * genişlikte sütunlara akar, kısa bilgi kutuları yan yana durur. Yan yana koyacak eşi olmayan kart da
 * tam genişliğe yayılır: sağda boşluk, aşağı doğru uzayan dar kart kalmaz.
 */
export function ProductDescription({ text }: { text: string }) {
  const sections = parseDescription(text);
  if (sections.length === 0) return null;
  const titled = sections.filter((section) => section.heading);
  const firstTitled = sections.findIndex((section) => section.heading);
  const intro = firstTitled === -1 ? sections : sections.slice(0, firstTitled);
  // Başlıklı bölümler arasında kalan başlıksız metinler en sona, kartların altına iner.
  const outro = firstTitled === -1 ? [] : sections.slice(firstTitled).filter((section) => !section.heading);
  const compact = titled.filter(isCompact);
  const long = titled.filter((section) => !isCompact(section));

  const plain = (list: DescriptionSection[]) => {
    const { facts, bullets, paragraphs } = split(list.flatMap((section) => section.items));
    return (
      <>
        {paragraphs.map((line) => <p key={line} className="max-w-[90ch] text-[15px] leading-relaxed">{line}</p>)}
        {bullets.length > 0 && <Bullets bullets={bullets} wide />}
        {facts.length > 0 && <Facts facts={facts} wide />}
      </>
    );
  };

  return (
    <div className="space-y-4">
      {intro.length > 0 && <div className="space-y-3">{plain(intro)}</div>}
      {compact.length > 0 && (
        <div className={`grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-2 ${compact.length >= 3 ? "2xl:grid-cols-3" : ""}`}>
          {compact.map((section) => (
            // Tek kalan kısa kart satırı boş bırakmasın diye tam genişliğe yayılır.
            <Card key={section.heading} section={section} wide={compact.length === 1} />
          ))}
        </div>
      )}
      {long.map((section) => <Card key={section.heading} section={section} wide />)}
      {outro.length > 0 && <div className="space-y-3 font-medium">{plain(outro)}</div>}
    </div>
  );
}
