"use client";
import { useState } from "react";
import Pagination, { usePagination } from "../ui/Pagination";
import { ArrowUpRight, ChevronDown, ChevronUp, Send, Undo2, X } from "lucide-react";
import { PageHead, relTime } from "../dash/Dash";
import { Ring } from "../ui/Loaders";
import { SITE_CLIENTS } from "@/lib/site-publish";
import { SECTIONS, SITE, SiteTabs, Thumb, btn, ghost, useSiteData } from "./site-data";

// One box of the project pages (Photos, Videos or Design) on its own page:
// what waits for a decision, then what is live, client by client.

type Sort = { key: "name" | "modified" | "size"; dir: 1 | -1 };

function SortTh({ k, sort, setSort, className = "", children }: { k: Sort["key"]; sort: Sort; setSort: (s: Sort) => void; className?: string; children: React.ReactNode }) {
  const on = sort.key === k;
  return (
    <th scope="col" aria-sort={on ? (sort.dir === 1 ? "ascending" : "descending") : "none"} className={`px-3 py-1.5 font-medium ${className}`}>
      <button type="button" onClick={() => setSort({ key: k, dir: on ? (sort.dir === 1 ? -1 : 1) : 1 })}
        className="inline-flex items-center gap-1 min-h-[36px] rounded-md hover:text-ink">
        {children}
        {on && (sort.dir === 1 ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />)}
      </button>
    </th>
  );
}

function bytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(n < 10 * 1024 ** 2 ? 1 : 0)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}
function shortDate(iso: string) {
  const d = new Date(iso);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });
}
function kindLabel(name: string, kind: "image" | "video" | null) {
  const ext = name.includes(".") ? name.split(".").pop()!.toUpperCase() : "";
  return `${ext ? `${ext} ` : ""}${kind === "video" ? "video" : "image"}`;
}

const COPY: Record<string, { sub: string; empty: string }> = {
  photos: { sub: "Photos for the Photos box of each client page.", empty: "No new photo in the linked folders." },
  videos: { sub: "Videos for the Video box of each client page. Web exports only: MP4 or MOV under 300 MB.", empty: "No new video in the linked folders." },
  design: { sub: "Brand boards, posts and screens for the Design box of each client page.", empty: "No new design in the linked folders." },
};

