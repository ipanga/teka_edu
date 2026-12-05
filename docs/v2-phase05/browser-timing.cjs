/**
 * Local Chromium timing of the pilot child home, http://localhost:4380 ONLY, unthrottled.
 *
 *   node docs/v2-phase05/browser-timing.cjs FIXTURE.json     (cwd: repo root)
 *
 * FIXTURE.json: the standard fictional fixture (outside the repo, chmod 600) with `cookie` and one PS child.
 * Read only: stored cookie (no sign-in), page GETs, nothing is clicked. Per viewport (390, 1440), 3 times:
 * "cold" is the first navigation of a new browser context (empty HTTP cache; the server may already be warm),
 * "warm" is the next navigation in that same context. No request interception: it would disable the cache.
 *
 * Times are ms from navigation start. jouerVisibleMs and cover*Ms are seen once per animation frame.
 * transferBytes / encodedBytes come from Resource Timing (encoded = body as sent, compressed if the server
 * compressed it). Output holds numbers, statuses and fixed labels only: no URL, host, id, cookie or message.
 *
 * Failed requests are counted by net::ERR_* code, resource type, internal (the one origin above) or external,
 * pilot media route or not, response status received before the failure ("none" if there was no response),
 * and whether the same URL also finished with a status under 400 in that navigation. ERR_ABORTED says the
 * request was cancelled, not who cancelled it or why.
 */
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const ORIGIN = "http://localhost:4380";
const SESSION_COOKIE = "teka3e.session_token";
const VIEWPORTS = { 390: { width: 390, height: 844 }, 1440: { width: 1440, height: 900 } };
const REPEATS = 3;

class CheckFailed extends Error {}
function check(ok, what) {
  if (!ok) throw new CheckFailed(what);
}

