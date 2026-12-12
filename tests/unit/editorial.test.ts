/**
 * Phase 3D.2 editorial backend, pure parts (no database): the feature gate, the capability
 * matrix, the strict contracts, the SQL-refusal mapping, the router, the FULL raster decode with
 * the accepted original image and its negative controls, the synthetic FICTIONAL month built
 * from the real sealed projection (coverage computed, never hard-coded), and static review aids
 * on the AUTHORED migrations 0017 / 0018 (lock order, fresh clock, ownership, grants). Nothing
 * here applies a migration or connects to PostgreSQL; the real-PG behaviour is in
 * tests/integration/editorial*.test.ts (prepared for Root's SQL gate, not run before it).
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { decideEditorialAction, decideStaffArea, EDITORIAL_ACTION_ROLES, roleCoversArea, STAFF_FUNCTIONS_AVAILABLE, type EditorialAction } from "@/server/authz/policy";
import { buildProjection } from "@/server/curriculum/build";
import { checkAsset, decodeBase64Strict, sniffRaster } from "@/server/editorial/assets";
import { EditorialConfigError, parseEditorialMode } from "@/server/editorial/config";
import { EDITORIAL_REFUSALS, editorialRefusal, EditorialRefusal } from "@/server/editorial/errors";
import { editorialPath, matchEditorialRoute } from "@/server/editorial/routes";
import { validate } from "@/server/http/request";
import { createPackageBody, decisionBody, findingBody, importRevisionBody, restorationBody, transitionBody, visibilityBody, withdrawalBody } from "@/shared/contracts/editorial";
import { lessonContent, validateLesson, type LessonContent, type SlotTag } from "@/shared/contracts/lesson";
import { fixtureAsset, syntheticLesson } from "../fixtures/editorial/package";

const ROOT = path.resolve(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(path.join(ROOT, p), "utf8");
const SHA = "a".repeat(64);
const asset = fixtureAsset();

describe("editorial feature gate (Root Q6 / Q12)", () => {
  const disposable = "postgres://teka_app:x@db:5432/teka_e2e_editorial_review";
  it("is disabled by default (absent, empty or off), whatever the environment", () => {
    for (const v of [undefined, "", "off"]) expect(parseEditorialMode({ TEKA_EDITORIAL_FEATURE: v, TEKA_ENV: "local", DATABASE_URL: "postgres://teka_app:x@db:5432/teka_dev" })).toBe("disabled");
  });
  it("fixture mode only with TEKA_ENV test/ci AND a strictly disposable database", () => {
    expect(parseEditorialMode({ TEKA_EDITORIAL_FEATURE: "fixture", TEKA_ENV: "test", DATABASE_URL: disposable })).toBe("fixture");
    expect(parseEditorialMode({ TEKA_EDITORIAL_FEATURE: "fixture", TEKA_ENV: "ci", DATABASE_URL: "postgres://teka_app:x@localhost:5432/teka_test_abcdef_1234" })).toBe("fixture");
    for (const env of [
      { TEKA_EDITORIAL_FEATURE: "fixture", TEKA_ENV: "local", DATABASE_URL: disposable },
      { TEKA_EDITORIAL_FEATURE: "fixture", TEKA_ENV: "production", DATABASE_URL: disposable },
      { TEKA_EDITORIAL_FEATURE: "fixture", TEKA_ENV: "test", DATABASE_URL: "postgres://teka_app:x@db:5432/teka_dev" },
      { TEKA_EDITORIAL_FEATURE: "fixture", TEKA_ENV: "test", DATABASE_URL: "postgres://teka_app:x@db:5432/teka_ci" },
      { TEKA_EDITORIAL_FEATURE: "fixture", TEKA_ENV: "test", DATABASE_URL: "postgres://teka_app:x@example.org:5432/teka_test_abcdef_1234" },
      { TEKA_EDITORIAL_FEATURE: "fixture", TEKA_ENV: "test" },
      { TEKA_EDITORIAL_FEATURE: "canonical", TEKA_ENV: "test", DATABASE_URL: disposable },
      { TEKA_EDITORIAL_FEATURE: "on", TEKA_ENV: "test", DATABASE_URL: disposable },
    ]) {
      expect(() => parseEditorialMode(env)).toThrow(EditorialConfigError);
    }
  });
});

describe("capabilities (deny by default; STAFF_FUNCTIONS_AVAILABLE untouched)", () => {
  const all = Object.keys(EDITORIAL_ACTION_ROLES) as EditorialAction[];
  it("keeps the global staff switch false and /admin, /pedagogie closed by decideStaffArea", () => {
    expect(STAFF_FUNCTIONS_AVAILABLE).toBe(false);
    const staff = (roles: ("superadmin" | "pedagogical_admin" | "editorial_owner")[]) =>
      ({ kind: "identity", identity: { userId: "u", email: "e", sessionId: "s", sessionExpiresAt: new Date(), assurance: "password_totp", lifetime: "staff_absolute", authenticatedAt: new Date(), staffRoles: roles, mfaEnrolled: true } }) as const;
    expect(decideStaffArea(staff(["pedagogical_admin"]), "pedagogie")).toEqual({ allow: false, status: 403, code: "staff_functions_unavailable" });
    expect(decideStaffArea(staff(["editorial_owner"]), "admin")).toEqual({ allow: false, status: 403, code: "forbidden" });
    expect(roleCoversArea("superadmin", "editorial_decision")).toBe(false);
  });
  it("no editorial role (parent, caregiver, household owner, Superadmin) may do anything", () => {
    for (const a of all) expect([a, decideEditorialAction([], a).allow]).toEqual([a, false]);
    for (const a of all) expect([a, decideEditorialAction(["superadmin"], a).allow]).toEqual([a, false]);
  });
  it("the pedagogical administrator never presents, decides, makes visible or restores (owner capability)", () => {
    for (const a of ["editorial:present", "editorial:decide", "editorial:make_visible", "editorial:restore"] as const) expect([a, decideEditorialAction(["pedagogical_admin"], a).allow]).toEqual([a, false]);
    for (const a of ["editorial:import", "editorial:create_package", "editorial:declare_gate", "editorial:withdraw", "editorial:finding"] as const)
      expect([a, decideEditorialAction(["pedagogical_admin"], a).allow]).toEqual([a, true]);
  });
  it("the editorial owner decides but never imports, creates a month or declares a QA gate", () => {
    for (const a of ["editorial:import", "editorial:create_package", "editorial:declare_gate", "editorial:transition"] as const) expect([a, decideEditorialAction(["editorial_owner"], a).allow]).toEqual([a, false]);
    for (const a of ["editorial:present", "editorial:decide", "editorial:make_visible", "editorial:restore", "editorial:withdraw", "editorial:request_changes"] as const)
      expect([a, decideEditorialAction(["editorial_owner"], a).allow]).toEqual([a, true]);
  });
});

describe("strict contracts", () => {
  it("refuse unknown fields everywhere, and never accept a client actor, role, proof or technical flag", () => {
    expect(createPackageBody.safeParse({ month: "2026-09", levels: ["PS", "GS"], role: "editorial_owner" }).success).toBe(false);
    expect(transitionBody.safeParse({ manifestSha256: SHA, action: "mark_ready_for_owner", technicalPass: true }).success).toBe(false);
    expect(decisionBody.safeParse({ manifestSha256: SHA, decision: "accepted", acceptedScope: null, visibility: "family_app", ownerWords: "[FICTIF] oui", stepUpId: "x" }).success).toBe(false);
    expect(importRevisionBody.safeParse({ expectedLatestRevisionNo: 0, lessons: [], assets: [] }).success).toBe(false);
    expect(createPackageBody.safeParse({ month: "2026-13", levels: ["PS"] }).success).toBe(false);
    expect(createPackageBody.safeParse({ month: "2026-09", levels: ["GS", "PS"] }).success).toBe(false);
  });
  it("decisions: an explicit choice; rejected is hidden; a subset lists lessons; the owner's words are kept VERBATIM and never empty", () => {
    const ok = decisionBody.safeParse({ manifestSha256: SHA, decision: "accepted", acceptedScope: null, visibility: "hidden", ownerWords: "  [FICTIF] J’accepte  " });
    expect(ok.success && ok.data.ownerWords).toBe("  [FICTIF] J’accepte  ");
    expect(decisionBody.safeParse({ manifestSha256: SHA, decision: "rejected", acceptedScope: null, visibility: "family_app", ownerWords: "non" }).success).toBe(false);
    expect(decisionBody.safeParse({ manifestSha256: SHA, decision: "accepted_subset", acceptedScope: null, visibility: "hidden", ownerWords: "oui" }).success).toBe(false);
    expect(decisionBody.safeParse({ manifestSha256: SHA, decision: "accepted", acceptedScope: [{ level: "PS", date: "2026-09-01" }], visibility: "hidden", ownerWords: "oui" }).success).toBe(false);
    expect(decisionBody.safeParse({ manifestSha256: SHA, decision: "accepted", acceptedScope: null, visibility: "hidden", ownerWords: "   " }).success).toBe(false);
    expect(visibilityBody.safeParse({ manifestSha256: SHA, ownerWords: "" }).success).toBe(false);
  });
  it("findings and withdrawals are scoped and bounded", () => {
    expect(findingBody.safeParse({ manifestSha256: SHA, severity: "blocking", category: "safety", level: "PS", date: null, body: "x" }).success).toBe(false);
    expect(findingBody.safeParse({ manifestSha256: SHA, severity: "blocking", category: "safety", activityIndex: 2, body: "x" }).success).toBe(false);
    expect(findingBody.safeParse({ manifestSha256: SHA, severity: "minor", category: "language", level: "GS", date: "2026-09-02", activityIndex: 2, body: "x" }).success).toBe(true);
    expect(withdrawalBody.safeParse({ manifestSha256: SHA, lessons: [], reason: "x" }).success).toBe(false);
    expect(withdrawalBody.safeParse({ manifestSha256: SHA, lessons: null, reason: "" }).success).toBe(false);
  });

  // D2-EDITORIAL-IMPOSSIBLE-CALENDAR-DATE: a regex-shaped day reached `::date` in SQL (22008 -> 500).
  const IMPOSSIBLE = ["2026-09-31", "2026-02-29", "2027-02-29", "2026-13-01", "2026-00-10", "2026-09-00", "0000-01-01"];
  const REAL = ["2026-09-30", "2028-02-29", "2026-09-01", "2027-07-02"];
  const dated = (date: string) =>
    [
      ["finding", findingBody, { manifestSha256: SHA, severity: "minor", category: "other", level: "PS", date, body: "[FICTIF] x" }],
      ["decision subset", decisionBody, { manifestSha256: SHA, decision: "accepted_subset", acceptedScope: [{ level: "PS", date }], visibility: "hidden", ownerWords: "[FICTIF] oui" }],
      ["withdrawal", withdrawalBody, { manifestSha256: SHA, lessons: [{ level: "GS", date }], reason: "[FICTIF] retrait" }],
      ["restoration", restorationBody, { manifestSha256: SHA, lessons: [{ level: "PS", date }] }],
    ] as const;

  it("every editorial date-bearing body refuses an impossible calendar day (invalid_date) and accepts real days, the 2028 leap day included", () => {
    for (const date of IMPOSSIBLE) {
      for (const [what, schema, body] of dated(date)) {
        const r = schema.safeParse(body);
        expect([what, date, r.success, r.success ? [] : r.error.issues.map((i) => i.message)]).toEqual([what, date, false, expect.arrayContaining(["invalid_date"])]);
      }
    }
    for (const date of REAL) for (const [what, schema, body] of dated(date)) expect([what, date, schema.safeParse(body).success]).toEqual([what, date, true]);
    // Unscoped finding and whole-revision withdrawal / restoration: no date, unchanged.
    expect(findingBody.safeParse({ manifestSha256: SHA, severity: "minor", category: "other", body: "[FICTIF] x" }).success).toBe(true);
    expect(withdrawalBody.safeParse({ manifestSha256: SHA, lessons: null, reason: "[FICTIF] retrait" }).success).toBe(true);
    expect(restorationBody.safeParse({ manifestSha256: SHA, lessons: null }).success).toBe(true);
  });

  it("the refusal is a safe French 422 problem: validation_failed, per-field invalid_date, the submitted value never echoed", async () => {
    const r = validate(findingBody, { manifestSha256: SHA, severity: "blocking", category: "safety", level: "PS", date: "2026-09-31", body: "[FICTIF] Remarque" }, "req_test");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.response.status).toBe(422);
    const text = await r.response.text();
    expect(JSON.parse(text)).toMatchObject({ status: 422, code: "validation_failed", title: "Données invalides", errors: [{ field: "date", code: "invalid_date" }] });
    for (const leak of ["2026-09-31", "22008", "date/time field", "Remarque", SHA]) expect([leak, text.includes(leak)]).toEqual([leak, false]);
    const w = validate(withdrawalBody, { manifestSha256: SHA, lessons: [{ level: "PS", date: "2026-09-03" }, { level: "PS", date: "2027-02-29" }], reason: "[FICTIF] r" });
    expect(w.ok ? null : await w.response.json()).toMatchObject({ code: "validation_failed", errors: [{ field: "lessons.1.date", code: "invalid_date" }] });
  });

  it("the import boundary refuses a lesson on an impossible day before any SQL cast; the accepted 3C lesson contract itself is unchanged", () => {
    const tags = (level: "PS" | "GS"): SlotTag[] => [{ kind: "focus", competencyId: `TK-${level}-LAN-ORA-01`, readinessCheck: false }];
    const good = syntheticLesson("PS", "2026-09-30", tags("PS"));
    expect(lessonContent.safeParse(good).success).toBe(true);
    const bad: LessonContent = { ...good, date: "2026-09-31", lessonId: "TK-LSN-PS-2026-09-31" };
    expect(lessonContent.safeParse(bad).success).toBe(true); // 3C shape check only (not modified)
    const r = importRevisionBody.safeParse({ expectedLatestRevisionNo: 0, lessons: [good, bad], assets: [] });
    expect(r.success ? [] : r.error.issues.map((i) => [i.path.join("."), i.message])).toEqual([["lessons.1.date", "invalid_date"]]);
    expect(importRevisionBody.safeParse({ expectedLatestRevisionNo: 0, lessons: [good], assets: [] }).success).toBe(true);
    // Contract level only (a real leap day is accepted; slots and the academic year are SQL's checks).
    const leap = syntheticLesson("GS", "2028-02-29", tags("GS"));
    expect(importRevisionBody.safeParse({ expectedLatestRevisionNo: 0, lessons: [leap], assets: [] }).success).toBe(true);
  });
});

describe("refusal mapping (no SQL text ever echoed)", () => {
  it("maps every authoritative refusal reason to a defined problem code and keeps unknown errors 500", () => {
    expect(editorialRefusal({ code: "TKE01", constraint: "editorial_step_up_required" })).toEqual([403, "step_up_required"]);
    expect(editorialRefusal({ code: "TKE01", constraint: "editorial_forbidden" })).toEqual([403, "forbidden"]);
    expect(editorialRefusal({ code: "TKE01", constraint: "editorial_canonical_import_refused" })).toEqual([403, "canonical_import_refused"]);
    expect(editorialRefusal({ cause: { code: "23505", constraint: "editorial_workflow_event_state_key" } })).toEqual([409, "editorial_state_conflict"]);
    expect(editorialRefusal({ code: "TKE01", constraint: "something_else" })).toBeNull();
    expect(editorialRefusal({ code: "23514", constraint: "editorial_forbidden" })).toBeNull();
    expect(editorialRefusal(new Error("boom"))).toBeNull();
    expect(editorialRefusal(new EditorialRefusal(422, "asset_invalid"))).toEqual([422, "asset_invalid"]);
    // 29 reasons of Phase 3D + the 4 of Phase 3E migration 0022 (each mapped explicitly below).
    expect(Object.keys(EDITORIAL_REFUSALS).length).toBe(33);
    expect(editorialRefusal({ code: "TKE01", constraint: "editorial_resolution_revision_required" })).toEqual([422, "resolution_revision_required"]);
    expect(editorialRefusal({ code: "TKE01", constraint: "editorial_scope_closed" })).toEqual([403, "staff_functions_unavailable"]);
    expect(editorialRefusal({ code: "TKE01", constraint: "editorial_rehearsal_label_required" })).toEqual([422, "rehearsal_label_required"]);
    expect(editorialRefusal({ code: "TKE01", constraint: "editorial_reserved_marker" })).toEqual([422, "reserved_marker"]);
    expect(editorialRefusal({ code: "TKE01", constraint: "editorial_attribution_required" })).toEqual([422, "attribution_required"]);
  });
  it("every refusal raised by migrations 0018 / 0019 (and, since Phase 3E, 0022) is mapped", () => {
    const sql =
      read("src/server/db/migrations/0018_editorial_roles_and_functions.sql") +
      read("src/server/db/migrations/0019_editorial_withdraw_record_variable.sql") +
      read("src/server/db/migrations/0022_editorial_canonical_readiness.sql");
    const raised = new Set([...sql.matchAll(/teka_editorial_refuse\('([a-z_]+)'\)/g)].map((m) => m[1]!));
    const indirect = new Set(["editorial_unauthenticated", "editorial_mfa_required", "editorial_session_expired", "editorial_forbidden"]);
    for (const r of [...raised, ...indirect]) expect([r, r in EDITORIAL_REFUSALS]).toEqual([r, true]);
  });
});

describe("router", () => {
  it("matches only the reviewed paths, with canonical ids", () => {
    expect(editorialPath("http://localhost:3000/api/v1/editorial/packages/")).toBe("/packages");
    expect(editorialPath("http://localhost:3000/api/v1/editorialx")).toBeNull();
    expect(matchEditorialRoute("POST", "/packages/TK-PKG-2026-09-FICTIF/revisions")?.params).toEqual({ packageId: "TK-PKG-2026-09-FICTIF" });
    expect(matchEditorialRoute("GET", "/revisions/0b3a6c1e-5f8a-4c3e-9d7a-2b1c3d4e5f60/lessons/PS/2026-09-01")?.params).toMatchObject({ level: "PS", date: "2026-09-01" });
    expect(matchEditorialRoute("POST", "/presentations/0b3a6c1e-5f8a-4c3e-9d7a-2b1c3d4e5f60/decision")?.def.action).toBe("editorial:decide");
    expect(matchEditorialRoute("GET", "/revisions/not-a-uuid")).toBeNull();
    expect(matchEditorialRoute("DELETE", "/packages")).toBeNull();
    expect(matchEditorialRoute("GET", `/media/${SHA}`)?.def.action).toBe("editorial:read");
    expect(matchEditorialRoute("GET", "/media/../../etc/passwd")).toBeNull();
  });
  it("a lesson path names a real calendar day: impossible days match no route (404), real ones (leap day included) do", () => {
    const lesson = (d: string) => matchEditorialRoute("GET", `/revisions/0b3a6c1e-5f8a-4c3e-9d7a-2b1c3d4e5f60/lessons/GS/${d}`);
    for (const d of ["2026-09-31", "2026-02-29", "2026-13-01", "0000-01-01"]) expect([d, lesson(d)]).toEqual([d, null]);
    for (const d of ["2026-09-30", "2028-02-29"]) expect([d, lesson(d)?.params.date]).toEqual([d, d]);
  });
});

describe("raster assets: magic bytes, hash of the ACTUAL bytes, FULL decode (sharp 0.35.5)", () => {
  it("accepts the accepted original image: dimensions come from the decoder", async () => {
    const r = await checkAsset(asset);
    expect(r.ok).toBe(true);
    if (r.ok) {
      const m = await sharp(asset.bytes).metadata();
      expect([r.width, r.height]).toEqual([m.width, m.height]);
      expect(r.bytes.length).toBe(asset.bytes.length);
    }
    expect(asset.bytes.length).toBeLessThanOrEqual(512 * 1024);
  });
  it("accepts single-frame PNG and JPEG generated here", async () => {
    for (const [type, buf] of [
      ["image/png", await sharp({ create: { width: 8, height: 6, channels: 3, background: "#123456" } }).png().toBuffer()],
      ["image/jpeg", await sharp({ create: { width: 8, height: 6, channels: 3, background: "#654321" } }).jpeg().toBuffer()],
    ] as const) {
      const r = await checkAsset({ ...asset, mediaType: type, bytesBase64: buf.toString("base64"), mediaSha256: createHash("sha256").update(buf).digest("hex") });
      expect([type, r.ok && [r.width, r.height]]).toEqual([type, [8, 6]]);
    }
  });
  const variant = (bytes: Buffer, type = asset.mediaType) => ({ ...asset, mediaType: type, bytesBase64: bytes.toString("base64"), mediaSha256: createHash("sha256").update(bytes).digest("hex") });
  it("refuses a truncated image (metadata alone is never enough)", async () => {
    const r = await checkAsset(variant(asset.bytes.subarray(0, Math.floor(asset.bytes.length / 2))));
    expect(r).toMatchObject({ ok: false, code: "asset_invalid" });
    const header = await checkAsset(variant(asset.bytes.subarray(0, 64)));
    expect(header).toMatchObject({ ok: false, code: "asset_invalid" });
  });
  it("refuses SVG / script / other formats before any decoder, and a type mismatch", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    for (const t of ["image/png", "image/webp", "image/jpeg"] as const) expect(await checkAsset(variant(svg, t))).toMatchObject({ ok: false, reason: "type" });
    const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: "#000" } }).png().toBuffer();
    expect(await checkAsset(variant(png, "image/webp"))).toMatchObject({ ok: false, reason: "type" });
    const gif = Buffer.from("GIF89a\x01\x00\x01\x00\x00\x00\x00;", "latin1");
    expect(sniffRaster(gif)).toBeNull();
  });
  it("refuses an animated (multi-frame) WebP", async () => {
    const frame = (c: string) => sharp({ create: { width: 4, height: 4, channels: 3, background: c } }).png().toBuffer();
    const animated = await sharp([await frame("#ff0000"), await frame("#00ff00")], { join: { animated: true } }).webp().toBuffer();
    expect((await sharp(animated, { animated: true }).metadata()).pages).toBe(2);
    expect(await checkAsset(variant(animated))).toMatchObject({ ok: false, code: "asset_invalid" });
  });
  it("refuses a hash that is not the bytes', more than 512 KiB, non-canonical base64 and oversized dimensions", async () => {
    expect(await checkAsset({ ...asset, mediaSha256: SHA })).toMatchObject({ ok: false, reason: "sha256" });
    const big = Buffer.concat([asset.bytes, Buffer.alloc(512 * 1024)]);
    expect(await checkAsset(variant(big))).toMatchObject({ ok: false, code: "asset_too_large" });
    expect(decodeBase64Strict("QQ")).toBeNull();
    expect(decodeBase64Strict("QR==")).toBeNull(); // non-canonical padding bits
    expect(decodeBase64Strict("QQ==")?.toString()).toBe("A");
    const wide = await sharp({ create: { width: 2049, height: 1, channels: 3, background: "#000" } }).png().toBuffer();
    expect(await checkAsset(variant(wide, "image/png"))).toMatchObject({ ok: false, reason: "dimensions" });
  });
});

describe("the synthetic FICTIONAL September package (from the sealed projection)", () => {
  const p = buildProjection({ competencies: read("docs/pedagogy/competencies.json"), calendar: read("docs/pedagogy/calendar_2026_2027.csv"), matrix: read("docs/pedagogy/COVERAGE_MATRIX_2026_2027.csv") });
  const slots = p.lessonSlot.filter((s) => s.month === "2026-09");
  const tags = (level: string, date: string): SlotTag[] =>
    p.lessonSlotTag.filter((t) => t.level === level && t.date === date).map((t) => ({ kind: t.kind, competencyId: t.competency_id, readinessCheck: t.readiness_check }));
  it("September 2026 is the FIRST month with eligible slots and has 22 PS + 22 GS dates (computed, not hard-coded in the product)", () => {
    expect([...new Set(p.lessonSlot.map((s) => s.month))].sort()[0]).toBe("2026-09");
    expect(slots.filter((s) => s.level === "PS").length).toBe(22);
    expect(slots.filter((s) => s.level === "GS").length).toBe(22);
  });
  const FIXTURE_MODE = { fixtureConsolidationFallback: true } as const;
  const consolidationSlots = ["GS:2026-09-01", "GS:2026-09-02", "PS:2026-09-21", "PS:2026-09-23", "PS:2026-09-28", "PS:2026-09-30"];
  it("every generated lesson satisfies the strict contract and the exact matrix of its slot, labelled [FICTIF] (fixture mode)", () => {
    for (const s of slots) {
      const l = syntheticLesson(s.level, s.date, tags(s.level, s.date), { illustrations: [{ mediaSha256: asset.mediaSha256, activityIndex: 1 }] });
      expect([s.level, s.date, lessonContent.safeParse(l).success]).toEqual([s.level, s.date, true]);
      expect([s.level, s.date, validateLesson(l, tags(s.level, s.date), FIXTURE_MODE)]).toEqual([s.level, s.date, []]);
      expect(l.title.startsWith("[FICTIF] ")).toBe(true);
    }
    const body = { expectedLatestRevisionNo: 0, lessons: slots.map((s) => syntheticLesson(s.level, s.date, tags(s.level, s.date))), assets: [] };
    expect(importRevisionBody.safeParse(body).success).toBe(true);
  });
  it("D2-F1 (Root decision D2-CONSOLIDATION-CANONICAL-SCOPE): 19 review-only slots, 6 in September; the default validator stays STRICT on them, fictional content included", () => {
    const consolidation = slots.filter((s) => tags(s.level, s.date).every((t) => t.kind === "review")).map((s) => `${s.level}:${s.date}`);
    expect(consolidation.sort()).toEqual(consolidationSlots);
    expect(p.lessonSlot.filter((s) => tags(s.level, s.date).every((t) => t.kind === "review")).length).toBe(19);
    // Without the explicit fixture option (the default, as for real content): exactly those 6 lessons are refused, and only for that rule.
    const refusedByDefault = slots.filter((s) => validateLesson(syntheticLesson(s.level, s.date, tags(s.level, s.date)), tags(s.level, s.date)).length > 0);
    expect(refusedByDefault.map((s) => `${s.level}:${s.date}`).sort()).toEqual(consolidationSlots);
    for (const s of refusedByDefault) expect(validateLesson(syntheticLesson(s.level, s.date, tags(s.level, s.date)), tags(s.level, s.date))).toEqual(["observation_not_planned"]);
  });
  it("D2-F1: CANONICAL content never gets the fallback, even with the fixture option (pure validator only; nothing is inserted anywhere)", () => {
    const [level, date] = ["PS", "2026-09-21"] as const;
    const fictional = syntheticLesson(level, date, tags(level, date));
    const { fixtureNotice: _notice, ...rest } = fictional;
    void _notice;
    const canonical: LessonContent = { ...rest, contentOrigin: "canonical", title: "Leçon de consolidation" };
    expect(lessonContent.safeParse(canonical).success).toBe(true);
    expect(validateLesson(canonical, tags(level, date))).toEqual(["observation_not_planned"]);
    expect(validateLesson(canonical, tags(level, date), FIXTURE_MODE)).toEqual(["observation_not_planned"]);
    expect(validateLesson(fictional, tags(level, date), FIXTURE_MODE)).toEqual([]);
  });
  it("D2-F1: on a slot WITH a focus or an observe id, observing a review id stays an issue in every mode (accepted rule unchanged)", () => {
    const normal = slots.find((s) => s.level === "PS" && tags("PS", s.date).some((t) => t.kind === "review") && tags("PS", s.date).some((t) => t.kind !== "review"))!;
    const l = syntheticLesson("PS", normal.date, tags("PS", normal.date));
    expect(validateLesson(l, tags("PS", normal.date))).toEqual([]);
    const reviewId = tags("PS", normal.date).find((t) => t.kind === "review")!.competencyId;
    l.observation = [{ competencyId: reviewId, watchFor: "[FICTIF] x", evidenceScope: "home" }];
    expect(validateLesson(l, tags("PS", normal.date))).toContain("observation_not_planned");
    expect(validateLesson(l, tags("PS", normal.date), FIXTURE_MODE)).toContain("observation_not_planned");
  });
  it("D2-F1: the SQL mirror applies the fallback only to fictional content in a disposable database; since Phase 3E A2 the service no longer passes the option: it selects teka-lesson-rules/2 explicitly", () => {
    const issues = /CREATE FUNCTION public\.teka_editorial_lesson_issues\([\s\S]*?\$\$([\s\S]*?)\$\$;/.exec(read("src/server/db/migrations/0018_editorial_roles_and_functions.sql"))![1]!.replace(/\s+/g, " ");
    expect(issues).toContain(
      "CASE WHEN c->>'contentOrigin' = 'fictional_fixture' AND public.teka_is_disposable_database() AND cardinality(tags) > 0 AND NOT EXISTS (SELECT 1 FROM pg_catalog.unnest(tags) x WHERE x NOT LIKE 'review:%') THEN review ELSE observe || focus END",
    );
    // Phase 3D.2 wiring (until E1): { fixtureConsolidationFallback: editorialMode() === "fixture" }. Phase 3E A2: rules/2 for every new import
    // (pinned in tests/unit/lesson-rules.test.ts); the frozen 0018 fallback above stays the historical rules/1 control.
    expect(read("src/server/editorial/service.ts")).not.toContain("fixtureConsolidationFallback");
    expect(read("src/server/editorial/service.ts")).toContain("{ rules: LESSON_RULES_CONSOLIDATION }");
    expect(read("tests/fixtures/learning/seed.ts")).not.toContain("fixtureConsolidationFallback");
  });

  it("illustrations: an unknown activity or a duplicate is an issue", () => {
    const s = slots.find((x) => x.level === "GS")!;
    const l = syntheticLesson("GS", s.date, tags("GS", s.date), { illustrations: [{ mediaSha256: SHA, activityIndex: 4 }] });
    expect(validateLesson(l, tags("GS", s.date))).toContain("illustrations");
    const d = syntheticLesson("GS", s.date, tags("GS", s.date), { illustrations: [{ mediaSha256: SHA, activityIndex: null }, { mediaSha256: SHA, activityIndex: null }] });
    expect(validateLesson(d, tags("GS", s.date))).toContain("illustrations");
  });
});

describe("authored migrations 0017 / 0018 (static review aids; NOT applied by this suite)", () => {
  const sql0018 = read("src/server/db/migrations/0018_editorial_roles_and_functions.sql");
  const code = sql0018
    .split("\n")
    .filter((l) => !l.trimStart().startsWith("--"))
    .join("\n");
  const fns = [...code.matchAll(/CREATE (?:OR REPLACE )?FUNCTION public\.([a-z_]+)\(([\s\S]*?)\$\$([\s\S]*?)\$\$;/g)].map((m) => ({ name: m[1]!, head: m[2]!, body: m[3]! }));
  const definers = fns.filter((f) => /SECURITY DEFINER/.test(f.head));
  const SENSITIVE = ["teka_editorial_decide", "teka_editorial_make_visible", "teka_editorial_withdraw", "teka_editorial_restore"];

  it("every function pins search_path; the thirteen definers are handed to teka_editor; nothing grants a write to teka_app", () => {
    expect(fns.length).toBeGreaterThan(40);
    for (const f of fns) expect([f.name, /SET search_path = pg_catalog, pg_temp/.test(f.head)]).toEqual([f.name, true]);
    expect(definers.map((f) => f.name).sort()).toEqual(
      [
        "teka_editorial_roles",
        "teka_editorial_authorize",
        "teka_editorial_create_package",
        "teka_editorial_import_revision",
        "teka_editorial_transition",
        "teka_editorial_record_finding",
        "teka_editorial_resolve_finding",
        "teka_editorial_declare_gate",
        "teka_editorial_present",
        "teka_editorial_decide",
        "teka_editorial_make_visible",
        "teka_editorial_withdraw",
        "teka_editorial_restore",
      ].sort(),
    );
    for (const f of definers) expect([f.name, new RegExp(`ALTER FUNCTION public\\.${f.name}\\([^)]*\\) OWNER TO teka_editor;`).test(code)]).toEqual([f.name, true]);
    // Statements only (string literals such as the self-check messages blanked).
    const bare = code.replace(/'[^']*'/g, "''");
    expect(bare).not.toMatch(/GRANT[^;]*\b(INSERT|UPDATE|DELETE|TRUNCATE|ALL)\b[^;]*TO teka_app/i);
    expect(bare).not.toMatch(/GRANT[^;]*\b(DELETE|TRUNCATE|ALL)\b[^;]*TO teka_editor/i);
    expect(bare).not.toMatch(/\bBYPASSRLS\b|CREATE ROLE|ALTER ROLE/);
  });

  it("decides time on a FRESH clock only: no statement_timestamp / now() / transaction clock in any executable line", () => {
    expect(code).not.toMatch(/statement_timestamp\(\)|\bnow\(\)|current_timestamp|transaction_timestamp/i);
    expect(code).toContain("a_now := pg_catalog.clock_timestamp();");
  });

  it("ONE lock order in every definer: adult -> session (+ proof) -> one editorial key [-> media keys] -> fresh actor; proof only for the four sensitive operations", () => {
    const entryPoints = definers.filter((x) => x.name !== "teka_editorial_roles" && x.name !== "teka_editorial_authorize");
    expect(entryPoints).toHaveLength(11);
    for (const f of entryPoints) {
      const lockActor = f.body.indexOf("teka_editorial_lock_actor(");
      const lockKey = f.body.indexOf("teka_editorial_lock_key(");
      const actor = f.body.indexOf("FROM public.teka_editorial_actor(");
      const firstWrite = f.body.search(/INSERT INTO|UPDATE public\.|teka_editorial_publish\(/);
      expect([f.name, lockActor > -1, lockActor < lockKey, lockKey < actor, firstWrite === -1 || actor < firstWrite]).toEqual([f.name, true, true, true, true]);
      expect([f.name, f.body.split("teka_editorial_lock_key(").length - 1]).toEqual([f.name, 1]);
      // Only the import takes media keys: after its package key, before the fresh actor.
      const media = f.body.indexOf("teka_editorial_lock_media(");
      expect([f.name, f.name === "teka_editorial_import_revision" ? lockKey < media && media < actor : media === -1]).toEqual([f.name, true]);
      const proof = SENSITIVE.includes(f.name);
      expect([f.name, f.body.includes(`teka_editorial_lock_actor(${proof})`), new RegExp(`teka_editorial_actor\\((ARRAY\\[[^\\]]*\\]|roles), ${proof}\\)`).test(f.body)]).toEqual([f.name, true, true]);
    }
    // The adult row (the 3B per-adult lock L2, FOR NO KEY UPDATE as lockAdult) BEFORE its session
    // row, the session row before its proofs (the 3B cascade order), no clock in any of them.
    const lock = fns.find((f) => f.name === "teka_editorial_lock_actor")!.body;
    expect(lock).toContain("PERFORM 1 FROM public.auth_user u WHERE u.id = c.o_user FOR NO KEY UPDATE;");
    expect(read("src/server/auth/adult-lock.ts")).toContain("for no key update of u");
    expect(lock.indexOf("FROM public.auth_user u")).toBeLessThan(lock.indexOf("FROM public.auth_session s"));
    expect(lock.indexOf("FROM public.auth_session s")).toBeLessThan(lock.indexOf("FROM public.auth_step_up p"));
    expect(lock).not.toMatch(/clock_timestamp/);
    // Media keys: distinct well-formed hashes, ascending byte order, through the one key helper.
    const media = fns.find((f) => f.name === "teka_editorial_lock_media")!.body.replace(/\s+/g, " ");
    expect(media).toContain(`SELECT DISTINCT e->>'mediaSha256' COLLATE "C" AS sha`);
    expect(media).toContain("ORDER BY 1 LOOP PERFORM public.teka_editorial_lock_key('media:' || m);");
    // Only the decision and visibility choices name the editorial owner alone.
    for (const n of ["teka_editorial_decide", "teka_editorial_make_visible", "teka_editorial_restore", "teka_editorial_present"]) {
      expect([n, /teka_editorial_actor\(ARRAY\['editorial_owner'\]/.test(definers.find((f) => f.name === n)!.body)]).toEqual([n, true]);
    }
    expect(/teka_editorial_actor\(ARRAY\['pedagogical_admin'\]/.test(definers.find((f) => f.name === "teka_editorial_import_revision")!.body)).toBe(true);
  });

  it("D2-IDEMPOTENT-REPLAY-FRESH-AUTH: SQL re-authorises AFTER the idempotency wait and BEFORE the stored answer; no proof, no key, no write", () => {
    const auth = definers.find((f) => f.name === "teka_editorial_authorize")!.body;
    expect(auth.indexOf("teka_editorial_lock_actor(false)")).toBeGreaterThan(-1);
    expect(auth.indexOf("teka_editorial_lock_actor(false)")).toBeLessThan(auth.indexOf("FROM public.teka_editorial_actor(roles, false)"));
    expect(auth).toContain("public.teka_editorial_operation_roles(p_operation, p_action)");
    expect(auth).not.toMatch(/INSERT INTO|UPDATE public\.|teka_editorial_lock_key\(|teka_editorial_lock_actor\(true\)|, true\)/);
    const svc = read("src/server/editorial/service.ts");
    const mutate = svc.slice(svc.indexOf("export async function mutate("), svc.indexOf("async function callJson("));
    const wait = mutate.indexOf("pg_advisory_xact_lock(");
    const authorize = mutate.indexOf("public.teka_editorial_authorize(${m.operation}, ${m.action ?? null})");
    const replay = mutate.indexOf("findLiveRecord(");
    const call = mutate.indexOf("m.call()");
    expect([wait > -1, wait < authorize, authorize < replay, replay < call]).toEqual([true, true, true, true]);
    // The transition passes its action (its capability differs per action).
    expect(svc).toMatch(/operation: "editorial\.revision\.transition",\s+action: b\.action,/);
  });

  it("ONE capability map: SQL's operation map = each entry point's roles = the service's operation names = the application's pre-check", () => {
    const map = fns.find((f) => f.name === "teka_editorial_operation_roles")!.body;
    const rolesOf = (s: string) => [...s.matchAll(/'(pedagogical_admin|editorial_owner)'/g)].map((m) => m[1]!).sort();
    const mapped = (op: string) => rolesOf(new RegExp(`WHEN p_operation = '${op.replace(/\./g, "\\.")}' THEN (ARRAY\\[[^\\]]*\\])`).exec(map)![1]!);
    const transition = (a: string) => rolesOf(new RegExp(`WHEN '${a}' THEN (ARRAY\\[[^\\]]*\\])`).exec(map)![1]!);
    const literal = (fn: string) => rolesOf(/FROM public\.teka_editorial_actor\((ARRAY\[[^\]]*\])/.exec(definers.find((f) => f.name === fn)!.body)![1]!);
    const svc = read("src/server/editorial/service.ts");
    const table: [string, string, EditorialAction][] = [
      ["editorial.package.create", "teka_editorial_create_package", "editorial:create_package"],
      ["editorial.revision.import", "teka_editorial_import_revision", "editorial:import"],
      ["editorial.finding.record", "teka_editorial_record_finding", "editorial:finding"],
      ["editorial.finding.resolve", "teka_editorial_resolve_finding", "editorial:finding"],
      ["editorial.gate.declare", "teka_editorial_declare_gate", "editorial:declare_gate"],
      ["editorial.revision.present", "teka_editorial_present", "editorial:present"],
      ["editorial.revision.decide", "teka_editorial_decide", "editorial:decide"],
      ["editorial.revision.make_visible", "teka_editorial_make_visible", "editorial:make_visible"],
      ["editorial.revision.withdraw", "teka_editorial_withdraw", "editorial:withdraw"],
      ["editorial.revision.restore", "teka_editorial_restore", "editorial:restore"],
    ];
    for (const [op, fn, action] of table) {
      expect([op, mapped(op), literal(fn), [...EDITORIAL_ACTION_ROLES[action]].sort(), svc.includes(`operation: "${op}"`)]).toEqual([op, literal(fn), mapped(op), mapped(op), true]);
    }
    expect([transition("submit_for_review"), transition("mark_ready_for_owner")]).toEqual([[...EDITORIAL_ACTION_ROLES["editorial:transition"]].sort(), [...EDITORIAL_ACTION_ROLES["editorial:transition"]].sort()]);
    expect(transition("request_changes")).toEqual([...EDITORIAL_ACTION_ROLES["editorial:request_changes"]].sort());
    expect(definers.find((f) => f.name === "teka_editorial_transition")!.body).toContain("public.teka_editorial_operation_roles('editorial.revision.transition', p_action)");
    // 10 operations + the transition: every mutation of the service is in the map.
    expect([...svc.matchAll(/operation: "(editorial\.[a-z_.]+)"/g)].length).toBe(11);
  });

  it("D2-BLOCKING-FINDING-LINEAGE: readiness, change requests, the owner summary and staleness use the package lineage; a superseded finding is 'resolved' only with its correcting revision", () => {
    const body = (n: string) => definers.find((f) => f.name === n)!.body.replace(/\s+/g, " ");
    const lineage = fns.find((f) => f.name === "teka_editorial_lineage_findings")!.body.replace(/\s+/g, " ");
    expect(lineage).toContain("JOIN public.package_revision fr ON fr.package_id = r.package_id AND fr.revision_no <= r.revision_no");
    expect(lineage).toContain("WHERE x.finding_id = f.id AND (b.id IS NULL OR b.revision_no <= r.revision_no)");
    const transition = body("teka_editorial_transition");
    expect(transition).toContain("FROM public.teka_editorial_lineage_findings(p_rev) l WHERE l.severity = 'blocking' AND l.is_open");
    expect(transition).toContain("FROM public.teka_editorial_lineage_findings(p_rev) l WHERE l.is_open");
    expect(transition).not.toContain("FROM public.editorial_finding f WHERE f.package_revision_id = p_rev");
    const present = body("teka_editorial_present");
    expect(present).toContain("'lineageFindings', evidence->'findings'");
    expect(present).toContain("'reviewEvidenceSha256', public.teka_jsonb_sha256(evidence)");
    expect(present).toContain("FROM public.teka_editorial_lineage_findings(p_rev) l");
    const decide = body("teka_editorial_decide");
    expect(decide).toContain("pres.summary->>'reviewEvidenceSha256' IS DISTINCT FROM public.teka_jsonb_sha256(public.teka_editorial_review_evidence(pres.package_revision_id))");
    expect(decide).toContain("IF p_decision <> 'rejected' AND EXISTS (SELECT 1 FROM public.teka_editorial_lineage_findings(pres.package_revision_id) l WHERE l.severity = 'blocking' AND l.is_open)");
    expect(body("teka_editorial_resolve_finding")).toContain("PERFORM public.teka_editorial_refuse('editorial_resolution_revision_required')");
    // The detail read mirrors the lineage for teka_app (which cannot call the internal helper).
    expect(read("src/server/editorial/service.ts")).toContain("join package_revision fr on fr.package_id = r.package_id and fr.revision_no <= r.revision_no");
  });

  it("D2-QA-METHOD-DOMAIN: the method is exactly computed / declared in the schema, the generated 0017 DDL and the 0018 guard", () => {
    const sql0017 = read("src/server/db/migrations/0017_editorial_workflow.sql");
    expect(sql0017).toContain(`CONSTRAINT "editorial_qa_gate_method_check" CHECK ("method" in ('computed', 'declared')),`);
    const guard = fns.find((f) => f.name === "teka_editorial_qa_gate_guard")!.body.replace(/\s+/g, " ");
    expect(guard).toContain("ELSIF NEW.method = 'declared' THEN");
    expect(guard).toContain("ELSE RAISE EXCEPTION 'a QA gate method is computed or declared' USING ERRCODE = '23514', CONSTRAINT = 'editorial_qa_gate_method_check';");
  });

  it("D2-EDITORIAL-ACTOR-FK-LOCK-ORDER grants: auth_user gains ONLY the lock-only UPDATE (updated_at); the self-check pins every UPDATE column", () => {
    const grants = [...code.matchAll(/GRANT [^;]*ON public\.auth_user TO teka_editor;/g)].map((m) => m[0]);
    expect(grants.sort()).toEqual(["GRANT SELECT (id, status, email_verified) ON public.auth_user TO teka_editor;", "GRANT UPDATE (updated_at) ON public.auth_user TO teka_editor;"]);
    expect(code.replace(/\s+/g, " ")).toContain(
      "IS DISTINCT FROM ARRAY['auth_session.teka_last_activity_at', 'auth_step_up.consumed_at', 'auth_user.updated_at', 'published_lesson.content_origin', 'published_lesson.lesson_revision_id', 'published_lesson.owner_decision_id', 'published_lesson.package_revision_id', 'published_lesson.published_at']",
    );
    expect(code).toContain("IF bad <> 13 OR");
  });

  it("canonical imports are refused in Phase 3D; an owner acceptance needs its attestation at commit", () => {
    for (const n of ["teka_editorial_import_revision", "teka_editorial_create_package"]) {
      expect([n, definers.find((f) => f.name === n)!.body.includes("teka_editorial_refuse('editorial_canonical_import_refused')")]).toEqual([n, true]);
    }
    expect(code).toContain("CREATE CONSTRAINT TRIGGER owner_decision_attested_at_commit AFTER INSERT ON public.owner_decision");
  });

  it("the availability helper delta is exactly the effective visibility and the withdrawal state", () => {
    const helper = fns.find((f) => f.name === "teka_lesson_revision_is_publishable")!.body.replace(/\s+/g, " ");
    const original = read("src/server/db/migrations/0012_learning_rls_and_invariants.sql");
    const before = /CREATE FUNCTION public\.teka_lesson_revision_is_publishable\(rev uuid\)[\s\S]*?\$\$([\s\S]*?)\$\$;/.exec(original)![1]!.replace(/\s+/g, " ");
    // Every 0012 condition other than the decision's own visibility is kept verbatim.
    const kept = [
      "FROM public.lesson_revision l JOIN public.package_revision pr ON pr.id = l.package_revision_id JOIN public.owner_decision d ON d.package_revision_id = pr.id JOIN public.curriculum_revision cr ON cr.id = l.curriculum_revision_id AND cr.sealed WHERE l.id = rev",
      "AND d.bound_manifest_sha256 = pr.manifest_sha256",
      "AND (d.decision = 'accepted' OR (d.decision = 'accepted_subset' AND EXISTS ( SELECT 1 FROM pg_catalog.jsonb_array_elements(d.accepted_scope) s WHERE s->>'level' = l.level AND s->>'date' = l.lesson_date::text)))",
      "AND ((l.content_origin = 'canonical' AND d.decision_kind = 'owner_acceptance') OR (l.content_origin = 'fictional_fixture' AND d.decision_kind = 'fixture_authorization' AND public.teka_is_disposable_database()))",
      "AND NOT EXISTS (SELECT 1 FROM public.package_revision newer WHERE newer.package_id = pr.package_id AND newer.revision_no > pr.revision_no)",
      "AND l.content_sha256 = public.teka_jsonb_sha256(l.content)",
      "AND pr.manifest_sha256 = public.teka_jsonb_sha256(pr.manifest)",
    ];
    for (const k of kept) expect([k.slice(0, 50), before.includes(k), helper.includes(k)]).toEqual([k.slice(0, 50), true, true]);
    // The two changes: (a) effective visibility, (b) the withdrawal state.
    expect(before).toContain("AND d.visibility_scope = 'family_app'");
    expect(helper).not.toContain("AND d.visibility_scope = 'family_app'");
    expect(helper).toContain("AND (d.visibility_scope = 'family_app' OR EXISTS (SELECT 1 FROM public.owner_visibility_change v");
    expect(helper).toContain("ORDER BY e.id DESC LIMIT 1), 'restored') <> 'withdrawn'");
  });

  it("0017 is the generated DDL with the snapshot's CHECKs verbatim; 0016 and the journal prefix are frozen", () => {
    const sql0017 = read("src/server/db/migrations/0017_editorial_workflow.sql");
    const snap = JSON.parse(read("src/server/db/migrations/meta/0017_snapshot.json")) as { tables: Record<string, { checkConstraints: Record<string, { name: string; value: string }> }> };
    let n = 0;
    for (const [table, t] of Object.entries(snap.tables)) {
      if (!/editorial_|owner_decision_attestation|owner_visibility_change/.test(table)) continue;
      for (const c of Object.values(t.checkConstraints)) {
        n++;
        expect([c.name, sql0017.includes(`CONSTRAINT "${c.name}" CHECK (${c.value})`)]).toEqual([c.name, true]);
      }
    }
    expect(n).toBeGreaterThan(40);
    const sha = (p: string) => createHash("sha256").update(readFileSync(path.join(ROOT, p))).digest("hex");
    expect(sha("src/server/db/migrations/0016_mail_outbox.sql")).toBe("ef2257687d11c1a15cc12e1333b70d7e634872def7e18a6e9eb6cc993e8bff3f");
    expect(sha("src/server/db/migrations/meta/0016_snapshot.json")).toBe("b5946386a338922dc5678b951cb7b8317ed6c93e30a5271bfb59ff94c065ae12");
    const journal = JSON.parse(read("src/server/db/migrations/meta/_journal.json")) as { entries: { idx: number; tag: string }[] };
    // Phase 3E E1 appends the reviewed forward 0020 (lesson rules v2, authored), Phase 3E A2 the forward 0021
    // (effective lesson rules, authored), Phase 3E B/C/D the forward 0022 (canonical readiness, authored), OVH S3 the
    // forward 0023 (production purpose, Codex-reviewed; pinned in tests/unit/production-purpose.test.ts), V2 Phase 02
    // exactly one additive 0024 (separate V2 schema; pinned there), V2 Phase 03 exactly one additive 0025_v2_pilot
    // (separate schema teka_v2_pilot); nothing else.
    const tags = journal.entries.map((e) => e.tag);
    expect(tags).toHaveLength(34);
    expect(tags[24]).toMatch(/^0024_[a-z0-9_]*v2[a-z0-9_]*$/);
    expect(tags.slice(24)).toEqual(["0024_v2_foundations", "0025_v2_pilot", "0026_v2_release", "0027_v2_calendar_learning_days", "0028_v2_resume_and_history", "0029_v2_security_admin", "0030_v2_superadmin_console", "0031_v2_not_assessed", "0032_v2_pilot_programme", "0033_v2_programme_school_year"]);
    expect(tags.slice(16, 24)).toEqual([
      "0016_mail_outbox",
      "0017_editorial_workflow",
      "0018_editorial_roles_and_functions",
      "0019_editorial_withdraw_record_variable",
      "0020_editorial_lesson_rules_v2",
      "0021_editorial_lesson_rules_effective",
      "0022_editorial_canonical_readiness",
      "0023_production_purpose",
    ]);
    // 0018 is hand-written: its snapshot equals 0017's apart from the generated ids.
    const s17 = JSON.parse(read("src/server/db/migrations/meta/0017_snapshot.json")) as Record<string, unknown>;
    const s18 = JSON.parse(read("src/server/db/migrations/meta/0018_snapshot.json")) as Record<string, unknown>;
    expect({ ...s18, id: null, prevId: null }).toEqual({ ...s17, id: null, prevId: null });
    expect(s18.prevId).toBe(s17.id);
  });
});

describe("forward migration 0019 (R86): the frozen history and the journal / snapshot chain (NOT applied by this suite; behaviour is real-PG)", () => {
  const M = "src/server/db/migrations/";
  const sha = (p: string) => createHash("sha256").update(readFileSync(path.join(ROOT, p))).digest("hex");

  it("0017 / 0018 and their snapshots stay the FROZEN bytes (applied in a disposable database during 08)", () => {
    expect([
      sha(`${M}0017_editorial_workflow.sql`),
      sha(`${M}0018_editorial_roles_and_functions.sql`),
      sha(`${M}meta/0017_snapshot.json`),
      sha(`${M}meta/0018_snapshot.json`),
    ]).toEqual([
      "992cd3a340852d6aaba9de8153a84b7c4baf3db43bdc31d6f2dd9f926cd74f6e",
      "abf1bfee1fa4726afc775ea0e3677aea36143599569aca558e3ddcaf86d8117c",
      "13d679f6e816071283362f0ae375271640f9090f855d88a7208ec7286d7d0e0f",
      "9b1d438da87ebdaccfcfea2c301c1db717eee295c20b5f5aa2f75bdc74b0aaeb",
    ]);
  });

  it("the journal appends exactly 0019 after 0018; its snapshot equals 0018's schema with a new id chained to 0018", () => {
    const j = (JSON.parse(read(`${M}meta/_journal.json`)) as { entries: { idx: number; when: number; tag: string; breakpoints: boolean }[] }).entries;
    // 21 since Phase 3E E1 (the forward 0020 follows 0019), 22 since Phase 3E A2 (the forward 0021), 23 since
    // Phase 3E B/C/D (the forward 0022), 24 since OVH S3 (the forward 0023), 25 since V2 Phase 02 (the additive 0024),
    // 26 since V2 Phase 03 (the additive 0025_v2_pilot); pinned in tests/unit/lesson-rules.test.ts,
    // phase3e-canonical.test.ts and production-purpose.test.ts.
    expect(j).toHaveLength(34);
    expect(j[20]!.tag).toBe("0020_editorial_lesson_rules_v2");
    expect(j[21]!.tag).toBe("0021_editorial_lesson_rules_effective");
    expect(j[19]).toMatchObject({ idx: 19, tag: "0019_editorial_withdraw_record_variable", breakpoints: true });
    expect(j[19]!.when).toBeGreaterThan(j[18]!.when);
    const s18 = JSON.parse(read(`${M}meta/0018_snapshot.json`)) as Record<string, unknown>;
    const s19 = JSON.parse(read(`${M}meta/0019_snapshot.json`)) as Record<string, unknown>;
    expect({ ...s19, id: null, prevId: null }).toEqual({ ...s18, id: null, prevId: null });
    expect(s19.prevId).toBe(s18.id);
    expect(s19.id).not.toBe(s18.id);
  });
});
