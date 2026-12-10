/**
 * LOCAL FIXTURE ONLY (Phase 08.3 release stream, task 4): publishes CORRECTED editions of existing lessons through the
 * pilot editorial API of a local app on a disposable clone, in correction mode only (scripts/v2/publish-correction.ts
 * planCorrect/publishCorrect: supersession compare-and-set, rule O-3, resume policy CLOSED: runs open on the old
 * version are closed, history kept). Derived from docs/v2-december/tools/publish-december.mjs --correct, which is
 * month-batch bound and has no September or 3-September-baseline path; this tool takes an explicit file list instead
 * and refuses a first publication (every row must supersede a visible edition of the same lesson key and route).
 *
 *   tsx docs/v2-phase08.3/tools/publish-candidates.mjs --tree <abs extracted candidate tree> --list <abs list.tsv>
 *       --session <abs.json mode 600> --manifest <abs/manifest.json> --receipt <abs/new.json> [--publish]
 *
 * list.tsv: "<repo-relative candidate file>\t<lessonKey>" per line (lesson key from lessons-318, the visible edition).
 * Origin: TEKA_V2_PUBLISH_ORIGIN=http://localhost:<4531-4539>. No database access; nothing in the repository is written.
 * Step-up (07-C owner order D, 0029): every publication consumes ONE fresh recent-authentication proof (password + a
 * new TOTP code, 10 minutes, one action). With --step-up the tool obtains one proof per publication for the FICTIONAL
 * editor fixture account (owner-preview private/accounts.json), one TOTP slot each (it waits for the next slot: a code is
 * never reused), and runs P083_BEFORE_STEP_UP (the local QA helper that clears the fixture DB's rate-limit rows) first.
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { currentTotpSlot, totpCodeAt } from "../../../src/server/mfa/totp.ts";
import { readFileSync, statSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { SESSION_COOKIE } from "../../../src/server/config/cookies.ts";
import { canonicalJson, pinPilotLesson } from "../../../src/server/v2/pilot/authoring.ts";
import { buildPilotMediaIndex, pilotMediaIssues, readPilotMediaFile } from "../../../src/server/v2/pilot/media.ts";
import { CorrectionRefusal, parseResumeRequest, planCorrect, publishCorrect } from "../../../scripts/v2/publish-correction.ts";

const ORIGIN = process.env.TEKA_V2_PUBLISH_ORIGIN ?? "";
if (!/^http:\/\/localhost:453[1-9]$/.test(ORIGIN)) throw new Error("TEKA_V2_PUBLISH_ORIGIN must be http://localhost:4531..4539");
const API = "/api/v2/pilot/editorial";
const ELIGIBILITY = "isolated_evaluation_only";
const GRADES = ["PS", "MS", "GS"];
const OWNER_WORDS = "Fixture privée et fictive, correction Phase 08.3 (répétition locale). Contrôles automatiques seulement : aucune relecture humaine du contenu, médias non approuvés par un humain. Pas pour la production.";
class Refusal extends Error {}
const refuse = (m) => {
  throw new Refusal(m);
};
const code = (s) => String(s).replace(/[^A-Za-z0-9_.:@/-]/g, "_").slice(0, 80);
const sha256 = (b) => createHash("sha256").update(b).digest("hex");

function parseArgs(argv) {
  const o = { publish: false, stepUp: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--publish") o.publish = true;
    else if (k === "--step-up") o.stepUp = true;
    else if (["--tree", "--list", "--session", "--manifest", "--receipt"].includes(k) && argv[i + 1]) o[k.slice(2)] = argv[++i];
    else refuse("usage");
  }
  for (const k of ["tree", "list", "session", "manifest", "receipt"]) if (!o[k] || !path.isAbsolute(o[k])) refuse(`usage:${k}`);
  if (existsSync(o.receipt)) refuse("receipt:already_exists");
  return o;
}

function loadSession(file) {
  const st = statSync(file);
  if ((st.mode & 0o777) !== 0o600 || st.uid !== process.getuid()) refuse("session:must_be_own_mode_600");
  const s = JSON.parse(readFileSync(file, "utf8"));
  if (s?.fictional !== true || s.role !== "editorial_owner" || s.mfa !== true || !/^[^;,\s]{16,4096}$/.test(s.cookie ?? "")) refuse("session:invalid");
  return s;
}

function refsOf(node, out = new Map()) {
  if (Array.isArray(node)) node.forEach((x) => refsOf(x, out));
  else if (node && typeof node === "object") {
    if (typeof node.mediaId === "string" && Number.isInteger(node.version)) out.set(`${node.mediaId}@${node.version}`, node);
    for (const v of Object.values(node)) refsOf(v, out);
  }
  return out;
}

async function loadRows(args) {
  const raw = JSON.parse(readFileSync(args.manifest, "utf8"));
  const index = await buildPilotMediaIndex(raw, path.dirname(args.manifest));
  const rows = [];
  for (const line of readFileSync(args.list, "utf8").split("\n").filter((l) => l.trim())) {
    const [rel, lessonKey] = line.split("\t");
    if (!/^content\/v2\/[A-Za-z0-9/_.-]+\.json$/.test(rel) || !/^pilot\.[a-z0-9.-]+[A-Za-z0-9-]*$/.test(lessonKey ?? "")) refuse(`list:bad_line:${code(rel)}`);
    const text = readFileSync(path.join(args.tree, rel), "utf8");
    const doc = JSON.parse(text);
    const fx = doc.fixture && typeof doc.fixture === "object" ? doc.fixture : doc;
    const lesson = fx.lesson;
    const grade = fx.grade;
    const date = fx.plannedDate;
    if (!GRADES.includes(grade) || !/^20\d\d-\d\d-\d\d$/.test(date ?? "")) refuse(`${code(rel)}:no_grade_or_date`);
    const slot = `${date}/${grade}`;
    const pins = {};
    for (const [key, ref] of refsOf(lesson)) {
      const entry = index.byRef.get(key);
      if (!entry) refuse(`${slot}:media_not_in_manifest:${code(key)}`);
      if (entry.releaseEligibility !== ELIGIBILITY) refuse(`${slot}:media_entry_not_eligible:${code(key)}`);
      if (ref.sha256 !== undefined && ref.sha256 !== entry.sha256) refuse(`${slot}:media_sha_differs:${code(key)}`);
      if (!(await readPilotMediaFile(index, entry.sha256)).ok) refuse(`${slot}:media_bytes_unverified:${code(key)}`);
      pins[key] = entry.sha256;
    }
    let content;
    try {
      content = pinPilotLesson(lesson, pins);
    } catch {
      refuse(`${slot}:pinned_lesson_invalid`);
    }
    const issues = pilotMediaIssues(content, index);
    if (issues.length) refuse(`${slot}:media:${issues.slice(0, 8).map(code).join(",")}`);
    rows.push({ slot, date, grade, lessonKey, content, contentCanonical: canonicalJson(content), candidateFile: rel, candidateSha256: sha256(text) });
  }
  return { rows, index };
}

function client(session) {
  // Same request shape as docs/v2-december/tools/publish-december.mjs client().
  return async (method, route, expected, body) => {
    const url = new URL(`${API}${route}`, ORIGIN);
    if (url.origin !== ORIGIN) refuse("http:foreign_origin");
    const headers = { Accept: "application/json", Cookie: `${SESSION_COOKIE}=${session.cookie}` };
    if (session.userId) headers["X-Teka-Editorial-Actor"] = session.userId;
    if (method === "POST") Object.assign(headers, { Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" });
    const at = `http:${method}:${route.split("?")[0].replace(/[0-9a-f-]{36}/g, "{id}")}`;
    let res, data;
    try {
      res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(60_000) });
      data = await res.json();
    } catch {
      refuse(`${at}:no_json_answer`);
    }
    if (res.status !== expected) {
      const errors = Array.isArray(data?.errors) ? data.errors.slice(0, 10).map((e) => `${code(e?.field)}=${code(e?.code)}`).join(",") : "";
      refuse(`${at}:${res.status}:${code(data?.code)}${errors ? `:${errors}` : ""}`);
    }
    return data;
  };
}

let lastSlot = currentTotpSlot();
async function stepUp(session) {
  const acc = JSON.parse(readFileSync("/Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/private/accounts.json", "utf8"));
  const list = Array.isArray(acc) ? acc : acc.accounts ?? Object.values(acc);
  const a = list.find((x) => x && x.email === "editeur.demo@exemple.test");
  if (!a?.totpKeyUtf8) refuse("step_up:fixture_editor_missing");
  if (process.env.P083_BEFORE_STEP_UP) execFileSync("/bin/bash", ["-c", process.env.P083_BEFORE_STEP_UP], { stdio: "ignore" });
  const slot = lastSlot + 1;
  while (currentTotpSlot() < slot) await new Promise((r) => setTimeout(r, 1000));
  lastSlot = slot;
  const r = await fetch(`${ORIGIN}/api/v1/account/step-up`, { method: "POST", redirect: "error", signal: AbortSignal.timeout(30_000),
    headers: { "Content-Type": "application/json", Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", Cookie: `${SESSION_COOKIE}=${session.cookie}` },
    body: JSON.stringify({ password: a.password, totpCode: await totpCodeAt(a.totpKeyUtf8, slot) }) });
  if (r.status !== 200) refuse(`step_up:${r.status}:${code((await r.json().catch(() => ({})))?.code ?? "")}`);
}

async function lookupOf(call) {
  const exact = async (q) => {
    const r = await call("GET", `?${q}`, 200);
    if (!Array.isArray(r.editions) || r.editionsTruncated !== false) refuse("server:exact_lookup_missing_or_truncated");
    return r.editions;
  };
  return {
    onDay: async (grade, date) => (await exact(`date=${date}&grade=${grade}`)).filter((e) => e.gradeCode === grade && e.assignmentDate === date),
    keyed: async (key) => (await exact(`lessonKey=${encodeURIComponent(key)}`)).filter((e) => e.lessonKey === key),
  };
}

async function defaultsFor(call, lookup, grade, date) {
  const ref = await call("GET", `/reference/${grade}`, 200);
  const s = ref.suggested;
  const calendar = { profileId: s.calendar.profileId, versionNo: s.calendar.versionNo };
  const visible = (await lookup.onDay(grade, date)).filter((e) => e.visible);
  let sourceReleaseId = null;
  if (visible[0]) sourceReleaseId = (await call("GET", `/editions/${visible[0].id}`, 200)).edition.sourceReleaseId;
  return { calendar, sourceReleaseId };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const session = loadSession(args.session);
  const { rows, index } = await loadRows(args);
  const base = client(session);
  const call = args.stepUp
    ? async (method, route, expected, body) => {
        if (method === "POST" && /^\/editions\/[0-9a-f-]{36}\/publication$/.test(route)) await stepUp(session);
        return base(method, route, expected, body);
      }
    : base;
  const home = await call("GET", "?lessonKey=pilot.filters.probe", 200);
  if (home.mode !== "fixture" || home.contentOrigin !== "fictional_fixture" || home.publicationScope !== "fixture_private_evaluation") refuse("server:not_the_enabled_fictional_fixture");
  if (!home.roles?.includes("editorial_owner")) refuse("server:session_is_not_editorial_owner");
  if (home.filters?.lessonKey !== "pilot.filters.probe") refuse("server:no_exact_filters");
  const lookup = await lookupOf(call);
  let outcome = "failed";
  try {
    // per-row defaults (the calendar reference is per grade; the source release follows each row's visible edition)
    for (const row of rows) row._defaults = await defaultsFor(call, lookup, row.grade, row.date);
    const resume = parseResumeRequest("closed", undefined);
    for (const row of rows) {
      await planCorrect(call, [row], lookup, async () => row._defaults, resume, [index]);
      if (row.status === "to_create") refuse(`${row.slot}:first_publication_refused_by_this_tool`);
    }
    if (args.publish) {
      await publishCorrect(call, rows.filter((r) => r.status === "to_correct"), { ownerWords: () => OWNER_WORDS });
      const l2 = await lookupOf(call);
      for (const row of rows) {
        const vis = (await l2.keyed(row.lessonKey)).filter((e) => e.visible);
        if (vis.length !== 1) refuse(`${row.slot}:not_exactly_one_visible_after`);
        const v = await call("GET", `/editions/${vis[0].id}`, 200);
        if (canonicalJson(v.content) !== row.contentCanonical) refuse(`${row.slot}:visible_content_is_not_the_candidate`);
        row.visibleVersionNo = v.edition.versionNo;
        row.versionsKept = v.versions.length;
      }
    }
    outcome = "ok";
  } finally {
    const doc = {
      tool: "teka-p083-publish-candidates/1", origin: ORIGIN, mode: args.publish ? "correct-publish" : "correct-plan", resumePolicy: "closed", outcome,
      manifestSha256: sha256(readFileSync(args.manifest)), humanMediaApproval: "none",
      rows: rows.map((r) => ({ slot: r.slot, lessonKey: r.lessonKey, candidateFile: r.candidateFile, candidateSha256: r.candidateSha256, status: r.status ?? "not_checked",
        previousVersionNo: r.previousVersionNo ?? null, previousSha256: r.previousSha256 ?? null, versionNo: r.versionNo ?? null, contentSha256: r.contentSha256 ?? null,
        resumePolicy: r.resumePolicy ?? null, visibleVersionNo: r.visibleVersionNo ?? null, versionsKept: r.versionsKept ?? null })),
    };
    writeFileSync(args.receipt, `${JSON.stringify(doc, null, 1)}\n`, { flag: "wx", mode: 0o600 });
  }
  const n = (s) => rows.filter((r) => r.status === s).length;
  console.info(JSON.stringify({ rows: rows.length, corrected: n("corrected"), published: n("published"), alreadyCurrent: n("already_current"), toCorrect: n("to_correct"), outcome: "ok" }));
}

main().catch((e) => {
  console.error(`[publish-candidates] ${e instanceof Refusal || e instanceof CorrectionRefusal ? e.message : "failed: unexpected_error"}`);
  process.exitCode = 1;
});
