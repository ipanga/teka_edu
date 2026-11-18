/**
 * Phase 3D.3 editorial UI rules that hold without a database:
 * - decideEditorialPage: the default (disabled) mode is EXACTLY the Phase 3B staff-area decision
 *   (closed for everyone); the fixture mode opens /pedagogie only to an MFA identity holding an
 *   editorial role; Superadmin, parents and denials keep their refusals; /admin never changes;
 * - a configuration error closes the pages (editorialPageMode);
 * - the JSON import file: strict, bounded, the same contract as the server (no expected revision
 *   number in the file, unknown keys and impossible dates refused);
 * - the controls a revision page offers per role and state (no dead control);
 * - the owner's words travel VERBATIM (no trim / rewrite) through the request contract;
 * - lesson illustrations are rendered with the descriptor of their own revision;
 * - editorial mutations over a REAL local HTTP server: only validated answers are definitive; an
 *   unknown outcome keeps the SAME key, EXACT body and ORIGINAL adult for the retry, whatever the
 *   form or the page holds now; the retry window is bounded by the first send.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { EDITORIAL_RETRY_WINDOW_MS, EditorialIntent } from "@/components/editorial/action";
import { deliverEditorial, type EditorialPending, type EditorialResult } from "@/components/editorial/deliver";
import { IDEMPOTENCY_TTL_MS } from "@/server/services/idempotency";
import { ActivityGuide, LessonGuide } from "@/components/learning/LessonGuide";
import type { Identity, IdentityResolution } from "@/server/actor/actor";
import { decideEditorialPage, decideStaffArea } from "@/server/authz/policy";
import { editorialPageMode, resetEditorialModeForTests } from "@/server/editorial/config";
import { decisionBody, importRevisionBody, visibilityBody } from "@/shared/contracts/editorial";
import { decidedShape, findingRecordedShape, IMPORT_FILE_MAX_BYTES, importSizeHint, parseImportFile, withdrawnShape } from "@/shared/contracts/editorial-ui";
import type { LessonIllustration } from "@/shared/contracts/learning";
import { editorialOffers, type OfferInput } from "@/shared/editorial-offers";
import { lessonRefs, shownIllustrations } from "@/shared/illustrations";
import { syntheticLesson } from "../fixtures/editorial/package";

const identity = (staffRoles: Identity["staffRoles"]): IdentityResolution => ({
  kind: "identity",
  identity: {
    userId: "00000000-0000-4000-8000-000000000001",
    email: "x@exemple.test",
    sessionId: "00000000-0000-4000-8000-000000000002",
    sessionExpiresAt: new Date(0),
    assurance: staffRoles.length > 0 ? "password_totp" : "password",
    lifetime: staffRoles.length > 0 ? "staff_absolute" : "parent_sliding",
    authenticatedAt: new Date(0),
    staffRoles,
    mfaEnrolled: staffRoles.length > 0,
  },
});

describe("decideEditorialPage", () => {
  const cases: [string, IdentityResolution][] = [
    ["pedagogical admin", identity(["pedagogical_admin"])],
    ["editorial owner", identity(["editorial_owner"])],
    ["both editorial roles", identity(["pedagogical_admin", "editorial_owner"])],
    ["Superadmin", identity(["superadmin"])],
    ["parent", identity([])],
    ["anonymous", { kind: "denied", code: "unauthenticated" }],
    ["password-only staff session", { kind: "denied", code: "mfa_required", staffRoles: ["pedagogical_admin"] }],
    ["expired session", { kind: "denied", code: "session_expired" }],
  ];

  it.each(cases)("disabled (default): %s gets exactly the Phase 3B staff-area decision (never allowed)", (_n, r) => {
    const d = decideEditorialPage(r, "disabled");
    expect(d).toEqual(decideStaffArea(r, "pedagogie"));
    expect(d.allow).toBe(false);
  });

  it("fixture: only an MFA identity holding an editorial role passes; everyone else keeps the refusal", () => {
    expect(decideEditorialPage(identity(["pedagogical_admin"]), "fixture")).toEqual({ allow: true });
    expect(decideEditorialPage(identity(["editorial_owner"]), "fixture")).toEqual({ allow: true });
    expect(decideEditorialPage(identity(["superadmin"]), "fixture")).toEqual({ allow: false, status: 403, code: "forbidden" });
    expect(decideEditorialPage(identity([]), "fixture")).toEqual({ allow: false, status: 403, code: "forbidden" });
    expect(decideEditorialPage({ kind: "denied", code: "unauthenticated" }, "fixture")).toEqual({ allow: false, status: 401, code: "unauthenticated" });
    expect(decideEditorialPage({ kind: "denied", code: "mfa_required", staffRoles: ["editorial_owner"] }, "fixture")).toEqual({ allow: false, status: 403, code: "mfa_required" });
  });

  it("the /admin decision is untouched (staff functions stay unavailable)", () => {
    expect(decideStaffArea(identity(["superadmin"]), "admin")).toEqual({ allow: false, status: 403, code: "staff_functions_unavailable" });
    expect(decideStaffArea(identity(["pedagogical_admin"]), "admin")).toEqual({ allow: false, status: 403, code: "forbidden" });
  });
});

describe("editorialPageMode: a configuration error closes the area", () => {
  const saved = { f: process.env.TEKA_EDITORIAL_FEATURE, e: process.env.TEKA_ENV, d: process.env.DATABASE_URL };
  afterEach(() => {
    for (const [k, v] of [
      ["TEKA_EDITORIAL_FEATURE", saved.f],
      ["TEKA_ENV", saved.e],
      ["DATABASE_URL", saved.d],
    ] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    resetEditorialModeForTests();
  });
  it.each([
    ["an unknown value", { TEKA_EDITORIAL_FEATURE: "on", TEKA_ENV: "test", DATABASE_URL: "postgres://u@localhost:5432/teka_test_abcdef" }],
    ["fixture outside test / ci", { TEKA_EDITORIAL_FEATURE: "fixture", TEKA_ENV: "development", DATABASE_URL: "postgres://u@localhost:5432/teka_test_abcdef" }],
    ["fixture on a non-disposable database", { TEKA_EDITORIAL_FEATURE: "fixture", TEKA_ENV: "test", DATABASE_URL: "postgres://u@localhost:5432/teka_dev" }],
  ])("%s -> disabled", (_n, env) => {
    Object.assign(process.env, env);
    resetEditorialModeForTests();
    expect(editorialPageMode()).toBe("disabled");
  });
  it("fixture with TEKA_ENV test and a disposable database -> fixture", () => {
    Object.assign(process.env, { TEKA_EDITORIAL_FEATURE: "fixture", TEKA_ENV: "test", DATABASE_URL: "postgres://u@localhost:5432/teka_e2e_abcdef12" });
    resetEditorialModeForTests();
    expect(editorialPageMode()).toBe("fixture");
  });
});

describe("parseImportFile: strict and bounded, the server's contract", () => {
  const tags = [
    { kind: "focus" as const, competencyId: "TK-PS-LNG-ORA-01", readinessCheck: false },
    { kind: "review" as const, competencyId: "TK-PS-LNG-ORA-02", readinessCheck: false },
  ];
  const ps = syntheticLesson("PS", "2026-09-03", tags);
  const gs = syntheticLesson("GS", "2026-09-03", [{ kind: "focus", competencyId: "TK-GS-LNG-ORA-01", readinessCheck: false }]);

  it("a valid file: counts per level, sorted dates, assets", () => {
    const r = parseImportFile(JSON.stringify({ lessons: [ps, gs], assets: [] }));
    expect(r.ok && r.summary).toEqual({ PS: 1, GS: 1, dates: { PS: ["2026-09-03"], GS: ["2026-09-03"] }, assets: 0, assetBytes: 0, illustrated: 0 });
  });
  it("not JSON, oversize, unknown keys, the revision number inside the file, an impossible date: refused, nothing to send", () => {
    expect(parseImportFile("{")).toEqual({ ok: false, reason: "not_json", issues: [] });
    expect(parseImportFile("x".repeat(IMPORT_FILE_MAX_BYTES + 1))).toEqual({ ok: false, reason: "too_large", issues: [] });
    const extra = parseImportFile(JSON.stringify({ lessons: [ps], assets: [], extra: 1 }));
    expect(extra.ok ? null : [extra.reason, extra.issues.map((i) => i.code)]).toEqual(["invalid", ["unrecognized_keys"]]);
    const rev = parseImportFile(JSON.stringify({ expectedLatestRevisionNo: 0, lessons: [ps], assets: [] }));
    expect(rev.ok).toBe(false);
    const bad = parseImportFile(JSON.stringify({ lessons: [{ ...ps, date: "2026-09-31", lessonId: "TK-LSN-PS-2026-09-31" }], assets: [] }));
    expect(bad.ok ? null : bad.issues).toContainEqual({ path: "lessons.0.date", code: "invalid_date" });
    expect(parseImportFile(JSON.stringify({ lessons: [], assets: [] })).ok).toBe(false);
  });
  it("browser file vs API body: the file is the API body minus expectedLatestRevisionNo, and the form's request passes the strict route contract", () => {
    const file = { lessons: [ps, gs], assets: [] };
    const api = { expectedLatestRevisionNo: 0, ...file };
    expect(JSON.stringify(api)).toBe(`{"expectedLatestRevisionNo":0,${JSON.stringify(file).slice(1)}`);
    const r = parseImportFile(JSON.stringify(file));
    if (!r.ok) throw new Error("browser file refused");
    // Exactly what ImportRevisionForm sends: the page's latest revision number, then the parsed file.
    for (const expectedLatestRevisionNo of [0, 1, 9999]) {
      const request = { expectedLatestRevisionNo, ...r.file };
      const strict = importRevisionBody.safeParse(request);
      expect(strict.success && strict.data).toEqual(request);
    }
  });
});

describe("editorialOffers: no dead control, the server decides", () => {
  const base: OfferInput = { roles: ["pedagogical_admin"], latest: true, state: "draft", hasOpenFinding: false, decision: null, publishedCount: 0, withdrawnCount: 0, presentationCurrent: false };
  it("pedagogical admin: submit in draft, gates in draft / review, ready in review, changes only with an open finding; never present / decide / visibility / restore", () => {
    expect(editorialOffers(base)).toMatchObject({ transitions: ["submit_for_review"], declareGate: true, recordFinding: true, present: false, decide: false, makeVisible: false, restore: false });
    expect(editorialOffers({ ...base, state: "in_review" }).transitions).toEqual(["mark_ready_for_owner"]);
    expect(editorialOffers({ ...base, state: "in_review", hasOpenFinding: true }).transitions).toEqual(["mark_ready_for_owner", "request_changes"]);
    expect(editorialOffers({ ...base, state: "ready_for_owner", presentationCurrent: true })).toMatchObject({ transitions: [], declareGate: false, present: false, decide: false });
    expect(editorialOffers({ ...base, latest: false, state: "in_review" })).toMatchObject({ transitions: [], declareGate: false, recordFinding: false });
  });
  it("editorial owner: present / decide only on the latest ready, undecided revision with its own current presentation", () => {
    const o: OfferInput = { ...base, roles: ["editorial_owner"], state: "ready_for_owner" };
    expect(editorialOffers(o)).toMatchObject({ transitions: [], declareGate: false, present: true, decide: false });
    expect(editorialOffers({ ...o, presentationCurrent: true })).toMatchObject({ present: true, decide: true });
    expect(editorialOffers({ ...o, presentationCurrent: true, decision: { decision: "accepted", visibility: "family_app", madeVisible: false } })).toMatchObject({ present: false, decide: false });
    expect(editorialOffers({ ...o, latest: false, presentationCurrent: true })).toMatchObject({ present: false, decide: false });
  });
  it("visibility once for a hidden acceptance; withdrawal for both roles when lessons are published; restore for the owner on a visible latest acceptance", () => {
    const o: OfferInput = { ...base, roles: ["editorial_owner"], state: "owner_accepted", decision: { decision: "accepted", visibility: "hidden", madeVisible: false } };
    expect(editorialOffers(o).makeVisible).toBe(true);
    expect(editorialOffers({ ...o, decision: { decision: "accepted", visibility: "hidden", madeVisible: true } }).makeVisible).toBe(false);
    expect(editorialOffers({ ...o, decision: { decision: "rejected", visibility: "hidden", madeVisible: false } }).makeVisible).toBe(false);
    const pub: OfferInput = { ...o, state: "published_local", decision: { decision: "accepted", visibility: "family_app", madeVisible: false }, publishedCount: 3, withdrawnCount: 1 };
    expect(editorialOffers(pub)).toMatchObject({ withdraw: true, restore: true });
    expect(editorialOffers({ ...pub, roles: ["pedagogical_admin"] })).toMatchObject({ withdraw: true, restore: false });
    expect(editorialOffers({ ...pub, latest: false })).toMatchObject({ withdraw: true, restore: false });
  });
});

describe("the owner's words are VERBATIM; the choice is explicit", () => {
  const words = "  [FICTIF] Oui, j’accepte\nce mois-ci.  \n";
  it("decision and visibility bodies keep every character (no trim, no rewrite)", () => {
    const d = decisionBody.parse({ manifestSha256: "a".repeat(64), decision: "accepted", acceptedScope: null, visibility: "family_app", ownerWords: words });
    expect(d.ownerWords).toBe(words);
    expect(visibilityBody.parse({ manifestSha256: "a".repeat(64), ownerWords: words }).ownerWords).toBe(words);
    // Blank words are refused; a refusal is never visible to families.
    expect(decisionBody.safeParse({ manifestSha256: "a".repeat(64), decision: "accepted", acceptedScope: null, visibility: "family_app", ownerWords: " \n " }).success).toBe(false);
    expect(decisionBody.safeParse({ manifestSha256: "a".repeat(64), decision: "rejected", acceptedScope: null, visibility: "family_app", ownerWords: words }).success).toBe(false);
  });
  it("chosen lessons become sorted, exact references", () => {
    expect(lessonRefs(new Set(["PS:2026-09-04", "GS:2026-09-03", "PS:2026-09-03"]))).toEqual([
      { level: "GS", date: "2026-09-03" },
      { level: "PS", date: "2026-09-03" },
      { level: "PS", date: "2026-09-04" },
    ]);
  });
});

describe("shownIllustrations: each lesson's own descriptor", () => {
  const ill = (alt: string, activityIndex: number | null): LessonIllustration => ({
    mediaSha256: "c".repeat(64),
    activityIndex,
    descriptorSha256: alt === "ancien" ? "d".repeat(64) : "e".repeat(64),
    mediaType: "image/webp",
    altFr: alt,
    provenanceKind: "codex_generated",
    provenanceReference: "ref",
    licence: null,
    width: 480,
    height: 320,
  });
  it("same bytes, different revisions: the alt text comes from the lesson's own list; the source is the scoped endpoint", () => {
    const src = (sha: string) => `/api/v1/children/k/illustrations/${sha}`;
    expect(shownIllustrations([ill("ancien", null)], src)).toEqual([{ src: `/api/v1/children/k/illustrations/${"c".repeat(64)}`, alt: "ancien", width: 480, height: 320, activityIndex: null }]);
    expect(shownIllustrations([ill("nouveau", 2)], src)[0]).toMatchObject({ alt: "nouveau", activityIndex: 2 });
    expect(shownIllustrations([], src)).toEqual([]);
  });
});

/*
 * Root finding D3-DROPPED-ILLUSTRATION-REFERENCES: the accepted contract allows several DIFFERENT
 * images at one place (only a duplicate (media, place) pair is invalid). The real renderer must keep
 * every one, each with its OWN alt text, at the lesson level and per activity; single and zero
 * image lessons stay exactly as before (one plain figure / nothing).
 */
