/**
 * Phase 3C.4 learning pages end to end: the REAL production Next server, the run's disposable
 * PostgreSQL database (FORCE RLS, runtime role), Chromium. Parents, households and children
 * come from the real UI and /api/v1; the labelled PRIVILEGED E2E FIXTURE (support.ts) only
 * seeds the FICTIONAL lesson revisions, fixes the learning date of this disposable database
 * (2026-10-23, removed afterwards), backdates the new children's open enrollment to
 * 2026-10-12 (the fixed date is before the real creation day) and reads ground truth.
 *
 * Covered: Today / Calendar / guide / session / Progress at 360-390-768-1440 with axe (no
 * media), the PS flow start, pause, resume, four DONE, close with a blank time (« — »), no
 * automatic observation, « Aucune activité faite » before any DONE; spontaneous observation
 * without any session on an unpublished day; REAL-backend faults AFTER a real commit (201 `{}`,
 * 204, wrong shape, lost reply then « Vérifier » then « Renvoyer », unreadable 409): one record
 * each, draft kept and locked, no false success or error page; start `{}` then retry: one
 * session, no early navigation; DONE 204 then retry: one DONE; close pending (loading,
 * disabled), then a stale tab's 409; a delayed start answer across a child switch (no
 * navigation, no old child shown) and a drafted note dropped by the switch; keyboard error
 * summary; a 280-code-point astral note wraps; past-period « comptée au » vs a later
 * correction; read-only caregiver without actions; guide route boundary (impossible dates
 * 404, valid unpublished day readable); Phase 3C.4 fix 03: a correction aborted before the
 * server, « Vérifier », then ANOTHER form's real save on the same page: the history reloads in
 * place, the same locked correction is resent once (C4-PENDING-CORRECTION-COUNT-REMOUNT); a
 * real history read whose row carries an impossible instant (month 13, hour 25) is a local
 * history error with recovery, and a committed save answered with 30 February is unknown then
 * replayed once (C4-RUNTIME-INVALID-INSTANT), in a fresh guarded context while the previous
 * page holds a pending history GET (fix 04, C4-E2E-READ-FAULT-ISOLATION); a GS earlier lesson with its optional block
 * passed is « terminée » with all REQUIRED activities done (C4-OPTIONAL-COMPLETION-COPY); a
 * catch-up block keeps its PINNED source activity after the source's publication moves (runs
 * last: it changes the current publication).
 *
 * Privacy (R10): secrets imported first, guarded `liveTest` (every /api/ answer registered
 * before delivery, request ids/bodies before sending); names, ids and notes this spec types
 * or reads are registered with registerPrivate BEFORE use; no screenshot, trace or video.
 * The fictional names and notes are NOT written in this file (support/learning-private,
 * C4-SOURCE-CODEFRAME-PRIVATE): Playwright copies source lines around a failure into
 * error.snippet and error-context.md after secretStep, which redaction cannot reach.
 */
