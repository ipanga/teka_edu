/**
 * Parent-side output protection for test runs that may handle live MFA material (Phase
 * 3B.3, note BETTER_AUTH_2FA_REVIEW.md §10.1). Shared by scripts/e2e/run.ts, the privacy
 * gate (scripts/e2e/privacy-gate.ts) and scripts/test/run-redacted.ts (integration suite).
 *
 * - The child is spawned with stdin ignored and stdout/stderr PIPED (never inherited): its
 *   output is buffered, redacted with the private registry and only then printed. Nothing
 *   reaches the terminal before redaction.
 * - The registry (one JSON string per line) lives in test-results/.private/, directory
 *   0700 and file 0600, and is deleted by the caller in `finally`.
 * - After the run, test-results/ is scanned (text content and file names); a hit is
 *   overwritten with the redacted text, reported by path only, and fails the run.
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

export const MARK = "[secret]";

export type Registry = { file: string; dir: string };

/** Creates an empty private registry (0700 directory, 0600 file) for one run. */
export function createRegistry(root: string, label: string): Registry {
  const dir = path.join(root, "test-results/.private");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  const file = path.join(dir, `${label}-secrets-${randomBytes(6).toString("hex")}.jsonl`);
  writeFileSync(file, "", { mode: 0o600, flag: "wx" });
  chmodSync(file, 0o600);
  return { file, dir };
}

/**
 * C2-PRIVATE-UNICODE-TRUNCATION (Phase 3C.2): registered values are of two kinds.
 * - secret (credential, cookie, QR SVG...): one JSON string per line, as in Phase 3B.
 * - PRIVATE (learning ids, child names, notes): one {"private": value} object per line.
 * A private value gets abbreviated-prefix protection WHATEVER its characters (accents,
 * punctuation, non-Latin script, spaces, newlines), see redactAbbreviated; its shape can
 * never make it public. The kind travels with the loaded list (`privateValues`, not
 * enumerable, so existing callers keep a plain string array).
 */
export type RegisteredValues = readonly string[] & { readonly privateValues?: ReadonlySet<string> };

export function registryLine(value: string, kind: "secret" | "private" = "secret"): string {
  return `${JSON.stringify(kind === "private" ? { private: value } : value)}\n`;
}

/** All values (longest first) carrying the private subset; private values are included in the list. */
export function withPrivate(values: Iterable<string>, privateValues: Iterable<string>): RegisteredValues {
  const priv = new Set(privateValues);
  const all = [...new Set([...values, ...priv])].sort((a, b) => b.length - a.length);
  Object.defineProperty(all, "privateValues", { value: priv, enumerable: false });
  return all;
}

/** Values registered so far (malformed lines are ignored; never printed). */
export function loadRegistry(file: string): RegisteredValues {
  if (!existsSync(file)) return [];
  const values = new Set<string>();
  const priv = new Set<string>();
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const v = JSON.parse(line) as unknown;
      if (typeof v === "string" && v.length >= 6) values.add(v);
      else if (v && typeof v === "object" && typeof (v as { private?: unknown }).private === "string") {
        const p = (v as { private: string }).private;
        if (p.length >= 6) priv.add(p);
      }
    } catch {
      /* ignore */
    }
  }
  return withPrivate(values, priv);
}

/**
 * Response fields whose string values are PRIVATE learning data (Phase 3C.2, R10): ids,
 * child names and (3C.3) observation notes; `id` only inside a private record container.
 * Shared by the integration harness (tests/integration/helpers/secrets.ts) and the E2E
 * guard (tests/e2e/support/live.ts), so both register the same values as private.
 * Phase 3C.3: observation DTOs carry their ids in NAMED fields (observationId,
 * supersedesObservationId, supersededByObservationId, never a bare top-level `id`), the
 * opaque history cursor (it encodes an id) and the note; an `id` inside an observation or a
 * correction-link container is private too.
 */
const PRIVATE_FIELDS = new Set([
  "sessionId",
  "eventId",
  "existingSessionId",
  "existingEventId",
  "childId",
  "enrollmentId",
  "preferredName",
  "note",
  "notes",
  "observationId",
  "supersedesObservationId",
  "supersededByObservationId",
  "nextCursor",
]);
const PRIVATE_ID_CONTAINERS = new Set([
  "session",
  "sessions",
  "existingSession",
  "event",
  "events",
  "existingEvent",
  "child",
  "children",
  "enrollment",
  "observation",
  "observations",
  "supersedes",
  "supersededBy",
]);

