/**
 * Phase 08.2 (readiness, media versioning): the package-builder `install` command is the step that puts a release's
 * media into the canonical store (TEKA_V2_RELEASE_MEDIA_ROOT/<mediaManifestSha256>/). Rule MH-2: the store is
 * append-only; an existing entry is never overwritten, so a new audio version can never silently replace the bytes a
 * published (historical) edition is pinned to. Until now only the assemble-time rebind refusal (media_rebind) was
 * tested; this pins the install-time behaviour through the real CLI. Fictional bytes, temporary directories only.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PILOT_AUDIO_TEXT_FIELD, PILOT_MEDIA_ELIGIBILITY, PILOT_MEDIA_SCHEMA } from "@/server/v2/pilot/media";
import { mediaRefKey } from "@/shared/contracts/v2/media";
import { pilotLesson, pilotMediaUses, type PilotLesson } from "@/shared/contracts/v2/pilot";
import { assemblePackage, calendarFacts, loadSourceMedia, writePackage, type ReleaseInputs } from "../../scripts/v2/package-builder/lib";

const sha = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");
const ROOT = path.resolve(import.meta.dirname, "../..");
// The fixture media carry fictional sha256 values: the committed TD-52 / historical guard lists (655a5a2) are about real
// content and are exercised by v2-p083-ambiguous-ref-guard.test.ts, so this fixture passes empty lists explicitly.
const NO_GUARD_LISTS = { ambiguousRefs: new Set<string>(), historicalRefs: { listed: new Set<string>(), pins: new Map<string, string>() } };
const CLI = path.join(ROOT, "scripts/v2/package-builder/cli.ts");
const TSX = path.join(ROOT, "node_modules/.bin/tsx");

function lesson(bump = ""): PilotLesson {
  const raw = JSON.parse(readFileSync(path.join(ROOT, "content/v2/pilot/ps-les-mots-du-jardin.json"), "utf8")) as { lesson: unknown };
  const pin = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(pin);
    if (!v || typeof v !== "object") return v;
    const o: Record<string, unknown> = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, pin(x)]));
    if (typeof o.mediaId === "string" && typeof o.version === "number" && !("sha256" in o)) o.sha256 = sha(`FICTIF ${o.mediaId}@${String(o.version)}${bump}`);
    return o;
  };
  return pilotLesson.parse(pin(raw.lesson));
}

function writeRoot(dir: string, l: PilotLesson, bump = ""): void {
  mkdirSync(dir, { recursive: true });
  const assets = new Map<string, Record<string, unknown>>();
  const acts = new Map(l.activities.map((a) => [a.key, a] as const));
  for (const u of pilotMediaUses(l)) {
    const key = mediaRefKey(u.ref);
    if (assets.has(key)) continue;
    const bytes = Buffer.from(`FICTIF ${u.ref.mediaId}@${u.ref.version}${bump}`);
    const common = { mediaId: u.ref.mediaId, version: u.ref.version, sha256: u.ref.sha256, bytes: bytes.length, releaseEligibility: PILOT_MEDIA_ELIGIBILITY };
    if (u.kind === "illustration") assets.set(key, { ...common, kind: "illustration", mime: "image/png", altFr: "Illustration de test", widthPx: 256, heightPx: 256 });
    else {
      const field = Object.hasOwn(PILOT_AUDIO_TEXT_FIELD, u.role) ? PILOT_AUDIO_TEXT_FIELD[u.role as keyof typeof PILOT_AUDIO_TEXT_FIELD] : null;
      const text = field ? acts.get(u.activityKey)?.[field] : undefined;
      assets.set(key, { ...common, kind: "audio", mime: "audio/mpeg", transcriptFr: typeof text === "string" ? text : "Transcription de test", durationMs: 1200 });
    }
    writeFileSync(path.join(dir, `${u.ref.sha256}.${u.kind === "illustration" ? "png" : "mp3"}`), bytes);
  }
  writeFileSync(path.join(dir, "manifest.json"), JSON.stringify({ schema: PILOT_MEDIA_SCHEMA, assets: [...assets.values()] }));
}

const INPUTS: ReleaseInputs = {
  month: "2026-10",
  monthName: "october",
  contentCommit: "0".repeat(40),
  contentTree: null,
  mediaRootManifestSha256: "",
  foundationsSha256: "",
  ledgerSha256: null,
  priorManifests: [],
  firstRelease: true,
  builder: { commit: "1".repeat(40), dirty: false },
  monthValidator: { ok: true, rows: 2, authoredValid: 2 },
};

type CliResult = { code: number; out: Record<string, unknown> };
function install(pkg: string, store: string): CliResult {
  try {
    const stdout = execFileSync(TSX, [CLI, "install", "--package", pkg, "--store", store], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return { code: 0, out: JSON.parse(stdout.trim().split("\n").pop()!) as Record<string, unknown> };
  } catch (e) {
    const err = e as { status: number; stderr: string };
    return { code: err.status, out: JSON.parse(err.stderr.trim().split("\n").pop()!) as Record<string, unknown> };
  }
}
/** Every file of a store, recursively, with its digest (the "nothing changed" witness). */
function snapshot(store: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string) => {
    for (const n of readdirSync(d).sort()) {
      const p = path.join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else out[path.relative(store, p)] = sha(readFileSync(p));
    }
  };
  walk(store);
  return out;
}

