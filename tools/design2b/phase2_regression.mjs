// Phase 2 REGRESSION re-run for Phase 2B (adapted copy of tools/design/qa.mjs, which stays unchanged).
// Same 90 checks against the unchanged prototypes/phase2 build, served under /phase2/ by
// tools/design2b/serve.py. Writes ONLY to docs/design/evidence/phase2b/self/phase2-regression/
// and never touches the accepted Phase 2 evidence in docs/design/evidence/self/.
//
// Original header follows.
// Phase 2 prototype self-QA (Claude-authored SELF-validation; not Codex's review).
// Drives a real local Chrome through the static prototypes served by serve.py,
// captures screenshots/PDFs and records machine-readable results.
//
// Evidence method (design-02): the primary matrix uses REAL fixed viewports
// (360x800, 390x844, 768x1024, 1440x900) and captures the viewport only, so
// fixed/sticky bars and the fold appear as on a device. Optional full-page images
// are separate files (screens-full/, *_full.png) captured with fullPage:true.
//
// Usage: node tools/design2b/phase2_regression.mjs [--base http://127.0.0.1:8766/phase2/] [--quick]
// Output: docs/design/evidence/phase2b/self/phase2-regression/ (screens/, screens-full/, states/, print/, qa-results.json)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { launch } from '../design/lib/browser.mjs';
import { auditPage } from '../design/lib/audit.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'docs/design/evidence/phase2b/self/phase2-regression');
if (!OUT.includes('phase2b')) throw new Error('refusing to write outside docs/design/evidence/phase2b/');
const args = process.argv.slice(2);
const BASE = args.includes('--base') ? args[args.indexOf('--base') + 1] : 'http://127.0.0.1:8766/phase2/';
const QUICK = args.includes('--quick');
const VIEWPORTS = [[360, 800], [390, 844], [768, 1024], [1440, 900]];
const FULLPAGE_WIDTH = 390; // optional full-page companions for Direction A only, at one phone width

const SCREENS_A = [
  ['A01-dashboard', 'a/index.html#/aujourdhui'],
  ['A02-profiles', 'a/index.html#/profils'],
  ['A03-lesson-overview', 'a/index.html#/seance/ps/2026-10-26'],
  ['A04-lesson-active', 'a/index.html#/seance/ps/2026-10-26/activite/2'],
  ['A05-completion-observation', 'a/index.html#/seance/ps/2026-10-26/observation'],
  ['A06-calendar', 'a/index.html#/calendrier/2026-10'],
  ['A07-annual-programme', 'a/index.html#/programme'],
  ['A08-competency-progress', 'a/index.html#/progres'],
  ['A09-resource-library', 'a/index.html#/ressources'],
  ['A10-admin-monthly-approval', 'a/index.html#/admin/paquet/2026-09'],
  ['A11-a4-printable', 'a/index.html#/ressources/fiche/ps-trois-cubes'],
];
const SCREENS_B = [
  ['B01-dashboard', 'b/index.html#/'],
  ['B02-lesson-overview', 'b/index.html#/seance'],
  ['B03-lesson-active', 'b/index.html#/seance/activite/2'],
];

for (const d of ['screens', 'screens-full', 'states', 'print']) {
  fs.rmSync(path.join(OUT, d), { recursive: true, force: true });
  fs.mkdirSync(path.join(OUT, d), { recursive: true });
}

const results = {
  generated: new Date().toISOString(), base: BASE,
  attribution: 'Claude self-validation (tools/design/qa.mjs). Not Codex independent review; not owner acceptance.',
  method: 'Primary matrix: fixed viewports 360x800, 390x844, 768x1024, 1440x900 at DPR 1, viewport-only screenshots (no viewport resizing). Full-page images are separate files with kind "fullpage".',
  browser: null, captures: [], images: [], checks: [],
};
const { browser, executablePath, version } = await launch();
results.browser = { executablePath, version, headless: true };

function check(id, pass, detail, evidence) {
  results.checks.push({ id, result: pass ? 'pass' : 'FAIL', detail, evidence: evidence || null });
  console.log(`${pass ? 'pass' : 'FAIL'}  ${id}${detail ? ' — ' + detail : ''}`);
}
function pngSize(file) { const b = fs.readFileSync(file); return { px_width: b.readUInt32BE(16), px_height: b.readUInt32BE(20) }; }

async function newPage(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: opts.width || 1440, height: opts.height || 900 }, deviceScaleFactor: opts.dsf || 1, reducedMotion: opts.reducedMotion || 'no-preference' });
  const page = await ctx.newPage();
  page._errors = [];
  page.on('console', (m) => { if (m.type() === 'error') page._errors.push(m.text()); });
  page.on('pageerror', (e) => page._errors.push(String(e)));
  page.on('requestfailed', (r) => page._errors.push('requestfailed ' + r.url()));
  page.on('response', (r) => { if (r.status() >= 400) page._errors.push(`HTTP ${r.status()} ${r.url()}`); });
  return { ctx, page };
}
async function go(page, rel) {
  await page.goto(BASE + rel, { waitUntil: 'networkidle' });
  await page.waitForSelector('h1');
  await page.waitForTimeout(260); // view-in transition (220 ms) settles
}
async function hashGo(page, hash) {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await page.waitForTimeout(320);
}
// Viewport screenshot at the page's real viewport (never resized). kind: 'viewport' | 'fullpage'.
async function shot(page, dir, name, kind = 'viewport') {
  const file = path.join(OUT, dir, `${name}${kind === 'fullpage' ? '_full' : ''}.png`);
  await page.screenshot({ path: file, fullPage: kind === 'fullpage' });
  const vp = page.viewportSize(), dpr = await page.evaluate(() => devicePixelRatio);
  const rel = path.relative(ROOT, file);
  results.images.push({ file: rel, kind, viewport_width: vp.width, viewport_height: vp.height, dpr, ...pngSize(file) });
  return rel;
}

