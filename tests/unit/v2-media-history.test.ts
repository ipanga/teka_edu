/**
 * TEKA-V2-P07A media history check (scripts/v2/media-history.ts, scripts/v2/media-history-check.ts): the server's own
 * resolution rule applied to every edition ever published, against real files in temporary manifests.
 * The database path and the real November roots are covered by tests/integration/v2-media-history.test.ts.
 */
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { guardedDatabaseUrl, loadServedStore, MediaCheckRefusal } from "../../scripts/v2/media-history-check";
import { checkEditionMedia, pinCandidates, type EditionMediaRow } from "../../scripts/v2/media-history";
import { monthCandidate } from "../../scripts/v2/month";
import { buildPilotMediaIndex, type PilotMediaIndex } from "@/server/v2/pilot/media";

const ROOT = path.resolve(import.meta.dirname, "../..");
const FILE = "content/v2/november/2026-11-13/GS.json";
const TEXT = readFileSync(path.join(ROOT, FILE), "utf8");
const CANDIDATE = monthCandidate.parse(JSON.parse(TEXT));
const sha = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex");
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

/**
 * A manifest directory holding every requested ref of the lesson with real files. `variant` changes the BYTES of one
 * ref under the SAME mediaId@version (what media-root-v2..v5 did to 14 November clips).
 */
async function manifestDir(variant: { ref: string; tag: string } | null = null): Promise<{ dir: string; index: PilotMediaIndex }> {
  const dir = mkdtempSync(path.join(tmpdir(), "teka-p07a-unit-"));
  dirs.push(dir);
  const assets = [];
  for (const r of CANDIDATE.media.requests) {
    const key = `${r.mediaId}@${r.version}`;
    const bytes = Buffer.from(`fixture-bytes:${key}${variant?.ref === key ? `:${variant.tag}` : ""}`);
    const s = sha(bytes);
    writeFileSync(path.join(dir, `${s}.${r.kind === "audio" ? "mp3" : "png"}`), bytes);
    assets.push(
      r.kind === "audio"
        ? { mediaId: r.mediaId, version: r.version, kind: "audio", mime: "audio/mpeg", sha256: s, bytes: bytes.length, transcriptFr: r.transcriptFr, durationMs: 1500, releaseEligibility: "isolated_evaluation_only" }
        : { mediaId: r.mediaId, version: r.version, kind: "illustration", mime: "image/png", sha256: s, bytes: bytes.length, altFr: r.altFr, widthPx: 512, heightPx: 512, releaseEligibility: "isolated_evaluation_only" },
    );
  }
  const manifest = { schema: "teka-v2-pilot-media/1", assets };
  writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest));
  return { dir, index: await buildPilotMediaIndex(manifest, dir) };
}

const slotFile = [{ slot: "2026-11-13/GS", date: "2026-11-13", grade: "GS", text: TEXT }];
const audioRef = CANDIDATE.media.requests.find((r) => r.kind === "audio")!;
const REBOUND = `${audioRef.mediaId}@${audioRef.version}`;
const row = (content: unknown, over: Partial<EditionMediaRow> = {}): EditionMediaRow => ({
  id: "e",
  lessonKey: "pilot.november.LSN2-GS-1110",
  versionNo: 1,
  grade: "GS",
  date: "2026-11-13",
  content,
  state: "superseded",
  attempts: 1,
  ...over,
});

describe("checkEditionMedia (fixture store)", () => {
  it("an edition pinned to old bytes resolves only in the old manifest; the store [new, old] serves both editions", async () => {
    const old = await manifestDir();
    const now = await manifestDir({ ref: REBOUND, tag: "resynthesized" });
    const [oldLesson] = await pinCandidates(slotFile, old.index);
    const [newLesson] = await pinCandidates(slotFile, now.index);
    const rows = [row(oldLesson!.content), row(newLesson!.content, { versionNo: 2, state: "visible", attempts: 0 })];

    const alone = await checkEditionMedia(rows, { mode: "fixture", indexes: [now.index] });
    expect(alone).toMatchObject({ editions: 2, resolved: 1, unresolved: 1, withAttempts: 1, withAttemptsUnresolved: 1 });
    expect(alone.results[0]!.issues.some((i) => i.startsWith("digest_mismatch:") && i.endsWith(REBOUND))).toBe(true);

    const store = await checkEditionMedia(rows, { mode: "fixture", indexes: [now.index, old.index] });
    expect(store).toMatchObject({ resolved: 2, unresolved: 0, withAttemptsUnresolved: 0 });
    expect(store.results.map((r) => r.manifest)).toEqual([1, 0]);
    expect(store.results.every((r) => r.digestsVerified > 0)).toBe(true);
  });

  it("a manifest entry whose file is missing or altered is reported (bytes are verified, not only the manifest)", async () => {
    const m = await manifestDir();
    const [lesson] = await pinCandidates(slotFile, m.index);
    const e = m.index.byRef.get(REBOUND)!;
    const file = path.join(m.dir, `${e.sha256}.mp3`);
    writeFileSync(file, Buffer.from("x".repeat(e.bytes))); // same size, other bytes
    const altered = await checkEditionMedia([row(lesson!.content)], { mode: "fixture", indexes: [m.index] });
    expect(altered.results[0]!.issues).toEqual([`bytes_unverified:${e.sha256.slice(0, 12)}`]);
    unlinkSync(file);
    const missing = await checkEditionMedia([row(lesson!.content)], { mode: "fixture", indexes: [m.index] });
    expect(missing.unresolved).toBe(1);
  });

  it("content whose stored digest no longer matches, or that is not a lesson, is never trusted", async () => {
    const m = await manifestDir();
    const [lesson] = await pinCandidates(slotFile, m.index);
    const r = await checkEditionMedia([row(lesson!.content, { digestOk: false }), row({ schema: "nope" })], { mode: "fixture", indexes: [m.index] });
    expect(r.results.map((x) => x.issues)).toEqual([["content_digest_mismatch"], ["lesson_invalid"]]);
    const none = await checkEditionMedia([row(lesson!.content)], { mode: "fixture", indexes: [] });
    expect(none.results[0]!.issues).toEqual(["no_manifest_served"]);
  });
});

