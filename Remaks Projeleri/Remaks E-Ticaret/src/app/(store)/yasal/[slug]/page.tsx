import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LEGAL_LINKS, legalDoc } from "@/lib/legal-docs";
import { getSiteSettings } from "@/lib/settings";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const doc = legalDoc(slug, await getSiteSettings());
  return { title: doc?.title ?? "Yasal", alternates: { canonical: `/yasal/${slug}` } };
}

export default async function LegalPage({ params }: Props) {
  const { slug } = await params;
  const doc = legalDoc(slug, await getSiteSettings());
  if (!doc) notFound();
  return (
    <div className="wrap-read grid gap-8 pt-8 lg:grid-cols-[260px_minmax(0,1fr)]">
      <nav aria-label="Yasal metinler" className="lg:sticky lg:top-32 lg:self-start">
        <p className="text-sm font-semibold text-muted">Yasal metinler</p>
        <ul className="mt-2 space-y-0.5">
          {LEGAL_LINKS.map((link) => (
            <li key={link.slug}>
              <Link href={`/yasal/${link.slug}`} aria-current={link.slug === slug ? "page" : undefined} className={`block rounded-xl px-3 py-2 text-[15px] ${link.slug === slug ? "bg-brand font-semibold text-white" : "hover:bg-paper"}`}>
                {link.title}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <article className="max-w-[72ch]">
        <h1 className="section-title">{doc.title}</h1>
        {doc.sections.map((section, index) => (
          <section key={section.heading ?? index} className="mt-6">
            {section.heading && <h2 className="card-title">{section.heading}</h2>}
            {section.paragraphs.map((text) => (
              <p key={text} className="mt-2 text-[15px] leading-relaxed md:text-base">{text}</p>
            ))}
          </section>
        ))}
      </article>
    </div>
  );
}
