/**
 * TEKA-V2-P07B.1: shared lesson driver of the family regression spec (answers every activity kind correctly from the
 * SERVED lesson content). Same driver as docs/v2-phase07b1/qa/tools/play-day.cjs and docs/v2-phase04/tools/
 * probe-batch-day.cjs (7 kinds: listen_and_choose, compare_quantities, match_equal_sets, sort_by_group, order_sequence,
 * build_collection, guided_practice). No timing: every wait is a web-first wait or a response predicate.
 */
import { expect, type Locator, type Page, type Response } from "@playwright/test";

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return -- served lesson JSON is walked structurally */
type Activity = { key: string; kind: string; params: any };
export type ServedLesson = { titleFr: string; activities: Activity[] };
export type Snapshot = { stage: "intro" | "practice" | "solved" | "complete"; activityIndex: number; lessonVersion: number; lastResult?: string };

const LESSON_UPDATED = "Oka a préparé une nouvelle version de ce jeu. Reviens au jardin pour la commencer.";

function named(text: string): RegExp {
  return new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s*")}$`);
}

/** GET of a same-origin JSON API from the page (cookies of the context); status + body. */
export async function apiGet<T = any>(page: Page, url: string): Promise<{ status: number; body: T | null }> {
  if (page.url() === "about:blank") await page.goto("/app/pilote"); // relative fetches need the app's origin
  return page.evaluate(async (u) => {
    const res = await fetch(u, { cache: "no-store", credentials: "same-origin", headers: { Accept: "application/json" } });
    return { status: res.status, body: res.ok ? await res.json() : null };
  }, url);
}

/** A same-origin write from the page (origin header set by the browser), returning only the status and problem code. */
export async function apiSend(page: Page, method: string, url: string, body: unknown): Promise<{ status: number; code: string | null }> {
  if (page.url() === "about:blank") await page.goto("/app/pilote");
  return page.evaluate(
    async ({ method, url, body }) => {
      const res = await fetch(url, {
        method,
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", Accept: "application/json", "Idempotency-Key": crypto.randomUUID() },
        body: body === null ? undefined : JSON.stringify(body),
      });
      const j = await res.json().catch(() => null);
      return { status: res.status, code: typeof j?.code === "string" ? (j.code as string) : null };
    },
    { method, url, body },
  );
}

async function write(page: Page, control: Locator): Promise<Response> {
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname.startsWith("/api/v2/pilot/children/"), { timeout: 30_000 }),
    control.click(),
  ]);
  return res;
}

async function writeOk(page: Page, control: Locator): Promise<any> {
  const res = await write(page, control);
  expect(res.ok(), `pilot write answered ${res.status()}`).toBe(true);
  return res.json();
}

/**
 * TEKA-V2-P07D.1 (owner order §3): an audio-dependent activity opens its answers only once its instruction clip has
 * played to its end. Waits for that (web-first polling), tapping « Écouter la consigne » when the player asks for it
 * (reload, refused autoplay). A visual or guided activity is never locked: returns at once.
 */
export async function waitForAnswers(page: Page): Promise<void> {
  const locked = page.locator(".step--choice [data-answers-locked]");
  const listen = page.getByRole("button", { name: "Écouter la consigne" });
  await expect
    .poll(
      async () => {
        if ((await locked.count()) === 0) return true;
        if (await listen.isVisible()) await listen.click();
        return false;
      },
      { message: "the instruction is heard and the answers open", timeout: 60_000, intervals: [250, 500, 1_000] },
    )
    .toBe(true);
}

/** Gives the correct answer of one practice activity; returns the write's response. */
export async function answer(page: Page, a: Activity): Promise<Response> {
  const stage = page.locator(".step--choice");
  await stage.waitFor();
  await waitForAnswers(page);
  const button = (name: string) => stage.getByRole("button", { name: named(name) });
  const withText = (sel: string, text: string) => stage.locator(sel).filter({ has: page.getByText(text, { exact: true }) });
  const p = a.params;
  switch (a.kind) {
    case "listen_and_choose":
      return write(page, withText("button.option", p.choices.find((c: any) => c.key === p.correctKey).labelFr));
    case "compare_quantities": {
      const pick = Math[p.target === "most" ? "max" : "min"](...p.groups.map((g: any) => g.quantity));
      return write(page, button(p.groups.find((g: any) => g.quantity === pick).labelFr));
    }
    case "match_equal_sets":
      return write(page, button(p.groups.find((g: any) => g.quantity === p.model.quantity).labelFr));
    case "sort_by_group":
      for (const item of p.items) {
        await withText("button.discover-card", item.labelFr).click();
        await button(`Ranger dans ${p.groups.find((g: any) => g.key === item.groupKey).labelFr}`).click();
      }
      return write(page, button("Vérifier"));
    case "order_sequence":
      for (const item of p.items) await withText("button.discover-card", item.labelFr).click();
      return write(page, button("Vérifier"));
    case "build_collection":
      for (const t of p.targets) for (let i = 0; i < t.count; i += 1) await button(`Ajouter ${p.token.labelFr} : ${t.labelFr}`).click();
      return write(page, button("Vérifier"));
    case "guided_practice":
      return write(page, button("J’ai fini"));
    default:
      throw new Error(`unknown activity kind ${a.kind}`);
  }
}

