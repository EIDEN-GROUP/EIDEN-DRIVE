export const dynamic = "force-dynamic";
// Never serve a remembered database answer: approvals must show at once.
export const fetchCache = "force-no-store";
export const revalidate = 0;

import { z } from "zod";
import { adminClient, hasAdminClient } from "@/lib/supabase-admin";
import { getProfile, can } from "@/lib/roles";
import { logAudit } from "@/lib/audit";
import { getAccounts } from "@/lib/drive-accounts";
import { canTouch, googleInScope, googlePinOf, isBinned, binnedResponse } from "@/lib/visibility";
import { parseJson, parseQuery, dbError } from "@/lib/http";
import { rateLimited } from "@/lib/rate";
import { underLinkedFolder } from "@/lib/site-folders";
import {
  CLIENT_SLUGS, PART_IDS, SITE_MAX_BYTES, clientName, partLabel, pingWebsite, siteKind,
} from "@/lib/site-publish";

// Website publishing: members ask, managers/admins approve, either side can
// see where things stand. Rows are server-only (RLS on, no client grants).

type Pub = {
  id: string; file_id: string; client_slug: string; part: string; caption: string | null;
  status: string; requested_by: string | null; decided_by: string | null;
  created_at: string; decided_at: string | null;
};

const COLS = "id,file_id,client_slug,part,caption,status,requested_by,decided_by,created_at,decided_at";

function notConfigured() {
  return Response.json({ error: "server not configured" }, { status: 503 });
}

// Missing table = migration 0027 not applied yet: say so plainly.
// Only a real "no such table": any other error that merely names the table
// (a duplicate, a foreign key) must surface as itself.
function tableMissing(e: { message: string; code?: string } | null): boolean {
  if (!e) return false;
  return e.code === "42P01" || e.code === "PGRST205" || /relation "?[\w.]*site_publications"? does not exist|could not find the table/i.test(e.message);
}
const SETUP = Response.json({ error: "Website publishing needs migration 0027 — ask an admin to run it.", code: "setup" }, { status: 503 });

export async function GET(req: Request) {
  const me = await getProfile();
  if (!me) return Response.json({ error: "unauthorized" }, { status: 401 });
  if (!hasAdminClient()) return notConfigured();
  const p = parseQuery(req, z.object({ file_id: z.string().uuid().optional() }));
  if (p.error) return p.error;
  const db = adminClient();
  const manager = can(me.role, "approve");

  let q = db.from("site_publications").select(COLS).order("created_at", { ascending: false }).limit(300);
  if (p.data.file_id) q = q.eq("file_id", p.data.file_id);
  else if (!manager) q = q.eq("requested_by", me.id);
  const { data, error } = await q;
  if (tableMissing(error)) return SETUP;
  if (error) return dbError("couldn't load website publications")(error);
  const rows = (data ?? []) as Pub[];

  const fileIds = [...new Set(rows.map((r) => r.file_id))];
  const people = [...new Set(rows.flatMap((r) => [r.requested_by, r.decided_by]).filter(Boolean))] as string[];
  const [{ data: files }, { data: profs }] = await Promise.all([
    fileIds.length ? db.from("file_index").select("id,name,mime,size").in("id", fileIds) : Promise.resolve({ data: [] }),
    people.length ? db.from("profiles").select("id,username").in("id", people) : Promise.resolve({ data: [] }),
  ]);
  const fileBy = new Map(((files ?? []) as { id: string; name: string; mime: string; size: number }[]).map((f) => [f.id, f]));
  const nameBy = new Map(((profs ?? []) as { id: string; username: string }[]).map((x) => [x.id, x.username]));

  return Response.json({
    manager,
    results: rows.map((r) => {
      const f = fileBy.get(r.file_id);
      return {
        id: r.id, file_id: r.file_id, client: r.client_slug, client_name: clientName(r.client_slug),
        part: r.part, part_label: partLabel(r.part), caption: r.caption, status: r.status,
        created_at: r.created_at, decided_at: r.decided_at,
        file_name: f?.name ?? "(file removed)", mime: f?.mime ?? null, kind: siteKind(f?.mime, f?.name),
        requester: r.requested_by ? nameBy.get(r.requested_by) ?? "someone" : "someone",
        decider: r.decided_by ? nameBy.get(r.decided_by) ?? null : null,
        mine: r.requested_by === me.id,
      };
    }),
  });
}