describe("guide renderer: every illustration of a place is reachable with its own alt text", () => {
  const lesson = syntheticLesson("PS", "2026-09-03", [{ kind: "focus", competencyId: "TK-PS-LNG-ORA-01", readinessCheck: false }]);
  const shown = (sha: string, alt: string, activityIndex: number | null) => ({ src: `/api/v1/children/k/illustrations/${sha.repeat(64)}`, alt, width: 480, height: 320, activityIndex });
  const imgs = (html: string) => [...html.matchAll(/<img [^>]*src="([^"]+)"[^>]*alt="([^"]*)"/g)].map((m) => [m[1], m[2]]);
  const off = (html: string) => (html.match(/lesson-gallery-item is-off/g) ?? []).length;

  it("two different lesson-level images: both rendered (one shown, one browsable), with their own alt text and source", () => {
    const html = renderToStaticMarkup(createElement(LessonGuide, { lesson, illustrations: [shown("a", "Scène A", null), shown("b", "Scène B", null), shown("c", "Activité 2 seulement", 2)] }));
    expect(imgs(html)).toEqual([
      [`/api/v1/children/k/illustrations/${"a".repeat(64)}`, "Scène A"],
      [`/api/v1/children/k/illustrations/${"b".repeat(64)}`, "Scène B"],
    ]);
    expect(off(html)).toBe(1);
    expect(html).toContain("Illustration 1 sur 2");
    expect(html).toContain("Illustration suivante");
  });

  it("two different images of activity 2: both in its guide; another activity gets none", () => {
    const list = [shown("a", "Activité 2, vue 1", 2), shown("b", "Activité 2, vue 2", 2), shown("c", "Leçon entière", null)];
    const a2 = renderToStaticMarkup(createElement(ActivityGuide, { activity: lesson.activities[1]!, illustrations: list }));
    expect(imgs(a2).map((x) => x[1])).toEqual(["Activité 2, vue 1", "Activité 2, vue 2"]);
    expect(renderToStaticMarkup(createElement(ActivityGuide, { activity: lesson.activities[0]!, illustrations: list }))).not.toContain("<img");
  });

  it("legacy controls: one image is one plain figure (no gallery); none renders no figure", () => {
    const one = renderToStaticMarkup(createElement(LessonGuide, { lesson, illustrations: [shown("a", "Scène A", null)] }));
    expect(imgs(one)).toEqual([[`/api/v1/children/k/illustrations/${"a".repeat(64)}`, "Scène A"]]);
    expect(one).not.toContain("lesson-gallery");
    expect(renderToStaticMarkup(createElement(LessonGuide, { lesson }))).not.toContain("<img");
  });
});

