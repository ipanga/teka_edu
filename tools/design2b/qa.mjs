// Phase 2B prototype self-QA (Claude-authored SELF-validation; not Codex's review).
// Drives the existing local Chrome (bundled Playwright, nothing downloaded) through
// prototypes/phase2b served by tools/design2b/serve.py on 127.0.0.1:8766.
//
// Evidence method: the matrix uses REAL fixed viewports (360x800, 390x844,
// 768x1024, 1440x900, DPR 1) and captures the viewport only. Full-page frames are
// separate files (screens-full/, *_full.png). Every image's viewport, DPR and pixel
// size is recorded. "Zoom-equivalent" captures are layout emulations (CSS width at
// DPR 2), NOT native browser zoom.
//
// Usage: node tools/design2b/qa.mjs [--base http://127.0.0.1:8766/phase2b/]
// Output: docs/design/evidence/phase2b/self/ (screens/, screens-full/, states/, qa-results.json)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from '../design/lib/browser.mjs';
import { auditPage } from '../design/lib/audit.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'docs/design/evidence/phase2b/self');
const args = process.argv.slice(2);
// --self-serve: start a bounded in-process static server for this run only
// (127.0.0.1, ephemeral port, prototypes/ only, dot-paths/traversal/listings
// refused, no-store), closed when the run ends. Same rules as serve.py.
let selfServer = null;
if (args.includes('--self-serve')) {
  const http = await import('node:http');
  const PROTO = path.join(ROOT, 'prototypes');
  const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml' };
  selfServer = http.createServer((req, res) => {
    const raw = decodeURIComponent((req.url || '/').split('?')[0].split('#')[0]);
    const parts = raw.split('/').filter(Boolean);
    let file = path.resolve(PROTO, '.' + raw);
    const deny = () => { res.writeHead(404, { 'Cache-Control': 'no-store' }); res.end('Not found'); };
    if (parts.some((p) => p.startsWith('.')) || raw.includes('\0') || (file !== PROTO && !file.startsWith(PROTO + path.sep))) return deny();
    try { if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html'); } catch { return deny(); }
    fs.readFile(file, (err, buf) => {
      if (err) return deny();
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
      res.end(buf);
    });
  });
  await new Promise((r) => selfServer.listen(0, '127.0.0.1', r));
}
const BASE = selfServer ? `http://127.0.0.1:${selfServer.address().port}/phase2b/` : (args.includes('--base') ? args[args.indexOf('--base') + 1] : 'http://127.0.0.1:8766/phase2b/');
const ORIGIN = new URL(BASE).origin;
const VIEWPORTS = [[360, 800], [390, 844], [768, 1024], [1440, 900]];
const STORE_KEY = 'teka-proto-phase2b:v1';
const SECRET = 'Phrase-de-passe-FICTIVE-2026';

export const VIEWS = [
  ['V01-public-landing', 'visitor', 'famille/index.html#/'],
  ['V02-registration', 'visitor', 'famille/index.html#/inscription'],
  ['V03-email-verification', 'visitor', 'famille/index.html#/verification?etat=valide'],
  ['V04-login-recovery', 'visitor', 'famille/index.html#/connexion'],
  ['V05-household-onboarding', 'newParent', 'famille/index.html#/bienvenue/1'],
  ['V06-add-edit-child', 'parentA', 'famille/index.html#/app/enfants/chd_9PX2/modifier'],
  ['V07-same-level-siblings', 'parentA', 'famille/index.html#/app/aujourdhui'],
  ['V08-individual-progress', 'parentA', 'famille/index.html#/app/enfants/chd_3MK8'],
  ['V09-parent-account-settings', 'parentA', 'famille/index.html#/app/compte'],
  ['V10-caregiver-invitations', 'parentA', 'famille/index.html#/app/foyer'],
  ['V11-superadmin-dashboard', 'superadmin', 'admin/index.html#/'],
  ['V12-users-list', 'superadmin', 'admin/index.html#/utilisateurs'],
  ['V13-user-detail-status', 'superadmin', 'admin/index.html#/utilisateurs/usr_A01'],
  ['V14-household-overview', 'superadmin', 'admin/index.html#/foyers?foyer=hh_A7Q2'],
  ['V15-global-analytics', 'superadmin', 'admin/index.html#/analyses'],
  ['V16-audit-security', 'superadmin', 'admin/index.html#/securite'],
  ['V17-platform-configuration', 'superadmin', 'admin/index.html#/configuration'],
  ['V18-pedagogical-administration', 'editorialOwner', 'pedagogie/index.html#/paquet/2026-09'],
];

for (const d of ['screens', 'screens-full', 'states', 'downloads']) {
  fs.rmSync(path.join(OUT, d), { recursive: true, force: true });
  fs.mkdirSync(path.join(OUT, d), { recursive: true });
}
const results = { generated: new Date().toISOString(), base: BASE, tool: 'tools/design2b/qa.mjs', attribution: 'Claude self-QA (automated, Chromium only). Not Codex review, not axe-core, not a WCAG certification, not a backend or security test.', browser: null, node: process.version, checks: [], captures: [], images: [], external_requests: [] };
const check = (id, pass, detail) => { results.checks.push({ id, result: pass ? 'pass' : 'FAIL', detail }); if (!pass) console.log('FAIL', id, '-', typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 300)); };

const { browser, executablePath, version } = await launch();
results.browser = { executablePath, version };

async function newPage(vp, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: vp[0], height: vp[1] }, deviceScaleFactor: opts.dpr || 1, reducedMotion: opts.reducedMotion || 'no-preference', acceptDownloads: true });
  const page = await ctx.newPage();
  page._errors = [];
  page.on('console', (m) => { if (m.type() === 'error') page._errors.push(m.text()); });
  page.on('pageerror', (e) => page._errors.push('pageerror: ' + e.message));
  page.on('request', (r) => { const u = r.url(); if (!u.startsWith(ORIGIN) && !u.startsWith('data:') && !u.startsWith('blob:')) results.external_requests.push(u); });
  return page;
}
// Navigation retries only when a page failed to initialise (a script request was
// reset by the local preview server); every retry is recorded in the results.
results.navigation_retries = [];
async function fresh(page, scn, url) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    await page.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
    const hubOk = await page.evaluate(() => !!(window.P2B && window.P2B.reset));
    if (!hubOk) { results.navigation_retries.push(`hub before ${url} (attempt ${attempt})`); if (page._errors) page._errors.length = 0; await page.waitForTimeout(300); continue; }
    await page.evaluate((s) => { window.P2B.reset(s); }, scn);
    await page.goto(BASE + url, { waitUntil: 'networkidle' });
    await page.waitForTimeout(120);
    const ok = await page.evaluate(() => !!document.querySelector('main') && !!window.P2B);
    if (ok) return;
    results.navigation_retries.push(`${url} (attempt ${attempt})`);
    if (page._errors) page._errors.length = 0; // errors of the failed load are not the page's own
    await page.waitForTimeout(300);
  }
  throw new Error('page failed to initialise after 3 attempts: ' + url);
}
async function shot(page, dir, name, kind = 'viewport') {
  await page.waitForTimeout(250); // let the 220 ms page-transition fade finish (it is disabled under reduced motion)
  const file = path.join(OUT, dir, `${name}${kind === 'fullpage' ? '_full' : ''}.png`);
  await page.screenshot({ path: file, fullPage: kind === 'fullpage' });
  const vp = page.viewportSize();
  const dpr = await page.evaluate(() => devicePixelRatio);
  const buf = fs.readFileSync(file);
  results.images.push({ file: path.relative(ROOT, file), kind, viewport: vp, dpr, pixels: { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) } });
}
const text = (page, sel) => page.locator(sel).first().innerText().catch(() => '');
const h1 = (page) => text(page, 'main h1');
const activeId = (page) => page.evaluate(() => (document.activeElement && (document.activeElement.id || document.activeElement.className || document.activeElement.tagName)) || '');

