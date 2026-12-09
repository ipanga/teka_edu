/* Teka 08 « Contrôle automatique » page: automated audio-QA results for human listening. Static, local; answers live in
   localStorage (keyed by build) until exported; decisions keyed by the file's immutable sha256. No network requests
   (audio is fetched from this same local server only). AUTO_PASS is never a human approval. */
(function () {
  "use strict";
  var D = window.AUDIOQA_08;
  var KEY = "teka-controle-08-" + D.build;
  var SCHEMA = "teka-v2-listening-08-decisions/1";
  var OLDER = { "teka-v2-listening-07d1-decisions/1": "07-D.1", "teka-v2-listening-07d-decisions/1": "07-D",
    "teka-v2-listening-07c-decisions/1": "07-C", "teka-v2-listening-07b1-decisions/1": "07-B.1",
    "teka-v2-listening-07b-decisions/1": "07-B" };
  var DECISIONS = [["accepter", "Accepter"], ["refuser", "Refuser"], ["a_regenerer", "À regénérer"]];
  var PRE_LABEL = { correct: "Correct", a_corriger: "À corriger", accepter: "Accepté", refuser: "Refusé", a_regenerer: "À regénérer" };
  var STATUS_LABEL = { AUTO_PASS: "AUTO_PASS (automatique, pas une validation)", AUTO_FAIL: "AUTO_FAIL",
    HUMAN_REVIEW_REQUIRED: "Revue humaine requise", UNVERIFIED: "Non vérifié" };
  var SEVERITY_LABEL = { critical: "critique", review: "à revoir", human: "écoute humaine", info: "information", unverified: "non vérifié" };
  var CATEGORY_LABEL = { phone_missing: "Phonème manquant", phone_added: "Phonème ajouté", phone_substituted: "Phonème remplacé",
    phones_many: "Nombreux écarts phonémiques", liaison: "Liaison", word_missing: "Mot manquant", word_extra: "Mot en trop",
    word_substituted: "Mot remplacé", word_repeated: "Mot répété", word_truncated: "Mot tronqué (fin)", word_soft: "Mot (écart léger)",
    pause_missing: "Pause absente ou trop courte", rate: "Débit", unexpected_silence: "Silence inattendu", truncation: "Fin coupée",
    clipping: "Saturation (écrêtage)", true_peak: "Crête trop haute", loudness: "Volume (sonie)", click: "Clic",
    format: "Format du fichier", integrity: "Intégrité du fichier", analysis: "Analyse automatique incomplète",
    human_track: "Validation humaine ciblée", phoneme_slot: "Son / phonème isolé", soft_word: "Graphie de son / imitation",
    imitation: "Imitation", inconnu: "Catégorie inconnue" };
  var MONTHS = { september: "septembre", october: "octobre", november: "novembre", december: "décembre", january: "janvier",
    february: "février", march: "mars", april: "avril", may: "mai", june: "juin", july: "juillet", august: "août" };
  var TILES = [["analysed", "Analysés"], ["AUTO_PASS", "AUTO_PASS"], ["AUTO_FAIL", "AUTO_FAIL"],
    ["correctedCandidates", "Candidats corrigés"], ["HUMAN_REVIEW_REQUIRED", "Revue humaine requise"], ["UNVERIFIED", "Non vérifié"]];
  var PAD = 0.3;
  var state = load();
  var audios = {};      // sha256 -> { a: HTMLAudioElement, ready: Promise, stopAt: number|null }
  var uid = 0;
  window.__controle08 = { passages: [] };  // instrumentation read by the automated check (no effect on behaviour)

  function load() { try { return JSON.parse(localStorage.getItem(KEY)) || fresh(); } catch (e) { return fresh(); } }
  function fresh() { return { listener: "", role: "", device: "", files: {}, imported: {} }; }
  function save() { localStorage.setItem(KEY, JSON.stringify(state)); progress(); }
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") n.textContent = attrs[k];
      else if (k === "class") n.className = attrs[k];
      else n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }
  function fileState(sha) {
    if (!state.files[sha]) state.files[sha] = { decision: null, comment: "", plays: 0, passagePlays: 0, updatedAt: null };
    return state.files[sha];
  }
  function sec(x) { return x.toFixed(2).replace(".", ","); }
  function fmt(v) {
    if (v === null || v === undefined) return "—";
    var s = typeof v === "string" ? v : JSON.stringify(v);
    return s.length > 220 ? s.slice(0, 217) + "…" : s;
  }
  function catLabel(c) { return CATEGORY_LABEL[c] || (c.indexOf("word_") === 0 ? "Mot : " + c.slice(5) : c); }

  // ---------- audio: fetched once from this server as a blob (reliable seeking without HTTP range support)
  function stopAll(except) { Object.keys(audios).forEach(function (k) { if (audios[k].a && audios[k].a !== except) { audios[k].stopAt = null; audios[k].a.pause(); } }); }
  function audioFor(f) {
    // the <audio> element is created on first use only (~4000 players: WebKit page process limits)
    if (!audios[f.sha256]) audios[f.sha256] = { a: null, hooks: [], stopAt: null, ready: null, sha256: f.sha256, src: f.src };
    return audios[f.sha256];
  }
  function media(rec) {
    if (!rec.a) { rec.a = new Audio(); rec.a.preload = "none"; rec.hooks.forEach(function (h) { h(rec.a); }); }
    return rec.a;
  }
  function ready(rec) {   // lazy: the file is fetched on the first play only
    media(rec);
    if (!rec.ready) {
      rec.ready = fetch(rec.src).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.blob(); }).then(function (b) {
        return new Promise(function (res, rej) {
          rec.a.addEventListener("loadedmetadata", function () { res(rec.a); }, { once: true });
          rec.a.addEventListener("error", function () { rej(new Error("audio illisible")); }, { once: true });
          rec.a.preload = "auto";   // WebKit never fires loadedmetadata with preload="none"; elements exist only once played
          rec.a.src = URL.createObjectURL(b);
          rec.a.load();
        });
      });
      rec.ready.catch(function () { rec.ready = null; });
    }
    return rec.ready;
  }
  setInterval(function () {   // stops a passage at its end (+0,3 s)
    Object.keys(audios).forEach(function (k) {
      var rec = audios[k], a = rec.a;
      if (!a) return;
      if (rec.stopAt !== null && !a.paused && a.currentTime >= rec.stopAt) {
        a.pause();
        var P = window.__controle08.passages, last = P[P.length - 1];
        if (last && last.sha256 === rec.sha256 && last.pausedAt === null) last.pausedAt = a.currentTime;
        rec.stopAt = null;
      }
    });
  }, 20);
  function failMsg(btn, e) {
    var s = btn.parentNode.querySelector(".play-error");
    if (!s) { s = el("span", { class: "status play-error", role: "status" }); btn.parentNode.appendChild(s); }
    s.textContent = "Lecture impossible (" + (e && e.message || e) + "). Appuyez à nouveau.";
  }
  function fullPlayer(f, label) {
    var wrap = el("span", { class: "player" });
    var play = el("button", { type: "button", class: "btn", "aria-pressed": "false", text: "▶ Écouter tout" });
    play.setAttribute("aria-label", "Écouter tout le fichier : " + label);
    play.addEventListener("click", function () {
      var rec = audioFor(f);
      ready(rec).then(function (a) {
        if (!a.paused && rec.stopAt === null) { a.pause(); return; }
        stopAll(a); rec.stopAt = null; if (a.ended || a.currentTime >= a.duration - 0.05) a.currentTime = 0;
        return a.play().then(function () { fileState(f.sha256).plays++; save(); });
      }).catch(function (e) { failMsg(play, e); });
    });
    var rec = audioFor(f);
    rec.hooks.push(function (a) {
      a.addEventListener("play", function () { if (rec.stopAt === null) { play.textContent = "❚❚ Pause"; play.setAttribute("aria-pressed", "true"); } });
      a.addEventListener("pause", function () { play.textContent = "▶ Écouter tout"; play.setAttribute("aria-pressed", "false"); });
    });
    wrap.appendChild(play);
    return wrap;
  }
  function passageButton(f, t, label) {
    var b = el("button", { type: "button", class: "btn btn--quiet btn--small", text: "▶ Écouter le passage" });
    b.setAttribute("aria-label", "Écouter le passage " + sec(t[0]) + " à " + sec(t[1]) + " secondes : " + label);
    b.addEventListener("click", function () {
      var rec = audioFor(f);
      ready(rec).then(function (a) {
        stopAll(a);
        var start = Math.max(0, t[0] - PAD), stop = Math.min(a.duration || Infinity, t[1] + PAD);
        var log = { sha256: f.sha256, start: start, stop: stop, seekedTo: null, pausedAt: null };
        window.__controle08.passages.push(log);
        a.pause();
        rec.stopAt = stop;
        a.addEventListener("seeked", function () { log.seekedTo = a.currentTime; }, { once: true });
        a.currentTime = start;
        return a.play().then(function () { fileState(f.sha256).passagePlays++; save(); });
      }).catch(function (e) { failMsg(b, e); });
    });
    return b;
  }

  // ---------- rendering
  function preBox(sha) {
    var pres = state.imported[sha] || [];
    if (!pres.length) return null;
    var box = el("div", { class: "pre" });
    pres.forEach(function (x) {
      box.appendChild(el("p", {}, [el("strong", { text: "Déjà décidé" }), " (" + x.from + ") : " +
        (x.decision ? (PRE_LABEL[x.decision] || x.decision) : "pas de décision") + (x.comment ? " — « " + x.comment + " »" : "")]));
    });
    return box;
  }
  function findingsList(fs, f, label) {
    if (!fs.length) return el("p", { class: "status", text: "Aucune anomalie signalée par les outils (ce n’est pas une validation)." });
    var ul = el("ul", { class: "findings" });
    fs.forEach(function (x) {
      var head = el("p", { class: "f-head" }, [el("span", { class: "cat", text: catLabel(x.category) }),
        el("span", { class: "sev sev--" + x.severity, text: SEVERITY_LABEL[x.severity] || x.severity })]);
      if (x.time) head.appendChild(el("span", { class: "f-time", text: sec(x.time[0]) + "–" + sec(x.time[1]) + " s" }));
      var li = el("li", { class: "finding", "data-category": x.category }, [head]);
      if (x.time && f.src) li.appendChild(passageButton(f, x.time, label + " — " + catLabel(x.category)));
      if (x.reason) li.appendChild(el("p", { class: "f-reason", text: x.reason }));
      if (x.expected !== null && x.expected !== undefined || x.observed !== null && x.observed !== undefined)
        li.appendChild(el("p", { class: "f-meas" }, ["attendu : ", el("span", { class: "ipa", text: fmt(x.expected) }), " · observé : ", el("span", { class: "ipa", text: fmt(x.observed) })]));
      if (x.measurements && typeof x.measurements === "object") {
        var m = Object.keys(x.measurements).map(function (k) { return k + " = " + fmt(x.measurements[k]); }).join(" · ");
        if (m) li.appendChild(el("p", { class: "f-meas", text: "mesures : " + m }));
      }
      ul.appendChild(li);
    });
    return ul;
  }
  function decisionBox(f, what) {
    var st = fileState(f.sha256);
    var n = ++uid;
    var fs = el("fieldset", { class: "decide" }, [el("legend", { text: "Votre décision : " + what })]);
    var row = el("div", { class: "decision" });
    DECISIONS.forEach(function (d) {
      var inp = el("input", { type: "radio", name: "d" + n, value: d[0], "data-dsha": f.sha256 });
      if (st.decision === d[0]) inp.checked = true;
      inp.addEventListener("change", function () {
        var s = fileState(f.sha256); s.decision = d[0]; s.updatedAt = new Date().toISOString(); save();
        document.querySelectorAll('input[data-dsha="' + f.sha256 + '"]').forEach(function (o) { o.checked = o.value === d[0]; });
        markDone(); applyFilter();
      });
      row.appendChild(el("label", { class: "choice" }, [inp, d[1]]));
    });
    fs.appendChild(row);
    var ta = el("textarea", { id: "c" + n, "data-csha": f.sha256, rows: "2" });
    ta.value = st.comment || "";
    ta.addEventListener("input", function () {
      var s = fileState(f.sha256); s.comment = ta.value; s.updatedAt = new Date().toISOString(); save();
      document.querySelectorAll('textarea[data-csha="' + f.sha256 + '"]').forEach(function (o) { if (o !== ta) o.value = ta.value; });
    });
    fs.appendChild(el("label", { class: "comment", for: "c" + n, text: "Commentaire (ce fichier)" }));
    fs.appendChild(ta);
    return fs;
  }
  function fileBlock(f, kind, title, item) {
    var box = el("div", { class: "qa-file qa-file--" + kind, "data-sha": f.sha256 });
    var badges = [el("span", { class: "label", text: title }), el("span", { class: "badge st st--" + f.status, text: STATUS_LABEL[f.status] || f.status })];
    if (f.newRef) badges.push(el("span", { class: "badge", text: "nouvelle réf. " + f.newRef }));
    box.appendChild(el("div", { class: "badges" }, badges));
    box.appendChild(el("div", { class: "controls" }, [fullPlayer(f, item.id + " — " + title)]));
    box.appendChild(el("p", { class: "sha", text: "sha256 " + f.sha256 }));
    if (kind === "corrige") box.appendChild(findingsList(f.findings || [], f, item.id + " — " + title));
    var pre = preBox(f.sha256);
    if (pre) box.appendChild(pre);
    box.appendChild(decisionBox(f, title));
    return box;
  }
  function card(it) {
    var art = el("article", { class: "item qa-card", "data-id": it.id, "data-status": it.status, "data-sampled": it.sampled ? "1" : "0" });
    art.appendChild(el("h3", { class: "qa-id", text: it.id }));
    var meta = el("p", { class: "meta" }, [el("span", { class: "grade", text: it.grade || "?" }),
      el("span", { class: "badge st st--" + it.status, text: STATUS_LABEL[it.status] || it.status }),
      (MONTHS[it.month] || it.month) + (it.date ? " · " + it.date : "") + (it.role ? " · rôle " + it.role : "") +
      (it.activityKinds.length ? " · " + it.activityKinds.join(", ") : "") + (it.assessmentClass ? " · " + it.assessmentClass : "") +
      (it.lessons.length ? " · " + it.lessons.join(", ") : "")]);
    art.appendChild(meta);
    if (it.text) art.appendChild(el("p", { class: "text" }, ["Texte attendu : ", el("q", { text: it.text })]));
    if (it.expected) art.appendChild(el("p", { class: "expect" }, ["Prononciation attendue : ", el("span", { class: "ipa", text: it.expected })]));
    art.appendChild(el("h4", { class: "sub", text: "Anomalies du fichier original" }));
    art.appendChild(findingsList(it.findings, it, it.id + " — original"));
    var cmp = el("div", { class: "qa-cmp" + (it.corrected.length ? " qa-cmp--two" : "") });
    cmp.appendChild(fileBlock(it, "original", "Original", it));
    it.corrected.forEach(function (c) { cmp.appendChild(fileBlock(c, "corrige", "Candidat corrigé n° " + c.attempt, it)); });
    art.appendChild(cmp);
    return art;
  }
  function filesOf(it) { return [it].concat(it.corrected); }
  function categoriesOf(it) {
    var o = {};
    filesOf(it).forEach(function (f) { (f.findings || []).forEach(function (x) { o[x.category] = 1; }); });
    return Object.keys(o);
  }
  function decided(it) { return filesOf(it).every(function (f) { return !!fileState(f.sha256).decision; }); }
  function markDone() {
    document.querySelectorAll(".qa-card").forEach(function (c) {
      var it = D.items.filter(function (x) { return x.id === c.getAttribute("data-id"); })[0];
      if (it) c.classList.toggle("done", decided(it));
    });
  }
  function tiles() {
    var root = document.getElementById("tiles");
    root.textContent = "";
    TILES.forEach(function (t) {
      var v = D.totals[t[0]];
      root.appendChild(el("div", { class: "tile tile--" + t[0], "data-key": t[0] }, [
        el("span", { class: "tile-n", text: v === undefined || v === null ? "—" : String(v) }), el("span", { class: "tile-l", text: t[1] })]));
    });
  }
  function fillSelect(id, values, label) {
    var s = document.getElementById(id);
    s.textContent = "";
    s.appendChild(el("option", { value: "", text: "Tous" }));
    values.forEach(function (v) { s.appendChild(el("option", { value: v, text: label ? label(v) : v })); });
  }
  function uniq(fn) { var o = {}; D.items.forEach(function (it) { [].concat(fn(it)).forEach(function (v) { if (v) o[v] = 1; }); }); return Object.keys(o).sort(); }
  function filters() {
    fillSelect("f-month", uniq(function (i) { return i.month; }), function (v) { return MONTHS[v] || v; });
    fillSelect("f-grade", uniq(function (i) { return i.grade; }));
    fillSelect("f-kind", uniq(function (i) { return i.activityKinds; }));
    fillSelect("f-category", uniq(categoriesOf), catLabel);
    fillSelect("f-status", uniq(function (i) { return i.status; }), function (v) { return STATUS_LABEL[v] || v; });
    document.querySelectorAll("select[data-filter]").forEach(function (s) { s.addEventListener("change", applyFilter); });
  }
  function applyFilter() {
    var v = {};
    document.querySelectorAll("select[data-filter]").forEach(function (s) { v[s.getAttribute("data-filter")] = s.value; });
    var shown = 0;
    document.querySelectorAll(".qa-card").forEach(function (c) {
      var it = D.items.filter(function (x) { return x.id === c.getAttribute("data-id"); })[0];
      var ok = (!v.month || it.month === v.month) && (!v.grade || it.grade === v.grade) &&
        (!v.kind || it.activityKinds.indexOf(v.kind) >= 0) && (!v.category || categoriesOf(it).indexOf(v.category) >= 0) &&
        (!v.status || it.status === v.status) && (!v.todo || (v.todo === "done") === decided(it));
      c.hidden = !ok;
      if (ok) shown++;
    });
    ["list-anomalies", "list-sample"].forEach(function (id) {
      var root = document.getElementById(id);
      var empty = root.querySelector(".empty");
      var any = root.querySelector(".qa-card:not([hidden])");
      if (!any && !empty) root.appendChild(el("p", { class: "status empty", text: "Aucune fiche pour ces filtres." }));
      if (any && empty) empty.remove();
    });
    document.getElementById("shown-count").textContent = shown + " fiche(s) affichée(s) sur " + D.items.length + ".";
  }
  function uniqueFiles() {
    var o = {};
    D.items.forEach(function (it) { filesOf(it).forEach(function (f) { o[f.sha256] = 1; }); });
    return Object.keys(o);
  }
  function progress() {
    var all = uniqueFiles();
    var done = all.filter(function (s) { return state.files[s] && state.files[s].decision; }).length;
    document.getElementById("progress").textContent = all.length + " fichiers à juger · décidés : " + done + " · reste : " + (all.length - done);
  }
  function render() {
    var a = document.getElementById("list-anomalies"), s = document.getElementById("list-sample");
    a.textContent = ""; s.textContent = "";
    D.items.forEach(function (it) { (it.status === "AUTO_PASS" ? s : a).appendChild(card(it)); });
    markDone(); applyFilter(); progress();
  }

  // ---------- export / import
  function exportRows() {
    var rows = [], seen = {};
    D.items.forEach(function (it) {
      filesOf(it).forEach(function (f, i) {
        var where = it.id + (i === 0 ? ":original" : ":corrige#" + f.attempt);
        if (seen[f.sha256 + where]) return; seen[f.sha256 + where] = 1;
        var st = fileState(f.sha256);
        rows.push({ where: where, itemId: it.id, ref: i === 0 ? it.id : (f.newRef || null), sha256: f.sha256, autoStatus: f.status,
          sampled: i === 0 ? it.sampled : false, decision: st.decision, comment: st.comment, plays: st.plays,
          passagePlays: st.passagePlays, updatedAt: st.updatedAt, preDecisions: state.imported[f.sha256] || [] });
      });
    });
    return rows;
  }
  function exportJson() {
    var out = { schema: SCHEMA, pageBuild: D.build, build07d1: D.build07d1, resultsSha256: D.resultsSha256,
      exportedAt: new Date().toISOString(), listener: state.listener, role: state.role, device: state.device,
      notice: "Décisions d’écoute humaines, par fichier (sha256). Ne s’appliquent à aucun autre fichier. Ni validation pédagogique ni autorisation de publication. Les statuts automatiques (autoStatus) ne sont pas des décisions humaines.",
      files: exportRows() };
    var blob = new Blob([JSON.stringify(out, null, 1)], { type: "application/json" });
    var a = el("a", { href: URL.createObjectURL(blob), download: "teka-controle-08-" + D.build + "-" + out.exportedAt.replace(/[:.]/g, "-") + ".json" });
    document.body.appendChild(a); a.click(); a.remove();
  }
  function importJson(file) {
    var r = new FileReader();
    r.onload = function () {
      var msg = document.getElementById("import-status");
      var d;
      try { d = JSON.parse(r.result); } catch (e) { msg.textContent = "Fichier illisible (JSON invalide)."; return; }
      var known = {}; uniqueFiles().forEach(function (s) { known[s] = 1; });
      var applied = 0, ignored = 0, dup = 0;
      if (d.schema === SCHEMA) {
        (d.files || []).forEach(function (f) {
          if (!known[f.sha256]) { ignored++; return; }
          if (!(f.decision || f.comment)) return;
          var st = fileState(f.sha256); st.decision = f.decision; st.comment = f.comment || ""; st.updatedAt = f.updatedAt; applied++;
        });
      } else if (OLDER[d.schema]) {
        var from = "import " + OLDER[d.schema] + " (" + (d.listener || "?") + ")";
        (d.files || []).forEach(function (f) {
          if (!known[f.sha256]) { ignored++; return; }
          if (!(f.decision || f.comment)) return;
          var list = state.imported[f.sha256] = state.imported[f.sha256] || [];
          if (list.some(function (p) { return p.from === from && p.decision === f.decision && p.at === f.updatedAt; })) { dup++; return; }
          list.push({ from: from, sampleId: f.sampleId || null, decision: f.decision, comment: f.comment || "", at: f.updatedAt || null });
          applied++;
        });
      } else { msg.textContent = "Schéma inconnu : " + d.schema + ". Rien n’a été importé."; return; }
      save();
      msg.textContent = "Import : " + applied + " décision(s) appliquée(s) à des fichiers identiques ; " + dup +
        " déjà chargée(s) ; " + ignored + " ignorée(s) car le fichier (SHA-256) n’est pas dans cette page.";
      stopAll(null); render();
    };
    r.readAsText(file);
  }

  ["listener", "role", "device"].forEach(function (k) {
    var n = document.getElementById(k);
    n.value = state[k] || "";
    n.addEventListener("input", function () { state[k] = n.value; save(); });
    n.addEventListener("change", function () { state[k] = n.value; save(); });
  });
  document.getElementById("export-json").addEventListener("click", exportJson);
  document.getElementById("import-json").addEventListener("change", function (e) { if (e.target.files[0]) importJson(e.target.files[0]); e.target.value = ""; });
  document.getElementById("reset").addEventListener("click", function () {
    if (confirm("Effacer toutes vos réponses de ce navigateur (y compris les décisions importées) ?")) { state = fresh(); save(); location.reload(); }
  });
  document.getElementById("notice").textContent = D.notice || "";
  document.getElementById("build").textContent = D.build;
  document.getElementById("build07d1").textContent = D.build07d1 || "?";
  document.getElementById("results-sha").textContent = (D.resultsSha256 || "").slice(0, 16);
  tiles(); filters(); render();
})();
