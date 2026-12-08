/* TD-5 §3 delivery probe: runs inside the browser under test; results in window.__result, window.__done = true.
   Sample only. Media muted (autoplay policy); measures canPlayType fallback choice, bytes/hash, decode, playback to
   the end, replay, HTTP cache, slow link (32 KB/s) and a connection dropped at 40 % with a minimal retry strategy. */
(async function () {
  "use strict";
  const R = { ua: navigator.userAgent, started: new Date().toISOString(), canPlayType: {}, items: [], errors: [] };
  window.__result = R;
  const MIMES = ['audio/webm; codecs="opus"', 'audio/ogg; codecs="opus"', "audio/mpeg", 'audio/mp4; codecs="mp4a.40.2"', "audio/wav", "audio/flac"];
  const probe = new Audio();
  MIMES.forEach((m) => { R.canPlayType[m] = probe.canPlayType(m); });
  const man = await (await fetch("/manifest.json", { cache: "no-store" })).json();
  const pol = man.policy.renditions;
  const rid = (p) => p + Math.random().toString(36).slice(2, 10);
  const hex = (b) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const serverLog = async (run) => (await fetch("/__log?run=" + run, { cache: "no-store" })).json();
  const url = (mode, run, f) => `/m/${mode}/${run}/${f.file}`;

  function play(src, opts) {
    opts = opts || {};
    return new Promise((resolve) => {
      const a = new Audio(); a.muted = true; a.preload = "auto";
      const t0 = performance.now(); const ev = { waiting: 0, stalled: 0, errors: 0, retries: 0 };
      let firstPlaying = null, done = false, lastTime = -1, lastProgress = performance.now();
      const finish = (ended, why) => { if (done) return; done = true; clearInterval(iv); a.pause();
        resolve({ ended, why, msToPlaying: firstPlaying, msTotal: Math.round(performance.now() - t0), ...ev, el: a }); };
      a.addEventListener("playing", () => { if (firstPlaying === null) firstPlaying = Math.round(performance.now() - t0); });
      a.addEventListener("waiting", () => ev.waiting++);
      a.addEventListener("stalled", () => ev.stalled++);
      a.addEventListener("ended", () => finish(true, "ended"));
      const retry = () => { if (!opts.retry || ev.retries >= 3) return finish(false, "error"); ev.retries++;
        const t = a.currentTime; a.load(); a.addEventListener("loadedmetadata", () => { try { a.currentTime = t; } catch (e) {} a.play().catch(() => {}); }, { once: true }); };
      a.addEventListener("error", () => { ev.errors++; retry(); });
      const iv = setInterval(() => {
        if (a.currentTime !== lastTime) { lastTime = a.currentTime; lastProgress = performance.now(); }
        else if (!a.paused && performance.now() - lastProgress > 4000) { lastProgress = performance.now(); ev.stalledNoProgress = (ev.stalledNoProgress || 0) + 1; retry(); }
        if (performance.now() - t0 > (opts.timeoutMs || 60000)) finish(false, "timeout");
      }, 250);
      a.src = src; a.play().catch(() => {});
    });
  }

  for (const it of man.items) {
    const rec = { id: it.id, category: it.category, durationMs: it.durationMs, chosen: null };
    const byVar = Object.fromEntries(it.files.map((f) => [f.variant, f]));
    for (const v of it.order) { if (probe.canPlayType(pol[v].mime) !== "") { rec.chosen = v; break; } }
    rec.chosenProbablyOnly = it.order.find((v) => probe.canPlayType(pol[v].mime) === "probably") || null;
    rec.variants = {};
    const tested = [...new Set([rec.chosen, it.order[it.order.length - 1], "wav"].filter(Boolean))];
    for (const v of tested) {
      const f = byVar[v]; const o = { bytes: f.bytes };
      try {
        const run = rid("n");
        const u = url("normal", run, f);
        const buf = await (await fetch(u)).arrayBuffer();
        o.sha256ok = hex(await crypto.subtle.digest("SHA-256", buf)) === f.sha256;
        const pe = performance.getEntriesByName(new URL(u, location.href).href).pop();
        o.transferSize = pe ? pe.transferSize : null; o.encodedBodySize = pe ? pe.encodedBodySize : null;
        try { const ab = await new OfflineAudioContext(1, 48000, 48000).decodeAudioData(buf.slice(0));
          o.decodedMs = Math.round(ab.duration * 1000); } catch (e) { o.decodeError = String(e && e.name); }
        const p1 = await play(u, { timeoutMs: it.durationMs * 3 + 8000 });
        o.play = { ended: p1.ended, why: p1.why, msToPlaying: p1.msToPlaying };
        const before = (await serverLog(run)).length;
        p1.el.currentTime = 0; await p1.el.play().catch(() => {});
        const t = performance.now(); while (!p1.el.ended && performance.now() - t < it.durationMs + 5000) await sleep(100);
        o.replay = { ended: p1.el.ended, newServerRequests: (await serverLog(run)).length - before };
        const b2 = (await serverLog(run)).length;
        await (await fetch(u)).arrayBuffer();
        const l2 = await serverLog(run);
        o.cacheRefetch = { newServerRequests: l2.length - b2, statuses: l2.slice(b2).map((e) => e.status) };
        o.serverRequestsNormal = l2.map((e) => ({ status: e.status, range: e.range, bytes: e.bytesSent }));
        if (v === rec.chosen || (it.id === "N-MS-POS" && v === "wav")) {
          const rs = rid("s"); const ps = await play(url("slow", rs, f), { timeoutMs: 90000, retry: true });
          o.slow32KBps = { ended: ps.ended, why: ps.why, msToPlaying: ps.msToPlaying, msTotal: ps.msTotal, waiting: ps.waiting, retries: ps.retries };
        }
        if (v === rec.chosen || v === it.order[it.order.length - 1]) {
          const rc = rid("c"); const pc = await play(url("cut", rc, f), { timeoutMs: it.durationMs * 3 + 20000, retry: true });
          const lc = await serverLog(rc);
          const buf2 = await (await fetch(url("cut", rc, f))).arrayBuffer();
          o.cut40pct = { ended: pc.ended, why: pc.why, retries: pc.retries, errors: pc.errors, stalledNoProgress: pc.stalledNoProgress || 0,
            recoveredNatively: pc.ended && pc.retries === 0, requests: lc.map((e) => ({ status: e.status, range: e.range, aborted: e.aborted, bytes: e.bytesSent })),
            refetchSha256ok: hex(await crypto.subtle.digest("SHA-256", buf2)) === f.sha256 };
        }
      } catch (e) { o.error = String(e && (e.name || e)); }
      rec.variants[v] = o;
    }
    R.items.push(rec);
    document.getElementById("out").textContent = JSON.stringify(R, null, 1);
  }
  R.finished = new Date().toISOString();
  document.getElementById("out").textContent = JSON.stringify(R, null, 1);
  window.__done = true;
})().catch((e) => { window.__result = Object.assign(window.__result || {}, { fatal: String(e) }); window.__done = true; });
