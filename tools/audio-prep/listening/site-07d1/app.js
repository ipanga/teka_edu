/* Teka 07-D.1 comparison page (07-D page kept as is + new real-sound candidates). Static, local; answers live in localStorage until exported. No network requests. */
(function () {
  "use strict";
  var D = window.LISTENING_07D1;
  var KEY = "teka-ecoute-07d1-" + D.build;
  var SCHEMA = "teka-v2-listening-07d1-decisions/1";
  var OLDER = { "teka-v2-listening-07d-decisions/1": "07-D", "teka-v2-listening-07c-decisions/1": "07-C", "teka-v2-listening-07b1-decisions/1": "07-B.1" };
  var PLACEHOLDER = "candidat de test local (son synthétique)";
  var DECISIONS = [["accepter", "Accepter"], ["refuser", "Refuser"], ["a_regenerer", "À regénérer"]];
  var PRE_LABEL = { correct: "Correct", a_corriger: "À corriger", accepter: "Accepté", refuser: "Refusé", a_regenerer: "À regénérer" };
  var state = load();
  var players = [];
  var decidable = [];   // { id, file, title } for progress, filter and export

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
    if (!state.files[sha]) state.files[sha] = { decision: null, comment: "", plays: 0, fullPlays: 0, updatedAt: null };
    return state.files[sha];
  }
  function allPre(f) { return (f.preDecisions || []).concat(state.imported[f.sha256] || []); }
  function preDecided(f) { return allPre(f).some(function (p) { return p.decision; }); }
  function needsListening(f) { return !fileState(f.sha256).decision && !preDecided(f); }

  function player(src, sha, labelText) {
    var a = new Audio();
    a.preload = "none";
    a.src = src;
    var wrap = el("span", { class: "player" });
    var play = el("button", { type: "button", class: "btn", "aria-pressed": "false", text: "▶ Écouter" });
    play.setAttribute("aria-label", "Écouter : " + labelText);
    var again = el("button", { type: "button", class: "btn btn--quiet", text: "↺" });
    again.setAttribute("aria-label", "Réécouter depuis le début : " + labelText);
    function stopOthers() { players.forEach(function (p) { if (p !== a) p.pause(); }); }
    play.addEventListener("click", function () {
      if (a.paused) { stopOthers(); a.play(); if (sha) { fileState(sha).plays++; save(); } } else a.pause();
    });
    again.addEventListener("click", function () { stopOthers(); a.currentTime = 0; a.play(); if (sha) { fileState(sha).plays++; save(); } });
    a.addEventListener("play", function () { play.textContent = "❚❚ Pause"; play.setAttribute("aria-pressed", "true"); });
    a.addEventListener("pause", function () { play.textContent = "▶ Écouter"; play.setAttribute("aria-pressed", "false"); });
    a.addEventListener("ended", function () { if (sha) { fileState(sha).fullPlays++; save(); wrap.dispatchEvent(new Event("fullplay")); } });
    players.push(a);
    wrap.appendChild(play); wrap.appendChild(again);
    return wrap;
  }
  function preBox(f) {
    var pres = allPre(f);
    if (!pres.length) return null;
    var box = el("div", { class: "pre" });
    pres.forEach(function (x) {
      box.appendChild(el("p", {}, [el("strong", { text: "Déjà décidé" }), " (" + x.from + ") : " +
        (x.decision ? (PRE_LABEL[x.decision] || x.decision) : "pas de décision") + (x.comment ? " — « " + x.comment + " »" : "")]));
    });
    return box;
  }
  function clip(f, title, opts) {
    opts = opts || {};
    var box = el("div", { class: "clip", "data-sha": f.sha256 || "" });
    var badges = [el("span", { class: "label", text: f.label || f.roleLabel || "" })];
    if (f.kind === "unchanged") badges.push(el("span", { class: "badge badge--same", text: "Inchangé (déjà accepté)" }));
    if (f.placeholder) badges.push(el("span", { class: "badge badge--rec", text: PLACEHOLDER }));
    if (f.nature) badges.push(el("span", { class: "badge badge--real", text: "Enregistrement réel" }));
    box.appendChild(el("div", {}, badges));
    if (!f.src) { box.appendChild(el("p", { class: "status", text: "Fichier non disponible." })); return box; }
    var p = player(f.src, f.sha256, title + " — " + (f.label || ""));
    box.appendChild(el("div", { class: "controls" }, [p, f.durationMs ? el("span", { class: "status", text: (f.durationMs / 1000).toFixed(1).replace(".", ",") + " s" }) : null]));
    var pre = preBox(f);
    if (pre) box.appendChild(pre);
    if (f.placeholderNote) box.appendChild(el("p", { class: "status", text: f.placeholderNote }));
    if (opts.decide) {
      decidable.push({ file: f, title: title, card: opts.card });
      var st = fileState(f.sha256);
      var fs = el("fieldset", { class: "decision" }, [el("legend", { text: pre ? "Changer la décision (facultatif)" : "Votre décision pour ce fichier" })]);
      var locked = st.fullPlays < 1 && !pre;
      DECISIONS.forEach(function (d) {
        var r = el("input", { type: "radio", name: "d-" + f.sha256, value: d[0] });
        if (st.decision === d[0]) r.checked = true;
        if (locked) r.disabled = true;
        r.addEventListener("change", function () { st.decision = d[0]; st.updatedAt = new Date().toISOString(); save(); applyFilter(); });
        fs.appendChild(el("label", { class: "choice" }, [r, d[1]]));
      });
      var hint = el("p", { class: "status", text: locked ? "Écoutez une fois jusqu’au bout pour décider." : "" });
      p.addEventListener("fullplay", function () { fs.querySelectorAll("input").forEach(function (i) { i.disabled = false; }); hint.textContent = ""; });
      box.appendChild(fs); box.appendChild(hint);
      var ta = el("textarea", { "aria-label": "Commentaire : " + title, placeholder: "Commentaire (facultatif) : mot, son, liaison, pause, rythme…" });
      ta.value = st.comment || "";
      ta.addEventListener("input", function () { st.comment = ta.value; st.updatedAt = new Date().toISOString(); save(); });
      box.appendChild(ta);
    }
    if (f.license) {
      var lic = el("dl", { class: "issue lic" });
      [["Nature", f.nature], ["Licence", f.license + (f.licenseUrl ? " (" + f.licenseUrl + ")" : "")], ["Auteur", f.author],
        ["Attribution", f.attribution || "non exigée"], ["Page source", f.sourcePage],
        ["Original", f.originalSha256 ? "intact, SHA-256 " + f.originalSha256 : ""], ["Traitement", f.processing],
        ["Vrai animal ? (preuve tirée de la source, non écouté par l’agent)", f.realVsImitation],
        ["Pertinence (métadonnées, non écouté par l’agent)", f.suitability]].forEach(function (r) {
        if (r[1]) { lic.appendChild(el("dt", { text: r[0] })); lic.appendChild(el("dd", { text: r[1] })); }
      });
      box.appendChild(lic);
    }
    box.appendChild(el("p", { class: "sha", text: "SHA-256 " + f.sha256 }));
    return box;
  }
  function pic(p) {
    return el("figure", { class: "pic" }, [el("img", { src: p.src, alt: p.alt || p.label || "", loading: "lazy" }),
      p.label ? el("figcaption", { text: p.label + (p.quantity ? " (" + p.quantity + ")" : "") }) : null]);
  }

  // ---------- activities
  function renderActivities() {
    var main = document.getElementById("acts");
    var grade = null;
    D.activities.forEach(function (act) {
      if (act.grade !== grade) {
        grade = act.grade;
        main.appendChild(el("h2", { class: "section-title", id: "g-" + grade, text: grade + " : activités complètes" }));
      }
      var card = el("section", { class: "act-card", id: "act-" + act.id, "aria-labelledby": "h-" + act.id });
      card.appendChild(el("h3", { id: "h-" + act.id }, [el("span", { class: "grade", text: act.grade }), act.title + " — " + act.activity + " (" + act.date + ")"]));
      card.appendChild(el("p", { class: "expect" }, [el("strong", { text: "Pourquoi cette activité : " }), act.why]));
      card.appendChild(el("p", { class: "status", text: act.lessonId + " · " + act.kind + " · " + act.contentFile }));
      act.steps.forEach(function (st) {
        var s = el("div", { class: "step-cmp", id: "st-" + st.id });
        s.appendChild(el("p", { class: "screen-step", text: st.label }));
        if (st.child) s.appendChild(el("p", { class: "child", text: st.child }));
        if (st.real || st.realMissing) {
          var rs = el("div", { class: "real-step" }, [el("p", { text: st.text })]);
          if (st.real) rs.appendChild(clip(Object.assign({ label: "Enregistrement réel " + (st.real.sampleId || "") }, st.real), act.title + ", " + st.label));
          s.appendChild(rs); card.appendChild(s); return;
        }
        if (st.picture) s.appendChild(pic(st.picture));
        if (st.choices && st.choices.length) {
          var row = el("div", { class: "choices small" });
          st.choices.forEach(function (c) { var f = pic(c); if (st.key === "positive" && c.correct) f.classList.add("correct"); row.appendChild(f); });
          s.appendChild(row);
        }
        s.appendChild(el("p", { class: "text", text: st.text }));
        var tags = [];
        if (st.imitation) tags.push(el("span", { class: "badge badge--imit", text: "Imitation par la voix (pas un vrai animal)" }));
        (st.slots || []).forEach(function (x) { tags.push(el("span", { class: "badge badge--rec", text: x.soundId + " : " + x.nature })); });
        if (tags.length) s.appendChild(el("p", {}, tags));
        var more = el("details", { class: "more" }, [el("summary", { text: "Balisage de narration, SSML et plan phonétique" }),
          el("p", { class: "status", text: "Balisage (champ d’auteur relu ; le texte affiché ne change pas) :" }), el("pre", { class: "code", text: st.markup }),
          el("p", { class: "status", text: "SSML (vue relisible, produite sans la voix) :" }), el("pre", { class: "code", text: st.ssml })]);
        var ol = el("ol");
        (st.plan.segments || []).forEach(function (g) {
          if (g.t === "speech") ol.appendChild(el("li", {}, [g.text + " ", el("code", { class: "ipa", text: "/" + g.phonemes + "/" })]));
          else if (g.t === "pause") ol.appendChild(el("li", { text: "pause " + g.ms + " ms (" + g.kind + ")" }));
          else ol.appendChild(el("li", { text: "emplacement d’enregistrement : " + g.label + " (" + g.soundId + ")" }));
        });
        more.appendChild(ol);
        if (st.plan.rules && st.plan.rules.length) {
          var ul = el("ul");
          st.plan.rules.forEach(function (r) { ul.appendChild(el("li", {}, [r.rule + " « " + r.word + " » ", el("code", { class: "ipa", text: r.from + " → " + r.to }), " — " + r.note])); });
          more.appendChild(ul);
        }
        s.appendChild(more);
        var before = el("div", { class: "col" }, [el("h4", { text: "Avant" })]);
        st.before.forEach(function (b) { before.appendChild(clip(b, act.title + ", " + st.label + ", avant")); });
        var after = el("div", { class: "col col--after" }, [el("h4", { text: "Corrigé 07-D (inchangé en 07-D.1)" })]);
        after.appendChild(clip(st.after, act.title + ", " + st.label + ", corrigé", { decide: true, card: card }));
        s.appendChild(el("div", { class: "cmp" }, [before, after]));
        card.appendChild(s);
      });
      main.appendChild(card);
    });
  }

  // ---------- real sounds
  function renderReal() {
    var root = document.getElementById("real");
    root.appendChild(el("h2", { class: "section-title", id: "real-title", text: "Sons d’animaux réels : vos choix et les candidats restants" }));
    root.appendChild(el("p", { class: "section-intro", text: "Enregistrements d’animaux réels uniquement (jamais une imitation par la voix, jamais un son synthétique). Vos décisions du 9 décembre sont affichées par fichier. Les nouveaux candidats ou ceux pas encore décidés attendent votre écoute. Une licence libre n’est pas une autorisation de droits (porte G4)." }));
    D.realSounds.forEach(function (c) {
      var card = el("article", { class: "item", id: "real-" + c.sound }, [el("h3", { text: c.title })]);
      if (c.usedBy) card.appendChild(el("p", { class: "status", text: "Leçons : " + c.usedBy }));
      if (!c.samples.length) card.appendChild(el("p", { class: "status", text: "Aucun enregistrement réel libre trouvé et téléchargeable sans contourner une restriction : voir la liste de téléchargement manuel (docs/v2-phase07d1/audio/SOURCES-AND-LICENSES-07D1.md)." }));
      var refused = el("details", { class: "more" }, [el("summary", { text: "Fichiers refusés (pour mémoire)" })]);
      var nref = 0;
      c.samples.forEach(function (s) {
        var last = allPre(s).filter(function (p) { return p.decision; }).pop();
        var box = clip(Object.assign({ label: s.sampleId + (s.new07d1 ? " (nouveau 07-D.1)" : s.new07d ? " (nouveau 07-D)" : "") }, s), c.title + " " + s.sampleId, { decide: !last || last.decision !== "refuser", card: card });
        if (last && last.decision === "refuser") { refused.appendChild(box); nref++; } else card.appendChild(box);
      });
      if (nref) card.appendChild(refused);
      if (c.manual && c.manual.length) {
        var md = el("details", { class: "more" }, [el("summary", { text: "À télécharger à la main (" + c.manual.length + ")" })]);
        var ul = el("ul");
        c.manual.forEach(function (m) { ul.appendChild(el("li", {}, [m.site + " : ", el("a", { href: m.pageUrl, rel: "noopener noreferrer", target: "_blank", text: m.title || m.pageUrl }), " — " + (m.licenceAsShownOnPage || "") + (m.whyManual ? " — " + m.whyManual : "")])); });
        md.appendChild(ul); card.appendChild(md);
      }
      root.appendChild(card);
    });
  }

  // ---------- formats (results only, provisional)
  function renderFormats() {
    var root = document.getElementById("formats");
    root.appendChild(el("h2", { class: "section-title", id: "fmt-title", text: "Formats audio : vos deux comparaisons à l’aveugle (résultat, provisoire)" }));
    root.appendChild(el("p", { class: "section-intro", text: "Une seule personne, une écoute par série : ce n’est pas une conclusion. Aucun format n’est adopté ; les originaux sans perte sont conservés ; les essais sur vrais appareils (iPhone/iPad, Android) restent à faire." }));
    [["Série 1 (8 décembre, ordinateur portable)", D.formats.round1], ["Série 2 (9 décembre, casque)", D.formats.round2]].forEach(function (r) {
      if (!r[1] || !r[1].rows) return;
      var tb = el("table", { class: "reveal" }, [el("caption", { text: r[0] }),
        el("tr", {}, [el("th", { text: "Son" }), el("th", { text: "X / Y / Z (clé révélée)" }), el("th", { text: "Différence" }), el("th", { text: "Préférée" })])]);
      r[1].rows.forEach(function (x) {
        tb.appendChild(el("tr", {}, [el("td", { text: x.item }), el("td", { text: Object.keys(x.mapping).map(function (k) { return k + "=" + x.mapping[k]; }).join(" · ") }),
          el("td", { text: x.difference }), el("td", { text: x.difference === "aucune" ? x.preferredLabel + " (aucune différence entendue : sans valeur de préférence)" : x.preferredLabel + " = " + x.preferredVariant })]));
      });
      root.appendChild(el("div", { style: "overflow-x:auto" }, [tb]));
    });
  }

  // ---------- filter, progress, export/import
  function applyFilter() {
    var todo = document.querySelector("input[name=filter]:checked").value === "todo";
    document.querySelectorAll(".step-cmp").forEach(function (s) {
      var sha = s.querySelector(".col--after .clip");
      if (!todo || !sha) { s.hidden = false; return; }
      var f = decidable.filter(function (d) { return d.file.sha256 === sha.getAttribute("data-sha"); })[0];
      s.hidden = !(f && needsListening(f.file));
    });
  }
  function progress() {
    var todo = decidable.filter(function (d) { return needsListening(d.file); }).length;
    var seen = {};
    decidable.forEach(function (d) { seen[d.file.sha256] = 1; });
    document.getElementById("progress").textContent = Object.keys(seen).length + " fichiers à juger · reste à écouter : " + todo;
  }
  function allFiles() {
    var out = [], seen = {};
    function add(f, where) { if (!f || !f.sha256 || seen[f.sha256 + where]) return; seen[f.sha256 + where] = 1; out.push([f, where]); }
    D.activities.forEach(function (a) { a.steps.forEach(function (s) { (s.before || []).forEach(function (b) { add(b, s.id + ":avant"); }); add(s.after, s.id + ":corrige"); if (s.real) add(s.real, s.id + ":reel"); }); });
    D.realSounds.forEach(function (c) { c.samples.forEach(function (s) { add(s, "real:" + c.sound); }); });
    return out;
  }
  function exportJson() {
    var files = allFiles().map(function (x) {
      var f = x[0], st = fileState(f.sha256);
      return { where: x[1], sampleId: f.sampleId || null, kind: f.kind || (f.nature ? "real" : null), sha256: f.sha256,
        decision: st.decision, comment: st.comment, plays: st.plays, fullPlays: st.fullPlays, updatedAt: st.updatedAt, preDecisions: allPre(f) };
    });
    var out = { schema: SCHEMA, pageBuild: D.build, exportedAt: new Date().toISOString(), listener: state.listener, role: state.role,
      device: state.device, rulesVersion: D.pipeline.rulesVersion, lexiconVersion: D.pipeline.lexiconVersion, build07d: D.build07d, ownerExportsPreloaded: D.ownerExports,
      notice: "Décisions d’écoute humaines, par fichier (sha256). Ne s’appliquent à aucun autre fichier. Ni validation pédagogique ni autorisation de publication.",
      files: files };
    var blob = new Blob([JSON.stringify(out, null, 1)], { type: "application/json" });
    var a = el("a", { href: URL.createObjectURL(blob), download: "teka-ecoute-07d1-" + D.build + "-" + out.exportedAt.replace(/[:.]/g, "-") + ".json" });
    document.body.appendChild(a); a.click(); a.remove();
  }
  function importJson(file) {
    var r = new FileReader();
    r.onload = function () {
      var msg = document.getElementById("import-status");
      var d;
      try { d = JSON.parse(r.result); } catch (e) { msg.textContent = "Fichier illisible (JSON invalide)."; return; }
      var bySha = {};
      allFiles().forEach(function (x) { bySha[x[0].sha256] = x[0]; });
      var applied = 0, ignored = 0, known = 0;
      if (d.schema === SCHEMA) {
        (d.files || []).forEach(function (f) {
          if (!bySha[f.sha256]) { ignored++; return; }
          if (!(f.decision || f.comment)) return;
          var st = fileState(f.sha256); st.decision = f.decision; st.comment = f.comment || ""; st.updatedAt = f.updatedAt; applied++;
        });
      } else if (OLDER[d.schema]) {
        (d.files || []).forEach(function (f) {
          if (!bySha[f.sha256]) { ignored++; return; }
          if (!(f.decision || f.comment)) return;
          if (allPre(bySha[f.sha256]).some(function (p) { return p.decision === f.decision && (p.at === f.updatedAt || p.sampleId === f.sampleId); })) { known++; return; }
          (state.imported[f.sha256] = state.imported[f.sha256] || []).push({ from: "import " + OLDER[d.schema] + " (" + (d.listener || "?") + ")",
            sampleId: f.sampleId, decision: f.decision, comment: f.comment, at: f.updatedAt });
          applied++;
        });
      } else { msg.textContent = "Schéma inconnu : " + d.schema + ". Rien n’a été importé."; return; }
      save();
      msg.textContent = "Import : " + applied + " décision(s) appliquée(s) à des fichiers identiques ; " + known +
        " déjà chargée(s) ; " + ignored + " ignorée(s) car le fichier (SHA-256) n’est pas dans cette page.";
      rerender();
    };
    r.readAsText(file);
  }
  function rerender() {
    ["acts", "real", "formats"].forEach(function (id) { document.getElementById(id).textContent = ""; });
    players = []; decidable = [];
    renderActivities(); renderReal(); renderFormats(); applyFilter(); progress();
  }

  ["listener", "role", "device"].forEach(function (k) {
    var n = document.getElementById(k);
    n.value = state[k] || "";
    n.addEventListener("input", function () { state[k] = n.value; save(); });
  });
  document.querySelectorAll("input[name=filter]").forEach(function (r) { r.addEventListener("change", applyFilter); });
  document.getElementById("export-json").addEventListener("click", exportJson);
  document.getElementById("import-json").addEventListener("change", function (e) { if (e.target.files[0]) importJson(e.target.files[0]); e.target.value = ""; });
  document.getElementById("reset").addEventListener("click", function () {
    if (confirm("Effacer toutes vos réponses de ce navigateur ? (Les décisions déjà prises restent affichées.)")) { state = fresh(); save(); location.reload(); }
  });
  document.getElementById("build").textContent = D.build + " (page 07-D " + D.build07d + ")";
  document.getElementById("rerender-note").textContent = D.rerenderNote || "";
  document.getElementById("rules").textContent = D.pipeline.rulesVersion + " · " + D.pipeline.lexiconVersion;
  rerender();
})();