describe("checkEditionMedia (canonical store)", () => {
  it("each edition is resolved ONLY against its own approved manifest", async () => {
    const old = await manifestDir();
    const now = await manifestDir({ ref: REBOUND, tag: "v2" });
    const [oldLesson] = await pinCandidates(slotFile, old.index);
    const byDigest = new Map([
      ["a".repeat(64), now.index],
      ["b".repeat(64), old.index],
    ]);
    const content = oldLesson!.content;
    const r = await checkEditionMedia(
      [
        row(content, { approvedManifest: "b".repeat(64) }),
        row(content, { approvedManifest: "a".repeat(64) }), // approved with a manifest that re-bound a ref: fails, even though "b" would resolve it
        row(content, { approvedManifest: "c".repeat(64) }),
        row(content, { approvedManifest: null }),
      ],
      { mode: "canonical", byDigest },
    );
    expect(r.results[0]!.issues).toEqual([]);
    expect(r.results[1]!.issues.some((i) => i.startsWith("digest_mismatch:"))).toBe(true);
    expect(r.results[2]!.issues).toEqual(["approved_manifest_not_served"]);
    expect(r.results[3]!.issues).toEqual(["no_approval"]);
  });
});

describe("pinCandidates (the publish tool's pinning rule)", () => {
  it("refuses a manifest lacking a requested ref, with another text, or without the file", async () => {
    const m = await manifestDir();
    const raw = JSON.parse(readFileSync(path.join(m.dir, "manifest.json"), "utf8")) as { assets: Record<string, unknown>[] };
    const drop = await buildPilotMediaIndex({ ...raw, assets: raw.assets.filter((a) => `${String(a.mediaId)}@${String(a.version)}` !== REBOUND) }, m.dir);
    await expect(pinCandidates(slotFile, drop)).rejects.toThrow(`2026-11-13/GS:media_not_in_manifest:${REBOUND}`);
    const text = await buildPilotMediaIndex({ ...raw, assets: raw.assets.map((a) => (`${String(a.mediaId)}@${String(a.version)}` === REBOUND ? { ...a, transcriptFr: "Autre texte." } : a)) }, m.dir);
    await expect(pinCandidates(slotFile, text)).rejects.toThrow(`2026-11-13/GS:media_text_mismatch:${REBOUND}`);
    unlinkSync(path.join(m.dir, `${m.index.byRef.get(REBOUND)!.sha256}.mp3`));
    await expect(pinCandidates(slotFile, m.index)).rejects.toThrow(`2026-11-13/GS:media_bytes_unverified:${REBOUND}`);
  });
});

describe("media-history-check guards", () => {
  it("accepts only a local, disposable database URL", () => {
    expect(guardedDatabaseUrl("postgres://teka_admin:x@127.0.0.1:45530/teka_test_p07a_media_x")).toContain("teka_test_p07a_media_x");
    for (const bad of [undefined, "", "postgres://teka_admin:x@db.example.org:5432/teka_test_p07a_media_x", "postgres://teka_admin:x@127.0.0.1:45530/teka_dev", "postgres://teka_admin:x@127.0.0.1:45530/teka_prod"]) {
      expect(() => guardedDatabaseUrl(bad)).toThrow(MediaCheckRefusal);
    }
  });

  it("needs exactly one absolute store root, and a fixture store needs exact digests", async () => {
    const url = "postgres://teka_admin:x@127.0.0.1:45530/teka_test_p07a_media_x";
    await expect(loadServedStore({}, url)).rejects.toThrow("exactly_one_of_fixture_root_or_release_root");
    await expect(loadServedStore({ fixtureRoot: "/a", releaseRoot: "/b" }, url)).rejects.toThrow("exactly_one_of_fixture_root_or_release_root");
    await expect(loadServedStore({ fixtureRoot: "relative/root" }, url)).rejects.toThrow("fixture_root_not_absolute");
    await expect(loadServedStore({ fixtureRoot: "/tmp/../tmp/x" }, url)).rejects.toThrow("fixture_root_not_absolute");
    await expect(loadServedStore({ fixtureRoot: "/tmp", manifests: ["ABC"] }, url)).rejects.toThrow("manifests_invalid");
  });

  it("loads a single fixture root with the app's own loader (private env; never process.env)", async () => {
    const m = await manifestDir();
    const { store } = await loadServedStore({ fixtureRoot: m.dir }, "postgres://teka_admin:x@127.0.0.1:45530/teka_test_p07a_media_x");
    expect(store.mode).toBe("fixture");
    expect(store.mode === "fixture" && store.indexes[0]!.byRef.has(REBOUND)).toBe(true);
    // A production-looking database URL never enables the fixture capability: the loader refuses.
    await expect(loadServedStore({ fixtureRoot: m.dir }, "postgres://teka_admin:x@127.0.0.1:45530/teka_dev")).rejects.toThrow("root_unusable:disabled");
  });
});