/* ------------------------------------------------- editorial mutations over a real local server */
let server: http.Server;
let base = "";
const seen: { key: string | undefined; body: string; path: string; actor: string | undefined }[] = [];
type Reply = { status: number; body?: string };
let replies: Reply[] = [];
/** The adults the requests are prepared for (fictional ids). */
const A = "0a0a0a0a-0000-4000-8000-00000000000a";
const B = "0b0b0b0b-0000-4000-8000-00000000000b";

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c: Buffer) => (body += c.toString("utf8")));
    req.on("end", () => {
      seen.push({ key: req.headers["idempotency-key"] as string | undefined, body, path: req.url ?? "", actor: req.headers["x-teka-editorial-actor"] as string | undefined });
      const r = replies.shift() ?? { status: 500 };
      if (r.body === undefined) {
        res.writeHead(r.status);
        res.end();
        return;
      }
      res.writeHead(r.status, { "Content-Type": "application/json" });
      res.end(r.body);
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise<void>((ok) => server.close(() => ok()));
});

const ID = "7c3a9e10-1b2c-4d5e-8f90-a1b2c3d4e5f6";
const OP = "8d4bae21-2c3d-4e6f-9a01-b2c3d4e5f607";
const decided = { ownerDecisionId: ID, packageRevisionId: ID, manifestSha256: "a".repeat(64), decision: "accepted", decisionKind: "fixture_authorization", visibility: "family_app", publishedLessons: 44, operationId: OP };
const problem = (status: number, code: string) => JSON.stringify({ type: "https://teka.invalid/problems/x", title: "x", status, code });

