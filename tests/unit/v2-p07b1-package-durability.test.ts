/**
 * TEKA-V2-P07B1 review item 12: package write durability. writePackage runs in a child process under umask 077 (the
 * file modes are part of the package; a restrictive operator umask must not produce a package other users cannot read)
 * and leaves no partial directory behind on refusal; a stale partial of an earlier run does not block a build.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "../..");
let work: string;

const CHILD = `
import { calendarFacts, assemblePackage, loadSourceMedia, writePackage } from ${JSON.stringify(path.join(ROOT, "scripts/v2/package-builder/lib.ts"))};
import { placeholderLesson, writeFictionalRoot } from ${JSON.stringify(path.join(ROOT, "scripts/v2/package-builder/synthetic.ts"))};
const [root, out] = process.argv.slice(2);
process.umask(0o077);
const lesson = placeholderLesson(1);
writeFictionalRoot(root, [lesson]);
const source = await loadSourceMedia(root);
const calendar = calendarFacts(${JSON.stringify(ROOT)});
const date = "2027-02-01";
const a = await assemblePackage({ month: "2027-02", keyPrefix: "synthetic.future", candidates: [{ slot: date + "/PS", date, grade: "PS", lessonId: "LSN2-PS-8901", content: lesson }], source, calendar, ledger: [], prior: [] });
const inputs = { month: "2027-02", monthName: "synthetic-future", contentCommit: "0".repeat(40), contentTree: null, mediaRootManifestSha256: "", foundationsSha256: "", ledgerSha256: null, priorManifests: [], firstRelease: true, builder: { commit: "1".repeat(40), dirty: false }, monthValidator: { ok: true, rows: 1, authoredValid: 1 } };
let second = "none";
await writePackage(out, a, inputs, []);
try { await writePackage(out, a, inputs, []); } catch (e) { second = e.code ?? String(e); }
console.log(JSON.stringify({ second }));
`;

beforeAll(() => {
  work = mkdtempSync(path.join(tmpdir(), "teka-p07b1-durable-"));
  writeFileSync(path.join(work, "child.mts"), CHILD);
});
afterAll(() => rmSync(work, { recursive: true, force: true }));

describe("writePackage under umask 077", () => {
  it("writes every file 0644 and the package directory 0755, refuses a second write and leaves no partial", () => {
    const out = path.join(work, "pkg");
    // A stale partial of an earlier crashed run (old naming, same parent) must neither block nor be reused.
    mkdirSync(`${out}.partial-${process.pid}`);
    const res = execFileSync(path.join(ROOT, "node_modules/.bin/tsx"), [path.join(work, "child.mts"), path.join(work, "root"), out], { encoding: "utf8", cwd: ROOT });
    expect(JSON.parse(res.trim().split("\n").pop()!)).toEqual({ second: "output_exists" });
    expect(statSync(out).mode & 0o777).toBe(0o755);
    const files = readdirSync(out);
    expect(files.length).toBeGreaterThan(3);
    for (const f of files) expect([f, statSync(path.join(out, f)).mode & 0o777]).toEqual([f, 0o644]);
    expect(readdirSync(work).filter((n) => n.startsWith("pkg.partial-")).sort()).toEqual([`pkg.partial-${process.pid}`]);
  }, 60_000);
});
