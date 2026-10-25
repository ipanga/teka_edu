/* Teka Edu · Phase 2B editorial administration prototype (/pedagogie).
   SIMULATION of the accepted monthly approval protocol
   (docs/pedagogy/MONTHLY_APPROVAL_PROTOCOL.md): no lesson exists, no package
   is real, nothing is published. Pedagogical administrators edit; only the
   project's EDITORIAL OWNER capability records the final acceptance (distinct
   from a household owner and from a Superadmin). No family data here. */
(function () {
  'use strict';
  var P = window.P2B, M = window.TekaModel, esc = P.esc, fr = P.fr, ic = P.icon, S = P.state;
  var root = document.getElementById('app');
  var MONTHS = [['2026-09', 'septembre 2026', 22], ['2026-10', 'octobre 2026', 22], ['2026-11', 'novembre 2026', 21], ['2026-12', 'décembre 2026', 22], ['2027-01', 'janvier 2027', 19], ['2027-02', 'février 2027', 20], ['2027-03', 'mars 2027', 23], ['2027-04', 'avril 2027', 21], ['2027-05', 'mai 2027', 20], ['2027-06', 'juin 2027', 21], ['2027-07', 'juillet 2027', 2]];
  var STATES = [['draft', 'Brouillon'], ['in_review', 'En revue'], ['changes_requested', 'Corrections demandées'], ['ready_for_owner', 'Prêt pour le responsable'], ['owner_accepted', 'Accepté par le responsable'], ['published_local', 'Publié (application locale)']];
  var SLABEL = {}; STATES.forEach(function (s) { SLABEL[s[0]] = s[1]; }); SLABEL.not_started = 'Non commencé';

  function pkg() {
    var p = S.packages[0];
    if (!p.history) {
      p.history = [{ rev: 1, state: 'changes_requested', note: 'Revue Codex (simulation) : accent manquant dans une consigne GS ; corrections demandées.' }, { rev: 2, state: 'ready_for_owner', note: 'Corrections appliquées ; les quatre contrôles passent (simulation).' }];
      p.acceptance = null; p.corrections = [];
    }
    return p;
  }
  function hashFor(rev) { return 'sha256:SIMULATION-2026-09-r' + rev + '-' + ('0000000' + (rev * 7919).toString(16)).slice(-8) + '…'; }
  function can(action) { return P.can(action, {}); }

  function shell(cur, body) {
    var a = P.actor();
    var roles = a.globalRoles.map(function (r) { return { pedagogical_admin: 'Administration pédagogique', editorial_owner: 'Responsable éditorial du projet' }[r]; }).filter(Boolean);
    return P.strip() + '<div class="ed"><header class="ed-bar"><span class="brand-name">Teka Edu</span><span class="ed-title">Administration pédagogique</span>' +
      '<nav aria-label="Administration pédagogique">' + [['paquets', 'Paquets mensuels', '#/'], ['paquet', 'Septembre 2026', '#/paquet/2026-09'], ['illustrations', 'Illustrations', '#/illustrations'], ['roles', 'Rôles et capacités', '#/roles']].map(function (n) { return '<a href="' + n[2] + '"' + (cur === n[0] ? ' aria-current="page"' : '') + '>' + fr(n[1]) + '</a>'; }).join('') + '</nav>' +
      '<span class="small">' + esc(a.email) + ' · ' + roles.map(fr).join(', ') + '</span><button class="btn btn-quiet btn-sm" type="button" data-act="logout">' + ic('logout') + 'Déconnexion</button></header>' +
      '<main id="main" class="view">' + body + '</main></div>';
  }
  function gate() {
    var a = P.actor();
    var bare = function (inner) { return P.strip() + '<main id="main" class="view" style="max-width:760px">' + inner + '</main>'; };
    if (!a) return bare('<div class="denied"><span class="icon-wrap">' + ic('lock', 'icon-lg') + '</span><h1>Connexion requise</h1><p>Espace réservé aux rôles pédagogiques.</p><a class="btn btn-secondary" href="../index.html#scenarios">Choisir un scénario</a></div>');
    var d = can('curriculum:read_draft');
    if (!d.allow) {
      var isSuper = a.globalRoles.indexOf('superadmin') >= 0;
      return bare('<div class="denied" role="alert"><span class="icon-wrap">' + ic('ban', 'icon-lg') + '</span><h1>Accès refusé</h1><p>' + (isSuper ? 'Le rôle Superadmin n’inclut pas l’édition pédagogique. Un rôle pédagogique distinct, accordé et journalisé, est nécessaire.' : 'Ce compte n’a pas de rôle pédagogique.') + '</p>' + P.serverNote(d.status, d.code) + '<a class="btn btn-secondary" href="' + (isSuper ? '../admin/index.html#/' : '../famille/index.html#/app/aujourdhui') + '">Revenir</a></div>');
    }
    return null;
  }

  function vOverview() {
    var p = pkg();
    var rows = MONTHS.map(function (m, i) {
      var st = i === 0 ? p.state : 'not_started';
      return '<tr><th scope="row">' + (i === 0 ? '<a href="#/paquet/2026-09">' + esc(m[1]) + '</a>' : esc(m[1])) + '</th><td>' + esc(SLABEL[st]) + '</td><td>' + (i === 0 ? 'r' + p.revision : '—') + '</td><td>' + (m[2] * 2) + '</td><td class="wrap">' + (i === 0 ? '' : i === 1 ? 'Démarre seulement sur instruction explicite après l’acceptation de septembre. Aucune génération automatique.' : 'Après le mois précédent.') + '</td></tr>';
    }).join('');
    return shell('paquets', '<div class="page-head"><h1>Paquets mensuels</h1><p class="lede">Un mois à la fois, PS et GS ensemble. Le mois suivant ne commence qu’après l’acceptation explicite du responsable éditorial du projet.</p></div><div class="stack-lg">' +
      '<div class="notice notice-ochre" role="note">' + ic('info') + '<p><strong>Simulation de flux.</strong> Dans le projet réel, aucun paquet mensuel n’existe et aucune leçon n’est rédigée. Les états ci-dessous sont fictifs.</p></div>' +
      '<p class="priv-note">' + ic('shield') + '<span>Cet espace ne donne accès à aucun compte parent, foyer, profil d’enfant, séance ou observation.</span></p>' +
      '<div class="table-wrap"><table class="data"><caption class="sr-only">Paquets mensuels 2026-2027</caption><thead><tr><th scope="col">Mois</th><th scope="col">État</th><th scope="col">Révision</th><th scope="col">Créneaux prévus</th><th scope="col">Note</th></tr></thead><tbody>' + rows + '</tbody></table></div></div>');
  }

  function vPackage() {
    var p = pkg();
    var isPed = can('curriculum:new_revision').allow;
    var od = can('curriculum:record_owner_acceptance');
    var isOwner = od.allow || od.code === 'recent_auth_required'; // capability held; fresh re-auth asked at submit
    var idx = STATES.map(function (s) { return s[0]; }).indexOf(p.state);
    var flow = '<ol class="state-flow" aria-label="États du paquet">' + STATES.map(function (s, i) { return '<li class="' + (i < idx ? 'is-past' : i === idx ? 'is-current' : '') + '"' + (i === idx ? ' aria-current="step"' : '') + '>' + fr(s[1]) + '</li>'; }).join('') + '<li class="is-blocked">Production : autorisation séparée</li></ol>';
    var gates = [['Pédagogique', 'Liste de contrôle par leçon, fidélité à la matrice, EVAR'], ['Linguistique', 'Français correct et naturel, anglais limité et signalé'], ['Technique', 'Schéma, dates éligibles, une leçon par niveau et par date'], ['Médias', 'Illustrations Codex, textes alternatifs, impression A4']];
    var acc = p.acceptance;
    var record = acc ? '<pre class="record" tabindex="0" aria-label="Enregistrement de la décision">Paquet : TK-PKG-2026-09-PS+GS (simulation)\nRévision liée : r' + acc.rev + ' · ' + esc(acc.hash) + '   # liée par le système, jamais saisie par le responsable\nMots du responsable (tels quels) : « ' + esc(acc.words) + ' »\nDécision : ' + esc(acc.decision) + '\nVisibilité : ' + esc(acc.scope) + '\nExécution en production : NON autorisée par cet enregistrement (autorisation séparée, explicite et récente)\nClarification demandée : non\nDate (Africa/Kinshasa) : ' + esc(P.TODAY) + (acc.invalidatedBy ? '\nÉTAT : INVALIDÉE par la révision r' + acc.invalidatedBy + ' (nouvelle revue nécessaire)' : '') + '</pre>' : '';
    var actions = '';
    if (isPed) {
      actions += '<section class="card stack" aria-labelledby="h-ped"><h2 id="h-ped">Actions de l’administration pédagogique</h2>' +
        (p.state === 'ready_for_owner' || p.state === 'in_review' || p.state === 'changes_requested' ? '<form class="stack" data-form="corr" novalidate><div id="corr-errors"></div><div class="field"><label for="corr-text">Correction demandée</label><span class="hint" id="corr-hint">Décrivez précisément la correction. Ne peut pas être vide.</span><textarea class="textarea" id="corr-text" aria-describedby="corr-hint" maxlength="500"></textarea></div><div class="row"><button class="btn btn-secondary" type="submit">Demander des corrections</button></div></form>' : '') +
        '<div class="row">' + (p.state === 'changes_requested' || p.state === 'in_review' ? '<button class="btn btn-primary" type="button" data-act="submit">Soumettre au responsable (quatre contrôles OK)</button>' : '') +
        '<button class="btn btn-secondary" type="button" data-act="newrev">Créer la révision r' + (p.revision + 1) + '</button></div>' +
        '<p class="small muted">Une nouvelle révision crée un nouveau manifeste ; toute acceptation de la révision précédente est invalidée et le paquet revient en revue. L’ancienne révision reste dans l’historique.</p>' +
        '<div class="cap-box"><strong>Acceptation finale : non disponible pour ce rôle.</strong><p class="small">Seule la capacité « responsable éditorial du projet » enregistre la décision. Ni l’administration pédagogique, ni un Superadmin, ni un propriétaire de foyer ne l’ont automatiquement.</p></div></section>';
    }
    if (isOwner) {
      actions += '<section class="card stack" aria-labelledby="h-own"><h2 id="h-own">Décision du responsable éditorial du projet</h2>' +
        (p.state === 'ready_for_owner' ? '<p>Révision présentée : <strong>r' + p.revision + '</strong> · <span class="mono">' + esc(hashFor(p.revision)) + '</span>. Vous n’avez rien à recopier : le système lie votre réponse à cette révision.</p>' +
          '<form class="stack" data-form="accept" novalidate><div id="acc-errors"></div><div class="field"><label for="acc-words">Votre décision, avec vos propres mots</label><span class="hint" id="acc-hint">Par exemple « J’accepte le paquet de septembre ». Aucune formule imposée.</span><textarea class="textarea" id="acc-words" aria-describedby="acc-hint" maxlength="500"></textarea></div>' +
          '<fieldset><legend class="legend">Décision</legend><div class="choices"><label class="choice"><input type="radio" id="acc-d1" name="acc-d" value="ACCEPTÉ" checked><span>Accepté</span></label><label class="choice"><input type="radio" name="acc-d" value="REFUSÉ"><span>Refusé</span></label></div></fieldset>' +
          '<fieldset><legend class="legend">Visibilité (fait partie de la même décision)</legend><div class="choices choices-stack"><label class="choice"><input type="radio" name="acc-v" value="Application parent locale (par défaut)" checked><span>Disponible dans l’application des familles (par défaut)</span></label><label class="choice"><input type="radio" name="acc-v" value="Plus restreinte : acceptée, pas encore affichée"><span>Acceptée, mais pas encore affichée</span></label></div></fieldset>' +
          '<p class="small"><strong>Production :</strong> cette décision n’autorise jamais un déploiement en production. Celui-ci demande une autorisation séparée, explicite et récente, hors de cette interface.</p>' +
          '<div class="row"><button class="btn btn-primary" type="submit">Enregistrer la décision</button></div></form>' :
          '<p class="muted">' + (acc && !acc.invalidatedBy ? 'Décision enregistrée ci-dessous.' : 'Aucune révision n’est présentée pour décision (état : ' + esc(SLABEL[p.state]) + ').') + '</p>') + '</section>';
    }
    var body = '<div class="page-head"><a class="back-link" href="#/">' + ic('back') + 'Paquets mensuels</a><p class="eyebrow">Simulation · aucune leçon réelle</p><h1>Paquet de septembre 2026</h1>' + flow + '</div>' +
      (p.opsHidden ? '<div class="notice notice-danger" role="status">' + ic('alert') + '<p>Masqué temporairement par l’exploitation (urgence). La révision acceptée r' + p.revision + ' reste inchangée ; une correction passe par une nouvelle révision et une nouvelle décision.</p></div>' : '') +
      '<div class="split"><div class="stack-lg"><section class="card stack" aria-labelledby="h-man"><h2 id="h-man">Manifeste (révision r' + p.revision + ')</h2><dl class="kv-table"><dt>Empreinte</dt><dd class="mono">' + esc(hashFor(p.revision)) + '</dd><dt>Créneaux prévus</dt><dd>PS 22 + GS 22 = 44</dd><dt>Leçons rédigées</dt><dd>0 (simulation du flux seulement)</dd><dt>Recommandation Codex</dt><dd>GO (simulation) · une recommandation, jamais une acceptation</dd></dl></section>' +
      '<section class="card stack" aria-labelledby="h-gates"><h2 id="h-gates">Quatre contrôles</h2>' + gates.map(function (g) { return '<div class="gate">' + ic('checkCircle') + '<div><strong>' + fr(g[0]) + '</strong><p class="small muted">' + fr(g[1]) + '</p></div><span class="pill pill-ok">OK (simulé)</span></div>'; }).join('') + '</section>' +
      (record ? '<section class="card stack" aria-labelledby="h-rec"><h2 id="h-rec">Enregistrement de la décision</h2>' + (acc.invalidatedBy ? '<div class="notice notice-danger" role="alert">' + ic('alert') + '<p>Acceptation invalidée : la révision r' + acc.invalidatedBy + ' a modifié le paquet après la décision. Elle doit repasser les contrôles et être présentée à nouveau.</p></div>' : '') + record + '</section>' : '') +
      '<section class="card stack" aria-labelledby="h-hist"><h2 id="h-hist">Historique des révisions</h2><ul class="history">' + p.history.slice().reverse().map(function (h) { return '<li><div><strong>r' + h.rev + '</strong> · ' + fr(SLABEL[h.state] || h.state) + '<p class="small muted">' + fr(h.note) + '</p></div></li>'; }).join('') + '</ul></section></div>' +
      '<div class="stack-lg">' + actions + '<section class="card stack" aria-labelledby="h-next"><h2 id="h-next">Mois suivant</h2><p>Octobre 2026 : non commencé. Sa rédaction démarre seulement sur instruction explicite, après l’acceptation de septembre. Rien n’est généré automatiquement.</p></section></div></div>';
    return shell('paquet', body);
  }

  function vIllustrations() {
    var media = window.TEKA_DATA.media;
    var rows = Object.keys(media).map(function (k) {
      var m = media[k];
      return '<div class="media-row"><img src="../../phase2/' + m.srcset[0][0] + '" width="120" height="' + Math.round(120 * m.h / m.w) + '" alt="' + esc(m.alt) + '"><div><strong class="mono">' + esc(m.name) + '</strong><p class="small">' + m.w + ' × ' + m.h + ' px · dérivés WebP ' + m.srcset.map(function (s) { return s[1]; }).join(' / ') + '</p><p class="small muted">Original généré par Codex (outil natif). Provenance, empreintes et invites : <span class="mono">prototypes/phase2/assets/manifest.json</span>.</p></div></div>';
    }).join('');
    return shell('illustrations', '<div class="page-head"><h1>Illustrations</h1><p class="lede">Seul Codex génère les illustrations éducatives. Les trois originaux existants sont réutilisés sans modification.</p></div><section class="card">' + rows + '</section>');
  }

  function vRoles() {
    var rows = [
      ['Rédiger, réviser, demander des corrections', 'Oui', 'Non (sauf rôle distinct)', 'Non', 'Non'],
      ['Soumettre une révision au responsable', 'Oui', 'Non', 'Non', 'Non'],
      ['Enregistrer l’acceptation finale (mots du responsable)', 'Non', 'Non', 'Oui', 'Non'],
      ['Autoriser la production', 'Non', 'Non', 'Non (autorisation séparée hors interface)', 'Non'],
      ['Voir comptes, foyers, enfants, observations', 'Non', 'Comptes et agrégats seulement', 'Non', 'Son propre foyer seulement']
    ];
    return shell('roles', '<div class="page-head"><h1>Rôles et capacités</h1><p class="lede">Le responsable éditorial du projet (acceptation finale du contenu) n’est pas un « propriétaire de foyer » : ce sont deux portées différentes.</p></div><div class="table-wrap"><table class="data"><caption class="sr-only">Capacités éditoriales par rôle</caption><thead><tr><th scope="col">Action</th><th scope="col">Admin. pédagogique</th><th scope="col">Superadmin</th><th scope="col">Responsable éditorial du projet</th><th scope="col">Propriétaire de foyer</th></tr></thead><tbody>' +
      rows.map(function (r) { return '<tr><th scope="row" class="wrap">' + fr(r[0]) + '</th>' + r.slice(1).map(function (c) { return '<td class="wrap">' + fr(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>');
  }

  function render() {
    var r = P.parseHash();
    var g = gate();
    root.innerHTML = g || (r.parts[0] === 'paquet' ? vPackage() : r.parts[0] === 'illustrations' ? vIllustrations() : r.parts[0] === 'roles' ? vRoles() : vOverview());
    var h1 = root.querySelector('main h1');
    document.title = (h1 ? h1.textContent : 'Pédagogie') + ' · Teka Edu pédagogie (prototype)';
    P.focusTitle();
  }
  function focusOutcome(id) { var el = document.getElementById(id); if (el) { el.setAttribute('tabindex', '-1'); el.focus(); } }

  var ACT = {
    logout: function () { P.confirm({ title: 'Se déconnecter ?', body: '<p>La session sera révoquée sur cet appareil.</p>', confirmLabel: 'Se déconnecter' }).then(function (r) { if (r) { P.setScenario('visitor'); render(); } }); },
    submit: function () {
      var p = pkg(); p.state = 'ready_for_owner'; p.history.push({ rev: p.revision, state: 'ready_for_owner', note: 'Soumis au responsable après les quatre contrôles (simulation).' });
      P.audit('curriculum.submitted', 'pkg:2026-09-r' + p.revision, 'succès', 'Soumission au responsable', 'publication'); P.save(); render(); P.announce('Révision soumise au responsable éditorial.');
    },
    newrev: function () {
      var p = pkg();
      P.confirm({ title: 'Créer la révision r' + (p.revision + 1) + ' ?', body: '<p>Le manifeste change. ' + (p.acceptance && !p.acceptance.invalidatedBy ? '<strong>L’acceptation enregistrée pour r' + p.revision + ' sera invalidée.</strong> ' : '') + 'Le paquet revient en revue.</p>', confirmLabel: 'Créer la révision' }).then(function (ok) {
        if (!ok) return;
        p.revision += 1; p.state = 'in_review';
        if (p.acceptance && !p.acceptance.invalidatedBy) p.acceptance.invalidatedBy = p.revision;
        p.history.push({ rev: p.revision, state: 'in_review', note: 'Nouvelle révision : manifeste modifié' + (p.acceptance ? ' ; acceptation précédente invalidée.' : '.') });
        P.audit('curriculum.revision.created', 'pkg:2026-09-r' + p.revision, 'succès', 'Nouvelle révision', 'publication'); P.save(); render(); P.announce('Révision r' + p.revision + ' créée.');
        if (document.getElementById('h-rec')) focusOutcome('h-rec');
      });
    }
  };
  var FORMS = {
    corr: function (f) {
      var t = f.querySelector('#corr-text');
      if (!t.value.trim()) { P.showErrors(f.querySelector('#corr-errors'), [['corr-text', 'Décrivez la correction demandée.']], 'corr'); return; }
      var p = pkg(); p.state = 'changes_requested'; p.history.push({ rev: p.revision, state: 'changes_requested', note: 'Correction demandée : ' + t.value.trim() });
      P.audit('curriculum.changes_requested', 'pkg:2026-09-r' + p.revision, 'succès', 'Corrections demandées', 'publication'); P.save(); render(); P.announce('Corrections demandées. Créez une nouvelle révision pour les appliquer.');
      focusOutcome('h-hist');
    },
    accept: function (f) {
      var w = f.querySelector('#acc-words');
      if (!w.value.trim()) { P.showErrors(f.querySelector('#acc-errors'), [['acc-words', 'Écrivez votre décision avec vos propres mots.']], 'acc'); return; }
      var words = w.value.trim();
      var decision = f.querySelector('input[name=acc-d]:checked').value;
      var scope = f.querySelector('input[name=acc-v]:checked').value;
      var d = can('curriculum:record_owner_acceptance');
      if (d.code === 'recent_auth_required') {
        // The final decision is a sensitive act: fresh re-authentication first.
        P.requireRecentAuth({ admin: true }).then(function (ok) { if (ok) record(words, decision, scope); });
        return;
      }
      if (!d.allow) { P.showErrors(f.querySelector('#acc-errors'), [['acc-words', 'Capacité de responsable éditorial requise.']], 'acc'); return; }
      record(words, decision, scope);
    }
  };
  function record(words, decision, scope) {
      var p = pkg();
      p.acceptance = { words: words, decision: decision, scope: scope, rev: p.revision, hash: hashFor(p.revision), invalidatedBy: null };
      p.state = decision === 'REFUSÉ' ? 'changes_requested' : (scope.indexOf('défaut') >= 0 ? 'published_local' : 'owner_accepted');
      p.history.push({ rev: p.revision, state: p.state, note: 'Décision du responsable enregistrée (' + decision + '), liée à r' + p.revision + '.' });
      P.audit('curriculum.acceptance.recorded', 'pkg:2026-09-r' + p.revision, 'succès', 'Décision du responsable liée à la révision présentée', 'publication'); P.save(); render(); P.announce('Décision enregistrée et liée à la révision r' + p.revision + '.');
      focusOutcome('h-rec');
  }
  root.addEventListener('click', function (e) { var b = e.target.closest('[data-act]'); if (b && ACT[b.getAttribute('data-act')]) ACT[b.getAttribute('data-act')](b); });
  root.addEventListener('submit', function (e) { var f = e.target.closest('[data-form]'); if (!f) return; e.preventDefault(); FORMS[f.getAttribute('data-form')](f); });
  window.addEventListener('hashchange', render);
  render();
})();
