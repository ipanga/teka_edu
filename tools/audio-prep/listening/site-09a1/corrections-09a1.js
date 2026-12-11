/* Teka Phase 09-A.1 « Signaler un problème audio » (corrections.html). Static, local, no network.
   Rules (owner order 09-A.1 §8):
   - the owner browses lessons (pilot first, then Sept–Jan) -> activity -> audio file (mediaId@version, sha256);
   - playing is optional: a report BLOCKS a file, it never accepts one, so no playback gate applies; any file can be
     reported, including HUMAN_ACCEPTED and AUTO_ACCEPTED ones;
   - before playing, the fetched bytes are re-hashed (SubtleCrypto) and refused if they differ from the sha256;
   - reports are kept under « teka-ecoute-09a1/corrections/v1 » (separate from the decision key); a report is never
     deleted: « Retirer » sets status withdrawn (withdrawnAt) and keeps it; every save re-reads the stored reports and
     merges them by (sha256, reportedAt), withdrawn winning, so two tabs never lose each other's reports;
   - export schema teka-v2-audio-corrections/1, imported by tools/audio-qa/scripts/corrections_09a1.py. */
(function () {
  "use strict";
  var D = window.CORRECTIONS_09A1;
  var KEY = D.storageKey, SCHEMA = "teka-v2-audio-corrections/1";
  var FILES = D.files, LESSONS = D.lessons;
  var CAT = {}; D.categories.forEach(function (c) { CAT[c[0]] = c[1]; });
  var BY_SLOT = {}; LESSONS.forEach(function (l) { BY_SLOT[l.slot] = l; });
  var T = window.__corrections09a1 = { hashChecks: [], plays: [] };
  var audio = null, playing = null, cache = {};

  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { if (k === "text") n.textContent = attrs[k]; else if (k === "class") n.className = attrs[k]; else n.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }
  function say(m) { document.getElementById("status").textContent = m; }
  function rid(r) { return r.sha256 + "|" + r.reportedAt; }

  // ---------------------------------------------------------------- state (merge on every save)
  function read() { var s; try { s = JSON.parse(localStorage.getItem(KEY)); } catch (e) { s = null; } if (!s || s.v !== 1) s = { v: 1, listener: "", reports: [] }; if (!Array.isArray(s.reports)) s.reports = []; return s; }
  function merge(a, b) {
    var m = {}, order = [];
    a.concat(b).forEach(function (r) {
      var k = rid(r);
      if (!m[k]) { m[k] = JSON.parse(JSON.stringify(r)); order.push(k); return; }
      if (r.status === "withdrawn" && m[k].status !== "withdrawn") { m[k].status = "withdrawn"; m[k].withdrawnAt = r.withdrawnAt; }
    });
    return order.map(function (k) { return m[k]; });
  }
  var state = read();
  function save() { var s = read(); state.reports = merge(s.reports, state.reports); localStorage.setItem(KEY, JSON.stringify(state)); }
  window.addEventListener("storage", function (e) { if (e.key === KEY) { state.reports = merge(state.reports, read().reports); renderReports(); refreshCounts(); } });

  // ---------------------------------------------------------------- playback (optional), exact bytes only
  function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ("0" + b.toString(16)).slice(-2); }).join(""); }
  function bytes(sha) {
    if (!cache[sha]) {
      cache[sha] = fetch(FILES[sha].src).then(function (x) { if (!x.ok) throw new Error("HTTP " + x.status); return x.arrayBuffer(); }).then(function (buf) {
        return crypto.subtle.digest("SHA-256", buf).then(function (d) {
          var got = hex(d); T.hashChecks.push({ sha256: sha, ok: got === sha });
          if (got !== sha) throw new Error("octets différents du fichier attendu : lecture refusée");
          return URL.createObjectURL(new Blob([buf]));
        });
      });
      cache[sha].catch(function () { delete cache[sha]; });
    }
    return cache[sha];
  }
  function play(sha, btn, msg) {
    if (audio && playing === sha && !audio.paused) { audio.pause(); return; }
    if (audio) audio.pause();
    bytes(sha).then(function (url) {
      if (!audio) { audio = new Audio(); audio.addEventListener("pause", function () { document.querySelectorAll("[data-play-sha]").forEach(function (b) { b.textContent = "▶ Écouter"; }); }); }
      audio.src = url; playing = sha; btn.textContent = "❚❚ Pause"; T.plays.push(sha);
      return audio.play();
    }).catch(function (e) { msg.textContent = "Lecture impossible : " + (e && e.message || e); });
  }

  // ---------------------------------------------------------------- lesson browser
  function lessonLabel(l) { return l.date + " · " + l.grade + (l.title ? " · « " + l.title + " »" : ""); }
  function fillSelect() {
    var s = document.getElementById("lesson-select");
    s.appendChild(el("option", { value: "", text: "— choisir une leçon (" + LESSONS.length + ") —" }));
    var groups = {};
    LESSONS.forEach(function (l) {
      var g = l.pilot ? "Pilote (1er–11 septembre)" : (D.monthsFr[l.month] || l.month || "autre");
      if (!groups[g]) { groups[g] = el("optgroup", { label: g }); s.appendChild(groups[g]); }
      groups[g].appendChild(el("option", { value: l.slot, text: lessonLabel(l) }));
    });
    s.addEventListener("change", function () { if (s.value) openLesson(s.value); });
  }
  function reportsFor(sha) { return state.reports.filter(function (r) { return r.sha256 === sha; }); }
  function countText(sha) {
    var rs = reportsFor(sha), open = rs.filter(function (r) { return r.status === "open"; }).length;
    var led = (D.ledgerReports || []).filter(function (r) { return r.sha256 === sha && r.status !== "withdrawn"; }).length;
    return (open ? open + " signalement(s) ouvert(s) ici" : "") + (rs.length - open ? (open ? " · " : "") + (rs.length - open) + " retiré(s)" : "") + (led ? " · " + led + " ouvert(s) au registre" : "");
  }
  function refreshCounts() { document.querySelectorAll("[data-count-sha]").forEach(function (n) { n.textContent = countText(n.getAttribute("data-count-sha")); }); }
  function fileBlock(l, a, f) {
    var x = FILES[f.sha256];
    var box = el("div", { class: "corr-file", "data-sha": f.sha256, "data-ref": f.ref });
    box.appendChild(el("h4", { text: f.ref + " · " + (f.roleFr || f.role || "") }));
    box.appendChild(el("p", { class: "text" }, ["Texte : ", el("q", { text: x.text })]));
    box.appendChild(el("p", { class: "meta" }, ["sha256 ", el("span", { class: "sha", title: f.sha256, text: f.sha256.slice(0, 12) + "…" }),
      " · " + (x.durationS ? String(x.durationS).replace(".", ",") + " s" : "durée inconnue") + (x.nSlots > 1 ? " · mêmes octets dans " + x.nSlots + " leçons" : "")]));
    box.appendChild(el("p", {}, ["État : ", el("span", { class: "state-pill", "data-state": x.state, text: x.stateFr })]));
    if (x.state !== "AUTO_ACCEPTED" && x.state !== "HUMAN_ACCEPTED" && x.reasonsFr.length) box.appendChild(el("p", { class: "meta", text: "Raison : " + x.reasonsFr.join(" ; ") }));
    var msg = el("span", { class: "status", role: "status" });
    var pb = el("button", { type: "button", class: "btn btn--quiet", "data-play-sha": f.sha256, text: "▶ Écouter" });
    pb.setAttribute("aria-label", "Écouter " + f.ref);
    pb.addEventListener("click", function () { play(f.sha256, pb, msg); });
    var rb = el("button", { type: "button", class: "btn", "data-report-open": f.sha256, text: "Signaler un problème" });
    rb.setAttribute("aria-label", "Signaler un problème : " + f.ref);
    box.appendChild(el("div", { class: "controls" }, [pb, rb, msg]));
    box.appendChild(el("p", { class: "meta", "data-count-sha": f.sha256, text: countText(f.sha256) }));
    var form = el("form", { class: "corr-form", hidden: "hidden", "data-form-sha": f.sha256 });
    var cat = el("select", { name: "category", required: "required" }, [el("option", { value: "", text: "— choisir —" })]);
    D.categories.forEach(function (c) { cat.appendChild(el("option", { value: c[0], text: c[1] })); });
    var com = el("textarea", { name: "comment", rows: "2" });
    var at = el("input", { name: "atSeconds", type: "number", min: "0", step: "0.1", inputmode: "decimal" });
    form.appendChild(el("label", {}, ["Catégorie", cat]));
    form.appendChild(el("label", {}, ["Commentaire (ce que vous entendez, ce qu’il faudrait)", com]));
    form.appendChild(el("label", {}, ["Moment dans le fichier (secondes, facultatif)", at]));
    var err = el("p", { class: "gate", role: "status" });
    form.appendChild(el("div", { class: "actions" }, [el("button", { type: "submit", class: "btn", text: "Enregistrer le signalement" }),
      el("button", { type: "button", class: "btn btn--quiet", "data-cancel": "1", text: "Annuler" })]));
    form.appendChild(err);
    rb.addEventListener("click", function () { form.hidden = !form.hidden; if (!form.hidden) cat.focus(); });
    form.querySelector("[data-cancel]").addEventListener("click", function () { form.hidden = true; });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var r = addReport({ sha256: f.sha256, ref: f.ref, lessonSlot: l.slot, activity: a.label, category: cat.value, comment: com.value, atSeconds: at.value });
      if (typeof r === "string") { err.textContent = r; return; }
      err.textContent = ""; form.reset(); form.hidden = true; say("Signalement enregistré pour " + f.ref + " (ouvert : le fichier est bloqué jusqu’à une nouvelle version vérifiée).");
    });
    box.appendChild(form);
    return box;
  }
  function openLesson(slot, focusSha) {
    var l = BY_SLOT[slot]; if (!l) return false;
    document.getElementById("lesson-select").value = slot;
    var sec = document.getElementById("lesson"); sec.textContent = "";
    var box = el("article", { class: "corr-lesson", "data-slot": slot });
    box.appendChild(el("h2", { text: lessonLabel(l) + (l.pilot ? " · pilote" : "") }));
    l.activities.forEach(function (a) {
      var ab = el("section", { class: "corr-act", "data-activity": a.label });
      ab.appendChild(el("h3", { text: "Activité " + a.label + (a.kind ? " (" + a.kind + ")" : "") + " · " + a.files.length + " fichier(s)" }));
      a.files.forEach(function (f) { ab.appendChild(fileBlock(l, a, f)); });
      box.appendChild(ab);
    });
    sec.appendChild(box);
    var t = focusSha && sec.querySelector('.corr-file[data-sha="' + focusSha + '"]');
    (t || sec).scrollIntoView({ block: "start" }); sec.focus({ preventScroll: true });
    return true;
  }
  function search(q) {
    var ul = document.getElementById("search-results"); ul.textContent = "";
    q = (q || "").trim().toLowerCase(); if (q.length < 3) return;
    var hits = [];
    LESSONS.forEach(function (l) { l.activities.forEach(function (a) { a.files.forEach(function (f) {
      if (hits.length < 40 && (f.ref.toLowerCase().indexOf(q) >= 0 || f.sha256.indexOf(q) === 0 || (FILES[f.sha256].text || "").toLowerCase().indexOf(q) >= 0)) hits.push([l, a, f]);
    }); }); });
    if (!hits.length) { ul.appendChild(el("li", { text: "Aucun fichier trouvé." })); return; }
    hits.forEach(function (h) {
      var b = el("button", { type: "button", class: "btn btn--quiet btn--small", text: "Ouvrir" });
      b.addEventListener("click", function () { openLesson(h[0].slot, h[2].sha256); });
      ul.appendChild(el("li", {}, [b, " " + lessonLabel(h[0]) + " · activité " + h[1].label + " · " + h[2].ref + " · « " + FILES[h[2].sha256].text.slice(0, 80) + " »"]));
    });
  }

  // ---------------------------------------------------------------- reports
  function addReport(o) {
    state.listener = document.getElementById("listener").value.trim();
    if (!state.listener) return "Indiquez d’abord votre nom : chaque signalement porte le nom de la personne.";
    if (!FILES[o.sha256]) return "Fichier inconnu.";
    if (!CAT[o.category]) return "Choisissez une catégorie.";
    var comment = (o.comment || "").trim();
    if (o.category === "autre" && !comment) return "Pour « Autre », décrivez le problème dans le commentaire.";
    var at = o.atSeconds === "" || o.atSeconds == null ? null : Number(String(o.atSeconds).replace(",", "."));
    if (at !== null && !(isFinite(at) && at >= 0)) return "Moment invalide : un nombre de secondes, ou rien.";
    var dur = FILES[o.sha256].durationS;
    if (at !== null && dur && at > dur + 1) return "Moment invalide : le fichier dure " + dur + " s.";
    var now = new Date().toISOString();
    if (state.reports.some(function (r) { return r.sha256 === o.sha256 && r.reportedAt === now; })) return "Trop rapide : réessayez.";
    state.reports.push({ sha256: o.sha256, ref: o.ref, lessonSlot: o.lessonSlot, activity: o.activity || null, category: o.category, comment: comment,
      atSeconds: at, reportedAt: now, listener: state.listener, status: "open", withdrawnAt: null,
      stateAtReport: FILES[o.sha256].state, pageBuild: D.build });
    save(); renderReports(); refreshCounts();
    return true;
  }
  function withdraw(id) {
    var r = state.reports.filter(function (x) { return rid(x) === id; })[0];
    if (!r || r.status !== "open") return false;
    r.status = "withdrawn"; r.withdrawnAt = new Date().toISOString();
    save(); renderReports(); refreshCounts(); say("Signalement retiré (il reste dans l’historique, statut « retiré »).");
    return true;
  }
  function row(r, withBtn) {
    var tr = el("tr", { "data-report": rid(r), "data-status": r.status });
    [r.reportedAt.slice(0, 16).replace("T", " "), r.lessonSlot || "", r.ref || "", CAT[r.category] || r.category, r.comment || "",
     r.atSeconds == null ? "" : String(r.atSeconds).replace(".", ",") + " s", r.listener || ""].forEach(function (t) { tr.appendChild(el("td", { text: t })); });
    tr.appendChild(el("td", { class: r.status === "open" ? "report-open" : "report-withdrawn", text: r.status === "open" ? "ouvert" : "retiré" + (r.withdrawnAt ? " (" + r.withdrawnAt.slice(0, 16).replace("T", " ") + ")" : "") }));
    var td = el("td");
    if (withBtn && r.status === "open") {
      var b = el("button", { type: "button", class: "btn btn--quiet btn--small", "data-withdraw": rid(r), text: "Retirer" });
      b.addEventListener("click", function () { withdraw(rid(r)); });
      var o = el("button", { type: "button", class: "btn btn--quiet btn--small", text: "Voir" });
      o.addEventListener("click", function () { openLesson(r.lessonSlot, r.sha256); });
      td.appendChild(b); td.appendChild(o);
    }
    tr.appendChild(td);
    return tr;
  }
  function head(t) { var tr = el("tr"); ["Date", "Leçon", "Fichier", "Catégorie", "Commentaire", "Moment", "Par", "Statut", ""].forEach(function (h) { tr.appendChild(el("th", { text: h })); }); t.appendChild(tr); }
  function renderReports() {
    var t = document.getElementById("rep-table"); t.textContent = ""; head(t);
    state.reports.slice().reverse().forEach(function (r) { t.appendChild(row(r, true)); });
    var open = state.reports.filter(function (r) { return r.status === "open"; }).length;
    document.getElementById("rep-count").textContent = state.reports.length + " signalement(s) dans ce navigateur · ouverts : " + open + " · retirés : " + (state.reports.length - open) + ". Exportez-les pour qu’ils comptent.";
    var lt = document.getElementById("ledger-table"); lt.textContent = ""; head(lt);
    (D.ledgerReports || []).forEach(function (r) { lt.appendChild(row(r, false)); });
    if (!(D.ledgerReports || []).length) lt.appendChild(el("tr", {}, [el("td", { colspan: "9", text: "Aucun signalement importé au moment de la construction de la page." })]));
  }
  function exportDoc() {
    save();
    return { schema: SCHEMA, exportedAt: new Date().toISOString(), listener: state.listener, pageBuild: D.build, acceptanceStateSha256: D.acceptanceStateSha256,
      notice: "Signalements de problèmes audio. Un signalement ouvert bloque le fichier (sha256) jusqu’à une nouvelle version vérifiée ; il n’accepte jamais rien. Un signalement retiré reste dans l’historique.",
      reports: state.reports.map(function (r) { return JSON.parse(JSON.stringify(r)); }) };
  }
  function exportJson() {
    var out = exportDoc();
    var a = el("a", { href: URL.createObjectURL(new Blob([JSON.stringify(out, null, 1)], { type: "application/json" })), download: "teka-corrections-09a1-" + D.build + "-" + out.exportedAt.replace(/[:.]/g, "-") + ".json" });
    document.body.appendChild(a); a.click(); a.remove();
    say("Export de " + out.reports.length + " signalement(s).");
  }

  // ---------------------------------------------------------------- wiring
  var li = document.getElementById("listener"); li.value = state.listener || "";
  li.addEventListener("input", function () { state.listener = li.value.trim(); save(); });
  var sq = document.getElementById("search"); sq.addEventListener("input", function () { search(sq.value); });
  document.getElementById("export-json").addEventListener("click", exportJson);
  document.getElementById("build").textContent = D.build;
  document.getElementById("state-sha").textContent = (D.acceptanceStateSha256 || "").slice(0, 16);
  fillSelect(); renderReports();
  var first = LESSONS[0]; if (first) openLesson(first.slot);
  window.scrollTo(0, 0);
  T.api = { state: function () { return JSON.parse(JSON.stringify(state)); }, exportDoc: exportDoc, openLesson: openLesson, key: KEY, build: D.build,
    addReport: addReport, withdraw: withdraw };
})();
