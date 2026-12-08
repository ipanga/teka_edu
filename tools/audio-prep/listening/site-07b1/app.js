/* Teka 07-B.1 review page. Static, local; answers live in localStorage until exported. No network requests. */
(function () {
  "use strict";
  var D = window.LISTENING_07B1;
  var KEY = "teka-ecoute-07b1-" + D.build;
  var SCHEMA = "teka-v2-listening-07b1-decisions/1";
  var DECISIONS = [["accepter", "Accepter"], ["refuser", "Refuser"], ["a_regenerer", "À regénérer"]];
  var PRE_LABEL = { correct: "Correct", a_corriger: "À corriger" };
  var state = load();
  var players = [];

  function load() {
    try { return JSON.parse(localStorage.getItem(KEY)) || fresh(); } catch (e) { return fresh(); }
  }
  function fresh() { return { listener: "", role: "", device: "", files: {}, formats: {}, cards: {}, imported: {} }; }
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
  function allPre(s) { return (s.preDecisions || []).concat(state.imported[s.sha256] || []); }
  var TO_DECIDE = { corrected: 1, dsp: 1, real: 1 };  // originals and previous candidates are references
  function needsListening(s) { return !!TO_DECIDE[s.role] && !fileState(s.sha256).decision && !allPre(s).some(function (p) { return p.decision; }); }
  function isRegen(s) {
    var f = fileState(s.sha256);
    if (f.decision) return f.decision === "a_regenerer";
    return allPre(s).some(function (p) { return p.decision === "a_corriger" || p.decision === "a_regenerer"; });
  }

  // ---------- audio player (one at a time)
  function player(src, sha, labelText) {
    var a = new Audio();
    a.preload = "none";
    a.src = src;
    var wrap = el("span", { class: "player" });
    var play = el("button", { type: "button", class: "btn", "aria-pressed": "false", text: "▶ Écouter" });
    play.setAttribute("aria-label", "Écouter : " + labelText);
    var again = el("button", { type: "button", class: "btn btn--quiet", text: "↺ Réécouter" });
    again.setAttribute("aria-label", "Réécouter depuis le début : " + labelText);
    function stopOthers() { players.forEach(function (p) { if (p !== a) { p.pause(); } }); }
    play.addEventListener("click", function () {
      if (a.paused) { stopOthers(); a.play(); if (sha) { fileState(sha).plays++; save(); } } else a.pause();
    });
    again.addEventListener("click", function () { stopOthers(); a.currentTime = 0; a.play(); if (sha) { fileState(sha).plays++; save(); } });
    a.addEventListener("play", function () { play.textContent = "❚❚ Pause"; play.setAttribute("aria-pressed", "true"); });
    a.addEventListener("pause", function () { play.textContent = "▶ Écouter"; play.setAttribute("aria-pressed", "false"); });
    a.addEventListener("ended", function () {
      if (sha) { fileState(sha).fullPlays++; save(); wrap.dispatchEvent(new Event("fullplay")); }
    });
    players.push(a);
    wrap.appendChild(play); wrap.appendChild(again);
    return wrap;
  }

  // ---------- samples
  function renderSample(item, s) {
    var f = fileState(s.sha256);
    var box = el("div", { class: "sample role-" + s.role, "data-sha": s.sha256 });
    var badgeClass = { original: "badge--orig", previous: "badge--orig", corrected: "badge--new", dsp: "badge--rec", real: "badge--real" }[s.role] || "";
    box.appendChild(el("div", { class: "label" }, [el("span", { class: "badge " + badgeClass, text: s.roleLabel })]));
    var p = player(s.src, s.sha256, item.title + ", " + s.roleLabel);
    box.appendChild(el("div", { class: "controls" }, [p, el("span", { class: "status", text: (s.durationMs / 1000).toFixed(1).replace(".", ",") + " s" })]));
    var pres = allPre(s);
    if (pres.length) {
      var pre = el("div", { class: "pre" });
      pres.forEach(function (x) {
        pre.appendChild(el("p", {}, [el("strong", { text: "Déjà décidé" }), " (" + x.from + ") : " +
          (x.decision ? (PRE_LABEL[x.decision] || x.decision) : "pas de décision") + (x.comment ? " — « " + x.comment + " »" : "")]));
      });
      pre.appendChild(el("p", { class: "status", text: "Cette décision vaut pour ce fichier exact. Vous pouvez la confirmer ou la changer ci-dessous." }));
      box.appendChild(pre);
    }
    var fs = el("fieldset", { class: "decision" }, [el("legend", { text: "Votre décision pour ce fichier" })]);
    var locked = f.fullPlays < 1 && !pres.length;
    DECISIONS.forEach(function (d) {
      var r = el("input", { type: "radio", name: "d-" + s.sha256 + "-" + s.sampleId, value: d[0] });
      if (f.decision === d[0]) r.checked = true;
      if (locked) r.disabled = true;
      r.addEventListener("change", function () { f.decision = d[0]; f.updatedAt = new Date().toISOString(); save(); applyFilter(); });
      fs.appendChild(el("label", { class: "choice" }, [r, d[1]]));
    });
    var hint = el("p", { class: "status", text: locked ? "Écoutez une fois jusqu’au bout pour décider." : "" });
    p.addEventListener("fullplay", function () {
      fs.querySelectorAll("input").forEach(function (i) { i.disabled = false; }); hint.textContent = "";
    });
    box.appendChild(fs);
    box.appendChild(hint);
    var ta = el("textarea", { "aria-label": "Commentaire pour " + s.roleLabel + " : " + item.title, placeholder: "Commentaire (facultatif) : mot, son, liaison, pause, rythme…" });
    ta.value = f.comment || "";
    ta.addEventListener("input", function () { f.comment = ta.value; f.updatedAt = new Date().toISOString(); save(); });
    box.appendChild(el("div", { class: "comment" }, [ta]));
    if (s.license) {
      box.appendChild(el("p", { class: "status", text: "Licence : " + s.license + " · auteur : " + (s.author || "?") +
        (s.attribution ? " · attribution : " + s.attribution : "") + " · source : " + (s.sourcePage || "?") +
        ". Une licence libre n’est pas une autorisation de droits : décision de l’owner par fichier." }));
    }
    if (s.dsp) box.appendChild(el("p", { class: "status", text: "Son synthétique fabriqué localement (" + s.dsp.method + ") : ce n’est pas une voix humaine." }));
    if (s.plan) box.appendChild(planBox(s.plan));
    box.appendChild(el("p", { class: "sha", text: "SHA-256 " + s.sha256 }));
    return box;
  }
  function planBox(plan) {
    var d = el("details", { class: "plan" }, [el("summary", { text: "Plan phonétique" })]);
    var ol = el("ol");
    plan.segments.forEach(function (g) {
      if (g.t === "speech") ol.appendChild(el("li", {}, [g.text + " ", el("code", { class: "ipa", text: "/" + g.phonemes + "/" })]));
      else if (g.t === "pause") ol.appendChild(el("li", { text: "pause " + g.ms + " ms (" + g.kind + ")" }));
      else ol.appendChild(el("li", { text: "son à enregistrer : " + g.label + " (" + g.request + ")" }));
    });
    d.appendChild(ol);
    if (plan.rules && plan.rules.length) {
      var ul = el("ul");
      plan.rules.forEach(function (r) { ul.appendChild(el("li", {}, [r.rule + " « " + r.word + " » ", el("code", { class: "ipa", text: r.from + " → " + r.to }), " — " + r.note])); });
      d.appendChild(ul);
    }
    return d;
  }

  // ---------- items
  function renderItem(it) {
    var card = el("article", { class: "item" + (it.card ? " card-rec" : ""), id: "item-" + it.id, "aria-labelledby": "t-" + it.id });
    card.appendChild(el("h3", { id: "t-" + it.id }, [it.grade ? el("span", { class: "grade", text: it.grade }) : null, it.id + " · " + it.title]));
    if (it.text) card.appendChild(el("p", { class: "text" }, [el("span", { class: "sr", text: "Texte affiché : " }), it.text]));
    if (it.issue) {
      var iss = el("dl", { class: "issue" });
      [["Signalé", it.issue.reported], ["Cause", it.issue.cause], ["Correction", it.issue.fix]].forEach(function (r) {
        if (r[1]) { iss.appendChild(el("dt", { text: r[0] })); iss.appendChild(el("dd", { text: r[1] })); }
      });
      card.appendChild(iss);
    }
    if (it.expect) card.appendChild(el("p", { class: "expect" }, [el("strong", { text: "Attendu : " }), it.expect]));
    if (it.owner07a && it.owner07a.comments && it.owner07a.comments.length) {
      var o = el("div", { class: "owner" }, [el("strong", { text: "Vos commentaires 07-A : " })]);
      it.owner07a.comments.forEach(function (c) { if (c.comment) o.appendChild(el("p", {}, ["Version " + c.variant + " : ", el("q", { text: c.comment })])); });
      card.appendChild(o);
    }
    if (it.card) {
      card.appendChild(el("p", {}, [el("span", { class: "badge badge--rec", text: "À enregistrer" }), it.label + " — " + it.spec]));
      card.appendChild(el("p", { class: "status", text: "Pourquoi : " + it.why + ". Demande " + it.request + "." }));
      if (it.ownerComment07b) card.appendChild(el("p", { class: "owner" }, ["Votre commentaire 07-B : ", el("q", { text: it.ownerComment07b })]));
      var ta = el("textarea", { "aria-label": "Commentaire pour la fiche " + it.title });
      ta.value = state.cards[it.id] || "";
      ta.addEventListener("input", function () { state.cards[it.id] = ta.value; save(); });
      card.appendChild(ta);
    }
    (it.samples || []).forEach(function (s) { card.appendChild(renderSample(it, s)); });
    return card;
  }
  function render() {
    var main = document.getElementById("items");
    var sec = {};
    D.sections.forEach(function (s) { sec[s.id] = s; });
    var cur = null;
    D.items.forEach(function (it) {
      if (it.section !== cur) {
        cur = it.section;
        var s = sec[cur] || { title: cur, intro: "" };
        main.appendChild(el("h2", { class: "section-title", id: "s-" + cur, text: cur + ". " + s.title }));
        if (s.intro) main.appendChild(el("p", { class: "section-intro", text: s.intro }));
      }
      main.appendChild(renderItem(it));
    });
    renderFormats();
    document.getElementById("build").textContent = D.build;
  }

  // ---------- blind format comparison
  function renderFormats() {
    var root = document.getElementById("formats");
    root.appendChild(el("h2", { class: "section-title", id: "fmt-title", text: "Z. Comparaison à l’aveugle des formats (casque conseillé)" }));
    root.appendChild(el("p", { class: "section-intro", text: "Pour chaque phrase, trois versions X, Y, Z dans un ordre caché : l’original sans perte et deux versions compressées. Dites si vous entendez une différence et laquelle vous préférez. La clé n’est pas dans cette page." }));
    D.formats.forEach(function (f) {
      var st = state.formats[f.id] || (state.formats[f.id] = { difference: "", preferred: "", comment: "" });
      var card = el("article", { class: "item", id: "item-" + f.id }, [el("h3", { text: f.id + " · " + f.title })]);
      if (f.text) card.appendChild(el("p", { class: "text", text: f.text }));
      f.versions.forEach(function (v) {
        card.appendChild(el("div", { class: "sample" }, [el("div", { class: "label", text: "Version " + v.label }), player(v.src, null, "version " + v.label)]));
      });
      function group(name, legend, opts) {
        var fs = el("fieldset", { class: "decision" }, [el("legend", { text: legend })]);
        opts.forEach(function (o) {
          var r = el("input", { type: "radio", name: f.id + "-" + name, value: o[0] });
          if (st[name] === o[0]) r.checked = true;
          r.addEventListener("change", function () { st[name] = o[0]; st.updatedAt = new Date().toISOString(); save(); });
          fs.appendChild(el("label", { class: "choice" }, [r, o[1]]));
        });
        return fs;
      }
      card.appendChild(group("difference", "Différence entendue ?", [["aucune", "Aucune"], ["legere", "Légère"], ["nette", "Nette"]]));
      card.appendChild(group("preferred", "Version préférée", [["X", "X"], ["Y", "Y"], ["Z", "Z"], ["egal", "Pas de préférence"]]));
      var ta = el("textarea", { "aria-label": "Commentaire " + f.id });
      ta.value = st.comment || "";
      ta.addEventListener("input", function () { st.comment = ta.value; save(); });
      card.appendChild(ta);
      root.appendChild(card);
    });
  }

  // ---------- filter + progress
  function applyFilter() {
    var mode = document.querySelector("input[name=filter]:checked").value;
    D.items.forEach(function (it) {
      var card = document.getElementById("item-" + it.id);
      var ss = it.samples || [];
      var show = mode === "all" ||
        (mode === "todo" && (it.card ? !it.ownerComment07b : ss.some(needsListening))) ||
        (mode === "regen" && ss.some(isRegen));
      card.hidden = !show;
    });
    document.getElementById("formats").hidden = mode === "regen";
  }
  function progress() {
    var n = 0, todo = 0, regen = 0;
    D.items.forEach(function (it) { (it.samples || []).forEach(function (s) { n++; if (needsListening(s)) todo++; if (isRegen(s)) regen++; }); });
    document.getElementById("progress").textContent = n + " enregistrements · reste à écouter : " + todo + " · à regénérer : " + regen;
  }

  // ---------- export / import
  function exportJson() {
    var files = [];
    D.items.forEach(function (it) {
      (it.samples || []).forEach(function (s) {
        var f = fileState(s.sha256);
        files.push({ itemId: it.id, sampleId: s.sampleId, role: s.role, sha256: s.sha256, decision: f.decision,
          comment: f.comment, plays: f.plays, fullPlays: f.fullPlays, updatedAt: f.updatedAt, preDecisions: allPre(s) });
      });
    });
    var out = { schema: SCHEMA, pageBuild: D.build, exportedAt: new Date().toISOString(), listener: state.listener,
      role: state.role, device: state.device, ownerExportPreloaded: D.ownerExport,
      notice: "Décisions d’écoute humaines, par fichier (sha256). Ne s’appliquent à aucun autre fichier. Ni validation pédagogique ni autorisation de publication.",
      files: files, cards: state.cards, formats: state.formats };
    var blob = new Blob([JSON.stringify(out, null, 1)], { type: "application/json" });
    var a = el("a", { href: URL.createObjectURL(blob), download: "teka-ecoute-07b1-" + D.build + "-" + out.exportedAt.replace(/[:.]/g, "-") + ".json" });
    document.body.appendChild(a); a.click(); a.remove();
  }
  function importJson(file) {
    var r = new FileReader();
    r.onload = function () {
      var msg = document.getElementById("import-status");
      var d;
      try { d = JSON.parse(r.result); } catch (e) { msg.textContent = "Fichier illisible (JSON invalide)."; return; }
      var bySha = {};
      D.items.forEach(function (it) { (it.samples || []).forEach(function (s) { bySha[s.sha256] = s; }); });
      var applied = 0, ignored = 0;
      if (d.schema === SCHEMA) {
        (d.files || []).forEach(function (f) {
          if (!bySha[f.sha256] || !(f.decision || f.comment)) { if (!bySha[f.sha256]) ignored++; return; }
          var st = fileState(f.sha256);
          st.decision = f.decision; st.comment = f.comment || ""; st.updatedAt = f.updatedAt; applied++;
        });
        Object.keys(d.formats || {}).forEach(function (k) { state.formats[k] = d.formats[k]; });
        Object.keys(d.cards || {}).forEach(function (k) { state.cards[k] = d.cards[k]; });
      } else if (d.schema === "teka-v2-listening-07b-decisions/1") {
        (d.items || []).forEach(function (it) {
          (it.samples || []).forEach(function (s) {
            if (!bySha[s.sha256]) { ignored++; return; }
            if (!(s.decision || s.comment)) return;
            var known = (bySha[s.sha256].preDecisions || []).some(function (p) { return p.sampleId === s.sampleId && p.at === s.updatedAt; });
            if (known) return;
            (state.imported[s.sha256] = state.imported[s.sha256] || []).push({ from: "import 07-B (" + (d.listener || "?") + ")",
              sampleId: s.sampleId, decision: s.decision, comment: s.comment, at: s.updatedAt });
            applied++;
          });
        });
      } else { msg.textContent = "Schéma inconnu : " + d.schema + ". Rien n’a été importé."; return; }
      save();
      msg.textContent = "Import : " + applied + " décision(s) appliquée(s) à des fichiers identiques ; " + ignored +
        " ignorée(s) car le fichier (SHA-256) n’est pas dans cette page. Rechargement de l’affichage…";
      document.getElementById("items").textContent = ""; document.getElementById("formats").textContent = "";
      players = []; render(); applyFilter();
    };
    r.readAsText(file);
  }

  // ---------- init
  ["listener", "role", "device"].forEach(function (k) {
    var n = document.getElementById(k);
    n.value = state[k] || "";
    n.addEventListener("input", function () { state[k] = n.value; save(); });
  });
  document.querySelectorAll("input[name=filter]").forEach(function (r) { r.addEventListener("change", applyFilter); });
  document.getElementById("export-json").addEventListener("click", exportJson);
  document.getElementById("import-json").addEventListener("change", function (e) { if (e.target.files[0]) importJson(e.target.files[0]); e.target.value = ""; });
  document.getElementById("reset").addEventListener("click", function () {
    if (confirm("Effacer toutes vos réponses de ce navigateur ? (Les décisions du 8 décembre restent affichées.)")) {
      state = fresh(); save(); location.reload();
    }
  });
  render(); applyFilter(); progress();
})();
