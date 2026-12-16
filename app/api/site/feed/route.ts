export const dynamic = "force-dynamic";
// Never serve a remembered database answer: approvals must show at once.
export const fetchCache = "force-no-store";
export const revalidate = 0;

import { z } from "zod";
import { adminClient, hasAdminClient } from "@/lib/supabase-admin";
import { parseQuery } from "@/lib/http";
import { rateLimited, clientIp } from "@/lib/rate";
import { CLIENT_SLUGS, siteKind } from "@/lib/site-publish";

// Public: what eiden-group.com shows on one client's project page. Only
// approved rows, only image/video, no names of people, no Drive ids. The
// website caches this and refetches when EIDEN-DRIVE pings it.
export async function GET(req: Request) {
  if (rateLimited(`site-feed:${clientIp(req)}`, 120)) return Response.json({ error: "slow down" }, { status: 429 });
  const p = parseQuery(req, z.object({ client: z.enum(CLIENT_SLUGS) }));
  if (p.error) return p.error;
  if (!hasAdminClient()) return Response.json({ items: [] });
  const db = adminClient();

  const { data, error } = await db.from("site_publications")
    .select("id,file_id,part,caption,decided_at")
    .eq("client_slug", p.data.client).eq("status", "approved")
    .order("decided_at", { ascending: true }).limit(200);
  if (error) return Response.json({ items: [] }); // before 0027, or a DB hiccup: the site keeps what it has

  const rows = (data ?? []) as { id: string; file_id: string; part: string; caption: string | null; decided_at: string }[];
  const ids = rows.map((r) => r.file_id);
  const [{ data: files }, { data: binned }] = await Promise.all([
    ids.length ? db.from("file_index").select("id,name,mime").in("id", ids) : Promise.resolve({ data: [] }),
    ids.length ? db.from("recovery_bin").select("file_id").in("file_id", ids) : Promise.resolve({ data: [] }),
  ]);
  const fileBy = new Map(((files ?? []) as { id: string; name: string; mime: string }[]).map((f) => [f.id, f]));
  const gone = new Set(((binned ?? []) as { file_id: string }[]).map((b) => b.file_id));

  const origin = process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;
  const items = rows.flatMap((r) => {
    const f = fileBy.get(r.file_id);
    const kind = f && !gone.has(r.file_id) ? siteKind(f.mime, f.name) : null;
    if (!kind) return [];
    return [{
      id: r.id, part: r.part, kind, caption: r.caption,
      src: `${origin}/api/site/media/${r.id}`,
      poster: kind === "video" ? `${origin}/api/site/media/${r.id}?poster=1` : null,
      approved_at: r.decided_at,
    }];
  });

  return Response.json({ items }, { headers: { "cache-control": "public, max-age=60, s-maxage=60" } });
}
