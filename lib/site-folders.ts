import { adminClient } from "@/lib/supabase-admin";
import { listSharedFolderChildren } from "@/lib/shared-folder";
import { accountAccessToken } from "@/lib/drive-accounts";
import { clientName, partLabel, siteKind } from "@/lib/site-publish";

// Linked folders → website candidates. A manager links a client's folder to a
// box of that client's page; every photo/video directly inside it that has no
// publication row yet (live, waiting or declined) is a candidate on the
// Website page. Nothing here is public: approval still goes through
// /api/site/publications.

export interface FolderLink {
  id: string; client_slug: string; part: string;
  folder_id: string | null; google_row_id: string | null; created_at: string;
}

export interface LinkTarget {
  source: "workspace" | "google"; id: string; account: string | null; googleId: string | null; name: string;
}

export async function resolveLinkTarget(link: Pick<FolderLink, "folder_id" | "google_row_id">): Promise<LinkTarget | null> {
  const db = adminClient();
  if (link.folder_id) {
    const { data } = await db.from("folders").select("id,name").eq("id", link.folder_id).maybeSingle();
    const f = data as { id: string; name: string } | null;
    return f ? { source: "workspace", id: f.id, account: null, googleId: null, name: f.name } : null;
  }
  if (link.google_row_id) {
    const { data } = await db.from("file_index").select("id,name,mime,google_file_id,drive_account_id").eq("id", link.google_row_id).maybeSingle();
    const f = data as { id: string; name: string; mime: string; google_file_id: string | null; drive_account_id: string | null } | null;
    if (!f || f.mime !== "application/vnd.google-apps.folder" || !f.google_file_id) return null;
    return { source: "google", id: f.id, account: f.drive_account_id, googleId: f.google_file_id, name: f.name };
  }
  return null;
}

const FOLDER_MIME = "application/vnd.google-apps.folder";

interface GFile { id: string; name: string; mimeType: string; size?: string; modifiedTime?: string; parents?: string[] }

async function listGoogleChildren(token: string, parent: string): Promise<GFile[]> {
  const out: GFile[] = [];
  let pageToken: string | undefined;
  for (let i = 0; i < 10; i++) {
    const q = encodeURIComponent(`'${parent.replace(/'/g, "\\'")}' in parents and trashed=false`);
    const url = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,mimeType,size,modifiedTime,parents),nextPageToken&pageSize=200&supportsAllDrives=true&includeItemsFromAllDrives=true&corpora=allDrives${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
    const r = await fetch(url, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) break;
    const d = (await r.json()) as { files?: GFile[]; nextPageToken?: string };
    out.push(...(d.files ?? []));
    pageToken = d.nextPageToken;
    if (!pageToken) break;
  }
  return out;
}

/**
 * Photos/videos under a linked Google folder, read live from Google (no sync
 * needed), sub-folders included up to 3 levels, capped at 400 files.
 */
export async function liveGoogleMedia(account: string | null, folderGoogleId: string): Promise<(GFile & { where: string[] })[]> {
  let token: string;
  try { token = await accountAccessToken(account); } catch { return []; }
  const files: (GFile & { where: string[] })[] = [];
  // Each folder remembers its path under the linked one, for the Location column.
  let level: { id: string; where: string[] }[] = [{ id: folderGoogleId, where: [] }];
  for (let depth = 0; depth < 4 && level.length && files.length < 400; depth++) {
    const next: { id: string; where: string[] }[] = [];
    for (const parent of level.slice(0, 40)) {
      for (const f of await listGoogleChildren(token, parent.id)) {
        if (f.mimeType === FOLDER_MIME) next.push({ id: f.id, where: [...parent.where, f.name] });
        else if (siteKind(f.mimeType, f.name)) files.push({ ...f, where: parent.where });
      }
    }
    level = next;
  }
  return files.slice(0, 400);
}