export function privateJsonValues(body: unknown): string[] {
  const out: string[] = [];
  const visit = (v: unknown, key: string | null, parent: string | null) => {
    if (typeof v === "string") {
      if (key !== null && (PRIVATE_FIELDS.has(key) || (key === "id" && parent !== null && PRIVATE_ID_CONTAINERS.has(parent)))) out.push(v);
    } else if (Array.isArray(v)) for (const x of v) visit(x, key, parent);
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) visit(x, k, key);
  };
  visit(body, null, null);
  return out;
}

export function redactWith(values: readonly string[], text: string): string {
  let out = text;
  for (const v of values) if (v) out = out.split(v).join(MARK);
  return out;
}

export function deleteRegistry(reg: Registry): void {
  rmSync(reg.file, { force: true });
  try {
    if (readdirSync(reg.dir).length === 0) rmSync(reg.dir, { recursive: true, force: true });
  } catch {
    /* already gone */
  }
}

export type Captured = { status: number; stdout: string; stderr: string };

/** Runs a child with piped output; nothing is printed here. */
export function runCaptured(command: string, args: string[], opts: { cwd: string; env: NodeJS.ProcessEnv }): Promise<Captured> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd: opts.cwd, env: opts.env, stdio: ["ignore", "pipe", "pipe"] });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on("data", (c: Buffer) => out.push(c));
    child.stderr.on("data", (c: Buffer) => err.push(c));
    child.on("error", () => resolve({ status: 127, stdout: Buffer.concat(out).toString("utf8"), stderr: Buffer.concat(err).toString("utf8") }));
    child.on("close", (code, signal) =>
      resolve({ status: code ?? (signal ? 128 : 1), stdout: Buffer.concat(out).toString("utf8"), stderr: Buffer.concat(err).toString("utf8") }),
    );
  });
}

/**
 * ANSI escape sequences (colours, cursor moves). A reporter's diff highlighting can place
 * one INSIDE a value, splitting it so that plain string redaction would miss it: they are
 * removed before redaction. B3-PW-WORKER-ANSI: the same sequence can also appear ESCAPED as
 * text (a JSON report encodes ESC as "\u001b", a printed string as "\x1b"), which splits a
 * value just as well; those textual forms are removed too.
 */
const ANSI = new RegExp(`${String.fromCharCode(27)}(?:\\[[0-?]*[ -/]*[@-~]|[@-Z\\\\-_])`, "g");
const ESCAPED_ANSI = /\\+(?:u001[bB]|x1[bB]|u\{1[bB]\}|033|e)\[[0-?]*[ -/]*[@-~]/g;

export function stripAnsi(text: string): string {
  return text.replace(ANSI, "").replace(ESCAPED_ANSI, "");
}

/**
 * B3-CI-GITHUB-ANNOTATION-REDACTION: forms a registered value takes in reporter output.
 * Under GITHUB_ACTIONS the Vitest reporter prints each failure as a workflow command whose
 * message is escaped ("%" -> "%25", CR -> "%0D", LF -> "%0A"; properties also ":" -> "%3A",
 * "," -> "%2C"), so an encoded cookie signature "%2F%2B%3D" is printed "%252F%252B%253D".
 * Each value is matched raw, URL-encoded, JSON-escaped, as chai/loupe prints a string
 * (C2-PRIVATE-UNICODE-TRUNCATION: "'" -> "\'", control and format characters such as the
 * French narrow no-break space U+202F -> "\uXXXX"), as pretty-format escapes one ('"' and
 * "\"), and a JSON report of a chai message; each base also GitHub data/property-escaped.
 * A fixed number of whole forms per value, never fragments; for token-shaped values most
 * coincide (deduplicated).
 */
const ghData = (s: string) => s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
const ghProperty = (s: string) => ghData(s).replace(/:/g, "%3A").replace(/,/g, "%2C");
/**
 * The string escaping of the loupe bundled in chai 6.3.0 (stringEscapeChars, matched per
 * UTF-16 code unit, and escapeCharacters): "'" and these code-unit ranges.
 */
const LOUPE_RANGES: readonly (readonly [number, number])[] = [
  [0x0000, 0x001f],
  [0x007f, 0x009f],
  [0x00ad, 0x00ad],
  [0x0600, 0x0604],
  [0x070f, 0x070f],
  [0x17b4, 0x17b5],
  [0x200c, 0x200f],
  [0x2028, 0x202f],
  [0x2060, 0x206f],
  [0xfeff, 0xfeff],
  [0xfff0, 0xffff],
];
const LOUPE_NAMED: Record<string, string> = { "\b": "\\b", "\t": "\\t", "\n": "\\n", "\f": "\\f", "\r": "\\r", "'": "\\'" };
function loupeEscaped(s: string): string {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    const code = s.charCodeAt(i);
    if (c === "'" || LOUPE_RANGES.some(([lo, hi]) => code >= lo && code <= hi)) out += LOUPE_NAMED[c] ?? `\\u${code.toString(16).padStart(4, "0")}`;
    else out += c;
  }
  return out;
}
const jsonEscaped = (s: string) => JSON.stringify(s).slice(1, -1);
/**
 * Phase 3C.4 (learning Playwright gate): Playwright prints a text expectation's received value
 * WHITESPACE-NORMALISED (its normalizeWhiteSpace: zero-width spaces removed, trimmed, every
 * whitespace run, LF and the French narrow no-break space U+202F included, collapsed to one
 * space), and a locator's text the way its locator generator quotes it (JSON escaping, `\"`
 * back to `"`, then `'` -> `\'`). Both are whole forms of a value too.
 */
