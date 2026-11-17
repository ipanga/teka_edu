import { registerPrivate } from "../e2e/support/secrets";
/**
 * Phase 3E canonical-REHEARSAL end to end (playwright.rehearsal.config.ts, `npm run
 * test:e2e:rehearsal`; PREPARED for Root's runtime gate, not run before it): the REAL production
 * Next server in the explicit canonical_rehearsal mode on this run's own disposable teka_e2e_*
 * database, SEALED canonical_rehearsal by the runner before any account existed (migration 0022),
 * PostgreSQL under FORCE RLS, Mailpit, Chromium.
 *
 * Real everything: registrations through the UI and Mailpit; editorial roles through the REVIEWED
 * Phase 3E provisioner (scripts/operator/provision-editorial-lib.ts: existing verified fictional
 * .test accounts, re-typed address, participation statement, adult-first); REAL TOTP enrolment,
 * sign-in and step-up in real TOTP time. Content is the canonical-shaped SYNTHETIC September of
 * tests/fixtures/editorial/rehearsal.ts, decided by SIMULATED rehearsal authorisations only: never
 * an owner acceptance, never real lessons, never a [FICTIF] fixture.
 *
 * Covered: the closed area for anonymous / parent / Superadmin; a fixture-labelled import refused;
 * the 22 + 22 review overview by level and date with readable summaries and memory-only « Lue »
 * boxes; a guide preview with its ESSAI SYNTHÉTIQUE stamp and its A4 print on the rehearsal named
 * page (ESSAI SYNTHÉTIQUE margins on every page, multipage PDF); declarations always attributed to a
 * synthetic simulation; the presentation (no hash to type) and a rehearsal decision with the
 * label, step-up and words kept verbatim; the decision kind in the database (rehearsal only, no
 * owner acceptance); the family views with their data-derived rehearsal notice; withdrawal and
 * restore; four widths with axe on editorial and family views.
 */
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { expect, type BrowserContext, type Page } from "@playwright/test";
import { provisionEditorialRole, PARTICIPATION_STATEMENT } from "../../scripts/operator/provision-editorial-lib";
import { audit, auditNoMedia, VIEWPORTS } from "../e2e/audit";
import { adultWithHousehold, dbQuery, e2eFixtureUrl, fictionalEmail, fixtureQuery, linkFromInbox, PASSWORD, register, resetRateLimits } from "../e2e/support";
import { guardedPage, http, liveTest, test } from "../e2e/support/live";
import { enrolThroughUi, fillSecret, mfaLogin, staffAdult, type Totp } from "../e2e/support/mfa";
import { backdateOpenEnrollment, setLearningClock } from "../fixtures/learning/seed";
import { REHEARSAL_OWNER_WORDS, rehearsalDeclaration, REHEARSAL_EVIDENCE_REFERENCE, REHEARSAL_WORK } from "../fixtures/editorial/rehearsal";
import { editorialMessage, FIELD_CODE_LABEL } from "@/shared/i18n/editorial-fr";
import { R_ILLUSTRATED, rehearsalMonthFile } from "./support/package";
import { REHEARSAL_CHILD_NAME as CHILD, rehearsalPrivateLiterals } from "./support/private";

test.use({ screenshot: "off", trace: "off", video: "off" });
for (const v of rehearsalPrivateLiterals()) registerPrivate(v);
test.describe.configure({ mode: "serial", timeout: 1_800_000 });

const REPORT = "rehearsal-a11y-results.json";
const FAMILY_REPORT = "rehearsal-family-a11y-results.json";
const PKG = "TK-PKG-2026-09-ESSAI";
const TODAY = "2026-09-03";
/** The lesson notice of FixtureBanner for rehearsal content: true before AND after a simulated decision. */
const REHEARSAL_LESSON_NOTICE =
  "[ESSAI SYNTHÉTIQUE] répétition locale — leçon synthétique de répétition, jamais approuvée par la personne responsable du contenu : toute décision la concernant n’est qu’une simulation.";

