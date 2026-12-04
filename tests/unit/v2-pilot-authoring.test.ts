/**
 * TEKA-V2-P03-B pilot package validation and authoring core (src/server/v2/pilot/authoring.ts).
 * Reads the real content/v2/foundations and content/v2/pilot files; every mutation is made on in-memory copies
 * passed through pilotSourcesFromTexts. No database, network, write or media bytes.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadFoundations } from "@/server/v2/planning/foundations";
import {
  checkPilotPackage,
  PILOT_AUTHORING_POLICY,
  PILOT_REFERENCE_MANIFEST,
  PilotAuthoringError,
  pilotContentPath,
  pilotContextFromFoundations,
  pilotIdentityReport,
  pilotPreview,
  pilotPreviews,
  pilotReferenceIssues,
  pilotRevisionIssues,
  pilotSourcesFromTexts,
  readPilotFile,
  readPilotSources,
  type PilotAuthoringContext,
  type PilotCheckMode,
  type PilotPackageCandidate,
} from "@/server/v2/pilot/authoring";
import { pilotLesson } from "@/shared/contracts/v2/pilot";

const ROOT = path.resolve(import.meta.dirname, "../..");
const CTX = pilotContextFromFoundations(loadFoundations(ROOT));

const P = {
  ps: "content/v2/pilot/ps-les-mots-du-jardin.json",
  ms: "content/v2/pilot/ms-le-panier-d-oka.json",
  gs: "content/v2/pilot/gs-les-coquillages-d-oka.json",
  req: "content/v2/pilot/media-requests.json",
  index: "content/v2/pilot/test-media-index.json",
} as const;

type Ref = { mediaId: string; version: number; sha256?: string };
type Act = Record<string, unknown> & { key: string; objectiveId: string; params: Record<string, unknown> & { groups?: { quantity?: number }[] } };
type Fixture = { provisional: boolean; grade: string; plannedDate: string; mediaPinning: string; lesson: { titleFr: string; objectiveIds: string[]; activities: Act[] } } & Record<string, unknown>;
type MediaReq = { mediaId: string; version: number; kind: "illustration" | "audio"; grades: string[]; usedBy: string[]; altFr?: string; transcriptFr?: string } & Record<string, unknown>;
type Requests = { requests: MediaReq[] } & Record<string, unknown>;
type Docs = { ps: Fixture; ms: Fixture; gs: Fixture; req: Requests; index?: unknown };
type Manifest = typeof PILOT_REFERENCE_MANIFEST;

const read = (p: string): unknown => JSON.parse(readFileSync(path.join(ROOT, p), "utf8"));
const docs = (): Docs => ({ ps: read(P.ps) as Fixture, ms: read(P.ms) as Fixture, gs: read(P.gs) as Fixture, req: read(P.req) as Requests });
const manifest = (patch: (m: Manifest) => void = () => undefined): Manifest => {
  const m = structuredClone(PILOT_REFERENCE_MANIFEST);
  patch(m);
  return m;
};

/** Texts for exactly the paths a manifest names. */
function texts(m: Manifest, d: Docs): Record<string, string> {
  const byPath: Record<string, unknown> = { [P.ps]: d.ps, [P.ms]: d.ms, [P.gs]: d.gs, [P.req]: d.req, [P.index]: d.index };
  const named = [...m.versions.map((v) => v.source), m.mediaRequests, m.mediaIndex].filter((p): p is string => typeof p === "string");
  return Object.fromEntries(named.map((p) => [p, JSON.stringify(byPath[p], null, 2)]));
}
const run = (m: Manifest = manifest(), d: Docs = docs(), mode: PilotCheckMode = "draft", ctx: PilotAuthoringContext = CTX) => checkPilotPackage(pilotSourcesFromTexts(m, texts(m, d)), ctx, { mode });
const issuesOf = (...a: Parameters<typeof run>) => run(...a).issues;
const ok = (...a: Parameters<typeof run>): PilotPackageCandidate => {
  const r = run(...a);
  expect(r.issues).toEqual([]);
  return r.candidate!;
};

