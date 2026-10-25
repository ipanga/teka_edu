/* Teka Edu · Phase 2B Superadmin prototype (/admin). Static and fictional.
   Every decision below is a SIMULATION of a server-side rule from
   shared/model.js: nothing here authenticates, authorises or stores real data.
   The Superadmin manages adults, platform settings and aggregate statistics;
   it never sees children's names, observations or learning histories. */
(function () {
  'use strict';
  var P = window.P2B, M = window.TekaModel, F = window.TEKA_FIX;
  var esc = P.esc, fr = P.fr, ic = P.icon, S = P.state;
  var root = document.getElementById('app');
  var PL = F.platform;
  var W = PL.weeks;
  var LAST = W[W.length - 1];
  var PAGE = 20;
  var ROLE_FR = { superadmin: 'Superadmin', pedagogical_admin: 'Admin. pédagogique', editorial_owner: 'Responsable éditorial' };
  var STATUS = { active: ['pill-ok', 'Actif'], suspended: ['pill-danger', 'Suspendu'], deletion_requested: ['pill-warn', 'Suppression demandée'], unverified: ['pill-muted', 'Non vérifié'] };

  function go(h) { if (location.hash === h) render(); else location.hash = h; }
  function users() {
    return PL.users.map(function (u) {
      var ov = S.userOverrides[u.id] || {};
      var x = {}; Object.keys(u).forEach(function (k) { x[k] = u[k]; });
      if (ov.status) x.status = ov.status;
      if (ov.roles) x.roles = ov.roles;
      x.sessionsRevokedAt = ov.sessionsRevokedAt || null;
      x.version = ov.version || 1;
      return x;
    });
  }
  function user(id) { return users().filter(function (u) { return u.id === id; })[0]; }
  function inRange(d, a, b) { return d && d >= a && d <= b; }
  function qs(q) { var k = Object.keys(q).filter(function (x) { return q[x] !== '' && q[x] != null; }); return k.length ? '?' + k.map(function (x) { return encodeURIComponent(x) + '=' + encodeURIComponent(q[x]); }).join('&') : ''; }

  /* --------------------------------------------------- aggregate helpers */
  // ONE fixed, versioned release per metric (M.buildRelease): weekly tables for
  // all households and per start cohort, and the calendar-month table, masked
  // jointly and gated by the exact-subtraction audit. Dashboard, analytics and
  // CSV all read this same release; a 4- or 8-week range only slices it.
  // (Mirrors the proposed server job; in production rows never reach a browser.)
  var COHORTS = ['2026-09', '2026-10'];
  var REL = {};
  ['days', 'sessions'].forEach(function (metric) {
    REL[metric] = M.buildRelease({ id: PL.release.id, cutoff: PL.release.cutoff, k: M.K_HOUSEHOLDS, levels: ['PS', 'GS'], cohorts: COHORTS, weeks: W, months: PL.months, records: PL.records, metric: metric });
  });
  function learnTable(cohort, metric) { return cohort ? REL[metric].weekByCohort[cohort] : REL[metric].weekAll; }
  function releaseLine() {
    var g = REL.days.gate === 'pass' && REL.sessions.gate === 'pass';
    return '<p class="small muted release-line">' + ic('lock') + ' Publication <span class="mono">' + esc(PL.release.id) + '</span> · arrêtée au ' + esc(PL.release.cutoff) + ' · contrôle de recoupement : ' + (g ? 'réussi' : '<strong>bloqué (toutes les cellules masquées)</strong>') + ' · figée, jamais recalculée en place.</p>';
  }
  function totalHouseholds(filter, wi) {
    var hh = {}, wk = W[wi];
    PL.children.forEach(function (c) {
      if (filter && !filter(c)) return;
      if (Object.keys(c.days).some(function (d) { return d >= wk.start && d <= wk.end; })) hh[c.householdId] = true;
    });
    return Object.keys(hh).length;
  }
  // Calendar months, published together with ISO weeks: the cross-grain rule
  // hides a month cell if a week∩month slice derivable from it is small.
  function monthTable(metric) { return REL[metric].monthAll; }
  var RANGES = { w8: [0, 8, '8 dernières semaines complètes (S36–S43)'], w4: [4, 8, '4 dernières semaines complètes (S40–S43)'] };
  function childLevels() {
    var n = { PS: 0, GS: 0 }, arch = 0;
    PL.children.forEach(function (c) { n[c.level]++; });
    F.children.forEach(function (c) { var e = F.enrollments.filter(function (x) { return x.childId === c.id && x.status === 'active'; })[0]; if (c.archivedAt) arch++; else if (e) n[e.level]++; });
    PL.households.forEach(function (h) { arch += h.archivedChildren && !F.households.some(function (f) { return f.id === h.id; }) ? h.archivedChildren : 0; });
    return { PS: n.PS, GS: n.GS, archived: arch };
  }
  var OPS = { avail: [99.95, 99.9, 100, 99.71, 99.98, 100, 99.42, 99.92], err: [0.4, 0.3, 0.2, 1.1, 0.3, 0.2, 2.4, 0.5], p95: [410, 395, 402, 610, 388, 377, 840, 420] };

  /* ------------------------------------------------------------- shell */
  var NAV = [
    ['tableau', 'Tableau de bord', 'chart', '#/'],
    ['utilisateurs', 'Comptes adultes', 'users', '#/utilisateurs'],
    ['foyers', 'Foyers', 'home', '#/foyers'],
    ['analyses', 'Analyses agrégées', 'layers', '#/analyses'],
    ['securite', 'Sécurité et audit', 'shield', '#/securite'],
    ['configuration', 'Configuration', 'settings', '#/configuration']
  ];
  function shell(cur, body) {
    var a = P.actor();
    return P.strip() + '<div class="sa" id="sa">' +
      '<nav class="sa-nav" id="sa-nav" aria-label="Administration"><a class="sa-brand" href="#/"><svg class="brand-mark" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="15" fill="#FAF8F2"/><path d="M16 24v-8.5M16 15.5c0-4 2.8-6.5 7-6.5 0 4.2-2.8 6.5-7 6.5ZM16 18c0-3.2-2.3-5.2-6-5.2 0 3.4 2.3 5.2 6 5.2Z" fill="none" stroke="#18302A" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg><span><b>Teka Edu</b><small>Superadmin</small></span></a>' +
      '<div><p class="nav-label">Plateforme</p><ul>' + NAV.map(function (n) { return '<li><a href="' + n[3] + '"' + (cur === n[0] ? ' aria-current="page"' : '') + '>' + ic(n[2]) + fr(n[1]) + '</a></li>'; }).join('') + '</ul></div>' +
      '<div class="sa-nav-foot"><p>L’administration pédagogique est un espace séparé : <a href="../pedagogie/index.html">/pedagogie</a>. Aucun accès aux dossiers des enfants depuis cet espace.</p></div></nav>' +
      '<div class="sa-main"><header class="sa-top"><button class="btn btn-secondary btn-sm sa-menu-btn" type="button" data-act="menu" aria-expanded="false" aria-controls="sa-nav">' + ic('more') + 'Menu</button>' +
      '<div class="who"><span class="pill pill-ok">MFA vérifiée</span><span class="mono">' + esc(a.userId) + '</span><span class="small muted sa-email">' + esc(a.email) + '</span><span class="small muted sa-sess">Session admin : 8 h max, 30 min d’inactivité</span><button class="btn btn-quiet btn-sm" type="button" data-act="logout">' + ic('logout') + 'Déconnexion</button></div></header>' +
      '<main id="main" class="view">' + body + '</main></div></div>';
  }
  function gate() {
    var a = P.actor();
    var bare = function (inner) { return P.strip() + '<main id="main" class="view" style="max-width:760px">' + inner + '</main>'; };
    if (!a) return bare('<div class="denied"><span class="icon-wrap">' + ic('lock', 'icon-lg') + '</span><h1>Connexion administrateur requise</h1><p>Cet espace est réservé aux comptes Superadmin, avec un second facteur.</p>' + P.simNote('Aucune authentification réelle.') + '<div class="row"><button class="btn btn-primary" type="button" data-act="simLogin">Se connecter comme Superadmin 1 (simulation)</button><a class="btn btn-secondary" href="../index.html#scenarios">Choisir un scénario</a></div></div>');
    var d = M.can(a, 'admin:dashboard', {}, P.ctx());
    if (!d.allow && d.code === 'mfa_required') return bare('<div class="denied"><span class="icon-wrap">' + ic('key', 'icon-lg') + '</span><h1>Second facteur requis</h1><p>Votre compte a le rôle Superadmin, mais cette session n’a pas été validée avec un second facteur.</p>' + P.serverNote(403, 'mfa_required') + '<div class="row"><button class="btn btn-primary" type="button" data-act="mfaStep">Valider le second facteur</button></div></div>');
    if (!d.allow) return bare('<div class="denied" role="alert"><span class="icon-wrap">' + ic('ban', 'icon-lg') + '</span><h1>Accès refusé</h1><p>Ce compte n’a pas le rôle Superadmin.</p>' + P.serverNote(d.status, d.code) + '<div class="row">' + (a.globalRoles.indexOf('pedagogical_admin') >= 0 || a.globalRoles.indexOf('editorial_owner') >= 0 ? '<a class="btn btn-secondary" href="../pedagogie/index.html">Aller à l’administration pédagogique</a>' : '<a class="btn btn-secondary" href="../famille/index.html#/app/aujourdhui">Retour à l’espace famille</a>') + '</div></div>');
    return null;
  }
  function kpi(cls, lab, num, sub, def) {
    return '<div class="kpi ' + cls + '"><span class="k-lab">' + fr(lab) + '</span><span class="k-num">' + num + '</span>' + (sub ? '<span class="k-sub">' + fr(sub) + '</span>' : '') + '<details><summary>Définition</summary><p>' + fr(def) + '</p></details></div>';
  }
  function denyDialog(d) {
    P.openDialog('<h2 id="dlg-title">Action refusée</h2><p>' + fr({ self_demotion_forbidden: 'Vous ne pouvez pas retirer votre propre rôle Superadmin. Un autre Superadmin doit le faire.', last_superadmin: 'C’est le dernier Superadmin actif : son rôle ne peut pas être retiré. Provisionnez d’abord un autre Superadmin par la procédure contrôlée.', self_suspension_forbidden: 'Vous ne pouvez pas suspendre votre propre compte.', mfa_required: 'Un second facteur est requis dans cette session.' }[d.code] || d.reason) + '</p><p class="small muted">Réponse simulée : ' + d.status + ' ' + d.code + ' · tentative journalisée.</p><div class="dialog-actions"><button class="btn btn-primary" type="button" data-close>Fermer</button></div>');
  }
  /* Run a sensitive admin action: server check → recent auth → reason → apply + audit. */
  function adminAction(action, resource, o) {
    var d = P.can(action, resource);
    if (!d.allow && d.code !== 'recent_auth_required') { denyDialog(d); P.audit(o.auditCode || action, resource.targetUserId || '-', 'refusé', d.code, 'failure'); render(); return; }
    var proceed = function () {
      var d2 = P.can(action, resource);
      if (!d2.allow) { denyDialog(d2); return; }
      P.confirm({ title: o.title, body: o.body, reason: true, danger: o.danger, confirmLabel: o.confirm }).then(function (r) {
        if (!r) return;
        if (o.conflictFlag && S.flags[o.conflictFlag]) {
          S.flags[o.conflictFlag] = false; P.save();
          P.audit(o.auditCode, resource.targetUserId || '-', 'conflit', 'Version périmée', 'config');
          P.openDialog('<h2 id="dlg-title">Modification refusée : version périmée</h2><p>Ce compte a été modifié par un autre administrateur pendant votre action. Rien n’a été appliqué. Rechargez la fiche, vérifiez son état, puis recommencez si nécessaire.</p><p class="small muted">Réponse simulée : 409 version_conflict (If-Match périmé).</p><div class="dialog-actions"><button class="btn btn-primary" type="button" data-close>Recharger la fiche</button></div>');
          render(); return;
        }
        o.apply(r.reason);
        P.audit(o.auditCode, resource.targetUserId || o.target || '-', 'succès', r.reason, o.category);
        render(); P.announce(o.done);
      });
    };
    if (d.code === 'recent_auth_required') P.requireRecentAuth({ admin: true }).then(function (ok) { if (ok) proceed(); });
    else proceed();
  }

  /* -------------------------------------------------------- dashboard */
  function vDashboard() {
    var U = users();
    var parents = U.filter(function (u) { return !u.roles.length; });
    var newWeek = parents.filter(function (u) { return inRange(u.createdAt, LAST.start, LAST.end); }).length;
    var verified = parents.filter(function (u) { return u.verified; }).length;
    var act7 = parents.filter(function (u) { return inRange(u.lastActive, LAST.start, LAST.end); }).length;
    var act30 = parents.filter(function (u) { return inRange(u.lastActive, '2026-09-26', LAST.end); }).length;
    var hh = PL.households.length;
    var lv = childLevels();
    var days = learnTable(null, 'days'), ses = learnTable(null, 'sessions');
    var lastRow = days.rows[days.rows.length - 1], lastSes = ses.rows[ses.rows.length - 1];
    var sum = function (row) { return row.cells.some(function (c) { return c.suppressed; }) ? null : row.cells.reduce(function (a, c) { return a + c.value; }, 0); };
    var thh = totalHouseholds(null, W.length - 1);
    var secAlerts = F.audit.concat(S.auditExtra).filter(function (e) { return (e.category === 'failure' || e.category === 'ops') && e.at >= '2026-10-19'; }).length;
    // Historical registrations use the IMMUTABLE origin (public or invitation
    // sign-up), never the current role, so a later promotion cannot rewrite them.
    var signups = U.filter(function (u) { return u.origin === 'public_signup' || u.origin === 'invitation_signup'; });
    var regs = W.map(function (w) { return signups.filter(function (u) { return inRange(u.createdAt, w.start, w.end); }).length; });
    newWeek = regs[regs.length - 1];
    var body = '<div class="page-head"><p class="eyebrow">' + ic('calendar') + 'Dernière semaine complète : ' + esc(LAST.key) + ' (' + P.dateShort(LAST.start) + ' – ' + P.dateShort(LAST.end) + '), heure de Kinshasa</p><h1>Tableau de bord</h1>' +
      '<p class="lede">Indicateurs agrégés. Les données des enfants ne sont jamais affichées individuellement ; une cellule est masquée si elle vient de moins de ' + M.K_HOUSEHOLDS + ' foyers ou si elle permettrait d’en déduire une par soustraction.</p>' + releaseLine() + '</div><div class="stack-lg">' +
      '<section aria-labelledby="h-acc" class="stack"><h2 id="h-acc">Comptes et foyers</h2><div class="kpis">' +
      kpi('', 'Comptes parents', parents.length, 'sans rôle d’administration', 'Comptes adultes existants (actifs, suspendus, suppression demandée), hors comptes d’administration. Exclut les comptes supprimés. Instantané au ' + P.dateFr(P.TODAY) + '.') +
      kpi('', 'Nouvelles inscriptions', newWeek, 'semaine ' + LAST.key, 'Comptes adultes créés par inscription publique ou sur invitation (origine fixée à la création, quel que soit le rôle actuel), date de création en heure de Kinshasa dans la semaine ISO complète. Les comptes provisionnés pour l’équipe ne comptent pas. Les comptes supprimés ensuite restent dans les semaines déjà publiées (publication figée).') +
      kpi('', 'Adresses vérifiées', verified + ' / ' + parents.length, (parents.length - verified) + ' non vérifiées', 'Numérateur : comptes parents avec adresse vérifiée. Dénominateur : comptes parents. Instantané.') +
      kpi('', 'Adultes actifs 7 j', act7, act30 + ' sur 30 jours', 'Comptes parents distincts ayant au moins une requête authentifiée réussie pendant la période (dernière activité, au jour près). Pas de suivi de navigation.') +
      kpi('', 'Foyers', hh, 'tous statuts', 'Foyers existants, y compris ceux dont le propriétaire est suspendu. Exclut les foyers supprimés.') +
      kpi('', 'Profils enfants', lv.PS + lv.GS, 'PS ' + lv.PS + ' · GS ' + lv.GS + ' · archivés ' + lv.archived, 'Profils non archivés et non supprimés, par niveau de l’inscription active. Les archivés sont comptés à part. Aucun prénom n’est utilisé.') +
      '</div></section>' +
      '<section aria-labelledby="h-learn" class="stack"><h2 id="h-learn">Usage pédagogique agrégé</h2><div class="kpis">' +
      kpi('is-learning', 'Séances terminées', sum(lastSes) == null ? 'Masqué' : sum(lastSes), 'semaine ' + LAST.key + ' · ' + thh + ' foyers', 'Séances clôturées avec toutes leurs activités, dont la clôture tombe dans la semaine. Publié seulement si au moins ' + M.K_HOUSEHOLDS + ' foyers distincts y contribuent par cellule.') +
      kpi('is-learning', 'Journées d’apprentissage', sum(lastRow) == null ? 'Masqué' : sum(lastRow), 'enfant × date réelle, semaine ' + LAST.key, 'Couples distincts (enfant, date réelle) avec au moins une activité faite. Les reprises et doublons ne comptent qu’une fois. Somme sur les enfants, jamais par enfant.') +
      kpi('is-learning', 'Paquets mensuels publiés', '0', 'projet réel : aucun paquet n’existe', 'Paquets acceptés par le responsable éditorial et publiés. Dans le scénario fictif, septembre est « prêt pour le responsable ».') +
      '</div><div class="sa-grid"><div class="card"><div class="card-head"><h3>Journées d’apprentissage par semaine</h3><a href="#/analyses" class="small">Analyses</a></div>' +
      P.barChart({ id: 'dash-days', title: 'Journées d’apprentissage par semaine et par niveau', categories: days.rows.map(function (r) { return r.key; }), short: days.rows.map(function (r) { return r.key.slice(-3); }), series: ['PS', 'GS'].map(function (l, j) { return { label: l === 'PS' ? 'Petite Section' : 'Grande Section', values: days.rows.map(function (r) { return r.cells[j].suppressed ? null : r.cells[j].value; }) }; }) }) + '</div>' +
      '<div class="card"><div class="card-head"><h3>Journées d’apprentissage par mois civil</h3></div>' + (function () { var md = monthTable('days'); return P.barChart({ id: 'dash-month', title: 'Journées d’apprentissage par mois civil (octobre provisoire)', categories: ['Septembre 2026', 'Octobre 2026 (provisoire)'], short: ['Sept.', 'Oct. (prov.)'], series: ['PS', 'GS'].map(function (l, j) { return { label: l === 'PS' ? 'Petite Section' : 'Grande Section', values: md.rows.map(function (rw) { return rw.cells[j].suppressed ? null : rw.cells[j].value; }) }; }) }); })() + '<p class="small muted">Octobre : du 1er au 25, provisoire jusqu’à la fin du mois.</p></div>' +
      '<div class="card"><div class="card-head"><h3>Inscriptions par semaine</h3></div>' + P.barChart({ id: 'dash-regs', title: 'Nouvelles inscriptions (publiques ou sur invitation) par semaine', categories: W.map(function (w) { return w.key; }), short: W.map(function (w) { return w.key.slice(-3); }), series: [{ label: 'Inscriptions', values: regs }] }) + '</div></div></section>' +
      '<section aria-labelledby="h-ops" class="stack"><h2 id="h-ops">Exploitation et sécurité</h2><div class="kpis">' +
      kpi('is-ops', 'Disponibilité', OPS.avail[7] + ' %', 'semaine ' + LAST.key + ' (fictif)', 'Part des sondes de santé externes réussies (toutes les minutes) sur la période. Données fictives : aucun système de mesure n’existe encore.') +
      kpi('is-ops', 'Erreurs serveur', OPS.err[7] + ' ‰', 'réponses 5xx pour 1 000 requêtes', 'Numérateur : réponses 5xx de l’application ; dénominateur : toutes les requêtes de l’application, hors fichiers statiques. Fictif.') +
      kpi('is-ops', 'Latence p95', OPS.p95[7] + ' ms', 'requêtes d’API', '95e centile du temps de réponse des requêtes /api/v1 sur la période. Fictif.') +
      kpi('is-sec', 'Alertes de sécurité', secAlerts, 'depuis le 19 oct.', 'Événements d’audit des catégories « échec de sécurité » et « alerte d’exploitation » sur la période.') +
      '</div><div class="card stack"><div class="card-head"><h3>Alertes récentes</h3><a class="small" href="#/securite">Tout le journal</a></div><ul class="action-list">' +
      F.audit.concat(S.auditExtra).filter(function (e) { return e.category === 'failure' || e.category === 'ops'; }).slice(0, 4).map(function (e) { return '<li class="act"><div><strong>' + esc(e.action) + '</strong><p>' + esc(e.at) + ' · ' + fr(e.reason) + '</p></div><span class="pill ' + (e.outcome === 'alerte' ? 'pill-warn' : 'pill-danger') + '">' + esc(e.outcome) + '</span></li>'; }).join('') + '</ul></div></section></div>';
    return shell('tableau', body);
  }

  /* ------------------------------------------------------------ users */
  function vUsers(r) {
    var q = r.q;
    var U = users();
    var term = (q.q || '').trim().toLowerCase();
    var list = U.filter(function (u) {
      if (term && u.email.toLowerCase().indexOf(term) < 0 && u.id.toLowerCase() !== term && u.id.toLowerCase().indexOf(term) < 0) return false;
      if (q.statut && (q.statut === 'unverified' ? u.verified : u.status !== q.statut)) return false;
      if (q.role === 'parent' && u.roles.length) return false;
      if (q.role && q.role !== 'parent' && u.roles.indexOf(q.role) < 0) return false;
      return true;
    });
    if (q.tri === 'ancien') list = list.slice().reverse();
    var pages = Math.max(1, Math.ceil(list.length / PAGE));
    var page = Math.min(pages, Math.max(1, +(q.page || 1)));
    var slice = list.slice((page - 1) * PAGE, page * PAGE);
    var sel = function (name, opts, v) { return '<select class="select" id="f-' + name + '" name="' + name + '">' + opts.map(function (o) { return '<option value="' + o[0] + '"' + ((v || '') === o[0] ? ' selected' : '') + '>' + fr(o[1]) + '</option>'; }).join('') + '</select>'; };
    var rows = slice.map(function (u) {
      var st = !u.verified && u.status === 'active' ? STATUS.unverified : STATUS[u.status];
      return '<tr><td><a href="#/utilisateurs/' + u.id + '" class="mono">' + esc(u.id) + '</a><br><span>' + esc(u.email) + '</span></td><td>' + P.dateShort(u.createdAt) + '</td><td><span class="pill ' + st[0] + '">' + st[1] + '</span></td><td>' + (u.verified ? 'Vérifiée' : '<span class="muted">Non</span>') + '</td><td>' + (u.mfa ? 'Oui' : '<span class="muted">Non</span>') + '</td><td>' + (u.roles.length ? u.roles.map(function (x) { return ROLE_FR[x]; }).join(', ') : 'Parent') + '</td><td>' + u.households + '</td><td>' + u.children + '</td><td>' + (u.lastActive ? P.dateShort(u.lastActive) : '—') + '</td></tr>';
    }).join('');
    var nav = function (p) { var x = {}; Object.keys(q).forEach(function (k) { x[k] = q[k]; }); x.page = p; return '#/utilisateurs' + qs(x); };
    var pager = '<nav class="pager" aria-label="Pagination">' + (page > 1 ? '<a class="btn btn-secondary" href="' + nav(page - 1) + '">' + ic('left') + 'Précédente</a>' : '') +
      Array.apply(null, { length: pages }).map(function (_, i) { var p = i + 1; return (pages > 7 && Math.abs(p - page) > 2 && p !== 1 && p !== pages) ? (Math.abs(p - page) === 3 ? '<span aria-hidden="true">…</span>' : '') : '<a class="btn btn-secondary" href="' + nav(p) + '"' + (p === page ? ' aria-current="page"' : '') + ' aria-label="Page ' + p + '">' + p + '</a>'; }).join('') +
      (page < pages ? '<a class="btn btn-secondary" href="' + nav(page + 1) + '">Suivante' + ic('right') + '</a>' : '') + '</nav>';
    var body = '<div class="page-head"><h1>Comptes adultes</h1><p class="lede">Recherche par adresse e-mail ou identifiant. Métadonnées opérationnelles seulement : pas de mot de passe, de secret, de jeton, ni de donnée d’enfant.</p></div>' +
      '<form class="filters" data-form="userFilter" role="search" aria-label="Filtrer les comptes"><div class="field grow"><label for="f-q">Rechercher</label><input class="input" type="search" id="f-q" name="q" value="' + esc(q.q || '') + '" placeholder="adresse e-mail ou usr_…" autocomplete="off" spellcheck="false"></div>' +
      '<div class="field"><label for="f-statut">Statut</label>' + sel('statut', [['', 'Tous'], ['active', 'Actif'], ['suspended', 'Suspendu'], ['deletion_requested', 'Suppression demandée'], ['unverified', 'Adresse non vérifiée']], q.statut) + '</div>' +
      '<div class="field"><label for="f-role">Rôle</label>' + sel('role', [['', 'Tous'], ['parent', 'Parent'], ['superadmin', 'Superadmin'], ['pedagogical_admin', 'Admin. pédagogique'], ['editorial_owner', 'Responsable éditorial']], q.role) + '</div>' +
      '<div class="field"><label for="f-tri">Tri</label>' + sel('tri', [['', 'Inscription récente'], ['ancien', 'Inscription ancienne']], q.tri) + '</div>' +
      '<button class="btn btn-primary btn-sm" type="submit">' + ic('filter') + 'Filtrer</button><a class="btn btn-quiet btn-sm" href="#/utilisateurs">Réinitialiser</a></form>' +
      '<p class="table-meta" role="status" aria-live="polite"><span><strong>' + list.length + '</strong> compte(s) · page ' + page + ' sur ' + pages + '</span><span>Dates en heure de Kinshasa, au jour près</span></p>' +
      (list.length ? '<div class="table-wrap"><table class="data"><caption class="sr-only">Comptes adultes, page ' + page + '</caption><thead><tr><th scope="col">Compte</th><th scope="col">Inscription</th><th scope="col">Statut</th><th scope="col">E-mail</th><th scope="col">MFA</th><th scope="col">Rôle global</th><th scope="col">Foyers</th><th scope="col">Profils enfants</th><th scope="col">Dernière activité</th></tr></thead><tbody>' + rows + '</tbody></table></div>' + '<div class="table-meta">' + pager + '</div>' :
        '<div class="empty"><span class="empty-icon">' + ic('search') + '</span><h2>Aucun compte ne correspond</h2><p>Vérifiez l’orthographe de l’adresse ou de l’identifiant, ou retirez un filtre.</p><a class="btn btn-secondary" href="#/utilisateurs">Réinitialiser les filtres</a></div>');
    return shell('utilisateurs', body);
  }

  function vUser(r) {
    var id = r.parts[1];
    var u = user(id);
    if (!u) return shell('utilisateurs', '<div class="denied"><h1>Compte introuvable</h1><p>Aucun compte avec cet identifiant.</p><a class="btn btn-secondary" href="#/utilisateurs">Comptes adultes</a></div>');
    var me = P.actor().userId === u.id;
    var st = !u.verified && u.status === 'active' ? STATUS.unverified : STATUS[u.status];
    var events = F.audit.concat(S.auditExtra).filter(function (e) { return e.target === u.id || e.actor === u.id; });
    var ownedHh = PL.households.filter(function (h) { return h.ownerId === u.id; });
    var isSuper = u.roles.indexOf('superadmin') >= 0;
    var act = function (key, title, desc, btn, cls, disabledWhy) {
      return '<div class="act"><div><strong>' + fr(title) + '</strong><p>' + fr(desc) + '</p>' + (disabledWhy ? '<p id="why-' + key + '"><strong>' + fr(disabledWhy) + '</strong></p>' : '') + '</div><button class="btn ' + (cls || 'btn-secondary') + ' btn-sm" type="button" data-act="' + key + '" data-user="' + u.id + '"' + (disabledWhy ? ' aria-describedby="why-' + key + '" aria-disabled="true"' : '') + '>' + fr(btn) + '</button></div>';
    };
    var actions = '';
    if (u.status === 'suspended') actions += act('reactivate', 'Réactiver le compte', 'Rétablit la connexion. Les sessions révoquées ne sont pas rétablies : la personne se reconnecte.', 'Réactiver');
    else actions += act('suspend', 'Suspendre le compte', 'Révoque toutes les sessions et bloque la connexion. Les foyers, profils et historiques sont conservés ; aucun foyer n’est supprimé ; les autres adultes du foyer gardent leurs accès.', 'Suspendre', 'btn-danger', me ? 'Impossible sur votre propre compte.' : null);
    actions += act('revoke', 'Révoquer toutes les sessions', 'Déconnecte tous les appareils au prochain appel. Le mot de passe n’est pas modifié.', 'Révoquer les sessions');
    if (!u.verified) actions += act('verify', 'Renvoyer le lien de vérification', 'Envoie un nouveau lien à l’adresse du compte ; l’ancien lien est invalidé.', 'Renvoyer le lien');
    actions += act('resetlink', 'Envoyer un lien de réinitialisation', 'La personne choisit elle-même son nouveau mot de passe. L’administration ne voit ni ne fixe aucun mot de passe.', 'Envoyer le lien');
    if (u.status === 'deletion_requested') actions += act('deletion', 'Demande de suppression', 'Demandée par le titulaire le 20 oct. Délai de rétractation de 7 jours : exécution possible à partir du 27 oct. 2026.', 'Exécuter la suppression', 'btn-danger', 'Disponible à partir du 27 octobre 2026 (délai de rétractation).');
    actions += act('exportreq', 'Export de données personnelles', 'Prépare l’export du titulaire et le lui envoie par lien expirant. L’administration ne télécharge pas le contenu.', 'Préparer l’export');
    var roles = '<div class="act"><div><strong>Rôle Superadmin</strong><p>Attribution uniquement par la procédure de provisionnement contrôlée (hors interface, deux personnes, MFA résistante à l’hameçonnage si possible). Jamais par l’inscription publique ni depuis cet écran.</p></div><span></span></div>';
    if (isSuper) roles = act('demote', 'Retirer le rôle Superadmin', 'Interdit sur son propre compte et pour le dernier Superadmin qualifié. En production, le serveur devra le vérifier dans une transaction sérialisée (simulé ici).', 'Retirer le rôle', 'btn-danger', me ? 'Impossible sur votre propre compte.' : null);
    var ped = u.roles.indexOf('pedagogical_admin') >= 0;
    roles += act(ped ? 'pedRevoke' : 'pedGrant', ped ? 'Retirer le rôle pédagogique' : 'Accorder le rôle pédagogique', 'Donne accès à l’administration pédagogique (contenus), jamais aux familles. N’accorde pas l’acceptation finale des paquets, qui reste au responsable éditorial du projet.', ped ? 'Retirer' : 'Accorder');
    var body = '<div class="page-head"><a class="back-link" href="#/utilisateurs">' + ic('back') + 'Comptes adultes</a><h1>' + esc(u.email) + '</h1><div class="row"><span class="mono">' + esc(u.id) + '</span><span class="pill ' + st[0] + '">' + st[1] + '</span>' + u.roles.map(function (x) { return '<span class="pill pill-info">' + ROLE_FR[x] + '</span>'; }).join('') + (me ? '<span class="pill pill-muted">Vous</span>' : '') + '</div></div>' +
      '<div class="split"><div class="stack-lg"><section class="card stack" aria-labelledby="h-meta"><h2 id="h-meta">Informations opérationnelles</h2><dl class="kv-table"><dt>Inscription</dt><dd>' + P.dateFr(u.createdAt) + '</dd><dt>Adresse e-mail</dt><dd>' + (u.verified ? 'Vérifiée' : 'Non vérifiée') + '</dd><dt>Second facteur</dt><dd>' + (u.mfa ? 'Activé' : 'Non activé') + '</dd><dt>Dernière activité</dt><dd>' + (u.lastActive ? P.dateFr(u.lastActive) + ' (au jour près)' : '—') + '</dd>' +
      '<dt>Sessions</dt><dd>' + (u.sessionsRevokedAt ? 'Toutes révoquées le ' + P.dateFr(u.sessionsRevokedAt) : (u.status === 'suspended' ? '0 (suspendu)' : (u.lastActive ? '2 actives' : '0'))) + '</dd><dt>Foyers</dt><dd>' + u.households + (ownedHh.length ? ' · propriétaire de ' + ownedHh.map(function (h) { return '<a class="mono" href="#/foyers?foyer=' + h.id + '">' + h.id + '</a>'; }).join(', ') : '') + '</dd><dt>Profils enfants</dt><dd>' + u.children + ' (nombre seulement)</dd><dt>Version de la fiche</dt><dd>v' + u.version + '</dd></dl>' +
      '<p class="priv-note">' + ic('shield') + '<span>Prénoms des enfants, observations, séances et difficultés ne sont pas accessibles depuis l’administration. Pas d’usurpation d’identité (« impersonation »).</span></p></section>' +
      '<section class="card stack" aria-labelledby="h-ev"><h2 id="h-ev">Événements de sécurité et d’administration</h2>' + (events.length ? '<div class="table-wrap"><table class="data"><caption class="sr-only">Événements liés à ce compte</caption><thead><tr><th scope="col">Date</th><th scope="col">Action</th><th scope="col">Par</th><th scope="col">Résultat</th><th scope="col">Motif</th></tr></thead><tbody>' + events.map(function (e) { return '<tr><td>' + esc(e.at) + '</td><td class="mono">' + esc(e.action) + '</td><td class="mono">' + esc(e.actor) + '</td><td>' + esc(e.outcome) + '</td><td class="wrap">' + fr(e.reason) + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="muted">Aucun événement enregistré pour ce compte.</p>') + '</section></div>' +
      '<div class="stack-lg"><section class="card stack" aria-labelledby="h-act"><h2 id="h-act">Actions</h2><p class="small muted">Chaque action demande une ré-authentification récente (mot de passe + second facteur), un motif, et est journalisée.</p><div class="action-list">' + actions + '</div></section>' +
      '<section class="card stack" aria-labelledby="h-roles"><h2 id="h-roles">Rôles globaux</h2><div class="action-list">' + roles + '</div></section></div></div>';
    return shell('utilisateurs', body);
  }

  /* ------------------------------------------------------- households */
  function vHouseholds(r) {
    var q = r.q;
    var list = PL.households.slice().sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; });
    var term = (q.q || '').trim().toLowerCase();
    var U = users();
    var owner = function (h) { return U.filter(function (u) { return u.id === h.ownerId; })[0]; };
    list = list.filter(function (h) {
      var o = owner(h);
      if (term && h.id.toLowerCase().indexOf(term) < 0 && (!o || o.email.toLowerCase().indexOf(term) < 0)) return false;
      if (q.statut && h.status !== q.statut) return false;
      return true;
    });
    var pages = Math.max(1, Math.ceil(list.length / PAGE));
    var page = Math.min(pages, Math.max(1, +(q.page || 1)));
    var hstat = { active: ['pill-ok', 'Actif'], owner_suspended: ['pill-danger', 'Propriétaire suspendu'], deletion_scheduled: ['pill-warn', 'Suppression programmée'] };
    var sel = q.foyer ? PL.households.filter(function (h) { return h.id === q.foyer; })[0] : null;
    var detail = '';
    if (sel) {
      var o = owner(sel);
      var ev = F.audit.concat(S.auditExtra).filter(function (e) { return e.target === sel.id || (o && e.target === o.id); });
      detail = '<section class="card stack" aria-labelledby="h-hd" id="hh-detail"><div class="card-head"><h2 id="h-hd">Foyer <span class="mono">' + esc(sel.id) + '</span></h2><a class="btn btn-quiet btn-sm" href="#/foyers' + qs({ q: q.q, statut: q.statut, page: q.page }) + '">Fermer</a></div>' +
        '<dl class="kv-table"><dt>Propriétaire</dt><dd><a class="mono" href="#/utilisateurs/' + o.id + '">' + esc(o.id) + '</a> · ' + esc(o.email) + '</dd><dt>Créé le</dt><dd>' + P.dateFr(sel.createdAt) + '</dd><dt>Adultes autorisés</dt><dd>' + sel.adults + '</dd><dt>Profils enfants</dt><dd>' + sel.children + ' actifs · ' + sel.archivedChildren + ' archivé(s)</dd><dt>Statut</dt><dd><span class="pill ' + hstat[sel.status][0] + '">' + hstat[sel.status][1] + '</span></dd></dl>' +
        '<p class="priv-note">' + ic('lock') + '<span>Masqué par défaut et non disponible ici : prénoms des enfants, niveaux individuels, séances, observations, notes et difficultés.</span></p>' +
        '<h3>Événements d’administration</h3>' + (ev.length ? '<ul class="action-list">' + ev.map(function (e) { return '<li class="act"><div><strong class="mono">' + esc(e.action) + '</strong><p>' + esc(e.at) + ' · ' + fr(e.reason) + '</p></div><span class="pill pill-muted">' + esc(e.outcome) + '</span></li>'; }).join('') + '</ul>' : '<p class="muted small">Aucun événement.</p>') +
        '<div class="row"><button class="btn btn-secondary btn-sm" type="button" data-act="supportAccess" data-hh="' + sel.id + '">' + ic('key') + 'Accès de support à ce foyer</button></div></section>';
    }
    var rows = list.slice((page - 1) * PAGE, page * PAGE).map(function (h) {
      var o = owner(h);
      return '<tr' + (sel && sel.id === h.id ? ' aria-current="true" style="background:var(--sage-soft)"' : '') + '><td><a class="mono" href="#/foyers' + qs({ q: q.q, statut: q.statut, page: page, foyer: h.id }) + '">' + esc(h.id) + '</a></td><td><span class="mono">' + esc(o ? o.id : '—') + '</span><br>' + esc(o ? o.email : '') + '</td><td>' + P.dateShort(h.createdAt) + '</td><td>' + h.adults + '</td><td>' + h.children + (h.archivedChildren ? ' (+' + h.archivedChildren + ' arch.)' : '') + '</td><td><span class="pill ' + hstat[h.status][0] + '">' + hstat[h.status][1] + '</span></td></tr>';
    }).join('');
    var nav = function (p) { return '#/foyers' + qs({ q: q.q, statut: q.statut, page: p }); };
    var body = '<div class="page-head"><h1>Foyers</h1><p class="lede">Vue opérationnelle respectueuse de la vie privée : identifiants, propriétaire, effectifs et statut. Aucune donnée d’enfant.</p></div>' +
      '<form class="filters" data-form="hhFilter" role="search" aria-label="Filtrer les foyers"><div class="field grow"><label for="h-q">Identifiant du foyer ou e-mail du propriétaire</label><input class="input" type="search" id="h-q" name="q" value="' + esc(q.q || '') + '" autocomplete="off"></div>' +
      '<div class="field"><label for="h-statut">Statut</label><select class="select" id="h-statut" name="statut">' + [['', 'Tous'], ['active', 'Actif'], ['owner_suspended', 'Propriétaire suspendu'], ['deletion_scheduled', 'Suppression programmée']].map(function (o) { return '<option value="' + o[0] + '"' + ((q.statut || '') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>' +
      '<button class="btn btn-primary btn-sm" type="submit">' + ic('filter') + 'Filtrer</button><a class="btn btn-quiet btn-sm" href="#/foyers">Réinitialiser</a></form>' + detail +
      '<p class="table-meta" role="status" aria-live="polite"><span><strong>' + list.length + '</strong> foyer(s) · page ' + page + ' sur ' + pages + '</span></p>' +
      '<div class="table-wrap"><table class="data"><caption class="sr-only">Foyers</caption><thead><tr><th scope="col">Foyer</th><th scope="col">Propriétaire</th><th scope="col">Créé le</th><th scope="col">Adultes</th><th scope="col">Profils enfants</th><th scope="col">Statut</th></tr></thead><tbody>' + (rows || '<tr><td colspan="6">Aucun foyer ne correspond.</td></tr>') + '</tbody></table></div>' +
      '<div class="table-meta"><nav class="pager" aria-label="Pagination">' + (page > 1 ? '<a class="btn btn-secondary" href="' + nav(page - 1) + '">Précédente</a>' : '') + '<span>Page ' + page + ' / ' + pages + '</span>' + (page < pages ? '<a class="btn btn-secondary" href="' + nav(page + 1) + '">Suivante</a>' : '') + '</nav></div>';
    return shell('foyers', body);
  }

  /* -------------------------------------------------------- analytics */
  function vAnalytics(r) {
    var q = r.q;
    var level = q.niveau || '';
    var cohort = q.cohorte || '';
    var range = RANGES[q.periode] ? q.periode : 'w8';
    var a = RANGES[range][0], b = RANGES[range][1];
    var filter = cohort ? function (c) { return c.startMonth === cohort; } : null;
    // Masks are computed ONCE on the canonical full series, then sliced, so the
    // chosen range never changes which cells are hidden.
    var days = learnTable(cohort, 'days'), ses = learnTable(cohort, 'sessions');
    var slice = function (t) { return { rows: t.rows.slice(a, b), k: t.k }; };
    days = slice(days); ses = slice(ses);
    var lvIdx = level === 'PS' ? [0] : level === 'GS' ? [1] : [0, 1];
    var series = function (t) { return lvIdx.map(function (j) { return { label: j ? 'Grande Section' : 'Petite Section', values: t.rows.map(function (rw) { return rw.cells[j].suppressed ? null : rw.cells[j].value; }) }; }); };
    var weeks = W.slice(a, b);
    var cats = weeks.map(function (w) { return w.key; }), short = weeks.map(function (w) { return w.key.slice(-3); });
    var U = users(), parents = U.filter(function (u) { return !u.roles.length; });
    var verified = parents.filter(function (u) { return u.verified; }).length;
    // Household grain only (one unit per step): created -> with a child -> with an actual learning day.
    var hhAll = PL.households.length;
    var withChild = PL.households.filter(function (h) { return h.children > 0; }).length;
    var learning = {};
    PL.children.forEach(function (c) { if (Object.keys(c.days).length) learning[c.householdId] = true; });
    var nLearn = Object.keys(learning).length;
    var hhFunnel = [['Foyers créés', hhAll], ['Avec au moins un profil enfant', withChild], ['Avec au moins une journée d’apprentissage réelle', nLearn]];
    var accFunnel = [['Comptes parents inscrits', parents.length], ['Adresse vérifiée', verified]];
    var engaged = W.map(function (w, wi) {
      var v = totalHouseholds(filter, wi);
      if (!cohort) return v < M.K_HOUSEHOLDS ? null : v;
      // Partition rule: if any cohort is small (1..k-1) this week, every cohort is masked.
      var small = COHORTS.some(function (c) { var n = totalHouseholds(function (x) { return x.startMonth === c; }, wi); return n > 0 && n < M.K_HOUSEHOLDS; });
      return small || v < M.K_HOUSEHOLDS ? null : v;
    }).slice(a, b);
    var mDays = monthTable('days'), mSes = monthTable('sessions');
    var MLAB = { '2026-09': 'Septembre 2026', '2026-10': 'Octobre 2026 (provisoire, 1er–25 oct.)' };
    var mCell = function (c) { return c.suppressed ? '<td class="suppressed">masqué (confidentialité)</td>' : '<td>' + c.value + '</td>'; };
    var supCount = 0;
    [days, ses].forEach(function (t) { t.rows.forEach(function (rw) { lvIdx.forEach(function (j) { if (rw.cells[j].suppressed) supCount++; }); }); });
    var opt = function (name, opts, v) { return '<select class="select" id="a-' + name + '" name="' + name + '">' + opts.map(function (o) { return '<option value="' + o[0] + '"' + ((v || '') === o[0] ? ' selected' : '') + '>' + fr(o[1]) + '</option>'; }).join('') + '</select>'; };
    var funnelHtml = function (f) { return '<ol class="funnel">' + f.map(function (x) { return '<li><span>' + fr(x[0]) + '</span><span class="bar" aria-hidden="true"><span style="width:' + Math.round(100 * x[1] / f[0][1]) + '%"></span></span><strong>' + x[1] + '</strong></li>'; }).join('') + '</ol>'; };
    var body = '<div class="page-head"><h1>Analyses agrégées</h1><p class="lede">Périodes fixes : semaines ISO complètes et mois civils, heure de Kinshasa. La semaine en cours n’est pas publiée ; le mois en cours est provisoire.</p>' + releaseLine() + '</div>' +
      '<form class="filters" data-form="anaFilter" aria-label="Filtres des analyses"><div class="field"><label for="a-periode">Période (semaines)</label>' + opt('periode', [['w8', RANGES.w8[2]], ['w4', RANGES.w4[2]]], range) + '</div>' +
      '<div class="field"><label for="a-niveau">Niveau</label>' + opt('niveau', [['', 'PS et GS'], ['PS', 'Petite Section'], ['GS', 'Grande Section']], level) + '</div>' +
      '<div class="field"><label for="a-cohorte">Cohorte de démarrage du foyer</label>' + opt('cohorte', [['', 'Toutes'], ['2026-09', 'Septembre 2026'], ['2026-10', 'Octobre 2026']], cohort) + '</div>' +
      '<button class="btn btn-primary btn-sm" type="submit">Appliquer</button><button class="btn btn-secondary btn-sm" type="button" data-act="csv">' + ic('download') + 'Export CSV agrégé</button></form>' +
      '<div class="priv-note" role="note">' + ic('shield') + '<span><strong>Règle de confidentialité (proposition de conception, pas une certification légale ni une garantie d’anonymat) :</strong> une cellule issue de données d’enfants n’est publiée que si au moins ' + M.K_HOUSEHOLDS + ' foyers distincts y contribuent ; sinon elle est masquée, jamais affichée à zéro. D’autres cellules sont masquées pour qu’aucune soustraction exacte entre les tableaux de cette publication ne révèle une petite valeur : entre cohortes, entre semaines et mois (des deux côtés d’une semaine à cheval). Toutes les cellules masquées portent la même mention, sans motif. Les masques sont calculés une fois pour toute la publication : changer la période ne les modifie pas. Pas de détail par enfant, pas de date fine, pas de filtre libre par jour. ' + (supCount ? '<strong>' + supCount + ' cellule(s) masquée(s) avec ces filtres.</strong>' : '') + '</span></div>' +
      '<div class="sa-grid" style="margin-top:14px">' +
      '<section class="card stack" aria-labelledby="an-1"><h2 id="an-1">Journées d’apprentissage par semaine</h2><p class="small muted">Couples distincts (enfant, date réelle) avec au moins une activité faite. Filtres appliqués : période, niveau, cohorte.</p>' + P.barChart({ id: 'an-days', title: 'Journées d’apprentissage par semaine', categories: cats, short: short, series: series(days) }) + '</section>' +
      '<section class="card stack" aria-labelledby="an-2"><h2 id="an-2">Séances terminées par semaine</h2><p class="small muted">Séances clôturées avec toutes leurs activités, par date réelle de clôture. Filtres appliqués : période, niveau, cohorte.</p>' + P.barChart({ id: 'an-ses', title: 'Séances terminées par semaine', categories: cats, short: short, series: series(ses) }) + '</section>' +
      '<section class="card stack" aria-labelledby="an-m"><h2 id="an-m">Activité mensuelle (mois civils)</h2><p class="small muted">Mêmes définitions, regroupées par mois civil de la date réelle (pas par semaines ISO). <strong>Filtre appliqué : niveau seulement</strong> ; toutes cohortes, indépendant du choix de semaines. Un mois peut être masqué parce qu’une semaine à cheval contient un petit groupe de foyers.</p><div class="table-wrap"><table class="data"><caption class="sr-only">Activité mensuelle par niveau</caption><thead><tr><th scope="col">Mois</th>' + lvIdx.map(function (j) { return '<th scope="col">Journées ' + (j ? 'GS' : 'PS') + '</th><th scope="col">Séances terminées ' + (j ? 'GS' : 'PS') + '</th>'; }).join('') + '</tr></thead><tbody>' +
      mDays.rows.map(function (rw, i) { return '<tr><th scope="row">' + fr(MLAB[rw.key] || rw.key) + '</th>' + lvIdx.map(function (j) { return mCell(rw.cells[j]) + mCell(mSes.rows[i].cells[j]); }).join('') + '</tr>'; }).join('') + '</tbody></table></div>' +
      P.barChart({ id: 'an-month', title: 'Journées d’apprentissage par mois civil', categories: mDays.rows.map(function (rw) { return MLAB[rw.key]; }), short: ['Sept.', 'Oct. (prov.)'], series: lvIdx.map(function (j) { return { label: j ? 'Grande Section' : 'Petite Section', values: mDays.rows.map(function (rw) { return rw.cells[j].suppressed ? null : rw.cells[j].value; }) }; }) }) + '</section>' +
      '<section class="card stack" aria-labelledby="an-3"><h2 id="an-3">Activation des foyers</h2><p class="small muted">Instantané au ' + P.dateFr(P.TODAY) + '. Une seule unité : le foyer. <strong>Aucun filtre appliqué</strong> (ni période, ni niveau, ni cohorte).</p>' + funnelHtml(hhFunnel) + '<h3>Comptes (autre unité : l’adulte ; comptes non supprimés sans rôle d’administration aujourd’hui)</h3>' + funnelHtml(accFunnel) + '</section>' +
      '<section class="card stack" aria-labelledby="an-4"><h2 id="an-4">Foyers engagés par semaine</h2><p class="small muted">Foyers distincts avec au moins une journée d’apprentissage dans la semaine' + (cohort ? ', cohorte filtrée' : '') + '.</p>' + P.barChart({ id: 'an-eng', title: 'Foyers engagés par semaine', categories: cats, short: short, series: [{ label: 'Foyers', values: engaged }] }) + '</section>' +
      '<section class="card stack" aria-labelledby="an-5"><h2 id="an-5">Adoption PS et GS</h2><p class="small muted">Instantané au ' + P.dateFr(P.TODAY) + ' ; aucun filtre appliqué.</p>' + (function () { var lv = childLevels(); var hhPS = {}, hhGS = {}; PL.children.forEach(function (c) { (c.level === 'PS' ? hhPS : hhGS)[c.householdId] = 1; }); return '<div class="table-wrap"><table class="data"><caption class="sr-only">Adoption par niveau</caption><thead><tr><th scope="col">Niveau</th><th scope="col">Profils actifs</th><th scope="col">Foyers concernés</th></tr></thead><tbody><tr><th scope="row">Petite Section</th><td>' + lv.PS + '</td><td>' + Object.keys(hhPS).length + '</td></tr><tr><th scope="row">Grande Section</th><td>' + lv.GS + '</td><td>' + Object.keys(hhGS).length + '</td></tr></tbody></table></div>'; })() + '</section>' +
      '<section class="card stack" aria-labelledby="an-6"><h2 id="an-6">Disponibilité et erreurs (fictif)</h2>' + P.barChart({ id: 'an-err', title: 'Erreurs serveur pour 1000 requêtes', categories: cats, short: short, unit: ' ‰', series: [{ label: 'Réponses 5xx pour 1 000', values: OPS.err.slice(a, b) }] }) + '<p class="small muted">Disponibilité hebdomadaire : ' + OPS.avail.slice(a, b).map(function (v, i) { return short[i] + ' ' + v + ' %'; }).join(' · ') + '.</p></section>' +
      '<section class="card stack" aria-labelledby="an-7"><h2 id="an-7">Publication des contenus</h2><div class="table-wrap"><table class="data"><caption class="sr-only">État des paquets mensuels</caption><thead><tr><th scope="col">Mois</th><th scope="col">État (scénario)</th><th scope="col">Créneaux PS + GS</th></tr></thead><tbody>' + S.packages.map(function (p) { return '<tr><th scope="row">' + esc(p.label) + '</th><td>' + esc({ ready_for_owner: 'Prêt pour le responsable', owner_accepted: 'Accepté', published_local: 'Publié', in_review: 'En revue', not_started: 'Non commencé', changes_requested: 'Corrections demandées' }[p.state] || p.state) + '</td><td>' + (p.slots.PS + p.slots.GS) + '</td></tr>'; }).join('') + '</tbody></table></div><p class="small muted">Projet réel : aucun paquet mensuel n’existe ; ces états sont fictifs.</p></section></div>';
    return shell('analyses', body);
  }

  /* ---------------------------------------------------- audit/security */
  function vAudit(r) {
    var q = r.q;
    var all = S.auditExtra.concat(F.audit);
    var list = all.filter(function (e) {
      if (q.cat && e.category !== q.cat) return false;
      if (q.res && e.outcome !== q.res) return false;
      if (q.q && (e.actor + ' ' + e.target + ' ' + e.action).toLowerCase().indexOf(q.q.toLowerCase()) < 0) return false;
      return true;
    });
    var per = 10, pages = Math.max(1, Math.ceil(list.length / per)), page = Math.min(pages, Math.max(1, +(q.page || 1)));
    var CAT = [['', 'Toutes'], ['privileged', 'Accès privilégiés'], ['role', 'Changements de rôle'], ['suspension', 'Suspensions et réactivations'], ['session', 'Révocations de sessions'], ['failure', 'Échecs de sécurité'], ['config', 'Configuration'], ['publication', 'Publication des contenus'], ['ops', 'Alertes d’exploitation'], ['security', 'Authentification']];
    var catLabel = {}; CAT.forEach(function (c) { catLabel[c[0]] = c[1]; });
    var outPill = function (o) { return '<span class="pill ' + ({ 'succès': 'pill-ok', 'refusé': 'pill-danger', 'échec': 'pill-danger', 'alerte': 'pill-warn', 'conflit': 'pill-warn' }[o] || 'pill-muted') + '">' + esc(o) + '</span>'; };
    var nav = function (p) { return '#/securite' + qs({ cat: q.cat, res: q.res, q: q.q, page: p }); };
    var body = '<div class="page-head"><h1>Sécurité et audit</h1><p class="lede">Journal en ajout seul. Identifiants pseudonymes, action, résultat et motif. Jamais de mot de passe, de jeton, de code, de prénom d’enfant ni d’observation.</p></div>' +
      '<div class="kpis" style="margin-bottom:14px">' + kpi('is-sec', 'Échecs (7 j)', all.filter(function (e) { return e.category === 'failure' && e.at >= '2026-10-19'; }).length, 'refus, verrouillages, limites', 'Événements de catégorie « échec de sécurité » depuis le 19 oct. 2026.') +
      kpi('is-sec', 'Actions privilégiées (7 j)', all.filter(function (e) { return ['role', 'suspension', 'session', 'config', 'privileged'].indexOf(e.category) >= 0 && e.at >= '2026-10-19'; }).length, 'toutes avec motif', 'Changements de rôle, suspensions, révocations, configuration et opérations sur les données personnelles.') +
      kpi('is-ops', 'Superadmins actifs', users().filter(function (u) { return u.roles.indexOf('superadmin') >= 0 && u.status === 'active'; }).length, 'minimum : 1 (protégé)', 'Comptes Superadmin actifs. Le dernier ne peut pas être retiré.') + '</div>' +
      '<form class="filters" data-form="auditFilter" role="search" aria-label="Filtrer le journal"><div class="field"><label for="au-cat">Catégorie</label><select class="select" id="au-cat" name="cat">' + CAT.map(function (c) { return '<option value="' + c[0] + '"' + ((q.cat || '') === c[0] ? ' selected' : '') + '>' + fr(c[1]) + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label for="au-res">Résultat</label><select class="select" id="au-res" name="res">' + [['', 'Tous'], ['succès', 'Succès'], ['refusé', 'Refusé'], ['échec', 'Échec'], ['conflit', 'Conflit'], ['alerte', 'Alerte']].map(function (c) { return '<option value="' + c[0] + '"' + ((q.res || '') === c[0] ? ' selected' : '') + '>' + c[1] + '</option>'; }).join('') + '</select></div>' +
      '<div class="field grow"><label for="au-q">Acteur, cible ou action</label><input class="input" type="search" id="au-q" name="q" value="' + esc(q.q || '') + '" autocomplete="off"></div><button class="btn btn-primary btn-sm" type="submit">' + ic('filter') + 'Filtrer</button><a class="btn btn-quiet btn-sm" href="#/securite">Réinitialiser</a></form>' +
      '<p class="table-meta" role="status" aria-live="polite"><span><strong>' + list.length + '</strong> événement(s) · page ' + page + ' sur ' + pages + '</span><span>Heure de Kinshasa, à la minute</span></p>' +
      '<div class="table-wrap"><table class="data"><caption class="sr-only">Journal d’audit</caption><thead><tr><th scope="col">Date</th><th scope="col">Acteur</th><th scope="col">Catégorie</th><th scope="col">Action</th><th scope="col">Cible</th><th scope="col">Résultat</th><th scope="col">Motif</th></tr></thead><tbody>' +
      (list.slice((page - 1) * per, page * per).map(function (e) { return '<tr><td>' + esc(e.at) + (e.simulated ? '<br><span class="small muted">(cette visite)</span>' : '') + '</td><td><span class="mono">' + esc(e.actor) + '</span><br><span class="small muted">' + esc(ROLE_FR[e.actorRole] || e.actorRole) + '</span></td><td>' + fr(catLabel[e.category] || e.category) + '</td><td class="mono">' + esc(e.action) + '</td><td class="mono">' + esc(e.target) + '</td><td>' + outPill(e.outcome) + '</td><td class="wrap">' + fr(e.reason) + '</td></tr>'; }).join('') || '<tr><td colspan="7">Aucun événement ne correspond.</td></tr>') + '</tbody></table></div>' +
      '<div class="table-meta"><nav class="pager" aria-label="Pagination">' + (page > 1 ? '<a class="btn btn-secondary" href="' + nav(page - 1) + '">Précédente</a>' : '') + '<span>Page ' + page + ' / ' + pages + '</span>' + (page < pages ? '<a class="btn btn-secondary" href="' + nav(page + 1) + '">Suivante</a>' : '') + '</nav></div>' +
      '<section class="card stack" style="margin-top:14px" aria-labelledby="h-ret"><h2 id="h-ret">Conservation et accès (proposition)</h2><ul class="list-dots small"><li>Lecture réservée aux Superadmins ; chaque consultation ou export du journal est elle-même journalisée.</li><li>Conservation proposée : 12 mois en ligne, puis suppression ; les événements d’un compte supprimé gardent seulement l’identifiant pseudonyme.</li><li>Adresses réseau : préfixe tronqué, 30 jours au plus, uniquement pour la limitation d’abus.</li><li>Corps de requête jamais journalisés pour les routes d’authentification, d’enfants ou d’observations.</li></ul></section>';
    return shell('securite', body);
  }

  /* ---------------------------------------------------- configuration */
  function cfg() { if (!P.memory.cfgDraft) P.memory.cfgDraft = JSON.parse(JSON.stringify(S.config)); return P.memory.cfgDraft; }
  function changes() { return P.memory.cfgDraft ? diffCount(S.config, P.memory.cfgDraft) : 0; }
  function diffCount(a, b) { var n = 0; (function walk(x, y) { if (typeof x !== 'object' || x === null) { if (x !== y) n++; return; } Object.keys(x).forEach(function (k) { walk(x[k], y ? y[k] : undefined); }); })(a, b); return n; }
  function vConfig(r) {
    var c = cfg();
    var tpl = c.emailTemplates.filter(function (t) { return t.id === (r.q.modele || 'verify'); })[0];
    var sw = function (path, label, on, locked, hint) { var id = 'sw-' + path.replace(/\W/g, '-'); return '<div class="cfg-row"><div><label for="' + id + '"><strong>' + fr(label) + '</strong></label>' + (hint ? '<span class="hint" id="' + id + '-h">' + fr(hint) + '</span>' : '') + '</div><span class="switch"><input type="checkbox" role="switch" id="' + id + '" data-cfg="' + path + '"' + (on ? ' checked' : '') + (locked ? ' disabled' : '') + (hint ? ' aria-describedby="' + id + '-h"' : '') + '><span class="track" aria-hidden="true"></span>' + (on ? 'Activé' : 'Désactivé') + '</span></div>'; };
    var n = changes();
    var body = '<div class="page-head"><h1>Configuration de la plateforme</h1><p class="lede">Réglages opérationnels approuvés. Version actuelle : <strong>v' + S.config.version + '</strong>, modifiée le ' + esc(S.config.updatedAt) + ' par <span class="mono">' + esc(S.config.updatedBy) + '</span>.</p>' +
      '<p class="priv-note">' + ic('lock') + '<span>Aucun secret ici : pas de mot de passe de base de données, de clé de chiffrement, de clé d’API ni de configuration SMTP. Ils restent dans le coffre de secrets du serveur.</span></p></div>' +
      '<form class="stack-lg" data-form="config" novalidate>' +
      '<div class="sa-grid"><section class="card stack" aria-labelledby="c-years"><h2 id="c-years">Années scolaires</h2>' + c.academicYears.map(function (y, i) { return sw('academicYears.' + i + '.active', y.label + (y.from ? ' (' + P.dateShort(y.from) + ' – ' + P.dateShort(y.to) + ')' : ''), y.active, !!y.note, y.note || 'Année proposée aux familles pour les inscriptions.'); }).join('') + '</section>' +
      '<section class="card stack" aria-labelledby="c-levels"><h2 id="c-levels">Niveaux pris en charge</h2>' + c.levels.map(function (l, i) { return sw('levels.' + i + '.enabled', l.label, l.enabled, !!l.locked, l.locked || 'Désactiver un niveau empêche les nouvelles inscriptions à ce niveau ; les profils existants restent intacts.'); }).join('') + '</section>' +
      '<section class="card stack" aria-labelledby="c-reg"><h2 id="c-reg">Inscriptions publiques</h2><fieldset><legend class="sr-only">Disponibilité des inscriptions</legend><div class="choices choices-stack">' + [['open', 'Ouvertes'], ['invite', 'Sur invitation seulement (les invitations d’aidants restent possibles)'], ['closed', 'Fermées (page publique avec message)']].map(function (o) { return '<label class="choice"><input type="radio" id="c-reg-' + o[0] + '" name="reg" value="' + o[0] + '" data-cfg="registration"' + (c.registration === o[0] ? ' checked' : '') + '><span>' + fr(o[1]) + '</span></label>'; }).join('') + '</div></fieldset>' +
      '<div class="field"><label for="c-notice">Message public (bandeau, facultatif)</label><span class="hint" id="c-notice-h">Texte simple, 160 caractères au plus. Pas de lien externe.</span><textarea class="textarea" id="c-notice" maxlength="160" data-cfg="publicNotice" aria-describedby="c-notice-h">' + esc(c.publicNotice) + '</textarea></div></section>' +
      '<section class="card stack" aria-labelledby="c-feat"><h2 id="c-feat">Fonctionnalités</h2>' + c.features.map(function (f, i) { return sw('features.' + i + '.on', f.label, f.on, false, f.why); }).join('') + '</section>' +
      '<section class="card stack" aria-labelledby="c-mail"><h2 id="c-mail">Modèles d’e-mail</h2><nav class="chip-filter" aria-label="Modèle">' + c.emailTemplates.map(function (t) { return '<a href="#/configuration?modele=' + t.id + '"' + (t.id === tpl.id ? ' aria-current="true"' : '') + '>' + fr(t.label) + '</a>'; }).join('') + '</nav>' +
      '<div class="field"><label for="c-subj">Objet</label><input class="input" id="c-subj" maxlength="120" data-cfg="tpl:' + tpl.id + ':subject" value="' + esc(tpl.subject) + '"></div><div class="field"><label for="c-body">Texte</label><span class="hint" id="c-body-h">Variables autorisées : {{lien_verification}}, {{lien_reinitialisation}}, {{lien_invitation}}, {{duree_validite}}, {{nom_foyer}}, {{date_expiration}}. Le lien est inséré par le serveur ; il n’est jamais affiché ici.</span><textarea class="textarea" id="c-body" rows="6" data-cfg="tpl:' + tpl.id + ':body" aria-describedby="c-body-h">' + esc(tpl.body) + '</textarea></div>' +
      '<p class="small muted">Aucun e-mail n’est envoyé par ce prototype. Le fournisseur d’envoi et ses identifiants sont hors de cette interface.</p></section>' +
      '<section class="card stack" aria-labelledby="c-vis"><h2 id="c-vis">Visibilité des contenus</h2><p>Seul le responsable éditorial du projet accepte un paquet et choisit sa visibilité. L’exploitation peut seulement <strong>masquer en urgence</strong> une révision déjà acceptée (problème de sécurité ou de contenu signalé), puis la <strong>rétablir</strong> telle quelle. Elle ne peut ni accepter, ni modifier, ni publier une révision.</p>' + contentRows() +
      '<p class="small muted">Projet réel : aucun paquet mensuel n’existe, donc aucun contenu publié. <a href="../pedagogie/index.html">Administration pédagogique</a></p></section>' +
      '<section class="card stack" aria-labelledby="c-pol"><h2 id="c-pol">Politique d’accès administrateur</h2>' + sw('adminPolicy.mfaRequired', 'Second facteur obligatoire pour les rôles d’administration', true, true, 'Verrouillé : ne peut pas être désactivé depuis l’interface.') +
      sw('adminPolicy.impersonation', 'Usurpation d’identité (impersonation)', false, true, 'Verrouillé : désactivé et non proposé.') +
      '<div class="cfg-row"><div><strong>Fenêtre de ré-authentification</strong><span class="hint">Durée pendant laquelle une action sensible ne redemande pas de confirmation. Verrouillé : valeur fixe proposée, appliquée par le modèle et les contrats ; non modifiable depuis l’interface.</span></div><span class="small">10 minutes</span></div>' +
      '<div class="cfg-row"><div><strong>Session administrateur</strong><span class="hint">8 h au plus, 30 min d’inactivité (proposition ; à vérifier avec la bibliothèque retenue).</span></div><span class="small">8 h · 30 min</span></div></section></div>' +
      '<div class="sticky-save" role="region" aria-label="Enregistrement"><p role="status" aria-live="polite">' + (n ? '<strong>' + n + ' modification(s) non enregistrée(s).</strong> Version de départ : v' + S.config.version + '.' : 'Aucune modification.') + '</p><div class="row"><button class="btn btn-quiet btn-sm" type="button" data-act="cfgReset"' + (n ? '' : ' disabled') + '>Annuler les modifications</button><button class="btn btn-primary btn-sm" type="submit"' + (n ? '' : ' disabled') + '>Enregistrer (v' + S.config.version + ' → v' + (S.config.version + 1) + ')</button></div></div></form>';
    return shell('configuration', body);
  }
  function contentRows() {
    var acc = S.packages.filter(function (p) { return p.state === 'owner_accepted' || p.state === 'published_local'; });
    if (!acc.length) return '<p class="notice notice-ochre" role="note">' + ic('info') + '<span>Aucune révision acceptée dans ce scénario fictif (septembre est « prêt pour le responsable »). Pour voir l’action d’urgence, enregistrez d’abord l’acceptation dans /pedagogie avec le scénario « Responsable éditorial ».</span></p>';
    return '<ul class="action-list">' + acc.map(function (p) {
      return '<li class="act"><div><strong>' + esc(p.label) + ' · révision r' + p.revision + '</strong><p>' + (p.opsHidden ? 'Masquée en urgence par l’exploitation ; la révision acceptée est inchangée.' : 'Visible selon la décision du responsable.') + '</p></div><button class="btn ' + (p.opsHidden ? 'btn-secondary' : 'btn-danger') + ' btn-sm" type="button" data-act="contentVis" data-month="' + p.month + '">' + (p.opsHidden ? 'Rétablir' : 'Masquer en urgence') + '</button></li>';
    }).join('') + '</ul>';
  }
  function setPath(obj, path, v) {
    if (path.indexOf('tpl:') === 0) { var p = path.split(':'); obj.emailTemplates.filter(function (t) { return t.id === p[1]; })[0][p[2]] = v; return; }
    var parts = path.split('.'); var o = obj;
    for (var i = 0; i < parts.length - 1; i++) o = o[parts[i]];
    o[parts[parts.length - 1]] = v;
  }

  /* ------------------------------------------------------------ router */
  function render() {
    var r = P.parseHash();
    var g = gate();
    if (g) { root.innerHTML = g; P.focusTitle(); return; }
    var p = r.parts;
    var html = !p.length ? vDashboard() : p[0] === 'utilisateurs' ? (p[1] ? vUser(r) : vUsers(r)) : p[0] === 'foyers' ? vHouseholds(r) : p[0] === 'analyses' ? vAnalytics(r) : p[0] === 'securite' ? vAudit(r) : p[0] === 'configuration' ? vConfig(r) : shell('', '<div class="denied"><h1>Page introuvable</h1><a class="btn btn-secondary" href="#/">Tableau de bord</a></div>');
    var keepFocus = P.memory.keepFocus; P.memory.keepFocus = null;
    root.innerHTML = html;
    var h1 = root.querySelector('main h1');
    document.title = (h1 ? h1.textContent : 'Superadmin') + ' · Teka Edu Superadmin (prototype)';
    if (keepFocus && document.getElementById(keepFocus)) document.getElementById(keepFocus).focus();
    else if (r.q.foyer && document.getElementById('h-hd')) { var h = document.getElementById('h-hd'); h.setAttribute('tabindex', '-1'); h.focus(); }
    else P.focusTitle();
  }

  var ACT = {
    menu: function (b) { var sa = document.getElementById('sa'); var open = !sa.classList.contains('nav-open'); sa.classList.toggle('nav-open', open); b.setAttribute('aria-expanded', open ? 'true' : 'false'); if (open) document.querySelector('.sa-nav a').focus(); },
    logout: function () { P.confirm({ title: 'Se déconnecter de l’administration ?', body: '<p>La session administrateur sera révoquée sur cet appareil.</p>', confirmLabel: 'Se déconnecter' }).then(function (r) { if (r) { P.setScenario('visitor'); render(); } }); },
    simLogin: function () { P.setScenario('superadmin'); render(); },
    mfaStep: function () { P.requireRecentAuth({ admin: true }).then(function (ok) { if (ok) { P.setScenario('superadmin'); P.memory.recentAuthAt = Date.now(); P.memory.recentAuthMfa = true; render(); } }); },
    suspend: function (b) {
      var u = user(b.getAttribute('data-user'));
      adminAction('admin:user_suspend', { targetUserId: u.id }, { title: 'Suspendre ' + u.email + ' ?', danger: true, confirm: 'Suspendre le compte', auditCode: 'account.suspend', category: 'suspension', conflictFlag: 'userConflict', done: 'Compte suspendu ; sessions révoquées.',
        body: '<ul class="list-dots"><li>Toutes ses sessions sont révoquées immédiatement.</li><li>La connexion est bloquée jusqu’à réactivation.</li><li>Foyers, profils et historiques sont conservés ; rien n’est supprimé.</li></ul>',
        apply: function () { var o = S.userOverrides[u.id] = S.userOverrides[u.id] || {}; o.status = 'suspended'; o.sessionsRevokedAt = P.TODAY; o.version = (o.version || 1) + 1; P.save(); } });
    },
    reactivate: function (b) {
      var u = user(b.getAttribute('data-user'));
      adminAction('admin:user_reactivate', { targetUserId: u.id }, { title: 'Réactiver ' + u.email + ' ?', confirm: 'Réactiver', auditCode: 'account.reactivate', category: 'suspension', conflictFlag: 'userConflict', done: 'Compte réactivé.', body: '<p>La personne pourra se reconnecter. Aucune session n’est rétablie.</p>',
        apply: function () { var o = S.userOverrides[u.id] = S.userOverrides[u.id] || {}; o.status = 'active'; o.version = (o.version || 1) + 1; P.save(); } });
    },
    revoke: function (b) {
      var u = user(b.getAttribute('data-user'));
      adminAction('admin:session_revoke', { targetUserId: u.id }, { title: 'Révoquer toutes les sessions de ' + u.email + ' ?', confirm: 'Révoquer', auditCode: 'session.revoke_all', category: 'session', done: 'Sessions révoquées.', body: '<p>Tous ses appareils seront déconnectés. Le compte reste actif.</p>',
        apply: function () { var o = S.userOverrides[u.id] = S.userOverrides[u.id] || {}; o.sessionsRevokedAt = P.TODAY; P.save(); } });
    },
    verify: function (b) {
      var u = user(b.getAttribute('data-user'));
      adminAction('admin:send_verification', { targetUserId: u.id }, { title: 'Renvoyer le lien de vérification ?', confirm: 'Renvoyer', auditCode: 'auth.verification.resent', category: 'security', done: 'Lien renvoyé (simulation, aucun e-mail).', body: '<p>Un nouveau lien partira à l’adresse du compte. Le lien n’est jamais affiché ici.</p>', apply: function () {} });
    },
    resetlink: function (b) {
      var u = user(b.getAttribute('data-user'));
      adminAction('admin:send_reset_link', { targetUserId: u.id }, { title: 'Envoyer un lien de réinitialisation ?', confirm: 'Envoyer', auditCode: 'auth.reset.admin_triggered', category: 'security', done: 'Lien envoyé (simulation, aucun e-mail).', body: '<p>La personne recevra un lien à usage unique, valable 30 minutes, et choisira elle-même son mot de passe. Vous ne voyez ni le lien ni le mot de passe.</p>', apply: function () {} });
    },
    exportreq: function (b) {
      var u = user(b.getAttribute('data-user'));
      adminAction('admin:export_process', { targetUserId: u.id }, { title: 'Préparer l’export de ' + u.email + ' ?', confirm: 'Préparer l’export', auditCode: 'privacy.export.prepared', category: 'privileged', done: 'Export lancé ; le lien sera envoyé au titulaire.', body: '<p>L’export est produit pour le titulaire et envoyé à son adresse vérifiée par un lien expirant. L’administration ne voit pas son contenu.</p>', apply: function () {} });
    },
    deletion: function () {
      P.openDialog('<h2 id="dlg-title">Pas encore possible</h2><p>Le délai de rétractation de 7 jours court jusqu’au 27 octobre 2026. Le titulaire peut encore annuler sa demande.</p><p class="small muted">Après le délai : suppression du compte, de ses foyers (s’il en est le seul propriétaire) et des données des enfants associées ; les sauvegardes chiffrées expirent sous 35 jours ; le journal d’audit garde seulement l’identifiant pseudonyme.</p><div class="dialog-actions"><button class="btn btn-primary" type="button" data-close>Fermer</button></div>');
    },
    demote: function (b) {
      var u = user(b.getAttribute('data-user'));
      adminAction('admin:role_superadmin_revoke', { targetUserId: u.id }, { title: 'Retirer le rôle Superadmin de ' + u.email + ' ?', danger: true, confirm: 'Retirer le rôle', auditCode: 'role.superadmin.revoke', category: 'role', conflictFlag: 'userConflict', done: 'Rôle Superadmin retiré.', body: '<p>Il doit rester au moins un Superadmin qualifié (actif, adresse vérifiée, second facteur). En production, le serveur devra le vérifier dans une transaction sérialisée ; ce prototype ne fait que le simuler.</p>',
        apply: function () { var o = S.userOverrides[u.id] = S.userOverrides[u.id] || {}; o.roles = u.roles.filter(function (x) { return x !== 'superadmin'; }); o.roleRevoked = true; o.version = (o.version || 1) + 1; P.save(); } });
    },
    pedGrant: function (b) {
      var u = user(b.getAttribute('data-user'));
      adminAction('admin:role_pedagogical', { targetUserId: u.id }, { title: 'Accorder le rôle pédagogique à ' + u.email + ' ?', confirm: 'Accorder', auditCode: 'role.pedagogical.grant', category: 'role', conflictFlag: 'userConflict', done: 'Rôle pédagogique accordé.', body: '<p>Accès à l’édition des contenus seulement. Aucun accès aux familles. N’accorde pas l’acceptation finale des paquets mensuels. Le second facteur deviendra obligatoire pour ce compte.</p>',
        apply: function () { var o = S.userOverrides[u.id] = S.userOverrides[u.id] || {}; o.roles = u.roles.concat(['pedagogical_admin']); o.version = (o.version || 1) + 1; P.save(); } });
    },
    pedRevoke: function (b) {
      var u = user(b.getAttribute('data-user'));
      adminAction('admin:role_pedagogical', { targetUserId: u.id }, { title: 'Retirer le rôle pédagogique de ' + u.email + ' ?', confirm: 'Retirer', auditCode: 'role.pedagogical.revoke', category: 'role', conflictFlag: 'userConflict', done: 'Rôle pédagogique retiré.', body: '<p>Ses brouillons restent dans l’historique éditorial.</p>',
        apply: function () { var o = S.userOverrides[u.id] = S.userOverrides[u.id] || {}; o.roles = u.roles.filter(function (x) { return x !== 'pedagogical_admin'; }); o.version = (o.version || 1) + 1; P.save(); } });
    },
    supportAccess: function () {
      P.openDialog('<h2 id="dlg-title">Accès de support à un foyer</h2><p><strong>Non disponible dans le MVP proposé.</strong> Le Superadmin ne peut ni ouvrir les dossiers d’un foyer ni se connecter à la place d’un parent.</p><p>Si un accès devient nécessaire plus tard, la conception proposée est :</p><ul class="list-dots"><li>demande motivée, consentement explicite du propriétaire du foyer dans l’application ;</li><li>accès en lecture seule, limité à un enfant et à une durée courte (par exemple 24 h) ;</li><li>visible par le propriétaire, journalisé, révocable à tout moment.</li></ul><div class="dialog-actions"><button class="btn btn-primary" type="button" data-close>Fermer</button></div>');
    },
    csv: function () {
      var q = P.parseHash().q;
      var rg = RANGES[q.periode] ? RANGES[q.periode] : RANGES.w8;
      var levels = q.niveau ? [q.niveau] : ['PS', 'GS'];
      var cohort = COHORTS.indexOf(q.cohorte) >= 0 ? q.cohorte : '';
      var meta = function (m, grain, co) { return { metric: m, levels: levels, cohort: co, release: PL.release.id, grain: grain }; };
      var sl = function (t) { return { rows: t.rows.slice(rg[0], rg[1]), k: t.k }; };
      // Same release, same filters and masks as the screen: weekly cells for the
      // chosen range, level and cohort; calendar months for the chosen level
      // (all cohorts, independent of the week range, as on screen).
      var csv = M.aggregateCsv(meta('journees_apprentissage', 'semaine_iso', cohort), sl(learnTable(cohort || null, 'days'))) +
        M.aggregateCsv(meta('seances_terminees', 'semaine_iso', cohort), sl(learnTable(cohort || null, 'sessions')), true) +
        M.aggregateCsv(meta('journees_apprentissage', 'mois_civil', 'toutes'), monthTable('days'), true) +
        M.aggregateCsv(meta('seances_terminees', 'mois_civil', 'toutes'), monthTable('sessions'), true);
      var fname = 'teka-agregats-fictifs_' + PL.release.id + '_' + (q.niveau || 'PS-GS') + '_cohorte-' + (cohort || 'toutes') + '_' + (rg === RANGES.w4 ? '4' : '8') + '-semaines.csv';
      var proceed = function () {
        var nRows = csv.trim().split('\n').length - 1;
        P.openDialog('<h2 id="dlg-title">Export CSV agrégé</h2><p>Publication <span class="mono">' + esc(PL.release.id) + '</span>. Exactement les cellules affichées avec les filtres actuels : ' + esc(rg[2]) + ', ' + esc(levels.join(' + ')) + ', cohorte ' + esc(cohort || 'toutes') + ' pour les semaines ; niveau seulement pour les mois civils (toutes cohortes). Une cellule masquée est écrite « masqué (confidentialité) », sans valeur ni motif.</p><ul class="list-dots small"><li>Exclus : adresses e-mail, identifiants de foyers ou d’enfants, prénoms, observations, horodatages fins.</li><li>Mêmes masques qu’à l’écran, issus de la même publication figée (en production : calculés une seule fois par le serveur).</li></ul><p class="small">Aperçu complet (' + nRows + ' lignes) :</p><pre class="record" tabindex="0" aria-label="Aperçu du fichier">' + esc(csv) + '</pre><div class="dialog-actions"><button class="btn btn-secondary" type="button" data-close>Fermer</button><button class="btn btn-primary" type="button" id="csv-dl">' + ic('download') + 'Télécharger (fichier fictif)</button></div>', { className: 'dialog-wide' });
        document.getElementById('csv-dl').addEventListener('click', function () {
          var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' }); var url = URL.createObjectURL(blob);
          var a = document.createElement('a'); a.href = url; a.download = fname; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
          P.audit('analytics.export.csv', 'agg:journees_apprentissage', 'succès', 'Export agrégé (simulation)', 'privileged');
        });
      };
      var d = P.can('admin:analytics_export', {});
      if (d.code === 'recent_auth_required') P.requireRecentAuth({ admin: true }).then(function (ok) { if (ok) proceed(); }); else if (d.allow) proceed(); else denyDialog(d);
    },
    contentVis: function (b) {
      var p = S.packages.filter(function (x) { return x.month === b.getAttribute('data-month'); })[0];
      var hide = !p.opsHidden;
      adminAction('admin:content_visibility', { revisionAccepted: p.state === 'owner_accepted' || p.state === 'published_local', revisionId: 'pkg:' + p.month + '-r' + p.revision }, { title: (hide ? 'Masquer en urgence ' : 'Rétablir ') + p.label + ' (r' + p.revision + ') ?', danger: hide, confirm: hide ? 'Masquer' : 'Rétablir', auditCode: hide ? 'content.emergency_hide' : 'content.emergency_restore', category: 'publication', target: 'pkg:' + p.month + '-r' + p.revision, done: hide ? 'Révision masquée en urgence.' : 'Révision rétablie.',
        body: '<p>' + (hide ? 'Les familles ne verront plus ces leçons jusqu’au rétablissement. La révision acceptée n’est pas modifiée ; une correction passera par une nouvelle révision et une nouvelle décision du responsable.' : 'La révision acceptée redevient visible selon la décision du responsable.') + '</p>',
        apply: function () { p.opsHidden = hide; P.save(); } });
    },
    cfgReset: function () { P.memory.cfgDraft = null; render(); P.announce('Modifications annulées.'); }
  };
  var FORMS = {
    userFilter: function (f) { go('#/utilisateurs' + qs({ q: f.q.value.trim(), statut: f.statut.value, role: f.role.value, tri: f.tri.value })); },
    hhFilter: function (f) { go('#/foyers' + qs({ q: f.q.value.trim(), statut: f.statut.value })); },
    anaFilter: function (f) { go('#/analyses' + qs({ periode: f.periode.value === 'w8' ? '' : f.periode.value, niveau: f.niveau.value, cohorte: f.cohorte.value })); },
    auditFilter: function (f) { go('#/securite' + qs({ cat: f.cat.value, res: f.res.value, q: f.q.value.trim() })); },
    config: function () {
      var d = P.can('admin:config_update', {});
      var proceed = function () {
        P.confirm({ title: 'Enregistrer la configuration ?', reason: true, confirmLabel: 'Enregistrer v' + (S.config.version + 1), body: '<p>' + changes() + ' modification(s). L’enregistrement envoie la version de départ (v' + S.config.version + ') ; si quelqu’un a modifié la configuration entre-temps, rien n’est écrasé.</p>' }).then(function (r) {
          if (!r) return;
          if (S.flags.configConflict) {
            S.flags.configConflict = false; S.config.version += 1; S.config.updatedBy = 'usr_SA2'; S.config.updatedAt = P.TODAY + ' 09:41'; P.save();
            P.audit('config.update', 'config:platform', 'conflit', 'Version périmée : modification refusée', 'config');
            P.openDialog('<h2 id="dlg-title">Conflit de version</h2><p>Un autre Superadmin (usr_SA2) a enregistré la v' + S.config.version + ' pendant votre modification. Vos changements n’ont pas été appliqués ; ils sont toujours affichés pour que vous puissiez les revoir.</p><p class="small muted">Réponse simulée : 409 version_conflict.</p><div class="dialog-actions"><button class="btn btn-primary" type="button" data-close>Revoir sur la nouvelle version</button></div>');
            render(); return;
          }
          var draft = P.memory.cfgDraft; draft.version = S.config.version + 1; draft.updatedAt = P.TODAY + ' (cette visite)'; draft.updatedBy = P.actor().userId;
          S.config = JSON.parse(JSON.stringify(draft)); P.memory.cfgDraft = null; P.save();
          P.audit('config.update', 'config:platform', 'succès', r.reason, 'config'); render(); P.announce('Configuration enregistrée en v' + S.config.version + '.');
        });
      };
      if (d.code === 'recent_auth_required') P.requireRecentAuth({ admin: true }).then(function (ok) { if (ok) proceed(); }); else if (d.allow) proceed(); else denyDialog(d);
    }
  };

  root.addEventListener('click', function (e) {
    var b = e.target.closest('[data-act]');
    if (!b) { var sa = document.getElementById('sa'); if (sa && sa.classList.contains('nav-open') && !e.target.closest('.sa-nav')) { sa.classList.remove('nav-open'); } return; }
    if (b.getAttribute('aria-disabled') === 'true') { var why = document.getElementById(b.getAttribute('aria-describedby')); P.announce(why ? why.textContent : 'Action indisponible.'); if (b.getAttribute('data-act') !== 'deletion') { P.audit('admin.action.blocked', b.getAttribute('data-user') || '-', 'refusé', 'Action interdite sur ce compte', 'failure'); } else ACT.deletion(); return; }
    var fn = ACT[b.getAttribute('data-act')]; if (fn) fn(b, e);
  });
  root.addEventListener('submit', function (e) { var f = e.target.closest('[data-form]'); if (!f) return; e.preventDefault(); FORMS[f.getAttribute('data-form')](f); });
  root.addEventListener('change', function (e) {
    var el = e.target, path = el.getAttribute('data-cfg');
    if (!path) return;
    var v = el.type === 'checkbox' ? el.checked : el.value;
    setPath(cfg(), path, v);
    if (el.type === 'checkbox') { var lab = el.parentNode.lastChild; if (lab && lab.nodeType === 3) lab.textContent = el.checked ? 'Activé' : 'Désactivé'; }
    updateSaveBar();
  });
  function updateSaveBar() {
    var n = changes();
    var bar = document.querySelector('.sticky-save');
    if (!bar) return;
    bar.querySelector('p').innerHTML = n ? '<strong>' + n + ' modification(s) non enregistrée(s).</strong> Version de départ : v' + S.config.version + '.' : 'Aucune modification.';
    bar.querySelectorAll('button').forEach(function (b) { b.disabled = !n; });
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { var sa = document.getElementById('sa'); if (sa && sa.classList.contains('nav-open')) { sa.classList.remove('nav-open'); var b = document.querySelector('.sa-menu-btn'); if (b) { b.setAttribute('aria-expanded', 'false'); b.focus(); } } } });
  window.addEventListener('hashchange', render);
  render();
})();
