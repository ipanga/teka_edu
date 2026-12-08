/* Teka V2 Phase 07-A blind voice comparison. No network, no variant names: the page only knows "Version n". */
(function () {
  "use strict";
  var DATA = window.VOICE_COMPARISON;
  var KEY = "teka-voice-07a:" + DATA.build;
  var state = load();
  var audios = [];

  function blank() { return { listener: "", role: "", device: "", items: {} }; }
  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY) || "null");
      if (s && typeof s === "object" && s.items) return s;
    } catch (e) { /* ignore a damaged entry */ }
    return blank();
  }
  function save() { localStorage.setItem(KEY, JSON.stringify(state)); progress(); }
  function itemState(id) {
    if (!state.items[id]) state.items[id] = { preferred: null, noPreference: false, note: "", samples: {}, updatedAt: null };
    return state.items[id];
  }
  function sampleState(it, sid) {
    if (!it.samples[sid]) it.samples[sid] = { plays: 0, unclear: false, comment: "" };
    return it.samples[sid];
  }
  function touch(it) { it.updatedAt = new Date().toISOString(); }
  function el(tag, attrs, text) {
    var e = document.createElement(tag);
    for (var k in attrs || {}) {
      if (k === "class") e.className = attrs[k]; else e.setAttribute(k, attrs[k]);
    }
    if (text != null) e.textContent = text;
    return e;
  }
  function stopAll(except) {
    audios.forEach(function (a) { if (a !== except && !a.paused) { a.pause(); } });
  }
  function allPlayed(item) {
    var it = itemState(item.id);
    return item.samples.every(function (s) { return sampleState(it, s.sampleId).plays > 0; });
  }

  function render() {
    var root = document.getElementById("items");
    root.textContent = "";
    DATA.items.forEach(function (item, n) {
      var it = itemState(item.id);
      var card = el("section", { "class": "item", id: "item-" + item.id, "data-item": item.id, "aria-labelledby": "h-" + item.id });
      var h = el("h2", { id: "h-" + item.id });
      h.appendChild(el("span", { "class": "grade" }, item.grade));
      h.appendChild(document.createTextNode("Phrase " + (n + 1) + " sur " + DATA.items.length + " · " + item.lessonId));
      card.appendChild(h);
      card.appendChild(el("p", { "class": "text", lang: "fr" }, "« " + item.textFr + " »"));
      var hint = el("p", { "class": "status", id: "hint-" + item.id });
      item.samples.forEach(function (s) {
        var ss = sampleState(it, s.sampleId);
        var row = el("div", { "class": "sample" + (ss.unclear ? " unclear" : ""), "data-sample": s.sampleId });
        row.appendChild(el("span", { "class": "label" }, s.label));
        var audio = el("audio", { preload: "auto", src: s.src, "data-sample": s.sampleId });
        audios.push(audio);
        row.appendChild(audio);
        var controls = el("div", { "class": "controls" });
        var play = el("button", { type: "button", "class": "btn play", "aria-pressed": "false" },
          ss.plays ? "Réécouter" : "Écouter");
        play.setAttribute("aria-label", (ss.plays ? "Réécouter " : "Écouter ") + s.label);
        var status = el("span", { "class": "status", "aria-live": "polite" }, ss.plays ? "écoutée " + ss.plays + " fois" : "pas encore écoutée");
        play.addEventListener("click", function () {
          if (!audio.paused) { audio.pause(); return; }
          stopAll(audio);
          audio.currentTime = 0;
          var p = audio.play();
          if (p && p.catch) p.catch(function () { status.textContent = "lecture impossible : réessayez"; });
        });
        audio.addEventListener("playing", function () {
          play.setAttribute("aria-pressed", "true");
          play.textContent = "Pause";
        });
        audio.addEventListener("pause", function () {
          play.setAttribute("aria-pressed", "false");
          play.textContent = "Réécouter";
          play.setAttribute("aria-label", "Réécouter " + s.label);
        });
        audio.addEventListener("ended", function () {
          ss.plays += 1;
          touch(it);
          save();
          status.textContent = "écoutée " + ss.plays + " fois";
          updateChoices();
        });
        audio.addEventListener("error", function () { status.textContent = "fichier illisible"; });
        controls.appendChild(play);
        var pref = el("label", { "class": "choice" });
        var radio = el("input", { type: "radio", name: "pref-" + item.id, value: s.sampleId });
        radio.checked = it.preferred === s.sampleId;
        radio.addEventListener("change", function () {
          it.preferred = s.sampleId; it.noPreference = false; touch(it); save(); refreshCard();
        });
        pref.appendChild(radio);
        pref.appendChild(document.createTextNode("Je préfère"));
        controls.appendChild(pref);
        var un = el("label", { "class": "choice unclear-box" });
        var box = el("input", { type: "checkbox", "class": "unclear-input" });
        box.checked = ss.unclear;
        box.addEventListener("change", function () {
          ss.unclear = box.checked; touch(it); save();
          row.className = "sample" + (ss.unclear ? " unclear" : "");
        });
        un.appendChild(box);
        un.appendChild(document.createTextNode("Pas clair"));
        controls.appendChild(un);
        controls.appendChild(status);
        row.appendChild(controls);
        var c = el("textarea", { "class": "comment", rows: "1", placeholder: "Commentaire (facultatif) : mot, son, liaison, rythme…",
          "aria-label": "Commentaire sur " + s.label });
        c.value = ss.comment;
        c.addEventListener("input", function () { ss.comment = c.value; touch(it); save(); });
        row.appendChild(c);
        card.appendChild(row);
      });
      var np = el("label", { "class": "choice nopref" });
      var npr = el("input", { type: "radio", name: "pref-" + item.id, value: "" });
      npr.checked = it.noPreference;
      npr.addEventListener("change", function () { it.preferred = null; it.noPreference = true; touch(it); save(); refreshCard(); });
      np.appendChild(npr);
      np.appendChild(document.createTextNode("Pas de préférence (équivalentes)"));
      card.appendChild(np);
      card.appendChild(hint);
      var note = el("textarea", { "class": "note-input", rows: "1", placeholder: "Remarque sur la phrase (facultatif)",
        "aria-label": "Remarque sur la phrase " + (n + 1) });
      note.value = it.note;
      note.addEventListener("input", function () { it.note = note.value; touch(it); save(); });
      card.appendChild(note);
      root.appendChild(card);

      function updateChoices() {
        var ok = allPlayed(item);
        card.querySelectorAll("input[type=radio]").forEach(function (r) { r.disabled = !ok; });
        hint.textContent = ok ? "" : "Écoutez les trois versions en entier avant de choisir.";
      }
      function refreshCard() { card.className = "item" + (it.preferred || it.noPreference ? " done" : ""); }
      updateChoices();
      refreshCard();
    });
  }

  function progress() {
    var done = DATA.items.filter(function (i) { var s = state.items[i.id]; return s && (s.preferred || s.noPreference); }).length;
    document.getElementById("progress").textContent = done + " phrase(s) sur " + DATA.items.length + " avec un choix.";
  }

  function rows() {
    var out = [];
    DATA.items.forEach(function (item) {
      var it = itemState(item.id);
      item.samples.forEach(function (s) {
        var ss = sampleState(it, s.sampleId);
        out.push({ build: DATA.build, listener: state.listener, role: state.role, device: state.device,
          utteranceId: item.id, lessonId: item.lessonId, mediaRef: item.mediaRef, grade: item.grade,
          label: s.label, sampleId: s.sampleId, sha256: s.sha256, preferred: it.preferred === s.sampleId,
          noPreference: it.noPreference, unclear: ss.unclear, comment: ss.comment, plays: ss.plays,
          itemNote: it.note, updatedAt: it.updatedAt });
      });
    });
    return out;
  }
  function stamp() { return new Date().toISOString().replace(/[:.]/g, "-"); }
  function download(name, type, text) {
    var url = URL.createObjectURL(new Blob([text], { type: type }));
    var a = el("a", { href: url, download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  function exportJson() {
    var doc = { schema: "teka-v2-voice-comparison-decisions/1", pageBuild: DATA.build, exportedAt: new Date().toISOString(),
      listener: state.listener, role: state.role, device: state.device,
      notice: "Décisions d'écoute humaines, versions anonymes ; à rapprocher de reveal-key.json hors de la page.",
      items: DATA.items.map(function (item) {
        var it = itemState(item.id);
        return { utteranceId: item.id, lessonId: item.lessonId, mediaRef: item.mediaRef, grade: item.grade, textFr: item.textFr,
          preferredSampleId: it.preferred, noPreference: it.noPreference, note: it.note, updatedAt: it.updatedAt,
          samples: item.samples.map(function (s) {
            var ss = sampleState(it, s.sampleId);
            return { label: s.label, sampleId: s.sampleId, sha256: s.sha256, plays: ss.plays, unclear: ss.unclear, comment: ss.comment };
          }) };
      }) };
    download("teka-comparaison-voix-07a-" + DATA.build + "-" + stamp() + ".json", "application/json", JSON.stringify(doc, null, 1) + "\n");
  }
  function csvCell(v) {
    var s = v == null ? "" : String(v);
    return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function exportCsv() {
    var r = rows();
    var cols = Object.keys(r[0]);
    var text = "﻿" + cols.join(",") + "\n" + r.map(function (o) { return cols.map(function (c) { return csvCell(o[c]); }).join(","); }).join("\n") + "\n";
    download("teka-comparaison-voix-07a-" + DATA.build + "-" + stamp() + ".csv", "text/csv", text);
  }

  document.getElementById("build").textContent = DATA.build;
  ["listener", "role", "device"].forEach(function (k) {
    var f = document.getElementById(k);
    f.value = state[k] || "";
    f.addEventListener("input", function () { state[k] = f.value; save(); });
    f.addEventListener("change", function () { state[k] = f.value; save(); });
  });
  document.getElementById("export-json").addEventListener("click", exportJson);
  document.getElementById("export-csv").addEventListener("click", exportCsv);
  document.getElementById("reset").addEventListener("click", function () {
    if (!window.confirm("Effacer toutes vos réponses de ce navigateur ? Exportez-les d'abord si besoin.")) return;
    localStorage.removeItem(KEY);
    state = blank();
    audios = [];
    ["listener", "role", "device"].forEach(function (k) { document.getElementById(k).value = ""; });
    render(); progress();
  });
  render();
  progress();
})();
