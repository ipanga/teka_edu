// Live: a SECOND fictional family adult (fresh sign-up, own account, no access to the first family's household)
// asks for each child's view and library, and tries one write. Every answer must refuse and name nothing.
import fs from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
const fx = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const o = 'http://localhost:4397'; const mailpit = process.env.MAILPIT_API;
if (new URL(mailpit).hostname !== '127.0.0.1') throw new Error('mailpit');
const email = 'p06b-family2-' + crypto.randomUUID().slice(0, 10) + '@example.test';
const password = 'Fictional second family ' + crypto.randomUUID().slice(0, 12);
const post = (p, body, cookie) => fetch(o + p, { method: 'POST', redirect: 'manual', headers: { origin: o, 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID(), ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
let r = await post('/api/v1/auth/sign-up/email', { email, password, consent: { adult: true, privacy: true, transfer: true, version: '2026-11-20' } });
if (r.status !== 200) throw new Error('sign-up ' + r.status);
let link;
for (let i = 0; i < 60 && !link; i++) {
  const m = (await fetch(mailpit + '/api/v1/search?query=' + encodeURIComponent(`to:"${email}"`)).then((x) => x.json())).messages[0];
  if (m) link = (await fetch(mailpit + '/api/v1/message/' + m.ID).then((x) => x.json())).Text.match(/http:\/\/localhost:4397\/api\/v1\/auth\/[^\s]+/)?.[0];
  if (!link) await sleep(300);
}
if (!link) throw new Error('no verification mail');
await fetch(link, { redirect: 'manual' });
r = await post('/api/v1/auth/sign-in/email', { email, password });
const status = (await r.clone().json()).status;
const cookie = r.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith('teka3e.session_token='));
const out = { secondAccountSignIn: status };
const own = await fetch(o + '/app/pilote', { headers: { cookie }, redirect: 'manual' });
out.ownPilotPage = own.status;
for (const c of fx.children) {
  const id = c.id.toLowerCase();
  const v = await fetch(`${o}/api/v2/pilot/children/${id}`, { headers: { cookie, accept: 'application/json' }, redirect: 'manual' });
  const vb = await v.text();
  const l = await fetch(`${o}/app/pilote/${id}/bibliotheque`, { headers: { cookie }, redirect: 'manual' });
  const lb = await l.text();
  const w = await post(`/api/v2/pilot/children/${id}`, { type: 'open', lessonVersionId: '00000000-0000-4000-8000-000000000000' }, cookie);
  const wb = await w.text();
  out[c.grade] = { view: v.status, viewLeaks: /titleFr|lessonVersionId|snapshot|progress/.test(vb), library: l.status, libraryLeaks: /act-card/.test(lb), write: w.status, writeLeaks: /titleFr|snapshot/.test(wb) };
}
console.log(JSON.stringify(out));