/* ------------------------------------------------------------ matrix */
const agg = { overflow: [], h1: [], main: [], lang: [], unnamed: [], alt: [], contrast: [], t24: [], oob: [], clip: [], strip: [], errors: [], p44: 0 };
for (const vp of VIEWPORTS) {
  const page = await newPage(vp);
  for (const [id, scn, url] of VIEWS) {
    page._errors.length = 0;
    await fresh(page, scn, url);
    const a = await auditPage(page);
    const strip = await page.evaluate(() => { const s = document.querySelector('.p2b-strip'); if (!s) return null; const r = s.getBoundingClientRect(); return { text: s.innerText, top: Math.round(r.top), visible: r.height > 0 }; });
    const tag = `${id}@${vp[0]}`;
    if (a.overflow_px > 0) agg.overflow.push(`${tag}:${a.overflow_px}`);
    if (a.h1_count !== 1) agg.h1.push(`${tag}:${a.h1_count}`);
    if (a.main_count !== 1) agg.main.push(tag);
    if (a.html_lang !== 'fr') agg.lang.push(tag);
    if (a.unnamed_controls.length) agg.unnamed.push(`${tag}:${a.unnamed_controls.join('|')}`);
    if (a.images_missing_alt) agg.alt.push(tag);
    if (a.contrast_failures.length) agg.contrast.push(`${tag}:${a.contrast_failures.join('|')}`);
    if (a.targets_below_24.length) agg.t24.push(`${tag}:${a.targets_below_24.join('|')}`);
    if (a.controls_out_of_bounds.length) agg.oob.push(`${tag}:${a.controls_out_of_bounds.join('|')}`);
    if (a.fixed_bar_controls_clipped.length) agg.clip.push(`${tag}:${a.fixed_bar_controls_clipped.join('|')}`);
    if (!strip || !strip.visible || strip.top > 0 || !/Prototype/.test(strip.text) || !/aucune authentification/.test(strip.text)) agg.strip.push(tag);
    if (page._errors.length) agg.errors.push(`${tag}:${page._errors.join('|')}`);
    agg.p44 += a.primary_below_44.length;
    results.captures.push({ id, scenario: scn, url, viewport: a.viewport, audit: a, strip });
    await shot(page, 'screens', `${id}_${vp[0]}x${vp[1]}`);
    if (vp[0] === 390) await shot(page, 'screens-full', `${id}_${vp[0]}x${vp[1]}`, 'fullpage');
  }
  await page.context().close();
}
const n = VIEWS.length * VIEWPORTS.length;
check('matrix.captures_18x4', results.captures.length === n, `${results.captures.length} viewport captures (18 views x 4 viewports)`);
check('matrix.no_horizontal_overflow', !agg.overflow.length, agg.overflow.length ? agg.overflow : `0 overflow in ${n} captures`);
check('matrix.one_h1_one_main', !agg.h1.length && !agg.main.length, agg.h1.concat(agg.main).join(', ') || 'one h1 and one main everywhere');
check('matrix.lang_fr', !agg.lang.length, agg.lang.join(', ') || 'html lang=fr');
check('matrix.named_controls', !agg.unnamed.length, agg.unnamed.length ? agg.unnamed : '0 unnamed controls');
check('matrix.images_alt', !agg.alt.length, agg.alt.join(', ') || 'all images have alt');
check('matrix.text_contrast', !agg.contrast.length, agg.contrast.length ? agg.contrast : '0 rendered text nodes below 4.5:1 / 3:1');
check('matrix.targets_aa_24px', !agg.t24.length, agg.t24.length ? agg.t24 : '0 controls below 24x24 CSS px (inline text links excepted)');
check('matrix.controls_in_bounds', !agg.oob.length && !agg.clip.length, agg.oob.concat(agg.clip).length ? agg.oob.concat(agg.clip) : '0 controls outside viewport/scroller or clipped in fixed bars');
check('matrix.persistent_prototype_label', !agg.strip.length, agg.strip.length ? agg.strip : `prototype/fictional/no-auth strip at top of all ${n} captures`);
check('matrix.no_console_errors', !agg.errors.length, agg.errors.length ? agg.errors : '0 console errors');
results.primary_below_44_preference = agg.p44;

/* ------------------------------------------------------------ flows */
const pg = await newPage([1440, 900]);
const ph = await newPage([390, 844]);
const storeVal = (page) => page.evaluate((k) => sessionStorage.getItem(k) || '', STORE_KEY);

// F01 registration validation + no secret retained
await fresh(ph, 'visitor', 'famille/index.html#/inscription');
await ph.click('form[data-form=register] button[type=submit]');
const regSum = await activeId(ph);
const regErr = await ph.locator('#reg-sum li').count();
await ph.fill('#reg-email', 'revue.fictive@exemple.test');
await ph.fill('#reg-pw', SECRET);
await ph.check('#reg-adult'); await ph.check('#reg-privacy');
await ph.click('form[data-form=register] button[type=submit]');
await ph.waitForTimeout(150);
const regHash = await ph.evaluate(() => location.hash);
const leak = (await storeVal(ph)).includes(SECRET) || (await storeVal(ph)).includes('revue.fictive') || (await ph.evaluate((s) => [...document.querySelectorAll('input')].some((i) => i.value.includes(s)), SECRET));
check('flow.registration_validation_focus', regSum === 'reg-sum' && regErr === 4, `error summary focused (${regSum}), ${regErr} errors`);
check('flow.registration_no_secret_retained', regHash.includes('etat=envoye') && !leak, `confirmation shown (${regHash}); password/e-mail absent from storage and inputs`);

// F02 verification / reset / login states
const states = { 'famille/index.html#/verification?etat=expire': 'expiré', 'famille/index.html#/verification?etat=utilise': 'déjà servi', 'famille/index.html#/reinitialisation?etat=expire': 'expiré', 'famille/index.html#/reinitialisation?etat=utilise': 'déjà servi', 'famille/index.html#/connexion?etat=verrouille': 'Se connecter', 'famille/index.html#/connexion?etat=mfa': 'deux étapes', 'famille/index.html#/connexion?etat=session-revoquee': 'Se connecter' };
const stBad = [];
for (const [u, want] of Object.entries(states)) { await fresh(ph, 'visitor', u); const t = await h1(ph); if (!t.includes(want)) stBad.push(`${u}:${t}`); }
check('flow.auth_error_states', !stBad.length, stBad.join(', ') || `${Object.keys(states).length} auth states render their own heading`);

// F03 login (simulated) and logout clears state
await fresh(pg, 'visitor', 'famille/index.html#/connexion');
await pg.fill('#login-email', 'parent.a@exemple.test'); await pg.fill('#login-pw', SECRET);
await pg.click('form[data-form=login] button[type=submit]');
await pg.waitForTimeout(150);
const afterLogin = await h1(pg);
const pwLeak = (await storeVal(pg)).includes(SECRET);
await pg.click('.sidebar-foot [data-act=logout]');
await pg.click('#lo-form button[type=submit]');
await pg.waitForTimeout(150);
const afterLogout = await h1(pg);
const scnAfter = await pg.evaluate(() => window.P2B.state.scenario);
check('flow.login_logout', afterLogin === 'Aujourd’hui' && afterLogout.includes('déconnecté') && scnAfter === 'visitor' && !pwLeak, `login → ${afterLogin}; logout → ${afterLogout}; scenario ${scnAfter}; password not stored`);

// F04 onboarding
await fresh(pg, 'newParent', 'famille/index.html#/bienvenue/1');
await pg.click('form[data-form=onb1] button[type=submit]');
await pg.waitForTimeout(100);
await pg.click('form[data-form=onb2] button[type=submit]');
const onbErr = await pg.locator('#onb2-sum li').count();
await pg.fill('#onb-name', 'Lou'); await pg.check('#onb-level-ps');
await pg.click('form[data-form=onb2] button[type=submit]');
await pg.waitForTimeout(100);
await pg.goto(BASE + 'famille/index.html#/bienvenue/4'); await pg.waitForTimeout(100);
const onbDone = await pg.locator('main').innerText();
check('flow.onboarding_household_child', onbErr === 2 && onbDone.includes('Lou') && onbDone.includes('Petite Section'), `step-2 errors ${onbErr}; final step lists the new child`);

