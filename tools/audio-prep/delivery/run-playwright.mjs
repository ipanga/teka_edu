// Drive the delivery probe in Playwright Chromium, Playwright WebKit and Brave (real install, Chromium engine).
// usage: node run-playwright.mjs <base-url> <out-dir> <engine...>   engines: chromium webkit brave
import { chromium, webkit } from "playwright";
import { writeFileSync } from "node:fs";
const [base, out, ...engines] = process.argv.slice(2);
const BRAVE = "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser";
let fail = 0;
for (const e of engines) {
  const t0 = Date.now();
  let browser;
  try {
    const args = ["--autoplay-policy=no-user-gesture-required"];
    browser = e === "webkit" ? await webkit.launch() : await chromium.launch(e === "brave" ? { executablePath: BRAVE, args } : { args });
    const page = await browser.newPage();
    await page.goto(base + "/", { waitUntil: "load" });
    await page.waitForFunction(() => window.__done === true, null, { timeout: 15 * 60 * 1000, polling: 1000 });
    const r = await page.evaluate(() => window.__result);
    r.engine = e; r.browserVersion = browser.version(); r.seconds = Math.round((Date.now() - t0) / 1000);
    writeFileSync(`${out}/delivery-${e}.json`, JSON.stringify(r, null, 1) + "\n");
    console.log(e, "done", r.seconds, "s", r.fatal || "");
    if (r.fatal) fail++;
  } catch (err) { fail++; console.log(e, "FAILED", String(err).split("\n")[0]); writeFileSync(`${out}/delivery-${e}.error.txt`, String(err) + "\n"); }
  finally { if (browser) await browser.close(); }
}
process.exit(fail ? 1 : 0);
