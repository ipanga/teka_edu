/**
 * `npm run test:privacy-gate` (and the first step of `npm run test:e2e`): the must-pass
 * test-artifact privacy gate of Phase 3B.3 (note BETTER_AUTH_2FA_REVIEW.md §10.1, scratch
 * proof 03 turned into a project test). It runs the PINNED Playwright on deliberate
 * failures carrying random NON-SECRET sentinels, in four variants:
 *   baseline                  no safeguard (positive control: the scan sees the channels)
 *   guarded_box_false_flag    project safeguards + PLAYWRIGHT_NO_COPY_PROMPT=1 (the MFA setup)
 *   guarded_box_false_NO_flag same without the flag (control: page snapshot leaks)
 *   guarded_box_true_flag     boxed step (location control only)
 * and asserts: every child exits non-zero; the chosen variant leaks nowhere (raw child
 * stdout/stderr, printed output, JSON errors/steps/stdout, error-context.md, file names)
 * and writes no media, while keeping the assertion locations; both controls leak.
 *
 * B3-PW-WORKER-ANSI: a second sentinel is SPLIT by colour codes in worker output, a step
 * title and an assertion error. Every channel is checked after escape removal (raw ESC and
 * JSON/text-escaped forms) and on the DECODED string values of the JSON report. Unsafe
 * controls prove the shape is real: in the baseline the worker records hold the value only
 * split (never as one piece) yet recoverable once decoded, the reporter re-joins it in its
 * own printed output, the former redaction (match without stripping) leaves it recoverable,
 * and the parent artifact scan finds and rewrites it.
 *
 * B3-E2E-EARLY-SECRET-ASSERTION: two LIVE-PATH variants run the live helper path itself
 * (tests/e2e/support/live.ts guard + liveTest + http, support/mfa readers and fillSecret)
 * against a fake server holding random values the child never receives: 12 deliberate
 * failures BEFORE any helper read (hidden key/QR/codes early assertions, action failure,
 * a real test timeout, Set-Cookie, a throwing request carrying a Cookie, helper/lost/late
 * answers, a typed value). The guarded variant must register every value before delivery
 * and stay clean everywhere with locations kept; the late-registration control must
 * expose every value kind. A static check refuses any live spec not using the guard.
 *
 * Phase 3C.4 private-Unicode LEARNING variants (before any live learning browser spec): the
 * same live helper path against a fake learning server whose private fictional values (an
 * accented multi-line note, a non-Latin name, observation / correction-link / child ids, a
 * history cursor) only that server holds; 11 deliberate failures each, under the default AND
 * the GitHub annotation reporters; the guarded run must register every value before any
 * failure and leave no piece of any form anywhere, the unsafe control must expose every kind.
 * Fix 04 (C4-SOURCE-CODEFRAME-PRIVATE): Playwright copies SOURCE lines around a failure into
 * error.snippet and error-context.md after secretStep; a fixed fictional name written next to
 * the unsafe control's failing line must reach both although registered, the guarded control
 * (same name imported from a data module) none; a static rule refuses any live spec whose
 * source holds a private learning fixture value (tests/e2e/support/learning-private.ts) or,
 * Phase 3D.3, a private editorial one (tests/e2e-editorial/support/private.ts).
 *
 * Child output is piped and redacted before anything is printed (scripts/e2e/redaction.ts).
 * Only booleans, counts, statuses and relative paths are printed; never a sentinel.
 */
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { createRegistry, deleteRegistry, loadRegistry, noColorEnv, redactOutput, redactWith, runCaptured, scanTree, stripAnsi, valueForms } from "./redaction";
import { learningPrivateLiterals } from "../../tests/e2e/support/learning-private";
import { editorialPrivateLiterals } from "../../tests/e2e-editorial/support/private";
import { GATE_SOURCE_NAME } from "../../tests/e2e-privacy-gate/learning-source-private";

const ROOT = path.resolve(import.meta.dirname, "../..");
const GATE_DIR = "tests/e2e-privacy-gate";
const OUT_ROOT = path.join(ROOT, "test-results/privacy-gate");
const TESTS_PER_SPEC = 3;

