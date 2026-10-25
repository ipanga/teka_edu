// Phase 2B reference-model checks (Claude-authored SELF-check, design aid).
// Exercises the pure rules in prototypes/phase2b/shared/model.js against the
// fictional fixtures: negative authorisation across households, child grants,
// role scopes, Superadmin guards, per-child statistics, the one-session-per-
// child-per-day binding, idempotency and small-cell suppression.
// IMPORTANT: no backend exists. Passing these checks shows the PROPOSED rules
// are internally consistent; it is NOT evidence of real isolation or security.
//
// Usage: node tools/design2b/model_check.mjs
// Output: docs/design/evidence/phase2b/self/model-check.json
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'docs/design/evidence/phase2b/self');
const ctx = { window: {} };
ctx.globalThis = ctx;
vm.createContext(ctx);
for (const f of ['prototypes/phase2/shared/data/demo.js', 'prototypes/phase2/shared/data/programme.js', 'prototypes/phase2b/shared/model.js', 'prototypes/phase2b/shared/fixtures.js']) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
}
const M = ctx.window.TekaModel;
const F = JSON.parse(JSON.stringify(ctx.window.TEKA_FIX, (k, v) => (typeof v === 'function' ? undefined : v)));
const PL = ctx.window.TEKA_FIX.platform;
const lessons = ctx.window.TEKA_DATA.demo.lessons;
const records = {};
ctx.window.TEKA_DATA.programme.records.forEach((r) => { records[r.id] = r; });

const checks = [];
const check = (id, pass, detail) => checks.push({ id, result: pass ? 'pass' : 'FAIL', detail });
const NOW = Date.parse('2026-10-26T16:00:00Z');
const db = () => ({ children: F.children, memberships: F.memberships, grants: F.grants, superadmins: F.adults.filter((a) => a.globalRoles.includes('superadmin')).map((a) => ({ id: a.id, status: a.status, verified: a.verified, mfaEnrolled: a.mfa })) });
const actor = (id, o = {}) => {
  const a = F.adults.find((x) => x.id === id);
  return { userId: a.id, email: a.email, verified: o.verified ?? a.verified, status: o.status ?? a.status, globalRoles: o.roles ?? a.globalRoles, session: { valid: o.valid ?? true, mfa: o.mfa ?? a.mfa, recentAuthAt: o.recentAt ?? (o.recent ? NOW - 60000 : null), recentAuthMfa: o.recentMfa ?? !!((o.recent || o.recentAt) && (o.mfa ?? a.mfa)) } };
};
const can = (a, act, res, d = db()) => M.can(a, act, res, { db: d, now: NOW });
const MILA = 'chd_3MK8', NOE = 'chd_9PX2', IMANI = 'chd_5GT4', KITO = 'chd_8ZW3', SAMI = 'chd_7RB1';

