/**
 * TEKA-V2-P07B B2: production lesson-package builder (scripts/v2/package-builder/lib.ts), offline.
 * Fictional bytes ("FICTIF <mediaId>@<version>") stand in for media; the lesson is the repository's packaged PS lesson.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PILOT_AUDIO_TEXT_FIELD, PILOT_MEDIA_ELIGIBILITY, PILOT_MEDIA_SCHEMA } from "@/server/v2/pilot/media";
import { mediaRefKey } from "@/shared/contracts/v2/media";
import { pilotLesson, pilotMediaUses, type PilotLesson } from "@/shared/contracts/v2/pilot";
import {
  assemblePackage,
  BuildRefused,
  buildMonth,
  builderProvenance,
  calendarFacts,
  exitCodeFor,
  gitArgs,
  gitExportGuard,
  ledgerText,
  loadSourceMedia,
  mediaRebinds,
  parseLedger,
  priorManifestFrom,
  priorManifestsOfStore,
  RELEASE_MANIFEST_FILE,
  verifyPackage,
  writePackage,
  type AssembleInput,
  type ReleaseInputs,
  type SourceMedia,
} from "../../scripts/v2/package-builder/lib";
import { digestOf, loadPackage } from "../../scripts/v2/release-lib";

const sha = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");
const ROOT = path.resolve(import.meta.dirname, "../..");

let work: string;
let src: string;
let source: SourceMedia;
let calendar: ReturnType<typeof calendarFacts>;

/** The packaged PS lesson with every ref pinned to the digest of its fictional bytes; `bump` changes the bytes. */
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

/** A month media root (evaluation schema) holding the given lessons' media. */
function writeRoot(dir: string, lessons: PilotLesson[], bump = ""): void {
  mkdirSync(dir, { recursive: true });
  const assets = new Map<string, Record<string, unknown>>();
  for (const l of lessons) {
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
  }
  writeFileSync(path.join(dir, "manifest.json"), JSON.stringify({ schema: PILOT_MEDIA_SCHEMA, assets: [...assets.values()] }));
}

const LESSON = lesson();
const candidates = (dates: string[] = ["2026-10-01", "2026-10-02"]) =>
  dates.map((date, i) => ({ slot: `${date}/PS`, date, grade: "PS", lessonId: `LSN2-PS-10${String(i + 1).padStart(2, "0")}`, content: LESSON }));

// Phase 08.3: fictional bytes never match the reviewed sha256 pins of historically re-used refs (review M1), so these
// fixtures run with empty guard lists; the guards themselves are tested in v2-p083-ambiguous-ref-guard.test.ts.
const NO_GUARD_LISTS = { ambiguousRefs: new Set<string>(), historicalRefs: { listed: new Set<string>(), pins: new Map<string, string>() } };
const input = (over: Partial<AssembleInput> = {}): AssembleInput => ({ month: "2026-10", keyPrefix: "pilot.october", candidates: candidates(), source, calendar, ledger: [], prior: [], ...NO_GUARD_LISTS, ...over });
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

async function refusal(p: Promise<unknown>): Promise<BuildRefused> {
  try {
    await p;
  } catch (e) {
    if (e instanceof BuildRefused) return e;
    throw e;
  }
  throw new Error("expected a refusal");
}

beforeAll(async () => {
  work = mkdtempSync(path.join(tmpdir(), "teka-p07b-builder-"));
  src = path.join(work, "root");
  writeRoot(src, [LESSON]);
  source = await loadSourceMedia(src);
  calendar = calendarFacts(ROOT);
});
afterAll(() => rmSync(work, { recursive: true, force: true }));