// ---------- 1. Screen matrix (fixed viewports) ----------
for (const [name, rel] of [...SCREENS_A, ...SCREENS_B]) {
  for (const [width, height] of QUICK ? [[390, 844], [1440, 900]] : VIEWPORTS) {
    const { ctx, page } = await newPage({ width, height });
    await go(page, rel);
    if (rel.includes('programme')) await page.waitForSelector('.month-card');
    await page.evaluate(() => window.scrollTo(0, 0));
    const audit = await auditPage(page);
    const file = await shot(page, 'screens', `${name}_${width}x${height}`);
    let full = null;
    if (width === FULLPAGE_WIDTH && name.startsWith('A')) full = await shot(page, 'screens-full', `${name}_${width}x${height}`, 'fullpage');
    results.captures.push({ scenario: name, viewport_width: width, viewport_height: height, url: rel, screenshot: file, fullpage_screenshot: full, console_errors: page._errors, ...audit });
    await ctx.close();
  }
}
const caps = results.captures;
const at = (c) => `${c.scenario}@${c.viewport_width}x${c.viewport_height}`;
check('matrix.no_horizontal_overflow', caps.every((c) => c.overflow_px <= 0), `${caps.filter((c) => c.overflow_px > 0).length} of ${caps.length} captures overflow`, caps.filter((c) => c.overflow_px > 0).map((c) => `${at(c)}:${c.overflow_px}px`));
check('matrix.controls_inside_viewport_horizontally', caps.every((c) => !c.controls_out_of_bounds.length), 'bounding boxes of every visible control (scroll containers measured against their own scroll width)', [...new Set(caps.flatMap((c) => c.controls_out_of_bounds.map((x) => `${at(c)}: ${x}`)))].slice(0, 20));
check('matrix.fixed_sticky_bar_controls_not_clipped', caps.every((c) => !c.fixed_bar_controls_clipped.length), 'top bar, tab bar, lesson footer, prototype strip, admin bar, B header', [...new Set(caps.flatMap((c) => c.fixed_bar_controls_clipped.map((x) => `${at(c)}: ${x}`)))].slice(0, 20));
{
  const side = caps.filter((c) => c.sidebar_foot_bottom !== null);
  check('matrix.desktop_sidebar_footer_fully_visible', side.length > 0 && side.every((c) => c.sidebar_foot_bottom <= c.viewport_height), `${side.length} captures with the sidebar; max bottom ${Math.max(...side.map((c) => c.sidebar_foot_bottom))} px`, side.filter((c) => c.sidebar_foot_bottom > c.viewport_height).map((c) => `${at(c)}: ${c.sidebar_foot_bottom}`));
}
{
  const foot = caps.filter((c) => c.scenario.startsWith('A04') && c.viewport_width <= 390);
  check('matrix.mobile_lesson_footer_compact_le_140px', foot.length > 0 && foot.every((c) => c.lesson_actions_height !== null && c.lesson_actions_height <= 140), foot.map((c) => `${c.viewport_width}: ${c.lesson_actions_height}px`).join(', '));
}
check('matrix.no_console_or_http_errors', caps.every((c) => !c.console_errors.length), `${caps.filter((c) => c.console_errors.length).length} captures with errors`, caps.filter((c) => c.console_errors.length).map((c) => `${at(c)}: ${c.console_errors[0]}`));
check('matrix.single_h1_and_main', caps.every((c) => c.h1_count === 1 && c.main_count === 1), '', caps.filter((c) => c.h1_count !== 1 || c.main_count !== 1).map(at));
check('matrix.images_have_alt', caps.every((c) => !c.images_missing_alt), '', caps.filter((c) => c.images_missing_alt).map((c) => c.scenario));
check('matrix.controls_have_accessible_names', caps.every((c) => !c.unnamed_controls.length), '', caps.filter((c) => c.unnamed_controls.length).map((c) => `${c.scenario}: ${c.unnamed_controls.join(', ')}`));
check('matrix.rendered_text_contrast', caps.every((c) => !c.contrast_failures.length), `${caps.reduce((a, c) => a + c.contrast_failures.length, 0)} text nodes below threshold`, [...new Set(caps.flatMap((c) => c.contrast_failures.map((f) => `${c.scenario}: ${f}`)))].slice(0, 20));
check('matrix.targets_min_24px_AA', caps.every((c) => !c.targets_below_24.length), 'WCAG 2.2 SC 2.5.8 minimum (inline text links excepted)', [...new Set(caps.flatMap((c) => c.targets_below_24.map((t) => `${at(c)}: ${t}`)))].slice(0, 20));
check('matrix.primary_targets_44px_preference', caps.filter((c) => c.scenario.startsWith('A')).every((c) => !c.primary_below_44.length), 'design preference for buttons/nav/form choices (not an AA requirement)', [...new Set(caps.flatMap((c) => c.primary_below_44.map((t) => `${at(c)}: ${t}`)))].slice(0, 20));
check('matrix.lang_fr_and_en_marked', caps.every((c) => c.html_lang === 'fr' && c.english_blocks_unmarked === 0), '', caps.filter((c) => c.english_blocks_unmarked).map((c) => c.scenario));
check('matrix.prototype_label_visible', caps.every((c) => c.prototype_label), 'every screen carries the prototype/fictional-data label');
check('copy.parent_screens_no_creator_caption_or_inaccurate_wording', caps.filter((c) => c.scenario.startsWith('A') && !c.scenario.startsWith('A10')).every((c) => !c.forbidden_copy.length), 'no « se gagne », « Illustration originale », « (Codex) » or « objets de la maison » in parent screens', [...new Set(caps.flatMap((c) => c.forbidden_copy.map((f) => `${c.scenario}: ${f}`)))]);
{
  // Lesson mode (A04/A05) and admin (A10) have no parent navigation by design; profiles (A02)
  // is a secondary page reached from the child switcher, so on mobile no primary tab is current.
  const scope = caps.filter((c) => !/A04|A05|A10/.test(c.scenario) && !(c.scenario.startsWith('A02') && c.viewport_width < 900));
  check('matrix.selected_navigation_marked', scope.every((c) => c.aria_current_nav), 'aria-current on the active destination', scope.filter((c) => !c.aria_current_nav).map(at));
}
check('matrix.mobile_four_primary_tabs', caps.filter((c) => c.scenario.startsWith('A') && c.viewport_width < 900 && !/A04|A05|A10/.test(c.scenario)).every((c) => c.visible_tabbar_links === 4), 'Aujourd’hui / Calendrier / Progrès / Ressources');

