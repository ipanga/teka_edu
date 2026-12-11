/**
 * Phase 09-A.2 RELEASE stream: the family/child flow on the GATED rehearsal database (rehearse.sh; LOCAL ONLY, disposable
 * teka_test_p09a2_*). Only the audio-eligible pilot lessons were published, through the real signed operator with the
 * audio binding enforced. One fictional household per engine, created through the real UI on the real clock; the pilot
 * programme starts today (pilot day 1 = 2026-09-01).
 *
 *   RIG_PHASE=before    register, confirm, sign in, household, invitation (operator SQL), PS + GS children; day-1 lessons
 *                       open; every served audio / illustration fetched and SHA-256 verified against its URL digest and
 *                       its pinned ref; PS and GS played to the end (media play to their end); state saved
 *   RIG_PHASE=after     (after the content-only correction of the target lesson, @2) sign in again: the plan is @2, the
 *                       completed @1 stays complete and openable (history), its media still served and verified; @2 played
 *   RIG_PHASE=rollback  (after the rollback edition @3 = @1 content) the plan is @3; @1 and @2 attempts still complete
 *   RIG_PHASE=gaps      (builder variant) excluded lessons: for each date with an excluded lesson, a NEW household whose
 *                       invitation is backdated (operator SQL) so that its pilot day is that date; one child per grade
 *                       (PS, MS, GS). The excluded grade: view 200, enabled, same day and pilot day, no plan, garden /
 *                       library / calendar / progress pages load without a page error; the other grades: their lesson
 *                       of that day is planned, opens and its media verify. RIG_GAPS = JSON [{date, pilotDay, invitedOn,
 *                       excluded: [grades]}]. Earlier households are revoked first (5-household limit).
 *
 * env: RIG_BASE, RIG_OUT, RIG_PHASE, RIG_MIGRATOR_URL, RIG_ADMIN_URL, MAILPIT_API, RIG_TARGET_KEY (the corrected lesson key).
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import pg from "pg";
import { apiGet, playToEnd, type ServedLesson, type Snapshot } from "../../../../../tests/e2e-pilot/support/play";

const BASE = process.env.RIG_BASE!;
const OUT = process.env.RIG_OUT!;
const PHASE = process.env.RIG_PHASE!;
const TARGET = process.env.RIG_TARGET_KEY!;
const MAILPIT = process.env.MAILPIT_API ?? "http://127.0.0.1:8029";
const PASSWORD = "Une phrase locale assez longue pour les essais";

async function sql<T = any>(url: string, text: string, params: unknown[] = []): Promise<T[]> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    return (await c.query(text, params)).rows as T[];
  } finally {
    await c.end();
  }
}
const migrator = <T = any>(t: string, p: unknown[] = []) => sql<T>(process.env.RIG_MIGRATOR_URL!, t, p);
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
  // The sign-in limit is 5 per minute per client (auth.ts): one wait and one retry, as a parent would.
  const limited = page.getByText("Trop de tentatives", { exact: false }).first();
  const outcome = await Promise.race([page.waitForURL((u) => !u.pathname.startsWith("/connexion"), { timeout: 30_000 }).then(() => "ok"), limited.waitFor({ timeout: 30_000 }).then(() => "limited")]);
  if (outcome === "limited") {
    await page.waitForTimeout(65_000);
    await page.getByRole("button", { name: "Se connecter" }).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/connexion"));
  }
}

/** Registration through the real UI, household, operator invitation (optionally backdated), one child per grade. */
async function createHousehold(page: Page, request: APIRequestContext, label: string, grades: readonly ("PS" | "MS" | "GS")[], invitedOn?: string) {
  const email = `p09a2.${label}.${Date.now().toString(36)}@exemple.test`;
  await page.goto(`${BASE}/inscription`);
  await page.waitForLoadState("networkidle");
  await typeInto(page.getByLabel("Adresse e-mail"), email);
  await typeInto(page.getByLabel("Mot de passe", { exact: true }), PASSWORD);
  await page.locator("label.choice", { hasText: "Je suis un adulte" }).click();
  await page.locator("label.choice", { hasText: "J’ai lu la politique de confidentialité" }).click();
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await expect(page.getByRole("heading", { name: "Vérifiez votre boîte mail" })).toBeVisible();
  await page.goto(await mailLink(request, email));
  await expect(page.getByRole("heading", { name: "Adresse confirmée" })).toBeVisible();
  await signIn(page, email);
  await expect(page).toHaveURL(/\/bienvenue$/);
  await page.waitForLoadState("networkidle");
  await typeInto(page.getByLabel("Nom du foyer (facultatif)"), `FICTIF ${label}`.slice(0, 40)); // household name limit: 40
  await page.getByRole("button", { name: "Créer mon foyer" }).click();
  await expect(page.getByRole("heading", { name: "Votre foyer est prêt" })).toBeVisible();
  const hid = (await admin<{ id: string }>("select m.household_id::text as id from public.household_membership m join public.auth_user u on u.id = m.user_id where lower(u.email) = lower($1) and m.role = 'owner'", [email]))[0]!.id;
  await migrator("insert into teka_v2_release.pilot_household (household_id, time_zone) values ($1, 'Africa/Kinshasa')", [hid]);
  if (invitedOn) await migrator("update teka_v2_release.pilot_household set invited_at = ($2::date + time '09:00') at time zone 'Africa/Kinshasa' where household_id = $1", [hid, invitedOn]);
  const names = { PS: ["Ama", "Petite section"], MS: ["Bisa", "Moyenne section"], GS: ["Cimi", "Grande section"] } as const;
  const kids: Record<string, string> = {};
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
  return { email, hid, kids };
}