type Variant = { label: string; mode: "baseline" | "guarded"; box: boolean; flag: boolean };
const VARIANTS: Variant[] = [
  { label: "baseline", mode: "baseline", box: false, flag: false },
  { label: "guarded_box_false_flag", mode: "guarded", box: false, flag: true },
  { label: "guarded_box_false_NO_flag", mode: "guarded", box: false, flag: false },
  { label: "guarded_box_true_flag", mode: "guarded", box: true, flag: true },
];

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const e of readdirSync(dir)) {
    const p = path.join(dir, e);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

/** Every string value of a decoded JSON document (keys included), escape sequences removed. */
function decodedStrings(value: unknown): string[] {
  const out: string[] = [];
  const visit = (v: unknown) => {
    if (typeof v === "string") out.push(stripAnsi(v));
    else if (Array.isArray(v)) v.forEach(visit);
    else if (v && typeof v === "object")
      for (const [k, x] of Object.entries(v)) {
        out.push(stripAnsi(k));
        visit(x);
      }
  };
  visit(value);
  return out;
}

/** A value is present when it appears in one decoded string or in their concatenation (a value split across chunks). */
function decodedHas(value: unknown, needle: string): boolean {
  const strings = decodedStrings(value);
  return strings.some((s) => s.includes(needle)) || strings.join("").includes(needle);
}

type JsonStep = { title?: string; error?: unknown; steps?: JsonStep[] };
type JsonResult = { status?: string; errors?: { location?: { file: string; line: number } }[]; stdout?: unknown[]; steps?: JsonStep[] };
type JsonSuite = { suites?: JsonSuite[]; specs?: { title: string; tests?: { results?: JsonResult[] }[] }[] };

function results(report: { suites?: JsonSuite[] } | null): { title: string; res: JsonResult }[] {
  const out: { title: string; res: JsonResult }[] = [];
  const visit = (s: JsonSuite) => {
    for (const c of s.suites ?? []) visit(c);
    for (const spec of s.specs ?? []) for (const t of spec.tests ?? []) for (const res of t.results ?? []) out.push({ title: spec.title, res });
  };
  for (const s of report?.suites ?? []) visit(s);
  return out;
}

/** Where one sentinel is visible: as one contiguous piece in the raw text, or recoverable after escape removal / JSON decoding. */
function exposure(value: string, ch: { stdout: string; stderr: string; printed: string; reportText: string; report: unknown; contexts: string[]; textFiles: string[]; files: string[] }) {
  return {
    rawStdoutContiguous: ch.stdout.includes(value),
    rawOutputRecoverable: stripAnsi(ch.stdout + ch.stderr).includes(value),
    printedRecoverable: stripAnsi(ch.printed).includes(value),
    reportTextContiguous: ch.reportText.includes(value),
    reportTextRecoverable: stripAnsi(ch.reportText).includes(value),
    reportDecodedRecoverable: ch.report !== null && decodedHas(ch.report, value),
    errorContextRecoverable: ch.contexts.some((t) => stripAnsi(t).includes(value)),
    anyTextFileRecoverable: ch.textFiles.some((f) => stripAnsi(readFileSync(f, "utf8")).includes(value)),
    anyFileNameContains: ch.files.some((f) => f.includes(value)),
  };
}

async function runVariant(v: Variant) {
  const sentinel = `TEKAGATE${randomBytes(10).toString("hex")}`;
  const ansi = `TEKAANSI${randomBytes(10).toString("hex")}`;
  const values = [sentinel, ansi];
  const out = path.join(OUT_ROOT, v.label);
  rmSync(out, { recursive: true, force: true });
  const reg = createRegistry(ROOT, `gate-${v.label}`);
  try {
    // The parent knows the values (as for real MFA runs, through the private registry).
    for (const s of values) appendFileSync(reg.file, `${JSON.stringify(s)}\n`);
    // Same colour policy as the E2E runner: NO_COLOR=1, FORCE_COLOR removed.
    const env: NodeJS.ProcessEnv = noColorEnv({
      ...process.env,
      PRIVACY_GATE_MODE: v.mode,
      PRIVACY_GATE_OUT: path.relative(path.join(ROOT, GATE_DIR), out),
      PRIVACY_GATE_BOX: v.box ? "1" : "0",
      TEKA_PRIVACY_SENTINEL: sentinel,
      TEKA_PRIVACY_ANSI_SENTINEL: ansi,
      TEKA_SECRET_REGISTRY: reg.file,
      CI: "1",
    });
    if (v.flag) env.PLAYWRIGHT_NO_COPY_PROMPT = "1";
    else delete env.PLAYWRIGHT_NO_COPY_PROMPT;
    const child = await runCaptured("npx", ["playwright", "test", "-c", path.join(GATE_DIR, "playwright.config.ts")], { cwd: ROOT, env });
    // Exactly what the runners print (emitRedacted): escape removal, then redaction.
    const printed = redactOutput(values, child.stdout) + redactOutput(values, child.stderr);
    let report: { suites?: JsonSuite[] } | null = null;
    const reportFile = path.join(out, "report.json");
    let reportText = "";
    if (existsSync(reportFile)) {
      reportText = readFileSync(reportFile, "utf8");
      report = JSON.parse(reportText) as { suites?: JsonSuite[] };
    }
    const files = walk(out);
    const contexts = files.filter((f) => f.endsWith("error-context.md")).map((f) => readFileSync(f, "utf8"));
    const media = files.filter((f) => /\.(png|jpe?g|webm|zip)$/i.test(f)).map((f) => path.relative(out, f));
    const textFiles = files.filter((f) => !/\.(png|jpe?g|webm|zip)$/i.test(f));
    const specText = readFileSync(path.join(ROOT, GATE_DIR, "guarded.spec.ts"), "utf8").split("\n");
    const assertionLine = specText.findIndex((l) => l.includes("GATE-ASSERTION-LINE")) + 1;
    const ansiAssertionLine = specText.findIndex((l) => l.includes("GATE-ANSI-LINE")) + 1;
    const channels = { stdout: child.stdout, stderr: child.stderr, printed, reportText, report, contexts, textFiles, files };
    const tests = results(report).map(({ title, res }) => ({
      title,
      status: res.status ?? "unknown",
      errorsContainSentinel: values.some((s) => decodedHas(res.errors ?? [], s)),
      errorsRedactedMarker: JSON.stringify(res.errors ?? []).includes("[secret]"),
      errorLocationLine: res.errors?.[0]?.location?.line ?? null,
      errorLocationFile: res.errors?.[0]?.location ? path.basename(res.errors[0].location.file) : null,
      stdoutContainsSentinel: values.some((s) => decodedHas(res.stdout ?? [], s)),
      // Steps are checked recursively, titles and errors, on decoded values.
      stepsContainSentinel: values.some((s) => decodedHas(res.steps ?? [], s)),
      ansiInErrors: decodedHas(res.errors ?? [], ansi),
      ansiInSteps: decodedHas(res.steps ?? [], ansi),
      ansiInStdout: decodedHas(res.stdout ?? [], ansi),
    }));
    const plainExposure = exposure(sentinel, channels);
    const ansiExposure = exposure(ansi, channels);
    // Unsafe control: the former matching WITHOUT escape removal, applied to the records the
    // worker captured (the JSON report): the split value survives it.
    const formerRedactionLeavesAnsiRecoverable = stripAnsi(redactWith(values, reportText)).includes(ansi);
    // Unsafe control for the parent scan: run it on this variant's artifacts (they are deleted afterwards).
    const scanHits = scanTree(out, values).length;
    const afterScanRecoverable = walk(out)
      .filter((f) => !/\.(png|jpe?g|webm|zip)$/i.test(f))
      .some((f) => values.some((s) => stripAnsi(readFileSync(f, "utf8")).includes(s)));
    return {
      label: v.label,
      childExitStatus: child.status,
      jsonReportPresent: report !== null,
      errorContextCount: contexts.length,
      errorContextPageSnapshot: contexts.some((t) => t.includes("# Page snapshot")),
      plain: plainExposure,
      ansi: ansiExposure,
      formerRedactionLeavesAnsiRecoverable,
      printedHasRedactionMarker: printed.includes("[secret]"),
      scanHits,
      afterScanRecoverable,
      mediaFiles: media,
      assertionLine,
      ansiAssertionLine,
      tests,
    };
  } finally {
    deleteRegistry(reg);
  }
}

type Run = Awaited<ReturnType<typeof runVariant>>;
type Exposure = Run["plain"];

/*
 * LIVE-PATH variants (B3-E2E-EARLY-SECRET-ASSERTION). The values exist only in the fake
 * server's environment and in this parent: the Playwright child (runner and worker) never
 * receives them, as with live MFA material known only to the real server. live-guarded
 * uses the SAME support/live guard, liveTest, http and support/mfa helpers as the live
 * specs; live-unsafe is the late-registration positive control. A value counts as exposed
 * when any 8-character piece of it is recoverable (raw or ANSI-stripped output, decoded
 * JSON report, error-context, any written file or name), so a truncated preview counts.
 */
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const LIVE_WINDOW = 8;

type LiveValues = { key: string; grouped: string; qrMark: string; codes: string[]; cookie: string; jsCookie: string; fill: string };

function liveValues(): LiveValues {
  const key = [...randomBytes(32)].map((b) => BASE32[b % 32]).join("");
  const alnum = "abcdefghijklmnopqrstuvwxyz0123456789";
  const part = () => [...randomBytes(5)].map((b) => alnum[b % alnum.length]).join("");
  return {
    key,
    grouped: key.replace(/(.{4})(?=.)/g, "$1 "),
    qrMark: `QRMARK${randomBytes(12).toString("hex")}`,
    // Two legacy-shaped (5-5) and, Phase 4 Stage 4.0, two A2-shaped (five groups of five)
    // NONSECRET sentinel codes: the guard must register both shapes before any failure.
    codes: [
      ...Array.from({ length: 2 }, () => `${part()}-${part()}`),
      ...Array.from({ length: 2 }, () => Array.from({ length: 5 }, part).join("-")),
    ],
    cookie: `CK${randomBytes(16).toString("hex")}`,
    jsCookie: `JS${randomBytes(16).toString("hex")}`,
    fill: `FILL${randomBytes(10).toString("hex")}`,
  };
}

function windows(value: string): string[] {
  if (value.length <= LIVE_WINDOW) return [value];
  const out: string[] = [];
  for (let i = 0; i + LIVE_WINDOW <= value.length; i++) out.push(value.slice(i, i + LIVE_WINDOW));
  return out;
}

/** The pieces searched for, per value kind (never printed). */
function livePieces(v: LiveValues): Record<string, string[]> {
  return {
    manualKey: [...windows(v.key), ...windows(v.grouped)],
    qr: windows(v.qrMark),
    recoveryCodes: v.codes.flatMap(windows),
    setCookie: windows(v.cookie),
    requestCookie: windows(v.jsCookie),
    typedValue: windows(v.fill),
  };
}

async function startLiveServer(v: LiveValues): Promise<{ base: string; stop: () => void }> {
  const child = spawn(process.execPath, [path.join(ROOT, GATE_DIR, "live-server.mjs")], {
    cwd: ROOT,
    stdio: ["ignore", "pipe", "pipe"],
    // Only the server receives the values.
    env: { LIVE_KEY: v.key, LIVE_QR_MARK: v.qrMark, LIVE_CODES: v.codes.join(","), LIVE_COOKIE: v.cookie, LIVE_JS_COOKIE: v.jsCookie, LIVE_FILL: v.fill } as unknown as NodeJS.ProcessEnv,
  });
  const port = await new Promise<number>((resolve, reject) => {
    let buf = "";
    const timer = setTimeout(() => reject(new Error("live gate server did not start")), 10_000);
    child.stdout.on("data", (c: Buffer) => {
      buf += c.toString("utf8");
      const m = /PORT (\d+)/.exec(buf);
      if (m) {
        clearTimeout(timer);
        resolve(Number(m[1]));
      }
    });
    child.on("exit", () => reject(new Error("live gate server exited")));
  });
  return { base: `http://127.0.0.1:${port}`, stop: () => child.kill("SIGTERM") };
}

async function runLiveVariant(label: string, mode: "live-guarded" | "live-unsafe") {
  const values = liveValues();
  const pieces = livePieces(values);
  const out = path.join(OUT_ROOT, label);
  rmSync(out, { recursive: true, force: true });
  const reg = createRegistry(ROOT, `gate-${label}`);
  const server = await startLiveServer(values);
  try {
    const env: NodeJS.ProcessEnv = noColorEnv({
      ...process.env,
      PRIVACY_GATE_MODE: mode,
      PRIVACY_GATE_OUT: path.relative(path.join(ROOT, GATE_DIR), out),
      E2E_BASE_URL: server.base,
      TEKA_SECRET_REGISTRY: reg.file,
      PLAYWRIGHT_NO_COPY_PROMPT: "1",
      CI: "1",
    });
    for (const k of Object.keys(env)) if (k.startsWith("LIVE_") || k.startsWith("TEKA_PRIVACY_")) delete env[k];
    const workerEnvHasValues = Object.values(env).some((x) => typeof x === "string" && Object.values(pieces).some((ps) => ps.some((p) => x.includes(p))));
    const child = await runCaptured("npx", ["playwright", "test", "-c", path.join(GATE_DIR, "playwright.config.ts")], { cwd: ROOT, env });
    // Exactly what the E2E runner prints: escape removal, then the worker's registrations.
    const registered = loadRegistry(reg.file);
    const printed = redactOutput(registered, child.stdout) + redactOutput(registered, child.stderr);
    const reportFile = path.join(out, "report.json");
    let reportText = "";
    let report: { suites?: JsonSuite[] } | null = null;
    if (existsSync(reportFile)) {
      reportText = readFileSync(reportFile, "utf8");
      report = JSON.parse(reportText) as { suites?: JsonSuite[] };
    }
    const files = walk(out);
    const contexts = files.filter((f) => f.endsWith("error-context.md")).map((f) => readFileSync(f, "utf8"));
    const media = files.filter((f) => /\.(png|jpe?g|webm|zip)$/i.test(f)).map((f) => path.relative(out, f));
    const textFiles = files.filter((f) => !/\.(png|jpe?g|webm|zip)$/i.test(f)).map((f) => stripAnsi(readFileSync(f, "utf8")));
    const raw = stripAnsi(child.stdout + child.stderr);
    const printedPlain = stripAnsi(printed);
    const reportPlain = stripAnsi(reportText);
    const decoded = report === null ? "" : decodedStrings(report).join("\n");
    const has = (ps: string[], text: string) => ps.some((p) => text.includes(p));
    const exposure = Object.fromEntries(
      Object.entries(pieces).map(([kind, ps]) => [
        kind,
        {
          rawOutput: has(ps, raw),
          printed: has(ps, printedPlain),
          reportText: has(ps, reportPlain),
          reportDecoded: has(ps, decoded),
          errorContext: contexts.some((t) => has(ps, stripAnsi(t))),
          anyTextFile: textFiles.some((t) => has(ps, t)),
          anyFileName: files.some((f) => has(ps, f)),
        },
      ]),
    ) as Record<string, Record<string, boolean>>;
    // Which values the guard registered BEFORE the failures (compared here, never printed).
    const registeredKinds = {
      manualKey: registered.includes(values.key) && registered.includes(values.grouped),
      qrSvgWithMark: registered.some((r) => r.includes(values.qrMark)),
      recoveryCodes: values.codes.every((c) => registered.includes(c)),
      setCookie: registered.includes(values.cookie),
      requestCookie: registered.includes(values.jsCookie),
      typedValue: registered.includes(values.fill),
    };
    const specText = readFileSync(path.join(ROOT, GATE_DIR, `${mode}.spec.ts`), "utf8").split("\n");
    const assertionLine = specText.findIndex((l) => l.includes("LIVE-ASSERTION-LINE")) + 1;
    const tests = results(report).map(({ title, res }) => ({
      title,
      status: res.status ?? "unknown",
      errorLocationFile: res.errors?.[0]?.location ? path.basename(res.errors[0].location.file) : null,
      errorLocationLine: res.errors?.[0]?.location?.line ?? null,
      errorsRedactedMarker: JSON.stringify(res.errors ?? []).includes("[secret]"),
    }));
    const scanHits = scanTree(out, Object.values(pieces).flat()).length;
    return {
      label,
      childExitStatus: child.status,
      jsonReportPresent: report !== null,
      workerEnvHasValues,
      exposure,
      registeredKinds,
      registeredCount: registered.length,
      mediaFiles: media,
      assertionLine,
      scanHits,
      tests,
    };
  } finally {
    server.stop();
    deleteRegistry(reg);
  }
}

/**
 * Static part of the gate: every E2E spec handling live material (it imports support/mfa or
 * support/live) must use the guarded fixture, so CI cannot run the unsafe pattern: secrets
 * imported first, `test`/`liveTest` from support/live and NOT Playwright's own `test`, no
 * raw `browser.newContext(` (guardedContext/guardedPage), no own route handler that could
 * deliver an answer around the guard, no soft assertion. Returns per-file booleans only.
 */
function specRules(src: string, prefix: string) {
  const firstImport = /^import[^\n]*$/m.exec(src)?.[0] ?? "";
  const esc = prefix.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  return {
    secretsImportedFirst: firstImport.includes(`"${prefix}support/secrets"`),
    guardedTestFromLive: new RegExp(`import\\s*\\{[^}]*\\b(liveTest|test)\\b[^}]*\\}\\s*from\\s*"${esc}support/live"`).test(src),
    noPlaywrightTest: !/import\s*\{[^}]*(^|[\s,{])test\b[^}]*\}\s*from\s*"@playwright\/test"/.test(src),
    noRawNewContext: !/\bbrowser\.newContext\(/.test(src),
    noOwnRoute: !/\.(route|routeFromHAR|routeWebSocket)\(/.test(src),
    noSoftAssertion: !/expect\.soft\(/.test(src),
  };
}

/**
 * Phase 3D.3: the guarded spec folders. tests/e2e (default invocation) and tests/e2e-editorial
 * (the separate editorial fixture-mode invocation, which imports the same support modules as
 * "../e2e/support/..."): every spec of both is held to the same rules.
 */
const SPEC_DIRS: [dir: string, prefix: string, label: string][] = [
  ["tests/e2e", "./", ""],
  ["tests/e2e-editorial", "../e2e/", "e2e-editorial/"],
];
const usesLiveSupport = (src: string, prefix: string) => new RegExp(`from "${prefix.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}support/(mfa|live)"`).test(src);

function liveSpecGuardCheck(): { files: number; ok: boolean; perFile: Record<string, Record<string, boolean>>; unsafeControlRejected: boolean; guardedGateSpecAccepted: boolean } {
  const perFile: Record<string, Record<string, boolean>> = {};
  for (const [d, prefix, label] of SPEC_DIRS) {
    const dir = path.join(ROOT, d);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".spec.ts"))) {
      const src = readFileSync(path.join(dir, f), "utf8");
      if (!usesLiveSupport(src, prefix)) continue;
      perFile[`${label}${f}`] = specRules(src, prefix);
    }
  }
  const ok = Object.keys(perFile).length > 0 && Object.values(perFile).every((c) => Object.values(c).every(Boolean));
  // Controls on the gate's own specs (prefix ../e2e/): the unsafe one must be rejected,
  // the guarded one (the live helper path) accepted apart from its side-effect import form.
  const gateRules = (name: string) => specRules(readFileSync(path.join(ROOT, GATE_DIR, name), "utf8"), "../e2e/");
  const unsafe = gateRules("live-unsafe.spec.ts");
  const guarded = gateRules("live-guarded.spec.ts");
  return {
    files: Object.keys(perFile).length,
    ok,
    perFile,
    unsafeControlRejected: !unsafe.guardedTestFromLive && !unsafe.noPlaywrightTest && !unsafe.noOwnRoute,
    guardedGateSpecAccepted: guarded.guardedTestFromLive && guarded.noPlaywrightTest && guarded.noRawNewContext && guarded.noOwnRoute && guarded.noSoftAssertion,
  };
}