// F05 siblings view, per-child today status
await fresh(pg, 'parentA', 'famille/index.html#/app/aujourdhui');
const cards = await pg.locator('.kid-card').count();
const cardTxt = await pg.locator('.kid-grid').innerText();
check('flow.siblings_distinct_today', cards === 3 && /Séance du jour terminée/.test(cardTxt) && /En pause/.test(cardTxt) && /pas encore commencée/i.test(cardTxt), `${cards} cards: Mila done, Noé paused, Imani not started`);
await shot(pg, 'states', 'S01-siblings-today_1440x900');

// F06 start a session for Imani, record an activity, stats update
await pg.click('button[data-act=start][data-child=chd_5GT4]');
await pg.click('#st-form button[type=submit]');
await pg.waitForTimeout(100);
await pg.click('button[data-act=actdone]');
await pg.waitForTimeout(100);
await pg.goto(BASE + 'famille/index.html#/app/enfants/chd_5GT4'); await pg.waitForTimeout(150);
const imaniDays = await pg.locator('.stat .num').first().innerText();
const imaniBind = await pg.evaluate(() => window.P2B.state.db.dayBindings.filter((b) => b.childId === 'chd_5GT4').length);
check('flow.session_start_counts_day_once', imaniDays === '2' && imaniBind === 2, `Imani learning days now ${imaniDays}; ${imaniBind} day bindings`);

// F07 second session same day -> 409 dialog
await fresh(pg, 'parentA', 'famille/index.html#/app/aujourdhui?demo=deuxieme-seance');
await pg.waitForTimeout(200);
const dlg409 = await text(pg, '#dialog h2');
await shot(pg, 'states', 'S02-one-session-per-day-409_1440x900');
check('flow.one_session_per_child_day', dlg409.includes('Une seule séance par jour'), dlg409);

// F08 progress statistics for Mila
await fresh(pg, 'parentA', 'famille/index.html#/app/enfants/chd_3MK8');
const nums = await pg.locator('.stat .num').allInnerTexts();
const progTxt = await pg.locator('main').innerText();
check('flow.progress_stats_mila', nums.join('|') === '4|3|0|12|75 min' && progTxt.includes('Compétences reprises (1)') && progTxt.includes('Prévue le') && progTxt.includes('Faite le'), `tiles ${nums.join(' | ')}; planned/actual dates shown; 1 revisit`);
await fresh(pg, 'parentA', 'famille/index.html#/app/enfants/chd_9PX2');
const noeNums = await pg.locator('.stat .num').allInnerTexts();
const noeTxt = await pg.locator('main').innerText();
check('flow.progress_stats_noe_distinct', noeNums.join('|') === '2|0|2|4|25 min' && noeTxt.includes('Saisie le') && noeTxt.includes('À la place de la séance'), `Noé tiles ${noeNums.join(' | ')}; ingestion date and "instead of" shown`);
await shot(pg, 'states', 'S03-progress-noe-same-class_1440x900');

// F09 isolation and grants (UI)
const iso = [];
for (const [scn, url, want] of [['parentB', 'famille/index.html#/app/enfants/chd_3MK8', 'Profil introuvable'], ['caregiverA', 'famille/index.html#/app/enfants/chd_3MK8', 'Profil introuvable'], ['caregiverA', 'famille/index.html#/app/enfants/chd_9PX2', 'Noé'], ['caregiverA', 'famille/index.html#/app/enfants/chd_9PX2/modifier', 'réservée'], ['caregiverA', 'famille/index.html#/app/enfants/ajouter', 'réservée'], ['visitor', 'famille/index.html#/app/aujourdhui', 'Se connecter']]) {
  await fresh(pg, scn, url); const t = await h1(pg); if (!t.includes(want)) iso.push(`${scn} ${url}: ${t}`);
}
await fresh(pg, 'parentB', 'famille/index.html#/app/enfants/chd_3MK8');
await shot(pg, 'states', 'S04-parentB-denied-mila_1440x900');
await fresh(pg, 'caregiverA', 'famille/index.html#/app/aujourdhui');
const cgCards = await pg.locator('.kid-card').count();
await shot(pg, 'states', 'S05-caregiver-one-grant_1440x900');
check('flow.isolation_and_grants_ui', !iso.length && cgCards === 1, iso.join('; ') || `B→Mila 404-style, caregiver sees Noé only (${cgCards} card), owner-only actions refused, visitor sent to login`);

// F10 household switch clears in-memory state
await pg.selectOption('#hh-switch', 'hh_C2M5');
await pg.waitForTimeout(150);
const swTxt = await pg.locator('main').innerText();
const mem = await pg.evaluate(() => Object.keys(window.P2B.memory).length);
check('flow.household_switch_clears_memory', /Aucun profil/.test(swTxt) && mem === 0, `household C shown empty; in-memory keys ${mem}`);

// F11 observation guards
await fresh(pg, 'parentA', 'famille/index.html#/app/enfants/chd_5GT4');
await pg.click('main button[data-act=observe]');
await pg.selectOption('#ob-comp', 'TK-GS-LNG-PHM-02'); await pg.selectOption('#ob-concept', 'demonstrated'); await pg.selectOption('#ob-production', 'mixed');
await pg.click('#ob-form button[type=submit]');
const obErr = await text(pg, '#ob-sum');
await shot(pg, 'states', 'S06-observation-language-guard_1440x900');
await pg.selectOption('#ob-production', 'words'); await pg.click('#ob-form button[type=submit]'); await pg.waitForTimeout(100);
const obsCount = await pg.evaluate(() => window.P2B.state.db.observations.filter((o) => o.childId === 'chd_5GT4').length);
check('flow.observation_guards', /Objectif de langage/.test(obErr) && obsCount === 2, `language guard shown; valid observation saved (${obsCount})`);

// F12 archive / restore, enrollment change keeps history
await fresh(pg, 'parentA', 'famille/index.html#/app/enfants/chd_9PX2/modifier');
await pg.click('button[data-act=archive]'); await pg.click('#dlg-form button[type=submit]'); await pg.waitForTimeout(100);
const archived = await pg.locator('.banner').innerText().catch(() => '');
await pg.click('button[data-act=restore]'); await pg.waitForTimeout(100);
const restored = await pg.locator('form[data-form=editChild]').count();
await fresh(pg, 'parentA', 'famille/index.html#/app/enfants/chd_3MK8/modifier');
await pg.click('button[data-act=enrollChange]'); await pg.check('#en-form input[value=GS]'); await pg.click('#en-form button[type=submit]'); await pg.waitForTimeout(100);
const enrTxt = await pg.locator('main').innerText();
const milaSessions = await pg.evaluate(() => window.P2B.state.db.sessions.filter((s) => s.childId === 'chd_3MK8').length);
check('flow.archive_restore_enrollment', /archivé/.test(archived) && restored === 1 && /Inscription close/.test(enrTxt) && milaSessions === 3, `archive banner, restore returns form, enrollment change closes PS with ${milaSessions} sessions kept`);
await shot(pg, 'states', 'S07-enrollment-change-history_1440x900');

// F13 invitations: default no child, revoke
await fresh(pg, 'parentA', 'famille/index.html#/app/foyer');
await pg.click('form[data-form=invite] button[type=submit]');
const invErr = await pg.locator('#inv-sum li').count();
await pg.fill('#inv-email', 'aide.fictive@exemple.test'); await pg.click('form[data-form=invite] button[type=submit]'); await pg.waitForTimeout(100);
const invRow = await pg.locator('tbody tr').first().innerText();
await pg.locator('button[data-act=revokeInv]').first().click(); await pg.waitForTimeout(100);
const invRow2 = await pg.locator('tbody tr').first().innerText();
check('flow.invitation_default_none_revoke', invErr === 1 && /Aucun profil/.test(invRow) && /Annulée/.test(invRow2), `validation ${invErr}; new invitation grants no child; revoked`);
await shot(pg, 'states', 'S08-invitations_1440x900', 'fullpage');

