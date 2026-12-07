/**
 * LOCAL FIXTURE ONLY: plans (default) or publishes one DECEMBER 2026 batch through the existing pilot editorial API.
 * Derived from docs/v2-phase04/tools/publish-batch.mjs (September); only the candidate source changed.
 * Month (Phase 06, 2026-12-07): TEKA_V2_MONTH=october publishes an October 2026 batch instead (scripts/v2/month.ts
 * MONTHS.october, lesson key "pilot.october.<lessonId>"). Unset or "december": exactly the December behaviour.
 * Phase 06-B (2026-12-07): TEKA_V2_MONTH=november (MONTHS.november, "pilot.november.<lessonId>") is accepted the same way;
 * MONTHS already held it, only the messages named two months.
 * Correction mode (Phase 06-B follow-up, 2026-12-07), only with --correct: for each batch row whose route already has a
 * VISIBLE published edition of the same lesson key, an identical candidate is "already_current"; a changed candidate
 * becomes a new draft version (expectedVersionNo = latest + 1, the API's correction path) published with
 * expectedVisibleEditionId = the visible edition (supersession compare-and-set) and resumePolicy "resume_allowed"
 * (runs already open on the old version may finish on it; history is kept). A route without a visible edition is
 * refused in this mode. Without --correct the tool behaves exactly as before (first versions only).
 * Usage and guarantees: docs/v2-phase04/tools/PUBLISH-BATCH.md (same behaviour; September baseline still checked). No database access; no source file is modified.
 */
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadMonthInput, monthCandidate, MONTHS, validateMonth } from "../../../scripts/v2/month.ts";
import { SESSION_COOKIE } from "../../../src/server/config/cookies.ts";
import { canonicalJson, pinPilotLesson } from "../../../src/server/v2/pilot/authoring.ts";
import { buildPilotMediaIndex, PILOT_MEDIA_MANIFEST_MAX_BYTES, pilotMediaIssues, readPilotMediaFile } from "../../../src/server/v2/pilot/media.ts";
import { pilotLesson } from "../../../src/shared/contracts/v2/pilot.ts";

// December local run (2026-12-06): the fixture app is on its own port; only http://localhost:<port> is accepted.
const ORIGIN = process.env.TEKA_V2_PUBLISH_ORIGIN ?? "http://localhost:4368";
if (!/^http:\/\/localhost:[0-9]{4,5}$/.test(ORIGIN)) throw new Error("TEKA_V2_PUBLISH_ORIGIN must be http://localhost:<port>");
const MONTH = process.env.TEKA_V2_MONTH ?? "december";
if (!Object.hasOwn(MONTHS, MONTH)) throw new Error("TEKA_V2_MONTH must be december, october or november");
const API = "/api/v2/pilot/editorial";
const SCOPE = "fixture_private_evaluation";
const ELIGIBILITY = "isolated_evaluation_only";
const BASELINE_DATE = "2026-09-03";
const SLOT = 1;
const LEGACY_LIST_LIMIT = 200; // servers before Phase 06 capped the edition list SILENTLY at 200 rows: from such a server a list that long cannot prove a route free
const FILTER_PROBE_KEY = "pilot.filters.probe"; // a key no edition uses: only asks whether the server echoes `filters`
const GRADES = ["PS", "MS", "GS"];
const ROOT = realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.."));
const USAGE = "usage: [TEKA_V2_MONTH=december|october|november] tsx docs/v2-december/tools/publish-december.mjs --batch <1-5> --session <abs.json> --manifest <abs/manifest.json> --receipt <abs/new.json> [--publish] [--correct]";
const CORRECTION_RESUME_POLICY = "resume_allowed";

/** Every message given to Refusal is built from fixed codes, grades and dates: safe to print. */
class Refusal extends Error {}
const refuse = (message) => {
  throw new Refusal(message);
};
const sha256 = (text) => createHash("sha256").update(text).digest("hex");
const code = (v) => (typeof v === "string" && /^[A-Za-z0-9_:.@+()-]{1,160}$/.test(v) ? v : "unprintable");

/* ------------------------------------------------------------------ arguments and private files */