// ---------- 1b. Dashboard immediacy: primary action and named materials above the fold ----------
{
  const rows = [];
  for (const [width, height] of VIEWPORTS) {
    for (const child of ['ps', 'gs']) {
      const { ctx, page } = await newPage({ width, height });
      await go(page, 'a/index.html#/aujourdhui');
      if (child === 'gs') { await page.locator('button[data-action="child"][data-arg="gs"]').click(); await page.waitForTimeout(300); }
      await page.evaluate(() => window.scrollTo(0, 0));
      const m = await page.evaluate(() => {
        const tab = document.querySelector('.tabbar'), tb = tab && tab.getBoundingClientRect().height ? tab.getBoundingClientRect().top : innerHeight;
        const b = document.querySelector('.hero a.btn-primary').getBoundingClientRect();
        const chips = [...document.querySelectorAll('.hero .mat-chips li')].map((li) => li.getBoundingClientRect().bottom);
        return { usable_bottom: Math.round(tb), primary_top: Math.round(b.top), primary_bottom: Math.round(b.bottom), last_material_bottom: Math.round(Math.max(...chips)), materials: [...document.querySelectorAll('.hero .mat-chips li')].map((li) => li.innerText), label: document.querySelector('.hero-mats-h').innerText };
      });
      if (child === 'gs') await shot(page, 'states', `F-dashboard-gs_${width}x${height}`);
      rows.push({ child, width, height, ...m, ok: m.primary_top >= 0 && m.primary_bottom <= m.usable_bottom && m.last_material_bottom <= m.usable_bottom });
      await ctx.close();
    }
  }
  results.dashboard_fold = rows;
  check('dashboard.primary_action_and_materials_above_fold_ps_gs_4_sizes', rows.every((r) => r.ok), rows.map((r) => `${r.child} ${r.width}x${r.height}: action bottom ${r.primary_bottom} / usable ${r.usable_bottom}`).join('; '), rows.filter((r) => !r.ok));
  check('dashboard.named_materials_and_accurate_count', rows.every((r) => r.materials.length >= 4 && /éléments à préparer/.test(r.label) && r.materials.includes(r.child === 'ps' ? '3 grands cubes' : 'Une plante en pot')), rows[0].label + ' · ' + rows[0].materials.join(' · '));
}

// ---------- 2. Flows and states ----------
async function flow(id, fn, width = 1440, height = 900) {
  const { ctx, page } = await newPage({ width, height });
  try { await fn(page, ctx); }
  catch (e) { check(id, false, 'exception: ' + e.message.split('\n')[0]); }
  finally {
    if (page._errors.length) check(id + '.no_errors', false, page._errors[0]);
    await ctx.close();
  }
}
const txt = (page, sel) => page.locator(sel).first().innerText();
const focusedIsH1 = (page) => page.evaluate(() => document.activeElement && document.activeElement.tagName === 'H1');
const focusedId = (page) => page.evaluate(() => document.activeElement && document.activeElement.id);

await flow('flow.lesson_complete', async (page) => {
  await go(page, 'a/index.html#/aujourdhui');
  await page.locator('.hero a.btn-primary').click(); await page.waitForTimeout(300);
  check('flow.dashboard_to_overview_focuses_h1', await focusedIsH1(page) && page.url().includes('/seance/ps/2026-10-26'), page.url());
  await page.locator('button[data-action="start"]').click(); await page.waitForTimeout(300);
  for (let n = 1; n <= 4; n++) {
    const onStep = await page.locator(`.step-dot[aria-current="step"]`).innerText();
    if (onStep.trim() !== String(n)) throw new Error(`expected step ${n}, got ${onStep}`);
    if (n === 2) await shot(page, 'states', 'S01-active-step2_1440x900');
    await page.locator('button[data-action="next"]').click(); await page.waitForTimeout(300);
  }
  check('flow.four_activities_then_observation', page.url().endsWith('/observation'), page.url());
  const dims = await page.$$eval('form[data-submit="observation"] select', (els) => els.map((e) => e.value));
  check('flow.observation_defaults_non_observe', dims.length > 0 && dims.every((v) => v === 'none'), `${dims.length} dimension selects, all « Non observé »`);
  const extra = await page.$$eval('details.obs-extra', (els) => els.map((e) => e.open));
  check('completion.second_observation_collapsed_by_default', extra.length === 1 && extra[0] === false, JSON.stringify(extra));
  await page.locator('form[data-submit="observation"] button[type=submit]').click(); await page.waitForTimeout(300);
  check('state.validation_error_summary_focused', (await focusedId(page)) === 'err-sum', 'submitting without completion choice');
  await shot(page, 'states', 'S02-observation-validation-error_1440x900');
  await page.locator('input[name="completion"][value="done"]').check({ force: true });
  await page.selectOption('#o0-concept', 'developing');
  await page.locator('form[data-submit="observation"] button[type=submit]').click(); await page.waitForTimeout(350);
  check('flow.summary_after_completion', page.url().endsWith('/bilan'), page.url());
  await shot(page, 'states', 'S03-summary_1440x900');
  const st = await page.evaluate(() => window.__tekaProto.state());
  const p = st.children.ps.progress['PS:2026-10-26'];
  const o = st.children.ps.observations.filter((x) => x.lesson === 'PS:2026-10-26');
  check('flow.completion_recorded_separately', p.status === 'done' && p.completedOn === '2026-10-26' && o.length === 1 && o[0].concept === 'developing' && o[0].comprehension === 'none' && o[0].production === 'none', JSON.stringify({ status: p.status, completedOn: p.completedOn, obs: o.map((x) => [x.concept, x.comprehension, x.production]) }));
  await hashGo(page, '#/aujourdhui');
  check('flow.dashboard_reflects_done_no_second_session', (await txt(page, '.hero')).includes('Une séance par jour'), '');
  const keys = await page.evaluate(() => ({ s: Object.keys(sessionStorage), l: localStorage.length }));
  check('privacy.storage_single_namespaced_key', keys.s.length === 1 && keys.s[0] === 'teka-proto-phase2:v1' && keys.l === 0, JSON.stringify(keys));
});