const PS_ONLY = (m: Manifest) => {
  m.scope = { grades: ["PS"], month: "2026-09", versionsPerGrade: { min: 1, max: 1 }, kinds: ["listen_and_choose"] };
  m.versions = m.versions.filter((v) => v.lessonId.startsWith("LSN2-PS-"));
};

/* ------------------------------------------------------------------ reference package */

describe("reference pilot package", () => {
  it("reads the three real fixtures through checked paths and validates them as one draft package", () => {
    const sources = readPilotSources(ROOT, PILOT_REFERENCE_MANIFEST);
    expect([...sources.files.keys()].sort()).toEqual([P.gs, P.req, P.ms, P.ps].sort());
    const r = checkPilotPackage(sources, CTX);
    expect(r.issues).toEqual([]);
    const c = r.candidate!;
    expect(c.status).toBe("draft_candidate");
    expect(c.activation).toBe("inactive");
    expect(c.versions.map((v) => [v.key, v.grade, v.plannedDate, v.pinning, v.provisional])).toEqual([
      ["LSN2-GS-9001@1", "GS", "2026-09-03", "unpinned", true],
      ["LSN2-MS-9001@1", "MS", "2026-09-03", "unpinned", true],
      ["LSN2-PS-9001@1", "PS", "2026-09-03", "unpinned", true],
    ]);
    expect(c.versions.map((v) => v.lesson.objectiveIds)).toEqual([["MAT.CARD.GS.01"], ["LAN.VOC.MS.02"], ["LAN.VOC.PS.01"]]);
    expect(c.versions.every((v) => v.contentOrigin === "test_fixture" && v.day.isoWeekday === 4)).toBe(true);
    expect(pilotReferenceIssues(c)).toEqual([]);
  });

  it("has a stable, sorted digest: same bytes same digest, manifest order irrelevant, content digest ignores formatting", () => {
    const a = ok();
    const b = ok(manifest((m) => m.versions.reverse()));
    expect(a.identity.packageSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(b.identity).toEqual(a.identity);
    const m = manifest();
    const t = texts(m, docs());
    t[P.ps] = JSON.stringify(JSON.parse(t[P.ps]!)); // same content, other bytes
    const c = checkPilotPackage(pilotSourcesFromTexts(m, t), CTX).candidate!;
    const ps = (x: PilotPackageCandidate) => x.identity.versions.find((v) => v.grade === "PS")!;
    expect(ps(c).contentSha256).toBe(ps(a).contentSha256);
    expect(ps(c).sourceSha256).not.toBe(ps(a).sourceSha256);
    expect(c.identity.packageSha256).not.toBe(a.identity.packageSha256);
    expect(pilotIdentityReport.parse(a.identity)).toEqual(a.identity);
  });

  it("the reference assertion demands exactly three versions PS / MS / GS in September", () => {
    const single = ok(manifest(PS_ONLY));
    expect(pilotReferenceIssues(single)).toEqual(expect.arrayContaining(["reference_version_count:1", "reference_grades:PS", "reference_kind_missing:sort_by_group"]));
  });

  it("is generic: a one-version package with its own scope validates", () => {
    const c = ok(manifest(PS_ONLY));
    expect(c.versions).toHaveLength(1);
    expect(c.identity.versions[0]!.lessonId).toBe("LSN2-PS-9001");
  });
});

/* ------------------------------------------------------------------ paths */

describe("paths", () => {
  it("accepts only content/v2/pilot/<kebab>.json literals", () => {
    for (const bad of ["../etc/passwd", "/etc/passwd", "content/v2/pilot/../foundations/grade-registry.json", "content/v2/foundations/grade-registry.json", "content/v2/pilot/PS.json", "content/v2/pilot/a/b.json", "https://x.test/a.json", "content/v2/pilot/a.json\u0000", "content\\v2\\pilot\\a.json"]) {
      expect(pilotContentPath.safeParse(bad).success, bad).toBe(false);
    }
    expect(pilotContentPath.safeParse(P.ps).success).toBe(true);
  });

  it("refuses unchecked paths at every entry point", () => {
    expect(() => readPilotFile(ROOT, "content/v2/pilot/../foundations/grade-registry.json")).toThrow(PilotAuthoringError);
    expect(() => readPilotFile(ROOT, "content/v2/pilot/does-not-exist.json")).toThrow(/source_missing/);
    expect(() => pilotSourcesFromTexts(PILOT_REFERENCE_MANIFEST, { "../x.json": "{}" })).toThrow(/path_refused/);
    expect(() => readPilotSources(ROOT, manifest((m) => (m.versions[0]!.source = "content/v2/foundations/grade-registry.json")))).toThrow(/invalid_pilot_path/);
    const bad = manifest((m) => (m.mediaIndex = "content/v2/pilot/../../x.json"));
    expect(checkPilotPackage(pilotSourcesFromTexts(bad, texts(manifest(), docs())), CTX).issues).toEqual(expect.arrayContaining([expect.stringContaining("invalid_pilot_path")]));
  });

  it("refuses files the manifest does not name and reports missing ones", () => {
    const m = manifest();
    const t = { ...texts(m, docs()), "content/v2/pilot/stray.json": "{}" };
    expect(checkPilotPackage(pilotSourcesFromTexts(m, t), CTX).issues).toContain("source_not_in_manifest:content/v2/pilot/stray.json");
    const { [P.gs]: _gone, ...rest } = texts(m, docs());
    expect(checkPilotPackage(pilotSourcesFromTexts(m, rest), CTX).issues).toContain(`source_missing:${P.gs}`);
  });
});

/* ------------------------------------------------------------------ grade, release, objectives, date */

describe("grade, release, objective and calendar lookup", () => {
  it("refuses a version out of the grade scope or not matching its lesson id", () => {
    const d = docs();
    d.ps.grade = "MS";
    const issues = issuesOf(manifest(), d);
    expect(issues).toEqual(expect.arrayContaining(["LSN2-PS-9001@1:lesson_id_grade_mismatch:MS", "LSN2-PS-9001@1:objective_other_grade:LAN.VOC.PS.01"]));
    expect(issuesOf(manifest((m) => (m.scope.grades = ["PS", "MS", "CP"])))).toEqual(expect.arrayContaining(["unknown_grade:CP", "grade_not_in_release:CP"]));
    expect(issuesOf(manifest((m) => (m.scope.grades = ["PS", "MS"])))).toContain("LSN2-GS-9001@1:grade_out_of_scope:GS");
  });

  it("covers each scoped grade within versionsPerGrade and every scoped mechanic", () => {
    const issues = issuesOf(manifest((m) => (m.versions = m.versions.filter((v) => !v.lessonId.startsWith("LSN2-GS-")))));
    expect(issues).toEqual(expect.arrayContaining(["grade_coverage:GS:0", "kind_uncovered:compare_quantities"]));
  });

  it("refuses another release, another calendar, and a scope month outside the release window", () => {
    expect(issuesOf(manifest((m) => (m.releaseId = "fr-cycle1-2027-2028")))).toContain("release_mismatch:fr-cycle1-2027-2028");
    expect(issuesOf(manifest((m) => (m.calendar = { id: "drc-preschool-2026-2027", version: 2 })))).toContain("calendar_mismatch:drc-preschool-2026-2027@2");
    expect(issuesOf(manifest((m) => (m.scope.month = "2027-08")))).toContain("scope_month_outside_release_window:2027-08");
  });

  it("requires an eligible date of the scope month under the calendar's default policy", () => {
    const at = (date: string) => {
      const d = docs();
      d.ps.plannedDate = date;
      return issuesOf(manifest(), d);
    };
    expect(at("2026-09-05")).toContain("LSN2-PS-9001@1:date_not_eligible:2026-09-05:weekend");
    expect(at("2026-10-01")).toContain("LSN2-PS-9001@1:date_outside_scope_month:2026-10-01");
    expect(at("2026-08-31")).toEqual(expect.arrayContaining(["LSN2-PS-9001@1:date_outside_scope_month:2026-08-31", "LSN2-PS-9001@1:date_outside_calendar:2026-08-31"]));
    expect(at("2026-09-31").some((i) => i.includes("invalid_civil_date"))).toBe(true);
    expect(at("2026-09-04")).toEqual([]);
  });

  it("looks objectives up: known, same grade, introduced by the planned month, evidence mode served", () => {
    const d = docs();
    d.ps.lesson.objectiveIds = ["LAN.VOC.PS.99"];
    for (const a of d.ps.lesson.activities) a.objectiveId = "LAN.VOC.PS.99";
    expect(issuesOf(manifest(), d)).toContain("LSN2-PS-9001@1:unknown_objective:LAN.VOC.PS.99");

    const edit = (id: string, f: (o: PilotAuthoringContext["objectives"][number]) => PilotAuthoringContext["objectives"][number]): PilotAuthoringContext => ({
      ...CTX,
      objectives: CTX.objectives.map((o) => (o.id === id ? f(structuredClone(o)) : o)),
    });
    const observed = edit("LAN.VOC.MS.02", (o) => ({ ...o, evidence: { ...o.evidence, mode: "X" } }));
    expect(issuesOf(manifest(), docs(), "draft", observed)).toContain("LSN2-MS-9001@1:kind_cannot_serve_evidence:tri-1:LAN.VOC.MS.02:X");
    const later = edit("MAT.CARD.GS.01", (o) => ({ ...o, progression: { ...o.progression, introduce: "2026-10", practice: "2026-10" } }));
    expect(issuesOf(manifest(), docs(), "draft", later)).toContain("LSN2-GS-9001@1:objective_not_introduced_by:MAT.CARD.GS.01:2026-09");
  });

  it("refuses duplicate titles across lessons", () => {
    const d = docs();
    d.ms.lesson.titleFr = d.ps.lesson.titleFr;
    expect(issuesOf(manifest(), d)).toContain(`duplicate_title:${d.ps.lesson.titleFr}`);
  });
});

/* ------------------------------------------------------------------ descriptor and activation */

describe("descriptor, pinning and activation", () => {
  it("validates every descriptor with the shared pilot contract", () => {
    const d = docs();
    d.ps.lesson.activities[0]!.retryFr = d.ps.lesson.activities[0]!.positiveFr;
    expect(issuesOf(manifest(), d)).toEqual(expect.arrayContaining([expect.stringMatching(/^LSN2-PS-9001@1:lesson:.*positive_and_retry_share_text$/)]));
    const e = docs();
    e.gs.lesson.activities[0]!.params.groups![1]!.quantity = 3;
    expect(issuesOf(manifest(), e)).toEqual(expect.arrayContaining([expect.stringContaining("duplicate_quantity:3")]));
  });

  it("refuses mixed pinning and malformed refs", () => {
    const d = docs();
    (d.ps.lesson.activities[0]!.promptAudio as Ref).sha256 = "a".repeat(64);
    expect(issuesOf(manifest(), d)).toContain("LSN2-PS-9001@1:lesson:lesson.activities.0.promptAudio:pinned_ref_in_unpinned_fixture");
    const e = docs();
    e.ps.mediaPinning = "pinned";
    expect(issuesOf(manifest(), e)).toContain("LSN2-PS-9001@1:lesson:lesson.activities.0.introAudio:unpinned_ref_in_pinned_fixture");
    const f = docs();
    (f.ps.lesson.activities[0]!.promptAudio as Ref).mediaId = "../etc";
    expect(issuesOf(manifest(), f)).toContain("LSN2-PS-9001@1:lesson:lesson.activities.0.promptAudio:invalid_media_ref");
  });

  it("never carries approvals, rights, scores or activation in fixtures or requests (strict objects)", () => {
    const d = docs();
    d.ps.approved = true;
    expect(issuesOf(manifest(), d)).toEqual(expect.arrayContaining([expect.stringMatching(/^LSN2-PS-9001@1:fixture:.*/)]));
    const e = docs();
    e.req.requests[0]!.review = { status: "approved" };
    expect(issuesOf(manifest(), e).some((i) => i.startsWith(`${P.req}:requests.0`))).toBe(true);
    const f = docs();
    f.req.requests[1]!.rights = { basis: "owner_created" };
    expect(issuesOf(manifest(), f).some((i) => i.startsWith(`${P.req}:requests.1`))).toBe(true);
  });

  it("refuses canonical activation explicitly", () => {
    expect(issuesOf(manifest((m) => (m.contentOrigin = "canonical")))).toContain("canonical_activation_not_available");
  });
});

/* ------------------------------------------------------------------ media lookup */

describe("media requests lookup (draft)", () => {
  it("is optional: without requests the package still validates and the preview has no text source", () => {
    const c = ok(manifest((m) => (m.mediaRequests = null)));
    expect(c.mediaRequests).toBeNull();
    const media = pilotPreviews(c).flatMap((p) => p.media);
    expect(media.every((m) => m.textSource === "none" && m.altFr === null && m.transcriptFr === null)).toBe(true);
    expect(pilotReferenceIssues(c)).toContain("reference_media_requests_missing");
  });

  it("checks transcripts against the activity text, exactly", () => {
    const d = docs();
    const r = d.req.requests.find((x) => x.mediaId === "MED2-PILOT-VOICE-PS-ECOUTE-POMME-PROMPT")!;
    r.transcriptFr = "Touche la pomme rouge.";
    expect(issuesOf(manifest(), d)).toContain("transcript_mismatch:PS:ecoute-pomme:prompt_audio");
  });

  it("checks kind, grade scope and the declared usage tag of every use", () => {
    const d = docs();
    d.ps.lesson.activities[0]!.promptAudio = { mediaId: "MED2-PILOT-ART-CAT", version: 1 };
    const issues = issuesOf(manifest(), d);
    expect(issues).toEqual(
      expect.arrayContaining([
        "media_kind_mismatch:PS:ecoute-pomme:prompt_audio:MED2-PILOT-ART-CAT@1",
        "media_request_grade:PS:ecoute-pomme:prompt_audio:MED2-PILOT-ART-CAT@1",
        "media_usage_not_declared:PS:ecoute-pomme:prompt_audio:MED2-PILOT-ART-CAT@1",
      ]),
    );
    const e = docs();
    e.ps.lesson.activities[0]!.promptAudio = { mediaId: "MED2-PILOT-VOICE-NOT-REQUESTED", version: 1 };
    expect(issuesOf(manifest(), e)).toContain("media_not_requested:PS:ecoute-pomme:prompt_audio:MED2-PILOT-VOICE-NOT-REQUESTED@1");
  });

  it("is exact both ways for the covered grades only", () => {
    const d = docs();
    d.req.requests.find((x) => x.mediaId === "MED2-PILOT-ART-APPLE")!.usedBy.push("PS:ecoute-pomme:choice:kiwi");
    expect(issuesOf(manifest(), d)).toContain("media_request_unused:PS:ecoute-pomme:choice:kiwi");
    // MS / GS tags are not required when only PS is in the package.
    expect(issuesOf(manifest(PS_ONLY))).toEqual([]);
  });

  it("checks the group pictures against compare_quantities quantities", () => {
    const d = docs();
    d.gs.lesson.activities[0]!.params.groups![0]!.quantity = 4;
    expect(issuesOf(manifest(), d)).toContain("group_quantity_mismatch:GS:compare-1:group:groupe-1");
  });
});

/* ------------------------------------------------------------------ publish mode and exact index */

const digestOf = (key: string) => createHash("sha256").update(`fictional-test-bytes:${key}`).digest("hex");

/** Pins every ref of a fixture with a fictional digest. */
function pin(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(pin);
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    if ("mediaId" in o) return { ...o, sha256: digestOf(`${String(o.mediaId)}@${String(o.version)}`) };
    return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, pin(v)]));
  }
  return value;
}

