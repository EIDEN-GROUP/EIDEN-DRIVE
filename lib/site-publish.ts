// Publishing Drive files on the Eiden website (eiden-group.com project pages).
//
// A file goes into one box ("part") of one client's project page. Members ask,
// managers approve; only approved rows are public. The website reads
// /api/site/feed?client=<slug> and loads the bytes from /api/site/media/<id>.

/** Project pages on eiden-group.com; the slug is the page path. */
export const SITE_CLIENTS = [
  { slug: "lunja-village", name: "Lunja Village" },
  { slug: "bopassage", name: "Bopassage" },
  { slug: "dmc-morocco", name: "DMC Morocco" },
  { slug: "educazen-kids", name: "Educazen Kids" },
  { slug: "medical-bay", name: "Medical Bay" },
  { slug: "droguerie-souss", name: "Droguerie Souss" },
  { slug: "anisal", name: "Anisal" },
  { slug: "madaef", name: "Madaef" },
  { slug: "chillout-lounge", name: "Chillout Lounge" },
  { slug: "mabrouk", name: "Mabrouk" },
  { slug: "ca-challenge-academy", name: "CA Challenge Academy" },
] as const;

export const SITE_PARTS = [
  { id: "photos", label: "Photos" },
  { id: "video", label: "Video" },
  { id: "design", label: "Design" },
  { id: "creative", label: "Creative" },
] as const;

export type SitePart = (typeof SITE_PARTS)[number]["id"];

export const CLIENT_SLUGS = SITE_CLIENTS.map((c) => c.slug) as unknown as [string, ...string[]];
export const PART_IDS = SITE_PARTS.map((p) => p.id) as unknown as [SitePart, ...SitePart[]];

export function clientName(slug: string): string {
  return SITE_CLIENTS.find((c) => c.slug === slug)?.name ?? slug;
}

export function partLabel(id: string): string {
  return SITE_PARTS.find((p) => p.id === id)?.label ?? id;
}

/** Biggest file the website may stream. Videos are served straight from Google, a range at a time. */
export const SITE_MAX_BYTES = 300 * 1024 * 1024;

/**
 * What the website can show. Only plain images and browser-playable video:
 * SVG can carry script, and formats like HEIC, PSD or MKV would not play.
 */
export function siteKind(mime: string | null | undefined, name = ""): "image" | "video" | null {
  const m = (mime ?? "").toLowerCase();
  if (/^image\/(jpeg|png|webp|gif|avif)$/.test(m)) return "image";
  if (/^video\/(mp4|webm|quicktime)$/.test(m)) return "video";
  if (!m || m === "application/octet-stream") {
    if (/\.(jpe?g|png|webp|gif|avif)$/i.test(name)) return "image";
    if (/\.(mp4|webm|mov)$/i.test(name)) return "video";
  }
  return null;
}

/**
 * Tell the website a client's page changed, so it refetches the feed now
 * instead of at its hourly check. Best effort: the hourly check covers a miss.
 */
export async function pingWebsite(clientSlug: string): Promise<boolean> {
  const secret = process.env.SITE_REVALIDATE_SECRET;
  if (!secret) return false;
  const url = process.env.SITE_REVALIDATE_URL || "https://www.eiden-group.com/api/work-revalidate";
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-revalidate-secret": secret },
      body: JSON.stringify({ client: clientSlug }),
      signal: AbortSignal.timeout(5000),
    });
    return r.ok;
  } catch {
    return false;
  }
}