function parseArgs(argv) {
  const out = { publish: false, correct: false };
  const valued = new Set(["--batch", "--session", "--manifest", "--receipt"]);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--publish" && !out.publish) out.publish = true;
    else if (a === "--correct" && !out.correct) out.correct = true;
    else if (valued.has(a) && out[a.slice(2)] === undefined && argv[i + 1] !== undefined) out[a.slice(2)] = argv[++i];
    else refuse(USAGE);
  }
  if (!/^[1-5]$/.test(out.batch ?? "") || !out.session || !out.manifest || !out.receipt) refuse(USAGE);
  return { ...out, batch: Number(out.batch) };
}

function outsideRepo(real, label) {
  const rel = path.relative(ROOT, real);
  if (!rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)) refuse(`${label}:inside_repository`);
}

/** An absolute, regular, non-symlink, bounded file outside the repository. Paths are never printed. */
function externalFile(file, label, maxBytes) {
  if (!path.isAbsolute(file)) refuse(`${label}:not_absolute`);
  let st, real;
  try {
    st = lstatSync(file);
    real = realpathSync(file);
  } catch {
    refuse(`${label}:unreadable`);
  }
  if (!st.isFile() || st.size === 0 || st.size > maxBytes) refuse(`${label}:not_a_bounded_regular_file`);
  outsideRepo(real, label);
  return { st, real };
}

function readJson(real, label) {
  try {
    return JSON.parse(readFileSync(real, "utf8"));
  } catch {
    return refuse(`${label}:invalid_json`); // never echo a parse error: it can quote the file
  }
}

function loadSession(file) {
  const { st, real } = externalFile(file, "session", 16 * 1024);
  if ((st.mode & 0o777) !== 0o600 || st.uid !== process.getuid?.()) refuse("session:must_be_own_mode_600");
  const s = readJson(real, "session");
  if (s?.fictional !== true || s.role !== "editorial_owner" || s.mfa !== true) refuse("session:not_a_fictional_owner_mfa_receipt");
  if (typeof s.cookie !== "string") refuse("session:cookie_missing");
  const cookie = s.cookie.startsWith(`${SESSION_COOKIE}=`) ? s.cookie.slice(SESSION_COOKIE.length + 1) : s.cookie;
  if (!/^[^;,\s]{16,4096}$/.test(cookie)) refuse("session:cookie_not_a_bare_value");
  if (s.userId !== undefined && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s.userId)) refuse("session:invalid_user_id");
  return { cookie, userId: s.userId ?? null };
}

/* ------------------------------------------------------------------ offline: candidates and pins */

/** The batch's candidate rows, from the same bytes the month validator accepted (FULL month must be valid). */
function loadCandidates(batch) {
  const input = loadMonthInput(MONTHS[MONTH], ROOT);
  const report = validateMonth(MONTHS[MONTH], input, { kind: "batch", batch });
  if (!report.ok) refuse(`candidates:invalid:\n  ${report.issues.slice(0, 40).join("\n  ")}`);
  const rows = report.slots.filter((s) => s.batch === String(batch));
  if (rows.length === 0) refuse("candidates:none_in_batch");
  return rows.map((row) => {
    const [date, grade] = row.slot.split("/");
    if (row.status !== "authored_valid") refuse(`${row.slot}:not_publishable_candidate`);
    const text = input.files.get(`${row.slot}.json`);
    const c = monthCandidate.parse(JSON.parse(text));
    if (c.version !== 1) refuse(`${row.slot}:only_revision_1_supported`);
    if (c.fixture.grade !== grade || c.fixture.plannedDate !== date) refuse(`${row.slot}:row_mismatch`);
    return { slot: row.slot, date, grade, lessonKey: `pilot.${MONTH}.${c.lessonId}`, candidate: c, candidateSha256: sha256(text) };
  });
}