/** Fictional Phase 02 media metadata for one request (approved by an educator unless told otherwise). */
function metadata(r: MediaReq, status: "approved" | "in_review" = "approved", role: "educator" | "author" = "educator") {
  const sha = digestOf(`${r.mediaId}@${r.version}`);
  const common = {
    schema: "teka-v2-media/1",
    mediaId: r.mediaId,
    version: r.version,
    sha256: sha,
    bytes: 1000,
    scope: { releaseId: "fr-cycle1-2026-2027", grades: ["PS"] },
    rights: { basis: "owner_created", holder: "Fictional test holder", licence: "Test fixture only", attributionFr: null },
    supersedes: null,
    review: { status, lineage: [{ version: r.version, sha256: sha, status, role, decidedOn: "2026-08-20", note: null }] },
  };
  return r.kind === "illustration"
    ? { ...common, kind: "illustration", path: `media/v2/illustrations/${sha}.webp`, mime: "image/webp", widthPx: 512, heightPx: 512, altFr: r.altFr }
    : { ...common, kind: "audio", path: `media/v2/audio/${sha}.ogg`, mime: "audio/ogg", language: "fr", durationMs: 2000, transcriptFr: r.transcriptFr };
}

const psRequests = (d: Docs) => d.req.requests.filter((r) => r.usedBy.some((t) => t.startsWith("PS:")));
function publishable(): { m: Manifest; d: Docs } {
  const d = docs();
  d.ps = { ...d.ps, provisional: false, mediaPinning: "pinned", lesson: pin(d.ps.lesson) as Fixture["lesson"] };
  d.index = { schema: "teka-v2-pilot-media-index/1", media: psRequests(d).map((r) => metadata(r)) };
  const m = manifest((x) => {
    PS_ONLY(x);
    x.mediaIndex = P.index;
  });
  return { m, d };
}