import { registerPrivate } from "./support/secrets";
import { randomUUID } from "node:crypto";
import { expect, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { auditNoMedia, VIEWPORTS } from "./audit";
import { adultWithHousehold, e2eFixtureUrl, fixtureCaregiverGrant, fixtureQuery, resetRateLimits, verifiedAdult } from "./support";
import { guardedPage, guardOf, http, liveTest, test } from "./support/live";
import { FICTIONAL_LESSONS } from "../fixtures/learning/lessons";
import { firstName, LEARNING_NAMES as N, LEARNING_NOTES as NOTE, learningPrivateLiterals } from "./support/learning-private";
import { backdateOpenEnrollment, seedFictionalLessons, setLearningClock } from "../fixtures/learning/seed";
import type { LessonContent } from "@/shared/contracts/lesson";

test.use({ screenshot: "off", trace: "off", video: "off" });
// C4-SOURCE-CODEFRAME-PRIVATE: the private fictional names and notes live in support/learning-private
// (never in this file, whose lines Playwright copies into failure code frames), registered on load.
for (const v of learningPrivateLiterals()) registerPrivate(v);
test.describe.configure({ mode: "serial", timeout: 300_000 });

const TODAY = "2026-10-23";
const OPENED = "2026-10-12T08:00:00+01:00";
const REPORT = "learning-a11y-results.json";
const UNKNOWN = "La réponse n’est pas arrivée ou n’a pas pu être lue";
const BOUNDARY = "Un problème est survenu";

test.beforeAll(async () => {
  await seedFictionalLessons(e2eFixtureUrl());
  await setLearningClock(e2eFixtureUrl(), TODAY);
});
test.afterAll(async () => {
  // The other specs see the real clock again (the fictional lessons stay in this disposable database).
  await setLearningClock(e2eFixtureUrl(), null);
});
test.beforeEach(async () => {
  await resetRateLimits();
});

async function cookieOf(context: BrowserContext): Promise<string> {
  return (await context.cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
}

/** A verified owner with a household and fictional children created by the real API (academic year 2026-2027), enrollment backdated. */
async function family(page: Page, request: Parameters<typeof adultWithHousehold>[1], label: string, kids: { name: string; level: "PS" | "GS" }[]) {
  const email = await adultWithHousehold(page, request, label, "Foyer fictif apprentissage");
  const cookie = await cookieOf(page.context());
  const me = JSON.parse((await http("GET", "/api/v1/me", { cookie })).text) as { memberships: { householdId: string; role: string }[] };
  const hid = me.memberships.find((m) => m.role === "owner")!.householdId;
  registerPrivate(hid);
  const ids: string[] = [];
  for (const k of kids) {
    registerPrivate(k.name);
    const r = await http("POST", `/api/v1/households/${hid}/children`, { cookie, headers: { "idempotency-key": randomUUID() }, json: { preferredName: k.name, level: k.level, academicYear: "2026-2027", startDate: null } });
    expect(r.status).toBe(201);
    const id = (JSON.parse(r.text) as { child: { id: string } }).child.id;
    registerPrivate(id);
    await backdateOpenEnrollment(e2eFixtureUrl(), id, OPENED);
    ids.push(id);
  }
  return { email, hid, ids, cookie };
}

async function audit4(page: Page, name: string, fit: string[] = []) {
  for (const vp of VIEWPORTS) await auditNoMedia(page, name, vp, fit, REPORT);
  await page.setViewportSize({ width: 1440, height: 900 });
}

const count = async (table: "observation" | "learning_session", childId: string) =>
  (await fixtureQuery<{ n: number }>(`select count(*)::int as n from ${table} where child_id = $1`, [childId]))[0]!.n;
const doneCount = async (sessionId: string, slot: number) =>
  (await fixtureQuery<{ n: number }>("select count(*)::int as n from activity_event where session_id = $1 and kind = 'activity_done' and activity_index = $2", [sessionId, slot]))[0]!.n;

/** Fills the standalone spontaneous form (#noter) with a guard-free competency and one observed dimension. */
async function fillSpontaneous(page: Page, note: string) {
  registerPrivate(note);
  const form = page.locator("#noter");
  await form.getByLabel("Compétence observée").selectOption({ index: 1 });
  await form.getByLabel("La notion").selectOption({ label: "En cours" });
  await form.getByLabel("Seul ou avec aide").selectOption({ label: "Avec une relance" });
  await form.getByLabel("Note (facultative, privée)").fill(note);
}

async function expectLockedUnknown(page: Page, note: string, form: Locator = page.locator("#noter"), submit = "Enregistrer l’observation") {
  await expect(form.getByRole("alert").filter({ hasText: UNKNOWN })).toBeVisible();
  await expect(page.getByText(BOUNDARY)).toHaveCount(0);
  // The draft is kept and LOCKED: what is shown is exactly what was sent.
  await expect(form.getByLabel("Note (facultative, privée)")).toHaveValue(note);
  await expect(form.getByLabel("Note (facultative, privée)")).toBeDisabled();
  await expect(form.getByLabel("La notion")).toBeDisabled();
  await expect(form.getByRole("button", { name: submit })).toBeDisabled();
}

/** Changes ONE instant of a real JSON answer into an impossible one (test-authored, no private value added). */
const breakInstant = (field: "recordedAt", bad: string) => (body: string) => body.replace(new RegExp(`"${field}":"[^"]*"`), `"${field}":"${bad}"`);

const obsPath = (cid: string) => `/api/v1/children/${cid}/observations`;
const sessionsPath = (cid: string) => `/api/v1/children/${cid}/sessions`;

liveTest("PS owner: Today, Calendar, guide, session (start, pause, resume, four DONE, close with a blank time), Progress; four widths with axe", async ({ page, request }) => {
  const { ids } = await family(page, request, "learn.flow", [
    { name: N.flowA, level: "PS" },
    { name: N.flowB, level: "PS" },
  ]);
  const [a] = ids as [string, string];
  await page.goto(`/app/aujourdhui?enfant=${a}`);
  await expect(page.getByRole("heading", { level: 1, name: N.flowA })).toBeVisible();
  await expect(page.getByText("[FICTIF] exercice local de test").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "[FICTIF] Le livre à l’endroit" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Changer d’enfant" }).getByRole("link", { name: new RegExp(firstName(N.flowA)) })).toHaveAttribute("aria-current", "page");
  await audit4(page, "learning-today");
  await page.goto(`/app/calendrier?enfant=${a}`);
  await audit4(page, "learning-calendar");
  await page.goto(`/app/aujourdhui?enfant=${a}`);
  await page.getByRole("link", { name: "Voir toute la leçon" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "[FICTIF] Le livre à l’endroit" })).toBeVisible();
  await audit4(page, "learning-guide");

  await page.goto(`/app/aujourdhui?enfant=${a}`);
  await page.getByRole("button", { name: "Commencer la séance" }).click();
  await expect(page).toHaveURL(/\/seance\/[0-9a-f-]{36}/);
  // Started, nothing done yet: the session day is NOT presented as a day of completed work.
  await expect(page.getByText("Aucune activité faite pour l’instant")).toBeVisible();
  await expect(page.getByText(/Faite le/)).toHaveCount(0);
  await audit4(page, "learning-session-started");
  await page.locator("#activite-1").getByRole("button", { name: "Marquer comme faite" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Activité 1 enregistrée comme faite." })).toBeVisible();
  await expect(page.getByText("Activités faites le 23 octobre 2026")).toBeVisible();
  await page.getByRole("button", { name: "Mettre en pause" }).click();
  await expect(page.getByRole("heading", { name: "Séance en pause" })).toBeVisible();
  await audit4(page, "learning-session-paused");
  await page.getByRole("button", { name: "Reprendre la séance" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Séance reprise." })).toBeVisible();
  for (const i of [2, 3, 4]) {
    await page.locator(`#activite-${i}`).getByRole("button", { name: "Marquer comme faite" }).click();
    await expect(page.getByRole("status").filter({ hasText: `Activité ${i} enregistrée comme faite.` })).toBeVisible();
  }
  await expect(page.locator("#close-note")).toHaveText("Toutes les activités obligatoires sont faites : la séance sera « terminée ».");
  await page.getByRole("button", { name: "Terminer la séance" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Séance terminée. Aucune observation n’a été créée automatiquement." })).toBeVisible();
  await expect(page.locator(".eyebrow .pill")).toHaveText("Terminée");
  expect(await count("observation", a)).toBe(0);
  expect((await fixtureQuery<{ m: number | null }>("select self_reported_minutes as m from learning_session where child_id = $1", [a]))[0]!.m).toBeNull();

  await page.goto(`/app/enfants/${a}/progression`);
  const tile = (label: string) => page.locator(".stat").filter({ has: page.locator(".lab").getByText(label, { exact: true }) }).locator(".num");
  await expect(tile("Journées d’apprentissage")).toHaveText("1");
  await expect(tile("Séances terminées")).toHaveText("1");
  await expect(tile("Temps déclaré (facultatif)")).toHaveText("—");
  await expect(page.getByText("1 séance, toutes affichées.")).toBeVisible();
  await expect(page.getByText("Aucune observation dans cette période.")).toBeVisible();
  await audit4(page, "learning-progress");
});

liveTest("spontaneous observation on an unpublished day, without any session; real-commit faults keep ONE record and the same locked draft", async ({ page, request, guard }) => {
  const { ids } = await family(page, request, "learn.faults", [{ name: N.faults, level: "PS" }]);
  const [k] = ids as [string];
  // An eligible day WITHOUT any published lesson: Today has nothing to start.
  await setLearningClock(e2eFixtureUrl(), "2026-10-26");
  try {
    await page.goto(`/app/aujourdhui?enfant=${k}`);
    await expect(page.getByText("Leçon en préparation")).toBeVisible();
    await expect(page.getByRole("button", { name: "Commencer la séance" })).toBeDisabled();
    await page.getByRole("link", { name: "Noter une observation spontanée" }).click();
    await expect(page).toHaveURL(/\/progression.*#noter$/);
    const form = page.locator("#noter");

    // Keyboard: an incomplete form focuses its error summary; its link moves focus to the field.
    await form.getByRole("button", { name: "Enregistrer l’observation" }).click();
    await expect(form.locator(".error-summary")).toBeFocused();
    await form.locator(".error-summary").getByRole("link", { name: "Choisissez la compétence observée." }).click();
    await expect(form.getByLabel("Compétence observée")).toBeFocused();

    // 1. Committed, then the browser receives 201 `{}`: unknown, never a success nor an error page.
    const note1 = NOTE.first;
    await fillSpontaneous(page, note1);
    let plan = guard.plan(obsPath(k), "after-replace", { method: "POST", reply: { status: 201, body: "{}" } });
    await form.getByRole("button", { name: "Enregistrer l’observation" }).click();
    expect(await plan.server).toBe(201);
    await expectLockedUnknown(page, note1);
    expect(await count("observation", k)).toBe(1);
    // « Vérifier l’historique » re-reads (the record appears) and KEEPS the intent; the resend replays it.
    await form.getByRole("button", { name: "Vérifier l’historique" }).click();
    await expect(page.locator(".obs-row")).toHaveCount(1);
    await expectLockedUnknown(page, note1);
    await form.getByRole("button", { name: "Renvoyer la même observation" }).click();
    await expect(form.getByRole("status").filter({ hasText: "Observation enregistrée pour le 26 octobre 2026." })).toBeVisible();
    expect(await count("observation", k)).toBe(1);
    expect(await count("learning_session", k)).toBe(0);

    // 2. 204 without a body after the commit, then the same request again: still one more record.
    const note2 = NOTE.empty;
    await fillSpontaneous(page, note2);
    plan = guard.plan(obsPath(k), "after-replace", { method: "POST", reply: { status: 204, body: null } });
    await form.getByRole("button", { name: "Enregistrer l’observation" }).click();
    expect(await plan.server).toBe(201);
    await expectLockedUnknown(page, note2);
    await form.getByRole("button", { name: "Renvoyer la même observation" }).click();
    await expect(form.getByRole("status").filter({ hasText: "Observation enregistrée" })).toBeVisible();
    expect(await count("observation", k)).toBe(2);

    // 3. Wrong shape (an id that is not a uuid): unknown, then the same request: one more.
    const note3 = NOTE.shape;
    await fillSpontaneous(page, note3);
    plan = guard.plan(obsPath(k), "after-replace", { method: "POST", reply: { status: 201, body: JSON.stringify({ observationId: "pas-un-identifiant", observedOn: "2026-10-26" }) } });
    await form.getByRole("button", { name: "Enregistrer l’observation" }).click();
    expect(await plan.server).toBe(201);
    await expectLockedUnknown(page, note3);
    await form.getByRole("button", { name: "Renvoyer la même observation" }).click();
    await expect(form.getByRole("status").filter({ hasText: "Observation enregistrée" })).toBeVisible();
    expect(await count("observation", k)).toBe(3);

    // 4. Root's case: the reply is lost AFTER the commit; « Vérifier », then « Renvoyer »: ONE record.
    const note4 = NOTE.lost;
    await fillSpontaneous(page, note4);
    plan = guard.plan(obsPath(k), "after-abort", { method: "POST" });
    await form.getByRole("button", { name: "Enregistrer l’observation" }).click();
    expect(await plan.server).toBe(201);
    await expectLockedUnknown(page, note4);
    await form.getByRole("button", { name: "Vérifier l’historique" }).click();
    await expect(page.locator(".obs-row")).toHaveCount(4);
    await form.getByRole("button", { name: "Renvoyer la même observation" }).click();
    await expect(form.getByRole("status").filter({ hasText: "aucun doublon" }).or(form.getByRole("status").filter({ hasText: "Observation enregistrée" }))).toBeVisible();
    expect(await count("observation", k)).toBe(4);
    expect((await fixtureQuery<{ n: number }>("select count(*)::int as n from observation where child_id = $1 and note = $2", [k, note4]))[0]!.n).toBe(1);

    // 5. An unreadable refusal (409 `{}`) is not definitive either: the same request again.
    const note5 = NOTE.unreadable;
    await fillSpontaneous(page, note5);
    plan = guard.plan(obsPath(k), "after-replace", { method: "POST", reply: { status: 409, body: "{}" } });
    await form.getByRole("button", { name: "Enregistrer l’observation" }).click();
    expect(await plan.server).toBe(201);
    await expectLockedUnknown(page, note5);
    await form.getByRole("button", { name: "Renvoyer la même observation" }).click();
    await expect(form.getByRole("status").filter({ hasText: "Observation enregistrée" })).toBeVisible();
    expect(await count("observation", k)).toBe(5);
    // Every record is spontaneous, without a session; nothing else was created.
    expect(await fixtureQuery("select distinct kind, session_id from observation where child_id = $1", [k])).toEqual([{ kind: "spontaneous", session_id: null }]);
    expect(await count("learning_session", k)).toBe(0);
    expect(guard.handlerFailures).toBe(0);
  } finally {
    await setLearningClock(e2eFixtureUrl(), TODAY);
  }
});

liveTest("session faults: a start answered `{}` after its commit, a DONE answered 204, a pending close (loading), a stale tab's conflict", async ({ page, request, guard, context }) => {
  const { ids } = await family(page, request, "learn.session", [{ name: N.session, level: "PS" }]);
  const [k] = ids as [string];
  await page.goto(`/app/aujourdhui?enfant=${k}`);
  let plan = guard.plan(sessionsPath(k), "after-replace", { method: "POST", reply: { status: 201, body: "{}" } });
  await page.getByRole("button", { name: "Commencer la séance" }).click();
  expect(await plan.server).toBe(201);
  await expect(page.getByRole("alert").filter({ hasText: UNKNOWN })).toBeVisible();
  await expect(page).toHaveURL(/\/app\/aujourdhui/); // no navigation on an unusable success
  await expect(page.getByText(BOUNDARY)).toHaveCount(0);
  expect(await count("learning_session", k)).toBe(1);
  await page.getByRole("button", { name: "Réessayer (même demande)" }).click();
  await expect(page).toHaveURL(/\/seance\/[0-9a-f-]{36}/);
  expect(await count("learning_session", k)).toBe(1);
  const sid = (await fixtureQuery<{ id: string }>("select id::text as id from learning_session where child_id = $1", [k]))[0]!.id;
  registerPrivate(sid);

  plan = guard.plan(`/api/v1/sessions/${sid}/events`, "after-replace", { method: "POST", reply: { status: 204, body: null } });
  await page.locator("#activite-1").getByRole("button", { name: "Marquer comme faite" }).click();
  expect(await plan.server).toBe(201);
  await expect(page.getByRole("alert").filter({ hasText: UNKNOWN })).toBeVisible();
  await page.getByRole("button", { name: "Réessayer (même demande)" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Activité 1 enregistrée comme faite." })).toBeVisible();
  expect(await doneCount(sid, 1)).toBe(1);

  // A second tab still holds this version.
  const stale = await context.newPage();
  await stale.goto(page.url());
  await expect(stale.getByRole("button", { name: "Terminer la séance" })).toBeEnabled();

  // The close is pending (held answer): the button shows its loading state and the time is locked.
  plan = guard.plan(`/api/v1/sessions/${sid}/complete`, "late", { method: "POST" });
  await page.getByLabel("Durée réelle (facultatif, en minutes)").fill("25");
  await page.getByRole("button", { name: "Terminer la séance" }).click();
  await plan.fetched;
  await expect(page.locator('button[aria-busy="true"]', { hasText: "Clôture…" })).toBeDisabled();
  await expect(page.getByLabel("Durée réelle (facultatif, en minutes)")).toBeDisabled();
  plan.release();
  await expect(page.getByRole("status").filter({ hasText: "Séance terminée." })).toBeVisible();
  expect((await fixtureQuery<{ s: string; m: number }>("select status as s, self_reported_minutes as m from learning_session where id = $1", [sid]))[0]).toEqual({ s: "ended_partial", m: 25 });

  // The stale tab's close is refused by the server (nothing overwritten), with a reload offer.
  await stale.getByRole("button", { name: "Terminer la séance" }).click();
  await expect(stale.getByRole("alert")).toBeVisible();
  await expect(stale.getByRole("button", { name: "Recharger la séance" })).toBeVisible();
  expect((await fixtureQuery<{ m: number }>("select self_reported_minutes as m from learning_session where id = $1", [sid]))[0]!.m).toBe(25);
  expect(guard.handlerFailures).toBe(0);
});

liveTest("child switch: a delayed start answer never navigates nor shows the previous child; a drafted note is dropped", async ({ page, request, guard }) => {
  const { ids } = await family(page, request, "learn.switch", [
    { name: N.switchA, level: "PS" },
    { name: N.switchB, level: "PS" },
  ]);
  const [a, b] = ids as [string, string];
  await page.goto(`/app/aujourdhui?enfant=${a}`);
  const plan = guard.plan(sessionsPath(a), "late", { method: "POST" });
  await page.getByRole("button", { name: "Commencer la séance" }).click();
  await plan.fetched; // the server committed A's session; the answer is held
  await page.getByRole("navigation", { name: "Changer d’enfant" }).getByRole("link", { name: new RegExp(firstName(N.switchB)) }).click();
  await expect(page.getByRole("heading", { level: 1, name: N.switchB })).toBeVisible();
  plan.release();
  await page.waitForTimeout(1500);
  await expect(page).toHaveURL(new RegExp(`/app/aujourdhui\\?enfant=${b}`));
  await expect(page.getByRole("heading", { level: 1, name: N.switchB })).toBeVisible();
  await expect(page.getByRole("heading", { name: new RegExp(firstName(N.switchA)) })).toHaveCount(0);
  // No outcome of A's request is shown on B's page (Next's own route announcer is not app output).
  await expect(page.locator("main .notice-ochre, main .notice-danger")).toHaveCount(0);
  await expect(page.getByText(UNKNOWN)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Commencer la séance" })).toBeEnabled();
  expect([await count("learning_session", a), await count("learning_session", b)]).toEqual([1, 0]);

  // A drafted spontaneous note of A does not survive the switch to B.
  await page.goto(`/app/enfants/${a}/progression`);
  const draft = "Brouillon fictif de Gédéon à ne pas transporter";
  await fillSpontaneous(page, draft);
  await page.getByRole("navigation", { name: "Changer d’enfant" }).getByRole("link", { name: new RegExp(firstName(N.switchB)) }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Progression de ${N.switchB}` })).toBeVisible();
  await expect(page.locator("#noter").getByLabel("Note (facultative, privée)")).toHaveValue("");
  await expect(page.locator("#noter").getByLabel("Compétence observée")).toHaveValue("");
  expect(await count("observation", a)).toBe(0);
});

liveTest("observations: a 280-code-point astral note wraps; past period « comptée au » vs a later correction; read-only caregiver; guide route boundary", async ({ page, request, browser }) => {
  const { hid, ids, cookie } = await family(page, request, "learn.history", [{ name: N.history, level: "GS" }]);
  const [g] = ids as [string];
  const comp = (await fixtureQuery<{ id: string }>(
    "select c.id from competency c join curriculum_revision r on r.id = c.curriculum_revision_id and r.sealed where c.level = 'GS' and not c.language_guard and not c.context_guard order by c.source_position limit 1",
  ))[0]!.id;
  const astral = "\u{1F7E6}".repeat(280);
  registerPrivate(astral);
  const post = async (b: Record<string, unknown>) => {
    const r = await http("POST", obsPath(g), { cookie, headers: { "idempotency-key": randomUUID() }, json: { competencyId: comp, kind: "spontaneous", concept: "developing", comprehension: "not_observed", production: "not_observed", help: "prompted", evidenceScope: "home", ...b } });
    expect(r.status).toBe(201);
    return (JSON.parse(r.text) as { observationId: string }).observationId;
  };
  const target = await post({ observedOn: "2026-10-22", note: astral });
  await post({ observedOn: TODAY, concept: "not_yet_seen", supersedesObservationId: target });

  // Today's state: the 10-22 record is replaced (correction dated 10-23), not counted.
  await page.goto(`/app/enfants/${g}/progression`);
  // The corrected record is the one holding the note (the correction row names « 22 octobre » too).
  const targetRow = page.locator(".obs-row", { has: page.locator(".obs-note") });
  await expect(targetRow.getByText("Non comptée au 23 octobre 2026", { exact: true })).toBeVisible();
  await expect(targetRow.getByText("Remplacée par la correction du 23 octobre 2026 : conservée dans l’historique, non comptée au 23 octobre 2026.")).toBeVisible();
  await expect(targetRow).toHaveClass(/is-superseded/);
  await expect(page.locator(".obs-note").first()).toHaveText(`« ${astral} »`);
  await audit4(page, "learning-progress-astral-note", [".obs-note"]);

  // A past period ending 10-22: the same record IS counted then; the later correction is qualified, never « non comptée ».
  await page.goto(`/app/enfants/${g}/progression?au=2026-10-22`);
  const past = page.locator(".obs-row", { has: page.locator(".obs-note") });
  // (The correction itself, dated 10-23, is outside this period.)
  await expect(page.locator(".obs-row")).toHaveCount(1);
  await expect(past.getByText("Comptée au 22 octobre 2026", { exact: true })).toBeVisible();
  await expect(past.getByText("Corrigée plus tard (correction du 23 octobre 2026, après le 22 octobre 2026) : comptée au 22 octobre 2026 ; remplacée depuis, conservée dans l’historique.")).toBeVisible();
  await expect(past.getByText(/non comptée/)).toHaveCount(0);
  await expect(past).not.toHaveClass(/is-superseded/);

  // Read-only caregiver: everything readable, no action anywhere.
  const care = await guardedPage(browser);
  const careEmail = await verifiedAdult(care, care.request, "learn.reader");
  await fixtureCaregiverGrant(careEmail, hid, [{ childId: g, permission: "read" }]);
  await care.goto(`/app/enfants/${g}/progression`);
  await expect(care.getByRole("heading", { level: 1, name: `Progression de ${N.history}` })).toBeVisible();
  await expect(care.locator(".obs-row")).toHaveCount(2);
  await expect(care.getByRole("heading", { name: "Noter une observation spontanée" })).toHaveCount(0);
  await expect(care.getByRole("button", { name: "Corriger" })).toHaveCount(0);
  await care.goto(`/app/aujourdhui?enfant=${g}`);
  await expect(care.getByRole("link", { name: "Noter une observation spontanée" })).toHaveCount(0);
  await care.context().close();

  // Guide route boundary: impossible dates and levels are 404 (never a 500 nor a normalised date).
  for (const bad of ["GS/2026-13-01", "GS/2026-00-01", "GS/2026-02-30", "GS/0000-01-01", "XS/2026-10-22"]) {
    const r = await page.goto(`/app/enfants/${g}/lecon/${bad}`);
    expect(r?.status(), bad).toBe(404);
  }
  expect((await page.goto(`/app/enfants/${g}/lecon/GS/2026-10-22`))?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1, name: "[FICTIF] Rimes et voix de géant" })).toBeVisible();
  expect((await page.goto(`/app/enfants/${g}/lecon/GS/2026-01-01`))?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Cette leçon n’est pas publiée" })).toBeVisible();
  await expect(page.getByText("leçon prévue le 1er janvier 2026").or(page.getByText("leçon prévue le 1 janvier 2026"))).toBeVisible();
});

liveTest("a pending correction survives another form's save (same key, ONE correction); impossible instants in real answers: local history error, unknown save", async ({ page, request, guard, browser }) => {
  const { ids, cookie } = await family(page, request, "learn.pending", [{ name: N.pending, level: "PS" }]);
  const [k] = ids as [string];
  const comp = (await fixtureQuery<{ id: string }>(
    "select c.id from competency c join curriculum_revision r on r.id = c.curriculum_revision_id and r.sealed where c.level = 'PS' and not c.language_guard and not c.context_guard order by c.source_position limit 1",
  ))[0]!.id;
  const r = await http("POST", obsPath(k), { cookie, headers: { "idempotency-key": randomUUID() }, json: { competencyId: comp, kind: "spontaneous", observedOn: "2026-10-22", concept: "developing", comprehension: "not_observed", production: "not_observed", help: "prompted", evidenceScope: "home" } });
  expect(r.status).toBe(201);
  const target = (JSON.parse(r.text) as { observationId: string }).observationId;
  registerPrivate(target);

  // C4-PENDING-CORRECTION-COUNT-REMOUNT (Root's case): the correction is aborted BEFORE the server.
  await page.goto(`/app/enfants/${k}/progression`);
  await expect(page.locator(".obs-row")).toHaveCount(1);
  await page.locator(".obs-row").getByRole("button", { name: "Corriger" }).click();
  const fix = page.locator(".obs-row form");
  const fixNote = NOTE.neverReceived;
  registerPrivate(fixNote);
  await fix.getByLabel("La notion").selectOption({ label: "Pas encore vu" });
  await fix.getByLabel("Note (facultative, privée)").fill(fixNote);
  let plan = guard.plan(obsPath(k), "before", { method: "POST" });
  await fix.getByRole("button", { name: "Enregistrer la correction" }).click();
  expect(await plan.server).toBeNull();
  await expectLockedUnknown(page, fixNote, fix, "Enregistrer la correction");
  expect(await count("observation", k)).toBe(1);
  await fix.getByRole("button", { name: "Vérifier l’historique" }).click();
  await expect(page.locator(".obs-row").first()).toBeVisible();
  await expectLockedUnknown(page, fixNote, fix, "Enregistrer la correction");

  // Another form on the SAME page saves a real record: the history gains it IN PLACE.
  const other = NOTE.otherForm;
  await fillSpontaneous(page, other);
  await page.locator("#noter").getByRole("button", { name: "Enregistrer l’observation" }).click();
  await expect(page.locator("#noter").getByRole("status").filter({ hasText: "Observation enregistrée pour le 23 octobre 2026." })).toBeVisible();
  await expect(page.locator(".obs-row")).toHaveCount(2);
  expect(await count("observation", k)).toBe(2);
  // The unconfirmed correction is still there, locked, with exactly what was (not) sent.
  await expectLockedUnknown(page, fixNote, fix, "Enregistrer la correction");
  await expect(fix.getByLabel("La notion")).toHaveValue("not_yet_seen");
  await fix.getByRole("button", { name: "Renvoyer la même observation" }).click();
  // A confirmed correction closes its form (onSaved) and appears in the reloaded history.
  await expect(fix).toHaveCount(0);
  await expect(page.locator(".obs-row")).toHaveCount(3);
  await expect(page.locator(".obs-row").filter({ hasText: "Correction de l’observation du 22 octobre 2026" })).toHaveCount(1);
  expect(await count("observation", k)).toBe(3);
  expect(
    await fixtureQuery("select concept::text as concept, note from observation where child_id = $1 and supersedes_observation_id = $2", [k, target]),
  ).toEqual([{ concept: "not_yet_seen", note: fixNote }]);

  // C4-RUNTIME-INVALID-INSTANT: a REAL history read whose row carries an impossible instant is a LOCAL error, never the page's error boundary.
  // C4-E2E-READ-FAULT-ISOLATION (fix 04, Root's full run): the correction's onSaved reloads the rows AND
  // refreshes the page (refreshToken: a second in-place reload), so a GET of this path may still be in
  // flight or not yet sent here; a plan armed on THIS context could be taken by it (then cancelled by a
  // navigation), leaving the next document's read normal. The faulted read therefore runs in a FRESH
  // guarded context of the same signed-in owner (its own guard, which only ever sees its own requests),
  // while this page keeps an old-document history GET deliberately PENDING (held by a "late" plan).
  const held = guard.plan(obsPath(k), "late", { method: "GET" });
  const oldRead = page.evaluate((p) => fetch(p).then((r) => r.status), obsPath(k));
  // Observed (never swallowed: the assertion below awaits `oldRead` itself) so the finally can wait for it.
  const oldReadSettled = oldRead.then(
    () => undefined,
    () => undefined,
  );
  let view: Page | undefined;
  try {
    await held.fetched;
    view = await guardedPage(browser);
    await view.context().addCookies(await page.context().cookies());
    const viewGuard = guardOf(view.context());
    plan = viewGuard.plan(obsPath(k), "after-transform", { method: "GET", transform: breakInstant("recordedAt", "2026-13-01T10:00:00.000Z") });
    await view.goto(`/app/enfants/${k}/progression`);
    expect(await plan.server).toBe(200);
    // The fault reached the read of the document asserted on (fulfilled, not a cancelled request).
    expect(await plan.delivered).toBe(true);
    const history = view.locator("#observations");
    await expect(history.getByRole("alert").filter({ hasText: "L’historique des observations n’a pas pu être chargé" })).toBeVisible();
    await expect(view.getByText(BOUNDARY)).toHaveCount(0);
    await expect(view.getByRole("heading", { level: 1, name: `Progression de ${N.pending}` })).toBeVisible();
    await expect(view.locator("#noter").getByRole("button", { name: "Enregistrer l’observation" })).toBeEnabled();
    await expect(view.locator(".obs-row")).toHaveCount(0);
    // The previous document's GET was still pending all along; released now, it is delivered normally.
    held.release();
    expect(await held.delivered).toBe(true);
    expect(await oldRead).toBe(200);
    // Retry: an hour 25 is refused too; the next genuine read recovers every row.
    plan = viewGuard.plan(obsPath(k), "after-transform", { method: "GET", transform: breakInstant("recordedAt", "2026-10-27T25:00:00.000Z") });
    await history.getByRole("button", { name: "Réessayer" }).click();
    expect(await plan.server).toBe(200);
    expect(await plan.delivered).toBe(true);
    await expect(history.getByRole("alert").filter({ hasText: "L’historique des observations n’a pas pu être chargé" })).toBeVisible();
    await history.getByRole("button", { name: "Réessayer" }).click();
    await expect(view.locator(".obs-row")).toHaveCount(3);
    await expect(view.getByText("3 enregistrements dans l’historique complet de la période, tous affichés", { exact: false })).toBeVisible();

    // A committed save answered with an impossible instant (30 February) is UNKNOWN: same locked draft, the resend makes ONE record.
    const note = NOTE.impossibleInstant;
    await fillSpontaneous(view, note);
    plan = viewGuard.plan(obsPath(k), "after-transform", { method: "POST", transform: breakInstant("recordedAt", "2026-02-30T10:00:00.000Z") });
    await view.locator("#noter").getByRole("button", { name: "Enregistrer l’observation" }).click();
    expect(await plan.server).toBe(201);
    expect(await plan.delivered).toBe(true);
    await expectLockedUnknown(view, note);
    expect(await count("observation", k)).toBe(4);
    await view.locator("#noter").getByRole("button", { name: "Renvoyer la même observation" }).click();
    // The stored answer of the SAME key is replayed (with or without the semantic « aucun doublon » wording): still ONE record.
    await expect(view.locator("#noter").getByRole("status").filter({ hasText: "Observation enregistrée pour le 23 octobre 2026." })).toBeVisible();
    expect(await count("observation", k)).toBe(4);
    expect((await fixtureQuery<{ n: number }>("select count(*)::int as n from observation where child_id = $1 and note = $2", [k, note]))[0]!.n).toBe(1);
    expect(viewGuard.handlerFailures).toBe(0);
  } finally {
    // Even when an assertion above fails: the held old read is released and settles, the fresh context closes.
    held.release();
    await oldReadSettled;
    await view?.context().close();
  }
  expect(guard.handlerFailures).toBe(0);
});

liveTest("GS earlier full lesson with its OPTIONAL block passed: « terminée » says all REQUIRED activities, never all planned ones", async ({ page, request }) => {
  const { ids } = await family(page, request, "learn.optional", [{ name: N.optional, level: "GS" }]);
  const [g] = ids as [string];
  await page.goto(`/app/enfants/${g}/lecon/GS/2026-10-21`);
  await page.getByRole("button", { name: "Faire cette leçon aujourd’hui (23 octobre 2026)" }).click();
  await expect(page).toHaveURL(/\/seance\/[0-9a-f-]{36}/);
  for (const i of [1, 2, 3]) {
    await page.locator(`#activite-${i}`).getByRole("button", { name: "Marquer comme faite" }).click();
    await expect(page.getByRole("status").filter({ hasText: `Activité ${i} enregistrée comme faite.` })).toBeVisible();
  }
  // Before passing it, the optional block is not done and is still not an obstacle.
  await expect(page.locator("#close-note")).toHaveText("Toutes les activités obligatoires sont faites : la séance sera « terminée ». Le bloc facultatif non fait n’y fait pas obstacle et n’est pas compté comme fait.");
  await page.locator("#activite-4").getByRole("button", { name: "Passer ce bloc facultatif" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Bloc 4 passé." })).toBeVisible();
  await expect(page.locator("#activite-4").getByText("Passée")).toBeVisible();
  await expect(page.getByText(/activités prévues sont faites/)).toHaveCount(0);
  await page.getByLabel("Durée réelle (facultatif, en minutes)").fill("18");
  await page.getByRole("button", { name: "Terminer la séance" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Séance terminée." })).toBeVisible();
  await expect(page.locator(".eyebrow .pill")).toHaveText("Terminée");
  const sid = (await fixtureQuery<{ id: string; s: string; m: number }>("select id::text as id, status as s, self_reported_minutes as m from learning_session where child_id = $1", [g]))[0]!;
  registerPrivate(sid.id);
  expect([sid.s, sid.m]).toEqual(["completed", 18]);
  expect([await doneCount(sid.id, 1), await doneCount(sid.id, 2), await doneCount(sid.id, 3), await doneCount(sid.id, 4)]).toEqual([1, 1, 1, 0]);

  await page.goto(`/app/enfants/${g}/progression`);
  const stat = (label: string) => page.locator(".stat").filter({ has: page.locator(".lab").getByText(label, { exact: true }) });
  await expect(stat("Séances terminées").locator(".num")).toHaveText("1");
  await expect(stat("Séances terminées").locator(".sub")).toHaveText("toutes les activités obligatoires faites");
  await expect(stat("Activités faites").locator(".num")).toHaveText("3");
  await expect(stat("Temps déclaré (facultatif)").locator(".num")).toHaveText("18 min");
  await expect(page.getByText(/activités prévues faites/)).toHaveCount(0);
  expect(await count("observation", g)).toBe(0);
});

liveTest("a recorded catch-up block keeps its PINNED source activity after the source lesson's publication moves (runs last)", async ({ page, request }) => {
  const { ids, cookie } = await family(page, request, "learn.catchup", [{ name: N.catchup, level: "GS" }]);
  const [g] = ids as [string];
  // A catch-up block lives in TODAY's lesson (LATE_START §2 rule 4c): the GS day 2026-10-22.
  const DAY = "2026-10-22";
  await setLearningClock(e2eFixtureUrl(), DAY);
  try {
    // Today's 10-22 lesson, its slot 1 replaced by activity 1 of the earlier 10-20 lesson.
    const s = await http("POST", sessionsPath(g), { cookie, headers: { "idempotency-key": randomUUID() }, json: { plannedLesson: { level: "GS", date: DAY }, actualDate: DAY } });
    expect(s.status).toBe(201);
    const sid = (JSON.parse(s.text) as { sessionId: string }).sessionId;
    const e = await http("POST", `/api/v1/sessions/${sid}/events`, {
      cookie,
      headers: { "idempotency-key": randomUUID() },
      json: { kind: "activity_done", activityIndex: 1, actualDate: DAY, catchUp: { plannedLesson: { level: "GS", date: "2026-10-20" }, activityIndex: 1 } },
    });
    expect(e.status, `catch-up event: ${e.code ?? "no code"}`).toBe(201);
    // A newer 10-20 revision renames that activity: the current publication moves.
    const source = FICTIONAL_LESSONS.find((l) => l.level === "GS" && l.date === "2026-10-20")!;
    const renamed: LessonContent = structuredClone(source);
    renamed.title = `${source.title} (révisée)`;
    renamed.activities[0]!.title = "Titre révisé après coup";
    await seedFictionalLessons(e2eFixtureUrl(), { lessons: [renamed] });
    await page.goto(`/app/enfants/${g}/seance/${sid}`);
    const slot = page.locator("#activite-1");
    await expect(slot.getByRole("heading", { name: "1. Le panier des rimes" })).toBeVisible();
    await expect(slot.getByText("Activité prévue remplacée le 22 octobre 2026 par un bloc de rattrapage")).toBeVisible();
    await expect(slot.getByText("Activité réellement faite le 22 octobre 2026 :")).toBeVisible();
    await expect(slot.getByText("activité 1 « Qu’a fait l’autre ? » de la leçon prévue le 20 octobre 2026 (Grande Section).", { exact: false })).toBeVisible();
    await expect(page.getByText("Titre révisé après coup")).toHaveCount(0);
    await expect(slot.getByText(/^Faite le/)).toHaveCount(0);
    await slot.getByText("Guide de l’activité faite").click();
    await audit4(page, "learning-session-catchup");
  } finally {
    // Every fictional lesson current again, and the spec's date back, for anything that runs later.
    await seedFictionalLessons(e2eFixtureUrl());
    await setLearningClock(e2eFixtureUrl(), TODAY);
  }
});