/** Pins a COPY of every lesson to the cloned manifest's exact (mediaId, version) entries, bytes verified. */
async function pinAll(rows, manifestFile) {
  if (path.basename(manifestFile) !== "manifest.json") refuse("manifest:must_be_named_manifest.json");
  const { real } = externalFile(manifestFile, "manifest", PILOT_MEDIA_MANIFEST_MAX_BYTES);
  const raw = readJson(real, "manifest");
  let index;
  try {
    index = await buildPilotMediaIndex(raw, path.dirname(real));
  } catch {
    refuse("manifest:invalid");
  }
  const verified = new Set();
  for (const row of rows) {
    const pins = {};
    for (const r of row.candidate.media.requests) {
      const key = `${r.mediaId}@${r.version}`;
      const entry = index.byRef.get(key);
      if (!entry) refuse(`${row.slot}:media_not_in_manifest:${code(key)}`);
      if (entry.releaseEligibility !== ELIGIBILITY || entry.kind !== r.kind) refuse(`${row.slot}:media_entry_mismatch:${code(key)}`);
      const text = entry.kind === "audio" ? entry.transcriptFr === r.transcriptFr : entry.altFr === r.altFr;
      if (!text) refuse(`${row.slot}:media_text_mismatch:${code(key)}`);
      if (!verified.has(entry.sha256)) {
        if (!(await readPilotMediaFile(index, entry.sha256)).ok) refuse(`${row.slot}:media_bytes_unverified:${code(key)}`);
        verified.add(entry.sha256);
      }
      pins[key] = entry.sha256;
    }
    try {
      row.content = pinPilotLesson(row.candidate.fixture.lesson, pins);
    } catch {
      refuse(`${row.slot}:pinned_lesson_invalid`);
    }
    const issues = pilotMediaIssues(row.content, index);
    if (issues.length > 0) refuse(`${row.slot}:media:${issues.slice(0, 10).map(code).join(",")}`);
    row.contentCanonical = canonicalJson(row.content);
  }
}

/* ------------------------------------------------------------------ HTTP (the one origin) */

function client(session) {
  return async function call(method, route, expected, body) {
    const url = new URL(route === "/" ? API : `${API}${route}`, ORIGIN); // a trailing slash would redirect, which is refused
    if (url.origin !== ORIGIN) refuse("http:foreign_origin");
    const headers = { Accept: "application/json", Cookie: `${SESSION_COOKIE}=${session.cookie}` };
    if (session.userId) headers["X-Teka-Editorial-Actor"] = session.userId;
    if (method === "POST") Object.assign(headers, { Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" });
    const at = `http:${method}:${route.replace(/[0-9a-f-]{36}/g, "{id}")}`;
    let res, data;
    try {
      res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(30_000) });
      data = await res.json();
    } catch {
      refuse(`${at}:no_json_answer${method === "POST" ? ":outcome_unknown_rerun_to_reconcile" : ""}`);
    }
    if (res.status !== expected) {
      const errors = Array.isArray(data?.errors) ? data.errors.slice(0, 10).map((e) => `${code(e?.field)}=${code(e?.code)}`).join(",") : "";
      refuse(`${at}:${res.status}:${code(data?.code)}${errors ? `:${errors}` : ""}`);
    }
    return data;
  };
}

/**
 * Edition lookups (review R-03/R-04/R-11). A server with the list filters (Phase 06 review fixes) echoes `filters`;
 * then "route free" and "key unused" are each proved by ONE exact lookup (?date=&grade=, ?lessonKey=), never by a
 * possibly truncated full list. An older server ignores the query and answers the full list: the tool falls back to
 * it and refuses when it may be truncated (explicit flag, or LEGACY_LIST_LIMIT rows without the flag).
 */
