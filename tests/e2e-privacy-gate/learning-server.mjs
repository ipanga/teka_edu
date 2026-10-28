/**
 * Privacy gate, LEARNING fake server (Phase 3C.4, private-Unicode Playwright gate). Started by
 * scripts/e2e/privacy-gate.ts with random NON-SECRET fictional values in ITS OWN environment
 * only: the Playwright worker never receives them except through the answers, exactly like a
 * child's private learning data that only the real server holds. It serves an observation
 * history shaped like GET /api/v1/children/{cid}/observations (a multi-line accented French
 * note with narrow no-break spaces, a non-Latin name, NAMED ids, a correction link and an
 * opaque cursor) and a page that renders them before any test reads them, then loads the next
 * page with the cursor in its URL. Prints "PORT <n>" once listening; nothing else.
 */
import { createServer } from "node:http";
import { URL } from "node:url";

const v = {
  child: process.env.LEARN_CHILD_ID ?? "",
  name: process.env.LEARN_NAME ?? "",
  note: process.env.LEARN_NOTE ?? "",
  obs: process.env.LEARN_OBS_ID ?? "",
  link: process.env.LEARN_LINK_ID ?? "",
  cursor: process.env.LEARN_CURSOR ?? "",
};

const record = (id, extra) => ({
  observationId: id,
  competencyId: "TK-PS-MTH-QTY-03",
  curriculumRevisionId: "TK-CUR-2026-2027-r1",
  competencyLevel: "PS",
  objectiveFr: "Objectif fictif",
  domain: "MTH",
  kind: "spontaneous",
  sessionId: null,
  observedOn: "2026-10-22",
  recordedAt: "2026-10-27T10:00:00.000Z",
  concept: "developing",
  comprehension: "understood",
  production: "words",
  help: "prompted",
  evidenceScope: "home",
  current: true,
  supersededBy: null,
  ...extra,
});

const page = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><title>Gate</title></head><body><main>
<h1 id="name"></h1>
<p id="note"></p>
<p id="obs" data-id=""></p>
<a id="link" href="#"></a>
<p id="more"></p>
<label>Note <textarea id="typed"></textarea></label>
<script>
const enc = encodeURIComponent;
fetch("/api/v1/children/${v.child}/observations").then((r) => r.json()).then((d) => {
  const o = d.observations[0];
  document.getElementById("name").textContent = d.preferredName;
  document.getElementById("note").textContent = o.note;
  document.getElementById("obs").dataset.id = o.observationId;
  document.getElementById("obs").textContent = "Observation " + o.observationId;
  document.getElementById("link").textContent = "Correction de l’observation " + o.supersedes.supersedesObservationId;
  document.getElementById("link").href = "#obs-" + o.supersedes.supersedesObservationId;
  return fetch("/api/v1/children/${v.child}/observations?cursor=" + enc(d.nextCursor)).then((r) => r.json()).then((p) => {
    document.getElementById("more").textContent = String(p.totalRecords);
    document.body.dataset.ready = "1";
  });
}, () => { document.body.dataset.ready = "lost"; });
</script>
</main></body></html>`;

const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  if (req.method === "GET" && url.pathname === "/learn") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(page);
    return;
  }
  if (req.method === "GET" && url.pathname === `/api/v1/children/${v.child}/observations`) {
    res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    if (url.searchParams.get("cursor") === v.cursor) {
      res.end(JSON.stringify({ childId: v.child, observations: [], nextCursor: null, totalRecords: 2 }));
      return;
    }
    res.end(
      JSON.stringify({
        childId: v.child,
        preferredName: v.name,
        observations: [record(v.obs, { note: v.note, supersedes: { supersedesObservationId: v.link, observedOn: "2026-10-21", recordedAt: "2026-10-27T09:00:00.000Z" } })],
        nextCursor: v.cursor,
        totalRecords: 2,
      }),
    );
    return;
  }
  res.writeHead(404, { "content-type": "application/json" });
  res.end('{"code":"not_found"}');
});

server.listen(0, "127.0.0.1", () => {
  const addr = server.address();
  process.stdout.write(`PORT ${typeof addr === "object" && addr ? addr.port : 0}\n`);
});