/*
 * LEARNING variants (Phase 3C.4, private-Unicode Playwright gate, BEFORE any live learning
 * browser spec): the live helper path against the gate's fake LEARNING server, whose private
 * fictional values (a multi-line accented French note with narrow no-break spaces, guillemets
 * and "%", a non-Latin child name, a NAMED observation id, a correction-link id, an opaque
 * history cursor, a child id in API paths) the Playwright child never receives. Each runs
 * under the default reporters (GITHUB_ACTIONS removed) AND under GITHUB_ACTIONS=true with
 * Playwright's GitHub annotation reporter added (workflow-command escaping: "%" -> "%25",
 * LF -> "%0A"). A value counts as exposed when any FRAGMENT-character piece of any of its
 * whole forms (raw, URL-encoded, JSON / loupe / GitHub-escaped) or of any of its lines is
 * found, so an abbreviated preview counts. The unsafe control must expose every kind.
 */
const LEARN_TESTS = 11;
const FRAGMENT = 8;
const REPORTERS = ["default", "github"] as const;
type Reporter = (typeof REPORTERS)[number];

function learningValues() {
  // Distinct random parts per value, so a hit of one value is never counted for another.
  const n = randomBytes(6).toString("hex");
  const m = randomBytes(6).toString("hex");
  const p = randomBytes(6).toString("hex");
  const note =`Zoé ${n} hésite : « l'élève a compté trois peluches », réussi à 80 %, d'accord ?\nDeuxième ligne fictive ${m} : très bien.`;
  return {
    note,
    lines: note.split("\n"),
    name: `Ngɔ́lɔ Mbuyí-Kalala ${p} (fictif)`,
    obs: randomUUID(),
    link: randomUUID(),
    child: randomUUID(),
    cursor: Buffer.from(JSON.stringify(["2026-10-22", "2026-10-27T10:00:00.123456Z", randomUUID()])).toString("base64url"),
  };
}
type LearningValues = ReturnType<typeof learningValues>;