describe("deliverEditorial: only validated answers are definitive", () => {
  it.each<[string, Reply, string]>([
    ["201 with the decision shape", { status: 201, body: JSON.stringify(decided) }, "ok"],
    ["201 with an empty object", { status: 201, body: "{}" }, "uncertain"],
    ["201 with a wrong decision kind", { status: 201, body: JSON.stringify({ ...decided, decisionKind: "owner_said_yes" }) }, "uncertain"],
    ["201 truncated JSON", { status: 201, body: '{"ownerDecisionId":' }, "uncertain"],
    ["204 no content", { status: 204 }, "uncertain"],
    ["500 problem", { status: 500, body: problem(500, "internal_error") }, "uncertain"],
    ["409 unknown code", { status: 409, body: problem(409, "something_else") }, "uncertain"],
    ["409 problem whose status disagrees", { status: 409, body: problem(422, "presentation_stale") }, "uncertain"],
    ["409 presentation_stale", { status: 409, body: problem(409, "presentation_stale") }, "refused"],
    ["403 step_up_required", { status: 403, body: problem(403, "step_up_required") }, "refused"],
    ["401 session ended", { status: 401, body: problem(401, "unauthenticated") }, "expired"],
  ])("%s", async (_t, reply, kind) => {
    replies = [reply];
    seen.length = 0;
    const r = await deliverEditorial({ key: "k", path: `${base}/api/v1/editorial/presentations/${ID}/decision`, body: "{}", actor: A }, decidedShape);
    expect(r.kind).toBe(kind);
    // The adult travels in its header only: never in the URL or the body.
    expect([seen[0]?.actor, seen[0]?.path.includes(A), seen[0]?.body.includes(A)]).toEqual([A, false, false]);
  });

  it("an unknown outcome freezes the EXACT request: the retry re-sends the same key and body (no new key, no new body); the stored answer then releases it", async () => {
    seen.length = 0;
    const intent = new EditorialIntent(deliverEditorial);
    const path = `${base}/api/v1/editorial/revisions/${ID}/withdrawals`;
    const first = { manifestSha256: "a".repeat(64), lessons: null, reason: "Raison exacte\navec retour à la ligne  " };
    replies = [{ status: 502 }, { status: 200, body: "{" }, { status: 200, body: JSON.stringify(stored) }];
    expect((await intent.send(path, JSON.stringify(first), withdrawnShape, A)).kind).toBe("uncertain");
    expect((await intent.send(path, JSON.stringify({ ...first, reason: "autre raison" }), withdrawnShape, A)).kind).toBe("uncertain");
    expect((await intent.send(`${base}/ailleurs`, JSON.stringify({ reason: "encore autre" }), withdrawnShape, A)).kind).toBe("ok");
    expect(intent.frozen).toBeNull();
    expect(seen).toHaveLength(3);
    expect(new Set(seen.map((s) => s.key)).size).toBe(1);
    expect(new Set(seen.map((s) => s.path))).toEqual(new Set([`/api/v1/editorial/revisions/${ID}/withdrawals`]));
    expect(new Set(seen.map((s) => s.body))).toEqual(new Set([JSON.stringify(first)]));
    // The next intent gets a NEW key; a FIRST-attempt refusal is an ordinary definitive refusal.
    replies = [{ status: 409, body: problem(409, "lesson_not_published") }];
    expect((await intent.send(path, JSON.stringify(first), withdrawnShape, A)).kind).toBe("refused");
    expect(seen.at(-1)!.key).not.toBe(seen[0]!.key);
    expect(intent.frozen).toBeNull();
  });
});