async function editionLookup(call) {
  const home = await call("GET", `?lessonKey=${FILTER_PROBE_KEY}`, 200);
  const enabled = home.editorial === "v2_pilot_editorial" && home.mode === "fixture" && home.contentOrigin === "fictional_fixture";
  if (!enabled || home.publicationScope !== SCOPE || home.mediaEligibility !== ELIGIBILITY) refuse("server:not_the_enabled_fictional_fixture");
  if (!Array.isArray(home.roles) || !home.roles.includes("editorial_owner")) refuse("server:session_is_not_editorial_owner");
  if (!Array.isArray(home.editions)) refuse("server:edition_list_missing");
  if (home.filters !== null && typeof home.filters === "object" && home.filters.lessonKey === FILTER_PROBE_KEY) {
    if (home.editions.length !== 0) refuse("server:filter_probe_key_in_use");
    const exact = async (query) => {
      const r = await call("GET", `?${query}`, 200);
      if (!Array.isArray(r.editions) || r.editionsTruncated !== false) refuse("server:exact_lookup_missing_or_truncated");
      return r.editions;
    };
    return {
      mode: "exact",
      onDay: async (grade, date) => (await exact(`date=${date}&grade=${grade}`)).filter((e) => e.gradeCode === grade && e.assignmentDate === date),
      keyed: async (key) => (await exact(`lessonKey=${encodeURIComponent(key)}`)).filter((e) => e.lessonKey === key),
    };
  }
  const truncated = typeof home.editionsTruncated === "boolean" ? home.editionsTruncated : home.editions.length >= LEGACY_LIST_LIMIT;
  if (truncated) refuse("server:edition_list_missing_or_truncated");
  const all = home.editions;
  return {
    mode: "legacy_full_list",
    onDay: async (grade, date) => all.filter((e) => e.gradeCode === grade && e.assignmentDate === date),
    keyed: async (key) => all.filter((e) => e.lessonKey === key),
  };
}

async function baselineState(lookup) {
  const editions = [];
  for (const grade of GRADES) editions.push(...(await lookup.onDay(grade, BASELINE_DATE)));
  return canonicalJson(editions.map((e) => [e.id, e.contentSha256, e.status, e.visible]).sort((x, y) => x[0].localeCompare(y[0])));
}

/** Calendar from the server's reference; source release from the grade's visible 3 September edition, if any. */
async function gradeDefaults(call, lookup, grade) {
  const ref = await call("GET", `/reference/${grade}`, 200);
  const s = ref.suggested;
  if (ref.grade !== grade || !s?.calendar?.profileId || !Number.isInteger(s.calendar.versionNo)) refuse(`${grade}:reference_unusable`);
  const calendar = { profileId: s.calendar.profileId, versionNo: s.calendar.versionNo };
  const visible = (await lookup.onDay(grade, BASELINE_DATE)).filter((e) => e.visible);
  if (visible.length > 1) refuse(`${grade}:baseline_context_ambiguous`);
  let sourceReleaseId = null;
  if (visible[0]) {
    const view = await call("GET", `/editions/${visible[0].id}`, 200);
    const c = view.edition.calendar;
    if (c.profileId !== calendar.profileId || c.versionNo !== calendar.versionNo) refuse(`${grade}:baseline_calendar_differs_from_reference`);
    sourceReleaseId = view.edition.sourceReleaseId;
  }
  return { calendar, sourceReleaseId };
}

const draftBody = (row) => ({
  lessonKey: row.lessonKey,
  expectedVersionNo: row.expectedVersionNo ?? 1,
  gradeCode: row.grade,
  calendar: row.defaults.calendar,
  assignmentDate: row.date,
  slot: SLOT,
  ...(row.defaults.sourceReleaseId ? { sourceReleaseId: row.defaults.sourceReleaseId } : {}),
  content: row.content,
});

/** The stored edition must be exactly this candidate, on this route; returns its view. Anything else refuses. */
async function exactView(call, row, id) {
  const view = await call("GET", `/editions/${id}`, 200);
  const e = view.edition;
  const stored = pilotLesson.safeParse(view.content);
  const same =
    e.lessonKey === row.lessonKey &&
    e.versionNo === 1 &&
    view.versions.length === 1 &&
    e.gradeCode === row.grade &&
    e.assignmentDate === row.date &&
    e.slot === SLOT &&
    e.contentOrigin === "fictional_fixture" &&
    e.baseLessonVersionId === null &&
    e.calendar.profileId === row.defaults.calendar.profileId &&
    e.calendar.versionNo === row.defaults.calendar.versionNo &&
    (row.defaults.sourceReleaseId === null || e.sourceReleaseId === row.defaults.sourceReleaseId) &&
    stored.success &&
    canonicalJson(stored.data) === row.contentCanonical;
  if (!same) refuse(`${row.slot}:conflict:existing_edition_differs`);
  if (e.status === "published" && e.visible && view.routeVisibleEditionId === id) return view;
  if (e.status !== "draft" || e.visible) refuse(`${row.slot}:conflict:edition_is_${code(e.status)}`);
  if (view.routeVisibleEditionId !== null) refuse(`${row.slot}:conflict:route_has_another_visible_edition`);
  if (view.check?.ok !== true) refuse(`${row.slot}:draft_checks_fail:${(view.check?.issues ?? []).slice(0, 10).map((i) => code(i.code)).join(",")}`);
  return view;
}

