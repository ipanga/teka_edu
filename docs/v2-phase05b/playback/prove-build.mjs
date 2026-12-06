/**
 * Ties a prepared Next build to this worktree and to the server that is running it. Read only.
 *
 *   node docs/v2-phase05b/playback/prove-build.mjs [http://localhost:4393]      (cwd: repo root)
 *
 * Without an origin only the local build is checked. Prints digests, never configuration.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const files = (dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => path.join(e.parentPath, e.name))
    .sort();

const origin = process.argv[2];
if (origin !== undefined && origin !== "http://localhost:4393") throw new Error("only the lab origin http://localhost:4393");

const buildId = readFileSync(".next/BUILD_ID", "utf8").trim();
const builtAt = statSync(".next/BUILD_ID").mtimeMs;
const inputs = [...files("src"), ...files("public"), "package.json", "package-lock.json", "next.config.ts"].filter((f) => statSync(f, { throwIfNoEntry: false }));
const newer = inputs.filter((f) => statSync(f).mtimeMs > builtAt);
const report = {
  buildId,
  builtAt: new Date(builtAt).toISOString(),
  head: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  // Uncommitted and untracked work is part of the build: digest the input files themselves.
  inputsSha256: sha256(inputs.map((f) => `${f}\0${sha256(readFileSync(f))}`).join("\n")),
  inputsNewerThanBuild: newer.slice(0, 20),
  served: "not_checked",
};

if (origin) {
  const own = files(path.join(".next/static", buildId));
  if (own.length === 0) throw new Error("no build-specific static file to compare");
  const url = `${origin}/_next/static/${path.relative(".next/static", own[0]).split(path.sep).map(encodeURIComponent).join("/")}`;
  const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(20_000) });
  report.served = res.ok && sha256(Buffer.from(await res.arrayBuffer())) === sha256(readFileSync(own[0])) ? "this_build" : "different_or_absent";
}

console.info(JSON.stringify(report, null, 2));
process.exitCode = newer.length === 0 && report.served !== "different_or_absent" ? 0 : 1;
