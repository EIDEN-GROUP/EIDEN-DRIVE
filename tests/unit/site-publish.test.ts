import { afterEach, describe, expect, it, vi } from "vitest";
import { CLIENT_SLUGS, PART_IDS, clientName, partLabel, pingWebsite, siteKind } from "../../lib/site-publish";

describe("siteKind()", () => {
  it("accepts plain photos and browser-playable video", () => {
    expect(siteKind("image/jpeg")).toBe("image");
    expect(siteKind("image/png")).toBe("image");
    expect(siteKind("image/webp")).toBe("image");
    expect(siteKind("video/mp4")).toBe("video");
    expect(siteKind("video/quicktime")).toBe("video");
  });
  it("refuses script-capable and non-playable formats", () => {
    expect(siteKind("image/svg+xml")).toBeNull();
    expect(siteKind("text/html")).toBeNull();
    expect(siteKind("image/heic")).toBeNull();
    expect(siteKind("video/x-matroska")).toBeNull();
    expect(siteKind("application/pdf", "brief.pdf")).toBeNull();
  });
  it("falls back to the extension only when the type is unknown", () => {
    expect(siteKind("application/octet-stream", "poster.JPG")).toBe("image");
    expect(siteKind(null, "film.mov")).toBe("video");
    expect(siteKind("application/octet-stream", "logo.svg")).toBeNull();
    expect(siteKind("text/plain", "fake.jpg")).toBeNull();
  });
});

describe("clients and parts", () => {
  it("slugs are URL-safe and match the website routes", () => {
    for (const s of CLIENT_SLUGS) expect(s).toMatch(/^[a-z0-9-]{1,60}$/);
    expect(CLIENT_SLUGS).toContain("lunja-village");
    expect(PART_IDS).toEqual(["photos", "video", "design", "creative"]);
    expect(clientName("lunja-village")).toBe("Lunja Village");
    expect(partLabel("design")).toBe("Design");
    expect(partLabel("photos")).toBe("Photos");
  });
});

describe("pingWebsite()", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
  it("does nothing without a shared secret", async () => {
    vi.stubEnv("SITE_REVALIDATE_SECRET", "");
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    expect(await pingWebsite("lunja-village")).toBe(false);
    expect(f).not.toHaveBeenCalled();
  });
  it("posts the client with the secret header", async () => {
    vi.stubEnv("SITE_REVALIDATE_SECRET", "s3cret");
    vi.stubEnv("SITE_REVALIDATE_URL", "https://example.test/hook");
    const f = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", f);
    expect(await pingWebsite("anisal")).toBe(true);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://example.test/hook");
    expect(init.headers["x-revalidate-secret"]).toBe("s3cret");
    expect(JSON.parse(init.body)).toEqual({ client: "anisal" });
  });
  it("never throws when the website is unreachable", async () => {
    vi.stubEnv("SITE_REVALIDATE_SECRET", "s3cret");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("down")));
    expect(await pingWebsite("anisal")).toBe(false);
  });
});