test.beforeAll(async () => {
  // The runner sealed this database before any account: prove it, then fix the learning date.
  const [p] = await fixtureQuery<{ c: string }>("select public.teka_database_purpose_class() as c");
  expect(p!.c).toBe("canonical_rehearsal");
  await setLearningClock(e2eFixtureUrl(), TODAY);
});
test.afterAll(async () => {
  await setLearningClock(e2eFixtureUrl(), null);
});

function migratorUrl(): string {
  const url = process.env.E2E_MIGRATOR_URL;
  if (!url || !/\/teka_e2e_[a-z0-9]{6,}$/.test(url)) throw new Error("E2E_MIGRATOR_URL must target a disposable teka_e2e_ database");
  return url;
}

type Staff = { email: string; userId: string; totp: Totp };

/** A fictional editorial adult: real registration, the REVIEWED provisioner, real enrolment and MFA sign-in. */
async function editorialStaff(page: Page, request: Parameters<typeof adultWithHousehold>[1], label: string, role: "pedagogical_admin" | "editorial_owner"): Promise<Staff> {
  await resetRateLimits();
  const email = fictionalEmail(label);
  await register(page, email);
  await page.goto(await linkFromInbox(request, email, "Confirmez"));
  await expect(page.getByRole("heading", { name: "Adresse confirmée" })).toBeVisible();
  const outcome = await provisionEditorialRole({
    migratorUrl: migratorUrl(),
    email,
    role,
    reason: "Phase 3E rehearsal E2E (fictional account)",
    operator: "local-e2e-operator",
    execute: true,
    confirm: email,
    participation: PARTICIPATION_STATEMENT,
  });
  expect([outcome.status, outcome.purpose, outcome.role]).toEqual(["granted", "canonical_rehearsal", role]);
  registerPrivate(outcome.userId);
  const { totp } = await enrolThroughUi(page, email);
  await mfaLogin(page, email, totp);
  await expect(page).toHaveURL(/\/app\/compte$/);
  return { email, userId: outcome.userId, totp };
}

async function audit4(page: Page, name: string) {
  for (const vp of VIEWPORTS) await audit(page, name, vp, REPORT);
  await page.setViewportSize({ width: 1440, height: 900 });
}
async function audit4NoMedia(page: Page, name: string) {
  for (const vp of VIEWPORTS) await auditNoMedia(page, name, vp, [], FAMILY_REPORT);
  await page.setViewportSize({ width: 1440, height: 900 });
}
async function images(scope: ReturnType<Page["locator"]>) {
  return scope.locator("img").evaluateAll((els) => els.map((e) => ({ alt: e.getAttribute("alt"), loaded: (e as HTMLImageElement).complete && (e as HTMLImageElement).naturalWidth > 0 })));
}
/** The complete text of one top-level at-rule block of a stylesheet (nested margin boxes included). */
function cssBlock(css: string, head: string): string {
  const start = css.indexOf(head);
  expect(start, head).toBeGreaterThanOrEqual(0);
  let depth = 0;
  for (let i = css.indexOf("{", start); i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}" && --depth === 0) return css.slice(start, i + 1);
  }
  throw new Error(`unterminated ${head}`);
}
/**
 * A4 print of the open rehearsal lesson preview (Native05c, analogous to the fixture suite): the
 * rehearsal named page « ed-essai » (never the fixture's « ed-fictif »), whose margin boxes in the
 * SERVED stylesheet say ESSAI SYNTHÉTIQUE on every page; the inline stamp; chrome hidden; every
 * image loaded; nothing wider than the A4 content box; a multipage A4 PDF. The labelled synthetic
 * PDF stays in this run's private output (never uploaded by CI) for Root's page-by-page reading.
 */