function remember(row, view) {
  row.id = view.edition.id;
  row.contentSha256 = view.edition.contentSha256;
  row.status = view.edition.status === "published" ? "already_published" : "draft_exists";
}

/** Reads and dry-run validation of the WHOLE batch. Writes nothing. */
async function plan(call, rows, lookup) {
  const defaults = {};
  for (const grade of new Set(rows.map((r) => r.grade))) {
    if (!GRADES.includes(grade)) refuse("candidates:unknown_grade");
    defaults[grade] = await gradeDefaults(call, lookup, grade);
  }
  for (const row of rows) {
    row.defaults = defaults[row.grade];
    const onDay = await lookup.onDay(row.grade, row.date);
    const keyed = await lookup.keyed(row.lessonKey);
    if (onDay.some((e) => e.lessonKey !== row.lessonKey)) refuse(`${row.slot}:conflict:another_lesson_on_day_and_grade`);
    if (keyed.length > 1 || keyed.some((e) => !onDay.some((o) => o.id === e.id))) refuse(`${row.slot}:conflict:lesson_key_used_elsewhere_or_revised`);
    if (keyed[0]) remember(row, await exactView(call, row, keyed[0].id));
    else {
      const v = await call("POST", "/validate", 200, draftBody(row));
      if (v.ok !== true || v.nextVersionNo !== 1) refuse(`${row.slot}:server_validation:${(v.issues ?? []).slice(0, 10).map((i) => `${code(i.field)}=${code(i.code)}`).join(",")}`);
      row.status = "to_create";
    }
  }
}

async function publish(call, rows, batch) {
  // All drafts first, so a creation refusal leaves nothing of this run visible.
  for (const row of rows.filter((r) => r.status === "to_create")) {
    const created = await call("POST", "/editions", 201, draftBody(row));
    row.id = created.editionId;
    row.contentSha256 = created.contentSha256;
    row.status = "draft_created";
  }
  for (const row of rows.filter((r) => r.status !== "already_published")) {
    const view = await exactView(call, row, row.id);
    if (view.edition.status === "published") {
      row.status = "already_published";
      continue;
    }
    if (view.edition.contentSha256 !== row.contentSha256) refuse(`${row.slot}:conflict:digest_changed`);
    await call("POST", `/editions/${row.id}/publication`, 201, {
      decision: "publish",
      reviewedSha256: row.contentSha256,
      expectedVisibleEditionId: null,
      resumePolicy: null,
      scope: SCOPE,
      review: { contentReviewed: true, mediaNotHumanApproved: true, notForProduction: true },
      ownerWords: `Fixture privée et fictive, lot ${batch}. Publication outillée après contrôles automatiques. Médias non approuvés par un humain. Pas pour la production.`,
    });
    row.status = "published";
  }
  for (const row of rows) {
    const view = await exactView(call, row, row.id);
    if (view.edition.status !== "published") refuse(`${row.slot}:not_visible_after_publication`);
  }
}

/* ------------------------------------------------------------------ correction mode (--correct) */

