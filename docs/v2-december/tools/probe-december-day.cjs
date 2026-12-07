/**
 * LOCAL FIXTURE ONLY. Browser QA of one DECEMBER 2026 fixture day (PS, MS, GS), against the local app on
 * http://localhost:4392 (TEKA_V2_PROBE_ORIGIN may name another http://localhost:<port>). Derived from
 * docs/v2-phase04/tools/probe-batch-day.cjs (September); differences:
 *   - expectations come from docs/v2-december/COVERAGE.tsv and content/v2/december/<day>/<grade>.json,
 *     lesson key "pilot.december.<lessonId>" (publish-december.mjs); no accepted-baseline day;
 *   - every scorable activity is first answered WRONG (expects stage practice + lastResult "retry", the
 *     « On essaie encore » message and « Réessayer »), the local state is undone, then answered right;
 *   - at intro, the activity's intro illustration is rendered; at practice, every illustration of the
 *     activity's params is rendered; compare_quantities / match_equal_sets groups draw exactly `quantity`
 *     copies of their picture (and the model too); sort_by_group group count is recorded;
 *   - asset bytes are probed from a SECOND page, so the play page's own media requests (pictures and
 *     audio the player itself loads) are counted and must all answer 200/206/304;
 *   - decoded picture sizes (wide 768×512 noted) and audio durations (max reported) are recorded;
 *   - the audio error / missing-audio messages must never show;
 *   - layout (Phase 06 UI D1-D5): at 1440x900 and 390x844, on every practice screen and again after a wrong
 *     answer + « Réessayer »: no horizontal overflow, no picture outside the viewport, every card reachable
 *     (scrolled into view, fully visible, elementFromPoint at its centre is the card), labels and pictures inside
 *     their card, no word broken inside the word, no overlapping cards; at 1440 a pointer resting on a card's
 *     bottom edge keeps it hovered (no hover flicker), with and without reduced motion. These FAIL the grade
 *     (TEKA_V2_PROBE_LAYOUT=observe records them only, as before).
 *
 *   node docs/v2-december/tools/probe-december-day.cjs YYYY-MM-DD BATCH FIXTURE.json OUTDIR   (cwd: repo root)
 *
 * TEKA_V2_PROBE_MONTH=october (Phase 06, 2026-12-07) probes an October 2026 day instead: docs/v2-october/COVERAGE.tsv,
 * content/v2/october/<day>/<grade>.json, lesson key "pilot.october.<lessonId>", days 2026-10-DD. Unset or "december":
 * exactly the December behaviour. TEKA_V2_PROBE_MONTH=november (Phase 06-B) likewise: docs/v2-november/COVERAGE.tsv,
 * content/v2/november/<day>/<grade>.json, "pilot.november.<lessonId>", days 2026-11-DD.
 * TEKA_V2_PROBE_MONTH=january (Phase 06-C) likewise: docs/v2-january/COVERAGE.tsv, content/v2/january/<day>/<grade>.json,
 * "pilot.january.<lessonId>", days 2027-01-DD (the only month in the next calendar year).
 * TEKA_V2_PROBE_TABLET=1 (Phase 06-B) adds an 820x1180 tablet viewport to every layout pass (screenshots, overflow,
 * pictures, card checks, retry layout); unset: exactly the two sizes above. The 390-only sort-label check is unchanged.
 * TEKA_V2_PROBE_ENGINE=chromium|webkit|firefox (default chromium). FIXTURE.json (private, outside the
 * repo, chmod 600): { email, password, cookie?, children: [{ grade, id }] }, fictional disposable accounts.
 * The stored cookie is used first; the form sign-in only runs when the API answers 401.
 *
 * Privacy: stdout and OUTDIR/<day>-b<batch>.json hold public lesson data, counts and step names; error
 * messages are never printed. Screenshots show only the pilot screens.
 */
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { isDeepStrictEqual } = require("node:util");

const ORIGIN = process.env.TEKA_V2_PROBE_ORIGIN ?? "http://localhost:4392";
/** SESSION_COOKIE of src/server/config/cookies.ts. */
const SESSION_COOKIE = "teka3e.session_token";
const GRADES = ["PS", "MS", "GS"];
const MONTHS = { december: "2026-12", october: "2026-10", november: "2026-11", january: "2027-01" };
const MONTH = process.env.TEKA_V2_PROBE_MONTH ?? "december";
const MONTH_OK = Object.hasOwn(MONTHS, MONTH);
const DAY_RE = new RegExp(`^${MONTH_OK ? MONTHS[MONTH] : "xxxx-xx"}-(0[1-9]|[12]\\d|3[01])$`);
const SIZES = { 1440: { width: 1440, height: 900 }, 390: { width: 390, height: 844 }, ...(process.env.TEKA_V2_PROBE_TABLET === "1" ? { 820: { width: 820, height: 1180 } } : {}) };
const RETRY_HEADING = "On essaie encore";
const AUDIO_TROUBLE = ["Le son ne marche pas pour le moment. Le texte est affiché.", "Pas de son pour ce passage. Le texte est affiché."];

const [day, batch, fixtureFile, outDir] = process.argv.slice(2);
const report = { day, batch, result: "failed", checks: 0, step: "arguments", grades: {}, kindsPlayed: [], axe: [], defects: [], screenshots: 0, failures: [] };
const kindsPlayed = new Set();
const ENGINE = process.env.TEKA_V2_PROBE_ENGINE ?? "chromium";
const ENGINE_OK = ["chromium", "webkit", "firefox"].includes(ENGINE);
const SUFFIX = ENGINE_OK && ENGINE !== "chromium" ? `-${ENGINE}` : "";
if (SUFFIX) report.engine = ENGINE;

/**
 * Layout defects seen while the lesson still plays. Since Phase 06 (UI D1-D5, 2026-12-06) every one is ALSO a
 * failure of its grade (the lesson is still played to the end so that every defect is collected); set
 * TEKA_V2_PROBE_LAYOUT=observe to get the earlier record-only behaviour.
 */
const LAYOUT_STRICT = process.env.TEKA_V2_PROBE_LAYOUT !== "observe";
let currentGrade = null;
function defect(kind, extra = {}) {
  report.defects.push({ kind, grade: currentGrade, step: report.step, ...extra });
  if (LAYOUT_STRICT) report.failures.push({ grade: currentGrade, step: report.step, reason: `layout ${kind}${extra.size ? ` at ${extra.size}` : ""}` });
}

