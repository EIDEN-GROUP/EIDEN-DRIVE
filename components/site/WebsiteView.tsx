"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowUpRight, Check, Film, FolderClosed, ImageIcon, Undo2, X } from "lucide-react";
import { PageHead, relTime } from "../dash/Dash";
import { Ring } from "../ui/Loaders";
import { toast } from "../ui/Toast";
import { SITE_CLIENTS, SITE_PARTS } from "@/lib/site-publish";

// The Website desk. Left: everything waiting for a decision (new files in
// linked folders + requests from the team). Right: the folders feeding the
// site. Below: each project page drawn as the same 2×2 it has on
// eiden-group.com, so a manager sees exactly which box a file lands in.

interface Pub {
  id: string; file_id: string; client: string; client_name: string; part: string; part_label: string;
  caption: string | null; status: "pending" | "approved" | "rejected"; created_at: string; decided_at: string | null;
  file_name: string; kind: "image" | "video" | null; requester: string; decider: string | null; mine: boolean;
}
interface Candidate {
  file_id: string; name: string; kind: "image" | "video"; client: string; client_name: string;
  part: string; part_label: string; folder_name: string; link_id: string;
}
interface LinkRow { id: string; name: string | null; client_slug: string; part: string; client_name: string; part_label: string }

/** One queue entry, whichever way it arrived. */
interface Review {
  key: string; name: string; kind: "image" | "video" | null; client: string; client_name: string;
  part: string; part_label: string; thumb: string | null; source: string; when: string | null;
  candidate?: Candidate; pub?: Pub;
}

const SITE = "https://www.eiden-group.com";
const PAGE = 9; // cards shown before "Show the other …"
const btn = "inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 rounded-lg text-[13.5px] font-medium transition-colors disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";
const ghost = `${btn} border border-line bg-surface hover:bg-tint`;

function indexThumb(fileId: string): string | null {
  // Files dropped in Drive but not synced yet carry a "g:" id: no stored thumbnail.
  return fileId.startsWith("g:") ? null : `/api/drive/download?file_id=${fileId}&thumb=1`;
}

function Thumb({ src, kind, className = "" }: { src: string | null; kind: "image" | "video" | null; className?: string }) {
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
      {kind === "video" && src && !broken && (
        <span className="absolute left-2 bottom-2 inline-flex items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] text-white">
          <Film size={11} aria-hidden="true" /> Video
        </span>
      )}
    </span>
  );
}

function Count({ n, label }: { n: number | null; label: string }) {
  return (
    <div className="min-w-0 px-4 py-3 sm:px-5 sm:py-4">
      <p className="text-[24px] sm:text-[28px] leading-none font-medium tabular-nums tracking-tight">{n ?? "–"}</p>
      <p className="mt-1.5 text-[12.5px] text-muted">{label}</p>
    </div>
  );
}