// Short mobile completion: save without any observation, partial completion, no mastery inferred.
await flow('completion.short_mobile', async (page) => {
  await go(page, 'a/index.html#/seance/ps/2026-10-26/observation');
  const m = await page.evaluate(() => { const b = document.querySelector('.form-actions button[type=submit]').getBoundingClientRect(); return { doc: document.documentElement.scrollHeight, saveTop: Math.round(b.top), saveBottom: Math.round(b.bottom), vh: innerHeight, bar: Math.round(document.querySelector('.form-actions').getBoundingClientRect().height) }; });
  results.completion_390 = m;
  check('completion.page_height_390x844_le_2000px', m.doc <= 2000, `${m.doc}px document height (was 3956px in Codex's early measurement)`);
  check('completion.save_reachable_in_first_viewport', m.saveTop >= 0 && m.saveBottom <= m.vh && m.bar <= 80, `save ${m.saveTop}..${m.saveBottom} in ${m.vh}; sticky bar ${m.bar}px`);
  await shot(page, 'states', 'S29-completion-short_390x844');
  await shot(page, 'states', 'S29-completion-short_390x844', 'fullpage');
  const before = await page.evaluate(() => window.__tekaProto.state().children.ps.observations.length);
  await page.locator('input[name="completion"][value="partial"]').check({ force: true });
  await page.locator('input[name="parts"][value="1"]').check({ force: true });
  await page.locator('form[data-submit="observation"] button[type=submit]').click(); await page.waitForTimeout(350);
  const st = await page.evaluate(() => window.__tekaProto.state().children.ps);
  const p = st.progress['PS:2026-10-26'];
  check('completion.partial_saved_without_observations', page.url().endsWith('/bilan') && p.status === 'partial' && p.completedOn === '2026-10-26' && st.observations.length === before && /Aucune observation notée/.test(await txt(page, 'main')), JSON.stringify({ status: p.status, done: p.done, observations: st.observations.length }));
  check('completion.no_mastery_from_completion', !st.observations.some((x) => x.lesson === 'PS:2026-10-26') && /ne prouve pas/.test(await txt(page, 'main')), 'completion stored apart; no observation created');
}, 390, 844);

await flow('flow.pause_resume_reload', async (page) => {
  await go(page, 'a/index.html#/seance/ps/2026-10-26');
  await page.locator('button[data-action="start"]').click(); await page.waitForTimeout(300);
  await page.locator('button[data-action="next"]').click(); await page.waitForTimeout(300);
  await page.locator('button[data-action="pause"]').click(); await page.waitForTimeout(300);
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForTimeout(300);
  const paused = await page.locator('.paused-panel').count();
  await shot(page, 'states', 'S04-paused-after-reload_1440x900');
  check('state.pause_survives_reload', paused === 1 && page.url().endsWith('/activite/2'), page.url());
  await page.locator('button[data-action="resume"]').click(); await page.waitForTimeout(300);
  check('state.resume_returns_to_same_activity', (await page.locator('.step-dot[aria-current="step"]').innerText()).trim() === '2', '');
  await page.locator('button[data-action="away"]').click(); await page.waitForTimeout(250);
  const away = await page.evaluate(() => { const d = document.getElementById('dialog'); return d.open && d.classList.contains('screen-away') && document.activeElement && d.contains(document.activeElement); });
  await shot(page, 'states', 'S05-screen-away_1440x900');
  check('state.screen_away_mode_modal_with_focus', away, '');
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  check('state.screen_away_closes_with_escape', await page.evaluate(() => !document.getElementById('dialog').open && document.activeElement && document.activeElement.dataset.action === 'away'), 'focus returns to « Poser l’écran »');
  const en = await page.$$eval('details.en-help .disclosure-body', (els) => els.every((e) => e.getAttribute('lang') === 'en'));
  check('content.english_help_flagged_lang_en', en, '');
});

await flow('flow.catch_up_gs', async (page) => {
  await go(page, 'a/index.html#/aujourdhui');
  await page.locator('button[data-action="child"][data-arg="gs"]').click(); await page.waitForTimeout(250);
  await hashGo(page, '#/calendrier/2026-10');
  await page.locator('button[data-arg="2026-10-22"]').click(); await page.waitForTimeout(250);
  const panel = await txt(page, '#day-panel');
  check('calendar.entry_not_set_shown_for_gs', /non définie/.test(panel), '');
  await shot(page, 'states', 'S06-calendar-earlier-lesson-gs_1440x900');
  await page.locator('#day-panel a.btn-primary').click(); await page.waitForTimeout(300);
  check('catchup.banner_keeps_scheduled_date', (await page.locator('.banner').count()) === 1 && (await txt(page, '.banner')).includes('22 octobre'), '');
  await page.locator('button[data-action="start"]').click(); await page.waitForTimeout(300);
  for (let n = 1; n <= 4; n++) { await page.locator('button[data-action="next"]').click(); await page.waitForTimeout(250); }
  await page.locator('input[name="completion"][value="done"]').check({ force: true });
  await page.locator('form[data-submit="observation"] button[type=submit]').click(); await page.waitForTimeout(300);
  const st = await page.evaluate(() => window.__tekaProto.state());
  const p = st.children.gs.progress['GS:2026-10-22'];
  check('catchup.original_date_and_actual_completion_separate', p && p.completedOn === '2026-10-26' && p.usedInsteadOf === '2026-10-26', JSON.stringify(p && { completedOn: p.completedOn, usedInsteadOf: p.usedInsteadOf }));
  check('catchup.today_lesson_untouched', !st.children.gs.progress['GS:2026-10-26'], '');
  check('profiles.ps_history_unchanged', Object.keys(st.children.ps.progress).length === 2 && st.children.ps.observations.length === 3, '');
  await shot(page, 'states', 'S07-catchup-summary_1440x900');
  await page.locator('main a[href^="#/calendrier/2026-10?jour=2026-10-22"]').click(); await page.waitForTimeout(300);
  check('catchup.return_to_calendar_keeps_selected_date', page.url().includes('jour=2026-10-22') && /plus tard/.test(await txt(page, '#day-panel')), page.url());
  await hashGo(page, '#/seance/gs/2026-10-26');
  await page.locator('button[data-action="start"]').click(); await page.waitForTimeout(250);
  const dlg = await page.evaluate(() => document.getElementById('dialog').open);
  await shot(page, 'states', 'S08-one-session-per-day-dialog_1440x900');
  check('catchup.no_stacking_second_session_blocked', dlg && page.url().endsWith('/seance/gs/2026-10-26'), '');
});

