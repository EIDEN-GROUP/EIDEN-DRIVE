"use client";
import Link from "next/link";
import { ArrowUpRight, FolderClosed } from "lucide-react";
import { PageHead } from "../dash/Dash";
import { Ring } from "../ui/Loaders";
import { SITE_CLIENTS } from "@/lib/site-publish";
import { SECTIONS, SITE, SiteTabs, ghost, useSiteData } from "./site-data";

// Website overview: the numbers, then every client page with its folders and
// what's live in each box. The review work happens on the Photos / Videos /
// Design pages.

function Count({ n, label, href }: { n: number | null; label: string; href?: string }) {
  const body = (
    <>
      <p className="text-[24px] sm:text-[28px] leading-none font-medium tabular-nums tracking-tight">{n ?? "–"}</p>
      <p className="mt-1.5 text-[12.5px] text-muted">{label}</p>
    </>
  );
  return href
    ? <Link href={href} className="block min-w-0 px-4 py-3 sm:px-5 sm:py-4 hover:bg-soft transition-colors">{body}</Link>
    : <div className="min-w-0 px-4 py-3 sm:px-5 sm:py-4">{body}</div>;
}

export default function WebsiteView() {
  const { rows, manager, error, links, busy, queue, loadingFolders, unlink } = useSiteData();
  if (!rows) return <div className="py-16 grid place-items-center" role="status" aria-label="Loading"><Ring className="size-6" /></div>;

  const live = rows.filter((r) => r.status === "approved");
  const firstWaiting = SECTIONS.find((s) => queue.some((q) => q.part === s.part));
  const clients = SITE_CLIENTS.map((c) => ({
    ...c,
    links: links.filter((l) => l.client_slug === c.slug),
    waiting: queue.filter((q) => q.client === c.slug).length,
    live: Object.fromEntries(SECTIONS.map((s) => [s.part, live.filter((p) => p.client === c.slug && p.part === s.part).length])) as Record<string, number>,
  }));
  const active = clients.filter((c) => c.links.length || c.waiting || Object.values(c.live).some(Boolean));
  const idle = clients.filter((c) => !active.includes(c));

  return (
    <>
      <PageHead title="Website"
        subtitle="What goes on the project pages of eiden-group.com."
        actions={
          <a href={SITE + "/portfolio"} target="_blank" rel="noreferrer" className={ghost}>
            Open the website <ArrowUpRight size={15} aria-hidden="true" />
          </a>
        } />
      <SiteTabs active="" queue={loadingFolders ? null : queue} />
      {error && <p className="text-[13.5px] text-danger mb-4" role="alert">{error}</p>}

      <div className="grid grid-cols-2 lg:grid-cols-4 rounded-2xl border border-line bg-surface overflow-hidden [&>*]:border-line [&>*:nth-child(2n)]:border-l lg:[&>*:not(:first-child)]:border-l [&>*:nth-child(n+3)]:border-t lg:[&>*:nth-child(n+3)]:border-t-0 mb-5 sm:mb-6">
        <Count n={loadingFolders ? null : queue.length} label={manager ? "to review" : "your requests waiting"}
          href={firstWaiting ? `/website/${firstWaiting.slug}` : undefined} />
        <Count n={live.length} label="live on the site" />
        <Count n={active.filter((c) => Object.values(c.live).some(Boolean)).length} label={`of ${SITE_CLIENTS.length} project pages fed`} />
        <Count n={links.length} label="linked folders" />
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start">
        <section className="rounded-2xl border border-line bg-surface min-w-0 overflow-hidden" aria-labelledby="clients-h">
          <header className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3">
            <h2 id="clients-h" className="text-[18px] sm:text-[20px] font-medium leading-tight">Clients</h2>
            <p className="text-[13px] text-muted mt-0.5">Each client has a page on the site with four boxes. Numbers are files live in each box.</p>
          </header>

          {/* Desktop: a table. Phone: one line per client. */}
          <table className="hidden md:table w-full text-[13.5px]">
            <thead>
              <tr className="text-left text-[12px] text-muted border-y border-line bg-soft/60">
                <th scope="col" className="font-normal px-5 py-2">Client</th>
                <th scope="col" className="font-normal px-3 py-2">Folders</th>
                {SECTIONS.map((s) => <th key={s.slug} scope="col" className="font-normal px-3 py-2 text-right">{s.label}</th>)}
                <th scope="col" className="font-normal px-3 py-2 text-right">To review</th>
                <th scope="col" className="px-5 py-2"><span className="sr-only">Page</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {active.map((c) => (
                <tr key={c.slug} className="hover:bg-soft/60">
                  <th scope="row" className="px-5 py-3 text-left font-medium">{c.name}</th>
                  <td className="px-3 py-3 text-muted">
                    {c.links.length ? Array.from(new Set(c.links.map((l) => l.part_label))).map((p) => `${p} (${c.links.filter((l) => l.part_label === p).length})`).join(", ") : "—"}
                  </td>
                  {SECTIONS.map((s) => (
                    <td key={s.slug} className={`px-3 py-3 text-right tabular-nums ${c.live[s.part] ? "" : "text-muted/60"}`}>{c.live[s.part] || "·"}</td>
                  ))}
                  <td className="px-3 py-3 text-right tabular-nums">
                    {c.waiting ? <span className="rounded-md bg-tint text-brand px-1.5 py-0.5 font-medium">{c.waiting}</span> : <span className="text-muted/60">·</span>}
                  </td>
                  <td className="px-5 py-3 text-right">
                    <a href={`${SITE}/${c.slug}#le-travail`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand hover:underline">
                      Page <ArrowUpRight size={13} aria-hidden="true" />
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <ul className="md:hidden divide-y divide-line border-t border-line">
            {active.map((c) => (
              <li key={c.slug} className="px-4 py-3">
                <div className="flex items-center justify-between gap-3">
                  <p className="font-medium text-[14.5px]">{c.name}</p>
                  <a href={`${SITE}/${c.slug}#le-travail`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 min-h-[36px] text-[13px] text-brand">
                    Page <ArrowUpRight size={13} aria-hidden="true" />
                  </a>
                </div>
                <p className="text-[12.5px] text-muted tabular-nums">
                  {SECTIONS.map((s) => `${s.label} ${c.live[s.part]}`).join(" · ")}
                  {c.waiting ? ` · ${c.waiting} to review` : ""}
                </p>
              </li>
            ))}
          </ul>

          {active.length === 0 && <p className="px-5 py-8 text-center text-[13.5px] text-muted border-t border-line">No client is fed yet. Link a folder to start.</p>}
          {idle.length > 0 && (
            <p className="px-4 sm:px-5 py-3 text-[12.5px] text-muted border-t border-line">
              Nothing yet for {idle.map((c) => c.name).join(", ")}.
            </p>
          )}
        </section>

        <aside className="grid gap-5 lg:sticky lg:top-4">
          {manager && (
            <section className="rounded-2xl border border-line bg-surface p-4 sm:p-5" aria-labelledby="links-h">
              <h2 id="links-h" className="text-[16px] font-medium">Linked folders</h2>
              <p className="text-[12.5px] text-muted mt-0.5">Each folder feeds one box of a client page.</p>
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
              <li><span className="tabular-nums text-brand font-medium mr-1.5">3</span>Approve them under Photos, Videos or Design. The page updates within seconds.</li>
            </ol>
          </section>
        </aside>
      </div>
    </>
  );
}