async function printA4(page: Page) {
  await page.emulateMedia({ media: "print" });
  const sheet = page.locator(".ed-print-essai");
  await expect(sheet).toHaveCount(1);
  await expect(page.locator(".ed-print-fictif")).toHaveCount(0);
  expect(await sheet.evaluate((e) => getComputedStyle(e).getPropertyValue("page"))).toBe("ed-essai");
  const css = await page.evaluate(async () =>
    (await Promise.all([...document.querySelectorAll<HTMLLinkElement>("link[rel=stylesheet]")].map(async (l) => (await fetch(l.href)).text()))).join("\n"),
  );
  const essai = cssBlock(css, "@page ed-essai");
  expect(essai.match(/content:\s*"ESSAI SYNTH/g)).toHaveLength(3); // top, bottom, numbering
  expect(essai).toContain("counter(pages)");
  expect(essai).toContain("aucune acceptation r");
  expect(essai).not.toMatch(/fictif/i);
  const stamp = page.locator(".print-stamp");
  await expect(stamp).toBeVisible();
  await expect(stamp).toHaveText(`ESSAI SYNTHÉTIQUE · répétition, décision simulée, jamais approuvée · révision n°1 · PS ${R_ILLUSTRATED}`);
  for (const chrome of [".ed-strip", ".ed-head", ".ed-toolbar"]) await expect(page.locator(chrome).first()).toBeHidden();
  await expect(page.getByRole("note").filter({ hasText: "autorisations SIMULÉES" })).toBeVisible(); // the screen notice prints too
  const printed = await images(page.locator("main"));
  expect(printed.length).toBeGreaterThan(0);
  await expect(page.locator("main img:visible")).toHaveCount(printed.length);
  expect(printed.every((i) => i.loaded)).toBe(true);
  // No clipping: laid out at the A4 content width (210 mm − 2 × 12 mm ≈ 703 CSS px), nothing overflows.
  await page.setViewportSize({ width: 703, height: 1000 });
  const overflow = await page.evaluate(() => {
    const main = document.querySelector("main")!.getBoundingClientRect();
    const wide = [...document.querySelectorAll("main *")].filter((e) => {
      if (["absolute", "fixed"].includes(getComputedStyle(e).position)) return false; // visually hidden helpers
      const r = e.getBoundingClientRect();
      return r.width > 0 && (r.right > main.right + 1 || r.left < main.left - 1);
    });
    return { page: document.documentElement.scrollWidth - window.innerWidth, wide: wide.length };
  });
  expect(overflow).toEqual({ page: 0, wide: 0 });
  const pdf = await page.pdf({ format: "A4", preferCSSPageSize: true });
  const raw = pdf.toString("latin1");
  expect((raw.match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBeGreaterThan(1);
  const boxes = [...raw.matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
  expect(boxes.length).toBeGreaterThan(0);
  for (const [w, h] of boxes) expect([Math.abs(w - 595.28) < 2, Math.abs(h - 841.89) < 2]).toEqual([true, true]); // A4 in points
  writeFileSync(test.info().outputPath(`ESSAI-SYNTHETIQUE-repetition-PS-${R_ILLUSTRATED}-A4.pdf`), pdf);
  await page.emulateMedia({ media: "screen" });
  await page.setViewportSize({ width: 1440, height: 900 });
}
async function open(page: Page, summary: string) {
  const d = page.locator("details", { has: page.locator("summary", { hasText: summary }) }).first();
  if ((await d.getAttribute("open")) === null) await d.locator("summary").first().click();
  return d;
}
async function confirmFields(page: Page, prefix: string, totp: Totp) {
  await page.locator(`#${prefix}-pw`).fill(PASSWORD);
  await fillSecret(page, `#${prefix}-code`, () => totp.next(), "code de confirmation");
}
async function cookieOf(context: BrowserContext): Promise<string> {
  return (await context.cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
}

const db = {
  decisions: async () =>
    fixtureQuery<{ kind: string; label: string; words: string }>(
      "select d.decision_kind as kind, d.recorded_by_label as label, d.owner_words as words from owner_decision d join package_revision r on r.id = d.package_revision_id where r.package_id = $1",
      [PKG],
    ),
  ownerAcceptances: async () => (await fixtureQuery<{ n: number }>("select count(*)::int as n from owner_decision where decision_kind = 'owner_acceptance'"))[0]!.n,
  scopes: async () => fixtureQuery<{ s: string | null }>("select manifest->>'executionScope' as s from package_revision where package_id = $1 order by revision_no", [PKG]),
  attributions: async () => fixtureQuery<{ gate: string; a: string | null }>("select gate, attribution as a from editorial_qa_gate q join package_revision r on r.id = q.package_revision_id where r.package_id = $1 order by q.id", [PKG]),
  storedDocuments: async () =>
    fixtureQuery<{ stored: boolean; bound: boolean }>(
      "select q.evidence_document is not null as stored, q.evidence_sha256 = public.teka_jsonb_sha256(q.evidence_document) and q.evidence_document->>'attribution' = 'synthetic_simulation' as bound from editorial_qa_gate q join package_revision r on r.id = q.package_revision_id where r.package_id = $1 and q.method = 'declared' order by q.id",
      [PKG],
    ),
  /** Every proof row of the owner (count and consumed count): a client-side refusal changes nothing. */
  ownerProofs: async (userId: string) => fixtureQuery<{ n: number; used: number }>("select count(*)::int as n, count(consumed_at)::int as used from auth_step_up where user_id = $1", [userId]),
  available: async () =>
    (await fixtureQuery<{ n: number }>("select count(*)::int as n from published_lesson p join package_revision r on r.id = p.package_revision_id where r.package_id = $1 and public.teka_lesson_revision_is_publishable(p.lesson_revision_id)", [PKG]))[0]!.n,
};

liveTest("rehearsal mode, access: anonymous goes to sign-in; a parent and a Superadmin get the closed area; a Superadmin alone has no editorial capability", async ({ page, request, browser }) => {
  for (const p of ["/pedagogie", "/pedagogie/revision/x"]) expect((await http("GET", p)).status, p).toBe(303);
  expect((await http("GET", "/api/v1/editorial/packages")).status).toBe(401);
  await adultWithHousehold(page, request, "rh.access.parent", "Foyer fictif répétition");
  expect((await page.goto("/pedagogie"))?.status()).toBe(403);
  expect((await http("GET", "/api/v1/editorial/packages", { cookie: await cookieOf(page.context()) })).status).toBe(403);
  const sp = await guardedPage(browser);
  const sa = await staffAdult(sp, request, "rh.access.sa", "superadmin");
  registerPrivate(sa.userId);
  const { totp } = await enrolThroughUi(sp, sa.email);
  await mfaLogin(sp, sa.email, totp);
  // mfaLogin ends wherever the flow navigates: wait for the real MFA session (as editorialStaff does),
  // then the closed area itself must answer 403 (never a redirect to sign-in counted as a page).
  await expect(sp).toHaveURL(/\/app\/compte$/);
  expect((await sp.goto("/pedagogie"))?.status()).toBe(403);
  await expect(sp).toHaveURL(/\/pedagogie$/);
  await expect(sp.getByText("Votre rôle ne donne pas accès à l’administration pédagogique.")).toBeVisible();
  expect((await http("GET", "/api/v1/editorial/me", { cookie: await cookieOf(sp.context()) })).status).toBe(403);
  await sp.context().close();
});

liveTest("canonical-shaped synthetic September: overview by level and date, synthetic attribution, simulated decision bound to the presented revision, family notice, withdrawal and restore", async ({ page, request, browser }) => {
  /* --------------------------------------------------------------- pedagogical admin */
  const ped = await editorialStaff(page, request, "rh.ped", "pedagogical_admin");
  void ped;
  await page.goto("/pedagogie");
  await expect(page.getByText("RÉPÉTITION SYNTHÉTIQUE", { exact: true })).toBeVisible();
  // The permanent strip follows the SQL-validated scope (never the Phase 3D « FICTIFS » text here).
  await expect(page.locator(".ed-strip")).toContainText("Répétition synthétique locale");
  await expect(page.locator(".ed-strip")).not.toContainText("FICTIFS");
  await audit4(page, "rehearsal-home");
  await page.getByRole("button", { name: "Créer le paquet de septembre 2026 (PS et GS)" }).click();
  await expect(page).toHaveURL(new RegExp(`/pedagogie/paquet/${PKG}$`));
  await expect(page.getByText("ESSAI SYNTHÉTIQUE").first()).toBeVisible();

  // A file whose content carries « [FICTIF] » is refused before anything is written: THE specific
  // server refusal for THAT lesson (not the page's global rehearsal banner), and no row changed.
  // outputPath creates the per-test output directory (outputDir alone is not guaranteed to exist).
  const bad = test.info().outputPath("repetition-fictif.json");
  const badText = await rehearsalMonthFile("2026-09", { fictifTitleAt: "GS:2026-09-07" });
  writeFileSync(bad, badText);
  const badIndex = (JSON.parse(badText) as { lessons: { level: string; date: string }[] }).lessons.findIndex((l) => l.level === "GS" && l.date === "2026-09-07");
  const before = await fixtureQuery<{ n: number }>("select (select count(*) from package_revision) + (select count(*) from lesson_revision) + (select count(*) from editorial_media) + (select count(*) from editorial_asset_descriptor) as n");
  await page.locator("#import-file").setInputFiles(bad);
  await page.getByRole("button", { name: "Importer comme révision n°1" }).click();
  const refusal = page.locator("#import-out[role=alert]");
  await expect(refusal).toContainText(editorialMessage("import_invalid"));
  await expect(refusal).toContainText(`lessons.${badIndex} : ${FIELD_CODE_LABEL.rehearsal_title_label}`);
  expect((await fixtureQuery<{ n: number }>("select count(*)::int as n from package_revision where package_id = $1", [PKG]))[0]!.n).toBe(0);
  expect(await fixtureQuery<{ n: number }>("select (select count(*) from package_revision) + (select count(*) from lesson_revision) + (select count(*) from editorial_media) + (select count(*) from editorial_asset_descriptor) as n")).toEqual(before);

  const file = test.info().outputPath("repetition-septembre.json");
  writeFileSync(file, await rehearsalMonthFile("2026-09"));
  await page.reload();
  await page.locator("#import-file").setInputFiles(file);
  await page.getByRole("button", { name: "Importer comme révision n°1" }).click();
  await expect(page).toHaveURL(/\/pedagogie\/revision\/[0-9a-f-]{36}$/);
  const rev1 = page.url();
  expect(await db.scopes()).toEqual([{ s: "canonical_rehearsal" }]);

  // The owner's review overview: 22 + 22 guides by date, readable summaries, one preview link each.
  await expect(page.locator("#lecons a[href*='/lecon/']")).toHaveCount(44);
  await expect(page.getByRole("heading", { level: 3, name: "Petite section (22)" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 3, name: "Grande section (22)" })).toBeVisible();
  await expect(page.locator("#lecons").getByText("Séance de consolidation").first()).toBeVisible();
  // A consolidation guide shows its ACTUAL observation priority (a revisited competency), not an empty « observe » list.
  const consolidation = page.locator("#lecons li.ed-guide", { has: page.getByText("Séance de consolidation") }).first();
  await expect(consolidation.getByText("Priorités d’observation du guide")).toBeVisible();
  await expect(consolidation.getByText("(compétence révisée)").first()).toBeVisible();
  await expect(consolidation.getByText("Repères d’observation de la matrice annuelle")).toHaveCount(0);
  const box = page.locator("#lecons input[type=checkbox]").first();
  await box.check();
  await page.reload();
  await expect(page.locator("#lecons input[type=checkbox]").first()).not.toBeChecked(); // memory only: nothing stored
  await audit4(page, "rehearsal-revision-draft");

  // A guide preview carries the data-derived rehearsal notice and its print stamp.
  await page.locator(`#lecons a[href$='/lecon/PS/${R_ILLUSTRATED}']`).click();
  await expect(page.getByText("ESSAI SYNTHÉTIQUE · répétition, décision simulée")).toBeAttached();
  await expect(page.getByText("Répétition synthétique [ESSAI SYNTHÉTIQUE]").first()).toBeVisible();
  // Draft, before any decision (Root finding E-DRAFT-BANNER-AUTHORIZATION): no decision row exists and
  // the printed lesson notice must not claim that an authorisation already happened.
  await expect(page.locator(".page-head .eyebrow")).toContainText("Brouillon");
  expect(await db.decisions()).toEqual([]);
  const lessonNotice = page.getByRole("note").filter({ hasText: "leçon synthétique de répétition" });
  await expect(lessonNotice).toHaveText(REHEARSAL_LESSON_NOTICE);
  await expect(lessonNotice).not.toContainText(/autoris/i);
  await audit4(page, "rehearsal-lesson-preview");
  await printA4(page);

  await page.goto(rev1);
  await page.getByRole("button", { name: "Envoyer en revue" }).click();
  for (const g of ["Pédagogique", "Langue française", "Illustrations et médias"]) {
    const d = await open(page, "Déclarer un contrôle qualité");
    await expect(d.getByText("simulation synthétique")).toBeVisible();
    await expect(d.getByLabel("Attribution du travail")).toHaveCount(0); // no human choice in a rehearsal
    // No hash to type (Native05b): the server stores and hashes the review document.
    await expect(d.getByLabel("Empreinte SHA-256 de la preuve")).toHaveCount(0);
    // exact: « Contrôle » is also a substring of the label « Travail de contrôle effectué ».
    await d.getByLabel("Contrôle", { exact: true }).selectOption({ label: g });
    await d.getByLabel("Résultat").selectOption({ label: "Réussi" });
    await d.getByLabel("Travail de contrôle effectué").fill(REHEARSAL_WORK);
    await d.getByLabel("Référence externe (facultative, non vérifiée)").fill(REHEARSAL_EVIDENCE_REFERENCE);
    await d.getByLabel("Déclaration").fill(rehearsalDeclaration(g));
    await d.getByRole("button", { name: "Enregistrer la déclaration" }).click();
    await expect(d.getByText(`Déclaration enregistrée : contrôle ${g.toLowerCase()} réussi.`)).toBeVisible();
  }
  expect((await db.attributions()).map((x) => x.a)).toEqual(["computed_system", "synthetic_simulation", "synthetic_simulation", "synthetic_simulation"]);
  expect(await db.storedDocuments()).toEqual([
    { stored: true, bound: true },
    { stored: true, bound: true },
    { stored: true, bound: true },
  ]);
  // The stored report is readable on the page (work described, unverified reference stated).
  await page.reload();
  const report = await open(page, "Compte rendu enregistré de ce contrôle");
  await expect(report.getByText(REHEARSAL_WORK)).toBeVisible();
  await expect(report.getByText("(indiquée par la personne qui déclare ; non vérifiée)")).toBeVisible();
  await page.getByRole("button", { name: "Marquer prêt pour la décision" }).click();

  /* ------------------------------------------------------------------ editorial owner */
  const op = await guardedPage(browser);
  const owner = await editorialStaff(op, request, "rh.owner", "editorial_owner");
  await op.goto(rev1);
  await op.getByRole("button", { name: "Ouvrir la présentation pour décision" }).click();
  await expect(op.getByText("ESSAI SYNTHÉTIQUE (décision simulée)")).toBeVisible();
  await expect(op.getByText("Vous n’avez rien à recopier")).toBeVisible();
  await op.getByLabel("Votre décision", { exact: true }).selectOption({ label: "Acceptation complète" });
  // Admin remediation: visibility is an explicit choice (no default); this rehearsal publishes locally on purpose.
  await op.getByLabel("Visibilité pour les familles").selectOption({ label: "Visible dans l’application des familles" });
  // The words are prefilled with the label; removing it is refused BEFORE any request: THE specific
  // field error (not the page's global banner), no decision, no proof requested or consumed.
  await op.getByLabel("Votre décision, avec vos propres mots").fill("D’accord pour cette répétition.");
  await confirmFields(op, "dec-su", owner.totp);
  const proofsBefore = await db.ownerProofs(owner.userId);
  await op.getByRole("button", { name: "Enregistrer ma décision" }).click();
  await expect(op.getByRole("alert").filter({ hasText: editorialMessage("rehearsal_label_required") }).first()).toBeVisible();
  expect(await db.decisions()).toEqual([]);
  expect(await db.ownerProofs(owner.userId)).toEqual(proofsBefore);
  await op.getByLabel("Votre décision, avec vos propres mots").fill(REHEARSAL_OWNER_WORDS);
  await confirmFields(op, "dec-su", owner.totp);
  await op.getByRole("button", { name: "Enregistrer ma décision" }).click();
  await expect(op.locator("#decision").getByText("Autorisation SIMULÉE de répétition (pas une acceptation réelle)")).toBeVisible();
  expect(await db.decisions()).toEqual([{ kind: "rehearsal_authorization", label: "rehearsal:editorial_owner", words: REHEARSAL_OWNER_WORDS }]);
  expect(await db.ownerAcceptances()).toBe(0);
  expect(await db.available()).toBe(44);
  await audit4(op, "rehearsal-revision-decided");

  /* --------------------------------------------------------------------------- family */
  const pa = await guardedPage(browser);
  await adultWithHousehold(pa, request, "rh.family", "Foyer fictif répétition");
  const cookie = await cookieOf(pa.context());
  const me = JSON.parse((await http("GET", "/api/v1/me", { cookie })).text) as { memberships: { householdId: string; role: string }[] };
  const hid = me.memberships.find((m) => m.role === "owner")!.householdId;
  registerPrivate(hid);
  const r = await http("POST", `/api/v1/households/${hid}/children`, { cookie, headers: { "idempotency-key": randomUUID() }, json: { preferredName: CHILD, level: "PS", academicYear: "2026-2027", startDate: null } });
  expect(r.status).toBe(201);
  const childId = (JSON.parse(r.text) as { child: { id: string } }).child.id;
  registerPrivate(childId);
  await backdateOpenEnrollment(e2eFixtureUrl(), childId, "2026-08-25T08:00:00+01:00");
  await pa.goto(`/app/enfants/${childId}/lecon/PS/${TODAY}`);
  await expect(pa.getByText("[ESSAI SYNTHÉTIQUE] répétition locale")).toBeVisible();
  // After the simulated decision, the same state-neutral notice is still true.
  await expect(pa.getByRole("note").filter({ hasText: "leçon synthétique de répétition" })).toHaveText(REHEARSAL_LESSON_NOTICE);
  await audit4NoMedia(pa, "rehearsal-family-lesson");
  await pa.goto(`/app/calendrier?enfant=${childId}&mois=2026-09`);
  await expect(pa.getByText("Leçon prévue : publiée ([ESSAI SYNTHÉTIQUE] répétition, décision simulée)").first()).toBeAttached();

  /* ---------------------------------------------------------------- withdraw / restore */
  await op.goto(rev1);
  const w = await open(op, "Retrait de sécurité");
  await w.getByLabel("Seulement certaines leçons").check();
  await w.getByLabel(`PS · 3 septembre 2026`).check();
  await w.getByLabel("Raison du retrait").fill("Répétition : retrait de sécurité simulé.");
  await confirmFields(op, "wd-su", owner.totp);
  await w.getByRole("button", { name: "Retirer par sécurité" }).click();
  await expect(op.locator("#publication")).toContainText("43 leçon(s) disponible(s) maintenant");
  expect(await db.available()).toBe(43);
  await open(op, "Rétablir des leçons retirées");
  await confirmFields(op, "rt-su", owner.totp);
  await op.getByRole("button", { name: "Rétablir", exact: true }).click();
  await expect(op.locator("#publication")).toContainText("44 leçon(s) disponible(s) maintenant");
  expect(await db.ownerAcceptances()).toBe(0);
  expect(await dbQuery<{ n: number }>("select count(*)::int as n from owner_decision where decision_kind = 'fixture_authorization'")).toEqual([{ n: 0 }]);
  await pa.context().close();
  await op.context().close();
});
