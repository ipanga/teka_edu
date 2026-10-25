/* Teka Edu · Phase 2B reference model (design aid, NOT a backend).
   Pure functions that make the proposed rules executable so the prototype and
   tools/design2b/model_check.mjs can exercise them: authorisation decisions,
   per-child statistics, the one-session-per-child-per-day binding, idempotency
   and aggregate small-cell suppression. Nothing here authenticates anyone or
   protects real data; the production rules live in docs/architecture/. */
(function (root) {
  'use strict';
  var M = {};
  M.TZ = 'Africa/Kinshasa';
  M.K_HOUSEHOLDS = 10; // proposed design-policy threshold, not a statutory certification

  /* ------------------------------------------------------------------ RBAC */
  // Sensitive admin actions need a recent re-authentication (proposed: 10 min).
  M.RECENT_AUTH_MS = 10 * 60 * 1000;
  var ADMIN_ACTIONS = {
    'admin:dashboard': { sensitive: false },
    'admin:user_list': { sensitive: false },
    'admin:user_read': { sensitive: false },
    'admin:user_suspend': { sensitive: true },
    'admin:user_reactivate': { sensitive: true },
    'admin:session_revoke': { sensitive: true },
    'admin:send_verification': { sensitive: false },
    'admin:send_reset_link': { sensitive: true },
    'admin:export_process': { sensitive: true },
    'admin:deletion_process': { sensitive: true },
    'admin:role_pedagogical': { sensitive: true },
    'admin:role_superadmin_revoke': { sensitive: true },
    'admin:household_list': { sensitive: false },
    'admin:analytics_read': { sensitive: false },
    'admin:analytics_export': { sensitive: true },
    'admin:audit_read': { sensitive: false },
    'admin:config_read': { sensitive: false },
    'admin:config_update': { sensitive: true },
    // Emergency hide/restore of an ALREADY editorially accepted revision only
    // (never accept, edit or publish content): operational safety lever.
    'admin:content_visibility': { sensitive: true }
  };
  var ACCOUNT_ACTIONS = { 'account:email_change': 1, 'account:password_change': 1, 'account:export': 1, 'account:mfa_enroll': 1, 'account:recovery_codes': 1, 'account:sessions_revoke': 1 };
  var CURRICULUM_ACTIONS = {
    'curriculum:read_draft': ['pedagogical_admin', 'editorial_owner'],
    'curriculum:draft': ['pedagogical_admin'],
    'curriculum:submit_review': ['pedagogical_admin'],
    'curriculum:request_changes': ['pedagogical_admin', 'editorial_owner'],
    'curriculum:new_revision': ['pedagogical_admin'],
    'curriculum:record_owner_acceptance': ['editorial_owner']
  };
  // Household-scoped actions: which household role may perform them, and the
  // child grant needed for caregivers (child-scoped actions only).
  var HOUSEHOLD_ACTIONS = {
    'household:read': { owner: true, caregiver: true },
    'household:update': { owner: true },
    'household:invite': { owner: true },
    'household:member_update': { owner: true },
    'household:delete': { owner: true, sensitive: true },
    'child:create': { owner: true },
    'child:read': { owner: true, caregiver: 'read', child: true },
    'child:record': { owner: true, caregiver: 'record', child: true, activeOnly: true },
    'child:update': { owner: true, child: true },
    'child:enrollment_change': { owner: true, child: true },
    'child:archive': { owner: true, child: true },
    'child:restore': { owner: true, child: true, archivedOk: true },
    'child:delete': { owner: true, child: true, sensitive: true, archivedOk: true },
    'child:export': { owner: true, child: true, archivedOk: true },
    // Withdrawal during the 7-day grace: the ONLY household/child routes that work
    // on a deletion-scheduled household or a deleted (not yet purged) child.
    'household:deletion_cancel': { owner: true, sensitive: true, whileScheduled: true },
    'child:deletion_cancel': { owner: true, child: true, sensitive: true, archivedOk: true, deletedOk: true }
  };

  function deny(status, code, reason) { return { allow: false, status: status, code: code, reason: reason }; }
  // A recent-authentication proof is valid only if 0 <= age <= window (a future
  // timestamp is rejected). In production the server derives this from its own
  // session record, never from a client flag.
  // For an account holding ANY privileged global role the proof must also have
  // included the second factor (recentAuthMfa); the role is read from the
  // actor record, never from the calling route or a client option.
  function recent(actor, now) {
    var t = actor.session && actor.session.recentAuthAt;
    if (!t) return false;
    var age = now - t;
    if (!(age >= 0 && age <= M.RECENT_AUTH_MS)) return false;
    if ((actor.globalRoles || []).length && actor.session.recentAuthMfa !== true) return false;
    return true;
  }
  M.isRecent = recent;
  // Qualified Superadmin = active, verified e-mail, second factor enrolled, role
  // held. Default deny: a record without an explicit true proof is NOT qualified.
  function qualifiedSupers(db) {
    return ((db && db.superadmins) || []).filter(function (u) { return u.status === 'active' && u.verified === true && u.mfaEnrolled === true && !u.roleRevoked; });
  }
  M.qualifiedSupers = qualifiedSupers;
  // Every path that can remove the last qualified Superadmin. The server must
  // first lock the shared singleton staff_guard row (the same lock for every
  // such path, native library hooks included), then re-count under that lock.
  var REMOVES_STAFF = { 'admin:user_suspend': 1, 'admin:role_superadmin_revoke': 1, 'admin:deletion_process': 1 };
  function allow(reason) { return { allow: true, status: 200, code: 'ok', reason: reason || 'allowed' }; }

  /* M.can(actor, action, resource, ctx) — every check reads SERVER records
     (ctx.db), never a client-supplied household/child hint. resource:
     { householdId?, childId?, targetUserId? }. ctx: { db, now }. */
  M.can = function (actor, action, resource, ctx) {
    resource = resource || {};
    ctx = ctx || {};
    var now = ctx.now || Date.now();
    if (!actor || !actor.userId) return deny(401, 'unauthenticated', 'No authenticated adult');
    if (!actor.session || !actor.session.valid) return deny(401, 'session_invalid', 'Session missing, expired or revoked');
    if (actor.status !== 'active') return deny(403, 'account_' + actor.status, 'Account is not active');
    if (!actor.verified) return deny(403, 'email_unverified', 'Email address not verified');
    var roles = actor.globalRoles || [];

    if (ADMIN_ACTIONS[action]) {
      if (roles.indexOf('superadmin') < 0) return deny(403, 'forbidden', 'Superadmin role required');
      if (!actor.session.mfa) return deny(403, 'mfa_required', 'Privileged access needs a second factor in this session');
      if (ADMIN_ACTIONS[action].sensitive && !recent(actor, now)) {
        return deny(401, 'recent_auth_required', 'Re-authenticate (password + second factor) for this operation');
      }
      if (action === 'admin:role_superadmin_revoke' && resource.targetUserId === actor.userId) return deny(409, 'self_demotion_forbidden', 'A Superadmin cannot remove their own role');
      if ((action === 'admin:user_suspend' || action === 'admin:deletion_process') && resource.targetUserId === actor.userId) {
        return deny(409, 'self_suspension_forbidden', 'A Superadmin cannot suspend or delete their own account here');
      }
      // Emergency hide/restore acts only on an immutable revision that the
      // editorial owner has ALREADY accepted; it never accepts, edits or publishes.
      if (action === 'admin:content_visibility' && resource.revisionAccepted !== true) return deny(409, 'revision_not_owner_accepted', 'Only an editorially accepted revision can be hidden or restored');
      if (REMOVES_STAFF[action]) {
        var q = qualifiedSupers(ctx.db);
        var targetQualified = q.some(function (u) { return u.id === resource.targetUserId; });
        if (targetQualified && q.length <= 1) return deny(409, 'last_superadmin', 'This would leave no qualified Superadmin');
      }
      return allow('superadmin');
    }

    if (CURRICULUM_ACTIONS[action]) {
      var ok = CURRICULUM_ACTIONS[action].some(function (r) { return roles.indexOf(r) >= 0; });
      if (!ok) return deny(403, 'forbidden', 'Curriculum role or capability required');
      // Editorial staff are privileged accounts: second factor in this session.
      if (!actor.session.mfa) return deny(403, 'mfa_required', 'Privileged access needs a second factor in this session');
      if (action === 'curriculum:record_owner_acceptance' && !recent(actor, now)) return deny(401, 'recent_auth_required', 'Re-authenticate before recording the final decision');
      return allow('curriculum role');
    }
    if (action === 'account:self_delete') {
      // Staff never self-delete: the role is removed first through the guarded path.
      if (roles.length) return deny(409, 'staff_role_held', 'Remove privileged roles first (controlled procedure)');
      if (!recent(actor, now)) return deny(401, 'recent_auth_required', 'Re-authenticate to delete the account');
      return allow('self');
    }
    if (ACCOUNT_ACTIONS[action]) {
      // Own identity, credential and data actions: fresh re-auth; staff must have
      // used their second factor in that re-auth (see recent()).
      if (!recent(actor, now)) return deny(401, 'recent_auth_required', roles.length ? 'Re-authenticate with password + second factor' : 'Re-authenticate for this operation');
      return allow('self');
    }
    if (action === 'account:mfa_disable') {
      // Staff cannot drop their second factor while they hold a privileged role.
      if (roles.length) return deny(409, 'staff_mfa_mandatory', 'A privileged role must be removed first (by another administrator)');
      if (!recent(actor, now)) return deny(401, 'recent_auth_required', 'Re-authenticate to disable the second factor');
      return allow('self');
    }

    var rule = HOUSEHOLD_ACTIONS[action];
    if (!rule) return deny(403, 'unknown_action', 'Deny by default');
    var db = ctx.db || {};
    var householdId = resource.householdId;
    var child = null;
    if (rule.child) {
      child = (db.children || []).filter(function (c) { return c.id === resource.childId; })[0];
      // Unknown, deleted or other-household children are indistinguishable: 404.
      if (!child || (child.deletedAt && !rule.deletedOk)) return deny(404, 'not_found', 'No such child for this adult');
      // A path that names BOTH a household and a child must match the child's
      // real household; a mismatch is the same 404 as an unknown child.
      if (resource.householdId && resource.householdId !== child.householdId) return deny(404, 'not_found', 'No such child for this adult');
      householdId = child.householdId; // authoritative: the child's own household, never the client hint
    }
    var membership = (db.memberships || []).filter(function (m) {
      return m.userId === actor.userId && m.householdId === householdId && m.status === 'active';
    })[0];
    if (!membership) return rule.child ? deny(404, 'not_found', 'No such child for this adult') : deny(404, 'not_found', 'No such household for this adult');
    // A deletion-scheduled household is hidden at once: no normal read or write
    // for anyone (caregivers see 404; the owner gets 409 without data) except the
    // explicit withdrawal route. Suspension of an adult is NOT a household state.
    var hh = (db.households || []).filter(function (h) { return h.id === householdId; })[0];
    var scheduled = !!(hh && hh.status === 'deletion_scheduled');
    if (scheduled && membership.role !== 'owner') return rule.child ? deny(404, 'not_found', 'No such child for this adult') : deny(404, 'not_found', 'No such household for this adult');
    if (scheduled && !rule.whileScheduled) return deny(409, 'household_deletion_scheduled', 'Household deletion is scheduled; only withdrawal is possible');
    if (rule.whileScheduled && !scheduled) return deny(409, 'nothing_to_withdraw', 'No household deletion is scheduled');
    if (rule.deletedOk && child.deletedAt && membership.role !== 'owner') return deny(404, 'not_found', 'No such child for this adult');
    if (rule.deletedOk && !child.deletedAt) return deny(409, 'nothing_to_withdraw', 'No child deletion is scheduled');
    if (rule.sensitive && !recent(actor, now)) {
      return deny(401, 'recent_auth_required', 'Re-authenticate for this operation');
    }
    if (membership.role === 'owner') {
      if (!rule.owner) return deny(403, 'forbidden', 'Not permitted for household owners');
    } else if (membership.role === 'caregiver') {
      if (!rule.caregiver) return deny(403, 'forbidden', 'Household owner role required');
      if (rule.child) {
        var grant = (db.grants || []).filter(function (g) {
          return g.membershipId === membership.id && g.childId === child.id && !g.revokedAt;
        })[0];
        if (!grant) return deny(404, 'not_found', 'No such child for this adult'); // default: no grant, not visible
        var need = rule.caregiver; // 'read' | 'record'
        if (need === 'record' && grant.permission !== 'record') return deny(403, 'forbidden', 'Read-only grant');
      }
    } else {
      return deny(403, 'forbidden', 'Unknown membership role');
    }
    if (child && child.archivedAt && rule.activeOnly) return deny(409, 'child_archived', 'Archived profiles are read-only');
    if (child && child.archivedAt && !rule.archivedOk && action !== 'child:read') return deny(409, 'child_archived', 'Restore the profile first');
    return allow(membership.role);
  };

  /* ---------------------------------------------------------- invitations */
  /* Invitation link = a purpose-bound, single-use, expiring token (server side).
     Holding the link alone gives NO household, child or grant detail.
     invitation:preview (minimal grant preview) needs: authenticated adult,
     verified e-mail, e-mail equal to the invited address, invitation pending
     and unexpired. Learning records stay invisible until invitation:accept has
     atomically created the membership and its child grants.
     ctx: { db: { invitations, memberships, grants, children }, today } */
  function invCheck(actor, invId, ctx) {
    var db = ctx.db || {};
    var inv = (db.invitations || []).filter(function (i) { return i.id === invId; })[0];
    if (!inv) return { ok: false, status: 404, code: 'invitation_invalid' };
    if (!actor || !actor.userId) return { ok: false, status: 401, code: 'sign_in_required', inv: inv };
    if (!actor.session || !actor.session.valid) return { ok: false, status: 401, code: 'session_invalid', inv: inv };
    if (actor.status !== 'active') return { ok: false, status: 403, code: 'account_' + actor.status, inv: inv };
    if (!actor.verified) return { ok: false, status: 403, code: 'email_unverified', inv: inv };
    if (String(actor.email).toLowerCase() !== String(inv.email).toLowerCase()) return { ok: false, status: 403, code: 'invitation_wrong_account', inv: inv };
    if (inv.status === 'revoked') return { ok: false, status: 410, code: 'invitation_revoked', inv: inv };
    if (inv.status === 'accepted') {
      if (inv.acceptedBy === actor.userId) return { ok: true, replay: true, inv: inv };
      return { ok: false, status: 410, code: 'invitation_used', inv: inv };
    }
    if (inv.status === 'expired' || (inv.expiresAt && ctx.today && ctx.today > inv.expiresAt)) return { ok: false, status: 410, code: 'invitation_expired', inv: inv };
    if (inv.status !== 'pending') return { ok: false, status: 410, code: 'invitation_invalid', inv: inv };
    return { ok: true, inv: inv };
  }
  M.invitationView = function (actor, invId, ctx) {
    var c = invCheck(actor, invId, ctx);
    if (!c.ok) return { allow: false, status: c.status, code: c.code };
    if (c.replay) return { allow: true, status: 200, code: 'already_accepted', membershipId: c.inv.membershipId };
    var children = (ctx.db.children || []);
    return { allow: true, status: 200, code: 'ok', preview: {
      grants: c.inv.grants.map(function (g) { var ch = children.filter(function (x) { return x.id === g.childId && x.householdId === c.inv.householdId && !x.deletedAt; })[0]; return ch ? { preferredName: ch.name, permission: g.permission } : null; }).filter(Boolean),
      expiresAt: c.inv.expiresAt } };
  };
  // All-or-nothing: membership + every grant + invitation status, or nothing.
  M.acceptInvitation = function (actor, invId, ctx) {
    var c = invCheck(actor, invId, ctx);
    if (!c.ok) return { allow: false, status: c.status, code: c.code };
    var db = ctx.db, inv = c.inv;
    if (c.replay) return { allow: true, status: 200, code: 'already_accepted', membershipId: inv.membershipId, replayed: true };
    var existing = db.memberships.filter(function (m) { return m.userId === actor.userId && m.householdId === inv.householdId && m.status === 'active'; })[0];
    if (existing) return { allow: false, status: 409, code: 'already_member' };
    var valid = inv.grants.every(function (g) { return db.children.some(function (ch) { return ch.id === g.childId && ch.householdId === inv.householdId && !ch.deletedAt; }) && (g.permission === 'read' || g.permission === 'record'); });
    if (!valid) return { allow: false, status: 409, code: 'invitation_grants_stale' };
    var mid = 'mem_' + inv.id;
    db.memberships.push({ id: mid, userId: actor.userId, householdId: inv.householdId, role: 'caregiver', status: 'active', since: ctx.today, invitationId: inv.id });
    inv.grants.forEach(function (g, i) { db.grants.push({ id: 'grt_' + inv.id + '_' + i, membershipId: mid, childId: g.childId, permission: g.permission, grantedAt: ctx.today }); });
    inv.status = 'accepted'; inv.acceptedBy = actor.userId; inv.acceptedAt = ctx.today; inv.membershipId = mid;
    return { allow: true, status: 201, code: 'accepted', membershipId: mid };
  };

  /* ---------------------------------------------------- learning sessions */
  // Day binding: (childId, actualDate) -> sessionId, unique. One session per
  // child per actual local day; a paused session resumed on another day binds
  // that day too, unless the child already has another session bound that day.
  M.bindDay = function (bindings, childId, actualDate, sessionId) {
    var existing = bindings.filter(function (b) { return b.childId === childId && b.actualDate === actualDate; })[0];
    if (existing && existing.sessionId !== sessionId) return { ok: false, status: 409, code: 'day_already_bound', sessionId: existing.sessionId };
    if (!existing) bindings.push({ childId: childId, actualDate: actualDate, sessionId: sessionId });
    return { ok: true };
  };

  // Atomic dated write: bind (child, actual date) to the session, THEN append
  // the event; a conflict writes nothing (applies to every dated event kind).
  // Semantic slot guard (independent of the actor-scoped Idempotency-Key): one
  // authoritative activity_done per (session, activity index), whoever records
  // it and from whichever device. The same slot with the same actual date and
  // source (catch-up or not) is a no-op replay; a different date or source is
  // 409 activity_slot_conflict, checked BEFORE the day binding, so neither an
  // event nor a binding is written. An unfinished slot may still be recorded late.
  M.recordDatedEvent = function (bindings, events, session, event) {
    if (!session) return { ok: false, status: 404, code: 'not_found' };
    if (!event.actualDate) return { ok: false, status: 422, code: 'actual_date_required' };
    if (event.kind === 'activity_done') {
      var prior = events.filter(function (e) { return e.kind === 'activity_done' && e.sessionId === session.id && e.activity === event.activity; })[0];
      if (prior) {
        if (prior.actualDate === event.actualDate && stable(prior.catchUp || null) === stable(event.catchUp || null)) {
          return { ok: true, status: 200, code: 'activity_already_recorded', replayed: true, eventId: prior.id };
        }
        return { ok: false, status: 409, code: 'activity_slot_conflict', eventId: prior.id };
      }
    }
    var b = M.bindDay(bindings, session.childId, event.actualDate, session.id);
    if (!b.ok) return b;
    events.push(event);
    return { ok: true };
  };

  M.sessionStatus = function (session, events) {
    var ev = events.filter(function (e) { return e.sessionId === session.id; });
    var closed = ev.filter(function (e) { return e.kind === 'session_closed'; })[0];
    var done = {};
    ev.forEach(function (e) { if (e.kind === 'activity_done') done[e.activity] = true; });
    var doneCount = Object.keys(done).length;
    if (closed) return doneCount >= session.activityCount ? 'completed' : 'ended_partial';
    var last = ev.filter(function (e) { return /^session_/.test(e.kind); }).slice(-1)[0];
    return last && last.kind === 'session_paused' ? 'paused' : 'in_progress';
  };

  /* Per-child statistics, reproducible from authoritative records.
     data: { sessions, events, observations, lessons } (already filtered by the
     server to ONE child the actor may read). opts: { from, to } local dates. */
  M.childStats = function (childId, data, opts) {
    opts = opts || {};
    var inRange = function (d) { return (!opts.from || d >= opts.from) && (!opts.to || d <= opts.to); };
    var sessions = data.sessions.filter(function (s) { return s.childId === childId && !s.excluded; });
    var sids = {}; sessions.forEach(function (s) { sids[s.id] = s; });
    var events = data.events.filter(function (e) { return sids[e.sessionId]; });
    var days = {}, acts = {}, exposures = {}, months = {}, seen = {};
    events.forEach(function (e) {
      if (e.kind !== 'activity_done') return;
      var k = e.sessionId + '#' + e.activity;
      if (seen[k]) return; // retries of the same activity count once
      seen[k] = true;
      // Exposure is collected over ALL dates, so "first-ever" is never confused
      // with "first inside the selected period". A catch-up block
      // (LATE_START_CATCH_UP §2 rule 4c) replaces one part of today's session;
      // its exposure comes from the earlier lesson it reuses.
      var s = sids[e.sessionId];
      var srcKey = e.catchUp ? e.catchUp.lessonKey : s.lessonKey;
      var srcN = e.catchUp ? e.catchUp.activity : e.activity;
      var lesson = data.lessons[srcKey];
      var act = lesson && lesson.activities.filter(function (a) { return a.n === srcN; })[0];
      (act ? act.serves : []).forEach(function (cid) {
        exposures[cid] = exposures[cid] || {};
        exposures[cid][e.actualDate] = true;
      });
      if (!inRange(e.actualDate)) return;
      days[e.actualDate] = true;
      acts[k] = e;
    });
    Object.keys(days).forEach(function (d) {
      var m = d.slice(0, 7);
      months[m] = months[m] || { month: m, learningDays: 0, activities: 0, sessionsCompleted: 0, sessionsIncomplete: 0 };
      months[m].learningDays++;
    });
    Object.keys(acts).forEach(function (k) {
      var m = acts[k].actualDate.slice(0, 7);
      months[m].activities++;
    });
    var status = { completed: 0, ended_partial: 0, paused: 0, in_progress: 0 };
    var minutes = 0, minutesReported = 0;
    sessions.forEach(function (s) {
      var st = M.sessionStatus(s, events);
      var closeEv = events.filter(function (e) { return e.sessionId === s.id && e.kind === 'session_closed'; })[0];
      // Closed: the close event's actual date. Open: the LATEST ACTUAL date of any
      // of its events (not the last one ingested: records can arrive late).
      var refDate = closeEv ? closeEv.actualDate : events.filter(function (e) { return e.sessionId === s.id; }).reduce(function (m, e) { return !m || e.actualDate > m ? e.actualDate : m; }, null);
      if (!refDate || !inRange(refDate)) return;
      status[st]++;
      var m = refDate.slice(0, 7);
      months[m] = months[m] || { month: m, learningDays: 0, activities: 0, sessionsCompleted: 0, sessionsIncomplete: 0 };
      if (st === 'completed') months[m].sessionsCompleted++; else months[m].sessionsIncomplete++;
      if (closeEv && s.selfReportedMinutes != null) { minutes += s.selfReportedMinutes; minutesReported++; }
    });
    // introduced = the first-EVER exposure date falls in the period;
    // revisited  = an exposure in the period on a date AFTER the first-ever one;
    // practised  = any exposure in the period (a separately labelled measure).
    var introduced = [], revisited = [], practised = [];
    Object.keys(exposures).sort().forEach(function (cid) {
      var ds = Object.keys(exposures[cid]).sort();
      var first = ds[0];
      var inP = ds.filter(inRange);
      if (!inP.length) return;
      practised.push({ id: cid, dates: inP });
      if (inRange(first)) introduced.push({ id: cid, first: first, exposures: ds.length });
      var later = inP.filter(function (d) { return d > first; });
      if (later.length) revisited.push({ id: cid, first: first, dates: later, revisits: later.length });
    });
    // Observations are immutable. A correction is a NEW observation that
    // supersedes an earlier one of the same child and competency. As of the
    // period end, an observation is EFFECTIVE unless a correction dated on or
    // before that end supersedes it; superseded records stay in the history
    // (C14, labelled) but never count in summaries (C10-C13), and a correction
    // whose dimension is not_observed does not resurrect the superseded value.
    var mine = data.observations.filter(function (o) { return o.childId === childId; });
    var supersededAt = {};
    mine.forEach(function (o) { if (o.supersedes && (!opts.to || o.date <= opts.to)) supersededAt[o.supersedes] = o.id; });
    var history = mine.filter(function (o) { return inRange(o.date); });
    var obs = history.filter(function (o) { return !supersededAt[o.id]; });
    return {
      childId: childId,
      learningDays: Object.keys(days).length,
      learningDates: Object.keys(days).sort(),
      sessionsCompleted: status.completed,
      sessionsEndedPartial: status.ended_partial,
      sessionsPaused: status.paused + status.in_progress,
      activitiesCompleted: Object.keys(acts).length,
      selfReportedMinutes: minutesReported ? minutes : null,
      sessionsWithReportedTime: minutesReported,
      months: Object.keys(months).sort().map(function (k) { return months[k]; }),
      introduced: introduced,
      revisited: revisited,
      practised: practised,
      observations: obs.length,
      observationRecords: history.length,
      supersededObservations: history.length - obs.length
    };
  };

  /* C10-C12 as of a period end: the latest EFFECTIVE observation of this child
     and competency (observed on or before `to`, not superseded by a correction
     dated on or before `to`) whose `dim` is observed. A superseded record never
     comes back, even when its correction leaves that dimension not observed. */
  M.latestDimension = function (observations, childId, comp, dim, to) {
    var mine = observations.filter(function (o) { return o.childId === childId && (!to || o.date <= to); });
    var sup = {}; mine.forEach(function (o) { if (o.supersedes) sup[o.supersedes] = true; });
    var eff = mine.filter(function (o) { return o.comp === comp && !sup[o.id] && o[dim] && o[dim] !== 'none'; });
    eff.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.recordedAt || '') < (b.recordedAt || '') ? -1 : 1; });
    var last = eff[eff.length - 1];
    return last ? { value: last[dim], observationId: last.id, date: last.date } : null;
  };

  /* Observation guards (Phase 1 SR-OBS, LANGUAGE_TRANSITION §7, DAILY §6). */
  M.validateObservation = function (o, record) {
    var errors = [];
    var dims = ['concept', 'comprehension', 'production', 'help'];
    if (dims.every(function (d) { return !o[d] || o[d] === 'none'; })) errors.push('all_not_observed');
    if (record && o.concept === 'demonstrated') {
      if (record.cl && o.scope !== 'authentic') errors.push('context_limited_needs_authentic_setting');
      if (record.dm === 'LNG' && ['words', 'sentence'].indexOf(o.production) < 0) errors.push('language_objective_needs_french_answer');
    }
    return errors;
  };

  // A correction must target an earlier observation of the SAME child,
  // household and competency, that is not already superseded (one effective
  // head per chain, so no cycle and no fork).
  M.validateCorrection = function (o, target, all) {
    if (!target) return ['correction_target_not_found'];
    var e = [];
    if (target.childId !== o.childId || (target.householdId && o.householdId && target.householdId !== o.householdId)) e.push('correction_other_child');
    if (target.comp !== o.comp) e.push('correction_other_competency');
    if ((all || []).some(function (x) { return x.supersedes === target.id && x.id !== o.id; })) e.push('correction_target_already_superseded');
    if (target.id === o.id) e.push('correction_self');
    return e;
  };

  /* ----------------------------------------------------------- idempotency */
  // Scope = actor + household + operation + resource + key. Same key and same
  // payload replays the stored response; same key with another payload is 409.
  function stable(v) {
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ':' + stable(v[k]); }).join(',') + '}';
    return JSON.stringify(v);
  }
  M.stable = stable;
  M.idempotent = function (store, scope, key, payload, run) {
    var id = [scope.actorId, scope.householdId, scope.operation, scope.resourceId, key].join('|');
    var fp = stable(payload);
    var hit = store[id];
    if (hit) {
      if (hit.fingerprint !== fp) return { status: 409, body: { error: 'idempotency_key_reused', message: 'Same Idempotency-Key, different payload' } };
      return { status: hit.status, body: hit.body, replayed: true };
    }
    var res = run();
    store[id] = { fingerprint: fp, status: res.status, body: res.body };
    return res;
  };

  /* ----------------------------------------------- aggregate suppression */
  // Cells carry `households` = DISTINCT households contributing. A cell with
  // 1..k-1 households is SENSITIVE (primary suppression); a cell with 0 is
  // masked too (never displayed as a zero that could be a hidden small value)
  // but carries no person and does not trigger complementary suppression.
  // Complementary suppression runs over every published "line": each row
  // (levels of one period), each column (periods of one level) and, when a
  // dimension is partitioned (e.g. start cohorts whose union "All" is also
  // published), the same position across partitions — so no total minus the
  // visible cells, and no "All minus another cohort", can reveal a small cell.
  function prep(table, k, forced) {
    return { rows: table.rows.map(function (r) {
      return { key: r.key, cells: r.cells.map(function (c) {
        var f = forced && forced[r.key + '|' + c.key];
        var sens = (c.households > 0 && c.households < k) || !!f;
        var sup = c.households < k || !!f;
        return { key: c.key, value: sup ? null : c.value, households: c.households, suppressed: sup, sensitive: sens, reason: f ? 'cross_grain' : sens ? 'below_threshold' : (sup ? 'no_contributors' : null) };
      }) };
    }), k: k };
  }
  function complete(tables, k) {
    var lines = [];
    tables.forEach(function (t) {
      t.rows.forEach(function (r) { lines.push(r.cells); });
      var nCols = t.rows.length ? t.rows[0].cells.length : 0;
      for (var j = 0; j < nCols; j++) lines.push(t.rows.map(function (r) { return r.cells[j]; }));
    });
    if (tables.length > 1) {
      tables[0].rows.forEach(function (r, i) {
        r.cells.forEach(function (c, j) { lines.push(tables.map(function (t) { return t.rows[i].cells[j]; })); });
      });
    }
    var changed = true;
    while (changed) {
      changed = false;
      lines.forEach(function (line) {
        // Cells that hide a real (non-zero) value and could be recovered by subtraction.
        var hidden = line.filter(function (c) { return c.suppressed && c.households > 0; });
        if (hidden.length !== 1) return;
        var cand = line.filter(function (c) { return !c.suppressed; }).sort(function (a, b) { return a.households - b.households; })[0];
        if (cand) { cand.suppressed = true; cand.value = null; cand.reason = 'complementary'; changed = true; }
      });
    }
    tables.forEach(function (t) { t.rows.forEach(function (r) { r.cells.forEach(function (c) { delete c.sensitive; if (c.suppressed) delete c.households; }); }); });
    return tables;
  }
  // forced: { 'rowKey|cellKey': true } = cells that must be hidden for a reason
  // outside this table (cross-grain differencing, see crossGrainForced).
  M.suppress = function (table, k, forced) {
    k = k || M.K_HOUSEHOLDS;
    return complete([prep(table, k, forced)], k)[0];
  };
  /* Cross-grain rule. When ISO weeks AND calendar months are both published, a
     week straddling two months splits into "atoms" (week ∩ month). An atom can
     be isolated from EITHER side: the month containing it minus that month's
     whole weeks, or the boundary week minus the OTHER month's slice (itself the
     neighbouring month minus its whole weeks). Hiding only the month that
     contains the small atom is therefore not enough (Codex 3-month receipt:
     June 460 - 4 weeks x 100 = 60; boundary week 80 - 60 = 20 July days from 5
     households). So when any atom of a week is sensitive, EVERY calendar month
     that the week touches is withheld for that level.
     atoms: [{ week, month, level, households }] -> forced map 'month|level'. */
  M.crossGrainForced = function (atoms, k) {
    k = k || M.K_HOUSEHOLDS;
    var forced = {};
    atoms.forEach(function (a) {
      if (!(a.households > 0 && a.households < k)) return;
      forced[a.month + '|' + a.level] = true;
      atoms.forEach(function (b) { if (b.week === a.week && b.level === a.level) forced[b.month + '|' + b.level] = true; });
    });
    return forced;
  };
  /* Cross-grain × partition rule. Weekly tables are also published per start
     cohort while months are published for all cohorts. A cohort's straddling
     week minus the all-cohort slice (month minus whole weeks) can isolate that
     cohort's slice. So if ANY cohort's week∩month slice is sensitive, the
     straddling week cell is hidden in EVERY cohort table (the all-cohort week
     stays, protected by the all-cohort atom rule).
     atomsByPartition: { cohort: [{ week, level, households }] } -> forced
     map keyed 'week|level' for M.suppressPartition. */
  M.crossGrainForcedWeeks = function (atomsByPartition, k) {
    k = k || M.K_HOUSEHOLDS;
    var forced = {};
    Object.keys(atomsByPartition).forEach(function (p) {
      atomsByPartition[p].forEach(function (a) { if (a.households > 0 && a.households < k) forced[a.week + '|' + a.level] = true; });
    });
    return forced;
  };
  // partitions: { key: table } sharing the same shape; their union is published separately.
  M.suppressPartition = function (partitions, k, forced) {
    k = k || M.K_HOUSEHOLDS;
    var keys = Object.keys(partitions);
    var done = complete(keys.map(function (key) { return prep(partitions[key], k, forced); }), k);
    var out = {};
    keys.forEach(function (key, i) { out[key] = done[i]; });
    return out;
  };

  /* ------------------------------------------- joint aggregate release */
  /* One FIXED, versioned release set is masked as a whole: weekly tables for
     all households and for each start cohort, and the calendar-month table.
     Steps: (1) primary suppression (1..k-1 households; 0 also masked);
     (2) cross-grain rules: an unsafe all-population week∩month atom withholds
     every month the week touches (M.crossGrainForced); an unsafe COHORT atom
     withholds that boundary week in every cohort table (months are not
     published per cohort); (3) complementary suppression over every line,
     including the explicit relation "all households = sum of cohorts";
     (4) an independent derivability audit (M.auditRelease) that adds
     complementary masks until no sensitive cell or atom is an exact linear
     combination of published cells and assumed totals. If that fails, the
     release is BLOCKED and every child-derived cell is withheld (fail closed).
     This protects against exact subtraction in this release set only; it is a
     design policy, not a formal anonymisation guarantee.
     spec: { id, cutoff, k, levels, cohorts, weeks, months, records, metric }
     records: [{ hh, level, cohort, date, v: { metric: number } }] */
  function addDaysIso(iso, n) { var d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function piecesOf(spec) {
    // A piece = the part of one published week inside one calendar month, or the
    // part of one published month outside every published week ('rest').
    var pieces = [], inWeek = {};
    spec.weeks.forEach(function (w) {
      var by = {};
      for (var d = w.start; d <= w.end; d = addDaysIso(d, 1)) { var m = d.slice(0, 7); (by[m] = by[m] || []).push(d); inWeek[d] = true; }
      Object.keys(by).sort().forEach(function (m) { pieces.push({ id: w.key + '∩' + m, week: w.key, month: m, dates: by[m] }); });
    });
    spec.months.forEach(function (mo) {
      var rest = [];
      for (var d = mo.start; d <= mo.end; d = addDaysIso(d, 1)) if (!inWeek[d]) rest.push(d);
      if (rest.length) pieces.push({ id: mo.key + '∖semaines', week: null, month: mo.key, dates: rest });
    });
    return pieces;
  }
  M.buildRelease = function (spec) {
    var k = spec.k || M.K_HOUSEHOLDS, metric = spec.metric;
    var levels = spec.levels, cohorts = spec.cohorts && spec.cohorts.length ? spec.cohorts : ['_'];
    var split = !!(spec.cohorts && spec.cohorts.length);
    var pieces = piecesOf(spec);
    var pieceOfDate = {};
    pieces.forEach(function (p, i) { p.dates.forEach(function (d) { (pieceOfDate[d] = pieceOfDate[d] || []).push(i); }); });
    // Aggregate records per (level, cohort, piece): value and household set.
    var acc = {};
    spec.records.forEach(function (r) {
      var v = r.v[metric] || 0;
      if (!v) return;
      (pieceOfDate[r.date] || []).forEach(function (pi) {
        var key = r.level + '|' + (split ? r.cohort : '_') + '|' + pi;
        var a = acc[key] = acc[key] || { value: 0, hh: {} };
        a.value += v; a.hh[r.hh] = true;
      });
    });
    function measure(lv, cs, pis) {
      var value = 0, hh = {};
      cs.forEach(function (c) { pis.forEach(function (pi) { var a = acc[lv + '|' + c + '|' + pi]; if (a) { value += a.value; Object.keys(a.hh).forEach(function (h) { hh[h] = true; }); } }); });
      return { value: value, households: Object.keys(hh).length };
    }
    var weekPieces = function (wk) { var out = []; pieces.forEach(function (p, i) { if (p.week === wk) out.push(i); }); return out; };
    var monthPieces = function (mk) { var out = []; pieces.forEach(function (p, i) { if (p.month === mk) out.push(i); }); return out; };
    function rawTable(periods, piecesFor, cs) {
      return { rows: periods.map(function (pr) { return { key: pr.key, cells: levels.map(function (lv) { var m = measure(lv, cs, piecesFor(pr.key)); return { key: lv, value: m.value, households: m.households, _lv: lv, _cs: cs, _pi: piecesFor(pr.key) }; }) }; }) };
    }
    // Atoms of weeks that touch more than one calendar month (or a 'rest').
    var atoms = [];
    spec.weeks.forEach(function (w) {
      var wp = weekPieces(w.key);
      if (wp.length < 2) return;
      wp.forEach(function (pi) {
        levels.forEach(function (lv) {
          atoms.push({ week: w.key, month: pieces[pi].month, level: lv, cohort: null, households: measure(lv, cohorts, [pi]).households, _pi: [pi], _cs: cohorts });
          if (split) cohorts.forEach(function (c) { atoms.push({ week: w.key, month: pieces[pi].month, level: lv, cohort: c, households: measure(lv, [c], [pi]).households, _pi: [pi], _cs: [c] }); });
        });
      });
    });
    var monthForced = M.crossGrainForced(atoms.filter(function (a) { return a.cohort === null; }), k);
    var byCohort = {}; cohorts.forEach(function (c) { byCohort[c] = atoms.filter(function (a) { return a.cohort === c; }); });
    var weekForced = split ? M.crossGrainForcedWeeks(byCohort, k) : {};
    var tAll = prep(rawTable(spec.weeks, weekPieces, cohorts), k, null);
    var tMonth = prep(rawTable(spec.months, monthPieces, cohorts), k, monthForced);
    var tBy = {};
    if (split) cohorts.forEach(function (c) { tBy[c] = prep(rawTable(spec.weeks, weekPieces, [c]), k, weekForced); });
    // keep internal structure for the audit (prep drops it)
    function carry(raw, t) { raw.rows.forEach(function (r, i) { r.cells.forEach(function (c, j) { var x = t.rows[i].cells[j]; x._lv = c._lv; x._cs = c._cs; x._pi = c._pi; }); }); }
    carry(rawTable(spec.weeks, weekPieces, cohorts), tAll);
    carry(rawTable(spec.months, monthPieces, cohorts), tMonth);
    if (split) cohorts.forEach(function (c) { carry(rawTable(spec.weeks, weekPieces, [c]), tBy[c]); });
    var tables = [tAll, tMonth].concat(split ? cohorts.map(function (c) { return tBy[c]; }) : []);
    // Lines = the relations the release actually publishes: all households =
    // sum of cohorts for each week cell. A PS+GS total is shown only when both
    // of its cells are published (it adds nothing), and no multi-period total is
    // published; adding any other total to the release set means re-running
    // this gate with that total declared.
    var lines = [];
    if (split) tAll.rows.forEach(function (r, i) { r.cells.forEach(function (c, j) { lines.push([c].concat(cohorts.map(function (co) { return tBy[co].rows[i].cells[j]; }))); }); });
    var cells = []; tables.forEach(function (t) { t.rows.forEach(function (r) { r.cells.forEach(function (c) { cells.push(c); }); }); });
    function lineComplete() {
      var changed = true;
      while (changed) {
        changed = false;
        lines.forEach(function (line) {
          var hidden = line.filter(function (c) { return c.suppressed && c.households > 0; });
          if (hidden.length !== 1) return;
          var cand = line.filter(function (c) { return !c.suppressed; }).sort(function (a, b) { return a.households - b.households; })[0];
          if (cand) { cand.suppressed = true; cand.value = null; cand.reason = 'complementary'; changed = true; }
        });
      }
    }
    lineComplete();
    // (4) audit-driven complementary suppression.
    var targets = [];
    cells.forEach(function (c) { if (c.households > 0 && c.households < k) targets.push({ label: 'cell', lv: c._lv, cs: c._cs, pi: c._pi }); });
    atoms.forEach(function (a) { if (a.households > 0 && a.households < k) targets.push({ label: 'atom ' + a.week + '∩' + a.month + ' ' + a.level + ' ' + (a.cohort || 'all'), lv: a.level, cs: a._cs, pi: a._pi }); });
    pieces.forEach(function (p, pi) { if (p.week) return; levels.forEach(function (lv) { cohorts.concat(split ? [null] : []).forEach(function (c) { var cs = c === null ? cohorts : [c]; var h = measure(lv, cs, [pi]).households; if (h > 0 && h < k) targets.push({ label: 'rest ' + p.id + ' ' + lv, lv: lv, cs: cs, pi: [pi] }); }); }); });
    var model = { levels: levels, cohorts: cohorts, nPieces: pieces.length, rowTotals: false, known: function (lv, c, pi) { return measure(lv, [c], [pi]).households === 0; } };
    var audit = M.auditRelease(model, tables, lines, targets);
    var guard = 0;
    while (audit.exposed.length && guard++ < 200) {
      var t0 = audit.exposed[0];
      var cand = cells.filter(function (c) { return !c.suppressed && c._lv === t0.lv && c._pi.some(function (p) { return t0.pi.indexOf(p) >= 0; }); }).sort(function (a, b) { return a.households - b.households; });
      if (!cand.length) cand = cells.filter(function (c) { return !c.suppressed && c.households > 0; }).sort(function (a, b) { return a.households - b.households; });
      if (!cand.length) break;
      var pick = cand[0];
      for (var ci = 0; ci < cand.length; ci++) {
        cand[ci].suppressed = true;
        var still = M.auditRelease(model, tables, lines, [t0]).exposed.length;
        cand[ci].suppressed = false;
        if (!still) { pick = cand[ci]; break; }
      }
      pick.suppressed = true; pick.value = null; pick.reason = 'complementary';
      lineComplete();
      audit = M.auditRelease(model, tables, lines, targets);
    }
    var gate = audit.exposed.length ? 'blocked' : 'pass';
    if (gate === 'blocked') cells.forEach(function (c) { c.suppressed = true; c.value = null; c.reason = 'release_blocked'; });
    var strip = function (t) { t.rows.forEach(function (r) { r.cells.forEach(function (c) { delete c.sensitive; delete c._lv; delete c._cs; delete c._pi; if (c.suppressed) delete c.households; }); }); return t; };
    tables.forEach(strip);
    return {
      id: spec.id, cutoff: spec.cutoff, metric: metric, k: k, gate: gate,
      checked: { targets: targets.length, equations: audit.equations, unknowns: audit.unknowns, exposed: audit.exposed.map(function (x) { return x.label; }) },
      weekAll: tAll, monthAll: tMonth, weekByCohort: split ? tBy : null
    };
  };
  /* Independent exact-subtraction audit. Unknowns: value per (level, cohort,
     piece). Equations: every visible cell, any declared extra total
     (model.rowTotals / model.colTotals, off for the prototype release), and
     every piece with no contributor (assumed known to be 0, conservative). A
     target is EXPOSED when its vector lies in the row space of those
     equations. Exact linear differencing only: no bounds/inference attacks. */
  M.auditRelease = function (model, tables, lines, targets) {
    var L = model.levels, C = model.cohorts, NP = model.nPieces;
    var idx = function (lv, c, pi) { return (L.indexOf(lv) * C.length + C.indexOf(c)) * NP + pi; };
    var n = L.length * C.length * NP;
    var vec = function (lv, cs, pis) { var v = new Array(n).fill(0); cs.forEach(function (c) { pis.forEach(function (pi) { v[idx(lv, c, pi)] += 1; }); }); return v; };
    var cellVec = function (c) { return vec(c._lv, c._cs, c._pi); };
    var rows = [];
    tables.forEach(function (t) { t.rows.forEach(function (r) { r.cells.forEach(function (c) { if (!c.suppressed) rows.push(cellVec(c)); }); }); });
    tables.forEach(function (t) {
      // A total is only a NEW equation for a line of two or more cells.
      if (model.rowTotals && L.length > 1) t.rows.forEach(function (r) { var s = new Array(n).fill(0); r.cells.forEach(function (c) { cellVec(c).forEach(function (x, i) { s[i] += x; }); }); rows.push(s); });
      if (model.colTotals && t.rows.length > 1) for (var j = 0; j < L.length; j++) { var s = new Array(n).fill(0); t.rows.forEach(function (r) { cellVec(r.cells[j]).forEach(function (x, i) { s[i] += x; }); }); rows.push(s); }
    });
    L.forEach(function (lv) { C.forEach(function (c) { for (var pi = 0; pi < NP; pi++) if (model.known(lv, c, pi)) { var u = new Array(n).fill(0); u[idx(lv, c, pi)] = 1; rows.push(u); } }); });
    var B = [], EPS = 1e-9;
    var reduce = function (v) { B.forEach(function (b) { var f = v[b.p]; if (Math.abs(f) > EPS) for (var i = 0; i < n; i++) v[i] -= f * b.v[i]; }); return v; };
    rows.forEach(function (r) {
      var v = reduce(r.slice());
      var p = -1; for (var i = 0; i < n; i++) if (Math.abs(v[i]) > EPS) { p = i; break; }
      if (p < 0) return;
      var f = v[p]; for (var i2 = 0; i2 < n; i2++) v[i2] /= f;
      B.forEach(function (b) { var g = b.v[p]; if (Math.abs(g) > EPS) for (var i3 = 0; i3 < n; i3++) b.v[i3] -= g * v[i3]; });
      B.push({ p: p, v: v });
    });
    var exposed = targets.filter(function (t) { var v = reduce(vec(t.lv, t.cs, t.pi)); return v.every(function (x) { return Math.abs(x) < 1e-7; }); });
    return { exposed: exposed, equations: rows.length, unknowns: n, rank: B.length };
  };

  /* Aggregate CSV for permitted administrative statistics: no e-mail, no
     household/child id or name, no observation, no timestamp finer than the
     published period. A masked cell says only "masqué (confidentialité)": the
     reason (small cell, complementary, cross-grain, empty) is NOT exported,
     because it would itself reveal information about the hidden value. */
  // meta: { metric, levels?: ['PS','GS'], cohort?, release?, grain? }
  M.CSV_HEADER = 'version_publication,grain,periode,niveau,cohorte,indicateur,valeur,statut';
  M.aggregateCsv = function (meta, table, noHeader) {
    var lines = noHeader ? [] : [M.CSV_HEADER];
    table.rows.forEach(function (r) {
      r.cells.forEach(function (c) {
        if (meta.levels && meta.levels.indexOf(c.key) < 0) return;
        lines.push([meta.release || 'non-versionne', meta.grain || 'semaine_iso', r.key, c.key, meta.cohort || 'toutes', meta.metric, c.suppressed ? '' : c.value, c.suppressed ? 'masqué (confidentialité)' : 'publié'].join(','));
      });
    });
    return lines.join('\n') + '\n';
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = M;
  root.TekaModel = M;
})(typeof window !== 'undefined' ? window : globalThis);
