/**
 * Phase 10-A TD-87: the family/child flow of the ADDITIVE rehearsal (../../rehearse-additive.sh; LOCAL ONLY, disposable
 * teka_test_p09a2_*). Two fictional households per engine, created through the real UI, invitations backdated by operator
 * SQL so that TODAY (real clock, Africa/Kinshasa) is pilot day 12 (H1, invited 2026-11-26) and pilot day 10 (H2, invited
 * 2026-11-30). Programme starts_on 2026-11-26.
 *
 *   RIG_PHASE=household  register, confirm, household (no child yet; the script then invites through the operator CLI)
 *   RIG_PHASE=seed       (91922b75 app, 0032, pilot published, window 09-01..09-11, switches on) children PS, MS, GS in each
 *                        household; H1: PS played to the end and replayed to the end, GS played to the end, MS stopped in
 *                        practice (pause, quit). Every child is on 2026-09-11 (the window is exhausted).
 *   RIG_PHASE=same-old | same-new   (after 0033; app 91922b75 then the 10-A app) every child: same day, same plan, same run
 *                        state as at seed; PS 09-11 history openable, media verified
 *   RIG_PHASE=new        (10-A app, Sept-rest published, window extended) H1: the day is 2026-09-16 from the new package for
 *                        PS, MS, GS (media hash-verified); GS played to the end then replayed (new run, original row
 *                        unchanged); MS pause/resume then finished; PS played; a replay of the OLD PS 09-11 run is refused
 *                        (lesson_not_offered: replay is for the day's plan) and its rows are unchanged; the library lists
 *                        the earlier days and plays 09-11 without writing. H2: day 2026-09-14, PS no plan (empty-day text;
 *                        final re-run: the revision suggestion = the latest earlier PS lesson, followed into the library and
 *                        played there with no write; the parent zone names it),
 *                        MS / GS planned and verified, MS played.
 *   RIG_PHASE=closed     (91922b75 app, switches off) pages answer without an error, nothing is offered
 *   RIG_PHASE=rollback   (91922b75 app, 0033, extended window, switches on again) H1 on 09-16 (the old app serves the new
 *                        package, media verified); H2 PS empty-day text; H2 GS played to the end on the old app
 *
 * env: RIG_BASE, RIG_OUT, RIG_PHASE, RIG_ADMIN_URL, MAILPIT_API, RIG_NEW_MANIFEST (Sept-rest media manifest
 * sha256), RIG_PILOT_MANIFEST.
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import pg from "pg";
import { COPY } from "../../../../../src/components/v2/pilot/copy";
import { FAMILY_COPY as C } from "../../../../../src/components/v2/pilot-family/copy";
import { apiGet, apiSend, playToEnd, type ServedLesson, type Snapshot } from "../../../../../tests/e2e-pilot/support/play";

const BASE = process.env.RIG_BASE!;
const OUT = process.env.RIG_OUT!;
const PHASE = process.env.RIG_PHASE!;
const NEW_MANIFEST = process.env.RIG_NEW_MANIFEST!;
const PILOT_MANIFEST = process.env.RIG_PILOT_MANIFEST!;
const MAILPIT = process.env.MAILPIT_API ?? "http://127.0.0.1:8029";
const PASSWORD = "Une phrase locale assez longue pour les essais";
const ERROR_TEXT = /erreur inattendue|application error|something went wrong|internal server error/i;
const GRADES = ["PS", "MS", "GS"] as const;
type Grade = (typeof GRADES)[number];
const HH = { h1: { invitedOn: "2026-11-26", day: "2026-09-16", pilotDay: 12 }, h2: { invitedOn: "2026-11-30", day: "2026-09-14", pilotDay: 10 } } as const;
type HKey = keyof typeof HH;
const PILOT_LAST = "2026-09-11";
/**
 * Final re-run (TD-88): three SINGLE-CHILD households (Chromium only), one per grade. The pilot admits at most five
 * households, so the script invites each (operator CLI, signed test envelope), runs RIG_PHASE=solo (its one child), then
 * revokes it (operator CLI). Before the extension it clones the database per grade and, in the clone, leaves only that
 * household admitted (rehearsal SQL), so the continuity guard sees exactly one enrolled route (production: one child in
 * one grade).
 */
const SOLO = { soloPS: "PS", soloMS: "MS", soloGS: "GS" } as const;
type SoloKey = keyof typeof SOLO;
/** The 91922b75 application's empty-day sentence (the 10-A copy changed it; the rollback phase runs the old app). */
const OLD_PLANS_EMPTY = "Pas de jeu prévu ce jour-là";

async function sql<T = any>(url: string, text: string, params: unknown[] = []): Promise<T[]> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    return (await c.query(text, params)).rows as T[];
  } finally {
    await c.end();
  }
}
const admin = <T = any>(t: string, p: unknown[] = []) => sql<T>(process.env.RIG_ADMIN_URL!, t, p);

async function typeInto(field: Locator, text: string): Promise<void> {
  await field.click();
  await field.pressSequentially(text);
  await expect(field).toHaveValue(text);
}

