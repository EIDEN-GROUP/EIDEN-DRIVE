"use client";
import { useState } from "react";
import { ArrowUpRight, Check, Undo2, X } from "lucide-react";
import { PageHead, relTime } from "../dash/Dash";
import { Ring } from "../ui/Loaders";
import { SITE_CLIENTS } from "@/lib/site-publish";
import { SECTIONS, SITE, SiteTabs, Thumb, btn, ghost, useSiteData } from "./site-data";

// One box of the project pages (Photos, Videos or Design) on its own page:
// what waits for a decision, then what is live, client by client.

const PAGE = 12; // cards before "Show the other …"

const COPY: Record<string, { sub: string; empty: string }> = {
  photos: { sub: "Photos for the Photos box of each client page.", empty: "No new photo in the linked folders." },
  videos: { sub: "Videos for the Video box of each client page. Web exports only: MP4 or MOV under 300 MB.", empty: "No new video in the linked folders." },
  design: { sub: "Brand boards, posts and screens for the Design box of each client page.", empty: "No new design in the linked folders." },
};

export default function WebsitePart({ section }: { section: "photos" | "videos" | "design" }) {
  const s = SECTIONS.find((x) => x.slug === section)!;
  const { rows, manager, error, queue, busy, loadingFolders, one, all, takeDown } = useSiteData();
  const [filter, setFilter] = useState("all");
  const [more, setMore] = useState(false);

  if (!rows) return <div className="py-16 grid place-items-center" role="status" aria-label="Loading"><Ring className="size-6" /></div>;

  const mine = queue.filter((q) => q.part === s.part && (manager || q.pub?.mine));
  const clientsWaiting = SITE_CLIENTS.filter((c) => mine.some((q) => q.client === c.slug));
  const shown = filter === "all" ? mine : mine.filter((q) => q.client === filter);
  const live = rows.filter((r) => r.status === "approved" && r.part === s.part);
  const liveBy = SITE_CLIENTS.map((c) => ({ ...c, items: live.filter((p) => p.client === c.slug) })).filter((c) => c.items.length);
  const declined = rows.filter((r) => r.status === "rejected" && r.part === s.part).slice(0, 30);

  return (
    <>
      <PageHead title="Website" subtitle={COPY[section].sub} />
      <SiteTabs active={section} queue={loadingFolders ? null : queue} />
      {error && <p className="text-[13.5px] text-danger mb-4" role="alert">{error}</p>}

      {/* ── To review ─────────────────────────────────────────────── */}
      <section aria-labelledby="review-h">
        <div className="flex flex-wrap items-end justify-between gap-3 mb-3">
          <div>
            <h2 id="review-h" className="text-[18px] sm:text-[20px] font-medium leading-tight">
              To review <span className="text-muted tabular-nums font-normal">{loadingFolders ? "" : mine.length}</span>
            </h2>
            <p className="text-[13px] text-muted mt-0.5">{manager ? "Approve to put it on the client page. ✕ declines it for good." : "A manager approves or declines each one."}</p>
          </div>
          {manager && shown.length > 1 && (
            <button disabled={!!busy}
              onClick={() => { if (window.confirm(`Put ${shown.length} ${s.label.toLowerCase()} on the website now?`)) void all(shown); }}
              className={ghost}>
              {busy === "all" ? <Ring className="size-4" /> : <Check size={15} aria-hidden="true" />}
              Approve {filter === "all" ? "all" : "these"} {shown.length}
            </button>
          )}
        </div>

        {clientsWaiting.length > 1 && (
          <div className="flex gap-1.5 overflow-x-auto pb-3" role="tablist" aria-label="Filter by client">
            {[{ slug: "all", name: "All clients" }, ...clientsWaiting].map((c) => {
              const n = c.slug === "all" ? mine.length : mine.filter((q) => q.client === c.slug).length;
              const on = filter === c.slug;
              return (
                <button key={c.slug} role="tab" aria-selected={on} onClick={() => { setFilter(c.slug); setMore(false); }}
                  className={`shrink-0 min-h-[36px] px-3 rounded-lg text-[13px] border transition-colors ${on ? "border-brand bg-tint text-brand font-medium" : "border-line bg-surface hover:bg-soft"}`}>
                  {c.name} <span className="tabular-nums text-muted">{n}</span>
                </button>
              );
            })}
          </div>
        )}

        {loadingFolders ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3" role="status" aria-label="Reading the linked folders">
            {[0, 1, 2, 3].map((i) => <div key={i} className="aspect-video rounded-xl bg-soft animate-pulse motion-reduce:animate-none" />)}
            <p className="col-span-full text-[12.5px] text-muted">Reading the linked folders in Google Drive…</p>
          </div>
        ) : shown.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line bg-surface px-5 py-10 text-center">
            <p className="text-[15px] font-medium">All caught up.</p>
            <p className="mt-1 text-[13px] text-muted">{COPY[section].empty}</p>
          </div>
        ) : (
          <>
            <ul className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-2.5 sm:gap-3" aria-label={`${s.label} to review`}>
              {shown.slice(0, more ? undefined : PAGE).map((r) => (
                <li key={r.key} className="rounded-xl border border-line bg-surface overflow-hidden flex flex-col">
                  <Thumb src={r.thumb} kind={r.kind} className={`${section === "videos" ? "aspect-video" : "aspect-[4/3]"} border-b border-line`} />
                  <div className="p-2.5 sm:p-3 flex-1 flex flex-col gap-2">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-medium truncate" title={r.name}>{r.name}</p>
                      <p className="text-[12.5px] truncate">{r.client_name}</p>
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
            {!more && shown.length > PAGE && (
              <button onClick={() => setMore(true)} className={`${ghost} w-full mt-3`}>Show the other {shown.length - PAGE}</button>
            )}
          </>
        )}
      </section>

      {/* ── Live ──────────────────────────────────────────────────── */}
      <section className="mt-8 sm:mt-10" aria-labelledby="live-h">
        <h2 id="live-h" className="text-[18px] sm:text-[20px] font-medium leading-tight">
          On the website <span className="text-muted tabular-nums font-normal">{live.length}</span>
        </h2>
        <p className="text-[13px] text-muted mt-0.5 mb-3">Shown after the {s.label.toLowerCase()} already on each page.</p>
        {liveBy.length === 0 ? (
          <p className="rounded-2xl border border-line bg-surface px-5 py-8 text-center text-[13.5px] text-muted">Nothing approved here yet.</p>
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
