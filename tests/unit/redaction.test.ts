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
import { createRegistry, deleteRegistry, loadRegistry, noColorEnv, redactOutput, redactWith, runCaptured, scanTree, stripAnsi, valueForms } from "../../scripts/e2e/redaction";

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

/**
 * B3-CI-GITHUB-ANNOTATION-REDACTION. The GitHub Actions reporter of Vitest writes each failure
 * as a workflow command whose message is escaped ("%" -> "%25", CR -> "%0D", LF -> "%0A";
 * properties also ":" -> "%3A", "," -> "%2C"): an encoded signed cookie "...%2F%2B%3D" is
 * printed "...%252F%252B%253D". Chai/loupe abbreviates long strings to a prefix + "…".
 * The formulas below are those of the installed reporter (escapeData / escapeProperty).
 */
const ghData = (s: string) => s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
const ghProperty = (s: string) => ghData(s).replace(/:/g, "%3A").replace(/,/g, "%2C");

/** What tests/integration/helpers/secrets.ts registers for one signed Set-Cookie value. */
function signedCookie(token: string, signature: string) {
  const decoded = `${token}.${signature}`;
  const raw = encodeURIComponent(decoded);
  return { raw, registered: [raw, decoded, token, signature].sort((a, b) => b.length - a.length) };
}

