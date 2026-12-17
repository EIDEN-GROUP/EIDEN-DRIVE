export const dynamic = "force-dynamic";
// Never serve a remembered database answer: approvals must show at once.
export const fetchCache = "force-no-store";
export const revalidate = 0;

import { z } from "zod";
import { adminClient, hasAdminClient } from "@/lib/supabase-admin";
import { getProfile, can } from "@/lib/roles";
import { logAudit } from "@/lib/audit";
import { folderUsable } from "@/lib/visibility";
import { parseJson, dbError } from "@/lib/http";
import { CLIENT_SLUGS, PART_IDS, clientName, partLabel } from "@/lib/site-publish";
import { folderCandidates, resolveLinkTarget } from "@/lib/site-folders";

// Linked folders (managers/admins): tie a client's Drive folder to a box of
// that client's page. Its photos/videos then wait on the Website page for approval.

const SETUP = () => Response.json({ error: "Website publishing needs migration 0027 — ask an admin to run it.", code: "setup" }, { status: 503 });
const missing = (e: { message: string; code?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /relation "?[\w.]*site_folder_links"? does not exist|could not find the table/i.test(e.message));

export async function GET() {
  const me = await getProfile();
  if (!me || !can(me.role, "approve")) return Response.json({ error: "managers only" }, { status: 403 });
  if (!hasAdminClient()) return Response.json({ error: "server not configured" }, { status: 503 });
  return Response.json(await folderCandidates());
}

const Link = z.object({
  folder_id: z.string().uuid().optional(),
  google_row_id: z.string().uuid().optional(),
  client: z.enum(CLIENT_SLUGS),
  part: z.enum(PART_IDS),
}).refine((v) => Boolean(v.folder_id) !== Boolean(v.google_row_id), { message: "pass exactly one folder" });

export async function POST(req: Request) {
  const me = await getProfile();
  if (!me || !can(me.role, "approve")) return Response.json({ error: "Only managers can link folders to the website." }, { status: 403 });
  if (!hasAdminClient()) return Response.json({ error: "server not configured" }, { status: 503 });
  const p = await parseJson(req, Link);
  if (p.error) return p.error;
  const db = adminClient();

  const target = await resolveLinkTarget({ folder_id: p.data.folder_id ?? null, google_row_id: p.data.google_row_id ?? null });
  if (!target) return Response.json({ error: "folder not found — sync the drive first if it's a Google folder" }, { status: 404 });
  if (target.source === "workspace") {
    const gate = await folderUsable(db, me, target.id);
    if (!gate.ok) return Response.json({ error: gate.reason ?? "not allowed" }, { status: 403 });
  }

  const { error } = await db.from("site_folder_links").insert({
    client_slug: p.data.client, part: p.data.part,
    folder_id: p.data.folder_id ?? null, google_row_id: p.data.google_row_id ?? null, created_by: me.id,
  });
  if (missing(error)) return SETUP();
  if (error && (error.code === "23505" || /duplicate key/i.test(error.message))) {
    return Response.json({ error: "This folder is already linked to that box." }, { status: 409 });
  }
  if (error) {
    // Managers only reach this: give them the database's reason, not a shrug.
    console.error("[site link]", error.code, error.message);
    return Response.json({ error: `Couldn't link the folder: ${error.message} (${error.code ?? "db"})` }, { status: 500 });
  }
  await logAudit({ actor: me.id, actor_name: me.username, action: "share", file_id: p.data.google_row_id ?? null, req,
    detail: { site_link: `${p.data.client}/${p.data.part}`, folder: target.name } });
  return Response.json({ ok: true, text: `“${target.name}” now feeds ${clientName(p.data.client)} · ${partLabel(p.data.part)}.` }, { status: 201 });
}

export async function DELETE(req: Request) {
  const me = await getProfile();
  if (!me || !can(me.role, "approve")) return Response.json({ error: "managers only" }, { status: 403 });
  if (!hasAdminClient()) return Response.json({ error: "server not configured" }, { status: 503 });
  const p = await parseJson(req, z.object({ id: z.string().uuid() }));
  if (p.error) return p.error;
  // Unlinking stops new candidates; files already approved stay live until taken down.
  const { error } = await adminClient().from("site_folder_links").delete().eq("id", p.data.id);
  if (missing(error)) return SETUP();
  if (error) return dbError("couldn't unlink")(error);
  await logAudit({ actor: me.id, actor_name: me.username, action: "share", req, detail: { site_unlink: p.data.id } });
  return Response.json({ ok: true });
}
