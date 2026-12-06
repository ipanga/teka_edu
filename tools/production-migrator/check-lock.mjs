// Production-migrator dependency isolation check (security image remediation, owner directive 7196d5f5 §5E / §7).
// The production-migrator image installs ONLY tools/production-migrator/package-lock.json (Dockerfile stage
// migrator-deps). This check fails unless:
//   1. the declared dependencies are exactly drizzle-orm, pg, tsx and zod, at the root package.json versions;
//   2. every lock entry equals the root package-lock.json entry for the same path (version, integrity, resolved):
//      no package or version that the reviewed root graph does not already carry;
//   3. no dev-only build tooling (drizzle-kit, @esbuild-kit/*, esbuild 0.18.x / 0.25.x carried by drizzle-kit) and
//      no test runner enters the migrator lock.
// Read-only, no network. Usage (repository root): node tools/production-migrator/check-lock.mjs
import { readFileSync } from "node:fs";

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const rootPkg = read("../../package.json");
const rootLock = read("../../package-lock.json").packages;
const pkg = read("./package.json");
const lock = read("./package-lock.json");

const errors = [];
const expected = ["drizzle-orm", "pg", "tsx", "zod"];
const declared = Object.keys(pkg.dependencies ?? {}).sort();
if (JSON.stringify(declared) !== JSON.stringify(expected)) errors.push(`declared dependencies ${declared.join(",")} != ${expected.join(",")}`);
if (pkg.devDependencies || pkg.optionalDependencies || pkg.peerDependencies) errors.push("only `dependencies` may be declared");
for (const name of expected) {
  const rootVersion = rootPkg.dependencies?.[name] ?? rootPkg.devDependencies?.[name];
  if (pkg.dependencies?.[name] !== rootVersion) errors.push(`${name} ${pkg.dependencies?.[name]} != root ${rootVersion}`);
}
if (lock.lockfileVersion !== 3) errors.push(`lockfileVersion ${lock.lockfileVersion} != 3`);

const forbidden = /(^|\/)node_modules\/(drizzle-kit|@esbuild-kit\/[^/]+|vitest|vite|@vitest\/[^/]+|@playwright\/test|playwright)$/;
let count = 0;
for (const [path, entry] of Object.entries(lock.packages)) {
  if (path === "") continue;
  count += 1;
  if (forbidden.test(path)) errors.push(`forbidden package in migrator lock: ${path}`);
  if (path.endsWith("node_modules/esbuild") && !/^0\.28\./.test(entry.version)) errors.push(`unexpected esbuild ${entry.version} at ${path}`);
  const root = rootLock[path];
  if (!root) {
    errors.push(`not in root lock: ${path}@${entry.version}`);
    continue;
  }
  for (const field of ["version", "integrity", "resolved"]) {
    if (root[field] !== entry[field]) errors.push(`${path} ${field}: ${entry[field]} != root ${root[field]}`);
  }
}

if (errors.length) {
  for (const e of errors) console.error(`::error::${e}`);
  process.exit(1);
}
console.log(`production-migrator lock: ${count} packages, all identical to the root lock; no drizzle-kit, @esbuild-kit or test tooling`);