describe("reporter representations of registered values (B3-CI-GITHUB-ANNOTATION-REDACTION)", () => {
  const S = SENTINEL;

  it("redacts a GitHub annotation that double-escapes the encoded signature; the former literal matching leaves it visible", () => {
    const { raw, registered } = signedCookie(`${S}t`, `${S}g/+=`);
    const message = `AssertionError: expected 'x' to be 'y'\n\nReceived: "teka3b.session_token=${raw}"\n\n ❯ tests/privacy-sentinel/adapted-spec.sentinel.ts:39:49\n`;
    const annotation = `::error file=/work/tests/a.ts,title=${ghProperty("suite > a: b, c")},line=39,column=49::${ghData(message)}`;
    expect(annotation.includes(`${S}g%252F%252B%253D`)).toBe(true); // the CI representation
    // Unsafe control: the former redaction leaves the signature half visible.
    expect(redactWith(registered, annotation).includes(S)).toBe(true);
    const out = redactOutput(registered, annotation);
    expect(out.includes(S)).toBe(false);
    expect(out.includes("[secret]")).toBe(true);
    // The annotation itself stays a readable, valid workflow command with its location.
    expect(out.startsWith("::error file=/work/tests/a.ts,title=suite > a%3A b%2C c,line=39,column=49::AssertionError")).toBe(true);
    expect(out.includes("%0A ❯ tests/privacy-sentinel/adapted-spec.sentinel.ts:39:49%0A")).toBe(true);
  });

  it("redacts the raw, decoded, URL-encoded, GitHub data/property-escaped and JSON/newline-escaped forms", () => {
    const multi = `<svg>\n${S}q, a:b %</svg>`;
    const values = [multi, `${S}g/+=`];
    const shapes = [
      `${S}g/+=`,
      encodeURIComponent(`${S}g/+=`),
      ghData(encodeURIComponent(`${S}g/+=`)),
      ghProperty(encodeURIComponent(`${S}g/+=`)),
      multi,
      ghData(multi),
      ghProperty(multi),
      JSON.stringify(multi).slice(1, -1),
    ];
    for (const shape of shapes) {
      const text = `before ${shape} after`;
      expect(redactOutput(values, text)).toBe("before [secret] after");
    }
  });

  it("forms are bounded per value (no fragment expansion) and never shorter than the value", () => {
    const v = `${S}t.${S}g/+=`;
    const forms = valueForms(v);
    expect(forms.length).toBeLessThanOrEqual(6);
    expect(forms.every((f) => f.length >= v.length)).toBe(true);
    expect(valueForms(v)).toBe(forms); // computed once per value
  });

  it("redacts the abbreviated prefix chai/loupe prints for a long registered value (real assertion message)", () => {
    const value = `${S}m`;
    let message = "";
    try {
      expect(`teka3b.mfa=${value}; Path=/api/v1/mfa; HttpOnly`).toMatch(/^never$/);
    } catch (e) {
      message = e instanceof Error ? e.message : "";
    }
    const visible = /teka3b\.mfa=([^'…]*)…/.exec(message)?.[1] ?? "";
    // The representation is real: a long prefix of the value, cut by "…", full value absent.
    expect(visible.length).toBeGreaterThanOrEqual(8);
    expect(value.startsWith(visible) && !message.includes(value)).toBe(true);
    expect(redactWith([value], message).includes(visible)).toBe(true); // former redaction misses it
    const out = redactOutput([value], message);
    expect(out.includes(visible.slice(0, 8))).toBe(false);
    expect(out.includes("teka3b.mfa=[secret]…")).toBe(true);
    // The same prefix inside a GitHub annotation.
    expect(redactOutput([value], `::error file=a.ts,line=1,column=1::${ghData(message)}`).includes(visible.slice(0, 8))).toBe(false);
  });

  it("redacts abbreviated prefixes with '…', '...' and an escaped \\u2026, also of escaped forms", () => {
    const { registered } = signedCookie(`${S}t`, `${S}g/+=`);
    const encodedSig = encodeURIComponent(`${S}g/+=`);
    const cases = [
      `a=${S.slice(0, 9)}…`,
      `a=${S.slice(0, 12)}... more`,
      `"a=${S.slice(0, 10)}\\u2026"`,
      `a=${S}t.${S.slice(0, 7)}…`,
      // Cut inside an escape sequence of the GitHub form: "...%252F%25…"
      `a=${ghData(encodedSig).slice(0, S.length + 7)}…`,
    ];
    for (const text of cases) {
      const out = redactOutput(registered, text);
      expect(out.includes(S.slice(0, 6))).toBe(false);
      expect(out.includes("[secret]")).toBe(true);
    }
  });

  it("leaves ordinary French text, the fixed QR prefixes and short coincidences untouched", () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg"><text>${S}</text></svg>`;
    const uri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    const values = [svg, uri, `${S}m`];
    const ordinary = [
      "Chargement…",
      "Vos droits ont été modifiés entre-temps… Réessayez.",
      'src="data:image/svg+xml;charset=utf-8,…"',
      '<svg xmlns="http://www.w3.org/2000/svg"…',
      `x ${S.slice(0, 5)}… y`,
      "Veuillez patienter...",
    ];
    for (const text of ordinary) expect(redactOutput(values, text)).toBe(text);
  });

  it("stays linear on a large registry and many ellipses", () => {
    const values = Array.from({ length: 3000 }, (_, i) => `${S}${i.toString(36)}x/+=`);
    const text = Array.from({ length: 2000 }, (_, i) => `line ${i} ${values[i]!.slice(0, 20)}… Chargement…`).join("\n");
    const out = redactOutput(values, text);
    expect(out.includes(S.slice(0, 8))).toBe(false);
    expect(out.split("[secret]…").length - 1).toBe(2000);
    expect(out.split("Chargement…").length - 1).toBe(2000);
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

  it("finds GitHub-escaped and abbreviated forms in written files (B3-CI-GITHUB-ANNOTATION-REDACTION)", () => {
    const root = tmp();
    const { registered } = signedCookie(`${SENTINEL}t`, `${SENTINEL}g/+=`);
    writeFileSync(path.join(root, "annotations.txt"), `::error file=a.ts::x=${SENTINEL}g%252F%252B%253D%0A`);
    writeFileSync(path.join(root, "report.json"), JSON.stringify({ m: `expected 'a=${SENTINEL.slice(0, 12)}…' to match` }));
    writeFileSync(path.join(root, "clean.md"), "Chargement…");
    const hits = scanTree(root, registered);
    expect(hits.map((h) => h.path).sort()).toEqual(["annotations.txt", "report.json"]);
    expect(readFileSync(path.join(root, "annotations.txt"), "utf8")).toBe("::error file=a.ts::x=[secret]%0A");
    expect(readFileSync(path.join(root, "report.json"), "utf8")).toBe(JSON.stringify({ m: "expected 'a=[secret]…' to match" }));
    expect(readFileSync(path.join(root, "clean.md"), "utf8")).toBe("Chargement…");
  });
});
