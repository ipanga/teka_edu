import { registerPrivate } from "../e2e/support/secrets";
/**
 * Phase 3D.3 French editorial area (/pedagogie) end to end, in the SEPARATE editorial invocation
 * (playwright.editorial.config.ts, `npm run test:e2e:editorial`): the REAL production Next server
 * started in the explicit editorial fixture mode (TEKA_EDITORIAL_FEATURE=fixture, TEKA_ENV test)
 * on this run's own disposable teka_e2e_* database, PostgreSQL under FORCE RLS, Mailpit, Chromium.
 * The default invocation (feature OFF) keeps its closed /pedagogie regressions (mfa.spec,
 * security.spec) unchanged.
 *
 * Real everything: registrations through the UI and Mailpit, staff roles through the labelled
 * migrator fixture grant (no real staff provisioning), REAL MFA enrolment and sign-in, REAL
 * step-up proofs with REAL TOTP time (no forged session, proof, or counter rewind). Content is
 * the FICTIONAL month of tests/fixtures/editorial, decided by a 'fixture_authorization' only:
 * never an owner acceptance, never real lessons.
 *
 * Covered: access (anonymous, parent, Superadmin closed; /admin closed; malformed identifiers);
 * month creation; JSON import with the pre-import warning, a deliberately deferred file read
 * (A then B, B resolves then A: B kept) and a failed read (no import request); computed coverage
 * 22 + 22; complete lesson preview with traceability and TWO different images at one place
 * (manual gallery, both reachable, own alt text) and the A4 print; gates, findings across the
 * revision lineage, refused « prêt » with an open blocking finding, changes requested, a
 * resolution bound to a later revision; the owner's presentation, a stale presentation refused;
 * the identity confirmation as ONE locked flow (no second confirmation, no editorial request
 * after a hidden page or a navigation away during a held confirmation); a decision whose answer
 * is lost AFTER commit, then a replay refused because the session ended (unresolved, never « not
 * recorded »), then the EXACT same request after a new sign-in (same key, no new proof):
 * one decision, words VERBATIM; an ordinary finding whose answer is lost after commit, replayed by
 * the old page while ANOTHER editorial account is signed in (refused, unresolved, still one
 * finding), the other account's own request created normally, then the original account signed in
 * again resolves the exact request (same key, no proof); hidden then visible; parents' current lesson vs the PINNED
 * session lesson and its pinned catch-up source with their own historical alt text (same bytes,
 * corrected descriptor); another household refused; withdrawal and restore with honest counts.
 * Four widths with axe on editorial views (safe screenshots: no secret, no family value) and on
 * family views without any media (auditNoMedia).
 *
 * Privacy: secrets imported first, guarded `liveTest` (every /api/ answer registered before
 * delivery), children's names kept in ./support/private and registered on load.
 */
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { expect, type BrowserContext, type Page } from "@playwright/test";
import { audit, auditNoMedia, OUT_3B, VIEWPORTS } from "../e2e/audit";
import { adultWithHousehold, e2eFixtureUrl, fixtureQuery, PASSWORD } from "../e2e/support";
import { guardedPage, guardOf, http, liveTest, test } from "../e2e/support/live";
import { enrolThroughUi, fillSecret, lateAnswer, mfaLogin, staffAdult, type StaffRole, type Totp } from "../e2e/support/mfa";
import { backdateOpenEnrollment, setLearningClock } from "../fixtures/learning/seed";
import { ALT_A_CORRECTED, IMAGE_A, IMAGE_B, monthFile } from "./support/package";
import { EDITORIAL_CHILD_NAMES as N, editorialPrivateLiterals } from "./support/private";

test.use({ screenshot: "off", trace: "off", video: "off" });
for (const v of editorialPrivateLiterals()) registerPrivate(v);
test.describe.configure({ mode: "serial", timeout: 1_800_000 });

const REPORT = "editorial-a11y-results.json";
const FAMILY_REPORT = "editorial-family-a11y-results.json";
const PKG = "TK-PKG-2026-09-FICTIF";
const TODAY = "2026-09-03";
const UNKNOWN = "Résultat inconnu.";
const STILL_UNKNOWN = "Résultat toujours inconnu.";

test.beforeAll(async () => {
  await setLearningClock(e2eFixtureUrl(), TODAY);
});
test.afterAll(async () => {
  await setLearningClock(e2eFixtureUrl(), null);
});

type Staff = { email: string; userId: string; totp: Totp };

/** A fictional staff adult: real registration, labelled fixture grant, real enrolment and MFA sign-in. */
async function staff(page: Page, request: Parameters<typeof staffAdult>[1], label: string, role: StaffRole): Promise<Staff> {
  const s = await staffAdult(page, request, label, role);
  // The account id travels in the editorial requests' expected-actor header: never in any output.
  registerPrivate(s.userId);
  const { totp } = await enrolThroughUi(page, s.email);
  await mfaLogin(page, s.email, totp);
  await expect(page).toHaveURL(/\/app\/compte$/);
  return { ...s, totp };
}

/** Editorial views: four widths, axe, safe screenshots (no secret field filled, no family value). */
async function audit4(page: Page, name: string) {
  for (const vp of VIEWPORTS) await audit(page, name, vp, REPORT);
  await page.setViewportSize({ width: 1440, height: 900 });
}

/** Family views: four widths, axe, NO media. */
async function audit4NoMedia(page: Page, name: string) {
  for (const vp of VIEWPORTS) await auditNoMedia(page, name, vp, [], FAMILY_REPORT);
  await page.setViewportSize({ width: 1440, height: 900 });
}

/** Every /api/ request of a page (method, path, Idempotency-Key, expected actor): kept in test memory only. */
function requests(page: Page) {
  const seen: { method: string; path: string; key: string | null; actor: string | null }[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    const h = r.headers();
    if (u.pathname.startsWith("/api/")) seen.push({ method: r.method(), path: u.pathname, key: h["idempotency-key"] ?? null, actor: h["x-teka-editorial-actor"] ?? null });
  });
  return {
    count: (re: RegExp, method = "POST") => seen.filter((s) => s.method === method && re.test(s.path)).length,
    keys: (re: RegExp) => seen.filter((s) => s.method === "POST" && re.test(s.path)).map((s) => s.key),
    actors: (re: RegExp) => seen.filter((s) => s.method === "POST" && re.test(s.path)).map((s) => s.actor),
  };
}
const STEP_UP = /^\/api\/v1\/account\/step-up$/;
const DECISION = /^\/api\/v1\/editorial\/presentations\/[0-9a-f-]{36}\/decision$/;
const IMPORT = /^\/api\/v1\/editorial\/packages\/[^/]+\/revisions$/;
const FINDING = /^\/api\/v1\/editorial\/revisions\/[0-9a-f-]{36}\/findings$/;

