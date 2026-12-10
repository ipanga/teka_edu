/* Teka 08.2 focused review page (verification.html + comparaison.html). Static, local; answers in localStorage keyed by
   build until exported; decisions keyed by the file's immutable sha256. A file already decided by the owner (same
   sha256, any earlier export) is shown read-only with its decision and is never asked again. No network requests other
   than this same local server. A « PASS » or AUTO_PASS is never a human approval. */
(function () {
  "use strict";
  var D = window.VERIF_082;
  var PAGE = document.body.getAttribute("data-page");
  var KEY = "teka-verif-082-" + D.build;
  var SCHEMA = "teka-v2-listening-082-decisions/1";
  var OLDER = { "teka-v2-listening-08-decisions/1": "08", "teka-v2-listening-07d1-decisions/1": "07-D.1",
    "teka-v2-listening-07d-decisions/1": "07-D", "teka-v2-listening-07c-decisions/1": "07-C",
    "teka-v2-listening-07b1-decisions/1": "07-B.1", "teka-v2-listening-07b-decisions/1": "07-B" };
  var DECISIONS = [["accepter", "Accepter"], ["refuser", "Refuser"], ["a_regenerer", "À regénérer"]];
  var PRE_LABEL = { correct: "Correct", a_corriger: "À corriger", accepter: "Accepté", refuser: "Refusé", a_regenerer: "À regénérer" };
  var SECTIONS = [
    ["regen", "Candidats régénérés : avant / après", "File ciblée des nouveaux fichiers : échecs automatiques, « plus » incertain, « plus » devant voyelle (liaison), puis un exemple PASS par règle. Chaque candidat reste à écouter : un PASS n’est pas une validation."],
    ["incoherences", "Décisions à confirmer", "Vous avez accepté ces fichiers, mais l’outil y mesure une forme de « plus » que vous avez refusée ailleurs. Votre décision précédente est affichée ; dites dans le commentaire laquelle des deux est la bonne (le fichier n’est pas redemandé)."],
    ["plus_incertain", "« plus » : cas incertains", "L’outil ne tranche pas (friction trop courte, [s]/[z] voisé court, mot suivant commençant par une fricative…)."],
    ["plus_echec", "« plus » : échecs détectés, échantillon de confirmation", "Tirage aléatoire (3 par type d’échec) pour vérifier que l’outil a raison quand il signale un échec."],
    ["representants", "Un exemple par prononciation validée", "Un fichier « PASS » par classe de « plus » : si l’exemple est faux, toute la classe est à revoir."],
    ["plus_pass_echantillon", "« plus » : échantillon aléatoire des PASS", "Deux fichiers tirés au hasard par classe, pour mesurer les erreurs que l’outil laisse passer."],
    ["avant_apres", "Avant / après : candidats corrigés", "Le fichier original (déjà jugé ou signalé) et son candidat corrigé."],
    ["sons_sensibles", "Sons pédagogiquement sensibles", "Noms de lettres, sons isolés, syllabes : trois par classe, tirés au hasard."],
    ["auto_pass", "AUTO_PASS général : tirage stratifié", "Deux fichiers par strate (classe × type d’évaluation × variation) ; AUTO_PASS n’est pas une validation."],
    ["deja_refuses", "Déjà refusés ou à regénérer (lecture seule)", "Rappel : ces fichiers ne sont plus redemandés."]];
  var KIND_LABEL = { pause: "fin de groupe", vowel: "avant voyelle", sibilant: "avant sifflante", fricative: "avant fricative", consonant: "avant consonne" };
  var PAD = 0.3;
  var state = load();
  var audios = {};
  var uid = 0;
  window.__verif082 = { passages: [] };

  function load() { try { return JSON.parse(localStorage.getItem(KEY)) || fresh(); } catch (e) { return fresh(); } }
  function fresh() { return { listener: "", role: "", device: "", files: {}, imported: {} }; }
  function save() { localStorage.setItem(KEY, JSON.stringify(state)); progress(); }
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") n.textContent = attrs[k]; else if (k === "class") n.className = attrs[k]; else n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }
  function fileState(sha) {
    if (!state.files[sha]) state.files[sha] = { decision: null, comment: "", plays: 0, passagePlays: 0, updatedAt: null };
    return state.files[sha];
  }
  function sec(x) { return x.toFixed(2).replace(".", ","); }
  function pres(sha) { return (D.files[sha] ? D.files[sha].preDecisions : []).concat(state.imported[sha] || []); }
  function askable(sha) { return pres(sha).length === 0; }

  // ---------- audio (fetched once as a blob on first play)
  function stopAll(except) { Object.keys(audios).forEach(function (k) { var r = audios[k]; if (r.a && r.a !== except) { r.stopAt = null; r.a.pause(); } }); }
  function rec(f) { return audios[f.sha256] = audios[f.sha256] || { a: null, hooks: [], stopAt: null, ready: null, sha256: f.sha256, src: f.src }; }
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
        var P = window.__verif082.passages, last = P[P.length - 1];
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
  function fullPlayer(f, label) {
    var b = el("button", { type: "button", class: "btn", "aria-pressed": "false", text: "▶ Écouter tout" });
    b.setAttribute("aria-label", "Écouter tout le fichier : " + label);
    var r = rec(f);
    r.hooks.push(function (a) {
      a.addEventListener("play", function () { if (r.stopAt === null) { b.textContent = "❚❚ Pause"; b.setAttribute("aria-pressed", "true"); } });
      a.addEventListener("pause", function () { b.textContent = "▶ Écouter tout"; b.setAttribute("aria-pressed", "false"); });
    });
    b.addEventListener("click", function () {
      ready(r).then(function (a) {
        if (!a.paused && r.stopAt === null) { a.pause(); return; }
        stopAll(a); r.stopAt = null; if (a.ended || a.currentTime >= a.duration - 0.05) a.currentTime = 0;
        return a.play().then(function () { fileState(f.sha256).plays++; save(); });
      }).catch(function (e) { failMsg(b, e); });
    });
    return b;
  }
  function passageButton(f, t, label) {
    var b = el("button", { type: "button", class: "btn btn--quiet btn--small", text: "▶ Écouter le passage" });
    b.setAttribute("aria-label", "Écouter le passage " + sec(t[0]) + " à " + sec(t[1]) + " secondes : " + label);
    b.addEventListener("click", function () {
      var r = rec(f);
      ready(r).then(function (a) {
        stopAll(a);
        var start = Math.max(0, t[0] - PAD), stop = Math.min(a.duration || Infinity, t[1] + PAD);
        var log = { sha256: f.sha256, start: start, stop: stop, seekedTo: null, pausedAt: null };
        window.__verif082.passages.push(log);
        a.pause(); r.stopAt = stop;
        a.addEventListener("seeked", function () { log.seekedTo = a.currentTime; }, { once: true });
        a.currentTime = start;
        return a.play().then(function () { fileState(f.sha256).passagePlays++; save(); });
      }).catch(function (e) { failMsg(b, e); });
    });
    return b;
  }

  // ---------- rendering
  function preBox(sha) {
    var p = pres(sha);
    if (!p.length) return null;
    var box = el("div", { class: "pre" });
    p.forEach(function (x, i) {
      box.appendChild(el("p", {}, [el("strong", { text: i === p.length - 1 ? "Déjà décidé (décision actuelle)" : "Déjà décidé (historique)" }), " (" + x.from + ") : " +
        (x.decision ? (PRE_LABEL[x.decision] || x.decision) : "pas de décision") + (x.comment ? " — « " + x.comment + " »" : "")]));
    });
    return box;
  }
  function plusList(f) {
    if (!f.plus.length) return null;
    var ul = el("ul", { class: "plus-occ" });
    f.plus.forEach(function (o) {
      var li = el("li", { "data-verdict": o.verdict }, [
        el("span", { class: "verdict verdict--" + o.verdict, text: o.verdict === "PASS" ? "PASS automatique" : o.verdict === "FAIL" ? "ÉCHEC probable" : "INCERTAIN" }),
        " « plus » n° " + (o.ordinal + 1) + " (" + (KIND_LABEL[o.context] || o.context) + (o.next ? ", suivi de « " + o.next + " »" : "") + ") : mesuré ",
        el("span", { class: "ipa", text: o.decided ? "[" + o.decided + "]" : "?" }), " · attendu ",
        el("span", { class: "ipa", text: o.expected && o.expected.length ? o.expected.map(function (x) { return "[" + x + "]"; }).join(" ou ") : "?" }),
        " (" + o.expectationSource + ") · friction " + (o.fricMs === null || o.fricMs === undefined ? "?" : o.fricMs + " ms")]);
      if (o.reasons && o.reasons.length) li.appendChild(el("p", { class: "f-meas", text: o.reasons.join(" ; ") }));
      if (o.time && f.src) li.appendChild(passageButton(f, o.time, f.ref + " — plus n° " + (o.ordinal + 1)));
      ul.appendChild(li);
    });
    return ul;
  }
  function stateLine(f) {
    var s = f.state || {};
    var hr = s.humanReview;
    return el("p", { class: "state", text: "État : attente linguistique " + (s.linguisticExpectation ? s.linguisticExpectation.join(", ") : "—") +
      " · phonèmes demandés vérifiés " + (s.intendedPhonemesVerified === null || s.intendedPhonemesVerified === undefined ? "inconnu" : s.intendedPhonemesVerified) +
      " · « plus » acoustique " + (s.acousticPlus || "—") + " · statut automatique " + f.autoStatus +
      " · revue humaine " + (Array.isArray(hr) ? hr.join(", ") : (hr || "non faite")) + " · production : non approuvée" });
  }
  function decisionBox(f) {
    var st = fileState(f.sha256), n = ++uid;
    var fs = el("fieldset", { class: "decide" }, [el("legend", { text: "Votre décision : ce fichier" })]);
    var row = el("div", { class: "decision" });
    DECISIONS.forEach(function (d) {
      var inp = el("input", { type: "radio", name: "d" + n, value: d[0], "data-dsha": f.sha256 });
      if (st.decision === d[0]) inp.checked = true;
      inp.addEventListener("change", function () {
        var s = fileState(f.sha256); s.decision = d[0]; s.updatedAt = new Date().toISOString(); save();
        document.querySelectorAll('input[data-dsha="' + f.sha256 + '"]').forEach(function (o) { o.checked = o.value === d[0]; });
      });
      row.appendChild(el("label", { class: "choice" }, [inp, d[1]]));
    });
    fs.appendChild(row);
    return fs;
  }
  function commentBox(f) {
    var n = ++uid, ta = el("textarea", { id: "c" + n, "data-csha": f.sha256, rows: "2" });
    ta.value = fileState(f.sha256).comment || "";
    ta.addEventListener("input", function () {
      var s = fileState(f.sha256); s.comment = ta.value; s.updatedAt = new Date().toISOString(); save();
      document.querySelectorAll('textarea[data-csha="' + f.sha256 + '"]').forEach(function (o) { if (o !== ta) o.value = ta.value; });
    });
    return el("div", {}, [el("label", { class: "comment", for: "c" + n, text: "Commentaire (ce fichier, par exemple « plys » ou « ply »)" }), ta]);
  }
  function where(f) {
    var lessons = (f.lessons || []).join(", ");
    return el("p", { class: "where" }, [el("span", { class: "grade", text: f.grade || "?" }),
      " " + (f.date || "") + (f.role ? " · rôle " + f.role : "") + (f.activityKinds.length ? " · " + f.activityKinds.join(", ") : "") +
      (lessons ? " · leçon(s) " + lessons : "") + " · réf. " + (f.ref || "?") + " · ",
      el("a", { href: D.previewApp, target: "_blank", rel: "noopener", text: "aperçu de l’application (port 4500)" })]);
  }
  function fileBlock(f, title) {
    var box = el("div", { class: "qa-file qa-file--" + (f.kind === "candidat" ? "corrige" : "original"), "data-sha": f.sha256 });
    box.appendChild(el("div", { class: "badges" }, [el("span", { class: "label", text: title })]));
    box.appendChild(el("div", { class: "controls" }, [fullPlayer(f, f.ref + " — " + title)]));
    var pl = plusList(f); if (pl) box.appendChild(pl);
    box.appendChild(stateLine(f));
    box.appendChild(el("p", { class: "sha", text: "sha256 " + f.sha256 }));
    var pre = preBox(f.sha256);
    if (pre) { box.appendChild(pre); box.appendChild(el("p", { class: "readonly", text: "Fichier déjà jugé : il n’est pas redemandé." })); }
    else box.appendChild(decisionBox(f));
    box.appendChild(commentBox(f));
    return box;
  }
  function card(row) {
    var f = D.files[row.sha256];
    var art = el("article", { class: "item qa-card", "data-sha": f.sha256 });
    art.appendChild(el("h3", { class: "qa-id", text: f.ref || f.sha256.slice(0, 12) }));
    art.appendChild(el("p", { class: "why", text: row.why }));
    art.appendChild(where(f));
    art.appendChild(el("p", { class: "text" }, ["Texte attendu : ", el("q", { text: f.text })]));
    var cmp = el("div", { class: "qa-cmp" + (row.original ? " qa-cmp--two" : "") });
    if (row.original) cmp.appendChild(fileBlock(D.files[row.original], "Avant (original)"));
    cmp.appendChild(fileBlock(f, row.original ? "Après (candidat corrigé)" : "Fichier"));
    art.appendChild(cmp);
    return art;
  }
  function shownShas() {
    var o = {};
    var rows = PAGE === "comparaison" ? (D.challengeRows || []) : [].concat.apply([], Object.keys(D.sections).map(function (k) { return D.sections[k]; }));
    rows.forEach(function (r) { o[r.sha256] = 1; if (r.original) o[r.original] = 1; });
    return Object.keys(o);
  }
  function progress() {
    var ask = shownShas().filter(askable);
    var done = ask.filter(function (s) { return state.files[s] && state.files[s].decision; }).length;
    document.getElementById("progress").textContent = ask.length + " fichiers à juger (les fichiers déjà jugés ne sont pas comptés) · décidés : " + done + " · reste : " + (ask.length - done);
  }
  function render() {
    var main = document.getElementById("sections"), toc = document.getElementById("toc");
    main.textContent = ""; toc.textContent = "";
    var list = PAGE === "comparaison" ? [["challenge", "Cas de test : avant / après", "Paires préparées pour vérifier l’outil (même texte, ancien et nouveau fichier)."]] : SECTIONS;
    list.forEach(function (s) {
      var rows = s[0] === "challenge" ? (D.challengeRows || []) : (D.sections[s[0]] || []);
      var secEl = el("section", { id: "s-" + s[0], "aria-labelledby": "t-" + s[0] }, [
        el("h2", { id: "t-" + s[0], class: "section-title", text: s[1] + " (" + rows.length + ")" }), el("p", { class: "sec-intro", text: s[2] })]);
      if (!rows.length) secEl.appendChild(el("p", { class: "status empty", text: s[0] === "challenge" ? "Les cas de test ne sont pas encore arrivés : rien à comparer pour l’instant." : "Aucune fiche." }));
      rows.forEach(function (r) { secEl.appendChild(card(r)); });
      main.appendChild(secEl);
      toc.appendChild(el("a", { href: "#s-" + s[0], text: s[1] + " (" + rows.length + ")" }));
    });
    progress();
  }

  // ---------- export / import (same schema family as 07-B … 08)
  function exportJson() {
    var files = shownShas().map(function (sha) {
      var f = D.files[sha], st = fileState(sha);
      return { sha256: sha, ref: f.ref, kind: f.kind, autoStatus: f.autoStatus, decision: st.decision, comment: st.comment,
        plays: st.plays, passagePlays: st.passagePlays, updatedAt: st.updatedAt, preDecisions: pres(sha),
        askedAgain: false, plus: f.plus.map(function (o) { return { ordinal: o.ordinal, decided: o.decided, verdict: o.verdict, expected: o.expected }; }) };
    });
    var out = { schema: SCHEMA, page: PAGE, pageBuild: D.build, resultsSha256: D.resultsSha256, exportedAt: new Date().toISOString(),
      listener: state.listener, role: state.role, device: state.device,
      notice: "Décisions d’écoute humaines, par fichier (sha256). Ne s’appliquent à aucun autre fichier. Ni validation pédagogique ni autorisation de publication. Les verdicts automatiques (PASS/FAIL/INCERTAIN, autoStatus) ne sont pas des décisions humaines.",
      files: files };
    var a = el("a", { href: URL.createObjectURL(new Blob([JSON.stringify(out, null, 1)], { type: "application/json" })),
      download: "teka-verif-082-" + D.build + "-" + out.exportedAt.replace(/[:.]/g, "-") + ".json" });
    document.body.appendChild(a); a.click(); a.remove();
  }
  function importJson(file) {
    var r = new FileReader();
    r.onload = function () {
      var msg = document.getElementById("import-status"), d;
      try { d = JSON.parse(r.result); } catch (e) { msg.textContent = "Fichier illisible (JSON invalide)."; return; }
      var known = {}; shownShas().forEach(function (s) { known[s] = 1; });
      var applied = 0, ignored = 0, dup = 0, rows = [];
      (d.items || []).forEach(function (it) { rows = rows.concat(it.samples || []); });
      rows = rows.concat(d.files || []);
      if (d.schema === SCHEMA) {
        rows.forEach(function (f) {
          if (!known[f.sha256]) { ignored++; return; }
          if (!(f.decision || f.comment)) return;
          var st = fileState(f.sha256); st.decision = f.decision; st.comment = f.comment || ""; st.updatedAt = f.updatedAt; applied++;
        });
      } else if (OLDER[d.schema]) {
        var from = "import " + OLDER[d.schema] + " (" + (d.listener || "?") + ")";
        rows.forEach(function (f) {
          if (!known[f.sha256]) { ignored++; return; }
          if (!f.decision) return;
          if (pres(f.sha256).some(function (p) { return p.decision === f.decision && (p.at || null) === (f.updatedAt || null); })) { dup++; return; }
          (state.imported[f.sha256] = state.imported[f.sha256] || []).push({ from: from, decision: f.decision, comment: f.comment || "", at: f.updatedAt || null });
          applied++;
        });
      } else { msg.textContent = "Schéma inconnu : " + d.schema + ". Rien n’a été importé."; return; }
      save();
      msg.textContent = "Import : " + applied + " décision(s) appliquée(s) à des fichiers identiques ; " + dup + " déjà connue(s) ; " +
        ignored + " ignorée(s) car le fichier (SHA-256) n’est pas dans cette page.";
      stopAll(null); render();
    };
    r.readAsText(file);
  }

  ["listener", "role", "device"].forEach(function (k) {
    var n = document.getElementById(k);
    n.value = state[k] || "";
    ["input", "change"].forEach(function (ev) { n.addEventListener(ev, function () { state[k] = n.value; save(); }); });
  });
  document.getElementById("export-json").addEventListener("click", exportJson);
  document.getElementById("import-json").addEventListener("change", function (e) { if (e.target.files[0]) importJson(e.target.files[0]); e.target.value = ""; });
  document.getElementById("reset").addEventListener("click", function () {
    if (confirm("Effacer toutes vos réponses de ce navigateur ?")) { state = fresh(); save(); location.reload(); }
  });
  document.getElementById("notice").textContent = D.notice;
  document.getElementById("build").textContent = D.build;
  document.getElementById("results-sha").textContent = (D.resultsSha256 || "").slice(0, 16);
  render();
})();
