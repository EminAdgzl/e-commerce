import { notFound } from "next/navigation";
import { followRedirect } from "@/lib/redirects";

/** Eşleşmeyen adres: eski sitedeki bağlantılar için yönlendirme tablosuna bakar. */
export default async function UnknownPage({ params }: { params: Promise<{ slug: string[] }> }) {
  const { slug } = await params;
  await followRedirect(`/${slug.join("/")}`);
  notFound();
}