/** Pinned refs of the served content: "mediaId@version" -> sha256. */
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

/**
 * Every served audio and illustration of a session: fetched with the household's cookies, SHA-256 of the bytes equal to
 * the digest in the URL and to the pinned ref of the content.
 */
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
const mediaStats = (page: Page) => page.evaluate(() => (window as any).__teka as { playing: number; ended: number; errors: number });
const isPilotPost = (base: string) => (r: { request(): { method(): string }; url(): string }) => r.request().method() === "POST" && new URL(r.url()).pathname === base;
async function writeJson(page: Page, base: string, click: () => Promise<void>): Promise<any> {
  const [res] = await Promise.all([page.waitForResponse(isPilotPost(base), { timeout: 30_000 }), click()]);
  expect(res.ok(), `pilot write ${res.status()}`).toBe(true);
  return res.json();
}

/** Opens today's lesson from the garden and plays it to the end; returns what was played. */
async function playFromGarden(page: Page, childId: string, lessonVersionId: string) {
  const base = `/api/v2/pilot/children/${childId}`;
  const session = (await apiGet(page, `${base}?lessonVersionId=${lessonVersionId}`)).body.session;
  await page.goto(`${BASE}/app/pilote/${childId}`);
  const before = await mediaStats(page);
  const opened = await writeJson(page, base, () => page.locator("button.play-btn").click());
  const solved = await playToEnd(page, session.lesson.content as ServedLesson, opened.session.snapshot as Snapshot);
  await expect(page.getByRole("heading", { name: "Séance terminée" })).toBeVisible();
  const after = (await apiGet(page, base)).body;
  return { version: session.lesson.version, solved, stage: after.plans.find((p: any) => p.lessonVersionId === lessonVersionId)?.run?.stage ?? null, mediaBefore: before, media: await mediaStats(page) };
}

const visible = (date: string, grade: string) =>
  admin<{ id: string; key: string; version: number }>(
    `select e.id::text as id, e.lesson_key as key, e.version_no as version from teka_v2_pilot.visible_edition v join teka_v2_pilot.lesson_edition e on e.id = v.edition_id
      where v.assignment_date = $1::date and v.grade_code = $2`,
    [date, grade],
  );
const attempts = (key: string) =>
  admin<{ version: number; state: string }>(
    "select e.version_no as version, a.state from teka_v2_pilot.lesson_attempt a join teka_v2_pilot.lesson_edition e on e.id = a.edition_id where e.lesson_key = $1 order by 1",
    [key],
  );

test.describe.configure({ mode: "serial" });