function pieces(value: string): string[] {
  const out = new Set<string>();
  for (const f of valueForms(value)) {
    if (f.length <= FRAGMENT) out.add(f);
    for (let i = 0; i + FRAGMENT <= f.length; i++) out.add(f.slice(i, i + FRAGMENT));
  }
  return [...out];
}

function learningPieces(v: LearningValues): Record<string, string[]> {
  return {
    note: [...pieces(v.note), ...v.lines.flatMap(pieces)],
    name: pieces(v.name),
    observationId: pieces(v.obs),
    correctionLink: pieces(v.link),
    cursor: pieces(v.cursor),
    childId: pieces(v.child),
    // Fixed fictional name of the source code-frame control (not served: written in a spec source).
    sourceLiteral: pieces(GATE_SOURCE_NAME),
  };
}

async function startLearningServer(v: LearningValues): Promise<{ base: string; stop: () => void }> {
  const child = spawn(process.execPath, [path.join(ROOT, GATE_DIR, "learning-server.mjs")], {
    cwd: ROOT,
    stdio: ["ignore", "pipe", "pipe"],
    // Only the server receives the values.
    env: { LEARN_NOTE: v.note, LEARN_NAME: v.name, LEARN_OBS_ID: v.obs, LEARN_LINK_ID: v.link, LEARN_CHILD_ID: v.child, LEARN_CURSOR: v.cursor } as unknown as NodeJS.ProcessEnv,
  });
  const port = await new Promise<number>((resolve, reject) => {
    let buf = "";
    const timer = setTimeout(() => reject(new Error("learning gate server did not start")), 10_000);
    child.stdout.on("data", (c: Buffer) => {
      buf += c.toString("utf8");
      const mm = /PORT (\d+)/.exec(buf);
      if (mm) {
        clearTimeout(timer);
        resolve(Number(mm[1]));
      }
    });
    child.on("exit", () => reject(new Error("learning gate server exited")));
  });
  return { base: `http://127.0.0.1:${port}`, stop: () => child.kill("SIGTERM") };
}