describe("assemble and write", () => {
  it("is deterministic: same inputs give byte-identical packages and release manifests", async () => {
    const a = await assemblePackage(input());
    const b = await assemblePackage(input());
    expect(a.packageBytes.equals(b.packageBytes)).toBe(true);
    expect(a.manifestBytes.equals(b.manifestBytes)).toBe(true);
    const w1 = await writePackage(path.join(work, "out-1"), a, INPUTS, []);
    const w2 = await writePackage(path.join(work, "out-2"), b, INPUTS, []);
    expect(w1).toEqual(w2);
    const files = readdirSync(path.join(work, "out-1")).sort();
    expect(readdirSync(path.join(work, "out-2")).sort()).toEqual(files);
    for (const f of files) expect(readFileSync(path.join(work, "out-1", f)).equals(readFileSync(path.join(work, "out-2", f)))).toBe(true);
  });

  it("produces what the publisher's own loader accepts: canonical, release eligibility, editions in route order", async () => {
    const pkg = await loadPackage(path.join(work, "out-1"));
    expect(pkg.contentOrigin).toBe("canonical");
    expect(pkg.editions.map((e) => [e.lessonKey, e.versionNo, e.date, e.slot, e.supersedes])).toEqual([
      ["pilot.october.LSN2-PS-1001", 1, "2026-10-01", 1, null],
      ["pilot.october.LSN2-PS-1002", 1, "2026-10-02", 1, null],
    ]);
    expect(pkg.editions[0]!.contentPin).toBe(digestOf(LESSON));
    const manifest = JSON.parse(readFileSync(path.join(work, "out-1", "manifest.json"), "utf8")) as { schema: string; assets: { releaseEligibility: string }[] };
    expect(manifest.schema).toBe("teka-v2-release-media/1");
    expect(new Set(manifest.assets.map((x) => x.releaseEligibility))).toEqual(new Set(["invited_household_pilot"]));
    const rm = JSON.parse(readFileSync(path.join(work, "out-1", RELEASE_MANIFEST_FILE), "utf8")) as { status: string; package: { packageSha256: string } };
    expect(rm.status).toBe("built_unapproved");
    expect(rm.package.packageSha256).toBe(pkg.packageSha256);
  });

  it("refuses an existing output directory and leaves no partial directory behind", async () => {
    const e = await refusal(writePackage(path.join(work, "out-1"), await assemblePackage(input()), INPUTS, []));
    expect(e.code).toBe("output_exists");
    expect(readdirSync(work).filter((n) => n.includes(".partial-"))).toEqual([]);
  });
});

describe("validation refuses", () => {
  it("a date that is not an eligible school day, outside the month or a duplicated route", async () => {
    expect((await refusal(assemblePackage(input({ candidates: candidates(["2026-10-03"]) })))).detail).toContain("not_an_eligible_school_day");
    expect((await refusal(assemblePackage(input({ candidates: candidates(["2026-11-02"]) })))).detail).toContain("date_outside_month");
    const dup = candidates(["2026-10-01", "2026-10-01"]);
    expect((await refusal(assemblePackage(input({ candidates: dup })))).detail).toContain("duplicate_route");
  });

  it("media that do not resolve in the month root", async () => {
    const other = lesson("-autre");
    const e = await refusal(assemblePackage(input({ candidates: [{ ...candidates()[0]!, content: other }] })));
    expect(e.code).toBe("validation_failed");
    expect(e.detail).toContain("media:");
  });

  it("media bytes that no longer hash to their pin", async () => {
    const bad = path.join(work, "root-bad");
    writeRoot(bad, [LESSON]);
    const victim = readdirSync(bad).find((n) => n.endsWith(".mp3"))!;
    writeFileSync(path.join(bad, victim), "FICTIF altéré");
    const s = await loadSourceMedia(bad);
    expect((await refusal(assemblePackage(input({ source: s })))).code).toBe("media_bytes_unverified");
  });

  it("an id@version re-bound to other bytes than an earlier manifest (O-3 / MH-2)", async () => {
    const priorDir = path.join(work, "prior");
    writeRoot(priorDir, [lesson("-v-ancienne")]);
    // the earlier manifest names the SAME ids@versions with other digests
    const prior = priorManifestFrom(readFileSync(path.join(priorDir, "manifest.json")));
    const e = await refusal(assemblePackage(input({ prior: [prior] })));
    expect(e.code).toBe("media_rebind");
    expect(mediaRebinds([{ mediaId: "X", version: 1, sha256: "a".repeat(64) }], [{ sha256: "b".repeat(64), assets: new Map([["X@1", "a".repeat(64)]]) }])).toEqual([]);
  });

  it("a manifest store entry whose directory name is not its manifest digest", () => {
    const store = path.join(work, "store-bad");
    mkdirSync(path.join(store, "c".repeat(64)), { recursive: true });
    writeFileSync(path.join(store, "c".repeat(64), "manifest.json"), JSON.stringify({ schema: PILOT_MEDIA_SCHEMA, assets: [] }));
    expect(() => priorManifestsOfStore(store)).toThrow(BuildRefused);
  });
});

