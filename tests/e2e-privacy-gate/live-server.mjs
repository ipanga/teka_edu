/**
 * Privacy gate, LIVE-PATH fake server (Phase 3B.3, B3-E2E-EARLY-SECRET-ASSERTION). Started
 * by scripts/e2e/privacy-gate.ts with random NON-SECRET values in ITS OWN environment only:
 * the Playwright worker never receives them, exactly like live MFA material that only the
 * real server knows. It serves a page that fetches an enrolment-shaped answer (manual key,
 * QR SVG, recovery codes, Set-Cookie) and renders them HIDDEN before any test reads them,
 * plus an endpoint that drops the connection (a failing request carrying a Cookie).
 * Prints "PORT <n>" once listening; nothing else.
 */
import { createServer } from "node:http";
import { URL } from "node:url";

const key = process.env.LIVE_KEY ?? "";
const qrMark = process.env.LIVE_QR_MARK ?? "";
const codes = (process.env.LIVE_CODES ?? "").split(",");
const cookie = process.env.LIVE_COOKIE ?? "";
const jsCookie = process.env.LIVE_JS_COOKIE ?? "";
// A value the test types: it reaches the worker unregistered (page text outside any API answer).
const fillValue = process.env.LIVE_FILL ?? "";

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><title>${qrMark}</title><path d="M0 0h1v1H0z M2 2h1v1H2z"/></svg>`;

const page = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><title>Gate</title></head><body><main>
<p id="mfa-manual-key" hidden></p>
<div class="qr-box"><img alt="QR code" hidden></div>
<ul class="code-list" hidden></ul>
<label>Code <input id="mfa-first"></label>
<p id="typed-source" hidden>${fillValue}</p>
<script>
// Set only on demand, AFTER the only API request: no request carried it, the guard never saw it.
window.setJsCookie = () => { document.cookie = "teka_js=${jsCookie}; path=/"; };
const grouped = (k) => k.replace(/=+$/, "").replace(/(.{4})(?=.)/g, "$1 ");
fetch("/api/v1/mfa/enrollment/start", { method: "POST" }).then((r) => r.json()).then((d) => {
  document.getElementById("mfa-manual-key").textContent = grouped(d.manualKey);
  document.querySelector(".qr-box img").src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(d.qrSvg);
  const ul = document.querySelector(".code-list");
  for (const c of d.recoveryCodes) { const li = document.createElement("li"); li.textContent = c; ul.appendChild(li); }
  document.body.dataset.ready = "1";
}, () => { document.body.dataset.ready = "lost"; });
</script>
</main></body></html>`;

const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  if (req.method === "GET" && url.pathname === "/live") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(page);
    return;
  }
  if (req.method === "POST" && url.pathname === "/api/v1/mfa/enrollment/start") {
    res.writeHead(200, {
      "content-type": "application/json",
      "cache-control": "no-store",
      "set-cookie": `teka3b.mfa=${cookie}; Path=/; HttpOnly; SameSite=Strict`,
    });
    res.end(JSON.stringify({ status: "enrollment_started", qrSvg: svg, manualKey: key, issuer: "Teka Edu", digits: 6, period: 30, restartsLeft: 2, recoveryCodes: codes }));
    return;
  }
  if (url.pathname === "/api/v1/hangup") {
    req.socket.destroy();
    return;
  }
  res.writeHead(404, { "content-type": "application/json" });
  res.end('{"code":"not_found"}');
});

server.listen(0, "127.0.0.1", () => {
  const addr = server.address();
  process.stdout.write(`PORT ${typeof addr === "object" && addr ? addr.port : 0}\n`);
});