describe("publish-check (report only)", () => {
  it("blocks the reference package: no index, unpinned and provisional versions", () => {
    const issues = issuesOf(manifest(), docs(), "publish");
    expect(issues).toEqual(expect.arrayContaining(["media_index_required", "LSN2-PS-9001@1:unpinned_media", "LSN2-PS-9001@1:provisional_not_publishable", "LSN2-GS-9001@1:unpinned_media"]));
  });

  it("passes a pinned, non-provisional version with an exact approved index, and stays inactive", () => {
    const { m, d } = publishable();
    const c = ok(m, d, "publish");
    expect(c.mode).toBe("publish");
    expect(c.activation).toBe("inactive");
    const preview = pilotPreview(c, c.versions[0]!);
    expect(preview.player).not.toBeNull();
    expect(pilotLesson.parse(preview.player!.content)).toEqual(preview.player!.content);
    expect(preview.media.every((x) => x.textSource === "media_index" && x.review === "approved" && x.rights?.basis === "owner_created")).toBe(true);
  });

  it("requires the index to be exact: missing and extra entries are refused", () => {
    const { m, d } = publishable();
    const index = d.index as { media: { mediaId: string }[] };
    const dropped = index.media.shift()!;
    expect(issuesOf(m, d, "publish")).toEqual(expect.arrayContaining([expect.stringMatching(new RegExp(`^media_index_missing:PS:.*:${dropped.mediaId}@1$`))]));
    const e = publishable();
    const cat = e.d.req.requests.find((r) => r.mediaId === "MED2-PILOT-ART-CAT")!;
    (e.d.index as { media: unknown[] }).media.push(metadata(cat));
    expect(issuesOf(e.m, e.d, "publish")).toContain("media_index_extra:MED2-PILOT-ART-CAT@1");
  });

  it("requires every used version approved, digests equal to the pins, and no false approval", () => {
    const a = publishable();
    const prompt = a.d.req.requests.find((r) => r.mediaId === "MED2-PILOT-VOICE-PS-ECOUTE-POMME-PROMPT")!;
    const media = (a.d.index as { media: { mediaId: string }[] }).media;
    media[media.findIndex((x) => x.mediaId === prompt.mediaId)] = metadata(prompt, "in_review");
    expect(issuesOf(a.m, a.d, "publish")).toContain("media_not_approved:PS:ecoute-pomme:prompt_audio");
    expect(issuesOf(a.m, a.d, "draft")).toEqual([]); // in review is fine for a draft

    const b = publishable();
    (b.d.ps.lesson.activities[0]!.promptAudio as Ref).sha256 = "b".repeat(64);
    expect(issuesOf(b.m, b.d, "publish")).toContain("media_digest_mismatch:PS:ecoute-pomme:prompt_audio");

    const c = publishable();
    const cMedia = (c.d.index as { media: { mediaId: string }[] }).media;
    cMedia[cMedia.findIndex((x) => x.mediaId === prompt.mediaId)] = metadata(prompt, "approved", "author");
    expect(issuesOf(c.m, c.d, "publish")).toEqual(expect.arrayContaining([expect.stringContaining("approval_requires_owner_or_educator")]));
  });
});