await flow('calendar.full_year_eligibility', async (page) => {
  const expected = { '2026-09': 22, '2026-10': 22, '2026-11': 21, '2026-12': 22, '2027-01': 19, '2027-02': 20, '2027-03': 23, '2027-04': 21, '2027-05': 20, '2027-06': 21, '2027-07': 2 };
  let total = 0, all = 0; const got = {};
  await go(page, 'a/index.html#/calendrier/2026-09');
  for (const m of Object.keys(expected)) {
    await hashGo(page, '#/calendrier/' + m);
    const labels = await page.$$eval('button.day', (els) => els.map((e) => e.getAttribute('aria-label')));
    got[m] = labels.filter((l) => l.includes('Date d’enseignement')).length;
    total += got[m]; all += labels.length;
  }
  check('calendar.monthly_eligible_counts_match_baseline', Object.keys(expected).every((m) => expected[m] === got[m]) && total === 213, JSON.stringify(got));
  check('calendar.all_305_dates_rendered', all === 305, `${all} day buttons across 11 months`);
  const cases = [['2026-12-25', /férié/, false], ['2027-01-16', /Week-end et jour férié/, false], ['2026-10-24', /Week-end/, false], ['2026-12-23', /vacances scolaires, Teka continue/, true], ['2027-01-18', /Date d’enseignement/, true]];
  for (const [d, re, eligible] of cases) {
    await hashGo(page, `#/calendrier/${d.slice(0, 7)}?jour=${d}`);
    const t = await txt(page, '#day-panel');
    const start = await page.locator('#day-panel a.btn-primary').count();
    check(`calendar.${d}`, re.test(t) && start === 0, eligible ? 'eligible; no demo content so no start action' : 'excluded with reason; no start action');
    if (d === '2026-12-25' || d === '2026-12-23' || d === '2027-01-16') await shot(page, 'states', `S09-calendar-${d}_1440x900`);
  }
});

await flow('profiles.isolation', async (page) => {
  await go(page, 'a/index.html#/progres');
  const ps = await page.locator('main article.card').count();
  await page.locator('button[data-action="child"][data-arg="gs"]').click(); await page.waitForTimeout(300);
  const gsEmpty = await page.locator('main .empty').count();
  const focusKept = await page.evaluate(() => document.activeElement && document.activeElement.dataset.fk === 'child-gs');
  await shot(page, 'states', 'S10-progress-gs-empty_390x844');
  check('profiles.isolated_histories', ps === 3 && gsEmpty === 1, `PS cards ${ps}, GS empty ${gsEmpty}`);
  check('profiles.switch_keeps_focus_on_switcher', focusKept, '');
}, 390, 844);

await flow('progress.spontaneous_rules', async (page) => {
  await go(page, 'a/index.html#/progres/observation');
  await page.locator('form[data-submit="spontaneous"] button[type=submit]').click(); await page.waitForTimeout(300);
  const n = await page.locator('#err-sum li').count();
  await shot(page, 'states', 'S11-spontaneous-validation_390x844');
  check('state.spontaneous_validation_errors', n >= 2 && (await focusedId(page)) === 'err-sum', `${n} errors listed; summary focused`);
  await page.selectOption('#sp-comp', 'TK-PS-LNG-DIS-04'); await page.waitForTimeout(250);
  await page.selectOption('#sp-concept', 'demonstrated');
  await page.selectOption('#sp-production', 'mixed');
  await page.locator('form[data-submit="spontaneous"] button[type=submit]').click(); await page.waitForTimeout(300);
  check('rule.linguistic_demonstrated_requires_french', /réponse en français/.test(await txt(page, '#err-sum')), '');
  await page.locator('button[data-action="child"][data-arg="gs"]').click(); await page.waitForTimeout(300);
  await page.selectOption('#sp-comp', 'TK-GS-PHY-EQU-02'); await page.waitForTimeout(300);
  const disabled = await page.evaluate(() => document.querySelector('#sp-concept option[value="demonstrated"]').disabled);
  await shot(page, 'states', 'S12-context-limited-objective_390x844');
  check('rule.context_limited_cannot_be_demonstrated_at_home', disabled, 'TK-GS-PHY-EQU-02 (aquatic)');
}, 390, 844);

// EVAR notions: every label is the approved objective_fr, distinct in the selector and programme.
{
  const comp = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/pedagogy/competencies.json'), 'utf8'));
  const norm = (s) => s.replace(/[’]/g, "'").replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim();
  const approved = Object.fromEntries(comp.records.map((r) => [r.id, norm(r.objective_fr)]));
  await flow('data.evar_notion_labels', async (page) => {
    const out = {};
    for (const [child, n] of [['ps', 7], ['gs', 9]]) {
      await go(page, 'a/index.html#/progres/observation');
      if (child === 'gs') { await page.locator('button[data-action="child"][data-arg="gs"]').click(); await page.waitForTimeout(300); }
      const opts = await page.$$eval('#sp-comp optgroup', (gs) => gs.filter((g) => g.label.startsWith('EVAR')).flatMap((g) => [...g.querySelectorAll('option')].map((o) => [o.value, o.textContent])));
      const labels = opts.map((o) => norm(o[1]));
      const traced = opts.every((o) => approved[o[0]] && (norm(o[1]) === approved[o[0]] || (norm(o[1]).endsWith('…') && approved[o[0]].startsWith(norm(o[1]).slice(0, -1)))));
      out[child] = { options: opts.length, distinct: new Set(labels).size, traced };
      if (child === 'gs') await shot(page, 'states', 'S30-evar-selector-gs_390x844');
      await hashGo(page, '#/programme?vue=objectifs&domaine=EVR');
      const prog = await page.$$eval('.objective-title', (els) => els.map((e) => e.textContent));
      out[child].programme = prog.length; out[child].programme_distinct = new Set(prog.map(norm)).size;
      if (child === 'gs') await shot(page, 'states', 'S31-evar-programme-gs_390x844');
      check(`data.evar_${child}_${n}_distinct_notion_labels_traced`, opts.length === n && out[child].distinct === n && traced && prog.length === n && out[child].programme_distinct === n, JSON.stringify(out[child]));
    }
  }, 390, 844);
}