class CheckFailed extends Error {}
function check(ok, what) {
  report.checks += 1;
  if (!ok) throw new CheckFailed(what);
}
function fail(grade, error) {
  // Local diagnosis only (TEKA_V2_PROBE_DEBUG=1): the raw message goes to stderr, never to the report.
  if (process.env.TEKA_V2_PROBE_DEBUG === "1") process.stderr.write(`[debug] ${grade} ${report.step}: ${String(error?.message ?? error).slice(0, 2000)}\n`);
  report.failures.push({ grade, step: report.step, reason: error instanceof CheckFailed ? error.message : `unexpected ${String(error?.name ?? "error").replace(/\W/g, "")}` });
}

/* ------------------------------------------------------------------ inputs */

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

function loadFixture() {
  const real = fs.realpathSync(fixtureFile);
  const rel = path.relative(fs.realpathSync(process.cwd()), real);
  check(rel.startsWith("..") || path.isAbsolute(rel), "fixture must be outside the repository");
  check((fs.statSync(real).mode & 0o077) === 0, "fixture must be chmod 600");
  const fx = readJson(real);
  check(typeof fx.email === "string" && typeof fx.password === "string", "fixture needs email and password");
  for (const g of GRADES) {
    const own = (fx.children ?? []).filter((c) => c.grade === g);
    check(own.length === 1 && /^[0-9a-f-]{36}$/i.test(own[0].id), `fixture needs exactly one ${g} child`);
  }
  return fx;
}

