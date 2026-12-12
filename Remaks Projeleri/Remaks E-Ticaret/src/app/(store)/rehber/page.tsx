import { BookOpen } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { imageUrl } from "@/lib/media-url";
import { listPublishedPosts } from "@/lib/posts";

export const metadata: Metadata = {
  title: "Rehber: ev düzenleme ve mobilya fikirleri",
  description: "Küçük alanları düzenleme, doğru ölçüyü alma, demonte mobilya kurulumu ve bakımı üzerine pratik yazılar.",
  alternates: { canonical: "/rehber" },
};

const date = (value: Date | null) => (value ? value.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Istanbul" }) : "");

export default async function GuidePage() {
  const rows = await listPublishedPosts();
  const [lead, ...rest] = rows;
  return (
    <div className="wrap pt-6 pb-14">
      <p className="flex items-center gap-2 text-sm font-medium text-accent"><BookOpen aria-hidden className="size-4" /> Rehber</p>
      <h1 className="mt-1 max-w-[24ch] font-display text-[clamp(30px,3.6vw,56px)] leading-[1.03] font-semibold">Evini düzenlerken işine yarayacak yazılar</h1>
      {!lead ? (
        <p className="mt-8 rounded-2xl border border-line bg-white p-8 text-center text-muted">Yazılar hazırlanıyor.</p>
      ) : (
        <>
          <Link href={`/rehber/${lead.slug}`} className="group mt-8 grid overflow-hidden rounded-[28px] bg-white ring-1 ring-line hover:ring-ink lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <span className="block aspect-[16/10] overflow-hidden bg-paper">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {lead.coverPath && <img src={imageUrl(lead.coverPath)} alt="" className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.02]" />}
            </span>
            <span className="flex flex-col justify-center p-6 lg:p-10">
              <span className="text-[13px] text-muted">{date(lead.publishedAt)} · {Math.max(1, Math.round((lead.words ?? 0) / 200))} dk okuma</span>
              <span className="mt-2 font-display text-[clamp(24px,2.4vw,40px)] leading-tight font-semibold">{lead.title}</span>
              {lead.excerpt && <span className="mt-3 line-clamp-4 text-[16px] text-ink/75">{lead.excerpt}</span>}
            </span>
          </Link>
          {rest.length > 0 && (
            <ul className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3 min-[2200px]:grid-cols-4">
              {rest.map((post) => (
                <li key={post.id}>
                  <Link href={`/rehber/${post.slug}`} className="group block h-full overflow-hidden rounded-[22px] bg-white ring-1 ring-line hover:ring-ink">
                    <span className="block aspect-[16/10] overflow-hidden bg-paper">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {post.coverPath && <img src={imageUrl(post.coverPath, true)} alt="" className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" />}
                    </span>
                    <span className="block p-4">
                      <span className="text-[12px] text-muted">{date(post.publishedAt)}</span>
                      <span className="mt-1 line-clamp-2 block text-lg leading-snug font-semibold">{post.title}</span>
                      {post.excerpt && <span className="mt-1 line-clamp-2 block text-[14px] text-ink/70">{post.excerpt}</span>}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