async function runLearningVariant(mode: "learning-guarded" | "learning-unsafe", reporter: Reporter) {
  const label = `${mode.replace("-", "_")}_${reporter}`;
  const values = learningValues();
  const kinds = learningPieces(values);
  const out = path.join(OUT_ROOT, label);
  rmSync(out, { recursive: true, force: true });
  const reg = createRegistry(ROOT, `gate-${label}`);
  const server = await startLearningServer(values);
  try {
    const env: NodeJS.ProcessEnv = noColorEnv({
      ...process.env,
      PRIVACY_GATE_MODE: mode,
      PRIVACY_GATE_OUT: path.relative(path.join(ROOT, GATE_DIR), out),
      E2E_BASE_URL: server.base,
      TEKA_SECRET_REGISTRY: reg.file,
      PLAYWRIGHT_NO_COPY_PROMPT: "1",
      CI: "1",
    });
    for (const k of Object.keys(env)) if (k.startsWith("LEARN_") || k.startsWith("LIVE_") || k.startsWith("TEKA_PRIVACY_")) delete env[k];
    if (reporter === "github") {
      env.GITHUB_ACTIONS = "true";
      env.PRIVACY_GATE_REPORTER = "github";
    } else {
      delete env.GITHUB_ACTIONS;
      delete env.PRIVACY_GATE_REPORTER;
    }
    const all = Object.values(kinds).flat();
    const workerEnvHasValues = Object.values(env).some((x) => typeof x === "string" && [values.note, values.name, values.obs, values.link, values.child, values.cursor].some((p) => x.includes(p)));
    const child = await runCaptured("npx", ["playwright", "test", "-c", path.join(GATE_DIR, "playwright.config.ts")], { cwd: ROOT, env });
    const registered = loadRegistry(reg.file);
    const printed = redactOutput(registered, child.stdout) + redactOutput(registered, child.stderr);
    const reportFile = path.join(out, "report.json");
    let reportText = "";
    let report: { suites?: JsonSuite[] } | null = null;
    if (existsSync(reportFile)) {
      reportText = readFileSync(reportFile, "utf8");
      report = JSON.parse(reportText) as { suites?: JsonSuite[] };
    }
    const files = walk(out);
    const contexts = files.filter((f) => f.endsWith("error-context.md")).map((f) => readFileSync(f, "utf8"));
    const media = files.filter((f) => /\.(png|jpe?g|webm|zip)$/i.test(f)).map((f) => path.relative(out, f));
    const textFiles = files.filter((f) => !/\.(png|jpe?g|webm|zip)$/i.test(f)).map((f) => stripAnsi(readFileSync(f, "utf8")));
    const raw = stripAnsi(child.stdout + child.stderr);
    const printedPlain = stripAnsi(printed);
    const reportPlain = stripAnsi(reportText);
    const decoded = report === null ? "" : decodedStrings(report).join("\n");
    const has = (ps: string[], text: string) => ps.some((p) => text.includes(p));
    const exposure = Object.fromEntries(
      Object.entries(kinds).map(([kind, ps]) => [
        kind,
        {
          rawOutput: has(ps, raw),
          printed: has(ps, printedPlain),
          reportText: has(ps, reportPlain),
          reportDecoded: has(ps, decoded),
          errorContext: contexts.some((t) => has(ps, stripAnsi(t))),
          anyTextFile: textFiles.some((t) => has(ps, t)),
          anyFileName: files.some((f) => has(ps, f)),
        },
      ]),
    ) as Record<string, Record<string, boolean>>;
    // Registered as PRIVATE before the failures (compared here, never printed).
    const priv = registered.privateValues ?? new Set<string>();
    const registeredKinds = {
      note: priv.has(values.note),
      name: priv.has(values.name),
      observationId: priv.has(values.obs),
      correctionLink: priv.has(values.link),
      cursor: priv.has(values.cursor),
      childId: priv.has(values.child),
      sourceLiteral: priv.has(GATE_SOURCE_NAME),
    };
    const specText = readFileSync(path.join(ROOT, GATE_DIR, "learning-guarded.spec.ts"), "utf8").split("\n");
    const assertionLine = specText.findIndex((l) => l.includes("LEARN-ASSERTION-LINE")) + 1;
    const tests = results(report).map(({ title, res }) => ({
      title,
      status: res.status ?? "unknown",
      errorLocationFile: res.errors?.[0]?.location ? path.basename(res.errors[0].location.file) : null,
      errorLocationLine: res.errors?.[0]?.location?.line ?? null,
      errorsRedactedMarker: JSON.stringify(res.errors ?? []).includes("[secret]"),
    }));
    // C4-SOURCE-CODEFRAME-PRIVATE: the two code frames Playwright builds from the spec SOURCE.
    const snippets: string[] = [];
    const collectSnippets = (x: unknown): void => {
      if (Array.isArray(x)) x.forEach(collectSnippets);
      else if (x && typeof x === "object")
        for (const [k, y] of Object.entries(x)) {
          if (k === "snippet" && typeof y === "string") snippets.push(stripAnsi(y));
          else collectSnippets(y);
        }
    };
    collectSnippets(report);
    const testSources = contexts.map((t) => stripAnsi(t).split("# Test source")[1] ?? "");
    const sourceLiteral = {
      inReportSnippet: snippets.some((t) => has(kinds.sourceLiteral!, t)),
      inErrorContextTestSource: testSources.some((t) => has(kinds.sourceLiteral!, t)),
    };
    const ghData = (s: string) => s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
    const annotations = (raw.match(/^::error /gm) ?? []).length;
    const scanHits = scanTree(out, all).length;
    return {
      label,
      mode,
      reporter,
      childExitStatus: child.status,
      jsonReportPresent: report !== null,
      workerEnvHasValues,
      exposure,
      registeredKinds,
      mediaFiles: media,
      assertionLine,
      annotations,
      // Pieces of the GitHub-escaped note ("%" -> "%25", LF -> "%0A") printed in the raw output (workflow-command annotations).
      rawGithubEscapedNotePieces: pieces(ghData(values.note)).filter((x) => x.includes("%25") || x.includes("%0A")).filter((x) => raw.includes(x)).length,
      rawHasNoteLinesApart: values.lines.every((l) => raw.includes(l)),
      printedHasRedactionMarker: printed.includes("[secret]"),
      sourceLiteral,
      scanHits,
      tests,
    };
  } finally {
    server.stop();
    deleteRegistry(reg);
  }
}