function loadFixture(file) {
  check(Boolean(file), "usage: FIXTURE.json");
  const real = fs.realpathSync(file);
  check(path.relative(fs.realpathSync(process.cwd()), real).startsWith(".."), "fixture must be outside the repository");
  check((fs.statSync(real).mode & 0o077) === 0, "fixture must be chmod 600");
  const fx = JSON.parse(fs.readFileSync(real, "utf8"));
  const own = (fx.children ?? []).filter((c) => c.grade === "PS");
  check(own.length === 1 && /^[0-9a-f-]{36}$/i.test(own[0].id), "fixture needs exactly one PS child");
  const text = String(fx.cookie ?? "").trim();
  const at = text.indexOf(`${SESSION_COOKIE}=`);
  const cookie = at >= 0 ? text.slice(at + SESSION_COOKIE.length + 1).split(";")[0] : text;
  check(/^[^\s;,"]+$/.test(cookie), "fixture needs a stored cookie");
  return { child: own[0].id.toLowerCase(), cookie };
}

/** Runs in the page before its scripts: first frame at which each element is visible / each picture decoded. */
function watch() {
  const marks = (window.__timing = {});
  const visible = (el) => Boolean(el) && el.getClientRects().length > 0 && getComputedStyle(el).visibility === "visible";
  const mark = (name) => (marks[name] ??= Math.round(performance.now()));
  const decoded = (img) => visible(img) && img.complete && img.naturalWidth > 0;
  const tick = () => {
    if (visible(document.querySelector("button.play-btn"))) mark("jouer");
    if (decoded(document.querySelector(".hero__next img"))) mark("heroCover");
    const tiles = [...document.querySelectorAll(".act-card__art")];
    if (tiles.length > 0 && tiles.every((t) => decoded(t.querySelector("img")))) mark("tileCovers");
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** One failed request as fixed labels. The URL is read here and never kept in the result. */
function describeFailure(request, status, succeeded) {
  const u = new URL(request.url());
  return {
    code: /^net::(ERR_[A-Z0-9_]+)/.exec(request.failure()?.errorText ?? "")?.[1] ?? "OTHER",
    resourceType: request.resourceType().replace(/[^a-z]/g, ""),
    scope: u.origin === ORIGIN ? "internal" : "external",
    pilotMedia: u.origin === ORIGIN && u.pathname.startsWith("/api/v2/pilot/media/"),
    responseStatus: status ?? "none",
    sameUrlSucceeded: succeeded.has(request.url()),
  };
}

/** Identical label sets merged, with their summed count. */
function aggregate(rows) {
  const groups = new Map();
  for (const { count = 1, ...labels } of rows) {
    const key = JSON.stringify(labels);
    groups.set(key, { ...labels, count: (groups.get(key)?.count ?? 0) + count });
  }
  return [...groups.values()].sort((a, b) => b.count - a.count);
}

async function measure(page, url) {
  const seen = { nonGet: 0, session: [], media: [], failed: [], httpErrors: [], externalResponses: 0 };
  const statuses = new Map();
  const succeeded = new Set();
  const pending = [];
  const onRequest = (r) => {
    if (r.method() !== "GET") seen.nonGet += 1;
  };
  const onFailed = (r) => seen.failed.push(r);
  const onFinished = (r) => {
    if (statuses.get(r) < 400) succeeded.add(r.url());
  };
  const onResponse = (r) => {
    const u = new URL(r.url());
    const scope = u.origin === ORIGIN ? "internal" : "external";
    statuses.set(r.request(), r.status());
    // An http answer from any other origin means something left the intended scope.
    if (scope === "external" && /^https?:$/.test(u.protocol)) seen.externalResponses += 1;
    if (r.status() >= 400) seen.httpErrors.push({ status: r.status(), resourceType: r.request().resourceType(), scope });
    if (u.pathname.startsWith("/api/v2/pilot/media/")) {
      seen.media.push({ status: r.status(), type: r.request().resourceType() });
    } else if (u.pathname.startsWith("/api/v2/pilot/children/") && u.searchParams.has("lessonVersionId")) {
      pending.push(
        r.json().then(
          (body) => {
            const first = body.session?.lesson?.content?.activities?.[0]?.introIllustration;
            const served = Object.keys(body.session?.media?.illustrations ?? {});
            // The ref key is "<mediaId>@<version>".
            seen.session.push({ status: r.status(), hasSession: Boolean(body.session), coverServed: Boolean(first) && served.includes(`${first.mediaId}@${first.version}`) });
          },
          () => seen.session.push({ status: r.status(), hasSession: false, coverServed: false }),
        ),
      );
    }
  };
  page.on("request", onRequest);
  page.on("requestfailed", onFailed);
  page.on("response", onResponse);
  page.on("requestfinished", onFinished);
  try {
    const res = await page.goto(url, { waitUntil: "load", timeout: 60_000 });
    check(res?.status() === 200 && new URL(page.url()).pathname === new URL(url, ORIGIN).pathname, `home navigation answered ${res?.status()}`);
    await page.locator("button.play-btn").waitFor({ timeout: 30_000 });
    // A missing cover is a finding, not an error.
    await page.waitForFunction(() => window.__timing.heroCover && window.__timing.tileCovers, null, { timeout: 15_000 }).catch(() => {});
    await Promise.all(pending);
    const data = await page.evaluate(() => {
      const [nav] = performance.getEntriesByType("navigation");
      const all = [nav, ...performance.getEntriesByType("resource")];
      const sum = (key) => all.reduce((n, e) => n + (e[key] || 0), 0);
      const state = (img) => (!img ? "no-img" : !img.complete ? "loading" : img.naturalWidth > 0 ? "decoded" : "broken");
      return {
        responseStartMs: Math.round(nav.responseStart),
        domReadyMs: Math.round(nav.domContentLoadedEventEnd),
        loadMs: Math.round(nav.loadEventEnd),
        jouerVisibleMs: window.__timing.jouer ?? null,
        heroCoverMs: window.__timing.heroCover ?? null,
        tileCoversMs: window.__timing.tileCovers ?? null,
        heroCover: state(document.querySelector(".hero__next img")),
        tileCovers: [...document.querySelectorAll(".act-card__art")].map((t) => state(t.querySelector("img"))),
        requests: all.length,
        transferBytes: sum("transferSize"),
        encodedBytes: sum("encodedBodySize"),
        decodedBytes: sum("decodedBodySize"),
      };
    });
    const images = seen.media.filter((m) => m.type === "image").map((m) => m.status);
    return {
      ...data,
      sessionReads: seen.session,
      imageStatuses: images,
      failedRequests: seen.failed.length,
      failures: aggregate(seen.failed.map((r) => describeFailure(r, statuses.get(r), succeeded))),
      httpErrors: aggregate(seen.httpErrors),
      externalResponses: seen.externalResponses,
      nonGetRequests: seen.nonGet,
    };
  } finally {
    page.off("requestfinished", onFinished);
    page.off("request", onRequest);
    page.off("requestfailed", onFailed);
    page.off("response", onResponse);
  }
}

async function main() {
  const fx = loadFixture(process.argv[2]);
  const { chromium } = require("@playwright/test");
  // Every host but localhost fails to resolve: nothing leaves the machine, and the cache stays on.
  const browser = await chromium.launch({ args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost"] });
  const report = { browser: `chromium ${browser.version()}`, serverDay: null, runs: [] };
  try {
    for (const [size, viewport] of Object.entries(VIEWPORTS)) {
      for (let repeat = 1; repeat <= REPEATS; repeat += 1) {
        const context = await browser.newContext({ baseURL: ORIGIN, viewport, locale: "fr-FR", timezoneId: "Africa/Kinshasa", serviceWorkers: "block" });
        try {
          await context.addCookies([{ name: SESSION_COOKIE, value: fx.cookie, url: ORIGIN, httpOnly: true, sameSite: "Lax" }]);
          const view = await context.request.get(`${ORIGIN}/api/v2/pilot/children/${fx.child}`, { maxRedirects: 0, timeout: 30_000 });
          check(view.status() === 200, `session check answered ${view.status()}`);
          const day = (await view.json()).date?.day;
          report.serverDay = /^\d{4}-\d\d-\d\d$/.test(day) ? day : null;
          await context.addInitScript(watch);
          const page = await context.newPage();
          for (const cache of ["cold", "warm"]) {
            report.runs.push({ width: Number(size), repeat, cache, ...(await measure(page, `/app/pilote/${fx.child}`)) });
          }
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
    report.totals = {
      failures: aggregate(report.runs.flatMap((r) => r.failures)),
      httpErrors: aggregate(report.runs.flatMap((r) => r.httpErrors)),
      externalResponses: report.runs.reduce((n, r) => n + r.externalResponses, 0),
    };
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  }
}

main().catch((error) => {
  // Only our own fixed messages are printed.
  process.stderr.write(`failed: ${error instanceof CheckFailed ? error.message : `unexpected ${String(error?.name).replace(/\W/g, "")}`}\n`);
  process.exitCode = 1;
});