test(`gated pilot rehearsal: ${PHASE}`, async ({ page, request }, info) => {
  test.setTimeout(15 * 60_000);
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
    if (new URL(r.url()).pathname.startsWith("/api/v2/pilot/media/")) mediaStatuses.push(r.status());
  });
  const pageErrors: string[] = [];
  page.on("pageerror", (e) => pageErrors.push(`${e.name}: ${e.message.slice(0, 160)}`));

  if (PHASE === "before") {
    const { email, hid, kids } = await createHousehold(page, request, project, ["PS", "GS"]);
    const played: Record<string, unknown> = {};
    for (const g of ["PS", "GS"]) {
      const want = (await visible("2026-09-01", g))[0];
      const v = (await apiGet(page, `/api/v2/pilot/children/${kids[g]}`)).body;
      soft(v.date?.day === "2026-09-01" && v.date?.programme?.pilotDay === 1, `${g}: date ${JSON.stringify(v.date)}`);
      soft(!!want && v.plans.length === 1 && v.plans[0].lessonVersionId === want.id, `${g}: plan is not the visible 2026-09-01 edition`);
      if (!want) continue;
      const session = (await apiGet(page, `/api/v2/pilot/children/${kids[g]}?lessonVersionId=${want.id}`)).body.session;
      const hc = await hashCheck(page, session);
      soft(hc.bad.length === 0 && hc.audio > 0, `${g}: media hash check ${JSON.stringify(hc)}`);
      const p = await playFromGarden(page, kids[g]!, want.id);
      soft(p.stage === "complete", `${g}: run not complete`);
      soft(p.media.playing > p.mediaBefore.playing && p.media.ended > p.mediaBefore.ended, `${g}: media did not play ${JSON.stringify(p)}`);
      played[g] = { edition: `${want.key}@${want.version}`, hashCheck: hc, ...p };
    }
    record.played = played;
    writeFileSync(stateFile, JSON.stringify({ email, hid, kids, ps1: (await visible("2026-09-01", "PS"))[0]?.id, gs1: (await visible("2026-09-01", "GS"))[0]?.id }, null, 1));
  } else if (PHASE === "gaps") {
    await migrator("update teka_v2_release.pilot_household set revoked_at = now() where revoked_at is null");
    await page.context().clearCookies();
    const gaps = JSON.parse(process.env.RIG_GAPS ?? "[]") as { date: string; pilotDay: number; invitedOn: string; excluded: string[] }[];
    soft(gaps.length > 0, "no excluded lesson to check (RIG_GAPS empty)");
    const checked: unknown[] = [];
    for (const g of gaps) {
      await page.context().clearCookies();
      const hh = await createHousehold(page, request, `${project}-gap-${g.date}`, ["PS", "MS", "GS"], g.invitedOn);
      for (const grade of ["PS", "MS", "GS"] as const) {
        const cid = hh.kids[grade]!;
        const r = await page.request.get(`${BASE}/api/v2/pilot/children/${cid}`);
        soft(r.status() === 200, `${g.date} ${grade}: view status ${r.status()}`);
        const v = (await r.json()) as any;
        soft(v.enabled === true && v.date?.day === g.date && v.date?.programme?.pilotDay === g.pilotDay, `${g.date} ${grade}: clock ${JSON.stringify(v.date)} enabled ${v.enabled}`);
        const vis = await visible(g.date, grade);
        const pages: Record<string, number> = {};
        for (const [name, url] of [["garden", `/app/pilote/${cid}`], ["library", `/app/pilote/${cid}/bibliotheque`], ["calendar", "/app/pilote/calendrier"], ["progress", "/app/pilote/progression"]] as const) {
          const res = await page.goto(`${BASE}${url}`);
          await page.waitForLoadState("networkidle");
          pages[name] = res?.status() ?? 0;
          soft(pages[name] === 200, `${g.date} ${grade}: ${name} status ${pages[name]}`);
          soft(!/erreur inattendue|application error|something went wrong/i.test(await page.locator("body").innerText()), `${g.date} ${grade}: ${name} shows an error`);
        }
        if (g.excluded.includes(grade)) {
          soft(vis.length === 0, `${g.date} ${grade}: an excluded lesson is visible ${JSON.stringify(vis)}`);
          soft(Array.isArray(v.plans) && v.plans.length === 0, `${g.date} ${grade}: plans ${JSON.stringify(v.plans)}`);
          checked.push({ date: g.date, grade, excluded: true, plans: v.plans?.length ?? null, pilotDay: v.date?.programme?.pilotDay, pages });
        } else {
          soft(vis.length === 1 && v.plans?.length === 1 && v.plans[0].lessonVersionId === vis[0]?.id, `${g.date} ${grade}: plan is not the visible edition`);
          const session = vis[0] ? (await apiGet(page, `/api/v2/pilot/children/${cid}?lessonVersionId=${vis[0].id}`)).body.session : null;
          const hc = session ? await hashCheck(page, session) : { audio: 0, illustrations: 0, bad: ["no session"] };
          soft(hc.bad.length === 0 && hc.audio > 0, `${g.date} ${grade}: media ${JSON.stringify(hc)}`);
          checked.push({ date: g.date, grade, excluded: false, edition: vis[0] ? `${vis[0].key}@${vis[0].version}` : null, hashCheck: hc, pilotDay: v.date?.programme?.pilotDay, pages });
        }
      }
    }
    record.gaps = checked;
  } else {
    if (!existsSync(stateFile)) throw new Error("no state from the before phase");
    const st = JSON.parse(readFileSync(stateFile, "utf8")) as { email: string; kids: Record<string, string>; ps1: string; gs1: string };
    // The session of the before phase is reused (signing in again per engine and phase trips the login rate limit,
    // measured in WebKit on run r2: « Trop de tentatives »), as a parent's browser keeps its session.
    const cookies = path.join(OUT, `${project}-cookies.json`);
    if (existsSync(cookies)) await page.context().addCookies(JSON.parse(readFileSync(cookies, "utf8")));
    else await signIn(page, st.email);
    const ps = `/api/v2/pilot/children/${st.kids.PS}`;
    const want = (await visible("2026-09-01", "PS"))[0]!;
    const expectVersion = PHASE === "after" ? 2 : 3;
    soft(want.key === TARGET && want.version === expectVersion, `visible PS 09-01 is ${want.key}@${want.version}, expected ${TARGET}@${expectVersion}`);
    const v = (await apiGet(page, ps)).body;
    const plan = v.plans[0];
    soft(v.plans.length === 1 && plan.lessonVersionId === want.id, "PS plan is not the new visible edition");
    soft(!plan.run, `the new edition starts fresh (run ${JSON.stringify(plan.run)})`);
    // History: the completed @1 stays complete and openable; its media are still served and verified.
    const old = (await apiGet(page, `${ps}?lessonVersionId=${st.ps1}`)).body;
    soft(old?.session?.lesson?.version === 1, `history: @1 not openable (${JSON.stringify(old?.session?.lesson?.version)})`);
    const oldHash = old?.session ? await hashCheck(page, old.session) : { audio: 0, illustrations: 0, bad: ["no session"] };
    soft(oldHash.bad.length === 0, `history media ${JSON.stringify(oldHash)}`);
    const att = await attempts(TARGET);
    soft(att.some((a) => a.version === 1 && a.state === "completed"), `attempt @1 not completed: ${JSON.stringify(att)}`);
    if (PHASE === "rollback") soft(att.some((a) => a.version === 2 && a.state === "completed"), `attempt @2 not completed: ${JSON.stringify(att)}`);
    await page.goto(`${BASE}/app/pilote/progression`);
    const progress = await page.locator("main").innerText();
    soft(/termin/i.test(progress), "progress page shows no completed lesson");
    const session = (await apiGet(page, `${ps}?lessonVersionId=${want.id}`)).body.session;
    const hc = await hashCheck(page, session);
    soft(hc.bad.length === 0 && hc.audio > 0, `@${expectVersion} media ${JSON.stringify(hc)}`);
    const p = await playFromGarden(page, st.kids.PS!, want.id);
    soft(p.stage === "complete", `@${expectVersion}: run not complete`);
    // The GS lesson (not corrected) keeps its completed run.
    const gs = (await apiGet(page, `/api/v2/pilot/children/${st.kids.GS}`)).body;
    soft(gs.plans[0]?.lessonVersionId === st.gs1 && gs.plans[0]?.run?.stage === "complete", "GS: completed day-1 lesson changed");
    record.after = { edition: `${want.key}@${want.version}`, history: { version: old?.session?.lesson?.version, hashCheck: oldHash }, attempts: att, hashCheck: hc, played: p, progressCompleted: /termin/i.test(progress) };
  }
  writeFileSync(path.join(OUT, `${project}-cookies.json`), JSON.stringify(await page.context().cookies()));
  record.mediaStatuses = [...new Set(mediaStatuses)];
  soft(mediaStatuses.every((s) => [200, 206, 304].includes(s)), `media statuses ${JSON.stringify([...new Set(mediaStatuses)])}`);
  record.pageErrors = pageErrors;
  record.failures = failures;
  writeFileSync(path.join(OUT, `${project}-${PHASE}-result.json`), JSON.stringify(record, null, 2));
  expect(failures, failures.join("\n")).toEqual([]);
});