/** From the current snapshot to « Séance terminée »; returns the number of activities solved. */
export async function playToEnd(page: Page, content: ServedLesson, start: Snapshot): Promise<number> {
  let snapshot = start;
  let solved = 0;
  for (let turn = 0; snapshot.stage !== "complete"; turn += 1) {
    expect(turn, "lesson ends").toBeLessThan(60);
    let body: any;
    if (snapshot.stage === "intro") {
      body = await writeOk(page, page.locator("button.btn--start"));
    } else if (snapshot.stage === "practice") {
      const res = await answer(page, content.activities[snapshot.activityIndex]!);
      expect(res.ok(), `answer write ${res.status()}`).toBe(true);
      body = await res.json();
      expect(body.outcome?.snapshot?.lastResult, "correct answer accepted").toBe("correct");
      solved += 1;
    } else {
      body = await writeOk(page, page.locator("footer.player-foot").getByRole("button", { name: /^(Continuer|Terminer)$/ }));
    }
    expect(body.outcome?.status, "transition applied").toBe("applied");
    snapshot = body.outcome.snapshot;
  }
  await expect(page.getByRole("heading", { name: "Séance terminée" })).toBeVisible();
  return solved;
}

/**
 * The child's garden (/app/pilote/<id>) -> « Jouer » -> the whole planned lesson, from its start (an earlier unfinished
 * run is finished first, then replayed). Returns the edition played and the activities solved.
 */
export async function playTodayFromGarden(page: Page, childId: string): Promise<{ lessonVersionId: string; version: number; solved: number; activities: number }> {
  const base = `/api/v2/pilot/children/${childId}`;
  const view = (await apiGet(page, base)).body;
  expect(view?.plans?.length, "one planned slot").toBe(1);
  const plan = view.plans[0];
  const session = (await apiGet(page, `${base}?lessonVersionId=${plan.lessonVersionId}`)).body.session;
  const content = session.lesson.content as ServedLesson;
  await page.goto(`/app/pilote/${childId}`);
  await expect(page.locator(".hero__next")).toHaveText(content.titleFr);
  let snap = (await writeOk(page, page.locator("button.play-btn"))).session.snapshot as Snapshot;
  if (!(snap.stage === "intro" && snap.activityIndex === 0)) {
    await playToEnd(page, content, snap);
    await page.goto(`/app/pilote/${childId}`);
    snap = (await writeOk(page, page.locator("button.play-btn"))).session.snapshot as Snapshot;
    expect(snap.stage === "intro" && snap.activityIndex === 0, "replay starts at the beginning").toBe(true);
  }
  const solved = await playToEnd(page, content, snap);
  const after = (await apiGet(page, base)).body;
  expect(after.plans.find((p: any) => p.lessonVersionId === plan.lessonVersionId)?.run?.stage, "server records the run complete").toBe("complete");
  return { lessonVersionId: plan.lessonVersionId, version: session.lesson.version, solved, activities: content.activities.length };
}

/**
 * A run left on a corrected (superseded) version: the first answer is refused, the child sees the friendly message,
 * « Retour au jardin » goes back, and the garden then plays the corrected version from its start.
 */
/**
 * `publish` (TEKA-V2-P07D.1, TD-37 reseed): called once the player is open in practice on `oldVersionId`, BEFORE the
 * answer: it publishes the correction while the child is playing, so the answer must be refused.
 */
export async function correctedRunPath(page: Page, childId: string, oldVersionId: string, publish?: () => Promise<unknown>): Promise<void> {
  const base = `/api/v2/pilot/children/${childId}`;
  const old = (await apiGet(page, `${base}?lessonVersionId=${oldVersionId}`)).body.session;
  await page.goto(`/app/pilote/${childId}`);
  let snap = (await writeOk(page, page.locator("button.play-btn"))).session.snapshot as Snapshot;
  for (let i = 0; snap.stage !== "practice" && i < 10; i += 1) {
    const ctl = snap.stage === "intro" ? page.locator("button.btn--start") : page.locator("footer.player-foot").getByRole("button", { name: /^(Continuer|Terminer)$/ });
    const res = await write(page, ctl);
    if (!res.ok()) break;
    snap = (await res.json()).outcome.snapshot;
  }
  if (publish) {
    expect(snap.stage, "the player is in practice when the correction is published").toBe("practice");
    await publish();
  }
  if (snap.stage === "practice") {
    const res = await answer(page, old.lesson.content.activities[snap.activityIndex]);
    expect(res.status(), "an answer on the corrected version is refused").toBe(409);
  }
  await expect(page.getByText(LESSON_UPDATED, { exact: true })).toBeVisible();
  // No adult error wording is shown to the child.
  await expect(page.getByText(/Rechargez la page/)).toHaveCount(0);
  await page.getByRole("button", { name: "Retour au jardin", exact: true }).click();
  await expect(page.locator("button.play-btn")).toBeVisible();
}
