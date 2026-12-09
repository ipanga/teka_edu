#!/usr/bin/env node
/**
 * TEKA-V2-P07D.1: before/after screenshots (desktop 1280 px and phone 390 px) of the visible changes, on an OWN instance
 * (instance.sh, ports 4720-4729) of the 07-D build (before) or the 07-D.1 build (after). FICTIONAL parent of the clone.
 *   node shots.cjs <origin> <label> <outDir> <fallbackChildId> <mutedChildId>
 * fallback flow: the first instruction clip is refused (route abort) -> adult fallback (shot) -> « Passer sans évaluer »
 * -> the other activities answered (waiting for the instruction to be heard when the build requires it) -> end screen
 * (shot) -> the child's garden plan (shot). muted flow: practice, « Couper le son » (shot).
 */
const path = require("node:path");
const { chromium } = require("@playwright/test");

const [origin, label, outDir, fbChild, muteChild] = process.argv.slice(2);
const EMAIL = "parent.exemple@exemple.test";
const PASSWORD = "JardinOka-2027-test";

async function shot(page, name) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.screenshot({ path: path.join(outDir, `${label}-${name}-desktop.png`), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(outDir, `${label}-${name}-phone.png`), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 800 });
}

async function post(page, click) {
  const [res] = await Promise.all([page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname.startsWith("/api/v2/pilot/children/"), { timeout: 30_000 }), click()]);
  return res.json();
}

async function openPlayer(page, childId) {
  await page.goto(`/app/pilote/${childId}`);
  let body = await post(page, () => page.locator("button.play-btn").click());
  let s = body.session.snapshot;
  const content = body.session.lesson.content;
  const audio = body.session.media.audio;
  return { s, content, audio };
}

async function main() {
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  const ctx = await browser.newContext({ baseURL: origin, viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.goto("/connexion");
  await page.getByLabel(/adresse e-mail/i).fill(EMAIL);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.getByRole("button", { name: /se connecter/i }).last().click();
  await page.waitForURL((u) => u.pathname.startsWith("/app"), { timeout: 20_000 });
  const done = [];

  // fallback flow
  {
    const { s, content, audio } = await openPlayer(page, fbChild);
    if (!(s.stage === "intro" && s.activityIndex === 0)) throw new Error(`fallback child not at a fresh run (${s.stage} ${s.activityIndex})`);
    const a0 = content.activities[0];
    const src = new URL(audio[`${a0.promptAudio.mediaId}@${a0.promptAudio.version}`].src, origin).href;
    await page.route((u) => u.href === src, (r) => r.abort("connectionreset"));
    await post(page, () => page.locator("button.btn--start").click());
    await page.locator("[data-adult-fallback] blockquote").waitFor({ timeout: 45_000 });
    await shot(page, "fallback");
    let snap = (await post(page, () => page.getByRole("button", { name: "Passer sans évaluer" }).click())).outcome.snapshot;
    for (let turn = 0; snap.stage !== "complete" && turn < 30; turn += 1) {
      if (snap.stage === "intro") snap = (await post(page, () => page.locator("button.btn--start").click())).outcome.snapshot;
      else if (snap.stage === "practice") {
        const a = content.activities[snap.activityIndex];
        const deadline = Date.now() + 60_000;
        while ((await page.locator(".step--choice [data-answers-locked]").count()) > 0) {
          if (Date.now() > deadline) throw new Error("answers stayed locked");
          const listen = page.getByRole("button", { name: "Écouter la consigne" });
          if (await listen.isVisible()) await listen.click();
          await page.waitForTimeout(250);
        }
        const label = a.params.choices.find((c) => c.key === a.params.correctKey).labelFr;
        snap = (await post(page, () => page.locator(".step--choice button.option").filter({ has: page.getByText(label, { exact: true }) }).click())).outcome.snapshot;
      } else snap = (await post(page, () => page.locator("footer.player-foot").getByRole("button", { name: /^(Continuer|Terminer)$/ }).click())).outcome.snapshot;
    }
    await page.getByRole("heading", { name: "Séance terminée" }).waitFor();
    await page.waitForTimeout(500);
    await shot(page, "end");
    // The parent panel of the end screen (scrolls inside the player): where 07-D.1 reports the separate counts.
    const panel = page.getByText("Pour le parent", { exact: true }).locator("xpath=ancestor::details[1]");
    for (const [w, h, n] of [[1280, 800, "desktop"], [390, 844, "phone"]]) {
      await page.setViewportSize({ width: w, height: h });
      await panel.scrollIntoViewIfNeeded();
      await panel.screenshot({ path: path.join(outDir, `${label}-end-parent-${n}.png`) });
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/app/pilote/${fbChild}`);
    await page.waitForTimeout(1_000);
    await shot(page, "plan");
    done.push("fallback", "end", "plan");
  }
  // muted flow
  {
    const { s } = await openPlayer(page, muteChild);
    if (s.stage === "intro") await post(page, () => page.locator("button.btn--start").click());
    await page.locator("button.ctl--mute").click();
    await page.waitForTimeout(1_500);
    await shot(page, "muted");
    const locked = await page.locator(".step--choice [data-answers-locked]").count();
    done.push(`muted(answersLocked=${locked})`);
  }
  console.log(JSON.stringify({ origin, label, shots: done }));
  await browser.close();
}
main().catch((e) => {
  console.error(`[shots] ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