let work: string;
let pkgV1: string;
let pkgOther: string;
beforeAll(async () => {
  work = mkdtempSync(path.join(tmpdir(), "teka-p082-store-"));
  const calendar = calendarFacts(ROOT);
  const build = async (name: string, bump: string) => {
    const src = path.join(work, `root-${name}`);
    const l = lesson(bump);
    writeRoot(src, l, bump);
    const source = await loadSourceMedia(src);
    const candidates = ["2026-10-01", "2026-10-02"].map((date, i) => ({ slot: `${date}/PS`, date, grade: "PS", lessonId: `LSN2-PS-10${String(i + 1).padStart(2, "0")}`, content: l }));
    const dir = path.join(work, `pkg-${name}`);
    await writePackage(dir, await assemblePackage({ month: "2026-10", keyPrefix: "pilot.october", candidates, source, calendar, ledger: [], prior: [], ...NO_GUARD_LISTS }), INPUTS, []);
    return dir;
  };
  pkgV1 = await build("v1", "");
  pkgOther = await build("other", "-autre-voix");
}, 120_000);
afterAll(() => {
  for (const d of [work]) {
    execFileSync("chmod", ["-R", "u+w", d]);
    rmSync(d, { recursive: true, force: true });
  }
});

describe("media store install (MH-2: append-only, never overwrite)", () => {
  it("installs read-only under the manifest digest, and a repeat is a byte-checked no-op", () => {
    const store = path.join(work, "store-a");
    mkdirSync(store);
    const first = install(pkgV1, store);
    expect(first.code).toBe(0);
    expect(first.out.status).toBe("installed");
    const entry = path.join(store, String(first.out.mediaManifestSha256));
    expect(statSync(entry).mode & 0o777).toBe(0o555);
    for (const n of readdirSync(entry)) expect(statSync(path.join(entry, n)).mode & 0o777).toBe(0o444);
    const before = snapshot(store);
    const again = install(pkgV1, store);
    expect(again.code).toBe(0);
    expect(again.out.status).toBe("unchanged");
    expect(snapshot(store)).toEqual(before);
  }, 60_000);

  it("a package with other audio bytes lands in its OWN entry; the historical entry is untouched", () => {
    const store = path.join(work, "store-b");
    mkdirSync(store);
    const old = install(pkgV1, store);
    const oldEntry = path.join(store, String(old.out.mediaManifestSha256));
    const oldFiles = snapshot(oldEntry);
    const next = install(pkgOther, store);
    expect(next.code).toBe(0);
    expect(next.out.mediaManifestSha256).not.toBe(old.out.mediaManifestSha256);
    expect(snapshot(oldEntry)).toEqual(oldFiles);
    expect(readdirSync(store).filter((n) => /^[0-9a-f]{64}$/.test(n))).toHaveLength(2);
  }, 60_000);

  it("refuses (exit 1, store_entry_conflict) when an existing entry holds other bytes, and changes nothing", () => {
    const store = path.join(work, "store-c");
    mkdirSync(store);
    const first = install(pkgV1, store);
    const entry = path.join(store, String(first.out.mediaManifestSha256));
    const audio = readdirSync(entry).find((n) => n.endsWith(".mp3"))!;
    chmodSync(entry, 0o755);
    chmodSync(path.join(entry, audio), 0o644);
    writeFileSync(path.join(entry, audio), "FICTIF nouvelle version substituée");
    chmodSync(path.join(entry, audio), 0o444);
    chmodSync(entry, 0o555);
    const before = snapshot(store);
    const r = install(pkgV1, store);
    expect(r.code).toBe(1);
    expect(r.out.code).toBe("store_entry_conflict");
    expect(snapshot(store)).toEqual(before);
    expect(readdirSync(store).some((n) => n.startsWith(".partial-"))).toBe(false);
  }, 60_000);

  it("refuses (store_entry_conflict) an existing entry holding a symlink, even to identical bytes, and changes nothing", () => {
    const store = path.join(work, "store-s");
    mkdirSync(store);
    const first = install(pkgV1, store);
    const entry = path.join(store, String(first.out.mediaManifestSha256));
    const audio = readdirSync(entry).find((n) => n.endsWith(".mp3"))!;
    const outside = path.join(work, "outside-same-bytes.mp3");
    writeFileSync(outside, readFileSync(path.join(entry, audio)));
    chmodSync(entry, 0o755);
    rmSync(path.join(entry, audio));
    symlinkSync(outside, path.join(entry, audio));
    chmodSync(entry, 0o555);
    const before = snapshot(store);
    const r = install(pkgV1, store);
    expect(r.code).toBe(1);
    expect(r.out.code).toBe("store_entry_conflict");
    expect(snapshot(store)).toEqual(before);
    expect(lstatSync(path.join(entry, audio)).isSymbolicLink()).toBe(true);
  }, 60_000);

  it("refuses an existing release-<sha256>.json with other bytes", () => {
    const store = path.join(work, "store-d");
    mkdirSync(store);
    const first = install(pkgV1, store);
    const release = (first.out.release as { releaseManifestSha256: string }).releaseManifestSha256;
    const file = readdirSync(store).find((n) => n === `release-${release}.json`)!;
    expect(file).toBeTruthy();
    chmodSync(path.join(store, file), 0o644);
    writeFileSync(path.join(store, file), "{}\n");
    const r = install(pkgV1, store);
    expect(r.code).toBe(1);
    expect(r.out.code).toBe("store_entry_conflict");
  }, 60_000);
});
