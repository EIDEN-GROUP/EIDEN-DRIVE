"use client";
import { useState } from "react";
import Link from "next/link";
import { Globe } from "lucide-react";
import Modal from "../ui/Modal";
import { Ring } from "../ui/Loaders";
import { toast } from "../ui/Toast";
import { SITE_CLIENTS, SITE_PARTS } from "@/lib/site-publish";

export interface LinkFolderTarget {
  name: string; folder_id?: string; google_row_id?: string;
  /** Name of the folder it sits in ("Videos", "Design"…), to preselect the box. */
  parentName?: string;
}

function partFrom(parent = ""): string {
  if (/vid|film|reel/i.test(parent)) return "video";
  if (/design|social|post|insta|story/i.test(parent)) return "design";
  if (/cr[eé]a/i.test(parent)) return "creative";
  return "photos";
}

/** Guess the client and the box from the folder's own name, so "Lunja Village" under "Videos" needs no picking. */
function guess(name: string) {
  const n = name.toLowerCase();
  const client = SITE_CLIENTS.find((c) => n.includes(c.name.toLowerCase()) || n.includes(c.slug.replace(/-/g, " ")))?.slug;
  return { client: client ?? SITE_CLIENTS[0].slug };
}

/** "Link to website…" on a client folder: its photos and videos wait on the Website page for approval. */
export default function LinkFolderDialog({ target, onClose }: { target: LinkFolderTarget; onClose: () => void }) {
  const [client, setClient] = useState<string>(guess(target.name).client);
  const [part, setPart] = useState<string>(partFrom(target.parentName));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const r = await fetch("/api/site/folders", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ folder_id: target.folder_id, google_row_id: target.google_row_id, client, part }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error ?? "Couldn't link the folder.");
      toast({ text: d.text ?? "Folder linked.", tone: "ok" });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't link the folder.");
    } finally {
      setSaving(false);
    }
  }

  const field = "w-full min-h-[44px] px-3 rounded-md border border-line bg-surface text-[14px] focus:outline-none focus:ring-2 focus:ring-brand/40";

  return (
    <Modal open title="Link folder to the website" onClose={onClose} width={460} labelId="site-link">
      <form onSubmit={submit} className="grid gap-3.5">
        <p className="text-[12.5px] text-muted -mt-1">
          Every photo and video in “{target.name}” will wait on the Website page. Nothing goes live until a manager publishes it.
        </p>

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
                <input type="radio" name="link-part" value={p.id} checked={part === p.id} onChange={() => setPart(p.id)} />
                {p.label}
              </label>
            ))}
          </div>
        </fieldset>

        {error && <p className="text-[13.5px] text-danger" role="alert">{error}</p>}

        <div className="flex items-center justify-between gap-2 mt-1">
          <Link href="/website" className="text-[13px] text-brand font-medium hover:underline">Open Website page</Link>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} disabled={saving} className="min-h-[44px] px-5 rounded-md border border-line text-[13.5px] font-medium hover:bg-tint disabled:opacity-50">
              Cancel
            </button>
            <button type="submit" disabled={saving}
              className="min-h-[44px] px-5 rounded-md bg-brand text-white text-[13.5px] font-medium hover:brightness-110 disabled:opacity-50 inline-flex items-center gap-2">
              {saving ? <Ring className="size-4" /> : <Globe size={15} />}
              {saving ? "Linking…" : "Link folder"}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