const normalizedWhitespace = (s: string) => s.replace(/\u200b/g, "").trim().replace(/\s+/g, " ");
const locatorQuoted = (s: string) => jsonEscaped(s).replace(/\\"/g, '"').replace(/'/g, "\\'");
const formsCache = new Map<string, readonly string[]>();

export function valueForms(value: string): readonly string[] {
  const cached = formsCache.get(value);
  if (cached) return cached;
  const bases: string[] = [];
  const normalized = normalizedWhitespace(value);
  for (const v of normalized && normalized !== value ? [value, normalized] : [value]) {
    bases.push(v);
    try {
      bases.push(encodeURIComponent(v));
    } catch {
      /* lone surrogate: raw forms only */
    }
    bases.push(jsonEscaped(v), loupeEscaped(v), v.replace(/["\\]/g, "\\$&"), jsonEscaped(loupeEscaped(v)), locatorQuoted(v));
  }
  const forms = new Set<string>();
  for (const b of bases) for (const f of [b, ghData(b), ghProperty(b)]) forms.add(f);
  const out = [...forms];
  formsCache.set(value, out);
  return out;
}

/**
 * C2-PRIVATE-UNICODE-TRUNCATION: a diff prints a multi-line string one line at a time, each
 * behind a "+ "/"- " marker, so the whole value never appears in one piece. Each line of a
 * PRIVATE value (trimmed, at least ABBREVIATED_MIN characters) is therefore one more private
 * value: a bounded number of pieces per value (its line count), never sliding fragments.
 * Shorter lines stay visible (documented bound, as for values shorter than 6 characters).
 */
function privateLines(value: string): string[] {
  if (!/[\r\n]/.test(value)) return [];
  return value
    .split(/\r\n|\r|\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= ABBREVIATED_MIN && l !== value);
}

/**
 * Reporters ABBREVIATE long strings: chai/loupe prints the first characters of a string and
 * "…" (truncateThreshold 40), Vitest's diff appends "...". Text that ends right before such
 * a tail and is a prefix (of at least ABBREVIATED_MIN characters) of a form of a
 * credential-shaped value (token characters, optionally space-grouped) or of a PRIVATE value
 * (any characters, C2-PRIVATE-UNICODE-TRUNCATION) is replaced. Other secret values with
 * structure characters (SVG, data URI, URL) are matched whole only, so their fixed
 * non-secret prefixes and ordinary text before an ellipsis stay readable. Each candidate
 * start is checked by binary search in the sorted forms (no fragment table), only when its
 * first ABBREVIATED_MIN characters start some form (set lookup). A replacement character or
 * a lone high surrogate (raw or JSON-escaped) left by a cut just before the tail is skipped.
 * Bound: a prefix shorter than ABBREVIATED_MIN characters stays visible.
 */
const ABBREVIATED_MIN = 6;
const CREDENTIAL_SHAPED = /^[A-Za-z0-9._~+/=%-]+(?: [A-Za-z0-9._~+/=%-]+)*$/;
const TAIL = /(?:\uFFFD|[\uD800-\uDBFF]|\\u[dD][89abAB][0-9a-fA-F]{2})?(?:…|\.\.\.|\\u2026)/g;

function redactAbbreviated(values: readonly string[], privateValues: ReadonlySet<string>, text: string): string {
  if (!/…|\.\.\.|\\u2026/.test(text)) return text;
  const eligible = values.filter((v) => privateValues.has(v) || CREDENTIAL_SHAPED.test(v));
  const forms = [...new Set(eligible.flatMap((v) => valueForms(v)))].filter((f) => f.length >= ABBREVIATED_MIN).sort();
  if (forms.length === 0) return text;
  const heads = new Set(forms.map((f) => f.slice(0, ABBREVIATED_MIN)));
  const longest = forms.reduce((n, f) => Math.max(n, f.length), 0);
  const startsAForm = (seen: string) => {
    let lo = 0;
    let hi = forms.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (forms[mid]! < seen) lo = mid + 1;
      else hi = mid;
    }
    return lo < forms.length && forms[lo]!.startsWith(seen);
  };
  let out = "";
  let last = 0;
  for (const m of text.matchAll(TAIL)) {
    const end = m.index;
    // Leftmost start first: the longest abbreviated value is replaced.
    for (let start = Math.max(last, end - longest); start <= end - ABBREVIATED_MIN; start++) {
      if (heads.has(text.slice(start, start + ABBREVIATED_MIN)) && startsAForm(text.slice(start, end))) {
        out += text.slice(last, start) + MARK;
        last = end;
        break;
      }
    }
  }
  return out + text.slice(last);
}

/**
 * Redaction of text without escape sequences: abbreviated values, then every form of every
 * registered value. The private subset (and each line of a multi-line private value) is
 * read from `values.privateValues` (loadRegistry / withPrivate).
 */
function redactPlain(values: RegisteredValues, plain: string): string {
  const declared = values.privateValues ?? new Set<string>();
  const lines = [...declared].flatMap(privateLines);
  const priv = lines.length ? new Set([...declared, ...lines]) : declared;
  const all = lines.length ? [...new Set([...values, ...lines])] : values;
  const forms = [...new Set(all.flatMap((v) => valueForms(v)))].sort((a, b) => b.length - a.length);
  return redactWith(forms, redactAbbreviated(all, priv, plain));
}

/** Redaction for anything emitted or written: escape sequences removed FIRST, then every registered value (all its forms, abbreviated too). */
export function redactOutput(values: RegisteredValues, text: string): string {
  return redactPlain(values, stripAnsi(text));
}

/** Child environment without colours (some colour libraries treat FORCE_COLOR=0 as "force"). */
export function noColorEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = { ...env, NO_COLOR: "1" };
  delete out.FORCE_COLOR;
  return out;
}

/** Prints captured output AFTER ANSI removal and redaction (the only place child output is emitted). */
export function emitRedacted(captured: Captured, values: RegisteredValues): void {
  if (captured.stdout) process.stdout.write(redactOutput(values, captured.stdout));
  if (captured.stderr) process.stderr.write(redactOutput(values, captured.stderr));
}

const BINARY = /\.(png|jpe?g|webm|zip|gif|webp)$/i;

export type ScanHit = { path: string; kind: "content" | "name" };

/**
 * Scans a directory tree for registered values (text content and file names). A text hit
 * is overwritten with its redacted form and a name hit is renamed. Binary media are not
 * text-scannable: specs that handle secrets run with screenshot/trace/video off, and the
 * privacy gate asserts that no media file is written for them.
 * Matching is done on the text WITHOUT escape sequences (raw or JSON-escaped), so a value
 * split by a colour code is found; a hit is rewritten in that normalised, redacted form.
 * Content matching uses the same forms and abbreviated prefixes as redactOutput.
 * `since` (epoch ms) limits the scan to files modified by the current run: older files
 * (other runs, other tools) cannot hold this run's random values, and short numeric values
 * (6-digit codes) would otherwise match unrelated digits there, such as timestamps.
 */
export function scanTree(root: string, values: RegisteredValues, opts: { skip?: (p: string) => boolean; since?: number } = {}): ScanHit[] {
  const hits: ScanHit[] = [];
  if (!existsSync(root) || values.length === 0) return hits;
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      let p = path.join(dir, entry);
      if (opts.skip?.(p)) continue;
      const first = statSync(p);
      if (opts.since !== undefined && !first.isDirectory() && first.mtimeMs < opts.since) continue;
      if (values.some((v) => entry.includes(v))) {
        const renamed = path.join(dir, redactWith(values, entry).replace(/[[\]]/g, "_"));
        renameSync(p, renamed);
        p = renamed;
        hits.push({ path: path.relative(root, p), kind: "name" });
      }
      const st = statSync(p);
      if (st.isDirectory()) {
        walk(p);
        continue;
      }
      if (BINARY.test(p)) continue;
      const text = stripAnsi(readFileSync(p, "utf8"));
      const redacted = redactPlain(values, text);
      if (redacted !== text) {
        writeFileSync(p, redacted);
        hits.push({ path: path.relative(root, p), kind: "content" });
      }
    }
  };
  walk(root);
  return hits;
}
