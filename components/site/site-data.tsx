"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Film, ImageIcon } from "lucide-react";
import { toast } from "../ui/Toast";

// Shared by the Website overview and its Photos / Videos / Design pages.

export interface Pub {
  id: string; file_id: string; client: string; client_name: string; part: string; part_label: string;
  caption: string | null; status: "pending" | "approved" | "rejected"; created_at: string; decided_at: string | null;
  file_name: string; kind: "image" | "video" | null; requester: string; decider: string | null; mine: boolean;
}
export interface Candidate {
  file_id: string; name: string; kind: "image" | "video"; client: string; client_name: string;
  part: string; part_label: string; folder_name: string; link_id: string;
}
export interface LinkRow { id: string; name: string | null; client_slug: string; part: string; client_name: string; part_label: string }

/** One queue entry, whichever way it arrived (linked folder or a teammate's request). */
export interface Review {
  key: string; name: string; kind: "image" | "video" | null; client: string; client_name: string;
  part: string; part_label: string; thumb: string | null; source: string; when: string | null;
  candidate?: Candidate; pub?: Pub;
}

export const SITE = "https://www.eiden-group.com";

/** Sub-pages: URL segment → box id on the project page. */
export const SECTIONS = [
  { slug: "photos", part: "photos", label: "Photos" },
  { slug: "videos", part: "video", label: "Videos" },
  { slug: "design", part: "design", label: "Design" },
] as const;

export const btn = "inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 rounded-lg text-[13.5px] font-medium transition-colors disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";
export const ghost = `${btn} border border-line bg-surface hover:bg-tint`;

export function indexThumb(fileId: string): string | null {
  // Files dropped in Drive but not synced yet carry a "g:" id: no stored thumbnail.
  return fileId.startsWith("g:") ? null : `/api/drive/download?file_id=${fileId}&thumb=1`;
}

export function Thumb({ src, kind, className = "" }: { src: string | null; kind: "image" | "video" | null; className?: string }) {
  const [broken, setBroken] = useState(false);
  const Icon = kind === "video" ? Film : ImageIcon;
  return (
    <span className={`relative overflow-hidden bg-soft grid place-items-center ${className}`}>
      {src && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" onError={() => setBroken(true)} className="absolute inset-0 size-full object-cover" />
      ) : (
        <Icon size={22} strokeWidth={1.6} className="text-muted" aria-hidden="true" />
      )}
    </span>
  );
}

export function useSiteData() {
  const [rows, setRows] = useState<Pub[] | null>(null);
  const [manager, setManager] = useState(false);
  const [error, setError] = useState("");
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [links, setLinks] = useState<LinkRow[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    // Both at once: the folder list reads Google live and can take a few seconds.
    const pubs = fetch("/api/site/publications").then(async (r) => ({ ok: r.ok, d: await r.json().catch(() => ({})) }));
    const folders = fetch("/api/site/folders").then(async (r) => (r.ok ? r.json() : null)).catch(() => null);
    const { ok, d } = await pubs;
    if (!ok) { setError(d.error ?? "Couldn't load the website requests."); setRows([]); setCandidates([]); return; }
    setManager(!!d.manager);
    setRows(d.results as Pub[]);
    if (!d.manager) { setCandidates([]); return; }
    const f = await folders;
    if (!f) { setCandidates([]); setError("Couldn't read the linked folders. Try again in a moment."); return; }
    setCandidates((f.candidates ?? []) as Candidate[]);
    setLinks((f.links ?? []) as LinkRow[]);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const queue: Review[] = [
    ...(rows ?? []).filter((p) => p.status === "pending").map((p) => ({
      key: `p|${p.id}`, name: p.file_name, kind: p.kind, client: p.client, client_name: p.client_name,
      part: p.part, part_label: p.part_label, thumb: indexThumb(p.file_id),
      source: `Asked by ${p.mine ? "you" : p.requester}`, when: p.created_at, pub: p,
    })),
    ...(candidates ?? []).map((c) => ({
      key: `c|${c.file_id}|${c.client}|${c.part}`, name: c.name, kind: c.kind, client: c.client, client_name: c.client_name,
      part: c.part, part_label: c.part_label, thumb: indexThumb(c.file_id), source: `In “${c.folder_name}”`, when: null, candidate: c,
    })),
  ];

  async function decide(r: Review, approve: boolean): Promise<boolean> {
    const res = r.candidate
      ? await fetch("/api/site/publications", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ file_id: r.candidate.file_id, client: r.client, part: r.part, ...(approve ? {} : { decline: true }) }),
        })
      : await fetch("/api/site/publications", {
          method: "PATCH", headers: { "content-type": "application/json" },
          body: JSON.stringify({ id: r.pub!.id, decision: approve ? "approved" : "rejected" }),
        });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      toast({ text: d.error ?? `Couldn't save “${r.name}”.`, tone: "err" });
      return false;
    }
    return true;
  }

  async function one(r: Review, approve: boolean) {
    setBusy(r.key);
    const ok = await decide(r, approve);
    setBusy(null);
    if (ok) toast({ text: approve ? `Live on ${r.client_name} · ${r.part_label}.` : "Declined. It won't be offered again.", tone: "ok" });
    void load();
  }

  async function all(list: Review[]) {
    setBusy("all");
    let done = 0;
    for (const r of list) if (await decide(r, true)) done++;
    setBusy(null);
    toast({ text: `${done} of ${list.length} file${list.length > 1 ? "s" : ""} now live.`, tone: done === list.length ? "ok" : "err" });
    void load();
  }

  async function takeDown(p: Pub) {
    setBusy(p.id);
    const r = await fetch("/api/site/publications", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: p.id }) });
    setBusy(null);
    if (!r.ok) { toast({ text: "Couldn't take it down.", tone: "err" }); return; }
    toast({ text: p.status === "approved" ? `Taken off ${p.client_name}.` : "Request withdrawn.", tone: "ok" });
    void load();
  }

  async function unlink(l: LinkRow) {
    setBusy(l.id);
    const r = await fetch("/api/site/folders", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: l.id }) });
    setBusy(null);
    if (!r.ok) { toast({ text: "Couldn't unlink.", tone: "err" }); return; }
    toast({ text: "Folder unlinked. Files already live stay live.", tone: "ok" });
    void load();
  }

  return { rows, manager, error, candidates, links, busy, queue, loadingFolders: rows !== null && candidates === null, one, all, takeDown, unlink };
}

/** Overview · Photos · Videos · Design, with what waits in each. */
export function SiteTabs({ active, queue }: { active: string; queue: Review[] | null }) {
  const tabs = [{ slug: "", label: "Overview", part: null as string | null }, ...SECTIONS.map((s) => ({ slug: s.slug, label: s.label, part: s.part as string }))];
  return (
    <nav aria-label="Website sections" className="flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden border-b border-line mb-5 sm:mb-6 -mt-1">
      {tabs.map((t) => {
        const on = active === t.slug;
        const n = t.part && queue ? queue.filter((q) => q.part === t.part).length : 0;
        return (
          <Link key={t.slug} href={`/website${t.slug ? `/${t.slug}` : ""}`} aria-current={on ? "page" : undefined}
            className={`shrink-0 inline-flex items-center gap-2 min-h-[44px] px-3.5 -mb-px border-b-2 text-[14px] transition-colors ${on ? "border-brand text-brand font-medium" : "border-transparent text-muted hover:text-ink"}`}>
            {t.label}
            {n > 0 && <span className="rounded-md bg-tint text-brand px-1.5 text-[11.5px] tabular-nums leading-5">{n}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
