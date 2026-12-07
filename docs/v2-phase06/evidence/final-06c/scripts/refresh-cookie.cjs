// Signs the fictional family in (form) when its stored cookie is refused, and stores the new cookie in the chmod-600
// family file. Prints only "kept" / "refreshed" / "failed". Usage (cwd repo root): node refresh-cookie.cjs FAMILY.json
"use strict";
const fs = require("node:fs");
const file = process.argv[2];
const ORIGIN = "http://localhost:4430";
const fx = JSON.parse(fs.readFileSync(file, "utf8"));
(async () => {
  const { chromium } = require("node:module").createRequire(process.cwd() + "/package.json")("@playwright/test");
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ baseURL: ORIGIN, locale: "fr-FR" });
    const v = (fx.cookie ?? "").split("teka3e.session_token=").pop().split(";")[0];
    if (v) await ctx.addCookies([{ name: "teka3e.session_token", value: v, url: ORIGIN, httpOnly: true, sameSite: "Lax" }]);
    const r = await ctx.request.get(`/api/v2/pilot/children/${fx.children[0].id.toLowerCase()}`, { maxRedirects: 0 });
    if (r.status() === 200) { console.log("kept"); return; }
    await ctx.clearCookies();
    const page = await ctx.newPage();
    await page.goto("/connexion", { waitUntil: "networkidle" });
    await page.getByLabel(/^Adresse e-mail/).fill(fx.email);
    await page.locator('input[type="password"]').fill(fx.password);
    await page.getByRole("button", { name: "Se connecter", exact: true }).click();
    await page.waitForURL((u) => u.pathname === "/app" || u.pathname.startsWith("/app/"), { timeout: 30000 });
    const c = (await ctx.cookies()).find((k) => k.name === "teka3e.session_token");
    if (!c) throw new Error("no cookie");
    fx.cookie = `teka3e.session_token=${c.value}`;
    fs.writeFileSync(file, JSON.stringify(fx) + "\n", { mode: 0o600 });
    console.log("refreshed");
  } finally { await browser.close(); }
})().catch(() => { console.log("failed"); process.exitCode = 1; });
