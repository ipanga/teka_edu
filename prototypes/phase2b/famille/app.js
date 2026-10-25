/* Teka Edu · Phase 2B family and public prototype (static, fictional).
   Every account, e-mail, verification, session and server answer here is a
   SIMULATION driven by shared/model.js. No password, token or entered e-mail is
   stored or sent; nothing is installed; no network call is made. */
(function () {
  'use strict';
  var P = window.P2B, M = window.TekaModel, F = window.TEKA_FIX;
  var esc = P.esc, fr = P.fr, ic = P.icon, S = P.state;
  var root = document.getElementById('app');
  var TODAY = P.TODAY;
  var TODAY_LESSON = { PS: 'PS:2026-10-26', GS: 'GS:2026-10-26' };
  var EARLIER = { PS: ['PS:2026-10-22', 'PS:2026-10-21'], GS: ['GS:2026-10-22'] };
  var MEDIA_BASE = '../../phase2/';

  /* ------------------------------------------------------------- helpers */
  function brandMark(size) {
    return '<svg class="brand-mark" viewBox="0 0 32 32" aria-hidden="true"' + (size ? ' width="' + size + '" height="' + size + '"' : '') + '><circle cx="16" cy="16" r="15" fill="#254F43"/><path d="M16 24v-8.5M16 15.5c0-4 2.8-6.5 7-6.5 0 4.2-2.8 6.5-7 6.5ZM16 18c0-3.2-2.3-5.2-6-5.2 0 3.4 2.3 5.2 6 5.2Z" fill="none" stroke="#FAF8F2" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }
  function brand(href) { return '<a class="brand" href="' + (href || '#/') + '" aria-label="Teka Edu, accueil">' + brandMark() + '<span class="brand-name" aria-hidden="true">Teka <em>Edu</em></span></a>'; }
  function img(key, sizes, cls) {
    var m = window.TEKA_DATA.media[key];
    var set = m.srcset.map(function (s) { return MEDIA_BASE + s[0] + ' ' + s[1] + 'w'; }).join(', ');
    return '<img class="' + (cls || '') + '" src="' + MEDIA_BASE + m.srcset[1][0] + '" srcset="' + set + '" sizes="' + sizes + '" width="' + m.w + '" height="' + m.h + '" alt="' + esc(m.alt) + '" decoding="async">';
  }
  function go(hash) { if (location.hash === hash) render(); else location.hash = hash; }
  function idSuffix(id) { return id.split('_')[1]; }
  function lessonOf(key) { return P.lessons()[key]; }
  function levelOf(childId) { var e = P.enrollment(childId); return e ? e.level : null; }
  function nowIso() { return new Date().toISOString().replace(/\.\d+Z$/, 'Z'); }
  function newId(prefix) { return prefix + '_' + Math.random().toString(36).slice(2, 6).toUpperCase(); }
  function activeHousehold() {
    var ms = P.myMemberships();
    if (!ms.length) return null;
    var hit = ms.filter(function (m) { return m.householdId === S.activeHousehold; })[0];
    return hit || ms[0];
  }
  function avatar(c, big) {
    var lv = levelOf(c.id);
    return '<span class="avatar ' + (big ? 'avatar-lg ' : '') + (c.archivedAt ? 'archived' : (lv === 'GS' ? 'gs' : '')) + '" aria-hidden="true">' + esc(c.name.charAt(0)) +
      (lv ? '<span class="lvl-mark ' + (lv === 'GS' ? 'lvl-gs' : 'lvl-ps') + '"></span>' : '') + '</span>';
  }
  function maskEmail(e) { var p = e.split('@'); return p[0].charAt(0) + '•••@' + p[1]; }
  function denied(title, text, code, back) {
    return '<div class="denied" role="alert"><span class="icon-wrap">' + ic('lock', 'icon-lg') + '</span><h1>' + fr(title) + '</h1><p>' + fr(text) + '</p>' +
      P.serverNote(code.split(' ')[0], code.split(' ').slice(1).join(' ')) +
      (back ? '<a class="btn btn-secondary" href="' + back + '">' + ic('back') + 'Revenir</a>' : '') + '</div>';
  }

  /* --------------------------------------------------------------- shells */
  function pubShell(body) {
    var a = P.actor();
    return P.strip() + '<div class="pub">' +
      '<header class="pub-head">' + brand('#/') + '<nav aria-label="Compte">' +
      (a ? '<a class="btn btn-secondary" href="#/app/aujourdhui">Mon espace</a>' : '<a class="btn btn-quiet" href="#/connexion">Se connecter</a><a class="btn btn-primary" href="#/inscription">Créer un compte</a>') +
      '</nav></header><main id="main" class="view">' + body + '</main>' +
      '<footer class="pub-foot"><span>Teka Edu · prototype de conception, octobre 2026</span><nav aria-label="Pied de page">' +
      '<a href="#/confidentialite">Confidentialité (projet)</a><a href="#/conditions">Conditions d’utilisation (projet)</a><a href="#/installer">Installer l’application</a></nav></footer></div>';
  }
  var NAV = [
    ['aujourdhui', 'Aujourd’hui', 'sun', '#/app/aujourdhui'],
    ['progres', 'Progrès', 'sprout', null],
    ['enfants', 'Enfants', 'users', '#/app/enfants'],
    ['foyer', 'Foyer et aidants', 'home', '#/app/foyer'],
    ['compte', 'Mon compte', 'user', '#/app/compte'],
    ['installer', 'Installer l’application', 'install', '#/installer']
  ];
  function progressHref() {
    var m = activeHousehold();
    var kids = m ? P.visibleChildren(m.householdId) : [];
    var sel = kids.filter(function (k) { return k.id === P.memory.selectedChild; })[0] || kids[0];
    return sel ? '#/app/enfants/' + sel.id : '#/app/enfants';
  }
  function appShell(current, body, opts) {
    opts = opts || {};
    var a = P.actor();
    var ms = P.myMemberships();
    var m = activeHousehold();
    var hhSel = '';
    if (ms.length > 1) {
      hhSel = '<label class="sr-only" for="hh-switch">Foyer affiché</label><select class="fam-top-sel" id="hh-switch" data-change="household">' +
        ms.map(function (x) { var h = P.household(x.householdId); return '<option value="' + x.householdId + '"' + (m && m.householdId === x.householdId ? ' selected' : '') + '>' + esc(h.label) + (x.role === 'owner' ? ' (propriétaire)' : ' (aidant·e)') + '</option>'; }).join('') + '</select>';
    } else if (m) {
      hhSel = '<span class="hh-pill">' + ic('home') + esc(P.household(m.householdId).label) + '</span>';
    }
    var nav = NAV.map(function (n) {
      return '<li><a href="' + (n[3] || progressHref()) + '"' + (current === n[0] ? ' aria-current="page"' : '') + '>' + ic(n[2]) + '<span>' + fr(n[1]) + '</span></a></li>';
    }).join('');
    var tabs = [NAV[0], NAV[1], NAV[2], NAV[4]].map(function (n) {
      var cur = current === n[0] || (n[0] === 'enfants' && current === 'foyer');
      return '<a href="' + (n[3] || progressHref()) + '"' + (cur ? ' aria-current="page"' : '') + '><span class="tab-ic">' + ic(n[2]) + '</span>' + (n[0] === 'enfants' ? 'Famille' : n[0] === 'compte' ? 'Compte' : fr(n[1])) + '</a>';
    }).join('');
    return P.strip() + '<div class="app">' +
      '<div class="sidebar"><div>' + brand('#/app/aujourdhui') + '</div><nav aria-label="Navigation principale"><p class="nav-label">Espace famille</p><ul class="nav">' + nav + '</ul></nav>' +
      '<div class="sidebar-foot"><a class="admin-entry" href="../../phase2/a/index.html#/aujourdhui">' + ic('book') + '<span>Séance guidée, calendrier, programme : prototype Phase 2 (historique)</span></a>' +
      '<button class="btn btn-quiet" type="button" data-act="logout">' + ic('logout') + 'Se déconnecter</button><p class="small muted">' + esc(a ? a.email : '') + '</p></div></div>' +
      '<div class="main-col"><header class="topbar">' + brand('#/app/aujourdhui') + hhSel + (opts.top || '') + '<span class="topbar-spacer"></span>' +
      '<button class="icon-btn more-btn" type="button" data-act="more" aria-label="Plus d’options">' + ic('more') + '</button></header>' +
      '<main id="main" class="view">' + body + '</main></div>' +
      '<nav class="tabbar" aria-label="Navigation principale (mobile)">' + tabs + '</nav></div>';
  }

  /* --------------------------------------------------------- public views */
  function vLanding() {
    return pubShell(
      '<section class="pub-hero"><div class="stack-lg"><p class="eyebrow">' + ic('sprout') + 'Petite et Grande Section · 2026-2027</p>' +
      '<h1>Accompagner son enfant en français, un soir à la fois.</h1>' +
      '<p class="lede">Des séances courtes, guidées par le parent et surtout hors écran. Un espace privé pour votre famille, et un suivi séparé pour chaque enfant.</p>' +
      '<div class="pub-cta"><a class="btn btn-primary btn-lg" href="#/inscription">Créer un compte parent</a><a class="btn btn-secondary btn-lg" href="#/connexion">J’ai déjà un compte</a></div>' +
      '<p class="small muted">Teka Edu complète l’école ; il ne la remplace pas. Ce n’est pas un service officiel.</p></div>' +
      '<figure>' + img('offscreen', '(min-width: 760px) 50vw, 100vw') + '</figure></section>' +
      '<section class="stack-lg" style="margin-top:clamp(28px,5vw,56px)" aria-labelledby="how"><h2 id="how">Comment ça marche</h2><div class="pub-points">' +
      point('home', 'Un espace privé par famille', 'Les profils, séances et observations de vos enfants ne sont visibles que par les adultes de votre foyer que vous autorisez.') +
      point('users', 'Un suivi par enfant', 'Deux enfants de la même classe ont chacun leur propre historique. Pas de classement, pas de comparaison.') +
      point('hand', 'Le parent guide, l’écran se pose', 'Environ 45 minutes souples par enfant ; pour la Petite Section, 10 à 15 minutes guidées seulement.') +
      point('book', 'Un programme suivi', 'Les objectifs suivent le programme français de l’école maternelle 2026-2027 et l’EVAR. Les leçons sont publiées mois par mois.') +
      '</div></section>' +
      '<section class="card card-sage stack" style="margin-top:clamp(24px,4vw,44px)" aria-labelledby="priv"><h2 id="priv">Ce que nous demandons, et ce que nous ne demandons pas</h2>' +
      '<div class="grid-2"><ul class="list-dots"><li>Votre adresse e-mail et un mot de passe.</li><li>Un prénom d’usage (ou un surnom) pour chaque enfant, son niveau et sa date de début.</li></ul>' +
      '<ul class="list-dots"><li>Aucun nom de famille, date de naissance, photo, école ou adresse d’enfant.</li><li>Aucun compte pour les enfants, aucune publicité, aucun traceur.</li></ul></div></section>');
  }
  /* Draft notices: the reader can inspect them before giving the acknowledgement.
     NOT approved legal text; to be written and reviewed before any production. */
  function legalHtml(doc) {
    var draft = '<div class="notice notice-ochre" role="note">' + ic('info') + '<p><strong>Projet de texte, non validé juridiquement.</strong> Il résume les choix de conception proposés. Le texte final doit être rédigé et relu (protection des données, données d’enfants, hébergement) avant toute mise en production.</p></div>';
    if (doc === 'conditions') {
      return '<h2 id="dlg-title">Conditions d’utilisation (projet)</h2>' + draft + '<ul class="list-dots"><li>Teka Edu est un complément familial à l’école ; ce n’est ni une école ni un service officiel, et il ne garantit aucun résultat scolaire.</li><li>Le compte est personnel à un adulte. Les enfants n’ont pas de compte.</li><li>Le propriétaire du foyer décide qui y est invité et quels profils chaque adulte peut voir.</li><li>Les leçons sont publiées mois par mois après validation éditoriale.</li><li>Vous pouvez exporter vos données et supprimer votre compte à tout moment.</li></ul>';
    }
    return '<h2 id="dlg-title">Politique de confidentialité (projet)</h2>' + draft +
      '<h3>Ce que nous traitons</h3><ul class="list-dots"><li>Votre compte : adresse e-mail, mot de passe (jamais stocké en clair : seule une empreinte calculée par la bibliothèque d’authentification), sessions et appareils.</li><li>Votre foyer : son nom facultatif, ses adultes et leurs accès.</li><li>Pour chaque enfant : un prénom d’usage ou un surnom, le niveau, l’année scolaire, la date de début choisie, les séances (dates prévues et réelles), les observations que vous notez.</li></ul>' +
      '<h3>Ce que nous ne demandons pas</h3><ul class="list-dots"><li>Ni nom de famille, date de naissance, photo, école ou adresse d’enfant ; aucun compte enfant.</li><li>Aucune publicité, aucun traceur tiers, aucune analyse comportementale.</li></ul>' +
      '<h3>Qui y a accès</h3><ul class="list-dots"><li>Les adultes de votre foyer, selon les accès décidés par le propriétaire.</li><li>L’équipe d’administration voit des informations de compte (adresse, dates, statut, nombres) et des statistiques agrégées, jamais les prénoms ni les observations des enfants.</li></ul>' +
      '<h3>Vos droits (proposition)</h3><ul class="list-dots"><li>Exporter vos données, les corriger, supprimer un profil d’enfant ou votre compte, en libre-service.</li><li>Durées de conservation proposées : suppression effective après 7 jours d’annulation possible ; sauvegardes chiffrées expirées sous 35 jours.</li></ul>' +
      '<h3>À confirmer avant la production</h3><ul class="list-dots"><li>Identité du responsable du traitement et contact.</li><li>Base légale, règles applicables (dont le Code du numérique de la RDC) et formalités éventuelles auprès de l’autorité compétente.</li><li>Lieu d’hébergement et conditions d’un éventuel transfert de données hors de la RDC.</li></ul>';
  }
  function vLegal(r) {
    var doc = r.path === '/conditions' ? 'conditions' : 'confidentialite';
    return pubShell('<div class="auth-wrap" style="width:min(760px,100%)"><div class="card stack legal"><p class="eyebrow">' + ic('shield') + 'Document de travail</p><h1>' + (doc === 'conditions' ? 'Conditions d’utilisation' : 'Confidentialité') + '</h1>' + legalHtml(doc).replace(/<h2 id="dlg-title">[^<]*<\/h2>/, '') + '<div class="row"><a class="btn btn-secondary" href="#/inscription">Retour à l’inscription</a><a class="btn btn-quiet" href="#/">Accueil</a></div></div></div>');
  }
  function point(icon, t, d) { return '<div class="pub-point card"><span class="ic">' + ic(icon) + '</span><h3>' + fr(t) + '</h3><p class="muted">' + fr(d) + '</p></div>'; }

  function pwField(id, label, autocomplete, withReqs) {
    return '<div class="field"><label for="' + id + '">' + fr(label) + '</label>' +
      (withReqs ? '<span class="hint" id="' + id + '-hint">Au moins 15 caractères. Une phrase facile à retenir convient très bien ; le collage et les gestionnaires de mots de passe sont acceptés.</span>' : '') +
      '<div class="pw-wrap"><input class="input" id="' + id + '" type="password" autocomplete="' + autocomplete + '" maxlength="128"' + (withReqs ? ' aria-describedby="' + id + '-hint ' + id + '-reqs" data-reqs="' + id + '-reqs"' : '') + '>' +
      '<button type="button" class="btn btn-secondary" data-act="togglepw" data-for="' + id + '" aria-pressed="false" aria-controls="' + id + '">Afficher</button></div>' +
      (withReqs ? '<ul class="req-list" id="' + id + '-reqs" aria-live="polite"><li data-req="len">' + ic('checkCircle') + '15 caractères minimum</li><li data-req="max">' + ic('checkCircle') + '128 caractères maximum</li><li data-req="blank">' + ic('checkCircle') + 'Pas uniquement des espaces</li><li data-req="common">' + ic('checkCircle') + 'Pas un mot de passe courant, ni votre adresse e-mail</li></ul>' : '') + '</div>';
  }
  function authPage(title, inner, aside) {
    return pubShell('<div class="auth-wrap"><div class="card auth-card">' + '<h1>' + fr(title) + '</h1>' + inner + '</div>' + (aside || '') + '</div>');
  }
  function stateCard(kind, icon, title, text, actions) {
    return pubShell('<div class="auth-wrap"><div class="card state-card ' + kind + '"><span class="icon-wrap">' + ic(icon) + '</span><h1>' + fr(title) + '</h1>' + text + '<div class="row">' + (actions || '') + '</div></div></div>');
  }

  function vRegister(r) {
    if (r.q.etat === 'envoye') {
      return stateCard('', 'mail', 'Vérifiez votre boîte mail',
        '<p>Si cette adresse peut être utilisée, un e-mail de confirmation vient d’être envoyé' + (P.memory.regEmail ? ' à <strong>' + esc(maskEmail(P.memory.regEmail)) + '</strong>' : '') + '. Le lien expire dans 24 heures et ne sert qu’une fois.</p>' +
        '<p class="muted small">Même message si l’adresse a déjà un compte : on ne révèle pas quelles adresses sont inscrites.</p>' +
        P.simNote('Aucun e-mail n’est envoyé. Utilisez les liens ci-dessous pour voir chaque cas.') +
        '<ul class="inline-list"><li><a href="#/verification?etat=valide">Lien valide</a></li><li><a href="#/verification?etat=expire">Lien expiré</a></li><li><a href="#/verification?etat=utilise">Lien déjà utilisé</a></li></ul>',
        '<button class="btn btn-secondary" type="button" data-act="resend" id="resend-btn">Renvoyer l’e-mail</button><a class="btn btn-quiet" href="#/inscription">Modifier l’adresse</a>');
    }
    return authPage('Créer un compte parent',
      '<p class="muted">Un compte par adulte. Les enfants n’ont pas de compte : vous créerez leurs profils ensuite.</p>' +
      '<form class="stack" data-form="register" novalidate><div id="reg-errors"></div>' +
      '<div class="field"><label for="reg-email">Adresse e-mail</label><input class="input" id="reg-email" type="email" autocomplete="email" inputmode="email" spellcheck="false" maxlength="254"></div>' +
      pwField('reg-pw', 'Mot de passe', 'new-password', true) +
      '<fieldset class="stack"><legend class="sr-only">Engagements</legend>' +
      '<label class="choice"><input type="checkbox" id="reg-adult"><span>Je suis un adulte (parent ou responsable de l’enfant).</span></label>' +
      '<label class="choice"><input type="checkbox" id="reg-privacy"><span>J’ai lu la politique de confidentialité.</span></label>' +
      '<p class="small"><button class="link-btn" type="button" data-act="legal" data-doc="confidentialite">Lire la politique de confidentialité (projet)</button> · <button class="link-btn" type="button" data-act="legal" data-doc="conditions">Lire les conditions (projet)</button></p></fieldset>' +
      P.simNote('Rien n’est envoyé ni conservé dans ce prototype.') +
      '<button class="btn btn-primary btn-lg" type="submit">Créer mon compte</button></form>',
      '<p class="small" style="text-align:center">Déjà inscrit·e ? <a href="#/connexion">Se connecter</a></p>');
  }

  function vVerify(r) {
    var e = r.q.etat || 'attente';
    if (e === 'valide') return stateCard('', 'checkCircle', 'Adresse confirmée', '<p>Merci. Votre compte est actif. Prochaine étape : créer l’espace de votre famille.</p>' + P.simNote('Continuer ouvre le compte fictif « Nouveau parent ».'), '<button class="btn btn-primary" type="button" data-act="continueNew">Créer mon foyer</button>');
    if (e === 'expire') return stateCard('warn', 'clock', 'Ce lien a expiré', '<p>Les liens de confirmation sont valables 24 heures. Demandez-en un nouveau : l’ancien ne fonctionnera plus.</p>' +
      '<form class="stack" data-form="resendVerify" novalidate><div id="rv-errors"></div><div class="field"><label for="rv-email">Adresse e-mail</label><input class="input" id="rv-email" type="email" autocomplete="email"></div><button class="btn btn-primary" type="submit">Recevoir un nouveau lien</button></form>');
    if (e === 'utilise') return stateCard('warn', 'info', 'Ce lien a déjà servi', '<p>Votre adresse est probablement déjà confirmée. Connectez-vous ; si ce n’est pas le cas, vous pourrez demander un nouveau lien.</p>', '<a class="btn btn-primary" href="#/connexion">Se connecter</a>');
    if (e === 'invalide') return stateCard('bad', 'alert', 'Lien non valable', '<p>Ce lien est incomplet ou n’existe pas. Copiez-le en entier depuis l’e-mail, ou demandez un nouveau lien.</p>', '<a class="btn btn-primary" href="#/verification?etat=expire">Demander un nouveau lien</a>');
    return vRegister({ q: { etat: 'envoye' } });
  }

  function vLogin(r) {
    var e = r.q.etat;
    var notices = {
      identifiants: ['danger', 'Adresse ou mot de passe incorrect. Vérifiez la saisie ou réinitialisez votre mot de passe.'],
      verrouille: ['danger', 'Trop de tentatives. Pour protéger le compte, réessayez dans 15 minutes ou réinitialisez votre mot de passe.'],
      'non-verifie': ['ochre', 'Confirmez d’abord votre adresse e-mail. Nous pouvons renvoyer le lien.'],
      suspendu: ['danger', 'Ce compte est suspendu. Les données de votre foyer sont conservées. Contactez le support pour en savoir plus.'],
      'session-expiree': ['ochre', 'Votre session a expiré. Reconnectez-vous pour continuer ; ce que vous aviez enregistré est conservé.'],
      'session-revoquee': ['ochre', 'Votre session a été fermée depuis un autre appareil ou par l’équipe Teka. Reconnectez-vous.'],
      'connexion-requise': ['ochre', 'Connectez-vous pour accéder à cet espace.']
    };
    if (e === 'mfa') {
      return authPage('Vérification en deux étapes',
        '<p>Saisissez le code à 6 chiffres de votre application d’authentification.</p>' +
        '<form class="stack" data-form="mfa" novalidate><div id="mfa-errors"></div><div class="field"><label for="mfa-code">Code</label><input class="input" id="mfa-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" data-secret></div>' +
        '<details class="disclosure"><summary>Utiliser un code de récupération' + ic('down') + '</summary><div class="disclosure-body"><div class="field"><label for="mfa-rec">Code de récupération</label><input class="input" id="mfa-rec" autocomplete="off" spellcheck="false" data-secret></div></div></details>' +
        P.simNote('Aucun code n’est vérifié ni conservé.') + '<button class="btn btn-primary btn-lg" type="submit">Valider</button></form>');
    }
    var n = notices[e];
    return authPage('Se connecter',
      (n ? '<div class="notice ' + (n[0] === 'danger' ? 'notice-danger' : 'notice-ochre') + '" role="' + (n[0] === 'danger' ? 'alert' : 'status') + '">' + ic(n[0] === 'danger' ? 'alert' : 'info') + '<p>' + fr(n[1]) + '</p></div>' : '') +
      (e === 'non-verifie' ? '<button class="btn btn-secondary" type="button" data-act="resend">Renvoyer le lien de confirmation</button>' : '') +
      '<form class="stack" data-form="login" novalidate><div id="login-errors"></div>' +
      '<div class="field"><label for="login-email">Adresse e-mail</label><input class="input" id="login-email" type="email" autocomplete="username" inputmode="email" spellcheck="false"></div>' +
      pwField('login-pw', 'Mot de passe', 'current-password', false) +
      '<p><a href="#/mot-de-passe-oublie">Mot de passe oublié ?</a></p>' +
      P.simNote('Aucun mot de passe n’est vérifié ni conservé. « Se connecter » ouvre le compte fictif Parent A ; les cas d’erreur sont reliés depuis la revue.') +
      '<button class="btn btn-primary btn-lg" type="submit">Se connecter</button></form>',
      '<p class="small" style="text-align:center">Pas encore de compte ? <a href="#/inscription">Créer un compte parent</a></p>');
  }

  function vForgot(r) {
    if (r.q.etat === 'envoye') {
      return stateCard('', 'mail', 'Vérifiez votre boîte mail', '<p>Si un compte existe pour cette adresse, un lien de réinitialisation vient d’être envoyé. Il expire dans 30 minutes et ne sert qu’une fois.</p>' +
        P.simNote('Aucun e-mail n’est envoyé, aucun jeton n’existe.') + '<ul class="inline-list"><li><a href="#/reinitialisation">Ouvrir le lien (valide)</a></li><li><a href="#/reinitialisation?etat=expire">Lien expiré</a></li><li><a href="#/reinitialisation?etat=utilise">Lien déjà utilisé</a></li></ul>', '<a class="btn btn-secondary" href="#/connexion">Retour à la connexion</a>');
    }
    return authPage('Mot de passe oublié', '<p class="muted">Indiquez l’adresse de votre compte. Le lien vous permettra de choisir un nouveau mot de passe ; personne d’autre, pas même l’équipe Teka, ne le choisit à votre place.</p>' +
      '<form class="stack" data-form="forgot" novalidate><div id="fg-errors"></div><div class="field"><label for="fg-email">Adresse e-mail</label><input class="input" id="fg-email" type="email" autocomplete="email"></div><button class="btn btn-primary btn-lg" type="submit">Recevoir le lien</button></form>',
      '<p class="small" style="text-align:center"><a href="#/connexion">Retour à la connexion</a></p>');
  }

  function vReset(r) {
    var e = r.q.etat;
    if (e === 'expire') return stateCard('warn', 'clock', 'Ce lien a expiré', '<p>Pour votre sécurité, les liens de réinitialisation expirent après 30 minutes.</p>', '<a class="btn btn-primary" href="#/mot-de-passe-oublie">Demander un nouveau lien</a>');
    if (e === 'utilise') return stateCard('warn', 'info', 'Ce lien a déjà servi', '<p>Chaque lien ne fonctionne qu’une fois. Si vous n’avez pas changé votre mot de passe vous-même, demandez un nouveau lien puis vérifiez vos appareils connectés.</p>', '<a class="btn btn-primary" href="#/mot-de-passe-oublie">Demander un nouveau lien</a>');
    if (e === 'ok') return stateCard('', 'checkCircle', 'Mot de passe modifié', '<p>Toutes vos sessions ont été fermées, y compris sur vos autres appareils. Une alerte a été envoyée à votre adresse.</p>', '<a class="btn btn-primary" href="#/connexion">Se connecter</a>');
    return authPage('Choisir un nouveau mot de passe', '<form class="stack" data-form="reset" novalidate><div id="rs-errors"></div>' + pwField('rs-pw', 'Nouveau mot de passe', 'new-password', true) +
      '<p class="small muted">Après le changement, toutes vos sessions seront fermées.</p>' +
      P.simNote('Le lien réel contiendrait un jeton à usage unique, retiré de la barre d’adresse dès l’ouverture. Ce prototype n’a ni jeton ni serveur.') +
      '<button class="btn btn-primary btn-lg" type="submit">Enregistrer le mot de passe</button></form>');
  }

  function vLoggedOut() {
    return stateCard('', 'logout', 'Vous êtes déconnecté·e', '<p>Les informations de votre foyer ont été retirées de cet onglet. Sur un appareil partagé, fermez aussi le navigateur.</p>', '<a class="btn btn-primary" href="#/connexion">Se reconnecter</a><a class="btn btn-quiet" href="#/">Accueil</a>');
  }

  /* Invitation link (?jeton= stands for the purpose-bound, single-use token).
     What the page shows is DECIDED BY THE MODEL from the signed-in adult, the
     verified address and the invitation status (M.invitationView); no query
     parameter can select a state. Until the intended, verified adult is
     signed in the page is generic: no child name or id, no household label, no
     grant detail. Learning records need the atomic acceptance. */
  function invCtx() { return { db: S.db, today: TODAY }; }
  function invReview(token) {
    return P.simNote('Revue : les variantes de cette page (adresse invitée vérifiée ou non, autre compte, non connecté, lien expiré ou annulé) se choisissent uniquement depuis le <a href="../index.html">hub de revue</a> ; aucun sélecteur de compte n’est intégré au parcours.');
  }
  function vInvitation(r) {
    var token = r.q.jeton || 'inv_1';
    var v = M.invitationView(P.actor(), token, invCtx());
    var again = invReview(token);
    if (v.code === 'sign_in_required' || v.code === 'session_invalid') return authPage('Vous avez reçu une invitation',
      '<p>Une personne vous invite à rejoindre son foyer sur Teka Edu, avec votre propre compte.</p>' +
      '<p>Pour voir les détails et répondre, connectez-vous avec l’adresse e-mail qui a reçu l’invitation, ou créez un compte avec cette adresse. Aucun détail n’est affiché avant.</p>' +
      '<div class="row"><a class="btn btn-primary" href="#/connexion">Se connecter</a><a class="btn btn-secondary" href="#/inscription">Créer un compte</a></div>' + again);
    if (v.code === 'email_unverified') return stateCard('warn', 'mail', 'Vérifiez d’abord votre adresse', '<p>Une invitation ne s’ouvre qu’avec une adresse e-mail vérifiée. Ouvrez le lien de vérification reçu, puis revenez sur ce lien d’invitation.</p>' + again, '<a class="btn btn-secondary" href="#/verification?etat=attente">Vérification de l’adresse</a>');
    if (v.code === 'invitation_wrong_account') return stateCard('warn', 'user', 'Cette invitation ne correspond pas à ce compte', '<p>Vous êtes connecté·e avec un compte différent de celui qui a été invité. Une invitation ne s’accepte qu’avec l’adresse invitée, vérifiée.</p>' + again, '<button class="btn btn-primary" type="button" data-act="logout">Changer de compte</button>');
    if (v.code === 'invitation_expired') return stateCard('warn', 'clock', 'Invitation expirée', '<p>Les invitations sont valables 7 jours. Demandez à la personne qui vous a invité·e d’en envoyer une nouvelle.</p>' + again, '<a class="btn btn-secondary" href="#/">Accueil</a>');
    if (v.code === 'invitation_revoked') return stateCard('bad', 'ban', 'Invitation annulée', '<p>Cette invitation a été annulée. Aucun accès n’a été accordé.</p>' + again, '<a class="btn btn-secondary" href="#/">Accueil</a>');
    if (v.code === 'already_accepted') return stateCard('', 'checkCircle', 'Vous avez déjà rejoint ce foyer', '<p>Cette invitation a déjà été acceptée avec votre compte ; rien de nouveau n’est créé.</p>' + again, '<a class="btn btn-primary" href="#/app/aujourdhui">Ouvrir mon espace</a>');
    if (!v.allow) return stateCard('bad', 'ban', 'Lien d’invitation non valable', '<p>Ce lien est incomplet, déjà utilisé ou n’existe pas.</p>' + again, '<a class="btn btn-secondary" href="#/">Accueil</a>');
    var kids = v.preview.grants.map(function (g) { return g.preferredName + ' (' + (g.permission === 'record' ? 'lecture et saisie' : 'lecture seule') + ')'; });
    return authPage('Invitation à rejoindre un foyer',
      '<p>Connecté·e avec l’adresse invitée, vérifiée. Voici l’accès proposé :</p>' +
      '<dl class="kv-table"><dt>Profils confiés</dt><dd>' + (kids.length ? esc(kids.join(', ')) : 'Aucun pour l’instant') + '</dd><dt>Expire le</dt><dd>' + P.dateFr(v.preview.expiresAt) + '</dd></dl>' +
      '<p class="small muted">Vous n’aurez accès à aucun autre enfant du foyer. Les séances et observations ne deviennent visibles qu’après acceptation.</p>' +
      '<div class="row"><button class="btn btn-primary" type="button" data-act="acceptInv" data-inv="' + esc(token) + '">Accepter l’invitation</button><a class="btn btn-secondary" href="#/">Pas maintenant</a></div>' +
      P.simNote('Aucune adhésion réelle n’est créée : le modèle de référence crée une adhésion et ses accès fictifs dans cet onglet.'));
  }

  /* ------------------------------------------------------- onboarding */
  function childFields(c, enr, prefix) {
    c = c || {}; enr = enr || {};
    return '<div class="field"><label for="' + prefix + '-name">Prénom d’usage ou surnom</label><span class="hint" id="' + prefix + '-name-hint">Visible seulement par les adultes autorisés de votre foyer. Pas de nom de famille.</span><input class="input" id="' + prefix + '-name" maxlength="40" autocomplete="off" value="' + esc(c.name || '') + '" aria-describedby="' + prefix + '-name-hint"></div>' +
      (enr.id ? '' : '<fieldset><legend class="legend">Niveau</legend><div class="choices"><label class="choice"><input type="radio" id="' + prefix + '-level-ps" name="' + prefix + '-level" value="PS"' + (enr.level === 'PS' ? ' checked' : '') + '><span><span class="lvl-mark lvl-ps" aria-hidden="true"></span>Petite Section</span></label><label class="choice"><input type="radio" name="' + prefix + '-level" value="GS"' + (enr.level === 'GS' ? ' checked' : '') + '><span><span class="lvl-mark lvl-gs" aria-hidden="true"></span>Grande Section</span></label></div></fieldset>' +
      '<div class="field"><label for="' + prefix + '-year">Année scolaire</label><select class="select" id="' + prefix + '-year"><option value="2026-2027">2026-2027 (1er septembre 2026 – 2 juillet 2027)</option></select></div>') +
      '<div class="field"><label for="' + prefix + '-start">Date de début avec Teka (facultatif)</label><span class="hint" id="' + prefix + '-start-hint">Choisie par vous. Les dates antérieures ne sont jamais des retards. Laissez vide si vous ne savez pas encore.</span><input class="input" id="' + prefix + '-start" type="date" min="2026-09-01" max="2027-07-02" value="' + esc(enr.startDate || '') + '" aria-describedby="' + prefix + '-start-hint"></div>';
  }
  function readChild(form, prefix, needLevel) {
    var name = form.querySelector('#' + prefix + '-name').value.trim();
    var lvl = form.querySelector('input[name="' + prefix + '-level"]:checked');
    var start = form.querySelector('#' + prefix + '-start').value;
    var errs = [];
    if (!name) errs.push([prefix + '-name', 'Indiquez un prénom d’usage ou un surnom.']);
    if (name && /\d{4}|@/.test(name)) errs.push([prefix + '-name', 'Pas de date ni d’adresse dans le prénom.']);
    if (needLevel && !lvl) errs.push([prefix + '-level-ps', 'Choisissez Petite ou Grande Section.']);
    if (start && (start < '2026-09-01' || start > '2027-07-02')) errs.push([prefix + '-start', 'Choisissez une date de l’année scolaire 2026-2027.']);
    return { name: name, level: lvl ? lvl.value : null, start: start || null, errs: errs };
  }
  function createChild(householdId, d) {
    var id = 'chd_' + Math.random().toString(36).slice(2, 6).toUpperCase();
    S.db.children.push({ id: id, householdId: householdId, name: d.name, englishStep: null, createdAt: TODAY, archivedAt: null, deletedAt: null, version: 1 });
    S.db.enrollments.push({ id: newId('enr'), childId: id, academicYear: '2026-2027', level: d.level, startDate: d.start, status: 'active', openedAt: TODAY, closedAt: null });
    P.save();
    return id;
  }
  function vOnboarding(r) {
    var a = P.actor();
    if (!a) return vLogin({ q: { etat: 'connexion-requise' } });
    var step = +(r.parts[1] || 1);
    var steps = ['Votre foyer', 'Premier enfant', 'Inviter (facultatif)', 'C’est prêt'];
    var nav = '<ol class="steps-nav" aria-label="Étapes">' + steps.map(function (s, i) { return '<li' + (i + 1 === step ? ' aria-current="step"' : '') + (i + 1 < step ? ' class="is-done"' : '') + '>' + fr(s) + '</li>'; }).join('') + '</ol>';
    var hh = P.memory.onboardHousehold ? P.household(P.memory.onboardHousehold) : null;
    var body;
    if (step === 1) {
      body = '<form class="card stack" data-form="onb1" novalidate><div id="onb1-errors"></div><h2>Créer l’espace de votre famille</h2>' +
        '<p class="muted">Votre foyer est privé. Vous en êtes propriétaire : vous gérez les profils des enfants et les adultes invités.</p>' +
        '<div class="field"><label for="onb-hh">Nom du foyer (facultatif)</label><span class="hint" id="onb-hh-hint">Visible seulement par les membres. Exemple : « Notre famille ».</span><input class="input" id="onb-hh" maxlength="40" value="' + esc(hh ? hh.label : '') + '" aria-describedby="onb-hh-hint"></div>' +
        '<button class="btn btn-primary btn-lg" type="submit">Continuer</button></form>';
    } else if (step === 2) {
      var made = hh ? S.db.children.filter(function (c) { return c.householdId === hh.id; }) : [];
      var form = '<form class="stack" data-form="onb2" novalidate><div id="onb2-errors"></div>' + childFields(null, null, 'onb') +
        '<div class="row"><button class="btn ' + (made.length ? 'btn-secondary' : 'btn-primary') + '" type="submit">Enregistrer ce profil</button></div></form>';
      body = made.length ?
        '<div class="card stack"><div class="notice" role="status">' + ic('checkCircle') + '<p>Profil(s) créé(s) : ' + made.map(function (c) { return '<strong>' + esc(c.name) + '</strong> (' + levelOf(c.id) + ')'; }).join(', ') + '.</p></div>' +
          '<div class="row"><a class="btn btn-primary btn-lg" href="#/bienvenue/3">Continuer</a></div>' +
          '<details class="disclosure"><summary>' + ic('plus') + 'Ajouter un autre enfant' + ic('down') + '</summary><div class="disclosure-body">' + form + '</div></details></div>' :
        '<div class="card stack"><h2>Ajouter votre premier enfant</h2>' + form + '</div>';
    } else if (step === 3) {
      body = '<div class="card stack"><h2>Inviter un autre adulte (facultatif)</h2><p>Un autre parent, un grand-parent ou une personne qui garde les enfants peut vous aider avec son propre compte. Vous choisissez quels enfants il ou elle peut voir : par défaut, aucun.</p>' +
        '<div class="row"><a class="btn btn-secondary" href="#/app/foyer">Inviter maintenant</a><a class="btn btn-primary" href="#/bienvenue/4">Plus tard</a></div></div>';
    } else {
      var kids = hh ? S.db.children.filter(function (c) { return c.householdId === hh.id; }) : [];
      body = '<div class="card stack"><h2>Votre foyer est prêt</h2><ul class="list-plain">' + kids.map(function (c) { return '<li class="row">' + avatar(c) + '<strong>' + esc(c.name) + '</strong>' + P.levelTag(levelOf(c.id)) + '</li>'; }).join('') + '</ul>' +
        '<p class="muted">Chaque enfant a son propre suivi. Vous pourrez modifier, ajouter ou archiver des profils à tout moment.</p><a class="btn btn-primary btn-lg" href="#/app/aujourdhui">Aller à Aujourd’hui</a></div>';
    }
    return appShell('enfants', '<div class="page-head"><p class="eyebrow">Bienvenue</p><h1>Créer votre foyer</h1>' + nav + '</div><div style="max-width:720px">' + body + '</div>');
  }

  /* ------------------------------------------------------- sessions (sim) */
  function sessionsOf(childId) { return S.db.sessions.filter(function (s) { return s.childId === childId; }); }
  function statusOf(s) { return M.sessionStatus(s, S.db.events); }
  function doneSet(s) {
    var d = {}, k = {};
    S.db.events.forEach(function (e) { if (e.sessionId !== s.id) return; if (e.kind === 'activity_done') d[e.activity] = true; if (e.kind === 'activity_skipped') k[e.activity] = true; });
    return { done: d, skipped: k };
  }
  function todayBinding(childId) { return S.db.dayBindings.filter(function (b) { return b.childId === childId && b.actualDate === TODAY; })[0]; }
  function openSessionElsewhere(childId) {
    return sessionsOf(childId).filter(function (s) { var st = statusOf(s); return (st === 'paused' || st === 'in_progress'); })[0];
  }
  // EVERY dated learning write (start, resume, activity, skip, pause, close,
  // backfill) first binds (child, actual date) to this logical session in the
  // same step; another session owning that day gives 409 and nothing is written.
  function addEvent(sessionId, kind, extra) {
    var s = S.db.sessions.filter(function (x) { return x.id === sessionId; })[0];
    if (!s) { writeErrorDialog('404 not_found', 'Cette séance n’existe plus sur cet appareil. Rechargez la page.'); return false; }
    var e = { id: 'evt_sim_' + (S.db.events.length + 1), sessionId: sessionId, kind: kind, actualDate: TODAY, ingestedAt: nowIso() };
    if (extra) Object.keys(extra).forEach(function (k) { e[k] = extra[k]; });
    var res = M.recordDatedEvent(S.db.dayBindings, S.db.events, s, e);
    if (!res.ok) {
      if (res.code === 'day_already_bound') conflictDialog(P.child(s.childId), res.sessionId);
      else if (res.code === 'activity_slot_conflict') writeErrorDialog('409 activity_slot_conflict', 'Cette activité a déjà été notée pour cette séance, à une autre date ou depuis une autre source (par exemple par un autre adulte). Rien n’a été ajouté.');
      else writeErrorDialog(res.status + ' ' + res.code, 'L’enregistrement n’a pas été fait.');
      return false;
    }
    if (!res.replayed) P.save();
    return true;
  }
  function writeErrorDialog(code, text) {
    P.openDialog('<h2 id="dlg-title">Rien n’a été enregistré</h2><p>' + esc(text) + '</p>' +
      '<p class="small muted">Réponse simulée : ' + esc(code) + '. Exigence de production : le serveur vérifie la séance et l’activité dans la même transaction que l’écriture.</p>' +
      '<div class="dialog-actions"><button class="btn btn-primary" type="button" data-close>Compris</button></div>');
  }
  function conflictDialog(child, existing) {
    var s = S.db.sessions.filter(function (x) { return x.id === existing; })[0];
    P.openDialog('<h2 id="dlg-title">Une seule séance par jour</h2><p>' + esc(child.name) + ' a déjà une séance aujourd’hui' + (s ? ' (' + fr(lessonOf(s.lessonKey).title) + ')' : '') + '. On n’empile pas les séances : la suivante sera possible demain.</p>' +
      '<p class="small muted">Réponse simulée : 409 day_already_bound. Exigence de production : une contrainte unique (enfant, date réelle) vérifiée par la base pour toute écriture datée ; un frère ou une sœur de la même classe n’est pas concerné.</p>' +
      '<div class="dialog-actions"><button class="btn btn-primary" type="button" data-close>Compris</button></div>');
  }
  function todayPanel(c) {
    var lv = levelOf(c.id);
    var canRec = P.can('child:record', { childId: c.id });
    var b = todayBinding(c.id);
    var s = b ? S.db.sessions.filter(function (x) { return x.id === b.sessionId; })[0] : null;
    var open = !b && openSessionElsewhere(c.id);
    var plan = lessonOf(TODAY_LESSON[lv]);
    // Order: what is happening today -> status + the next action -> details.
    var dots = function (ss) { var ds = doneSet(ss); return '<ol class="act-dots" aria-label="Activités">' + [1, 2, 3, 4].map(function (n) { return '<li class="' + (ds.done[n] ? 'done' : ds.skipped[n] ? 'skip' : '') + '" aria-label="Activité ' + n + (ds.done[n] ? ' faite' : ds.skipped[n] ? ' passée' : ' à faire') + '">' + n + '</li>'; }).join('') + '</ol>'; };
    var html = '<div class="today-box">';
    if (s) {
      var st = statusOf(s), l = lessonOf(s.lessonKey);
      var instead = s.lessonKey !== TODAY_LESSON[lv];
      html += '<p class="t-title">' + fr(l.title) + '</p><p class="small muted">' + (instead ? 'Leçon du ' + P.dateShort(s.plannedDate) + ', à la place de « ' + fr(plan.title) + ' »' : 'Séance du jour') + ' · <span class="sample-label">Extrait illustratif</span></p>';
      if (st === 'completed' || st === 'ended_partial') {
        html += '<p>' + ic('checkCircle') + ' <strong>' + (st === 'completed' ? 'Séance du jour terminée' : 'Séance du jour terminée en partie') + '.</strong> La prochaine sera possible demain.</p>' + dots(s);
      } else {
        html += '<div class="row"><span class="pill ' + (st === 'paused' ? 'pill-warn' : 'pill-info') + '">' + (st === 'paused' ? 'En pause' : 'En cours') + '</span></div>' + (canRec.allow ? sessionControls(s) : '') + dots(s);
      }
    } else if (open) {
      var since = S.db.events.filter(function (e) { return e.sessionId === open.id; })[0].actualDate;
      html += '<p class="t-title">' + fr(lessonOf(open.lessonKey).title) + '</p><p class="small muted">En pause depuis le ' + P.dateShort(since) + ' · la reprendre compte comme la séance d’aujourd’hui</p>' +
        (canRec.allow ? '<div class="row"><button class="btn btn-primary" type="button" data-act="resume" data-session="' + open.id + '">Reprendre aujourd’hui</button></div>' : '') + dots(open);
    } else {
      html += '<p class="t-title">' + fr(plan.title) + '</p><p class="small muted">Séance du jour, pas encore commencée · <span class="sample-label">Extrait illustratif</span></p>' +
        (canRec.allow ? '<div class="row"><button class="btn btn-primary" type="button" data-act="start" data-child="' + c.id + '">Commencer (simulation)</button></div>' : '');
    }
    if (!canRec.allow) html += '<p class="small muted">' + ic('lock') + ' Accès en lecture seule à ce profil.</p>';
    return html + '</div>';
  }
  function sessionControls(s) {
    var st = statusOf(s), ds = doneSet(s);
    var next = [1, 2, 3, 4].filter(function (n) { return !ds.done[n] && !ds.skipped[n]; })[0];
    if (st === 'paused') return '<div class="row"><button class="btn btn-primary" type="button" data-act="resume" data-session="' + s.id + '">Reprendre</button><button class="btn btn-secondary" type="button" data-act="close" data-session="' + s.id + '">Terminer maintenant</button></div>';
    return '<div class="row">' + (next ? '<button class="btn btn-primary" type="button" data-act="actdone" data-session="' + s.id + '" data-n="' + next + '">Activité ' + next + ' faite</button><button class="btn btn-quiet" type="button" data-act="actskip" data-session="' + s.id + '" data-n="' + next + '">Passer</button>' : '') +
      '<button class="btn btn-secondary" type="button" data-act="pause" data-session="' + s.id + '">' + ic('pause') + 'Pause</button><button class="btn btn-secondary" type="button" data-act="close" data-session="' + s.id + '">Terminer</button></div>';
  }

  /* After the server has authorised a child resource, the displayed household
     follows the CHILD's household (never the other way round): the picker is a
     display context, not authority (Codex SCOPE-03). */
  function alignHousehold(childId) {
    var c = P.child(childId);
    var m = activeHousehold();
    if (c && m && m.householdId !== c.householdId) {
      S.activeHousehold = c.householdId; P.clearTransient(); P.save();
      P.memory.householdAligned = P.household(c.householdId).label;
    }
  }
  function alignedNotice() {
    var l = P.memory.householdAligned; P.memory.householdAligned = null;
    return l ? '<div class="notice" role="status">' + ic('home') + '<p>Foyer affiché : <strong>' + esc(l) + '</strong>, celui de ce profil.</p></div>' : '';
  }

  /* --------------------------------------------------------- app views */
  function needAuth() {
    var a = P.actor();
    if (!a) return vLogin({ q: { etat: 'connexion-requise' } });
    if (a.status === 'suspended') return vLogin({ q: { etat: 'suspendu' } });
    return null;
  }
  function noHousehold() {
    return appShell('aujourdhui', '<div class="page-head"><h1>Aucun foyer</h1></div><div class="empty"><span class="empty-icon">' + ic('home') + '</span><h2>Ce compte n’appartient à aucun foyer</h2><p>Créez l’espace de votre famille, ou acceptez une invitation reçue par e-mail.</p><a class="btn btn-primary" href="#/bienvenue/1">Créer mon foyer</a></div>');
  }

  function vToday(r) {
    var g = needAuth(); if (g) return g;
    var m = activeHousehold(); if (!m) return noHousehold();
    var kids = P.visibleChildren(m.householdId);
    if (r.q.demo === 'deuxieme-seance') setTimeout(function () { var c = P.child('chd_3MK8'); if (c && P.can('child:read', { childId: c.id }).allow) conflictDialog(c, todayBinding(c.id).sessionId); }, 60);
    var same = {};
    kids.forEach(function (c) { var lv = levelOf(c.id); same[lv] = (same[lv] || 0) + 1; });
    var siblingsNote = Object.keys(same).filter(function (k) { return same[k] > 1; }).length ?
      '<div class="notice" role="note">' + ic('users') + '<p><strong>Deux enfants dans la même classe ?</strong> Chacun a sa séance du jour, son historique et ses observations. Rien n’est partagé entre leurs profils, et Teka ne les compare jamais.</p></div>' : '';
    // Task first on phones: a compact chooser, then only the chosen child's card
    // (the first child with something to do, unless the parent picked one).
    var status = function (c) {
      var b = todayBinding(c.id);
      // Derived from the actual session state: in progress and paused differ.
      var s0 = b ? S.db.sessions.filter(function (x) { return x.id === b.sessionId; })[0] : openSessionElsewhere(c.id);
      if (!s0) return 'todo';
      var st0 = statusOf(s0);
      return st0 === 'completed' || st0 === 'ended_partial' ? 'done' : st0 === 'paused' ? 'paused' : 'running';
    };
    var sel = kids.filter(function (k) { return k.id === P.memory.selectedChild; })[0] || kids.filter(function (k) { return status(k) !== 'done'; })[0] || kids[0];
    var LBL = { done: 'séance terminée', paused: 'séance en pause', running: 'séance en cours', todo: 'à commencer' };
    var chooser = kids.length > 1 ? '<div class="kid-chooser" role="group" aria-label="Enfant affiché">' + kids.map(function (c) {
      var st = status(c);
      return '<button type="button" data-act="pickKid" data-child="' + c.id + '" aria-pressed="' + (sel && sel.id === c.id ? 'true' : 'false') + '"><span class="avatar avatar-xs ' + (levelOf(c.id) === 'GS' ? 'gs' : '') + '" aria-hidden="true">' + esc(c.name.charAt(0)) + '</span>' + esc(c.name) + '<span class="kc-st">' + ic({ done: 'checkCircle', paused: 'pause', running: 'clock', todo: 'play' }[st]) + '<span class="sr-only">, ' + LBL[st] + '</span></span></button>';
    }).join('') + '</div>' : '';
    var body = '<div class="page-head today-head"><p class="eyebrow">' + ic('calendar') + fr(P.dateFr(TODAY, true)) + '<span class="strip-long">&nbsp;(date de démonstration)</span></p><h1>Aujourd’hui</h1>' +
      (m.role === 'caregiver' ? '<p class="lede">Les profils qui vous sont confiés.</p>' : '<p class="lede">Une séance par enfant et par jour, au plus.</p>') + chooser + '</div>' +
      '<div class="stack-lg">' +
      (kids.length ? '<div class="kid-grid">' + kids.map(function (c) {
        var e = P.enrollment(c.id);
        return '<article class="card kid-card' + (sel && sel.id === c.id ? ' is-selected' : '') + '" aria-labelledby="k-' + c.id + '"><div class="kid-head">' + avatar(c) + '<div><h2 id="k-' + c.id + '">' + esc(c.name) + '</h2><p class="kid-id">' + (e.level === 'GS' ? 'Grande Section' : 'Petite Section') + ' · profil ' + esc(idSuffix(c.id)) + '</p></div></div>' +
          todayPanel(c) +
          '<div class="row"><a class="btn btn-quiet" href="#/app/enfants/' + c.id + '">' + ic('sprout') + 'Progrès de ' + esc(c.name) + '</a>' +
          (P.can('child:record', { childId: c.id }).allow ? '<button class="btn btn-quiet" type="button" data-act="observe" data-child="' + c.id + '">' + ic('edit') + 'Noter une observation</button>' : '') + '</div></article>';
      }).join('') + '</div>' : '<div class="empty"><span class="empty-icon">' + ic('users') + '</span><h2>Aucun profil à afficher</h2><p>' + (m.role === 'owner' ? 'Ajoutez le profil d’un enfant pour commencer.' : 'Aucun profil ne vous a encore été confié dans ce foyer.') + '</p>' + (m.role === 'owner' ? '<a class="btn btn-primary" href="#/app/enfants/ajouter">Ajouter un enfant</a>' : '') + '</div>') +
      siblingsNote + P.simNote('Les boutons de séance montrent les règles de données (une séance par enfant et par jour réel, pause et reprise, dates prévues et réelles séparées). Le déroulé complet d’une séance est dans le prototype Phase 2.') + '</div>';
    return appShell('aujourdhui', body);
  }

  function vChildren() {
    var g = needAuth(); if (g) return g;
    var m = activeHousehold(); if (!m) return noHousehold();
    var owner = m.role === 'owner';
    var active = P.visibleChildren(m.householdId);
    var archived = P.visibleChildren(m.householdId, true).filter(function (c) { return c.archivedAt; });
    var card = function (c) {
      var e = P.enrollment(c.id);
      return '<article class="card kid-card"><div class="kid-head">' + avatar(c) + '<div><h3>' + esc(c.name) + '</h3><p class="kid-id">Profil ' + esc(idSuffix(c.id)) + '</p></div></div>' +
        '<dl class="kv-table"><dt>Niveau</dt><dd>' + (e ? (e.level === 'GS' ? 'Grande Section' : 'Petite Section') + ' · ' + e.academicYear : '—') + '</dd><dt>Début</dt><dd>' + (e && e.startDate ? P.dateFr(e.startDate) : 'Non choisi') + '</dd>' + (c.archivedAt ? '<dt>Archivé le</dt><dd>' + P.dateFr(c.archivedAt) + '</dd>' : '') + '</dl>' +
        '<div class="row"><a class="btn btn-secondary" href="#/app/enfants/' + c.id + '">' + (c.archivedAt ? 'Historique' : 'Progrès') + '</a>' + (owner ? '<a class="btn btn-quiet" href="#/app/enfants/' + c.id + '/modifier">' + ic('edit') + 'Gérer le profil</a>' : '') + '</div></article>';
    };
    return appShell('enfants', '<div class="page-head"><h1>Enfants</h1><p class="lede">' + (owner ? 'Les profils de votre foyer. Un enfant n’a pas de compte : c’est vous qui gérez son profil.' : 'Les profils qui vous ont été confiés.') + '</p></div>' +
      '<div class="stack-lg">' + (owner ? '<div class="row"><a class="btn btn-primary" href="#/app/enfants/ajouter">' + ic('plus') + 'Ajouter un enfant</a><a class="btn btn-secondary" href="#/app/foyer">' + ic('userPlus') + 'Adultes et invitations</a></div>' : '') +
      '<div class="kid-grid">' + active.map(card).join('') + '</div>' +
      (archived.length ? '<section class="stack" aria-labelledby="arch"><h2 id="arch">Profils archivés</h2><p class="muted">Un profil archivé n’apparaît plus dans Aujourd’hui et ne reçoit plus de séance. Son historique est conservé. L’archivage se défait ; ce n’est pas une suppression.</p><div class="kid-grid">' + archived.map(card).join('') + '</div></section>' : '') + '</div>');
  }

  function vChildForm(r) {
    var g = needAuth(); if (g) return g;
    var m = activeHousehold(); if (!m) return noHousehold();
    if (!P.can('child:create', { householdId: m.householdId }).allow) return appShell('enfants', denied('Action réservée au propriétaire du foyer', 'Seul le propriétaire du foyer peut ajouter un profil d’enfant.', '403 forbidden', '#/app/enfants'));
    var dup = '';
    return appShell('enfants', '<div class="page-head"><a class="back-link" href="#/app/enfants">' + ic('back') + 'Enfants</a><h1>Ajouter un enfant</h1></div>' +
      '<form class="card stack" data-form="addChild" style="max-width:720px" novalidate><div id="add-errors"></div>' + childFields(null, null, 'add') + dup +
      '<div class="notice" role="note">' + ic('shield') + '<p>Nous ne demandons ni nom de famille, ni date de naissance, ni photo. L’enfant reçoit un identifiant unique : deux enfants au même prénom ou dans la même classe restent distincts.</p></div>' +
      P.simNote('En production, la création porterait une clé d’idempotence : un double envoi ne crée jamais deux profils.') +
      '<div class="row"><button class="btn btn-primary btn-lg" type="submit">Créer le profil</button><a class="btn btn-quiet" href="#/app/enfants">Annuler</a></div></form>');
  }

  function vChildEdit(r) {
    var g = needAuth(); if (g) return g;
    var id = r.parts[2];
    var c = P.child(id);
    var read = P.can('child:read', { childId: id });
    if (!read.allow) return appShell('enfants', denied('Profil introuvable', 'Ce profil n’existe pas ou ne vous est pas accessible.', read.status + ' ' + read.code, '#/app/enfants'));
    var upd = P.can('child:update', { childId: id });
    if (!upd.allow && !c.archivedAt) return appShell('enfants', denied('Action réservée au propriétaire du foyer', 'Vous pouvez consulter ce profil, mais pas le modifier.', upd.status + ' ' + upd.code, '#/app/enfants/' + id));
    if (c.archivedAt && !P.can('child:restore', { childId: id }).allow) return appShell('enfants', denied('Action réservée au propriétaire du foyer', 'Vous ne pouvez pas gérer ce profil.', '403 forbidden', '#/app/enfants'));
    alignHousehold(id);
    var e = P.enrollment(id);
    var past = S.db.enrollments.filter(function (x) { return x.childId === id && x.status !== 'active'; });
    var body = alignedNotice() + '<div class="page-head"><a class="back-link" href="#/app/enfants">' + ic('back') + 'Enfants</a><div class="kid-head">' + avatar(c, true) + '<div><h1>' + esc(c.name) + '</h1><p class="kid-id">Profil ' + esc(idSuffix(c.id)) + ' · version ' + c.version + '</p></div></div></div><div class="stack-lg" style="max-width:820px">';
    if (c.archivedAt) {
      body += '<div class="banner" role="status"><p><strong>Profil archivé le ' + P.dateFr(c.archivedAt) + '.</strong> Il est en lecture seule et n’apparaît plus dans Aujourd’hui. Son historique est conservé.</p><button class="btn btn-primary" type="button" data-act="restore" data-child="' + id + '">Restaurer le profil</button></div>';
    } else {
      body += '<form class="card stack" data-form="editChild" data-child="' + id + '" novalidate><div id="edit-errors"></div><h2>Informations du profil</h2>' + childFields(c, e, 'edit') +
        '<div class="field"><label for="edit-step">Aide en anglais en ce moment</label><span class="hint" id="edit-step-hint">Choisie d’après ce que vous observez, jamais d’après le calendrier.</span><select class="select" id="edit-step" aria-describedby="edit-step-hint">' +
        [['', 'Pas encore définie'], ['S1', 'S1 · soutien complet du parent'], ['S2', 'S2 · après un modèle en français'], ['S3', 'S3 · rare'], ['S4', 'S4 · exceptionnelle']].map(function (o) { return '<option value="' + o[0] + '"' + ((c.englishStep || '') === o[0] ? ' selected' : '') + '>' + fr(o[1]) + '</option>'; }).join('') + '</select></div>' +
        '<p class="small muted">Modifier la date de début ne déplace et n’efface aucune séance déjà enregistrée.</p>' +
        '<div class="row"><button class="btn btn-primary" type="submit">Enregistrer</button></div></form>' +
        '<section class="card stack" aria-labelledby="enr-h"><h2 id="enr-h">Niveau et année scolaire</h2><dl class="kv-table"><dt>Inscription actuelle</dt><dd>' + (e.level === 'GS' ? 'Grande Section' : 'Petite Section') + ' · ' + e.academicYear + ' (depuis le ' + P.dateFr(e.openedAt) + ')</dd>' +
        past.map(function (p) { return '<dt>Inscription close</dt><dd>' + (p.level === 'GS' ? 'Grande Section' : 'Petite Section') + ' · ' + p.academicYear + ', close le ' + P.dateFr(p.closedAt) + ' — historique conservé</dd>'; }).join('') + '</dl>' +
        '<p class="muted small">Changer de niveau ou d’année crée une nouvelle inscription. L’ancienne est close, et ses séances et observations restent rattachées à elle.</p>' +
        '<div class="row"><button class="btn btn-secondary" type="button" data-act="enrollChange" data-child="' + id + '">Changer de niveau ou d’année</button></div></section>' +
        '<section class="card stack" aria-labelledby="arc-h"><h2 id="arc-h">Archiver le profil</h2><p class="muted">Pour un enfant qui n’utilise plus Teka pour l’instant. Réversible : rien n’est supprimé.</p><div class="row"><button class="btn btn-secondary" type="button" data-act="archive" data-child="' + id + '">' + ic('archive') + 'Archiver</button></div></section>';
    }
    body += '<section class="card stack" aria-labelledby="del-h" style="border-color:#F0C9BE"><h2 id="del-h">Supprimer définitivement les données de cet enfant</h2>' +
      '<p>Supprime le profil, ses inscriptions, séances et observations. Ce n’est pas un archivage : c’est irréversible après un délai de 7 jours. Les sauvegardes chiffrées expirent ensuite selon la durée de conservation prévue (35 jours au plus).</p>' +
      '<div class="row"><button class="btn btn-secondary" type="button" data-act="exportChild" data-child="' + id + '">' + ic('download') + 'Exporter d’abord ses données</button><button class="btn btn-danger" type="button" data-act="deleteChild" data-child="' + id + '">' + ic('trash') + 'Supprimer ses données</button></div></section></div>';
    return appShell('enfants', body);
  }

  var DEF = {
    days: 'Nombre de dates réelles (heure de Kinshasa) où au moins une activité a été faite. Une date compte une seule fois pour cet enfant, quel que soit le nombre d’activités, de reprises ou d’envois répétés.',
    done: 'Séances clôturées avec toutes leurs activités faites. Terminer une séance ne crée aucune observation et ne signifie pas qu’une compétence est acquise.',
    partial: 'Séances en pause, en cours ou terminées avec au moins une activité passée.',
    acts: 'Activités distinctes marquées faites (une activité enregistrée deux fois compte une fois).',
    time: 'Somme des minutes que vous avez déclarées, sur les séances où vous l’avez fait. Facultatif ; ce n’est pas une mesure de l’attention.',
    intro: 'Compétences travaillées pour la première fois (depuis toujours) pendant la période, dans une activité réellement faite. Les objectifs simplement prévus au calendrier ne comptent pas.',
    revis: 'Compétences déjà travaillées auparavant et retravaillées pendant la période, à une autre date réelle.'
  };
  function stat(num, lab, sub, def) {
    return '<div class="stat"><span class="num">' + num + '</span><span class="lab">' + fr(lab) + '</span>' + (sub ? '<span class="sub">' + fr(sub) + '</span>' : '') +
      '<details class="disclosure"><summary class="small">Définition' + ic('down') + '</summary><div class="disclosure-body small muted">' + fr(def) + '</div></details></div>';
  }
  function vProgress(r) {
    var g = needAuth(); if (g) return g;
    var id = r.parts[2];
    var read = P.can('child:read', { childId: id });
    if (!read.allow) return appShell('progres', denied('Profil introuvable', 'Ce profil n’existe pas ou ne vous est pas accessible. Un profil d’un autre foyer, ou non confié, répond exactement comme un profil inexistant.', read.status + ' ' + read.code, '#/app/aujourdhui'));
    alignHousehold(id);
    var c = P.child(id);
    P.memory.selectedChild = id;
    var e = P.enrollment(id);
    var period = r.q.periode === '2026-10' ? { from: '2026-10-01', to: '2026-10-31' } : {};
    var data = { sessions: S.db.sessions.filter(function (s) { return s.childId === id; }), events: S.db.events, observations: S.db.observations, lessons: P.lessons() };
    var st = M.childStats(id, data, period);
    var m = activeHousehold();
    var kids = m ? P.visibleChildren(m.householdId, true) : [c];
    var sel = '<label class="sr-only" for="kid-switch">Enfant affiché</label><select class="fam-top-sel" id="kid-switch" data-change="kid">' + kids.map(function (k) { return '<option value="' + k.id + '"' + (k.id === id ? ' selected' : '') + '>' + esc(k.name) + ' · ' + (levelOf(k.id) || '') + (k.archivedAt ? ' (archivé)' : '') + '</option>'; }).join('') + '</select>';
    var canRec = P.can('child:record', { childId: id }).allow;
    var sess = data.sessions.slice().reverse().map(function (s) {
      var evs = S.db.events.filter(function (x) { return x.sessionId === s.id; });
      var actual = [], seen = {};
      evs.forEach(function (x) { if (!seen[x.actualDate]) { seen[x.actualDate] = 1; actual.push(x.actualDate); } });
      var ing = evs.map(function (x) { return x.ingestedAt.slice(0, 10); }).sort().slice(-1)[0];
      var ds = doneSet(s), stt = statusOf(s);
      var lab = { completed: ['pill-ok', 'Terminée'], ended_partial: ['pill-muted', 'Terminée en partie'], paused: ['pill-warn', 'En pause'], in_progress: ['pill-info', 'En cours'] }[stt];
      return '<li><div><strong>' + fr(lessonOf(s.lessonKey).title) + '</strong> <span class="sample-label">Extrait illustratif</span><div class="dates"><span>Prévue le <b>' + P.dateShort(s.plannedDate) + '</b></span><span>Faite le <b>' + actual.map(P.dateShort).join(' puis ') + '</b></span>' +
        (ing && actual.indexOf(ing) < 0 ? '<span>Saisie le <b>' + P.dateShort(ing) + '</b></span>' : '') + (s.usedInsteadOf ? '<span>À la place de la séance du ' + P.dateShort(s.usedInsteadOf) + '</span>' : '') +
        '<span>' + Object.keys(ds.done).length + ' activité(s) faite(s)' + (Object.keys(ds.skipped).length ? ', ' + Object.keys(ds.skipped).length + ' passée(s)' : '') + '</span><span>Temps déclaré : ' + (s.selfReportedMinutes == null ? 'non indiqué' : s.selfReportedMinutes + ' min') + '</span></div></div><span class="pill ' + lab[0] + '">' + lab[1] + '</span></li>';
    }).join('');
    var obs = S.db.observations.filter(function (o) { return o.childId === id; }).slice().reverse();
    var byId = {}; obs.forEach(function (o) { byId[o.id] = o; });
    var supBy = {}; obs.forEach(function (o) { if (o.supersedes) supBy[o.supersedes] = o; });
    var obsHtml = obs.map(function (o) {
      var rec = P.record(o.comp);
      var corr = o.supersedes && byId[o.supersedes] ? '<span class="tag">Correction de l’observation du ' + P.dateShort(byId[o.supersedes].date) + '</span>' : '';
      var old = supBy[o.id] ? '<span class="tag tag-outline">Remplacée par la correction du ' + P.dateShort(supBy[o.id].date) + ' · conservée dans l’historique, non comptée</span>' : '';
      return '<div class="obs-row' + (supBy[o.id] ? ' is-superseded' : '') + '"><div class="row"><strong>' + fr(rec ? rec.fr : o.comp) + '</strong>' + corr + old + '</div><div class="dates"><span>Observée le <b>' + P.dateFr(o.date) + '</b></span><span>' + (o.kind === 'spontaneous' ? 'Observation spontanée' : 'Pendant une séance') + '</span><span>' + fr(P.scaleLabel('scope', o.scope)) + '</span>' + (rec && rec.cl ? '<span class="tag tag-clay">Objectif lié au contexte</span>' : '') + '</div>' +
        '<dl class="obs-dims"><div><dt>La notion</dt><dd>' + fr(P.scaleLabel('concept', o.concept)) + '</dd></div><div><dt>Compréhension du français</dt><dd>' + fr(P.scaleLabel('comprehension', o.comprehension)) + '</dd></div><div><dt>Expression en français</dt><dd>' + fr(P.scaleLabel('production', o.production)) + '</dd></div><div><dt>Aide reçue</dt><dd>' + fr(P.scaleLabel('help', o.help)) + '</dd></div></dl>' +
        (o.note ? '<p class="small">« ' + fr(o.note) + ' »</p>' : '') + '</div>';
    }).join('');
    var label = function (x) { var rr = P.record(x.id); return rr ? rr.fr : x.id; };
    var past = S.db.enrollments.filter(function (x) { return x.childId === id && x.status !== 'active'; });
    var body = alignedNotice() + '<div class="page-head"><div class="kid-head">' + avatar(c, true) + '<div><p class="eyebrow">Progrès individuels</p><h1>' + esc(c.name) + '</h1><p class="kid-id">Profil ' + esc(idSuffix(c.id)) + ' · ' + (e ? (e.level === 'GS' ? 'Grande Section' : 'Petite Section') + ' ' + e.academicYear + ' · début ' + (e.startDate ? P.dateFr(e.startDate) : 'non choisi') : '') + '</p></div></div>' +
      (c.archivedAt ? '<div class="notice notice-ochre" role="status">' + ic('archive') + '<p>Profil archivé le ' + P.dateFr(c.archivedAt) + ' : historique en lecture seule.</p></div>' : '') +
      '<nav class="subnav" aria-label="Période"><a href="#/app/enfants/' + id + '"' + (!r.q.periode ? ' aria-current="page"' : '') + '>Depuis le début</a><a href="#/app/enfants/' + id + '?periode=2026-10"' + (r.q.periode === '2026-10' ? ' aria-current="page"' : '') + '>Octobre 2026</a></nav></div>' +
      '<div class="stack-lg"><section aria-labelledby="h-act" class="stack"><h2 id="h-act">Activité</h2><div class="stat-grid">' +
      stat(st.learningDays, 'Journées d’apprentissage', st.learningDates.map(P.dateShort).join(', '), DEF.days) +
      stat(st.sessionsCompleted, 'Séances terminées', null, DEF.done) +
      stat(st.sessionsPaused + st.sessionsEndedPartial, 'En pause ou incomplètes', st.sessionsPaused + ' en pause · ' + st.sessionsEndedPartial + ' terminée(s) en partie', DEF.partial) +
      stat(st.activitiesCompleted, 'Activités faites', null, DEF.acts) +
      stat(st.selfReportedMinutes == null ? '—' : st.selfReportedMinutes + ' min', 'Temps déclaré (facultatif)', st.sessionsWithReportedTime + ' séance(s) avec un temps indiqué', DEF.time) +
      '</div><p class="small muted">Pas de série, de score, de pourcentage de maîtrise ni de comparaison avec un autre enfant.</p></section>' +
      '<section class="card stack" aria-labelledby="h-month"><h2 id="h-month">Historique mensuel</h2><div class="table-wrap"><table class="data"><caption class="sr-only">Historique mensuel de ' + esc(c.name) + '</caption><thead><tr><th scope="col">Mois</th><th scope="col">Journées</th><th scope="col">Activités</th><th scope="col">Séances terminées</th><th scope="col">En pause ou incomplètes</th></tr></thead><tbody>' +
      (st.months.length ? st.months.map(function (mo) { return '<tr><th scope="row">' + P.monthFr(mo.month) + '</th><td>' + mo.learningDays + '</td><td>' + mo.activities + '</td><td>' + mo.sessionsCompleted + '</td><td>' + mo.sessionsIncomplete + '</td></tr>'; }).join('') : '<tr><td colspan="5">Aucune activité enregistrée.</td></tr>') + '</tbody></table></div></section>' +
      '<section class="card stack" aria-labelledby="h-sess"><div class="card-head"><h2 id="h-sess">Séances</h2></div><p class="small muted">La date prévue (celle de la leçon), la date réelle et la date de saisie sont distinctes.</p>' + (sess ? '<ul class="history">' + sess + '</ul>' : '<p class="muted">Aucune séance.</p>') + '</section>' +
      '<div class="grid-2"><section class="card stack" aria-labelledby="h-intro"><h2 id="h-intro">Compétences découvertes (' + st.introduced.length + ')</h2><p class="small muted">' + fr(DEF.intro) + '</p><ul class="list-dots">' + st.introduced.map(function (x) { return '<li>' + fr(label(x)) + ' <span class="small muted">· depuis le ' + P.dateShort(x.first) + '</span></li>'; }).join('') + '</ul></section>' +
      '<section class="card stack" aria-labelledby="h-rev"><h2 id="h-rev">Compétences reprises (' + st.revisited.length + ')</h2><p class="small muted">' + fr(DEF.revis) + '</p>' + (st.revisited.length ? '<ul class="list-dots">' + st.revisited.map(function (x) { return '<li>' + fr(label(x)) + ' <span class="small muted">· ' + x.dates.map(P.dateShort).join(', ') + '</span></li>'; }).join('') + '</ul>' : '<p class="muted">Pas encore de reprise.</p>') + '</section></div>' +
      (r.q.periode ? '<p class="small muted">Dans cette période, ' + st.practised.length + ' compétence(s) travaillée(s) au total (découvertes ou reprises).</p>' : '') +
      '<section class="card stack" aria-labelledby="h-obs"><div class="card-head"><h2 id="h-obs">Observations et traces</h2>' + (canRec ? '<button class="btn btn-secondary" type="button" data-act="observe" data-child="' + id + '">' + ic('edit') + 'Noter une observation</button>' : '') + '</div>' +
      '<p class="small muted">La notion, la compréhension du français, l’expression en français et l’aide reçue sont notées séparément. Une observation enregistrée ne se modifie pas : une correction est une nouvelle observation datée.</p>' +
      (obsHtml || '<p class="muted">Aucune observation pour l’instant. Terminer une séance n’en crée pas automatiquement.</p>') + '</section>' +
      (past.length ? '<section class="card stack"><h2>Inscriptions précédentes</h2><ul class="list-dots">' + past.map(function (p) { return '<li>' + p.level + ' ' + p.academicYear + ', close le ' + P.dateFr(p.closedAt) + (p.closeReason ? ' (' + fr(p.closeReason) + ')' : '') + ' : historique conservé.</li>'; }).join('') + '</ul></section>' : '') +
      '</div>';
    return appShell('progres', body, { top: sel });
  }

  function vHousehold() {
    var g = needAuth(); if (g) return g;
    var m = activeHousehold(); if (!m) return noHousehold();
    var h = P.household(m.householdId);
    var owner = m.role === 'owner';
    var members = S.db.memberships.filter(function (x) { return x.householdId === h.id && x.status === 'active'; });
    var kids = S.db.children.filter(function (c) { return c.householdId === h.id && !c.deletedAt && !c.archivedAt; });
    var memberRows = members.map(function (x) {
      var a = P.adult(x.userId);
      var gs = S.db.grants.filter(function (gr) { return gr.membershipId === x.id && !gr.revokedAt; });
      var you = P.actor().userId === x.userId;
      return '<div class="member-row"><span class="avatar" aria-hidden="true">' + ic('user') + '</span><div><strong>' + esc(a.label) + (you ? ' (vous)' : '') + '</strong><p class="small muted">' + esc(owner || you ? a.email : maskEmail(a.email)) + ' · ' + (x.role === 'owner' ? 'Propriétaire du foyer : tous les profils' : 'Aidant·e depuis le ' + P.dateShort(x.since)) + '</p>' +
        (x.role === 'caregiver' ? '<div class="grant-list">' + (gs.length ? gs.map(function (gr) { var c = P.child(gr.childId); return (owner || you) && c ? '<span class="tag">' + esc(c.name) + ' · ' + (gr.permission === 'record' ? 'lecture et saisie' : 'lecture') + '</span>' : ''; }).join('') : '<span class="tag tag-outline">Aucun profil confié</span>') + '</div>' : '') + '</div>' +
        '<div class="row">' + (owner && x.role === 'caregiver' ? '<button class="btn btn-secondary btn-sm" type="button" data-act="grants" data-member="' + x.id + '">Modifier les accès</button><button class="btn btn-quiet btn-sm" type="button" data-act="removeMember" data-member="' + x.id + '">Retirer</button>' : '') +
        (!owner && you ? '<button class="btn btn-quiet btn-sm" type="button" data-act="leave" data-member="' + x.id + '">Quitter ce foyer</button>' : '') + '</div></div>';
    }).join('');
    var invs = S.db.invitations.filter(function (i) { return i.householdId === h.id; });
    var pill = { pending: ['pill-info', 'En attente'], accepted: ['pill-ok', 'Acceptée'], revoked: ['pill-muted', 'Annulée'], expired: ['pill-warn', 'Expirée'] };
    var invRows = invs.map(function (i) {
      return '<tr><td>' + esc(i.email) + '</td><td><span class="pill ' + pill[i.status][0] + '">' + pill[i.status][1] + '</span></td><td class="wrap">' + (i.grants.length ? i.grants.map(function (gr) { var c = P.child(gr.childId); return c ? esc(c.name) + ' (' + (gr.permission === 'record' ? 'saisie' : 'lecture') + ')' : ''; }).join(', ') : 'Aucun profil') + '</td><td>' + (i.status === 'pending' ? 'expire le ' + P.dateShort(i.expiresAt) : i.status === 'revoked' ? 'le ' + P.dateShort(i.revokedAt) : i.status === 'expired' ? 'le ' + P.dateShort(i.expiresAt) : '') + '</td><td>' +
        (i.status === 'pending' ? '<button class="btn btn-quiet btn-sm" type="button" data-act="revokeInv" data-inv="' + i.id + '">Annuler</button>' : '') + (i.status === 'expired' ? '<button class="btn btn-quiet btn-sm" type="button" data-act="reinvite" data-inv="' + i.id + '">Renvoyer</button>' : '') + '</td></tr>';
    }).join('');
    var body = '<div class="page-head"><h1>Foyer et aidants</h1><p class="lede">' + esc(h.label) + ' · créé le ' + P.dateFr(h.createdAt) + '</p></div><div class="stack-lg" style="max-width:980px">' +
      '<section class="card stack" aria-labelledby="mem-h"><h2 id="mem-h">Adultes du foyer</h2><p class="small muted">Chaque adulte utilise son propre compte. Un aidant ne voit que les profils confiés explicitement ; par défaut, aucun.</p>' + memberRows + '</section>';
    if (owner) {
      body += '<section class="card stack" aria-labelledby="inv-h"><h2 id="inv-h">Inviter un adulte</h2><form class="stack" data-form="invite" novalidate><div id="inv-errors"></div>' +
        '<div class="field"><label for="inv-email">Adresse e-mail de la personne</label><span class="hint" id="inv-email-hint">Elle devra se connecter avec cette adresse, vérifiée, pour accepter.</span><input class="input" id="inv-email" type="email" autocomplete="off" aria-describedby="inv-email-hint"></div>' +
        '<fieldset><legend class="legend">Profils confiés</legend><p class="hint">Aucun n’est coché par défaut.</p><div class="choices choices-stack">' + kids.map(function (c) { return '<label class="choice"><input type="checkbox" name="inv-kid" value="' + c.id + '"><span>' + esc(c.name) + ' · ' + levelOf(c.id) + '</span></label>'; }).join('') + '</div></fieldset>' +
        '<fieldset><legend class="legend">Ce que la personne peut faire</legend><div class="choices"><label class="choice"><input type="radio" name="inv-perm" value="read" checked><span>Lire les progrès</span></label><label class="choice"><input type="radio" name="inv-perm" value="record"><span>Lire et enregistrer séances et observations</span></label></div><p class="hint">Un aidant ne peut ni modifier les profils, ni inviter, ni supprimer.</p></fieldset>' +
        P.simNote('Aucun e-mail n’est envoyé. L’invitation expire après 7 jours.') + '<div class="row"><button class="btn btn-primary" type="submit">' + ic('mail') + 'Envoyer l’invitation</button><a class="btn btn-quiet" href="#/invitation?jeton=inv_1">Voir la page reçue par l’invité·e</a></div></form></section>' +
        '<section class="card stack" aria-labelledby="invl-h"><h2 id="invl-h">Invitations</h2><div class="table-wrap"><table class="data"><caption class="sr-only">Invitations du foyer</caption><thead><tr><th scope="col">Adresse</th><th scope="col">État</th><th scope="col">Profils</th><th scope="col">Date</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead><tbody>' + (invRows || '<tr><td colspan="5">Aucune invitation.</td></tr>') + '</tbody></table></div>' +
        '<p class="small muted">Côté invité·e, la page dépend du compte connecté ; ses variantes (Tante A, autre compte, lien expiré ou annulé) se consultent depuis le <a href="../index.html">hub de revue</a>.</p></section>' +
        '<section class="card stack" aria-labelledby="hhd-h" style="border-color:#F0C9BE"><h2 id="hhd-h">Supprimer le foyer</h2><p>Supprime tous les profils d’enfants, séances et observations du foyer, et retire les aidants. Irréversible après 7 jours. Exportez d’abord vos données.</p><div class="row"><button class="btn btn-danger" type="button" data-act="deleteHousehold">' + ic('trash') + 'Supprimer le foyer</button></div></section>';
    }
    return appShell('foyer', body + '</div>');
  }

  function vAccount() {
    var g = needAuth(); if (g) return g;
    var a = P.actor();
    // Enrollment is a property of THIS adult (fixture + simulated changes);
    // session assurance (second factor used in this session) is separate.
    var ov0 = S.userOverrides[a.userId] || {};
    var mfaOn = ov0.mfaEnrolled != null ? ov0.mfaEnrolled : !!P.adult(a.userId).mfa;
    var staff = a.globalRoles.length > 0;
    var offD = P.can('account:mfa_disable', {});
    var del = S.userOverrides[a.userId] && S.userOverrides[a.userId].deletionScheduled;
    var exp = P.memory.exportState;
    var devices = S.db.devices.filter(function (d) { return d.userId === a.userId && !d.revoked; });
    if (!devices.some(function (d) { return d.current; })) devices.unshift({ id: 'dev_cur', label: 'Cet appareil (ce navigateur)', lastActive: TODAY, approxPlace: '—', current: true });
    var body = '<div class="page-head"><h1>Mon compte</h1><nav class="subnav" aria-label="Sections du compte"><a href="#/app/compte" data-scroll="sec-profil">Profil</a><a href="#/app/compte" data-scroll="sec-secu">Sécurité</a><a href="#/app/compte" data-scroll="sec-dev">Appareils</a><a href="#/app/compte" data-scroll="sec-data">Mes données</a></nav></div>' +
      '<div class="stack-lg" style="max-width:860px">' + (del ? '<div class="banner" role="status"><p><strong>Suppression du compte programmée.</strong> Elle deviendra définitive après 7 jours. Vous pouvez encore l’annuler.</p><button class="btn btn-primary" type="button" data-act="cancelDelete">Annuler la suppression</button></div>' + P.simNote('En production, vos sessions seraient déjà fermées : pour annuler, vous vous reconnecteriez (mot de passe, et second facteur s’il est activé) sur une page restreinte qui montre seulement l’état de la demande et le bouton d’annulation, sans accès au foyer ni aux enfants. Ce bandeau la remplace dans la simulation.') + '' : '') +
      '<section class="card stack" id="sec-profil" aria-labelledby="h-prof"><h2 id="h-prof">Profil</h2><dl class="kv-table"><dt>Adresse e-mail</dt><dd>' + esc(a.email) + ' <span class="pill pill-ok">vérifiée</span></dd><dt>Langue</dt><dd>Français</dd><dt>Compte créé le</dt><dd>' + P.dateFr(P.adult(a.userId).createdAt) + '</dd></dl>' +
      '<div class="row"><button class="btn btn-secondary" type="button" data-act="changeEmail">Changer d’adresse e-mail</button></div></section>' +
      '<section class="card stack" id="sec-secu" aria-labelledby="h-secu"><h2 id="h-secu">Sécurité</h2>' +
      '<form class="stack" data-form="changePw" novalidate><h3>Changer le mot de passe</h3><div id="cpw-errors"></div>' + pwField('cpw-cur', 'Mot de passe actuel', 'current-password', false) + pwField('cpw-new', 'Nouveau mot de passe', 'new-password', true) +
      '<label class="choice"><input type="checkbox" id="cpw-revoke" checked><span>Fermer mes sessions sur les autres appareils</span></label><div class="row"><button class="btn btn-primary" type="submit">Changer le mot de passe</button></div></form><hr class="divider">' +
      '<div class="stack"><h3>Vérification en deux étapes</h3><p class="muted">' + (mfaOn ? '<span class="pill pill-ok">Activée</span> Application d’authentification + codes de récupération.' : 'Facultative pour les parents, recommandée. Les comptes d’administration l’ont obligatoirement.') + '</p>' +
      '<p class="small">Cette session : ' + (a.session.mfa ? 'second facteur vérifié à la connexion.' : 'ouverte avec le mot de passe seul.') + '</p>' +
      (mfaOn && staff ? '<p class="small" id="mfa-off-why"><strong>Obligatoire tant que ce compte a un rôle d’administration : la désactivation est refusée (' + esc(offD.status + ' ' + offD.code) + '). Le rôle doit d’abord être retiré par un autre administrateur.</strong></p>' : '') +
      '<div class="row">' + (mfaOn ? (staff ? '<button class="btn btn-secondary" type="button" data-act="mfaOff" aria-disabled="true" aria-describedby="mfa-off-why">Désactiver</button>' : '<button class="btn btn-secondary" type="button" data-act="mfaOff">Désactiver</button>') + '<button class="btn btn-quiet" type="button" data-act="mfaRegen">Régénérer les codes de récupération</button>' : '<button class="btn btn-secondary" type="button" data-act="mfaOn">' + ic('shield') + 'Activer</button>') + '</div>' +
      '<p class="small muted">Clés d’accès (passkeys) : prévues après vérification de compatibilité, pas encore disponibles.</p></div><hr class="divider">' +
      '<div class="stack"><h3>Récupérer l’accès au compte</h3><ul class="list-dots small"><li>Mot de passe oublié : lien à usage unique envoyé à votre adresse.</li><li>Téléphone perdu (double authentification) : utilisez un code de récupération.</li><li>Plus d’accès à votre adresse e-mail : le support vérifie votre identité selon une procédure écrite. Personne ne choisit votre mot de passe à votre place.</li></ul></div></section>' +
      '<section class="card stack" id="sec-dev" aria-labelledby="h-dev"><div class="card-head"><h2 id="h-dev">Appareils et sessions</h2>' + (devices.length > 1 ? '<button class="btn btn-secondary btn-sm" type="button" data-act="revokeOthers">Déconnecter les autres appareils</button>' : '') + '</div>' +
      devices.map(function (d) { return '<div class="device-row"><span class="avatar" aria-hidden="true">' + ic(d.label.indexOf('iPhone') >= 0 ? 'phone' : 'device') + '</span><div><strong>' + esc(d.label) + '</strong>' + (d.current ? ' <span class="pill pill-ok">Cet appareil</span>' : '') + '<p class="small muted">Dernière activité le ' + P.dateFr(d.lastActive) + ' · ' + esc(d.approxPlace) + '</p></div>' + (d.current ? '<span></span>' : '<button class="btn btn-quiet btn-sm" type="button" data-act="revokeDevice" data-dev="' + d.id + '">Déconnecter</button>') + '</div>'; }).join('') + '</section>' +
      '<section class="card stack" id="sec-data" aria-labelledby="h-data"><h2 id="h-data">Mes données</h2><div class="stack"><h3>Exporter mes données</h3><p class="muted">Un fichier lisible (JSON) avec votre compte, vos foyers, et les profils, séances et observations des enfants dont vous êtes propriétaire. Jamais de mot de passe ni de secret.</p>' +
      (exp === 'ready' ? '<div class="notice" role="status">' + ic('checkCircle') + '<p>Export prêt. Le lien expire dans 7 jours.</p></div><div class="row"><button class="btn btn-primary" type="button" data-act="downloadExport">' + ic('download') + 'Télécharger l’exemple (fichier fictif)</button></div>' :
        exp === 'pending' ? '<div class="notice notice-ochre" role="status">' + ic('clock') + '<p>Export en préparation. Vous recevrez un e-mail quand il sera prêt.</p></div><div class="row"><button class="btn btn-secondary" type="button" data-act="exportReady">Simuler : export prêt</button></div>' :
          '<div class="row"><button class="btn btn-secondary" type="button" data-act="requestExport">' + ic('download') + 'Demander un export</button></div>') + '</div><hr class="divider">' +
      '<div class="stack"><h3>Supprimer mon compte</h3><p class="muted">Si vous êtes propriétaire d’un foyer, vous devrez d’abord confier la propriété à un autre adulte du foyer (transfert prévu pour la production, pas encore simulé) ou supprimer le foyer. Délai d’annulation : 7 jours. Un compte qui a un rôle d’administration ne peut pas être supprimé ici : le rôle doit d’abord être retiré par un autre administrateur.</p><div class="row"><button class="btn btn-danger" type="button" data-act="deleteAccount">' + ic('trash') + 'Supprimer mon compte</button></div></div></section></div>';
    return appShell('compte', body);
  }

  function appIcon(kind, size) {
    var s = size || 72;
    if (kind === 'maskable') return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 32 32" role="img" aria-label="Icône adaptative (zone de sécurité)"><rect width="32" height="32" fill="#254F43"/><circle cx="16" cy="16" r="12.8" fill="none" stroke="#FAF8F2" stroke-opacity=".35" stroke-dasharray="1.5 1.5" stroke-width=".4"/><path d="M16 22.5v-6.8M16 15.7c0-3.2 2.2-5.2 5.6-5.2 0 3.4-2.2 5.2-5.6 5.2ZM16 17.7c0-2.6-1.8-4.2-4.8-4.2 0 2.7 1.8 4.2 4.8 4.2Z" fill="none" stroke="#FAF8F2" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    if (kind === 'mono') return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 32 32" role="img" aria-label="Icône monochrome"><path d="M16 24v-8.5M16 15.5c0-4 2.8-6.5 7-6.5 0 4.2-2.8 6.5-7 6.5ZM16 18c0-3.2-2.3-5.2-6-5.2 0 3.4 2.3 5.2 6 5.2Z" fill="none" stroke="#203C35" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 32 32" role="img" aria-label="Icône standard"><rect width="32" height="32" rx="7" fill="#254F43"/><path d="M16 24v-8.5M16 15.5c0-4 2.8-6.5 7-6.5 0 4.2-2.8 6.5-7 6.5ZM16 18c0-3.2-2.3-5.2-6-5.2 0 3.4 2.3 5.2 6 5.2Z" fill="none" stroke="#FAF8F2" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }
  function vInstall(r) {
    var plat = r.q.plateforme || 'iphone';
    var steps = {
      iphone: ['Ouvrez Teka Edu dans Safari.', 'Touchez le bouton Partager (ou le menu, selon la version d’iOS).', 'Choisissez « Sur l’écran d’accueil ». Si l’option « Ouvrir en tant qu’app web » est proposée, laissez-la activée.', 'Touchez « Ajouter ». À la première ouverture depuis l’icône, il faudra peut-être vous reconnecter : l’app installée peut avoir sa propre session.'],
      android: ['Ouvrez Teka Edu dans Chrome.', 'Touchez Plus (⋮).', 'Touchez « Installer l’application », ou « Ajouter à l’écran d’accueil » puis « Installer » : le libellé dépend de la version.', 'Si aucune option n’apparaît, continuez simplement dans le navigateur : tout fonctionne aussi.'],
      ordinateur: ['Ouvrez Teka Edu dans Chrome ou Edge.', 'Cliquez sur l’icône d’installation dans la barre d’adresse (ou menu ⋮ > « Installer Teka Edu »).', 'Teka s’ouvre dans sa propre fenêtre. Sans installation, le site fonctionne aussi normalement.'],
      autre: ['Firefox et les autres navigateurs : utilisez Teka Edu comme un site, ou ajoutez un favori.', 'Tout fonctionne sans installation : l’installation est seulement un raccourci.']
    };
    var tabs = [['iphone', 'iPhone et iPad (Safari)'], ['android', 'Android (Chrome)'], ['ordinateur', 'Ordinateur'], ['autre', 'Autres navigateurs']];
    var etat = r.q.etat;
    var body = '<div class="page-head"><p class="eyebrow">' + ic('install') + 'Application web</p><h1>Installer Teka Edu</h1><p class="lede">Teka Edu est un site qui peut s’installer comme une application. Pas besoin de magasin d’applications.</p></div><div class="stack-lg" style="max-width:900px">' +
      (etat === 'maj' ? '<div class="update-bar" role="status"><p><strong>Une nouvelle version est prête.</strong> ' + (P.memory.draft ? 'Elle s’appliquera après l’enregistrement de votre saisie en cours.' : 'Elle s’appliquera au prochain rechargement.') + '</p><div class="row"><button class="btn btn-primary btn-sm" type="button" data-act="applyUpdate"' + (P.memory.draft ? ' disabled aria-describedby="upd-why"' : '') + '>Mettre à jour</button><button class="btn btn-quiet btn-sm" type="button" data-act="laterUpdate">Plus tard</button></div>' + (P.memory.draft ? '<p id="upd-why" class="small">Saisie non enregistrée : la mise à jour attend.</p>' : '') + '</div><label class="choice"><input type="checkbox" data-change="draft"' + (P.memory.draft ? ' checked' : '') + '><span>Simuler une saisie en cours non enregistrée</span></label>' : '') +
      (etat === 'hors-ligne' ? '<div class="offline-bar" role="status">' + ic('wifiOff') + '<div><p><strong>Vous êtes hors ligne.</strong> Les informations de votre foyer ne sont pas gardées sur cet appareil. Reconnectez-vous à Internet pour voir ou enregistrer une séance.</p><p class="small muted">Rien n’est mis en file d’attente hors ligne : notez sur papier (fiche A4) et saisissez plus tard, avec la date réelle.</p></div></div>' : '') +
      '<section class="card stack" aria-labelledby="h-plat"><h2 id="h-plat">Choisir votre appareil</h2><div class="platform-tabs" role="group" aria-label="Appareil">' +
      tabs.map(function (t) { return '<a class="btn ' + (plat === t[0] ? 'btn-primary' : 'btn-secondary') + '" href="#/installer?plateforme=' + t[0] + (etat ? '&etat=' + etat : '') + '"' + (plat === t[0] ? ' aria-current="true"' : '') + '>' + fr(t[1]) + '</a>'; }).join('') + '</div>' +
      '<ol class="platform-steps">' + steps[plat].map(function (s) { return '<li><span>' + fr(s) + '</span></li>'; }).join('') + '</ol>' +
      '<p class="small muted">Instructions de conception : non vérifiées sur de vrais appareils dans ce prototype.</p></section>' +
      '<section class="card stack" aria-labelledby="h-icons"><h2 id="h-icons">Icônes de l’application</h2><div class="app-icons"><figure>' + appIcon('std', 72) + '<figcaption>Standard</figcaption></figure><figure>' + appIcon('maskable', 72) + '<figcaption>Adaptative (Android)</figcaption></figure><figure>' + appIcon('mono', 48) + '<figcaption>Monochrome</figcaption></figure><figure>' + appIcon('std', 40) + '<figcaption>Petite taille</figcaption></figure></div><p class="small muted">Reprennent la feuille du logo existant. Les fichiers PNG et le manifeste seront produits en phase 3.</p></section>' +
      '<section class="card stack" aria-labelledby="h-store"><h2 id="h-store">Ce que l’application conserve hors ligne</h2><div class="grid-2"><div><h3>Copie hors ligne possible</h3><ul class="list-dots"><li>Les fichiers publics de l’application (apparence, icônes)</li><li>Une page « hors ligne »</li></ul></div><div><h3>Aucune copie hors ligne automatique</h3><ul class="list-dots"><li>Les pages de votre espace connecté</li><li>Les profils, séances et observations des enfants</li><li>Les pages d’administration</li></ul></div></div>' +
      '<p class="small muted">Un fichier que vous téléchargez vous-même (par exemple un export) reste sur votre appareil, sous votre contrôle. À la déconnexion ou au changement de foyer, les informations affichées sont retirées de l’onglet.</p>' +
      P.simNote('Ce prototype n’enregistre aucun service worker et n’installe rien. États à revoir : <a href="#/installer?etat=maj">mise à jour disponible</a> · <a href="#/installer?etat=hors-ligne">hors ligne</a> · <a href="#/connexion?etat=session-revoquee">session fermée</a>.') + '</section></div>';
    return P.actor() ? appShell('installer', body) : pubShell(body);
  }

  /* ------------------------------------------------------------- router */
  var ROUTES = [
    [/^\/$/, vLanding], [/^\/inscription$/, vRegister], [/^\/verification$/, vVerify], [/^\/connexion$/, vLogin],
    [/^\/mot-de-passe-oublie$/, vForgot], [/^\/reinitialisation$/, vReset], [/^\/deconnecte$/, vLoggedOut], [/^\/invitation$/, vInvitation],
    [/^\/installer$/, vInstall], [/^\/bienvenue(\/\d)?$/, vOnboarding], [/^\/(confidentialite|conditions)$/, vLegal],
    [/^\/app\/?$/, vToday], [/^\/app\/aujourdhui$/, vToday], [/^\/app\/enfants$/, vChildren], [/^\/app\/enfants\/ajouter$/, vChildForm],
    [/^\/app\/enfants\/[^/]+\/modifier$/, vChildEdit], [/^\/app\/enfants\/[^/]+$/, vProgress],
    [/^\/app\/foyer$/, vHousehold], [/^\/app\/compte$/, vAccount]
  ];
  var TITLES = { '/': 'Accueil' };
  function render() {
    var r = P.parseHash();
    var hit = ROUTES.filter(function (x) { return x[0].test(r.path); })[0];
    root.innerHTML = hit ? hit[1](r) : pubShell('<div class="denied"><h1>Page introuvable</h1><p>Cette adresse n’existe pas dans le prototype.</p><a class="btn btn-secondary" href="#/">Accueil</a></div>');
    var h1 = root.querySelector('main h1');
    document.title = (h1 ? h1.textContent : TITLES[r.path] || 'Teka Edu') + ' · Teka Edu (prototype)';
    P.focusTitle();
  }

  /* ------------------------------------------------------------- actions */
  // Length counted in Unicode code points (production must verify the library's counting and normalisation).
  // Planned LOCAL blocklist (common and context-specific values), no third-party
  // breach lookup. Tiny illustrative list; production uses a maintained list.
  var PW_BLOCK = ['motdepassemotdepasse', '123456789012345', 'azertyuiopqsdfgh', 'qwertyuiopasdfgh', 'tekaedutekaedu', 'jesuisunparent123'];
  function pwRules(v, email) {
    var n = Array.from(v).length, low = v.toLowerCase().replace(/\s+/g, '');
    var local = email ? String(email).split('@')[0].toLowerCase() : '';
    var common = PW_BLOCK.indexOf(low) >= 0 || (local.length >= 4 && low.indexOf(local) >= 0) || /^(.)\1+$/.test(low);
    return { len: n >= 15, max: n <= 128, blank: v.trim().length > 0, common: !common };
  }
  var FORMS = {
    register: function (f) {
      var email = f.querySelector('#reg-email'), pw = f.querySelector('#reg-pw');
      var errs = [], rules = pwRules(pw.value, email.value.trim());
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) errs.push(['reg-email', 'Saisissez une adresse e-mail valide, par exemple nom@exemple.org.']);
      if (!rules.len || !rules.blank) errs.push(['reg-pw', 'Choisissez un mot de passe d’au moins 15 caractères.']);
      if (!rules.max) errs.push(['reg-pw', 'Le mot de passe ne doit pas dépasser 128 caractères.']);
      else if (rules.len && !rules.common) errs.push(['reg-pw', 'Ce mot de passe est trop courant ou contient votre adresse : choisissez-en un autre.']);
      if (!f.querySelector('#reg-adult').checked) errs.push(['reg-adult', 'Confirmez que vous êtes un adulte.']);
      if (!f.querySelector('#reg-privacy').checked) errs.push(['reg-privacy', 'Confirmez avoir lu la politique de confidentialité.']);
      pw.value = '';
      if (errs.length) { P.showErrors(f.querySelector('#reg-errors'), errs, 'reg'); updateReqs(pw); return; }
      P.memory.regEmail = email.value.trim(); // in memory only, for the masked confirmation
      go('#/inscription?etat=envoye');
    },
    resendVerify: function (f) {
      var e = f.querySelector('#rv-email');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.value.trim())) { P.showErrors(f.querySelector('#rv-errors'), [['rv-email', 'Saisissez une adresse e-mail valide.']], 'rv'); return; }
      go('#/inscription?etat=envoye');
    },
    login: function (f) {
      var email = f.querySelector('#login-email'), pw = f.querySelector('#login-pw');
      var errs = [];
      if (!email.value.trim()) errs.push(['login-email', 'Saisissez votre adresse e-mail.']);
      if (!pw.value) errs.push(['login-pw', 'Saisissez votre mot de passe.']);
      pw.value = '';
      if (errs.length) { P.showErrors(f.querySelector('#login-errors'), errs, 'login'); return; }
      P.setScenario('parentA');
      go('#/app/aujourdhui');
      P.announce('Connexion simulée : compte fictif Parent A.');
    },
    mfa: function (f) {
      var c = f.querySelector('#mfa-code'), rc = f.querySelector('#mfa-rec');
      var ok = /^\d{6}$/.test(c.value) || (rc && rc.value.trim().length >= 8);
      c.value = ''; if (rc) rc.value = '';
      if (!ok) { P.showErrors(f.querySelector('#mfa-errors'), [['mfa-code', 'Saisissez les 6 chiffres du code, ou un code de récupération.']], 'mfa'); return; }
      P.setScenario('parentA'); go('#/app/aujourdhui');
    },
    forgot: function (f) {
      var e = f.querySelector('#fg-email');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.value.trim())) { P.showErrors(f.querySelector('#fg-errors'), [['fg-email', 'Saisissez une adresse e-mail valide.']], 'fg'); return; }
      go('#/mot-de-passe-oublie?etat=envoye');
    },
    reset: function (f) {
      var pw = f.querySelector('#rs-pw'), rules = pwRules(pw.value);
      pw.value = '';
      if (!rules.len || !rules.blank || !rules.max || !rules.common) { P.showErrors(f.querySelector('#rs-errors'), [['rs-pw', rules.common ? 'Choisissez un mot de passe de 15 à 128 caractères.' : 'Ce mot de passe est trop courant : choisissez-en un autre.']], 'rs'); updateReqs(pw); return; }
      P.setScenario('visitor'); go('#/reinitialisation?etat=ok');
    },
    onb1: function (f) {
      var a = P.actor();
      var label = f.querySelector('#onb-hh').value.trim() || 'Notre famille';
      var hh = P.memory.onboardHousehold && P.household(P.memory.onboardHousehold);
      if (hh) { hh.label = label; } else {
        var id = newId('hh');
        S.db.households.push({ id: id, label: label, createdAt: TODAY, ownerId: a.userId, status: 'active' });
        S.db.memberships.push({ id: newId('mem'), userId: a.userId, householdId: id, role: 'owner', status: 'active', since: TODAY });
        P.memory.onboardHousehold = id; S.activeHousehold = id;
      }
      P.save(); go('#/bienvenue/2');
    },
    onb2: function (f) {
      var d = readChild(f, 'onb', 'onb-name');
      if (d.errs.length) { P.showErrors(f.querySelector('#onb2-errors'), d.errs, 'onb2'); return; }
      createChild(P.memory.onboardHousehold, d);
      P.announce('Profil de ' + d.name + ' créé.');
      render();
    },
    addChild: function (f) {
      var m = activeHousehold();
      var d = readChild(f, 'add', 'add-name');
      if (d.errs.length) { P.showErrors(f.querySelector('#add-errors'), d.errs, 'add'); return; }
      var same = S.db.children.filter(function (c) { return c.householdId === m.householdId && !c.deletedAt && c.name.toLowerCase() === d.name.toLowerCase(); });
      var id = createChild(m.householdId, d);
      go('#/app/enfants/' + id);
      P.announce('Profil créé' + (same.length ? ' (même prénom qu’un autre profil : identifiants différents)' : '') + '.');
    },
    editChild: function (f) {
      var id = f.getAttribute('data-child');
      var c = P.child(id);
      var d = readChild(f, 'edit', null);
      if (d.errs.length) { P.showErrors(f.querySelector('#edit-errors'), d.errs, 'edit'); return; }
      if (S.flags.childConflict) {
        P.showErrors(f.querySelector('#edit-errors'), [['edit-name', 'Ce profil a été modifié par un autre adulte depuis l’ouverture de la page (version ' + (c.version + 1) + '). Rechargez pour voir la dernière version : rien n’a été écrasé.']], 'edit');
        S.flags.childConflict = false; c.version++; P.save(); return;
      }
      c.name = d.name; c.englishStep = f.querySelector('#edit-step').value || null; c.version++;
      P.enrollment(id).startDate = d.start;
      P.save(); render(); P.announce('Profil enregistré (version ' + c.version + ').');
    },
    invite: function (f) {
      var m = activeHousehold();
      var email = f.querySelector('#inv-email').value.trim();
      var kids = Array.prototype.map.call(f.querySelectorAll('input[name=inv-kid]:checked'), function (i) { return i.value; });
      var perm = f.querySelector('input[name=inv-perm]:checked').value;
      var errs = [];
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errs.push(['inv-email', 'Saisissez une adresse e-mail valide.']);
      if (email && email.toLowerCase() === P.actor().email) errs.push(['inv-email', 'Vous ne pouvez pas vous inviter vous-même.']);
      if (errs.length) { P.showErrors(f.querySelector('#inv-errors'), errs, 'inv'); return; }
      S.db.invitations.unshift({ id: newId('inv'), householdId: m.householdId, email: email, status: 'pending', sentAt: TODAY, expiresAt: '2026-11-02', grants: kids.map(function (k) { return { childId: k, permission: perm }; }) });
      P.save(); render(); P.announce('Invitation créée (simulation, aucun e-mail envoyé)' + (kids.length ? '' : ' : aucun profil confié pour l’instant') + '.');
    },
    changePw: function (f) {
      var cur = f.querySelector('#cpw-cur'), nw = f.querySelector('#cpw-new');
      var a = P.actor();
      var errs = [], rules = pwRules(nw.value, a.email);
      if (!cur.value) errs.push(['cpw-cur', 'Saisissez votre mot de passe actuel.']);
      if (!rules.len || !rules.blank || !rules.max) errs.push(['cpw-new', 'Choisissez un nouveau mot de passe de 15 à 128 caractères.']);
      else if (!rules.common) errs.push(['cpw-new', 'Ce mot de passe est trop courant ou contient votre adresse : choisissez-en un autre.']);
      cur.value = ''; nw.value = '';
      if (errs.length) { P.showErrors(f.querySelector('#cpw-errors'), errs, 'cpw'); updateReqs(nw); return; }
      var revokeOthers = f.querySelector('#cpw-revoke').checked;
      var applyPw = function () {
        if (revokeOthers) S.db.devices.forEach(function (d) { if (d.userId === a.userId && !d.current) d.revoked = true; });
        P.save(); render(); P.announce('Mot de passe changé (simulation). Une alerte serait envoyée à votre adresse.');
      };
      // Parents: the current password is the re-authentication. Staff: the
      // model also requires the second factor (inferred from the account).
      if (a.globalRoles.length && !P.can('account:password_change', {}).allow) P.requireRecentAuth().then(function (ok) { if (ok) applyPw(); });
      else applyPw();
    }
  };
  function updateReqs(input) {
    var id = input.getAttribute('data-reqs');
    if (!id) return;
    var em = document.getElementById('reg-email');
    var r = pwRules(input.value, em ? em.value.trim() : (P.actor() ? P.actor().email : ''));
    var ul = document.getElementById(id);
    if (!ul) return;
    ['len', 'max', 'blank', 'common'].forEach(function (k) { var li = ul.querySelector('[data-req=' + k + ']'); if (li) li.classList.toggle('ok', input.value.length > 0 && r[k]); });
  }

  function exportJson() {
    var a = P.actor();
    var hhIds = P.myMemberships().filter(function (m) { return m.role === 'owner'; }).map(function (m) { return m.householdId; });
    var kids = S.db.children.filter(function (c) { return hhIds.indexOf(c.householdId) >= 0 && !c.deletedAt; });
    var ids = kids.map(function (c) { return c.id; });
    return {
      notice: 'FICHIER FICTIF de démonstration (prototype Teka Edu Phase 2B). Aucun mot de passe, jeton ou secret n’est jamais exporté.',
      exportedAt: TODAY, account: { id: a.userId, email: a.email, createdAt: P.adult(a.userId).createdAt },
      households: S.db.households.filter(function (h) { return hhIds.indexOf(h.id) >= 0; }),
      children: kids.map(function (c) { return { id: c.id, preferredName: c.name, archivedAt: c.archivedAt, enrollments: S.db.enrollments.filter(function (e) { return e.childId === c.id; }) }; }),
      sessions: S.db.sessions.filter(function (s) { return ids.indexOf(s.childId) >= 0; }),
      activityEvents: S.db.events.filter(function (e) { return S.db.sessions.some(function (s) { return s.id === e.sessionId && ids.indexOf(s.childId) >= 0; }); }),
      observations: S.db.observations.filter(function (o) { return ids.indexOf(o.childId) >= 0; })
    };
  }
  function download(name, text, type) {
    var blob = new Blob([text], { type: type });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function observeDialog(childId) {
    var c = P.child(childId), lv = levelOf(childId);
    var comps = {};
    Object.keys(P.lessons()).forEach(function (k) { var l = P.lessons()[k]; if (l.level !== lv) return; l.links.forEach(function (x) { comps[x.id] = true; }); l.activities.forEach(function (a) { a.serves.forEach(function (id) { comps[id] = true; }); }); });
    var sc = window.TEKA_DATA.demo.scales;
    var sel = function (dim, label) { return '<div class="field dim-sel"><label for="ob-' + dim + '">' + fr(label) + '</label><select class="select" id="ob-' + dim + '">' + sc[dim].map(function (o) { return '<option value="' + o[0] + '">' + fr(o[1]) + '</option>'; }).join('') + '</select></div>'; };
    P.openDialog('<h2 id="dlg-title">Noter une observation · ' + esc(c.name) + '</h2><form class="stack" id="ob-form" novalidate><div id="ob-errors"></div>' +
      '<div class="field"><label for="ob-comp">Objectif observé</label><select class="select" id="ob-comp">' + Object.keys(comps).sort().map(function (id) { var r = P.record(id); return '<option value="' + id + '">' + fr(r ? r.fr : id) + '</option>'; }).join('') + '</select><span class="hint">Objectifs des extraits illustratifs du niveau ' + lv + ' seulement.</span></div>' +
      '<div class="field"><label for="ob-date">Date réelle de l’observation</label><input class="input" type="date" id="ob-date" value="' + TODAY + '" max="' + TODAY + '" min="2026-09-01"></div>' +
      '<div class="dims">' + sel('concept', 'La notion') + sel('comprehension', 'Compréhension du français') + sel('production', 'Expression en français') + sel('help', 'Aide reçue') + '</div>' + sel('scope', 'Où cela s’est passé') +
      '<div class="field"><label for="ob-note">Note (facultative, sans nom ni détail personnel)</label><textarea class="textarea" id="ob-note" maxlength="280"></textarea></div>' +
      '<p class="small muted">Une observation enregistrée ne se modifie pas ; une correction sera une nouvelle observation.</p>' +
      '<div class="dialog-actions"><button class="btn btn-secondary" type="button" data-close>Annuler</button><button class="btn btn-primary" type="submit">Enregistrer</button></div></form>', { className: 'dialog-wide' });
    var f = document.getElementById('ob-form');
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var o = { childId: childId, comp: f.querySelector('#ob-comp').value, date: f.querySelector('#ob-date').value, concept: f.querySelector('#ob-concept').value, comprehension: f.querySelector('#ob-comprehension').value, production: f.querySelector('#ob-production').value, help: f.querySelector('#ob-help').value, scope: f.querySelector('#ob-scope').value, note: f.querySelector('#ob-note').value.trim(), kind: 'spontaneous', sessionId: null };
      var errs = M.validateObservation(o, P.record(o.comp)).map(function (code) {
        return { all_not_observed: ['ob-concept', 'Choisissez au moins une dimension observée.'], context_limited_needs_authentic_setting: ['ob-concept', '« Démontré » n’est possible ici qu’en cadre authentique (objectif lié au contexte).'], language_objective_needs_french_answer: ['ob-production', 'Objectif de langage : « Démontré » demande une réponse en français (mots ou phrase).'] }[code];
      });
      if (!o.date || o.date > TODAY) errs.push(['ob-date', 'Choisissez une date passée ou aujourd’hui.']);
      if (errs.length) { P.showErrors(f.querySelector('#ob-errors'), errs, 'ob'); return; }
      o.id = newId('obs'); S.db.observations.push(o); P.save(); P.closeDialog(); render(); P.announce('Observation enregistrée.');
    });
  }

  function startDialog(childId) {
    var c = P.child(childId), lv = levelOf(childId);
    var opts = [TODAY_LESSON[lv]].concat(EARLIER[lv]);
    P.openDialog('<h2 id="dlg-title">Commencer une séance avec ' + esc(c.name) + '</h2><form class="stack" id="st-form"><fieldset><legend class="legend">Quelle séance aujourd’hui ?</legend><div class="choices choices-stack">' +
      opts.map(function (k, i) { var l = lessonOf(k); return '<label class="choice"><input type="radio" name="st-lesson" value="' + k + '"' + (i === 0 ? ' checked' : '') + '><span>' + fr(l.title) + ' · prévue le ' + P.dateShort(l.date) + (i ? ' (à la place de celle du jour)' : ' (séance du jour)') + '</span></label>'; }).join('') + '</div></fieldset>' +
      '<p class="small muted">Une seule séance par enfant et par jour. Une séance plus ancienne remplace celle du jour, elle ne s’y ajoute pas.</p><div class="dialog-actions"><button class="btn btn-secondary" type="button" data-close>Annuler</button><button class="btn btn-primary" type="submit">Commencer</button></div></form>');
    document.getElementById('st-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var key = document.querySelector('input[name=st-lesson]:checked').value;
      var sid = newId('ses');
      var res = M.bindDay(S.db.dayBindings, childId, TODAY, sid);
      P.closeDialog();
      if (!res.ok) { conflictDialog(c, res.sessionId); return; }
      S.db.sessions.push({ id: sid, childId: childId, enrollmentId: P.enrollment(childId).id, lessonKey: key, plannedDate: lessonOf(key).date, usedInsteadOf: key === TODAY_LESSON[lv] ? null : TODAY, activityCount: 4, selfReportedMinutes: null, recordedBy: P.actor().userId });
      addEvent(sid, 'session_started');
      render(); P.announce('Séance commencée pour ' + c.name + '.');
    });
  }
  function closeDialogFor(sid) {
    P.openDialog('<h2 id="dlg-title">Terminer la séance</h2><form class="stack" id="cl-form" novalidate><div id="cl-errors"></div><div class="field"><label for="cl-min">Temps passé, en minutes (facultatif)</label><span class="hint" id="cl-min-hint">Votre estimation. Laissez vide si vous ne savez pas. Ce n’est pas une mesure de l’attention.</span><input class="input" id="cl-min" inputmode="numeric" maxlength="3" aria-describedby="cl-min-hint"></div>' +
      '<p class="small muted">Terminer ne crée aucune observation. Vous pourrez en noter une si vous le souhaitez.</p><div class="dialog-actions"><button class="btn btn-secondary" type="button" data-close>Annuler</button><button class="btn btn-primary" type="submit">Terminer</button></div></form>');
    document.getElementById('cl-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var v = document.getElementById('cl-min').value.trim();
      if (v && !(/^\d{1,3}$/.test(v) && +v >= 1 && +v <= 180)) { P.showErrors(document.getElementById('cl-errors'), [['cl-min', 'Indiquez un nombre de minutes entre 1 et 180, ou laissez vide.']], 'cl'); return; }
      var s = S.db.sessions.filter(function (x) { return x.id === sid; })[0];
      s.selfReportedMinutes = v ? +v : null;
      addEvent(sid, 'session_closed');
      P.closeDialog(); render(); P.announce('Séance terminée. Aucune observation créée automatiquement.');
    });
  }

  var ACT = {
    togglepw: function (b) {
      var i = document.getElementById(b.getAttribute('data-for'));
      var show = i.type === 'password';
      i.type = show ? 'text' : 'password';
      b.textContent = show ? 'Masquer' : 'Afficher';
      b.setAttribute('aria-pressed', show ? 'true' : 'false');
    },
    resend: function (b) {
      b.disabled = true; var n = 60;
      b.textContent = 'Renvoyer dans ' + n + ' s';
      var t = setInterval(function () { n -= 1; if (!document.contains(b)) { clearInterval(t); return; } if (n <= 0) { clearInterval(t); b.disabled = false; b.textContent = 'Renvoyer l’e-mail'; } else b.textContent = 'Renvoyer dans ' + n + ' s'; }, 1000);
      P.announce('Simulation : un nouvel e-mail serait envoyé. Prochain envoi possible dans 60 secondes.');
    },
    continueNew: function () { P.setScenario('newParent'); go('#/bienvenue/1'); },
    asCaregiver: function () { P.setScenario('caregiverA'); go('#/app/aujourdhui'); },
    acceptInv: function (b) {
      var res = M.acceptInvitation(P.actor(), b.getAttribute('data-inv'), invCtx());
      if (!res.allow) { render(); P.announce('Invitation refusée par le contrôle simulé : ' + res.code + '.'); return; }
      var mem = S.db.memberships.filter(function (m) { return m.id === res.membershipId; })[0];
      S.activeHousehold = mem.householdId; P.save();
      P.audit('household.invitation.accepted', mem.householdId, 'succès', 'Invitation acceptée (simulation)', 'security');
      go('#/app/aujourdhui'); P.announce('Vous avez rejoint le foyer. Seuls les profils confiés sont visibles.');
    },
    legal: function (b) {
      var doc = b.getAttribute('data-doc');
      P.openDialog('<div class="stack legal">' + legalHtml(doc) + '</div><div class="dialog-actions"><button class="btn btn-primary" type="button" data-close>Fermer</button></div>', { className: 'dialog-wide' });
    },
    logout: function () {
      P.openDialog('<h2 id="dlg-title">Se déconnecter ?</h2><p>Les informations de votre foyer seront retirées de cet onglet.</p><form class="stack" id="lo-form"><label class="choice"><input type="checkbox" id="lo-all"><span>Déconnecter aussi mes autres appareils</span></label><div class="dialog-actions"><button class="btn btn-secondary" type="button" data-close>Annuler</button><button class="btn btn-primary" type="submit">Se déconnecter</button></div></form>');
      document.getElementById('lo-form').addEventListener('submit', function (e) {
        e.preventDefault(); P.closeDialog(); P.setScenario('visitor'); go('#/deconnecte');
      });
    },
    more: function () {
      P.openDialog('<h2 id="dlg-title">Plus</h2><ul class="list-plain"><li><a href="#/app/foyer" data-close-nav>Foyer et aidants</a></li><li><a href="#/installer" data-close-nav>Installer l’application</a></li><li><a href="../../phase2/a/index.html#/aujourdhui">Séance guidée, calendrier, programme (prototype Phase 2)</a></li><li><button class="btn btn-quiet" type="button" data-act-in="logout">' + ic('logout') + 'Se déconnecter</button></li></ul><div class="dialog-actions"><button class="btn btn-secondary" type="button" data-close>Fermer</button></div>');
      var d = document.getElementById('dialog');
      d.querySelector('[data-act-in=logout]').addEventListener('click', function () { P.closeDialog(); ACT.logout(); });
    },
    start: function (b) { startDialog(b.getAttribute('data-child')); },
    pickKid: function (b) {
      var id = b.getAttribute('data-child');
      P.memory.selectedChild = id; render();
      var nb = root.querySelector('[data-act=pickKid][data-child="' + id + '"]'); if (nb) nb.focus();
      P.announce(P.child(id).name + ' affiché.');
    },
    actdone: function (b) { if (!addEvent(b.getAttribute('data-session'), 'activity_done', { activity: +b.getAttribute('data-n') })) return; render(); P.announce('Activité ' + b.getAttribute('data-n') + ' faite.'); },
    actskip: function (b) { if (!addEvent(b.getAttribute('data-session'), 'activity_skipped', { activity: +b.getAttribute('data-n') })) return; render(); P.announce('Activité passée : ce n’est pas un échec.'); },
    pause: function (b) { if (!addEvent(b.getAttribute('data-session'), 'session_paused')) return; render(); P.announce('Séance en pause. Vous pourrez la reprendre, même un autre jour.'); },
    resume: function (b) {
      var sid = b.getAttribute('data-session');
      var s = S.db.sessions.filter(function (x) { return x.id === sid; })[0];
      var res = M.bindDay(S.db.dayBindings, s.childId, TODAY, sid);
      if (!res.ok) { conflictDialog(P.child(s.childId), res.sessionId); return; }
      addEvent(sid, 'session_resumed'); render(); P.announce('Séance reprise : elle compte pour aujourd’hui.');
    },
    close: function (b) { closeDialogFor(b.getAttribute('data-session')); },
    observe: function (b) { observeDialog(b.getAttribute('data-child')); },
    enrollChange: function (b) {
      var id = b.getAttribute('data-child'), e = P.enrollment(id);
      P.openDialog('<h2 id="dlg-title">Changer de niveau ou d’année</h2><p>L’inscription actuelle (' + e.level + ' ' + e.academicYear + ') sera close. Ses séances et observations restent rattachées à elle et visibles dans l’historique.</p>' +
        '<form class="stack" id="en-form" novalidate><div id="en-errors"></div><fieldset><legend class="legend">Nouveau niveau</legend><div class="choices"><label class="choice"><input type="radio" name="en-level" id="en-ps" value="PS"' + (e.level === 'PS' ? ' disabled' : '') + '><span>Petite Section' + (e.level === 'PS' ? ' (actuel)' : '') + '</span></label><label class="choice"><input type="radio" name="en-level" value="GS"' + (e.level === 'GS' ? ' disabled' : '') + '><span>Grande Section' + (e.level === 'GS' ? ' (actuel)' : '') + '</span></label></div></fieldset>' +
        '<div class="field"><label for="en-year">Année scolaire</label><select class="select" id="en-year"><option>2026-2027</option></select><span class="hint">2027-2028 sera proposée quand son calendrier aura été vérifié.</span></div>' +
        '<div class="field"><label for="en-start">Date de début (facultatif)</label><input class="input" type="date" id="en-start" min="2026-09-01" max="2027-07-02"></div>' +
        '<div class="dialog-actions"><button class="btn btn-secondary" type="button" data-close>Annuler</button><button class="btn btn-primary" type="submit">Créer la nouvelle inscription</button></div></form>');
      document.getElementById('en-form').addEventListener('submit', function (ev) {
        ev.preventDefault();
        var lv = document.querySelector('input[name=en-level]:checked');
        if (!lv) { P.showErrors(document.getElementById('en-errors'), [[document.querySelector('input[name=en-level]:not(:disabled)').id || (document.querySelector('input[name=en-level]:not(:disabled)').id = 'en-new'), 'Choisissez le nouveau niveau.']], 'en'); return; }
        e.status = 'closed'; e.closedAt = TODAY; e.closeReason = 'Changement de niveau';
        S.db.enrollments.push({ id: newId('enr'), childId: id, academicYear: '2026-2027', level: lv.value, startDate: document.getElementById('en-start').value || null, status: 'active', openedAt: TODAY, closedAt: null });
        P.child(id).version++; P.save(); P.closeDialog(); render(); P.announce('Nouvelle inscription créée ; l’historique précédent est conservé.');
      });
    },
    archive: function (b) {
      var id = b.getAttribute('data-child'), c = P.child(id);
      P.confirm({ title: 'Archiver le profil de ' + c.name + ' ?', body: '<ul class="list-dots"><li>Le profil disparaît d’Aujourd’hui et ne reçoit plus de séance.</li><li>Son historique est conservé, en lecture seule.</li><li>Vous pourrez le restaurer à tout moment.</li></ul>', confirmLabel: 'Archiver' }).then(function (ok) {
        if (!ok) return; c.archivedAt = TODAY; c.version++; P.save(); render(); P.announce('Profil archivé. Il peut être restauré.');
      });
    },
    restore: function (b) { var c = P.child(b.getAttribute('data-child')); c.archivedAt = null; c.version++; P.save(); render(); P.announce('Profil restauré.'); },
    exportChild: function (b) {
      var id = b.getAttribute('data-child');
      P.requireRecentAuth().then(function (ok) {
        if (!ok) return;
        var c = P.child(id);
        var data = { notice: 'FICHIER FICTIF (prototype)', child: { id: c.id, preferredName: c.name }, enrollments: S.db.enrollments.filter(function (e) { return e.childId === id; }), sessions: S.db.sessions.filter(function (s) { return s.childId === id; }), observations: S.db.observations.filter(function (o) { return o.childId === id; }) };
        download('teka-exemple-enfant-' + idSuffix(id) + '.json', JSON.stringify(data, null, 2), 'application/json');
        P.announce('Fichier d’exemple téléchargé (données fictives).');
      });
    },
    deleteChild: function (b) {
      var id = b.getAttribute('data-child'), c = P.child(id);
      P.requireRecentAuth().then(function (ok) {
        if (!ok) return;
        P.confirm({ title: 'Supprimer définitivement les données de ' + c.name + ' ?', danger: true, typed: c.name, confirmLabel: 'Supprimer les données', body: '<p>Profil, inscriptions, séances et observations seront supprimés. Le propriétaire du foyer peut annuler pendant 7 jours (en production ; l’annulation n’est pas simulée ici) ; ensuite c’est irréversible. Le profil est masqué tout de suite pour tous les adultes. Pour simplement mettre le profil de côté, archivez-le plutôt.</p>' }).then(function (r) {
          if (!r) return; c.deletedAt = TODAY; P.save(); go('#/app/enfants'); P.announce('Suppression programmée (simulation).');
        });
      });
    },
    grants: function (b) {
      var mem = S.db.memberships.filter(function (m) { return m.id === b.getAttribute('data-member'); })[0];
      var kids = S.db.children.filter(function (c) { return c.householdId === mem.householdId && !c.deletedAt && !c.archivedAt; });
      var cur = function (cid) { var gr = S.db.grants.filter(function (x) { return x.membershipId === mem.id && x.childId === cid && !x.revokedAt; })[0]; return gr ? gr.permission : 'none'; };
      P.openDialog('<h2 id="dlg-title">Accès de ' + esc(P.adult(mem.userId).label) + '</h2><form class="stack" id="gr-form">' + kids.map(function (c) {
        return '<fieldset><legend class="legend">' + esc(c.name) + ' · ' + levelOf(c.id) + '</legend><div class="choices">' + [['none', 'Aucun accès'], ['read', 'Lecture'], ['record', 'Lecture et saisie']].map(function (o) { return '<label class="choice"><input type="radio" name="gr-' + c.id + '" value="' + o[0] + '"' + (cur(c.id) === o[0] ? ' checked' : '') + '><span>' + o[1] + '</span></label>'; }).join('') + '</div></fieldset>';
      }).join('') + '<p class="small muted">Retirer un accès prend effet à la prochaine requête de cette personne ; ce qu’elle a déjà enregistré reste dans l’historique de l’enfant.</p><div class="dialog-actions"><button class="btn btn-secondary" type="button" data-close>Annuler</button><button class="btn btn-primary" type="submit">Enregistrer</button></div></form>', { className: 'dialog-wide' });
      document.getElementById('gr-form').addEventListener('submit', function (e) {
        e.preventDefault();
        kids.forEach(function (c) {
          var v = document.querySelector('input[name="gr-' + c.id + '"]:checked').value;
          S.db.grants.forEach(function (x) { if (x.membershipId === mem.id && x.childId === c.id && !x.revokedAt) x.revokedAt = TODAY; });
          if (v !== 'none') S.db.grants.push({ id: newId('grt'), membershipId: mem.id, childId: c.id, permission: v, grantedAt: TODAY });
        });
        P.save(); P.closeDialog(); render(); P.announce('Accès mis à jour.');
      });
    },
    removeMember: function (b) {
      var mem = S.db.memberships.filter(function (m) { return m.id === b.getAttribute('data-member'); })[0];
      P.confirm({ title: 'Retirer ' + P.adult(mem.userId).label + ' du foyer ?', body: '<p>Ses accès sont retirés immédiatement. Son compte n’est pas supprimé, et ce qu’il ou elle a enregistré reste dans l’historique des enfants.</p>', confirmLabel: 'Retirer' }).then(function (ok) {
        if (!ok) return; mem.status = 'removed'; P.save(); render(); P.announce('Adulte retiré du foyer.');
      });
    },
    leave: function (b) {
      var mem = S.db.memberships.filter(function (m) { return m.id === b.getAttribute('data-member'); })[0];
      P.confirm({ title: 'Quitter ce foyer ?', body: '<p>Vous ne verrez plus les profils qui vous étaient confiés. Le propriétaire pourra vous réinviter.</p>', confirmLabel: 'Quitter' }).then(function (ok) {
        if (!ok) return; mem.status = 'left'; S.activeHousehold = null; P.clearTransient(); P.save(); go('#/app/aujourdhui');
      });
    },
    revokeInv: function (b) { var i = S.db.invitations.filter(function (x) { return x.id === b.getAttribute('data-inv'); })[0]; i.status = 'revoked'; i.revokedAt = TODAY; P.save(); render(); P.announce('Invitation annulée : le lien ne fonctionne plus.'); },
    reinvite: function (b) {
      var i = S.db.invitations.filter(function (x) { return x.id === b.getAttribute('data-inv'); })[0];
      S.db.invitations.unshift({ id: newId('inv'), householdId: i.householdId, email: i.email, status: 'pending', sentAt: TODAY, expiresAt: '2026-11-02', grants: i.grants });
      P.save(); render(); P.announce('Nouvelle invitation créée (simulation) ; l’ancienne reste expirée.');
    },
    deleteHousehold: function () {
      P.requireRecentAuth().then(function (ok) {
        if (!ok) return;
        P.confirm({ title: 'Supprimer le foyer ?', danger: true, typed: 'SUPPRIMER', confirmLabel: 'Supprimer le foyer', body: '<p>Tous les profils d’enfants, séances et observations seront supprimés après un délai de 7 jours, pendant lequel le propriétaire peut annuler (en production ; non simulé ici). Le foyer est masqué tout de suite : plus aucune lecture ni saisie, pour personne, et les aidants perdent leur accès immédiatement.</p>' }).then(function (r) {
          if (r) { P.openDialog('<h2 id="dlg-title">Suppression programmée (simulation)</h2><p>Dans ce prototype, le foyer fictif n’est pas réellement supprimé, pour que la revue reste possible.</p><div class="dialog-actions"><button class="btn btn-primary" type="button" data-close>Fermer</button></div>'); }
        });
      });
    },
    changeEmail: function () {
      P.requireRecentAuth().then(function (ok) {
        if (!ok) return;
        P.openDialog('<h2 id="dlg-title">Changer d’adresse e-mail</h2><form class="stack" id="ce-form" novalidate><div id="ce-errors"></div><div class="field"><label for="ce-email">Nouvelle adresse</label><input class="input" id="ce-email" type="email" autocomplete="email"></div><p class="small muted">Un lien de confirmation part à la nouvelle adresse ; l’ancienne reçoit une alerte. Le changement ne s’applique qu’après confirmation.</p><div class="dialog-actions"><button class="btn btn-secondary" type="button" data-close>Annuler</button><button class="btn btn-primary" type="submit">Envoyer le lien</button></div></form>');
        document.getElementById('ce-form').addEventListener('submit', function (e) {
          e.preventDefault();
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(document.getElementById('ce-email').value.trim())) { P.showErrors(document.getElementById('ce-errors'), [['ce-email', 'Saisissez une adresse e-mail valide.']], 'ce'); return; }
          P.closeDialog(); P.announce('Simulation : lien de confirmation envoyé à la nouvelle adresse.');
        });
      });
    },
    mfaOn: function () {
      P.requireRecentAuth().then(function (ok) {
        if (!ok) return;
        P.openDialog('<h2 id="dlg-title">Activer la vérification en deux étapes</h2><ol class="platform-steps"><li><span>Scannez ce code avec votre application d’authentification.</span></li></ol><div class="row"><div class="fake-qr" role="img" aria-label="Image d’exemple, pas un vrai code QR">Exemple<br>non scannable</div><p class="small">Clé manuelle : <span class="kbd">EXEMPLE-NON-UTILISABLE</span><br>Aucun secret réel n’est généré.</p></div>' +
          '<form class="stack" id="mf-form" novalidate><div id="mf-errors"></div><div class="field"><label for="mf-code">Code à 6 chiffres affiché par l’application</label><input class="input" id="mf-code" inputmode="numeric" maxlength="6" autocomplete="one-time-code" data-secret></div><div class="dialog-actions"><button class="btn btn-secondary" type="button" data-close>Annuler</button><button class="btn btn-primary" type="submit">Activer</button></div></form>', { className: 'dialog-wide' });
        document.getElementById('mf-form').addEventListener('submit', function (e) {
          e.preventDefault();
          var c = document.getElementById('mf-code'); var good = /^\d{6}$/.test(c.value); c.value = '';
          if (!good) { P.showErrors(document.getElementById('mf-errors'), [['mf-code', 'Saisissez les 6 chiffres.']], 'mf'); return; }
          var me = P.actor().userId; S.userOverrides[me] = S.userOverrides[me] || {}; S.userOverrides[me].mfaEnrolled = true; P.save(); ACT.mfaCodes();
        });
      });
    },
    // Regenerating recovery codes keeps the second factor (it is not a disable):
    // allowed for staff too, but only after a fresh proof that, for staff,
    // included the second factor; the old codes stop working (audited).
    mfaRegen: function () {
      P.requireRecentAuth().then(function (ok) {
        if (!ok) return;
        var d0 = P.can('account:recovery_codes', {});
        if (!d0.allow) { P.openDialog('<h2 id="dlg-title">Régénération refusée</h2>' + P.serverNote(d0.status, d0.code) + '<div class="dialog-actions"><button class="btn btn-primary" type="button" data-close>Fermer</button></div>'); return; }
        P.audit('account.recovery_codes.regenerated', P.actor().userId, 'succès', 'Anciens codes invalidés (simulation)', 'security');
        ACT.mfaCodes();
      });
    },
    mfaCodes: function () {
      P.openDialog('<h2 id="dlg-title">Codes de récupération</h2><p>Chaque code sert une fois si vous perdez votre téléphone. Gardez-les hors ligne.</p><div class="code-list" aria-label="Codes d’exemple">' + ['exemple-0000', 'exemple-1111', 'exemple-2222', 'exemple-3333', 'exemple-4444', 'exemple-5555', 'exemple-6666', 'exemple-7777'].map(function (c) { return '<span>' + c + '</span>'; }).join('') + '</div>' + P.simNote('Codes d’exemple inutilisables ; aucun code réel n’existe.') + '<div class="dialog-actions"><button class="btn btn-primary" type="button" data-close>J’ai mis mes codes de côté</button></div>');
      document.getElementById('dialog').addEventListener('close', function once() { document.getElementById('dialog').removeEventListener('close', once); render(); });
    },
    mfaOff: function () {
      var d0 = P.can('account:mfa_disable', {});
      if (d0.code === 'staff_mfa_mandatory') { P.openDialog('<h2 id="dlg-title">Désactivation refusée</h2><p>Le second facteur est obligatoire tant que ce compte a un rôle d’administration. Un autre administrateur doit d’abord retirer ce rôle par la procédure contrôlée.</p>' + P.serverNote(d0.status, d0.code) + '<div class="dialog-actions"><button class="btn btn-primary" type="button" data-close>Fermer</button></div>'); return; }
      P.requireRecentAuth().then(function (ok) { if (!ok) return; P.confirm({ title: 'Désactiver la vérification en deux étapes ?', body: '<p>Votre compte sera protégé par le mot de passe seul. Une alerte sera envoyée à votre adresse.</p>', confirmLabel: 'Désactiver' }).then(function (r) { if (r) { var me = P.actor().userId; S.userOverrides[me] = S.userOverrides[me] || {}; S.userOverrides[me].mfaEnrolled = false; P.save(); render(); } }); });
    },
    revokeDevice: function (b) { var d = S.db.devices.filter(function (x) { return x.id === b.getAttribute('data-dev'); })[0]; d.revoked = true; P.save(); render(); P.announce('Appareil déconnecté (simulation : en production, le serveur révoquerait sa session).'); },
    revokeOthers: function () { P.confirm({ title: 'Déconnecter les autres appareils ?', body: '<p>Toutes vos autres sessions seront fermées. Cet appareil reste connecté.</p>', confirmLabel: 'Déconnecter' }).then(function (ok) { if (!ok) return; var me = P.actor().userId; S.db.devices.forEach(function (d) { if (d.userId === me && !d.current) d.revoked = true; }); P.save(); render(); P.announce('Autres appareils déconnectés.'); }); },
    requestExport: function () { P.requireRecentAuth().then(function (ok) { if (!ok) return; P.memory.exportState = 'pending'; render(); P.announce('Export demandé.'); }); },
    exportReady: function () { P.memory.exportState = 'ready'; render(); },
    downloadExport: function () { download('teka-export-exemple.json', JSON.stringify(exportJson(), null, 2), 'application/json'); P.announce('Fichier d’exemple téléchargé (données fictives).'); },
    deleteAccount: function () {
      var a = P.actor();
      var owned = P.myMemberships().filter(function (m) { return m.role === 'owner'; });
      var d0 = P.can('account:self_delete', {});
      if (d0.code === 'staff_role_held') {
        P.openDialog('<h2 id="dlg-title">Suppression en libre-service indisponible</h2><p>Ce compte a un rôle d’administration. Ses rôles doivent d’abord être retirés par la procédure contrôlée (un autre administrateur, journalisée) ; la suppression devient ensuite possible ici.</p><p class="small muted">Réponse simulée : 409 staff_role_held.</p><div class="dialog-actions"><button class="btn btn-primary" type="button" data-close>Fermer</button></div>');
        return;
      }
      P.requireRecentAuth().then(function (ok) {
        if (!ok) return;
        if (owned.length) {
          P.openDialog('<h2 id="dlg-title">D’abord, votre foyer</h2><p>Vous êtes propriétaire de ' + owned.map(function (m) { return esc(P.household(m.householdId).label); }).join(', ') + '. Un foyer ne reste jamais sans propriétaire.</p><ul class="list-dots"><li>Transférez la propriété à un autre adulte du foyer (il ou elle doit accepter) ;</li><li>ou supprimez le foyer et les données des enfants.</li></ul><p class="small muted">Le transfert de propriété est une proposition pour la production ; il n’est pas simulé ici.</p><div class="dialog-actions"><button class="btn btn-secondary" type="button" data-close>Fermer</button><a class="btn btn-primary" href="#/app/foyer" data-close-nav>Gérer le foyer</a></div>');
          return;
        }
        P.confirm({ title: 'Supprimer votre compte ?', danger: true, typed: 'SUPPRIMER', confirmLabel: 'Programmer la suppression', body: '<p>Vos sessions sont fermées tout de suite. Pendant 7 jours, vous pouvez annuler la demande ; ensuite le compte est effacé.</p><p class="small muted">Les sauvegardes chiffrées expirent sous 35 jours au plus ; une restauration réapplique toujours les suppressions.</p>' }).then(function (r) {
          if (!r) return; S.userOverrides[a.userId] = S.userOverrides[a.userId] || {}; S.userOverrides[a.userId].deletionScheduled = TODAY; P.save(); render();
        });
      });
    },
    cancelDelete: function () { var a = P.actor(); delete S.userOverrides[a.userId].deletionScheduled; P.save(); render(); P.announce('Suppression annulée.'); },
    applyUpdate: function () { P.announce('Simulation : la page serait rechargée sur la nouvelle version.'); go('#/installer'); },
    laterUpdate: function () { P.announce('La mise à jour attendra le prochain lancement.'); go('#/installer'); }
  };

  root.addEventListener('click', function (e) {
    var b = e.target.closest('[data-act]');
    if (b && root.contains(b)) { var fn = ACT[b.getAttribute('data-act')]; if (fn) fn(b, e); return; }
    var s = e.target.closest('[data-scroll]');
    if (s) { e.preventDefault(); var t = document.getElementById(s.getAttribute('data-scroll')); if (t) { t.scrollIntoView(); var h = t.querySelector('h2'); if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); } } }
  });
  root.addEventListener('submit', function (e) {
    var f = e.target.closest('[data-form]');
    if (!f) return;
    e.preventDefault();
    FORMS[f.getAttribute('data-form')](f);
  });
  root.addEventListener('input', function (e) { if (e.target.hasAttribute('data-reqs')) updateReqs(e.target); });
  root.addEventListener('change', function (e) {
    var k = e.target.getAttribute('data-change');
    if (k === 'household') { S.activeHousehold = e.target.value; P.clearTransient(); P.save(); go('#/app/aujourdhui'); P.announce('Foyer changé. Les informations du foyer précédent ont été retirées de l’écran.'); }
    if (k === 'kid') go('#/app/enfants/' + e.target.value);
    if (k === 'draft') { P.memory.draft = e.target.checked; render(); }
  });
  window.addEventListener('hashchange', render);
  render();
})();
