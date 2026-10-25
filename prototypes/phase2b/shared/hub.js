/* Phase 2B review hub: scenario selector (review-only, never a public role
   picker), the 18 required views and their states. */
(function () {
  'use strict';
  var P = window.P2B, esc = P.esc, fr = P.fr, ic = P.icon, S = P.state;
  var root = document.getElementById('app');
  var FAM = 'famille/index.html#', ADM = 'admin/index.html#', PED = 'pedagogie/index.html#';

  // [id, title, shell, scenario, primary href, [[label, href, scenario?], ...]]
  var VIEWS = [
    ['V01', 'Page d’accueil publique', 'Public', 'visitor', FAM + '/', [['Installer l’application (public)', FAM + '/installer']]],
    ['V02', 'Inscription', 'Public', 'visitor', FAM + '/inscription', [['E-mail envoyé', FAM + '/inscription?etat=envoye']]],
    ['V03', 'Vérification de l’adresse', 'Public', 'visitor', FAM + '/verification?etat=valide', [['En attente', FAM + '/verification?etat=attente'], ['Lien expiré', FAM + '/verification?etat=expire'], ['Lien déjà utilisé', FAM + '/verification?etat=utilise'], ['Lien invalide', FAM + '/verification?etat=invalide']]],
    ['V04', 'Connexion et mot de passe oublié', 'Public', 'visitor', FAM + '/connexion', [['Identifiants incorrects', FAM + '/connexion?etat=identifiants'], ['Trop de tentatives', FAM + '/connexion?etat=verrouille'], ['Adresse non vérifiée', FAM + '/connexion?etat=non-verifie'], ['Compte suspendu', FAM + '/connexion?etat=suspendu'], ['Deuxième étape (code)', FAM + '/connexion?etat=mfa'], ['Session expirée', FAM + '/connexion?etat=session-expiree'], ['Session fermée ailleurs', FAM + '/connexion?etat=session-revoquee'], ['Mot de passe oublié', FAM + '/mot-de-passe-oublie'], ['Lien envoyé', FAM + '/mot-de-passe-oublie?etat=envoye'], ['Nouveau mot de passe', FAM + '/reinitialisation'], ['Lien de réinitialisation expiré', FAM + '/reinitialisation?etat=expire'], ['Lien déjà utilisé', FAM + '/reinitialisation?etat=utilise'], ['Mot de passe changé', FAM + '/reinitialisation?etat=ok'], ['Déconnecté', FAM + '/deconnecte']]],
    ['V05', 'Création du foyer (accueil)', 'Famille', 'newParent', FAM + '/bienvenue/1', [['Étape 2 · premier enfant', FAM + '/bienvenue/2', 'newParent'], ['Compte sans foyer', FAM + '/app/aujourdhui', 'newParent']]],
    ['V06', 'Ajouter et modifier un enfant', 'Famille', 'parentA', FAM + '/app/enfants/ajouter', [['Modifier Noé (PS)', FAM + '/app/enfants/chd_9PX2/modifier'], ['Imani : changement de niveau conservé', FAM + '/app/enfants/chd_5GT4/modifier'], ['Profil archivé (Kito)', FAM + '/app/enfants/chd_8ZW3/modifier'], ['Liste des profils et archivés', FAM + '/app/enfants']]],
    ['V07', 'Frères et sœurs dans la même classe', 'Famille', 'parentA', FAM + '/app/aujourdhui', [['Deuxième séance le même jour (409)', FAM + '/app/aujourdhui?demo=deuxieme-seance'], ['Aidant·e : un seul profil confié', FAM + '/app/aujourdhui', 'caregiverA']]],
    ['V08', 'Progrès individuels d’un enfant', 'Famille', 'parentA', FAM + '/app/enfants/chd_3MK8', [['Noé (même classe, autre historique)', FAM + '/app/enfants/chd_9PX2'], ['Imani (GS, inscription précédente)', FAM + '/app/enfants/chd_5GT4'], ['Octobre seulement', FAM + '/app/enfants/chd_3MK8?periode=2026-10'], ['Parent B ouvre le profil de Mila (refus)', FAM + '/app/enfants/chd_3MK8', 'parentB'], ['Aidant·e ouvre Mila (non confiée)', FAM + '/app/enfants/chd_3MK8', 'caregiverA']]],
    ['V09', 'Paramètres du compte parent', 'Famille', 'parentA', FAM + '/app/compte', [['Session fermée (après révocation)', FAM + '/connexion?etat=session-revoquee', 'visitor']]],
    ['V10', 'Invitations et aidants', 'Famille', 'parentA', FAM + '/app/foyer', [['Lien d’invitation, non connecté (générique)', FAM + '/invitation?jeton=inv_1', 'visitor'], ['Tante A (adresse invitée, vérifiée) : aperçu puis acceptation', FAM + '/invitation?jeton=inv_1', 'invitee'], ['Tante A, adresse non vérifiée', FAM + '/invitation?jeton=inv_1', 'inviteeUnverified'], ['Autre compte connecté (Parent B)', FAM + '/invitation?jeton=inv_1', 'parentB'], ['Lien expiré (Tante A)', FAM + '/invitation?jeton=inv_4', 'invitee'], ['Lien annulé (Tante A)', FAM + '/invitation?jeton=inv_5', 'invitee'], ['Vue de l’aidant·e (deux foyers)', FAM + '/app/foyer', 'caregiverA']]],
    ['V11', 'Tableau de bord Superadmin', 'Superadmin', 'superadmin', ADM + '/', [['Sans second facteur (refus)', ADM + '/', 'superadminNoMfa'], ['Parent sur /admin (refus)', ADM + '/', 'parentA'], ['Admin. pédagogique sur /admin (refus)', ADM + '/', 'pedagogue']]],
    ['V12', 'Liste des comptes', 'Superadmin', 'superadmin', ADM + '/utilisateurs', [['Page 3', ADM + '/utilisateurs?page=3'], ['Filtre : suspendus', ADM + '/utilisateurs?statut=suspended'], ['Recherche sans résultat', ADM + '/utilisateurs?q=inconnu%40exemple.test']]],
    ['V13', 'Fiche compte et statut', 'Superadmin', 'superadmin', ADM + '/utilisateurs/usr_A01', [['Votre propre compte (garde-fous)', ADM + '/utilisateurs/usr_SA1'], ['Autre Superadmin', ADM + '/utilisateurs/usr_SA2'], ['Compte non vérifié / suppression demandée', ADM + '/utilisateurs?statut=deletion_requested']]],
    ['V14', 'Vue des foyers', 'Superadmin', 'superadmin', ADM + '/foyers', [['Détail du foyer A (sans données d’enfant)', ADM + '/foyers?foyer=hh_A7Q2']]],
    ['V15', 'Analyses globales', 'Superadmin', 'superadmin', ADM + '/analyses', [['Petite cohorte masquée (GS, octobre)', ADM + '/analyses?cohorte=2026-10&niveau=GS'], ['Cohorte de septembre', ADM + '/analyses?cohorte=2026-09']]],
    ['V16', 'Audit et sécurité', 'Superadmin', 'superadmin', ADM + '/securite', [['Échecs de sécurité', ADM + '/securite?cat=failure'], ['Changements de rôle', ADM + '/securite?cat=role']]],
    ['V17', 'Configuration de la plateforme', 'Superadmin', 'superadmin', ADM + '/configuration', [['Modèle : invitation', ADM + '/configuration?modele=invite'], ['Masquage d’urgence : acceptez d’abord septembre dans V18 (Responsable éditorial), puis revenez ici', ADM + '/configuration']]],
    ['V18', 'Administration pédagogique', 'Pédagogie', 'pedagogue', PED + '/', [['Paquet de septembre (simulation)', PED + '/paquet/2026-09'], ['Responsable éditorial : acceptation', PED + '/paquet/2026-09', 'editorialOwner'], ['Superadmin sur /pedagogie (refus)', PED + '/', 'superadmin'], ['Parent sur /pedagogie (refus)', PED + '/', 'parentA']]]
  ];

  function link(label, href, scn) { return '<a href="' + href + '" data-scenario="' + scn + '">' + fr(label) + '</a>'; }
  function render() {
    var cur = S.scenario;
    var scn = Object.keys(P.SCENARIOS).map(function (k) {
      var s = P.SCENARIOS[k];
      return '<label><input type="radio" name="scn" value="' + k + '"' + (k === cur ? ' checked' : '') + '><span><strong>' + fr(s.label) + '</strong><small>' + fr(s.desc) + '</small></span></label>';
    }).join('');
    var views = VIEWS.map(function (v) {
      return '<article class="card hub-view"><span class="vid">' + v[0] + ' · ' + esc(v[2]) + '</span><h3>' + link(v[1], v[4], v[3]) + '</h3><p class="small muted">Scénario : ' + fr(P.SCENARIOS[v[3]].label) + '</p>' +
        (v[5].length ? '<ul>' + v[5].map(function (s) { return '<li>' + link(s[0], s[1], s[2] || v[3]) + (s[2] && s[2] !== v[3] ? ' <span class="small muted">(' + fr(P.SCENARIOS[s[2]].label.split(' · ')[0]) + ')</span>' : '') + '</li>'; }).join('') + '</ul>' : '') + '</article>';
    }).join('');
    root.innerHTML = P.strip('hub') + '<main id="main" class="view"><div class="page-head"><p class="eyebrow">' + ic('layers') + 'Teka Edu · Phase 2B · brouillon pour revue</p><h1>Comptes familles, Superadmin et PWA</h1>' +
      '<p class="lede">Prototypes statiques et cliquables, données fictives. Ce n’est ni une application, ni une authentification, ni un serveur : chaque connexion, e-mail, contrôle d’accès ou réponse « serveur » est simulé à partir du modèle de référence. Direction A « L’Atelier clair », base préférée du responsable du projet, sous réserve de son acceptation finale.</p></div>' +
      '<div class="stack-lg">' +
      '<section class="card stack" id="scenarios" aria-labelledby="h-scn"><h2 id="h-scn">Scénario de revue</h2><p class="muted">Réservé à la revue : choisit le compte fictif utilisé par les prototypes. Un vrai produit n’a pas de sélecteur de rôle ; les rôles viennent du serveur.</p><form class="stack" id="scn-form"><fieldset><legend class="sr-only">Compte fictif</legend><div class="scn-list">' + scn + '</div></fieldset>' +
      '<div class="row"><button class="btn btn-primary" type="submit">Appliquer ce scénario</button><button class="btn btn-secondary" type="button" id="reset">Réinitialiser les données fictives</button></div></form>' +
      '<details class="disclosure"><summary>Simuler un conflit de version (concurrence optimiste)' + ic('down') + '</summary><div class="disclosure-body stack"><label class="choice"><input type="checkbox" data-flag="childConflict"' + (S.flags.childConflict ? ' checked' : '') + '><span>Prochain enregistrement d’un profil d’enfant : 409</span></label><label class="choice"><input type="checkbox" data-flag="userConflict"' + (S.flags.userConflict ? ' checked' : '') + '><span>Prochaine action sur un compte (Superadmin) : 409</span></label><label class="choice"><input type="checkbox" data-flag="configConflict"' + (S.flags.configConflict ? ' checked' : '') + '><span>Prochain enregistrement de la configuration : 409</span></label></div></details>' +
      '<p class="small muted">État de démonstration : une seule clé <span class="mono">' + esc(P.STORE_KEY) + '</span> dans sessionStorage (onglet). Aucune autre clé n’est lue ni effacée ; pas de localStorage, pas de réseau, pas de service worker.</p></section>' +
      '<section class="stack" aria-labelledby="h-views"><h2 id="h-views">Les 18 vues requises</h2><p class="muted">Chaque lien applique d’abord le scénario indiqué.</p><div class="hub-grid">' + views + '</div></section>' +
      '<section class="card stack" aria-labelledby="h-more"><h2 id="h-more">Autres états à revoir</h2><div class="grid-3">' +
      '<div><h3>Application web (PWA)</h3><ul class="list-plain small"><li>' + link('Guide d’installation (connecté)', FAM + '/installer', 'parentA') + '</li><li>' + link('Mise à jour disponible', FAM + '/installer?etat=maj', 'parentA') + '</li><li>' + link('Hors ligne', FAM + '/installer?etat=hors-ligne', 'parentA') + '</li><li>' + link('Android', FAM + '/installer?plateforme=android', 'visitor') + '</li></ul></div>' +
      '<div><h3>Isolement et refus</h3><ul class="list-plain small"><li>' + link('Parent B : Sami (PS) seulement', FAM + '/app/aujourdhui', 'parentB') + '</li><li>' + link('Parent B ouvre Noé', FAM + '/app/enfants/chd_9PX2', 'parentB') + '</li><li>' + link('Aidant·e modifie Noé (refus)', FAM + '/app/enfants/chd_9PX2/modifier', 'caregiverA') + '</li><li>' + link('Aidant·e ajoute un enfant (refus)', FAM + '/app/enfants/ajouter', 'caregiverA') + '</li><li>' + link('Visiteur sur l’espace famille', FAM + '/app/aujourdhui', 'visitor') + '</li></ul></div>' +
      '<div><h3>Historique Phase 2</h3><ul class="list-plain small"><li><a href="../phase2/index.html">Revue Phase 2 (inchangée)</a></li><li><a href="../phase2/a/index.html#/aujourdhui">Direction A · séance guidée</a></li><li><a href="../phase2/a/index.html#/admin/paquet/2026-09">Ancienne simulation d’administration</a></li></ul></div></div>' +
      '<p class="small muted">Documentation : <span class="mono">docs/design/README.md</span>, <span class="mono">docs/architecture/</span> et le rapport <span class="mono">TEKA_EDU_PHASE2B_FAMILY_AND_SUPERADMIN_REPORT.md</span> (brouillon, revue Codex en attente).</p></section></div></main>';
  }
  root.addEventListener('click', function (e) {
    var a = e.target.closest('a[data-scenario]');
    if (a) { P.setScenario(a.getAttribute('data-scenario')); return; }
    if (e.target.id === 'reset') { P.reset(); render(); P.announce('Données fictives réinitialisées.'); }
  });
  root.addEventListener('submit', function (e) {
    if (e.target.id !== 'scn-form') return;
    e.preventDefault();
    var v = e.target.querySelector('input[name=scn]:checked').value;
    P.setScenario(v); render(); P.announce('Scénario appliqué : ' + P.SCENARIOS[v].label + '.');
  });
  root.addEventListener('change', function (e) {
    var f = e.target.getAttribute('data-flag');
    if (f) { S.flags[f] = e.target.checked; P.save(); }
  });
  render();
})();
