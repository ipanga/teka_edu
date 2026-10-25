/* Direction A · « L’Atelier clair » — prototype logic (static, no network, no API).
   State lives in memory and in ONE namespaced sessionStorage key (teka-proto-phase2:v1).
   Nothing here is production code; see docs/design/DESIGN_TO_IMPLEMENTATION_HANDOFF.md. */
(function () {
  'use strict';
  var D = window.TEKA_DATA, CAL = D.calendar, DEMO = D.demo, MEDIA = D.media || {};
  var NS = 'teka-proto-phase2:v1';
  var I = window.tekaIcon;
  var DEMO_DATE = DEMO.demoDate;
  var DAYMAP = {};
  CAL.days.forEach(function (d) { DAYMAP[d.d] = d; });
  var MONTHS = CAL.months.map(function (m) { return m.month; });
  var WD = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  var MO = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  var DOMAINS = [
    ['LNG', 'Langage oral et écrit'], ['MTH', 'Premiers outils mathématiques'], ['PHY', 'Activités physiques'],
    ['ART', 'Activités artistiques'], ['TSP', 'Se repérer dans le temps et l’espace'], ['VIV', 'Vivant, matière et objets'],
    ['EVR', 'Vie affective et relationnelle (EVAR)']
  ];
  var DOMAIN_NAME = {}; DOMAINS.forEach(function (d) { DOMAIN_NAME[d[0]] = d[1]; });
  var DOMAIN_COLOR = { LNG: '#254F43', MTH: '#B65F3B', PHY: '#5E8A6B', ART: '#A57A2F', TSP: '#4F6F82', VIV: '#7A8F4E', EVR: '#8A6474' };
  var LONG_TITLE = 'Découvrir ensemble trois grands cubes en bois, compter tout doucement et écouter l’histoire du petit ours qui cherche sa maison';

  /* ---------- Utilities ---------- */
  function fr(s) {
    return String(s).replace(/'/g, '’').replace(/ ([?!;:»])/g, ' $1').replace(/« /g, '« ');
  }
  function esc(s) {
    if (s === null || s === undefined) return '';
    return fr(String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }));
  }
  function attr(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function parse(d) { var p = d.split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])); }
  function iso(dt) { return dt.toISOString().slice(0, 10); }
  function addDays(d, n) { var x = parse(d); x.setUTCDate(x.getUTCDate() + n); return iso(x); }
  function fmtLong(d) { var x = parse(d); return WD[x.getUTCDay()] + ' ' + x.getUTCDate() + (x.getUTCDate() === 1 ? 'er' : '') + ' ' + MO[x.getUTCMonth()] + ' ' + x.getUTCFullYear(); }
  function fmtDay(d) { var x = parse(d); return WD[x.getUTCDay()] + ' ' + x.getUTCDate() + (x.getUTCDate() === 1 ? 'er' : '') + ' ' + MO[x.getUTCMonth()]; }
  function monthName(m) { var p = m.split('-'); return MO[+p[1] - 1] + ' ' + p[0]; }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function levelName(l) { return l === 'PS' ? 'Petite section' : 'Grande section'; }
  function levelMark(l) { return '<span class="lvl-mark lvl-' + l.toLowerCase() + '" aria-hidden="true"></span>'; }
  function levelTag(l) { return '<span class="tag ' + (l === 'GS' ? 'tag-ochre' : '') + '">' + levelMark(l) + esc(levelName(l)) + '</span>'; }
  function childId(c) { return 'DEMO-' + c.toUpperCase(); }

  /* ---------- State (one namespaced sessionStorage key) ---------- */
  function freshState() {
    return {
      v: 1, child: 'ps', children: JSON.parse(JSON.stringify(DEMO.seed)), checks: {},
      admin: { state: 'ready_for_owner', revision: 2, acceptance: null, corrections: [], log: DEMO.admin.log.slice(), r3: false }
    };
  }
  function load() {
    try {
      var raw = sessionStorage.getItem(NS);
      if (raw) { var s = JSON.parse(raw); if (s && s.v === 1) return s; }
    } catch (e) { /* storage unavailable: memory only */ }
    return freshState();
  }
  var S = load();
  function save() { try { sessionStorage.setItem(NS, JSON.stringify(S)); } catch (e) { /* memory only */ } }
  function CH() { return S.children[S.child]; }
  function LV() { return S.child.toUpperCase(); }
  function lessonKey(lv, date) { return lv + ':' + date; }
  function lessonOf(lv, date) { return DEMO.lessons[lessonKey(lv, date)] || null; }

  /* ---------- Programme data (lazy, real loading state) ---------- */
  var REC = null, progLoading = false, progError = false;
  function programmeReady() {
    if (REC) return true;
    if (D.programme) { REC = {}; D.programme.records.forEach(function (r) { REC[r.id] = r; }); return true; }
    if (!progLoading) {
      progLoading = true;
      var s = document.createElement('script');
      s.src = '../shared/data/programme.js';
      s.onload = function () { progLoading = false; render({ keepFocus: true }); };
      s.onerror = function () { progLoading = false; progError = true; render({ keepFocus: true }); };
      document.head.appendChild(s);
    }
    return false;
  }
  function objLabel(id) { return REC && REC[id] ? REC[id].fr : id; }

  /* ---------- Facets (independent, never merged) ---------- */
  function facets(child, date) {
    var day = DAYMAP[date]; if (!day) return null;
    var lv = child.toUpperCase(), c = S.children[child], f = { day: day };
    f.elig = day.e ? 'eligible' : (day.x.indexOf('holiday') >= 0 ? 'holiday' : 'weekend');
    if (!day.e) return f;
    f.entry = !c.entry ? 'not_set' : (date < c.entry ? 'before' : 'after');
    var L = lessonOf(lv, date);
    f.avail = L ? 'demo' : 'not_authored';
    var p = c.progress[lessonKey(lv, date)];
    f.revisits = p ? (p.revisits || 0) : 0;
    if (p) {
      if (p.status === 'done') f.part = p.completedOn === date ? 'done_on_date' : 'done_later';
      else if (p.status === 'partial') f.part = 'partial';
      else if (p.status === 'inprogress') f.part = p.paused ? 'paused' : 'in_progress';
      else f.part = 'not_started';
      f.p = p;
    } else if (date > DEMO_DATE) f.part = 'future';
    else if (L && date < DEMO_DATE && f.entry === 'after') f.part = 'missed';
    else f.part = 'not_started';
    return f;
  }
  var PART_TEXT = {
    not_started: 'Pas commencée', future: 'À venir', in_progress: 'En cours', paused: 'Commencée, en pause',
    partial: 'Partiellement faite', done_on_date: 'Faite le jour prévu', done_later: 'Faite plus tard',
    missed: 'Pas faite — simple information, aucune obligation'
  };
  function partText(f) {
    var t = PART_TEXT[f.part] || '';
    if (f.part === 'done_later' && f.p) t += ', le ' + fmtDay(f.p.completedOn);
    if ((f.part === 'paused' || f.part === 'partial') && f.p) t += ' (' + f.p.done.length + ' activité' + (f.p.done.length > 1 ? 's' : '') + ' sur 4)';
    return t;
  }
  function eligText(f) {
    var d = f.day;
    if (f.elig === 'weekend') return 'Week-end : pas de séance prévue';
    if (f.elig === 'holiday') return (d.x.indexOf('weekend') >= 0 ? 'Week-end et jour férié légal en RDC' : 'Jour férié légal en RDC') + ' : pas de séance';
    return 'Date d’enseignement Teka' + (d.b ? ' — pendant les vacances scolaires, Teka continue' : '');
  }
  function entryText(f, child) {
    var c = S.children[child];
    if (f.entry === 'not_set') return 'Date d’entrée dans Teka non définie';
    if (f.entry === 'before') return 'Avant l’entrée dans Teka (' + fmtDay(c.entry) + ') — rien n’est en retard';
    return 'Après l’entrée dans Teka (' + fmtDay(c.entry) + ')';
  }
  function availText(f) {
    return f.avail === 'demo' ? 'Exemple de démonstration disponible (contenu fictif, non validé)' : 'Pas encore rédigée : le contenu de ce mois n’est pas validé';
  }

  /* One-session-per-day guard. Returns the key of another lesson used today. */
  function otherSessionToday(key) {
    var prog = CH().progress, k;
    for (k in prog) {
      if (k === key) continue;
      var p = prog[k];
      if (p.sessionOn === DEMO_DATE && (p.status === 'inprogress' || p.completedOn === DEMO_DATE || p.lastOn === DEMO_DATE)) return k;
    }
    return null;
  }

  /* ---------- Router ---------- */
  function parseHash() {
    var h = location.hash.replace(/^#/, '') || '/aujourdhui';
    var q = h.indexOf('?');
    var path = q >= 0 ? h.slice(0, q) : h;
    return { parts: path.split('/').filter(Boolean), params: new URLSearchParams(q >= 0 ? h.slice(q + 1) : ''), path: path };
  }
  function route() {
    var r = parseHash(), p = r.parts, q = r.params;
    switch (p[0]) {
      case 'profils': return viewProfiles(q);
      case 'aujourdhui': return viewToday(q);
      case 'seance': {
        var lv = (p[1] || '').toUpperCase(), date = p[2];
        if (lv === 'PS' || lv === 'GS') {
          if (S.child !== lv.toLowerCase()) { S.child = lv.toLowerCase(); save(); }
          if (!p[3]) return viewOverview(lv, date, q);
          if (p[3] === 'activite') return viewActivity(lv, date, parseInt(p[4], 10) || 1, q);
          if (p[3] === 'observation') return viewObservation(lv, date, q);
          if (p[3] === 'bilan') return viewSummary(lv, date, q);
        }
        return viewNotFound();
      }
      case 'calendrier': return viewCalendar(p[1], q);
      case 'programme': return viewProgramme(q);
      case 'progres': return p[1] === 'observation' ? viewSpontaneous(q) : viewProgress(q);
      case 'ressources': return p[1] === 'fiche' ? viewSheet(p[2]) : viewLibrary(q);
      case 'admin': return viewAdmin(p[1], p[2], q);
      default: return viewNotFound();
    }
  }
  function navigate(hash, opts) {
    opts = opts || {};
    if (opts.replace) { history.replaceState(null, '', hash); render({ keepFocus: opts.keepFocus }); }
    else location.hash = hash;
  }

  /* ---------- Shell ---------- */
  var NAV = [
    ['today', '#/aujourdhui', 'Aujourd’hui', 'sun'], ['calendar', '#/calendrier', 'Calendrier', 'calendar'],
    ['progress', '#/progres', 'Progrès', 'sprout'], ['resources', '#/ressources', 'Ressources', 'book']
  ];
  var NAV2 = [['programme', '#/programme', 'Programme annuel', 'map'], ['profiles', '#/profils', 'Profils des enfants', 'users']];
  function brand() {
    return '<a class="brand" href="#/aujourdhui"><svg class="brand-mark" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="15" fill="#254F43"/><path d="M16 24v-8.5M16 15.5c0-4 2.8-6.5 7-6.5 0 4.2-2.8 6.5-7 6.5ZM16 18c0-3.2-2.3-5.2-6-5.2 0 3.4 2.3 5.2 6 5.2Z" fill="none" stroke="#FAF8F2" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg><span class="brand-name">Teka <em>Edu</em></span></a>';
  }
  function navLinks(list, cur) {
    return list.map(function (n) {
      return '<li><a href="' + n[1] + '"' + (cur === n[0] ? ' aria-current="page"' : '') + '>' + I(n[3]) + '<span>' + esc(n[2]) + '</span></a></li>';
    }).join('');
  }
  function childSwitch(mode) {
    if (mode === 'lesson') {
      // The technical DEMO-PS/DEMO-GS identifier stays on the profiles page and the prototype hub, not in the lesson header.
      return '<span class="tag ' + (S.child === 'gs' ? 'tag-ochre' : '') + '">' + levelMark(LV()) + '<span class="cs-full">' + esc(levelName(LV())) + '</span><span class="cs-short" aria-hidden="true">' + LV() + '</span></span>';
    }
    var b = function (c) {
      var l = c.toUpperCase();
      return '<button type="button" data-action="child" data-arg="' + c + '" data-fk="child-' + c + '" aria-pressed="' + (S.child === c) + '">' + levelMark(l) +
        '<span class="cs-full">' + esc(levelName(l)) + '</span><span class="cs-short" aria-hidden="true">' + l + '</span></button>';
    };
    return '<div class="child-switch" role="group" aria-label="Enfant suivi"><span class="cs-label" aria-hidden="true">Enfant</span><div class="seg">' + b('ps') + b('gs') + '</div></div>';
  }
  function protoStrip() {
    return '<div class="proto-strip" role="note"><span><span class="dot" aria-hidden="true"></span>Prototype · données fictives</span>' +
      '<span class="strip-long">Date de démonstration : lundi 26 octobre 2026</span><span class="strip-short">Démo : 26/10/2026</span><a href="../index.html"><span class="strip-long">Index du prototype</span><span class="strip-short">Index</span></a></div>';
  }
  function shell(v) {
    if (v.mode === 'admin') return adminShell(v);
    // On mobile the annual programme lives under Calendrier (it is reached from there).
    var tabNav = v.nav === 'programme' ? 'calendar' : v.nav;
    var tabs = NAV.map(function (n) {
      return '<a href="' + n[1] + '"' + (tabNav === n[0] ? ' aria-current="page"' : '') + '><span class="tab-ic">' + I(n[3]) + '</span><span>' + esc(n[2]) + '</span></a>';
    }).join('');
    return '<a class="skip-link" href="#main" data-action="skip">Aller au contenu principal</a>' + protoStrip() +
      '<div class="app' + (v.mode === 'lesson' ? ' lesson-mode' : '') + '">' +
      '<div class="sidebar"><div>' + brand() + '</div>' +
      '<nav aria-label="Navigation principale"><ul class="nav">' + navLinks(NAV, v.nav) + '</ul></nav>' +
      '<nav aria-label="Plus"><p class="nav-label" aria-hidden="true">Plus</p><ul class="nav">' + navLinks(NAV2, v.nav) + '</ul></nav>' +
      '<div class="sidebar-foot"><a class="admin-entry" href="#/admin">' + I('clipboard') + '<span>Administration pédagogique<br><span class="small">Espace séparé</span></span></a></div></div>' +
      '<div class="main-col"><header class="topbar">' + brand() + childSwitch(v.mode) + '<span class="topbar-spacer"></span>' +
      '<button type="button" class="icon-btn more-btn" data-action="more" aria-label="Plus de pages">' + I('more') + '</button></header>' +
      '<main id="main" tabindex="-1"><div class="view">' + v.html + '</div></main></div></div>' +
      (v.mode === 'lesson' ? '' : '<nav class="tabbar" aria-label="Navigation principale">' + tabs + '</nav>');
  }
  function adminShell(v) {
    return '<a class="skip-link" href="#main" data-action="skip">Aller au contenu principal</a>' + protoStrip() +
      '<div class="admin-shell"><header class="admin-bar"><span class="brand-name">Teka Edu</span><span class="admin-title">Administration pédagogique</span>' +
      '<span class="sim">' + I('info') + 'Simulation — aucune action réelle</span><span class="topbar-spacer"></span>' +
      '<a href="#/aujourdhui">Retour à l’espace parent</a></header>' +
      '<main id="main" tabindex="-1"><div class="view">' + v.html + '</div></main></div>';
  }

  /* ---------- Render with focus management ---------- */
  var lastPath = null;
  function render(opts) {
    opts = opts || {};
    var active = document.activeElement, fk = active && active.getAttribute && active.getAttribute('data-fk');
    var v;
    try { v = route(); } catch (e) { console.error(e); v = viewError(e); }
    document.getElementById('app').innerHTML = shell(v);
    syncStripHeight();
    document.title = fr(v.title) + ' · Teka Edu (prototype)';
    var path = parseHash().path;
    var samePage = path === lastPath;
    lastPath = path;
    if (v.after) v.after();
    if (opts.keepFocus || (samePage && opts.soft)) {
      var el = fk && document.querySelector('[data-fk="' + fk + '"]');
      if (el) { el.focus({ preventScroll: true }); return; }
    }
    if (!opts.keepFocus) {
      window.scrollTo(0, 0);
      var h1 = document.querySelector('main h1');
      if (h1) { h1.setAttribute('tabindex', '-1'); h1.focus({ preventScroll: true }); }
    }
  }
  // The sticky desktop sidebar is 100vh minus the prototype strip above it, so its footer is never cut off.
  function syncStripHeight() {
    var s = document.querySelector('.proto-strip');
    document.documentElement.style.setProperty('--strip-h', (s ? s.offsetHeight : 0) + 'px');
  }
  window.addEventListener('resize', syncStripHeight);
  function announce(msg) {
    var s = document.getElementById('status');
    s.textContent = '';
    setTimeout(function () { s.textContent = fr(msg); }, 60);
  }

  /* ---------- Dialog helper ---------- */
  var opener = null;
  function openDialog(html, cls) {
    var dlg = document.getElementById('dialog');
    opener = document.activeElement;
    dlg.className = 'dialog ' + (cls || '');
    dlg.innerHTML = html;
    var t = dlg.querySelector('h2');
    if (t) { t.id = 'dlg-title'; dlg.setAttribute('aria-labelledby', 'dlg-title'); } else dlg.removeAttribute('aria-labelledby');
    dlg.showModal();
    var f = dlg.querySelector('[autofocus], h2, button');
    if (f) { if (f.tagName === 'H2') f.setAttribute('tabindex', '-1'); f.focus(); }
  }
  function closeDialog() {
    var dlg = document.getElementById('dialog');
    if (dlg.open) dlg.close();
  }
  document.getElementById('dialog').addEventListener('close', function () {
    if (opener && document.contains(opener)) opener.focus();
  });

  /* ---------- Shared fragments ---------- */
  function pageHead(eyebrow, title, lede, extra) {
    return '<header class="page-head">' + (eyebrow ? '<p class="eyebrow">' + eyebrow + '</p>' : '') + '<h1>' + esc(title) + '</h1>' +
      (lede ? '<p class="lede">' + esc(lede) + '</p>' : '') + (extra || '') + '</header>';
  }
  function img(key, sizes, cls, decorative) {
    var m = MEDIA[key];
    if (!m) return '<div class="empty small" role="img" aria-label="Illustration à venir">Illustration à venir</div>';
    var srcset = m.srcset.map(function (s) { return '../' + s[0] + ' ' + s[1] + 'w'; }).join(', ');
    var w = m.srcset[1][1], h = Math.round(m.h * w / m.w);
    return '<img class="' + (cls || '') + '" src="../' + m.srcset[1][0] + '" srcset="' + srcset + '" sizes="' + (sizes || '100vw') + '" width="' + w + '" height="' + h + '" alt="' + (decorative ? '' : attr(fr(m.alt))) + '" loading="lazy" decoding="async">';
  }
  function emptyState(icon, title, text, action) {
    return '<div class="empty"><span class="empty-icon">' + I(icon, 'icon-lg') + '</span><h2 class="h3" style="font-family:var(--font-sans);font-size:var(--fs-lg);font-weight:650">' + esc(title) + '</h2><p>' + esc(text) + '</p>' + (action || '') + '</div>';
  }
  function errorState(title, text, retryHash) {
    return '<div class="error-state" role="alert"><h2>' + I('alert') + ' ' + esc(title) + '</h2><p>' + esc(text) + '</p><a class="btn btn-secondary" href="' + retryHash + '">' + I('refresh') + 'Réessayer</a></div>';
  }
  function skeleton(lines) {
    var s = '<div class="stack" aria-hidden="true"><div class="skel skel-title"></div>';
    for (var i = 0; i < (lines || 3); i++) s += '<div class="skel skel-line" style="width:' + (90 - i * 12) + '%"></div>';
    return s + '<div class="skel skel-block"></div></div>';
  }
  function loadingBlock(label) {
    return '<div role="status" aria-busy="true" aria-live="polite"><p class="muted small" style="margin-bottom:12px">' + esc(label) + '</p>' + skeleton(3) + '</div>';
  }
  function budgetBar(L) {
    var total = 0;
    L.shape.forEach(function (s) { total += s.min; });
    var bars = L.shape.map(function (s) {
      return '<span class="b-' + s.kind + '" style="flex:' + s.min + '" title="' + attr(fr(s.label + ' · ' + s.min + ' min')) + '"></span>';
    }).join('');
    var guided = L.shape.filter(function (s) { return s.kind === 'guided'; }).reduce(function (a, s) { return a + s.min; }, 0);
    var legend = L.level === 'PS'
      ? '<i style="background:var(--primary)"></i>Guidé : ' + guided + ' min (10 à 15 au plus)'
      : '<i style="background:var(--primary)"></i>Blocs avec l’adulte : 3 à 4 activités';
    return '<div class="budget"><div class="budget-bar" role="img" aria-label="' + attr(fr('Déroulé souple d’environ ' + total + ' minutes : ' + L.shape.map(function (s) { return s.label + ' ' + s.min + ' min'; }).join(', '))) + '">' + bars + '</div>' +
      '<p class="budget-legend"><span>' + legend + '</span><span><i style="background:#BFD0BF"></i>Jeu libre et mouvement</span><span><i class="b-rest" style="background:var(--ochre-tint)"></i>Repos, transitions</span></p></div>';
  }
  function durationLine(L) {
    return L.level === 'PS'
      ? 'Environ 45 min souples · ' + L.budget.guided + ' min guidées (10 à 15 au plus)'
      : 'Environ 45 min souples · 3 à 4 activités';
  }
  function obsSummaryChips(o) {
    var sc = DEMO.scales;
    var t = function (scale, v) { var f = sc[scale].filter(function (x) { return x[0] === v; })[0]; return f ? f[1] : v; };
    return '<div class="kv"><span class="tag">Notion : ' + esc(t('concept', o.concept)) + '</span><span class="tag tag-outline">Compréhension : ' + esc(t('comprehension', o.comprehension)) + '</span><span class="tag tag-outline">Expression : ' + esc(t('production', o.production)) + '</span></div>';
  }

  /* ---------- Views ---------- */
  function viewNotFound() {
    return { title: 'Page introuvable', nav: '', html: pageHead('', 'Page introuvable', 'Cette adresse ne correspond à aucune page du prototype.') + '<a class="btn btn-primary" href="#/aujourdhui">Retour à aujourd’hui</a>' };
  }
  function viewError(e) {
    return { title: 'Erreur', nav: '', html: pageHead('', 'Un problème est survenu', '') + errorState('La page n’a pas pu s’afficher.', 'Rechargez la page. Les données de démonstration ne sont pas perdues.', '#/aujourdhui') };
  }

  /* Dashboard */
  function viewToday(q) {
    var qa = q.get('qa'), lv = LV(), c = CH(), key = lessonKey(lv, DEMO_DATE), L = lessonOf(lv, DEMO_DATE), p = c.progress[key];
    // The demonstration date is already in the prototype strip (and the desktop top bar): not repeated here.
    var head = '<header class="page-head dash-head"><h1>Aujourd’hui</h1></header>';
    if (qa === 'chargement') return { title: 'Aujourd’hui', nav: 'today', html: head + loadingBlock('Chargement de la séance du jour…') };
    if (qa === 'erreur') return { title: 'Aujourd’hui', nav: 'today', html: head + errorState('La séance du jour n’a pas pu être chargée.', 'Vérifiez la connexion, puis réessayez. Les observations déjà notées ne sont pas perdues.', '#/aujourdhui') };
    var long = qa === 'long';
    var title = long ? LONG_TITLE : L.title;
    var other = otherSessionToday(key);
    var heroBody, cta;
    if (p && (p.status === 'done' || p.status === 'partial') && p.lastOn === DEMO_DATE) {
      heroBody = '<p class="sample-label">Extrait illustratif — pas une leçon validée</p><h2 class="hero-title">' + (p.status === 'done' ? 'Séance faite aujourd’hui. Merci !' : 'Séance faite en partie aujourd’hui. C’est très bien ainsi.') + '</h2><p class="muted">Une séance par jour suffit. Vous pouvez noter une observation spontanée à tout moment.</p>';
      cta = '<div class="row"><a class="btn btn-primary btn-lg" href="#/seance/' + lv.toLowerCase() + '/' + DEMO_DATE + '/bilan">Voir le bilan</a><a class="btn btn-secondary" href="#/progres">Voir les progrès</a></div>';
    } else if (other) {
      var od = other.split(':')[1];
      heroBody = '<p class="sample-label">Extrait illustratif — pas une leçon validée</p><h2 class="hero-title">Aujourd’hui, vous avez choisi la séance du ' + esc(fmtDay(od)) + '.</h2><p class="muted">Une seule séance par jour. La séance du jour, « ' + esc(title) + ' », reste disponible un autre jour, sans retard ni rattrapage.</p>';
      cta = '<div class="row"><a class="btn btn-primary btn-lg" href="#/seance/' + lv.toLowerCase() + '/' + od + (c.progress[other].status === 'inprogress' ? '/activite/' + (c.progress[other].current || 1) : '/bilan') + '">' + (c.progress[other].status === 'inprogress' ? 'Reprendre cette séance' : 'Voir le bilan') + '</a><a class="btn btn-secondary" href="#/calendrier/2026-10?jour=' + od + '">Voir dans le calendrier</a></div>';
    } else {
      var resume = p && p.status === 'inprogress';
      // Task first: what, why, how long, what to gather, then one action. Detail lives in the preparation page.
      heroBody = '<p class="eyebrow">' + levelMark(lv) + esc(levelName(lv) + ' · ' + (resume ? 'séance en pause, activité ' + p.current + ' sur 4' : 'séance du jour')) + '</p>' +
        '<h2 class="hero-title">' + esc(title) + '</h2>' +
        '<p class="hero-goal">' + esc(long ? 'Compter tout doucement jusqu’à trois avec de grands cubes en bois, jouer avec sa voix toute douce puis très forte, et retrouver le petit ours dans l’histoire.' : (L.summary || L.child)) + '</p>' +
        '<p class="hero-dur">' + I('clock') + '<span><strong>' + esc(durationLine(L)) + '</strong></span></p>' +
        '<div class="hero-mats"><p class="hero-mats-h">' + I('box') + '<span>' + esc(L.materials.length + ' éléments à préparer · ' + L.prep.min + ' min') + '</span></p>' +
        '<ul class="mat-chips">' + L.materials.map(function (m) { return '<li>' + esc(m.short || m.item) + '</li>'; }).join('') + '</ul></div>';
      cta = '<div class="hero-cta"><a class="btn btn-primary btn-lg" href="#/seance/' + lv.toLowerCase() + '/' + DEMO_DATE + (resume ? '/activite/' + p.current : '') + '">' + I(resume ? 'play' : 'right') + (resume ? 'Reprendre la séance' : 'Préparer la séance') + '</a>' +
        '<p class="sample-label">Extrait illustratif — pas une leçon validée</p></div>';
    }
    var hero = '<section class="card hero" aria-labelledby="hero-h"><div class="hero-body"><span id="hero-h" class="sr-only">Séance du jour</span>' + heroBody + cta + '</div>' +
      '<figure class="hero-art">' + img('offscreen', '(min-width: 1100px) 360px, (min-width: 640px) 40vw, 100vw', '', false) + '</figure></section>';
    var mats = '<section class="card" aria-labelledby="mat-h"><div class="card-head"><h2 id="mat-h">Matériel à préparer</h2><span class="muted small">' + esc('Préparation : ' + L.prep.min + ' min') + '</span></div><ul class="list-dots">' +
      L.materials.map(function (m) { return '<li><strong>' + esc(m.item) + '</strong> <span class="muted">— ' + esc(m.note) + '</span></li>'; }).join('') + '</ul>' +
      '<p class="small muted" style="margin-top:14px">' + I('info') + ' ' + esc(L.printerFree) + '</p></section>';
    // Resume card: partially completed earlier lesson
    var partial = null;
    Object.keys(c.progress).forEach(function (k) { var pp = c.progress[k]; if (k !== key && pp.status === 'inprogress' && pp.paused && pp.sessionOn !== DEMO_DATE) partial = k; });
    var resumeCard;
    if (partial) {
      var pd = partial.split(':')[1], PL = lessonOf(lv, pd), pp = c.progress[partial];
      resumeCard = '<section class="card card-ochre resume-card" aria-labelledby="res-h"><h2 id="res-h" class="h3" style="font-family:var(--font-serif);font-weight:500;font-size:var(--fs-xl)">À reprendre, si vous le souhaitez</h2>' +
        '<p><strong>' + esc(PL.title) + '</strong><br><span class="muted">' + esc('Séance du ' + fmtDay(pd) + ' · ' + pp.done.length + ' activités sur 4 faites') + '</span></p>' +
        '<p class="small muted">Aucune obligation. Si vous la reprenez, elle remplace la séance du jour : jamais deux séances le même soir.</p>' +
        '<a class="btn btn-secondary" href="#/seance/' + lv.toLowerCase() + '/' + pd + '?depuis=accueil">' + I('play') + 'Reprendre cette séance</a></section>';
    } else {
      resumeCard = '<section class="card card-flat" aria-labelledby="res-h"><h2 id="res-h" class="h3" style="font-family:var(--font-serif);font-weight:500;font-size:var(--fs-xl)">À reprendre</h2><p class="muted" style="margin-top:8px">Rien à reprendre. Les dates passées ne sont jamais des devoirs en retard.</p></section>';
    }
    var week = '';
    for (var i = 0; i < 5; i++) {
      var d = addDays('2026-10-26', i), f = facets(S.child, d), ic = '';
      if (f.part === 'done_on_date' || f.part === 'done_later') ic = I('check');
      else if (f.avail === 'demo') ic = '<span class="m-avail" aria-hidden="true"></span>';
      var lab = cap(fmtDay(d)) + ' : ' + (d === DEMO_DATE ? 'aujourd’hui, ' : '') + (f.avail === 'demo' ? 'exemple disponible' : 'séance pas encore rédigée');
      week += '<a class="week-day' + (d === DEMO_DATE ? ' is-today' : '') + '" href="#/calendrier/2026-10?jour=' + d + '" aria-label="' + attr(fr(lab)) + '"' + (d === DEMO_DATE ? ' aria-current="date"' : '') + '><span>' + WD[parse(d).getUTCDay()].slice(0, 3) + '.</span><strong>' + parse(d).getUTCDate() + '</strong>' + (ic || '<span style="height:14px"></span>') + '</a>';
    }
    var weekCard = '<section class="card" aria-labelledby="wk-h"><div class="card-head"><h2 id="wk-h">Cette semaine</h2><a href="#/calendrier/2026-10?jour=' + DEMO_DATE + '">Calendrier</a></div><div class="week-strip">' + week + '</div>' +
      '<p class="small muted" style="margin-top:12px">' + esc('Un point plein : exemple de démonstration disponible. Les autres séances ne sont pas encore rédigées.') + '</p></section>';
    var obs = c.observations.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }).slice(0, 2);
    var ready = programmeReady();
    var obsCard = '<section class="card" aria-labelledby="ob-h"><div class="card-head"><h2 id="ob-h">Observations récentes</h2><a href="#/progres">Progrès</a></div>' +
      (obs.length ? obs.map(function (o) {
        return '<div class="obs-mini"><p class="small muted">' + esc(cap(fmtDay(o.date)) + (o.kind === 'spontaneous' ? ' · spontanée' : '')) + '</p><p><strong>' + (ready ? esc(objLabel(o.comp)) : '<span class="skel skel-line" style="display:block;width:80%"></span>') + '</strong></p>' + obsSummaryChips(o) + '</div>';
      }).join('') + '<p class="small muted" style="margin-top:12px">Ce sont des observations, pas des notes.</p>'
        : '<p class="muted">Aucune observation pour l’instant. Elles s’ajoutent à la fin d’une séance, ou à tout moment.</p><a class="btn btn-quiet" style="margin-top:8px;padding-left:0" href="#/progres/observation">' + I('plus') + 'Noter une observation</a>') + '</section>';
    var plan = CAL.plan[lv][DEMO_DATE];
    var progCard = '<section class="card card-sage" aria-labelledby="pg-h"><h2 id="pg-h" class="h3" style="font-family:var(--font-serif);font-weight:500;font-size:var(--fs-xl)">Programme de l’année</h2><p style="margin-top:8px">Octobre · ' + esc(CAL.periods.P1) + ' (P1)<br><span class="muted">Thème : « ' + esc(plan.t) + ' »</span></p><a class="btn btn-quiet" style="margin-top:8px;padding-left:0" href="#/programme?mois=2026-10">' + I('map') + 'Programme annuel</a></section>';
    return {
      title: 'Aujourd’hui', nav: 'today',
      html: head + '<div class="dash"><div class="dash-main">' + hero + '</div><div class="dash-side">' + resumeCard + weekCard + '</div>' +
        '<div class="dash-row">' + mats + obsCard + progCard + '</div></div>'
    };
  }

  /* Profiles */
  function viewProfiles(q) {
    var err = q.get('erreur');
    var cards = ['ps', 'gs'].map(function (c) {
      var ch = S.children[c], l = c.toUpperCase(), done = 0;
      Object.keys(ch.progress).forEach(function (k) { if (ch.progress[k].status === 'done') done++; });
      return '<section class="card profile-card" aria-labelledby="pf-' + c + '"><div class="row"><span class="profile-badge ' + c + '">' + levelMark(l) + '</span><div><h2 id="pf-' + c + '" style="font-size:var(--fs-xl)">' + esc(childId(c)) + '</h2><p class="muted">' + esc(levelName(l) + (l === 'PS' ? ' · environ 3 ans' : ' · environ 5 ans')) + '</p></div></div>' +
        '<dl class="facets"><div class="facet">' + I('calendar') + '<div><dt>Entrée dans Teka</dt><dd>' + esc(ch.entry ? cap(fmtLong(ch.entry)) + ' (fictive)' : 'Non définie — rien n’est compté avant') + '</dd></div></div>' +
        '<div class="facet">' + I('lang') + '<div><dt>Aide en anglais</dt><dd>' + esc(ch.englishStep ? 'Étape ' + ch.englishStep + ' — choisie après observation' : 'À choisir après les premières séances') + '</dd></div></div>' +
        '<div class="facet">' + I('sprout') + '<div><dt>Historique de cet enfant</dt><dd>' + esc(done + ' séance' + (done > 1 ? 's' : '') + ' terminée' + (done > 1 ? 's' : '') + ' · ' + ch.observations.length + ' observation' + (ch.observations.length > 1 ? 's' : '')) + '</dd></div></div></dl>' +
        '<form class="stack" data-submit="entry" data-arg="' + c + '" novalidate><div class="field"><label for="entry-' + c + '">Date d’entrée dans Teka (facultative)</label><span class="hint" id="entry-' + c + '-h">Entre le 1er septembre 2026 et le 2 juillet 2027. Les dates d’avant ne seront jamais « en retard ».</span>' +
        (err === c ? '<p class="field-error" id="entry-' + c + '-e">' + I('alert') + esc('Choisissez une date comprise dans l’année scolaire 2026-2027.') + '</p>' : '') +
        '<input class="input" type="date" id="entry-' + c + '" name="entry" value="' + (ch.entry || '') + '" aria-describedby="entry-' + c + '-h' + (err === c ? ' entry-' + c + '-e' : '') + '"' + (err === c ? ' aria-invalid="true"' : '') + '></div>' +
        '<div class="row"><button class="btn btn-secondary" type="submit">Enregistrer la date</button>' + (ch.entry ? '<button class="btn btn-quiet" type="button" data-action="clear-entry" data-arg="' + c + '">Effacer</button>' : '') + '</div></form>' +
        '<button type="button" class="btn ' + (S.child === c ? 'btn-primary' : 'btn-secondary') + '" data-action="pick-child" data-arg="' + c + '">' + (S.child === c ? I('check') + 'Profil suivi actuellement — ouvrir aujourd’hui' : 'Suivre ce profil') + '</button></section>';
    }).join('');
    return {
      title: 'Profils des enfants', nav: 'profiles',
      html: pageHead(I('users') + '<span>Profils</span>', 'Qui fait la séance ce soir ?', 'Chaque enfant a son propre historique, ses observations et ses progrès. Rien n’est partagé entre les profils.') +
        '<div class="grid-2">' + cards + '</div><div class="notice" style="margin-top:24px">' + I('lock') + '<p>Teka ne demande ni nom complet, ni photo, ni date de naissance. Le prototype utilise seulement les identifiants fictifs DEMO-PS et DEMO-GS.</p></div>'
    };
  }

  /* Lesson overview / preparation */
  function catchupBanner(lv, date) {
    if (date >= DEMO_DATE) return '';
    return '<div class="banner" role="note"><p>' + I('rewind') + ' <strong>Séance prévue le ' + esc(fmtDay(date)) + '.</strong> Si vous la faites aujourd’hui, elle remplace la séance du jour. Sa date prévue ne change pas ; la date réelle est notée à part.</p>' +
      '<div class="row"><a class="btn btn-secondary" href="#/calendrier/' + date.slice(0, 7) + '?jour=' + date + '">' + I('calendar') + 'Retour au calendrier</a><a class="btn btn-quiet" href="#/aujourdhui">Séance du jour</a></div></div>';
  }
  function viewOverview(lv, date, q) {
    var L = lessonOf(lv, date), f = facets(S.child, date);
    var back = q.get('depuis') === 'calendrier' ? '<a class="back-link" href="#/calendrier/' + (date || '').slice(0, 7) + '?jour=' + date + '">' + I('back') + 'Calendrier</a>' : '<a class="back-link" href="#/aujourdhui">' + I('back') + 'Aujourd’hui</a>';
    if (!f) return viewNotFound();
    if (!L) {
      return {
        title: 'Pas de séance publiée', nav: 'calendar',
        html: back + pageHead(levelTag(lv), cap(fmtLong(date)), 'Aucune séance n’est publiée pour cette date dans le prototype.') +
          '<div class="card stack"><p>' + esc(f.day.e ? availText(f) + '. Vous pouvez simplement jouer en français : rien n’est compté comme manqué.' : eligText(f) + '.') + '</p><a class="btn btn-secondary" href="#/calendrier/' + date.slice(0, 7) + '?jour=' + date + '">' + I('calendar') + 'Voir dans le calendrier</a></div>'
      };
    }
    var qa = q.get('qa'), p = CH().progress[lessonKey(lv, date)];
    var title = qa === 'long' ? LONG_TITLE : L.title;
    var startLabel = I('play') + 'Commencer la séance', startAct = 'start';
    if (p && p.status === 'inprogress') { startLabel = I('play') + 'Reprendre à l’activité ' + (p.current || 1); }
    else if (p && p.status === 'done') { startLabel = I('refresh') + 'Refaire en revisite'; }
    var ready = programmeReady();
    var links = '<ul class="links-list">' + L.links.map(function (l) {
      var role = { focus: 'Découverte', revisit: 'Révision', observe: 'Observation prévue', readiness: 'Vérification rapide (GS)' }[l.role];
      return '<li><span class="role">' + esc(role) + '</span><span>' + (ready ? esc(objLabel(l.id)) : '<span class="skel skel-line" style="display:block;width:85%"></span>') + '</span></li>';
    }).join('') + '</ul><details class="disclosure"><summary>' + I('info') + 'Détails pour les curieux : identifiants Teka' + I('down') + '</summary><div class="disclosure-body small muted">' +
      L.links.map(function (l) { return esc(l.id); }).join(' · ') + '<br>Identifiants propres au projet, pas des codes officiels. Liaison reprise de la ligne du plan annuel pour cette date, à titre d’exemple.</div></details>';
    var plan = '<ol class="plan-list">' + L.shape.map(function (s) {
      return '<li><span class="min">' + s.min + ' min</span><span class="' + (s.activity ? 'is-activity' : '') + '">' + (s.activity ? 'Activité ' + s.activity + ' · ' : '') + esc(s.label) + '</span><span class="kind-pill kind-' + s.kind + '">' + { guided: 'Avec vous', free: 'Libre', rest: 'Pause' }[s.kind] + '</span></li>';
    }).join('') + '</ol>';
    var checks = S.checks[lessonKey(lv, date)] || {};
    var mats = '<ul class="materials">' + L.materials.map(function (m, i) {
      return '<li><label><input type="checkbox" data-change="mat" data-arg="' + lessonKey(lv, date) + '|' + i + '" data-fk="mat-' + i + '"' + (checks[i] ? ' checked' : '') + '><span><strong>' + esc(m.item) + '</strong><span class="note">' + esc(m.note) + '</span></span></label></li>';
    }).join('') + '</ul>';
    var nReady = Object.keys(checks).filter(function (k) { return checks[k]; }).length;
    var readiness = L.readiness ? '<section class="card card-ochre stack"><h2 class="h3" style="font-family:var(--font-sans);font-size:var(--fs-lg);font-weight:650">Vérification rapide au début (GS)</h2><p>' + esc(L.readiness.check) + '</p><p class="small">' + esc(L.readiness.ifNot) + '</p></section>' : '';
    var html = back + catchupBanner(lv, date) +
      '<header class="page-head lesson-head" style="margin-top:16px"><div class="stack"><p class="eyebrow">' + levelTag(lv) + '<span>' + esc('Séance du ' + fmtDay(date)) + (date === DEMO_DATE ? ' · démonstration' : '') + '</span></p>' +
      '<p class="sample-label">Extrait illustratif — pas une leçon validée</p><h1>' + esc(title) + '</h1><p class="child-quote">' + esc(L.child) + '</p>' +
      '<div class="meta-row"><span>' + I('clock') + '<strong>' + esc(durationLine(L)) + '</strong></span><span>' + I('box') + esc('Préparation : ' + L.prep.min + ' min') + '</span><span>' + I('phone') + esc('Écran pour vous seulement') + '</span></div></div>' +
      '<div class="no-print"><button type="button" class="btn btn-primary btn-lg" data-action="' + startAct + '" data-arg="' + lessonKey(lv, date) + '">' + startLabel + '</button>' +
      (p && p.status === 'done' ? '<p class="small muted" style="margin-top:8px">' + esc('Déjà faite le ' + fmtDay(p.completedOn) + '.') + '</p>' : '') + '</div></header>' +
      '<div class="lesson-cols"><div class="stack-lg">' +
      '<section class="card" aria-labelledby="g-h"><div class="card-head"><h2 id="g-h">Objectifs de la séance</h2></div><ol class="goal-list">' + L.goals.map(function (g) { return '<li><span>' + esc(g.fr) + '</span></li>'; }).join('') + '</ol>' +
      '<details class="disclosure en-help" style="margin-top:16px"><summary>' + I('lang') + '<span>Aide pour le parent en anglais</span> <span class="en-flag" aria-hidden="true">EN</span>' + I('down') + '</summary><div class="disclosure-body" lang="en"><ul class="list-dots">' + L.goals.map(function (g) { return '<li>' + esc(g.en) + '</li>'; }).join('') + '</ul><p class="small" style="margin-top:8px">French first: say it in French with a gesture; use one short English sentence only if your child is lost.</p></div></details></section>' +
      '<section class="card" aria-labelledby="d-h"><div class="card-head"><h2 id="d-h">Déroulé souple</h2><span class="muted small">' + esc(durationLine(L)) + '</span></div>' + budgetBar(L) + '<div style="margin-top:16px">' + plan + '</div>' +
      '<p class="small muted" style="margin-top:12px">' + esc('Aucun minuteur : les durées sont des repères. ' + L.fatigue) + '</p></section>' +
      '<section class="card" aria-labelledby="l-h"><div class="card-head"><h2 id="l-h">Liens avec le programme</h2><span class="sample-label">exemple</span></div>' + links + '</section>' +
      '</div><div class="stack-lg">' + readiness +
      '<section class="card" aria-labelledby="m-h"><div class="card-head"><h2 id="m-h">Matériel</h2><span class="muted small" aria-live="polite">' + nReady + ' sur ' + L.materials.length + ' prêt' + (nReady > 1 ? 's' : '') + '</span></div>' + mats + '</section>' +
      '<section class="card" aria-labelledby="p-h"><div class="card-head"><h2 id="p-h">Préparation</h2><span class="muted small">' + L.prep.min + ' min</span></div><ul class="list-dots">' + L.prep.steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ul>' +
      '<div class="notice notice-ochre" style="margin-top:16px">' + I('alert') + '<div><strong>Sécurité</strong><ul class="list-dots" style="margin-top:6px">' + L.safety.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ul></div></div></section>' +
      '<section class="card card-sage stack"><h2 class="h3" style="font-family:var(--font-sans);font-size:var(--fs-lg);font-weight:650">' + I('hand') + ' Pendant la séance, posez l’écran</h2><p>' + esc(L.screen) + '</p><p class="small muted">' + esc(L.printerFree) + '</p>' +
      (lv === 'PS' && date === DEMO_DATE ? '<a class="btn btn-secondary" href="#/ressources/fiche/ps-trois-cubes">' + I('print') + 'Fiche A4 (facultative)</a>' : '') +
      (lv === 'GS' && date === DEMO_DATE ? '<a class="btn btn-secondary" href="#/ressources/fiche/gs-petit-jardinier">' + I('print') + 'Fiche A4 (facultative)</a>' : '') + '</section>' +
      '</div></div>';
    return { title: L.title, nav: 'today', html: html };
  }

  function ensureStarted(key) {
    var c = CH(), p = c.progress[key], date = key.split(':')[1];
    if (!p) p = c.progress[key] = { status: 'not_started', done: [], skipped: [], revisits: 0 };
    if (p.status === 'not_started') { p.status = 'inprogress'; p.current = p.current || 1; }
    if (p.status === 'partial') {
      var L = DEMO.lessons[key];
      p.status = 'inprogress'; p.closed = false;
      p.current = (L.activities.filter(function (a) { return p.done.indexOf(a.n) < 0; })[0] || L.activities[0]).n;
    }
    p.paused = false;
    if (p.status === 'done' && !p.revisitRun) { p.revisitRun = true; p.status = 'inprogress'; p.current = 1; p.prevDone = p.done.slice(); p.done = []; p.skipped = []; }
    if (!p.startedOn) p.startedOn = DEMO_DATE;
    if (date < DEMO_DATE && !p.usedInsteadOf && p.startedOn === DEMO_DATE) p.usedInsteadOf = DEMO_DATE;
    p.sessionOn = DEMO_DATE;
    save();
    return p;
  }

  /* Active guided lesson */
  function viewActivity(lv, date, n, q) {
    var L = lessonOf(lv, date); if (!L) return viewNotFound();
    var key = lessonKey(lv, date), c = CH(), p = c.progress[key];
    if (p && (p.status === 'done' || p.status === 'partial')) {
      return {
        title: 'Séance déjà notée', nav: 'today',
        html: pageHead(levelTag(lv), 'Cette séance est déjà notée', 'Elle a été enregistrée le ' + fmtDay(p.lastOn || p.completedOn) + '. Vous pouvez voir le bilan ou la refaire plus tard, en revisite.') +
          '<div class="row"><a class="btn btn-primary" href="#/seance/' + lv.toLowerCase() + '/' + date + '/bilan">Voir le bilan</a><a class="btn btn-secondary" href="#/seance/' + lv.toLowerCase() + '/' + date + '">Préparation</a></div>'
      };
    }
    if (!p || p.status !== 'inprogress') p = ensureStarted(key);
    n = Math.max(1, Math.min(L.activities.length, n));
    if (p.current !== n) { p.current = n; save(); }
    var A = L.activities[n - 1];
    var stepper = '<ol class="stepper" aria-label="Activités de la séance">' + L.activities.map(function (a, i) {
      var cls = a.n === n ? 'is-current' : (p.done.indexOf(a.n) >= 0 ? 'is-done' : (p.skipped.indexOf(a.n) >= 0 ? 'is-skipped' : ''));
      var st = a.n === n ? 'activité en cours' : (p.done.indexOf(a.n) >= 0 ? 'faite' : (p.skipped.indexOf(a.n) >= 0 ? 'laissée de côté' : 'à venir'));
      return (i ? '<li aria-hidden="true"><span class="step-line"></span></li>' : '') + '<li><a class="step-dot ' + cls + '" href="#/seance/' + lv.toLowerCase() + '/' + date + '/activite/' + a.n + '"' + (a.n === n ? ' aria-current="step"' : '') + ' aria-label="' + attr(fr('Activité ' + a.n + ' : ' + a.title + ', ' + st)) + '">' + (cls === 'is-done' ? I('check') : a.n) + '</a></li>';
    }).join('') + '</ol>';
    var top = '<div class="lesson-top"><a class="back-link" href="#/seance/' + lv.toLowerCase() + '/' + date + '" data-action="pause-exit" data-arg="' + key + '">' + I('back') + 'Préparation</a>' + stepper +
      '<div class="row"><button type="button" class="btn btn-secondary" data-action="pause" data-arg="' + key + '">' + I('pause') + 'Pause</button><button type="button" class="btn btn-secondary" data-action="away" data-arg="' + key + '">' + I('phone') + 'Poser l’écran</button></div></div>';
    if (p.paused) {
      return {
        title: 'Séance en pause', nav: 'today', mode: 'lesson',
        html: top + '<section class="paused-panel"><span class="icon-wrap">' + I('pause', 'icon-lg') + '</span><h1 style="font-size:var(--fs-2xl)">Séance en pause</h1><p class="lede">' + esc('Activité ' + n + ' sur ' + L.activities.length + ' : « ' + A.title + ' ». Vous pouvez reprendre maintenant, plus tard ou un autre jour. Rien n’est perdu.') + '</p>' +
          '<div class="row" style="justify-content:center"><button type="button" class="btn btn-primary btn-lg" data-action="resume" data-arg="' + key + '">' + I('play') + 'Reprendre</button><a class="btn btn-secondary" href="#/aujourdhui">Retour à l’accueil</a></div></section>'
      };
    }
    var kind = A.kind === 'guided' ? 'avec vous' : 'jeu libre';
    var dialogue = '<section class="dialogue" aria-labelledby="say-h"><h2 id="say-h" class="h3" style="font-family:var(--font-sans);font-size:var(--fs-lg);font-weight:650">À dire en français</h2>' + A.dialogue.map(function (d, i) {
      return '<div class="say"><p class="say-line"><span class="say-who">Vous dites</span><span class="say-parent">« ' + esc(d.p) + ' »</span></p>' +
        '<p class="say-line"><span class="say-who">L’enfant</span><span class="say-child">' + esc(d.c) + '</span></p>' +
        '<p class="say-line"><span class="say-who">Vous reprenez</span><span class="say-recast">« ' + esc(d.r) + ' »</span></p></div>';
    }).join('') + '</section>';
    var obsP = L.observe.filter(function (o) { return A.serves.indexOf(o.id) >= 0; });
    var side = (A.media ? '<figure class="activity-art">' + img(A.media, '(min-width: 900px) 30vw, 90vw') + '</figure>' : '') +
      (obsP.length ? '<section class="card card-sage stack"><h2 class="h3" style="font-family:var(--font-sans);font-size:var(--fs-lg);font-weight:650">' + I('eye') + ' Si l’occasion se présente, observez</h2>' + obsP.map(function (o) { return '<p>' + esc(o.watch) + '</p>'; }).join('') + '<p class="small muted">Vous noterez cela à la fin, en quelques secondes.</p></section>' : '') +
      (A.variants ? '<section class="card stack"><h2 class="h3" style="font-family:var(--font-sans);font-size:var(--fs-lg);font-weight:650">Adapter</h2><p><strong>Plus simple :</strong> ' + esc(A.variants.easier) + '</p><p><strong>Un peu plus :</strong> ' + esc(A.variants.harder) + '</p></section>' : '') +
      '<details class="disclosure en-help"><summary>' + I('lang') + '<span>Aide pour le parent en anglais</span> <span class="en-flag" aria-hidden="true">EN</span>' + I('down') + '</summary><div class="disclosure-body" lang="en"><p>' + esc(A.en) + '</p></div></details>';
    var last = n === L.activities.length;
    var html = top +
      '<div class="activity"><div class="stack-lg"><div class="stack"><p class="eyebrow">' + esc('Activité ' + n + ' sur ' + L.activities.length + ' · ' + kind + ' · environ ' + A.min + ' min') + '</p><h1 class="activity-title">' + esc(A.title) + '</h1><p class="lede" style="color:var(--text)">' + esc(A.aim) + '</p></div>' +
      (A.ritual ? '<p class="ritual">' + I('flag') + '<span>' + esc(A.ritual) + '</span></p>' : '') +
      '<ol class="steps">' + A.steps.map(function (s) { return '<li><span>' + esc(s) + '</span></li>'; }).join('') + '</ol>' + dialogue +
      (A.tip ? '<p class="notice">' + I('bulb') + '<span>' + esc(A.tip) + '</span></p>' : '') +
      (A.after ? '<p class="muted">' + I('right') + ' ' + esc(A.after) + '</p>' : '') +
      '</div><div class="stack-lg">' + side + '</div></div>' +
      // Two rows on phones: previous/next first, then the secondary skip/end actions. DOM order = visual order.
      '<div class="lesson-actions"><div class="la-main">' +
      (n > 1 ? '<a class="btn btn-secondary" href="#/seance/' + lv.toLowerCase() + '/' + date + '/activite/' + (n - 1) + '">' + I('left') + 'Précédent</a>' : '<a class="btn btn-secondary" href="#/seance/' + lv.toLowerCase() + '/' + date + '">' + I('left') + 'Préparation</a>') +
      '<button type="button" class="btn btn-primary" data-action="next" data-arg="' + key + '|' + n + '">' + (last ? 'Terminer et noter' : 'Activité suivante') + I('right') + '</button></div>' +
      '<div class="la-more"><button type="button" class="btn btn-quiet" data-action="skip-activity" data-arg="' + key + '|' + n + '">Passer cette activité</button>' +
      '<button type="button" class="btn btn-quiet" data-action="end-early" data-arg="' + key + '">Terminer maintenant</button></div></div>';
    return { title: A.title + ' · activité ' + n, nav: 'today', mode: 'lesson', html: html };
  }

  /* Completion and observations */
  var obsErrors = null, obsDraft = null;
  /* One compact, clearly labelled select per learning dimension; every one defaults to « Non observé ». */
  function dimSelect(prefix, name, label, scale, value, opts) {
    opts = opts || {};
    var id = prefix + '-' + name, desc = [];
    if (opts.hint) desc.push(id + '-h');
    if (opts.error) desc.push(id + '-e');
    return '<div class="field dim-sel"><label for="' + id + '">' + esc(label) + '</label>' + (opts.hint ? '<span class="hint" id="' + id + '-h">' + esc(opts.hint) + '</span>' : '') +
      (opts.error ? '<p class="field-error" id="' + id + '-e">' + I('alert') + esc(opts.error) + '</p>' : '') +
      '<select class="select" id="' + id + '" name="' + id + '" data-fk="' + id + '"' + (desc.length ? ' aria-describedby="' + desc.join(' ') + '"' : '') + (opts.error ? ' aria-invalid="true"' : '') + '>' + DEMO.scales[scale].map(function (o) {
        var dis = opts.disable && opts.disable.indexOf(o[0]) >= 0;
        return '<option value="' + o[0] + '"' + (value === o[0] && !dis ? ' selected' : '') + (dis ? ' disabled' : '') + '>' + esc(o[1]) + (dis ? ' (impossible ici)' : '') + '</option>';
      }).join('') + '</select></div>';
  }
  function obsBlock(prefix, comp, draft, errors, limited) {
    draft = draft || {}; errors = errors || {};
    var extra = draft.help && draft.help !== 'none' || draft.note;
    return '<div class="dims">' +
      dimSelect(prefix, 'concept', 'La notion', 'concept', draft.concept || 'none', { error: errors.concept, disable: limited ? ['demonstrated'] : null, hint: limited ? 'Contexte limité : à la maison, seulement une préparation.' : null }) +
      dimSelect(prefix, 'comprehension', 'Compréhension du français', 'comprehension', draft.comprehension || 'none') +
      dimSelect(prefix, 'production', 'Expression en français', 'production', draft.production || 'none', { error: errors.production }) + '</div>' +
      '<details class="disclosure obs-more"' + (extra ? ' open' : '') + '><summary>' + I('plus') + 'Aide reçue et note (facultatif)' + I('down') + '</summary><div class="disclosure-body stack">' +
      dimSelect(prefix, 'help', 'Aide reçue', 'help', draft.help || 'none') +
      '<div class="field"><label for="' + prefix + '-note">Note</label><span class="hint" id="' + prefix + '-note-h">Quelques mots. Pas de prénom, pas de détail personnel.</span><textarea class="textarea" id="' + prefix + '-note" name="' + prefix + '-note" maxlength="280" aria-describedby="' + prefix + '-note-h">' + esc(draft.note || '') + '</textarea></div></div></details>';
  }
  function isLinguistic(id) { return /-LNG-/.test(id); }
  function viewObservation(lv, date, q) {
    var L = lessonOf(lv, date); if (!L) return viewNotFound();
    var key = lessonKey(lv, date), p = CH().progress[key] || ensureStarted(key);
    var ready = programmeReady();
    var e = obsErrors && obsErrors.key === key ? obsErrors : null;
    var dr = obsDraft && obsDraft.key === key ? obsDraft : { completion: null, parts: p.done.slice() };
    var errs = e ? e.list : [];
    var summary = errs.length ? '<div class="error-summary" tabindex="-1" id="err-sum" role="alert"><h2>' + I('alert') + ' Il manque ' + (errs.length > 1 ? errs.length + ' informations' : 'une information') + '</h2><ul>' + errs.map(function (x) { return '<li><a href="#' + x.target + '" data-action="focus-target" data-arg="' + x.target + '">' + esc(x.msg) + '</a></li>'; }).join('') + '</ul></div>' : '';
    var compErr = errs.filter(function (x) { return x.field === 'completion'; })[0];
    var partErr = errs.filter(function (x) { return x.field === 'parts'; })[0];
    var completion = '<fieldset class="stack" id="f-completion"><legend class="legend" style="font-size:var(--fs-lg)">Comment la séance s’est-elle terminée ?</legend>' +
      (compErr ? '<p class="field-error" id="f-completion-e">' + I('alert') + esc(compErr.msg) + '</p>' : '') +
      '<div class="choices choices-stack">' + [['done', 'Séance terminée'], ['partial', 'Une partie seulement — c’est très bien ainsi'], ['later', 'À terminer un autre jour (reportée)']].map(function (o) {
        return '<label class="choice"><input type="radio" name="completion" value="' + o[0] + '"' + (dr.completion === o[0] ? ' checked' : '') + (compErr ? ' aria-describedby="f-completion-e"' : '') + '><span>' + esc(o[1]) + '</span></label>';
      }).join('') + '</div></fieldset>' +
      '<fieldset class="stack" id="f-parts"><legend class="legend">Activités faites</legend><p class="hint">Cochez ce qui a été fait. Ce qui est laissé de côté n’est pas un échec.</p>' +
      (partErr ? '<p class="field-error" id="f-parts-e">' + I('alert') + esc(partErr.msg) + '</p>' : '') +
      '<div class="choices">' + L.activities.map(function (a) {
        return '<label class="choice"><input type="checkbox" name="parts" value="' + a.n + '"' + (dr.parts.indexOf(a.n) >= 0 ? ' checked' : '') + '><span>' + esc(a.n + '. ' + a.title) + '</span></label>';
      }).join('') + '</div></fieldset>';
    // First observation open and compact; any further one stays collapsed unless it already holds a draft or an error.
    var obsCard = function (o, i) {
      var pe = {}; errs.forEach(function (x) { if (x.obs === i) pe[x.field] = x.msg; });
      return '<div class="obs-card"><div><p class="role">' + (o.planned ? 'Observation prévue par le plan' : 'Observation possible') + '</p><h3 id="ob-' + i + '">' + (ready ? esc(objLabel(o.id)) : '…') + '</h3><p class="muted small" style="margin-top:4px">' + I('eye') + ' ' + esc(o.watch) + '</p></div>' +
        obsBlock('o' + i, o.id, dr['o' + i], pe, false) + '</div>';
    };
    var touched = function (i) { var d = dr['o' + i]; return errs.some(function (x) { return x.obs === i; }) || (d && [d.concept, d.comprehension, d.production, d.help].some(function (x) { return x && x !== 'none'; })); };
    var obs = L.observe.length ? '<section class="card stack" aria-labelledby="obs-h"><h2 id="obs-h" class="h3" style="font-family:var(--font-sans);font-size:var(--fs-lg);font-weight:650">Ce que vous avez vu (facultatif)</h2>' +
      '<p class="small muted">Notion, compréhension et expression en français sont notées séparément : une réponse en anglais ou par gestes peut montrer la notion.</p>' + obsCard(L.observe[0], 0) +
      L.observe.slice(1).map(function (o, j) {
        var i = j + 1;
        return '<details class="disclosure obs-extra"' + (touched(i) ? ' open' : '') + '><summary>' + I('plus') + '<span>' + esc('Autre observation possible : ' + (ready ? objLabel(o.id) : '…')) + '</span>' + I('down') + '</summary><div class="disclosure-body">' + obsCard(o, i) + '</div></details>';
      }).join('') + '<p class="small muted">Lieu de l’observation : à la maison.</p></section>' : '';
    var html = '<a class="back-link" href="#/seance/' + lv.toLowerCase() + '/' + date + '/activite/' + Math.min(p.current || 4, L.activities.length) + '">' + I('back') + 'Retour aux activités</a>' +
      pageHead(levelTag(lv) + '<span>' + esc(L.title) + '</span>', 'Fin de séance', 'Une minute. Tout est « Non observé » par défaut : vous pouvez enregistrer sans rien observer.') +
      '<form class="stack-lg" data-submit="observation" data-arg="' + key + '" novalidate>' + summary +
      '<section class="card stack-lg">' + completion + '</section>' + obs +
      '<div class="lesson-actions form-actions"><button type="submit" class="btn btn-primary">' + I('check') + 'Enregistrer</button><a class="btn btn-quiet" href="#/aujourdhui">Plus tard</a></div></form>';
    return { title: 'Fin de séance', nav: 'today', mode: 'lesson', html: html, after: function () { if (errs.length) { var s = document.getElementById('err-sum'); if (s) setTimeout(function () { s.focus(); }, 0); } } };
  }

  function viewSummary(lv, date) {
    var L = lessonOf(lv, date); if (!L) return viewNotFound();
    var key = lessonKey(lv, date), p = CH().progress[key];
    if (!p) return viewNotFound();
    var ready = programmeReady();
    var obs = CH().observations.filter(function (o) { return o.lesson === key && o.date === DEMO_DATE; });
    var status = p.status === 'done' ? 'Terminée' : p.status === 'partial' ? 'Une partie seulement' : 'À terminer un autre jour';
    var lines = [
      ['Date prévue', cap(fmtLong(date))],
      ['Date réelle', p.lastOn ? cap(fmtLong(p.lastOn)) + ' (démonstration)' : '—'],
      ['À la place de', p.usedInsteadOf ? 'la séance du ' + fmtDay(p.usedInsteadOf) + ' (qui reste disponible)' : '—'],
      ['Résultat', status],
      ['Activités faites', p.done.length ? p.done.map(function (n) { return n + '. ' + L.activities[n - 1].title; }).join(' · ') : 'aucune'],
      ['Revisites', String(p.revisits || 0)]
    ];
    var html = pageHead(levelTag(lv), p.status === 'inprogress' ? 'C’est noté : à reprendre plus tard' : 'Merci, c’est noté', 'Enregistré dans ce prototype seulement (démonstration, rien n’est envoyé).') +
      '<div class="grid-2"><section class="card"><h2 style="font-size:var(--fs-xl);margin-bottom:12px">Ce qui est enregistré</h2><dl>' + lines.map(function (l) { return '<div class="result-line"><dt>' + esc(l[0]) + '</dt><dd>' + esc(l[1]) + '</dd></div>'; }).join('') + '</dl></section>' +
      '<section class="card stack"><h2 style="font-size:var(--fs-xl)">Observations</h2>' + (obs.length ? obs.map(function (o) { return '<div class="obs-mini"><p><strong>' + (ready ? esc(objLabel(o.comp)) : '…') + '</strong></p>' + obsSummaryChips(o) + '</div>'; }).join('') : '<p class="muted">Aucune observation notée. C’est possible : on n’observe que ce qu’on a vraiment vu.</p>') +
      '<div class="notice notice-ochre">' + I('info') + '<p>Une séance terminée ne prouve pas qu’une compétence est acquise. Les progrès se lisent dans les observations, au fil des semaines.</p></div></section></div>' +
      '<div class="row" style="margin-top:24px"><a class="btn btn-primary" href="#/aujourdhui">Retour à l’accueil</a>' +
      (date < DEMO_DATE ? '<a class="btn btn-secondary" href="#/calendrier/' + date.slice(0, 7) + '?jour=' + date + '">' + I('calendar') + 'Retour au calendrier</a>' : '') +
      '<a class="btn btn-secondary" href="#/progres">Voir les progrès</a></div>';
    return { title: 'Bilan de la séance', nav: 'today', html: html };
  }

  /* Monthly calendar */
  function dayAria(f, d) {
    var parts = [cap(fmtDay(d))];
    if (d === DEMO_DATE) parts.push('aujourd’hui (démonstration)');
    parts.push(eligText(f));
    if (f.day.e) {
      if (f.avail === 'demo') parts.push('exemple disponible');
      if (f.part && ['not_started', 'future'].indexOf(f.part) < 0) parts.push(partText(f));
    }
    return fr(parts.join(', '));
  }
  function viewCalendar(month, q) {
    var qa = q.get('qa');
    if (MONTHS.indexOf(month) < 0) month = DEMO_DATE.slice(0, 7);
    var sel = q.get('jour');
    if (sel && sel.slice(0, 7) !== month) sel = null;
    if (!sel && month === DEMO_DATE.slice(0, 7)) sel = DEMO_DATE;
    var lv = LV(), mi = MONTHS.indexOf(month);
    var head = pageHead(I('calendar') + '<span>Année 2026-2027 · ' + esc(levelName(lv)) + '</span>', 'Calendrier', 'Une date d’enseignement par jour de semaine, sauf les jours fériés légaux en RDC. Pendant les vacances scolaires, Teka continue.');
    if (qa === 'chargement') return { title: 'Calendrier', nav: 'calendar', html: head + loadingBlock('Chargement du calendrier…') };
    var first = parse(month + '-01'), lead = (first.getUTCDay() + 6) % 7, days = CAL.days.filter(function (d) { return d.d.slice(0, 7) === month; });
    var cells = '';
    for (var i = 0; i < lead; i++) cells += '<span class="day is-blank" aria-hidden="true"></span>';
    days.forEach(function (dd) {
      var d = dd.d, f = facets(S.child, d), cls = ['day'], marks = '', lbl = '';
      if (!dd.e) { cls.push('is-excluded'); if (f.elig === 'holiday' || dd.h) { cls.push('is-holiday'); lbl = 'Férié'; } }
      else {
        if (f.part === 'done_on_date' || f.part === 'done_later') marks += '<span class="m-done">' + I('check') + '</span>';
        else if (f.part === 'paused' || f.part === 'in_progress') marks += '<span class="m-pause">' + I('pause') + '</span>';
        else if (f.part === 'partial') marks += '<span class="m-partial" aria-hidden="true"></span>';
        else if (f.avail === 'demo') marks += '<span class="m-avail" aria-hidden="true"></span>';
        else marks += '<span class="m-elig" aria-hidden="true"></span>';
        if (f.p && f.p.usedInsteadOf) marks += '<span class="m-catchup">' + I('rewind') + '</span>';
        if (f.revisits) marks += '<span class="m-done">' + I('refresh') + '</span>';
        if (dd.b) { lbl = 'Vacances'; }
      }
      if (dd.b) cls.push('is-break');
      if (d === sel) cls.push('is-selected');
      if (d === DEMO_DATE) cls.push('is-today');
      cells += '<button type="button" class="' + cls.join(' ') + '" data-action="pick-day" data-arg="' + d + '" data-fk="day-' + d + '" aria-pressed="' + (d === sel) + '"' + (d === DEMO_DATE ? ' aria-current="date"' : '') + ' aria-label="' + attr(dayAria(f, d)) + '"><span class="num">' + parse(d).getUTCDate() + '</span><span class="marks">' + marks + (lbl ? '<span class="lbl">' + lbl + '</span>' : '') + '</span></button>';
    });
    var wds = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
    var grid = '<div class="cal-grid" role="group" aria-label="' + attr(fr('Jours de ' + monthName(month))) + '">' + wds.map(function (w) { return '<span class="cal-wd" aria-hidden="true"><span class="wd-long">' + w.slice(0, 3) + '.</span><span class="wd-short">' + w.charAt(0).toUpperCase() + '</span></span>'; }).join('') + cells + '</div>';
    var mObj = CAL.months[mi];
    var nDemo = days.filter(function (dd) { return dd.e && lessonOf(lv, dd.d); }).length;
    var prev = mi > 0 ? MONTHS[mi - 1] : null, next = mi < MONTHS.length - 1 ? MONTHS[mi + 1] : null;
    var toolbar = '<div class="cal-toolbar"><h2>' + esc(monthName(month)) + '</h2><div class="month-nav">' +
      '<a class="icon-btn" href="' + (prev ? '#/calendrier/' + prev : '#') + '"' + (prev ? '' : ' aria-disabled="true" tabindex="-1"') + ' aria-label="Mois précédent">' + I('left') + '</a>' +
      '<label class="sr-only" for="month-sel">Aller au mois</label><select class="select month-select" id="month-sel" data-change="month" data-fk="month-sel" style="width:auto">' + MONTHS.map(function (m) { return '<option value="' + m + '"' + (m === month ? ' selected' : '') + '>' + esc(cap(monthName(m))) + '</option>'; }).join('') + '</select>' +
      '<a class="icon-btn" href="' + (next ? '#/calendrier/' + next : '#') + '"' + (next ? '' : ' aria-disabled="true" tabindex="-1"') + ' aria-label="Mois suivant">' + I('right') + '</a>' +
      '<a class="btn btn-quiet" href="#/calendrier/2026-10?jour=' + DEMO_DATE + '">Aujourd’hui</a></div></div>' +
      '<p class="muted small" style="margin:-6px 0 14px">' + esc(mObj.eligible + ' dates d’enseignement ce mois-ci · séances validées : aucune pour l’instant' + (nDemo ? ' · ' + nDemo + ' exemple' + (nDemo > 1 ? 's' : '') + ' de démonstration' : '')) + '</p>';
    var legend = '<ul class="legend" aria-label="Légende"><li><span class="m-elig"></span>Date d’enseignement</li><li><span class="m-avail"></span>Exemple disponible</li><li>' + I('check') + 'Faite</li><li><span class="m-partial"></span>En partie</li><li>' + I('pause') + 'En pause</li><li>' + I('rewind') + 'Faite à la place d’une autre</li><li><span class="sw sw-excl"></span>Week-end</li><li><span class="sw sw-excl sw-hol"></span>Jour férié</li><li><span class="sw sw-break"></span>Vacances scolaires (Teka continue)</li></ul>';
    var panel = '<section class="card day-panel" aria-labelledby="dp-h" id="day-panel">' + (sel ? dayPanel(sel) : '<h2 id="dp-h" style="font-size:var(--fs-xl)">Choisissez une date</h2><p class="muted" style="margin-top:8px">Sélectionnez un jour pour voir son statut et ce qu’il est possible de faire.</p>') + '</section>';
    return {
      title: 'Calendrier · ' + monthName(month), nav: 'calendar',
      html: head + '<div class="cal-layout"><div class="card">' + toolbar + grid + legend + '</div>' + panel + '</div>' +
        '<p class="small muted" style="margin-top:16px">' + I('map') + ' <a href="#/programme?mois=' + month + '">Voir ce mois dans le programme annuel</a></p>'
    };
  }
  function dayPanel(d) {
    var f = facets(S.child, d), lv = LV(), L = lessonOf(lv, d), plan = CAL.plan[lv][d];
    var rows = '<div class="facet">' + I('calendar') + '<div><dt>Date</dt><dd>' + esc(eligText(f)) + (f.day.h ? '<br><span class="small muted">' + esc('Règle : ordonnance n° 23-042 du 30 mars 2023 (jour ' + f.day.h.split('-').reverse().join('/') + ')' + (f.day.x.indexOf('observance') >= 0 ? ' ; le jour férié du dimanche est observé ce samedi' : '')) + '</span>' : '') + (f.day.b && f.day.e ? '<br><span class="small muted">' + esc(f.day.b) + '</span>' : '') + '</dd></div></div>';
    if (f.day.e) {
      rows += '<div class="facet">' + I('file') + '<div><dt>Contenu</dt><dd>' + esc(availText(f)) + '</dd></div></div>' +
        '<div class="facet">' + I('users') + '<div><dt>Entrée de l’enfant</dt><dd>' + esc(entryText(f, S.child)) + '</dd></div></div>' +
        '<div class="facet">' + I('checkCircle') + '<div><dt>Participation</dt><dd>' + esc(partText(f)) + (f.p && f.p.usedInsteadOf ? '<br><span class="small muted">' + esc('Faite à la place de la séance du ' + fmtDay(f.p.usedInsteadOf)) + '</span>' : '') + '</dd></div></div>' +
        '<div class="facet">' + I('refresh') + '<div><dt>Revisites</dt><dd>' + (f.revisits ? f.revisits : 'Aucune') + '</dd></div></div>';
    }
    var plannedHtml = '';
    if (f.day.e && plan) {
      var ready = programmeReady();
      var ids = plan.f.map(function (x) { return ['Découverte', x]; }).concat(plan.r.map(function (x) { return [/-GSB-/.test(x) ? 'Vérification rapide' : 'Révision', x]; })).concat(plan.o.map(function (x) { return ['Observation prévue', x]; }));
      plannedHtml = '<details class="disclosure"><summary>' + I('map') + 'Ce que prévoit le plan annuel' + I('down') + '</summary><div class="disclosure-body stack small"><p class="muted">' + esc('Thème : « ' + plan.t + ' »' + (plan.c ? ' · journée de consolidation (pas de nouvelle découverte)' : '')) + '</p><ul class="links-list">' +
        ids.map(function (x) { return '<li><span class="role">' + esc(x[0]) + '</span><span>' + (ready ? esc(objLabel(x[1])) : '…') + '</span></li>'; }).join('') + '</ul><p class="muted">Ce sont des objectifs prévus, pas une séance rédigée.</p></div></details>';
    }
    var actions = '';
    if (f.day.e && L) {
      var key = lessonKey(lv, d), p = CH().progress[key];
      if (d === DEMO_DATE) actions = '<a class="btn btn-primary btn-block" href="#/seance/' + lv.toLowerCase() + '/' + d + '?depuis=calendrier">' + I('right') + (p && p.status === 'inprogress' ? 'Reprendre la séance du jour' : 'Préparer la séance du jour') + '</a>';
      else if (d < DEMO_DATE) {
        var label = p && p.status === 'inprogress' ? 'Reprendre cette séance aujourd’hui' : p && p.status === 'done' ? 'Refaire en revisite aujourd’hui' : 'Faire cette séance aujourd’hui, à la place';
        actions = '<a class="btn btn-primary btn-block" href="#/seance/' + lv.toLowerCase() + '/' + d + '?depuis=calendrier">' + I('rewind') + esc(label) + '</a><p class="small muted">Une seule séance ce soir : la séance du jour reste disponible, sans retard. La date prévue reste le ' + esc(fmtDay(d)) + '.</p>';
      }
    } else if (f.day.e) {
      actions = '<p class="small muted">Rien à faire pour cette date dans le prototype. Vous pouvez simplement jouer en français.</p>';
    } else {
      actions = '<p class="small muted">Aucune séance n’existe pour ce jour. Rien n’est attendu.</p>';
    }
    return '<h2 id="dp-h" tabindex="-1" style="font-size:var(--fs-xl)">' + esc(cap(fmtLong(d))) + '</h2>' + (d === DEMO_DATE ? '<p class="small muted">Aujourd’hui (date de démonstration)</p>' : '') +
      '<dl class="facets" style="margin-top:12px">' + rows + '</dl>' + plannedHtml + '<div class="stack" style="margin-top:16px">' + actions + '</div>';
  }

  /* Annual programme */
  function viewProgramme(q) {
    var lv = LV(), qa = q.get('qa'), vue = q.get('vue') || 'mois';
    var head = pageHead(I('map') + '<span>' + esc(levelName(lv)) + ' · 2026-2027</span>', 'Programme annuel', 'Le plan de l’année est approuvé. Les séances, elles, sont rédigées mois par mois et publiées seulement après validation.') +
      '<nav class="subnav" aria-label="Vues du programme"><a href="#/programme?vue=mois"' + (vue === 'mois' ? ' aria-current="page"' : '') + '>Mois par mois</a><a href="#/programme?vue=objectifs"' + (vue === 'objectifs' ? ' aria-current="page"' : '') + '>Domaines et objectifs</a></nav>';
    if (qa === 'erreur' || progError) return { title: 'Programme annuel', nav: 'programme', html: head + '<div style="margin-top:20px">' + errorState('Le programme n’a pas pu être chargé.', 'Vérifiez la connexion, puis réessayez.', '#/programme') + '</div>' };
    if (qa === 'chargement' || !programmeReady()) return { title: 'Programme annuel', nav: 'programme', html: head + '<div style="margin-top:20px">' + loadingBlock('Chargement du programme…') + '</div>' };
    var recs = D.programme.records.filter(function (r) { return r.lv === lv; });
    var periods = '<section aria-labelledby="per-h" style="margin-top:24px"><h2 id="per-h" class="sr-only">Périodes Teka</h2><div class="periods">' +
      [['P1', '1 sept. – 4 nov.'], ['P2', '5 nov. – 22 déc.'], ['P3', '23 déc. – 17 févr.'], ['P4', '18 févr. – 3 avr.'], ['P5', '4 avr. – 2 juil.']].map(function (p) {
        return '<div class="period' + (p[0] === 'P4' || p[0] === 'P5' ? ' is-review' : '') + '"><strong>' + p[0] + ' · ' + esc(CAL.periods[p[0]]) + '</strong><span>' + esc(p[1]) + '</span></div>';
      }).join('') + '</div><p class="small muted" style="margin-top:8px">Périodes de rythme proposées par Teka, pas des trimestres officiels. P4 et P5 consolident et révisent.</p></section>';
    if (vue === 'objectifs') return { title: 'Programme annuel · objectifs', nav: 'programme', html: head + periods + objectivesView(recs, q) };
    var openM = q.get('mois') || DEMO_DATE.slice(0, 7);
    var months = MONTHS.map(function (m, idx) {
      var dates = Object.keys(CAL.plan[lv]).filter(function (d) { return d.slice(0, 7) === m; });
      var themes = []; var cons = 0;
      dates.forEach(function (d) { var t = CAL.plan[lv][d].t; if (t && themes.indexOf(t) < 0) themes.push(t); if (CAL.plan[lv][d].c) cons++; });
      var intro = recs.filter(function (r) { return r.k === 't' && r.ff && r.ff.slice(0, 7) === m; });
      var byDom = {}; intro.forEach(function (r) { (byDom[r.dm] = byDom[r.dm] || []).push(r); });
      var body = '<div class="month-body"><p>' + esc('Thèmes : ' + themes.map(function (t) { return '« ' + t + ' »'; }).join(', ')) + '</p>' +
        '<p class="muted small">' + esc(intro.length + ' découverte' + (intro.length > 1 ? 's' : '') + ' · ' + cons + ' journée' + (cons > 1 ? 's' : '') + ' de consolidation (révisions et observations, sans nouvelle découverte)') + '</p>' +
        (intro.length ? DOMAINS.filter(function (dm) { return byDom[dm[0]]; }).map(function (dm) {
          return '<div><h4 class="row" style="gap:8px"><span class="dom-dot" style="background:' + DOMAIN_COLOR[dm[0]] + '" aria-hidden="true"></span>' + esc(dm[1]) + '</h4><ul class="list-dots small" style="margin-top:6px">' + byDom[dm[0]].map(function (r) { return '<li>' + esc(r.fr) + '</li>'; }).join('') + '</ul></div>';
        }).join('') : '<p class="muted">Pas de nouvelle découverte ce mois-ci : le plan revisite et observe ce qui a été découvert.</p>') +
        '<p><a href="#/calendrier/' + m + '">' + esc('Voir ' + monthName(m) + ' dans le calendrier') + '</a></p></div>';
      return '<details class="month-card"' + (m === openM ? ' open' : '') + '><summary><div><h3>' + esc(monthName(m)) + '</h3><p class="muted small">' + esc(CAL.months[idx].eligible + ' dates · ' + intro.length + ' découverte' + (intro.length > 1 ? 's' : '') + ' · ' + (themes[0] ? '« ' + themes[0] + ' »' + (themes.length > 1 ? ' et ' + (themes.length - 1) + ' autre' + (themes.length > 2 ? 's' : '') : '') : '')) + '</p></div>' + I('down', 'chev') + '</summary>' + body + '</details>';
    }).join('');
    return { title: 'Programme annuel', nav: 'programme', html: head + periods + '<section class="card" style="margin-top:24px" aria-label="Mois de l’année">' + months + '</section>' };
  }
  function objectivesView(recs, q) {
    var dm = q.get('domaine') || '', kind = q.get('type') || 't', text = (q.get('q') || '').trim(), more = parseInt(q.get('plus') || '1', 10);
    var lv = LV();
    var list = recs.filter(function (r) { return r.k === kind && (!dm || r.dm === dm) && (!text || (r.fr + ' ' + r.sec).toLowerCase().indexOf(text.toLowerCase()) >= 0); });
    var base = function (o) {
      var p = new URLSearchParams({ vue: 'objectifs' });
      var v = Object.assign({ domaine: dm, type: kind, q: text }, o || {});
      Object.keys(v).forEach(function (k) { if (v[k]) p.set(k, v[k]); });
      return '#/programme?' + p.toString();
    };
    var chips = '<div class="chip-filter" role="group" aria-label="Filtrer par domaine"><a href="' + base({ domaine: '' }) + '" data-fk="dm-all" data-nav="soft"' + (!dm ? ' aria-current="true"' : '') + '>Tous</a>' + DOMAINS.map(function (d) {
      return '<a href="' + base({ domaine: d[0] }) + '" data-fk="dm-' + d[0] + '" data-nav="soft"' + (dm === d[0] ? ' aria-current="true"' : '') + '><span class="dom-dot" style="background:' + (dm === d[0] ? '#fff' : DOMAIN_COLOR[d[0]]) + '" aria-hidden="true"></span>' + esc(d[1]) + '</a>';
    }).join('') + '</div>';
    var typeSel = lv === 'GS' ? '<div class="field" style="flex:0 1 280px"><label for="type-sel">Type</label><select class="select" id="type-sel" data-change="ptype" data-fk="type-sel"><option value="t"' + (kind === 't' ? ' selected' : '') + '>Objectifs de l’année (GS)</option><option value="b"' + (kind === 'b' ? ' selected' : '') + '>Préparations héritées (repères « dès 4 ans »)</option></select></div>' : '';
    var shown = list.slice(0, 30 * more);
    var items = shown.map(function (r) {
      var nF = r.fd.length, nR = r.rd.length, nO = r.od.length;
      var planLine = r.k === 'b' ? 'Vérifiée rapidement en début de séance avant les objectifs qui en dépendent.' : 'Découverte prévue : ' + (r.ff ? fmtDay(r.ff) : '—') + ' · ' + (nF + nR) + ' passages · ' + nO + ' observations prévues';
      return '<article class="objective"><p class="objective-title">' + esc(r.fr) + '</p><div class="row" style="gap:6px"><span class="tag tag-outline"><span class="dom-dot" style="background:' + DOMAIN_COLOR[r.dm] + '" aria-hidden="true"></span>' + esc(DOMAIN_NAME[r.dm]) + '</span>' +
        (r.cl ? '<span class="tag tag-clay">Contexte limité : préparation à la maison</span>' : '') + (r.coll ? '<span class="tag tag-outline">Dimension collective (classe)</span>' : '') + '</div>' +
        (r.grp ? '<p class="small muted">' + esc('Objectif EVAR : ' + r.grp) + '</p>' : '') +
        '<p class="small muted">' + esc(r.sec + ' · ' + planLine) + '</p>' +
        '<details class="disclosure"><summary>Source officielle' + I('down') + '</summary><div class="disclosure-body small muted">' +
        esc((r.src === 'SRC-EVAR-2025' ? 'Programme EVAR maternelle (février 2025)' : 'Programme d’enseignement de l’école maternelle (2026)') + ', p. ' + r.pg + (r.pge && r.pge !== r.pg ? '-' + r.pge : '') + ' (PDF) · ' + r.path + ' › ' + r.sec) + '<br>' + esc('Identifiant Teka : ' + r.id + ' (propre au projet, non officiel)') + '</div></details></article>';
    }).join('');
    var moreBtn = list.length > shown.length ? '<a class="btn btn-secondary" style="margin-top:16px" data-fk="more" data-nav="soft" href="' + base({ plus: String(more + 1) }) + '">' + esc('Afficher plus (' + (list.length - shown.length) + ' restants)') + '</a>' : '';
    return '<section class="card stack" style="margin-top:24px" aria-labelledby="obj-h"><h2 id="obj-h" style="font-size:var(--fs-xl)">Domaines et objectifs</h2>' + chips +
      '<form class="toolbar" data-submit="psearch" role="search"><div class="field"><label for="psearch">Chercher un objectif</label><input class="input" type="search" id="psearch" name="q" data-fk="psearch" value="' + attr(text) + '" placeholder="Ex. : compter, comptine, équilibre"></div>' + typeSel + '<button class="btn btn-secondary" type="submit">' + I('search') + 'Chercher</button></form>' +
      '<p class="muted small" role="status">' + esc(list.length + ' objectif' + (list.length > 1 ? 's' : '') + ' · six domaines du programme et l’EVAR. Les identifiants internes sont dans « Source officielle ».') + '</p>' +
      (list.length ? '<div>' + items + '</div>' + moreBtn : emptyState('search', 'Aucun objectif trouvé', 'Essayez un autre mot ou un autre domaine.', '<a class="btn btn-secondary" href="#/programme?vue=objectifs">Effacer les filtres</a>')) + '</section>';
  }

  /* Competency progress */
  function scaleTrack(v) {
    var order = ['notyet', 'developing', 'demonstrated'], idx = order.indexOf(v);
    return '<span class="scale-track" aria-hidden="true" style="width:120px">' + order.map(function (o, i) { return '<span class="' + (i <= idx ? 'on' : '') + '"></span>'; }).join('') + '</span>';
  }
  function viewProgress(q) {
    var lv = LV(), c = CH(), qa = q.get('qa'), dm = q.get('domaine') || '';
    var head = pageHead(I('sprout') + '<span>' + esc(childId(S.child) + ' · ' + levelName(lv)) + '</span>', 'Progrès', 'Ce que vous avez observé, au fil des semaines. Ce ne sont pas des notes : pas de pourcentage, pas de classement, pas de comparaison entre enfants.',
      '<div class="row"><a class="btn btn-primary" href="#/progres/observation">' + I('plus') + 'Noter une observation spontanée</a></div>');
    if (qa === 'chargement' || !programmeReady()) return { title: 'Progrès', nav: 'progress', html: head + loadingBlock('Chargement des observations…') };
    var obs = qa === 'vide' ? [] : c.observations.filter(function (o) { return !dm || REC[o.comp].dm === dm; });
    var principles = '<section class="grid-3" aria-label="Comment lire les progrès">' +
      '<div class="card card-sage stack"><h2 class="h3" style="font-family:var(--font-sans);font-size:var(--fs-md);font-weight:650">Fait n’est pas acquis</h2><p class="small">Une séance terminée ne prouve pas qu’une compétence est acquise.</p></div>' +
      '<div class="card card-sage stack"><h2 class="h3" style="font-family:var(--font-sans);font-size:var(--fs-md);font-weight:650">Notion et français, séparément</h2><p class="small">Comprendre la notion, comprendre la consigne en français et parler français sont trois choses différentes.</p></div>' +
      '<div class="card card-sage stack"><h2 class="h3" style="font-family:var(--font-sans);font-size:var(--fs-md);font-weight:650">« Démontré » s’observe</h2><p class="small">Rien n’est démontré automatiquement : seules des observations datées le montrent.</p></div></section>';
    var doms = {}; c.observations.forEach(function (o) { doms[REC[o.comp].dm] = 1; });
    var chips = '<div class="chip-filter" role="group" aria-label="Filtrer par domaine"><a href="#/progres" data-nav="soft" data-fk="pd-all"' + (!dm ? ' aria-current="true"' : '') + '>Tous les domaines</a>' + DOMAINS.filter(function (d) { return doms[d[0]]; }).map(function (d) {
      return '<a href="#/progres?domaine=' + d[0] + '" data-nav="soft" data-fk="pd-' + d[0] + '"' + (dm === d[0] ? ' aria-current="true"' : '') + '>' + esc(d[1]) + '</a>';
    }).join('') + '</div>';
    var groups = {};
    obs.forEach(function (o) { (groups[o.comp] = groups[o.comp] || []).push(o); });
    var sc = DEMO.scales;
    var t = function (scale, v) { var f = sc[scale].filter(function (x) { return x[0] === v; })[0]; return f ? f[1] : v; };
    var cards = Object.keys(groups).map(function (id) {
      var list = groups[id].sort(function (a, b) { return a.date < b.date ? 1 : -1; }), o = list[0], r = REC[id];
      return '<article class="card stack" aria-labelledby="pc-' + id + '"><div class="row" style="justify-content:space-between"><span class="tag tag-outline"><span class="dom-dot" style="background:' + DOMAIN_COLOR[r.dm] + '" aria-hidden="true"></span>' + esc(DOMAIN_NAME[r.dm]) + '</span><span class="small muted">' + esc('Dernière observation : ' + fmtDay(o.date)) + '</span></div>' +
        '<h3 id="pc-' + id + '">' + esc(r.fr) + '</h3><dl>' +
        '<div class="result-line"><dt>La notion</dt><dd class="row" style="gap:10px">' + scaleTrack(o.concept) + esc(t('concept', o.concept)) + '</dd></div>' +
        '<div class="result-line"><dt>Compréhension en français</dt><dd>' + esc(t('comprehension', o.comprehension)) + '</dd></div>' +
        '<div class="result-line"><dt>Expression en français</dt><dd>' + esc(t('production', o.production)) + '</dd></div>' +
        '<div class="result-line"><dt>Aide</dt><dd>' + esc(t('help', o.help)) + '</dd></div>' +
        '<div class="result-line"><dt>Lieu</dt><dd>' + esc(t('scope', o.scope)) + '</dd></div></dl>' +
        (o.note ? '<p class="small">« ' + esc(o.note) + ' »</p>' : '') +
        '<details class="disclosure"><summary>' + esc('Historique (' + list.length + ' observation' + (list.length > 1 ? 's' : '') + ', non modifiables)') + I('down') + '</summary><div class="disclosure-body"><ul class="list-plain small">' + list.map(function (x) {
          return '<li>' + esc(cap(fmtDay(x.date)) + ' · ' + (x.kind === 'spontaneous' ? 'spontanée' : 'pendant une séance') + ' · notion : ' + t('concept', x.concept) + ' · expression : ' + t('production', x.production)) + '</li>';
        }).join('') + '</ul><p class="small muted" style="margin-top:8px">Une correction s’ajoute comme nouvelle observation ; l’ancienne reste dans l’historique.</p></div></details></article>';
    }).join('');
    var limited = D.programme.records.filter(function (r) { return r.lv === lv && r.k === 't' && r.cl; });
    var coll = D.programme.records.filter(function (r) { return r.lv === lv && r.k === 't' && r.coll; }).length;
    var limitedHtml = '<section class="card limited stack" aria-labelledby="lim-h"><h2 id="lim-h" style="font-size:var(--fs-xl)">Ce que la maison prépare seulement</h2>' +
      (limited.length ? '<ul class="list-plain">' + limited.map(function (r) { return '<li><strong>' + esc(r.fr) + '</strong><br><span class="small muted">Préparation à la maison seulement. Ne peut pas être marqué « démontré » depuis la maison : il faut le cadre réel (piscine encadrée, rencontre d’artistes…).</span></li>'; }).join('') + '</ul>' : '') +
      '<p class="small muted">' + esc(coll + ' objectifs de ' + levelName(lv) + ' ont aussi une dimension collective (la classe) : la maison prépare, l’école reste le cadre.') + '</p></section>';
    var upcoming = [];
    Object.keys(CAL.plan[lv]).sort().forEach(function (d) { if (d >= DEMO_DATE && d <= addDays(DEMO_DATE, 13)) CAL.plan[lv][d].o.forEach(function (id) { upcoming.push([d, id]); }); });
    var upHtml = '<section class="card stack" aria-labelledby="up-h"><h2 id="up-h" style="font-size:var(--fs-xl)">À observer prochainement</h2><p class="small muted">Repères du plan annuel pour les deux prochaines semaines. Rien n’est obligatoire.</p><ul class="list-plain">' +
      upcoming.slice(0, 5).map(function (u) { return '<li><span class="small muted">' + esc(cap(fmtDay(u[0]))) + '</span><br>' + esc(REC[u[1]].fr) + '</li>'; }).join('') + '</ul></section>';
    var main = obs.length ? '<div class="grid-2">' + cards + '</div>' : emptyState('sprout', 'Aucune observation pour l’instant', 'Les observations apparaissent après une séance, ou quand vous notez quelque chose de spontané : un mot en français pendant le jeu compte aussi.', '<a class="btn btn-secondary" href="#/progres/observation">' + I('plus') + 'Noter une observation</a>');
    return { title: 'Progrès', nav: 'progress', html: head + principles + '<div class="stack-lg" style="margin-top:28px">' + (c.observations.length && qa !== 'vide' ? chips : '') + main + '<div class="grid-2">' + upHtml + limitedHtml + '</div></div>' };
  }

  var spErrors = null, spDraft = null;
  function viewSpontaneous(q) {
    var lv = LV();
    var head = '<a class="back-link" href="#/progres">' + I('back') + 'Progrès</a>' + pageHead(levelTag(lv), 'Noter une observation spontanée', 'À tout moment, même le lendemain d’une séance : notez la date réelle et ce que vous avez vraiment vu.');
    if (!programmeReady()) return { title: 'Observation spontanée', nav: 'progress', html: head + loadingBlock('Chargement des objectifs…') };
    var recs = D.programme.records.filter(function (r) { return r.lv === lv && r.k === 't'; });
    var dr = spDraft || { comp: q.get('objectif') || '', date: DEMO_DATE };
    var errs = spErrors || [];
    var ef = function (f) { var x = errs.filter(function (e) { return e.field === f; })[0]; return x ? x.msg : null; };
    var limited = dr.comp && REC[dr.comp] && REC[dr.comp].cl;
    var opt = function (r) { return '<option value="' + r.id + '"' + (dr.comp === r.id ? ' selected' : '') + '>' + esc(r.fr.length > 90 ? r.fr.slice(0, 88) + '…' : r.fr) + '</option>'; };
    var options = DOMAINS.map(function (d) {
      var rs = recs.filter(function (r) { return r.dm === d[0]; });
      if (!rs.length) return '';
      // EVAR notions are grouped under their broader EVAR objective; each option keeps its own notion label.
      if (d[0] === 'EVR') {
        var grps = []; rs.forEach(function (r) { if (grps.indexOf(r.grp) < 0) grps.push(r.grp); });
        return grps.map(function (g) { return '<optgroup label="' + attr(fr('EVAR · ' + g)) + '">' + rs.filter(function (r) { return r.grp === g; }).map(opt).join('') + '</optgroup>'; }).join('');
      }
      return '<optgroup label="' + attr(d[1]) + '">' + rs.map(opt).join('') + '</optgroup>';
    }).join('');
    var summary = errs.length ? '<div class="error-summary" tabindex="-1" id="err-sum" role="alert"><h2>' + I('alert') + ' À corriger avant d’enregistrer</h2><ul>' + errs.map(function (x) { return '<li><a href="#' + x.target + '" data-action="focus-target" data-arg="' + x.target + '">' + esc(x.msg) + '</a></li>'; }).join('') + '</ul></div>' : '';
    var html = head + '<form class="stack-lg" data-submit="spontaneous" novalidate style="max-width:820px">' + summary +
      '<section class="card stack-lg"><div class="field"><label for="sp-comp">Objectif observé</label><span class="hint" id="sp-comp-h">Choisissez dans le programme de ' + esc(levelName(lv)) + '.</span>' + (ef('comp') ? '<p class="field-error" id="sp-comp-e">' + I('alert') + esc(ef('comp')) + '</p>' : '') +
      '<select class="select" id="sp-comp" name="comp" data-change="sp-comp" data-fk="sp-comp" aria-describedby="sp-comp-h' + (ef('comp') ? ' sp-comp-e' : '') + '"' + (ef('comp') ? ' aria-invalid="true"' : '') + '><option value="">Choisir un objectif…</option>' + options + '</select></div>' +
      '<div class="field" style="max-width:280px"><label for="sp-date">Date réelle de l’observation</label>' + (ef('date') ? '<p class="field-error" id="sp-date-e">' + I('alert') + esc(ef('date')) + '</p>' : '') + '<input class="input" type="date" id="sp-date" name="date" min="2026-09-01" max="' + DEMO_DATE + '" value="' + attr(dr.date || '') + '"' + (ef('date') ? ' aria-invalid="true" aria-describedby="sp-date-e"' : '') + '></div>' +
      (limited ? '<div class="notice notice-ochre">' + I('info') + '<p>Objectif à contexte limité : à la maison, c’est une <strong>préparation</strong>. « Démontré » n’est possible qu’avec une preuve du cadre réel.</p></div>' : '') + '</section>' +
      '<section class="card stack-lg"><h2 style="font-size:var(--fs-xl)">Ce que vous avez vu</h2>' + (ef('any') ? '<p class="field-error" id="sp-any">' + I('alert') + esc(ef('any')) + '</p>' : '<span id="sp-any"></span>') +
      '<p class="small muted">Notion, compréhension et expression en français sont notées séparément.</p>' +
      obsBlock('sp', dr.comp, dr, { concept: ef('concept'), production: ef('production') }, limited) +
      '<p class="small muted">Lieu : ' + (limited ? 'préparation à la maison seulement' : 'à la maison') + '.</p></section>' +
      '<div class="row"><button class="btn btn-primary btn-lg" type="submit">' + I('check') + 'Enregistrer l’observation</button><a class="btn btn-quiet" href="#/progres">Annuler</a></div></form>';
    return { title: 'Observation spontanée', nav: 'progress', html: html, after: function () { if (errs.length) { var s = document.getElementById('err-sum'); if (s) setTimeout(function () { s.focus(); }, 0); } } };
  }

  /* Resource library */
  function viewLibrary(q) {
    var lv = LV(), type = q.get('type') || 'tout', qa = q.get('qa'), text = (q.get('q') || '').trim();
    var head = pageHead(I('book') + '<span>Bibliothèque</span>', 'Ressources', 'Séances validées, fiches à imprimer, illustrations et conseils pour vous. Tout reste facultatif : une variante sans imprimante existe toujours.');
    var types = [['tout', 'Tout'], ['seances', 'Séances validées'], ['printable', 'Fiches A4'], ['illustration', 'Illustrations'], ['guide', 'Conseils aux parents'], ['audio', 'Audio']];
    var chips = '<div class="chip-filter" role="group" aria-label="Type de ressource">' + types.map(function (t) {
      return '<a data-nav="soft" data-fk="ty-' + t[0] + '" href="#/ressources?type=' + t[0] + (text ? '&q=' + encodeURIComponent(text) : '') + '"' + (type === t[0] ? ' aria-current="true"' : '') + '>' + esc(t[1]) + '</a>';
    }).join('') + '</div>';
    var search = '<form class="toolbar" data-submit="rsearch" role="search"><input type="hidden" name="type" value="' + type + '"><div class="field"><label for="rsearch">Chercher</label><input class="input" type="search" id="rsearch" name="q" data-fk="rsearch" value="' + attr(text) + '" placeholder="Ex. : cubes, fatigue, plante"></div><button class="btn btn-secondary" type="submit">' + I('search') + 'Chercher</button></form>';
    if (qa === 'chargement') return { title: 'Ressources', nav: 'resources', html: head + '<div class="stack-lg">' + chips + loadingBlock('Chargement des ressources…') + '</div>' };
    var items = DEMO.resources.filter(function (r) {
      return (type === 'tout' || r.type === type) && (r.level === 'both' || r.level === lv) && (!text || (r.title + ' ' + (r.text || '')).toLowerCase().indexOf(text.toLowerCase()) >= 0);
    });
    if (qa === 'vide') items = [];
    var body;
    if (type === 'seances' && qa !== 'vide') {
      body = emptyState('lock', 'Aucune séance validée pour l’instant', 'Les séances arrivent mois par mois, après la validation de chaque paquet mensuel. Les exemples du prototype ne sont pas des séances validées.', '<a class="btn btn-secondary" href="#/ressources?type=printable">Voir les fiches d’exemple</a>');
    } else if (!items.length) {
      body = emptyState('search', 'Aucune ressource trouvée', text ? 'Aucun résultat pour « ' + text + ' ». Essayez un autre mot.' : 'Rien dans cette catégorie pour ' + levelName(lv) + '.', '<a class="btn btn-secondary" href="#/ressources">Tout afficher</a>');
    } else {
      body = '<div class="res-grid">' + items.map(function (r) {
        var thumb, action = '', tag = { printable: 'Fiche A4 · exemple', illustration: 'Illustration', guide: 'Conseil', audio: 'Audio · à venir' }[r.type];
        if (r.type === 'illustration') thumb = '<div class="res-thumb' + (r.media === 'offscreen' ? ' cover' : '') + '">' + img(r.media, '(min-width: 900px) 25vw, 90vw') + '</div>';
        else if (r.type === 'printable') thumb = '<div class="res-thumb ochre">' + img(r.level === 'PS' ? 'cubes' : 'seedling', '(min-width: 900px) 25vw, 90vw', '', true) + '</div>';
        else thumb = '<div class="res-thumb' + (r.type === 'audio' ? ' ochre' : '') + '">' + I(r.type === 'audio' ? 'volume' : 'bulb', 'icon-lg') + '</div>';
        if (r.type === 'printable') action = '<a class="btn btn-secondary" href="' + r.href + '">' + I('print') + 'Aperçu A4</a>';
        if (r.type === 'audio') action = '<button type="button" class="btn btn-secondary" data-action="speak" data-arg="Il y en a combien ? Trois cubes.">' + I('volume') + 'Essayer la voix du navigateur</button><p class="small muted">Expérimental : voix de votre appareil, prononciation non vérifiée.</p>';
        // Provenance (creator, prompts, hashes) lives in the admin Images tab and assets/manifest.json, not here.
        if (r.type === 'illustration') action = '<p class="small muted">' + (r.media === 'offscreen' ? 'Scène illustrée · personnages fictifs. Décorative : jamais utilisée pour compter.' : 'Illustration de la séance d’exemple.') + '</p>';
        return '<article class="card res-card">' + thumb + '<div class="res-body"><span class="tag ' + (r.type === 'audio' ? 'tag-ochre' : 'tag-outline') + '">' + esc(tag) + '</span><h3>' + esc(r.title) + '</h3>' + (r.text ? '<p class="small muted">' + esc(r.text) + '</p>' : '') + action + '</div></article>';
      }).join('') + '</div>';
    }
    return { title: 'Ressources', nav: 'resources', html: head + '<div class="stack-lg">' + chips + search + body + '</div>' };
  }

  /* A4 printable: on screen the page keeps its real 210mm layout and is scaled to fit. */
  function fitSheet() {
    var wrap = document.querySelector('.sheet-wrap'), sheet = document.querySelector('.sheet');
    if (!wrap || !sheet) return;
    sheet.style.zoom = 1;
    var cs = getComputedStyle(wrap), avail = wrap.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    sheet.style.zoom = Math.min(1, avail / sheet.offsetWidth).toFixed(3);
  }
  window.addEventListener('resize', fitSheet);
  /* A4 printable */
  function viewSheet(id) {
    var key = id === 'gs-petit-jardinier' ? 'GS:2026-10-26' : 'PS:2026-10-26', L = DEMO.lessons[key];
    if (!L) return viewNotFound();
    // Like lesson routes, a level-specific sheet follows the matching child profile.
    if (S.child !== L.level.toLowerCase()) { S.child = L.level.toLowerCase(); save(); }
    var acts = L.activities.map(function (a) {
      return '<div class="sheet-act"><span class="n">' + a.n + '</span><div><p><strong>' + esc(a.title) + '</strong> — ' + esc((a.kind === 'guided' ? 'avec l’adulte' : 'jeu libre') + ', environ ' + a.min + ' min') + '</p><p>' + esc(a.steps.join(' ')) + '</p><p class="say-q">' + esc('« ' + a.dialogue[0].p + ' » → « ' + a.dialogue[0].r + ' »') + '</p></div></div>';
    }).join('');
    // Nominal timing readable from paper alone: activity minutes + rituals/play/rest = total.
    var actMin = 0, others = [], total = 0, guided = 0;
    L.shape.forEach(function (s) { total += s.min; if (s.kind === 'guided') guided += s.min; if (s.activity) actMin += s.min; else others.push(s.label.toLowerCase() + ' ' + s.min); });
    var budgetLine = 'Déroulé : ' + L.activities.length + ' activités ' + actMin + ' min + ' + others.join(' + ') + ' = ' + total + ' min' + (L.level === 'PS' ? ' · dont ' + guided + ' min guidées (10 à 15 au plus)' : '') + '. Repères, pas un minuteur.';
    var sheet = '<article class="sheet" aria-label="Aperçu de la fiche A4"><div class="sheet-top"><div><p class="meta">' + esc('Teka Edu · ' + levelName(L.level) + ' · fiche parent (facultative)') + '</p><p class="sheet-title">' + esc(L.title) + '</p><p class="meta">' + esc(durationLine(L) + ' · préparation ' + L.prep.min + ' min · aucun écran nécessaire') + '</p></div><span class="sheet-stamp">Prototype · exemple non validé</span></div><p class="sheet-budget">' + esc(budgetLine) + '</p>' +
      '<div class="sheet-grid"><div class="sheet-box"><h2>Objectifs</h2><ul>' + L.goals.map(function (g) { return '<li>' + esc(g.fr) + '</li>'; }).join('') + '</ul></div>' +
      '<div class="sheet-box"><h2>Matériel</h2>' + L.materials.map(function (m) { return '<p><span class="tick"></span>' + esc(m.item + ' — ' + m.note) + '</p>'; }).join('') + '</div>' +
      '<figure>' + img(L.level === 'PS' ? 'cubes' : 'seedling', '240px', '', false) + '</figure></div>' +
      '<div class="sheet-acts">' + acts + '</div>' +
      '<div class="sheet-box" style="margin-top:4mm"><h2>Après la séance (facultatif : seulement ce que vous avez vu)</h2><p>' + esc(L.observe[0].watch) + '</p>' +
      [['Notion', ['Pas encore vu', 'En cours', 'Démontré']], ['Compréhension du français', ['A compris en français', 'Modèle nécessaire', 'Mot en anglais']], ['Expression en français', ['Sans paroles', 'Anglais ou mélange', 'Mots en français', 'Phrase en français']]].map(function (row) {
        return '<div class="sheet-obs"><span class="obs-k">' + esc(row[0]) + '</span>' + row[1].map(function (x) { return '<span><span class="tick"></span>' + esc(x) + '</span>'; }).join('') + '</div>';
      }).join('') + '</div>' +
      '<div class="sheet-box" style="margin-top:3mm"><h2>Sans imprimante</h2><p>' + esc(L.printerFree) + '</p></div>' +
      '<div class="sheet-foot"><span>' + esc('Sécurité : ' + L.safety[0]) + '</span><span>Exemple illustratif · pas une leçon validée</span></div></article>';
    var html = '<a class="back-link no-print" href="#/ressources?type=printable">' + I('back') + 'Ressources</a>' +
      pageHead(levelTag(L.level), 'Fiche A4 : ' + L.title, 'Aperçu avant impression, en noir et blanc. Une page A4. L’impression est facultative.') +
      '<div class="sheet-toolbar"><div class="row"><button type="button" class="btn btn-primary" data-action="print">' + I('print') + 'Imprimer</button><a class="btn btn-secondary" href="#/seance/' + L.level.toLowerCase() + '/' + L.date + '">Voir la séance</a></div>' +
      '<p class="small muted">Sans imprimante : ' + esc(L.printerFree) + '</p></div>' +
      '<div class="sheet-wrap">' + sheet + '</div>';
    return { title: 'Fiche A4 · ' + L.title, nav: 'resources', html: html, after: fitSheet };
  }

  /* ---------- Pedagogical administration (simulation) ---------- */
  var STATE_LABEL = {
    draft: 'Brouillon', in_review: 'En relecture', changes_requested: 'Corrections demandées', ready_for_owner: 'Prêt pour le propriétaire',
    owner_accepted: 'Accepté par le propriétaire', published_local: 'Visible dans l’espace parent local', accepted_not_visible: 'Accepté, pas encore visible', blocked: 'Pas commencé'
  };
  var corrErrors = null, accErrors = null, corrDraft = {}, accDraft = {};
  /* After an admin action, focus goes to the outcome of THAT action: its own error summary, the
     acceptance record, the sent-corrections list or the new-revision notice. Never to a stale summary. */
  var adminFocus = null;
  function focusAdminTarget() {
    if (!adminFocus) return;
    var id = adminFocus; adminFocus = null;
    setTimeout(function () {
      var el = document.getElementById(id); if (!el) return;
      if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
      el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'nearest' });
    }, 0);
  }
  function hashOf(str) {
    var h1 = 0x811c9dc5, h2 = 0x01000193, i, out = '';
    for (i = 0; i < str.length; i++) { h1 ^= str.charCodeAt(i); h1 = Math.imul(h1, 16777619) >>> 0; h2 = Math.imul(h2 ^ str.charCodeAt(i), 2246822507) >>> 0; }
    for (i = 0; i < 4; i++) { out += ((h1 >>> (i * 8)) & 255).toString(16).padStart(2, '0') + ((h2 >>> (i * 8)) & 255).toString(16).padStart(2, '0'); }
    return out;
  }
  function manifestHash() { return hashOf(JSON.stringify({ pkg: '2026-09', revision: S.admin.revision, lessons: Object.keys(DEMO.lessons), r3: S.admin.r3 })); }
  function stateFlow(cur) {
    var order = ['draft', 'in_review', 'changes_requested', 'ready_for_owner', 'owner_accepted', 'published_local'];
    var idx = order.indexOf(cur === 'accepted_not_visible' ? 'owner_accepted' : cur);
    return '<ol class="state-flow" aria-label="Étapes de publication">' + order.map(function (s, i) {
      var cls = i < idx ? 'is-past' : i === idx ? 'is-current' : '';
      return '<li class="' + cls + '"' + (i === idx ? ' aria-current="step"' : '') + '>' + (i < idx ? I('check') : '') + esc(cur === 'accepted_not_visible' && s === 'published_local' ? 'Pas encore visible (choix du propriétaire)' : STATE_LABEL[s]) + '</li>';
    }).join('') + '<li class="is-blocked">' + I('lock') + 'Production : autorisation séparée</li></ol>';
  }
  function viewAdmin(sub, id, q) {
    if (sub === 'paquet') return viewPackage(id || '2026-09', q);
    var A = S.admin;
    var rows = DEMO.admin.packages.map(function (p) {
      var st = p.id === '2026-09' ? A.state : p.id === '2026-10' && (A.state === 'published_local' || A.state === 'accepted_not_visible') ? 'can_start' : 'blocked';
      var label = st === 'can_start' ? 'Peut être rédigé — sur instruction explicite seulement' : st === 'blocked' ? (p.id === '2026-10' ? 'Pas commencé : attend l’acceptation de septembre' : 'Pas commencé') : STATE_LABEL[st];
      return '<tr><th scope="row">' + (p.id === '2026-09' ? '<a href="#/admin/paquet/2026-09">' + esc(p.label) + '</a>' : esc(p.label)) + '</th><td>' + esc(p.levels) + '</td><td>' + esc(p.slots + ' (' + p.ps + ' PS + ' + p.gs + ' GS)') + '</td><td>' + esc(label) + '</td></tr>';
    }).join('');
    var html = pageHead('<span>Paquets mensuels</span>', 'Relecture et validation', 'Chaque mois est relu pour la PS et la GS ensemble. Le mois suivant n’est rédigé qu’après l’acceptation explicite du propriétaire. Aucune génération automatique.') +
      '<div class="notice notice-ochre" style="margin-bottom:24px">' + I('info') + '<p><strong>Simulation.</strong> Aucune séance réelle n’est rédigée. Les 44 créneaux de septembre sont ceux du calendrier approuvé ; deux extraits illustratifs servent à montrer l’écran de relecture.</p></div>' +
      '<section class="stack"><h2 style="font-size:var(--fs-xl)">Paquets</h2><div class="table-wrap"><table class="data"><caption class="sr-only">Paquets mensuels et état</caption><thead><tr><th scope="col">Mois</th><th scope="col">Niveaux</th><th scope="col">Créneaux</th><th scope="col">État</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<p><a class="btn btn-primary" href="#/admin/paquet/2026-09">Ouvrir la relecture de septembre</a></p></section>' +
      '<section class="stack" style="margin-top:32px"><h2 style="font-size:var(--fs-xl)">Journal</h2><div class="table-wrap"><table class="data"><caption class="sr-only">Journal des actions (simulation)</caption><thead><tr><th scope="col">Date</th><th scope="col">Qui</th><th scope="col">Action</th></tr></thead><tbody>' +
      A.log.slice().reverse().map(function (l) { return '<tr><td>' + esc(l.date) + '</td><td>' + esc(l.who) + '</td><td>' + esc(l.what) + '</td></tr>'; }).join('') + '</tbody></table></div></section>';
    return { title: 'Administration pédagogique', mode: 'admin', html: html };
  }
  function viewPackage(id, q) {
    var A = S.admin, tab = q.get('onglet') || 'resume';
    var tabs = [['resume', 'Résumé'], ['seances', 'Créneaux prévus (44)'], ['revisions', 'Révisions'], ['programme', 'Programme'], ['medias', 'Images'], ['decision', 'Décision']];
    var nav = '<nav class="subnav" aria-label="Sections du paquet" style="margin-bottom:24px">' + tabs.map(function (t) { return '<a href="#/admin/paquet/' + id + '?onglet=' + t[0] + '"' + (tab === t[0] ? ' aria-current="page"' : '') + '>' + esc(t[1]) + '</a>'; }).join('') + '</nav>';
    var head = '<a class="back-link" href="#/admin">' + I('back') + 'Paquets</a>' + pageHead('<span>Paquet TK-PKG-2026-09 · PS + GS</span>', 'Septembre 2026', 'Révision ' + A.revision + ' · ' + STATE_LABEL[A.state], '<div style="margin-top:8px">' + stateFlow(A.state) + '</div>');
    var invalid = A.acceptance && A.acceptance.invalidated ? '<div class="notice notice-danger" role="status" id="rev-notice" tabindex="-1" style="margin-bottom:20px">' + I('alert') + '<p><strong>' + esc('L’acceptation de la révision ' + A.acceptance.revision + ' n’est plus valable.') + '</strong> ' + esc('Une nouvelle révision (' + A.revision + ') a été créée : elle doit être relue et acceptée à nouveau.') + '</p></div>' : '';
    var body = '';
    if (tab === 'resume') {
      body = '<div class="grid-2"><section class="card stack"><h2 style="font-size:var(--fs-xl)">Portée</h2><dl>' +
        [['Mois', 'Septembre 2026 (premier paquet chronologique)'], ['Niveaux', 'PS et GS ensemble'], ['Créneaux proposés', '44 (22 PS + 22 GS), du calendrier approuvé'], ['Séances rédigées dans ce prototype', 'Aucune — 2 extraits illustratifs seulement'], ['Révision présentée', String(A.revision)], ['Empreinte (calculée par le système)', manifestHash().slice(0, 12) + '… (simulation)']].map(function (l) { return '<div class="result-line"><dt>' + esc(l[0]) + '</dt><dd>' + esc(l[1]) + '</dd></div>'; }).join('') + '</dl></section>' +
        '<section class="card stack"><h2 style="font-size:var(--fs-xl)">Contrôles qualité</h2><div>' + DEMO.admin.gates.map(function (g) {
          return '<div class="gate">' + (g.state === 'pass' ? '<span class="m-done">' + I('checkCircle') + '</span>' : '<span class="m-pause">' + I('clock') + '</span>') + '<div><strong>' + esc(g.name) + '</strong><p class="small muted">' + esc(g.detail) + '</p></div><span class="tag ' + (g.state === 'pass' ? '' : 'tag-ochre') + '">' + (g.state === 'pass' ? 'Vérifié' : 'À vérifier') + '</span></div>';
        }).join('') + '</div><p class="small muted">Recommandation du relecteur : favorable (simulation). Une recommandation ne remplace jamais l’acceptation du propriétaire.</p></section></div>';
    } else if (tab === 'seances') {
      var lvF = q.get('niveau') || '';
      var dates = CAL.days.filter(function (d) { return d.e && d.d.slice(0, 7) === '2026-09'; });
      var rowsHtml = '';
      ['PS', 'GS'].forEach(function (lv) {
        if (lvF && lvF !== lv) return;
        dates.forEach(function (d) { rowsHtml += '<tr><td>' + esc(d.d) + '</td><td>' + lv + '</td><td>' + esc(CAL.plan[lv][d.d].t) + '</td><td>' + esc(CAL.plan[lv][d.d].f.length + ' découverte(s) · ' + CAL.plan[lv][d.d].r.length + ' révision(s) · ' + CAL.plan[lv][d.d].o.length + ' observation(s)') + '</td><td><span class="tag tag-outline">Non rédigée (prototype)</span></td></tr>'; });
      });
      body = '<div class="chip-filter" role="group" aria-label="Niveau" style="margin-bottom:16px"><a data-nav="soft" data-fk="lvall" href="#/admin/paquet/' + id + '?onglet=seances"' + (!lvF ? ' aria-current="true"' : '') + '>PS et GS</a><a data-nav="soft" data-fk="lvps" href="#/admin/paquet/' + id + '?onglet=seances&niveau=PS"' + (lvF === 'PS' ? ' aria-current="true"' : '') + '>PS</a><a data-nav="soft" data-fk="lvgs" href="#/admin/paquet/' + id + '?onglet=seances&niveau=GS"' + (lvF === 'GS' ? ' aria-current="true"' : '') + '>GS</a></div>' +
        '<section class="card stack" style="margin-bottom:20px"><h2 style="font-size:var(--fs-xl)">Extraits illustratifs utilisés pour la relecture</h2><ul class="list-plain"><li><strong>Trois grands cubes</strong> (PS) — <a href="#/seance/ps/2026-10-26">ouvrir l’aperçu parent</a></li><li><strong>Le petit jardinier</strong> (GS) — <a href="#/seance/gs/2026-10-26">ouvrir l’aperçu parent</a></li></ul><p class="small muted">Ils ne sont rattachés à aucune des 44 dates de septembre.</p></section>' +
        '<div class="table-wrap"><table class="data"><caption class="sr-only">Créneaux de septembre</caption><thead><tr><th scope="col">Date</th><th scope="col">Niveau</th><th scope="col">Thème du plan</th><th scope="col">Objectifs du plan</th><th scope="col">Contenu</th></tr></thead><tbody>' + rowsHtml + '</tbody></table></div>';
    } else if (tab === 'revisions') {
      var diffs = DEMO.admin.diff.slice(); if (A.r3) diffs = [DEMO.admin.r3diff];
      body = '<section class="stack-lg"><div class="table-wrap"><table class="data"><caption class="sr-only">Historique des révisions</caption><thead><tr><th scope="col">Révision</th><th scope="col">Date</th><th scope="col">Résumé</th><th scope="col">Constats</th></tr></thead><tbody>' +
        DEMO.admin.revisions.map(function (r) { return '<tr><td>' + r.r + '</td><td>' + esc(r.date) + '</td><td>' + esc(r.summary) + '</td><td>' + esc(r.findings.length ? r.findings.join(' ') : '—') + '</td></tr>'; }).join('') +
        (A.r3 ? '<tr><td>3</td><td>2026-10-26</td><td>' + esc('Nouvelle révision (simulation).') + '</td><td>—</td></tr>' : '') + '</tbody></table></div>' +
        '<h2 style="font-size:var(--fs-xl)">' + esc(A.r3 ? 'Comparaison : révision 2 → 3' : 'Comparaison : révision 1 → 2') + '</h2>' + diffs.map(function (d) {
          return '<div class="stack" style="gap:8px"><h3 style="font-size:var(--fs-md)">' + esc(d.where) + '</h3><div class="diff"><div class="before"><span class="lab">Avant</span>' + esc(d.before) + '</div><div class="after"><span class="lab">Après</span>' + esc(d.after) + '</div></div><p class="small muted">' + esc(d.why) + '</p></div>';
        }).join('') + '</section>';
    } else if (tab === 'programme') {
      var ready = programmeReady();
      body = ready ? '<div class="grid-2">' + ['PS:2026-10-26', 'GS:2026-10-26'].map(function (k) {
        var L = DEMO.lessons[k], plan = CAL.plan[L.level][L.date], planIds = plan.f.concat(plan.r, plan.o), linkIds = L.links.map(function (l) { return l.id; });
        var same = planIds.length === linkIds.length && planIds.every(function (x) { return linkIds.indexOf(x) >= 0; });
        var guided = L.shape.filter(function (s) { return s.kind === 'guided'; }).reduce(function (a, s) { return a + s.min; }, 0), total = L.shape.reduce(function (a, s) { return a + s.min; }, 0);
        var checks = [['Liens = ligne du plan annuel', same], ['3 à 4 activités principales', L.activities.length >= 3 && L.activities.length <= 4], ['Durée totale ≈ 45 min (' + total + ' min)', total === 45], ['Variante sans imprimante', !!L.printerFree]];
        if (L.level === 'PS') checks.push(['Temps guidé PS ≤ 15 min (' + guided + ' min)', guided <= 15]);
        return '<section class="card stack"><h2 style="font-size:var(--fs-xl)">' + esc(L.title + ' (' + L.level + ')') + '</h2><ul class="list-plain">' + checks.map(function (c) { return '<li class="row" style="gap:8px">' + (c[1] ? '<span class="m-done">' + I('checkCircle') + '</span>' : '<span style="color:var(--danger)">' + I('alert') + '</span>') + esc(c[0]) + '<span class="sr-only">' + (c[1] ? ' : conforme' : ' : à corriger') + '</span></li>'; }).join('') + '</ul>' +
          '<details class="disclosure"><summary>Objectifs liés' + I('down') + '</summary><div class="disclosure-body"><ul class="links-list small">' + L.links.map(function (l) { return '<li><span class="role">' + esc(l.id) + '</span>' + esc(objLabel(l.id)) + '</li>'; }).join('') + '</ul></div></details></section>';
      }).join('') + '</div>' : loadingBlock('Chargement du programme…');
    } else if (tab === 'medias') {
      body = '<section class="card"><h2 style="font-size:var(--fs-xl);margin-bottom:8px">Images du paquet</h2>' + ['cubes', 'seedling', 'offscreen'].map(function (k) {
        var m = MEDIA[k];
        var check = { cubes: 'Quantité vérifiée visuellement : exactement trois cubes.', seedling: 'Vérifié : une pousse, un pot, un arrosoir.', offscreen: 'Décorative : blocs de tailles variées, jamais utilisée pour compter.' }[k];
        return '<div class="media-row">' + img(k, '120px') + '<div class="stack" style="gap:6px"><strong>' + esc(m ? m.name : k) + '</strong><p class="small"><span class="muted">Texte alternatif : </span>' + esc(m ? m.alt : '') + '</p><p class="small"><span class="muted">Origine : </span>illustration originale, outil d’image natif de Codex ; aucune image de banque d’images.</p><p class="small">' + I('checkCircle') + ' ' + esc(check) + '</p></div></div>';
      }).join('') + '</section>';
    } else if (tab === 'decision') {
      body = decisionTab(id);
    }
    return { title: 'Relecture · septembre 2026', mode: 'admin', html: head + invalid + nav + body, after: focusAdminTarget };
  }
  function decisionTab(id) {
    var A = S.admin, ce = corrErrors || [], ae = accErrors || [];
    var ef = function (list, f) { var x = list.filter(function (e) { return e.field === f; })[0]; return x ? x.msg : null; };
    var errBox = function (list, id) { return list.length ? '<div class="error-summary" tabindex="-1" id="' + id + '" role="alert"><h2>' + I('alert') + ' À corriger</h2><ul>' + list.map(function (x) { return '<li><a href="#' + x.target + '" data-action="focus-target" data-arg="' + x.target + '">' + esc(x.msg) + '</a></li>'; }).join('') + '</ul></div>' : ''; };
    var canAccept = A.state === 'ready_for_owner';
    var corr = '<section class="card stack-lg" aria-labelledby="corr-h"><h2 id="corr-h" style="font-size:var(--fs-xl)">Demander une correction</h2>' +
      '<form class="stack-lg" data-submit="correction" novalidate>' + errBox(ce, 'err-sum-corr') +
      '<div class="field"><label for="c-where">Où ?</label>' + (ef(ce, 'where') ? '<p class="field-error" id="c-where-e">' + I('alert') + esc(ef(ce, 'where')) + '</p>' : '') + '<select class="select" id="c-where" name="where"' + (ef(ce, 'where') ? ' aria-invalid="true" aria-describedby="c-where-e"' : '') + '><option value="">Choisir…</option><option' + (corrDraft.where === 'Trois grands cubes (PS)' ? ' selected' : '') + '>Trois grands cubes (PS)</option><option' + (corrDraft.where === 'Le petit jardinier (GS)' ? ' selected' : '') + '>Le petit jardinier (GS)</option><option' + (corrDraft.where === 'Images' ? ' selected' : '') + '>Images</option></select></div>' +
      '<fieldset id="c-kind"><legend class="legend">Type</legend>' + (ef(ce, 'kind') ? '<p class="field-error" id="c-kind-e">' + I('alert') + esc(ef(ce, 'kind')) + '</p>' : '') + '<div class="choices">' + ['Pédagogique', 'Français', 'Sécurité', 'Image'].map(function (k) { return '<label class="choice"><input type="radio" name="kind" value="' + k + '"' + (corrDraft.kind === k ? ' checked' : '') + '><span>' + k + '</span></label>'; }).join('') + '</div></fieldset>' +
      '<div class="field"><label for="c-text">Correction demandée</label><span class="hint" id="c-text-h">Quelques mots suffisent, par exemple : « Accent manquant ».</span>' + (ef(ce, 'text') ? '<p class="field-error" id="c-text-e">' + I('alert') + esc(ef(ce, 'text')) + '</p>' : '') + '<textarea class="textarea" id="c-text" name="text" aria-describedby="c-text-h' + (ef(ce, 'text') ? ' c-text-e' : '') + '"' + (ef(ce, 'text') ? ' aria-invalid="true"' : '') + '>' + esc(corrDraft.text || '') + '</textarea></div>' +
      '<button class="btn btn-secondary" type="submit">' + I('edit') + 'Envoyer la demande (simulation)</button></form>' +
      (A.corrections.length ? '<div><h3 id="corr-sent-h" style="font-size:var(--fs-md)">Demandes envoyées</h3><ul class="list-dots small" style="margin-top:8px">' + A.corrections.map(function (c) { return '<li>' + esc(c.where + ' · ' + c.kind + ' : ' + c.text) + '</li>'; }).join('') + '</ul></div>' : '') + '</section>';
    var acc;
    if (A.acceptance && !A.acceptance.invalidated) {
      acc = '<section class="card stack-lg" aria-labelledby="acc-h"><h2 id="acc-h" style="font-size:var(--fs-xl)">Acceptation enregistrée (simulation)</h2><pre class="record">' + esc([
        'Paquet : TK-PKG-2026-09 (PS+GS)',
        'Révision liée : ' + A.acceptance.revision + ' · empreinte ' + A.acceptance.hash + ' (calculée par le système)',
        'Paroles du propriétaire : « ' + A.acceptance.words + ' »',
        'Décision : ACCEPTÉ',
        'Visibilité : ' + (A.acceptance.scope === 'local' ? 'espace parent local (par défaut)' : 'plus restreinte : ne pas afficher pour l’instant'),
        'Production : NON autorisée par cet enregistrement',
        'Date : ' + DEMO_DATE + ' (démonstration)'
      ].join('\n')) + '</pre>' +
        '<p class="small muted">Octobre n’est pas généré automatiquement : sa rédaction demande une instruction explicite.</p>' +
        '<button type="button" class="btn btn-danger" data-action="new-revision">' + I('refresh') + 'Simuler une nouvelle révision (r' + (A.revision + 1) + ')</button><p class="small muted">Toute modification après acceptation crée une nouvelle révision et annule l’acceptation.</p></section>';
    } else {
      acc = '<section class="card stack-lg" aria-labelledby="acc-h"><h2 id="acc-h" style="font-size:var(--fs-xl)">Acceptation du propriétaire (simulation)</h2>' +
        (canAccept ? '' : '<div class="notice notice-ochre">' + I('info') + '<p>' + esc('État actuel : ' + STATE_LABEL[A.state] + '. La révision doit d’abord être relue.') + '</p></div><button type="button" class="btn btn-secondary" data-action="finish-review">' + I('check') + 'Simuler la fin de la relecture</button>') +
        '<form class="stack-lg" data-submit="accept" novalidate' + (canAccept ? '' : ' hidden') + '>' + errBox(ae, 'err-sum-acc') +
        '<p>Le propriétaire répond avec ses propres mots. Le système lie sa réponse à la révision présentée : personne ne recopie d’empreinte.</p>' +
        '<div class="field"><label for="a-words">Réponse du propriétaire</label><span class="hint" id="a-words-h">Par exemple : « J’accepte le paquet de septembre. »</span>' + (ef(ae, 'words') ? '<p class="field-error" id="a-words-e">' + I('alert') + esc(ef(ae, 'words')) + '</p>' : '') + '<textarea class="textarea" id="a-words" name="words" aria-describedby="a-words-h' + (ef(ae, 'words') ? ' a-words-e' : '') + '"' + (ef(ae, 'words') ? ' aria-invalid="true"' : '') + '>' + esc(accDraft.words || '') + '</textarea></div>' +
        '<fieldset><legend class="legend">Visibilité</legend><div class="choices choices-stack"><label class="choice"><input type="radio" name="scope" value="local"' + (accDraft.scope !== 'narrow' ? ' checked' : '') + '><span>Visible dans l’espace parent local (par défaut)</span></label><label class="choice"><input type="radio" name="scope" value="narrow"' + (accDraft.scope === 'narrow' ? ' checked' : '') + '><span>Accepté, mais ne pas afficher pour l’instant</span></label></div></fieldset>' +
        '<div class="notice">' + I('lock') + '<p>La mise en production n’est jamais incluse : elle demande une autorisation séparée.</p></div>' +
        '<button class="btn btn-primary" type="submit">' + I('check') + 'Enregistrer l’acceptation (simulation)</button></form></section>';
    }
    return '<div class="grid-2">' + acc + corr + '</div>';
  }

  /* ---------- Actions ---------- */
  function startLesson(key) {
    var other = otherSessionToday(key);
    var lv = key.split(':')[0].toLowerCase(), date = key.split(':')[1];
    if (other) {
      var od = other.split(':')[1];
      openDialog('<div class="dialog-body"><h2>Une séance a déjà eu lieu aujourd’hui</h2><p>' + esc('Ce soir, vous avez déjà utilisé la séance du ' + fmtDay(od) + '. Teka propose une seule séance par jour, jamais deux à la suite.') + '</p><p class="muted">Cette séance restera disponible un autre jour, sans retard.</p><div class="dialog-actions"><button type="button" class="btn btn-secondary" data-action="close-dialog">Garder pour un autre jour</button><button type="button" class="btn btn-quiet" data-action="close-dialog">Voir seulement la préparation</button></div></div>');
      return;
    }
    var p = ensureStarted(key);
    announce('Séance commencée.');
    navigate('#/seance/' + lv + '/' + date + '/activite/' + (p.current || 1));
  }
  var actions = {
    skip: function (el, ev) { ev.preventDefault(); var m = document.getElementById('main'); m.focus(); },
    child: function (el) {
      if (S.child === el.dataset.arg) return;
      S.child = el.dataset.arg; save();
      announce('Profil suivi : ' + childId(S.child) + ', ' + levelName(LV()) + '.');
      render({ keepFocus: true });
    },
    'pick-child': function (el) { S.child = el.dataset.arg; save(); navigate('#/aujourdhui'); },
    'clear-entry': function (el) { S.children[el.dataset.arg].entry = null; save(); announce('Date d’entrée effacée.'); render({ keepFocus: false }); },
    more: function () {
      openDialog('<div class="dialog-body"><h2>Plus</h2><nav aria-label="Plus de pages"><ul class="nav">' + navLinks(NAV2, '') + '<li><a href="#/admin">' + I('clipboard') + '<span>Administration pédagogique (espace séparé)</span></a></li><li><a href="../index.html">' + I('info') + '<span>Index du prototype</span></a></li></ul></nav><div class="dialog-actions"><button type="button" class="btn btn-secondary" data-action="close-dialog">Fermer</button></div></div>');
    },
    'close-dialog': function () { closeDialog(); },
    start: function (el) { startLesson(el.dataset.arg); },
    next: function (el) {
      var a = el.dataset.arg.split('|'), key = a[0], n = +a[1], p = CH().progress[key], L = DEMO.lessons[key];
      if (p.done.indexOf(n) < 0) p.done.push(n);
      p.skipped = p.skipped.filter(function (x) { return x !== n; });
      save();
      var lv = key.split(':')[0].toLowerCase(), date = key.split(':')[1];
      if (n >= L.activities.length) navigate('#/seance/' + lv + '/' + date + '/observation');
      else navigate('#/seance/' + lv + '/' + date + '/activite/' + (n + 1));
    },
    'skip-activity': function (el) {
      var a = el.dataset.arg.split('|'), key = a[0], n = +a[1], p = CH().progress[key], L = DEMO.lessons[key];
      if (p.skipped.indexOf(n) < 0 && p.done.indexOf(n) < 0) p.skipped.push(n);
      save(); announce('Activité laissée de côté. Ce n’est pas un échec.');
      var lv = key.split(':')[0].toLowerCase(), date = key.split(':')[1];
      navigate(n >= L.activities.length ? '#/seance/' + lv + '/' + date + '/observation' : '#/seance/' + lv + '/' + date + '/activite/' + (n + 1));
    },
    'end-early': function (el) {
      var key = el.dataset.arg, lv = key.split(':')[0].toLowerCase(), date = key.split(':')[1];
      openDialog('<div class="dialog-body"><h2>Terminer maintenant ?</h2><p>L’enfant est fatigué ou l’envie n’y est plus : c’est normal. Vous pouvez terminer par le rituel de fin et noter ce qui a été fait.</p><div class="dialog-actions"><button type="button" class="btn btn-secondary" data-action="close-dialog">Continuer la séance</button><a class="btn btn-primary" href="#/seance/' + lv + '/' + date + '/observation" data-action="close-dialog-nav">Terminer et noter</a></div></div>');
    },
    'close-dialog-nav': function () { closeDialog(); },
    pause: function (el) { var p = CH().progress[el.dataset.arg]; p.paused = true; save(); announce('Séance en pause. Vous pouvez reprendre quand vous voulez.'); render(); },
    'pause-exit': function (el) { var p = CH().progress[el.dataset.arg]; if (p && p.status === 'inprogress') { p.paused = true; save(); } },
    resume: function (el) { var p = CH().progress[el.dataset.arg]; p.paused = false; p.sessionOn = DEMO_DATE; save(); announce('Séance reprise.'); render(); },
    away: function (el) {
      var key = el.dataset.arg, p = CH().progress[key], A = DEMO.lessons[key].activities[(p.current || 1) - 1];
      openDialog('<div class="screen-away-inner"><h2 class="sr-only">Mode écran posé</h2>' + img('offscreen', '520px', '', true) + '<p class="eyebrow">' + esc('Activité ' + A.n + ' · ' + A.title) + '</p><p class="say-parent">« ' + esc(A.dialogue[0].p) + ' »</p><p class="lede">Posez le téléphone et jouez ensemble. Cet écran reste calme, sans minuteur.</p><button type="button" class="btn btn-primary btn-lg" data-action="close-dialog" autofocus>' + I('phone') + 'Je reviens à l’écran</button></div>', 'screen-away');
    },
    'pick-day': function (el) {
      var d = el.dataset.arg;
      navigate('#/calendrier/' + d.slice(0, 7) + '?jour=' + d, { replace: true, keepFocus: true });
      announce(fr(dayAria(facets(S.child, d), d)));
      if (window.matchMedia('(max-width: 1100px)').matches) {
        var h = document.getElementById('dp-h'); if (h) { h.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); h.focus({ preventScroll: true }); }
      }
    },
    'focus-target': function (el, ev) { ev.preventDefault(); var t = document.getElementById(el.dataset.arg); if (t) { var f = t.matches('input,select,textarea') ? t : t.querySelector('input:not([disabled]),select,textarea'); (f || t).focus(); } },
    print: function () { window.print(); },
    speak: function (el) {
      if (!('speechSynthesis' in window)) { announce('La voix du navigateur n’est pas disponible sur cet appareil.'); return; }
      var u = new SpeechSynthesisUtterance(el.dataset.arg); u.lang = 'fr-FR'; u.rate = 0.85; speechSynthesis.cancel(); speechSynthesis.speak(u);
      announce('Lecture avec la voix du navigateur (non vérifiée).');
    },
    'new-revision': function () {
      var A = S.admin;
      A.revision += 1; A.r3 = true; A.acceptance.invalidated = true; A.state = 'in_review';
      corrErrors = null; accErrors = null; adminFocus = 'rev-notice';
      A.log.push({ date: DEMO_DATE, who: 'Auteur (simulation)', what: 'Révision ' + A.revision + ' créée ; l’acceptation de la révision ' + A.acceptance.revision + ' est annulée.' });
      save(); announce('Nouvelle révision créée. L’acceptation précédente n’est plus valable.'); render();
    },
    'finish-review': function () {
      var A = S.admin; A.state = 'ready_for_owner'; corrErrors = null; accErrors = null;
      A.log.push({ date: DEMO_DATE, who: 'Relecteur (simulation)', what: 'Révision ' + A.revision + ' présentée au propriétaire.' });
      save(); announce('Relecture terminée : la révision ' + A.revision + ' est présentée au propriétaire.'); render({ keepFocus: false });
    }
  };

  var submits = {
    entry: function (form) {
      var c = form.dataset.arg, v = form.entry.value;
      if (!v || v < '2026-09-01' || v > '2027-07-02') { navigate('#/profils?erreur=' + c, { replace: true }); var f = document.getElementById('entry-' + c); if (f) f.focus(); return; }
      S.children[c].entry = v; save(); announce('Date d’entrée enregistrée (démonstration).'); navigate('#/profils', { replace: true });
    },
    observation: function (form) {
      var key = form.dataset.arg, L = DEMO.lessons[key], p = CH().progress[key], fd = new FormData(form), errs = [];
      var completion = fd.get('completion'), parts = fd.getAll('parts').map(Number);
      var draft = { key: key, completion: completion, parts: parts };
      if (!completion) errs.push({ field: 'completion', target: 'f-completion', msg: 'Choisissez comment la séance s’est terminée.' });
      if (completion === 'partial' && !parts.length) errs.push({ field: 'parts', target: 'f-parts', msg: 'Cochez au moins une activité faite, ou choisissez « À terminer un autre jour ».' });
      L.observe.forEach(function (o, i) {
        var d = { concept: fd.get('o' + i + '-concept'), comprehension: fd.get('o' + i + '-comprehension'), production: fd.get('o' + i + '-production'), help: fd.get('o' + i + '-help'), note: fd.get('o' + i + '-note') };
        draft['o' + i] = d;
        if (isLinguistic(o.id) && d.concept === 'demonstrated' && ['none', 'nonverbal', 'mixed'].indexOf(d.production) >= 0) errs.push({ obs: i, field: 'concept', target: 'o' + i + '-concept', msg: 'Pour un objectif de langage, « Démontré » demande une réponse en français.' });
      });
      if (errs.length) { obsErrors = { key: key, list: errs }; obsDraft = draft; render({ keepFocus: true }); return; }
      obsErrors = null; obsDraft = null;
      L.observe.forEach(function (o, i) {
        var d = draft['o' + i];
        if ([d.concept, d.comprehension, d.production, d.help].some(function (x) { return x && x !== 'none'; })) {
          CH().observations.push({ id: 'obs-' + Date.now() + '-' + i, date: DEMO_DATE, comp: o.id, lesson: key, kind: 'lesson', concept: d.concept, comprehension: d.comprehension, production: d.production, help: d.help, scope: 'home', note: d.note || '' });
        }
      });
      p.done = parts; p.skipped = L.activities.map(function (a) { return a.n; }).filter(function (n) { return parts.indexOf(n) < 0; });
      p.lastOn = DEMO_DATE;
      if (completion === 'later') { p.status = 'inprogress'; p.paused = true; }
      else {
        if (p.revisitRun) { p.revisits = (p.revisits || 0) + 1; p.revisitRun = false; p.status = 'done'; p.done = p.prevDone || parts; }
        else { p.status = completion === 'done' ? 'done' : 'partial'; p.closed = completion === 'partial'; p.completedOn = DEMO_DATE; }
        p.paused = false;
      }
      save();
      var lv = key.split(':')[0].toLowerCase(), date = key.split(':')[1];
      navigate('#/seance/' + lv + '/' + date + '/bilan');
      announce('Enregistré (démonstration).');
    },
    spontaneous: function (form) {
      var fd = new FormData(form), errs = [];
      var d = { comp: fd.get('comp'), date: fd.get('date'), concept: fd.get('sp-concept'), comprehension: fd.get('sp-comprehension'), production: fd.get('sp-production'), help: fd.get('sp-help'), note: fd.get('sp-note') };
      if (!d.comp) errs.push({ field: 'comp', target: 'sp-comp', msg: 'Choisissez l’objectif observé.' });
      if (!d.date || d.date < '2026-09-01' || d.date > DEMO_DATE) errs.push({ field: 'date', target: 'sp-date', msg: 'Choisissez une date réelle, entre le 1er septembre 2026 et aujourd’hui.' });
      if (![d.concept, d.comprehension, d.production, d.help].some(function (x) { return x && x !== 'none'; })) errs.push({ field: 'any', target: 'sp-concept', msg: 'Indiquez au moins une chose observée.' });
      if (d.comp && isLinguistic(d.comp) && d.concept === 'demonstrated' && ['none', 'nonverbal', 'mixed'].indexOf(d.production) >= 0) errs.push({ field: 'concept', target: 'sp-concept', msg: 'Pour un objectif de langage, « Démontré » demande une réponse en français.' });
      if (errs.length) { spErrors = errs; spDraft = d; render({ keepFocus: true }); return; }
      var limited = REC[d.comp].cl;
      CH().observations.push({ id: 'obs-' + Date.now(), date: d.date, comp: d.comp, lesson: null, kind: 'spontaneous', concept: d.concept, comprehension: d.comprehension, production: d.production, help: d.help, scope: limited ? 'home-prep' : 'home', note: d.note || '' });
      spErrors = null; spDraft = null; save();
      announce('Observation enregistrée (démonstration).');
      navigate('#/progres');
    },
    psearch: function (form) {
      var p = parseHash().params; p.set('vue', 'objectifs'); p.delete('plus');
      var v = form.q.value.trim(); if (v) p.set('q', v); else p.delete('q');
      navigate('#/programme?' + p.toString(), { replace: true, keepFocus: true });
    },
    rsearch: function (form) {
      var v = form.q.value.trim();
      navigate('#/ressources?type=' + form.type.value + (v ? '&q=' + encodeURIComponent(v) : ''), { replace: true, keepFocus: true });
    },
    correction: function (form) {
      var fd = new FormData(form), errs = [], d = { where: fd.get('where'), kind: fd.get('kind'), text: (fd.get('text') || '').trim() };
      if (!d.where) errs.push({ field: 'where', target: 'c-where', msg: 'Choisissez l’élément concerné.' });
      if (!d.kind) errs.push({ field: 'kind', target: 'c-kind', msg: 'Choisissez le type de correction.' });
      if (!d.text) errs.push({ field: 'text', target: 'c-text', msg: 'Décrivez la correction demandée.' });
      corrDraft = d;
      // Each form owns its error summary; the other form's inputs are kept, but its old errors are cleared.
      if (errs.length) { corrErrors = errs; accErrors = null; adminFocus = 'err-sum-corr'; render({ keepFocus: true }); return; }
      corrErrors = null; accErrors = null; corrDraft = {}; adminFocus = 'corr-sent-h';
      var A = S.admin; A.corrections.push(d); A.state = 'changes_requested';
      if (A.acceptance && !A.acceptance.invalidated) A.acceptance.invalidated = true;
      A.log.push({ date: DEMO_DATE, who: 'Relecteur (simulation)', what: 'Correction demandée : ' + d.where + ' (' + d.kind + ').' });
      A.revision += 1; A.r3 = true;
      A.log.push({ date: DEMO_DATE, who: 'Auteur (simulation)', what: 'Révision ' + A.revision + ' créée pour appliquer la correction.' });
      A.state = 'in_review';
      save(); announce('Correction envoyée. Une nouvelle révision est en relecture (simulation).'); render({ keepFocus: false });
    },
    accept: function (form) {
      var fd = new FormData(form), words = (fd.get('words') || '').trim(), scope = fd.get('scope') || 'local';
      accDraft = { words: words, scope: scope };
      if (words.length < 3) { accErrors = [{ field: 'words', target: 'a-words', msg: 'Saisissez la réponse du propriétaire, avec ses propres mots.' }]; corrErrors = null; adminFocus = 'err-sum-acc'; render({ keepFocus: true }); return; }
      accErrors = null; corrErrors = null; accDraft = {}; adminFocus = 'acc-h';
      var A = S.admin;
      A.acceptance = { words: words, scope: scope, revision: A.revision, hash: manifestHash().slice(0, 12) + '…', invalidated: false };
      A.state = scope === 'local' ? 'published_local' : 'accepted_not_visible';
      A.log.push({ date: DEMO_DATE, who: 'Propriétaire (simulation)', what: 'Révision ' + A.revision + ' acceptée ; visibilité : ' + (scope === 'local' ? 'locale' : 'restreinte') + '. Production non autorisée.' });
      save(); announce('Acceptation enregistrée (simulation). La production n’est pas autorisée.'); render({ keepFocus: false });
    }
  };
  var changes = {
    mat: function (el) {
      var a = el.dataset.arg.split('|'); S.checks[a[0]] = S.checks[a[0]] || {}; S.checks[a[0]][a[1]] = el.checked; save();
      render({ keepFocus: true });
    },
    month: function (el) { navigate('#/calendrier/' + el.value, { replace: true, keepFocus: true }); announce(cap(monthName(el.value))); },
    ptype: function (el) { var p = parseHash().params; p.set('type', el.value); p.delete('plus'); navigate('#/programme?' + p.toString(), { replace: true, keepFocus: true }); },
    'sp-comp': function (el) {
      var form = el.form, fd = new FormData(form);
      spDraft = { comp: el.value, date: fd.get('date'), concept: fd.get('sp-concept'), comprehension: fd.get('sp-comprehension'), production: fd.get('sp-production'), help: fd.get('sp-help'), note: fd.get('sp-note') };
      if (REC[el.value] && REC[el.value].cl && spDraft.concept === 'demonstrated') spDraft.concept = 'none';
      render({ keepFocus: true });
    }
  };

  document.addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-action]');
    if (el && actions[el.dataset.action]) { if (el.tagName === 'BUTTON') ev.preventDefault(); actions[el.dataset.action](el, ev); return; }
    var soft = ev.target.closest('a[data-nav="soft"]');
    if (soft) { ev.preventDefault(); navigate(soft.getAttribute('href'), { replace: true, keepFocus: true }); }
  });
  document.addEventListener('submit', function (ev) {
    var f = ev.target; if (f.dataset.submit && submits[f.dataset.submit]) { ev.preventDefault(); submits[f.dataset.submit](f); }
  });
  document.addEventListener('change', function (ev) {
    var el = ev.target; if (el.dataset.change && changes[el.dataset.change]) changes[el.dataset.change](el);
  });
  window.addEventListener('hashchange', function () { closeDialog(); render(); });
  window.addEventListener('afterprint', function () { /* nothing to restore: print uses CSS only */ });
  // Test hook (read-only): exposes the namespaced state for the QA scripts.
  window.__tekaProto = { state: function () { return JSON.parse(JSON.stringify(S)); }, storageKey: NS };
  render();
})();