/**
 * The workflow state the SERVER shows for the revision (its pill), after a refresh. A form whose
 * control is no longer offered unmounts with its own feedback: the page's state is what counts.
 */
async function stateIs(page: Page, label: string) {
  await expect(page.locator(".page-head .pill").first()).toHaveText(label);
}

/** Opens a <details> disclosure by its summary text (no-op when already open). */
async function open(page: Page, summary: string) {
  const d = page.locator("details", { has: page.locator("summary", { hasText: summary }) }).first();
  if ((await d.getAttribute("open")) === null) await d.locator("summary").first().click();
  return d;
}

/** The identity confirmation fields of one sensitive form (password, then a NEW real code). */
async function confirmFields(page: Page, prefix: string, totp: Totp) {
  await page.locator(`#${prefix}-pw`).fill(PASSWORD);
  await fillSecret(page, `#${prefix}-code`, () => totp.next(), "code de confirmation");
}

async function cookieOf(context: BrowserContext): Promise<string> {
  return (await context.cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
}

/** A verified parent with a household and ONE fictional PS child (real API), enrollment backdated. */
async function family(page: Page, request: Parameters<typeof adultWithHousehold>[1], label: string, name: string) {
  await adultWithHousehold(page, request, label, "Foyer fictif éditorial");
  const cookie = await cookieOf(page.context());
  const me = JSON.parse((await http("GET", "/api/v1/me", { cookie })).text) as { memberships: { householdId: string; role: string }[] };
  const hid = me.memberships.find((m) => m.role === "owner")!.householdId;
  registerPrivate(hid);
  const r = await http("POST", `/api/v1/households/${hid}/children`, { cookie, headers: { "idempotency-key": randomUUID() }, json: { preferredName: name, level: "PS", academicYear: "2026-2027", startDate: null } });
  expect(r.status).toBe(201);
  const id = (JSON.parse(r.text) as { child: { id: string } }).child.id;
  registerPrivate(id);
  await backdateOpenEnrollment(e2eFixtureUrl(), id, "2026-08-25T08:00:00+01:00");
  return { cookie, childId: id };
}

/** The alt texts of the images an element holds (DOM order), and whether each really decoded. */
async function images(scope: ReturnType<Page["locator"]>) {
  return scope.locator("img").evaluateAll((els) => els.map((e) => ({ alt: e.getAttribute("alt"), loaded: (e as HTMLImageElement).complete && (e as HTMLImageElement).naturalWidth > 0 })));
}

const db = {
  decisions: async (revNo: number) =>
    (await fixtureQuery<{ n: number }>("select count(*)::int as n from owner_decision d join package_revision r on r.id = d.package_revision_id where r.package_id = $1 and r.revision_no = $2", [PKG, revNo]))[0]!.n,
  sameWords: async (revNo: number, words: string) =>
    (await fixtureQuery<{ same: boolean }>("select d.owner_words = $3 as same from owner_decision d join package_revision r on r.id = d.package_revision_id where r.package_id = $1 and r.revision_no = $2", [PKG, revNo, words]))[0]?.same === true,
  lessons: async (revNo: number) =>
    (await fixtureQuery<{ n: number }>("select count(*)::int as n from lesson_revision l join package_revision r on r.id = l.package_revision_id where r.package_id = $1 and r.revision_no = $2", [PKG, revNo]))[0]!.n,
  available: async () =>
    (await fixtureQuery<{ n: number }>("select count(*)::int as n from published_lesson p join package_revision r on r.id = p.package_revision_id where r.package_id = $1 and public.teka_lesson_revision_is_publishable(p.lesson_revision_id)", [PKG]))[0]!.n,
  /** Findings of one revision with exactly this body, and their authors (ground truth, test memory only). */
  findings: async (revNo: number, text: string) =>
    (
      await fixtureQuery<{ actor: string }>(
        "select f.actor_user_id::text as actor from editorial_finding f join package_revision r on r.id = f.package_revision_id where r.package_id = $1 and r.revision_no = $2 and f.body = $3",
        [PKG, revNo, text],
      )
    ).map((x) => x.actor),
};

liveTest("fixture mode, access: anonymous goes to sign-in; parents and Superadmin get the closed area and no editorial data; /admin stays closed", async ({ page, request, browser }) => {
  // Anonymous: pages go to sign-in (also with a malformed identifier), the API answers 401.
  for (const p of ["/pedagogie", "/pedagogie/paquet/%25", "/pedagogie/revision/x"]) expect((await http("GET", p)).status, p).toBe(303);
  expect((await http("GET", "/api/v1/editorial/packages")).status).toBe(401);

  // A parent: the closed state, no editorial view, the API refuses.
  await adultWithHousehold(page, request, "ed.access.parent", "Foyer fictif accès");
  for (const p of ["/pedagogie", "/pedagogie/paquet/2026-09", "/pedagogie/paquet/%25"]) {
    const res = await page.goto(p);
    expect(res?.status(), p).toBe(403);
    await expect(page.getByText("Votre compte parent n’y a pas accès.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Paquets mensuels" })).toHaveCount(0);
  }
  expect((await http("GET", "/api/v1/editorial/packages", { cookie: await cookieOf(page.context()) })).status).toBe(403);

  // Superadmin (real MFA session): never an editorial role.
  const sp = await guardedPage(browser);
  await staff(sp, request, "ed.access.sa", "superadmin");
  for (const p of ["/pedagogie", "/pedagogie/paquet/%25"]) {
    const res = await sp.goto(p);
    expect(res?.status(), p).toBe(403);
    await expect(sp.getByText("Votre rôle ne donne pas accès à l’administration pédagogique.")).toBeVisible();
  }
  expect((await sp.goto("/admin"))?.status()).toBe(403);
  expect((await http("GET", "/api/v1/editorial/packages", { cookie: await cookieOf(sp.context()) })).status).toBe(403);
  await sp.context().close();
});