/** Is this Google file inside one of the linked folders (any depth up to 4)? Used before indexing it on approval. */
export async function underLinkedFolder(account: string | null, googleId: string): Promise<{ file: GFile; link: FolderLink } | null> {
  const db = adminClient();
  const { data } = await db.from("site_folder_links").select("id,client_slug,part,folder_id,google_row_id,created_at").not("google_row_id", "is", null);
  const links = (data ?? []) as FolderLink[];
  if (!links.length) return null;
  const targets = new Map<string, FolderLink>();
  for (const l of links) {
    const t = await resolveLinkTarget(l);
    if (t?.googleId && t.account === account) targets.set(t.googleId, l);
  }
  let token: string;
  try { token = await accountAccessToken(account); } catch { return null; }
  const get = async (id: string) => {
    const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=id,name,mimeType,size,parents&supportsAllDrives=true`, { headers: { authorization: `Bearer ${token}` } });
    return r.ok ? ((await r.json()) as GFile) : null;
  };
  const file = await get(googleId);
  if (!file) return null;
  let parents = file.parents ?? [];
  for (let depth = 0; depth < 5 && parents.length; depth++) {
    const hit = parents.find((p) => targets.has(p));
    if (hit) return { file, link: targets.get(hit)! };
    const up = await get(parents[0]);
    parents = up?.parents ?? [];
  }
  return null;
}

export interface Candidate {
  file_id: string; name: string; kind: "image" | "video";
  client: string; client_name: string; part: string; part_label: string;
  folder_name: string; link_id: string;
  /** Sub-folders between the linked folder and the file. */
  where: string[]; size: number | null; modified: string | null;
}

/** Photos and videos sitting in linked folders that nobody has decided on yet. */
export async function folderCandidates(): Promise<{ links: (FolderLink & { name: string | null; client_name: string; part_label: string })[]; candidates: Candidate[] }> {
  const db = adminClient();
  const { data, error } = await db.from("site_folder_links").select("id,client_slug,part,folder_id,google_row_id,created_at").order("created_at");
  if (error) return { links: [], candidates: [] };
  const links = (data ?? []) as FolderLink[];
  if (!links.length) return { links: [], candidates: [] };

  const { data: pubs } = await db.from("site_publications").select("file_id,client_slug,part");
  const decided = new Set(((pubs ?? []) as { file_id: string; client_slug: string; part: string }[]).map((p) => `${p.file_id}|${p.client_slug}|${p.part}`));
  const { data: bin } = await db.from("recovery_bin").select("file_id");
  const binned = new Set(((bin ?? []) as { file_id: string }[]).map((b) => b.file_id));

  const out: Candidate[] = [];
  const named: (FolderLink & { name: string | null; client_name: string; part_label: string })[] = [];
  for (const link of links) {
    const target = await resolveLinkTarget(link);
    named.push({ ...link, name: target?.name ?? null, client_name: clientName(link.client_slug), part_label: partLabel(link.part) });
    if (!target) continue;
    let kids: { id: string; name: string; mime: string; size?: number | null; modified?: string | null; where?: string[] }[];
    if (target.source === "google" && target.googleId) {
      // Live from Google: files dropped in Drive show up without a sync.
      const live = await liveGoogleMedia(target.account, target.googleId);
      const ids = live.map((f) => f.id);
      const { data: rows } = ids.length
        ? await db.from("file_index").select("id,google_file_id").eq("drive_account_id", target.account).in("google_file_id", ids)
        : { data: [] };
      const indexed = new Map(((rows ?? []) as { id: string; google_file_id: string }[]).map((r) => [r.google_file_id, r.id]));
      kids = live.map((f) => ({
        id: indexed.get(f.id) ?? `g:${target.account}:${f.id}`, name: f.name, mime: f.mimeType,
        size: f.size ? Number(f.size) : null, modified: f.modifiedTime ?? null, where: f.where,
      }));
    } else {
      kids = await listSharedFolderChildren(target);
    }
    for (const k of kids) {
      if (k.id.startsWith("folder:") || binned.has(k.id)) continue;
      const kind = siteKind(k.mime, k.name);
      // Seen once per box, even when two linked folders overlap.
      const key = `${k.id}|${link.client_slug}|${link.part}`;
      if (!kind || decided.has(key)) continue;
      decided.add(key);
      out.push({
        file_id: k.id, name: k.name, kind, client: link.client_slug, client_name: clientName(link.client_slug),
        part: link.part, part_label: partLabel(link.part), folder_name: target.name, link_id: link.id,
        where: k.where ?? [], size: k.size ?? null, modified: k.modified ?? null,
      });
    }
  }
  return { links: named, candidates: out };
}
