/**
 * Parent-side test-output protection (scripts/e2e/redaction.ts), used by the E2E runner,
 * the privacy gate and the integration runner: private registry permissions, redaction of
 * every registered value BEFORE emission, and the post-run artifact scan. Throwaway
 * non-secret sentinels only, in a temporary directory outside the repository.
 */
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, appendFileSync, mkdirSync, existsSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRegistry, deleteRegistry, loadRegistry, noColorEnv, redactOutput, redactWith, runCaptured, scanTree, stripAnsi } from "../../scripts/e2e/redaction";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const tmp = () => {
  const d = mkdtempSync(path.join(tmpdir(), "teka-redact-"));
  dirs.push(d);
  return d;
};
const SENTINEL = `UNITSENTINEL${Date.now().toString(36)}abcdef`;

describe("private registry", () => {
  it("is created 0700/0600, reads only well-formed long values, and is deleted (empty directory removed)", () => {
    const root = tmp();
    const reg = createRegistry(root, "unit");
    expect(statSync(reg.dir).mode & 0o777).toBe(0o700);
    expect(statSync(reg.file).mode & 0o777).toBe(0o600);
    appendFileSync(reg.file, `${JSON.stringify(SENTINEL)}\nnot json\n${JSON.stringify("short")}\n${JSON.stringify(SENTINEL)}\n`);
    expect(loadRegistry(reg.file)).toEqual([SENTINEL]);
    deleteRegistry(reg);
    expect(existsSync(reg.file)).toBe(false);
    expect(existsSync(reg.dir)).toBe(false);
  });
});

describe("redaction before emission", () => {
  it("replaces every registered value (longest first) and nothing else", () => {
    const longer = `${SENTINEL}XYZ`;
    expect(redactWith([longer, SENTINEL], `a ${longer} b ${SENTINEL} c`)).toBe("a [secret] b [secret] c");
    expect(redactWith([], "untouched")).toBe("untouched");
  });

  it("removes raw and escaped colour codes BEFORE matching, so a split value is still replaced (B3-PW-WORKER-ANSI)", () => {
    const esc = String.fromCharCode(27);
    const raw = `x ${SENTINEL.slice(0, 7)}${esc}[31m${SENTINEL.slice(7)}${esc}[0m y`;
    const jsonEscaped = JSON.stringify(raw).slice(1, -1); // ESC written as the text \u001b
    const textEscaped = `${SENTINEL.slice(0, 5)}\\x1b[2m${SENTINEL.slice(5)}`;
    // Control: matching without stripping misses every shape.
    for (const s of [raw, jsonEscaped, textEscaped]) expect(redactWith([SENTINEL], s).includes("[secret]")).toBe(false);
    expect(redactOutput([SENTINEL], raw)).toBe("x [secret] y");
    expect(redactOutput([SENTINEL], jsonEscaped)).toBe("x [secret] y");
    expect(redactOutput([SENTINEL], textEscaped)).toBe("[secret]");
    expect(stripAnsi("plain \\u00e9 text")).toBe("plain \\u00e9 text");
  });

  it("uses NO_COLOR and removes FORCE_COLOR for children", () => {
    const env = noColorEnv({ ...process.env, FORCE_COLOR: "0", KEEP: "1" });
    expect(env.NO_COLOR).toBe("1");
    expect("FORCE_COLOR" in env).toBe(false);
    expect(env.KEEP).toBe("1");
  });

  it("captures a child's output through pipes (nothing inherited) with its real exit status", async () => {
    const out = await runCaptured(process.execPath, ["-e", `process.stdout.write(${JSON.stringify(SENTINEL)}); process.stderr.write("e"); process.exit(3)`], { cwd: tmp(), env: process.env });
    expect(out.status).toBe(3);
    expect(out.stdout.includes(SENTINEL)).toBe(true); // captured, not printed
    expect(redactWith([SENTINEL], out.stdout).includes(SENTINEL)).toBe(false);
    expect(out.stderr).toBe("e");
  });
});

describe("artifact scan", () => {
  it("overwrites text hits, renames file-name hits, reports paths only, skips the registry directory", () => {
    const root = tmp();
    mkdirSync(path.join(root, "a"), { recursive: true });
    writeFileSync(path.join(root, "a", "report.json"), `{"x":"${SENTINEL}"}`);
    writeFileSync(path.join(root, `trace-${SENTINEL}.txt`), "clean");
    writeFileSync(path.join(root, "clean.md"), "nothing here");
    mkdirSync(path.join(root, ".private"));
    writeFileSync(path.join(root, ".private", "reg.jsonl"), JSON.stringify(SENTINEL));
    const hits = scanTree(root, [SENTINEL], { skip: (p) => p === path.join(root, ".private") });
    expect(hits.map((h) => h.kind).sort()).toEqual(["content", "name"]);
    expect(hits.every((h) => !h.path.includes(SENTINEL))).toBe(true);
    expect(readFileSync(path.join(root, "a", "report.json"), "utf8")).toBe('{"x":"[secret]"}');
    expect(readdirSync(root).some((f) => f.includes(SENTINEL))).toBe(false);
    expect(scanTree(root, [SENTINEL], { skip: (p) => p === path.join(root, ".private") })).toEqual([]);
  });

  it("finds a JSON-escaped split value, and with `since` leaves older files untouched (no rewrite of old timestamps by 6-digit codes)", () => {
    const root = tmp();
    const esc = String.fromCharCode(27);
    writeFileSync(path.join(root, "report.json"), JSON.stringify({ m: `${SENTINEL.slice(0, 6)}${esc}[31m${SENTINEL.slice(6)}` }));
    const old = path.join(root, "old-report.json");
    writeFileSync(old, '{"startTime":"2026-10-26T12:34:56.123456Z"}');
    const past = new Date(Date.now() - 3600_000);
    utimesSync(old, past, past);
    const since = Date.now() - 1000;
    const hits = scanTree(root, [SENTINEL, "123456"], { since });
    expect(hits).toEqual([{ path: "report.json", kind: "content" }]);
    expect(readFileSync(path.join(root, "report.json"), "utf8")).toBe('{"m":"[secret]"}');
    expect(readFileSync(old, "utf8")).toBe('{"startTime":"2026-10-26T12:34:56.123456Z"}');
  });
});
