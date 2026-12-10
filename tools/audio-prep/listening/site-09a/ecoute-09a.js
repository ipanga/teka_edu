/* Teka Phase 09-A listening pages (pilote.html, comparaison.html, references.html). Static, local, no network.
   Rules (owner order 09-A §3, independent review #8):
   - a decision is bound to the exact bytes (sha256); the page re-hashes the fetched bytes before playing them;
   - a decision is impossible until those bytes were listened to in this page: coverage >= 95 % of the duration
     (union of the time ranges actually played at normal speed), recorded per sha256 and per role;
   - the end of playback NEVER creates a decision; key auto-repeat (e.repeat) is ignored; a minimal dwell is enforced;
   - owner and qualified-reviewer decisions are stored in separate slots, each stamped with its listener and role:
     one never overwrites the other;
   - state lives under a storage key that does NOT depend on the build: on a rebuild, decisions whose sha256 still
     exists are kept; the others are moved apart (orphans), never discarded, and are exported. */
(function () {
  "use strict";
  var D = window.ECOUTE_09A;
  var PAGE = document.body.getAttribute("data-page");
  var KEY = D.storageKey;                                   // fixed: "teka-ecoute-09a/v1"
  var SCHEMA = "teka-v2-listening-09a-decisions/1";
  var S083 = "teka-v2-listening-083-decisions/1";
  var DECISIONS = [["accepter", "Accepter", "a"], ["refuser", "Refuser", "r"], ["a_regenerer", "À regénérer", "g"], ["incertain", "Incertain", "i"]];
  var DLABEL = { accepter: "Accepté", refuser: "Refusé", a_regenerer: "À regénérer", incertain: "Incertain", correct: "Correct", a_corriger: "À corriger" };
  var COV = D.coverageMin, DWELL = D.dwellMs, PAD = 0.3;
  var FILES = D.files;
  var SECTIONS = D.pages[PAGE] || [];
  var CHOICES = {}; (D.choices || []).forEach(function (c) { CHOICES[c.key] = c; });
  var audios = {}, rows = [], current = null, currentSince = 0, lastDecisionAt = 0, continuous = false;
  var T = window.__ecoute09a = { plays: [], refused: [], hashChecks: [] };

  // ---------------------------------------------------------------- state
  function fresh() { return { v: 1, listener: "", role: "", device: "", listen: { owner: {}, reviewer: {} }, decisions: {}, choices: {}, orphans: { decisions: {}, choices: {} }, unplayed083: {}, autoAdvance: true, builds: [] }; }
  function load() {
    var s; try { s = JSON.parse(localStorage.getItem(KEY)); } catch (e) { s = null; }
    if (!s || s.v !== 1) s = fresh();
    ["listen", "decisions", "choices", "orphans", "unplayed083"].forEach(function (k) { if (!s[k]) s[k] = fresh()[k]; });
    // rebuild: keep decisions whose sha256 still exists in this build; move the others apart (never discarded)
    Object.keys(s.decisions).forEach(function (sha) { if (!FILES[sha]) { s.orphans.decisions[sha] = s.decisions[sha]; delete s.decisions[sha]; } });
    Object.keys(s.choices).forEach(function (k) { if (!CHOICES[k]) { s.orphans.choices[k] = s.choices[k]; delete s.choices[k]; } });
    if (s.builds.indexOf(D.build) < 0) s.builds.push(D.build);
    return s;
  }
  var state = load();
  function save() { localStorage.setItem(KEY, JSON.stringify(state)); progress(); }
  function slot(role) { return role === "owner" ? "owner" : role === "francophone" ? "reviewer" : null; }
  function mySlot() { return slot(state.role); }
  function L(sha, sl) { sl = sl || mySlot() || "owner"; var m = state.listen[sl]; if (!m[sha]) m[sha] = { intervals: [], duration: null, listenedS: 0, coverage: 0, playedToEnd: false, plays: 0, completions: 0 }; return m[sha]; }
  function heardHere(sha) { var s = mySlot(); return !!(s && state.listen[s][sha] && state.listen[s][sha].coverage >= COV); }
  function myDecision(sha) { var s = mySlot(), d = state.decisions[sha]; return s && d && d[s] ? d[s] : null; }
  function askable(sha) { return !!(FILES[sha] && FILES[sha].askable); }
  function pending(sha) { return askable(sha) && !myDecision(sha); }

  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { if (k === "text") n.textContent = attrs[k]; else if (k === "class") n.className = attrs[k]; else n.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }
  function sec(x) { return Number(x).toFixed(1).replace(".", ","); }
  function hm(s) { var m = Math.round(s / 60); return m < 60 ? m + " min" : Math.floor(m / 60) + " h " + ("0" + (m % 60)).slice(-2); }
  function say(msg) { var n = document.getElementById("import-status"); n.textContent = msg; }

  // ---------------------------------------------------------------- audio: exact bytes + listened coverage
  function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ("0" + b.toString(16)).slice(-2); }).join(""); }
  function rec(f) { return audios[f.sha256] = audios[f.sha256] || { a: null, ready: null, stopAt: null, lastT: null, sha256: f.sha256, src: f.src, hooks: [] }; }
  function stopAll(except) { Object.keys(audios).forEach(function (k) { var r = audios[k]; if (r.a && r.a !== except) { r.stopAt = null; r.a.pause(); } }); }
  function addRange(r, a, b) {
    if (!(b > a)) return;
    var l = L(r.sha256), iv = l.intervals.concat([[a, b]]).sort(function (x, y) { return x[0] - y[0]; }), out = [];
    iv.forEach(function (x) { var p = out[out.length - 1]; if (p && x[0] <= p[1] + 0.05) p[1] = Math.max(p[1], x[1]); else out.push([x[0], x[1]]); });
    l.intervals = out;
    l.listenedS = out.reduce(function (s, x) { return s + (x[1] - x[0]); }, 0);
    var dur = l.duration || FILES[r.sha256].durationS || 0;
    l.coverage = dur ? Math.min(1, l.listenedS / dur) : 0;
  }
  function track(r) {
    var a = r.a;
    a.addEventListener("ratechange", function () { if (a.playbackRate !== 1) a.playbackRate = 1; });
    a.addEventListener("loadedmetadata", function () { if (isFinite(a.duration)) L(r.sha256).duration = a.duration; });
    a.addEventListener("play", function () { r.lastT = a.currentTime; L(r.sha256).plays++; T.plays.push(r.sha256); save(); });
    a.addEventListener("seeking", function () { r.lastT = null; });
    a.addEventListener("seeked", function () { r.lastT = a.currentTime; });
    a.addEventListener("timeupdate", function () {
      var t = a.currentTime;
      // the final timeupdate at the end fires with paused = true: still credit the segment actually played up to it
      if (r.lastT !== null && t >= r.lastT && t - r.lastT <= 1.0) addRange(r, r.lastT, t);
      r.lastT = a.paused ? null : t;
    });
    a.addEventListener("pause", function () { if (r.lastT !== null && a.currentTime >= r.lastT && a.currentTime - r.lastT <= 1.0) addRange(r, r.lastT, a.currentTime); r.lastT = null; save(); refreshMeters(r.sha256); });
    a.addEventListener("ended", function () {
      if (r.lastT !== null) addRange(r, r.lastT, a.duration);
      r.lastT = null;
      var l = L(r.sha256);
      if (l.coverage >= COV) { l.playedToEnd = true; l.completions++; }
      save(); refreshMeters(r.sha256);
      // the end of playback NEVER decides anything; continuous mode only moves on
      if (continuous && current && current.getAttribute("data-sha") === r.sha256) continueNext();
    });
  }
  function ready(r) {
    if (!r.a) { r.a = new Audio(); r.a.preload = "none"; track(r); r.hooks.forEach(function (h) { h(r.a); }); }
    if (!r.ready) {
      r.ready = fetch(r.src).then(function (x) { if (!x.ok) throw new Error("HTTP " + x.status); return x.arrayBuffer(); }).then(function (buf) {
        return crypto.subtle.digest("SHA-256", buf).then(function (d) {
          var got = hex(d);
          T.hashChecks.push({ sha256: r.sha256, ok: got === r.sha256 });
          if (got !== r.sha256) throw new Error("octets différents du fichier attendu (sha256 " + got.slice(0, 12) + "…) : lecture refusée");
          return new Promise(function (res, rej) {
            r.a.addEventListener("loadedmetadata", function () { res(r.a); }, { once: true });
            r.a.addEventListener("error", function () { rej(new Error("audio illisible")); }, { once: true });
            r.a.preload = "auto"; r.a.src = URL.createObjectURL(new Blob([buf])); r.a.load();
          });
        });
      });
      r.ready.catch(function () { r.ready = null; });
    }
    return r.ready;
  }
  setInterval(function () {
    Object.keys(audios).forEach(function (k) { var r = audios[k], a = r.a; if (a && r.stopAt !== null && !a.paused && a.currentTime >= r.stopAt) { a.pause(); r.stopAt = null; } });
  }, 20);
  function failMsg(sha, e) { document.querySelectorAll('.play-error[data-esha="' + sha + '"]').forEach(function (s) { s.textContent = "Lecture impossible : " + (e && e.message || e); }); }
  function needRole(f) { if (mySlot()) return false; failMsg(f.sha256, "indiquez d’abord votre rôle : l’écoute est enregistrée au nom de ce rôle"); say("Indiquez d’abord votre nom et votre rôle avant d’écouter."); return true; }
  function playFull(f) {
    if (needRole(f)) return Promise.resolve();
    var r = rec(f);
    return ready(r).then(function (a) {
      if (!a.paused && r.stopAt === null) { a.pause(); return; }
      stopAll(a); r.stopAt = null; a.playbackRate = 1;
      if (a.ended || a.currentTime >= a.duration - 0.05) a.currentTime = 0;
      return a.play();
    }).catch(function (e) { failMsg(f.sha256, e); });
  }
  function playPassage(f, t) {
    if (needRole(f)) return Promise.resolve();
    var r = rec(f);
    return ready(r).then(function (a) { stopAll(a); a.pause(); r.stopAt = Math.min(a.duration || Infinity, t[1] + PAD); a.currentTime = Math.max(0, t[0] - PAD); return a.play(); })
      .catch(function (e) { failMsg(f.sha256, e); });
  }

  // ---------------------------------------------------------------- rendering
  function meterText(sha) {
    var s = mySlot(), l = s && state.listen[s][sha];
    if (!s) return "Indiquez votre rôle pour enregistrer votre écoute.";
    if (!l) return "Pas encore écouté dans cette page (" + (FILES[sha].durationS ? sec(FILES[sha].durationS) + " s" : "durée inconnue") + ").";
    return "Écouté dans cette page : " + sec(l.listenedS) + " s sur " + sec(l.duration || FILES[sha].durationS || 0) + " s (" + Math.round(l.coverage * 100) + " %)" +
      (l.coverage >= COV ? " — décision possible." : " — écoutez jusqu’au bout pour pouvoir décider.");
  }
  function refreshMeters(sha) {
    document.querySelectorAll('.listen-meter[data-msha="' + sha + '"]').forEach(function (m) { m.textContent = meterText(sha); m.setAttribute("data-ok", heardHere(sha) ? "1" : "0"); });
  }
  function rolesText(sha) {
    var d = state.decisions[sha] || {}, parts = [];
    ["owner", "reviewer"].forEach(function (k) { if (d[k]) parts.push((k === "owner" ? "Propriétaire" : "Relecteur·rice") + " « " + d[k].listener + " » : " + DLABEL[d[k].decision] + " (" + Math.round(d[k].coverage * 100) + " % écouté)"); });
    return parts.join(" · ");
  }
  function fullBtn(f, label, quiet) {
    var b = el("button", { type: "button", class: "btn" + (quiet ? " btn--quiet" : ""), "data-play": "full", "data-psha": f.sha256, "aria-pressed": "false", text: "▶ Écouter tout" });
    b.setAttribute("aria-label", "Écouter tout le fichier : " + label);
    var r = rec(f);
    r.hooks.push(function (a) {
      a.addEventListener("play", function () { if (r.stopAt === null) { b.textContent = "❚❚ Pause"; b.setAttribute("aria-pressed", "true"); } });
      a.addEventListener("pause", function () { b.textContent = "▶ Écouter tout"; b.setAttribute("aria-pressed", "false"); });
    });
    b.addEventListener("click", function () { playFull(f); });
    return b;
  }
  function fileBlock(f, title, judge, readonly) {
    var box = el("div", { class: "qa-file qa-file--" + (judge ? "corrige" : "original"), "data-sha": f.sha256 });
    box.appendChild(el("div", { class: "badges" }, [el("span", { class: "label", text: title })]));
    box.appendChild(el("div", { class: "controls" }, [fullBtn(f, (f.ref || "") + " — " + title, !judge), el("span", { class: "status play-error", "data-esha": f.sha256, role: "status" })]));
    if (judge && f.spans && f.spans.length) {
      var ul = el("ul", { class: "spans", "aria-label": "Passages signalés par la vérification automatique" });
      f.spans.forEach(function (s, i) {
        var pb = el("button", { type: "button", class: "btn btn--quiet btn--small", "data-play": "passage", text: "▶ Passage " + (i + 1) + " (" + sec(s.t[0]) + "–" + sec(s.t[1]) + " s)" });
        pb.addEventListener("click", function () { playPassage(f, s.t); });
        ul.appendChild(el("li", {}, [pb, " " + s.what + (s.detail ? " — " + s.detail : "")]));
      });
      box.appendChild(ul);
    }
    box.appendChild(el("p", { class: "sha", text: "sha256 " + f.sha256 }));
    var m = el("p", { class: "listen-meter", "data-msha": f.sha256 }); box.appendChild(m);
    var prior = (f.decisions || []).filter(function (x) { return x.played; });
    if (prior.length) box.appendChild(el("p", { class: "pre", text: "Décisions antérieures AVEC écoute : " + prior.map(function (x) { return DLABEL[x.decision] + " (" + x.export + ")"; }).join(" ; ") }));
    if ((f.unplayedDecisions || []).length || state.unplayed083[f.sha256]) box.appendChild(el("p", { class: "unplayed", text: "décision enregistrée sans écoute — à écouter" }));
    if (!judge) { box.appendChild(el("p", { class: "readonly", text: "Version de comparaison : elle n’est pas à juger ici." })); return box; }
    if (readonly || !askable(f.sha256)) {
      box.appendChild(el("p", { class: "readonly", text: f.disposition === "heard_accepted" ? "Déjà accepté par vous AVEC écoute (mêmes octets) : pas redemandé." :
        f.disposition === "blocked" ? "Bloqué : " + f.reason + ". Une nouvelle version est nécessaire." : "Lecture seule." }));
      return box;
    }
    var fs = el("fieldset", { class: "decide" }, [el("legend", { text: "Votre décision : ce fichier (octets exacts)" })]);
    var row = el("div", { class: "decision" }), md = myDecision(f.sha256);
    DECISIONS.forEach(function (d) {
      var inp = el("input", { type: "radio", name: "d-" + f.sha256.slice(0, 16), value: d[0], "data-dsha": f.sha256 });
      if (md && md.decision === d[0]) inp.checked = true;
      inp.addEventListener("click", function (e) { if (!decide(f.sha256, d[0])) { e.preventDefault(); syncRadios(f.sha256); } });
      row.appendChild(el("label", { class: "choice" }, [inp, d[1] + " (" + d[2].toUpperCase() + ")"]));
    });
    fs.appendChild(row);
    fs.appendChild(el("p", { class: "roles", "data-rsha": f.sha256, text: rolesText(f.sha256) }));
    fs.appendChild(el("p", { class: "gate", "data-gsha": f.sha256 }));
    var ta = el("textarea", { rows: "2", "data-csha": f.sha256, "aria-label": "Commentaire (ce fichier)" });
    ta.value = md ? md.comment || "" : "";
    ta.addEventListener("input", function () { var x = myDecision(f.sha256); if (x) { x.comment = ta.value; save(); } else ta.setAttribute("data-draft", ta.value); });
    fs.appendChild(el("label", { class: "comment", text: "Commentaire (ce fichier)" })); fs.appendChild(ta);
    box.appendChild(fs);
    return box;
  }
  function syncRadios(sha) { var md = myDecision(sha); document.querySelectorAll('input[data-dsha="' + sha + '"]').forEach(function (o) { o.checked = !!md && o.value === md.decision; }); }
  function card(row) {
    var f = FILES[row.sha256];
    var art = el("article", { class: "item qa-card", "data-sha": f.sha256, tabindex: "-1" });
    art.appendChild(el("h3", { class: "qa-id", text: f.ref || f.sha256.slice(0, 12) }));
    art.appendChild(el("p", { class: "why", text: row.why || "" }));
    if (f.date || f.grade) art.appendChild(el("p", { class: "where" }, [el("span", { class: "grade", text: f.grade || "?" }), " " + (f.date || "") + (f.role ? " · rôle " + f.role : "") + (f.refs && f.refs.length > 1 ? " · réf. " + f.refs.join(", ") : "")]));
    art.appendChild(el("p", { class: "text" }, ["Texte attendu : ", el("q", { text: f.text || "" })]));
    var cmp = el("div", { class: "qa-cmp" + (row.original ? " qa-cmp--two" : "") });
    if (row.original && FILES[row.original]) cmp.appendChild(fileBlock(FILES[row.original], row.beforeLabel || "Avant", false));
    cmp.appendChild(fileBlock(f, row.afterLabel || "Fichier à juger", true, row.readonly || row.sectionReadonly));
    art.appendChild(cmp);
    art.addEventListener("focusin", function () { setCurrent(art, false); });
    art.addEventListener("click", function () { setCurrent(art, false); });
    if (pending(f.sha256) && !row.readonly) art.classList.add("pending");
    return art;
  }
  function choiceBox(key) {
    var c = CHOICES[key], box = el("div", { class: "choicebox", "data-choice": key });
    box.appendChild(el("h3", { text: c.title }));
    box.appendChild(el("p", { text: c.question }));
    if (c.text) box.appendChild(el("p", { class: "text" }, ["Texte : ", el("q", { text: c.text })]));
    var fs = el("fieldset", { class: "decide" }, [el("legend", { text: "Votre choix" })]);
    c.options.forEach(function (o) {
      var inp = el("input", { type: "radio", name: "c-" + key, value: o.value, "data-ckey": key });
      var mine = (state.choices[key] || {})[mySlot()];
      if (mine && mine.value === o.value) inp.checked = true;
      inp.addEventListener("click", function (e) { if (!choose(key, o)) { e.preventDefault(); inp.checked = false; } });
      var kids = [inp, o.label];
      fs.appendChild(el("label", { class: "choice" }, kids));
      if (o.sha256 && FILES[o.sha256]) { fs.appendChild(el("div", { class: "controls" }, [fullBtn(FILES[o.sha256], o.label, true), el("span", { class: "status play-error", "data-esha": o.sha256 })])); fs.appendChild(el("p", { class: "listen-meter", "data-msha": o.sha256 })); }
    });
    var who = el("p", { class: "roles", "data-ckey-roles": key }); fs.appendChild(who);
    box.appendChild(fs);
    return box;
  }
  function choiceRoles(key) {
    var d = state.choices[key] || {}, p = [];
    ["owner", "reviewer"].forEach(function (k) { if (d[k]) p.push((k === "owner" ? "Propriétaire" : "Relecteur·rice") + " « " + d[k].listener + " » : " + d[k].value); });
    document.querySelectorAll('[data-ckey-roles="' + key + '"]').forEach(function (n) { n.textContent = p.join(" · "); });
  }
  function render() {
    var main = document.getElementById("sections"), toc = document.getElementById("toc");
    main.textContent = ""; toc.textContent = ""; rows = []; current = null;
    SECTIONS.forEach(function (s) {
      var n = s.rows.length;
      var se = el("section", { id: "s-" + s.key, "data-section": s.key }, [el("h2", { class: "section-title", text: s.title + (s.rows.length ? " (" + n + ")" : "") })]);
      if (s.intro) se.appendChild(el("p", { class: "sec-intro", text: s.intro }));
      (s.choices || []).forEach(function (k) { se.appendChild(choiceBox(k)); });
      if (s.status) {
        var tb = el("table", { class: "status-table" }, [el("tr", {}, [el("th", { text: "Fichier refusé" }), el("th", { text: "État (09-A)" })])]);
        s.status.forEach(function (x) { tb.appendChild(el("tr", {}, [el("td", { text: x.item }), el("td", { text: x.status })])); });
        se.appendChild(tb);
      }
      if (!n && !s.choices && !s.status) se.appendChild(el("p", { class: "status empty-sec", text: "Aucun fichier dans cette section." }));
      var cards = el("div", { class: "cards", "data-sec": s.key });
      s.rows.forEach(function (r) { var rr = Object.assign({ sectionReadonly: !!s.readonly }, r); if (s.queue && !s.readonly) rows.push(rr); cards.appendChild(card(rr)); });
      se.appendChild(cards); main.appendChild(se);
      toc.appendChild(el("a", { href: "#s-" + s.key, text: s.title + (n ? " (" + n + ")" : "") }));
    });
    if (PAGE === "pilote" && D.heardAccepted.length) {
      var hs = el("details", { class: "keys", id: "heard-list" }, [el("summary", { text: D.heardAccepted.length + " fichiers du pilote déjà acceptés AVEC écoute (mêmes octets) : jamais redemandés" })]);
      var ul = el("ul"); D.heardAccepted.forEach(function (x) { ul.appendChild(el("li", { "data-heard": x.sha256, text: x.slot + " · " + x.ref })); }); hs.appendChild(ul);
      main.appendChild(hs);
    }
    Object.keys(FILES).forEach(refreshMeters);
    Object.keys(CHOICES).forEach(choiceRoles);
    progress();
  }

  // ---------------------------------------------------------------- navigation, decisions
  function setCurrent(art, scroll) {
    if (current === art) return;
    if (current) current.classList.remove("current");
    current = art; currentSince = Date.now();
    if (art) { art.classList.add("current"); if (scroll) { art.scrollIntoView({ block: "start" }); art.focus({ preventScroll: true }); } }
  }
  function cardOf(sha) { return document.querySelector('#sections .cards .qa-card[data-sha="' + sha + '"]'); }
  function idx(sha) { for (var i = 0; i < rows.length; i++) if (rows[i].sha256 === sha) return i; return -1; }
  function goNextPending(from) {
    for (var i = from ? idx(from) + 1 : 0; i < rows.length; i++) if (pending(rows[i].sha256)) { var a = cardOf(rows[i].sha256); setCurrent(a, true); return a; }
    say("Plus aucun fichier en attente après celui-ci.");
    return null;
  }
  function goPrev() { var i = current ? idx(current.getAttribute("data-sha")) : -1; if (i > 0) setCurrent(cardOf(rows[i - 1].sha256), true); }
  function gate(sha, msg) { T.refused.push({ sha256: sha, why: msg }); document.querySelectorAll('.gate[data-gsha="' + sha + '"]').forEach(function (g) { g.textContent = msg; }); say(msg); return false; }
  function decide(sha, value) {
    if (!askable(sha)) return false;
    var sl = mySlot();
    if (!state.listener || !sl) return gate(sha, "Indiquez d’abord votre nom et votre rôle : chaque décision porte le nom et le rôle de la personne qui l’a prise.");
    if (!heardHere(sha)) return gate(sha, "Décision impossible : écoutez d’abord ce fichier jusqu’au bout dans cette page (au moins 95 % de sa durée).");
    var now = Date.now();
    if (now - lastDecisionAt < DWELL || (current && current.getAttribute("data-sha") === sha && now - currentSince < DWELL)) return gate(sha, "Trop rapide : prenez le temps d’écouter (au moins " + DWELL / 1000 + " s entre deux décisions).");
    var l = L(sha, sl), d = state.decisions[sha] = state.decisions[sha] || {}, prev = d[sl];
    var ta = document.querySelector('textarea[data-csha="' + sha + '"]');
    d[sl] = { decision: value, listener: state.listener, role: state.role, device: state.device, at: new Date().toISOString(), page: PAGE, build: D.build,
      plays: l.plays, completions: l.completions, listenedS: Math.round(l.listenedS * 1000) / 1000, duration: l.duration, coverage: Math.round(l.coverage * 1000) / 1000, playedToEnd: l.playedToEnd,
      comment: prev ? prev.comment : (ta && ta.getAttribute("data-draft")) || "", history: prev ? (prev.history || []).concat([{ decision: prev.decision, at: prev.at, coverage: prev.coverage }]) : [] };
    lastDecisionAt = now;
    save(); syncRadios(sha);
    document.querySelectorAll('[data-rsha="' + sha + '"]').forEach(function (n) { n.textContent = rolesText(sha); });
    document.querySelectorAll('.gate[data-gsha="' + sha + '"]').forEach(function (g) { g.textContent = ""; });
    var c = cardOf(sha); if (c) c.classList.remove("pending");
    if (state.autoAdvance) { var nx = goNextPending(sha); if (continuous && nx) playCurrent(); }
    return true;
  }
  function choose(key, o) {
    var sl = mySlot();
    if (!state.listener || !sl) { say("Indiquez d’abord votre nom et votre rôle."); return false; }
    var heard = !o.sha256 || heardHere(o.sha256) || (FILES[o.sha256].decisions || []).some(function (x) { return x.played && x.decision === "accepter"; });
    if (!heard) { say("Choix impossible : écoutez d’abord cette version jusqu’au bout dans cette page."); T.refused.push({ choice: key, why: "unheard" }); return false; }
    if (Date.now() - lastDecisionAt < DWELL) { say("Trop rapide : au moins " + DWELL / 1000 + " s entre deux décisions."); return false; }
    var d = state.choices[key] = state.choices[key] || {}, prev = d[sl];
    d[sl] = { value: o.value, sha256: o.sha256 || null, listener: state.listener, role: state.role, at: new Date().toISOString(), page: PAGE, build: D.build,
      coverageOfChosen: o.sha256 && state.listen[sl][o.sha256] ? state.listen[sl][o.sha256].coverage : null,
      history: prev ? (prev.history || []).concat([{ value: prev.value, at: prev.at }]) : [] };
    lastDecisionAt = Date.now(); save(); choiceRoles(key);
    return true;
  }
  function currentFile() { return current ? FILES[current.getAttribute("data-sha")] : null; }
  function playCurrent() { var f = currentFile(); if (f) playFull(f); }
  function continueNext() { var f = currentFile(); var nx = goNextPending(f ? f.sha256 : null); if (nx) playCurrent(); else setContinuous(false); }
  function setContinuous(on) {
    continuous = on;
    var b = document.getElementById("continuous");
    b.setAttribute("aria-pressed", on ? "true" : "false");
    b.textContent = on ? "❚❚ Arrêter la lecture continue (L)" : "▶ Lecture continue des fichiers en attente (L)";
    if (on) {
      if (!current || !pending(current.getAttribute("data-sha"))) { if (!goNextPending(current ? current.getAttribute("data-sha") : null) && !goNextPending(null)) { setContinuous(false); return; } }
      playCurrent();
    } else stopAll(null);
  }
  document.addEventListener("keydown", function (e) {
    if (e.repeat) return;                                   // a held key never repeats anything (review #8)
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var t = e.target, tag = t && t.tagName;
    if (tag === "TEXTAREA" || tag === "SELECT" || (tag === "INPUT" && t.type === "text")) return;
    var k = (e.key || "").toLowerCase();
    if (tag === "BUTTON" && (k === " " || k === "enter")) return;
    if (k === "n" || k === "j") { e.preventDefault(); goNextPending(current ? current.getAttribute("data-sha") : null); return; }
    if (k === "k") { e.preventDefault(); goPrev(); return; }
    if (k === "l") { e.preventDefault(); setContinuous(!continuous); return; }
    if (!current) { if (["a", "r", "g", "i", " ", "p", "b"].indexOf(k) >= 0 || /^[1-9]$/.test(k)) { if (!goNextPending(null)) return; } else return; }
    var f = currentFile(), d = DECISIONS.filter(function (x) { return x[2] === k; })[0];
    if (d) { e.preventDefault(); decide(f.sha256, d[0]); return; }
    if (k === " ") { e.preventDefault(); playCurrent(); return; }
    if (k === "p" || /^[1-9]$/.test(k)) { var n = k === "p" ? 0 : parseInt(k, 10) - 1; if (f.spans && f.spans[n]) { e.preventDefault(); playPassage(f, f.spans[n].t); } return; }
    if (k === "b") { var o = current.querySelector(".qa-file--original"); if (o) { e.preventDefault(); playFull(FILES[o.getAttribute("data-sha")]); } }
  });

  // ---------------------------------------------------------------- progress
  function progress() {
    var uniq = {}; rows.forEach(function (r) { if (askable(r.sha256)) uniq[r.sha256] = 1; });
    var all = Object.keys(uniq), rest = all.filter(pending), done = all.length - rest.length;
    var aud = rest.reduce(function (a, s) { return a + (FILES[s].durationS || 0); }, 0);
    var unpl = rest.filter(function (s) { return (FILES[s].unplayedDecisions || []).length; }).length;
    var who = mySlot() ? (mySlot() === "owner" ? "propriétaire" : "relecteur·rice") : "rôle non choisi";
    var txt = all.length + " fichiers à juger sur cette page (" + who + ") · décidés : " + done + " · reste : " + rest.length +
      (unpl ? " (dont " + unpl + " avec une décision enregistrée sans écoute)" : "") +
      " · temps restant estimé : " + hm(rest.length * D.secondsPerDecision) + " à 51 s par décision (mesuré), " + hm(rest.length * D.secondsPerDecisionAlt) +
      " à 29 s ; son seul : " + hm(aud) + " (une écoute), " + hm(aud * D.playsPerFile) + " (1,44 écoute)";
    if (PAGE === "pilote") txt += " · pilote : " + D.pilotTotals.lessons + " leçons, " + D.pilotTotals.files + " fichiers, déjà acceptés avec écoute : " + D.pilotTotals.heardAccepted;
    var p = document.getElementById("progress"); p.textContent = txt; p.setAttribute("data-rest", String(rest.length));
  }

  // ---------------------------------------------------------------- export / import
  function exportDoc() {
    var files = [];
    function push(sha, sl, r, orphan) {
      var f = FILES[sha] || {};
      files.push({ sha256: sha, ref: f.ref || null, refs: f.refs || [], decision: r.decision, decidedBy: { listener: r.listener, role: r.role }, stampedAtDecision: true,
        roleSlot: sl, device: r.device || "", updatedAt: r.at, page: r.page, pageBuild: r.build, plays: r.plays, completions: r.completions,
        listenedS: r.listenedS, duration: r.duration, coverage: r.coverage, listenedToEnd: !!r.playedToEnd, comment: r.comment || "", history: r.history || [], orphaned: !!orphan });
    }
    Object.keys(state.decisions).forEach(function (sha) { ["owner", "reviewer"].forEach(function (sl) { if (state.decisions[sha][sl]) push(sha, sl, state.decisions[sha][sl], false); }); });
    Object.keys(state.orphans.decisions).forEach(function (sha) { ["owner", "reviewer"].forEach(function (sl) { if (state.orphans.decisions[sha][sl]) push(sha, sl, state.orphans.decisions[sha][sl], true); }); });
    return { schema: SCHEMA, pageBuild: D.build, builds: state.builds, manifestSha256: D.manifestSha256, exportedAt: new Date().toISOString(),
      listener: state.listener, role: state.role, device: state.device,
      notice: "Décisions d’écoute humaines par fichier (sha256), chacune avec la couverture d’écoute mesurée dans la page (coverage >= 0,95 requis). Ne valent pour aucun autre fichier. Ni validation pédagogique ni autorisation de publication.",
      files: files, choices: state.choices, orphanedChoices: state.orphans.choices, listen: state.listen };
  }
  function exportJson() {
    var out = exportDoc();
    var a = el("a", { href: URL.createObjectURL(new Blob([JSON.stringify(out, null, 1)], { type: "application/json" })), download: "teka-ecoute-09a-" + D.build + "-" + out.exportedAt.replace(/[:.]/g, "-") + ".json" });
    document.body.appendChild(a); a.click(); a.remove();
  }
  function importDoc(d) {
    var applied = 0, kept = 0, ignored = 0, unpl = 0;
    if (d.schema === SCHEMA) {
      (d.files || []).forEach(function (f) {
        var sl = f.roleSlot || slot((f.decidedBy || {}).role);
        if (!sl || !f.decision) { ignored++; return; }
        var r = { decision: f.decision, listener: (f.decidedBy || {}).listener, role: (f.decidedBy || {}).role, device: f.device, at: f.updatedAt, page: f.page, build: f.pageBuild,
          plays: f.plays, completions: f.completions, listenedS: f.listenedS, duration: f.duration, coverage: f.coverage, playedToEnd: f.listenedToEnd, comment: f.comment, history: f.history || [] };
        var bucket = FILES[f.sha256] ? state.decisions : state.orphans.decisions;
        var d0 = bucket[f.sha256] = bucket[f.sha256] || {};
        if (d0[sl] && d0[sl].at && (!r.at || r.at <= d0[sl].at)) { kept++; return; }   // never overwrite a newer record
        d0[sl] = r; applied++;
      });
      Object.keys(d.choices || {}).forEach(function (k) {
        Object.keys(d.choices[k]).forEach(function (sl) {
          var b = CHOICES[k] ? state.choices : state.orphans.choices, c = b[k] = b[k] || {}, r = d.choices[k][sl];
          if (c[sl] && c[sl].at >= r.at) { kept++; return; } c[sl] = r; applied++;
        });
      });
      ["owner", "reviewer"].forEach(function (sl) {
        var src = (d.listen || {})[sl] || {};
        Object.keys(src).forEach(function (sha) { var cur = state.listen[sl][sha]; if (!cur || (src[sha].coverage || 0) > (cur.coverage || 0)) state.listen[sl][sha] = src[sha]; });
      });
    } else if (d.schema === S083) {
      // the 08.3 export: decisions WITHOUT recorded playback are shown as « sans écoute — à écouter » (never counted);
      // decisions with playback were already taken into account when this page was built (exact bytes only)
      (d.files || []).forEach(function (f) {
        if (!f.decision) return;
        if (!FILES[f.sha256]) { ignored++; return; }
        if ((f.plays || 0) + (f.passagePlays || 0) === 0) { state.unplayed083[f.sha256] = { decision: f.decision, at: f.updatedAt, listener: d.listener, role: d.role }; unpl++; }
      });
    } else { say("Schéma inconnu : " + d.schema + ". Rien n’a été importé."); return null; }
    save(); stopAll(null); render();
    var msg = "Import : " + applied + " décision(s) appliquée(s) ; " + kept + " décision(s) locale(s) plus récente(s) conservée(s) ; " + ignored + " ignorée(s)" + (unpl ? " ; " + unpl + " décision(s) 08.3 sans écoute marquée(s) « à écouter »" : "") + ".";
    say(msg);
    return { applied: applied, kept: kept, ignored: ignored, unplayed: unpl };
  }
  function importJson(file) {
    var r = new FileReader();
    r.onload = function () { var d; try { d = JSON.parse(r.result); } catch (e) { say("Fichier illisible (JSON invalide)."); return; } importDoc(d); };
    r.readAsText(file);
  }

  // ---------------------------------------------------------------- wiring
  ["listener", "role", "device"].forEach(function (k) {
    var n = document.getElementById(k); n.value = state[k] || "";
    n.addEventListener("change", function () { state[k] = n.value; save(); render(); });
    if (k === "listener") n.addEventListener("input", function () { state.listener = n.value; save(); });
  });
  var aa = document.getElementById("auto-advance"); aa.checked = state.autoAdvance !== false;
  aa.addEventListener("change", function () { state.autoAdvance = aa.checked; save(); });
  document.getElementById("next-pending").addEventListener("click", function () { goNextPending(current ? current.getAttribute("data-sha") : null); });
  document.getElementById("continuous").addEventListener("click", function () { setContinuous(!continuous); });
  document.getElementById("export-json").addEventListener("click", exportJson);
  document.getElementById("import-json").addEventListener("change", function (e) { if (e.target.files[0]) importJson(e.target.files[0]); e.target.value = ""; });
  document.getElementById("notice").textContent = D.notice;
  document.getElementById("build").textContent = D.build;
  document.getElementById("man-sha").textContent = (D.manifestSha256 || "").slice(0, 16);
  save(); render();
  T.api = { current: function () { return current && current.getAttribute("data-sha"); }, rows: function () { return rows.map(function (r) { return r.sha256; }); },
    focus: function (sha) { var c = cardOf(sha); setCurrent(c, true); return !!c; }, state: function () { return JSON.parse(JSON.stringify(state)); },
    exportDoc: exportDoc, importDoc: importDoc, pending: pending, key: KEY, build: D.build };
})();