describe("ledger (append-only pins)", () => {
  it("leaves out an unchanged lesson and publishes a changed one as version N+1 superseding N (closed)", async () => {
    const ledger = [
      { lessonKey: "pilot.october.LSN2-PS-1001", versionNo: 1, contentPin: digestOf(LESSON) },
      { lessonKey: "pilot.october.LSN2-PS-1002", versionNo: 1, contentPin: "e".repeat(64) },
    ];
    const a = await assemblePackage(input({ ledger }));
    expect(a.unchanged).toEqual(["pilot.october.LSN2-PS-1001@1"]);
    expect(a.editions.map((e) => [e.lessonKey, e.versionNo, e.supersedes])).toEqual([["pilot.october.LSN2-PS-1002", 2, { lessonKey: "pilot.october.LSN2-PS-1002", versionNo: 1 }]]);
    const pkg = JSON.parse(a.packageBytes.toString("utf8")) as { editions: { resumePolicy: string | null }[] };
    expect(pkg.editions[0]!.resumePolicy).toBe("closed");
  });

  it("refuses a package with nothing new, and a ledger that rewrites a pin", async () => {
    const same = [1, 2].map((i) => ({ lessonKey: `pilot.october.LSN2-PS-100${i}`, versionNo: 1, contentPin: digestOf(LESSON) }));
    expect((await refusal(assemblePackage(input({ ledger: same })))).code).toBe("nothing_to_publish");
    const text = ledgerText(same);
    expect(parseLedger(text)).toHaveLength(2);
    const conflict = JSON.stringify({ schema: "teka-v2-pin-ledger/1", pins: [same[0], { ...same[0], contentPin: "f".repeat(64) }] });
    expect(() => parseLedger(conflict)).toThrow(BuildRefused);
  });
});

describe("verify", () => {
  it("detects an altered, a missing or an unlisted file in a built package", async () => {
    const dir = path.join(work, "out-tamper");
    await writePackage(dir, await assemblePackage(input()), INPUTS, []);
    expect((await verifyPackage(dir)).editions).toBe(2);
    const media = readdirSync(dir).find((n) => n.endsWith(".png"))!;
    writeFileSync(path.join(dir, "unlisted.txt"), "x");
    expect((await refusal(verifyPackage(dir))).code).toBe("release_manifest_mismatch");
    rmSync(path.join(dir, "unlisted.txt"));
    writeFileSync(path.join(dir, media), "FICTIF altéré");
    expect((await refusal(verifyPackage(dir))).code).toMatch(/^package_refused:media_unresolved$|^release_manifest_mismatch$/);
    rmSync(path.join(dir, media));
    expect((await refusal(verifyPackage(dir))).code).toMatch(/^package_refused:media_unresolved$|^release_manifest_mismatch$/);
  });

  it("refuses a ledger that disagrees with a published pin", async () => {
    const e = await refusal(verifyPackage(path.join(work, "out-1"), [{ lessonKey: "pilot.october.LSN2-PS-1001", versionNo: 1, contentPin: "d".repeat(64) }]));
    expect(e.code).toBe("package_refused:pin_rewrite");
  });
});

