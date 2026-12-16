export const dynamic = "force-dynamic";
// Never serve a remembered database answer: approvals must show at once.
export const fetchCache = "force-no-store";
export const revalidate = 0;
export const maxDuration = 60;

import { adminClient, hasAdminClient } from "@/lib/supabase-admin";
import { bucketFor } from "@/lib/storage";
import { accountAccessToken, driveGoneReason } from "@/lib/drive-accounts";
import { isBinned } from "@/lib/visibility";
import { rateLimited, clientIp } from "@/lib/rate";
import { siteKind } from "@/lib/site-publish";

// Public bytes for the website: only files a manager approved, only while the
// approval stands. Streamed from Google a range at a time (never buffered), so
// a long film seeks and plays without holding it in memory. The id is the
// publication id, not the file id: taking a file down kills its URL.

const NOT_FOUND = () => new Response("not found", { status: 404, headers: { "cache-control": "no-store" } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Short browser cache, a day at the edge: a take-down reaches visitors within the day at worst,
// the page itself drops the file at once.
const CACHE = "public, max-age=3600, s-maxage=86400";

export async function GET(req: Request, { params }: { params: { id: string } }) {
  if (!UUID.test(params.id) || !hasAdminClient()) return NOT_FOUND();
  if (rateLimited(`site-media:${clientIp(req)}`, 600)) return new Response("slow down", { status: 429 });
  const db = adminClient();

  const { data: pub } = await db.from("site_publications").select("file_id,status").eq("id", params.id).maybeSingle();
  if (!pub || (pub as { status: string }).status !== "approved") return NOT_FOUND();
  const fileId = (pub as { file_id: string }).file_id;

  const { data: f } = await db.from("file_index")
    .select("id,name,mime,size,storage_path,storage_bucket,google_file_id,drive_account_id").eq("id", fileId).maybeSingle();
  const file = f as {
    id: string; name: string; mime: string | null; size: number | null; storage_path: string | null;
    storage_bucket: string | null; google_file_id: string | null; drive_account_id: string | null;
  } | null;
  if (!file || (await isBinned(db, file.id))) return NOT_FOUND();
  const kind = siteKind(file.mime, file.name);
  if (!kind) return NOT_FOUND();

  const poster = new URL(req.url).searchParams.has("poster");

  // Supabase copy (older uploads): hand the browser a short signed URL.
  if (!file.google_file_id) {
    if (!file.storage_path || poster) return NOT_FOUND();
    const { data } = await db.storage.from(bucketFor(file)).createSignedUrl(file.storage_path, 3600);
    if (!data?.signedUrl) return NOT_FOUND();
    return Response.redirect(data.signedUrl, 302);
  }

  if (await driveGoneReason(file.drive_account_id)) return NOT_FOUND();
  let token: string;
  try { token = await accountAccessToken(file.drive_account_id); } catch { return NOT_FOUND(); }
  const auth = { authorization: `Bearer ${token}` };

  // Video poster: Google's own frame grab, asked for at page width.
  if (poster) {
    const meta = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.google_file_id)}?fields=thumbnailLink&supportsAllDrives=true`,
      { headers: auth },
    );
    const mj = (await meta.json().catch(() => ({}))) as { thumbnailLink?: string };
    if (!meta.ok || !mj.thumbnailLink) return NOT_FOUND();
    const img = await fetch(mj.thumbnailLink.replace(/=s\d+$/, "=s1600"), { headers: auth });
    if (!img.ok || !img.body) return NOT_FOUND();
    return new Response(img.body, {
      headers: { "content-type": img.headers.get("content-type") ?? "image/jpeg", "cache-control": CACHE, "x-content-type-options": "nosniff" },
    });
  }

  const range = req.headers.get("range");
  const upstream = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.google_file_id)}?alt=media&supportsAllDrives=true`,
    { headers: { ...auth, ...(range && /^bytes=\d*-\d*$/.test(range) ? { range } : {}) } },
  );
  if (!upstream.ok || !upstream.body) return NOT_FOUND();

  const mime = file.mime && file.mime !== "application/octet-stream"
    ? file.mime
    : kind === "video" ? "video/mp4" : "image/jpeg";
  const headers: Record<string, string> = {
    "content-type": mime,
    "content-disposition": "inline",
    "accept-ranges": "bytes",
    "cache-control": CACHE,
    "x-content-type-options": "nosniff",
    "cross-origin-resource-policy": "cross-origin",
  };
  for (const h of ["content-length", "content-range"]) {
    const v = upstream.headers.get(h);
    if (v) headers[h] = v;
  }
  return new Response(upstream.body, { status: upstream.status, headers });
}