export default function WebsitePart({ section }: { section: "photos" | "videos" | "design" }) {
  const s = SECTIONS.find((x) => x.slug === section)!;
  const { rows, manager, error, queue, busy, loadingFolders, one, many, takeDown } = useSiteData();
  const [filter, setFilter] = useState("all");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [sort, setSort] = useState<Sort>({ key: "name", dir: 1 });

  const mineAll = queue.filter((q) => q.part === s.part && (manager || q.pub?.mine));
  const shownAll = (filter === "all" ? mineAll : mineAll.filter((q) => q.client === filter)).slice().sort((a, b) => {
    const v = sort.key === "name" ? a.name.localeCompare(b.name, undefined, { numeric: true })
      : sort.key === "size" ? (a.size ?? 0) - (b.size ?? 0)
      : (a.modified ?? "").localeCompare(b.modified ?? "");
    return v * sort.dir;
  });
  const pager = usePagination(shownAll, { defaultSize: 50, storageKey: "site-publish", resetKey: `${filter}|${sort.key}|${sort.dir}` });

  if (!rows) return <div className="py-16 grid place-items-center" role="status" aria-label="Loading"><Ring className="size-6" /></div>;

  const mine = queue.filter((q) => q.part === s.part && (manager || q.pub?.mine));
  const clientsWaiting = SITE_CLIENTS.filter((c) => mine.some((q) => q.client === c.slug));
  const shown = shownAll;
  // Selection only counts files still waiting (a publish removes them from the list).
  const allPicked = shown.length > 0 && shown.every((r) => picked.has(r.key));
  const toggle = (key: string) => setPicked((cur) => { const n = new Set(cur); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  async function bulk(approve: boolean) {
    const list = shown.filter((r) => picked.has(r.key));
    if (!list.length) return;
    if (!approve && !window.confirm(`Decline ${list.length} file${list.length > 1 ? "s" : ""}? They won't be offered again.`)) return;
    const done = await many(list, approve);
    setPicked((cur) => { const n = new Set(cur); done.forEach((k) => n.delete(k)); return n; });
  }
  const live = rows.filter((r) => r.status === "approved" && r.part === s.part);
  const liveBy = SITE_CLIENTS.map((c) => ({ ...c, items: live.filter((p) => p.client === c.slug) })).filter((c) => c.items.length);
  const declined = rows.filter((r) => r.status === "rejected" && r.part === s.part).slice(0, 30);

  return (
    <>
      <PageHead title="Website" subtitle={COPY[section].sub} />
      <SiteTabs active={section} queue={loadingFolders ? null : queue} />
      {error && <p className="text-[13.5px] text-danger mb-4" role="alert">{error}</p>}

      {/* ── To publish ────────────────────────────────────────────── */}
      <section aria-labelledby="review-h">
        <div className="flex flex-wrap items-end justify-between gap-3 mb-3">
          <div>
            <h2 id="review-h" className="text-[18px] sm:text-[20px] font-medium leading-tight">
              To publish <span className="text-muted tabular-nums font-normal">{loadingFolders ? "" : mine.length}</span>
            </h2>
            <p className="text-[13px] text-muted mt-0.5">{manager ? "Tick the files, then Publish. ✕ declines a file for good." : "A manager publishes or declines each one."}</p>
          </div>
        </div>

        {clientsWaiting.length > 1 && (
          <div className="flex gap-1.5 overflow-x-auto pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist" aria-label="Filter by client">
            {[{ slug: "all", name: "All clients" }, ...clientsWaiting].map((c) => {
              const n = c.slug === "all" ? mine.length : mine.filter((q) => q.client === c.slug).length;
              const on = filter === c.slug;
              return (
                <button key={c.slug} role="tab" aria-selected={on} onClick={() => { setFilter(c.slug); setPicked(new Set()); }}
                  className={`shrink-0 min-h-[36px] px-3 rounded-lg text-[13px] border transition-colors ${on ? "border-brand bg-tint text-brand font-medium" : "border-line bg-surface hover:bg-soft"}`}>
                  {c.name} <span className="tabular-nums text-muted">{n}</span>
                </button>
              );
            })}
          </div>
        )}

        {loadingFolders ? (
          <div className="rounded-2xl border border-line bg-surface overflow-hidden" role="status" aria-label="Reading the linked folders">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center gap-3 px-4 h-14 border-b border-line last:border-0">
                <span className="size-9 rounded-md bg-soft animate-pulse motion-reduce:animate-none" />
                <span className="h-3 w-1/3 rounded bg-soft animate-pulse motion-reduce:animate-none" />
              </div>
            ))}
            <p className="px-4 py-3 text-[12.5px] text-muted">Reading the linked folders in Google Drive…</p>
          </div>
        ) : shown.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line bg-surface px-5 py-10 text-center">
            <p className="text-[15px] font-medium">All caught up.</p>
            <p className="mt-1 text-[13px] text-muted">{COPY[section].empty}</p>
          </div>
        ) : (
          <div className="rounded-2xl border border-line bg-surface overflow-hidden">
            {manager && picked.size > 0 && (
              <div className="sticky top-0 z-10 flex items-center gap-2 px-3 sm:px-4 py-2.5 bg-tint border-b border-line" role="toolbar" aria-label="Selected files">
                <span className="text-[13.5px] font-medium tabular-nums mr-auto">{picked.size} selected</span>
                <button disabled={!!busy} onClick={() => setPicked(new Set())} className={`${ghost} min-h-[36px]`}>Clear</button>
                <button disabled={!!busy} onClick={() => void bulk(false)} className={`${ghost} min-h-[36px] hover:text-danger`}>
                  {busy === "decline" ? <Ring className="size-4" /> : <X size={15} aria-hidden="true" />} <span className="max-sm:sr-only">Decline</span>
                </button>
                <button disabled={!!busy} onClick={() => void bulk(true)} className={`${btn} min-h-[36px] bg-brand text-white hover:bg-brand-deep`}>
                  {busy === "all" ? <Ring className="size-4" /> : <Send size={15} aria-hidden="true" />} Publish {picked.size}
                </button>
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-[13.5px] border-collapse">
                <thead>
                  <tr className="bg-tint/60 text-left text-[13px] text-ink/80">
                    {manager && (
                      <th scope="col" className="w-11 pl-3 sm:pl-4">
                        <input type="checkbox" aria-label={`Select all ${shown.length}`} checked={allPicked}
                          ref={(el) => { if (el) el.indeterminate = picked.size > 0 && !allPicked; }}
                          onChange={() => setPicked(allPicked ? new Set() : new Set(shown.map((r) => r.key)))}
                          className="size-4 accent-[var(--brand)] cursor-pointer align-middle" />
                      </th>
                    )}
                    <SortTh k="name" sort={sort} setSort={setSort}>Name</SortTh>
                    <th scope="col" className="hidden md:table-cell px-3 py-3 font-medium">Client</th>
                    <th scope="col" className="hidden lg:table-cell px-3 py-3 font-medium">Location</th>
                    <SortTh k="modified" sort={sort} setSort={setSort} className="hidden sm:table-cell">Modified</SortTh>
                    <SortTh k="size" sort={sort} setSort={setSort} className="hidden sm:table-cell">Size</SortTh>
                    <th scope="col" className="hidden xl:table-cell px-3 py-3 font-medium">Kind</th>
                    <th scope="col" className="w-[1%] px-3 py-3"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {pager.pageItems.map((r) => {
                    const on = picked.has(r.key);
                    return (
                      <tr key={r.key} onClick={manager ? () => toggle(r.key) : undefined}
                        className={`border-t border-line transition-colors ${manager ? "cursor-pointer" : ""} ${on ? "bg-tint/70" : "hover:bg-soft"}`}>
                        {manager && (
                          <td className="pl-3 sm:pl-4">
                            <input type="checkbox" checked={on} aria-label={`Select ${r.name}`} onClick={(e) => e.stopPropagation()} onChange={() => toggle(r.key)}
                              className="size-4 accent-[var(--brand)] cursor-pointer align-middle" />
                          </td>
                        )}
                        <td className="px-3 py-2 max-w-0 w-full">
                          <div className="flex items-center gap-3 min-w-0">
                            <Thumb src={r.thumb} kind={r.kind} className="size-10 shrink-0 rounded-md border border-line" />
                            <div className="min-w-0">
                              <p className="truncate font-medium" title={r.name}>{r.name}</p>
                              <p className="truncate text-[12px] text-muted md:hidden">{r.client_name} · {r.location}</p>
                            </div>
                          </div>
                        </td>
                        <td className="hidden md:table-cell px-3 py-2 whitespace-nowrap">{r.client_name}</td>
                        <td className="hidden lg:table-cell px-3 py-2 text-muted"><span className="block truncate max-w-[12rem] 2xl:max-w-[16rem]" title={r.location}>{r.location}</span></td>
                        <td className="hidden sm:table-cell px-3 py-2 text-muted whitespace-nowrap tabular-nums">{r.modified ? shortDate(r.modified) : "—"}</td>
                        <td className="hidden sm:table-cell px-3 py-2 text-muted whitespace-nowrap tabular-nums">{r.size ? bytes(r.size) : "—"}</td>
                        <td className="hidden xl:table-cell px-3 py-2 text-muted whitespace-nowrap">{kindLabel(r.name, r.kind)}</td>
                        <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                          <div className="flex justify-end gap-1.5 whitespace-nowrap">
                            {manager ? (
                              <>
                                <button disabled={!!busy} onClick={() => one(r, true)} className={`${ghost} min-h-[34px] px-3 text-brand hover:border-brand`}>
                                  {busy === r.key ? <Ring className="size-4" /> : <span className="max-sm:sr-only">Publish</span>}
                                  {busy !== r.key && <Send size={14} aria-hidden="true" className="sm:hidden" />}
                                </button>
                                <button disabled={!!busy} onClick={() => one(r, false)} aria-label={`Decline ${r.name}`} title="Decline" className={`${ghost} min-h-[34px] px-2.5`}>
                                  <X size={15} aria-hidden="true" />
                                </button>
                              </>
                            ) : r.pub && (
                              <button disabled={!!busy} onClick={() => takeDown(r.pub!)} className={`${ghost} min-h-[34px]`}>
                                <Undo2 size={15} aria-hidden="true" /> Withdraw
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="border-t border-line px-3 sm:px-4">
              <Pagination pager={pager} noun="files" />
            </div>
          </div>
        )}
      </section>

      {/* ── Live ──────────────────────────────────────────────────── */}
      <section className="mt-8 sm:mt-10" aria-labelledby="live-h">
        <h2 id="live-h" className="text-[18px] sm:text-[20px] font-medium leading-tight">
          On the website <span className="text-muted tabular-nums font-normal">{live.length}</span>
        </h2>
        <p className="text-[13px] text-muted mt-0.5 mb-3">Shown after the {s.label.toLowerCase()} already on each page.</p>
        {liveBy.length === 0 ? (
          <p className="rounded-2xl border border-line bg-surface px-5 py-8 text-center text-[13.5px] text-muted">Nothing published here yet.</p>
        ) : (
          <div className="grid gap-4">
            {liveBy.map((c) => (
              <article key={c.slug} className="rounded-2xl border border-line bg-surface p-4 sm:p-5">
                <header className="flex items-center justify-between gap-3 mb-3">
                  <h3 className="text-[15px] font-medium">{c.name} <span className="text-muted font-normal tabular-nums">{c.items.length}</span></h3>
                  <a href={`${SITE}/${c.slug}#le-travail`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 min-h-[36px] px-2 rounded-lg text-[13px] text-brand hover:bg-tint">
                    View page <ArrowUpRight size={14} aria-hidden="true" />
                  </a>
                </header>
                <ul className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-6 gap-2.5">
                  {c.items.map((p) => (
                    <li key={p.id} className="min-w-0">
                      <div className="relative">
                        <Thumb src={`/api/site/media/${p.id}${p.kind === "video" ? "?poster=1" : ""}`} kind={p.kind}
                          className={`${section === "videos" ? "aspect-video" : "aspect-[4/3]"} rounded-lg border border-line`} />
                        {manager && (
                          <button disabled={!!busy} onClick={() => takeDown(p)} aria-label={`Take ${p.file_name} off the website`} title="Take down"
                            className="absolute top-1.5 right-1.5 grid place-items-center size-8 rounded-md bg-surface/95 border border-line text-muted hover:text-danger disabled:opacity-50">
                            {busy === p.id ? <Ring className="size-3.5" /> : <X size={14} aria-hidden="true" />}
                          </button>
                        )}
                      </div>
                      <p className="mt-1.5 text-[12.5px] truncate" title={p.file_name}>{p.caption || p.file_name}</p>
                      <p className="text-[11.5px] text-muted">{relTime(p.decided_at)}</p>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        )}
      </section>

      {declined.length > 0 && (
        <details className="mt-6 rounded-2xl border border-line bg-surface px-4 sm:px-5 py-3">
          <summary className="cursor-pointer list-none flex items-center justify-between min-h-[36px] text-[14px] font-medium">
            Declined <span className="text-[12.5px] text-muted font-normal tabular-nums">{declined.length} · won’t be offered again</span>
          </summary>
          <ul className="mt-2 divide-y divide-line">
            {declined.map((p) => (
              <li key={p.id} className="py-2 flex items-center justify-between gap-3 text-[13px]">
                <span className="truncate">{p.file_name}</span>
                <span className="shrink-0 text-muted">{p.client_name} · {relTime(p.decided_at)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
