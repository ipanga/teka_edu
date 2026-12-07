// Live (local fictional fixture only): a SECOND fictional household (fresh sign-up via Mailpit, its OWN household and
// child) asks for the first family's children: view, library, one write, and media URLs (day media + library media)
// taken from the first family's own pages. Every answer must refuse with 404 (or a redirect for pages) and name
// nothing. Controls: the first family gets the same media 200 with the exact digest; the second family sees its own child.
// Usage: node iso3.mjs FAMILY.json OUT.json   env MAILPIT_API. Prints only the report (no ids, no emails).
import fs from 'node:fs';
import crypto from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
const fx = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const outFile = process.argv[3];
const o = 'http://localhost:4430'; const mailpit = process.env.MAILPIT_API;
if (new URL(mailpit).hostname !== '127.0.0.1') throw new Error('mailpit');
const email = 'p06c-household2-' + crypto.randomUUID().slice(0, 10) + '@example.test';
const password = 'Fictional second household ' + crypto.randomUUID().slice(0, 12);
const post = (p, body, cookie) => fetch(o + p, { method: 'POST', redirect: 'manual', headers: { origin: o, 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID(), ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const firstCookie = 'teka3e.session_token=' + fx.cookie.split('teka3e.session_token=').pop().split(';')[0];
const out = {};
// Media URLs of the first family (its own pages).
const media = {};
for (const c of fx.children) {
  const id = c.id.toLowerCase();
  // Day media: a digest pinned by this grade's visible lesson of the served day (DB export visible-lines.tsv).
  const row = fs.readFileSync(new URL('./visible-lines.tsv', import.meta.url), 'utf8').split('\n').find((l) => l.startsWith(`${process.env.TEKA_V2_PILOT_FIXTURE_DAY}\t${c.grade}\t`));
  const sha = row?.match(/"sha256": ?"([0-9a-f]{64})"/)?.[1];
  const day = sha ? `/api/v2/pilot/media/${sha}?child=${id}` : undefined;
  const lib = await (await fetch(`${o}/app/pilote/${id}/bibliotheque`, { headers: { cookie: firstCookie } })).text();
  const lm = lib.match(/\/api\/v2\/pilot\/library-media\/[0-9a-f]{64}\?child=[0-9a-f-]{36}/)?.[0];
  media[c.grade] = { day, lib: lm };
}
const digestOk = async (url, cookie) => { const r = await fetch(o + url, { headers: cookie ? { cookie } : {}, redirect: 'manual' }); const b = Buffer.from(await r.arrayBuffer()); return { status: r.status, digestOk: r.status === 200 ? crypto.createHash('sha256').update(b).digest('hex') === url.match(/[0-9a-f]{64}/)[0] : null, len: b.length }; };
out.firstFamilyControl = {};
for (const [g, m] of Object.entries(media)) out.firstFamilyControl[g] = { day: m.day ? await digestOk(m.day, firstCookie) : 'no-url', lib: m.lib ? await digestOk(m.lib, firstCookie) : 'no-url' };
// Second household.
let r = await post('/api/v1/auth/sign-up/email', { email, password, consent: { adult: true, privacy: true, transfer: true, version: '2026-11-20' } });
if (r.status !== 200) throw new Error('sign-up ' + r.status);
let link;
for (let i = 0; i < 60 && !link; i++) {
  const m = (await fetch(mailpit + '/api/v1/search?query=' + encodeURIComponent(`to:"${email}"`)).then((x) => x.json())).messages[0];
  if (m) link = (await fetch(mailpit + '/api/v1/message/' + m.ID).then((x) => x.json())).Text.match(/http:\/\/localhost:4430\/api\/v1\/auth\/[^\s]+/)?.[0];
  if (!link) await sleep(300);
}
if (!link) throw new Error('no verification mail');
await fetch(link, { redirect: 'manual' });
r = await post('/api/v1/auth/sign-in/email', { email, password });
out.secondAccountSignIn = (await r.clone().json()).status ?? r.status;
const cookie = r.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith('teka3e.session_token='));
r = await post('/api/v1/households', { displayName: 'Foyer fictif deux' }, cookie);
out.householdCreated = r.status;
const hh = r.status === 201 ? (await r.json()).id : null;
let ownChild = null;
if (hh) {
  r = await post(`/api/v1/households/${hh}/children`, { preferredName: 'Enfant fictif', level: 'PS', academicYear: '2026-2027' }, cookie);
  out.childCreated = r.status;
  if (r.status === 201 || r.status === 200) { const j = await r.json(); ownChild = j.id ?? j.child?.id ?? j.data?.id ?? null; out.childBodyKeys = Object.keys(j); }
}
out.ownPilotPage = (await fetch(o + '/app/pilote', { headers: { cookie }, redirect: 'manual' })).status;
if (ownChild) out.ownChildView = (await fetch(`${o}/api/v2/pilot/children/${ownChild}`, { headers: { cookie, accept: 'application/json' }, redirect: 'manual' })).status;
for (const c of fx.children) {
  const id = c.id.toLowerCase();
  const v = await fetch(`${o}/api/v2/pilot/children/${id}`, { headers: { cookie, accept: 'application/json' }, redirect: 'manual' });
  const vb = await v.text();
  const l = await fetch(`${o}/app/pilote/${id}/bibliotheque`, { headers: { cookie }, redirect: 'manual' });
  const lb = await l.text();
  const w = await post(`/api/v2/pilot/children/${id}`, { type: 'open', lessonVersionId: '00000000-0000-4000-8000-000000000000' }, cookie);
  const wb = await w.text();
  const m = media[c.grade];
  const md = m.day ? await digestOk(m.day, cookie) : 'no-url';
  const ml = m.lib ? await digestOk(m.lib, cookie) : 'no-url';
  const mdOwn = m.day && ownChild ? await digestOk(m.day.replace(/child=[0-9a-f-]{36}/, 'child=' + ownChild), cookie) : 'n/a';
  out[c.grade] = { view: v.status, viewLeaks: /titleFr|lessonVersionId|snapshot|progress/.test(vb), library: l.status, libraryLeaks: /act-card/.test(lb), write: w.status, writeLeaks: /titleFr|snapshot/.test(wb), dayMedia: md.status ?? md, libraryMedia: ml.status ?? ml, dayMediaAsOwnChild: mdOwn.status ?? mdOwn };
}
const g = fx.children.map((c) => out[c.grade]);
out.result = g.every((x) => x.view === 404 && !x.viewLeaks && !x.libraryLeaks && x.write === 404 && !x.writeLeaks && x.dayMedia === 404 && x.libraryMedia === 404 && x.dayMediaAsOwnChild === 404 && [307, 303, 404].includes(x.library))
  && Object.values(out.firstFamilyControl).every((x) => x.day.status === 200 && x.day.digestOk && x.lib.status === 200 && x.lib.digestOk) && out.householdCreated === 201 ? 'passed' : 'failed';
fs.writeFileSync(outFile, JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify({ result: out.result }));