const stored = { packageRevisionId: ID, withdrawnLessons: 44, operationId: OP, superseded: false };

/*
 * Root finding D3-UNKNOWN-THEN-AUTH-REFUSAL: the first send may have committed (its answer was lost);
 * the replay is then refused for ACCESS reasons (401 session ended, 403 role revoked / MFA). That
 * refusal is checked BEFORE the server can answer the stored result, so it proves nothing about the
 * first send: the outcome stays unresolved, the SAME key and body stay frozen, nothing new is sent.
 */
describe("EditorialIntent: a refusal AFTER an unknown outcome never releases the frozen request", () => {
  const path = () => `${base}/api/v1/editorial/revisions/${ID}/withdrawals`;
  const body = JSON.stringify({ manifestSha256: "a".repeat(64), lessons: null, reason: "Raison exacte" });

  it.each<[string, Reply]>([
    ["401 session ended", { status: 401, body: problem(401, "unauthenticated") }],
    ["403 role revoked", { status: 403, body: problem(403, "forbidden") }],
    ["403 MFA staff session required", { status: 403, body: problem(403, "mfa_required") }],
  ])("unknown, then %s: unresolved; the exact key and body stay frozen; the later stored success resolves it with the same key", async (_n, refusal) => {
    seen.length = 0;
    const intent = new EditorialIntent(deliverEditorial);
    replies = [{ status: 502 }, refusal];
    expect((await intent.send(path(), body, withdrawnShape, A)).kind).toBe("uncertain");
    const replay = await intent.send(path(), JSON.stringify({ changed: "after the loss" }), withdrawnShape, A);
    expect(replay.kind).toBe("unresolved");
    expect(replay.kind === "unresolved" ? replay.replay.kind : null).toBe(refusal.status === 401 ? "expired" : "refused");
    // Still frozen: the same key and body, never released, never a new intent.
    expect(intent.frozen).toEqual({ key: seen[0]!.key, path: path(), body, actor: A });
    // Positive control: access back (e.g. a new sign-in in another tab), the exact replay gets the stored answer.
    replies = [{ status: 200, body: JSON.stringify(stored) }];
    expect((await intent.send(path(), JSON.stringify({ other: 1 }), withdrawnShape, A)).kind).toBe("ok");
    expect(intent.frozen).toBeNull();
    expect(seen).toHaveLength(3);
    expect(new Set(seen.map((s) => s.key))).toEqual(new Set([seen[0]!.key]));
    expect(new Set(seen.map((s) => s.body))).toEqual(new Set([body]));
  });

  it("a business refusal of a replay is kept unresolved too (nothing about the first send is assumed); first-attempt 401 / 403 stay ordinary", async () => {
    seen.length = 0;
    const intent = new EditorialIntent(deliverEditorial);
    replies = [{ status: 200, body: "{" }, { status: 409, body: problem(409, "editorial_state_conflict") }];
    expect((await intent.send(path(), body, withdrawnShape, A)).kind).toBe("uncertain");
    expect((await intent.send(path(), body, withdrawnShape, A)).kind).toBe("unresolved");
    expect(intent.frozen?.key).toBe(seen[0]!.key);
    // A fresh intent's FIRST attempt: 401 / 403 are definitive refusals of that attempt only.
    for (const r of [
      { status: 401, body: problem(401, "unauthenticated") },
      { status: 403, body: problem(403, "forbidden") },
    ]) {
      const fresh = new EditorialIntent(deliverEditorial);
      replies = [r];
      expect((await fresh.send(path(), body, withdrawnShape, A)).kind).toBe(r.status === 401 ? "expired" : "refused");
      expect(fresh.frozen).toBeNull();
    }
  });
});