/** Route, origin and calendar of a stored edition are this row's; the version and content are checked by the caller. */
function sameRoute(row, view) {
  const e = view.edition;
  return (
    e.lessonKey === row.lessonKey &&
    e.gradeCode === row.grade &&
    e.assignmentDate === row.date &&
    e.slot === SLOT &&
    e.contentOrigin === "fictional_fixture" &&
    e.baseLessonVersionId === null &&
    e.calendar.profileId === row.defaults.calendar.profileId &&
    e.calendar.versionNo === row.defaults.calendar.versionNo &&
    (row.defaults.sourceReleaseId === null || e.sourceReleaseId === row.defaults.sourceReleaseId)
  );
}
const sameContent = (row, view) => {
  const stored = pilotLesson.safeParse(view.content);
  return stored.success && canonicalJson(stored.data) === row.contentCanonical;
};

/** Reads and dry-run validation only. Every row must already have exactly one visible edition of its key. */
async function planCorrect(call, rows, lookup) {
  const defaults = {};
  for (const grade of new Set(rows.map((r) => r.grade))) {
    if (!GRADES.includes(grade)) refuse("candidates:unknown_grade");
    defaults[grade] = await gradeDefaults(call, lookup, grade);
  }
  for (const row of rows) {
    row.defaults = defaults[row.grade];
    const onDay = await lookup.onDay(row.grade, row.date);
    const keyed = await lookup.keyed(row.lessonKey);
    if (onDay.some((e) => e.lessonKey !== row.lessonKey)) refuse(`${row.slot}:conflict:another_lesson_on_day_and_grade`);
    if (keyed.some((e) => !onDay.some((o) => o.id === e.id))) refuse(`${row.slot}:conflict:lesson_key_used_elsewhere`);
    const visible = keyed.filter((e) => e.visible);
    if (visible.length !== 1) refuse(`${row.slot}:correct:route_needs_exactly_one_visible_edition`);
    const vview = await call("GET", `/editions/${visible[0].id}`, 200);
    if (!sameRoute(row, vview) || vview.edition.status !== "published" || vview.routeVisibleEditionId !== visible[0].id) refuse(`${row.slot}:correct:visible_edition_unexpected`);
    row.supersedes = visible[0].id;
    row.previousSha256 = vview.edition.contentSha256;
    row.previousVersionNo = vview.edition.versionNo;
    if (sameContent(row, vview)) {
      row.id = visible[0].id;
      row.contentSha256 = vview.edition.contentSha256;
      row.versionNo = vview.edition.versionNo;
      row.status = "already_current";
      continue;
    }
    const newest = vview.versions[0];
    if (newest && newest.id !== visible[0].id) {
      // A newer, unpublished version exists: only an exact draft of this candidate may be reused.
      const dview = await call("GET", `/editions/${newest.id}`, 200);
      if (!sameRoute(row, dview) || !sameContent(row, dview) || dview.edition.status !== "draft" || dview.edition.versionNo !== vview.nextVersionNo - 1) refuse(`${row.slot}:correct:newer_version_differs`);
      row.id = newest.id;
      row.contentSha256 = dview.edition.contentSha256;
      row.versionNo = dview.edition.versionNo;
      row.status = "draft_exists";
      continue;
    }
    row.expectedVersionNo = vview.nextVersionNo;
    const v = await call("POST", "/validate", 200, draftBody(row));
    if (v.ok !== true || v.nextVersionNo !== row.expectedVersionNo) refuse(`${row.slot}:server_validation:${(v.issues ?? []).slice(0, 10).map((i) => `${code(i.field)}=${code(i.code)}`).join(",")}`);
    row.status = "to_correct";
  }
}

