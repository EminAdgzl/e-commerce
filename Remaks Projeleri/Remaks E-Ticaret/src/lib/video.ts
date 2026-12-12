/** Yalnızca YouTube ve Vimeo gömülür; başka adres sayfaya girmez. */
export function videoEmbedUrl(raw: string | null | undefined) {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  const host = url.hostname.replace(/^www\./, "");
  const valid = (id: string | undefined | null) => (id && /^[\w-]{5,20}$/.test(id) ? id : null);

  if (host === "youtu.be") {
    const id = valid(url.pathname.slice(1));
    return id && `https://www.youtube-nocookie.com/embed/${id}`;
  }
  if (host === "youtube.com" || host === "m.youtube.com") {
    const id = valid(url.searchParams.get("v") ?? url.pathname.match(/^\/(?:embed|shorts)\/([^/]+)/)?.[1]);
    return id && `https://www.youtube-nocookie.com/embed/${id}`;
  }
  if (host === "vimeo.com") {
    const id = url.pathname.match(/^\/(\d{5,14})/)?.[1];
    return id ? `https://player.vimeo.com/video/${id}` : null;
  }
  return null;
}