await flow('admin.cross_form_focus_and_revision', async (page) => {
  await go(page, 'a/index.html#/admin/paquet/2026-09?onglet=decision');
  await page.locator('form[data-submit="accept"] button[type=submit]').click(); await page.waitForTimeout(250);
  check('admin.acceptance_requires_owner_words', (await page.locator('#err-sum-acc').count()) === 1 && (await focusedId(page)) === 'err-sum-acc', '');
  await page.locator('form[data-submit="correction"] button[type=submit]').click(); await page.waitForTimeout(250);
  check('admin.correction_validation_focuses_its_own_summary', (await page.locator('#err-sum-corr li').count()) === 3 && (await focusedId(page)) === 'err-sum-corr' && (await page.locator('#err-sum-acc').count()) === 0, '3 required fields; acceptance errors cleared');
  await shot(page, 'states', 'S13-admin-correction-validation_1440x900');
  await page.fill('#a-words', 'Oui');
  await page.locator('form[data-submit="accept"] button[type=submit]').click(); await page.waitForTimeout(300);
  const rec = await txt(page, 'pre.record');
  check('admin.acceptance_record_bound_to_revision_production_not_authorised', /Révision liée\s:\s2/.test(rec) && /NON autorisée/.test(rec) && /«\s?Oui\s?»/.test(rec), rec.split('\n')[1]);
  const ids = await page.evaluate(() => { const seen = {}; document.querySelectorAll('[id]').forEach((e) => { seen[e.id] = (seen[e.id] || 0) + 1; }); return Object.keys(seen).filter((k) => seen[k] > 1); });
  check('admin.after_acceptance_focus_on_record_not_stale_error', (await focusedId(page)) === 'acc-h' && (await page.locator('.error-summary').count()) === 0 && ids.length === 0, `focus ${await focusedId(page)}; duplicate ids: ${ids.join(',') || 'none'}`);
  await shot(page, 'states', 'S14-admin-accepted_1440x900');
  await page.locator('button[data-action="new-revision"]').click(); await page.waitForTimeout(300);
  const st = await page.evaluate(() => window.__tekaProto.state().admin);
  check('admin.new_revision_invalidates_acceptance', st.acceptance.invalidated && st.state === 'in_review' && st.revision === 3 && (await page.locator('.notice-danger').count()) === 1, JSON.stringify({ state: st.state, revision: st.revision }));
  check('admin.new_revision_focuses_its_notice', (await focusedId(page)) === 'rev-notice', String(await focusedId(page)));
  await shot(page, 'states', 'S15-admin-revision-invalidated_1440x900');
  await page.selectOption('#c-where', { index: 1 });
  await page.locator('input[name="kind"][value="Français"]').check({ force: true });
  await page.fill('#c-text', 'Accent manquant');
  await page.locator('form[data-submit="correction"] button[type=submit]').click(); await page.waitForTimeout(300);
  const st2 = await page.evaluate(() => window.__tekaProto.state().admin);
  check('admin.short_correction_accepted_and_focused', st2.corrections.length === 1 && st2.corrections[0].text === 'Accent manquant' && (await focusedId(page)) === 'corr-sent-h', `focus ${await focusedId(page)}`);
  await hashGo(page, '#/admin/paquet/2026-09?onglet=revisions');
  await shot(page, 'states', 'S16-admin-revision-compare_1440x900');
  check('admin.slots_tab_says_planned_not_authored', /Créneaux prévus \(44\)/.test(await txt(page, 'nav.subnav')), '');
  await hashGo(page, '#/admin');
  const oct = await page.locator('tbody tr').nth(1).innerText();
  check('admin.no_automatic_next_month', !/généré|Générer/.test(await page.locator('main').innerText()) && /attend|instruction/.test(oct), oct.replace(/\s+/g, ' '));
});

await flow('states.qa_variants', async (page) => {
  const variants = [['S17-long-french-dashboard', 'a/index.html#/aujourdhui?qa=long', 360, 800], ['S18-loading-dashboard', 'a/index.html#/aujourdhui?qa=chargement', 390, 844], ['S19-error-dashboard', 'a/index.html#/aujourdhui?qa=erreur', 390, 844], ['S20-empty-approved-lessons', 'a/index.html#/ressources?type=seances', 390, 844], ['S21-empty-search', 'a/index.html#/ressources?q=xylophone', 390, 844], ['S22-long-french-overview', 'a/index.html#/seance/ps/2026-10-26?qa=long', 360, 800], ['S23-programme-objectives-filter', 'a/index.html#/programme?vue=objectifs&domaine=MTH', 1440, 900], ['S24-calendar-december-break', 'a/index.html#/calendrier/2026-12?jour=2026-12-23', 390, 844], ['S25-gs-dashboard', 'a/index.html#/aujourdhui', 1440, 900], ['S26-library-audio-future', 'a/index.html#/ressources?type=audio', 1440, 900]];
  for (const [name, rel, w, h] of variants) {
    await page.setViewportSize({ width: w, height: h });
    if (name.startsWith('S25')) { await go(page, 'a/index.html#/profils'); await page.locator('button[data-action="pick-child"][data-arg="gs"]').click(); await page.waitForTimeout(300); }
    else await go(page, rel);
    const audit = await auditPage(page);
    const file = await shot(page, 'states', `${name}_${w}x${h}`);
    results.captures.push({ scenario: name, viewport_width: w, viewport_height: h, url: rel, screenshot: file, console_errors: page._errors.slice(), ...audit });
    if (audit.overflow_px > 0 || audit.controls_out_of_bounds.length) check(`state.${name}.bounds`, false, `${audit.overflow_px}px; ${audit.controls_out_of_bounds[0] || ''}`);
    // Stress state (≈130-character title): recorded as data, not asserted. The fold guard covers the real content.
    if (name.startsWith('S17')) results.long_french_dashboard_360 = await page.evaluate(() => ({ usable_bottom: Math.round(document.querySelector('.tabbar').getBoundingClientRect().top), primary_bottom: Math.round(document.querySelector('.hero a.btn-primary').getBoundingClientRect().bottom) }));
  }
});
{
  const { ctx, page } = await newPage({ width: 390, height: 844 });
  await go(page, 'a/index.html#/aujourdhui?qa=chargement');
  check('state.loading_aria_busy_present', (await page.locator('[aria-busy="true"]').count()) === 1, '');
  await go(page, 'a/index.html#/aujourdhui?qa=erreur');
  check('state.error_has_alert_and_retry', (await page.locator('[role="alert"] a').count()) === 1, '');
  await ctx.close();
}

