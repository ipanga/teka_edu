/**
 * TEKA-V2-P07D (§9.3, owner order 07-D): resuming a lesson whose edition was corrected after the child started it — the
 * browser fixture the 07-B.1/07-C family suite lacked (its « corrected lesson » test skips: « precondition absent in this
 * clone »). Semantics (07-B.1 TD-3, migration 0028; integration twin: tests/integration/v2-pilot-family.test.ts
 * « superseded editions »):
 *   - closed policy: the unfinished run on the superseded edition is NOT offered « Reprendre »; the garden offers the
 *     corrected edition with « Jouer », which starts from the beginning and ends the old run as-is;
 *   - resume_allowed policy: the unfinished run on the superseded edition is offered « Reprendre » and can be finished.
 * Deterministic fixture, built here on the disposable clone of each run-e2e.sh invocation: the child starts the day's
 * lesson through the UI (fixture day = TEKA_QA_DAY, the existing mechanism), leaves it unfinished, then a correction is
 * published by SQL exactly as the integration fixture does (support/clone-db.ts, TEKA_QA_DB_URL set by run-e2e.sh).
 * Runs after family-regression.spec.ts (file order); it changes the visible edition of MS and GS on TEKA_QA_DAY.
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-explicit-any -- served API JSON is checked structurally by the assertions */
import { expect, test, type Page } from "@playwright/test";
import { COPY } from "../../src/components/v2/pilot/copy";
import { FAMILY_COPY as C } from "../../src/components/v2/pilot-family/copy";
import { attemptState, cloneDbUrl, publishCorrection } from "./support/clone-db";
import { context, familyFixture, signIn, type Grade, type StorageState } from "./support/family-env";
import { apiGet, apiSend, playToEnd, type ServedLesson, type Snapshot } from "./support/play";

const FX = familyFixture();
const V2 = process.env.TEKA_QA_V2_ORIGIN!;
const DAY = process.env.TEKA_QA_DAY!;
const kid = (g: Grade) => FX.children.find((k) => k.grade === g)!;
let owner: StorageState | undefined;

async function postOf(page: Page, base: string, click: () => Promise<void>): Promise<{ status: number; body: any }> {
  const [res] = await Promise.all([page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === base, { timeout: 30_000 }), click()]);
  return { status: res.status(), body: await res.json().catch(() => null) };
}

/** The day's lesson of `childId` left UNFINISHED at the first activity's practice (an earlier run is finished, then replayed). */
async function leaveUnfinished(page: Page, childId: string): Promise<{ editionId: string; version: number; title: string; content: ServedLesson }> {
  const base = `/api/v2/pilot/children/${childId}`;
  const view = (await apiGet(page, base)).body;
  test.skip((view?.plans?.length ?? 0) === 0, `${DAY} has no lesson`);
  const plan = view.plans[0];
  const session = (await apiGet(page, `${base}?lessonVersionId=${plan.lessonVersionId}`)).body.session;
  const content = session.lesson.content as ServedLesson;
  await page.goto(`/app/pilote/${childId}`);
  const open = async () => {
    const r = await postOf(page, base, () => page.locator("button.play-btn").click());
    expect([200, 201]).toContain(r.status);
    return r.body.session.snapshot as Snapshot;
  };
  let snap = await open();
  if (!(snap.stage === "intro" && snap.activityIndex === 0)) {
    await playToEnd(page, content, snap);
    await page.goto(`/app/pilote/${childId}`);
    snap = await open();
    expect(snap.stage === "intro" && snap.activityIndex === 0, "a fresh run starts at the beginning").toBe(true);
  }
  const started = await postOf(page, base, () => page.locator("button.btn--start").click());
  expect(started.body.outcome.snapshot.stage).toBe("practice");
  const player = page.getByRole("region", { name: COPY.playerRegion });
  await player.getByRole("button", { name: COPY.pauseTitle, exact: true }).click();
  await player.getByRole("dialog", { name: COPY.pauseTitle }).getByRole("button", { name: COPY.quit, exact: true }).click();
  await expect(page.locator("button.play-btn")).toHaveAccessibleName(C.playName(C.resume, content.titleFr));
  return { editionId: plan.lessonVersionId, version: session.lesson.version, title: content.titleFr, content };
}