/* ------------------------------------------------------------------ preview */

describe("preview", () => {
  it("projects a validated version for editorial review without pins", () => {
    const c = ok();
    const ps = pilotPreview(c, c.versions.find((v) => v.grade === "PS")!);
    expect(ps).toMatchObject({ schema: "teka-v2-pilot-preview/1", status: "draft_candidate", activation: "inactive", lessonId: "LSN2-PS-9001", gradeLabelFr: "Petite section", titleFr: "Les mots du jardin", pinning: "unpinned", player: null });
    expect(ps.objectives).toEqual([expect.objectContaining({ id: "LAN.VOC.PS.01", evidenceMode: "O", introduce: "2026-09" })]);
    expect(ps.activities[0]!.options.map((o) => [o.key, o.correct])).toEqual([
      ["pomme", true],
      ["feuille", false],
      ["panier", false],
    ]);
    const garden = ps.media.find((x) => x.ref === "MED2-PILOT-GARDEN@1")!;
    expect(garden).toMatchObject({ kind: "illustration", sha256: null, textSource: "media_request", review: "not_reviewed", rights: null });
    // Reviewed revision: the garden scene introduces only the first activity; the next two show distinct worked demos.
    expect(garden.uses).toEqual(["PS:ecoute-pomme:intro_illustration"]);
    expect(ps.media.find((x) => x.ref === "MED2-PILOT-ART-LEAF@1")!.uses).toContain("PS:ecoute-fleur:intro_illustration");
    expect(ps.media.find((x) => x.ref === "MED2-PILOT-ART-BASKET@1")!.uses).toContain("PS:ecoute-mangue:intro_illustration");
    const gs = pilotPreview(c, c.versions.find((v) => v.grade === "GS")!);
    expect(gs.activities[1]!.target).toBe("fewest");
    expect(gs.activities[1]!.options.filter((o) => o.correct).map((o) => o.quantity)).toEqual([2]);
    const ms = pilotPreview(c, c.versions.find((v) => v.grade === "MS")!);
    expect(ms.activities[0]!.options.filter((o) => o.role === "item").map((o) => o.groupKey)).toEqual(["fruits", "animaux", "fruits", "animaux"]);
  });
});