/** The static rule: whether a spec source holds one of the private fixture literals. */
const holdsPrivateLiteral = (src: string, literals: readonly string[]) => literals.some((l) => src.includes(l));

/**
 * The unsafe editorial control (in memory only, never written to disk): the real editorial spec
 * with ONE private name written as a literal into a live assertion, next to its first `await
 * expect(` line, exactly where a failure would copy the source into its code frame.
 */
function withLiteralBesideAssertion(src: string, literal: string): string {
  const lines = src.split("\n");
  const at = lines.findIndex((l) => l.includes("await expect("));
  lines.splice(at + 1, 0, `  await expect(page.getByText(${JSON.stringify(literal)})).toBeVisible();`);
  return lines.join("\n");
}

const EDITORIAL_SPEC = "tests/e2e-editorial/editorial.spec.ts";

/**
 * Static part (C4-SOURCE-CODEFRAME-PRIVATE): no live spec source holds a private fixture value
 * (whole value, name part or note line of tests/e2e/support/learning-private.ts and, Phase 3D.3
 * Root finding D3-EDITORIAL-PRIVATE-SOURCE-LITERALS, of tests/e2e-editorial/support/private.ts),
 * since any failure within 100 lines copies that source into its artifacts. Controls: the
 * gate's unsafe learning spec, which writes its fixed name literally, is refused; the guarded
 * one, which imports it, accepted. Editorial controls: the real editorial spec, which imports
 * its names from ./support/private, is accepted; the same source with any ONE editorial name
 * written beside a live assertion is refused. Booleans and counts only.
 */
function sourceLiteralCheck() {
  const learning = learningPrivateLiterals();
  const editorial = editorialPrivateLiterals();
  const literals = [...learning, ...editorial];
  const perFile: Record<string, boolean> = {};
  for (const [d, prefix, label] of SPEC_DIRS) {
    const dir = path.join(ROOT, d);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".spec.ts"))) {
      const src = readFileSync(path.join(dir, f), "utf8");
      if (!usesLiveSupport(src, prefix)) continue;
      perFile[`${label}${f}`] = !holdsPrivateLiteral(src, literals);
    }
  }
  const gateSrc = (name: string) => readFileSync(path.join(ROOT, GATE_DIR, name), "utf8");
  const edSpec = readFileSync(path.join(ROOT, EDITORIAL_SPEC), "utf8");
  return {
    literals: literals.length,
    learningLiterals: learning.length,
    editorialLiterals: editorial.length,
    files: Object.keys(perFile).length,
    ok: learning.length > 0 && editorial.length > 0 && Object.keys(perFile).length > 0 && Object.values(perFile).every(Boolean),
    perFile,
    unsafeControlRejected: gateSrc("learning-unsafe.spec.ts").includes(GATE_SOURCE_NAME),
    guardedControlAccepted: !gateSrc("learning-guarded.spec.ts").includes(GATE_SOURCE_NAME),
    editorialSpecChecked: perFile[`e2e-editorial/${path.basename(EDITORIAL_SPEC)}`] !== undefined,
    editorialGuardedControlAccepted: !holdsPrivateLiteral(edSpec, literals) && edSpec.includes('from "./support/private"'),
    editorialUnsafeControlRejected: editorial.length > 0 && editorial.every((l) => holdsPrivateLiteral(withLiteralBesideAssertion(edSpec, l), literals)),
  };
}

