/* Teka Edu · Phase 2B shared prototype core: fictional demo state, review
   scenarios, hash router, dialogs, re-authentication simulation, labels.
   Storage: ONE namespaced sessionStorage key (STORE_KEY) holding fictional demo
   state only. No localStorage, no legacy key is read or cleared, no network
   call, no service worker, no password or token is ever kept. */
(function () {
  'use strict';
  var STORE_KEY = 'teka-proto-phase2b:v1';
  var F = window.TEKA_FIX;
  var M = window.TekaModel;
  var P = window.P2B = {};
  P.STORE_KEY = STORE_KEY;
  P.TODAY = F.TODAY;

  /* ------------------------------------------------------------ scenarios */
  P.SCENARIOS = {
    visitor: { label: 'Visiteur non connecté', userId: null, desc: 'Pages publiques, inscription, connexion.' },
    parentA: { label: 'Parent A · propriétaire du foyer A', userId: 'usr_A01', mfa: false, desc: '3 enfants actifs (Mila PS, Noé PS, Imani GS) + 1 profil archivé.' },
    caregiverA: { label: 'Aidant·e A · accès à Noé uniquement', userId: 'usr_A02', mfa: false, desc: 'Aidant dans le foyer A (Noé seulement, saisie autorisée) et propriétaire du foyer C (vide).' },
    parentB: { label: 'Parent B · propriétaire du foyer B', userId: 'usr_B01', mfa: false, desc: 'Un enfant PS (Sami). Sert aux scénarios d’isolement.' },
    newParent: { label: 'Nouveau parent · sans foyer', userId: 'usr_N01', mfa: false, desc: 'Adresse vérifiée, aucun foyer : parcours de création du foyer.' },
    superadmin: { label: 'Superadmin 1 · MFA vérifiée', userId: 'usr_SA1', mfa: true, desc: 'Administration de la plateforme ; aucun accès aux dossiers des enfants.' },
    superadminNoMfa: { label: 'Superadmin 1 · sans second facteur', userId: 'usr_SA1', mfa: false, desc: 'Montre le refus « MFA requise ».' },
    pedagogue: { label: 'Administratrice pédagogique 1', userId: 'usr_PA1', mfa: true, desc: 'Édition pédagogique ; aucune capacité d’acceptation finale ; aucun accès famille.' },
    editorialOwner: { label: 'Responsable éditorial du projet', userId: 'usr_PO1', mfa: true, desc: 'Capacité d’acceptation finale des paquets mensuels (distincte d’un propriétaire de foyer).' },
    invitee: { label: 'Tante A · invitée, adresse vérifiée', userId: 'usr_T01', mfa: false, desc: 'Adresse invitée par le foyer A (Imani, lecture seule) ; pas encore membre.' },
    inviteeUnverified: { label: 'Tante A · adresse non vérifiée', userId: 'usr_T01', mfa: false, verified: false, desc: 'Même compte avant la vérification de l’adresse : l’invitation reste générique.' }
  };

  /* ---------------------------------------------------------------- state */
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function fresh() {
    return {
      v: 1, scenario: 'parentA', activeHousehold: null,
      db: clone({ children: F.children, enrollments: F.enrollments, sessions: F.sessions, events: F.events, dayBindings: F.dayBindings, observations: F.observations, invitations: F.invitations, grants: F.grants, memberships: F.memberships, households: F.households, devices: F.devices }),
      userOverrides: {}, config: clone(F.config), packages: clone(F.packages), auditExtra: [], idem: {}, flags: {}
    };
  }
  var state;
  try { state = JSON.parse(sessionStorage.getItem(STORE_KEY) || 'null'); } catch (e) { state = null; }
  if (!state || state.v !== 1) state = fresh();
  P.state = state;
  P.save = function () { try { sessionStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* private mode: state stays in memory */ } };
  P.reset = function (scenario) {
    var s = fresh();
    if (scenario) s.scenario = scenario;
    Object.keys(state).forEach(function (k) { delete state[k]; });
    Object.keys(s).forEach(function (k) { state[k] = s[k]; });
    P.memory = {};
    P.save();
  };
  // Changing the actor (login, logout, review scenario) drops every in-memory
  // value and any transient announcement that might name a child.
  P.clearTransient = function () {
    P.memory = {};
    var st = document.getElementById('status');
    if (st) st.textContent = '';
  };
  P.setScenario = function (id) {
    state.scenario = id; state.activeHousehold = null; P.clearTransient(); P.save();
  };
  // In-memory only (cleared on reload, logout and household switch).
  P.memory = {};

  /* ---------------------------------------------------------------- actor */
  P.adult = function (id) { return F.adults.filter(function (a) { return a.id === id; })[0]; };
  P.actor = function () {
    var sc = P.SCENARIOS[state.scenario] || P.SCENARIOS.visitor;
    if (!sc.userId) return null;
    var a = P.adult(sc.userId);
    var ov = state.userOverrides[a.id] || {};
    return {
      userId: a.id, email: a.email, label: a.label, verified: sc.verified === false ? false : a.verified, status: ov.status || a.status,
      globalRoles: a.globalRoles, session: { valid: true, mfa: !!sc.mfa, recentAuthAt: P.memory.recentAuthAt || null, recentAuthMfa: !!P.memory.recentAuthMfa }
    };
  };
  P.ctx = function () {
    var supers = F.adults.filter(function (a) { return a.globalRoles.indexOf('superadmin') >= 0; }).map(function (a) {
      var ov = state.userOverrides[a.id] || {};
      return { id: a.id, status: ov.status || a.status, verified: a.verified, mfaEnrolled: a.mfa, roleRevoked: !!ov.roleRevoked };
    });
    return { db: { children: state.db.children, memberships: state.db.memberships, grants: state.db.grants, superadmins: supers }, now: Date.now() };
  };
  P.can = function (action, resource) { return M.can(P.actor(), action, resource, P.ctx()); };
  P.myMemberships = function () {
    var a = P.actor();
    if (!a) return [];
    return state.db.memberships.filter(function (m) { return m.userId === a.userId && m.status === 'active'; });
  };
  P.household = function (id) { return state.db.households.filter(function (h) { return h.id === id; })[0]; };
  P.child = function (id) { return state.db.children.filter(function (c) { return c.id === id; })[0]; };
  P.enrollment = function (childId) {
    return state.db.enrollments.filter(function (e) { return e.childId === childId && e.status === 'active'; })[0];
  };
  // Children this actor may read in a household (server rule, not a client filter).
  P.visibleChildren = function (householdId, includeArchived) {
    return state.db.children.filter(function (c) {
      return c.householdId === householdId && !c.deletedAt && (includeArchived || !c.archivedAt) && P.can('child:read', { childId: c.id }).allow;
    });
  };

  P.audit = function (action, target, outcome, reason, category) {
    var a = P.actor();
    // Fictional demo date + the current time of day formatted in Africa/Kinshasa.
    var hm = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Kinshasa', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
    state.auditExtra.unshift({ id: 'aud_sim_' + (state.auditExtra.length + 1), at: P.TODAY + ' ' + hm, actor: a ? a.userId : 'anonyme', actorRole: a ? (a.globalRoles[0] || 'parent') : '-', action: action, target: target, outcome: outcome, reason: reason, category: category, simulated: true });
    P.save();
  };

  /* ------------------------------------------------------------ utilities */
  P.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  };
  // French typography: thin no-break spaces before ? ! ; : and inside « ».
  P.fr = function (s) {
    return P.esc(s).replace(/ ([?!;:»])/g, ' $1').replace(/« /g, '« ').replace(/'/g, '’').replace(/&#39;/g, '’');
  };
  P.icon = function (n, cls) { return window.tekaIcon(n, cls); };
  var MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  var DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  P.dateFr = function (iso, withDay) {
    if (!iso) return '—';
    var d = new Date(iso.slice(0, 10) + 'T12:00:00Z');
    var s = d.getUTCDate() + (d.getUTCDate() === 1 ? 'er' : '') + ' ' + MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear();
    return withDay ? DAYS[d.getUTCDay()] + ' ' + s : s;
  };
  P.dateShort = function (iso) {
    if (!iso) return '—';
    var d = new Date(iso.slice(0, 10) + 'T12:00:00Z');
    return d.getUTCDate() + ' ' + ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'][d.getUTCMonth()];
  };
  P.monthFr = function (ym) { var p = ym.split('-'); return MONTHS[+p[1] - 1] + ' ' + p[0]; };
  P.levelTag = function (lv) {
    return '<span class="tag ' + (lv === 'GS' ? 'tag-ochre' : '') + '"><span class="lvl-mark ' + (lv === 'GS' ? 'lvl-gs' : 'lvl-ps') + '" aria-hidden="true"></span>' + (lv === 'GS' ? 'Grande Section' : 'Petite Section') + '</span>';
  };
  P.lessons = function () { return window.TEKA_DATA.demo.lessons; };
  P.record = function (id) {
    var p = window.TEKA_DATA.programme;
    if (!p) return null;
    if (!P._rec) { P._rec = {}; p.records.forEach(function (r) { P._rec[r.id] = r; }); }
    return P._rec[id] || null;
  };
  P.scaleLabel = function (dim, v) {
    var s = window.TEKA_DATA.demo.scales[dim] || [];
    var hit = s.filter(function (x) { return x[0] === v; })[0];
    return hit ? hit[1] : '—';
  };

  /* ------------------------------------------------------------- announce */
  P.announce = function (msg) {
    var s = document.getElementById('status');
    if (!s) return;
    s.textContent = '';
    setTimeout(function () { s.textContent = msg; }, 30);
  };

  /* ---------------------------------------------------------------- strip */
  P.strip = function (shell) {
    return '<a class="skip-link" href="#main">Aller au contenu</a><div class="proto-strip p2b-strip" role="note" aria-label="Avertissement de prototype">' +
      '<span><span class="dot" aria-hidden="true"></span><strong>Prototype</strong> · <span class="strip-long">données fictives · </span><span class="strip-short">fictif · </span>aucune authentification, aucun e-mail ni serveur réels</span>' +
      '<span class="strip-scn">Scénario : <span class="strip-long">' + P.esc((P.SCENARIOS[state.scenario] || {}).label || '—') + '</span><span class="strip-short">' + P.esc(((P.SCENARIOS[state.scenario] || {}).label || '—').split(' · ')[0]) + '</span></span>' +
      '<a href="' + (shell === 'hub' ? '#scenarios' : '../index.html') + '">Revue Phase 2B</a></div>';
  };
  // Generic denial annotation: the static prototype implements no backend check.
  P.serverNote = function (status, code) {
    return '<p class="code small muted">Réponse simulée : ' + P.esc(status + ' ' + code) + '. Exigence de production : le serveur devra refuser cette requête lui-même, sur chaque route et chaque appel d’API, sans renvoyer de données ; masquer un lien ne protège rien. Ce prototype statique ne fait aucun contrôle réel et charge toutes ses données fictives dans le navigateur.</p>';
  };
  P.simNote = function (text) {
    return '<p class="sim-note">' + P.icon('info') + '<span><strong>Simulation.</strong> ' + text + '</span></p>';
  };

  /* --------------------------------------------------------------- dialog */
  var opener = null;
  P.openDialog = function (html, opts) {
    opts = opts || {};
    var d = document.getElementById('dialog');
    opener = document.activeElement;
    // Each opening gets a sequence number so a close event queued by a dialog
    // that was just replaced (e.g. re-authentication -> confirmation) is ignored.
    d.dataset.seq = String((+d.dataset.seq || 0) + 1);
    d.className = 'dialog ' + (opts.className || '');
    d.innerHTML = '<div class="dialog-body" role="document">' + html + '</div>';
    d.setAttribute('aria-labelledby', 'dlg-title');
    if (!d.open) d.showModal();
    var first = d.querySelector('[autofocus]') || d.querySelector('h2');
    if (first) { if (first.tagName === 'H2') first.setAttribute('tabindex', '-1'); first.focus({ preventScroll: true }); }
    d.scrollTop = 0; // long content (e.g. legal notices) opens at its heading, not at the bottom
    if (opts.onOpen) opts.onOpen(d);
    return d;
  };
  P.closeDialog = function () {
    var d = document.getElementById('dialog');
    d.querySelectorAll('input[type=password], input[data-secret]').forEach(function (i) { i.value = ''; });
    d.dataset.closedSeq = d.dataset.seq; // the close event that follows belongs to THIS opening
    if (d.open) d.close();
    d.innerHTML = '';
    if (opener && document.contains(opener)) opener.focus();
    opener = null;
  };
  document.addEventListener('DOMContentLoaded', function () {
    var d = document.getElementById('dialog');
    if (!d) return;
    d.addEventListener('cancel', function () { d.dataset.closedSeq = d.dataset.seq; });
    d.addEventListener('close', function () {
      d.querySelectorAll('input[type=password], input[data-secret]').forEach(function (i) { i.value = ''; });
    });
    d.addEventListener('click', function (e) {
      if (e.target.closest('[data-close]')) { e.preventDefault(); P.closeDialog(); }
      else if (e.target.closest('[data-close-nav]')) { P.closeDialog(); }
    });
  });

  /* Confirmation dialog with optional reason and typed confirmation. */
  P.confirm = function (o) {
    return new Promise(function (resolve) {
      var html = '<h2 id="dlg-title">' + P.fr(o.title) + '</h2>' + (o.body || '') +
        '<form class="stack" id="dlg-form" novalidate>' +
        '<div id="dlg-errors"></div>' +
        (o.reason ? '<div class="field"><label for="dlg-reason">Motif (obligatoire, journalisé)</label><span class="hint" id="dlg-reason-hint">Visible dans le journal d’audit. N’y mettez aucune donnée d’enfant.</span><textarea class="textarea" id="dlg-reason" aria-describedby="dlg-reason-hint" maxlength="300"></textarea></div>' : '') +
        (o.typed ? '<div class="field"><label for="dlg-typed">Pour confirmer, saisissez « ' + P.esc(o.typed) + ' »</label><input class="input" id="dlg-typed" autocomplete="off" spellcheck="false"></div>' : '') +
        '<div class="dialog-actions"><button type="button" class="btn btn-secondary" data-close>Annuler</button>' +
        '<button type="submit" class="btn ' + (o.danger ? 'btn-danger-solid' : 'btn-primary') + '">' + P.fr(o.confirmLabel || 'Confirmer') + '</button></div></form>';
      var d = P.openDialog(html, { className: o.danger ? 'is-danger' : '' });
      var done = false, my = d.dataset.seq;
      d.addEventListener('close', function onClose() { if (d.dataset.closedSeq !== my) return; d.removeEventListener('close', onClose); if (!done) resolve(null); });
      d.querySelector('#dlg-form').addEventListener('submit', function (e) {
        e.preventDefault();
        var errs = [];
        var reason = o.reason ? d.querySelector('#dlg-reason').value.trim() : '';
        if (o.reason && !reason) errs.push(['dlg-reason', 'Indiquez un motif.']);
        if (o.typed && d.querySelector('#dlg-typed').value.trim() !== o.typed) errs.push(['dlg-typed', 'Le texte de confirmation ne correspond pas.']);
        if (errs.length) { P.showErrors(d.querySelector('#dlg-errors'), errs, 'dlg'); return; }
        done = true;
        P.closeDialog();
        resolve({ reason: reason });
      });
    });
  };

  /* Recent re-authentication (simulation). Password and code are checked for
     presence/format only, then cleared; they are never stored or sent. */
  P.requireRecentAuth = function (opts) {
    opts = opts || {};
    var a = P.actor();
    // Staff are inferred from the current actor, never from the calling screen:
    // any privileged account must give its second factor at step-up.
    var staff = !!(a && a.globalRoles && a.globalRoles.length);
    if (staff) opts.admin = true;
    // A recent proof is reused only if it is fresh AND, for staff, included the
    // second factor (same rule as M.isRecent); callers cannot weaken it.
    if (a && M.isRecent(a, Date.now())) return Promise.resolve(true);
    return new Promise(function (resolve) {
      var html = '<h2 id="dlg-title">Confirmez votre identité</h2>' +
        '<p>Cette opération est sensible. Une confirmation récente (moins de 10 minutes) est exigée.</p>' +
        P.simNote('Aucun mot de passe ni code n’est vérifié, conservé ou envoyé. Le champ est vidé dès la validation.') +
        '<form class="stack" id="ra-form" novalidate><div id="ra-errors"></div>' +
        '<div class="field"><label for="ra-pw">Mot de passe</label><input class="input" id="ra-pw" type="password" autocomplete="current-password" data-secret></div>' +
        (opts.admin ? '<div class="field"><label for="ra-code">Code de l’application d’authentification (6 chiffres)</label><span class="hint" id="ra-code-hint">Ou utilisez une clé d’accès (passkey) quand elle sera prise en charge.</span><input class="input" id="ra-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" aria-describedby="ra-code-hint" data-secret></div>' : '') +
        '<div class="dialog-actions"><button type="button" class="btn btn-secondary" data-close>Annuler</button><button type="submit" class="btn btn-primary">Confirmer (simulation)</button></div></form>';
      var d = P.openDialog(html);
      var ok = false, my = d.dataset.seq;
      d.addEventListener('close', function onClose() { if (d.dataset.closedSeq !== my) return; d.removeEventListener('close', onClose); if (!ok) resolve(false); });
      d.querySelector('#ra-form').addEventListener('submit', function (e) {
        e.preventDefault();
        var pw = d.querySelector('#ra-pw');
        var code = d.querySelector('#ra-code');
        var errs = [];
        if (!pw.value) errs.push(['ra-pw', 'Saisissez votre mot de passe.']);
        if (code && !/^\d{6}$/.test(code.value)) errs.push(['ra-code', 'Saisissez les 6 chiffres du code.']);
        pw.value = ''; if (code) code.value = '';
        if (errs.length) { P.showErrors(d.querySelector('#ra-errors'), errs, 'ra'); return; }
        ok = true;
        P.memory.recentAuthAt = Date.now();
        P.memory.recentAuthMfa = !!code;
        P.audit('auth.recent_auth', a ? a.userId : '-', 'succès', 'Ré-authentification (simulation)', 'privileged');
        P.closeDialog();
        resolve(true);
      });
    });
  };

  /* Error summary (one per form), focused; fields get aria-invalid. */
  P.showErrors = function (box, errs, prefix) {
    var root = box.closest('form') || document;
    root.querySelectorAll('[aria-invalid]').forEach(function (el) { el.removeAttribute('aria-invalid'); });
    root.querySelectorAll('.field-error').forEach(function (el) { el.remove(); });
    if (!errs.length) { box.innerHTML = ''; return; }
    box.innerHTML = '<div class="error-summary" tabindex="-1" id="' + prefix + '-sum" role="alert"><h2>Vérifiez ' + (errs.length > 1 ? 'ces ' + errs.length + ' points' : 'ce point') + '</h2><ul>' +
      errs.map(function (e) { return '<li><a href="#' + e[0] + '">' + P.fr(e[1]) + '</a></li>'; }).join('') + '</ul></div>';
    errs.forEach(function (e) {
      var el = document.getElementById(e[0]);
      if (!el) return;
      el.setAttribute('aria-invalid', 'true');
      var msg = document.createElement('p');
      msg.className = 'field-error'; msg.id = e[0] + '-err';
      msg.innerHTML = P.icon('alert') + '<span>' + P.fr(e[1]) + '</span>';
      (el.closest('.choices') || el.closest('.choice') || el).insertAdjacentElement('afterend', msg);
      el.setAttribute('aria-describedby', ((el.getAttribute('aria-describedby') || '') + ' ' + msg.id).trim());
    });
    box.querySelectorAll('a').forEach(function (a) {
      a.addEventListener('click', function (ev) { ev.preventDefault(); var t = document.getElementById(a.getAttribute('href').slice(1)); if (t) t.focus(); });
    });
    box.firstChild.focus();
  };

  /* --------------------------------------------------------------- router */
  P.parseHash = function () {
    var h = location.hash.replace(/^#/, '') || '/';
    var q = {};
    var i = h.indexOf('?');
    if (i >= 0) { h.slice(i + 1).split('&').forEach(function (kv) { var p = kv.split('='); if (p[0]) q[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || ''); }); h = h.slice(0, i); }
    return { path: h, q: q, parts: h.split('/').filter(Boolean) };
  };
  // Initial load: leave focus at the top of the document (skip link first).
  // Later in-app route changes: move focus to the new page's h1.
  var firstRender = true;
  // Wide tables in a horizontal scroller become a named, focusable region so
  // keyboard users can scroll them (WCAG 2.1.1 / 1.4.10).
  P.enhanceTables = function () {
    document.querySelectorAll('.table-wrap').forEach(function (w) {
      var cap = w.querySelector('caption');
      if (w.scrollWidth > w.clientWidth + 1) {
        w.setAttribute('tabindex', '0'); w.setAttribute('role', 'region');
        w.setAttribute('aria-label', (cap ? cap.textContent : 'Tableau') + ' (défilement horizontal)');
        w.classList.add('is-scrollable');
      } else {
        w.removeAttribute('tabindex'); w.removeAttribute('role'); w.removeAttribute('aria-label'); w.classList.remove('is-scrollable');
      }
    });
  };
  window.addEventListener('resize', function () { P.enhanceTables(); });
  P.focusTitle = function () {
    P.enhanceTables();
    var h = document.querySelector('main h1');
    if (h) h.setAttribute('tabindex', '-1');
    if (firstRender) { firstRender = false; return; }
    if (h) h.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  };

  /* Accessible bar chart (SVG, role=img + text summary) with a data table. */
  P.barChart = function (o) {
    // o: { id, title, series: [{label, values:[number|null]}], categories:[...], unit }
    var W = 560, H = 190, padL = 36, padB = 30, padT = 12;
    var max = 1;
    o.series.forEach(function (s) { s.values.forEach(function (v) { if (v != null && v > max) max = v; }); });
    var n = o.categories.length, gs = o.series.length;
    var bw = (W - padL - 8) / n;
    var inner = Math.min(22, (bw - 8) / gs);
    var cols = ['var(--primary)', '#B68B45', '#7FA38C'];
    var bars = '';
    o.categories.forEach(function (c, i) {
      o.series.forEach(function (s, j) {
        var v = s.values[i];
        var x = padL + i * bw + (bw - inner * gs) / 2 + j * inner;
        if (v == null) {
          bars += '<rect x="' + x + '" y="' + (padT) + '" width="' + (inner - 2) + '" height="' + (H - padB - padT) + '" fill="url(#hatch-' + o.id + ')" opacity="0.9"/>';
        } else {
          var h = (H - padB - padT) * v / max;
          bars += '<rect x="' + x + '" y="' + (H - padB - h) + '" width="' + (inner - 2) + '" height="' + h + '" rx="2" fill="' + cols[j % cols.length] + '"/>';
        }
      });
      bars += '<text x="' + (padL + i * bw + bw / 2) + '" y="' + (H - 10) + '" text-anchor="middle" class="ch-ax">' + P.esc(o.short ? o.short[i] : c) + '</text>';
    });
    var grid = '';
    [0, 0.5, 1].forEach(function (f) {
      var y = H - padB - (H - padB - padT) * f;
      grid += '<line x1="' + padL + '" x2="' + W + '" y1="' + y + '" y2="' + y + '" class="ch-grid"/><text x="' + (padL - 6) + '" y="' + (y + 4) + '" text-anchor="end" class="ch-ax">' + Math.round(max * f) + '</text>';
    });
    var summary = o.summary || (o.title + ' : ' + o.series.map(function (s) {
      return s.label + ' ' + s.values.map(function (v, i) { return o.categories[i] + ' ' + (v == null ? 'masqué (confidentialité)' : v); }).join(', ');
    }).join(' ; '));
    var legend = '<ul class="ch-legend">' + o.series.map(function (s, j) { return '<li><i style="background:' + cols[j % cols.length] + '"></i>' + P.esc(s.label) + '</li>'; }).join('') +
      (o.series.some(function (s) { return s.values.some(function (v) { return v == null; }); }) ? '<li><i class="sw-hatch"></i>Masqué (confidentialité)</li>' : '') + '</ul>';
    var table = '<details class="disclosure ch-data"><summary>' + P.icon('table') + 'Voir les données (tableau)' + P.icon('down') + '</summary><div class="disclosure-body"><div class="table-wrap"><table class="data"><caption class="sr-only">' + P.esc(o.title) + '</caption><thead><tr><th scope="col">Période</th>' +
      o.series.map(function (s) { return '<th scope="col">' + P.esc(s.label) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      o.categories.map(function (c, i) { return '<tr><th scope="row">' + P.esc(c) + '</th>' + o.series.map(function (s) { var v = s.values[i]; return v == null ? '<td class="suppressed">masqué (confidentialité)</td>' : '<td>' + v + (o.unit || '') + '</td>'; }).join('') + '</tr>'; }).join('') +
      '</tbody></table></div></div></details>';
    return '<figure class="chart"><svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + P.esc(summary) + '" preserveAspectRatio="xMidYMid meet"><defs><pattern id="hatch-' + o.id + '" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#F4F2EC"/><line x1="0" y1="0" x2="0" y2="6" stroke="#9A958A" stroke-width="2"/></pattern></defs>' + grid + bars + '</svg>' + legend + table + '</figure>';
  };
})();
