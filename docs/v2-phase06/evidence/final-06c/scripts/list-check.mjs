// Read-only: GET the editorial home as the fictional owner and report how many editions it lists (no ids printed).
import fs from 'node:fs';
const s = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const cookie = s.cookie.startsWith('teka3e.session_token=') ? s.cookie : 'teka3e.session_token=' + s.cookie;
const r = await fetch('http://localhost:4430/api/v2/pilot/editorial', { headers: { Accept: 'application/json', Cookie: cookie, 'X-Teka-Editorial-Actor': s.userId }, redirect: 'error' });
const d = await r.json();
console.error('editionsTruncated=' + d.editionsTruncated);
const by = {}; const vis = {}; const multi = {};
for (const e of d.editions) { const k = e.assignmentDate.slice(0, 7); by[k] = (by[k] ?? 0) + 1; if (e.visible) vis[k] = (vis[k] ?? 0) + 1; const lk = e.gradeCode + e.assignmentDate; multi[lk] = (multi[lk] ?? 0) + 1; }
const routesWithHistory = Object.values(multi).filter((n) => n > 1).length;
const keys = Object.keys(d.editions[0] ?? {}).sort();
const last = d.editions.at(-1);
console.log(JSON.stringify({ status: r.status, listed: d.editions.length, byMonth: by, visibleByMonth: vis, routesWithMoreThanOneEdition: routesWithHistory, editionFields: keys, lastListed: last && `${last.assignmentDate} ${last.gradeCode}` }));