async function tabWalk(page, stops) {
  const issues = []; let n = 0;
  for (let i = 0; i < stops; i++) {
    await page.keyboard.press('Tab'); n++;
    const info = await page.evaluate(() => {
      const el = document.activeElement;
      if (el === document.body) return { tag: 'BODY', wrap: true }; // focus cycling past the last stop
      const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
      const visible = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2) || cs.boxShadow !== 'none' || (el.matches('input') && el.closest('.choice'));
      const bars = [...document.querySelectorAll('.topbar, .tabbar, .lesson-actions')].map((b) => b.getBoundingClientRect()).filter((b) => b.height);
      // SC 2.4.11: the focused element must not be entirely hidden by sticky content (browser's own focus scrolling, no forced scrollIntoView).
      const inside = (b) => r.left >= b.left && r.right <= b.right && r.top >= b.top && r.bottom <= b.bottom;
      const off = r.bottom <= 0 || r.top >= innerHeight;
      const covered = !el.closest('.topbar, .tabbar, .lesson-actions') && (bars.some(inside) || off);
      return { tag: el.tagName, text: (el.innerText || el.getAttribute('aria-label') || '').slice(0, 30), visible, hidden: covered };
    });
    if (!info.wrap && (!info.visible || info.hidden)) issues.push(info);
  }
  return { issues, n };
}
await flow('a11y.keyboard_and_focus', async (page) => {
  await go(page, 'a/index.html#/aujourdhui');
  await page.keyboard.press('Tab');
  const first = await page.evaluate(() => document.activeElement.className);
  await page.keyboard.press('Enter'); await page.waitForTimeout(100);
  const onMain = await page.evaluate(() => document.activeElement.id === 'main');
  check('a11y.skip_link_first_and_works', first.includes('skip-link') && onMain, first);
  await page.evaluate(() => document.querySelector('.skip-link').focus());
  const w = await tabWalk(page, 30);
  await page.evaluate(() => { window.scrollTo(0, 0); document.querySelector('.hero a.btn-primary').focus(); });
  await shot(page, 'states', 'S27-keyboard-focus-visible_1440x900');
  check('a11y.focus_visible_and_not_obscured_dashboard_1440x900', w.issues.length === 0, `${w.n} tab stops checked`, w.issues);
  await page.locator('.nav a[href="#/calendrier"]').first().focus();
  await page.keyboard.press('Enter'); await page.waitForTimeout(350);
  check('a11y.route_change_moves_focus_to_h1', await focusedIsH1(page), '');
  await page.locator('button[data-arg="2026-10-27"]').focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(250);
  check('a11y.calendar_day_keyboard_selectable', (await page.locator('button[data-arg="2026-10-27"]').getAttribute('aria-pressed')) === 'true', '');
  const status = await page.evaluate(() => document.getElementById('status').getAttribute('aria-live'));
  check('a11y.polite_status_region', status === 'polite', '');
});
for (const [label, rel, stops] of [['lesson_active', 'a/index.html#/seance/ps/2026-10-26/activite/2', 24], ['completion', 'a/index.html#/seance/ps/2026-10-26/observation', 30]]) {
  await flow(`a11y.focus_${label}_390`, async (page) => {
    await go(page, rel);
    await page.evaluate(() => document.querySelector('.skip-link').focus());
    const w = await tabWalk(page, stops);
    check(`a11y.focus_visible_and_not_obscured_${label}_390x844`, w.issues.length === 0, `${w.n} tab stops with the sticky footer present`, w.issues);
  }, 390, 844);
}
await flow('a11y.decorative_numbers_hidden', async (page, ctx) => {
  const bad = [];
  for (const rel of ['a/index.html#/seance/ps/2026-10-26', 'a/index.html#/seance/ps/2026-10-26/activite/2']) {
    await go(page, rel);
    const cdp = await ctx.newCDPSession(page);
    const { nodes } = await cdp.send('Accessibility.getFullAXTree');
    const byId = new Map(nodes.map((n) => [n.nodeId, n]));
    const texts = (n) => (n.childIds || []).flatMap((id) => { const c = byId.get(id); if (!c) return []; if (c.role && c.role.value === 'StaticText') return [c.name && c.name.value]; return texts(c); });
    for (const it of nodes.filter((n) => n.role && n.role.value === 'listitem')) { const t = texts(it); if (t.length > 1 && /^\d+$/.test(String(t[0]).trim())) bad.push(rel + ': ' + t.slice(0, 2).join(' | ')); }
    await cdp.detach();
  }
  check('a11y.goal_and_step_numbers_not_announced_twice', bad.length === 0, 'Chrome full AX tree: no numeric generated text before list-item content', bad);
});

{
  const { ctx, page } = await newPage({ width: 390, height: 844, reducedMotion: 'reduce' });
  await go(page, 'a/index.html#/aujourdhui?qa=chargement');
  const anim = await page.evaluate(() => [getComputedStyle(document.querySelector('.view')).animationName, getComputedStyle(document.querySelector('.skel')).animationName]);
  check('a11y.reduced_motion_disables_animation', anim.every((a) => a === 'none'), JSON.stringify(anim));
  await ctx.close();
}

// Layout checks at narrow CSS widths. 640 CSS px at DPR 2 is a layout/zoom-EQUIVALENT test (the
// CSS width a 1280 px window has at 200 % zoom); it is NOT native browser keyboard zoom nor an OS
// text-resize test. 320 CSS px is the WCAG 1.4.10 reflow width.
for (const [label, width, height, dsf] of [['layout_640css_dpr2_zoom_equivalent', 640, 720, 2], ['reflow_320css', 320, 720, 1]]) {
  const bad = [];
  for (const [name, rel] of SCREENS_A) {
    const { ctx, page } = await newPage({ width, height, dsf });
    await go(page, rel);
    const a = await auditPage(page);
    if (a.overflow_px > 0) bad.push(`${name}: overflow ${a.overflow_px}px`);
    a.controls_out_of_bounds.concat(a.fixed_bar_controls_clipped).forEach((x) => bad.push(`${name}: ${x}`));
    if (['A01-dashboard', 'A04-lesson-active', 'A06-calendar'].includes(name)) await shot(page, 'states', `S28-${label}-${name}_${width}x${height}`);
    await ctx.close();
  }
  check(`a11y.${label}_no_overflow_or_clipped_controls_11_screens`, bad.length === 0, label, bad);
}

