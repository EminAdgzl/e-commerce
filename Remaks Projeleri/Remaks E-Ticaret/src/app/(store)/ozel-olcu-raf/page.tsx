import { ArrowRight, MessageSquareText, Ruler, Scissors, Truck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ShelfAssembly } from "@/components/box-assembly";
import { CustomShelfForm } from "@/components/custom-shelf-form";
import { MascotHints } from "@/components/shop-mascot";
import { getCurrentCustomer } from "@/lib/customer-auth";
import { customerQuestions, listPublicQuestions } from "@/lib/engagement";
import { customShelfProduct } from "@/lib/merchandising";
import { formatTry } from "@/lib/money";

export const metadata: Metadata = {
  title: "Özel ölçü raf",
  description: "Dolabının içine tam oturan raf: ölçünü yaz, 18 mm suntalam raf milimetrik kesilip kapına gelsin. Fiyatı ölçüne göre hesaplayıp soru-cevaptan yazarız.",
  alternates: { canonical: "/ozel-olcu-raf" },
};

const STEPS = [
  { Icon: Ruler, title: "Ölç", text: "Dolabının iç genişliğini ve derinliğini ölç." },
  { Icon: MessageSquareText, title: "Fiyat iste", text: "Ölçülerini, adetlerini ve rengi aşağıya yaz. Fiyatı soru-cevap üzerinden yazarız, bu sayfada görürsün." },
  { Icon: Scissors, title: "Kesilir", text: "Onaylayınca raflar milimetrik kesilir, kenarları bantlanır." },
  { Icon: Truck, title: "Kapına gelir", text: "Koliyle gelir; pimleri tak, rafları oturt." },
];

/** Özel ölçü raf: tek sayfada nasıl çalıştığı, ölçü formu ve daha önce fiyatı verilmiş talepler. */
export default async function CustomShelfPage() {
  const [product, customer] = await Promise.all([customShelfProduct(), getCurrentCustomer()]);
  const mine = product && customer ? await customerQuestions(customer.id, product.id) : [];
  const answered = product ? (await listPublicQuestions(product.id)).filter((question) => question.question.startsWith("Özel ölçü raf talebi")).slice(0, 6) : [];
  const colors = product ? [...new Map(product.variants.map((variant) => [variant.colorName, variant.colorHex])).entries()].map(([name, hex]) => ({ name, hex })) : [];
  const from = product ? Math.min(...product.variants.map((variant) => variant.priceKurus)) : null;
  const firstVariant = product?.variants[0];

  return (
    <>
      <MascotHints
        hints={[
          { text: "Ölçüyü dolabın içinden al: iç genişlikten 2–3 mm eksik yazman yeterli." },
          { text: "Birden fazla ölçün varsa \"Ölçü ekle\" ile hepsini tek talepte gönder." },
        ]}
      />
      <section className="band !mt-0 bg-[#e3cfc0]">
        <div className="wrap">
          <p className="text-sm font-semibold tracking-wide text-[#a16207] uppercase">Ölçüye göre kesim</p>
          {product && firstVariant ? (
            <ShelfAssembly product={{ slug: product.slug, name: product.name, priceKurus: firstVariant.priceKurus, colorHex: firstVariant.colorHex, images: product.images, colorName: firstVariant.colorName, artKind: product.artKind }} />
          ) : (
            <h1 className="section-title">Özel ölçü raf</h1>
          )}
        </div>
      </section>

      <div className="wrap mt-[clamp(28px,3vw,56px)] grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(380px,40%)] lg:gap-10">
        <div>
          <h1 className="section-title">Dolabına tam oturan raf</h1>
          <p className="mt-2 max-w-[60ch] text-[clamp(15px,1.05vw,19px)] text-ink/80">
            Hazır raf dolabına uymuyorsa ölçünü yaz. 18 mm, 1. sınıf suntalam raf tam o ölçüde kesilir, kenarları bantlanır ve koliyle gelir.
            {from !== null && ` Fiyat ölçüye ve adede göre değişir; başlangıç ${formatTry(from)}.`}
          </p>
          <ol className="mt-5 grid gap-3 sm:grid-cols-2">
            {STEPS.map(({ Icon, title, text }, index) => (
              <li key={title} className="flex gap-3 rounded-2xl border border-line bg-white p-4">
                <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-accent-tint text-accent">
                  <Icon aria-hidden className="size-6" />
                </span>
                <span>
                  <span className="block text-[15px] font-semibold md:text-[clamp(15px,1vw,18px)]">{index + 1}. {title}</span>
                  <span className="mt-0.5 block text-sm text-muted">{text}</span>
                </span>
              </li>
            ))}
          </ol>

          {mine.length > 0 && (
            <section className="mt-8 rounded-[20px] border-2 border-accent bg-white p-4 md:p-5" aria-labelledby="taleplerin">
              <h2 id="taleplerin" className="card-title">Senin taleplerin</h2>
              <ul className="mt-3 space-y-2">
                {mine.map((question) => (
                  <li key={question.id} className="rounded-2xl bg-paper p-3 text-[15px]">
                    <p className="font-medium">{question.question.replace("Özel ölçü raf talebi: ", "")}</p>
                    {question.answer ? (
                      <p className="mt-1.5 rounded-xl bg-green-50 p-2.5 text-ink"><span className="font-semibold text-stock">Remaks: </span>{question.answer}</p>
                    ) : (
                      <p className="mt-1 text-sm font-medium text-accent">{question.status === "rejected" ? "Bu talebe fiyat verilemedi." : "Fiyat hazırlanıyor. Cevap buraya gelecek."}</p>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {answered.length > 0 && (
            <section className="mt-8" aria-labelledby="ornek-talepler">
              <h2 id="ornek-talepler" className="card-title">Fiyatı verilen son talepler</h2>
              <ul className="mt-3 grid gap-2 md:grid-cols-2">
                {answered.map((question) => (
                  <li key={question.id} className="rounded-2xl bg-paper p-3 text-sm">
                    <p className="font-medium">{question.question.replace("Özel ölçü raf talebi: ", "")}</p>
                    <p className="mt-1 text-ink/80">{question.answer}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {product && (
            <Link href={`/urun/${product.slug}`} className="mt-6 inline-flex min-h-11 items-center gap-1.5 font-semibold underline">
              Ürün sayfasına git <ArrowRight aria-hidden className="size-4" />
            </Link>
          )}
        </div>

        <div className="lg:sticky lg:top-32 lg:self-start">
          {product ? (
            <CustomShelfForm productId={product.id} colors={colors} loggedIn={customer !== null} />
          ) : (
            <p className="rounded-2xl bg-paper p-5">Özel ölçü raf şu an satışta değil.</p>
          )}
        </div>
      </div>
    </>
  );
}
