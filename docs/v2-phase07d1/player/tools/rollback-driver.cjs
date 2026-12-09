#!/usr/bin/env node
/**
 * TEKA-V2-P07D.1 (TD-32) app-rollback demonstration driver: signs in as the FICTIONAL parent of the disposable clone
 * through the real sign-in page, then uses the real family pilot API of whichever build serves <origin>.
 *   node rollback-driver.cjs <origin> skip <childId>   open the day's lesson (replay a completed run); start; « skip /
 *                                                       audio_unavailable » once (the run stays in progress)
 *   node rollback-driver.cjs <origin> view <childId>   status of the child view, of the lesson session and of the page
 * Output: one JSON line (statuses, snapshot fields; no cookie, no password).
 */
const { chromium } = require("@playwright/test");

const [origin, action, childId] = process.argv.slice(2);
const EMAIL = "parent.exemple@exemple.test";
const PASSWORD = "JardinOka-2027-test";

async function main() {
  if (!origin || !["skip", "view"].includes(action) || !/^[0-9a-f-]{36}$/.test(childId ?? "")) throw new Error("usage");
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext({ baseURL: origin })).newPage();
    for (let attempt = 0; ; attempt += 1) {
      await page.goto("/connexion");
      await page.getByLabel(/adresse e-mail/i).fill(EMAIL);
      await page.locator('input[type="password"]').first().fill(PASSWORD);
      await page.getByRole("button", { name: /se connecter/i }).last().click();
      try {
        await page.waitForURL((u) => u.pathname.startsWith("/app") || u.pathname.startsWith("/bienvenue"), { timeout: 15_000 });
        break;
      } catch (e) {
        if (attempt >= 2) throw e;
        await page.waitForTimeout(62_000);
      }
    }
    const api = (method, url, body) =>
      page.evaluate(
        async ({ method, url, body }) => {
          const res = await fetch(url, {
            method,
            credentials: "same-origin",
            headers: { Accept: "application/json", ...(body ? { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() } : {}) },
            body: body ? JSON.stringify(body) : undefined,
          });
          return { status: res.status, body: await res.json().catch(() => null) };
        },
        { method, url, body },
      );
    const base = `/api/v2/pilot/children/${childId}`;
    const view = await api("GET", base);
    const plan = view.body?.plans?.[0] ?? null;
    if (action === "view") {
      const session = plan ? await api("GET", `${base}?lessonVersionId=${plan.lessonVersionId}`) : null;
      const pageRes = await page.goto(`/app/pilote/${childId}`);
      const out = { action, origin, viewStatus: view.status, plan: plan && { lessonVersionId: plan.lessonVersionId, run: plan.run }, sessionStatus: session?.status ?? null, snapshot: session?.body?.session?.snapshot ?? null, pageStatus: pageRes?.status() ?? null };
      console.log(JSON.stringify(out));
      return;
    }
    if (!plan) throw new Error("no plan for this child on the fixture day");
    let opened = await api("POST", base, { type: "open", lessonVersionId: plan.lessonVersionId });
    // A completed run is replayed (a fresh run after it), as the garden's « Rejouer » does.
    const first = opened.body?.session?.snapshot;
    if (first?.stage === "complete") opened = await api("POST", base, { type: "open", lessonVersionId: plan.lessonVersionId, replay: true, replayFromKey: first.key });
    let s = opened.body?.session?.snapshot;
    const acts = opened.body?.session?.lesson?.content?.activities ?? [];
    const steps = [];
    for (let i = 0; i < 6 && s && s.stage !== "complete"; i += 1) {
      const a = acts[s.activityIndex];
      const t = s.stage === "intro" ? { type: "start", activityKey: a.key } : s.stage === "practice" ? { type: "skip", activityKey: a.key, reason: "audio_unavailable" } : { type: "advance", activityKey: a.key };
      const r = await api("POST", base, { type: "transition", request: { key: s.key, revision: s.revision, sequence: s.sequence + 1, transition: t } });
      steps.push({ type: t.type, objectiveId: a.objectiveId, kind: a.kind, status: r.status, outcome: r.body?.outcome?.status ?? r.body?.code ?? null });
      s = r.body?.outcome?.snapshot ?? s;
      if (t.type === "skip") break;
    }
    console.log(JSON.stringify({ action, origin, openStatus: opened.status, lessonVersionId: plan.lessonVersionId, steps, snapshot: s }));
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(`[rollback-driver] ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