// ---------- 3. Print ----------
function pdfText(file) {
  try {
    // Not -I: pypdf lives in the user site-packages. The PDF is generated by this script, not downloaded.
    const out = execFileSync('python3', ['-c', 'import sys,json,pypdf\nr=pypdf.PdfReader(sys.argv[1])\np=r.pages[0].mediabox\nprint(json.dumps({"pages":len(r.pages),"w_pt":float(p.width),"h_pt":float(p.height),"text":"\\n".join(pg.extract_text() for pg in r.pages)}))', file], { encoding: 'utf8' });
    return JSON.parse(out);
  } catch (e) { return { error: e.message.split('\n')[0] }; }
}
for (const [id, budget] of [['ps-trois-cubes', /4 activités 22 min \+ rituel d.ouverture 2 \+ jeu libre 10 \+ pause mouvement 5 \+ repos et boisson 5 \+ rituel de fin 1 = 45 min · dont 13 min guidées/], ['gs-petit-jardinier', /4 activités 34 min \+ rituel d.ouverture 3 \+ pause mouvement 4 \+ transitions et eau 4 = 45 min/]]) {
  const { ctx, page } = await newPage({ width: 1440, height: 900 });
  await go(page, 'a/index.html#/ressources/fiche/' + id);
  await page.emulateMedia({ media: 'print' });
  const hidden = await page.evaluate(() => ['.sidebar', '.topbar', '.tabbar', '.proto-strip', '.sheet-toolbar'].every((s) => { const e = document.querySelector(s); return !e || getComputedStyle(e).display === 'none'; }));
  await page.setViewportSize({ width: 794, height: 1123 });
  await shot(page, 'print', `${id}_print-media_794x1123`, 'fullpage');
  const pdfPath = path.join(OUT, 'print', `${id}.pdf`);
  await page.pdf({ path: pdfPath, format: 'A4', printBackground: false, preferCSSPageSize: true });
  const t = pdfText(pdfPath);
  const flat = (t.text || '').replace(/\s+/g, ' ');
  check(`print.${id}_one_A4_page`, t.pages === 1 && Math.abs(t.w_pt - 595.3) < 2 && Math.abs(t.h_pt - 841.9) < 2, `${t.pages} page(s), ${t.w_pt}x${t.h_pt} pt (pypdf)`, path.relative(ROOT, pdfPath));
  check(`print.${id}_no_navigation_and_label_kept`, hidden && /Prototype · exemple non validé/.test(flat) && !/127\.0\.0\.1|http/.test(flat), 'demo stamp in PDF text; no URL/header text');
  check(`print.${id}_three_dimensions_and_timing_on_paper`, /Notion/.test(flat) && /Compréhension du français/.test(flat) && /Expression en français/.test(flat) && budget.test(flat), (flat.match(/Déroulé :[^.]*\./) || [''])[0]);
  try { execFileSync('pdftoppm', ['-png', '-r', '80', '-f', '1', '-l', '1', pdfPath, path.join(OUT, 'print', `${id}_pdf-raster`)]); results.images.push({ file: path.relative(ROOT, path.join(OUT, 'print', `${id}_pdf-raster-1.png`)), kind: 'pdf-raster-80dpi' }); } catch { results.images.push({ file: null, kind: 'pdf-raster', note: 'pdftoppm unavailable' }); }
  await ctx.close();
}

// ---------- 4. Direction B ----------
await flow('b.comparison_honesty', async (page) => {
  await go(page, 'b/index.html#/');
  const art = await page.evaluate(() => { const i = document.querySelector('.tile-art img'), r = i.getBoundingClientRect(); return { ratio: Math.round(r.width / r.height * 100) / 100, fit: getComputedStyle(i).objectFit }; });
  check('b.family_image_shown_whole_3_2', Math.abs(art.ratio - 1.5) < 0.02 && art.fit === 'contain', JSON.stringify(art));
  const note = await page.locator('.journey a').last().getAttribute('href');
  check('b.unsupported_note_step_hands_over_to_a', /\.\.\/a\/index\.html#\/seance\/ps\/2026-10-26\/observation/.test(note) && /direction A/.test(await page.locator('.journey a').last().innerText()), note);
});

// ---------- 5. Hub links ----------
{
  const { ctx, page } = await newPage({ width: 1440, height: 900 });
  await go(page, 'index.html');
  const hrefs = await page.$$eval('main a[href]', (as) => as.map((a) => a.getAttribute('href')));
  const files = [...new Set(hrefs.map((h) => h.split('#')[0]).filter(Boolean))];
  const bad = [];
  for (const f of files) { const r = await page.request.get(BASE + f); if (r.status() !== 200) bad.push(`${f}:${r.status()}`); }
  await shot(page, 'states', 'S00-prototype-hub_1440x900');
  await shot(page, 'states', 'S00-prototype-hub_1440x900', 'fullpage');
  check('hub.links_resolve', bad.length === 0, `${hrefs.length} links, ${files.length} files`, bad);
  const sec = await page.request.get(BASE + '.git/config');
  check('server.dotpaths_refused', sec.status() === 404, `.git/config -> ${sec.status()}`);
  await ctx.close();
}

await browser.close();
const failed = results.checks.filter((c) => c.result !== 'pass');
const count = (d, ext) => fs.readdirSync(path.join(OUT, d)).filter((f) => f.endsWith(ext)).length;
results.summary = {
  checks: results.checks.length, passed: results.checks.length - failed.length, failed: failed.length,
  audited_captures: results.captures.length,
  viewport_screenshots: results.images.filter((i) => i.kind === 'viewport').length,
  fullpage_screenshots: results.images.filter((i) => i.kind === 'fullpage').length,
  pdf_rasters: results.images.filter((i) => i.kind === 'pdf-raster-80dpi').length,
  png_files: count('screens', '.png') + count('screens-full', '.png') + count('states', '.png') + count('print', '.png'),
  pdfs: count('print', '.pdf'),
  axe: 'not run: axe-core is not available locally and was not installed',
  previous_run_note: 'design-01 self-QA reported 65/65 checks with full-document captures; this run uses a different (fixed-viewport) method and a different check set, so the counts are not comparable.',
};
fs.writeFileSync(path.join(OUT, 'qa-results.json'), JSON.stringify(results, null, 1) + '\n');
console.log(JSON.stringify(results.summary));
process.exit(failed.length ? 1 : 0);