async function publishCorrect(call, rows, batch) {
  // All drafts first, so a creation refusal leaves nothing of this run visible.
  for (const row of rows.filter((r) => r.status === "to_correct")) {
    const created = await call("POST", "/editions", 201, draftBody(row));
    row.id = created.editionId;
    row.contentSha256 = created.contentSha256;
    row.versionNo = created.versionNo;
    row.status = "draft_created";
  }
  for (const row of rows.filter((r) => r.status === "draft_created" || r.status === "draft_exists")) {
    const view = await call("GET", `/editions/${row.id}`, 200);
    if (!sameRoute(row, view) || !sameContent(row, view) || view.edition.contentSha256 !== row.contentSha256) refuse(`${row.slot}:conflict:draft_differs`);
    if (view.edition.status !== "draft" || view.routeVisibleEditionId !== row.supersedes) refuse(`${row.slot}:conflict:route_pointer_moved`);
    if (view.check?.ok !== true) refuse(`${row.slot}:draft_checks_fail:${(view.check?.issues ?? []).slice(0, 10).map((i) => code(i.code)).join(",")}`);
    await call("POST", `/editions/${row.id}/publication`, 201, {
      decision: "publish",
      reviewedSha256: row.contentSha256,
      expectedVisibleEditionId: row.supersedes,
      resumePolicy: CORRECTION_RESUME_POLICY,
      scope: SCOPE,
      review: { contentReviewed: true, mediaNotHumanApproved: true, notForProduction: true },
      ownerWords: `Fixture privée et fictive, correction du lot ${batch}. Nouvelle version après contrôles automatiques. Médias non approuvés par un humain. Pas pour la production.`,
    });
    row.status = "corrected";
  }
  for (const row of rows) {
    const view = await call("GET", `/editions/${row.id}`, 200);
    if (!sameRoute(row, view) || !sameContent(row, view) || view.edition.status !== "published" || view.routeVisibleEditionId !== row.id) refuse(`${row.slot}:not_visible_after_correction`);
  }
}

/* ------------------------------------------------------------------ run */

/** Grade, date, digests and status only: no id, cookie, account, path or content. */
function writeReceipt(file, args, rows, outcome) {
  const doc = {
    tool: `teka-v2-publish-${MONTH}/1`,
    origin: ORIGIN,
    batch: args.batch,
    mode: `${args.correct ? "correct-" : ""}${args.publish ? "publish" : "plan"}`,
    scope: SCOPE,
    humanMediaApproval: "none",
    outcome,
    rows: rows.map((r) => ({
      grade: r.grade,
      date: r.date,
      candidateSha256: r.candidateSha256,
      contentSha256: r.contentSha256 ?? null,
      status: r.status ?? "not_checked",
      ...(args.correct ? { versionNo: r.versionNo ?? null, previousVersionNo: r.previousVersionNo ?? null, previousSha256: r.previousSha256 ?? null } : {}),
    })),
  };
  writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`, { flag: "wx", mode: 0o600 });
}

/** A new file in an existing directory outside the repository; checked before any request. */
function receiptPath(file) {
  if (!path.isAbsolute(file)) refuse("receipt:not_absolute");
  let full;
  try {
    full = path.join(realpathSync(path.dirname(file)), path.basename(file));
  } catch {
    refuse("receipt:directory_unreadable");
  }
  outsideRepo(full, "receipt");
  if (lstatSync(full, { throwIfNoEntry: false })) refuse("receipt:already_exists");
  return full;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  process.chdir(ROOT);
  const receipt = receiptPath(args.receipt);
  const session = loadSession(args.session);
  const rows = loadCandidates(args.batch);
  await pinAll(rows, args.manifest);
  const call = client(session);
  let outcome = "failed";
  try {
    const lookup = await editionLookup(call);
    console.info(`[publish-batch] edition lookups: ${lookup.mode}`);
    const before = await baselineState(lookup);
    if (args.correct) await planCorrect(call, rows, lookup);
    else await plan(call, rows, lookup);
    if (args.publish) {
      if (args.correct) await publishCorrect(call, rows, args.batch);
      else await publish(call, rows, args.batch);
      if ((await baselineState(await editionLookup(call))) !== before) refuse("baseline:3_september_editions_changed");
    }
    outcome = "ok";
  } finally {
    writeReceipt(receipt, args, rows, outcome);
    for (const r of rows) console.info(`[publish-batch] ${r.grade} ${r.date} ${r.contentSha256 ?? "-"} ${r.status ?? "not_checked"}`);
  }
  console.info(`[publish-batch] batch ${args.batch}${args.correct ? " (correction mode)" : ""}: ${args.publish ? "published and verified" : "plan only, nothing written to the server"}`);
}

main().catch((e) => {
  // Unknown errors are not echoed: they could carry a path, a header or file content.
  console.error(`[publish-batch] ${e instanceof Refusal ? e.message : "failed: unexpected_error"}`);
  process.exitCode = 1;
});