/* ------------------------------------------------------------------ editable-draft policy */

describe("editable-draft policy against a frozen baseline", () => {
  it("reports unchanged and replanned versions without issue", () => {
    const baseline = ok().identity;
    expect(pilotRevisionIssues(baseline, baseline)).toEqual({ issues: [], changes: baseline.versions.map((v) => ({ key: `${v.lessonId}@${v.version}`, change: "unchanged" })) });
    const d = docs();
    d.ps.plannedDate = "2026-09-04";
    const rev = pilotRevisionIssues(baseline, ok(manifest(), d).identity);
    expect(rev.issues).toEqual([]);
    expect(rev.changes).toContainEqual({ key: "LSN2-PS-9001@1", change: "replanned" });
  });

  it("refuses a content change of a frozen version and accepts it as the next version", () => {
    const baseline = ok().identity;
    const d = docs();
    d.ps.lesson.titleFr = "Les mots du jardin d’Oka";
    expect(pilotRevisionIssues(baseline, ok(manifest(), d).identity).issues).toEqual(["frozen_version_changed:LSN2-PS-9001@1:bump_to_2"]);
    const v2 = pilotRevisionIssues(baseline, ok(manifest((m) => (m.versions[0]!.version = 2)), d).identity);
    expect(v2.issues).toEqual([]);
    expect(v2.changes).toEqual(expect.arrayContaining([{ key: "LSN2-PS-9001@2", change: "new_version" }, { key: "LSN2-PS-9001@1", change: "dropped" }]));
    expect(pilotRevisionIssues(baseline, ok(manifest((m) => (m.versions[0]!.version = 3)), d).identity).issues).toEqual(["version_gap:LSN2-PS-9001:expected_2"]);
  });

  it("documents roles compatible with the 0024 grants", () => {
    expect(Object.keys(PILOT_AUTHORING_POLICY.roles)).toEqual(["author", "teka_migrator", "teka_app", "teka_editor"]);
  });
});