/*
 * Root finding D3-REPLAY-AFTER-ACCOUNT-SWITCH (client side; the server refusal itself is proven on
 * real PostgreSQL in tests/integration/editorial-ui.test.ts and in the browser): the frozen request
 * keeps the adult it was prepared for, even when the page is re-rendered for another adult (another
 * tab signed in as B, then « Afficher l'état actuel »). Every send names that ORIGINAL adult; the
 * server's mismatch refusal of a replay leaves the outcome unresolved, nothing new is created.
 */
describe("EditorialIntent: the frozen request keeps its original adult", () => {
  const path = () => `${base}/api/v1/editorial/revisions/${ID}/findings`;
  const body = JSON.stringify({ manifestSha256: "a".repeat(64), severity: "minor", category: "content", level: null, date: null, activityIndex: null, body: "Remarque exacte" });
  const mismatch = { status: 409, body: problem(409, "editorial_actor_mismatch") };

  it("unknown as A, replay while B is signed in: refused by the server -> unresolved, A's exact key, body and adult kept; A again: the stored answer resolves it", async () => {
    seen.length = 0;
    const intent = new EditorialIntent(deliverEditorial);
    replies = [{ status: 502 }, mismatch, { status: 201, body: JSON.stringify({ findingId: ID, packageRevisionId: ID }) }];
    expect((await intent.send(path(), body, findingRecordedShape, A)).kind).toBe("uncertain");
    // The page now renders for B: the replay still names A (and A's key and body).
    const replay = await intent.send(path(), "{}", findingRecordedShape, B);
    expect(replay.kind === "unresolved" && replay.replay.kind === "refused" ? replay.replay.problem.code : replay.kind).toBe("editorial_actor_mismatch");
    expect(intent.frozen).toEqual({ key: seen[0]!.key, path: path(), body, actor: A });
    // A signed in again: the exact request (A's) gets its stored answer.
    const resolved = await intent.send(path(), "{}", findingRecordedShape, B);
    expect(resolved.kind === "ok" ? resolved.data.findingId : resolved.kind).toBe(ID);
    expect(intent.frozen).toBeNull();
    expect(seen.map((s) => [s.key, s.body, s.actor])).toEqual([0, 1, 2].map(() => [seen[0]!.key, body, A]));
  });

  it("a validated stored answer for A releases it; the NEXT request is a new one of the page's current adult; a first-attempt mismatch is an ordinary refusal", async () => {
    seen.length = 0;
    const intent = new EditorialIntent(deliverEditorial);
    replies = [{ status: 502 }, mismatch, { status: 200, body: JSON.stringify(stored) }, { status: 200, body: JSON.stringify(stored) }];
    await intent.send(path(), body, withdrawnShape, A);
    expect((await intent.send(path(), "{}", withdrawnShape, B)).kind).toBe("unresolved");
    expect((await intent.send(path(), "{}", withdrawnShape, B)).kind).toBe("ok");
    expect(intent.frozen).toBeNull();
    expect((await intent.send(path(), body, withdrawnShape, B)).kind).toBe("ok");
    expect(seen.map((s) => s.actor)).toEqual([A, A, A, B]);
    expect(seen[3]!.key).not.toBe(seen[0]!.key);
    const fresh = new EditorialIntent(deliverEditorial);
    replies = [mismatch];
    expect((await fresh.send(path(), body, withdrawnShape, A)).kind).toBe("refused");
    expect(fresh.frozen).toBeNull();
  });
});