function sessionCookie(fx) {
  if (fx.cookie === undefined || fx.cookie === null || fx.cookie === "") return null;
  check(typeof fx.cookie === "string", "fixture cookie must be a string");
  const text = fx.cookie.trim();
  const at = text.indexOf(`${SESSION_COOKIE}=`);
  const value = at >= 0 ? text.slice(at + SESSION_COOKIE.length + 1).split(";")[0] : text;
  check(/^[^\s;,"]+$/.test(value), "fixture cookie format");
  return value;
}

/** Expected lesson per grade: the month matrix row plus its candidate JSON. */
function loadExpected() {
  const [header, ...lines] = fs.readFileSync(`docs/v2-${MONTH}/COVERAGE.tsv`, "utf8").trim().split(/\r?\n/);
  const names = header.split("\t");
  const rows = lines.map((l) => Object.fromEntries(l.split("\t").map((v, i) => [names[i], v])));
  return Object.fromEntries(
    GRADES.map((grade) => {
      const own = rows.filter((r) => r.date === day && r.batch === batch && r.grade === grade);
      check(own.length === 1, `matrix needs exactly one ${grade} row for this day and batch`);
      const candidate = readJson(`content/v2/${MONTH}/${day}/${grade}.json`);
      const lesson = candidate.fixture.lesson;
      check(lesson.titleFr === own[0].title, `${grade} matrix and candidate titles agree`);
      const kinds = [...new Set(lesson.activities.map((a) => a.kind))].sort();
      check(isDeepStrictEqual(kinds, [...new Set(own[0].mechanic.split("+"))].sort()), `${grade} matrix mechanic matches the candidate kinds`);
      return [grade, { lessonId: `pilot.${MONTH}.${candidate.lessonId}`, lesson }];
    }),
  );
}

/* ------------------------------------------------------------------ API and media (read only) */

function diffPaths(a, b, at = "lesson", out = []) {
  if (isDeepStrictEqual(a, b)) return out;
  if (a && b && typeof a === "object" && typeof b === "object") {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diffPaths(a[k], b[k], `${at}.${k}`, out);
  } else out.push(at);
  return out;
}

async function apiGet(page, url) {
  const r = await page.evaluate(async (u) => {
    const res = await fetch(u, { cache: "no-store", credentials: "same-origin", headers: { Accept: "application/json" } });
    return { status: res.status, body: res.ok ? await res.json() : null };
  }, url);
  check(r.status === 200, `pilot GET answered ${r.status}`);
  return r.body;
}

function withoutPins(node) {
  if (Array.isArray(node)) return node.map(withoutPins);
  if (!node || typeof node !== "object") return node;
  const isRef = typeof node.mediaId === "string";
  return Object.fromEntries(Object.entries(node).filter(([k]) => !(isRef && k === "sha256")).map(([k, v]) => [k, withoutPins(v)]));
}

function pinnedRefs(node, out = new Map()) {
  if (node && typeof node === "object") {
    if (typeof node.mediaId === "string") out.set(`${node.mediaId}@${node.version}`, node.sha256);
    else for (const v of Object.values(node)) pinnedRefs(v, out);
  }
  return out;
}

/** Fetches one served asset once, then hashes and decodes those same received bytes. */
async function probeAsset(page, src, kind) {
  return page.evaluate(
    async ({ src, kind }) => {
      const res = await fetch(src, { cache: "no-store", credentials: "same-origin", signal: AbortSignal.timeout(20_000) });
      if (!res.ok) return { status: res.status };
      const type = res.headers.get("content-type") ?? "";
      const bytes = await res.arrayBuffer();
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      const sha = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
      const decode =
        kind === "illustrations"
          ? createImageBitmap(new Blob([bytes], { type })).then((i) => ({ ok: i.width > 0 && i.height > 0, width: i.width, height: i.height }))
          : new OfflineAudioContext(1, 1, 44100).decodeAudioData(bytes).then((a) => ({ ok: a.duration > 0, seconds: a.duration }));
      const usable = await Promise.race([decode.catch(() => ({ ok: false })), new Promise((resolve) => setTimeout(() => resolve({ ok: false }), 20_000))]);
      return { status: res.status, typeOk: type.startsWith(kind === "illustrations" ? "image/" : "audio/"), sha, usable };
    },
    { src, kind },
  );
}

async function verifyGrade(apiPage, child, grade, expected, entry) {
  report.step = "view";
  const base = `/api/v2/pilot/children/${child.id.toLowerCase()}`;
  const view = await apiGet(apiPage, base);
  check(view.enabled === true && view.access.canWrite === true, "pilot enabled and writable");
  check(view.date.day === day, "server fixture day is the requested day");
  check(view.plans.length === 1, "exactly one planned slot");
  const [plan] = view.plans;
  check(plan.gradeCode === grade && plan.date === day && plan.titleFr === expected.lesson.titleFr, "slot grade, date and title");

  report.step = "session";
  const { session } = await apiGet(apiPage, `${base}?lessonVersionId=${encodeURIComponent(plan.lessonVersionId)}`);
  check(session?.lessonVersionId === plan.lessonVersionId, "session of the planned lesson");
  const content = session.lesson.content;
  check(session.lesson.lessonId === expected.lessonId, "lesson key");
  check(content.titleFr === expected.lesson.titleFr, "lesson title");
  check(isDeepStrictEqual(content.activities.map((a) => a.kind), expected.lesson.activities.map((a) => a.kind)), "activity kinds");
  const differs = diffPaths(withoutPins(content), withoutPins(expected.lesson));
  check(differs.length === 0, `canonical lesson content, pin hashes excluded: ${differs.length} differ (${differs.slice(0, 8).join(", ")})`);

  report.step = "media";
  const refs = pinnedRefs(content);
  const served = ["illustrations", "audio"].flatMap((kind) => Object.entries(session.media[kind]).map(([key, a]) => ({ kind, key, src: a.src })));
  // Audio clips are pinned in the lesson too (prompt / help / feedback clips), so every pin must be served.
  check(isDeepStrictEqual(served.map((a) => a.key).sort(), [...refs.keys()].sort()), "every pinned asset is served, and no other");
  const queue = [...served];
  const stats = { illustrations: 0, wide: 0, square: 0, other: 0, audio: 0, maxAudioSeconds: 0, sizes: {} };
  const probeNext = async () => {
    for (let asset = queue.shift(); asset; asset = queue.shift()) {
      const sha = refs.get(asset.key);
      check(/^[0-9a-f]{64}$/.test(sha ?? "") && asset.src === `/api/v2/pilot/media/${sha}?child=${child.id.toLowerCase()}`, `pinned URL of ${asset.key}`);
      const r = await probeAsset(apiPage, asset.src, asset.kind);
      check(r.status === 200 && r.sha === sha, `bytes of ${asset.key}`);
      check(r.typeOk === true, `content type of ${asset.key}`);
      check(r.usable?.ok === true, `${asset.kind === "audio" ? "audio" : "image"} decodes: ${asset.key}`);
      if (asset.kind === "audio") {
        stats.audio += 1;
        stats.maxAudioSeconds = Math.max(stats.maxAudioSeconds, Math.round(r.usable.seconds * 100) / 100);
        check(r.usable.seconds <= 17, `audio at most 17 s: ${asset.key}`);
      } else {
        stats.illustrations += 1;
        const size = `${r.usable.width}x${r.usable.height}`;
        stats.sizes[size] = (stats.sizes[size] ?? 0) + 1;
        if (r.usable.width === 768 && r.usable.height === 512) stats.wide += 1;
        else if (r.usable.width === r.usable.height) stats.square += 1;
        else stats.other += 1;
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, probeNext));
  entry.media = stats;
  entry.title = content.titleFr;
  entry.lessonId = session.lesson.lessonId;
  entry.kinds = content.activities.map((a) => a.kind);
  entry.mixedKinds = new Set(entry.kinds.filter((k) => k !== "guided_practice")).size > 1;
  entry.sortGroups = content.activities.filter((a) => a.kind === "sort_by_group").map((a) => a.params.groups.length);
  return { content, illustrationSha: new Map(served.filter((a) => a.kind === "illustrations").map((a) => [a.key, refs.get(a.key)])) };
}

/* ------------------------------------------------------------------ browser play */

function named(text) {
  return new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s*")}$`);
}

async function shoot(page, grade, stage) {
  let sortLabels = null;
  for (const [size, viewport] of Object.entries(SIZES)) {
    await page.setViewportSize(viewport);
    await page.screenshot({ path: path.join(outDir, `${day}-${grade}-${size}-${stage}${SUFFIX}.png`) });
    report.screenshots += 1;
    const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    if (!fits && process.env.TEKA_V2_PROBE_DEBUG === "1") {
      const wide = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        offenders: [...document.querySelectorAll("body *")]
          .map((e) => ({ e, r: e.getBoundingClientRect() }))
          .filter(({ r }) => r.right > window.innerWidth + 1 && r.width > 0)
          .slice(0, 12)
          .map(({ e, r }) => `${e.tagName}.${[...e.classList].join(".")} l${Math.round(r.left)} r${Math.round(r.right)} pos:${getComputedStyle(e).position}`),
        // Intrinsic minimum widths of the player grid's rows (which one forces the track wider than the viewport).
        grid: (() => {
          const g = document.querySelector(".screen--player");
          if (!g) return null;
          const mc = (el) => {
            const old = el.style.width;
            el.style.width = "min-content";
            const v = Math.round(el.getBoundingClientRect().width);
            el.style.width = old;
            return v;
          };
          const bar = g.querySelector("header.player-bar");
          const parts = bar ? [bar, ...bar.querySelectorAll("*")].filter((e) => e.tagName !== "path").map((e) => { const cs = getComputedStyle(e); return `${e.tagName}.${[...e.classList].join(".")} w${Math.round(e.getBoundingClientRect().width)} mc${mc(e)} ${cs.display}/${cs.position} pad${cs.paddingLeft},${cs.paddingRight} minw${cs.minWidth} gap${cs.columnGap}`; }) : [];
          return { columns: getComputedStyle(g).gridTemplateColumns, rows: [...g.children].filter((c) => getComputedStyle(c).position !== "absolute").map((c) => `${c.tagName}.${[...c.classList].join(".")} mc${mc(c)}`), bar: parts };
        })(),
      }));
      process.stderr.write(`[debug] overflow ${size} ${stage} ${JSON.stringify(wide)}\n`);
    }
    // Recorded as a defect observation (with the overflow width), so the rest of the lesson is still played.
    if (!fits) defect("horizontal_overflow", { size: Number(size), stage, px: await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) });
    const outside = await page.evaluate(() => [...document.querySelectorAll(".teka-phase01 img")].filter((i) => { const r = i.getBoundingClientRect(); return r.width > 0 && (r.left < -1 || r.right > window.innerWidth + 1); }).length);
    if (outside > 0) defect("pictures_outside_viewport", { size: Number(size), stage, pictures: outside });
    if (size === "390" && stage === "sort_by_group") sortLabels = await measureSortLabels(page);
    await cardChecks(page, Number(size), stage);
  }
  await page.setViewportSize(SIZES[1440]);
  if (stage !== "home" && stage !== "intro" && stage !== "complete") await hoverChecks(page, stage);
  if (sortLabels && sortLabels.total > 0) {
    check(sortLabels.outside === 0, `sort item labels inside their button border at 390 (${grade}, ${day}): ${sortLabels.outside} of ${sortLabels.total} outside or not visible`);
  }
}

/* ------------------------------------------------------------------ layout assertions (UI D1-D5) */

const CARDS = ".step--choice button.discover-card, .step--choice li.discover-card, .step--choice button.option";

