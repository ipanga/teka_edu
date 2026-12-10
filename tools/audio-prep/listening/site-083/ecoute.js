/* Teka 08.3 risk-based listening pages (ecoute.html, comparaison.html, references.html). Static and local: answers
   stay in localStorage keyed by the page build until exported; every decision is keyed by the file's immutable sha256.
   A file already decided (same sha256, earlier export or import) is shown read-only and is never asked again unless the
   listener presses « Redemander ce fichier ». No request leaves this local server. A category is not a verdict; a
   sample never proves that every recording is correct; the sampling plan is a proposal. */
(function () {
  "use strict";
  var D = window.ECOUTE_083;
  var PAGE = document.body.getAttribute("data-page");
  var KEY = "teka-ecoute-083-" + D.build;
  var SCHEMA = "teka-v2-listening-083-decisions/1";
  var OLDER = { "teka-v2-listening-082-decisions/1": "08.2", "teka-v2-listening-08-decisions/1": "08",
    "teka-v2-listening-07d1-decisions/1": "07-D.1", "teka-v2-listening-07d-decisions/1": "07-D",
    "teka-v2-listening-07c-decisions/1": "07-C", "teka-v2-listening-07b1-decisions/1": "07-B.1",
    "teka-v2-listening-07b-decisions/1": "07-B" };
  var DECISIONS = [["accepter", "Accepter", "a"], ["refuser", "Refuser", "r"], ["a_regenerer", "À regénérer", "g"], ["incertain", "Incertain", "i"]];
  var PRE_LABEL = { incertain: "Incertain", correct: "Correct", a_corriger: "À corriger", accepter: "Accepté", refuser: "Refusé", a_regenerer: "À regénérer", preferred: "Préféré" };
  var MONTH = { september: "septembre", october: "octobre", november: "novembre", december: "décembre", january: "janvier" };
  var PAD = 0.3, CHUNK = 40, PLAYS = 1.44;
  var FILES = {};
  Object.keys(D.files).forEach(function (k) { FILES[k] = D.files[k]; });
  Object.keys(D.speech || {}).forEach(function (k) {
    (D.speech[k].rows || []).forEach(function (r) {
      if (!FILES[r.sha256]) FILES[r.sha256] = { sha256: r.sha256, src: r.src, ref: r.ref, refs: [r.ref], kind: "parole", qaStatus: r.autoStatus || null, text: r.text, grade: r.grade || "", month: "", date: "", category: "", group: "", reasons: [], spans: [], plus: [], preDecisions: r.preDecisions || [], durationS: null };
      if (r.original && !FILES[r.original.sha256]) FILES[r.original.sha256] = { sha256: r.original.sha256, src: r.original.src, ref: r.original.ref, refs: [r.original.ref], kind: "original", text: r.original.text, grade: r.grade || "", month: "", date: "", category: "", group: "", reasons: [], spans: [], plus: [], preDecisions: r.original.preDecisions || [], durationS: null };
    });
  });
  if (D.samplePreview) {
    var top = document.querySelector("header.top");
    var bn = document.createElement("p");
    bn.className = "banner banner--warn"; bn.id = "preview-banner";
    bn.textContent = "Tirage d’APERÇU : les fichiers « échantillon » de cette page viennent d’un tirage public non définitif (phrase « apercu-non-definitif »). Ce n’est PAS l’échantillon : il ne compte jamais pour l’acceptation. Le tirage définitif n’aura lieu qu’après votre accord sur le plan, avec une phrase que vous seul choisirez.";
    if (top) top.insertBefore(bn, top.firstChild);
  }
  var state = load();
  var audios = {};
  var uid = 0, rows = [], shown = 0, current = null, continuous = false;
  window.__ecoute083 = { passages: [], plays: [], audios: audios };

  function load() { try { var s = JSON.parse(localStorage.getItem(KEY)); if (s && s.files) return s; } catch (e) { /* fresh */ } return fresh(); }
  function fresh() { return { listener: "", role: "", device: "", files: {}, imported: {}, autoAdvance: true }; }
  function save() { localStorage.setItem(KEY, JSON.stringify(state)); progress(); }
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") n.textContent = attrs[k]; else if (k === "class") n.className = attrs[k]; else n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }
  function fs(sha) {
    if (!state.files[sha]) state.files[sha] = { decision: null, comment: "", plays: 0, passagePlays: 0, updatedAt: null, askedAgain: false };
    return state.files[sha];
  }
  function sec(x) { return Number(x).toFixed(2).replace(".", ","); }
  function pres(sha) { return ((FILES[sha] || {}).preDecisions || []).concat(state.imported[sha] || []); }
  function askable(sha) { return pres(sha).length === 0 || !!(state.files[sha] && state.files[sha].askedAgain); }
  function pending(sha) { return askable(sha) && !(state.files[sha] && state.files[sha].decision); }

  // ---------- audio: fetched once as a blob on first play (WebKit-safe seeking)
  function rec(f) { return audios[f.sha256] = audios[f.sha256] || { a: null, hooks: [], stopAt: null, ready: null, sha256: f.sha256, src: f.src }; }
  function stopAll(except) { Object.keys(audios).forEach(function (k) { var r = audios[k]; if (r.a && r.a !== except) { r.stopAt = null; r.a.pause(); } }); }
  function ready(r) {
    if (!r.a) { r.a = new Audio(); r.a.preload = "none"; r.hooks.forEach(function (h) { h(r.a); }); }
    if (!r.ready) {
      r.ready = fetch(r.src).then(function (x) { if (!x.ok) throw new Error("HTTP " + x.status); return x.blob(); }).then(function (b) {
        return new Promise(function (res, rej) {
          r.a.addEventListener("loadedmetadata", function () { res(r.a); }, { once: true });
          r.a.addEventListener("error", function () { rej(new Error("audio illisible")); }, { once: true });
          r.a.preload = "auto"; r.a.src = URL.createObjectURL(b); r.a.load();
        });
      });
      r.ready.catch(function () { r.ready = null; });
    }
    return r.ready;
  }
  setInterval(function () {
    Object.keys(audios).forEach(function (k) {
      var r = audios[k], a = r.a;
      if (a && r.stopAt !== null && !a.paused && a.currentTime >= r.stopAt) {
        a.pause();
        var P = window.__ecoute083.passages, last = P[P.length - 1];
        if (last && last.sha256 === r.sha256 && last.pausedAt === null) last.pausedAt = a.currentTime;
        r.stopAt = null;
      }
    });
  }, 20);
  function failMsg(btn, e) {
    var s = btn.parentNode.querySelector(".play-error");
    if (!s) { s = el("span", { class: "status play-error", role: "status" }); btn.parentNode.appendChild(s); }
    s.textContent = "Lecture impossible (" + (e && e.message || e) + "). Appuyez à nouveau.";
  }
  function playFull(f, btn) {
    var r = rec(f);
    return ready(r).then(function (a) {
      if (!a.paused && r.stopAt === null) { a.pause(); return; }
      stopAll(a); r.stopAt = null; if (a.ended || a.currentTime >= a.duration - 0.05) a.currentTime = 0;
      return a.play().then(function () { fs(f.sha256).plays++; window.__ecoute083.plays.push(f.sha256); save(); });
    }).catch(function (e) { if (btn) failMsg(btn, e); });
  }
  function fullPlayer(f, label, cls) {
    var b = el("button", { type: "button", class: "btn " + (cls || ""), "aria-pressed": "false", "data-play": "full", "data-psha": f.sha256, text: "▶ Écouter tout" });
    b.setAttribute("aria-label", "Écouter tout le fichier : " + label);
    var r = rec(f);
    r.hooks.push(function (a) {
      a.addEventListener("play", function () { if (r.stopAt === null) { b.textContent = "❚❚ Pause"; b.setAttribute("aria-pressed", "true"); } });
      a.addEventListener("pause", function () { b.textContent = "▶ Écouter tout"; b.setAttribute("aria-pressed", "false"); });
      a.addEventListener("ended", function () { if (continuous && current && current.getAttribute("data-sha") === f.sha256) continueNext(); });
    });
    b.addEventListener("click", function () { playFull(f, b); });
    return b;
  }
  function playPassage(f, t, btn) {
    var r = rec(f);
    return ready(r).then(function (a) {
      stopAll(a);
      var start = Math.max(0, t[0] - PAD), stop = Math.min(a.duration || Infinity, t[1] + PAD);
      var log = { sha256: f.sha256, start: start, stop: stop, seekedTo: null, pausedAt: null };
      window.__ecoute083.passages.push(log);
      a.pause(); r.stopAt = stop;
      a.addEventListener("seeked", function () { log.seekedTo = a.currentTime; }, { once: true });
      a.currentTime = start;
      return a.play().then(function () { fs(f.sha256).passagePlays++; save(); });
    }).catch(function (e) { if (btn) failMsg(btn, e); });
  }
  function passageButton(f, s, i) {
    var b = el("button", { type: "button", class: "btn btn--quiet btn--small", "data-play": "passage", "data-n": String(i + 1),
      text: "▶ Passage " + (i + 1) + " (" + sec(s.t[0]) + "–" + sec(s.t[1]) + " s)" });
    b.setAttribute("aria-label", "Écouter le passage signalé " + (i + 1) + ", de " + sec(s.t[0]) + " à " + sec(s.t[1]) + " secondes : " + s.what);
    b.addEventListener("click", function () { playPassage(f, s.t, b); });
    return b;
  }

  // ---------- rendering
  function preBox(sha) {
    var p = pres(sha);
    if (!p.length) return null;
    var box = el("div", { class: "pre" });
    p.forEach(function (x, i) {
      box.appendChild(el("p", {}, [el("strong", { text: i === p.length - 1 ? "Déjà décidé (décision actuelle)" : "Déjà décidé (historique)" }),
        " (" + (x.from || "?") + ") : " + (x.decision ? (PRE_LABEL[x.decision] || x.decision) : "pas de décision") + (x.comment ? " — « " + x.comment + " »" : "")]));
    });
    return box;
  }
  function decisionBox(f) {
    var st = fs(f.sha256), n = ++uid;
    var box = el("fieldset", { class: "decide" }, [el("legend", { text: "Votre décision : ce fichier (octets exacts)" })]);
    var row = el("div", { class: "decision" });
    DECISIONS.forEach(function (d) {
      var inp = el("input", { type: "radio", name: "d" + n, value: d[0], "data-dsha": f.sha256 });
      if (st.decision === d[0]) inp.checked = true;
      inp.addEventListener("change", function () { decide(f.sha256, d[0], false); });
      row.appendChild(el("label", { class: "choice" }, [inp, d[1] + " (" + d[2].toUpperCase() + ")"]));
    });
    box.appendChild(row);
    return box;
  }
  function commentBox(f) {
    var n = ++uid, ta = el("textarea", { id: "c" + n, "data-csha": f.sha256, rows: "2" });
    ta.value = fs(f.sha256).comment || "";
    ta.addEventListener("input", function () {
      var s = fs(f.sha256); s.comment = ta.value; s.updatedAt = new Date().toISOString(); save();
      document.querySelectorAll('textarea[data-csha="' + f.sha256 + '"]').forEach(function (o) { if (o !== ta) o.value = ta.value; });
    });
    return el("div", {}, [el("label", { class: "comment", for: "c" + n, text: "Commentaire (ce fichier)" }), ta]);
  }
  function fileBlock(f, title, judge) {
    var box = el("div", { class: "qa-file qa-file--" + (judge ? "corrige" : "original"), "data-sha": f.sha256 });
    box.appendChild(el("div", { class: "badges" }, [el("span", { class: "label", text: title })]));
    box.appendChild(el("div", { class: "controls" }, [fullPlayer(f, (f.ref || "") + " — " + title, judge ? "" : "btn--quiet")]));
    if (judge && f.spans && f.spans.length) {
      var ul = el("ul", { class: "spans", "aria-label": "Passages signalés par la vérification automatique" });
      f.spans.forEach(function (s, i) { ul.appendChild(el("li", {}, [passageButton(f, s, i), " " + s.what + (s.detail ? " — " + s.detail : "")])); });
      box.appendChild(ul);
    }
    box.appendChild(el("p", { class: "sha", text: "sha256 " + f.sha256 }));
    if (!judge) { var pb = preBox(f.sha256); if (pb) box.appendChild(pb); box.appendChild(el("p", { class: "readonly", text: "Version de comparaison : elle n’est pas à juger ici." })); return box; }
    var pre = preBox(f.sha256);
    if (pre) box.appendChild(pre);
    if (askable(f.sha256)) {
      box.appendChild(decisionBox(f));
    } else {
      box.appendChild(el("p", { class: "readonly", text: "Fichier déjà jugé : il n’est pas redemandé." }));
      var again = el("button", { type: "button", class: "btn btn--quiet btn--small", text: "Redemander ce fichier" });
      again.addEventListener("click", function () { fs(f.sha256).askedAgain = true; save(); rerenderCard(f.sha256); });
      box.appendChild(again);
    }
    box.appendChild(commentBox(f));
    return box;
  }
  function where(f) {
    return el("p", { class: "where" }, [el("span", { class: "grade", text: f.grade || "?" }),
      " " + (f.date || "") + (f.role ? " · rôle " + f.role : "") + (f.lesson ? " · leçon " + f.lesson + (f.lessonTitle ? " (« " + f.lessonTitle + " »)" : "") : "") +
      (f.refs && f.refs.length ? " · réf. " + f.refs.join(", ") : "") + " · ",
      el("a", { href: D.previewApp, target: "_blank", rel: "noopener", text: "aperçu de l’application (port 4500)" })]);
  }
  function card(row) {
    var f = FILES[row.sha256];
    var art = el("article", { class: "item qa-card", "data-sha": f.sha256, tabindex: "-1", id: "f-" + f.sha256.slice(0, 16) });
    art.appendChild(el("h3", { class: "qa-id", text: (f.ref || f.sha256.slice(0, 12)) }));
    art.appendChild(el("p", { class: "why", text: row.why || "" }));
    var tags = el("div", { class: "tags" });
    if (f.category) tags.appendChild(el("span", { class: "tag tag--" + f.category, text: D.categoryLabels[f.category] }));
    if (f.group && D.groupLabels[f.group]) tags.appendChild(el("span", { class: "tag", text: f.group + " : " + D.groupLabels[f.group] }));
    if (f.month) tags.appendChild(el("span", { class: "tag", text: MONTH[f.month] || f.month }));
    if (f.kind === "regen_bound") tags.appendChild(el("span", { class: "tag", text: "version régénérée (jamais écoutée)" }));
    if (f.kind === "adopted") tags.appendChild(el("span", { class: "tag", text: "version adoptée : octets acceptés par vous, identiques" }));
    if (row.stage || row.pilotStage) tags.appendChild(el("span", { class: "tag tag--preview", "data-preview": D.samplePreview ? "1" : "0", text: D.samplePreview ? "tirage d’APERÇU (non définitif)" : "tirage définitif" }));
    art.appendChild(tags);
    if (f.date || f.lesson) art.appendChild(where(f));
    if (f.reasons && f.reasons.length) art.appendChild(el("p", { class: "reasons", text: "Raisons (classement " + (D.classifier || "") + ") : " + f.reasons.join(" · ") }));
    if (row.note) art.appendChild(el("p", { class: "note", text: row.note }));
    art.appendChild(el("p", { class: "text" }, ["Texte attendu : ", el("q", { text: f.text || "" })]));
    var orig = row.original || f.original;
    var cmp = el("div", { class: "qa-cmp" + (orig ? " qa-cmp--two" : "") });
    if (orig && FILES[orig]) cmp.appendChild(fileBlock(FILES[orig], row.beforeLabel || "Avant (version remplacée)", false));
    cmp.appendChild(fileBlock(f, row.afterLabel || (orig ? "Après (à juger)" : "Fichier à juger"), true));
    art.appendChild(cmp);
    art.addEventListener("focusin", function () { setCurrent(art, false); });
    art.addEventListener("click", function () { setCurrent(art, false); });
    if (pending(f.sha256)) art.classList.add("pending");
    return art;
  }
  function rerenderCard(sha) {
    document.querySelectorAll('.qa-card[data-sha="' + sha + '"]').forEach(function (old) {
      var row = rows.filter(function (r) { return r.sha256 === sha; })[0] || { sha256: sha };
      var n = card(row);
      old.parentNode.replaceChild(n, old);
      if (current === old) setCurrent(n, true);
    });
  }

  // ---------- rows per page
  function fillRules() {
    var sel = document.getElementById("f-rule");
    if (!sel) return;
    var seen = {};
    D.queue.forEach(function (q) {
      var f = FILES[q.sha256];
      if (f.group && !/-FULL$/.test(f.group)) seen["g:" + f.group] = f.group + " — " + (D.groupLabels[f.group] || "");
      (f.reasons || []).forEach(function (r) { if (/^[BCD]\./.test(r)) seen["r:" + r] = "règle " + r; });
    });
    Object.keys(seen).sort().forEach(function (k) { sel.appendChild(el("option", { value: k, text: seen[k] })); });
  }
  function filtered() {
    var v = function (id) { var n = document.getElementById(id); return n ? n.value : ""; };
    var q = v("f-queue") || "pilote", g = v("f-grade"), m = v("f-month"), c = v("f-cat"), r = v("f-rule");
    var dec = document.getElementById("f-decided"), showDecided = dec && dec.checked;
    return D.queue.filter(function (row) {
      var f = FILES[row.sha256];
      if (q === "pilote-seul" && !f.pilot) return false;
      if (g && f.grade !== g) return false;
      if (m && f.month !== m) return false;
      if (c && f.category !== c) return false;
      if (r && r.slice(0, 2) === "g:" && f.group !== r.slice(2)) return false;
      if (r && r.slice(0, 2) === "r:" && (f.reasons || []).indexOf(r.slice(2)) < 0) return false;
      if (!showDecided && !askable(row.sha256)) return false;
      return true;
    }).sort(function (a, b) {
      if (q === "tout") { var pa = a.priority > 3 ? a.priority : a.priority + 3, pb = b.priority > 3 ? b.priority : b.priority + 3; return pa - pb; }
      return 0;
    });
  }
  function sp(r) { return { sha256: r.sha256, original: r.original ? r.original.sha256 : null, why: r.why, note: r.note, beforeLabel: r.beforeLabel, afterLabel: r.afterLabel }; }
  function pageRows() {
    if (PAGE === "ecoute") return [{ key: "file", title: "File d’écoute", intro: "Fichiers dans l’ordre de priorité, selon les filtres.", rows: filtered() }];
    if (PAGE === "comparaison") {
      var c5 = D.speech.compare5 || { status: "en préparation", rows: [] };
      return [{ key: "compare5", title: "Les cinq paires COMPARE", intro: "Vous aviez accepté l’original, où « plus » est dit [ply] ; choix éditorial TEKA [plys] (les deux formes sont admises). Pour chaque nouvelle version : accepter = la garder pour ce média ; refuser = garder l’original. Une décision ne vaut que pour ces octets.", status: c5.status, notice: c5.notice, rows: c5.rows.map(sp) },
        { key: "regen", title: "Versions régénérées liées aux leçons", intro: "Chaque version régénérée à côté de la version qu’elle remplacerait. Aucune n’a été écoutée.", rows: D.pairs }];
    }
    var p = D.speech.plyy || { status: "en préparation", rows: [] }, nm = D.speech.names || { status: "en préparation", rows: [] };
    return [{ key: "plyy", title: "« plus » [plyː] : jeu de validation, jamais entendu par vous", intro: "Forme [plyː] (voyelle allongée) : vous ne l’avez jamais entendue. Les trois rendus « __plySEC » que vous avez acceptés demandaient [plˌy] (accent secondaire), pas [plyː] : ce sont deux formes différentes. Le s doit être muet et la voyelle naturelle.", status: p.status, notice: p.notice, rows: p.rows.map(sp) },
      { key: "names", title: "Prénoms récurrents : écoute de référence", intro: "Une prononciation de référence par prénom ; l’acceptation ne vaut que pour ces octets exacts (sha256).", status: nm.status, notice: nm.notice, rows: nm.rows.map(sp) }];
  }
  function render() {
    var main = document.getElementById("sections"), toc = document.getElementById("toc");
    main.textContent = ""; toc.textContent = ""; current = null;
    rows = [];
    pageRows().forEach(function (s) {
      var secEl = el("section", { id: "s-" + s.key, "aria-labelledby": "t-" + s.key }, [
        el("h2", { id: "t-" + s.key, class: "section-title", text: s.title + " (" + s.rows.length + ")" }), el("p", { class: "sec-intro", text: s.intro })]);
      if (s.notice) secEl.appendChild(el("p", { class: "status sec-notice", text: s.notice }));
      if (s.status === "en préparation") secEl.appendChild(el("p", { class: "status empty-sec", "data-prep": s.key, text: "En préparation : ce jeu de fichiers n’est pas encore arrivé. Rien n’est à écouter ici pour l’instant." }));
      else if (!s.rows.length) secEl.appendChild(el("p", { class: "status empty-sec", text: "Aucune fiche pour ces filtres." }));
      s.rows.forEach(function (r) { rows.push(r); });
      secEl.appendChild(el("div", { class: "cards", "data-sec": s.key }));
      main.appendChild(secEl);
      toc.appendChild(el("a", { href: "#s-" + s.key, text: s.title + " (" + s.rows.length + ")" }));
    });
    shown = 0;
    renderMore(PAGE === "ecoute" ? CHUNK : rows.length);
    progress();
  }
  function renderMore(n) {
    var stop = Math.min(rows.length, shown + n);
    var secs = pageRows().map(function (s) { return [s.key, s.rows.length]; });
    for (var i = shown; i < stop; i++) {
      var acc = 0, key = secs[0][0];
      for (var j = 0; j < secs.length; j++) { if (i < acc + secs[j][1]) { key = secs[j][0]; break; } acc += secs[j][1]; }
      document.querySelector('.cards[data-sec="' + key + '"]').appendChild(card(rows[i]));
    }
    shown = stop;
    var more = document.getElementById("more");
    if (more) more.remove();
    if (shown < rows.length) {
      var b = el("button", { type: "button", id: "more", class: "btn btn--quiet more", text: "Afficher " + Math.min(CHUNK, rows.length - shown) + " fiches de plus (" + (rows.length - shown) + " restantes)" });
      b.addEventListener("click", function () { renderMore(CHUNK); });
      document.getElementById("sections").appendChild(b);
    }
  }

  // ---------- navigation, decisions, continuous playback
  function cards() { return Array.prototype.slice.call(document.querySelectorAll(".qa-card")); }
  function setCurrent(art, scroll) {
    if (current === art) return;
    if (current) current.classList.remove("current");
    current = art;
    if (art) { art.classList.add("current"); if (scroll) { art.scrollIntoView({ block: "start" }); art.focus({ preventScroll: true }); } }
  }
  function indexOfSha(sha) { for (var i = 0; i < rows.length; i++) if (rows[i].sha256 === sha) return i; return -1; }
  function goNextPending(fromSha) {
    var start = fromSha ? indexOfSha(fromSha) + 1 : 0;
    for (var i = start; i < rows.length; i++) {
      if (pending(rows[i].sha256)) {
        if (i >= shown) renderMore(i - shown + CHUNK);
        var art = document.querySelector('.qa-card[data-sha="' + rows[i].sha256 + '"]');
        setCurrent(art, true);
        return art;
      }
    }
    document.getElementById("progress").textContent += " · Plus aucun fichier en attente après celui-ci.";
    return null;
  }
  function goPrev() {
    var cs = cards(), i = cs.indexOf(current);
    if (i > 0) setCurrent(cs[i - 1], true);
  }
  function ownDecisions() { return Object.keys(state.files).filter(function (k) { return state.files[k].decision; }).length; }
  function decide(sha, value, fromKey) {
    if (!askable(sha)) return;
    // review #4 MINOR-3: every decision is stamped with the listener and role at the moment it is made
    if (!state.listener || !state.role) {
      document.getElementById("import-status").textContent = "Indiquez d’abord votre nom et votre rôle : chaque décision porte le nom et le rôle de la personne qui l’a prise.";
      return;
    }
    var s = fs(sha); s.decision = value; s.updatedAt = new Date().toISOString(); s.by = { listener: state.listener, role: state.role }; save();
    document.querySelectorAll('input[data-dsha="' + sha + '"]').forEach(function (o) { o.checked = o.value === value; });
    document.querySelectorAll('.qa-card[data-sha="' + sha + '"]').forEach(function (c) { c.classList.remove("pending"); });
    if (state.autoAdvance && PAGE === "ecoute") {
      var nxt = goNextPending(sha);
      if (continuous && nxt) playCurrent();
    }
  }
  function currentFile() { return current ? FILES[current.getAttribute("data-sha")] : null; }
  function playCurrent() { var f = currentFile(); if (f) playFull(f, current.querySelector('[data-play="full"]')); }
  function continueNext() {
    var f = currentFile();
    var nxt = goNextPending(f ? f.sha256 : null);
    if (nxt) playCurrent(); else setContinuous(false);
  }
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
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var t = e.target, tag = t && t.tagName;
    if (tag === "TEXTAREA" || tag === "SELECT" || (tag === "INPUT" && t.type === "text")) return;
    var k = e.key.toLowerCase();
    if (tag === "BUTTON" && (k === " " || k === "enter")) return;
    if (k === "n" || k === "j") { e.preventDefault(); goNextPending(current ? current.getAttribute("data-sha") : null); return; }
    if (k === "k") { e.preventDefault(); goPrev(); return; }
    if (k === "l") { e.preventDefault(); setContinuous(!continuous); return; }
    if (!current) { if (["a", "r", "g", "i", " ", "p", "b"].indexOf(k) >= 0 || /^[1-9]$/.test(k)) { var c0 = goNextPending(null); if (!c0) return; } else return; }
    var f = currentFile();
    var d = DECISIONS.filter(function (x) { return x[2] === k; })[0];
    if (d) { e.preventDefault(); decide(f.sha256, d[0], true); return; }
    if (k === " ") { e.preventDefault(); playCurrent(); return; }
    if (k === "p" || /^[1-9]$/.test(k)) {
      var n = k === "p" ? 0 : parseInt(k, 10) - 1;
      if (f.spans && f.spans[n]) { e.preventDefault(); playPassage(f, f.spans[n].t, null); }
      return;
    }
    if (k === "b") { var o = current.querySelector(".qa-file--original"); if (o) { e.preventDefault(); playFull(FILES[o.getAttribute("data-sha")], null); } }
  });

  // ---------- progress / estimates
  function hm(s) { var m = Math.round(s / 60); return m < 60 ? m + " min" : Math.floor(m / 60) + " h " + ("0" + (m % 60)).slice(-2); }
  function progress() {
    var all = PAGE === "ecoute" ? D.queue.map(function (q) { return q.sha256; }) : rows.map(function (r) { return r.sha256; });
    var uniq = {}; all.forEach(function (s) { uniq[s] = 1; });
    var ask = Object.keys(uniq).filter(askable);
    var done = ask.filter(function (s) { return state.files[s] && state.files[s].decision; });
    var rest = ask.filter(pending);
    var audio = rest.reduce(function (a, s) { return a + ((FILES[s] || {}).durationS || 0); }, 0) * PLAYS;
    var pil = D.queue.filter(function (q) { return FILES[q.sha256].pilot && q.priority <= 3 && pending(q.sha256); }).length;
    var txt = ask.length + " fichiers à juger sur cette page (déjà jugés non comptés) · décidés : " + done.length + " · reste : " + rest.length +
      " · temps restant estimé : " + hm(rest.length * D.secondsPerDecision) + " à 51 s par décision (mesuré, export 08), " +
      hm(rest.length * D.secondsPerDecisionAlt) + " à 29 s (mesuré, export 08.2) ; son seul : " + hm(audio);
    if (PAGE === "ecoute") txt += " · pilote restant : " + pil + " fichiers (" + hm(pil * D.secondsPerDecision) + " à 51 s)";
    document.getElementById("progress").textContent = txt;
  }

  // ---------- export / import
  function exportJson() {
    var list = {};
    (PAGE === "ecoute" ? D.queue : rows).forEach(function (q) { list[q.sha256] = q; });
    Object.keys(state.files).forEach(function (s) { if (FILES[s]) list[s] = list[s] || { sha256: s }; });
    var files = Object.keys(list).map(function (sha) {
      var f = FILES[sha], st = fs(sha), q = list[sha];
      return { sha256: sha, ref: f.ref, refs: f.refs, kind: f.kind, category: f.category, group: f.group, autoStatus: f.qaStatus || null,
        priority: q.priority || null, sampleStage: q.stage || null, pilotSampleStage: q.pilotStage || null,
        decision: st.decision, decidedBy: st.decision ? (st.by || null) : null, stampedAtDecision: st.decision ? !!st.by : null, comment: st.comment, plays: st.plays, passagePlays: st.passagePlays, updatedAt: st.updatedAt,
        preDecisions: pres(sha), askedAgain: !!st.askedAgain,
        // decisions imported from OTHER listeners / earlier pages: exported apart, with their original attribution
        importedDecisions: (state.imported[sha] || []).map(function (x) { return { listener: x.listener || "?", role: x.role || "", decision: x.decision, comment: x.comment || "", at: x.at || null, source: x.source || x.from || "?" }; }) };
    });
    var out = { schema: SCHEMA, page: PAGE, pageBuild: D.build, populationSha256: D.populationSha256, framesSha256: D.framesSha256,
      sampleDraw: D.sampleDraw, samplePreview: !!D.samplePreview,
      classifier: D.classifier, exportedAt: new Date().toISOString(), listener: state.listener, role: state.role, device: state.device,
      notice: "Décisions d’écoute humaines, par fichier (sha256). Ne s’appliquent à aucun autre fichier. Ni validation pédagogique ni autorisation de publication. Les catégories de risque et statuts automatiques ne sont pas des décisions humaines ; le plan par échantillons est une proposition non approuvée.",
      files: files };
    var a = el("a", { href: URL.createObjectURL(new Blob([JSON.stringify(out, null, 1)], { type: "application/json" })),
      download: "teka-ecoute-083-" + PAGE + "-" + D.build + "-" + out.exportedAt.replace(/[:.]/g, "-") + ".json" });
    document.body.appendChild(a); a.click(); a.remove();
  }
  function importJson(file) {
    var r = new FileReader();
    r.onload = function () {
      var msg = document.getElementById("import-status"), d;
      try { d = JSON.parse(r.result); } catch (e) { msg.textContent = "Fichier illisible (JSON invalide)."; return; }
      var applied = 0, ignored = 0, dup = 0, keptNewer = 0, list = [];
      (d.items || []).forEach(function (it) { list = list.concat(it.samples || []); });
      list = list.concat(d.files || []);
      function keepImported(sha, x) {
        if (pres(sha).some(function (p) { return p.decision === x.decision && (p.at || null) === (x.at || null) && (p.listener || "") === (x.listener || ""); })) { dup++; return; }
        (state.imported[sha] = state.imported[sha] || []).push(x); applied++;
      }
      if (d.schema === SCHEMA) {
        // review #3 MAJOR-B: an export by ANOTHER listener (name or role differ) is never re-attributed to the current
        // listener: it is kept apart with its original listener / role and exported apart (importedDecisions).
        var own;
        if (state.listener) own = state.listener === (d.listener || "") && (state.role || "") === (d.role || "");
        else if (ownDecisions()) own = false;
        else own = window.confirm("Cet export a été fait par « " + (d.listener || "?") + " » (rôle « " + (d.role || "?") + " »). Est-ce vous ?\n\nOK = c’est moi (vos décisions sont restaurées) ; Annuler = quelqu’un d’autre (ses décisions restent à son nom, à part).");
        if (own && !state.listener) { state.listener = d.listener || ""; state.role = d.role || ""; state.device = d.device || "";
          ["listener", "role", "device"].forEach(function (k) { var n = document.getElementById(k); if (n) n.value = state[k]; }); }
        var src = "08.3 " + (d.pageBuild || "?") + " " + (d.exportedAt || "?");
        list.forEach(function (f) {
          if (!FILES[f.sha256]) { ignored++; return; }
          (f.importedDecisions || []).forEach(function (x) { if (x.decision) keepImported(f.sha256, { from: "import (" + (x.listener || "?") + ", " + (x.role || "?") + ")", listener: x.listener || "?", role: x.role || "", decision: x.decision, comment: x.comment || "", at: x.at || null, source: x.source || "?" }); });
          if (!(f.decision || f.comment)) return;
          if (own) {
            var st = fs(f.sha256);
            // review #5 N3: never overwrite a newer local decision with an older export
            if (st.decision && st.updatedAt && (!f.updatedAt || f.updatedAt <= st.updatedAt)) { keptNewer++; return; }   // review #7 N-e: equal -> keep local
            st.decision = f.decision; st.comment = f.comment || ""; st.updatedAt = f.updatedAt; st.askedAgain = !!f.askedAgain;
            // review #5 N2: a stamp is never synthesised; an unstamped decision stays unstamped
            st.by = (f.decidedBy && f.stampedAtDecision === true) ? f.decidedBy : null; applied++; }   // review #7 m1
          else if (f.decision) keepImported(f.sha256, { from: "import 08.3 (" + (d.listener || "?") + ", " + (d.role || "?") + ")", listener: d.listener || "?", role: d.role || "", decision: f.decision, comment: f.comment || "", at: f.updatedAt || null, source: src });
        });
      } else if (OLDER[d.schema]) {
        var from = "import " + OLDER[d.schema] + " (" + (d.listener || "?") + ")";
        list.forEach(function (f) {
          if (!FILES[f.sha256]) { ignored++; return; }
          if (!f.decision) return;
          if (pres(f.sha256).some(function (p) { return p.decision === f.decision && (p.at || null) === (f.updatedAt || null); })) { dup++; return; }
          (state.imported[f.sha256] = state.imported[f.sha256] || []).push({ from: from, listener: d.listener || "?", role: d.role || "", decision: f.decision, comment: f.comment || "", at: f.updatedAt || null, source: d.schema + " " + (d.exportedAt || "") });
          applied++;
        });
      } else { msg.textContent = "Schéma inconnu : " + d.schema + ". Rien n’a été importé."; return; }
      save();
      msg.textContent = "Import : " + applied + " décision(s) appliquée(s) à des fichiers identiques ; " + dup + " déjà connue(s) ; " +
        ignored + " ignorée(s) car le fichier (SHA-256) n’est pas dans cette page." +
        (keptNewer ? " Attention : " + keptNewer + " décision(s) de cette page conservée(s), plus récente(s) ou de même date (l’export importé ne les remplace pas)." : "");
      stopAll(null); render();
    };
    r.readAsText(file);
  }

  ["listener", "role", "device"].forEach(function (k) {
    var n = document.getElementById(k);
    n.value = state[k] || "";
    ["input", "change"].forEach(function (ev) { n.addEventListener(ev, function () {
      // review #4 MINOR-3: once decisions exist under a name and role, that identity cannot be changed on this page
      if ((k === "listener" || k === "role") && state[k] && ownDecisions() && n.value !== state[k]) {
        n.value = state[k];
        document.getElementById("import-status").textContent = "Changement refusé : " + ownDecisions() + " décision(s) ont déjà été prises sous le nom « " + state.listener + " » (rôle « " + state.role + " »). Exportez-les ; une autre personne utilise une page vide.";
        return;
      }
      state[k] = n.value; save(); }); });
  });
  ["f-queue", "f-grade", "f-month", "f-cat", "f-rule", "f-decided"].forEach(function (id) {
    var n = document.getElementById(id);
    if (n) n.addEventListener("change", function () { stopAll(null); render(); });
  });
  var aa = document.getElementById("auto-advance");
  aa.checked = state.autoAdvance !== false;
  aa.addEventListener("change", function () { state.autoAdvance = aa.checked; save(); });
  document.getElementById("next-pending").addEventListener("click", function () { goNextPending(current ? current.getAttribute("data-sha") : null); });
  document.getElementById("continuous").addEventListener("click", function () { setContinuous(!continuous); });
  document.getElementById("export-json").addEventListener("click", exportJson);
  document.getElementById("import-json").addEventListener("change", function (e) { if (e.target.files[0]) importJson(e.target.files[0]); e.target.value = ""; });
  document.getElementById("reset").addEventListener("click", function () {
    if (confirm("Effacer toutes vos réponses de ce navigateur ?")) { state = fresh(); save(); location.reload(); }
  });
  document.getElementById("notice").textContent = D.notice + " Construction " + D.build + ".";
  document.getElementById("build").textContent = D.build;
  document.getElementById("pop-sha").textContent = (D.populationSha256 || "").slice(0, 16);
  document.getElementById("frames-sha").textContent = (D.framesSha256 || "").slice(0, 16);
  fillRules();
  render();
  window.__ecoute083.api = { goNextPending: goNextPending, current: function () { return current && current.getAttribute("data-sha"); }, rows: function () { return rows.map(function (r) { return r.sha256; }); } };
})();