test.describe(`resume after a correction, fixture day ${DAY} (TEKA-V2-P07D §9.3)`, () => {
  test.beforeEach(async ({ browser }) => {
    test.skip(cloneDbUrl() === null, "TEKA_QA_DB_URL is not set (run-e2e.sh sets it to the disposable clone)");
    if (!owner) {
      const { ctx, page } = await context(browser, V2);
      await signIn(page, FX.email, FX.password);
      owner = await ctx.storageState();
      await ctx.close();
    }
  });

  test("closed correction: the unfinished run on the superseded edition is not offered « Reprendre »; « Jouer » starts the corrected edition from the start and ends the old run as-is", async ({ browser }) => {
    const { ctx, page, errors } = await context(browser, V2, owner);
    const k = kid("MS");
    const base = `/api/v2/pilot/children/${k.id}`;
    const old = await leaveUnfinished(page, k.id);
    expect(await attemptState(k.id, old.editionId)).toEqual({ state: "in_progress", cursor: 0 });

    const corrected = await publishCorrection(old.editionId, "closed", " (corrigé)");
    const title = `${old.title} (corrigé)`;

    // The garden: the corrected edition, never « Reprendre » of the closed run.
    await page.goto(`/app/pilote/${k.id}`);
    await expect(page.locator(".hero__next")).toHaveText(title);
    await expect(page.locator("button.play-btn")).toHaveAccessibleName(C.playName(C.play, title));
    const view = (await apiGet(page, base)).body;
    expect(view.plans.map((p: any) => [p.lessonVersionId, p.run])).toEqual([[corrected, null]]);
    // The closed edition cannot be reopened.
    const reopen = await apiSend(page, "POST", base, { type: "open", lessonVersionId: old.editionId });
    expect(`${reopen.status} ${reopen.code}`).toBe("404 not_found");

    // « Jouer »: a new run of the corrected version from its first introduction; the old run ended as-is.
    const opened = await postOf(page, base, () => page.locator("button.play-btn").click());
    expect(opened.status).toBe(201);
    const snap = opened.body.session.snapshot as Snapshot;
    expect([snap.stage, snap.activityIndex, snap.lessonVersion]).toEqual(["intro", 0, old.version + 1]);
    expect(await attemptState(k.id, old.editionId)).toEqual({ state: "ended", cursor: 0 });
    const history = (await apiGet(page, `${base}?lessonVersionId=${old.editionId}`)).body.session.history;
    expect(history[0]).toMatchObject({ stage: "practice", completedAt: null });

    const solved = await playToEnd(page, old.content, snap);
    expect(solved).toBe(old.content.activities.length);
    expect((await apiGet(page, base)).body.plans[0].run.stage, "the corrected run is recorded complete").toBe("complete");
    expect(errors).toEqual([]);
    await ctx.close();
  });

  test("resume_allowed correction: the unfinished run on the superseded edition is offered « Reprendre », resumes where it stopped and finishes", async ({ browser }) => {
    const { ctx, page, errors } = await context(browser, V2, owner);
    const k = kid("GS");
    const base = `/api/v2/pilot/children/${k.id}`;
    const old = await leaveUnfinished(page, k.id);
    await publishCorrection(old.editionId, "resume_allowed", " (révisé)");

    await page.goto(`/app/pilote/${k.id}`);
    await expect(page.locator(".hero__next")).toHaveText(old.title);
    await expect(page.locator("button.play-btn")).toHaveAccessibleName(C.playName(C.resume, old.title));
    expect((await apiGet(page, base)).body.plans[0]).toMatchObject({ lessonVersionId: old.editionId, run: { stage: "practice", activityIndex: 0 } });

    const opened = await postOf(page, base, () => page.locator("button.play-btn").click());
    expect(opened.status).toBe(200);
    const snap = opened.body.session.snapshot as Snapshot;
    expect([snap.stage, snap.activityIndex, snap.lessonVersion]).toEqual(["practice", 0, old.version]);
    await playToEnd(page, old.content, snap);
    expect(await attemptState(k.id, old.editionId)).toEqual({ state: "completed", cursor: old.content.activities.length });
    expect(errors).toEqual([]);
    await ctx.close();
  });
});
