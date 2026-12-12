import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PostBody } from "@/components/post-body";
import { imageUrl } from "@/lib/media-url";
import { parsePost, postProductSlugs, readingMinutes } from "@/lib/post-format";
import { getPublishedPost, listPublishedPosts, productsForSlugs } from "@/lib/posts";
import { siteUrl } from "@/lib/site-url";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const post = await getPublishedPost((await params).slug);
  if (!post) return { title: "Yazı bulunamadı" };
  return {
    title: post.seoTitle || post.title,
    description: post.seoDescription || post.excerpt || undefined,
    alternates: { canonical: `/rehber/${post.slug}` },
    openGraph: { type: "article", title: post.title, description: post.excerpt || undefined, publishedTime: post.publishedAt?.toISOString(), images: post.coverPath ? [{ url: imageUrl(post.coverPath) }] : undefined },
  };
}

export default async function PostPage({ params }: Props) {
  const post = await getPublishedPost((await params).slug);
  if (!post) notFound();
  const blocks = parsePost(post.body);
  const [products, others] = await Promise.all([productsForSlugs(postProductSlugs(blocks)), listPublishedPosts(4)]);
  const headings = blocks.flatMap((block) => (block.type === "h2" && block.id ? [{ id: block.id, text: block.inline.map((part) => part.text).join("") }] : []));
  const more = others.filter((item) => item.id !== post.id).slice(0, 3);
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: post.title,
    description: post.excerpt || undefined,
    datePublished: post.publishedAt?.toISOString(),
    dateModified: post.updatedAt.toISOString(),
    image: post.coverPath ? [`${siteUrl()}${imageUrl(post.coverPath)}`] : undefined,
    author: { "@type": "Organization", name: "Remaks" },
    publisher: { "@type": "Organization", name: "Remaks", logo: { "@type": "ImageObject", url: `${siteUrl()}/logo.png` } },
    mainEntityOfPage: `${siteUrl()}/rehber/${post.slug}`,
  };

  return (
    <article className="pb-14">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <header className="wrap-read pt-6">
        <Link href="/rehber" className="flex items-center gap-1.5 text-sm font-medium text-accent hover:underline"><ArrowLeft aria-hidden className="size-4" /> Rehber</Link>
        <h1 className="mt-2 font-display text-[clamp(30px,3.8vw,54px)] leading-[1.05] font-semibold">{post.title}</h1>
        <p className="mt-2 text-[14px] text-muted">
          {post.publishedAt?.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Istanbul" })} · {readingMinutes(post.body)} dk okuma
        </p>
      </header>
      {post.coverPath && (
        <div className="mx-auto mt-6 max-w-[1100px] px-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={imageUrl(post.coverPath)} alt="" className="aspect-[16/9] w-full rounded-[28px] bg-paper object-cover" />
        </div>
      )}
      <div className="wrap-read mt-8">
        {post.excerpt && <p className="mb-6 text-[20px] leading-relaxed text-ink">{post.excerpt}</p>}
        {headings.length >= 3 && (
          <nav aria-label="Bu yazıda" className="mb-8 rounded-2xl bg-paper p-4">
            <p className="text-sm font-semibold">Bu yazıda</p>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-[15px]">
              {headings.map((heading) => <li key={heading.id}><a href={`#${heading.id}`} className="hover:underline">{heading.text}</a></li>)}
            </ol>
          </nav>
        )}
        <PostBody blocks={blocks} products={products} />
      </div>
      {more.length > 0 && (
        <section aria-labelledby="diger" className="wrap mt-14">
          <h2 id="diger" className="section-title">Diğer yazılar</h2>
          <ul className="mt-4 grid gap-4 sm:grid-cols-3">
            {more.map((item) => (
              <li key={item.id}>
                <Link href={`/rehber/${item.slug}`} className="group block overflow-hidden rounded-[22px] bg-white ring-1 ring-line hover:ring-ink">
                  <span className="block aspect-[16/10] bg-paper">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {item.coverPath && <img src={imageUrl(item.coverPath, true)} alt="" className="size-full object-cover" />}
                  </span>
                  <span className="line-clamp-2 block p-4 font-semibold">{item.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