const Ask = z.object({
  /** An index row id, or a live Google id "g:<account>:<googleId>" from a linked folder (indexed here on the spot). */
  file_id: z.union([z.string().uuid(), z.string().regex(/^g:[0-9a-f-]{36}:[A-Za-z0-9_-]{10,200}$/)]),
  client: z.enum(CLIENT_SLUGS),
  part: z.enum(PART_IDS),
  caption: z.string().trim().max(140).optional(),
  /** Managers only: decline a file waiting in a linked folder, so it stops being offered. */
  decline: z.boolean().optional(),
});

export async function POST(req: Request) {
  const me = await getProfile();
  if (!me) return Response.json({ error: "unauthorized" }, { status: 401 });
  if (!hasAdminClient()) return notConfigured();
  if (rateLimited(`site-ask:${me.id}`, 40)) return Response.json({ error: "slow down — too many requests" }, { status: 429 });
  const p = await parseJson(req, Ask);
  if (p.error) return p.error;
  const db = adminClient();

  if (p.data.file_id.startsWith("g:")) {
    // Only files that really sit under a linked folder may be indexed this way.
    const [, account, googleId] = p.data.file_id.split(":");
    const found = await underLinkedFolder(account, googleId);
    if (!found) return Response.json({ error: "This file isn't in a linked folder anymore." }, { status: 404 });
    const { data: ex } = await db.from("file_index").select("id").eq("drive_account_id", account).eq("google_file_id", googleId).maybeSingle();
    let rowId = (ex as { id: string } | null)?.id;
    if (!rowId) {
      const { data: ins, error: insErr } = await db.from("file_index").insert({
        name: found.file.name, mime: found.file.mimeType, size: Number(found.file.size ?? 0),
        google_file_id: googleId, drive_account_id: account, google_parent_id: found.file.parents?.[0] ?? null,
        backends: ["google"], owner: me.id,
      }).select("id").single();
      if (insErr || !ins) return dbError("couldn't index the file")(insErr ?? { message: "no row" });
      rowId = (ins as { id: string }).id;
    }
    p.data.file_id = rowId;
  }

  const { data: f } = await db.from("file_index")
    .select("id,name,mime,size,owner,folder,google_file_id,google_parent_id,drive_account_id,storage_path")
    .eq("id", p.data.file_id).maybeSingle();
  const file = f as {
    id: string; name: string; mime: string | null; size: number | null; owner: string; folder: string | null;
    google_file_id: string | null; google_parent_id: string | null; drive_account_id: string | null; storage_path: string | null;
  } | null;
  if (!file) return Response.json({ error: "file not found" }, { status: 404 });
  const gate = await canTouch(db, me, file, googlePinOf(file));
  if (!gate.ok) return Response.json({ error: gate.reason ?? "you can only publish files you can open" }, { status: 403 });
  if (await isBinned(db, file.id)) return binnedResponse();
  if (file.google_file_id && !(await googleInScope(db, await getAccounts(), file.drive_account_id, file.google_file_id))) {
    return Response.json({ error: "outside this drive's shared scope" }, { status: 403 });
  }
  const kind = siteKind(file.mime, file.name);
  if (!kind) return Response.json({ error: "Only photos (JPG, PNG, WebP, GIF) and videos (MP4, WebM, MOV) can go on the website." }, { status: 400 });
  if (!file.google_file_id && !file.storage_path) return Response.json({ error: "This file has no stored copy to serve yet — sync the drive first." }, { status: 400 });
  if ((file.size ?? 0) > SITE_MAX_BYTES) return Response.json({ error: "Too large for the website (300 MB max). Export a lighter version first." }, { status: 400 });

  const manager = can(me.role, "approve");
  if (p.data.decline && !manager) return Response.json({ error: "managers only" }, { status: 403 });
  const now = new Date().toISOString();
  const { data: row, error } = await db.from("site_publications").insert({
    file_id: file.id, client_slug: p.data.client, part: p.data.part, caption: p.data.caption || null,
    status: p.data.decline ? "rejected" : manager ? "approved" : "pending", requested_by: me.id,
    decided_by: manager ? me.id : null, decided_at: manager ? now : null,
  }).select(COLS).single();
  if (tableMissing(error)) return SETUP;
  // Already live or waiting in that box (e.g. the same file in two linked folders): nothing to do.
  if (error && (error.code === "23505" || /duplicate key/i.test(error.message))) {
    return Response.json({ ok: true, status: "approved", already: true }, { status: 200 });
  }
  if (error) {
    console.error("[site publish]", error.code, error.message);
    return Response.json({ error: `Couldn't publish “${file.name}” (${error.code ?? "db"}). Try again; if it repeats, tell an admin.` }, { status: 500 });
  }

  await logAudit({ actor: me.id, actor_name: me.username, action: "share", file_id: file.id, req,
    detail: { site: p.data.client, part: p.data.part, status: (row as Pub).status } });

  const where = `${clientName(p.data.client)} · ${partLabel(p.data.part)}`;
  if (p.data.decline) {
    // nothing goes live, nobody to tell
  } else if (manager) {
    await pingWebsite(p.data.client);
  } else {
    const { data: mgrs } = await db.from("profiles").select("id").in("role", ["admin", "manager"]).limit(50);
    if (mgrs?.length) {
      await db.from("notifications").insert((mgrs as { id: string }[]).map((m) => ({
        user_id: m.id, kind: "approval-pending", title: "Website request",
        body: `${me.username} wants to publish "${file.name}" on ${where}.`,
      })));
    }
  }
  return Response.json({ ok: true, status: (row as Pub).status }, { status: 201 });
}

