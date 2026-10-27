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

/** Values registered so far (malformed lines are ignored; never printed). */
export function loadRegistry(file: string): string[] {
  if (!existsSync(file)) return [];
  const values = new Set<string>();
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const v = JSON.parse(line) as unknown;
      if (typeof v === "string" && v.length >= 6) values.add(v);
    } catch {
      /* ignore */
    }
  }
  return [...values].sort((a, b) => b.length - a.length);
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

/** Redaction for anything emitted or written: escape sequences removed FIRST, then every registered value. */
export function redactOutput(values: readonly string[], text: string): string {
  return redactWith(values, stripAnsi(text));
}

/** Child environment without colours (some colour libraries treat FORCE_COLOR=0 as "force"). */
export function noColorEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = { ...env, NO_COLOR: "1" };
  delete out.FORCE_COLOR;
  return out;
}

/** Prints captured output AFTER ANSI removal and redaction (the only place child output is emitted). */
export function emitRedacted(captured: Captured, values: readonly string[]): void {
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
 * `since` (epoch ms) limits the scan to files modified by the current run: older files
 * (other runs, other tools) cannot hold this run's random values, and short numeric values
 * (6-digit codes) would otherwise match unrelated digits there, such as timestamps.
 */
export function scanTree(root: string, values: readonly string[], opts: { skip?: (p: string) => boolean; since?: number } = {}): ScanHit[] {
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
      if (values.some((v) => text.includes(v))) {
        writeFileSync(p, redactWith(values, text));
        hits.push({ path: path.relative(root, p), kind: "content" });
      }
    }
  };
  walk(root);
  return hits;
}
