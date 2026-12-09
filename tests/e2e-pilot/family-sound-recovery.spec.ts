/**
 * TEKA-V2-P07D (TD-29, owner order 07-D §6 and §9.4): the child player when the instruction's sound download is
 * interrupted or stalls, in a real browser against the built application (family suite, run-e2e.sh):
 *   1. an aborted download is retried by the player itself and plays (no adult action); the answer is then judged;
 *   2. a download that always fails, then one that stalls (the request never answers): after the bounded retries the
 *      accompanying adult sees the written instruction, the answers are inert, NOTHING is sent or judged, « Passer sans
 *      évaluer » stores the activity without a result; « Réessayer le son » recovers once the network is back; the
 *      rest of the lesson plays normally to « Séance terminée ».
 * TEKA-V2-P07D.1 (owner order 07-D.1 §3): only AUDIO-DEPENDENT activities (assessment.ts) are locked; their answers open
 * once the instruction has been heard to its end. Added cases: a VOLUNTARY MUTE gives the same fallback (nothing judged,
 * « Passer sans évaluer »), a reload asks to listen again, a VISUAL activity without its sound stays judged with the
 * written instruction for the adult. The skip is stored as a 0031 side row (progress keeps the 07-C shape, TD-32) and
 * the plan reports assessed / not assessed separately.
 * Requests are cut with page.route (abort / never answered) for the instruction clip only; everything else is served.
 * Screenshots (desktop 1280 px and phone 390 px) of the no-sound state go to TEKA_QA_SHOTS when set (outside the repo),
 * named with TEKA_QA_SHOT_LABEL (e.g. before / after).
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-explicit-any -- served API JSON is walked structurally */
import path from "node:path";
import { expect, test, type Page, type Route } from "@playwright/test";
import { pilotAssessmentClass } from "../../src/components/v2/pilot/assessment";
import { COPY } from "../../src/components/v2/pilot/copy";
import { assessmentFr, FAMILY_COPY } from "../../src/components/v2/pilot-family/copy";
import { attemptProgress, cloneDbUrl, notAssessedRows } from "./support/clone-db";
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

/**
 * A grade whose day lesson starts with two AUDIO-DEPENDENT judged activities with distinct instruction clips
 * (07-D.1: only those are locked without their sound); `visual`: one whose lesson has a VISUAL judged activity instead.
 */