const LIVE_TESTS = 12;
type LiveRun = Awaited<ReturnType<typeof runLiveVariant>>;
type LearningRun = Awaited<ReturnType<typeof runLearningVariant>>;
const exposedAnywhere = (e: Record<string, boolean>) => Object.values(e).some(Boolean);

const leaksNowhere = (e: Exposure) =>
  !e.rawStdoutContiguous &&
  !e.rawOutputRecoverable &&
  !e.printedRecoverable &&
  !e.reportTextRecoverable &&
  !e.reportDecodedRecoverable &&
  !e.errorContextRecoverable &&
  !e.anyTextFileRecoverable &&
  !e.anyFileNameContains;

/** `summaryName` (Phase 3D.3): the editorial invocation keeps its own summary file, never overwriting the default one. */
export async function runPrivacyGate(summaryName = "summary.json"): Promise<{ pass: boolean; summary: Record<string, unknown> }> {
  mkdirSync(OUT_ROOT, { recursive: true });
  const runs: Run[] = [];
  for (const v of VARIANTS) runs.push(await runVariant(v));
  const liveGuarded: LiveRun = await runLiveVariant("live_guarded", "live-guarded");
  const liveUnsafe: LiveRun = await runLiveVariant("live_unsafe", "live-unsafe");
  const learning: LearningRun[] = [];
  for (const rep of REPORTERS) {
    learning.push(await runLearningVariant("learning-guarded", rep));
    learning.push(await runLearningVariant("learning-unsafe", rep));
  }
  const learn = (mode: string, rep: Reporter) => learning.find((r) => r.mode === mode && r.reporter === rep)!;
  const learnFailedAll = (r: LearningRun) => r.childExitStatus !== 0 && r.jsonReportPresent && r.tests.length === LEARN_TESTS && r.tests.every((t) => t.status === "failed" || t.status === "timedOut");
  const specGuard = liveSpecGuardCheck();
  const sourceRule = sourceLiteralCheck();
  const liveFailedAll = (r: LiveRun) =>
    r.childExitStatus !== 0 && r.jsonReportPresent && r.tests.length === LIVE_TESTS && r.tests.every((t) => t.status === "failed" || t.status === "timedOut");
  const by = Object.fromEntries(runs.map((r) => [r.label, r]));
  const base = by.baseline!;
  const chosen = by.guarded_box_false_flag!;
  const noFlag = by.guarded_box_false_NO_flag!;
  const boxed = by.guarded_box_true_flag!;
  const clean = (r: Run) =>
    leaksNowhere(r.plain) &&
    leaksNowhere(r.ansi) &&
    r.mediaFiles.length === 0 &&
    r.scanHits === 0 &&
    r.tests.every((t) => !t.errorsContainSentinel && !t.stdoutContainsSentinel && !t.stepsContainSentinel);
  const find = (r: Run, title: string) => r.tests.find((t) => t.title === title);
  const secretTest = (r: Run) => find(r, "guarded expected failure");
  const ansiTest = (r: Run) => find(r, "guarded ANSI-split failure");
  const baseAnsi = find(base, "baseline ANSI-split failure");
  const checks = {
    every_child_failed_nonzero: runs.every((r) => r.childExitStatus !== 0),
    every_report_has_all_failed_tests: runs.every((r) => r.jsonReportPresent && r.tests.length === TESTS_PER_SPEC && r.tests.every((t) => t.status === "failed")),
    printed_output_never_contains_sentinel: runs.every((r) => !r.plain.printedRecoverable && !r.ansi.printedRecoverable),
    baseline_control_leaks_stdout_json_context: base.plain.rawStdoutContiguous && base.plain.reportTextRecoverable && base.plain.errorContextRecoverable,
    baseline_control_writes_failure_screenshot: base.mediaFiles.length > 0,
    // B3-PW-WORKER-ANSI positive unsafe controls.
    // The worker records hold the value split (never as one piece) yet recoverable once decoded.
    baseline_ansi_value_is_split_in_worker_records: !base.ansi.reportTextContiguous && base.ansi.reportDecodedRecoverable,
    // The reporter itself strips the codes when printing (NO_COLOR): the value is re-joined in raw output.
    baseline_reporter_rejoins_ansi_value_in_raw_output: base.ansi.rawStdoutContiguous,
    baseline_ansi_value_recoverable_in_decoded_json_errors_steps_stdout: baseAnsi?.ansiInErrors === true && baseAnsi.ansiInSteps && baseAnsi.ansiInStdout,
    baseline_ansi_value_recoverable_in_error_context: base.ansi.errorContextRecoverable,
    former_redaction_without_stripping_leaves_ansi_value_recoverable: base.formerRedactionLeavesAnsiRecoverable,
    parent_scan_finds_and_rewrites_baseline_artifacts: base.scanHits > 0 && !base.afterScanRecoverable,
    // Chosen MFA setup.
    chosen_variant_clean_everywhere: clean(chosen),
    chosen_variant_redacted_marker_present: secretTest(chosen)?.errorsRedactedMarker === true && ansiTest(chosen)?.errorsRedactedMarker === true && chosen.printedHasRedactionMarker,
    chosen_variant_keeps_assertion_location:
      secretTest(chosen)?.errorLocationFile === "guarded.spec.ts" && secretTest(chosen)?.errorLocationLine === chosen.assertionLine,
    chosen_variant_keeps_ansi_assertion_location: ansiTest(chosen)?.errorLocationFile === "guarded.spec.ts" && ansiTest(chosen)?.errorLocationLine === chosen.ansiAssertionLine,
    chosen_variant_no_page_snapshot: !chosen.errorContextPageSnapshot,
    no_flag_control_leaks_page_snapshot: noFlag.plain.errorContextRecoverable && noFlag.errorContextPageSnapshot,
    no_flag_control_other_channels_clean:
      !noFlag.plain.rawOutputRecoverable && !noFlag.plain.reportDecodedRecoverable && leaksNowhere(noFlag.ansi) && noFlag.mediaFiles.length === 0,
    boxed_variant_clean: clean(boxed),
    // B3-E2E-EARLY-SECRET-ASSERTION: live helper path, values never given to the child.
    live_values_never_in_child_env: !liveGuarded.workerEnvHasValues && !liveUnsafe.workerEnvHasValues,
    live_unsafe_control_every_test_failed_nonzero: liveFailedAll(liveUnsafe),
    live_unsafe_control_exposes_every_value_kind: Object.values(liveUnsafe.exposure).every(exposedAnywhere),
    live_guarded_every_test_failed_nonzero: liveFailedAll(liveGuarded),
    live_guarded_registered_every_value_before_failure: Object.values(liveGuarded.registeredKinds).every(Boolean),
    live_guarded_clean_everywhere: Object.values(liveGuarded.exposure).every((e) => !exposedAnywhere(e)) && liveGuarded.scanHits === 0,
    live_guarded_no_media: liveGuarded.mediaFiles.length === 0,
    live_guarded_keeps_assertion_location:
      liveGuarded.tests[0]?.errorLocationFile === "live-guarded.spec.ts" && liveGuarded.tests[0]?.errorLocationLine === liveGuarded.assertionLine,
    live_guarded_redaction_marker_present: liveGuarded.tests.some((t) => t.errorsRedactedMarker),
    live_both_include_a_real_test_timeout: [liveGuarded, liveUnsafe].every((r) => r.tests.some((t) => t.status === "timedOut")),
    live_specs_use_only_the_guarded_fixture: specGuard.ok,
    live_spec_rules_reject_the_unsafe_control: specGuard.unsafeControlRejected && specGuard.guardedGateSpecAccepted,
    // Phase 3C.4: private learning values (both reporters).
    learning_values_never_in_child_env: learning.every((r) => !r.workerEnvHasValues),
    learning_every_variant_failed_every_test_nonzero: learning.every(learnFailedAll),
    learning_guarded_registered_every_private_value_before_failure: REPORTERS.every((rep) => Object.values(learn("learning-guarded", rep).registeredKinds).every(Boolean)),
    learning_guarded_clean_everywhere_both_reporters: REPORTERS.every((rep) => {
      const r = learn("learning-guarded", rep);
      return Object.values(r.exposure).every((e) => !exposedAnywhere(e)) && r.scanHits === 0;
    }),
    learning_guarded_no_media: REPORTERS.every((rep) => learn("learning-guarded", rep).mediaFiles.length === 0),
    learning_guarded_keeps_assertion_location: REPORTERS.every((rep) => {
      const t = learn("learning-guarded", rep).tests[0];
      return t?.errorLocationFile === "learning-guarded.spec.ts" && t.errorLocationLine === learn("learning-guarded", rep).assertionLine;
    }),
    learning_guarded_redaction_marker_present: REPORTERS.every((rep) => learn("learning-guarded", rep).tests.some((t) => t.errorsRedactedMarker) && learn("learning-guarded", rep).printedHasRedactionMarker),
    learning_unsafe_control_exposes_every_value_kind_both_reporters: REPORTERS.every((rep) => Object.values(learn("learning-unsafe", rep).exposure).every(exposedAnywhere)),
    learning_unsafe_control_prints_note_lines: REPORTERS.every((rep) => learn("learning-unsafe", rep).rawHasNoteLinesApart),
    learning_github_one_annotation_per_failure: learn("learning-guarded", "github").annotations === LEARN_TESTS && learn("learning-unsafe", "github").annotations === LEARN_TESTS,
    learning_github_unsafe_control_has_github_escaped_note: learn("learning-unsafe", "github").rawGithubEscapedNotePieces > 0 && learn("learning-unsafe", "default").rawGithubEscapedNotePieces === 0,
    learning_default_has_no_annotation: learn("learning-guarded", "default").annotations === 0 && learn("learning-unsafe", "default").annotations === 0,
    // Phase 3C.4 fix 04 (C4-SOURCE-CODEFRAME-PRIVATE): registration and secretStep do not reach the source code frames.
    learning_unsafe_source_literal_registered_yet_in_snippet_and_error_context_both_reporters: REPORTERS.every((rep) => {
      const r = learn("learning-unsafe", rep);
      return r.registeredKinds.sourceLiteral && r.sourceLiteral.inReportSnippet && r.sourceLiteral.inErrorContextTestSource;
    }),
    learning_guarded_source_value_in_no_code_frame_both_reporters: REPORTERS.every((rep) => {
      const r = learn("learning-guarded", rep);
      return r.registeredKinds.sourceLiteral && !r.sourceLiteral.inReportSnippet && !r.sourceLiteral.inErrorContextTestSource;
    }),
    live_spec_sources_hold_no_private_learning_fixture_value: sourceRule.ok,
    source_literal_rule_rejects_unsafe_control_accepts_guarded: sourceRule.unsafeControlRejected && sourceRule.guardedControlAccepted,
    // Phase 3D.3 (D3-EDITORIAL-PRIVATE-SOURCE-LITERALS): the editorial private names are part of the same static rule.
    editorial_source_literal_rule_checks_spec_rejects_unsafe_accepts_guarded:
      sourceRule.editorialSpecChecked && sourceRule.editorialUnsafeControlRejected && sourceRule.editorialGuardedControlAccepted,
  };
  const pass = Object.values(checks).every(Boolean);
  const summary = {
    gate: "phase3b3-test-artifact-privacy",
    scope:
      "pinned @playwright/test. baseline/guarded variants: two random non-secret sentinels each (one split by ANSI colour codes), in-memory page content, no app, database or network. live variants: random non-secret values served by the gate's own fake HTTP server on 127.0.0.1 (a local child process), no app or database. No MFA material anywhere.",
    pass,
    checks,
    runs,
    live: [liveGuarded, liveUnsafe],
    learning,
    liveSpecs: specGuard,
    sourceLiterals: sourceRule,
  };
  writeFileSync(path.join(OUT_ROOT, summaryName), JSON.stringify(summary, null, 1));
  // The baseline artifacts hold the (non-secret) sentinels: keep only the summary.
  for (const label of [...VARIANTS.map((v) => v.label), "live_guarded", "live_unsafe", ...learning.map((r) => r.label)]) rmSync(path.join(OUT_ROOT, label), { recursive: true, force: true });
  return { pass, summary };
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (invokedDirectly) {
  runPrivacyGate()
    .then(({ pass, summary }) => {
      process.stdout.write(`${JSON.stringify({ pass, checks: summary.checks }, null, 1)}\n`);
      process.exit(pass ? 0 : 1);
    })
    .catch((e: unknown) => {
      console.error(`[privacy-gate] failed: ${e instanceof Error ? e.message : "unknown error"}`);
      process.exit(1);
    });
}