async function mailLink(request: APIRequestContext, to: string): Promise<string> {
  let link: string | null = null;
  await expect
    .poll(
      async () => {
        const res = await request.get(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}&limit=5`);
        const msg = ((await res.json()) as { messages: { ID: string; Subject: string }[] }).messages.find((m) => m.Subject.includes("Confirmez"));
        if (!msg) return false;
        const full = (await (await request.get(`${MAILPIT}/api/v1/message/${msg.ID}`)).json()) as { Text: string };
        link = full.Text.match(new RegExp(`${BASE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/api/v1/auth/[^\\s]+`))?.[0] ?? null;
        return link !== null;
      },
      { timeout: 30_000, intervals: [500, 1000] },
    )
    .toBe(true);
  return link!;
}

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto(`${BASE}/connexion`);
  await page.waitForLoadState("networkidle");
  await typeInto(page.getByLabel("Adresse e-mail"), email);
  await typeInto(page.getByLabel("Mot de passe", { exact: true }), PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  const limited = page.getByText("Trop de tentatives", { exact: false }).first();
  const outcome = await Promise.race([page.waitForURL((u) => !u.pathname.startsWith("/connexion"), { timeout: 30_000 }).then(() => "ok"), limited.waitFor({ timeout: 30_000 }).then(() => "limited")]);
  if (outcome === "limited") {
    await page.waitForTimeout(65_000);
    await page.getByRole("button", { name: "Se connecter" }).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/connexion"));
  }
}

/** Registration through the real UI, household, operator invitation backdated to `invitedOn` (rehearsal SQL). */
async function createHousehold(page: Page, request: APIRequestContext, label: string, invitedOn: string) {
  const email = `p10a.${label}.${Date.now().toString(36)}@exemple.test`;
  await page.goto(`${BASE}/inscription`);
  await page.waitForLoadState("networkidle");
  await typeInto(page.getByLabel("Adresse e-mail"), email);
  await typeInto(page.getByLabel("Mot de passe", { exact: true }), PASSWORD);
  await page.locator("label.choice", { hasText: "Je suis un adulte" }).click();
  await page.locator("label.choice", { hasText: "J’ai lu la politique de confidentialité" }).click();
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  // The sign-up limit is 5 per minute per address (src/server/auth/auth.ts): the final re-run creates 5 households in
  // Chromium, then WebKit's first one is limited. Wait the window out and submit again (as signIn does).
  const checkMail = page.getByRole("heading", { name: "Vérifiez votre boîte mail" });
  const limited = page.getByText("Trop de tentatives", { exact: false }).first();
  const outcome = await Promise.race([checkMail.waitFor({ timeout: 30_000 }).then(() => "ok"), limited.waitFor({ timeout: 30_000 }).then(() => "limited")]);
  if (outcome === "limited") {
    await page.waitForTimeout(65_000);
    await page.getByRole("button", { name: "Créer mon compte" }).click();
  }
  await expect(checkMail).toBeVisible();
  await page.goto(await mailLink(request, email));
  await expect(page.getByRole("heading", { name: "Adresse confirmée" })).toBeVisible();
  await signIn(page, email);
  await expect(page).toHaveURL(/\/bienvenue$/);
  await page.waitForLoadState("networkidle");
  await typeInto(page.getByLabel("Nom du foyer (facultatif)"), `FICTIF ${label}`.slice(0, 40));
  await page.getByRole("button", { name: "Créer mon foyer" }).click();
  await expect(page.getByRole("heading", { name: "Votre foyer est prêt" })).toBeVisible();
  const hid = (await admin<{ id: string }>("select m.household_id::text as id from public.household_membership m join public.auth_user u on u.id = m.user_id where lower(u.email) = lower($1) and m.role = 'owner'", [email]))[0]!.id;
  // The invitation itself is the operator's `invite` (signed test envelope), run by rehearse-additive.sh after this phase,
  // which then backdates invited_at to `invitedOn` (rehearsal SQL).
  return { email, hid, invitedOn };
}

async function addChildren(page: Page, grades: readonly Grade[] = GRADES): Promise<Record<Grade, string>> {
  const names = { PS: ["Ama", "Petite section"], MS: ["Bisa", "Moyenne section"], GS: ["Cimi", "Grande section"] } as const;
  const kids = {} as Record<Grade, string>;
  for (const g of grades) {
    const [name, level] = names[g];
    await page.goto(`${BASE}/app/enfants/ajouter`);
    await page.waitForLoadState("networkidle");
    await typeInto(page.getByLabel("Prénom d’usage ou surnom"), name);
    await page.locator("label.choice", { hasText: level }).click();
    await page.getByRole("button", { name: "Créer le profil" }).click();
    await expect(page.getByRole("heading", { name: `Profil de ${name} créé` })).toBeVisible({ timeout: 20_000 });
    kids[g] = (await page.getByRole("link", { name: `Jouer avec ${name}` }).getAttribute("href"))!.match(/\/app\/pilote\/([0-9a-f-]{36})/)![1]!;
  }
  return kids;
}

function pinsOf(content: unknown): Map<string, string> {
  const pins = new Map<string, string>();
  const walk = (v: unknown) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    if (typeof o.mediaId === "string" && typeof o.version === "number" && typeof o.sha256 === "string") pins.set(`${o.mediaId}@${o.version}`, o.sha256);
    Object.values(o).forEach(walk);
  };
  walk(content);
  return pins;
}

/** Every served audio and illustration of a session: bytes SHA-256 = URL digest = pinned ref of the content. */
async function hashCheck(page: Page, session: any): Promise<{ audio: number; illustrations: number; bad: string[] }> {
  const pins = pinsOf(session.lesson.content);
  const entries = [...Object.entries(session.media.audio ?? {}).map(([k, v]) => ["audio", k, v] as const), ...Object.entries(session.media.illustrations ?? {}).map(([k, v]) => ["illustration", k, v] as const)];
  const bad: string[] = [];
  const counts = { audio: 0, illustrations: 0 };
  for (const [kind, key, v] of entries) {
    const src = (v as { src: string }).src;
    const urlDigest = new URL(src, BASE).pathname.split("/").pop()!;
    const got = await page.evaluate(async (u) => {
      const r = await fetch(u, { credentials: "same-origin", cache: "no-store" });
      if (!r.ok) return { status: r.status, sha: "" };
      const d = await crypto.subtle.digest("SHA-256", await r.arrayBuffer());
      return { status: r.status, sha: [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("") };
    }, src);
    if (got.status !== 200 || got.sha !== urlDigest || pins.get(key) !== urlDigest) bad.push(`${kind} ${key}: status ${got.status}, bytes ${got.sha.slice(0, 12)}, url ${urlDigest.slice(0, 12)}, pin ${pins.get(key)?.slice(0, 12)}`);
    if (kind === "audio") counts.audio++;
    else counts.illustrations++;
  }
  return { ...counts, bad };
}

async function instrumentMedia(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as any;
    w.__teka = { playing: 0, ended: 0, errors: 0 };
    const seen = new WeakSet<HTMLMediaElement>();
    // eslint-disable-next-line @typescript-eslint/unbound-method -- re-bound with call(this) below
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      if (!seen.has(this)) {
        seen.add(this);
        this.addEventListener("playing", () => w.__teka.playing++);
        this.addEventListener("ended", () => w.__teka.ended++);
        this.addEventListener("error", () => w.__teka.errors++);
      }
      return play.call(this);
    };
  });
}
/**
 * playing / ended / errors of every media element the player started. « ended » is recorded, not required: the driver answers
 * as soon as the answers open, so a clip of an activity that is not audio-dependent is usually cut before its end.
 */
const mediaStats = (page: Page) => page.evaluate(() => (window as any).__teka as { playing: number; ended: number; errors: number });
const isPilotPost = (base: string) => (r: { request(): { method(): string }; url(): string }) => r.request().method() === "POST" && new URL(r.url()).pathname === base;
async function writeJson(page: Page, base: string, click: () => Promise<void>): Promise<{ status: number; body: any }> {
  const [res] = await Promise.all([page.waitForResponse(isPilotPost(base), { timeout: 30_000 }), click()]);
  expect(res.ok(), `pilot write ${res.status()}`).toBe(true);
  return { status: res.status(), body: await res.json() };
}

/** Garden « Jouer » (or « Recommencer » / « Reprendre » as the garden offers it), then the lesson to its end. */
async function playFromGarden(page: Page, childId: string, lessonVersionId: string) {
  const base = `/api/v2/pilot/children/${childId}`;
  const session = (await apiGet(page, `${base}?lessonVersionId=${lessonVersionId}`)).body.session;
  await page.goto(`${BASE}/app/pilote/${childId}`);
  await page.waitForLoadState("networkidle");
  const before = await mediaStats(page);
  const opened = await writeJson(page, base, () => page.locator("button.play-btn").click());
  const solved = await playToEnd(page, session.lesson.content as ServedLesson, opened.body.session.snapshot as Snapshot);
  await expect(page.getByRole("heading", { name: "Séance terminée" })).toBeVisible();
  const after = (await apiGet(page, base)).body;
  return { openStatus: opened.status, start: opened.body.session.snapshot, version: session.lesson.version, solved, stage: after.plans.find((p: any) => p.lessonVersionId === lessonVersionId)?.run?.stage ?? null, mediaBefore: before, media: await mediaStats(page) };
}

const visible = async (date: string, grade: string) =>
  (
    await admin<{ id: string; key: string; version: number; manifest: string }>(
      `select e.id::text as id, e.lesson_key as key, e.version_no as version, p.media_manifest_sha256 as manifest
         from teka_v2_pilot.visible_edition v join teka_v2_pilot.lesson_edition e on e.id = v.edition_id
         join teka_v2_release.edition_approval p on p.edition_id = e.id
        where v.assignment_date = $1::date and v.grade_code = $2`,
      [date, grade],
    )
  )[0] ?? null;
/** Every attempt row of a child for one edition, as stored (ordered by start). */
const rowsOf = (childId: string, editionId: string) =>
  admin<{ id: string; state: string; row: string }>(
    "select a.id::text as id, a.state, row_to_json(a)::text as row from teka_v2_pilot.lesson_attempt a where a.child_id = $1::uuid and a.edition_id = $2::uuid order by a.started_at, a.id",
    [childId, editionId],
  );
const attemptCount = async (childId: string) => Number((await admin<{ n: string }>("select count(*)::text as n from teka_v2_pilot.lesson_attempt where child_id = $1::uuid", [childId]))[0]!.n);

test.describe.configure({ mode: "serial" });

test(`additive rehearsal: ${PHASE}`, async ({ page, request }, info) => {
  test.setTimeout(20 * 60_000);
  const project = info.project.name;
  const stateFile = path.join(OUT, `${project}-state.json`);
  const record: Record<string, unknown> = { phase: PHASE, project, at: new Date().toISOString() };
  const failures: string[] = [];
  const soft = (ok: boolean, what: string) => {
    if (!ok) failures.push(what);
  };
  await instrumentMedia(page);
  const mediaStatuses: number[] = [];
  page.on("response", (r) => {
    const p = new URL(r.url()).pathname;
    if (p.startsWith("/api/v2/pilot/media/") || p.startsWith("/api/v2/pilot/library-media/")) mediaStatuses.push(r.status());
  });
  const pageErrors: string[] = [];
  page.on("pageerror", (e) => pageErrors.push(`${e.name}: ${e.message.slice(0, 160)}`));
  const cookieFile = (h: HKey | SoloKey) => path.join(OUT, `${project}-${h}-cookies.json`);
  const useHousehold = async (h: HKey | SoloKey) => {
    await page.context().clearCookies();
    await page.context().addCookies(JSON.parse(readFileSync(cookieFile(h), "utf8")));
  };
  const saveCookies = async (h: HKey | SoloKey) => writeFileSync(cookieFile(h), JSON.stringify(await page.context().cookies()));
  const view = async (cid: string) => {
    const r = await page.request.get(`${BASE}/api/v2/pilot/children/${cid}`);
    return { status: r.status(), body: r.ok() ? ((await r.json()) as any) : null };
  };
  const pagesOk = async (label: string, cid: string) => {
    const pages: Record<string, number> = {};
    for (const [name, url] of [["garden", `/app/pilote/${cid}`], ["library", `/app/pilote/${cid}/bibliotheque`], ["calendar", "/app/pilote/calendrier"], ["progress", "/app/pilote/progression"]] as const) {
      const res = await page.goto(`${BASE}${url}`);
      await page.waitForLoadState("networkidle");
      pages[name] = res?.status() ?? 0;
      const text = await page.locator("body").innerText();
      soft(!ERROR_TEXT.test(text), `${label}: ${name} shows an error`);
    }
    return pages;
  };

  if (PHASE === "household") {
    const st: Record<string, unknown> = {};
    for (const h of ["h1", "h2"] as const) {
      await page.context().clearCookies();
      st[h] = await createHousehold(page, request, `${project}-${h}`, HH[h].invitedOn);
      await saveCookies(h);
    }
    if (project === "chromium") {
      for (const s of Object.keys(SOLO) as SoloKey[]) {
        await page.context().clearCookies();
        st[s] = await createHousehold(page, request, `${project}-${s.toLowerCase()}`, HH.h1.invitedOn);
        await saveCookies(s);
      }
    }
    writeFileSync(stateFile, JSON.stringify(st, null, 1));
    record.households = st;
  } else {
    if (!existsSync(stateFile)) throw new Error("no state from the household phase");
    const st = JSON.parse(readFileSync(stateFile, "utf8")) as Record<HKey, { email: string; hid: string; kids?: Record<Grade, string> }> &
      Partial<Record<SoloKey, { email: string; hid: string; kids?: Partial<Record<Grade, string>> }>> & { seed?: any };

    if (PHASE === "seed") {
      const seed: Record<string, unknown> = {};
      for (const h of ["h1", "h2"] as const) {
        await useHousehold(h);
        st[h].kids = await addChildren(page);
        await saveCookies(h);
      }
      const p11: Record<string, any> = {};
      for (const g of GRADES) p11[g] = await visible(PILOT_LAST, g);
      for (const h of ["h1", "h2"] as const) {
        await useHousehold(h);
        for (const g of GRADES) {
          const v = await view(st[h].kids![g]);
          soft(v.status === 200 && v.body?.enabled === true, `${h} ${g}: view ${v.status} enabled ${v.body?.enabled}`);
          soft(v.body?.date?.day === PILOT_LAST, `${h} ${g}: day ${JSON.stringify(v.body?.date)} (expected ${PILOT_LAST}: the window is exhausted)`);
          soft(v.body?.plans?.length === 1 && v.body.plans[0].lessonVersionId === p11[g]?.id, `${h} ${g}: plan is not the visible ${PILOT_LAST} edition`);
          seed[`${h}-${g}-date`] = v.body?.date;
        }
      }
      // H1 progress: PS completed then replayed to the end, GS completed, MS stopped in practice.
      await useHousehold("h1");
      const k = st.h1.kids!;
      const ps1 = await playFromGarden(page, k.PS, p11.PS.id);
      soft(ps1.stage === "complete" && ps1.media.errors === ps1.mediaBefore.errors, `PS run 1 ${JSON.stringify(ps1)}`);
      const psRun1 = (await rowsOf(k.PS, p11.PS.id))[0]!;
      const ps2 = await playFromGarden(page, k.PS, p11.PS.id);
      soft(ps2.openStatus === 201 && ps2.start.stage === "intro" && ps2.start.activityIndex === 0 && ps2.stage === "complete", `PS replay ${JSON.stringify({ open: ps2.openStatus, start: ps2.start, stage: ps2.stage })}`);
      const psRows = await rowsOf(k.PS, p11.PS.id);
      soft(psRows.length === 2 && psRows.every((r) => r.state === "completed") && psRows[0]!.row === psRun1.row, `PS rows after replay ${JSON.stringify(psRows.map((r) => r.state))}, run 1 unchanged ${psRows[0]?.row === psRun1.row}`);
      const gs1 = await playFromGarden(page, k.GS, p11.GS.id);
      soft(gs1.stage === "complete", `GS run ${JSON.stringify(gs1.stage)}`);
      // MS: start, first introduction passed, then pause and quit in practice.
      const msBase = `/api/v2/pilot/children/${k.MS}`;
      await page.goto(`${BASE}/app/pilote/${k.MS}`);
      await page.waitForLoadState("networkidle");
      const msOpen = await writeJson(page, msBase, () => page.locator("button.play-btn").click());
      soft(msOpen.body.session.snapshot.stage === "intro", `MS open ${JSON.stringify(msOpen.body.session.snapshot)}`);
      const msStart = await writeJson(page, msBase, () => page.locator("button.btn--start").click());
      soft(msStart.body.outcome.snapshot.stage === "practice", `MS start ${JSON.stringify(msStart.body.outcome.snapshot)}`);
      const player = page.getByRole("region", { name: COPY.playerRegion });
      await player.getByRole("button", { name: COPY.pauseTitle, exact: true }).click();
      await player.getByRole("dialog", { name: COPY.pauseTitle }).getByRole("button", { name: COPY.quit, exact: true }).click();
      await expect(page.locator("button.play-btn")).toBeVisible();
      seed.played = { ps1, ps2, gs1, msStopped: msStart.body.outcome.snapshot };
      // Media elements of the player really played in this phase, without an error (per-play counts above; a fresh page in
      // WebKit can finish a lesson whose activities do not wait for their clip before any clip starts).
      soft([ps1, ps2, gs1].some((p) => p.media.playing > p.mediaBefore.playing) && [ps1, ps2, gs1].every((p) => p.media.errors === p.mediaBefore.errors), `seed media ${JSON.stringify([ps1.media, ps2.media, gs1.media])}`);
      st.seed = { p11: Object.fromEntries(GRADES.map((g) => [g, p11[g]?.id])) };
      writeFileSync(stateFile, JSON.stringify(st, null, 1));
      record.seed = seed;
    } else if (PHASE === "solo") {
      // One single-child household (RIG_SOLO = soloPS | soloMS | soloGS), admitted alone at this moment by the script (the
      // pilot admits at most five households: the script invites, seeds and revokes them one after the other).
      const s = process.env.RIG_SOLO as SoloKey;
      const g = SOLO[s];
      if (!g || !st[s]) throw new Error(`no solo household ${s}`);
      await useHousehold(s);
      st[s].kids = await addChildren(page, [g]);
      await saveCookies(s);
      const v = await view(st[s].kids[g]!);
      soft(v.status === 200 && v.body?.enabled === true && v.body?.date?.day === PILOT_LAST && v.body?.plans?.length === 1, `${s}: view ${v.status} day ${JSON.stringify(v.body?.date)} plans ${v.body?.plans?.length}`);
      writeFileSync(stateFile, JSON.stringify(st, null, 1));
      record.solo = { key: s, grade: g, date: v.body?.date, plans: v.body?.plans?.length };
    } else if (PHASE === "same-old" || PHASE === "same-new") {
      // Nothing changed for the households: same day, same plan, same run state; history readable.
      const p11 = st.seed.p11 as Record<Grade, string>;
      const want: Record<string, string | null> = { "h1-PS": "complete", "h1-GS": "complete", "h1-MS": "practice", "h2-PS": null, "h2-MS": null, "h2-GS": null };
      const seen: Record<string, unknown> = {};
      for (const h of ["h1", "h2"] as const) {
        await useHousehold(h);
        for (const g of GRADES) {
          const v = await view(st[h].kids![g]);
          const plan = v.body?.plans?.[0];
          soft(v.status === 200 && v.body?.enabled === true && v.body?.date?.day === PILOT_LAST, `${h} ${g}: view ${v.status} day ${JSON.stringify(v.body?.date)}`);
          soft(v.body?.plans?.length === 1 && plan?.lessonVersionId === p11[g], `${h} ${g}: plan changed`);
          soft((plan?.run?.stage ?? null) === want[`${h}-${g}`], `${h} ${g}: run stage ${plan?.run?.stage} expected ${want[`${h}-${g}`]}`);
          seen[`${h}-${g}`] = { date: v.body?.date, run: plan?.run ?? null };
        }
      }
      await useHousehold("h1");
      const hist = (await apiGet(page, `/api/v2/pilot/children/${st.h1.kids!.PS}?lessonVersionId=${p11.PS}`)).body;
      const hc = hist?.session ? await hashCheck(page, hist.session) : { audio: 0, illustrations: 0, bad: ["no session"] };
      soft(hc.bad.length === 0 && hc.audio > 0, `PS 09-11 history media ${JSON.stringify(hc)}`);
      seen.pages = await pagesOk("h1 PS", st.h1.kids!.PS);
      seen.historyHash = hc;
      record.same = seen;
    } else if (PHASE === "new") {
      const p11 = st.seed.p11 as Record<Grade, string>;
      const out: Record<string, unknown> = {};
      await useHousehold("h1");
      const k = st.h1.kids!;
      const today: Record<string, any> = {};
      for (const g of GRADES) {
        const want = await visible(HH.h1.day, g);
        const v = await view(k[g]);
        soft(v.status === 200 && v.body?.date?.day === HH.h1.day && v.body?.date?.programme?.pilotDay === HH.h1.pilotDay, `h1 ${g}: day ${JSON.stringify(v.body?.date)}`);
        soft(!!want && want.manifest === NEW_MANIFEST, `h1 ${g}: ${HH.h1.day} edition ${JSON.stringify(want)} is not from the new package`);
        soft(v.body?.plans?.length === 1 && v.body.plans[0].lessonVersionId === want?.id && !v.body.plans[0].run, `h1 ${g}: plan ${JSON.stringify(v.body?.plans)}`);
        const session = want ? (await apiGet(page, `/api/v2/pilot/children/${k[g]}?lessonVersionId=${want.id}`)).body.session : null;
        const hc = session ? await hashCheck(page, session) : { audio: 0, illustrations: 0, bad: ["no session"] };
        soft(hc.bad.length === 0 && hc.audio > 0, `h1 ${g}: media ${JSON.stringify(hc)}`);
        today[g] = { edition: want ? `${want.key}@${want.version}` : null, manifest: want?.manifest, date: v.body?.date, hashCheck: hc, id: want?.id };
      }
      out.today = today;
      await page.goto(`${BASE}/app/pilote/${k.GS}`);
      await page.waitForLoadState("networkidle");
      // « Programme pilote, jour N sur M : leçon du … » (adult screen ?parents=1 of the garden, [data-school-day]); recorded per grade.
      const dayTexts: Record<string, string | null> = {};
      for (const g of GRADES) {
        await page.goto(`${BASE}/app/pilote/${k[g]}?parents=1`); // the adult screen of the garden
        const el = page.locator("[data-school-day]").first();
        dayTexts[g] = await el.waitFor({ timeout: 20_000 }).then(async () => ((await el.textContent()) ?? "").trim()).catch(() => null);
        soft(!!dayTexts[g] && dayTexts[g]!.includes(`jour ${HH.h1.pilotDay} sur ${today[g].date?.programme?.pilotDays}`), `h1 ${g}: day text ${JSON.stringify(dayTexts[g])}`);
      }
      out.dayTexts = dayTexts;
      // GS: played to the end, then replayed (a new run; the completed row is never written again).
      const gs = await playFromGarden(page, k.GS, today.GS.id);
      soft(gs.stage === "complete" && gs.media.errors === gs.mediaBefore.errors, `GS play ${JSON.stringify(gs)}`);
      const gsDone = await rowsOf(k.GS, today.GS.id);
      await page.goto(`${BASE}/app/pilote/${k.GS}`);
      await page.waitForLoadState("networkidle");
      const gsReplay = await writeJson(page, `/api/v2/pilot/children/${k.GS}`, () => page.locator("button.play-btn").click());
      const gsAfter = await rowsOf(k.GS, today.GS.id);
      soft(gsReplay.status === 201 && gsReplay.body.session.snapshot.stage === "intro" && gsAfter.length === 2 && gsAfter[0]!.row === gsDone[0]!.row, `GS replay ${gsReplay.status} rows ${gsAfter.length} original unchanged ${gsAfter[0]?.row === gsDone[0]?.row}`);
      out.gs = { play: gs, replayStatus: gsReplay.status, rows: gsAfter.map((r) => r.state) };
      // MS: pause / resume on the new lesson, then to the end. The earlier unfinished 09-11 run is reported as found.
      const msBase = `/api/v2/pilot/children/${k.MS}`;
      const msContent = (await apiGet(page, `${msBase}?lessonVersionId=${today.MS.id}`)).body.session.lesson.content as ServedLesson;
      await page.goto(`${BASE}/app/pilote/${k.MS}`);
      await page.waitForLoadState("networkidle");
      const o1 = await writeJson(page, msBase, () => page.locator("button.play-btn").click());
      const s1 = await writeJson(page, msBase, () => page.locator("button.btn--start").click());
      const player = page.getByRole("region", { name: COPY.playerRegion });
      await player.getByRole("button", { name: COPY.pauseTitle, exact: true }).click();
      await player.getByRole("dialog", { name: COPY.pauseTitle }).getByRole("button", { name: COPY.quit, exact: true }).click();
      await expect(page.locator("button.play-btn")).toBeVisible();
      await page.reload();
      await page.waitForLoadState("networkidle");
      const resumeName = await page.locator("button.play-btn").getAttribute("aria-label").catch(() => null);
      await expect(page.locator("button.play-btn")).toHaveAccessibleName(C.playName(C.resume, msContent.titleFr));
      const o2 = await writeJson(page, msBase, () => page.locator("button.play-btn").click());
      const again = o2.body.session.snapshot;
      soft(o1.body.session.snapshot.stage === "intro" && s1.body.outcome.snapshot.stage === "practice", `MS start ${JSON.stringify(s1.body.outcome.snapshot)}`);
      soft(again.stage === "practice" && again.activityIndex === s1.body.outcome.snapshot.activityIndex && again.key === s1.body.outcome.snapshot.key, `MS resumed elsewhere ${JSON.stringify(again)}`);
      const msSolved = await playToEnd(page, msContent, again);
      const msView = (await apiGet(page, msBase)).body;
      soft(msView.plans[0]?.run?.stage === "complete", `MS not complete ${JSON.stringify(msView.plans[0]?.run)}`);
      out.ms = { resumeName, resumed: again, solved: msSolved, old0911: (await rowsOf(k.MS, p11.MS)).map((r) => r.state) };
      // PS: today's new lesson to the end.
      const ps = await playFromGarden(page, k.PS, today.PS.id);
      soft(ps.stage === "complete" && ps.media.errors === ps.mediaBefore.errors, `PS play ${JSON.stringify(ps.stage)}`);
      out.ps = ps;
      soft([gs, ps].some((p) => p.media.playing > p.mediaBefore.playing), `new-package media never played ${JSON.stringify([gs.media, ps.media])}`);
      // Replay of the OLD pilot lesson (PS 09-11, two completed runs): refused, rows unchanged.
      const oldRows = await rowsOf(k.PS, p11.PS);
      const latest = oldRows[oldRows.length - 1]!;
      const rep = await apiSend(page, "POST", `/api/v2/pilot/children/${k.PS}`, { type: "open", lessonVersionId: p11.PS, replay: true, replayFromKey: latest.id });
      const oldAfter = await rowsOf(k.PS, p11.PS);
      soft(rep.status === 404 && rep.code !== undefined, `old lesson replay answered ${JSON.stringify(rep)}`);
      soft(JSON.stringify(oldAfter) === JSON.stringify(oldRows), "old PS 09-11 rows changed");
      out.oldReplay = { response: rep, rows: oldAfter.length, unchanged: JSON.stringify(oldAfter) === JSON.stringify(oldRows) };
      // History: the completed 09-11 session stays openable and its media verify.
      const hist = (await apiGet(page, `/api/v2/pilot/children/${k.PS}?lessonVersionId=${p11.PS}`)).body;
      const hhc = hist?.session ? await hashCheck(page, hist.session) : { audio: 0, illustrations: 0, bad: ["no session"] };
      soft(hhc.bad.length === 0 && hhc.audio > 0, `PS 09-11 history ${JSON.stringify(hhc)}`);
      out.history = { version: hist?.session?.lesson?.version, hashCheck: hhc };
      // Library: earlier days listed; 09-11 played there without any write.
      await page.goto(`${BASE}/app/pilote/${k.PS}/bibliotheque`);
      await page.waitForLoadState("networkidle");
      const libDates = (await page.locator("[data-lesson-date]").evaluateAll((els) => els.map((e) => e.getAttribute("data-lesson-date")))).filter(Boolean).sort() as string[];
      const psVisible = (await admin<{ d: string }>("select assignment_date::text as d from teka_v2_pilot.visible_edition where grade_code = 'PS' and assignment_date <= $1::date order by 1", [HH.h1.day])).map((r) => r.d);
      soft(JSON.stringify([...new Set(libDates)]) === JSON.stringify(psVisible), `library dates ${JSON.stringify(libDates)} vs visible ${JSON.stringify(psVisible)}`);
      const before = await attemptCount(k.PS);
      const posts: string[] = [];
      page.on("request", (r) => {
        if (r.method() === "POST" && new URL(r.url()).pathname.startsWith("/api/v2/pilot/children/")) posts.push(r.url());
      });
      const card = page.locator(`button.act-card[data-activity="${p11.PS}"]`);
      soft((await card.count()) === 1, "library card of PS 09-11 missing");
      if ((await card.count()) === 1) {
        await card.click();
        await expect(page.getByRole("region", { name: COPY.playerRegion })).toBeVisible();
        await page.waitForTimeout(3_000);
      }
      soft(posts.length === 0 && (await attemptCount(k.PS)) === before, `library play wrote ${posts.length} request(s)`);
      out.library = { dates: libDates, psVisible, postsDuringPlay: posts.length };
      out.pagesH1 = await pagesOk("h1 PS", k.PS);
      const progress = await page.goto(`${BASE}/app/pilote/progression`).then(async () => page.locator("main").innerText());
      soft(/termin/i.test(progress), "progress page shows no completed lesson");
      await saveCookies("h1");
      // H2 on day 10 = 2026-09-14: PS has no lesson that day (excluded), MS and GS from the new package.
      await useHousehold("h2");
      const k2 = st.h2.kids!;
      const h2: Record<string, unknown> = {};
      for (const g of GRADES) {
        const v = await view(k2[g]);
        const want = await visible(HH.h2.day, g);
        soft(v.status === 200 && v.body?.enabled === true && v.body?.date?.day === HH.h2.day && v.body?.date?.programme?.pilotDay === HH.h2.pilotDay, `h2 ${g}: day ${JSON.stringify(v.body?.date)}`);
        if (g === "PS") {
          soft(want === null && Array.isArray(v.body?.plans) && v.body.plans.length === 0, `h2 PS: plans ${JSON.stringify(v.body?.plans)} visible ${JSON.stringify(want)}`);
          await page.goto(`${BASE}/app/pilote/${k2.PS}`);
          await page.waitForLoadState("networkidle");
          const shown = await page.getByText(C.plansEmpty, { exact: false }).count();
          soft(shown > 0, "h2 PS: the empty-day text is not shown");
          // TEKA-V2-P10B empty-day revision: the latest earlier PS lesson the library lists (09-11, the pilot), offered as
          // « Rejouer » into the library; following it and playing the focused card records nothing.
          const wantRev = (await admin<{ id: string; d: string }>("select e.id::text as id, v.assignment_date::text as d from teka_v2_pilot.visible_edition v join teka_v2_pilot.lesson_edition e on e.id = v.edition_id where v.grade_code = 'PS' and v.assignment_date < $1::date order by v.assignment_date desc, v.slot limit 1", [HH.h2.day]))[0] ?? null;
          const rev = v.body?.revision ?? null;
          soft(!!rev && !!wantRev && rev.lessonVersionId === wantRev.id && rev.date === wantRev.d && rev.date < HH.h2.day, `h2 PS: revision ${JSON.stringify(rev)} expected ${JSON.stringify(wantRev)}`);
          const invite = rev ? await page.getByText(C.revisionInvite(rev.titleFr), { exact: false }).count() : 0;
          soft(invite > 0, "h2 PS: the revision invitation is not shown");
          const link = page.locator('a[data-action="revision"]');
          const href = (await link.count()) === 1 ? await link.getAttribute("href") : null;
          soft(!!href && !!rev && href.includes(`lecon=${encodeURIComponent(rev.lessonVersionId)}`) && href.includes("mois=2026-09") && href.includes("/bibliotheque"), `h2 PS: revision link ${JSON.stringify(href)}`);
          const totalBefore = Number((await admin<{ n: string }>("select count(*)::text as n from teka_v2_pilot.lesson_attempt"))[0]!.n);
          const childBefore = await attemptCount(k2.PS);
          const posts: string[] = [];
          const onReq = (r: { method(): string; url(): string }) => {
            if (r.method() !== "GET" && new URL(r.url()).pathname.startsWith("/api/v2/pilot/")) posts.push(`${r.method()} ${new URL(r.url()).pathname}`);
          };
          page.on("request", onReq);
          let followed: Record<string, unknown> = { href };
          if (href) {
            await link.click();
            await page.waitForURL((u) => u.pathname.endsWith("/bibliotheque"), { timeout: 20_000 });
            await page.waitForLoadState("networkidle");
            const card = page.locator("button.act-card[data-suggested]");
            const cardId = (await card.count()) === 1 ? await card.getAttribute("data-activity") : null;
            const focused = cardId ? await page.evaluate(() => document.activeElement?.getAttribute("data-activity") ?? null) : null;
            soft(!!rev && cardId === rev.lessonVersionId, `h2 PS: suggested library card ${JSON.stringify(cardId)}`);
            soft(focused === cardId, `h2 PS: suggested card not focused (${JSON.stringify(focused)})`);
            const autoStarted = await page.getByRole("region", { name: COPY.playerRegion }).count();
            soft(autoStarted === 0, "h2 PS: a game started by itself in the library");
            if (cardId) {
              await card.click();
              await expect(page.getByRole("region", { name: COPY.playerRegion })).toBeVisible();
              await page.waitForTimeout(3_000);
            }
            followed = { href, url: page.url().replace(BASE, ""), cardId, focused, autoStarted };
          }
          page.off("request", onReq);
          // Parent zone of the same empty day: no new lesson, the revision named with its library link.
          await page.goto(`${BASE}/app/pilote/${k2.PS}?parents=1`);
          await page.waitForLoadState("networkidle");
          const parentText = await page.getByText(C.plansEmptyParent, { exact: false }).count();
          const parentLink = await page.locator('a[data-action="revision"]').count();
          soft(parentText > 0 && parentLink >= 1, `h2 PS: parent empty day text ${parentText} link ${parentLink}`);
          const totalAfter = Number((await admin<{ n: string }>("select count(*)::text as n from teka_v2_pilot.lesson_attempt"))[0]!.n);
          const childAfter = await attemptCount(k2.PS);
          soft(posts.length === 0 && totalAfter === totalBefore && childAfter === childBefore, `h2 PS: revision wrote ${JSON.stringify(posts)} attempts ${totalBefore}->${totalAfter} child ${childBefore}->${childAfter}`);
          h2.PS = {
            plans: v.body?.plans?.length,
            emptyText: shown > 0,
            revision: { wire: rev, expected: wantRev, inviteShown: invite > 0, followed, parentText: parentText > 0, parentLink, writes: posts, attempts: { totalBefore, totalAfter, childBefore, childAfter } },
            pages: await pagesOk("h2 PS", k2.PS),
          };
        } else {
          soft(!!want && want.manifest === NEW_MANIFEST && v.body?.plans?.[0]?.lessonVersionId === want.id, `h2 ${g}: plan ${JSON.stringify(v.body?.plans)} visible ${JSON.stringify(want)}`);
          const session = want ? (await apiGet(page, `/api/v2/pilot/children/${k2[g]}?lessonVersionId=${want.id}`)).body.session : null;
          const hc = session ? await hashCheck(page, session) : { audio: 0, illustrations: 0, bad: ["no session"] };
          soft(hc.bad.length === 0 && hc.audio > 0, `h2 ${g}: media ${JSON.stringify(hc)}`);
          h2[g] = { edition: want ? `${want.key}@${want.version}` : null, hashCheck: hc };
        }
      }
      const ms2 = await visible(HH.h2.day, "MS");
      if (ms2) {
        const p = await playFromGarden(page, k2.MS, ms2.id);
        soft(p.stage === "complete", `h2 MS play ${p.stage}`);
        h2.msPlayed = p.stage;
      }
      await saveCookies("h2");
      out.h2 = h2;
      record.new = out;
    } else if (PHASE === "closed") {
      const out: Record<string, unknown> = {};
      for (const h of ["h1", "h2"] as const) {
        await useHousehold(h);
        const v = await view(st[h].kids!.PS);
        out[`${h}-view`] = { status: v.status, enabled: v.body?.enabled ?? null, plans: v.body?.plans?.length ?? null };
        soft(v.status !== 500 && (v.body === null || v.body.enabled === false || (v.body.plans ?? []).length === 0), `${h}: closed view ${JSON.stringify(out[`${h}-view`])}`);
        const res = await page.goto(`${BASE}/app/pilote/${st[h].kids!.PS}`);
        await page.waitForLoadState("networkidle");
        out[`${h}-garden`] = res?.status() ?? 0;
        soft((res?.status() ?? 0) < 500 && !ERROR_TEXT.test(await page.locator("body").innerText()), `${h}: closed garden ${res?.status()}`);
      }
      record.closed = out;
    } else if (PHASE === "rollback") {
      const out: Record<string, unknown> = {};
      await useHousehold("h1");
      const k = st.h1.kids!;
      for (const g of GRADES) {
        const want = await visible(HH.h1.day, g);
        const v = await view(k[g]);
        soft(v.status === 200 && v.body?.enabled === true && v.body?.date?.day === HH.h1.day, `rollback h1 ${g}: day ${JSON.stringify(v.body?.date)}`);
        soft(v.body?.plans?.length === 1 && v.body.plans[0].lessonVersionId === want?.id, `rollback h1 ${g}: plan ${JSON.stringify(v.body?.plans)}`);
        const session = want ? (await apiGet(page, `/api/v2/pilot/children/${k[g]}?lessonVersionId=${want.id}`)).body.session : null;
        const hc = session ? await hashCheck(page, session) : { audio: 0, illustrations: 0, bad: ["no session"] };
        soft(hc.bad.length === 0 && hc.audio > 0, `rollback h1 ${g}: media ${JSON.stringify(hc)}`);
        out[`h1-${g}`] = { date: v.body?.date, run: v.body?.plans?.[0]?.run ?? null, manifest: want?.manifest, hashCheck: hc };
      }
      // The pilot history stays readable on the old app.
      const p11 = st.seed.p11 as Record<Grade, string>;
      const hist = (await apiGet(page, `/api/v2/pilot/children/${k.PS}?lessonVersionId=${p11.PS}`)).body;
      soft(hist?.session?.lesson?.version === 1, "rollback: PS 09-11 history not openable");
      out.pagesH1 = await pagesOk("rollback h1 PS", k.PS);
      await useHousehold("h2");
      const k2 = st.h2.kids!;
      const vps = await view(k2.PS);
      soft(vps.status === 200 && vps.body?.date?.day === HH.h2.day && vps.body?.plans?.length === 0, `rollback h2 PS: ${JSON.stringify({ s: vps.status, d: vps.body?.date, p: vps.body?.plans })}`);
      await page.goto(`${BASE}/app/pilote/${k2.PS}`);
      await page.waitForLoadState("networkidle");
      const emptyShown = (await page.getByText(OLD_PLANS_EMPTY, { exact: false }).count()) > 0;
      soft(emptyShown, "rollback h2 PS: the empty-day text is not shown");
      out.h2PS = { date: vps.body?.date, plans: vps.body?.plans?.length, emptyText: emptyShown, pages: await pagesOk("rollback h2 PS", k2.PS) };
      const gs2 = await visible(HH.h2.day, "GS");
      if (gs2) {
        const p = await playFromGarden(page, k2.GS, gs2.id);
        soft(p.stage === "complete", `rollback h2 GS play ${p.stage}`);
        out.h2GS = { edition: `${gs2.key}@${gs2.version}`, manifest: gs2.manifest, stage: p.stage, media: p.media };
      }
      record.rollback = out;
    } else {
      throw new Error(`unknown phase ${PHASE}`);
    }
  }
  record.manifests = { pilot: PILOT_MANIFEST, new: NEW_MANIFEST };
  record.mediaStatuses = [...new Set(mediaStatuses)];
  soft(mediaStatuses.every((s) => [200, 206, 304].includes(s)), `media statuses ${JSON.stringify([...new Set(mediaStatuses)])}`);
  record.pageErrors = pageErrors;
  record.failures = failures;
  writeFileSync(path.join(OUT, `${project}-${PHASE}-result.json`), JSON.stringify(record, null, 2));
  expect(failures, failures.join("\n")).toEqual([]);
});
