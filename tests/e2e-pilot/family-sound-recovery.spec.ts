/**
 * TEKA-V2-P07D (TD-29, owner order 07-D §6 and §9.4): the child player when the instruction's sound download is
 * interrupted or stalls, in a real browser against the built application (family suite, run-e2e.sh):
 *   1. an aborted download is retried by the player itself and plays (no adult action); the answer is then judged;
 *   2. a download that always fails, then one that stalls (the request never answers): after the bounded retries the
 *      accompanying adult sees the written instruction, the answers are inert, NOTHING is sent or judged, « Passer sans
 *      évaluer » stores the activity without a result; « Réessayer le son » recovers once the network is back; the
 *      rest of the lesson plays normally to « Séance terminée ».
 * Requests are cut with page.route (abort / never answered) for the instruction clip only; everything else is served.
 * Screenshots (desktop 1280 px and phone 390 px) of the no-sound state go to TEKA_QA_SHOTS when set (outside the repo),
 * named with TEKA_QA_SHOT_LABEL (e.g. before / after).
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-explicit-any -- served API JSON is walked structurally */
import path from "node:path";
import { expect, test, type Page, type Route } from "@playwright/test";
import { COPY } from "../../src/components/v2/pilot/copy";
import { attemptProgress, cloneDbUrl } from "./support/clone-db";
import { context, familyFixture, signIn, type Grade, type StorageState } from "./support/family-env";
import { answer, apiGet, playToEnd, type ServedLesson, type Snapshot } from "./support/play";

const FX = familyFixture();
const V2 = process.env.TEKA_QA_V2_ORIGIN!;
const DAY = process.env.TEKA_QA_DAY!;
const SHOTS = process.env.TEKA_QA_SHOTS ?? "";
const SHOT_LABEL = process.env.TEKA_QA_SHOT_LABEL ?? "run";
let owner: StorageState | undefined;

type Lesson = { childId: string; base: string; editionId: string; content: ServedLesson; prompts: string[] };

/** Exact-URL matcher (a string pattern would be a glob; the media URL has a query). Reuse the same function to unroute. */
const exact = (href: string) => (u: URL) => u.href === href;

const isPost = (base: string) => (r: { request(): { method(): string }; url(): string }) => r.request().method() === "POST" && new URL(r.url()).pathname === base;

/** A grade whose day lesson starts with a listen_and_choose then another judged activity, with distinct instruction clips. */
async function pickLesson(page: Page): Promise<Lesson | null> {
  for (const g of ["PS", "MS", "GS"] as Grade[]) {
    const childId = FX.children.find((k) => k.grade === g)!.id;
    const base = `/api/v2/pilot/children/${childId}`;
    const view = (await apiGet(page, base)).body;
    const plan = view?.plans?.[0];
    if (!plan) continue;
    const s = (await apiGet(page, `${base}?lessonVersionId=${plan.lessonVersionId}`)).body.session;
    const acts = s.lesson.content.activities as any[];
    const prompts = acts.map((a) => s.media.audio[`${a.promptAudio.mediaId}@${a.promptAudio.version}`]?.src as string | undefined);
    if (acts.length < 2 || acts[0].kind !== "listen_and_choose" || acts[1].kind === "guided_practice" || !prompts[0] || !prompts[1] || prompts[0] === prompts[1]) continue;
    return { childId, base, editionId: plan.lessonVersionId, content: s.lesson.content, prompts: prompts.map((p) => new URL(p!, V2).href) };
  }
  return null;
}

/** The lesson open on its first introduction (an earlier run is finished first, then replayed). */
async function freshRun(page: Page, l: Lesson): Promise<Snapshot> {
  await page.goto(`/app/pilote/${l.childId}`);
  const open = async () => {
    const [res] = await Promise.all([page.waitForResponse(isPost(l.base)), page.locator("button.play-btn").click()]);
    expect(res.ok()).toBe(true);
    return (await res.json()).session.snapshot as Snapshot;
  };
  let snap = await open();
  if (!(snap.stage === "intro" && snap.activityIndex === 0)) {
    await playToEnd(page, l.content, snap);
    await page.goto(`/app/pilote/${l.childId}`);
    snap = await open();
    expect(snap.stage === "intro" && snap.activityIndex === 0, "replay starts at the beginning").toBe(true);
  }
  return snap;
}

