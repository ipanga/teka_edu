/* Teka 07-D.1 complete activities: static, local, no network. Aperçu, non publié. */
(function () {
  "use strict";
  var D = window.LISTENING_07D1;
  var audio = new Audio();
  var run = null; // { act, i, card, btn, order }
  var GAP_MS = 700;
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") n.textContent = attrs[k]; else if (k === "class") n.className = attrs[k]; else n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }
  function mode() { return document.querySelector("input[name=src]:checked").value; }
  function clipFor(st) {
    if (st.real) return mode() === "after" ? { src: st.real.src, label: "enregistrement réel " + st.real.sampleId } : null;
    if (st.realMissing) return null;
    if (mode() === "before") {
      var l = st.before.filter(function (b) { return b.kind === "lesson" && b.src; })[0];
      return l ? { src: l.src, label: l.label } : null;
    }
    return { src: st.after.src, label: st.after.label };
  }
  function playable(act) {
    var out = [];
    act.steps.forEach(function (st, i) { if (clipFor(st)) out.push(i); });
    return out;
  }
  function mark(card, i) { card.querySelectorAll(".step").forEach(function (s, j) { s.classList.toggle("current", j === i); }); }
  function stop() {
    audio.pause();
    if (run) { mark(run.card, -1); run.btn.textContent = "▶ Tout écouter"; run.btn.setAttribute("aria-pressed", "false"); }
    run = null;
    document.getElementById("now").textContent = "";
  }
  function playStep(act, card, i) {
    var st = act.steps[i], c = clipFor(st);
    mark(card, i);
    document.getElementById("now").textContent = act.title + " — " + st.label + " : " + c.label;
    audio.src = c.src;
    audio.currentTime = 0;
    var p = audio.play();
    if (p && p.catch) p.catch(function () { stop(); });
  }
  audio.addEventListener("ended", function () {
    if (!run) return;
    run.k++;
    if (run.k >= run.order.length) { stop(); document.getElementById("now").textContent = "Activité terminée."; return; }
    var r = run;
    setTimeout(function () { if (run === r) playStep(r.act, r.card, r.order[r.k]); }, GAP_MS);
  });
  function pic(p, cls) {
    return el("figure", { class: cls || "pic" }, [el("img", { src: p.src, alt: p.alt || p.label || "", loading: "lazy" }),
      p.label ? el("figcaption", { text: p.label + (p.quantity ? " (" + p.quantity + ")" : "") }) : null]);
  }
  var main = document.getElementById("acts");
  D.activities.forEach(function (act) {
    var card = el("section", { class: "act", "aria-labelledby": "h-" + act.id });
    card.appendChild(el("h2", { class: "section-title", id: "h-" + act.id }, [el("span", { class: "grade", text: act.grade }),
      act.title + " — " + act.activity + " (" + act.date + ")"]));
    card.appendChild(el("p", { class: "status", text: act.why }));
    var all = el("button", { type: "button", class: "btn", "aria-pressed": "false", text: "▶ Tout écouter" });
    all.setAttribute("aria-label", "Tout écouter : " + act.title);
    all.addEventListener("click", function () {
      if (run && run.card === card) { stop(); return; }
      stop();
      run = { act: act, k: 0, card: card, btn: all, order: playable(act) };
      if (!run.order.length) { stop(); return; }
      all.textContent = "■ Arrêter"; all.setAttribute("aria-pressed", "true");
      playStep(act, card, run.order[0]);
    });
    card.appendChild(el("div", { class: "actions" }, [all]));
    act.steps.forEach(function (st, i) {
      var s = el("div", { class: "step" }, [el("p", { class: "screen-step", text: (i + 1) + ". " + st.label })]);
      if (st.child) s.appendChild(el("p", { class: "child", text: st.child }));
      if (st.picture) s.appendChild(pic(st.picture, "pic pic--big"));
      if (st.choices && st.choices.length) {
        var row = el("div", { class: "choices small" });
        st.choices.forEach(function (c) { var f = pic(c); if (st.key === "positive" && c.correct) f.classList.add("correct"); row.appendChild(f); });
        s.appendChild(row);
      }
      s.appendChild(el("p", { class: st.real || st.realMissing ? "status" : "text", text: st.text }));
      if (st.real) s.appendChild(el("p", { class: "status", text: "Enregistrement réel " + st.real.sampleId + " (" + st.real.license + ", " + st.real.author + ") — joué seulement dans la version corrigée." }));
      if (st.imitation) s.appendChild(el("p", {}, [el("span", { class: "badge badge--imit", text: "Imitation par la voix (pas un vrai animal)" })]));
      if (st.after && st.after.placeholder) s.appendChild(el("p", {}, [el("span", { class: "badge badge--rec", text: "candidat de test local (son synthétique)" })]));
      var one = el("button", { type: "button", class: "btn btn--quiet", text: "▶ Cet écran" });
      one.setAttribute("aria-label", "Écouter l’écran " + st.label + " : " + act.title);
      one.addEventListener("click", function () { stop(); if (clipFor(st)) playStep(act, card, i); });
      s.appendChild(el("div", { class: "actions" }, [one]));
      card.appendChild(s);
    });
    main.appendChild(card);
  });
  document.querySelectorAll("input[name=src]").forEach(function (r) { r.addEventListener("change", stop); });
  document.getElementById("build").textContent = D.build;
})();
