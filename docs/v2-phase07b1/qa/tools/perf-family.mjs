/**
 * TEKA-V2-P07B.1 QA (TD-14): query counts and latency of key family pages against a LOCAL app (loopback only).
 *
 *   node perf-family.mjs <origin> <cookie-file> <label> <out.json> <pages-csv> [control-origin]
 *
 * - query counts (only with control-origin = pg-count-proxy.mjs control port): per page, 3 sequential GETs, each after
 *   a counter reset; the statements of the median request, by class (tx, context, pilot_gate, pilot_clock, other);
 * - latency: 1, 10 and 50 concurrent simulated users (one shared fictional session), each requesting the pages in turn;
 *   per level and page: n, p50, p95, max (ms) and non-200 count. Redirects are not followed (a 3xx is a result).
 * Prints nothing private: page paths may hold fictional child ids only.
 */
import fs from "node:fs";

const [origin, cookieFile, label, outFile, pagesCsv, control] = process.argv.slice(2);
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin ?? "")) throw new Error("loopback origin only");
const cookie = `teka3e.session_token=${fs.readFileSync(cookieFile, "utf8").trim()}`;
const pages = pagesCsv.split(",");
const get = async (p) => {
  const t = performance.now();
  const r = await fetch(origin + p, { headers: { cookie }, redirect: "manual" });
  await r.arrayBuffer();
  return { status: r.status, ms: performance.now() - t };
};
const pct = (xs, q) => {
  const s = [...xs].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.floor(q * s.length))] * 10) / 10;
};
const out = { label, origin, at: new Date().toISOString(), counts: {}, latency: {} };

for (const p of pages) await get(p); // warm-up (compilation caches, pool)
if (control) {
  for (const p of pages) {
    const runs = [];
    for (let i = 0; i < 3; i += 1) {
      await fetch(`${control}/reset`, { method: "POST" });
      const r = await get(p);
      const c = await (await fetch(`${control}/counts`)).json();
      runs.push({ status: r.status, total: c.total, byClass: c.byClass, byText: c.byText });
    }
    runs.sort((a, b) => a.total - b.total);
    out.counts[p] = runs[1];
  }
}
for (const users of [1, 10, 50]) {
  const per = users === 1 ? 20 : users === 10 ? 6 : 3; // rounds per user over all pages
  const samples = Object.fromEntries(pages.map((p) => [p, { ms: [], bad: 0 }]));
  const t0 = performance.now();
  await Promise.all(
    Array.from({ length: users }, async (_, u) => {
      for (let round = 0; round < per; round += 1) {
        for (let i = 0; i < pages.length; i += 1) {
          const p = pages[(i + u) % pages.length];
          const r = await get(p);
          samples[p].ms.push(r.ms);
          if (r.status !== 200) samples[p].bad += 1;
        }
      }
    }),
  );
  out.latency[users] = {
    wallSeconds: Math.round((performance.now() - t0) / 100) / 10,
    pages: Object.fromEntries(pages.map((p) => [p, { n: samples[p].ms.length, p50: pct(samples[p].ms, 0.5), p95: pct(samples[p].ms, 0.95), max: pct(samples[p].ms, 1), non200: samples[p].bad }])),
  };
}
fs.writeFileSync(outFile, `${JSON.stringify(out, null, 1)}\n`);
console.log(JSON.stringify({ label, counts: Object.fromEntries(Object.entries(out.counts).map(([k, v]) => [k, [v.total, v.byClass]])), p95at50: Object.fromEntries(Object.entries(out.latency[50].pages).map(([k, v]) => [k, v.p95])) }));