/** Waits for two frames so a viewport change or a state change is laid out before it is measured. */
async function settle(page) {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

/**
 * D3 / D5: every card of the activity keeps its label and picture inside its own border, no label word is broken
 * inside the word (a break at an existing hyphen is allowed), and no two cards overlap.
 */
async function cardContentProblems(page) {
  return page.evaluate((selector) => {
    const problems = [];
    const cards = [...document.querySelectorAll(selector)].filter((c) => c.getBoundingClientRect().width > 0);
    const inner = (el) => {
      const b = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return { left: b.left + parseFloat(s.borderLeftWidth) - 1, right: b.right - parseFloat(s.borderRightWidth) + 1, top: b.top + parseFloat(s.borderTopWidth) - 1, bottom: b.bottom - parseFloat(s.borderBottomWidth) + 1 };
    };
    const outside = (r, box) => r.left < box.left || r.right > box.right || r.top < box.top || r.bottom > box.bottom;
    const labelOf = (card) => card.querySelector(":scope > .discover-card__label, :scope > .option__label");
    const nameOf = (card) => (labelOf(card)?.textContent ?? card.getAttribute("aria-label") ?? "").trim().slice(0, 40);
    for (const card of cards) {
      const box = inner(card);
      const label = labelOf(card);
      if (label && getComputedStyle(label).visibility === "visible") {
        const range = document.createRange();
        range.selectNodeContents(label);
        const lines = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
        if (lines.some((r) => outside(r, box))) problems.push({ kind: "card_label_outside_card", card: nameOf(card) });
        const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          for (const m of node.data.matchAll(/[^\s-]+/g)) {
            const word = document.createRange();
            word.setStart(node, m.index);
            word.setEnd(node, m.index + m[0].length);
            const tops = new Set([...word.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)));
            if (tops.size > 1) problems.push({ kind: "card_label_word_broken", card: nameOf(card), word: m[0] });
          }
        }
      }
      const visual = card.querySelector(":scope > .visual");
      if (visual) {
        const v = visual.getBoundingClientRect();
        if (v.width > 0 && (v.left < box.left || v.right > box.right)) problems.push({ kind: "card_picture_outside_card", card: nameOf(card) });
      }
    }
    for (let i = 0; i < cards.length; i += 1) {
      const a = cards[i].getBoundingClientRect();
      for (let j = i + 1; j < cards.length; j += 1) {
        const b = cards[j].getBoundingClientRect();
        const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (w > 1 && h > 1) problems.push({ kind: "cards_overlap", card: nameOf(cards[i]), other: nameOf(cards[j]) });
      }
    }
    return problems;
  }, CARDS);
}

/**
 * D1 / D3: every card can be brought into the stage's visible area by scrolling (scrollIntoView, as a browser
 * would on Tab or a wheel would by hand): it is then fully visible when it fits, and the point at the centre of
 * its visible part hits the card itself (elementFromPoint), so a pointer can reach it.
 */
async function cardReachProblems(page) {
  const count = await page.locator(CARDS).count();
  const problems = [];
  for (let i = 0; i < count; i += 1) {
    const card = page.locator(CARDS).nth(i);
    await card.evaluate((el) => el.scrollIntoView({ block: "nearest", inline: "nearest" }));
    await settle(page);
    const r = await card.evaluate((el) => {
      const scroller = el.closest("section.stage");
      // scrollIntoView({ block: "nearest" }) may stop a few px short in WebKit: finish the scroll by hand, within the
      // stage's own scroll range (content above its scroll origin, the D1 defect, stays out of reach).
      if (scroller) {
        const s = scroller.getBoundingClientRect();
        const b = el.getBoundingClientRect();
        const visTop = Math.max(s.top, 0);
        const visBottom = Math.min(s.bottom, innerHeight);
        if (b.height <= visBottom - visTop) {
          if (b.bottom > visBottom) scroller.scrollTop += Math.ceil(b.bottom - visBottom);
          else if (b.top < visTop) scroller.scrollTop -= Math.ceil(visTop - b.top);
        }
      }
      const box = el.getBoundingClientRect();
      if (box.width === 0) return null;
      const stage = scroller?.getBoundingClientRect() ?? { top: 0, left: 0, bottom: innerHeight, right: innerWidth };
      const top = Math.max(stage.top, 0);
      const bottom = Math.min(stage.bottom, innerHeight);
      const left = Math.max(stage.left, 0);
      const right = Math.min(stage.right, innerWidth);
      const fits = box.height <= bottom - top + 1 && box.width <= right - left + 1;
      const fully = box.top >= top - 1 && box.bottom <= bottom + 1 && box.left >= left - 1 && box.right <= right + 1;
      const vt = Math.max(box.top, top);
      const vb = Math.min(box.bottom, bottom);
      const vl = Math.max(box.left, left);
      const vr = Math.min(box.right, right);
      const hit = vb - vt >= 1 && vr - vl >= 1 ? document.elementFromPoint((vl + vr) / 2, (vt + vb) / 2) : null;
      const name = (el.querySelector(".discover-card__label, .option__label")?.textContent ?? el.getAttribute("aria-label") ?? "").trim().slice(0, 40);
      const geometry = { card: [Math.round(box.top), Math.round(box.bottom)], visible: [Math.round(top), Math.round(bottom)], scroll: scroller ? [Math.round(scroller.scrollTop), scroller.scrollHeight, scroller.clientHeight] : null };
      return { name, fits, fully, reachable: hit !== null && el.contains(hit), above: box.top < top - 1, geometry };
    });
    if (!r) continue;
    if (!r.reachable) problems.push({ kind: "card_unreachable", card: r.name, above: r.above, geometry: r.geometry });
    else if (r.fits && !r.fully) problems.push({ kind: "card_not_fully_visible", card: r.name, above: r.above, geometry: r.geometry });
  }
  return problems;
}

/** Card content, reachability and overflow at the current viewport; every problem is a layout failure. */
async function cardChecks(page, size, stage) {
  await settle(page);
  report.layoutChecks = (report.layoutChecks ?? 0) + 1;
  for (const { kind, ...detail } of [...(await cardContentProblems(page)), ...(await cardReachProblems(page))]) defect(kind, { size, stage, ...detail });
  const px = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (px > 1 && stage.startsWith("retry")) defect("horizontal_overflow", { size, stage, px });
}

/**
 * D2: with the pointer resting 2 px above the bottom edge of a card, the card stays hovered for a whole second
 * (the hover lift must not move the card out from under the pointer). Checked with and without reduced motion.
 */
