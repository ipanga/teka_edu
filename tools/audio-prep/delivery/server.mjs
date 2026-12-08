// TD-5 §3 delivery test server (local only, 127.0.0.1). Serves a delivery SAMPLE with production-like headers:
// content-addressed names, ETag = sha256, Cache-Control immutable, byte ranges (206), conditional 304.
// Media URL: /m/<mode>/<run>/files/<name>; mode normal | slow (32 KB/s) | cut (first response per run+path is
// dropped after 40 % of the body, later ones are normal). Every request is logged; GET /__log?run=<id> returns them.
// usage: node server.mjs <delivery-sample dir> <page dir> <port>
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { join, extname, basename } from "node:path";

const [root, pageDir, port] = process.argv.slice(2);
const TYPES = { ".wav": "audio/wav", ".webm": "audio/webm", ".ogg": "audio/ogg", ".mp3": "audio/mpeg", ".m4a": "audio/mp4",
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json" };
const log = [];
const seen = new Set();
const SLOW_BPS = 32 * 1024, CHUNK = 4096;

function sendPage(res, file) {
  const b = readFileSync(file);
  res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream", "cache-control": "no-store",
    "content-length": b.length, "content-security-policy": "default-src 'self'; media-src 'self' blob:; script-src 'self'; connect-src 'self'" });
  res.end(b);
}

createServer((req, res) => {
  const u = new URL(req.url, "http://127.0.0.1");
  if (u.pathname === "/" || u.pathname === "/index.html") return sendPage(res, join(pageDir, "index.html"));
  if (u.pathname === "/probe.js") return sendPage(res, join(pageDir, "probe.js"));
  if (u.pathname === "/manifest.json") return sendPage(res, join(root, "manifest.json"));
  if (u.pathname === "/__log") {
    const r = u.searchParams.get("run");
    const b = Buffer.from(JSON.stringify(log.filter((e) => !r || e.run === r)));
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
    return res.end(b);
  }
  const m = u.pathname.match(/^\/m\/(normal|slow|cut)\/([A-Za-z0-9_-]{1,64})\/files\/([0-9a-f]{64}\.(wav|webm|ogg|mp3|m4a))$/);
  if (!m || !existsSync(join(root, "files", m[3]))) { res.writeHead(404); return res.end(); }
  const [, mode, run, name] = m;
  const body = readFileSync(join(root, "files", name));
  const etag = `"${basename(name, extname(name))}"`;
  const entry = { at: Date.now(), run, mode, file: name, method: req.method, range: req.headers.range || null,
    ifNoneMatch: req.headers["if-none-match"] || null, status: 0, bytesSent: 0, aborted: false };
  log.push(entry);
  const head = { "content-type": TYPES[extname(name)], etag, "cache-control": "public, max-age=31536000, immutable",
    "accept-ranges": "bytes", "last-modified": "Tue, 08 Dec 2026 00:00:00 GMT" };
  if (req.headers["if-none-match"] === etag) { entry.status = 304; res.writeHead(304, head); return res.end(); }
  let start = 0, end = body.length - 1, status = 200;
  const rg = req.headers.range && req.headers.range.match(/^bytes=(\d*)-(\d*)$/);
  if (rg) {
    if (rg[1] === "") { start = Math.max(0, body.length - Number(rg[2])); } else { start = Number(rg[1]); if (rg[2] !== "") end = Math.min(end, Number(rg[2])); }
    if (start > end || start >= body.length) { entry.status = 416; res.writeHead(416, { "content-range": `bytes */${body.length}` }); return res.end(); }
    status = 206; head["content-range"] = `bytes ${start}-${end}/${body.length}`;
  }
  head["content-length"] = end - start + 1;
  entry.status = status;
  res.writeHead(status, head);
  if (req.method === "HEAD") return res.end();
  const part = body.subarray(start, end + 1);
  const key = run + "/" + name;
  const cutAt = mode === "cut" && !seen.has(key) ? Math.floor(part.length * 0.4) : -1;
  seen.add(key);
  let off = 0;
  const step = () => {
    if (res.destroyed) { entry.aborted = true; return; }
    if (cutAt >= 0 && off >= cutAt) { entry.aborted = true; entry.bytesSent = off; return res.destroy(); }
    const n = Math.min(CHUNK, part.length - off, cutAt >= 0 ? cutAt - off : Infinity);
    if (n <= 0) { entry.bytesSent = off; return res.end(); }
    res.write(part.subarray(off, off + n));
    off += n; entry.bytesSent = off;
    if (mode === "slow") setTimeout(step, (n / SLOW_BPS) * 1000); else setImmediate(step);
  };
  step();
}).listen(Number(port), "127.0.0.1", () => console.log("delivery test server on", port));
