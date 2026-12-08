// Drive the delivery probe in the INSTALLED Firefox over WebDriver BiDi (Playwright's Firefox does not launch here).
// Installs nothing; temporary profile with autoplay allowed for muted media only by default prefs.
// usage: node run-firefox-bidi.mjs <base-url> <out-dir>
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
const [base, out] = process.argv.slice(2);
const EXE = "/Applications/Firefox.app/Contents/MacOS/firefox";
const port = 9400 + Math.floor(Math.random() * 400);
const profile = mkdtempSync(join(tmpdir(), "teka-ff-"));
writeFileSync(join(profile, "user.js"), 'user_pref("media.autoplay.default", 0);\nuser_pref("browser.shell.checkDefaultBrowser", false);\n');
const ff = spawn(EXE, ["-headless", "-no-remote", "-profile", profile, "--remote-debugging-port", String(port)], { stdio: "ignore" });
let ws, id = 0; const pending = new Map();
const bidi = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
let rc = 1;
try {
  for (let k = 0; k < 60 && !ws; k++) {
    await sleep(500);
    try { const s = new WebSocket(`ws://127.0.0.1:${port}/session`); await new Promise((r, j) => { s.onopen = r; s.onerror = j; }); ws = s; } catch {}
  }
  if (!ws) throw new Error("no BiDi socket");
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { const p = pending.get(d.id); pending.delete(d.id); d.type === "error" ? p.rej(new Error(d.error + ": " + d.message)) : p.res(d.result); } };
  const s = await bidi("session.new", { capabilities: { alwaysMatch: {} } });
  const ctx = (await bidi("browsingContext.getTree")).contexts[0].context;
  await bidi("browsingContext.navigate", { context: ctx, url: base + "/", wait: "complete" });
  const t0 = Date.now();
  for (;;) {
    await sleep(2000);
    const r = await bidi("script.evaluate", { expression: "window.__done === true", target: { context: ctx }, awaitPromise: false });
    if (r.result && r.result.value === true) break;
    if (Date.now() - t0 > 15 * 60 * 1000) throw new Error("timeout");
  }
  const r = await bidi("script.evaluate", { expression: "JSON.stringify(window.__result)", target: { context: ctx }, awaitPromise: false });
  const res = JSON.parse(r.result.value);
  res.engine = "firefox-native-bidi"; res.browserVersion = s.capabilities.browserVersion; res.seconds = Math.round((Date.now() - t0) / 1000);
  writeFileSync(`${out}/delivery-firefox.json`, JSON.stringify(res, null, 1) + "\n");
  console.log("firefox done", res.seconds, "s", res.fatal || ""); rc = res.fatal ? 1 : 0;
  await bidi("session.end").catch(() => null);
} catch (e) { console.log("firefox FAILED", String(e)); writeFileSync(`${out}/delivery-firefox.error.txt`, String(e) + "\n"); }
finally { ff.kill(); await sleep(500); rmSync(profile, { recursive: true, force: true }); }
process.exit(rc);