// F14 recent re-authentication for export; secret cleared
await fresh(pg, 'parentA', 'famille/index.html#/app/compte');
await pg.click('button[data-act=requestExport]');
const raTitle = await text(pg, '#dialog h2');
await pg.click('#ra-form button[type=submit]');
const raErr = await pg.locator('#ra-sum li').count();
await pg.fill('#ra-pw', SECRET); await pg.click('#ra-form button[type=submit]'); await pg.waitForTimeout(100);
const expTxt = await pg.locator('#sec-data').innerText();
const raLeak = (await storeVal(pg)).includes(SECRET);
check('flow.recent_auth_export', raTitle.includes('Confirmez') && raErr === 1 && /en préparation/.test(expTxt) && !raLeak, `re-auth dialog, empty refused, export pending; secret not stored`);

// F15 admin access gates
const gates = [];
for (const [scn, want] of [['parentA', 'Accès refusé'], ['pedagogue', 'Accès refusé'], ['superadminNoMfa', 'Second facteur requis'], ['visitor', 'Connexion administrateur requise']]) {
  await fresh(pg, scn, 'admin/index.html#/utilisateurs'); const t = await h1(pg); const rows = await pg.locator('table.data').count(); if (!t.includes(want) || rows) gates.push(`${scn}:${t}:${rows}`);
}
await fresh(pg, 'superadmin', 'pedagogie/index.html#/'); const pedDeny = await h1(pg);
await fresh(pg, 'pedagogue', 'admin/index.html#/'); await shot(pg, 'states', 'S09-pedagogue-denied-admin_1440x900');
check('flow.admin_gates', !gates.length && pedDeny === 'Accès refusé', gates.join(', ') || 'parent/pedagogue 403, no-MFA superadmin step-up, visitor login; superadmin refused on /pedagogie; no table data rendered');

// F16 pagination and filters
await fresh(pg, 'superadmin', 'admin/index.html#/utilisateurs');
const p1 = await pg.locator('tbody tr').count(); const first1 = await pg.locator('tbody tr td').first().innerText();
await pg.goto(BASE + 'admin/index.html#/utilisateurs?page=2'); await pg.waitForTimeout(100);
const first2 = await pg.locator('tbody tr td').first().innerText();
await pg.fill('#f-q', ''); await pg.selectOption('#f-statut', 'suspended'); await pg.click('form[data-form=userFilter] button[type=submit]'); await pg.waitForTimeout(100);
const pills = await pg.locator('tbody .pill').allInnerTexts();
await fresh(pg, 'superadmin', 'admin/index.html#/utilisateurs?q=inconnu%40exemple.test'); const empty = await pg.locator('.empty h2').innerText().catch(() => '');
check('flow.users_pagination_filter', p1 === 20 && first1 !== first2 && pills.length > 0 && pills.every((p) => p === 'Suspendu') && /Aucun compte/.test(empty), `page size ${p1}; page 2 differs; ${pills.length} suspended; empty state`);
await fresh(pg, 'superadmin', 'admin/index.html#/utilisateurs?statut=suspended'); await shot(pg, 'states', 'S10-users-filter-suspended_1440x900');

// F17 suspend flow: recent auth + reason + audit; parent then blocked
await fresh(pg, 'superadmin', 'admin/index.html#/utilisateurs/usr_A01');
await pg.click('button[data-act=suspend]');
await pg.fill('#ra-pw', SECRET); await pg.fill('#ra-code', '123456'); await pg.click('#ra-form button[type=submit]'); await pg.waitForTimeout(100);
await pg.click('#dlg-form button[type=submit]');
const reasonErr = await pg.locator('#dlg-sum li').count();
await shot(pg, 'states', 'S11-suspend-reason-required_1440x900');
await pg.fill('#dlg-reason', 'Revue fictive : test de suspension'); await pg.click('#dlg-form button[type=submit]'); await pg.waitForTimeout(150);
const pillTxt = await pg.locator('.page-head .pill').first().innerText();
const auditHit = await pg.evaluate(() => window.P2B.state.auditExtra.some((e) => e.action === 'account.suspend' && e.target === 'usr_A01' && !/Phrase|1234/.test(JSON.stringify(e))));
await pg.goto(BASE + 'index.html'); await pg.evaluate(() => window.P2B.setScenario('parentA'));
await pg.goto(BASE + 'famille/index.html#/app/aujourdhui', { waitUntil: 'networkidle' }); await pg.waitForTimeout(100);
const blocked = await pg.locator('main').innerText();
const kept = await pg.evaluate(() => window.P2B.state.db.children.filter((c) => c.householdId === 'hh_A7Q2' && !c.deletedAt).length);
check('flow.suspend_preserves_household', reasonErr === 1 && pillTxt === 'Suspendu' && auditHit && /suspendu/.test(blocked) && kept === 4, `reason required; status ${pillTxt}; audited without secrets; parent blocked; ${kept} child profiles kept`);

// F18 self-protection
await fresh(pg, 'superadmin', 'admin/index.html#/utilisateurs/usr_SA1');
const selfDis = await pg.locator('button[data-act=suspend]').getAttribute('aria-disabled');
const selfDem = await pg.locator('button[data-act=demote]').getAttribute('aria-disabled');
await shot(pg, 'states', 'S12-own-account-guards_1440x900');
check('flow.self_protection', selfDis === 'true' && selfDem === 'true', 'own suspend/demote are disabled with an explanation');

// F19 analytics suppression + CSV
await fresh(pg, 'superadmin', 'admin/index.html#/analyses?cohorte=2026-10&niveau=GS');
await pg.locator('details.ch-data').first().evaluate((d) => { d.open = true; });
const sup = await pg.locator('td.suppressed').count();
const zeros = await pg.locator('details.ch-data').first().locator('td').allInnerTexts();
await shot(pg, 'states', 'S13-low-cohort-suppressed_1440x900', 'fullpage');
await pg.click('button[data-act=csv]');
await pg.fill('#ra-pw', SECRET); await pg.fill('#ra-code', '123456'); await pg.click('#ra-form button[type=submit]'); await pg.waitForTimeout(150);
const csvPrev = await text(pg, '#dialog pre');
await shot(pg, 'states', 'S14-csv-export-preview_1440x900');
const [dl] = await Promise.all([pg.waitForEvent('download'), pg.click('#csv-dl')]);
const csvFile = path.join(OUT, 'downloads', dl.suggestedFilename());
await dl.saveAs(csvFile);
const csvTxt = fs.readFileSync(csvFile, 'utf8');
const csvLines = csvTxt.trim().split('\n');
const rowsCsv = csvLines.slice(1).map((l) => l.split(','));
const wkRows = rowsCsv.filter((r) => r[1] === 'semaine_iso'), moRows = rowsCsv.filter((r) => r[1] === 'mois_civil');
// The screen's own cohort/GS weekly table, read from the release the page uses.
const screenRows = await pg.evaluate(() => [...document.querySelector('#an-1').closest('section').querySelectorAll('details.ch-data tbody tr')].map((tr) => [...tr.children].map((td) => td.innerText.trim())));
const relId = await pg.evaluate(() => window.TEKA_FIX.platform.release.id);
const daysWk = wkRows.filter((r) => r[5] === 'journees_apprentissage');
const matchesScreen = daysWk.length === screenRows.length && daysWk.every((r, i) => { const cell = screenRows[i][screenRows[i].length - 1]; return /masqué/i.test(cell) ? r[6] === '' && r[7] === 'masqué (confidentialité)' : cell.replace(/\s/g, '') === r[6]; });
const csvOk = csvLines[0] === 'version_publication,grain,periode,niveau,cohorte,indicateur,valeur,statut' && wkRows.length === 16 && moRows.length === 4 && rowsCsv.every((r) => r[0] === relId && r[3] === 'GS') && wkRows.every((r) => r[4] === '2026-10') && moRows.every((r) => r[4] === 'toutes') && !/@|usr_|hh_|chd_|T\d\d:\d\d/.test(csvTxt) && /masqué \(confidentialité\)/.test(csvTxt) && !/<\s*10|moins de seuil|complémentaire|recoupement|aucune contribution/.test(csvTxt) && csvPrev.trim() === csvTxt.trim();
results.csv_download = { file: path.relative(ROOT, csvFile), suggestedFilename: dl.suggestedFilename(), bytes: Buffer.byteLength(csvTxt), lines: csvLines.length, release: relId, filters: 'niveau=GS, cohorte=2026-10, 8 semaines', obtainedBy: 'Claude self-QA: Playwright download event in local Chromium, file saved with saveAs (NOT a Codex download)', previewEqualsFile: csvPrev.trim() === csvTxt.trim(), weeklyMatchesScreen: matchesScreen };
check('flow.analytics_suppression_csv', sup > 0 && !zeros.includes('0') && /masqué/.test(csvPrev) && csvOk && matchesScreen, `${sup} suppressed cells; no published zero; actual downloaded file ${dl.suggestedFilename()} (${csvLines.length - 1} rows): release ${relId}, GS only, October cohort for 16 weekly rows, all cohorts for 4 monthly rows (as on screen), weekly values/masks equal to the on-screen table, generic mask label without reason, preview identical to the file`);

