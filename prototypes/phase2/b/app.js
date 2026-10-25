/* Direction B · « Carnet azur » — comparison prototype. Three screens only:
   dashboard, lesson overview, active lesson. In-memory state, no storage. */
(function () {
  'use strict';
  var DEMO = window.TEKA_DATA.demo, MEDIA = window.TEKA_DATA.media || {}, I = window.tekaIcon;
  var state = { child: 'ps' };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; })
      .replace(/'/g, '’').replace(/ ([?!;:»])/g, ' $1').replace(/« /g, '« ');
  }
  function lesson() { return DEMO.lessons[(state.child === 'ps' ? 'PS' : 'GS') + ':' + DEMO.demoDate]; }
  function img(key, sizes) {
    var m = MEDIA[key]; if (!m) return '';
    return '<img src="../' + m.srcset[1][0] + '" srcset="' + m.srcset.map(function (s) { return '../' + s[0] + ' ' + s[1] + 'w'; }).join(', ') + '" sizes="' + sizes + '" alt="' + esc(m.alt) + '" width="' + m.srcset[1][1] + '" height="' + Math.round(m.h * m.srcset[1][1] / m.w) + '">';
  }
  function levelName() { return state.child === 'ps' ? 'Petite section' : 'Grande section'; }
  function dur(L) { return L.level === 'PS' ? '≈ 45 min souples · ' + L.budget.guided + ' min guidées' : '≈ 45 min souples · 3 à 4 activités'; }

  function shell(view, cur) {
    var nav = [['today', '#/', 'Aujourd’hui'], ['cal', '../a/index.html#/calendrier', 'Calendrier'], ['prog', '../a/index.html#/progres', 'Progrès'], ['res', '../a/index.html#/ressources', 'Ressources']];
    return '<a class="skip" href="#main" data-skip>Aller au contenu</a><div class="strip" role="note">Direction B · comparaison · Prototype · données fictives · <a href="../index.html">Index</a></div>' +
      '<header class="hdr"><div class="hdr-in"><a class="logo" href="#/"><i aria-hidden="true"></i>teka</a>' +
      '<nav class="topnav" aria-label="Navigation principale">' + nav.map(function (n) { return '<a href="' + n[1] + '"' + (cur === n[0] ? ' aria-current="page"' : '') + '>' + esc(n[2]) + '</a>'; }).join('') + '</nav>' +
      '<span class="grow"></span><label class="child-sel"><span>Enfant</span><select id="child" aria-label="Enfant suivi"><option value="ps"' + (state.child === 'ps' ? ' selected' : '') + '>DEMO-PS · Petite section</option><option value="gs"' + (state.child === 'gs' ? ' selected' : '') + '>DEMO-GS · Grande section</option></select></label></div></header>' +
      '<main id="main" tabindex="-1">' + view + '</main>';
  }

  function dashboard() {
    var L = lesson(), base = '#/seance';
    // B has no observation screen: the last step honestly hands over to Direction A.
    var tiles = [['0', 'Préparer', L.prep.min + ' min · ' + L.materials.length + ' éléments à préparer', base, true]].concat(L.activities.map(function (a) {
      return [String(a.n), a.title, (a.kind === 'guided' ? 'avec vous' : 'jeu libre') + ' · ' + a.min + ' min', base + '/activite/' + a.n, false];
    })).concat([['✓', 'Noter', '1 minute · s’ouvre dans la direction A', '../a/index.html#/seance/' + state.child + '/' + DEMO.demoDate + '/observation', false]]);
    var days = '';
    for (var i = 0; i < 5; i++) { var d = 26 + i; days += '<a href="../a/index.html#/calendrier/2026-10?jour=2026-10-' + d + '"' + (i === 0 ? ' class="is-today" aria-current="date"' : '') + '><span>' + ['lun.', 'mar.', 'mer.', 'jeu.', 'ven.'][i] + '</span><strong>' + d + '</strong></a>'; }
    var obs = DEMO.seed[state.child].observations;
    return '<section class="mast"><p class="mast-date" aria-hidden="true">26<small>octobre · lundi</small></p><div><p class="label">Ce soir · ' + esc(levelName()) + ' · date de démonstration</p><h1>' + esc(L.title) + '</h1><p>' + esc(L.child) + '</p><p><span class="sample">Extrait illustratif — pas une leçon validée</span></p></div></section>' +
      '<nav aria-label="Parcours de la séance"><ol class="journey">' + tiles.map(function (t, i) {
        return '<li style="display:contents"><a class="jt' + (t[4] ? ' is-cur' : '') + '" href="' + t[3] + '"><span class="n" aria-hidden="true">' + esc(t[0]) + '</span><span class="t">' + (i === 0 ? '' : '<span class="sr-only">Étape ' + i + ' : </span>') + esc(t[1]) + '</span><span class="m">' + esc(t[2]) + '</span></a></li>';
      }).join('') + '</ol></nav>' +
      '<div class="tiles"><section class="tile span-2" aria-labelledby="b-m"><p class="label">À préparer</p><h2 id="b-m">' + esc(dur(L)) + '</h2><ul class="checks">' + L.materials.map(function (m) { return '<li><span class="box" aria-hidden="true"></span><span><strong>' + esc(m.item) + '</strong> — ' + esc(m.note) + '</span></li>'; }).join('') + '</ul><p><a class="btn btn-blue" href="#/seance">Ouvrir la séance ' + I('right') + '</a></p></section>' +
      '<figure class="tile tile-art span-2">' + img('offscreen', '(min-width: 980px) 600px, 100vw') + '</figure>' +
      '<section class="tile tile-warm" aria-labelledby="b-r"><p class="label">À reprendre</p><h2 id="b-r">' + (state.child === 'ps' ? 'Comptines et équilibre' : 'Rien à reprendre') + '</h2><p>' + (state.child === 'ps' ? 'Jeudi 22 octobre · 2 activités sur 4. Aucune obligation.' : 'Les dates passées ne sont jamais des devoirs.') + '</p></section>' +
      '<section class="tile" aria-labelledby="b-w"><p class="label">Cette semaine</p><h2 id="b-w" class="sr-only">Cette semaine</h2><div class="days">' + days + '</div></section>' +
      '<section class="tile tile-azure" aria-labelledby="b-o"><p class="label">Observations</p><h2 id="b-o">' + (obs.length ? obs.length + ' observations notées, sans note ni pourcentage' : 'Pas encore d’observation') + '</h2><p>' + (obs.length ? 'Dernière : « ' + esc(obs[obs.length - 1].note) + ' »' : 'Elles apparaissent après une séance, ou à tout moment.') + '</p></section>' +
      '<section class="tile" aria-labelledby="b-p"><p class="label">Programme</p><p class="big-num" aria-hidden="true">P1</p><h2 id="b-p">Fondations · octobre</h2></section></div>';
  }

  function overview() {
    var L = lesson();
    var secs = [['Objectifs', '<ul>' + L.goals.map(function (g) { return '<li>— ' + esc(g.fr) + '</li>'; }).join('') + '</ul>'],
      ['Matériel', '<ul class="checks">' + L.materials.map(function (m) { return '<li><span class="box" aria-hidden="true"></span><span><strong>' + esc(m.item) + '</strong> — ' + esc(m.note) + '</span></li>'; }).join('') + '</ul>'],
      ['Déroulé', '<ol class="timeline">' + L.shape.map(function (s) { return '<li><strong>' + s.min + ' min</strong><span>' + esc(s.label) + '</span><span class="pill' + (s.kind === 'guided' ? '' : ' pill-warm') + '">' + (s.kind === 'guided' ? 'Avec vous' : s.kind === 'free' ? 'Libre' : 'Pause') + '</span></li>'; }).join('') + '</ol>'],
      ['Sécurité et écran', '<ul>' + L.safety.concat([L.screen, L.printerFree]).map(function (s) { return '<li>— ' + esc(s) + '</li>'; }).join('') + '</ul>']];
    return '<div class="nb"><nav class="nb-index" aria-label="Sections">' + secs.map(function (s, i) { return '<a href="#sec-' + i + '" data-anchor><span>' + (i + 1) + '</span>' + esc(s[0]) + '</a>'; }).join('') + '</nav><div>' +
      '<div class="nb-head"><div><p class="label">' + esc(levelName() + ' · lundi 26 octobre · démonstration') + '</p><h1>' + esc(L.title) + '</h1><p style="margin-top:8px"><span class="sample">Extrait illustratif — pas une leçon validée</span> ' + esc(dur(L)) + '</p></div><a class="btn btn-blue" href="#/seance/activite/1">' + I('play') + 'Commencer</a></div>' +
      secs.map(function (s, i) { return '<section class="nb-sec" id="sec-' + i + '" aria-labelledby="h-' + i + '" tabindex="-1"><span class="n" aria-hidden="true">0' + (i + 1) + '</span><div><h2 id="h-' + i + '">' + esc(s[0]) + '</h2>' + s[1] + '</div></section>'; }).join('') + '</div></div>';
  }

  function active(n) {
    var L = lesson(); n = Math.max(1, Math.min(L.activities.length, n)); var A = L.activities[n - 1];
    var seg = '<nav aria-label="Activités"><div class="progress-seg">' + L.activities.map(function (a) {
      return '<a href="#/seance/activite/' + a.n + '" class="' + (a.n === n ? 'is-cur' : a.n < n ? 'is-done' : '') + '"' + (a.n === n ? ' aria-current="step"' : '') + '><span>' + a.n + '. ' + esc(a.title) + '</span></a>';
    }).join('') + '</div></nav>';
    var chat = '<section class="chat" aria-labelledby="say"><h2 id="say" class="label">À dire en français</h2>' + A.dialogue.map(function (d) {
      return '<p class="bubble b-parent"><span class="who">Vous</span>« ' + esc(d.p) + ' »</p><p class="bubble b-child"><span class="who">L’enfant</span>' + esc(d.c) + '</p><p class="bubble b-recast"><span class="who">Vous reprenez</span>« ' + esc(d.r) + ' »</p>';
    }).join('') + '</section>';
    return seg + '<div class="act"><div><p class="act-num" aria-hidden="true">' + n + '</p><p class="label" style="margin-top:16px">' + esc('Activité ' + n + ' sur ' + L.activities.length + ' · ' + (A.kind === 'guided' ? 'avec vous' : 'jeu libre') + ' · environ ' + A.min + ' min') + '</p><h1>' + esc(A.title) + '</h1><ol>' + A.steps.map(function (s) { return '<li><span>' + esc(s) + '</span></li>'; }).join('') + '</ol>' +
      (A.media ? '<figure class="art">' + img(A.media, '280px') + '</figure>' : '') + '</div><div>' + chat +
      '<details class="art"><summary style="min-height:44px;display:flex;align-items:center;font-weight:700;cursor:pointer">Aide en anglais pour le parent (EN)</summary><p lang="en">' + esc(A.en) + '</p></details></div></div>' +
      '<div class="act-bar">' + (n > 1 ? '<a class="btn btn-line" href="#/seance/activite/' + (n - 1) + '">' + I('left') + 'Précédent</a>' : '<a class="btn btn-line" href="#/seance">' + I('left') + 'Préparation</a>') +
      (n < L.activities.length ? '<a class="btn btn-blue" href="#/seance/activite/' + (n + 1) + '">Suivant ' + I('right') + '</a>' : '<a class="btn btn-blue" href="../a/index.html#/seance/' + state.child + '/2026-10-26/observation">Terminer et noter (direction A) ' + I('right') + '</a>') + '</div>';
  }

  function render() {
    var h = location.hash.replace(/^#/, '') || '/', m = h.match(/^\/seance\/activite\/(\d+)/), html, title;
    if (m) { html = active(parseInt(m[1], 10)); title = 'Activité ' + m[1]; }
    else if (h.indexOf('/seance') === 0) { html = overview(); title = 'Préparation'; }
    else { html = dashboard(); title = 'Aujourd’hui'; }
    document.getElementById('app').innerHTML = shell(html, 'today');
    document.title = title + ' · Teka Edu · Direction B (prototype)';
    var h1 = document.querySelector('main h1');
    if (h1 && !render.keep) { h1.setAttribute('tabindex', '-1'); h1.focus({ preventScroll: true }); window.scrollTo(0, 0); }
    render.keep = false;
  }
  document.addEventListener('change', function (e) {
    if (e.target.id === 'child') { state.child = e.target.value; render.keep = true; render(); document.getElementById('child').focus(); }
  });
  document.addEventListener('click', function (e) {
    var a = e.target.closest('a[data-anchor], a[data-skip]'); if (!a) return;
    e.preventDefault(); var t = document.getElementById(a.getAttribute('href').slice(1)); if (t) { t.focus(); t.scrollIntoView(); }
  });
  window.addEventListener('hashchange', render);
  render();
})();
