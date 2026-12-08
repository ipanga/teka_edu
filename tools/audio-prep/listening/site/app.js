/* Teka V2 Phase 07-B listening page. No network. Decisions are per file (sha256) and stay local until exported. */
(function () {
  "use strict";
  var DATA = window.LISTENING_07B;
  var KEY = "teka-listening-07b:" + DATA.build;
  var state = load();
  var audios = [];

  function blank() { return { listener: "", role: "", device: "", samples: {}, cards: {} }; }
  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY) || "null");
      if (s && typeof s === "object" && s.samples) return s;
    } catch (e) { /* ignore a damaged entry */ }
    return blank();
  }
  function save() { localStorage.setItem(KEY, JSON.stringify(state)); progress(); }
  function sstate(s) {
    var k = s.sampleId + ":" + s.sha256;
    if (!state.samples[k]) state.samples[k] = { plays: 0, decision: null, comment: "", updatedAt: null };
    return state.samples[k];
  }
  function cstate(id) {
    if (!state.cards[id]) state.cards[id] = { comment: "", updatedAt: null };
    return state.cards[id];
  }
  function el(tag, attrs, text) {
    var e = document.createElement(tag);
    for (var k in attrs || {}) {
      if (k === "class") e.className = attrs[k]; else e.setAttribute(k, attrs[k]);
    }
    if (text != null) e.textContent = text;
    return e;
  }
  function stopAll(except) { audios.forEach(function (a) { if (a !== except && !a.paused) a.pause(); }); }

  function planBlock(s) {
    var d = el("details", { "class": "plan" });
    d.appendChild(el("summary", null, "Plan phonétique"));
    if (s.plan) {
      var ol = el("ol");
      s.plan.segments.forEach(function (g) {
        var li = el("li");
        if (g.t === "speech") {
          li.appendChild(document.createTextNode("« " + g.text + " » → "));
          li.appendChild(el("code", { lang: "und-fonipa" }, g.phonemes));
        } else if (g.t === "pause") {
          li.textContent = "pause " + g.ms + " ms (" + g.kind + ")";
        } else {
          li.textContent = "À ENREGISTRER : " + g.label + " (" + g.request + ") — silence dans cet aperçu";
        }
        ol.appendChild(li);
      });
      d.appendChild(ol);
      if (s.plan.rules.length) {
        d.appendChild(el("p", null, "Règles appliquées :"));
        var ul = el("ul");
        s.plan.rules.forEach(function (r) {
          var li = el("li");
          li.appendChild(document.createTextNode(r.rule + " — « " + r.word + " » : "));
          li.appendChild(el("code", null, r.from));
          li.appendChild(document.createTextNode(" → "));
          li.appendChild(el("code", null, r.to));
          li.appendChild(document.createTextNode((r.changed ? "" : " (inchangé)") + ". " + r.note));
          ul.appendChild(li);
        });
        d.appendChild(ul);
      }
      if (s.plan.disabledRules.length) d.appendChild(el("p", null, "Règles désactivées pour cet échantillon : " + s.plan.disabledRules.join(", ")));
    } else if (s.info) {
      var info = s.info;
      d.appendChild(el("p", null, "Phonèmes par défaut (espeak-ng, sans correction) :"));
      (Array.isArray(info.phonemes) ? info.phonemes : [info.phonemes]).forEach(function (p) {
        d.appendChild(el("code", { lang: "und-fonipa" }, Array.isArray(p) ? p.join(" | ") : p));
        d.appendChild(el("br"));
      });
      var bits = [];
      if (info.voice) bits.push("voix " + info.voice);
      if (info.settings && info.settings.lengthScale) bits.push("vitesse (length_scale) " + JSON.stringify(info.settings.lengthScale));
      if (info.lengthScale) bits.push("length_scale " + info.lengthScale);
      if (info.lessonSha256) bits.push("fichier de leçon " + info.lessonSha256.slice(0, 12));
      if (info.gainDb != null) bits.push("gain " + info.gainDb + " dB");
      d.appendChild(el("p", null, bits.join(" · ")));
    }
    d.appendChild(el("p", { "class": "sha" }, "SHA-256 " + s.sha256));
    return d;
  }

  function sampleRow(item, s) {
    var ss = sstate(s);
    var row = el("div", { "class": "sample role-" + s.role, "data-sample": s.sampleId });
    var lab = el("span", { "class": "label" });
    lab.appendChild(el("span", { "class": "badge " + (s.role === "original" ? "badge--orig" : "badge--new") },
      s.role === "original" ? "Original" : "07-B"));
    lab.appendChild(document.createTextNode(s.label));
    row.appendChild(lab);
    var audio = el("audio", { preload: "auto", src: s.src, "data-sample": s.sampleId, "data-sha": s.sha256 });
    audios.push(audio);
    row.appendChild(audio);
    var controls = el("div", { "class": "controls" });
    var play = el("button", { type: "button", "class": "btn play", "aria-pressed": "false",
      "aria-label": (ss.plays ? "Réécouter " : "Écouter ") + s.label + " — " + item.title }, ss.plays ? "Réécouter" : "Écouter");
    var status = el("span", { "class": "status", "aria-live": "polite" }, ss.plays ? "écouté " + ss.plays + " fois" : "pas encore écouté");
    play.addEventListener("click", function () {
      if (!audio.paused) { audio.pause(); return; }
      stopAll(audio);
      audio.currentTime = 0;
      var p = audio.play();
      if (p && p.catch) p.catch(function () { status.textContent = "lecture impossible : réessayez"; });
    });
    audio.addEventListener("playing", function () { play.setAttribute("aria-pressed", "true"); play.textContent = "Pause"; });
    audio.addEventListener("pause", function () { play.setAttribute("aria-pressed", "false"); play.textContent = "Réécouter"; });
    audio.addEventListener("ended", function () {
      ss.plays += 1; ss.updatedAt = new Date().toISOString(); save();
      status.textContent = "écouté " + ss.plays + " fois"; update();
    });
    audio.addEventListener("error", function () { status.textContent = "fichier illisible"; });
    controls.appendChild(play);
    var dec = el("span", { "class": "decision", role: "radiogroup", "aria-label": "Décision pour " + s.label });
    var radios = [];
    [["correct", "Correct"], ["a_corriger", "À corriger"]].forEach(function (o) {
      var l = el("label", { "class": "choice" });
      var r = el("input", { type: "radio", name: "dec-" + s.sampleId, value: o[0] });
      r.checked = ss.decision === o[0];
      r.addEventListener("change", function () { ss.decision = o[0]; ss.updatedAt = new Date().toISOString(); save(); });
      radios.push(r);
      l.appendChild(r); l.appendChild(document.createTextNode(o[1]));
      dec.appendChild(l);
    });
    controls.appendChild(dec);
    controls.appendChild(status);
    row.appendChild(controls);
    var c = el("textarea", { "class": "comment", rows: "1", placeholder: "Commentaire : mot, son, liaison, pause, rythme…",
      "aria-label": "Commentaire sur " + s.label + " — " + item.title });
    c.value = ss.comment;
    c.addEventListener("input", function () { ss.comment = c.value; ss.updatedAt = new Date().toISOString(); save(); });
    row.appendChild(c);
    row.appendChild(planBlock(s));
    function update() { radios.forEach(function (r) { r.disabled = ss.plays === 0; }); }
    update();
    return row;
  }

  function render() {
    var root = document.getElementById("items");
    root.textContent = "";
    var n = 0;
    DATA.sections.forEach(function (sec) {
      var list = DATA.items.filter(function (i) { return i.section === sec.id; });
      if (!list.length) return;
      root.appendChild(el("h2", { "class": "section-title", id: "sec-" + sec.id }, sec.id + ". " + sec.title));
      root.appendChild(el("p", { "class": "section-intro" }, sec.intro));
      list.forEach(function (item) {
        n += 1;
        var card = el("section", { "class": "item" + (item.card ? " card-rec" : ""), id: "item-" + item.id,
          "data-item": item.id, "aria-labelledby": "h-" + item.id });
        var h = el("h3", { id: "h-" + item.id, "class": "item-h" });
        if (item.grade) h.appendChild(el("span", { "class": "grade" }, item.grade));
        if (item.card) h.appendChild(el("span", { "class": "badge badge--rec" }, "À enregistrer"));
        h.appendChild(document.createTextNode(n + ". " + item.title));
        card.appendChild(h);
        if (item.card) {
          card.appendChild(el("p", { "class": "text" }, item.label));
          card.appendChild(el("p", null, "Statut : needs_recording (" + item.request + "). Spécification : " + item.spec + "."));
          card.appendChild(el("p", { "class": "note" }, "Pourquoi : " + item.why));
          card.appendChild(el("p", { "class": "note" }, "Autorisation requise : " + item.authorization));
          var cs = cstate(item.id);
          var t = el("textarea", { "class": "comment", rows: "1", placeholder: "Remarque (source possible, personne à enregistrer…)",
            "aria-label": "Remarque sur " + item.title });
          t.value = cs.comment;
          t.addEventListener("input", function () { cs.comment = t.value; cs.updatedAt = new Date().toISOString(); save(); });
          card.appendChild(t);
          root.appendChild(card);
          return;
        }
        var src = item.source || {};
        var srcText = src.mediaRef ? (src.lessonId + " · " + src.mediaRef) : (src.constructed ? "Phrase construite (pas un texte de leçon)" : "Diagnostic");
        card.appendChild(el("p", { "class": "status" }, srcText));
        card.appendChild(el("p", { "class": "text", lang: "fr" }, "« " + item.text + " »"));
        if (item.owner07a && item.owner07a.comments.length) {
          var o = el("div", { "class": "owner" });
          o.appendChild(el("strong", null, "Remarques de l’owner (07-A, mot pour mot) : "));
          item.owner07a.comments.forEach(function (c) {
            var p = el("p");
            p.appendChild(document.createTextNode("Version " + c.variant + (c.unclear ? " (pas clair)" : "") + " : "));
            if (c.comment) p.appendChild(el("q", null, c.comment));
            o.appendChild(p);
          });
          card.appendChild(o);
        }
        if (item.expect) card.appendChild(el("p", { "class": "expect" }, "Attendu : " + item.expect));
        item.samples.forEach(function (s) { card.appendChild(sampleRow(item, s)); });
        root.appendChild(card);
      });
    });
  }

  function allSamples() {
    var out = [];
    DATA.items.forEach(function (i) { (i.samples || []).forEach(function (s) { out.push([i, s]); }); });
    return out;
  }
  function progress() {
    var all = allSamples();
    var done = all.filter(function (p) { return sstate(p[1]).decision; }).length;
    document.getElementById("progress").textContent = done + " enregistrement(s) sur " + all.length + " avec une décision.";
  }
  function stamp() { return new Date().toISOString().replace(/[:.]/g, "-"); }
  function download(name, type, text) {
    var url = URL.createObjectURL(new Blob([text], { type: type }));
    var a = el("a", { href: url, download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  function exportJson() {
    var doc = { schema: "teka-v2-listening-07b-decisions/1", pageBuild: DATA.build, exportedAt: new Date().toISOString(),
      listener: state.listener, role: state.role, device: state.device,
      notice: "Décisions d'écoute humaines, par fichier (sha256). Ne s'appliquent à aucun autre fichier. Ni validation pédagogique ni autorisation de publication.",
      items: DATA.items.map(function (item) {
        var o = { itemId: item.id, section: item.section, title: item.title, textFr: item.text || null };
        if (item.card) { o.soundId = item.soundId; o.status = item.status; o.comment = cstate(item.id).comment; return o; }
        o.samples = item.samples.map(function (s) {
          var ss = sstate(s);
          return { sampleId: s.sampleId, role: s.role, sha256: s.sha256, decision: ss.decision, comment: ss.comment,
            plays: ss.plays, updatedAt: ss.updatedAt };
        });
        return o;
      }) };
    download("teka-ecoute-07b-" + DATA.build + "-" + stamp() + ".json", "application/json", JSON.stringify(doc, null, 1) + "\n");
  }

  document.getElementById("build").textContent = DATA.build;
  ["listener", "role", "device"].forEach(function (k) {
    var f = document.getElementById(k);
    f.value = state[k] || "";
    f.addEventListener("input", function () { state[k] = f.value; save(); });
    f.addEventListener("change", function () { state[k] = f.value; save(); });
  });
  document.getElementById("export-json").addEventListener("click", exportJson);
  document.getElementById("reset").addEventListener("click", function () {
    if (!window.confirm("Effacer toutes vos réponses de ce navigateur ? Exportez-les d'abord si besoin.")) return;
    localStorage.removeItem(KEY);
    state = blank(); audios = [];
    ["listener", "role", "device"].forEach(function (k) { document.getElementById(k).value = ""; });
    render(); progress();
  });
  render();
  progress();
})();
