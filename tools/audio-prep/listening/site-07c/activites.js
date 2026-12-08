/* Teka 07-C complete activities: static, local, no network. Aperçu, non publié. */
(function () {
  "use strict";
  var D = window.ACTIVITIES_07C;
  var audio = new Audio();
  var run = null; // { act, i, card } while a sequence plays
  var GAP_MS = 700;
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") n.textContent = attrs[k]; else if (k === "class") n.className = attrs[k]; else n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }
  function source() { return document.querySelector("input[name=src]:checked").value; }
  function clipFor(step) {
    if (source() === "lesson") {
      var l = step.audio.filter(function (a) { return a.kind === "lesson"; })[0];
      if (l) return l;
    }
    return step.audio[0];
  }
  function mark(card, i) {
    card.querySelectorAll(".step").forEach(function (s, j) { s.classList.toggle("current", j === i); });
  }
  function stop() {
    audio.pause();
    if (run) { mark(run.card, -1); run.btn.textContent = "▶ Tout écouter"; run.btn.setAttribute("aria-pressed", "false"); }
    run = null;
    document.getElementById("now").textContent = "";
  }
  function playStep(act, card, i) {
    var st = act.steps[i];
    var c = clipFor(st);
    mark(card, i);
    document.getElementById("now").textContent = act.title + " — " + st.label + " : " + c.label;
    audio.src = c.src;
    audio.currentTime = 0;
    var p = audio.play();
    if (p && p.catch) p.catch(function () { stop(); });
  }
  audio.addEventListener("ended", function () {
    if (!run) { return; }
    var next = run.i + 1;
    if (next >= run.act.steps.length) { stop(); document.getElementById("now").textContent = "Activité terminée."; return; }
    run.i = next;
    var r = run;
    setTimeout(function () { if (run === r) playStep(r.act, r.card, r.i); }, GAP_MS);
  });
  function pic(p, cls) {
    return el("figure", { class: cls || "pic" }, [el("img", { src: p.src, alt: p.alt || p.label || "" }),
      p.label ? el("figcaption", { text: p.label + (p.quantity ? " (" + p.quantity + ")" : "") }) : null]);
  }
  var main = document.getElementById("acts");
  D.activities.forEach(function (act) {
    var card = el("section", { class: "act", "aria-labelledby": "h-" + act.id });
    card.appendChild(el("h2", { class: "section-title", id: "h-" + act.id }, [el("span", { class: "grade", text: act.grade }),
      act.title + " — " + act.activity + " (" + act.date + ")"]));
    card.appendChild(el("p", { class: "status", text: act.why + " · " + act.lessonId + " · " + act.kind + " · " + act.contentFile }));
    var all = el("button", { type: "button", class: "btn", "aria-pressed": "false", text: "▶ Tout écouter" });
    all.setAttribute("aria-label", "Tout écouter : " + act.title);
    all.addEventListener("click", function () {
      if (run && run.card === card) { stop(); return; }
      stop();
      run = { act: act, i: 0, card: card, btn: all };
      all.textContent = "■ Arrêter"; all.setAttribute("aria-pressed", "true");
      playStep(act, card, 0);
    });
    card.appendChild(el("div", { class: "actions" }, [all]));
    act.steps.forEach(function (st, i) {
      var s = el("div", { class: "step" }, [el("p", { class: "screen-step", text: (i + 1) + ". " + st.label })]);
      if (st.child) s.appendChild(el("p", { class: "child", text: st.child }));
      if (st.picture) s.appendChild(pic(st.picture, "pic pic--big"));
      if (st.token) s.appendChild(el("div", { class: "token" }, [pic(st.token, "pic pic--small"), el("span", { text: (st.token.supply || "") + " × " + st.token.label })]));
      if (st.model) s.appendChild(el("p", { class: "status", text: "Modèle : " + st.model.quantity }));
      if (st.choices && st.choices.length && st.key !== "intro" && st.key.indexOf("-real") < 0) {
        var row = el("div", { class: "choices" });
        st.choices.forEach(function (c) { var f = pic(c); if (st.key === "positive" && c.correct) f.classList.add("correct"); row.appendChild(f); });
        s.appendChild(row);
      }
      s.appendChild(el("p", { class: "text", text: st.text }));
      var one = el("button", { type: "button", class: "btn btn--quiet", text: "▶ Cet écran" });
      one.setAttribute("aria-label", "Écouter l’écran " + st.label + " : " + act.title);
      one.addEventListener("click", function () { stop(); playStep(act, card, i); });
      s.appendChild(el("div", { class: "actions" }, [one]));
      st.audio.forEach(function (a) {
        var txt = a.label + (a.decision ? " — déjà décidé : " + a.decision + " (" + a.decisionFrom + ")" : "") +
          (a.placeholder ? " — contient un placeholder d’évaluation locale (son synthétique)" : "") +
          (a.attribution ? " — " + a.attribution : "") + " · SHA-256 " + a.sha256.slice(0, 16) + "…";
        s.appendChild(el("p", { class: "status", text: txt }));
      });
      card.appendChild(s);
    });
    main.appendChild(card);
  });
  document.querySelectorAll("input[name=src]").forEach(function (r) { r.addEventListener("change", stop); });
  document.getElementById("build").textContent = D.build;
})();
