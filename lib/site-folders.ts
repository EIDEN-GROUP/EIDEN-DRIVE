import { adminClient } from "@/lib/supabase-admin";
import { listSharedFolderChildren } from "@/lib/shared-folder";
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

export interface Candidate {
  file_id: string; name: string; kind: "image" | "video";
  client: string; client_name: string; part: string; part_label: string;
  folder_name: string; link_id: string;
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
    const kids = await listSharedFolderChildren(target);
    for (const k of kids) {
      if (k.id.startsWith("folder:") || binned.has(k.id)) continue;
      const kind = siteKind(k.mime, k.name);
      if (!kind || decided.has(`${k.id}|${link.client_slug}|${link.part}`)) continue;
      out.push({
        file_id: k.id, name: k.name, kind, client: link.client_slug, client_name: clientName(link.client_slug),
        part: link.part, part_label: partLabel(link.part), folder_name: target.name, link_id: link.id,
      });
    }
  }
  return { links: named, candidates: out };
}