export default function WebsiteView() {
  const [rows, setRows] = useState<Pub[] | null>(null);
  const [manager, setManager] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [links, setLinks] = useState<LinkRow[]>([]);
  const [filter, setFilter] = useState<string>("all");
  const [more, setMore] = useState(false);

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

  async function decide(r: Review, approve: boolean): Promise<boolean> {
    let res: Response;
    if (r.candidate) {
      const c = r.candidate;
      res = await fetch("/api/site/publications", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ file_id: c.file_id, client: c.client, part: c.part, ...(approve ? {} : { decline: true }) }),
      });
    } else {
      res = await fetch("/api/site/publications", {
        method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: r.pub!.id, decision: approve ? "approved" : "rejected" }),
      });
    }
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

  const queue = useMemo<Review[]>(() => {
    const fromFolders: Review[] = (candidates ?? []).map((c) => ({
      key: `c|${c.file_id}|${c.client}|${c.part}`, name: c.name, kind: c.kind, client: c.client, client_name: c.client_name,
      part: c.part, part_label: c.part_label, thumb: indexThumb(c.file_id), source: `In “${c.folder_name}”`, when: null, candidate: c,
    }));
    const fromTeam: Review[] = (rows ?? []).filter((p) => p.status === "pending").map((p) => ({
      key: `p|${p.id}`, name: p.file_name, kind: p.kind, client: p.client, client_name: p.client_name,
      part: p.part, part_label: p.part_label, thumb: indexThumb(p.file_id),
      source: `Asked by ${p.mine ? "you" : p.requester}`, when: p.created_at, pub: p,
    }));
    return [...fromTeam, ...fromFolders];
  }, [candidates, rows]);

  if (!rows) return <div className="py-16 grid place-items-center" role="status" aria-label="Loading"><Ring className="size-6" /></div>;

  const live = rows.filter((r) => r.status === "approved");
  const declined = rows.filter((r) => r.status === "rejected").slice(0, 20);
  const mineWaiting = rows.filter((r) => r.status === "pending" && r.mine);
  const queueClients = SITE_CLIENTS.filter((c) => queue.some((q) => q.client === c.slug));
  const shown = filter === "all" ? queue : queue.filter((q) => q.client === filter);
  const pages = SITE_CLIENTS.map((c) => ({
    ...c,
    live: live.filter((p) => p.client === c.slug),
    links: links.filter((l) => l.client_slug === c.slug),
  })).filter((c) => c.live.length || c.links.length);
  const loadingFolders = manager && candidates === null;

  return (
    <>
      <PageHead title="Website"
        subtitle={manager
          ? "What goes on the project pages of eiden-group.com. Approve a file and it is on the page within seconds."
          : "Your requests to show photos and videos on eiden-group.com. A manager approves each one."}
        actions={
          <a href={SITE + "/portfolio"} target="_blank" rel="noreferrer" className={ghost}>
            Open the website <ArrowUpRight size={15} aria-hidden="true" />
          </a>
        } />
      {error && <p className="text-[13.5px] text-danger mb-4" role="alert">{error}</p>}

      {/* The day in four numbers. */}
      <div className="grid grid-cols-2 lg:grid-cols-4 rounded-2xl border border-line bg-surface divide-line [&>*]:border-line [&>*:nth-child(2n)]:border-l lg:[&>*:not(:first-child)]:border-l [&>*:nth-child(n+3)]:border-t lg:[&>*:nth-child(n+3)]:border-t-0 mb-4 sm:mb-5">
        <Count n={manager ? (loadingFolders ? null : queue.length) : mineWaiting.length} label={manager ? "to review" : "waiting for a manager"} />
        <Count n={live.length} label="live on the site" />
        <Count n={new Set(live.map((p) => p.client)).size} label={`of ${SITE_CLIENTS.length} project pages fed`} />
        <Count n={manager ? links.length : declined.length} label={manager ? "linked folders" : "declined"} />
      </div>

      <div className="grid gap-4 sm:gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
        {/* ── To review ───────────────────────────────────────────── */}
        <section className="rounded-2xl border border-line bg-surface min-w-0" aria-labelledby="review-h">
          <header className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 pt-4 sm:pt-5">
            <div className="min-w-0">
              <h2 id="review-h" className="text-[18px] sm:text-[20px] font-medium leading-tight">
                {manager ? "To review" : "Your requests"}
              </h2>
              <p className="text-[13px] text-muted mt-0.5">
                {manager ? "New files in linked folders, and files the team asked to publish." : "A manager approves or declines each one."}
              </p>
            </div>
            {manager && shown.length > 1 && (
              <button disabled={!!busy} onClick={() => { if (window.confirm(`Put ${shown.length} files on the website now?`)) void all(shown); }} className={ghost}>
                {busy === "all" ? <Ring className="size-4" /> : <Check size={15} aria-hidden="true" />}
                Approve {filter === "all" ? "all" : "these"} {shown.length}
              </button>
            )}
          </header>

          {manager && queueClients.length > 1 && (
            <div className="flex gap-1.5 overflow-x-auto px-4 sm:px-5 pt-4 -mb-1" role="tablist" aria-label="Filter by project">
              {[{ slug: "all", name: "All" }, ...queueClients].map((c) => {
                const n = c.slug === "all" ? queue.length : queue.filter((q) => q.client === c.slug).length;
                const on = filter === c.slug;
                return (
                  <button key={c.slug} role="tab" aria-selected={on} onClick={() => { setFilter(c.slug); setMore(false); }}
                    className={`shrink-0 min-h-[34px] px-3 rounded-lg text-[13px] border transition-colors ${on ? "border-brand bg-tint text-brand font-medium" : "border-line hover:bg-soft"}`}>
                    {c.name} <span className="tabular-nums text-muted">{n}</span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="p-4 sm:p-5">
            {loadingFolders ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3" aria-label="Reading the linked folders" role="status">
                {[0, 1, 2].map((i) => <div key={i} className="aspect-video rounded-xl bg-soft animate-pulse motion-reduce:animate-none" />)}
                <p className="col-span-full text-[12.5px] text-muted">Reading the linked folders in Google Drive…</p>
              </div>
            ) : (manager ? shown : mineWaiting.map((p) => queue.find((q) => q.pub?.id === p.id)!).filter(Boolean)).length === 0 ? (
              <div className="rounded-xl border border-dashed border-line px-5 py-8 text-center">
                <p className="text-[15px] font-medium">{manager ? "All caught up." : "No request waiting."}</p>
                <p className="mt-1 text-[13px] text-muted max-w-md mx-auto">
                  {manager
                    ? links.length
                      ? "New photos and videos dropped in a linked folder show up here, ready to approve."
                      : "Link a client's folder first: in Drive, right-click the folder, then Link to website…"
                    : "In Drive, right-click a photo or video, then Publish on website…"}
                </p>
              </div>
            ) : (
              <>
              <ul className="grid grid-cols-2 sm:grid-cols-3 2xl:grid-cols-4 gap-2.5 sm:gap-3" aria-label="Files to review">
                {(manager ? shown : queue.filter((q) => q.pub?.mine)).slice(0, more ? undefined : PAGE).map((r) => (
                  <li key={r.key} className="group rounded-xl border border-line bg-surface overflow-hidden flex flex-col">
                    <Thumb src={r.thumb} kind={r.kind} className="aspect-video border-b border-line" />
                    <div className="p-2.5 sm:p-3 flex-1 flex flex-col gap-2">
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-medium truncate" title={r.name}>{r.name}</p>
                        <p className="text-[12.5px] text-muted truncate">
                          <span className="text-ink">{r.client_name}</span> · {r.part_label}
                        </p>
                        <p className="text-[12px] text-muted truncate">{r.source}{r.when ? ` · ${relTime(r.when)}` : ""}</p>
                      </div>
                      <div className="mt-auto flex gap-2">
                        {manager ? (
                          <>
                            <button disabled={!!busy} onClick={() => one(r, true)} className={`${btn} flex-1 bg-brand text-white hover:bg-brand-deep`}>
                              {busy === r.key ? <Ring className="size-4" /> : <Check size={15} aria-hidden="true" />} <span className="max-[380px]:sr-only">Approve</span>
                            </button>
                            <button disabled={!!busy} onClick={() => one(r, false)} aria-label={`Decline ${r.name}`} title="Decline" className={`${ghost} px-3`}>
                              <X size={15} aria-hidden="true" />
                            </button>
                          </>
                        ) : r.pub && (
                          <button disabled={!!busy} onClick={() => takeDown(r.pub!)} className={`${ghost} flex-1`}>
                            <Undo2 size={15} aria-hidden="true" /> Withdraw
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
              {!more && (manager ? shown.length : 0) > PAGE && (
                <button onClick={() => setMore(true)} className={`${ghost} w-full mt-3`}>
                  Show the other {shown.length - PAGE}
                </button>
              )}
              </>
            )}
          </div>
        </section>

        {/* ── Linked folders + how it works ───────────────────────── */}
        <aside className="grid gap-4 sm:gap-5 lg:sticky lg:top-4">
          {manager && (
            <section className="rounded-2xl border border-line bg-surface p-4 sm:p-5" aria-labelledby="links-h">
              <h2 id="links-h" className="text-[16px] font-medium">Linked folders</h2>
              <p className="text-[12.5px] text-muted mt-0.5">Each folder feeds one box of a project page.</p>
              {links.length === 0 ? (
                <p className="mt-4 text-[13px] text-muted">{loadingFolders ? "Reading…" : "None yet."}</p>
              ) : (
                <ul className="mt-3 divide-y divide-line">
                  {links.map((l) => (
                    <li key={l.id} className="py-2.5 flex items-center gap-3">
                      <FolderClosed size={17} strokeWidth={1.8} className="text-brand shrink-0" aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <p className="text-[13.5px] font-medium truncate">{l.name ?? "Folder removed"}</p>
                        <p className="text-[12px] text-muted truncate">{l.client_name} → {l.part_label}</p>
                      </div>
                      <button disabled={!!busy} onClick={() => unlink(l)} className="shrink-0 min-h-[34px] px-2.5 rounded-lg text-[12.5px] text-muted hover:text-danger hover:bg-soft disabled:opacity-50">
                        Unlink
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
          <section className="rounded-2xl bg-tint p-4 sm:p-5" aria-labelledby="how-h">
            <h2 id="how-h" className="text-[14px] font-medium">How a file reaches the site</h2>
            <ol className="mt-2.5 grid gap-2 text-[13px] text-ink/85">
              <li><span className="tabular-nums text-brand font-medium mr-1.5">1</span>Right-click a client folder in Drive → Link to website…</li>
              <li><span className="tabular-nums text-brand font-medium mr-1.5">2</span>Drop photos or videos in it (JPG, PNG, WebP, MP4, MOV, under 300 MB).</li>
              <li><span className="tabular-nums text-brand font-medium mr-1.5">3</span>Approve here. The project page updates within seconds.</li>
            </ol>
          </section>
        </aside>
      </div>

      {/* ── The project pages, as they look on the site ───────────── */}
      <section className="mt-6 sm:mt-8" aria-labelledby="pages-h">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
          <h2 id="pages-h" className="text-[18px] sm:text-[20px] font-medium">On the website</h2>
          <p className="text-[13px] text-muted">Each page shows four boxes. Files you approve are added after the photos already on the page.</p>
        </div>
        {pages.length === 0 ? (
          <p className="rounded-2xl border border-line bg-surface px-5 py-8 text-center text-[13.5px] text-muted">Nothing published yet.</p>
        ) : (
          <div className="grid gap-4 sm:gap-5 xl:grid-cols-2">
            {pages.map((c) => (
              <article key={c.slug} className="rounded-2xl border border-line bg-surface p-4 sm:p-5 min-w-0">
                <header className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-[16px] font-medium truncate">{c.name}</h3>
                    <p className="text-[12.5px] text-muted tabular-nums">
                      {c.live.length} live · {c.links.length} folder{c.links.length === 1 ? "" : "s"}
                    </p>
                  </div>
                  <a href={`${SITE}/${c.slug}#le-travail`} target="_blank" rel="noreferrer"
                    className="shrink-0 inline-flex items-center gap-1 min-h-[36px] px-2.5 rounded-lg text-[13px] text-brand hover:bg-tint">
                    View page <ArrowUpRight size={14} aria-hidden="true" />
                  </a>
                </header>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {SITE_PARTS.map((part) => {
                    const items = c.live.filter((p) => p.part === part.id);
                    const fed = c.links.filter((l) => l.part === part.id).length;
                    return (
                      <div key={part.id} className={`rounded-xl border min-w-0 ${items.length ? "border-line" : "border-dashed border-line bg-soft/60"}`}>
                        <div className="flex items-baseline justify-between gap-2 px-3 pt-2.5">
                          <p className="text-[13px] font-medium">{part.label}</p>
                          <p className="text-[11.5px] text-muted tabular-nums">
                            {items.length ? `${items.length} live` : fed ? "folder linked" : "empty"}
                          </p>
                        </div>
                        {items.length > 0 ? (
                          <ul className="p-2 grid gap-1">
                            {items.map((p) => (
                              <li key={p.id} className="flex items-center gap-2 rounded-lg p-1 hover:bg-soft">
                                <Thumb src={p.kind === "video" ? `/api/site/media/${p.id}?poster=1` : indexThumb(p.file_id)} kind={null} className="size-10 rounded-md shrink-0" />
                                <div className="min-w-0 flex-1">
                                  <p className="text-[12.5px] truncate" title={p.file_name}>{p.caption || p.file_name}</p>
                                  <p className="text-[11.5px] text-muted truncate">{relTime(p.decided_at)}</p>
                                </div>
                                {manager && (
                                  <button disabled={!!busy} onClick={() => takeDown(p)} aria-label={`Take ${p.file_name} off the website`} title="Take down"
                                    className="shrink-0 grid place-items-center size-9 rounded-lg text-muted hover:text-danger hover:bg-surface disabled:opacity-50">
                                    {busy === p.id ? <Ring className="size-4" /> : <X size={15} aria-hidden="true" />}
                                  </button>
                                )}
                              </li>
                            ))}
                          </ul>
                        ) : <div className="h-12" />}
                      </div>
                    );
                  })}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {declined.length > 0 && (
        <details className="mt-6 rounded-2xl border border-line bg-surface px-4 sm:px-5 py-3 group">
          <summary className="cursor-pointer list-none flex items-center justify-between min-h-[36px] text-[14px] font-medium">
            Declined <span className="text-[12.5px] text-muted font-normal tabular-nums">{declined.length} · won’t be offered again</span>
          </summary>
          <ul className="mt-2 divide-y divide-line">
            {declined.map((p) => (
              <li key={p.id} className="py-2 flex items-center justify-between gap-3 text-[13px]">
                <span className="truncate">{p.file_name}</span>
                <span className="shrink-0 text-muted">{p.client_name} · {p.part_label} · {relTime(p.decided_at)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