describe("review fixes 2026-12-08 (M4, minor 10, minor 11)", () => {
  const git = (repo: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", "-C", repo, ...args], { encoding: "utf8" });

  it("M4: records the builder commit, refuses a dirty builder checkout unless explicitly allowed (and then records it)", () => {
    const repo = mkdtempSync(path.join(tmpdir(), "teka-p07b-builder-git-"));
    try {
      git(repo, "init", "-q");
      writeFileSync(path.join(repo, "a.txt"), "FICTIF\n");
      git(repo, "add", "a.txt");
      git(repo, "commit", "-q", "-m", "fictif");
      const head = git(repo, "rev-parse", "HEAD").trim();
      expect(builderProvenance(repo, false)).toEqual({ commit: head, dirty: false });
      writeFileSync(path.join(repo, "a.txt"), "FICTIF modifié\n");
      expect(() => builderProvenance(repo, false)).toThrow(expect.objectContaining({ code: "builder_dirty" }));
      expect(builderProvenance(repo, true)).toEqual({ commit: head, dirty: true });
      git(repo, "checkout", "-q", "--", "a.txt");
      writeFileSync(path.join(repo, "untracked.ts"), "export {};\n");
      expect(() => builderProvenance(repo, false)).toThrow(expect.objectContaining({ code: "builder_dirty" }));
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it("M4: the release manifest records builder commit, dirty flag and the first-release declaration", async () => {
    const out = path.join(work, "out-provenance");
    await writePackage(out, await assemblePackage(input()), { ...INPUTS, builder: { commit: "2".repeat(40), dirty: true } }, []);
    const rm = JSON.parse(readFileSync(path.join(out, RELEASE_MANIFEST_FILE), "utf8")) as { inputs: ReleaseInputs };
    expect(rm.inputs.builder).toEqual({ commit: "2".repeat(40), dirty: true });
    expect(rm.inputs.firstRelease).toBe(true);
  });

  it("minor 10: a build needs earlier manifests or an explicit first release, not both", async () => {
    const base = { monthName: "october", exportRoot: work, contentCommit: "0".repeat(40), contentTree: null, mediaRoot: src, ledger: [], ledgerSha256: null, builder: INPUTS.builder, out: path.join(work, "never") };
    expect((await refusal(buildMonth({ ...base, prior: [], firstRelease: false }))).code).toBe("prior_required");
    const prior = [priorManifestFrom(source.manifestBytes)];
    expect((await refusal(buildMonth({ ...base, prior, firstRelease: true }))).code).toBe("first_release_conflict");
  });

  it("minor 11: usage and unexpected errors exit 2, refusals exit 1", () => {
    expect(exitCodeFor(new BuildRefused("usage"))).toBe(2);
    expect(exitCodeFor(new BuildRefused("prior_required"))).toBe(1);
    expect(exitCodeFor(new Error("boom"))).toBe(2);
  });
});

describe("second review 2026-12-08: git attributes", () => {
  it("neutralises the user attributes file and refuses unversioned info/attributes", () => {
    expect(gitArgs("/r", ["archive"])).toEqual(["-c", "core.autocrlf=false", "-c", "core.attributesFile=/dev/null", "-C", "/r", "archive"]);
    const repo = mkdtempSync(path.join(tmpdir(), "teka-p07b-attr-"));
    try {
      execFileSync("git", ["-C", repo, "init", "-q"]);
      expect(() => gitExportGuard(repo)).not.toThrow();
      mkdirSync(path.join(repo, ".git", "info"), { recursive: true });
      writeFileSync(path.join(repo, ".git", "info", "attributes"), "*.json filter=fictif\n");
      expect(() => gitExportGuard(repo)).toThrow(expect.objectContaining({ code: "git_attributes_override" }));
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });
});
