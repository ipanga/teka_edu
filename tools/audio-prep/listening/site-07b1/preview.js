/* Teka 07-B.1 activity previews: static, local. Aperçu, non publié. */
(function () {
  "use strict";
  var D = window.PREVIEW_07B1;
  var players = [];
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") n.textContent = attrs[k]; else if (k === "class") n.className = attrs[k]; else n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }
  function player(a, ctx) {
    var au = new Audio(); au.preload = "none"; au.src = a.src; players.push(au);
    var b = el("button", { type: "button", class: a.role === "lesson" ? "btn btn--quiet" : "btn", "aria-pressed": "false" });
    b.textContent = "▶ " + a.label;
    b.setAttribute("aria-label", a.label + " : " + ctx);
    b.addEventListener("click", function () {
      if (au.paused) { players.forEach(function (p) { if (p !== au) p.pause(); }); au.currentTime = 0; au.play(); } else au.pause();
    });
    au.addEventListener("play", function () { b.setAttribute("aria-pressed", "true"); });
    au.addEventListener("pause", function () { b.setAttribute("aria-pressed", "false"); });
    return b;
  }
  function pic(p, cls) {
    return el("figure", { class: cls || "pic" }, [el("img", { src: p.src, alt: p.alt || p.label || "" }),
      p.label ? el("figcaption", { text: p.label + (p.quantity ? " (" + p.quantity + ")" : "") + (p.count ? " — attend " + p.count : "") }) : null]);
  }
  var main = document.getElementById("previews");
  D.previews.forEach(function (pv) {
    var sec = el("section", { class: "preview", "aria-labelledby": "h-" + pv.id });
    sec.appendChild(el("h2", { class: "section-title", id: "h-" + pv.id }, [el("span", { class: "grade", text: pv.grade }),
      pv.title + " — activité " + pv.activity + " (" + pv.date + ")"]));
    sec.appendChild(el("p", { class: "status", text: pv.lessonId + " · " + pv.kind + " · " + pv.contentFile + " · aperçu, non publié" }));
    pv.screens.forEach(function (sc, i) {
      var screen = el("div", { class: "screen" }, [el("p", { class: "screen-step", text: "Écran " + (i + 1) + " · " + sc.label })]);
      if (sc.picture) screen.appendChild(pic(sc.picture, "pic pic--big"));
      if (sc.token) screen.appendChild(el("div", { class: "token" }, [pic(sc.token, "pic pic--small"),
        el("span", { text: (sc.token.supply || "") + " × " + sc.token.label })]));
      if (sc.model) screen.appendChild(el("p", { class: "status", text: "Modèle : " + sc.model.quantity }));
      if (sc.choices && sc.choices.length) {
        var row = el("div", { class: "choices" });
        sc.choices.forEach(function (c) {
          var f = pic(c);
          if (sc.key === "positive" && c.correct) f.classList.add("correct");
          row.appendChild(f);
        });
        screen.appendChild(row);
      }
      screen.appendChild(el("p", { class: "text", text: sc.text }));
      var ctl = el("div", { class: "actions" });
      sc.audio.forEach(function (a) { ctl.appendChild(player(a, sc.label + ", " + pv.title)); });
      screen.appendChild(ctl);
      sc.audio.forEach(function (a) { if (a.note) screen.appendChild(el("p", { class: "status", text: "Note : " + a.note + "." })); });
      sec.appendChild(screen);
    });
    main.appendChild(sec);
  });
  document.getElementById("build").textContent = D.build;
})();