async function hoverChecks(page, stage) {
  const targets = [".step--choice button.option:not([aria-disabled=true])", ".step--choice button.discover-card:not([aria-disabled=true])", ".step--choice li.discover-card"];
  try {
    for (const motion of ["no-preference", "reduce"]) {
      await page.emulateMedia({ reducedMotion: motion });
      for (const selector of targets) {
        const card = page.locator(selector).first();
        if ((await card.count()) === 0) continue;
        await park(page);
        await card.evaluate((el) => el.scrollIntoView({ block: "center", inline: "nearest" }));
        await settle(page);
        await page.waitForTimeout(250);
        const box = await card.boundingBox();
        if (!box) continue;
        await page.mouse.move(box.x + box.width / 2, box.y + box.height - 2);
        const states = await card.evaluate(async (el) => {
          const out = [];
          const t0 = performance.now();
          while (performance.now() - t0 < 1000) {
            await new Promise((resolve) => requestAnimationFrame(resolve));
            out.push(el.matches(":hover"));
          }
          return out;
        });
        report.hoverChecks = (report.hoverChecks ?? 0) + 1;
        const flips = states.filter((v, i) => i > 0 && v !== states[i - 1]).length;
        if (flips > 0 || !states.every(Boolean)) defect("hover_unstable_at_bottom_edge", { size: 1440, stage, motion, target: selector.split(" ")[1], flips, frames: states.length });
      }
    }
  } finally {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await park(page);
  }
}

async function measureSortLabels(page) {
  return page.locator(".step--choice button.discover-card[aria-pressed]:has(.discover-card__label)").evaluateAll((buttons) => {
    const outside = buttons.filter((button) => {
      const box = button.getBoundingClientRect();
      const style = getComputedStyle(button);
      const left = box.left + parseFloat(style.borderLeftWidth) - 1;
      const right = box.right - parseFloat(style.borderRightWidth) + 1;
      const top = box.top + parseFloat(style.borderTopWidth) - 1;
      const bottom = box.bottom - parseFloat(style.borderBottomWidth) + 1;
      const label = button.querySelector(".discover-card__label");
      const range = document.createRange();
      range.selectNodeContents(label);
      const lines = getComputedStyle(label).visibility === "visible" ? [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0) : [];
      return lines.length === 0 || lines.some((r) => r.left < left || r.right > right || r.top < top || r.bottom > bottom);
    });
    return { total: buttons.length, outside: outside.length };
  });
}

async function nodeDetails(page, nodes) {
  return Promise.all(
    nodes.map(async (node) => {
      const detail = {};
      try {
        const selector = node.target.length === 1 && typeof node.target[0] === "string" ? node.target[0] : null;
        const found = selector
          ? await page.evaluate((s) => {
              const el = document.querySelector(s);
              return el && { tag: el.tagName.toLowerCase(), classes: [...el.classList] };
            }, selector)
          : null;
        if (found) {
          detail.tag = found.tag;
          detail.classes = found.classes.filter((c) => /^[A-Za-z_-]{1,40}[0-9]{0,3}$|^[a-z]+(?:[_-]{1,2}[a-z0-9]{1,20}){1,5}$/.test(c));
        }
      } catch {
        // Diagnostics only.
      }
      const data = [...node.any, ...node.all, ...node.none].map((c) => c.data).find((d) => typeof d?.contrastRatio === "number");
      if (data) {
        detail.contrastRatio = data.contrastRatio;
        const expected = Number.parseFloat(data.expectedContrastRatio);
        if (Number.isFinite(expected)) detail.expectedContrastRatio = expected;
      }
      return detail;
    }),
  );
}

async function inspect(page, grade, stage) {
  const AxeBuilder = require("@axe-core/playwright").default;
  const broken = await page.evaluate(async () => {
    const images = [...document.querySelectorAll(".teka-phase01 img")];
    const ok = await Promise.all(images.map((i) => i.decode().then(() => i.naturalWidth > 0, () => false)));
    return ok.filter((x) => !x).length;
  });
  check(broken === 0, `rendered images decode (${stage})`);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const { violations } = await new AxeBuilder({ page }).include(".teka-phase01").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  for (const v of violations) report.axe.push({ grade, stage, rule: v.id, impact: v.impact, nodes: v.nodes.length, details: await nodeDetails(page, v.nodes) });
  await shoot(page, grade, stage);
  check(!violations.some((v) => v.impact === "serious" || v.impact === "critical"), `no serious axe violation (${stage})`);
}

/** Every picture of `node` (pinned shas) is drawn in the player, as an <img> or an SVG <image>, and decoded. */
async function picturesRendered(page, node, illustrationSha, what) {
  const shas = [...pinnedRefs(node).keys()].filter((k) => illustrationSha.has(k)).map((k) => illustrationSha.get(k));
  if (shas.length === 0) return 0;
  // Pictures may be lazy or still decoding: give them a moment.
  const missing = await page
    .waitForFunction(
      (list) => {
        const srcs = [...document.querySelectorAll(".teka-phase01 img")].filter((i) => i.complete && i.naturalWidth > 0).map((i) => i.getAttribute("src") ?? "");
        const hrefs = [...document.querySelectorAll(".teka-phase01 svg image")].map((i) => i.getAttribute("href") ?? "");
        const all = [...srcs, ...hrefs];
        return list.every((sha) => all.some((s) => s.includes(sha)));
      },
      shas,
      { timeout: 10_000 },
    )
    .then(() => 0)
    .catch(() => -1);
  check(missing === 0, `pictures of ${what} are drawn`);
  return shas.length;
}

/** compare_quantities / match_equal_sets: each group button (and the model) draws exactly `quantity` copies. */
async function groupsDrawn(page, activity) {
  const stage = page.locator(".step--choice");
  const p = activity.params;
  for (const g of p.groups) {
    const counts = await stage.locator(`button.option[aria-label="${g.labelFr.replace(/"/g, '\\"')}"]`).evaluateAll((els) => els.map((b) => ({ images: b.querySelectorAll("svg image").length, dots: b.querySelectorAll("svg circle").length })));
    check(counts.length === 1 && counts[0].images === g.quantity && counts[0].dots === 0, `${activity.kind} group ${g.key} draws ${g.quantity} pictures`);
  }
  if (activity.kind === "match_equal_sets") {
    const model = await stage.locator(".stimulus svg").first().evaluate((s) => ({ images: s.querySelectorAll("image").length, dots: s.querySelectorAll("circle").length }));
    check(model.images === p.model.quantity && model.dots === 0, `match_equal_sets model draws ${p.model.quantity} pictures`);
  }
  return p.groups.length;
}

async function noAudioTrouble(page, where) {
  for (const t of AUDIO_TROUBLE) check((await page.getByText(t, { exact: true }).count()) === 0, `no audio error message (${where})`);
}

