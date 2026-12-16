"use client";
import { useCallback, useEffect, useState } from "react";
import { ExternalLink, Film, FolderClosed, ImageIcon } from "lucide-react";
import { PageHead, Panel, StatusPill, EmptyNote, relTime } from "../dash/Dash";
import { Ring } from "../ui/Loaders";
import { toast } from "../ui/Toast";
import { SITE_CLIENTS } from "@/lib/site-publish";

interface Pub {
  id: string; file_id: string; client: string; client_name: string; part: string; part_label: string;
  caption: string | null; status: "pending" | "approved" | "rejected"; created_at: string; decided_at: string | null;
  file_name: string; kind: "image" | "video" | null; requester: string; decider: string | null; mine: boolean;
}

const SITE = "https://www.eiden-group.com";

interface Candidate {
  file_id: string; name: string; kind: "image" | "video"; client: string; client_name: string;
  part: string; part_label: string; folder_name: string; link_id: string;
}
interface LinkRow { id: string; name: string | null; client_name: string; part_label: string }

function Thumb({ p }: { p: { file_id: string; kind: "image" | "video" | null } }) {
  const [broken, setBroken] = useState(false);
  const Icon = p.kind === "video" ? Film : ImageIcon;
  return (
    <span className="relative size-14 shrink-0 overflow-hidden rounded-lg border border-line bg-soft grid place-items-center">
      {!broken && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/api/drive/download?file_id=${p.file_id}&thumb=1`} alt="" loading="lazy" onError={() => setBroken(true)}
          className="absolute inset-0 size-full object-cover" />
      )}
      {broken && <Icon size={20} className="text-muted" />}
    </span>
  );
}

export default function WebsiteView() {
  const [rows, setRows] = useState<Pub[] | null>(null);
  const [manager, setManager] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [links, setLinks] = useState<LinkRow[]>([]);

  const load = useCallback(async () => {
    const r = await fetch("/api/site/publications");
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { setError(d.error ?? "Couldn't load the website requests."); setRows([]); return; }
    setManager(!!d.manager);
    setRows(d.results as Pub[]);
    if (d.manager) {
      const f = await fetch("/api/site/folders").then((x) => x.json()).catch(() => ({}));
      setCandidates((f.candidates ?? []) as Candidate[]);
      setLinks((f.links ?? []) as LinkRow[]);
    }
  }, []);

  async function decideCandidate(c: Candidate, approve: boolean) {
    const key = `${c.file_id}|${c.client}|${c.part}`;
    setBusy(key);
    const r = await fetch("/api/site/publications", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ file_id: c.file_id, client: c.client, part: c.part, ...(approve ? {} : { decline: true }) }),
    });
    const d = await r.json().catch(() => ({}));
    setBusy(null);
    if (!r.ok) { toast({ text: d.error ?? "Couldn't save that.", tone: "err" }); return; }
    toast({ text: approve ? `Live on ${c.client_name}.` : "Declined — it won't be offered again.", tone: "ok" });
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
  useEffect(() => { void load(); }, [load]);

  async function act(p: Pub, kind: "approved" | "rejected" | "remove") {
    setBusy(p.id);
    const r = kind === "remove"
      ? await fetch("/api/site/publications", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: p.id }) })
      : await fetch("/api/site/publications", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: p.id, decision: kind }) });
    const d = await r.json().catch(() => ({}));
    setBusy(null);
    if (!r.ok) { toast({ text: d.error ?? "Couldn't save that.", tone: "err" }); return; }
    toast({
      text: kind === "approved" ? `Live on ${p.client_name}.` : kind === "rejected" ? "Declined." : p.status === "approved" ? "Taken off the website." : "Request withdrawn.",
      tone: "ok",
    });
    void load();
  }

  if (!rows) return <div className="py-16 grid place-items-center" role="status" aria-label="Loading"><Ring className="size-6" /></div>;

  const pending = rows.filter((r) => r.status === "pending");
  const live = rows.filter((r) => r.status === "approved");
  const declined = rows.filter((r) => r.status === "rejected").slice(0, 20);
  const btn = "min-h-[40px] px-4 rounded-lg text-[13.5px] font-medium disabled:opacity-50 transition";

  const row = (p: Pub, actions: React.ReactNode) => (
    <li key={p.id} className="py-3.5 flex flex-wrap items-center gap-x-4 gap-y-2">
      <Thumb p={p} />
      <div className="min-w-0 flex-1 basis-48">
        <p className="text-[15px] font-medium truncate">{p.file_name}</p>
        <p className="text-[12.5px] text-muted truncate">
          {p.client_name} · {p.part_label} · by {p.mine ? "you" : p.requester} · {relTime(p.decided_at ?? p.created_at)}
        </p>
        {p.caption && <p className="text-[12.5px] text-ink/80 truncate">“{p.caption}”</p>}
      </div>
      <div className="flex gap-2">{actions}</div>
    </li>
  );

  const byClient = SITE_CLIENTS.map((c) => ({ ...c, items: live.filter((p) => p.client === c.slug) })).filter((c) => c.items.length);

  return (
    <>
      <PageHead title="Website"
        subtitle={manager
          ? "Photos and videos the team wants on eiden-group.com. Approve them and they appear on the project page within seconds."
          : "Your requests to show photos and videos on eiden-group.com. A manager approves each one."} />
      {error && <p className="text-[13.5px] text-danger mb-4" role="alert">{error}</p>}

      <div className="grid gap-4 sm:gap-5">
        {manager && (
          <Panel title="New in linked folders"
            subtitle="Photos and videos added to a client's folder. Approve to put them on the page."
            actions={candidates.length ? <StatusPill tone="warn">{candidates.length} new</StatusPill> : undefined}>
            {candidates.length === 0 ? (
              <EmptyNote>{links.length ? "Nothing new in the linked folders." : "No folder linked yet. In Drive, right-click a client's folder → Link to website…"}</EmptyNote>
            ) : (
              <ul className="divide-y divide-line/70 -my-2" aria-label="Files waiting in linked folders">
                {candidates.map((c) => (
                  <li key={`${c.file_id}|${c.client}|${c.part}`} className="py-3.5 flex flex-wrap items-center gap-x-4 gap-y-2">
                    <Thumb p={c} />
                    <div className="min-w-0 flex-1 basis-48">
                      <p className="text-[15px] font-medium truncate">{c.name}</p>
                      <p className="text-[12.5px] text-muted truncate">{c.client_name} · {c.part_label} · from “{c.folder_name}”</p>
                    </div>
                    <div className="flex gap-2">
                      <button disabled={!!busy} onClick={() => decideCandidate(c, true)} className={`${btn} bg-brand text-white hover:brightness-110`}>Approve</button>
                      <button disabled={!!busy} onClick={() => decideCandidate(c, false)} className={`${btn} border border-line hover:bg-tint`}>Decline</button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        )}

        <Panel title="Waiting for approval" subtitle={manager ? "Right-click a photo or video in Drive → Publish on website… to add more." : undefined}
          actions={pending.length ? <StatusPill tone="warn">{pending.length} pending</StatusPill> : undefined}>
          {pending.length === 0 ? <EmptyNote>Nothing waiting.</EmptyNote> : (
            <ul className="divide-y divide-line/70 -my-2" aria-label="Pending website requests">
              {pending.map((p) => row(p, manager ? (
                <>
                  <button disabled={!!busy} onClick={() => act(p, "approved")} className={`${btn} bg-brand text-white hover:brightness-110`}>Approve</button>
                  <button disabled={!!busy} onClick={() => act(p, "rejected")} className={`${btn} border border-line hover:bg-tint`}>Decline</button>
                </>
              ) : p.mine ? (
                <button disabled={!!busy} onClick={() => act(p, "remove")} className={`${btn} border border-line hover:bg-tint`}>Withdraw</button>
              ) : null))}
            </ul>
          )}
        </Panel>

        <Panel title="On the website" subtitle={live.length ? `${live.length} file${live.length > 1 ? "s" : ""} across ${byClient.length} project page${byClient.length > 1 ? "s" : ""}` : undefined}>
          {byClient.length === 0 ? <EmptyNote>Nothing published yet.</EmptyNote> : (
            <div className="grid gap-5">
              {byClient.map((c) => (
                <div key={c.slug}>
                  <a href={`${SITE}/${c.slug}#le-travail`} target="_blank" rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-[14px] font-medium hover:text-brand">
                    {c.name} <ExternalLink size={13} />
                  </a>
                  <ul className="divide-y divide-line/70" aria-label={`${c.name} on the website`}>
                    {c.items.map((p) => row(p, manager ? (
                      <button disabled={!!busy} onClick={() => act(p, "remove")} className={`${btn} border border-line hover:bg-tint text-danger`}>Take down</button>
                    ) : null))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </Panel>

        {manager && links.length > 0 && (
          <Panel title="Linked folders" subtitle="Each folder feeds one box of a project page.">
            <ul className="divide-y divide-line/70 -my-2">
              {links.map((l) => (
                <li key={l.id} className="py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                  <FolderClosed size={18} className="text-muted shrink-0" />
                  <div className="min-w-0 flex-1 basis-48">
                    <p className="text-[14.5px] font-medium truncate">{l.name ?? "(folder removed)"}</p>
                    <p className="text-[12.5px] text-muted truncate">{l.client_name} · {l.part_label}</p>
                  </div>
                  <button disabled={!!busy} onClick={() => unlink(l)} className={`${btn} border border-line hover:bg-tint`}>Unlink</button>
                </li>
              ))}
            </ul>
          </Panel>
        )}

        {declined.length > 0 && (
          <Panel title="Declined">
            <ul className="divide-y divide-line/70 -my-2">{declined.map((p) => row(p, null))}</ul>
          </Panel>
        )}
      </div>
    </>
  );
}
