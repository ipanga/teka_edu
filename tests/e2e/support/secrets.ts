/**
 * Test-artifact privacy for specs that handle live MFA material (Phase 3B.3, note
 * BETTER_AUTH_2FA_REVIEW.md §10.1, proof 03). Import this module FIRST in every such spec.
 *
 * Redaction happens BEFORE Playwright records anything:
 * - worker output: console.* and process.stdout/stderr.write are wrapped when this module
 *   is loaded, so every chunk Playwright captures (list reporter, JSON "stdout") is already
 *   redacted;
 * - errors: every action that touches a registered secret runs inside secretStep(), a
 *   named test.step (box: false, so the failure keeps its assertion location) whose
 *   callback catches and rethrows a plain Error with a redacted message and stack. The
 *   step error, testInfo.errors, the JSON report and error-context.md only ever see the
 *   redacted text (matcher result, error context and cause are dropped);
 * - the runner (scripts/e2e/run.ts) sets PLAYWRIGHT_NO_COPY_PROMPT=1 (no page aria
 *   snapshot in error-context.md), captures the child output through pipes and redacts it
 *   again with the private registry below before printing, then scans test-results/.
 * Specs that handle secrets also set test.use({ screenshot: "off", trace: "off", video: "off" }).
 * B3-PW-WORKER-ANSI: redaction removes escape sequences (raw ESC or escaped "\u001b"/"\x1b"
 * text) BEFORE matching, so a value split by a colour code is still replaced; the shared
 * stripping of scripts/e2e/redaction.ts is used on both sides. expect.soft is never used on
 * secret-bearing values: a soft failure is recorded without passing through secretStep.
 *
 * Registered values are appended to the private registry file named by
 * TEKA_SECRET_REGISTRY (mode 0600, under test-results/.private/, deleted by the runner).
 * Secrets are never expected values of an assertion: compare booleans only
 * (noRegisteredSecret(text), sameValue(a, b)).
 */
import { closeSync, openSync, writeSync } from "node:fs";
import { test } from "@playwright/test";
import { redactOutput, registryLine, stripAnsi, withPrivate } from "../../../scripts/e2e/redaction";

const registry = new Set<string>();
const privateRegistry = new Set<string>();

/** Shortest value accepted: a 6-digit TOTP code. */
const MIN_SECRET_LENGTH = 6;

/**
 * Removes escape sequences, then replaces every registered value (longest first) by a fixed
 * marker; private values (registerPrivate) keep their private kind (abbreviated prefixes of
 * any characters, C2-PRIVATE-UNICODE-TRUNCATION), as in the parent runner.
 */
export function redact(text: unknown): string {
  return redactOutput(withPrivate(registry, privateRegistry), typeof text === "string" ? text : String(text));
}

/** True when `text` contains no registered value (the only allowed assertion on secret-bearing text). */
export function noRegisteredSecret(text: string): boolean {
  const plain = stripAnsi(text);
  for (const v of registry) if (v && plain.includes(v)) return false;
  return true;
}

/** Equality of two values as a boolean, so a failing assertion never prints either value. */
export function sameValue(a: string, b: string): boolean {
  return a === b;
}

/** Registers a live secret (TOTP key, code, recovery code, token) for this worker and the runner. */
export function registerSecret(value: string): string {
  if (typeof value !== "string" || value.length < MIN_SECRET_LENGTH) throw new Error("refusing to register a value shorter than 6 characters");
  if (registry.has(value)) return value;
  registry.add(value);
  appendLine(registryLine(value, "secret"));
  return value;
}

/**
 * Registers a PRIVATE (fictional) learning value: id, child name, note (Phase 3C.2, R10).
 * Values shorter than 6 characters are not registered (never throws). The guard registers
 * the private fields of every JSON answer (support/live.ts, privateJsonValues).
 */
export function registerPrivate(value: string | null | undefined): void {
  if (typeof value !== "string" || value.length < MIN_SECRET_LENGTH || privateRegistry.has(value)) return;
  registry.add(value);
  privateRegistry.add(value);
  appendLine(registryLine(value, "private"));
}

function appendLine(line: string): void {
  const file = process.env.TEKA_SECRET_REGISTRY;
  if (!file) return;
  // 0600 on creation; append-only; the runner deletes the file in `finally`.
  const fd = openSync(file, "a", 0o600);
  try {
    writeSync(fd, line);
  } finally {
    closeSync(fd);
  }
}

function redactChunk(chunk: unknown): unknown {
  if (typeof chunk === "string") return redact(chunk);
  if (chunk instanceof Uint8Array) return Buffer.from(redact(Buffer.from(chunk).toString("utf8")), "utf8");
  return chunk;
}

/** Installs the worker-side output wrapper once per worker (idempotent). */
function installOutputWrapper(): void {
  const g = globalThis as typeof globalThis & { __tekaSecretOutputWrapped?: boolean };
  if (g.__tekaSecretOutputWrapped) return;
  g.__tekaSecretOutputWrapped = true;
  for (const stream of [process.stdout, process.stderr]) {
    const original = stream.write.bind(stream) as (...args: unknown[]) => boolean;
    (stream as unknown as { write: (...args: unknown[]) => boolean }).write = (chunk: unknown, ...rest: unknown[]) => original(redactChunk(chunk), ...rest);
  }
  // Every console method is wrapped on purpose (a spec or a dependency may use any of them).
  const methods = ["log", "info", "warn", "error", "debug", "trace"] as const;
  const target = console as unknown as Record<(typeof methods)[number], (...args: unknown[]) => void>;
  for (const m of methods) {
    const original = target[m].bind(console);
    target[m] = (...args: unknown[]) => original(...args.map((a) => redact(typeof a === "string" ? a : safeJson(a))));
  }
}

function safeJson(value: unknown): string {
  if (value === undefined) return "undefined";
  try {
    return JSON.stringify(value) ?? "[unserialisable]";
  } catch {
    return "[unserialisable]";
  }
}

installOutputWrapper();

/**
 * A named step for every action touching a registered secret. Redaction runs INSIDE the
 * step callback, so the recorded step error is already redacted. `box` stays false for
 * MFA specs (the privacy gate exercises `box: true` only as a location control).
 */
export async function secretStep<T>(title: string, body: () => Promise<T>, gateOptions: { box?: boolean } = {}): Promise<T> {
  return test.step(
    redact(title),
    async () => {
      try {
        return await body();
      } catch (e) {
        const message = redact(e instanceof Error ? e.message : String(e));
        const safe = new Error(message);
        // Keep a source location: the original frames (redacted) when present, else this
        // helper's own frames appended.
        const original = redact(e instanceof Error ? (e.stack ?? "") : "");
        const own = (safe.stack ?? "").split("\n").slice(1).join("\n");
        safe.stack = /\n\s+at /.test(original) ? original : `${original.trimEnd() || `Error: ${message}`}\n${own}`;
        throw safe;
      }
    },
    { box: gateOptions.box === true },
  );
}