async function write(page, control) {
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname.startsWith("/api/v2/pilot/children/"), { timeout: 30_000 }),
    control.click(),
  ]);
  check(res.ok(), `pilot write answered ${res.status()}`);
  return res.json();
}

const stageOf = (page) => page.locator(".step--choice");
const buttonIn = (page, name) => stageOf(page).getByRole("button", { name: named(name) });
const withText = (page, selector, text) => stageOf(page).locator(selector).filter({ has: page.getByText(text, { exact: true }) });

/**
 * Moves the pointer off the cards. Needed: phase01.css lifts .option (-5 px) and .discover-card (-4 px) on
 * :hover, also under reduced motion; a pointer left by the previous click at a card's bottom edge makes the
 * card flip between hovered and not on every frame, so it is never "stable" for a click (found 2026-12-06).
 */
async function park(page) {
  await page.mouse.move(2, 2);
}

/**
 * Clicks a card after centring it: Playwright's own scroll-into-view can leave a card under the sticky
 * header.player-bar on long boards (sort_by_group), which then intercepts the click.
 */
async function tap(locator) {
  await park(locator.page());
  await locator.evaluate((el) => el.scrollIntoView({ block: "center", inline: "nearest" }));
  // Visible band of the card: below the player bar and inside the scrolling section.stage.
  const band = await locator.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const bar = document.querySelector("header.player-bar")?.getBoundingClientRect();
    const stage = el.closest("section.stage")?.getBoundingClientRect();
    const top = Math.max(box.top, bar ? bar.bottom : 0, stage ? stage.top : 0);
    const bottom = Math.min(box.bottom, window.innerHeight, stage ? stage.bottom : window.innerHeight);
    return { boxTop: box.top, height: box.height, width: box.width, top, bottom, clippedTop: box.top < top - 1 };
  });
  if (band.bottom - band.top < 12) {
    // Defect observation: the card is out of reach for a pointer (above the scrollable area). A keyboard user
    // can still Tab to it: activate it that way so the rest of the lesson is still verified.
    defect("card_unreachable_by_pointer_above_scroll_area");
    await locator.focus();
    return locator.press("Enter");
  }
  if (!band.clippedTop) return locator.click();
  // Defect observation (2026-12-06): the board overflows ABOVE section.stage, where it cannot be scrolled to.
  report.clippedCardClicks = (report.clippedCardClicks ?? 0) + 1;
  if (!report.defects.some((d) => d.kind === "card_partly_above_scroll_area" && d.grade === currentGrade && d.step === report.step)) defect("card_partly_above_scroll_area");
  return locator.click({ position: { x: band.width / 2, y: band.top - band.boxTop + (band.bottom - band.top) / 2 } });
}

/** Gives the correct answer of one activity; the last click is the one that is sent. */
async function answer(page, activity) {
  await park(page);
  const p = activity.params;
  const verify = () => buttonIn(page, "Vérifier");
  switch (activity.kind) {
    case "listen_and_choose":
      return write(page, withText(page, "button.option", p.choices.find((c) => c.key === p.correctKey).labelFr));
    case "compare_quantities": {
      const pick = Math[p.target === "most" ? "max" : "min"](...p.groups.map((g) => g.quantity));
      return write(page, buttonIn(page, p.groups.find((g) => g.quantity === pick).labelFr));
    }
    case "match_equal_sets":
      return write(page, buttonIn(page, p.groups.find((g) => g.quantity === p.model.quantity).labelFr));
    case "sort_by_group":
      for (const item of p.items) {
        await tap(withText(page, "button.discover-card", item.labelFr));
        await tap(buttonIn(page, `Ranger dans ${p.groups.find((g) => g.key === item.groupKey).labelFr}`));
      }
      return write(page, verify());
    case "order_sequence":
      for (const item of p.items) await tap(withText(page, "button.discover-card", item.labelFr));
      return write(page, verify());
    case "build_collection":
      for (const t of p.targets) {
        for (let i = 0; i < t.count; i += 1) await tap(buttonIn(page, `Ajouter ${p.token.labelFr} : ${t.labelFr}`));
      }
      return write(page, verify());
    case "guided_practice":
      return write(page, buttonIn(page, "J’ai fini"));
    default:
      throw new CheckFailed("unknown activity kind");
  }
}

/** A valid but WRONG answer; returns null for guided_practice (participation only, never judged). */
async function wrongAnswer(page, activity) {
  await park(page);
  const p = activity.params;
  const verify = () => buttonIn(page, "Vérifier");
  switch (activity.kind) {
    case "listen_and_choose":
      return write(page, withText(page, "button.option", p.choices.find((c) => c.key !== p.correctKey).labelFr));
    case "compare_quantities": {
      const pick = Math[p.target === "most" ? "max" : "min"](...p.groups.map((g) => g.quantity));
      return write(page, buttonIn(page, p.groups.find((g) => g.quantity !== pick).labelFr));
    }
    case "match_equal_sets":
      return write(page, buttonIn(page, p.groups.find((g) => g.quantity !== p.model.quantity).labelFr));
    case "sort_by_group":
      for (const [i, item] of p.items.entries()) {
        const group = i === 0 ? p.groups.find((g) => g.key !== item.groupKey) : p.groups.find((g) => g.key === item.groupKey);
        await tap(withText(page, "button.discover-card", item.labelFr));
        await tap(buttonIn(page, `Ranger dans ${group.labelFr}`));
      }
      return write(page, verify());
    case "order_sequence": {
      const order = [p.items[1], p.items[0], ...p.items.slice(2)];
      for (const item of order) await tap(withText(page, "button.discover-card", item.labelFr));
      return write(page, verify());
    }
    case "build_collection": {
      const short = p.targets.find((t) => t.count > 0);
      for (const t of p.targets) {
        const n = t === short ? t.count - 1 : t.count;
        for (let i = 0; i < n; i += 1) await tap(buttonIn(page, `Ajouter ${p.token.labelFr} : ${t.labelFr}`));
      }
      return write(page, verify());
    }
    default:
      return null;
  }
}

/** After « Réessayer »: undo what the wrong answer left in the mechanic's local state. */
async function undoLocal(page, activity) {
  await park(page);
  if (activity.kind === "order_sequence") {
    const undo = stageOf(page).locator(".step-actions button.btn--soft").filter({ hasText: "Annuler" });
    for (let i = 0; i < activity.params.items.length + 1; i += 1) {
      if ((await undo.getAttribute("aria-disabled")) === "true") break;
      await undo.click();
    }
    check((await undo.getAttribute("aria-disabled")) === "true", "order_sequence emptied after retry");
  } else if (activity.kind === "build_collection") {
    const remove = stageOf(page).getByRole("button", { name: /^Enlever / });
    for (let i = 0; i < 60 && (await remove.count()) > 0; i += 1) await remove.first().click();
    check((await remove.count()) === 0, "build_collection emptied after retry");
  }
  // sort_by_group: placed cards are picked and placed again by the correct answer; choices have no state.
}

