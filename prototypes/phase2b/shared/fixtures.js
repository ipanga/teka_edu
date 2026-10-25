/* Teka Edu · Phase 2B FICTIONAL demonstration fixtures.
   Every name, e-mail (reserved .test domain), identifier, count and event below
   is invented for the design prototype. No real child, adult or account data.
   Learning content references ONLY the five existing Phase 2 illustrative
   excerpts (prototypes/phase2/shared/data/demo.js: PS 21/22/26 Oct, GS 22/26
   Oct); nothing here is an authored or accepted lesson. Demonstration "today":
   Monday 2026-10-26 (Africa/Kinshasa local date). */
window.TEKA_FIX = (function () {
  'use strict';
  var TODAY = '2026-10-26';

  var adults = [
    { id: 'usr_A01', email: 'parent.a@exemple.test', label: 'Parent A', status: 'active', verified: true, createdAt: '2026-10-18', globalRoles: [], mfa: false },
    { id: 'usr_A02', email: 'aidant.a@exemple.test', label: 'Aidant·e A', status: 'active', verified: true, createdAt: '2026-10-23', globalRoles: [], mfa: false },
    { id: 'usr_B01', email: 'parent.b@exemple.test', label: 'Parent B', status: 'active', verified: true, createdAt: '2026-10-20', globalRoles: [], mfa: false },
    { id: 'usr_N01', email: 'nouveau.parent@exemple.test', label: 'Nouveau parent', status: 'active', verified: true, createdAt: '2026-10-26', globalRoles: [], mfa: false },
    // Intended invitee of inv_1 (Foyer A -> Imani, read only). Account created from the invitation link, not yet a member.
    { id: 'usr_T01', email: 'tante.a@exemple.test', label: 'Tante A (invitée)', status: 'active', verified: true, createdAt: '2026-10-25', globalRoles: [], mfa: false },
    { id: 'usr_SA1', email: 'superadmin.1@exemple.test', label: 'Superadmin 1', status: 'active', verified: true, createdAt: '2026-08-28', globalRoles: ['superadmin'], mfa: true },
    { id: 'usr_SA2', email: 'superadmin.2@exemple.test', label: 'Superadmin 2', status: 'active', verified: true, createdAt: '2026-08-28', globalRoles: ['superadmin'], mfa: true },
    { id: 'usr_PA1', email: 'pedagogie.1@exemple.test', label: 'Admin. pédagogique 1', status: 'active', verified: true, createdAt: '2026-08-30', globalRoles: ['pedagogical_admin'], mfa: true },
    { id: 'usr_PO1', email: 'responsable.projet@exemple.test', label: 'Responsable éditorial du projet', status: 'active', verified: true, createdAt: '2026-08-28', globalRoles: ['editorial_owner'], mfa: true }
  ];

  // Immutable registration origin (set once at creation; a later role change never alters it).
  adults.forEach(function (a) { a.origin = a.globalRoles.length ? 'staff_provisioned' : (a.id === 'usr_T01' || a.id === 'usr_A02' ? 'invitation_signup' : 'public_signup'); });

  var households = [
    { id: 'hh_A7Q2', label: 'Foyer A', createdAt: '2026-10-18', ownerId: 'usr_A01', status: 'active' },
    { id: 'hh_B4K9', label: 'Foyer B', createdAt: '2026-10-20', ownerId: 'usr_B01', status: 'active' },
    { id: 'hh_C2M5', label: 'Foyer C', createdAt: '2026-10-24', ownerId: 'usr_A02', status: 'active' }
  ];
  var memberships = [
    { id: 'mem_1', userId: 'usr_A01', householdId: 'hh_A7Q2', role: 'owner', status: 'active', since: '2026-10-18' },
    { id: 'mem_2', userId: 'usr_A02', householdId: 'hh_A7Q2', role: 'caregiver', status: 'active', since: '2026-10-23' },
    { id: 'mem_3', userId: 'usr_B01', householdId: 'hh_B4K9', role: 'owner', status: 'active', since: '2026-10-20' },
    { id: 'mem_4', userId: 'usr_A02', householdId: 'hh_C2M5', role: 'owner', status: 'active', since: '2026-10-24' }
  ];
  // Explicit child allow-list for caregivers (default: none).
  var grants = [
    { id: 'grt_1', membershipId: 'mem_2', childId: 'chd_9PX2', permission: 'record', grantedAt: '2026-10-23' }
  ];

  // Preferred (usage) names only: no surname, birthdate, photo or school.
  var children = [
    { id: 'chd_3MK8', householdId: 'hh_A7Q2', name: 'Mila', englishStep: 'S1', createdAt: '2026-10-18', archivedAt: null, deletedAt: null, version: 3 },
    { id: 'chd_9PX2', householdId: 'hh_A7Q2', name: 'Noé', englishStep: 'S2', createdAt: '2026-10-18', archivedAt: null, deletedAt: null, version: 2 },
    { id: 'chd_5GT4', householdId: 'hh_A7Q2', name: 'Imani', englishStep: null, createdAt: '2026-10-18', archivedAt: null, deletedAt: null, version: 2 },
    { id: 'chd_8ZW3', householdId: 'hh_A7Q2', name: 'Kito', englishStep: null, createdAt: '2026-10-19', archivedAt: '2026-10-24', deletedAt: null, version: 4 },
    { id: 'chd_7RB1', householdId: 'hh_B4K9', name: 'Sami', englishStep: 'S1', createdAt: '2026-10-20', archivedAt: null, deletedAt: null, version: 1 }
  ];
  var enrollments = [
    { id: 'enr_M1', childId: 'chd_3MK8', academicYear: '2026-2027', level: 'PS', startDate: '2026-10-19', status: 'active', openedAt: '2026-10-18', closedAt: null },
    { id: 'enr_N1', childId: 'chd_9PX2', academicYear: '2026-2027', level: 'PS', startDate: '2026-10-21', status: 'active', openedAt: '2026-10-18', closedAt: null },
    { id: 'enr_I0', childId: 'chd_5GT4', academicYear: '2026-2027', level: 'PS', startDate: null, status: 'closed', openedAt: '2026-10-18', closedAt: '2026-10-19', closeReason: 'Niveau corrigé par le parent' },
    { id: 'enr_I1', childId: 'chd_5GT4', academicYear: '2026-2027', level: 'GS', startDate: '2026-10-20', status: 'active', openedAt: '2026-10-19', closedAt: null },
    { id: 'enr_K1', childId: 'chd_8ZW3', academicYear: '2026-2027', level: 'GS', startDate: null, status: 'active', openedAt: '2026-10-19', closedAt: null },
    { id: 'enr_S1', childId: 'chd_7RB1', academicYear: '2026-2027', level: 'PS', startDate: '2026-10-21', status: 'active', openedAt: '2026-10-20', closedAt: null }
  ];

  // Sessions: lessonKey = the planned (scheduled) lesson; events carry the
  // ACTUAL local date and a separate server ingestion time.
  var sessions = [
    { id: 'ses_M1', childId: 'chd_3MK8', enrollmentId: 'enr_M1', lessonKey: 'PS:2026-10-21', plannedDate: '2026-10-21', usedInsteadOf: null, activityCount: 4, selfReportedMinutes: 40, recordedBy: 'usr_A01' },
    { id: 'ses_M2', childId: 'chd_3MK8', enrollmentId: 'enr_M1', lessonKey: 'PS:2026-10-22', plannedDate: '2026-10-22', usedInsteadOf: null, activityCount: 4, selfReportedMinutes: null, recordedBy: 'usr_A01' },
    { id: 'ses_M3', childId: 'chd_3MK8', enrollmentId: 'enr_M1', lessonKey: 'PS:2026-10-26', plannedDate: '2026-10-26', usedInsteadOf: null, activityCount: 4, selfReportedMinutes: 35, recordedBy: 'usr_A01' },
    { id: 'ses_N1', childId: 'chd_9PX2', enrollmentId: 'enr_N1', lessonKey: 'PS:2026-10-21', plannedDate: '2026-10-21', usedInsteadOf: '2026-10-22', activityCount: 4, selfReportedMinutes: 25, recordedBy: 'usr_A02' },
    { id: 'ses_N2', childId: 'chd_9PX2', enrollmentId: 'enr_N1', lessonKey: 'PS:2026-10-22', plannedDate: '2026-10-22', usedInsteadOf: '2026-10-26', activityCount: 4, selfReportedMinutes: null, recordedBy: 'usr_A01' },
    { id: 'ses_I1', childId: 'chd_5GT4', enrollmentId: 'enr_I1', lessonKey: 'GS:2026-10-22', plannedDate: '2026-10-22', usedInsteadOf: null, activityCount: 4, selfReportedMinutes: null, recordedBy: 'usr_A01' },
    { id: 'ses_S1', childId: 'chd_7RB1', enrollmentId: 'enr_S1', lessonKey: 'PS:2026-10-21', plannedDate: '2026-10-21', usedInsteadOf: null, activityCount: 4, selfReportedMinutes: 30, recordedBy: 'usr_B01' },
    { id: 'ses_S2', childId: 'chd_7RB1', enrollmentId: 'enr_S1', lessonKey: 'PS:2026-10-22', plannedDate: '2026-10-22', usedInsteadOf: null, activityCount: 4, selfReportedMinutes: null, recordedBy: 'usr_B01' }
  ];

  var evSeq = 0;
  function ev(sessionId, kind, actualDate, ingestedAt, extra) {
    var e = { id: 'evt_' + (++evSeq), sessionId: sessionId, kind: kind, actualDate: actualDate, ingestedAt: ingestedAt };
    if (extra) Object.keys(extra).forEach(function (k) { e[k] = extra[k]; });
    return e;
  }
  var events = [
    // Mila: 21 Oct complete (activity 2 recorded twice: a retry, counted once)
    ev('ses_M1', 'session_started', '2026-10-21', '2026-10-21T16:02:11Z'),
    ev('ses_M1', 'activity_done', '2026-10-21', '2026-10-21T16:09:40Z', { activity: 1 }),
    ev('ses_M1', 'activity_done', '2026-10-21', '2026-10-21T16:24:03Z', { activity: 2 }),
    ev('ses_M1', 'activity_done', '2026-10-21', '2026-10-21T16:24:09Z', { activity: 2, note: 'retry (network)' }),
    ev('ses_M1', 'activity_done', '2026-10-21', '2026-10-21T16:38:52Z', { activity: 3 }),
    ev('ses_M1', 'activity_done', '2026-10-21', '2026-10-21T16:44:30Z', { activity: 4 }),
    ev('ses_M1', 'session_closed', '2026-10-21', '2026-10-21T16:46:00Z'),
    // Mila: 22 Oct lesson paused on the 22nd, resumed and finished on the 23rd
    ev('ses_M2', 'session_started', '2026-10-22', '2026-10-22T16:05:00Z'),
    ev('ses_M2', 'activity_done', '2026-10-22', '2026-10-22T16:11:00Z', { activity: 1 }),
    ev('ses_M2', 'activity_done', '2026-10-22', '2026-10-22T16:29:00Z', { activity: 2 }),
    ev('ses_M2', 'session_paused', '2026-10-22', '2026-10-22T16:31:00Z'),
    ev('ses_M2', 'session_resumed', '2026-10-23', '2026-10-23T15:58:00Z'),
    ev('ses_M2', 'activity_done', '2026-10-23', '2026-10-23T16:14:00Z', { activity: 3 }),
    ev('ses_M2', 'activity_done', '2026-10-23', '2026-10-23T16:20:00Z', { activity: 4 }),
    ev('ses_M2', 'session_closed', '2026-10-23', '2026-10-23T16:21:00Z'),
    // Mila: today, activity 3 replaced by a short catch-up block from 21 Oct (pattern)
    ev('ses_M3', 'session_started', '2026-10-26', '2026-10-26T15:30:00Z'),
    ev('ses_M3', 'activity_done', '2026-10-26', '2026-10-26T15:36:00Z', { activity: 1 }),
    ev('ses_M3', 'activity_done', '2026-10-26', '2026-10-26T15:41:00Z', { activity: 2 }),
    ev('ses_M3', 'activity_done', '2026-10-26', '2026-10-26T15:47:00Z', { activity: 3, catchUp: { lessonKey: 'PS:2026-10-21', activity: 2 } }),
    ev('ses_M3', 'activity_done', '2026-10-26', '2026-10-26T15:58:00Z', { activity: 4 }),
    ev('ses_M3', 'session_closed', '2026-10-26', '2026-10-26T15:59:00Z'),
    // Noé: the 21 Oct lesson used INSTEAD of the 22nd, recorded afterwards (ingested 24 Oct)
    ev('ses_N1', 'session_started', '2026-10-22', '2026-10-24T09:12:00Z'),
    ev('ses_N1', 'activity_done', '2026-10-22', '2026-10-24T09:12:30Z', { activity: 1 }),
    ev('ses_N1', 'activity_done', '2026-10-22', '2026-10-24T09:12:40Z', { activity: 2 }),
    ev('ses_N1', 'activity_done', '2026-10-22', '2026-10-24T09:12:52Z', { activity: 3 }),
    ev('ses_N1', 'activity_skipped', '2026-10-22', '2026-10-24T09:13:01Z', { activity: 4 }),
    ev('ses_N1', 'session_closed', '2026-10-22', '2026-10-24T09:13:05Z'),
    // Noé: today, the 22 Oct lesson instead of today's, paused after activity 1
    ev('ses_N2', 'session_started', '2026-10-26', '2026-10-26T15:31:00Z'),
    ev('ses_N2', 'activity_done', '2026-10-26', '2026-10-26T15:40:00Z', { activity: 1 }),
    ev('ses_N2', 'session_paused', '2026-10-26', '2026-10-26T15:42:00Z'),
    // Imani: 22 Oct GS complete
    ev('ses_I1', 'session_started', '2026-10-22', '2026-10-22T17:00:00Z'),
    ev('ses_I1', 'activity_done', '2026-10-22', '2026-10-22T17:11:00Z', { activity: 1 }),
    ev('ses_I1', 'activity_done', '2026-10-22', '2026-10-22T17:20:00Z', { activity: 2 }),
    ev('ses_I1', 'activity_done', '2026-10-22', '2026-10-22T17:30:00Z', { activity: 3 }),
    ev('ses_I1', 'activity_done', '2026-10-22', '2026-10-22T17:36:00Z', { activity: 4 }),
    ev('ses_I1', 'session_closed', '2026-10-22', '2026-10-22T17:37:00Z'),
    // Sami (household B, also PS): used only for negative-isolation scenarios
    ev('ses_S1', 'session_started', '2026-10-21', '2026-10-21T15:00:00Z'),
    ev('ses_S1', 'activity_done', '2026-10-21', '2026-10-21T15:10:00Z', { activity: 1 }),
    ev('ses_S1', 'activity_done', '2026-10-21', '2026-10-21T15:20:00Z', { activity: 2 }),
    ev('ses_S1', 'activity_done', '2026-10-21', '2026-10-21T15:30:00Z', { activity: 3 }),
    ev('ses_S1', 'activity_done', '2026-10-21', '2026-10-21T15:40:00Z', { activity: 4 }),
    ev('ses_S1', 'session_closed', '2026-10-21', '2026-10-21T15:41:00Z'),
    ev('ses_S2', 'session_started', '2026-10-22', '2026-10-22T15:00:00Z'),
    ev('ses_S2', 'activity_done', '2026-10-22', '2026-10-22T15:10:00Z', { activity: 1 }),
    ev('ses_S2', 'activity_done', '2026-10-22', '2026-10-22T15:20:00Z', { activity: 2 }),
    ev('ses_S2', 'activity_done', '2026-10-22', '2026-10-22T15:30:00Z', { activity: 3 }),
    ev('ses_S2', 'activity_done', '2026-10-22', '2026-10-22T15:40:00Z', { activity: 4 }),
    ev('ses_S2', 'session_closed', '2026-10-22', '2026-10-22T15:41:00Z')
  ];
  var dayBindings = [
    { childId: 'chd_3MK8', actualDate: '2026-10-21', sessionId: 'ses_M1' },
    { childId: 'chd_3MK8', actualDate: '2026-10-22', sessionId: 'ses_M2' },
    { childId: 'chd_3MK8', actualDate: '2026-10-23', sessionId: 'ses_M2' },
    { childId: 'chd_3MK8', actualDate: '2026-10-26', sessionId: 'ses_M3' },
    { childId: 'chd_9PX2', actualDate: '2026-10-22', sessionId: 'ses_N1' },
    { childId: 'chd_9PX2', actualDate: '2026-10-26', sessionId: 'ses_N2' },
    { childId: 'chd_5GT4', actualDate: '2026-10-22', sessionId: 'ses_I1' },
    { childId: 'chd_7RB1', actualDate: '2026-10-21', sessionId: 'ses_S1' },
    { childId: 'chd_7RB1', actualDate: '2026-10-22', sessionId: 'ses_S2' }
  ];

  // Immutable observations: separate dimensions, actual date, evidence scope.
  var observations = [
    { id: 'obs_M1', childId: 'chd_3MK8', date: '2026-10-21', comp: 'TK-PS-VIV-OBJ-03', sessionId: 'ses_M1', kind: 'lesson', concept: 'developing', comprehension: 'model', production: 'words', help: 'prompted', scope: 'home', note: 'A dit « cuillère » en montrant le bol.' },
    { id: 'obs_M2', childId: 'chd_3MK8', date: '2026-10-22', comp: 'TK-PS-LNG-DIS-04', sessionId: 'ses_M2', kind: 'lesson', concept: 'developing', comprehension: 'understood', production: 'nonverbal', help: 'modelled', scope: 'home', note: 'Fait tous les gestes de la comptine, sans les mots.' },
    { id: 'obs_M3', childId: 'chd_3MK8', date: '2026-10-23', comp: 'TK-PS-MTH-QTY-03', sessionId: null, kind: 'spontaneous', concept: 'demonstrated', comprehension: 'gist', production: 'mixed', help: 'independent', scope: 'home', note: 'Au repas : a montré trois doigts pour trois assiettes, a dit « three… trois ».' },
    // Correction (new immutable record) of obs_M3: three plates but help was given; obs_M3 stays in the history, labelled.
    { id: 'obs_M4', childId: 'chd_3MK8', date: '2026-10-24', comp: 'TK-PS-MTH-QTY-03', sessionId: null, kind: 'spontaneous', concept: 'developing', comprehension: 'gist', production: 'mixed', help: 'prompted', scope: 'home', supersedes: 'obs_M3', note: 'Correction : le 23, je l’avais aidée à compter les assiettes.' },
    { id: 'obs_N1', childId: 'chd_9PX2', date: '2026-10-22', comp: 'TK-PS-MTH-MOT-02', sessionId: 'ses_N1', kind: 'lesson', concept: 'developing', comprehension: 'gist', production: 'nonverbal', help: 'modelled', scope: 'home', note: 'A continué la suite cuillère, bol après un modèle.' },
    { id: 'obs_N2', childId: 'chd_9PX2', date: '2026-10-24', comp: 'TK-PS-VIV-OBJ-03', sessionId: null, kind: 'spontaneous', concept: 'none', comprehension: 'understood', production: 'words', help: 'independent', scope: 'home', note: 'A dit « bol » au goûter.' },
    { id: 'obs_I1', childId: 'chd_5GT4', date: '2026-10-22', comp: 'TK-GS-LNG-PHM-02', sessionId: 'ses_I1', kind: 'lesson', concept: 'developing', comprehension: 'understood', production: 'words', help: 'independent', scope: 'home', note: 'A trouvé « chat, rat » toute seule.' },
    { id: 'obs_S1', childId: 'chd_7RB1', date: '2026-10-21', comp: 'TK-PS-VIV-OBJ-03', sessionId: 'ses_S1', kind: 'lesson', concept: 'developing', comprehension: 'model', production: 'nonverbal', help: 'prompted', scope: 'home', note: 'Montre la cuillère quand on la nomme.' }
  ];

  var invitations = [
    { id: 'inv_1', householdId: 'hh_A7Q2', email: 'tante.a@exemple.test', status: 'pending', sentAt: '2026-10-24', expiresAt: '2026-10-31', grants: [{ childId: 'chd_5GT4', permission: 'read' }] },
    { id: 'inv_2', householdId: 'hh_A7Q2', email: 'voisin.a@exemple.test', status: 'revoked', sentAt: '2026-10-20', revokedAt: '2026-10-22', grants: [] },
    { id: 'inv_3', householdId: 'hh_A7Q2', email: 'oncle.a@exemple.test', status: 'expired', sentAt: '2026-10-12', expiresAt: '2026-10-19', grants: [{ childId: 'chd_3MK8', permission: 'read' }] },
    // Earlier links sent to the same intended invitee, used to review the expired and cancelled cases.
    { id: 'inv_4', householdId: 'hh_A7Q2', email: 'tante.a@exemple.test', status: 'expired', sentAt: '2026-10-10', expiresAt: '2026-10-17', grants: [{ childId: 'chd_5GT4', permission: 'read' }] },
    { id: 'inv_5', householdId: 'hh_A7Q2', email: 'tante.a@exemple.test', status: 'revoked', sentAt: '2026-10-21', revokedAt: '2026-10-22', grants: [{ childId: 'chd_5GT4', permission: 'record' }] }
  ];

  // Sign-in sessions OWNED by each adult (labels are coarse, from the user agent).
  // An adult without listed sessions sees only the current one (synthesised).
  var devices = [
    { id: 'dev_1', userId: 'usr_A01', label: 'Safari · iPhone (écran d’accueil)', lastActive: '2026-10-26', approxPlace: 'Kinshasa (approx.)', current: true },
    { id: 'dev_2', userId: 'usr_A01', label: 'Chrome · ordinateur Windows', lastActive: '2026-10-24', approxPlace: 'Kinshasa (approx.)', current: false },
    { id: 'dev_3', userId: 'usr_A01', label: 'Chrome · tablette Android', lastActive: '2026-10-19', approxPlace: 'Inconnu', current: false },
    { id: 'dev_4', userId: 'usr_A02', label: 'Chrome · téléphone Android', lastActive: '2026-10-26', approxPlace: 'Kinshasa (approx.)', current: true }
  ];

  /* ------------------------------------------- platform population (admin) */
  function rng(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; var t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  var r = rng(20261026);
  var ALPH = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
  function pid(prefix) { var s = ''; for (var i = 0; i < 4; i++) s += ALPH[Math.floor(r() * ALPH.length)]; return prefix + s; }
  function addDays(iso, n) { var d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  // ISO weeks of the fictional launch period (Monday starts). Week 44 (from 26 Oct) is in progress, unpublished.
  var LAST_DAY = '2026-10-25';
  var WEEKS = [];
  for (var w = 0; w < 8; w++) WEEKS.push({ key: '2026-S' + (36 + w), start: addDays('2026-08-31', w * 7), end: addDays('2026-08-31', w * 7 + 6) });
  // Calendar months (Africa/Kinshasa). October is month-to-date and PROVISIONAL.
  var MONTHS = [{ key: '2026-09', start: '2026-09-01', end: '2026-09-30', partial: false }, { key: '2026-10', start: '2026-10-01', end: LAST_DAY, partial: true }];

  var LAST_ACTIVE = { usr_A01: '2026-10-26', usr_A02: '2026-10-26', usr_N01: '2026-10-26' };
  var users = adults.map(function (a) {
    var hh = memberships.filter(function (m) { return m.userId === a.id && m.status === 'active'; });
    // Accessible child profiles = children of households the adult owns, plus
    // children explicitly granted as caregiver; distinct, non-deleted. Count only.
    var ids = {};
    children.forEach(function (c) {
      if (c.deletedAt) return;
      hh.forEach(function (m) {
        if (m.householdId !== c.householdId) return;
        if (m.role === 'owner') ids[c.id] = true;
        else if (grants.some(function (g) { return g.membershipId === m.id && g.childId === c.id && !g.revokedAt; })) ids[c.id] = true;
      });
    });
    var last = LAST_ACTIVE[a.id] || '2026-10-25';
    if (last < a.createdAt) last = a.createdAt;
    return { id: a.id, email: a.email, createdAt: a.createdAt, origin: a.origin, status: a.status, verified: a.verified, roles: a.globalRoles, mfa: a.mfa, households: hh.length, children: Object.keys(ids).length, lastActive: last, named: true };
  });
  var platformHouseholds = households.map(function (h) {
    return { id: h.id, ownerId: h.ownerId, createdAt: h.createdAt, adults: memberships.filter(function (m) { return m.householdId === h.id; }).length, children: children.filter(function (c) { return c.householdId === h.id && !c.archivedAt; }).length, archivedChildren: children.filter(function (c) { return c.householdId === h.id && c.archivedAt; }).length, status: 'active' };
  });
  var platformChildren = [];
  for (var i = 1; i <= 121; i++) {
    var created = addDays('2026-09-01', Math.floor(r() * 55));
    var verified = r() < 0.86;
    var status = 'active';
    if (i % 41 === 0) status = 'suspended';
    if (i % 53 === 0) status = 'deletion_requested';
    var u = { id: pid('usr_'), email: 'parent.' + ('00' + i).slice(-3) + '@exemple.test', createdAt: created, origin: 'public_signup', status: status, verified: verified, roles: [], mfa: r() < 0.12, households: 0, children: 0, lastActive: verified ? addDays(created, Math.floor(r() * Math.max(1, (Date.parse('2026-10-26') - Date.parse(created)) / 864e5))) : null, named: false };
    if (verified && r() < 0.84) {
      u.households = 1;
      var nk = 1 + (r() < 0.45 ? 1 : 0) + (r() < 0.12 ? 1 : 0);
      var h = { id: pid('hh_'), ownerId: u.id, createdAt: addDays(created, Math.floor(r() * 3)), adults: 1 + (r() < 0.18 ? 1 : 0), children: nk, archivedChildren: r() < 0.04 ? 1 : 0, status: status === 'suspended' ? 'owner_suspended' : status === 'deletion_requested' ? 'deletion_scheduled' : 'active' };
      if (h.createdAt > '2026-10-25') h.createdAt = '2026-10-25';
      platformHouseholds.push(h);
      u.children = nk;
      for (var k = 0; k < nk; k++) {
        var lvl = r() < 0.58 ? 'PS' : 'GS';
        // Daily fictional activity: actual local dates (weekdays) from the
        // household's creation to the last complete day (25 Oct); 'done' when
        // the session that day was completed, 'partial' otherwise.
        var pAct = 0.25 + r() * 0.6, days = {};
        for (var d = h.createdAt; d <= LAST_DAY; d = addDays(d, 1)) {
          var wd = new Date(d + 'T12:00:00Z').getUTCDay();
          if (wd === 0 || wd === 6) continue;
          if (r() < pAct) days[d] = r() < 0.8 ? 'done' : 'partial';
        }
        platformChildren.push({ householdId: h.id, level: lvl, startMonth: h.createdAt.slice(0, 7), days: days });
      }
    }
    users.push(u);
  }
  users.sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.email < b.email ? -1 : 1; });

  /* Pre-aggregated, household-distinct learning cells (the shape a server-side
     aggregate job would publish). Raw rows never leave the server. Every grain
     derives from the same actual local dates. */
  function cellsFor(periods, filter) {
    return periods.map(function (pr) {
      return { key: pr.key, cells: ['PS', 'GS'].map(function (lv) {
        var hh = {}, days = 0, sessions = 0;
        platformChildren.forEach(function (c) {
          if (c.level !== lv || (filter && !filter(c))) return;
          Object.keys(c.days).forEach(function (d) {
            if (d < pr.start || d > pr.end) return;
            hh[c.householdId] = true; days++;
            if (c.days[d] === 'done') sessions++;
          });
        });
        return { key: lv, value: { days: days, sessions: sessions }, households: Object.keys(hh).length };
      }) };
    });
  }
  function weeklyCells(filter) { return cellsFor(WEEKS, filter); }
  function monthlyCells(filter) { return cellsFor(MONTHS, filter); }
  // Week ∩ month slices of weeks that straddle a month boundary.
  function atoms(filter) {
    var out = [];
    WEEKS.forEach(function (wk) {
      MONTHS.forEach(function (mo) {
        var a = wk.start > mo.start ? wk.start : mo.start, b = wk.end < mo.end ? wk.end : mo.end;
        if (a > b || (wk.start >= mo.start && wk.end <= mo.end)) return;
        cellsFor([{ key: wk.key + '∩' + mo.key, start: a, end: b }], filter)[0].cells.forEach(function (c) {
          out.push({ week: wk.key, month: mo.key, level: c.key, households: c.households, from: a, to: b });
        });
      });
    });
    return out;
  }

  // Row-level fictional facts the server-side release job would read (never
  // sent to a browser in production): one record per child × actual date.
  var records = [];
  platformChildren.forEach(function (c) {
    Object.keys(c.days).forEach(function (d) { records.push({ hh: c.householdId, level: c.level, cohort: c.startMonth, date: d, v: { days: 1, sessions: c.days[d] === 'done' ? 1 : 0 } }); });
  });
  // Immutable release metadata: cutoff = end of the last complete ISO week.
  var RELEASE = { id: 'rel-2026-S43-v1', cutoff: '2026-10-25 23:59:59 (Africa/Kinshasa)', builtFrom: 'enregistrements ingérés avant le 26 oct. 2026 00:00 (Kinshasa)' };

  var audit = [
    ['2026-10-26 08:14', 'usr_SA1', 'superadmin', 'auth.mfa.challenge', 'usr_SA1', 'succès', 'Connexion administrateur', 'security'],
    ['2026-10-26 08:02', 'usr_SA2', 'superadmin', 'auth.mfa.challenge', 'usr_SA2', 'échec', '3 codes refusés, verrouillage 15 min', 'failure'],
    ['2026-10-25 21:40', 'system', 'système', 'auth.rate_limit.triggered', 'ip:41.243.x.x/24', 'refusé', '20 tentatives de connexion en 5 min', 'failure'],
    ['2026-10-25 19:12', 'usr_SA1', 'superadmin', 'account.suspend', pseudo(41), 'succès', 'Signalement d’abus confirmé (ticket SUP-118)', 'suspension'],
    ['2026-10-25 19:11', 'usr_SA1', 'superadmin', 'auth.recent_auth', 'usr_SA1', 'succès', 'Ré-authentification pour opération sensible', 'privileged'],
    ['2026-10-25 11:03', 'usr_SA2', 'superadmin', 'session.revoke_all', pseudo(17), 'succès', 'Demande du titulaire : téléphone perdu', 'session'],
    ['2026-10-24 16:20', 'usr_SA1', 'superadmin', 'config.update', 'config:registration', 'succès', 'Inscriptions rouvertes après maintenance (v6 → v7)', 'config'],
    ['2026-10-24 16:18', 'usr_SA2', 'superadmin', 'config.update', 'config:registration', 'conflit', 'Version périmée (v6) : modification refusée', 'config'],
    ['2026-10-24 10:05', 'usr_PO1', 'editorial_owner', 'curriculum.acceptance.recorded', 'pkg:2026-09-r2', 'succès', 'Acceptation du responsable liée à la révision présentée (simulation)', 'publication'],
    ['2026-10-23 18:44', 'usr_SA1', 'superadmin', 'role.pedagogical.grant', 'usr_PA1', 'succès', 'Arrivée de l’administratrice pédagogique (validé par le responsable)', 'role'],
    ['2026-10-23 18:40', 'usr_SA2', 'superadmin', 'role.superadmin.revoke', 'usr_SA2', 'refusé', 'Auto-rétrogradation interdite', 'role'],
    ['2026-10-22 09:30', 'usr_SA1', 'superadmin', 'account.reactivate', pseudo(82), 'succès', 'Vérification d’identité terminée (ticket SUP-104)', 'suspension'],
    ['2026-10-22 07:55', 'system', 'système', 'ops.error_rate.alert', 'service:web', 'alerte', 'Taux 5xx > 1 % pendant 10 min', 'ops'],
    ['2026-10-21 14:10', 'usr_PA1', 'pedagogical_admin', 'admin.access.denied', 'route:/admin/utilisateurs', 'refusé', 'Rôle Superadmin requis', 'failure'],
    ['2026-10-21 12:00', 'system', 'système', 'privacy.export.ready', pseudo(23), 'succès', 'Export de données personnelles prêt (expire sous 7 jours)', 'privileged'],
    ['2026-10-20 09:12', 'usr_SA1', 'superadmin', 'privacy.deletion.scheduled', pseudo(53), 'succès', 'Demande du titulaire, délai de rétractation 7 jours', 'privileged'],
    ['2026-10-19 20:31', 'system', 'système', 'auth.reset.requested', pseudo(66), 'succès', 'Lien de réinitialisation demandé (jeton jamais journalisé)', 'security'],
    ['2026-10-18 08:00', 'system', 'système', 'ops.backup.verified', 'db:teka', 'succès', 'Sauvegarde chiffrée vérifiée (simulation)', 'ops']
  ].map(function (a, i) { return { id: 'aud_' + (900 - i), at: a[0], actor: a[1], actorRole: a[2], action: a[3], target: a[4], outcome: a[5], reason: a[6], category: a[7] }; });
  function pseudo(n) { return users.filter(function (u) { return !u.named; })[n % 100] ? users.filter(function (u) { return !u.named; })[n % 100].id : 'usr_XXXX'; }

  var config = {
    version: 7, updatedAt: '2026-10-24 16:20', updatedBy: 'usr_SA1',
    academicYears: [{ id: '2026-2027', label: '2026-2027', active: true, from: '2026-09-01', to: '2027-07-02' }, { id: '2027-2028', label: '2027-2028', active: false, note: 'Calendrier non vérifié : ne peut pas être activé' }],
    levels: [{ id: 'PS', label: 'Petite Section', enabled: true }, { id: 'GS', label: 'Grande Section', enabled: true }, { id: 'MS', label: 'Moyenne Section', enabled: false, locked: 'Hors périmètre actuel (phase future)' }],
    registration: 'open',
    publicNotice: '',
    features: [
      { id: 'caregiver_invites', label: 'Invitations d’aidants', on: true, why: 'Exigence du responsable du projet' },
      { id: 'aggregate_csv', label: 'Export CSV agrégé (Superadmin)', on: true, why: 'Statistiques autorisées uniquement' },
      { id: 'parent_totp', label: 'Double authentification facultative pour les parents', on: true, why: 'Recommandé, non imposé' },
      { id: 'passkeys', label: 'Clés d’accès (passkeys)', on: false, why: 'Après vérification de compatibilité en phase 3' },
      { id: 'social_login', label: 'Connexion Google / Apple', on: false, why: 'Amélioration future facultative' }
    ],
    emailTemplates: [
      { id: 'verify', label: 'Vérification de l’adresse', subject: 'Confirmez votre adresse e-mail Teka Edu', body: 'Bonjour,\n\nPour activer votre compte Teka Edu, confirmez votre adresse : {{lien_verification}}\nCe lien expire dans {{duree_validite}}.\n\nSi vous n’êtes pas à l’origine de cette demande, ignorez ce message.' },
      { id: 'reset', label: 'Réinitialisation du mot de passe', subject: 'Réinitialiser votre mot de passe Teka Edu', body: 'Bonjour,\n\nUne réinitialisation a été demandée. Choisissez un nouveau mot de passe : {{lien_reinitialisation}}\nCe lien expire dans {{duree_validite}} et ne sert qu’une fois.' },
      { id: 'invite', label: 'Invitation d’un aidant', subject: '{{nom_foyer}} vous invite sur Teka Edu', body: 'Bonjour,\n\nVous êtes invité·e à rejoindre un foyer sur Teka Edu avec votre propre compte : {{lien_invitation}}\nL’invitation expire le {{date_expiration}}.' }
    ],
    adminPolicy: { mfaRequired: true, recentAuthMinutes: 10, adminSessionHours: 8, adminIdleMinutes: 30, impersonation: false }
  };

  var packages = [
    { month: '2026-09', label: 'septembre 2026', state: 'ready_for_owner', revision: 2, slots: { PS: 22, GS: 22 } },
    { month: '2026-10', label: 'octobre 2026', state: 'not_started', revision: 0, slots: { PS: 22, GS: 22 } },
    { month: '2026-11', label: 'novembre 2026', state: 'not_started', revision: 0, slots: { PS: 21, GS: 21 } }
  ];

  return {
    TODAY: TODAY, adults: adults, households: households, memberships: memberships, grants: grants,
    children: children, enrollments: enrollments, sessions: sessions, events: events, dayBindings: dayBindings,
    observations: observations, invitations: invitations, devices: devices,
    platform: { users: users, households: platformHouseholds, children: platformChildren, weeks: WEEKS, months: MONTHS, weeklyCells: weeklyCells, monthlyCells: monthlyCells, atoms: atoms, records: records, release: RELEASE, lastDay: LAST_DAY },
    audit: audit, config: config, packages: packages
  };
})();