// F20 configuration: save with reason/recent auth, then optimistic-concurrency conflict
await fresh(pg, 'superadmin', 'admin/index.html#/configuration');
await pg.locator('#sw-features-3-on').check({ force: true });
const bar = await pg.locator('.sticky-save p').innerText();
await pg.click('.sticky-save button[type=submit]');
await pg.fill('#ra-pw', SECRET); await pg.fill('#ra-code', '123456'); await pg.click('#ra-form button[type=submit]'); await pg.waitForTimeout(100);
await pg.fill('#dlg-reason', 'Revue fictive'); await pg.click('#dlg-form button[type=submit]'); await pg.waitForTimeout(100);
const ver = await pg.evaluate(() => window.P2B.state.config.version);
await pg.evaluate(() => { window.P2B.state.flags.configConflict = true; });
await pg.locator('#sw-features-4-on').check({ force: true });
await pg.click('.sticky-save button[type=submit]');
await pg.fill('#dlg-reason', 'Revue fictive 2'); await pg.click('#dlg-form button[type=submit]'); await pg.waitForTimeout(100);
const conflict = await text(pg, '#dialog h2');
await shot(pg, 'states', 'S15-config-version-conflict_1440x900');
check('flow.config_save_and_conflict', /1 modification/.test(bar) && ver === 8 && conflict.includes('Conflit'), `save bar "${bar.slice(0, 40)}", saved v${ver}, then 409 conflict dialog`);

// F21 editorial: capability separation, owner words bound, revision invalidates
await fresh(pg, 'pedagogue', 'pedagogie/index.html#/paquet/2026-09');
const pedNoAccept = (await pg.locator('#acc-words').count()) === 0 && /non disponible pour ce rôle/.test(await pg.locator('main').innerText());
await fresh(pg, 'editorialOwner', 'pedagogie/index.html#/paquet/2026-09');
await pg.click('form[data-form=accept] button[type=submit]');
const accErr = await pg.locator('#acc-sum li').count();
await pg.fill('#acc-words', 'Oui, septembre est approuvé.'); await pg.click('form[data-form=accept] button[type=submit]'); await pg.waitForTimeout(100);
const accRa = await text(pg, '#dialog h2');
await pg.fill('#ra-pw', SECRET); await pg.fill('#ra-code', '123456'); await pg.click('#ra-form button[type=submit]'); await pg.waitForTimeout(150);
const rec = await text(pg, 'pre.record');
await shot(pg, 'states', 'S16-owner-acceptance-record_1440x900');
await pg.goto(BASE + 'index.html'); await pg.evaluate(() => window.P2B.setScenario('pedagogue'));
await pg.goto(BASE + 'pedagogie/index.html#/paquet/2026-09', { waitUntil: 'networkidle' });
await pg.click('button[data-act=newrev]'); await pg.click('#dlg-form button[type=submit]'); await pg.waitForTimeout(100);
const inval = await pg.locator('main').innerText();
await shot(pg, 'states', 'S17-revision-invalidates-acceptance_1440x900');
check('flow.editorial_acceptance_binding', pedNoAccept && accErr === 1 && accRa.includes('Confirmez') && rec.includes('Oui, septembre est approuvé.') && rec.includes('r2') && /NON autorisée/.test(rec) && /Acceptation invalidée/.test(inval) && /Rien n’est généré automatiquement/.test(inval), 'pedagogue cannot accept; owner re-authenticates, words recorded verbatim and bound to r2; production not authorised; r3 invalidates; next month never automatic');

// F22 PWA states, no SW
await fresh(pg, 'parentA', 'famille/index.html#/installer?etat=maj');
await pg.check('input[data-change=draft]'); await pg.waitForTimeout(100);
const updDisabled = await pg.locator('button[data-act=applyUpdate]').isDisabled();
await shot(pg, 'states', 'S18-pwa-update-deferred-draft_1440x900');
await fresh(ph, 'parentA', 'famille/index.html#/installer?etat=hors-ligne');
const off = await ph.locator('.offline-bar').innerText();
await shot(ph, 'states', 'S19-pwa-offline_390x844');
const sw = await pg.evaluate(async () => ('serviceWorker' in navigator) ? (await navigator.serviceWorker.getRegistrations()).length : 0);
check('flow.pwa_states_no_sw', updDisabled && /hors ligne/.test(off) && sw === 0, `update deferred while draft; offline notice; ${sw} service worker registrations`);
await fresh(ph, 'visitor', 'famille/index.html#/installer?plateforme=iphone'); await shot(ph, 'states', 'S20-pwa-install-iphone_390x844');

// F23 keyboard: skip link, focus visibility, dialog focus return
const kb = [], kbStops = [];
for (const [scn, url, presses] of [['visitor', 'famille/index.html#/', 12], ['parentA', 'famille/index.html#/app/aujourdhui', 20], ['superadmin', 'admin/index.html#/utilisateurs', 24]]) {
  await fresh(pg, scn, url);
  await pg.keyboard.press('Tab');
  const first = await pg.evaluate(() => document.activeElement.className);
  if (!/skip-link/.test(first)) kb.push(`${url}: first Tab ${first}`);
  for (let i = 0; i < presses; i++) {
    await pg.keyboard.press('Tab');
    const f = await pg.evaluate(() => {
      const el = document.activeElement; if (!el || el === document.body) return { end: true };
      const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
      const ring = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2) || /inset|rgb/.test(cs.boxShadow) && cs.boxShadow !== 'none';
      const inView = r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
      const cx = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), cy = Math.min(innerHeight - 1, Math.max(0, r.top + Math.min(r.height / 2, 10)));
      const top = document.elementFromPoint(cx, cy);
      const covered = top && !(el === top || el.contains(top) || top.contains(el) || (el.labels && [...el.labels].some((l) => l.contains(top))));
      return { ok: ring && inView && !covered, why: `${el.tagName}.${el.className} ring=${ring} inView=${inView} covered=${covered}` };
    });
    if (f.end) { kbStops.push(`${url}: ${i + 1} stops then end of page`); break; }
    if (!f.ok) kb.push(`${url}: ${f.why}`);
  }
}
await fresh(pg, 'parentA', 'famille/index.html#/app/compte');
await pg.focus('button[data-act=revokeOthers]'); await pg.keyboard.press('Enter'); await pg.waitForTimeout(100);
const inDlg = await pg.evaluate(() => !!document.activeElement.closest('dialog'));
await pg.keyboard.press('Escape'); await pg.waitForTimeout(100);
const back = await pg.evaluate(() => document.activeElement.getAttribute('data-act'));
check('flow.keyboard_focus', !kb.length && inDlg && back === 'revokeOthers', kb.length ? kb.slice(0, 8) : 'skip link first on load; every focused control visible, ringed and not covered; dialog keeps and returns focus. ' + kbStops.join('; '));
await fresh(pg, 'superadmin', 'admin/index.html#/utilisateurs');
for (let i = 0; i < 9; i++) await pg.keyboard.press('Tab');
await shot(pg, 'states', 'S21-keyboard-focus-admin_1440x900');