async function retryFlow(page, activity, entry) {
  report.step = `retry-wrong-answer:${activity.key}`;
  const body = await wrongAnswer(page, activity);
  if (body === null) return;
  const outcome = body.outcome;
  check(outcome?.status === "applied", "wrong answer stored");
  check(outcome.snapshot.stage === "practice" && outcome.snapshot.lastResult === "retry", `wrong answer gets retry (${activity.kind})`);
  report.step = `retry-message:${activity.key}`;
  await page.getByText(RETRY_HEADING, { exact: true }).first().waitFor({ timeout: 10_000 });
  report.step = `retry-dismiss:${activity.key}`;
  const again = page.getByRole("button", { name: /^Réessayer$/ });
  check((await again.count()) === 1, "one « Réessayer » control");
  await again.click();
  await page.getByText(RETRY_HEADING, { exact: true }).first().waitFor({ state: "hidden", timeout: 10_000 });
  report.step = `retry-undo:${activity.key}`;
  await undoLocal(page, activity);
  entry.retries += 1;
  // D1: after a wrong answer and « Réessayer », every card is still reachable, at both sizes.
  report.step = `retry-layout:${activity.key}`;
  for (const [size, viewport] of Object.entries(SIZES)) {
    await page.setViewportSize(viewport);
    await cardChecks(page, Number(size), `retry:${activity.kind}`);
  }
  await page.setViewportSize(SIZES[1440]);
}

async function playGrade(page, child, grade, content, illustrationSha, entry) {
  report.step = "home";
  await page.goto(`/app/pilote/${child.id.toLowerCase()}`);
  const play = page.locator("button.play-btn");
  await play.waitFor({ timeout: 30_000 });
  check((await page.locator(".hero__next").innerText()).trim() === content.titleFr, "home announces the lesson title");
  await inspect(page, grade, "home");

  report.step = "open";
  let snapshot = (await write(page, play)).session.snapshot;
  const fresh = snapshot.stage === "intro" && snapshot.activityIndex === 0;
  let introSeen = false;
  const shown = new Set();
  entry.retries = 0;
  entry.groupsChecked = 0;
  entry.picturesChecked = 0;
  for (let turn = 0; snapshot.stage !== "complete"; turn += 1) {
    check(turn < 40, "lesson ends");
    const activity = content.activities[snapshot.activityIndex];
    report.step = `${snapshot.stage}:${activity.key}`;
    let control = null;
    if (snapshot.stage === "intro") {
      control = page.locator("button.btn--start");
      await control.waitFor();
      check((await page.locator("h2.step-title").innerText()).trim() === content.titleFr, "intro shows the lesson title");
      if (activity.introIllustration) entry.picturesChecked += await picturesRendered(page, { i: activity.introIllustration }, illustrationSha, `intro ${activity.key}`);
      await noAudioTrouble(page, `intro ${activity.key}`);
      if (!introSeen) await inspect(page, grade, "intro");
      introSeen = true;
    } else if (snapshot.stage === "practice") {
      await stageOf(page).waitFor();
      entry.picturesChecked += await picturesRendered(page, activity.params, illustrationSha, `practice ${activity.key}`);
      if (activity.kind === "compare_quantities" || activity.kind === "match_equal_sets") entry.groupsChecked += await groupsDrawn(page, activity);
      await noAudioTrouble(page, `practice ${activity.key}`);
      if (!shown.has(activity.kind)) await inspect(page, grade, activity.kind);
      shown.add(activity.kind);
      await retryFlow(page, activity, entry);
      report.step = `practice:${activity.key}`;
    } else {
      control = page.locator("footer.player-foot").getByRole("button", { name: /^(Continuer|Terminer)$/ });
    }
    const body = control ? await write(page, control) : await answer(page, activity);
    const outcome = body.outcome;
    check(outcome?.status === "applied", "transition applied");
    if (snapshot.stage === "practice") {
      check(outcome.snapshot.stage === "solved" && outcome.snapshot.lastResult === "correct", `correct answer accepted (${activity.kind})`);
      kindsPlayed.add(activity.kind);
    }
    snapshot = outcome.snapshot;
  }
  report.step = "complete";
  await page.getByRole("heading", { name: "Séance terminée" }).waitFor();
  await inspect(page, grade, "complete");
  check(fresh, "the run was fresh (a resumed run was finished; run the probe again)");
  check(introSeen, "an introduction was played");
}

/* ------------------------------------------------------------------ run */

async function shootFailure(page, grade) {
  const failure = report.failures[report.failures.length - 1];
  if (process.env.TEKA_V2_PROBE_DEBUG === "1") {
    const anims = await page
      .evaluate(() =>
        document.getAnimations().map((a) => ({
          name: a.animationName ?? a.constructor.name,
          target: a.effect?.target ? `${a.effect.target.tagName}.${[...a.effect.target.classList].join(".")}` : null,
          iterations: a.effect?.getComputedTiming?.().iterations,
          state: a.playState,
          reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
        })),
      )
      .catch(() => "unavailable");
    process.stderr.write(`[debug] animations ${JSON.stringify(anims)}\n`);
    const boxes = await page
      .evaluate(async () => {
        const out = [];
        for (let f = 0; f < 12; f += 1) {
          await new Promise((r) => requestAnimationFrame(r));
          out.push(
            [...document.querySelectorAll(".step--choice button.option, .step--choice button.discover-card")].map((b) => {
              const r = b.getBoundingClientRect();
              const img = b.querySelector("img");
              const ir = img?.getBoundingClientRect();
              return `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)}x${Math.round(r.height)}${ir ? ` img ${Math.round(ir.width)}x${Math.round(ir.height)} n${img.naturalWidth}x${img.naturalHeight}` : ""}`;
            }),
          );
        }
        return out;
      })
      .catch(() => "unavailable");
    process.stderr.write(`[debug] boxes ${JSON.stringify(boxes)}\n`);
    const geo = await page
      .evaluate(() => {
        const r = (el) => (el ? (({ top, bottom, height }) => ({ top: Math.round(top), bottom: Math.round(bottom), height: Math.round(height) }))(el.getBoundingClientRect()) : null);
        const scrollers = [...document.querySelectorAll("*")].filter((e) => e.scrollHeight > e.clientHeight + 2 && /(auto|scroll)/.test(getComputedStyle(e).overflowY)).map((e) => `${e.tagName}.${[...e.classList].join(".")} st${Math.round(e.scrollTop)} sh${e.scrollHeight} ch${e.clientHeight}`);
        const header = document.querySelector("header.player-bar");
        return { scrollY: window.scrollY, innerHeight: window.innerHeight, docHeight: document.documentElement.scrollHeight, header: r(header), headerPos: header && getComputedStyle(header).position, stage: r(document.querySelector(".step--choice")), tray: r(document.querySelector(".step--choice section")), scrollers };
      })
      .catch(() => "unavailable");
    process.stderr.write(`[debug] geometry ${JSON.stringify(geo)}\n`);
  }
  failure.screenshot = null;
  try {
    if (!new URL(page.url()).pathname.startsWith("/app/pilote/")) return;
    const name = `${day}-${grade}-failure${SUFFIX}.png`;
    await page.screenshot({ path: path.join(outDir, name), timeout: 15_000 });
    failure.screenshot = name;
  } catch {
    // The failure itself is already recorded.
  }
}