const Decide = z.object({ id: z.string().uuid(), decision: z.enum(["approved", "rejected"]) });

export async function PATCH(req: Request) {
  const me = await getProfile();
  if (!me || !can(me.role, "approve")) return Response.json({ error: "managers only" }, { status: 403 });
  if (!hasAdminClient()) return notConfigured();
  const p = await parseJson(req, Decide);
  if (p.error) return p.error;
  const db = adminClient();
  const { data: r, error: readErr } = await db.from("site_publications").select(COLS).eq("id", p.data.id).maybeSingle();
  if (tableMissing(readErr)) return SETUP;
  const pub = r as Pub | null;
  if (!pub) return Response.json({ error: "not found" }, { status: 404 });
  if (pub.status !== "pending") return Response.json({ error: `already ${pub.status}` }, { status: 400 });

  const { error } = await db.from("site_publications")
    .update({ status: p.data.decision, decided_by: me.id, decided_at: new Date().toISOString() })
    .eq("id", pub.id).eq("status", "pending");
  if (error) return dbError("couldn't record the decision")(error);

  await logAudit({ actor: me.id, actor_name: me.username, action: "share", file_id: pub.file_id, req,
    detail: { site: pub.client_slug, part: pub.part, decision: p.data.decision } });
  if (p.data.decision === "approved") await pingWebsite(pub.client_slug);
  if (pub.requested_by && pub.requested_by !== me.id) {
    const { data: f } = await db.from("file_index").select("name").eq("id", pub.file_id).maybeSingle();
    const name = (f as { name?: string } | null)?.name ?? "your file";
    await db.from("notifications").insert({
      user_id: pub.requested_by, kind: "approval",
      title: p.data.decision === "approved" ? "Published on the website" : "Website request declined",
      body: `"${name}" on ${clientName(pub.client_slug)} · ${partLabel(pub.part)}. Decided by ${me.username}.`,
    });
  }
  return Response.json({ ok: true });
}

export async function DELETE(req: Request) {
  const me = await getProfile();
  if (!me) return Response.json({ error: "unauthorized" }, { status: 401 });
  if (!hasAdminClient()) return notConfigured();
  const p = await parseJson(req, z.object({ id: z.string().uuid() }));
  if (p.error) return p.error;
  const db = adminClient();
  const { data: r, error: readErr } = await db.from("site_publications").select(COLS).eq("id", p.data.id).maybeSingle();
  if (tableMissing(readErr)) return SETUP;
  const pub = r as Pub | null;
  if (!pub) return Response.json({ error: "not found" }, { status: 404 });
  // Managers take anything down; a member may only withdraw their own pending ask.
  const allowed = can(me.role, "approve") || (pub.requested_by === me.id && pub.status === "pending");
  if (!allowed) return Response.json({ error: "only a manager can take a published file down" }, { status: 403 });

  const { error } = await db.from("site_publications").delete().eq("id", pub.id);
  if (error) return dbError("couldn't remove it")(error);
  await logAudit({ actor: me.id, actor_name: me.username, action: "share", file_id: pub.file_id, req,
    detail: { site: pub.client_slug, part: pub.part, removed: pub.status } });
  if (pub.status === "approved") await pingWebsite(pub.client_slug);
  return Response.json({ ok: true });
}