// F24 reduced motion
const rm = await newPage([390, 844], { reducedMotion: 'reduce' });
await fresh(rm, 'parentA', 'famille/index.html#/app/aujourdhui');
const anim = await rm.evaluate(() => { const v = document.querySelector('.view'); const cs = getComputedStyle(v); return cs.animationName + ' ' + cs.animationDuration; });
check('flow.reduced_motion', /^none/.test(anim) || / 0s$/.test(anim), anim);
await rm.context().close();

// F25 reflow at 320 CSS px and zoom-equivalent (layout emulation, not native zoom)
const r320 = await newPage([320, 720]);
const z = await newPage([720, 450], { dpr: 2 });
const reflow = [], zoomBad = [];
for (const [id, scn, url] of VIEWS) {
  await fresh(r320, scn, url); const o = await r320.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (o > 0) reflow.push(`${id}:${o}`);
  await fresh(z, scn, url); const o2 = await z.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (o2 > 0) zoomBad.push(`${id}:${o2}`);
}
await fresh(r320, 'parentA', 'famille/index.html#/app/enfants/chd_3MK8'); await shot(r320, 'states', 'S22-reflow-320-progress_320x720');
await fresh(r320, 'superadmin', 'admin/index.html#/utilisateurs'); await shot(r320, 'states', 'S23-reflow-320-users_320x720');
await fresh(z, 'superadmin', 'admin/index.html#/'); await shot(z, 'states', 'S24-zoom-equivalent-720css-dpr2-dashboard');
check('flow.reflow_320', !reflow.length, reflow.join(', ') || '18/18 views without horizontal overflow at 320 CSS px');
check('flow.zoom_equivalent_200pct_layout', !zoomBad.length, zoomBad.join(', ') || '18/18 views at 720x450 CSS px, DPR 2 (layout emulation of 1440x900 at 200 %; NOT native zoom)');
await r320.context().close(); await z.context().close();

// F26 mobile admin navigation drawer
await fresh(ph, 'superadmin', 'admin/index.html#/');
await ph.click('.sa-menu-btn'); await ph.waitForTimeout(250);
const navOpen = await ph.evaluate(() => document.getElementById('sa').classList.contains('nav-open') && document.activeElement.closest('.sa-nav') !== null);
await shot(ph, 'states', 'S25-admin-mobile-menu_390x844');
await ph.keyboard.press('Escape'); await ph.waitForTimeout(100);
const navClosed = await ph.evaluate(() => !document.getElementById('sa').classList.contains('nav-open') && document.activeElement.classList.contains('sa-menu-btn'));
check('flow.admin_mobile_menu', navOpen && navClosed, `menu opens with focus inside (${navOpen}); Escape closes and returns focus (${navClosed})`);

// F28 draft legal notices reachable before acknowledgement
await fresh(pg, 'visitor', 'famille/index.html#/inscription');
await pg.click('button[data-act=legal][data-doc=confidentialite]'); await pg.waitForTimeout(100);
const legalDlg = await pg.locator('#dialog').innerText();
await pg.keyboard.press('Escape'); await pg.waitForTimeout(100);
await fresh(pg, 'visitor', 'famille/index.html#/conditions');
const legalPage = await h1(pg);
await fresh(ph, 'visitor', 'famille/index.html#/inscription');
await ph.click('button[data-act=legal][data-doc=confidentialite]'); await ph.waitForTimeout(150);
const legalTop = await ph.evaluate(() => { const d = document.getElementById('dialog'); const h = d.querySelector('h2'); const r = h.getBoundingClientRect(); return { focus: document.activeElement === h, scrollTop: d.scrollTop, headingVisible: r.top >= 0 && r.bottom <= innerHeight, titles: d.querySelectorAll('#dlg-title').length }; });
await shot(ph, 'states', 'S32-privacy-dialog-opens-at-heading_390x844');
await ph.keyboard.press('Escape');
check('flow.legal_notices_before_consent', /Projet de texte, non validé juridiquement/.test(legalDlg) && /Ce que nous traitons/.test(legalDlg) && legalPage.includes('Conditions') && legalTop.focus && legalTop.scrollTop === 0 && legalTop.headingVisible && legalTop.titles === 1, 'privacy notice (draft, not legally validated) opens from the registration form at its heading (focused, scrollTop 0, one title) at 390x844; terms page reachable from the footer');
await fresh(pg, 'visitor', 'famille/index.html#/confidentialite'); await shot(pg, 'states', 'S26-draft-privacy-notice_1440x900');

// F29 actor change clears transient announcements; devices are scoped to the adult
await fresh(pg, 'newParent', 'famille/index.html#/bienvenue/1');
await pg.click('form[data-form=onb1] button[type=submit]'); await pg.waitForTimeout(100);
await pg.fill('#onb-name', 'Lou'); await pg.check('#onb-level-ps'); await pg.click('form[data-form=onb2] button[type=submit]'); await pg.waitForTimeout(150);
const st1 = await pg.locator('#status').textContent();
await pg.goto(BASE + 'famille/index.html#/app/compte'); await pg.waitForTimeout(100);
const devRows = await pg.locator('.device-row').count();
await pg.click('.sidebar-foot [data-act=logout]'); await pg.click('#lo-form button[type=submit]'); await pg.waitForTimeout(150);
const st2 = await pg.locator('#status').textContent();
check('flow.logout_clears_transient_and_devices_scoped', /Lou/.test(st1) && !/Lou/.test(st2) && devRows === 1, `announcement named the child before logout, not after; new adult sees ${devRows} session (its own)`);