/*
 * Root finding D3-RETRY-PAST-IDEMPOTENCY-RETENTION: the server keeps a key's stored answer for 24 h
 * only; past that the same key could perform a NEW operation. The frozen request is re-sent only
 * within EDITORIAL_RETRY_WINDOW_MS of its FIRST send; at/after the deadline nothing is delivered.
 * Controlled clocks (wall and monotonic) and a counting delivery: every delivery call is observed.
 */
describe("EditorialIntent: the exact re-send is bounded by the first send, well below the server's 24 h retention", () => {
  const HOUR = 60 * 60 * 1000;
  const body = JSON.stringify({ manifestSha256: "a".repeat(64), lessons: null, reason: "Raison exacte" });
  type Answer = EditorialResult<unknown>;
  function harness(answers: Answer[]) {
    const t = { wall: Date.parse("2026-10-28T10:00:00Z"), mono: 1000 };
    const calls: EditorialPending[] = [];
    // Counts every delivery call (a send that delivers nothing never reaches it).
    const deliver = <T,>(p: EditorialPending): Promise<EditorialResult<T>> => {
      calls.push({ ...p });
      return Promise.resolve((answers.shift() ?? { kind: "uncertain" }) as EditorialResult<T>);
    };
    const intent = new EditorialIntent(deliver, () => ({ ...t }));
    const advance = (ms: number, mono = ms) => {
      t.wall += ms;
      t.mono += mono;
    };
    return { intent, calls, advance, t };
  }
  const refusedAccess: Answer = { kind: "refused", problem: { type: "x", title: "x", status: 403, code: "forbidden" } as never };

  it("the window is strictly below the server's idempotency retention", () => {
    expect(EDITORIAL_RETRY_WINDOW_MS).toBeLessThan(IDEMPOTENCY_TTL_MS);
    expect(EDITORIAL_RETRY_WINDOW_MS).toBeGreaterThan(0);
  });

  it("before the deadline: the exact key and body are re-sent; at the deadline: ZERO further delivery, the request stays frozen", async () => {
    const h = harness([{ kind: "uncertain" }, { kind: "uncertain" }]);
    expect((await h.intent.send("/w", body, withdrawnShape, A)).kind).toBe("uncertain");
    h.advance(EDITORIAL_RETRY_WINDOW_MS - 1);
    expect((await h.intent.send("/other", "{}", withdrawnShape, A)).kind).toBe("uncertain");
    expect(h.calls).toHaveLength(2);
    expect(new Set(h.calls.map((c) => `${c.key}|${c.path}|${c.body}`)).size).toBe(1);
    expect(h.calls[1]!.body).toBe(body);
    const frozen = h.intent.frozen;
    h.advance(1);
    expect((await h.intent.send("/other", "{}", withdrawnShape, A)).kind).toBe("closed");
    h.advance(24 * HOUR);
    expect((await h.intent.send("/other", "{}", withdrawnShape, A)).kind).toBe("closed");
    expect(h.calls).toHaveLength(2);
    expect(h.intent.frozen).toEqual(frozen);
    expect(h.intent.retryOpen).toBe(false);
  });

  it("replays and access refusals never extend the deadline fixed by the first send", async () => {
    const h = harness([{ kind: "uncertain" }, { kind: "expired" }, refusedAccess, { kind: "uncertain" }]);
    await h.intent.send("/w", body, withdrawnShape, A);
    for (let i = 0; i < 3; i++) {
      h.advance(3 * HOUR);
      expect(["unresolved", "uncertain"]).toContain((await h.intent.send("/w", body, withdrawnShape, A)).kind);
    }
    expect(h.calls).toHaveLength(4);
    // 12 h after the FIRST send (not after the last replay): closed, nothing delivered.
    h.advance(3 * HOUR);
    expect((await h.intent.send("/w", body, withdrawnShape, A)).kind).toBe("closed");
    expect(h.calls).toHaveLength(4);
    expect(h.intent.frozen?.key).toBe(h.calls[0]!.key);
  });

  it("an untrusted elapsed time closes the window: a wall clock that went back, or a paused monotonic clock with a long wall gap", async () => {
    const back = harness([{ kind: "uncertain" }]);
    await back.intent.send("/w", body, withdrawnShape, A);
    back.advance(-60_000, 10);
    expect((await back.intent.send("/w", body, withdrawnShape, A)).kind).toBe("closed");
    // Correcting the clock afterwards does not reopen it.
    back.advance(120_000, 10);
    expect((await back.intent.send("/w", body, withdrawnShape, A)).kind).toBe("closed");
    expect(back.calls).toHaveLength(1);
    const slept = harness([{ kind: "uncertain" }]);
    await slept.intent.send("/w", body, withdrawnShape, A);
    slept.advance(EDITORIAL_RETRY_WINDOW_MS, 5);
    expect((await slept.intent.send("/w", body, withdrawnShape, A)).kind).toBe("closed");
    expect(slept.calls).toHaveLength(1);
  });

  it("controls: a success inside the window releases the request; a first-attempt refusal is ordinary; a NEW intent after release gets a new key and a new window", async () => {
    const h = harness([{ kind: "uncertain" }, { kind: "ok", data: stored }, refusedAccess, { kind: "uncertain" }]);
    await h.intent.send("/w", body, withdrawnShape, A);
    h.advance(11 * HOUR);
    expect((await h.intent.send("/w", "{}", withdrawnShape, A)).kind).toBe("ok");
    expect(h.intent.frozen).toBeNull();
    expect((await h.intent.send("/w", body, withdrawnShape, A)).kind).toBe("refused");
    expect(h.intent.frozen).toBeNull();
    expect((await h.intent.send("/w", body, withdrawnShape, A)).kind).toBe("uncertain");
    h.advance(11 * HOUR);
    expect(h.intent.retryOpen).toBe(true);
    expect(h.calls).toHaveLength(4);
    expect(h.calls[3]!.key).not.toBe(h.calls[0]!.key);
  });
});

describe("import file size hint: never below the real bound", () => {
  it("the bound of almost 4 MiB reads « moins de 4 Mio » (not a floored 3 Mio)", () => {
    expect(importSizeHint(IMPORT_FILE_MAX_BYTES)).toBe("moins de 4 Mio");
    expect(IMPORT_FILE_MAX_BYTES).toBeGreaterThan(3 * 1024 * 1024);
    expect(IMPORT_FILE_MAX_BYTES).toBeLessThan(4 * 1024 * 1024);
  });
});