liveTest("editorial lifecycle in French: import, review, lineage, presentation, locked confirmation, lost answer, decision, visibility, parents' historical illustrations, withdrawal and restore", async ({ page, request, browser }) => {
  /* ------------------------------------------------------------------ pedagogical admin */
  const ped = await staff(page, request, "ed.ped", "pedagogical_admin");
  const pedSeen = requests(page);
  const home = await page.goto("/pedagogie");
  expect(home?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1, name: "Paquets mensuels" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Rôle de votre session" })).toContainText("Administration pédagogique");
  // The header names the role only, never the staff e-mail address.
  await expect(page.getByText(ped.email)).toHaveCount(0);
  // Skip link first, then the main region.
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Aller au contenu" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("main#main")).toBeFocused();
  await audit4(page, "editorial-home");
  expect((await page.goto("/admin"))?.status()).toBe(403);
  // Unknown or malformed identifiers: an honest « introuvable » view, never a 500.
  for (const [p, title] of [
    ["/pedagogie/paquet/%25", "Paquet introuvable"],
    ["/pedagogie/paquet/2026-09", "Paquet introuvable"],
    ["/pedagogie/revision/00000000-0000-4000-8000-000000000000", "Révision introuvable"],
    ["/pedagogie/nulle-part", "Page introuvable"],
  ] as const) {
    const res = await page.goto(p);
    expect(res?.status(), p).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  }

  // Create September (PS and GS together).
  await page.goto("/pedagogie");
  await page.getByRole("button", { name: "Créer le paquet de septembre 2026 (PS et GS)" }).click();
  await expect(page).toHaveURL(new RegExp(`/pedagogie/paquet/${PKG}$`));
  await expect(page.getByRole("heading", { level: 1, name: "Paquet de septembre 2026" })).toBeVisible();
  await expect(page.getByText("22 en petite section · 22 en grande section")).toBeVisible();

  // Import: a deferred read of file A, then file B; B resolves first, then A: B stays.
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    // The real bytes of a file, read without the (replaced) method.
    const read = (f: File) => new Response(f).text();
    File.prototype.text = function (this: File) {
      if (this.name === "paquet-a.json")
        return new Promise<string>((resolve, reject) => {
          w.__tekaReleaseA = () =>
            read(this).then((t) => {
              resolve(t);
              w.__tekaReadA = "done";
            }, reject);
        });
      if (this.name === "illisible.json") return Promise.reject(new DOMException("lecture refusée (test)", "NotReadableError"));
      return read(this);
    };
  });
  const full = await monthFile("2026-09");
  const partial = await monthFile("2026-09", { levels: ["PS"], variant: "ancien" });
  const file = page.locator("#import-file");
  const importButton = page.getByRole("button", { name: "Importer comme révision n°1" });
  await expect(page.getByText("Avant d’importer :")).toBeVisible();
  await expect(page.locator("#import-file-hint")).toContainText("moins de 4 Mio");
  await file.setInputFiles({ name: "paquet-a.json", mimeType: "application/json", buffer: Buffer.from(partial) });
  await expect(page.getByText("Lecture du fichier « paquet-a.json »…")).toBeVisible();
  await expect(importButton).toBeDisabled();
  await file.setInputFiles({ name: "paquet-b.json", mimeType: "application/json", buffer: Buffer.from(full) });
  const preview = page.getByRole("region", { name: "Contenu du fichier « paquet-b.json »" });
  await expect(preview).toBeVisible();
  await expect(preview).toContainText("22 leçon(s) sur 22 créneau(x) éligibles");
  await page.evaluate(() => (window as unknown as { __tekaReleaseA: () => void }).__tekaReleaseA());
  await page.waitForFunction(() => (window as unknown as Record<string, unknown>).__tekaReadA === "done");
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await expect(preview).toBeVisible();
  await expect(page.getByText("paquet-a.json")).toHaveCount(0);
  // A failed read: a French recovery, nothing to import, no request.
  await file.setInputFiles({ name: "illisible.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  await expect(page.getByRole("alert").filter({ hasText: "n’a pas pu être lu par le navigateur" })).toBeVisible();
  await expect(importButton).toBeDisabled();
  expect(pedSeen.count(IMPORT)).toBe(0);
  await file.setInputFiles({ name: "paquet-b.json", mimeType: "application/json", buffer: Buffer.from(full) });
  await expect(preview).toBeVisible();
  await audit4(page, "editorial-package-import-preview");
  await importButton.click();
  await expect(page).toHaveURL(/\/pedagogie\/revision\/[0-9a-f-]{36}$/);
  const rev1 = page.url();
  expect(pedSeen.count(IMPORT)).toBe(1);
  // The imported payload is B (both levels), never the late A (PS only).
  expect(await db.lessons(1)).toBe(44);

  // Revision 1: computed coverage, lessons, then the complete preview of an illustrated lesson.
  await expect(page.getByRole("heading", { level: 1, name: "Révision n°1 · septembre 2026" })).toBeVisible();
  const coverage = page.locator("#couverture");
  await expect(coverage.getByText("22 / 22")).toHaveCount(2);
  await expect(coverage).toContainText("Réussi");
  await expect(page.locator("#lecons a[href*='/lecon/']")).toHaveCount(44);
  // Admin UX: the next step of THIS role, the six steps, the date-paired navigation (its links end in
  // #main, so the per-level preview links above stay unique), keyboard activation of the next action.
  const nextStep = page.getByRole("region", { name: "Prochaine étape" });
  await expect(nextStep).toContainText("Envoyer la révision en revue");
  await expect(nextStep).toContainText("Pour votre rôle");
  await expect(nextStep.getByRole("list", { name: "Étapes du circuit mensuel" }).getByRole("listitem")).toHaveCount(6);
  await expect(page.locator("#par-date a[href*='/lecon/']")).toHaveCount(44);
  await expect(page.locator("#par-date a[href$='/lecon/GS/2026-09-03#main']")).toHaveCount(1);
  await nextStep.getByRole("link", { name: "Aller à l’étape « Préparer la décision »" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#circuit$/);
  await page.locator("a[href$='/lecon/PS/2026-09-03']").click();
  await expect(page.getByRole("heading", { level: 1, name: "[FICTIF] Leçon de test PS 2026-09-03" })).toBeVisible();
  await expect(page.locator(".ed-activity")).toHaveCount(4);
  await expect(page.getByText("objectif introuvable dans le programme")).toHaveCount(0);
  // Two different images at the lesson level and at activity 2: both reachable, own alt text.
  const galleries = page.locator(".lesson-gallery");
  await expect(galleries).toHaveCount(2);
  const lessonGallery = page.getByRole("group", { name: "Illustrations de la leçon" });
  expect((await images(lessonGallery)).map((i) => i.alt)).toEqual([IMAGE_A.altFr, IMAGE_B.altFr]);
  await expect(lessonGallery.getByRole("img", { name: IMAGE_A.altFr })).toBeVisible();
  await expect(lessonGallery.getByRole("img", { name: IMAGE_B.altFr })).toBeHidden();
  await lessonGallery.getByRole("button", { name: "Illustration suivante" }).focus();
  await page.keyboard.press("Enter");
  await expect(lessonGallery.getByRole("status")).toHaveText("Illustration 2 sur 2");
  await expect(lessonGallery.getByRole("img", { name: IMAGE_B.altFr })).toBeVisible();
  await expect(lessonGallery.getByRole("img", { name: IMAGE_A.altFr })).toBeHidden();
  const act2 = page.getByRole("group", { name: "Illustrations de l’activité 2" });
  expect((await images(act2)).map((i) => i.alt)).toEqual([IMAGE_A.altFr, IMAGE_B.altFr]);
  await expect(page.getByText("Illustrations de cette leçon : provenance")).toBeVisible();
  // Admin UX: the same date in the other level; the remarque form of the preview prefills only the
  // lesson (safe context), never the severity or the text (it is submitted at the end, on revision 3).
  await expect(page.getByRole("link", { name: "Même jour en grande section" })).toHaveAttribute("href", /\/lecon\/GS\/2026-09-03#main$/);
  const fromPreview = await open(page, "Signaler une remarque sur cette leçon");
  await expect(fromPreview.getByLabel("Leçon concernée (facultatif)")).toHaveValue("PS:2026-09-03");
  await expect(fromPreview.getByLabel("Gravité")).toHaveValue("");
  await expect(fromPreview.getByLabel("Remarque", { exact: true })).toHaveValue("");
  await audit4(page, "editorial-lesson-preview");
  // A4 print: chrome hidden, FICTIF stamp, EVERY image (gallery ones included), as many pages as needed.
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".print-stamp")).toBeVisible();
  await expect(page.locator(".ed-head")).toBeHidden();
  await expect(page.locator(".ed-noprint")).toBeHidden();
  await expect(page.locator(".lesson-gallery-nav").first()).toBeHidden();
  const printed = await images(page.locator("main"));
  expect(printed.length).toBe(4);
  await expect(page.locator("main img:visible")).toHaveCount(4);
  expect(printed.every((i) => i.loaded)).toBe(true);
  // PRINT-PAGINATION-01, computed by Chromium in print media: the lesson cards flow across pages, and each activity's
  // opening (title, kind and duration line, then its guide and first step) is held together.
  const breaks = await page.evaluate(() => ({
    cards: [...new Set([...document.querySelectorAll(".ed-lesson .card")].map((c) => getComputedStyle(c).breakInside))],
    openings: [...document.querySelectorAll(".ed-lesson .ed-activity")].map((a) => {
      const guide = a.querySelector(":scope > h3 + p + .stack");
      const steps = guide?.querySelector(":scope > .steps:first-child");
      return [guide && getComputedStyle(guide).breakBefore, steps && getComputedStyle(steps).breakBefore];
    }),
  }));
  expect(breaks).toEqual({ cards: ["auto"], openings: Array(4).fill(["avoid", "avoid"]) });
  const pdf = await page.pdf({ format: "A4", preferCSSPageSize: true });
  const pages = (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  expect(pages).toBeGreaterThan(1);
  writeFileSync(path.join(OUT_3B, "editorial-lesson-PS-2026-09-03-A4.pdf"), pdf);
  await page.emulateMedia({ media: "screen" });

  // Review of revision 1: submit, three declared gates (the computed one exists), ready.
  await page.goto(rev1);
  await stateIs(page, "Brouillon");
  // The lesson-body print rules do not reach the revision page: its cards stay whole in print.
  await page.emulateMedia({ media: "print" });
  expect(await page.locator(".ed-main .card").evaluateAll((cs) => [...new Set(cs.map((c) => getComputedStyle(c).breakInside))])).toEqual(["avoid"]);
  await page.emulateMedia({ media: "screen" });
  await page.getByRole("button", { name: "Envoyer en revue" }).click();
  await stateIs(page, "En revue");
  await declareGates(page);
  await page.getByRole("button", { name: "Marquer prêt pour la décision" }).click();
  await stateIs(page, "Prêt pour la décision");
  // The pedagogical administration never decides.
  await expect(page.getByText("Décision finale : réservée à la personne responsable du contenu.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Ouvrir la présentation pour décision" })).toHaveCount(0);
  // Admin UX: another role acts next; the checks alone never make the month accepted.
  await expect(page.getByRole("region", { name: "Prochaine étape" })).toContainText("Un autre rôle agit");
  await expect(page.getByRole("region", { name: "Prochaine étape" })).toContainText("En attente de la décision");
  await audit4(page, "editorial-revision-ready-admin");
  // The dashboard: the month's facts and nothing waiting for this role.
  await page.goto("/pedagogie");
  const sept = page.locator("#mois-2026-09");
  for (const t of ["Prêt pour la décision", "PS 22 / 22 · GS 22 / 22", "Pédagogique : réussi (simulation)", "Aucune ouverte", "Aucune décision", "Prochaine étape : En attente de la décision"]) await expect(sept).toContainText(t);
  await expect(page.getByRole("region", { name: "À faire maintenant" })).toContainText("Rien n’attend votre rôle");
  await audit4(page, "editorial-dashboard-ready-admin");
  await page.goto(rev1);

  /* ------------------------------------------------------------------- editorial owner */
  const op = await guardedPage(browser);
  const owner = await staff(op, request, "ed.owner", "editorial_owner");
  const ownSeen = requests(op);
  // Admin UX: the owner's dashboard names the owner's own next action; the revision page offers it.
  await op.goto("/pedagogie");
  await expect(op.getByRole("region", { name: "À faire maintenant" })).toContainText("septembre 2026 · Ouvrir la présentation pour décision");
  await audit4(op, "editorial-dashboard-ready-owner");
  await op.goto(rev1);
  await expect(op.getByRole("list", { name: "Rôle de votre session" })).toContainText("Responsable du contenu");
  await expect(op.getByRole("region", { name: "Prochaine étape" })).toContainText("Pour votre rôle");
  await audit4(op, "editorial-revision-ready-owner");
  await op.getByRole("button", { name: "Ouvrir la présentation pour décision" }).click();
  await expect(op.getByRole("heading", { name: "Dossier présenté pour décision" })).toBeVisible();
  await expect(op.getByText("Vous n’avez rien à recopier")).toBeVisible();
  const words1 = "[FICTIF] Je   choisis ces trois leçons\npour l’essai local, masquées d’abord.  ";
  const fillDecision = async () => {
    await op.getByLabel("Votre décision", { exact: true }).selectOption({ label: "Acceptation partielle (leçons choisies)" });
    for (const l of ["PS · 2 septembre 2026", "PS · 3 septembre 2026", "GS · 3 septembre 2026"]) await op.locator("label.choice", { hasText: l }).locator("input").check();
    await op.getByLabel("Visibilité pour les familles").selectOption({ label: "Acceptée mais masquée aux familles" });
    await op.getByLabel("Votre décision, avec vos propres mots").fill(words1);
  };
  const decide = op.getByRole("button", { name: "Enregistrer ma décision" });

  // (1) A held confirmation answer: the WHOLE form is locked and shows progress; a second submit
  // does nothing; the page is then hidden (simulated pagehide / pageshow) and the late answer
  // never leads to an editorial request.
  await fillDecision();
  await confirmFields(op, "dec-su", owner.totp);
  const held = lateAnswer(op, "/api/v1/account/step-up");
  await decide.click();
  await held.fetched;
  expect(await held.server).toBe(200);
  await expect(op.getByRole("status").filter({ hasText: "Vérification de votre identité en cours" })).toBeVisible();
  await expect(decide).toBeDisabled();
  await expect(op.getByLabel("Votre décision, avec vos propres mots")).toBeDisabled();
  await expect(op.getByLabel("Votre décision", { exact: true })).toBeDisabled();
  await expect(op.locator("#dec-su-pw")).toHaveValue("");
  await expect(op.locator("#dec-su-code")).toHaveValue("");
  await op.locator("form", { has: op.locator("#dec-words") }).evaluate((f) => (f as HTMLFormElement).requestSubmit());
  expect(ownSeen.count(STEP_UP)).toBe(1);
  await op.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });
  held.release();
  expect(await held.delivered).toBe(true);
  await expect(op.getByRole("alert").filter({ hasText: "la demande n’a pas été envoyée" })).toBeVisible();
  expect(ownSeen.count(DECISION)).toBe(0);
  expect(await db.decisions(1)).toBe(0);

  // (2) A held confirmation answer, then a REAL navigation away: still no editorial request.
  await confirmFields(op, "dec-su", owner.totp);
  const held2 = lateAnswer(op, "/api/v1/account/step-up");
  await decide.click();
  await held2.fetched;
  expect(await held2.server).toBe(200);
  await op.goto(rev1);
  held2.release();
  await held2.delivered;
  await expect(op.getByRole("heading", { name: "Dossier présenté pour décision" })).toBeVisible();
  expect(ownSeen.count(DECISION)).toBe(0);
  expect(await db.decisions(1)).toBe(0);
  expect(ownSeen.count(STEP_UP)).toBe(2);

  // (3) The decision commits but its answer is LOST: unknown, the exact request kept and locked.
  await fillDecision();
  await confirmFields(op, "dec-su", owner.totp);
  const lost = guardOf(op.context()).plan(DECISION, "after-abort", { method: "POST" });
  await decide.click();
  expect(await lost.server).toBe(201);
  const feedback = op.locator("#dec-out");
  await expect(feedback).toContainText(UNKNOWN);
  await expect(feedback).toContainText("Acceptation partielle (leçons choisies) (3 leçon(s))");
  await expect(decide).toBeDisabled();
  await expect(op.getByLabel("Votre décision, avec vos propres mots")).toBeDisabled();
  expect(await db.decisions(1)).toBe(1);
  // The session then ends (signed out in another tab): the exact replay is refused 401. The page
  // keeps the outcome UNRESOLVED (never « not recorded »), stays here, asks for no new proof.
  const tab = await op.context().newPage();
  await tab.goto("/pedagogie");
  await tab.getByRole("button", { name: "Se déconnecter" }).first().click();
  await expect(tab).toHaveURL(/\/connexion\?etat=deconnecte$/);
  await feedback.getByRole("button", { name: "Renvoyer exactement la même demande" }).click();
  await expect(feedback).toContainText(STILL_UNKNOWN);
  await expect(feedback).toContainText("votre accès a changé");
  await expect(feedback).not.toContainText("n’a pas été enregistrée");
  await expect(op).toHaveURL(rev1);
  await expect(decide).toBeDisabled();
  // A new sign-in (other tab), then the SAME request: the stored answer, no new proof.
  await mfaLogin(tab, owner.email, owner.totp);
  await expect(tab).toHaveURL(/\/app\/compte$/);
  await feedback.getByRole("button", { name: "Renvoyer exactement la même demande" }).click();
  const decided = op.locator("#decision");
  await expect(decided.getByText("Autorisation de test fictive (essai local, pas une acceptation réelle)")).toBeVisible();
  const keys = ownSeen.keys(DECISION);
  expect(keys.length).toBe(3);
  expect(new Set(keys).size).toBe(1);
  expect(ownSeen.count(STEP_UP)).toBe(3);
  expect(await db.decisions(1)).toBe(1);
  expect(await db.sameWords(1, words1)).toBe(true);
  // The words are shown EXACTLY (spaces and line breaks kept).
  expect(await decided.locator("dd.ed-words").first().evaluate((e) => e.textContent)).toBe(words1);
  await tab.close();
  await audit4(op, "editorial-revision-decided");

  // Hidden acceptance made visible with the owner's own words (fresh confirmation).
  await open(op, "Rendre cette acceptation visible aux familles");
  await op.getByLabel("Votre accord pour rendre visible, avec vos propres mots").fill("[FICTIF] D’accord pour rendre visibles ces trois leçons (essai local).");
  await confirmFields(op, "vis-su", owner.totp);
  await op.getByRole("button", { name: "Rendre visible dans l’application des familles" }).click();
  await expect(op.locator("#decision")).toContainText("Rendue visible");
  await expect(op.locator("#decision")).toContainText("[FICTIF] D’accord pour rendre visibles ces trois leçons (essai local).");
  expect(await db.available()).toBe(3);

  /* ------------------------------------------------------------------------- families */
  const pa = await guardedPage(browser);
  registerPrivate(N.childA);
  const fa = await family(pa, request, "ed.parent.a", N.childA);
  const lessonUrl = `/app/enfants/${fa.childId}/lecon/PS/2026-09-03`;
  await pa.goto(lessonUrl);
  await expect(pa.getByRole("heading", { level: 1, name: "[FICTIF] Leçon de test PS 2026-09-03" })).toBeVisible();
  const familyGallery = pa.getByRole("group", { name: "Illustrations de la leçon" });
  const shown1 = await images(familyGallery);
  expect(shown1.map((i) => i.alt)).toEqual([IMAGE_A.altFr, IMAGE_B.altFr]);
  // No creator caption on family screens.
  await expect(pa.locator(".lesson-figure figcaption")).toHaveCount(0);
  await audit4NoMedia(pa, "editorial-family-lesson");
  await pa.getByRole("button", { name: "Commencer la séance" }).click();
  await expect(pa).toHaveURL(/\/seance\/[0-9a-f-]{36}/);
  const sessionUrl = pa.url();
  const sessionId = /\/seance\/([0-9a-f-]{36})/.exec(sessionUrl)![1]!;
  registerPrivate(sessionId);
  // A catch-up block of 2026-09-02 (pinned source revision 1) recorded in this session.
  const cu = await http("POST", `/api/v1/sessions/${sessionId}/events`, {
    cookie: fa.cookie,
    headers: { "idempotency-key": randomUUID() },
    json: { kind: "activity_done", activityIndex: 2, actualDate: TODAY, catchUp: { plannedLesson: { level: "PS", date: "2026-09-02" }, activityIndex: 2 } },
  });
  expect(cu.status).toBeLessThan(300);
  // Another household never reads this child's images or session.
  const pb = await guardedPage(browser);
  registerPrivate(N.childB);
  const fb = await family(pb, request, "ed.parent.b", N.childB);
  expect((await http("GET", `/api/v1/children/${fa.childId}/illustrations/${IMAGE_A.mediaSha256}`, { cookie: fb.cookie })).status).toBe(404);
  expect((await http("GET", `/api/v1/sessions/${sessionId}`, { cookie: fb.cookie })).status).toBe(404);
  await pb.context().close();

  /* ----------------------------------- revision 2: same bytes, corrected alt; blocking finding */
  await page.goto(`/pedagogie/paquet/${PKG}`);
  await expect(page.getByText("3 leçon(s) de ce mois sont disponibles maintenant pour de nouvelles séances")).toBeVisible();
  await page.locator("#import-file").setInputFiles({ name: "paquet-r2.json", mimeType: "application/json", buffer: Buffer.from(await monthFile("2026-09", { altA: ALT_A_CORRECTED, variant: "r2" })) });
  await page.getByRole("button", { name: "Importer comme révision n°2" }).click();
  await expect(page).toHaveURL(/\/pedagogie\/revision\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name: "Révision n°2 · septembre 2026" })).toBeVisible();
  // A newer revision stops NEW starts at once; the pinned session keeps its lesson.
  await pa.goto(lessonUrl);
  await expect(pa.getByRole("heading", { level: 1, name: "Leçon en préparation" })).toBeVisible();
  await page.getByRole("button", { name: "Envoyer en revue" }).click();
  await stateIs(page, "En revue");
  await declareGates(page);
  await open(page, "Enregistrer une remarque");
  await page.getByLabel("Gravité").selectOption({ label: "Bloquante" });
  await page.getByLabel("Type", { exact: true }).selectOption({ label: "Sécurité" });
  await page.getByLabel("Leçon concernée (facultatif)").selectOption({ label: "PS · 3 septembre 2026" });
  await page.getByLabel("Activité (facultatif)").selectOption({ label: "Activité 2" });
  await page.getByLabel("Remarque", { exact: true }).fill("[FICTIF] Remarque bloquante de test : revoir l’activité 2.");
  await page.getByRole("button", { name: "Enregistrer la remarque" }).click();
  await expect(page.getByText("Remarque enregistrée sur cette révision.")).toBeVisible();
  await page.getByRole("button", { name: "Marquer prêt pour la décision" }).click();
  await expect(page.locator("#circuit").getByRole("alert")).toContainText("Une remarque bloquante reste ouverte");
  await stateIs(page, "En revue");
  await page.getByRole("button", { name: "Demander des corrections" }).click();
  await stateIs(page, "Corrections demandées");

  /* -------------------------------- revision 3: correction, lineage, stale presentation, decision */
  await page.goto(`/pedagogie/paquet/${PKG}`);
  await page.locator("#import-file").setInputFiles({ name: "paquet-r3.json", mimeType: "application/json", buffer: Buffer.from(await monthFile("2026-09", { altA: ALT_A_CORRECTED, variant: "r3" })) });
  await page.getByRole("button", { name: "Importer comme révision n°3" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Révision n°3 · septembre 2026" })).toBeVisible();
  const rev3 = page.url();
  const findings = page.locator("#remarques");
  await expect(findings).toContainText("Révision n°2 (antérieure)");
  await expect(findings).toContainText("Ouverte");
  await open(page, "Traiter cette remarque");
  await findings.getByLabel("Traitement").selectOption({ label: "Corrigée" });
  await findings.getByLabel("Révision qui apporte la correction").selectOption({ label: "Révision n°3" });
  await findings.getByLabel("Explication").fill("[FICTIF] Corrigé dans la révision 3 (essai).");
  await findings.getByRole("button", { name: "Enregistrer le traitement" }).click();
  await expect(findings.locator("strong", { hasText: "Corrigée" })).toBeVisible();
  await expect(findings).toContainText("(révision n°3)");
  await page.getByRole("button", { name: "Envoyer en revue" }).click();
  await stateIs(page, "En revue");
  await declareGates(page);
  await page.getByRole("button", { name: "Marquer prêt pour la décision" }).click();
  await stateIs(page, "Prêt pour la décision");
  await audit4(page, "editorial-revision-ready");

  // The owner presents; a review element recorded AFTERWARDS makes that presentation stale.
  await op.goto(rev3);
  await op.getByRole("button", { name: "Ouvrir la présentation pour décision" }).click();
  await expect(op.getByRole("heading", { name: "Dossier présenté pour décision" })).toBeVisible();
  await page.goto(rev3);
  await open(page, "Enregistrer une remarque");
  await page.getByLabel("Gravité").selectOption({ label: "Mineure" });
  await page.getByLabel("Type", { exact: true }).selectOption({ label: "Langue" });
  await page.getByLabel("Remarque", { exact: true }).fill("[FICTIF] Remarque mineure après la présentation.");
  await page.getByRole("button", { name: "Enregistrer la remarque" }).click();
  await expect(page.getByText("Remarque enregistrée sur cette révision.")).toBeVisible();
  await op.goto(rev3);
  await expect(op.getByText("Des éléments ont été enregistrés après cette présentation")).toBeVisible();
  const words3 = "[FICTIF] J’accepte tout le mois pour l’essai local.";
  await op.getByLabel("Votre décision", { exact: true }).selectOption({ label: "Acceptation complète" });
  // Admin remediation: visibility has no default; an acceptance without an explicit choice is refused in the form.
  await expect(op.getByLabel("Visibilité pour les familles")).toHaveValue("");
  await op.getByLabel("Votre décision, avec vos propres mots").fill(words3);
  await confirmFields(op, "dec-su", owner.totp);
  await decide.click();
  await expect(op.locator("#dec-vis-err")).toContainText("Choisissez explicitement la visibilité pour les familles.");
  expect(await db.decisions(3)).toBe(0);
  await op.getByLabel("Visibilité pour les familles").selectOption({ label: "Visible dans l’application des familles" });
  await expect(op.locator("#dec-vis-effect")).toContainText("deviennent disponibles pour les familles");
  // No confirmation secret in the capture: the refused attempt sent nothing, so the fields are simply emptied here.
  await op.locator("#dec-su-pw").fill("");
  await op.locator("#dec-su-code").fill("");
  await audit4(op, "editorial-decision-visibility-explicit");
  await confirmFields(op, "dec-su", owner.totp);
  await decide.click();
  await expect(op.locator("#dec-out")).toContainText("ouvrez une nouvelle présentation pour voir le dossier à jour");
  expect(await db.decisions(3)).toBe(0);
  await op.getByRole("button", { name: "Ouvrir une nouvelle présentation (dossier à jour)" }).click();
  await expect(op.getByText("Des éléments ont été enregistrés après cette présentation")).toHaveCount(0);
  await op.getByLabel("Votre décision", { exact: true }).selectOption({ label: "Acceptation complète" });
  await op.getByLabel("Visibilité pour les familles").selectOption({ label: "Visible dans l’application des familles" });
  await op.getByLabel("Votre décision, avec vos propres mots").fill(words3);
  await confirmFields(op, "dec-su", owner.totp);
  await decide.click();
  await expect(op.locator("#decision").getByText("Acceptation complète", { exact: true })).toBeVisible();
  expect(await db.sameWords(3, words3)).toBe(true);
  expect(await db.available()).toBe(44);

  // Parents: the CURRENT lesson shows the corrected descriptor of the same bytes; the PINNED
  // session lesson and its pinned catch-up source keep revision 1's own alt text.
  await pa.goto(lessonUrl);
  await expect(pa.getByRole("heading", { level: 1, name: "[FICTIF] Leçon de test PS 2026-09-03 (r3)" })).toBeVisible();
  const current = await images(pa.getByRole("group", { name: "Illustrations de la leçon" }));
  expect(current.map((i) => i.alt)).toEqual([ALT_A_CORRECTED, IMAGE_B.altFr]);
  await pa.goto(sessionUrl);
  await expect(pa.getByRole("heading", { level: 1 })).toBeVisible();
  const pinned = await images(pa.locator("main"));
  expect(pinned.length).toBeGreaterThan(0);
  expect(pinned.some((i) => i.alt === IMAGE_A.altFr)).toBe(true);
  expect(pinned.some((i) => i.alt === ALT_A_CORRECTED)).toBe(false);
  await audit4NoMedia(pa, "editorial-family-session-pinned");

  /* ------------- account switch: an ordinary finding whose answer is lost AFTER commit (Root D3-REPLAY-AFTER-ACCOUNT-SWITCH) */
  // A = the pedagogical administration, in a fresh browser context (a real MFA sign-in).
  const xa = await guardedPage(browser);
  await mfaLogin(xa, ped.email, ped.totp);
  await expect(xa).toHaveURL(/\/app\/compte$/);
  const xaSeen = requests(xa);
  await xa.goto(rev3);
  const fdA = await open(xa, "Enregistrer une remarque");
  const wordsA = "[FICTIF] Remarque de l’administration pédagogique (réponse perdue, test).";
  await fdA.getByLabel("Gravité").selectOption({ label: "Mineure" });
  await fdA.getByLabel("Type", { exact: true }).selectOption({ label: "Contenu" });
  await fdA.getByLabel("Remarque", { exact: true }).fill(wordsA);
  const lostFinding = guardOf(xa.context()).plan(FINDING, "after-abort", { method: "POST" });
  await fdA.getByRole("button", { name: "Enregistrer la remarque" }).click();
  expect(await lostFinding.server).toBe(201);
  const fdOut = fdA.locator("[id$='-out']");
  await expect(fdOut).toContainText(UNKNOWN);
  await expect(fdOut).toContainText("seulement avec le compte qui l’a envoyée");
  await expect(fdA.getByRole("button", { name: "Enregistrer la remarque" })).toBeDisabled();
  expect(await db.findings(3, wordsA)).toEqual([ped.userId]);
  // Another tab of the SAME browser signs out and signs in as B (the editorial owner: also a valid editorial role).
  const xb = await xa.context().newPage();
  const xbSeen = requests(xb);
  await xb.goto("/pedagogie");
  await xb.getByRole("button", { name: "Se déconnecter" }).first().click();
  await expect(xb).toHaveURL(/\/connexion\?etat=deconnecte$/);
  await mfaLogin(xb, owner.email, owner.totp);
  await expect(xb).toHaveURL(/\/app\/compte$/);
  // The old page re-sends A's EXACT request with B's cookies: the server refuses it; nothing is recorded for B,
  // the outcome stays unresolved (never « not recorded »), the form stays locked, nothing new is created.
  await fdOut.getByRole("button", { name: "Renvoyer exactement la même demande" }).click();
  await expect(fdOut).toContainText(STILL_UNKNOWN);
  await expect(fdOut).toContainText("un autre compte que celui de la première demande est maintenant connecté");
  await expect(fdOut).not.toContainText("n’a pas été enregistrée");
  await expect(fdA.getByRole("button", { name: "Enregistrer la remarque" })).toBeDisabled();
  expect(await db.findings(3, wordsA)).toEqual([ped.userId]);
  // B explicitly starts its OWN request from its own page (bound to B): an ordinary success.
  await xb.goto(rev3);
  const fdB = await open(xb, "Enregistrer une remarque");
  const wordsB = "[FICTIF] Remarque de la personne responsable du contenu (test).";
  await fdB.getByLabel("Gravité").selectOption({ label: "Mineure" });
  await fdB.getByLabel("Type", { exact: true }).selectOption({ label: "Langue" });
  await fdB.getByLabel("Remarque", { exact: true }).fill(wordsB);
  await fdB.getByRole("button", { name: "Enregistrer la remarque" }).click();
  await expect(fdB.getByText("Remarque enregistrée sur cette révision.")).toBeVisible();
  expect(await db.findings(3, wordsB)).toEqual([owner.userId]);
  // The ORIGINAL adult signs in again (a new session) in the other tab: the exact request gets A's stored answer.
  await xb.getByRole("button", { name: "Se déconnecter" }).first().click();
  await expect(xb).toHaveURL(/\/connexion\?etat=deconnecte$/);
  await mfaLogin(xb, ped.email, ped.totp);
  await expect(xb).toHaveURL(/\/app\/compte$/);
  await fdOut.getByRole("button", { name: "Renvoyer exactement la même demande" }).click();
  await expect(fdA.getByText("Remarque enregistrée sur cette révision.")).toBeVisible();
  expect(await db.findings(3, wordsA)).toEqual([ped.userId]);
  // A's page: three sends of ONE key, each naming A; B's page named B; no identity confirmation anywhere.
  const fKeys = xaSeen.keys(FINDING);
  expect([fKeys.length, new Set(fKeys).size]).toEqual([3, 1]);
  expect(xaSeen.actors(FINDING).every((x) => x === ped.userId)).toBe(true);
  expect(xbSeen.actors(FINDING)).toEqual([owner.userId]);
  expect(xbSeen.keys(FINDING)[0]).not.toBe(fKeys[0]);
  expect(xaSeen.count(STEP_UP) + xbSeen.count(STEP_UP)).toBe(0);
  // The actor id is never displayed (header shows the role only) nor put in a URL.
  await expect(xa.getByText(ped.userId)).toHaveCount(0);
  expect(xa.url().includes(ped.userId) || xb.url().includes(ped.userId)).toBe(false);
  await xa.context().close();

  /* ---------------------------------------------------------------- withdrawal and restore */
  await page.goto(rev3);
  await open(page, "Retrait de sécurité");
  await page.locator("label.choice", { hasText: "Seulement certaines leçons" }).locator("input").check();
  await page.locator("label.choice", { hasText: "PS · 3 septembre 2026" }).locator("input").check();
  await page.getByLabel("Raison du retrait").fill("Vérification de sécurité (essai local).");
  await confirmFields(page, "wd-su", ped.totp);
  await page.getByRole("button", { name: "Retirer par sécurité" }).click();
  await expect(page.getByText("1 leçon(s) retirée(s). Les séances déjà commencées ne changent pas.")).toBeVisible();
  expect(await db.available()).toBe(43);
  await pa.goto(lessonUrl);
  await expect(pa.getByRole("heading", { level: 1, name: "Leçon en préparation" })).toBeVisible();
  await page.goto(`/pedagogie/paquet/${PKG}`);
  await expect(page.getByText("43 leçon(s) disponible(s) maintenant pour de nouvelles séances (44 leçon(s) de cette révision publiée(s) au moins une fois, dont 1 plus disponible(s)")).toBeVisible();
  await audit4(page, "editorial-package-history");

  await op.goto(rev3);
  await open(op, "Rétablir des leçons retirées");
  await confirmFields(op, "rt-su", owner.totp);
  await op.getByRole("button", { name: "Rétablir", exact: true }).click();
  // The restore control is no longer offered once nothing is withdrawn: the refreshed page shows it.
  await expect(op.locator("#publication")).toContainText("44 leçon(s) disponible(s) maintenant pour de nouvelles séances.");
  expect(await db.available()).toBe(44);
  await pa.goto(lessonUrl);
  await expect(pa.getByRole("heading", { level: 1, name: "[FICTIF] Leçon de test PS 2026-09-03 (r3)" })).toBeVisible();

  // Admin UX: a remarque recorded directly from a lesson preview (the pedagogical administration, on
  // the latest revision): bound to that lesson and revision, attributed to the role; published state unchanged.
  await page.goto(`${rev3}/lecon/PS/2026-09-03`);
  const fromPreview3 = await open(page, "Signaler une remarque sur cette leçon");
  await fromPreview3.getByLabel("Gravité").selectOption({ label: "Mineure" });
  await fromPreview3.getByLabel("Type", { exact: true }).selectOption({ label: "Contenu" });
  await fromPreview3.getByLabel("Remarque", { exact: true }).fill("[FICTIF] Remarque mineure depuis l’aperçu (test).");
  await fromPreview3.getByRole("button", { name: "Enregistrer la remarque" }).click();
  await expect(fromPreview3.getByText("Remarque enregistrée sur cette révision.")).toBeVisible();
  expect(await db.findings(3, "[FICTIF] Remarque mineure depuis l’aperçu (test).")).toEqual([ped.userId]);
  await page.goto(rev3);
  await expect(page.locator("#remarques")).toContainText("[FICTIF] Remarque mineure depuis l’aperçu (test).");
  await expect(page.locator("#remarques")).toContainText("PS · 3 septembre 2026");
  expect(await db.available()).toBe(44);
  await audit4(page, "editorial-revision-published");
  await pa.context().close();
  await op.context().close();
});

/**
 * Declares the three declared gates of the open revision (fictional evidence, « [FICTIF] »
 * declarations). Phase 3E: the disclosure is « Déclarer un contrôle qualité » (no longer « humain »:
 * the attribution is recorded separately; fixtures are always a synthetic simulation).
 */
async function declareGates(page: Page) {
  for (const g of ["Pédagogique", "Langue française", "Illustrations et médias"]) {
    const d = await open(page, "Déclarer un contrôle qualité");
    await d.getByLabel("Contrôle").selectOption({ label: g });
    await d.getByLabel("Résultat").selectOption({ label: "Réussi" });
    await d.getByLabel("Empreinte SHA-256 de la preuve").fill(`${"0".repeat(63)}1`);
    await d.getByLabel("Référence de la preuve").fill("[FICTIF] Rapport de revue de test (aucune revue réelle)");
    await d.getByLabel("Déclaration").fill(`[FICTIF] Déclaration de test du contrôle « ${g} » ; aucune validation réelle.`);
    await d.getByRole("button", { name: "Enregistrer la déclaration" }).click();
    await expect(d.getByText(`Déclaration enregistrée : contrôle ${g.toLowerCase()} réussi.`)).toBeVisible();
  }
}