async function authenticate(context, page, fx, cookie) {
  report.step = "session-cookie";
  if (cookie !== null) await context.addCookies([{ name: SESSION_COOKIE, value: cookie, url: ORIGIN, httpOnly: true, sameSite: "Lax" }]);
  const child = fx.children.find((c) => c.grade === GRADES[0]);
  const res = await context.request.get(`${ORIGIN}/api/v2/pilot/children/${child.id.toLowerCase()}`, { maxRedirects: 0, timeout: 30_000 });
  if (res.status() === 401) {
    await context.clearCookies();
    await signIn(page, fx);
  } else check(res.status() === 200, `session check answered ${res.status()}`);
  const landed = await page.goto("/app/pilote");
  const at = new URL(page.url());
  check(landed?.status() === 200 && at.origin === ORIGIN && at.pathname === "/app/pilote", "signed-in pilot page opens");
}

async function signIn(page, fx) {
  report.step = "sign-in";
  report.signedInByForm = true;
  await page.goto("/connexion", { waitUntil: "networkidle" });
  await page.getByLabel(/^Adresse e-mail/).fill(fx.email, { timeout: 30_000 });
  await page.locator('input[type="password"]').fill(fx.password);
  await page.getByRole("button", { name: "Se connecter", exact: true }).click();
  await page.waitForURL((u) => u.pathname === "/app" || u.pathname.startsWith("/app/"), { timeout: 30_000 });
  check(true, "signed in");
}

async function main() {
  check(ENGINE_OK, "TEKA_V2_PROBE_ENGINE must be chromium, webkit or firefox");
  check(/^http:\/\/localhost:[0-9]{4,5}$/.test(ORIGIN), "origin must be http://localhost:<port>");
  check(MONTH_OK, "TEKA_V2_PROBE_MONTH must be december, october, november or january");
  report.sizes = Object.keys(SIZES).map(Number);
  check(DAY_RE.test(day ?? "") && /^[1-5]$/.test(batch ?? "") && Boolean(fixtureFile && outDir), "usage: DAY BATCH FIXTURE.json OUTDIR");
  report.step = "inputs";
  const fx = loadFixture();
  const expected = loadExpected();
  const cookie = sessionCookie(fx);
  fs.mkdirSync(outDir, { recursive: true });

  const playwright = require("@playwright/test");
  const browser = await playwright[ENGINE].launch(ENGINE === "chromium" ? { args: ["--autoplay-policy=no-user-gesture-required"] } : {});
  try {
    report.browserVersion = browser.version();
    const context = await browser.newContext({ baseURL: ORIGIN, locale: "fr-FR", timezoneId: "Africa/Kinshasa", viewport: SIZES[1440], reducedMotion: "reduce", serviceWorkers: "block" });
    context.setDefaultTimeout(8_000);
    context.setDefaultNavigationTimeout(30_000);
    await context.route("**/*", (route) => (new URL(route.request().url()).origin === ORIGIN ? route.continue() : route.abort()));
    const page = await context.newPage();
    await authenticate(context, page, fx, cookie);
    // Asset probes run from their own page: the play page's media traffic is then the player's own.
    const apiPage = await context.newPage();
    await apiPage.goto("/app/pilote");
    const playerMedia = { requests: 0, bad: 0, audio: 0 };
    page.on("response", (r) => {
      const u = new URL(r.url());
      if (!u.pathname.startsWith("/api/v2/pilot/media/")) return;
      playerMedia.requests += 1;
      if (![200, 206, 304].includes(r.status())) playerMedia.bad += 1;
      if ((r.headers()["content-type"] ?? "").startsWith("audio/")) playerMedia.audio += 1;
    });
    for (const grade of GRADES) {
      const child = fx.children.find((c) => c.grade === grade);
      const entry = (report.grades[grade] = { result: "failed" });
      currentGrade = grade;
      const before = { ...playerMedia };
      try {
        const { content, illustrationSha } = await verifyGrade(apiPage, child, grade, expected[grade], entry);
        await playGrade(page, child, grade, content, illustrationSha, entry);
        entry.playerMedia = { requests: playerMedia.requests - before.requests, audio: playerMedia.audio - before.audio, bad: playerMedia.bad - before.bad };
        report.step = "player-media";
        check(entry.playerMedia.bad === 0, "every media request of the player answered 200/206/304");
        check(entry.playerMedia.requests > 0, "the player itself loaded media");
        const layout = report.defects.filter((d) => d.grade === grade).length;
        if (layout > 0) entry.layoutDefects = layout;
        entry.result = LAYOUT_STRICT && layout > 0 ? "failed" : "passed";
      } catch (error) {
        fail(grade, error);
        await shootFailure(page, grade);
      }
    }
  } finally {
    await browser.close();
  }
}

main()
  .catch((error) => fail(null, error))
  .finally(() => {
    report.kindsPlayed = [...kindsPlayed].sort();
    report.result = report.failures.length === 0 && GRADES.every((g) => report.grades[g]?.result === "passed") ? "passed" : "failed";
    delete report.step;
    const text = `${JSON.stringify(report, null, 2)}\n`;
    process.stdout.write(text);
    process.exitCode = report.result === "passed" ? 0 : 1;
    try {
      if (ENGINE_OK && DAY_RE.test(day ?? "") && /^[1-5]$/.test(batch)) fs.writeFileSync(path.join(outDir, `${day}-b${batch}${SUFFIX}.json`), text);
    } catch {
      process.exitCode = 1;
    }
  });