// F30 Today: the chosen child's action is inside the first viewport on phones
const fold = [];
for (const vp of [[360, 800], [390, 844]]) {
  const t = await newPage(vp);
  await fresh(t, 'parentA', 'famille/index.html#/app/aujourdhui');
  const m = await t.evaluate(() => {
    const card = document.querySelector('.kid-card.is-selected'); const btn = card && card.querySelector('.today-box .btn-primary');
    const tab = document.querySelector('.tabbar'); const tb = tab ? tab.getBoundingClientRect().top : innerHeight;
    return btn ? { name: card.querySelector('h2').textContent, bottom: Math.round(btn.getBoundingClientRect().bottom), limit: Math.round(tb) } : null;
  });
  if (!m || m.bottom > m.limit) fold.push(`${vp[0]}: ${JSON.stringify(m)}`); else fold.push(`${vp[0]} ok (${m.name}, action bottom ${m.bottom} < tab bar ${m.limit})`);
  await t.click('[data-act=pickKid][data-child=chd_5GT4]'); await t.waitForTimeout(100);
  const im = await t.evaluate(() => { const c = document.querySelector('.kid-card.is-selected'); return c ? c.querySelector('h2').textContent : ''; });
  if (im !== 'Imani') fold.push(`${vp[0]} chooser failed: ${im}`);
  if (vp[0] === 390) await shot(t, 'states', 'S27-today-chooser-imani_390x844');
  await t.context().close();
}
{
  const t = await newPage([390, 844]);
  await fresh(t, 'parentA', 'famille/index.html#/app/aujourdhui');
  await t.evaluate(() => { const S = window.P2B.state; S.db.sessions.push({ id: 'ses_QA1', childId: 'chd_5GT4', enrollmentId: 'enr_I1', lessonKey: 'GS:2026-10-22', plannedDate: '2026-10-22', activityCount: 4, selfReportedMinutes: null }); S.db.dayBindings.push({ childId: 'chd_5GT4', actualDate: '2026-10-26', sessionId: 'ses_QA1' }); S.db.events.push({ id: 'evt_qa1', sessionId: 'ses_QA1', kind: 'session_started', actualDate: '2026-10-26', ingestedAt: '2026-10-26T16:00:00Z' }); window.P2B.save(); });
  await t.reload({ waitUntil: 'networkidle' }); await t.waitForTimeout(150);
  const lab = await t.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-act=pickKid]')].map((b) => [b.getAttribute('data-child'), b.querySelector('.sr-only').textContent])));
  check('flow.today_chooser_state_labels', /terminée/.test(lab.chd_3MK8) && /en pause/.test(lab.chd_9PX2) && /en cours/.test(lab.chd_5GT4), `chooser: Mila "${lab.chd_3MK8}", Noé "${lab.chd_9PX2}", Imani "${lab.chd_5GT4}" (in progress is no longer labelled paused)`);
  await t.context().close();
}
check('flow.today_action_above_fold_phone', fold.every((x) => / ok /.test(x) || !/failed|null|\{/.test(x)) && fold.filter((x) => / ok /.test(x)).length === 2 && !fold.some((x) => /failed/.test(x)), fold.join('; '));

// F31 analytics periods: masks invariant across ranges; calendar-month table present
await fresh(pg, 'superadmin', 'admin/index.html#/analyses?cohorte=2026-10');
const masks8 = await pg.evaluate(() => { const d = document.querySelector('#an-1').closest('section').querySelector('details.ch-data'); d.open = true; return [...d.querySelectorAll('tbody tr')].map((tr) => tr.innerText.replace(/\s+/g, ' ')); });
await fresh(pg, 'superadmin', 'admin/index.html#/analyses?periode=w4&cohorte=2026-10');
const masks4 = await pg.evaluate(() => { const d = document.querySelector('#an-1').closest('section').querySelector('details.ch-data'); d.open = true; return [...d.querySelectorAll('tbody tr')].map((tr) => tr.innerText.replace(/\s+/g, ' ')); });
const month = await pg.locator('#an-m').locator('xpath=..').innerText();
check('flow.analytics_ranges_and_months', masks8.length === 8 && masks4.length === 4 && JSON.stringify(masks8.slice(4)) === JSON.stringify(masks4) && /Septembre 2026/i.test(month) && /provisoire/i.test(month), `8-week and 4-week views agree cell-for-cell on S40–S43; monthly table with provisional October`);
await shot(pg, 'states', 'S28-analytics-4-weeks-months_1440x900', 'fullpage');

// F32 wide tables are keyboard-scrollable named regions on phones
await fresh(ph, 'superadmin', 'admin/index.html#/utilisateurs');
const reg = await ph.evaluate(() => { const w = document.querySelector('.table-wrap'); return { tab: w.getAttribute('tabindex'), role: w.getAttribute('role'), label: w.getAttribute('aria-label') }; });
check('flow.scrollable_tables_keyboard', reg.tab === '0' && reg.role === 'region' && /défilement/.test(reg.label || ''), JSON.stringify(reg));

// F33 invitation landing is generic before the invited address signs in
const invText = async (scn, q) => { await fresh(pg, scn, 'famille/index.html#/invitation' + q); return pg.locator('main').innerText(); };
const priv = /Imani|Mila|Noé|Kito|Foyer A|chd_|hh_|lecture seule|lecture et saisie/;
const invGeneric = await invText('visitor', '?jeton=inv_1');
await shot(pg, 'states', 'S29-invitation-generic-landing_1440x900');
const invBypass = await invText('visitor', '?jeton=inv_1&etat=apercu');
const invBypass2 = await invText('parentB', '?jeton=inv_1&etat=acceptee');
const invUnverified = await invText('inviteeUnverified', '?jeton=inv_1');
const invExpired = await invText('invitee', '?jeton=inv_4');
const invRevoked = await invText('invitee', '?jeton=inv_5');
const invPreview = await invText('invitee', '?jeton=inv_1');
await shot(pg, 'states', 'S33-invitation-verified-invitee-preview_1440x900');
await pg.click('button[data-act=acceptInv]'); await pg.waitForTimeout(200);
const afterAcc = await pg.evaluate(() => { const P = window.P2B; const a = P.actor(); const mem = P.state.db.memberships.filter((m) => m.userId === a.userId); const g = P.state.db.grants.filter((x) => mem.some((m) => m.id === x.membershipId)); return { email: a.email, hash: location.hash, mem: mem.length, grants: g.map((x) => x.childId + ':' + x.permission), cards: [...document.querySelectorAll('.kid-card h2')].map((h) => h.textContent), rec: document.querySelectorAll('[data-act=observe],[data-act=start]').length }; });
await shot(pg, 'states', 'S34-invitee-after-acceptance-today_1440x900');
await pg.goto(BASE + 'famille/index.html#/invitation?jeton=inv_1'); await pg.waitForTimeout(150);
const invReplay = await pg.locator('main').innerText();
const replayMem = await pg.evaluate(() => window.P2B.state.db.memberships.filter((m) => m.userId === 'usr_T01').length);
const invOk = !priv.test(invGeneric) && !priv.test(invBypass) && !priv.test(invBypass2) && /ne correspond pas/.test(invBypass2) && /Vérifiez d’abord/.test(invUnverified) && !priv.test(invUnverified) && /expirée/i.test(invExpired) && !priv.test(invExpired) && /annulée/i.test(invRevoked) && !priv.test(invRevoked) && /Imani \(lecture seule\)/.test(invPreview) && !/Foyer A|chd_|hh_/.test(invPreview);
const accOk = afterAcc.email === 'tante.a@exemple.test' && afterAcc.mem === 1 && afterAcc.grants.join() === 'chd_5GT4:read' && afterAcc.cards.join() === 'Imani' && afterAcc.rec === 0 && /déjà rejoint/.test(invReplay) && replayMem === 1;
check('flow.invitation_verified_invitee_only', invOk, 'generic for visitor (also with ?etat=apercu), other account (also with ?etat=acceptee), unverified, expired and revoked; minimal preview "Imani (lecture seule)" only for the verified intended invitee tante.a');
// Actor/scenario selection lives ONLY in the review hub: invitation views carry a hub link, no actor switch.
const invCtl = [];
for (const [scn, q] of [['visitor', '?jeton=inv_1'], ['parentB', '?jeton=inv_1'], ['inviteeUnverified', '?jeton=inv_1'], ['invitee', '?jeton=inv_4'], ['invitee', '?jeton=inv_5'], ['parentA', '?jeton=inv_1']]) {
  await fresh(pg, scn, 'famille/index.html#/invitation' + q);
  invCtl.push(await pg.evaluate(() => ({ actorButtons: document.querySelectorAll('main [data-act=invAs], main [data-scn]').length, otherActs: [...document.querySelectorAll('main [data-act]')].map((b) => b.getAttribute('data-act')).filter((x) => !['acceptInv', 'logout'].includes(x)), hub: !!document.querySelector('main a[href="../index.html"]') })));
}
await fresh(pg, 'parentA', 'famille/index.html#/app/foyer');
const foyerCtl = await pg.evaluate(() => ({ actorButtons: document.querySelectorAll('main [data-act=invAs], main [data-scn]').length, hub: !!document.querySelector('main a[href="../index.html"]') }));
check('flow.invitation_no_inline_actor_switch', invCtl.every((x) => x.actorButtons === 0 && x.otherActs.length === 0 && x.hub) && foyerCtl.actorButtons === 0 && foyerCtl.hub, `6 invitation states + owner household page: 0 actor/scenario controls, only accept/sign-out actions, a link back to the review hub (${JSON.stringify(invCtl.map((x) => x.actorButtons))})`);
check('flow.invitation_atomic_accept_exact_grant', accOk, `acceptance as ${afterAcc.email}: ${afterAcc.mem} membership, grants ${afterAcc.grants.join(',')}, Today shows ${afterAcc.cards.join(',')} with ${afterAcc.rec} recording control(s); replay says already joined, still ${replayMem} membership`);

// F34 staff cannot self-delete from family settings; step-up for staff asks the second factor
await fresh(pg, 'superadmin', 'famille/index.html#/app/compte');
await pg.click('button[data-act=deleteAccount]'); await pg.waitForTimeout(100);
const staffDel = await text(pg, '#dialog h2');
await pg.keyboard.press('Escape'); await pg.waitForTimeout(100);
await pg.click('button[data-act=requestExport]'); await pg.waitForTimeout(100);
const staffCode = await pg.locator('#ra-code').count();
check('flow.staff_self_delete_blocked', /indisponible/.test(staffDel) && staffCode === 1, 'staff account: self-deletion explained as unavailable (409 staff_role_held); step-up from family settings asks the second factor because the actor is staff');
await pg.keyboard.press('Escape'); await pg.waitForTimeout(100);
const staffMfa = await pg.evaluate(() => { const s = document.querySelector('#sec-secu').innerText; const off = document.querySelector('#sec-secu [data-act=mfaOff]'); return { on: /Activée/.test(s), session: /second facteur vérifié/.test(s), offDisabled: off && off.getAttribute('aria-disabled'), activer: !!document.querySelector('#sec-secu [data-act=mfaOn]') }; });
await shot(pg, 'states', 'S35-staff-account-mfa-enrolled_1440x900');
// Recovery-code regeneration (not a disable) is offered to staff, behind a fresh proof WITH the second factor.
await pg.click('#sec-secu button[data-act=mfaRegen]'); await pg.waitForTimeout(100);
const regenAsk = { code: await pg.locator('#ra-code').count(), codesShown: await pg.locator('#dialog .code-list').count() };
await pg.fill('#ra-pw', SECRET); await pg.fill('#ra-code', '123456'); await pg.click('#ra-form button[type=submit]'); await pg.waitForTimeout(150);
const regenDone = await pg.locator('#dialog .code-list').count();
check('flow.staff_recovery_codes_stepup', regenAsk.code === 1 && regenAsk.codesShown === 0 && regenDone === 1, 'staff "Régénérer les codes": step-up asks password + second factor before any code is shown; after it, example codes are shown (MFA stays enrolled; disable remains refused)');
await pg.keyboard.press('Escape'); await pg.waitForTimeout(100);
await fresh(pg, 'parentA', 'famille/index.html#/app/compte');
const parentMfa = await pg.evaluate(() => { const s = document.querySelector('#sec-secu').innerText; return { activer: !!document.querySelector('#sec-secu [data-act=mfaOn]'), session: /mot de passe seul/.test(s) }; });
check('flow.account_mfa_per_adult', staffMfa.on && staffMfa.session && staffMfa.offDisabled === 'true' && !staffMfa.activer && parentMfa.activer && parentMfa.session, `Superadmin 1: enrollment "Activée" (fixture), session "second facteur vérifié", Désactiver refused; Parent A: not enrolled ("Activer"), session password only`);

// F35 displayed household follows the opened child's household
await fresh(pg, 'caregiverA', 'famille/index.html#/app/aujourdhui');
await pg.selectOption('#hh-switch', 'hh_C2M5'); await pg.waitForTimeout(150);
await pg.goto(BASE + 'famille/index.html#/app/enfants/chd_9PX2'); await pg.waitForTimeout(150);
const hhNow = await pg.locator('#hh-switch').inputValue();
const alignTxt = await pg.locator('main').innerText();
const kidSel = await pg.evaluate(() => { const s = document.querySelector('#kid-switch'); return s ? [...s.options].map((o) => o.textContent + (o.selected ? '*' : '')).join('|') : ''; });
await shot(pg, 'states', 'S30-household-aligned-to-child_1440x900');
await pg.selectOption('#hh-switch', 'hh_C2M5'); await pg.waitForTimeout(150);
await pg.goto(BASE + 'famille/index.html#/app/enfants/chd_3MK8'); await pg.waitForTimeout(150);
const deniedTxt = await pg.locator('main').innerText();
const hhDenied = await pg.locator('#hh-switch').inputValue();
check('flow.household_aligns_with_child', hhNow === 'hh_A7Q2' && /Foyer affiché/.test(alignTxt) && /^Noé · PS\*$/.test(kidSel) && /introuvable/.test(deniedTxt) && !/Mila|Foyer A/.test(deniedTxt) && hhDenied === 'hh_C2M5', `authorised deep link to Noé from household C: switcher ${hhNow}, child selector "${kidSel}", notice shown; unrelated Mila: 404-style page naming nobody, displayed household unchanged (${hhDenied})`);

// F36 emergency hide/restore of an accepted revision only
await fresh(pg, 'superadmin', 'admin/index.html#/configuration');
const noAccepted = /Aucune révision acceptée/.test(await pg.locator('#c-vis').locator('xpath=..').innerText());
const raCfg = await pg.evaluate(() => ({ select: document.querySelectorAll('#c-ra, [data-cfg="adminPolicy.recentAuthMinutes"]').length, text: document.querySelector('#c-pol').parentNode.innerText }));
check('flow.config_recent_auth_locked_10min', raCfg.select === 0 && /Fenêtre de ré-authentification[\s\S]*Verrouillé[\s\S]*10 minutes/.test(raCfg.text), 'Re-authentication window shown as a locked 10 minutes (no ignored 5/15 minute setting)');
await pg.goto(BASE + 'index.html'); await pg.evaluate(() => window.P2B.setScenario('editorialOwner'));
await pg.goto(BASE + 'pedagogie/index.html#/paquet/2026-09', { waitUntil: 'networkidle' });
await pg.fill('#acc-words', 'J’accepte le paquet de septembre.'); await pg.click('form[data-form=accept] button[type=submit]'); await pg.waitForTimeout(100);
await pg.fill('#ra-pw', SECRET); await pg.fill('#ra-code', '123456'); await pg.click('#ra-form button[type=submit]'); await pg.waitForTimeout(150);
await pg.goto(BASE + 'index.html'); await pg.evaluate(() => window.P2B.setScenario('superadmin'));
await pg.goto(BASE + 'admin/index.html#/configuration', { waitUntil: 'networkidle' });
await pg.click('button[data-act=contentVis]');
await pg.fill('#ra-pw', SECRET); await pg.fill('#ra-code', '123456'); await pg.click('#ra-form button[type=submit]'); await pg.waitForTimeout(100);
await pg.fill('#dlg-reason', 'Revue fictive : signalement'); await pg.click('#dlg-form button[type=submit]'); await pg.waitForTimeout(150);
const hidden = await pg.evaluate(() => window.P2B.state.packages[0].opsHidden === true && window.P2B.state.packages[0].state === 'published_local');
await pg.goto(BASE + 'index.html'); await pg.evaluate(() => window.P2B.setScenario('pedagogue'));
await pg.goto(BASE + 'pedagogie/index.html#/paquet/2026-09', { waitUntil: 'networkidle' });
const pedNotice = /Masqué temporairement par l’exploitation/.test(await pg.locator('main').innerText());
check('flow.content_emergency_hide_accepted_only', noAccepted && hidden && pedNotice, 'no action before acceptance; after the editorial owner accepted r2, the Superadmin hid it (re-auth + reason, revision unchanged, state stays accepted/published); editorial view shows the notice');
await shot(pg, 'states', 'S31-content-emergency-hidden-editorial_1440x900');

// F27 storage hygiene
const keys = await pg.evaluate(() => ({ s: Object.keys(sessionStorage), l: localStorage.length }));
check('flow.storage_single_namespaced_key', keys.s.length === 1 && keys.s[0] === STORE_KEY && keys.l === 0, `sessionStorage ${JSON.stringify(keys.s)}; localStorage ${keys.l} keys`);
check('flow.no_external_requests', !results.external_requests.length, results.external_requests.length ? [...new Set(results.external_requests)].slice(0, 10) : 'all requests to the local preview origin (plus data:/blob:)');

await pg.context().close(); await ph.context().close();
await browser.close();
if (selfServer) { await new Promise((r) => selfServer.close(r)); results.server = 'in-process --self-serve (127.0.0.1, ephemeral port, closed at end of run)'; } else results.server = BASE;

const passed = results.checks.filter((c) => c.result === 'pass').length;
results.summary = { total: results.checks.length, passed, failed: results.checks.filter((c) => c.result !== 'pass').map((c) => c.id), images: results.images.length, viewport_images: results.images.filter((i) => i.kind === 'viewport').length, fullpage_images: results.images.filter((i) => i.kind === 'fullpage').length };
fs.writeFileSync(path.join(OUT, 'qa-results.json'), JSON.stringify(results, null, 1) + '\n');
console.log(`self-QA: ${passed}/${results.checks.length} checks passed; ${results.summary.images} images (${results.summary.viewport_images} viewport, ${results.summary.fullpage_images} full-page)`);
process.exit(results.summary.failed.length ? 1 : 0);