// 1. Household isolation with same-level children (all PS: Mila, Noé in A; Sami in B)
{
  const A = actor('usr_A01'), B = actor('usr_B01');
  const r = [can(A, 'child:read', { childId: MILA }), can(A, 'child:read', { childId: NOE }), can(A, 'child:read', { childId: SAMI }), can(B, 'child:read', { childId: MILA }), can(B, 'child:record', { childId: NOE }), can(B, 'child:read', { childId: SAMI })];
  check('isolation.cross_household_same_level', r[0].allow && r[1].allow && !r[2].allow && r[2].status === 404 && !r[3].allow && r[3].status === 404 && !r[4].allow && r[5].allow,
    'A reads Mila/Noé; A→Sami 404; B→Mila 404; B record Noé 404; B reads Sami');
  const ghost = can(A, 'child:read', { childId: 'chd_NOPE' });
  check('isolation.unknown_equals_foreign', ghost.status === 404 && ghost.code === r[2].code, 'Unknown and other-household children give the same 404 not_found');
}
// 2. Client-supplied household hint is ignored (child's own household is authoritative)
{
  const B = actor('usr_B01');
  const r = can(B, 'child:read', { childId: MILA, householdId: 'hh_B4K9' });
  check('isolation.client_household_hint_ignored', !r.allow && r.status === 404, 'B passing its own householdId with Mila\'s id is still 404');
}
// 3. Caregiver allow-list (default none), read vs record, owner-only actions
{
  const C = actor('usr_A02');
  const r = { noeRead: can(C, 'child:read', { childId: NOE }), noeRec: can(C, 'child:record', { childId: NOE }), mila: can(C, 'child:read', { childId: MILA }), imani: can(C, 'child:read', { childId: IMANI }), upd: can(C, 'child:update', { childId: NOE }), inv: can(C, 'household:invite', { householdId: 'hh_A7Q2' }), create: can(C, 'child:create', { householdId: 'hh_A7Q2' }), ownC: can(C, 'child:create', { householdId: 'hh_C2M5' }) };
  check('grants.caregiver_allow_list', r.noeRead.allow && r.noeRec.allow && r.mila.status === 404 && r.imani.status === 404, 'Granted Noé only; Mila and Imani 404 (no grant = invisible)');
  check('grants.caregiver_owner_only_actions', !r.upd.allow && r.upd.status === 403 && !r.inv.allow && !r.create.allow && r.ownC.allow, 'Caregiver cannot edit, invite or create in A; same adult owns household C and may create there');
  const ro = JSON.parse(JSON.stringify(F.grants)); ro[0].permission = 'read';
  const d = db(); d.grants = ro;
  const r2 = can(C, 'child:record', { childId: NOE }, d);
  check('grants.read_only_cannot_record', !r2.allow && r2.status === 403, 'A read-only grant cannot record sessions/observations');
  const revoked = JSON.parse(JSON.stringify(F.grants)); revoked[0].revokedAt = '2026-10-26';
  const d3 = db(); d3.grants = revoked;
  check('grants.revocation_effective_next_request', can(C, 'child:read', { childId: NOE }, d3).status === 404, 'After revocation the next check is 404');
}
// 4. Archived profile: readable, not writable
{
  const A = actor('usr_A01');
  check('children.archive_read_only', can(A, 'child:read', { childId: KITO }).allow && can(A, 'child:record', { childId: KITO }).code === 'child_archived' && can(A, 'child:restore', { childId: KITO }).allow && can(A, 'child:update', { childId: KITO }).code === 'child_archived', 'Archived: read + restore allowed; record/update 409');
}
// 5. Account state gates
{
  check('account.suspended_denied', can(actor('usr_A01', { status: 'suspended' }), 'child:read', { childId: MILA }).code === 'account_suspended', 'Suspended adult: all denied');
  check('account.unverified_denied', can(actor('usr_A01', { verified: false }), 'child:create', { householdId: 'hh_A7Q2' }).code === 'email_unverified', 'Unverified adult cannot create household data');
  check('account.revoked_session_denied', can(actor('usr_A01', { valid: false }), 'child:read', { childId: MILA }).status === 401, 'Revoked/expired session: 401');
}
// 6. Superadmin: no child data, MFA, recent auth, self/last protection
{
  const SA = actor('usr_SA1');
  check('superadmin.no_child_access', !can(SA, 'child:read', { childId: MILA }).allow && !can(SA, 'child:read', { childId: SAMI }).allow, 'Superadmin has no membership: children 404');
  check('superadmin.mfa_required', can(actor('usr_SA1', { mfa: false }), 'admin:user_list', {}).code === 'mfa_required', 'No second factor in session: 403 mfa_required');
  check('superadmin.recent_auth_for_sensitive', can(SA, 'admin:user_suspend', { targetUserId: 'usr_A01' }).code === 'recent_auth_required' && can(actor('usr_SA1', { recent: true }), 'admin:user_suspend', { targetUserId: 'usr_A01' }).allow && can(SA, 'admin:user_list', {}).allow, 'Sensitive actions need re-auth within 10 min; listing does not');
  const SAr = actor('usr_SA1', { recent: true });
  check('superadmin.self_demotion_denied', can(SAr, 'admin:role_superadmin_revoke', { targetUserId: 'usr_SA1' }).code === 'self_demotion_forbidden', 'Cannot remove own Superadmin role');
  check('superadmin.self_suspension_denied', can(SAr, 'admin:user_suspend', { targetUserId: 'usr_SA1' }).code === 'self_suspension_forbidden', 'Cannot suspend own account');
  // Only SA2 is still QUALIFIED (SA1 lost MFA enrolment); SA1 acting on SA2 must be refused on every removal path.
  const d = db(); d.superadmins = [{ id: 'usr_SA1', status: 'active', verified: true, mfaEnrolled: false }, { id: 'usr_SA2', status: 'active', verified: true, mfaEnrolled: true }];
  const paths = ['admin:role_superadmin_revoke', 'admin:user_suspend', 'admin:deletion_process'].map((act) => can(SAr, act, { targetUserId: 'usr_SA2' }, d).code);
  check('superadmin.last_qualified_all_paths', paths.every((c) => c === 'last_superadmin') && can(SAr, 'admin:user_suspend', { targetUserId: 'usr_SA2' }).allow, `Removing the last QUALIFIED (active, verified, MFA-enrolled) Superadmin is refused for demote, suspend and delete (${paths.join(', ')}); allowed when two are qualified. Server re-checks inside one serialized transaction`);
  check('superadmin.future_recent_auth_rejected', can(actor('usr_SA1', { recentAt: NOW + 5 * 60000 }), 'admin:user_suspend', { targetUserId: 'usr_A01' }).code === 'recent_auth_required' && can(actor('usr_SA1', { recentAt: NOW - 11 * 60000 }), 'admin:user_suspend', { targetUserId: 'usr_A01' }).code === 'recent_auth_required', 'A future-dated or expired (>10 min) re-authentication proof is rejected');
  check('account.staff_self_delete_blocked', can(actor('usr_SA1', { recent: true }), 'account:self_delete', {}).code === 'staff_role_held' && can(actor('usr_PO1', { recent: true }), 'account:self_delete', {}).code === 'staff_role_held' && can(actor('usr_A01', { recent: true }), 'account:self_delete', {}).allow && can(actor('usr_A01'), 'account:self_delete', {}).code === 'recent_auth_required', 'Staff cannot self-delete while holding a role; a parent can after re-auth');
  check('superadmin.content_visibility_sensitive', can(SA, 'admin:content_visibility', {}).code === 'recent_auth_required' && can(SAr, 'admin:content_visibility', { revisionAccepted: true }).allow && !can(actor('usr_PA1', { recent: true }), 'admin:content_visibility', { revisionAccepted: true }).allow, 'Emergency hide/restore needs Superadmin + MFA + re-auth; not available to pedagogical staff');
  check('superadmin.staff_mfa_mandatory', can(SAr, 'account:mfa_disable', {}).code === 'staff_mfa_mandatory' && can(actor('usr_A01', { recent: true }), 'account:mfa_disable', {}).allow, 'Staff cannot disable their second factor while holding a role; a parent can (after re-auth)');
  check('superadmin.not_editorial', can(SA, 'curriculum:read_draft', {}).status === 403, 'Superadmin role does not include editorial access');
}
// 7. Pedagogical admin vs editorial owner vs household owner
{
  const PA = actor('usr_PA1'), PO = actor('usr_PO1'), A = actor('usr_A01');
  check('editorial.pedagogue_scope', can(PA, 'curriculum:draft', {}).allow && !can(PA, 'curriculum:record_owner_acceptance', {}).allow && !can(PA, 'admin:user_list', {}).allow && !can(PA, 'child:read', { childId: MILA }).allow, 'Pedagogue drafts; cannot accept, list users or read children');
  const POr = actor('usr_PO1', { recent: true });
  check('editorial.owner_capability_distinct', can(POr, 'curriculum:record_owner_acceptance', {}).allow && can(PO, 'curriculum:record_owner_acceptance', {}).code === 'recent_auth_required' && !can(actor('usr_A01', { recent: true }), 'curriculum:record_owner_acceptance', {}).allow && !can(actor('usr_SA1', { recent: true }), 'curriculum:record_owner_acceptance', {}).allow, 'Only the editorial-owner capability accepts (with fresh re-auth); a household owner or Superadmin does not');
  check('editorial.staff_mfa_required', can(actor('usr_PA1', { mfa: false }), 'curriculum:draft', {}).code === 'mfa_required' && can(actor('usr_PO1', { mfa: false, recent: true }), 'curriculum:record_owner_acceptance', {}).code === 'mfa_required', 'Pedagogical and editorial staff without a second factor in session are refused');
  check('rbac.deny_by_default', can(A, 'household:unknown_action', { householdId: 'hh_A7Q2' }).code === 'unknown_action', 'Unknown actions are denied');
}
// 8. Statistics
const data = { sessions: F.sessions, events: F.events, observations: F.observations, lessons };
{
  const m = M.childStats(MILA, data), n = M.childStats(NOE, data), i = M.childStats(IMANI, data), s = M.childStats(SAMI, data);
  check('stats.mila_learning_days', m.learningDays === 4 && m.learningDates.join() === '2026-10-21,2026-10-22,2026-10-23,2026-10-26', `Mila days ${m.learningDays} (${m.learningDates.join(' ')}): pause on 22 + resume on 23 both count; retries do not`);
  check('stats.retry_deduplicated', m.activitiesCompleted === 12, `Mila activities ${m.activitiesCompleted} (activity 2 of 21 Oct recorded twice counts once)`);
  check('stats.session_status', m.sessionsCompleted === 3 && m.sessionsPaused === 0 && n.sessionsCompleted === 0 && n.sessionsEndedPartial === 1 && n.sessionsPaused === 1, `Mila 3 completed; Noé 0 completed, 1 ended partial, 1 paused`);
  check('stats.self_reported_time_nullable', m.selfReportedMinutes === 75 && m.sessionsWithReportedTime === 2 && i.selfReportedMinutes === null, `Mila 75 min over 2 sessions; Imani null (never reported, not zero)`);
  const mIds = m.introduced.map((x) => x.id);
  check('stats.exposure_not_planned_tags', m.introduced.length === 10 && !mIds.includes('TK-PS-ART-ECO-01') && m.revisited.length === 1 && m.revisited[0].id === 'TK-PS-MTH-MOT-02', `Mila introduced ${m.introduced.length} from done activities only (26 Oct activity 3 was replaced by a catch-up block, so TK-PS-ART-ECO-01 is not counted although planned); revisited ${m.revisited.map((x) => x.id)}`);
  const noeIds = n.introduced.map((x) => x.id);
  check('stats.skipped_activity_no_exposure', !noeIds.includes('TK-PS-LNG-DIS-01'), 'Noé skipped activity 4 of 21 Oct: its competency is not counted');
  check('stats.siblings_disjoint', m.learningDays !== n.learningDays && JSON.stringify(m.learningDates) !== JSON.stringify(n.learningDates) && s.learningDays === 2, `Same-level siblings differ: Mila ${m.learningDates}, Noé ${n.learningDates}; Sami (B) ${s.learningDays}`);
  const oct = M.childStats(MILA, data, { from: '2026-10-23', to: '2026-10-31' });
  check('stats.period_filter_actual_date', oct.learningDays === 2, 'Period filters use the ACTUAL local date (23 and 26 Oct)');
  check('stats.period_first_ever_vs_revisit', oct.introduced.length === 3 && oct.revisited.length === 1 && oct.revisited[0].id === 'TK-PS-MTH-MOT-02' && oct.practised.length === 4, `23–31 Oct: ${oct.introduced.length} first-ever exposures, 1 revisit (MOT-02 first seen 21 Oct), ${oct.practised.length} practised; a competency first seen before the period is never "introduced" in it`);
  // Codex adversarial case: first exposure in September, repeated in October.
  const synthL = { 'X:1': { activities: [{ n: 1, serves: ['competency-X'] }] } };
  const synth = { sessions: [{ id: 's1', childId: 'c', lessonKey: 'X:1', activityCount: 1 }, { id: 's2', childId: 'c', lessonKey: 'X:1', activityCount: 1 }], events: [{ sessionId: 's1', kind: 'activity_done', activity: 1, actualDate: '2026-09-15' }, { sessionId: 's2', kind: 'activity_done', activity: 1, actualDate: '2026-10-02' }], observations: [], lessons: synthL };
  const so = M.childStats('c', synth, { from: '2026-10-01', to: '2026-10-31' });
  // Codex DOC-STATS-02 receipt: out-of-order ingestion; open-session attribution follows the latest ACTUAL date.
  const late = { sessions: [{ id: 'logical-1', childId: 'child-A', lessonKey: 'demo', activityCount: 2 }], observations: [], lessons: { demo: { activities: [{ n: 1, serves: ['competency-demo'] }] } },
    events: [
      { sessionId: 'logical-1', kind: 'session_started', actualDate: '2026-10-22', ingestedAt: '2026-10-26T10:00:00Z' },
      { sessionId: 'logical-1', kind: 'session_paused', actualDate: '2026-10-22', ingestedAt: '2026-10-26T10:01:00Z' },
      { sessionId: 'logical-1', kind: 'session_resumed', actualDate: '2026-10-23', ingestedAt: '2026-10-26T10:02:00Z' },
      { sessionId: 'logical-1', kind: 'session_paused', actualDate: '2026-10-23', ingestedAt: '2026-10-26T10:03:00Z' },
      { sessionId: 'logical-1', kind: 'session_resumed', actualDate: '2026-10-26', ingestedAt: '2026-10-26T16:00:00Z' },
      { sessionId: 'logical-1', kind: 'activity_done', actualDate: '2026-10-23', ingestedAt: '2026-10-27T10:00:00Z', activity: 1 }] };
  const l26 = M.childStats('child-A', late, { from: '2026-10-26', to: '2026-10-26' });
  const l23 = M.childStats('child-A', late, { from: '2026-10-23', to: '2026-10-23' });
  check('stats.late_recording_open_session_attribution', l26.sessionsPaused === 1 && l23.sessionsPaused === 0 && l23.learningDays === 1 && l26.learningDays === 0, 'Session resumed 26 Oct with a 23 Oct activity ingested on 27 Oct: open on 26 Oct (latest actual date, as in the SQL), learning day on 23 Oct only');
  check('stats.october_repeat_not_introduction', so.introduced.length === 0 && so.revisited.length === 1, 'September first exposure + October repeat: October shows 0 introduced, 1 revisited');
  const planned = F.sessions.find((x) => x.id === 'ses_N1'), ev = F.events.filter((e) => e.sessionId === 'ses_N1');
  check('stats.planned_actual_ingested_separate', planned.plannedDate === '2026-10-21' && ev.every((e) => e.actualDate === '2026-10-22') && ev.every((e) => e.ingestedAt.startsWith('2026-10-24')), 'Noé: planned 21, actual 22, ingested 24 Oct are three distinct fields');
}
// 9. Completion never creates observations
{
  const before = F.observations.length;
  const evs = F.events.concat([{ id: 'x1', sessionId: 'ses_I1', kind: 'session_closed', actualDate: '2026-10-26', ingestedAt: '2026-10-26T18:00:00Z' }]);
  M.childStats(IMANI, { ...data, events: evs });
  check('stats.completion_creates_no_observation', F.observations.length === before && M.childStats(IMANI, data).observations === 1, 'Closing a session adds no observation record');
}
// 10. Observation guards (Phase 1)
{
  const lang = M.validateObservation({ concept: 'demonstrated', production: 'mixed', comprehension: 'understood', help: 'independent', scope: 'home' }, records['TK-GS-LNG-PHM-02']);
  const math = M.validateObservation({ concept: 'demonstrated', production: 'mixed', comprehension: 'gist', help: 'independent', scope: 'home' }, records['TK-PS-MTH-QTY-03']);
  const ctxl = M.validateObservation({ concept: 'demonstrated', production: 'sentence', scope: 'home' }, records['TK-GS-PHY-EQU-02']);
  const empty = M.validateObservation({ concept: 'none', comprehension: 'none', production: 'none', help: 'none' }, records['TK-PS-MTH-QTY-03']);
  check('observations.language_guard', lang.includes('language_objective_needs_french_answer') && math.length === 0, 'Language objective needs a French answer to be demonstrated; a counting concept may be shown with English');
  check('observations.context_limited_guard', ctxl.includes('context_limited_needs_authentic_setting'), 'Aquatic objective cannot be demonstrated from home evidence');
  check('observations.not_all_unobserved', empty.includes('all_not_observed'), 'At least one dimension must be observed');
}
// 11. One session per child per actual day; siblings independent; resume binding
{
  const b = JSON.parse(JSON.stringify(F.dayBindings));
  const second = M.bindDay(b, MILA, '2026-10-26', 'ses_NEW');
  const sib = M.bindDay(b, IMANI, '2026-10-26', 'ses_I2');
  const same = M.bindDay(b, NOE, '2026-10-26', 'ses_N2');
  const resumeOther = M.bindDay(b, NOE, '2026-10-27', 'ses_N2');
  check('sessions.one_per_child_per_day', !second.ok && second.status === 409 && second.sessionId === 'ses_M3', 'Second session for Mila on 26 Oct: 409 day_already_bound');
  check('sessions.sibling_same_day_independent', sib.ok, 'Imani can start on the same day');
  check('sessions.resume_binds_new_day', same.ok && resumeOther.ok && b.filter((x) => x.sessionId === 'ses_N2').length === 2, 'Resuming the same session is idempotent today and binds a new day tomorrow');
}
// 12. Idempotency
{
  const store = {};
  const scope = { actorId: 'usr_A01', householdId: 'hh_A7Q2', operation: 'session.complete', resourceId: 'ses_M3' };
  let runs = 0;
  const run = () => { runs++; return { status: 200, body: { id: 'ses_M3', status: 'completed' } }; };
  const a = M.idempotent(store, scope, 'k1', { minutes: 35 }, run);
  const b = M.idempotent(store, scope, 'k1', { minutes: 35 }, run);
  const c = M.idempotent(store, scope, 'k1', { minutes: 40 }, run);
  const d = M.idempotent(store, { ...scope, actorId: 'usr_A02' }, 'k1', { minutes: 40 }, run);
  check('idempotency.replay_and_conflict', a.status === 200 && b.replayed && runs === 2 && c.status === 409 && d.status === 200, 'Same key+payload replays; same key+other payload 409; key scoped by actor (other actor runs once)');
}
// 13. Suppression and CSV
{
  const raw = (filter) => ({ rows: PL.weeklyCells(filter).map((r) => ({ key: r.key, cells: r.cells.map((c) => ({ key: c.key, value: c.value.days, households: c.households })) })) });
  const all = M.suppress(raw(null));
  const cells = all.rows.flatMap((r) => r.cells);
  const rawCells = raw(null).rows.flatMap((r) => r.cells);
  const primaryOk = rawCells.every((c, idx) => c.households >= 10 || cells[idx].suppressed);
  const noLoneHidden = all.rows.every((r) => r.cells.filter((c) => c.suppressed && c.reason !== 'no_contributors').length !== 1);
  const noZeroShown = cells.every((c) => c.suppressed || c.value > 0);
  check('aggregates.primary_and_row_complementary', primaryOk && noLoneHidden && noZeroShown, `All cells <10 households hidden; no row with a single hidden real value; no published zero (${cells.filter((c) => c.suppressed).length} hidden of ${cells.length})`);
  const parts = M.suppressPartition({ '2026-09': raw((c) => c.startMonth === '2026-09'), '2026-10': raw((c) => c.startMonth === '2026-10') });
  const rawOct = raw((c) => c.startMonth === '2026-10');
  let leak = [];
  rawOct.rows.forEach((r, i) => r.cells.forEach((c, j) => {
    if (c.households > 0 && c.households < 10) {
      const sept = parts['2026-09'].rows[i].cells[j], oct = parts['2026-10'].rows[i].cells[j];
      if (!oct.suppressed || !sept.suppressed) leak.push(`${r.key}/${c.key}`);
    }
  }));
  check('aggregates.partition_differencing_blocked', leak.length === 0, leak.length ? 'Leaks: ' + leak.join(', ') : 'Every small October cell is hidden AND its September counterpart is hidden, so "all minus September" cannot reveal it');
  // Cross-grain (both sides): an unsafe atom withholds EVERY month its week touches.
  const atoms = PL.atoms(null);
  const forced = M.crossGrainForced(atoms);
  const twoSided = M.crossGrainForced([{ week: '2026-S40', month: '2026-09', level: 'GS', households: 3 }, { week: '2026-S40', month: '2026-10', level: 'GS', households: 25 }]);
  check('aggregates.cross_grain_week_month', atoms.length >= 4 && Object.keys(forced).length === 0 && twoSided['2026-09|GS'] && twoSided['2026-10|GS'] && !twoSided['2026-09|PS'], `${atoms.length} all-household week∩month slices in the fixtures (none sensitive); a synthetic 3-household slice of S40 withholds BOTH September and October for that level (opposite-side differencing), not only the month containing it`);
  // Joint release used by the prototype (same function the admin screens call).
  const REL = {};
  for (const metric of ['days', 'sessions']) REL[metric] = M.buildRelease({ id: PL.release.id, cutoff: PL.release.cutoff, k: 10, levels: ['PS', 'GS'], cohorts: ['2026-09', '2026-10'], weeks: PL.weeks, months: PL.months, records: PL.records, metric });
  const relCells = (R) => [R.weekAll, R.monthAll, ...Object.values(R.weekByCohort)].flatMap((t) => t.rows.flatMap((r) => r.cells));
  check('aggregates.release_gate_fixture', ['days', 'sessions'].every((m) => REL[m].gate === 'pass' && REL[m].checked.exposed.length === 0 && REL[m].checked.targets > 0), `Both metrics: gate pass; ${REL.days.checked.targets}+${REL.sessions.checked.targets} sensitive cells/atoms checked, none an exact linear combination of the published cells (unknowns ${REL.days.checked.unknowns}, equations ${REL.days.checked.equations}/${REL.sessions.checked.equations})`);
  // Contributors of a metric = households with a non-zero value for it.
  const sliceHh = (m, lv, cohort, from, to) => new Set(PL.records.filter((r) => r.v[m] > 0 && r.level === lv && r.cohort === cohort && r.date >= from && r.date <= to).map((r) => r.hh)).size;
  const s40 = (R, c, j) => R.weekByCohort[c].rows.find((r) => r.key === '2026-S40').cells[j];
  const guarded = [];
  const guardOk = ['days', 'sessions'].every((m) => ['PS', 'GS'].every((lv, j) => ['2026-09', '2026-10'].every((co) => {
    const small = ['2026-09', '2026-10'].some((c2) => [['2026-09-28', '2026-09-30'], ['2026-10-01', '2026-10-04']].some(([f, t]) => { const n = sliceHh(m, lv, c2, f, t); return n > 0 && n < 10; }));
    if (small) guarded.push(m + '/' + lv + '/' + co);
    return !small || s40(REL[m], co, j).suppressed;
  })));
  check('aggregates.release_cohort_atom_guard', guarded.length > 0 && guardOk, `Wherever a cohort's S40 slice has 1-9 contributing households (${guarded.length} metric/level/cohort cases: ${guarded.join(', ')}), S40 is withheld in every cohort table`);
  check('aggregates.release_no_published_small_or_zero', ['days', 'sessions'].every((m) => relCells(REL[m]).every((c) => c.suppressed || c.value > 0)), 'No published zero and every published cell came from >= 10 households (households removed from masked cells)');
  check('aggregates.release_ranges_slice_canonical', ['days', 'sessions'].every((m) => JSON.stringify(REL[m].weekAll.rows.slice(4, 8)) === JSON.stringify(REL[m].weekAll.rows.slice(0, 8).slice(4))), 'The 4-week range is a slice of the 8-week canonical release (identical cells and masks)');
  // Codex 3-month opposite-side receipt (codex-cross-grain-3month.json): June 2026 starts on Monday.
  {
    const recs = [];
    const add = (hh, date, n) => { for (let i = 0; i < n; i++) recs.push({ hh, level: 'PS', cohort: '_', date, v: { days: 1 } }); };
    for (let h = 0; h < 5; h++) add('may' + h, '2026-05-20', 2); // May: 5 households (primary suppression)
    const wd = ['01', '02', '03', '04', '05']; // 20 households x 5 weekdays = 100 per whole June week
    for (let w = 0; w < 4; w++) for (let h = 0; h < 20; h++) add('h' + h, '2026-06-' + String(1 + 7 * w + (h % 5)).padStart(2, '0'), 1), add('h' + h, '2026-06-' + String(1 + 7 * w + ((h + 2) % 5)).padStart(2, '0'), 1), add('h' + h, '2026-06-' + String(1 + 7 * w + ((h + 4) % 5)).padStart(2, '0'), 1), add('h' + h, '2026-06-' + String(1 + 7 * w + ((h + 1) % 5)).padStart(2, '0'), 1), add('h' + h, '2026-06-' + String(1 + 7 * w + ((h + 3) % 5)).padStart(2, '0'), 1);
    for (let h = 0; h < 20; h++) add('h' + h, h % 2 ? '2026-06-29' : '2026-06-30', 3); // June part of S27: 60 days, 20 households
    for (let h = 0; h < 5; h++) add('h' + h, '2026-07-02', 4); // July part of S27: 20 days, 5 households
    for (let h = 0; h < 20; h++) add('h' + h, '2026-07-15', 9); // rest of July: 180
    const W = ['2026-06-01', '2026-06-08', '2026-06-15', '2026-06-22', '2026-06-29'].map((st, i) => ({ key: '2026-S' + (23 + i), start: st, end: new Date(Date.parse(st + 'T12:00:00Z') + 6 * 864e5).toISOString().slice(0, 10) }));
    const MO = [{ key: '2026-05', start: '2026-05-01', end: '2026-05-31' }, { key: '2026-06', start: '2026-06-01', end: '2026-06-30' }, { key: '2026-07', start: '2026-07-01', end: '2026-07-31' }];
    const R = M.buildRelease({ id: 'synthetic', cutoff: '-', k: 10, levels: ['PS'], cohorts: [], weeks: W, months: MO, records: recs, metric: 'days' });
    const val = (t, key) => t.rows.find((r) => r.key === key).cells[0];
    const inputsMatch = val(R.weekAll, '2026-S23').value === 100 && val(R.weekAll, '2026-S27').value === 80;
    const june = val(R.monthAll, '2026-06'), july = val(R.monthAll, '2026-07'), may = val(R.monthAll, '2026-05');
    // Same shape through the public API Codex used (M.suppress + M.crossGrainForced).
    const atom = [{ week: '2026-S27', month: '2026-06', level: 'PS', households: 20 }, { week: '2026-S27', month: '2026-07', level: 'PS', households: 5 }, { week: '2026-S27', month: '2026-06', level: 'GS', households: 20 }, { week: '2026-S27', month: '2026-07', level: 'GS', households: 5 }];
    const cells = (v, h) => ['PS', 'GS'].map((key) => ({ key, value: v, households: h }));
    const months = M.suppress({ rows: [{ key: '2026-05', cells: cells(10, 5) }, { key: '2026-06', cells: cells(460, 20) }, { key: '2026-07', cells: cells(200, 20) }] }, 10, M.crossGrainForced(atom));
    check('aggregates.codex_3month_opposite_side', inputsMatch && R.gate === 'pass' && may.suppressed && june.suppressed && july.suppressed && R.weekAll.rows.every((r) => !r.cells[0].suppressed) && months.rows[1].cells.every((c) => c.suppressed), `Weeks 4x100 + boundary 80 stay published; May (primary), June AND July withheld, so 80 - (460 - 400) = 20 days of 5 households cannot be computed; same result through M.suppress + M.crossGrainForced (Codex receipt shape)`);
  }
  // Codex ANALYTICS-02 cohort counterexample, end to end through the joint release.
  {
    const recs = [];
    const add = (hh, cohort, date, n) => { for (let i = 0; i < n; i++) recs.push({ hh, level: 'PS', cohort, date, v: { days: 1 } }); };
    for (let h = 0; h < 10; h++) { add('s' + h, '2026-09', '2026-09-0' + (1 + (h % 5)), 3); add('s' + h, '2026-09', ['2026-09-28', '2026-09-29', '2026-09-30'][h % 3], 3); }
    for (let h = 0; h < 5; h++) add('s' + h, '2026-09', '2026-10-0' + (1 + (h % 4)), 4); // only 5 September-cohort households on Oct 1-4
    for (let h = 0; h < 10; h++) add('o' + h, '2026-10', '2026-10-0' + (1 + (h % 4)), 4);
    for (let h = 0; h < 15; h++) add(h < 10 ? 'o' + h : 's' + h, h < 10 ? '2026-10' : '2026-09', '2026-10-1' + (h % 5), 2);
    const W = [{ key: '2026-S40', start: '2026-09-28', end: '2026-10-04' }, { key: '2026-S41', start: '2026-10-05', end: '2026-10-11' }, { key: '2026-S42', start: '2026-10-12', end: '2026-10-18' }];
    const MO = [{ key: '2026-09', start: '2026-09-01', end: '2026-09-30' }, { key: '2026-10', start: '2026-10-01', end: '2026-10-31' }];
    const R = M.buildRelease({ id: 'synthetic', cutoff: '-', k: 10, levels: ['PS'], cohorts: ['2026-09', '2026-10'], weeks: W, months: MO, records: recs, metric: 'days' });
    const sep40 = R.weekByCohort['2026-09'].rows[0].cells[0], oct40 = R.weekByCohort['2026-10'].rows[0].cells[0];
    check('aggregates.codex_cohort_partition_counterexample', R.gate === 'pass' && sep40.suppressed && oct40.suppressed && R.checked.exposed.length === 0, 'September cohort: 10 households on Sep 28-30, only 5 of them on Oct 1-4; October cohort 10 households: the boundary week is withheld in both cohort tables and the audit finds no exact subtraction of the 5-household slice');
  }
  // CSV = the screen: same release, filters and masks; generic mask label only.
  const csvOf = (levels, cohort, a, b) => {
    const sl = (t) => ({ rows: t.rows.slice(a, b) });
    const meta = (m, grain, co) => ({ metric: m, levels, cohort: co, release: PL.release.id, grain });
    return M.aggregateCsv(meta('journees_apprentissage', 'semaine_iso', cohort), sl(cohort ? REL.days.weekByCohort[cohort] : REL.days.weekAll)) +
      M.aggregateCsv(meta('seances_terminees', 'semaine_iso', cohort), sl(cohort ? REL.sessions.weekByCohort[cohort] : REL.sessions.weekAll), true) +
      M.aggregateCsv(meta('journees_apprentissage', 'mois_civil', 'toutes'), REL.days.monthAll, true) + M.aggregateCsv(meta('seances_terminees', 'mois_civil', 'toutes'), REL.sessions.monthAll, true);
  };
  const csv = csvOf(['PS', 'GS'], '', 0, 8);
  check('aggregates.csv_contains_no_identifiers', !/@|usr_|hh_|chd_|T\d\d:\d\d/.test(csv) && csv.split('\n')[0] === M.CSV_HEADER && !/moins de seuil|complémentaire|recoupement|aucune contribution|<\s*10/.test(csv) && /masqué \(confidentialité\)/.test(csv), 'No e-mail, id or fine timestamp; masked rows say only "masqué (confidentialité)" (no reason, no false "<10" claim); release id in every row');
  const gs = csvOf(['GS'], '2026-10', 4, 8).trim().split('\n').slice(1).map((l) => l.split(','));
  const wk = gs.filter((r) => r[1] === 'semaine_iso'), mo = gs.filter((r) => r[1] === 'mois_civil');
  const sameAsScreen = wk.filter((r) => r[5] === 'journees_apprentissage').every((r) => { const c = REL.days.weekByCohort['2026-10'].rows.find((x) => x.key === r[2]).cells[1]; return c.suppressed ? r[6] === '' && r[7] === 'masqué (confidentialité)' : String(c.value) === r[6]; });
  check('aggregates.csv_honours_filters', wk.length === 8 && wk.every((r) => r[3] === 'GS' && r[4] === '2026-10' && r[0] === PL.release.id) && wk.every((r) => ['2026-S40', '2026-S41', '2026-S42', '2026-S43'].includes(r[2])) && mo.length === 4 && mo.every((r) => r[3] === 'GS' && r[4] === 'toutes') && sameAsScreen, `GS + October cohort + 4 weeks: ${wk.length} weekly rows (GS only, S40-S43, cohort 2026-10, same values/masks as the cohort table) + ${mo.length} monthly rows (GS, all cohorts, as on screen); no PS row`);
}
// 15. Paths naming both a household and a child must match (no parent-path confusion)
{
  const A = actor('usr_A01'), C = actor('usr_A02');
  const okPath = can(A, 'child:read', { householdId: 'hh_A7Q2', childId: MILA });
  const badPath = can(A, 'child:read', { householdId: 'hh_B4K9', childId: MILA });
  const cgCross = can(C, 'child:read', { householdId: 'hh_C2M5', childId: NOE });
  const cgOk = can(C, 'child:read', { childId: NOE });
  check('isolation.mismatched_parent_path_404', okPath.allow && !badPath.allow && badPath.status === 404 && !cgCross.allow && cgCross.status === 404 && cgOk.allow, 'GET /households/{B}/children/{Mila} is 404 even for her owner; caregiver A with household C in the path and Noé (household A) is 404; the child-only route resolves Noé to household A and allows');
}
// 16. Invitations: purpose-bound, verified intended adult, atomic acceptance
{
  const inv = () => { const d = JSON.parse(JSON.stringify({ invitations: F.invitations, memberships: F.memberships, grants: F.grants, children: F.children })); return { db: d, today: '2026-10-26' }; };
  const T = actor('usr_T01'), Tu = actor('usr_T01', { verified: false }), B = actor('usr_B01');
  const c0 = inv();
  const visitor = M.invitationView(null, 'inv_1', c0), unv = M.invitationView(Tu, 'inv_1', c0), wrong = M.invitationView(B, 'inv_1', c0), exp = M.invitationView(T, 'inv_4', c0), rev = M.invitationView(T, 'inv_5', c0), prev = M.invitationView(T, 'inv_1', c0);
  check('invitations.no_detail_before_verified_invitee', !visitor.allow && visitor.code === 'sign_in_required' && !visitor.preview && unv.code === 'email_unverified' && !unv.preview && wrong.code === 'invitation_wrong_account' && !wrong.preview && exp.code === 'invitation_expired' && rev.code === 'invitation_revoked', 'Visitor 401, unverified 403, other account 403, expired 410, revoked 410: none returns a child name, id, household label or grant');
  check('invitations.minimal_preview_for_verified_invitee', prev.allow && prev.preview.grants.length === 1 && prev.preview.grants[0].preferredName === 'Imani' && prev.preview.grants[0].permission === 'read' && !JSON.stringify(prev).match(/hh_|chd_|Foyer/), 'Verified tante.a sees only "Imani, read" and the expiry (no ids, no household label)');
  const pre = can(T, 'child:read', { childId: IMANI }, c0.db);
  const acc = M.acceptInvitation(T, 'inv_1', c0);
  const replay = M.acceptInvitation(T, 'inv_1', c0);
  const other = M.acceptInvitation(B, 'inv_1', c0);
  const after = (cid, act = 'child:read') => can(T, act, { childId: cid }, c0.db);
  const grantsOfT = c0.db.grants.filter((g) => g.membershipId === acc.membershipId);
  check('invitations.atomic_accept_exact_grant', !pre.allow && pre.status === 404 && acc.allow && acc.status === 201 && grantsOfT.length === 1 && grantsOfT[0].childId === IMANI && grantsOfT[0].permission === 'read' && after(IMANI).allow && !after(IMANI, 'child:record').allow && after(MILA).status === 404 && after(NOE).status === 404, 'Before acceptance Imani is 404; acceptance creates ONE caregiver membership with exactly Imani/read: read allowed, record 403, Mila and Noé 404');
  check('invitations.replay_and_other_actor', replay.allow && replay.replayed && replay.membershipId === acc.membershipId && c0.db.memberships.filter((m) => m.userId === 'usr_T01').length === 1 && !other.allow && other.code === 'invitation_wrong_account', 'Same adult replay returns the same membership (no duplicate); another adult is refused');
  const cBad = inv(); const unvAcc = M.acceptInvitation(Tu, 'inv_1', cBad); const expAcc = M.acceptInvitation(T, 'inv_4', cBad);
  check('invitations.accept_refused_states', !unvAcc.allow && !expAcc.allow && cBad.db.memberships.length === F.memberships.length && cBad.db.grants.length === F.grants.length, 'Unverified or expired acceptance writes nothing (all-or-nothing)');
}
// 17. Staff step-up is inferred from the account: fresh proof must include the second factor
{
  const noMfaProof = actor('usr_SA1', { recent: true, recentMfa: false }), mfaProof = actor('usr_SA1', { recent: true });
  const parent = actor('usr_A01', { recent: true, recentMfa: false });
  check('account.staff_stepup_requires_mfa', can(noMfaProof, 'admin:user_suspend', { targetUserId: 'usr_A01' }).code === 'recent_auth_required' && can(noMfaProof, 'account:email_change', {}).code === 'recent_auth_required' && can(noMfaProof, 'account:export', {}).code === 'recent_auth_required' && can(mfaProof, 'account:email_change', {}).allow && can(parent, 'account:email_change', {}).allow && can(actor('usr_A01'), 'account:password_change', {}).code === 'recent_auth_required', 'A Superadmin password-only proof is refused for admin and own identity/export actions (no caller option can weaken it); with the second factor allowed; a parent password re-auth suffices');
  check('account.staff_self_delete_any_role', ['usr_SA1', 'usr_PA1', 'usr_PO1'].every((id) => can(actor(id, { recent: true }), 'account:self_delete', {}).code === 'staff_role_held'), 'Superadmin, pedagogical and editorial accounts: self-service deletion 409 staff_role_held even with a fresh MFA proof');
}
// 18. Content visibility only for an editorially accepted revision
{
  const SAr = actor('usr_SA1', { recent: true });
  check('superadmin.content_visibility_accepted_only', can(SAr, 'admin:content_visibility', { revisionAccepted: true }).allow && can(SAr, 'admin:content_visibility', { revisionAccepted: false }).code === 'revision_not_owner_accepted' && can(SAr, 'admin:content_visibility', {}).code === 'revision_not_owner_accepted', 'Hide/restore allowed only when the target revision has the editorial owner acceptance; never on a draft or ready-for-owner revision');
}
// 19. Every dated learning write binds the day atomically
{
  const b = JSON.parse(JSON.stringify(F.dayBindings)), evs = [];
  const n2 = F.sessions.find((x) => x.id === 'ses_N2'), m2 = F.sessions.find((x) => x.id === 'ses_M2');
  const ok = M.recordDatedEvent(b, evs, n2, { sessionId: 'ses_N2', kind: 'activity_done', activity: 2, actualDate: '2026-10-26' });
  const clash = M.recordDatedEvent(b, evs, m2, { sessionId: 'ses_M2', kind: 'activity_done', activity: 1, actualDate: '2026-10-26' });
  const backfill = M.recordDatedEvent(b, evs, n2, { sessionId: 'ses_N2', kind: 'activity_done', activity: 3, actualDate: '2026-10-21' });
  check('sessions.every_dated_write_binds_day', ok.ok && !clash.ok && clash.status === 409 && backfill.ok && evs.length === 2 && b.some((x) => x.childId === NOE && x.actualDate === '2026-10-21' && x.sessionId === 'ses_N2'), 'Activity on an owned day is written; an activity/backfill of another session on a day already bound (Mila 26 Oct) is 409 and writes nothing; a backfill on a free day binds that day first');
}
// 21. Semantic activity-slot uniqueness across adults/devices (not the Idempotency-Key)
{
  const b = JSON.parse(JSON.stringify(F.dayBindings)), evs = JSON.parse(JSON.stringify(F.events));
  const prior = evs.find((e) => e.kind === 'activity_done' && F.sessions.some((s) => s.id === e.sessionId && s.childId === NOE));
  const s = F.sessions.find((x) => x.id === prior.sessionId);
  const nEv = evs.length, nB = b.length;
  // Adult B, another device, a different request key, same slot and same date + source: replay.
  const same = M.recordDatedEvent(b, evs, s, { id: 'req_adultB_1', sessionId: s.id, kind: 'activity_done', activity: prior.activity, actualDate: prior.actualDate, catchUp: prior.catchUp, recordedByUserId: 'usr_C01' });
  // Same slot on another (free) date: 409, no event and no new day binding.
  const freeDate = '2026-09-30';
  const otherDate = M.recordDatedEvent(b, evs, s, { id: 'req_adultB_2', sessionId: s.id, kind: 'activity_done', activity: prior.activity, actualDate: freeDate, recordedByUserId: 'usr_C01' });
  const otherSrc = M.recordDatedEvent(b, evs, s, { id: 'req_adultB_3', sessionId: s.id, kind: 'activity_done', activity: prior.activity, actualDate: prior.actualDate, catchUp: { lessonKey: 'other-revision', activity: 9 }, recordedByUserId: 'usr_C01' });
  const unchanged = evs.length === nEv && b.length === nB && !b.some((x) => x.actualDate === freeDate);
  // C1 computed SQL-style (distinct actual dates of activity_done rows) agrees with M.childStats.
  const sqlC1 = new Set(evs.filter((e) => e.kind === 'activity_done' && F.sessions.some((x) => x.id === e.sessionId && x.childId === NOE && !x.excluded)).map((e) => e.actualDate)).size;
  const st = M.childStats(NOE, { ...data, events: evs });
  // An unfinished slot of the same session may still be recorded late.
  const doneIdx = new Set(evs.filter((e) => e.sessionId === s.id && e.kind === 'activity_done').map((e) => e.activity));
  const free = [1, 2, 3, 4].find((n) => !doneIdx.has(n));
  const late = free ? M.recordDatedEvent(b, evs, s, { id: 'req_late', sessionId: s.id, kind: 'activity_done', activity: free, actualDate: prior.actualDate, recordedByUserId: 'usr_A01' }) : { ok: true };
  check('sessions.activity_slot_semantic_unique', same.ok && same.replayed && otherDate.status === 409 && otherDate.code === 'activity_slot_conflict' && otherSrc.status === 409 && unchanged && sqlC1 === st.learningDays && late.ok && !!free === (evs.length === nEv + 1), `Slot ${s.id}#${prior.activity} recorded by one adult: another adult with another request key replays (no write); another date or source is 409 activity_slot_conflict with no event and no day binding; SQL-style C1 (${sqlC1}) equals M.childStats (${st.learningDays}); unfinished slot ${free || '-'} may still be recorded late`);
  check('sessions.missing_session_refused', M.recordDatedEvent(b, evs, undefined, { kind: 'activity_done', activity: 1, actualDate: '2026-10-26' }).status === 404, 'A write naming no existing session is 404 and does not throw');
}
// 22. Household / child deletion lifecycle: hidden at once, withdrawal is the only exception
{
  const sched = { ...db(), households: F.households.map((h) => (h.id === 'hh_A7Q2' ? { ...h, status: 'deletion_scheduled' } : h)) };
  const ownerR = actor('usr_A01', { recent: true }), owner = actor('usr_A01'), cg = actor('usr_A02', { recent: true });
  const normalRefused = ['child:read', 'child:record', 'child:export'].every((a) => can(ownerR, a, { childId: MILA }, sched).code === 'household_deletion_scheduled') && can(ownerR, 'household:read', { householdId: 'hh_A7Q2' }, sched).code === 'household_deletion_scheduled' && can(cg, 'child:read', { childId: NOE }, sched).code === 'not_found' && can(cg, 'child:record', { childId: NOE }, sched).code === 'not_found';
  const cancel = can(ownerR, 'household:deletion_cancel', { householdId: 'hh_A7Q2' }, sched).allow && can(owner, 'household:deletion_cancel', { householdId: 'hh_A7Q2' }, sched).code === 'recent_auth_required' && can(cg, 'household:deletion_cancel', { householdId: 'hh_A7Q2' }, sched).code === 'not_found' && can(ownerR, 'household:deletion_cancel', { householdId: 'hh_A7Q2' }).code === 'nothing_to_withdraw';
  // Caregiver A owns household C: unaffected by household A's scheduling (other households untouched).
  const otherHh = can(cg, 'household:read', { householdId: 'hh_C2M5' }, sched).allow;
  check('lifecycle.household_scheduled_hidden_cancel_only', normalRefused && cancel && otherHh, 'Household A deletion-scheduled: owner gets 409 household_deletion_scheduled (no data) on child read/record/export and household read, caregiver gets 404; only household:deletion_cancel works (owner, fresh re-auth); 409 nothing_to_withdraw when nothing is scheduled; caregiver\'s own household C unaffected');
  const delDb = { ...db(), children: F.children.map((c) => (c.id === NOE ? { ...c, deletedAt: '2026-10-26' } : c)) };
  const childCancel = can(ownerR, 'child:deletion_cancel', { childId: NOE }, delDb).allow && can(ownerR, 'child:read', { childId: NOE }, delDb).code === 'not_found' && can(cg, 'child:deletion_cancel', { childId: NOE }, delDb).code === 'not_found' && can(cg, 'child:read', { childId: NOE }, delDb).code === 'not_found' && can(ownerR, 'child:deletion_cancel', { childId: MILA }, delDb).code === 'nothing_to_withdraw';
  check('lifecycle.child_deleted_hidden_owner_cancel', childCancel, 'Deleted (not purged) Noé: hidden from every normal read (404, also for the owner); only the owner may withdraw (child:deletion_cancel, fresh re-auth); the caregiver gets the same 404 on the withdrawal route; a non-deleted child has nothing to withdraw');
  // Suspension is an ADULT state: suspending the owner leaves the caregiver's granted access intact.
  const ownerSusp = { ...actor('usr_A01'), status: 'suspended' };
  check('lifecycle.owner_suspension_preserves_household', can(ownerSusp, 'child:read', { childId: MILA }).code === 'account_suspended' && can(actor('usr_A02'), 'child:read', { childId: NOE }).allow, 'Suspended owner: 403 account_suspended; household unchanged and the caregiver keeps reading Noé');
}
// 20. Observation corrections: effective summary vs complete history
{
  const st = M.childStats(MILA, data);
  const synth = [{ id: 'o1', childId: 'c', comp: 'K', date: '2026-10-20', concept: 'demonstrated' }, { id: 'o2', childId: 'c', comp: 'K', date: '2026-10-22', concept: 'none', comprehension: 'gist', supersedes: 'o1' }];
  const asOf21 = M.latestDimension(synth, 'c', 'K', 'concept', '2026-10-21'), asOf23 = M.latestDimension(synth, 'c', 'K', 'concept', '2026-10-23');
  const m4 = F.observations.find((o) => o.id === 'obs_M4'), m3 = F.observations.find((o) => o.id === 'obs_M3');
  const bad = M.validateCorrection({ id: 'x', childId: NOE, comp: m3.comp }, m3, F.observations).concat(M.validateCorrection({ id: 'y', childId: MILA, comp: 'TK-OTHER' }, m3, F.observations));
  check('observations.correction_effective_vs_history', st.observations === 3 && st.observationRecords === 4 && st.supersededObservations === 1 && M.validateCorrection(m4, m3, F.observations).length === 0 && bad.includes('correction_other_child') && bad.includes('correction_other_competency') && bad.includes('correction_target_already_superseded'), 'Mila: 4 immutable records, 1 superseded by its correction -> 3 effective in summaries; corrections must target the same child and competency, one effective head');
  check('observations.superseded_not_resurrected', asOf21 && asOf21.value === 'demonstrated' && asOf23 === null, 'As of 21 Oct the concept is "demonstrated"; as of 23 Oct it was retracted by a correction whose concept is not observed: result is "no observed value", never the superseded one');
}
// 14. Fixture privacy hygiene
{
  const txt = fs.readFileSync(path.join(ROOT, 'prototypes/phase2b/shared/fixtures.js'), 'utf8');
  const emails = txt.match(/[\w.+-]+@[\w.-]+/g) || [];
  check('fixtures.reserved_domains_only', emails.every((e) => /@exemple\.test$/.test(e)), `${emails.length} e-mail-like strings, all @exemple.test`);
}

const passed = checks.filter((c) => c.result === 'pass').length;
const out = {
  generated: new Date().toISOString(), tool: 'tools/design2b/model_check.mjs', node: process.version,
  attribution: 'Claude-authored self-check of the PROPOSED reference model and fictional fixtures. No backend, database or authentication exists; these are design-consistency checks, not security tests.',
  total: checks.length, passed, failed: checks.filter((c) => c.result !== 'pass').map((c) => c.id), checks,
};
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'model-check.json'), JSON.stringify(out, null, 1) + '\n');
console.log(`model checks: ${passed}/${checks.length} passed` + (out.failed.length ? ' FAILED: ' + out.failed.join(', ') : ''));
checks.filter((c) => c.result !== 'pass').forEach((c) => console.log(' FAIL', c.id, '-', c.detail));
process.exit(out.failed.length ? 1 : 0);
