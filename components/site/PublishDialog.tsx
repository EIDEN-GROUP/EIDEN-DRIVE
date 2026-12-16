"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Globe } from "lucide-react";
import Modal from "../ui/Modal";
import { Ring } from "../ui/Loaders";
import { toast } from "../ui/Toast";
import { SITE_CLIENTS, SITE_PARTS } from "@/lib/site-publish";

export interface PublishTarget { id: string; name: string; isVideo: boolean }

interface Existing { id: string; client_name: string; part_label: string; status: string }

/** "Publish on website…": pick the client page and the box; a manager approves it. */
export default function PublishDialog({ target, onClose }: { target: PublishTarget; onClose: () => void }) {
  const [client, setClient] = useState<string>(SITE_CLIENTS[0].slug);
  const [part, setPart] = useState<string>(target.isVideo ? "video" : "photos");
  const [caption, setCaption] = useState("");
  const [existing, setExisting] = useState<Existing[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let dead = false;
    fetch(`/api/site/publications?file_id=${encodeURIComponent(target.id)}`)
      .then((r) => r.json().catch(() => ({})))
      .then((d) => { if (!dead) setExisting(((d.results ?? []) as Existing[]).filter((x) => x.status !== "rejected")); })
      .catch(() => { if (!dead) setExisting([]); });
    return () => { dead = true; };
  }, [target.id]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const r = await fetch("/api/site/publications", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ file_id: target.id, client, part, caption: caption.trim() || undefined }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error ?? "Couldn't send the request.");
      toast({
        text: d.status === "approved" ? "Published — it's on the website now." : "Sent — a manager will approve it.",
        tone: "ok",
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send the request.");
    } finally {
      setSaving(false);
    }
  }

  const field = "w-full min-h-[44px] px-3 rounded-md border border-line bg-surface text-[14px] focus:outline-none focus:ring-2 focus:ring-brand/40";

  return (
    <Modal open title="Publish on the website" onClose={onClose} width={460} labelId="site-publish">
      <form onSubmit={submit} className="grid gap-3.5">
        <p className="text-[12.5px] text-muted -mt-1 truncate">“{target.name}” on eiden-group.com, after a manager approves it.</p>

        {existing && existing.length > 0 && (
          <ul className="rounded-lg border border-line bg-soft px-3 py-2 text-[13px] grid gap-1" aria-label="Already on the website">
            {existing.map((x) => (
              <li key={x.id} className="flex justify-between gap-3">
                <span className="truncate">{x.client_name} · {x.part_label}</span>
                <span className={x.status === "approved" ? "text-brand" : "text-muted"}>{x.status === "approved" ? "Live" : "Waiting"}</span>
              </li>
            ))}
          </ul>
        )}

        <label className="grid gap-1.5 text-[13px] font-medium">
          Project page
          <select value={client} onChange={(e) => setClient(e.target.value)} className={field}>
            {SITE_CLIENTS.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
          </select>
        </label>

        <fieldset className="grid gap-1.5">
          <legend className="text-[13px] font-medium mb-1.5">Box on the page</legend>
          <div className="grid grid-cols-2 gap-2">
            {SITE_PARTS.map((p) => (
              <label key={p.id}
                className={`min-h-[44px] px-3 rounded-md border flex items-center gap-2 text-[13.5px] cursor-pointer transition-colors ${part === p.id ? "border-brand bg-tint text-ink" : "border-line hover:bg-tint"}`}>
                <input type="radio" name="part" value={p.id} checked={part === p.id} onChange={() => setPart(p.id)} />
                {p.label}
              </label>
            ))}
          </div>
        </fieldset>

        <label className="grid gap-1.5 text-[13px] font-medium">
          Caption <span className="text-muted font-normal">(optional, shown under the picture)</span>
          <input value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={140} className={field}
            placeholder="e.g. Summer campaign poster" />
        </label>

        {error && <p className="text-[13.5px] text-danger" role="alert">{error}</p>}

        <div className="flex items-center justify-between gap-2 mt-1">
          <Link href="/website" className="text-[13px] text-brand font-medium hover:underline">See all requests</Link>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} disabled={saving} className="min-h-[44px] px-5 rounded-md border border-line text-[13.5px] font-medium hover:bg-tint disabled:opacity-50">
              Cancel
            </button>
            <button type="submit" disabled={saving}
              className="min-h-[44px] px-5 rounded-md bg-brand text-white text-[13.5px] font-medium hover:brightness-110 disabled:opacity-50 inline-flex items-center gap-2">
              {saving ? <Ring className="size-4" /> : <Globe size={15} />}
              {saving ? "Sending…" : "Publish"}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