async function pickLesson(page: Page, want: "audio" | "visual" = "audio"): Promise<(Lesson & { visualIndex: number }) | null> {
  for (const g of ["PS", "MS", "GS"] as Grade[]) {
    const childId = FX.children.find((k) => k.grade === g)!.id;
    const base = `/api/v2/pilot/children/${childId}`;
    const view = (await apiGet(page, base)).body;
    const plan = view?.plans?.[0];
    if (!plan) continue;
    const s = (await apiGet(page, `${base}?lessonVersionId=${plan.lessonVersionId}`)).body.session;
    const acts = s.lesson.content.activities as any[];
    const prompts = acts.map((a) => s.media.audio[`${a.promptAudio.mediaId}@${a.promptAudio.version}`]?.src as string | undefined);
    const abs = prompts.map((p) => (p ? new URL(p, V2).href : ""));
    if (want === "visual") {
      const visualIndex = acts.findIndex((a) => pilotAssessmentClass(a) === "visual");
      if (visualIndex >= 0 && abs[visualIndex]) return { childId, base, editionId: plan.lessonVersionId, content: s.lesson.content, prompts: abs, visualIndex };
      continue;
    }
    if (acts.length < 2 || acts[0].kind !== "listen_and_choose" || pilotAssessmentClass(acts[0]) !== "audio_dependent" || pilotAssessmentClass(acts[1]) !== "audio_dependent") continue;
    if (!prompts[0] || !prompts[1] || prompts[0] === prompts[1]) continue;
    return { childId, base, editionId: plan.lessonVersionId, content: s.lesson.content, prompts: abs, visualIndex: -1 };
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
      return requests <= 2 ? r.abort("connectionreset") : r.fallback();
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
    if (cloneDbUrl()) {
      // 07-D.1 (TD-32): progress keeps the 07-C shape; the fact is one 0031 side row.
      const p = (await attemptProgress(l!.childId, l!.editionId))?.progress as any;
      expect(p).not.toHaveProperty("notAssessed");
      expect(p?.snapshot?.transition).toBe("advance");
      expect(await notAssessedRows(l!.childId, l!.editionId)).toEqual([{ activity_index: 0, activity_key: a0.key, reason: "audio_unavailable" }]);
    }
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
    // 07-D.1 §3: the end screen and the day's plan report assessed and not assessed separately (latest run).
    const judgedCount = (l!.content.activities as any[]).filter((a) => a.kind !== "guided_practice").length;
    await expect(page.locator("[data-assessment-counts]")).toHaveText(COPY.completeAssessed(judgedCount - 1, 1));
    await page.goto(`/app/pilote/${l!.childId}`);
    const planText = `${FAMILY_COPY.runComplete}\u202f: ${assessmentFr(judgedCount - 1, 1)}`;
    await expect.poll(() => page.getByText(planText).count(), { timeout: 15_000 }).toBeGreaterThan(0);
    await shoot(page, "plan-not-assessed");
    expect(errors).toEqual([]);
    await ctx.close();
  });

  test("07-D.1: a VOLUNTARY MUTE on an audio-dependent activity gives the same fallback (nothing judged, skip offered); « Remettre le son » then judges", async ({ browser }) => {
    const { ctx, page, errors } = await context(browser, V2, owner);
    await page.goto("/app/pilote");
    const l = await pickLesson(page);
    test.skip(l === null, `no lesson on ${DAY} starting with two audio-dependent activities`);
    const a0 = l!.content.activities[0] as any;
    await freshRun(page, l!);
    await startPractice(page, l!);
    await page.locator("button.ctl--mute").click();
    await expect(page.locator('.screen--player[data-audio-unavailable="true"]')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(COPY.soundMutedListening)).toBeVisible();
    await expect(page.locator("[data-adult-fallback] blockquote")).toHaveText(a0.promptFr);
    await expect(page.getByRole("button", { name: COPY.skipNotAssessed })).toBeVisible();
    await expect(page.locator(".step--choice [data-answers-locked]")).toHaveCount(1);
    await shoot(page, "muted-audio-dependent");
    const posts: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && new URL(r.url()).pathname === l!.base) posts.push(r.postData() ?? "");
    });
    await page.locator(".step--choice button.option").first().click({ force: true });
    await page.waitForTimeout(1_000);
    expect(posts, "nothing is sent while muted").toEqual([]);
    await page.getByRole("button", { name: COPY.restoreSound }).click();
    const res = await answer(page, a0);
    expect((await res.json()).outcome.snapshot.lastResult, "heard after restoring the sound: judged").toBe("correct");
    expect(errors).toEqual([]);
    await ctx.close();
  });

  test("07-D.1: after a reload the instruction must be heard again (« Écouter la consigne »), then the answer is judged", async ({ browser }) => {
    const { ctx, page, errors } = await context(browser, V2, owner);
    await page.goto("/app/pilote");
    const l = await pickLesson(page);
    test.skip(l === null, `no lesson on ${DAY} starting with two audio-dependent activities`);
    const a0 = l!.content.activities[0] as any;
    await freshRun(page, l!);
    await startPractice(page, l!);
    await page.reload();
    await expect(page.locator(".step--choice [data-answers-locked]")).toHaveCount(1, { timeout: 15_000 });
    await shoot(page, "reload-listen-first");
    const res = await answer(page, a0); // taps « Écouter la consigne » when asked, waits for the end of the clip
    expect((await res.json()).outcome.snapshot.lastResult).toBe("correct");
    expect(errors).toEqual([]);
    await ctx.close();
  });

  test("07-D.1: a VISUAL activity whose instruction sound fails stays judged; the adult gets the written instruction, no skip", async ({ browser }) => {
    const { ctx, page, errors } = await context(browser, V2, owner);
    await page.goto("/app/pilote");
    const l = await pickLesson(page, "visual");
    test.skip(l === null, `no lesson on ${DAY} with a visual judged activity`);
    const acts = l!.content.activities as any[];
    let snap = await freshRun(page, l!);
    // Play up to the visual activity's introduction (earlier activities answered normally).
    for (let turn = 0; !(snap.activityIndex === l!.visualIndex && snap.stage === "intro"); turn += 1) {
      expect(turn).toBeLessThan(60);
      const body =
        snap.stage === "intro"
          ? await writeJson(page, l!.base, () => page.locator("button.btn--start").click())
          : snap.stage === "practice"
            ? await (await answer(page, acts[snap.activityIndex])).json()
            : await writeJson(page, l!.base, () => page.locator("footer.player-foot").getByRole("button", { name: /^(Continuer|Terminer)$/ }).click());
      snap = body.outcome.snapshot;
    }
    const cut = exact(l!.prompts[l!.visualIndex]!);
    await page.route(cut, (r) => r.abort("connectionreset"));
    await startPractice(page, l!);
    await expect(page.locator("[data-adult-fallback] blockquote")).toHaveText(acts[l!.visualIndex].promptFr, { timeout: 40_000 });
    await expect(page.getByText(COPY.visualAdultNote)).toBeVisible();
    await expect(page.getByRole("button", { name: COPY.skipNotAssessed })).toHaveCount(0);
    await expect(page.locator(".step--choice [data-answers-locked]")).toHaveCount(0);
    await shoot(page, "visual-no-sound");
    const res = await answer(page, acts[l!.visualIndex]);
    expect((await res.json()).outcome.snapshot.lastResult, "visual: judged without its sound").toBe("correct");
    await page.unroute(cut);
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