async function writeJson(page: Page, base: string, click: () => Promise<void>): Promise<any> {
  const [res] = await Promise.all([page.waitForResponse(isPost(base), { timeout: 30_000 }), click()]);
  expect(res.ok(), `pilot write ${res.status()}`).toBe(true);
  return res.json();
}

/** The instruction plays by itself after « C'est parti » (the tap is the gesture); a browser that still refuses gets a tap on « Réécouter ». */
async function startPractice(page: Page, l: Lesson): Promise<Snapshot> {
  const body = await writeJson(page, l.base, () => page.locator("button.btn--start").click());
  expect(body.outcome.snapshot.stage).toBe("practice");
  const replay = page.locator("button.ctl--replay");
  await expect(replay).toHaveAttribute("data-audio-status", /^(loading|playing|blocked|error|idle)$/);
  if ((await replay.getAttribute("data-audio-status")) === "blocked") await replay.click();
  return body.outcome.snapshot as Snapshot;
}

async function shoot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  await page.screenshot({ path: path.join(SHOTS, `${SHOT_LABEL}-${name}-desktop.png`), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(SHOTS, `${SHOT_LABEL}-${name}-phone.png`), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 800 });
}

test.describe(`instruction sound: recovery, written fallback, not assessed — fixture day ${DAY} (TEKA-V2-P07D)`, () => {
  test.beforeEach(async ({ browser }) => {
    if (!owner) {
      const { ctx, page } = await context(browser, V2);
      await signIn(page, FX.email, FX.password);
      owner = await ctx.storageState();
      await ctx.close();
    }
  });

  test("an interrupted instruction download is retried by the player and plays; the answer is then judged normally", async ({ browser }) => {
    const { ctx, page, errors } = await context(browser, V2, owner);
    await page.goto("/app/pilote");
    const l = await pickLesson(page);
    test.skip(l === null, `no lesson on ${DAY} starting with listen_and_choose + a judged activity`);
    await freshRun(page, l!);
    let requests = 0;
    const cut = exact(l!.prompts[0]!);
    await page.route(cut, (r) => {
      requests += 1;
      return requests <= 2 ? r.abort("connectionreset") : r.continue();
    });
    const served = page.waitForResponse((r) => r.url() === l!.prompts[0] && [200, 206].includes(r.status()), { timeout: 30_000 });
    await startPractice(page, l!);
    await expect.poll(() => requests, { message: "the player reloads the aborted clip by itself", timeout: 20_000 }).toBeGreaterThanOrEqual(3);
    await served;
    await expect.poll(() => page.locator("button.ctl--replay").getAttribute("data-audio-status"), { timeout: 15_000 }).toMatch(/^(playing|idle)$/);
    await expect(page.locator("[data-adult-fallback]")).toHaveCount(0);
    await expect(page.locator("[data-audio-unavailable]")).toHaveCount(0);
    const res = await answer(page, l!.content.activities[0]!);
    expect((await res.json()).outcome.snapshot.lastResult, "heard: the answer is judged").toBe("correct");
    await page.unroute(cut);
    expect(errors).toEqual([]);
    await ctx.close();
  });

  test("the instruction never plays (aborted, then stalled): written instruction for the adult, answers inert, nothing judged; « Passer sans évaluer » / « Réessayer le son »", async ({ browser }) => {
    const { ctx, page, errors } = await context(browser, V2, owner);
    await page.goto("/app/pilote");
    const l = await pickLesson(page);
    test.skip(l === null, `no lesson on ${DAY} starting with listen_and_choose + a judged activity`);
    const [a0, a1] = l!.content.activities as any[];
    await freshRun(page, l!);
    const posts: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && new URL(r.url()).pathname === l!.base) posts.push(r.postData() ?? "");
    });

    // Activity 1: every download of the instruction is refused.
    const refused = exact(l!.prompts[0]!);
    await page.route(refused, (r) => r.abort("connectionreset"));
    await startPractice(page, l!);
    await expect(page.locator('.screen--player[data-silent="true"]')).toBeVisible({ timeout: 30_000 });
    await shoot(page, "instruction-unavailable");
    const fallback = page.locator("[data-adult-fallback]");
    await expect.soft(fallback, "the adult's written instruction").toBeVisible({ timeout: 10_000 });
    await expect.soft(fallback.locator("blockquote")).toHaveText(a0.promptFr);
    await expect.soft(fallback).toContainText(COPY.notAssessedNote);
    // The child taps an answer anyway: nothing may be sent, so nothing can be judged.
    const choice = page.locator(".step--choice button.option").filter({ hasText: a0.params.choices.find((c: any) => c.key === a0.params.correctKey).labelFr });
    const before = posts.length;
    await choice.click({ force: true });
    const sent = await page.waitForResponse(isPost(l!.base), { timeout: 3_000 }).then(
      () => true,
      () => false,
    );
    expect(sent, "no answer is sent while the instruction is unheard").toBe(false);
    expect(posts.length).toBe(before);
    const stored = (await apiGet(page, `${l!.base}?lessonVersionId=${l!.editionId}`)).body.session.snapshot;
    expect([stored.activityIndex, stored.stage, stored.lastResult]).toEqual([0, "practice", null]);
    await expect(page.locator(".step--choice [data-answers-locked]")).toHaveCount(1);
    // « Passer sans évaluer »: the next introduction, no result stored.
    const skipped = await writeJson(page, l!.base, () => page.getByRole("button", { name: COPY.skipNotAssessed }).click());
    expect(skipped.outcome.status).toBe("applied");
    expect(skipped.outcome.snapshot).toMatchObject({ activityIndex: 1, stage: "intro", lastResult: null, transition: "skip" });
    expect(posts.some((p) => p.includes('"type":"answer"') && p.includes(`"activityKey":"${a0.key}"`)), "no answer of the unheard activity was ever sent").toBe(false);
    if (cloneDbUrl()) expect((await attemptProgress(l!.childId, l!.editionId))?.progress).toMatchObject({ notAssessed: [a0.key] });
    await page.unroute(refused);

    // Activity 2: the download stalls (never answered) — detected by the watchdog, no endless spinner.
    const held: Route[] = [];
    const stalled = exact(l!.prompts[1]!);
    await page.route(stalled, (r) => {
      held.push(r);
    });
    await startPractice(page, l!);
    await expect(fallback.locator("blockquote")).toHaveText(a1.promptFr, { timeout: 40_000 });
    expect(held.length, "the stalled clip was requested again by the player").toBeGreaterThanOrEqual(2);
    // Network back: « Réessayer le son » plays it; the answers come back and are judged.
    await page.unroute(stalled);
    for (const r of held) await r.abort().catch(() => undefined);
    await page.getByRole("button", { name: COPY.retrySound }).click();
    await expect(page.locator("[data-audio-unavailable]")).toHaveCount(0, { timeout: 20_000 });
    const res = await answer(page, a1);
    const judged = await res.json();
    expect(judged.outcome.snapshot.lastResult, "heard again: judged").toBe("correct");

    // The rest of the lesson plays normally; the parent note marks the activity that was not assessed.
    await playToEnd(page, l!.content, judged.outcome.snapshot);
    await expect(page.getByText(`(${COPY.notAssessedMark})`)).toHaveCount(1);
    if (cloneDbUrl()) {
      const truth = await attemptProgress(l!.childId, l!.editionId);
      expect(truth?.state).toBe("completed");
      expect(truth?.summary).toMatchObject({ activitiesCompleted: l!.content.activities.length - 1, activitiesNotAssessed: 1 });
    }
    // 07-D review MAJOR-1: one activity was assessed, so the day's plan reads « Terminée, dont 1 non évaluée » (latest run).
    await page.goto(`/app/pilote/${l!.childId}`);
    await expect.poll(() => page.getByText("Terminée, dont 1 non évaluée").count(), { timeout: 15_000 }).toBeGreaterThan(0);
    await shoot(page, "plan-not-assessed");
    expect(errors).toEqual([]);
    await ctx.close();
  });

  test("a normal lesson still plays end to end with the recovery in place (no route cut)", async ({ browser }) => {
    const { ctx, page, errors } = await context(browser, V2, owner);
    await page.goto("/app/pilote");
    const l = await pickLesson(page);
    test.skip(l === null, `no lesson on ${DAY} starting with listen_and_choose + a judged activity`);
    const snap = await freshRun(page, l!);
    const solved = await playToEnd(page, l!.content, snap);
    expect(solved).toBe(l!.content.activities.length);
    await expect(page.locator("[data-adult-fallback]")).toHaveCount(0);
    expect(errors).toEqual([]);
    await ctx.close();
  });
});
