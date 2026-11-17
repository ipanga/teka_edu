/**
 * Phase 3D.3 server side of the French editorial UI and of the parents' historical illustration
 * descriptors, on real PostgreSQL 17 as teka_app, through the REAL code paths:
 * - the /pedagogie page decision (editorialPageAccess: the code every page runs) and the proxy,
 *   with real MFA staff sessions, real parents and the explicit fixture mode vs the default;
 * - the read views of the pages (coverage, lineage, presentation bound to the owner's session,
 *   lesson traceability) on a fictional September;
 * - CRITICAL: the same image bytes carry a NEW alt / provenance descriptor in a later revision; the
 *   current lesson shows the new one, the PINNED session lesson and its PINNED catch-up source keep
 *   their historical descriptors; a lesson without illustrations stays valid; the private image
 *   endpoint stays child-scoped (other household 404).
 * Fictional content only ([FICTIF], fixture_authorization); no owner acceptance anywhere.
 */
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { guideOfCard } from "@/components/editorial/WorkflowGuide";
import { proxy } from "@/proxy";
import { editorialLesson, packageCards, packageView, revisionView } from "@/server/editorial/views";
import { editorialPageAccess } from "@/server/pages/editorial";
import type { LessonView, SessionDetail } from "@/shared/contracts/learning";
import { secondFixtureAsset } from "../fixtures/editorial/package";
import { api, type Adult } from "./helpers/learning";
import { ORIGIN } from "./helpers/auth-harness";
import { resolutionFor } from "./helpers/flows";
import { mfaSignIn } from "./helpers/mfa";
import {
  acceptedMonth,
  advanceTotp,
  assetBody,
  ASSET,
  closeTrackedClients,
  code,
  configureApp,
  decide,
  ed,
  fx,
  importMonth,
  isolatedWorld,
  json,
  makeReady,
  monthLessons,
  stepUp,
  unchangedEditorial,
  type Revision,
  type Staff,
} from "./helpers/editorial";

afterEach(async () => {
  await closeTrackedClients();
  vi.useRealTimers();
});

const asAdult = (s: { cookie: string }) => s as unknown as Adult;
const NEW_ALT = "[FICTIF] Texte alternatif corrigé dans la révision 2 : un adulte et un enfant rangent des cubes.";
const NEW_PROV = "[FICTIF] Provenance corrigée en révision 2 (mêmes octets, nouveau descripteur).";
const cookieHeaders = (who: { cookie: string } | null) => new Headers(who ? { cookie: who.cookie } : {});

type World = { r1: Revision; r2: Revision; sessionId: string };

describe("editorial UI server side and historical descriptors (one fictional world)", () => {
  const box = isolatedWorld("edui", async (w): Promise<World> => {
    // Revision 1 of September: accepted, published, illustrated with the accepted original image.
    const r1 = await acceptedMonth(w, "2026-09", { illustrate: true });
    // A family starts the lesson of 2026-09-03 (pinned r1) and does a catch-up block of 2026-09-02 (pinned r1).
    const s = await api.start(w.parentA, w.psA, { plannedLesson: { level: "PS", date: "2026-09-03" }, actualDate: "2026-09-03" });
    expect(s.status).toBe(201);
    const sessionId = (await json<{ sessionId: string }>(s)).sessionId;
    const cu = await api.event(w.parentA, sessionId, { kind: "activity_done", activityIndex: 1, actualDate: "2026-09-03", catchUp: { plannedLesson: { level: "PS", date: "2026-09-02" }, activityIndex: 1 } });
    expect(cu.status).toBeLessThan(300);
    // Revision 2: the SAME bytes with a corrected descriptor; GS lessons carry no illustration.
    const lessons = (await monthLessons(w.t, "2026-09", { illustrate: ASSET.mediaSha256, variant: "r2" })).map((l) => {
      if (l.level === "PS") return l;
      const { illustrations: _ill, ...rest } = l;
      void _ill;
      return rest;
    });
    const imp = await ed.post(w.ped, "/packages/TK-PKG-2026-09-FICTIF/revisions", { expectedLatestRevisionNo: 1, lessons, assets: [{ ...assetBody(), altFr: NEW_ALT, provenanceReference: NEW_PROV }] });
    expect(imp.status).toBe(201);
    const b = await json<{ packageRevisionId: string; manifestSha256: string; revisionNo: number }>(imp);
    const r2: Revision = { packageId: "TK-PKG-2026-09-FICTIF", revisionId: b.packageRevisionId, sha: b.manifestSha256, revisionNo: b.revisionNo };
    await makeReady(w, r2);
    expect((await decide(w, r2)).status).toBe(201);
    return { r1, r2, sessionId };
  });

  describe("page access (the code of every /pedagogie page) and the proxy", () => {
    it("fixture mode: an MFA editorial adult passes and SQL returns its roles; load runs only then", async () => {
      const w = box.w;
      const load = vi.fn(() => Promise.resolve("data"));
      const ped = await editorialPageAccess(cookieHeaders(w.ped), load);
      expect(ped.kind === "ok" ? [ped.roles, ped.data] : ped.kind).toEqual([["pedagogical_admin"], "data"]);
      const owner = await editorialPageAccess(cookieHeaders(w.owner), load);
      expect(owner.kind === "ok" ? owner.roles : owner.kind).toEqual(["editorial_owner"]);
      expect(load).toHaveBeenCalledTimes(2);
    });

    it("Superadmin, parent and anonymous: closed or sign-in, nothing loaded", async () => {
      const w = box.w;
      const load = vi.fn(() => Promise.resolve("data"));
      expect(await editorialPageAccess(cookieHeaders(w.superadmin), load)).toEqual({ kind: "closed" });
      expect(await editorialPageAccess(cookieHeaders(w.parentA), load)).toEqual({ kind: "closed" });
      expect(await editorialPageAccess(cookieHeaders(null), load)).toEqual({ kind: "redirect", to: "/connexion?etat=connexion-requise" });
      expect(load).not.toHaveBeenCalled();
    });

    it("the default (disabled) configuration keeps the area closed for the editorial staff too", async () => {
      const w = box.w;
      const load = vi.fn(() => Promise.resolve("data"));
      configureApp(w.t, "disabled");
      try {
        expect(await editorialPageAccess(cookieHeaders(w.ped), load)).toEqual({ kind: "closed" });
        expect(await editorialPageAccess(cookieHeaders(w.owner), load)).toEqual({ kind: "closed" });
        const r = await proxy(new NextRequest(`${ORIGIN}/pedagogie`, { headers: cookieHeaders(w.ped) }));
        expect(r.status).toBe(403);
      } finally {
        configureApp(w.t, "fixture");
      }
      expect(load).not.toHaveBeenCalled();
    });

    it("proxy: /pedagogie opens only for the editorial staff in fixture mode; /admin stays closed for everyone", async () => {
      const w = box.w;
      const status = async (path: string, who: { cookie: string } | null) => (await proxy(new NextRequest(`${ORIGIN}${path}`, { headers: cookieHeaders(who) }))).status;
      expect(await status("/pedagogie", w.ped)).toBe(200);
      expect(await status("/pedagogie/paquet/TK-PKG-2026-09-FICTIF", w.owner)).toBe(200);
      expect(await status("/pedagogie", w.superadmin)).toBe(403);
      expect(await status("/pedagogie", w.parentA)).toBe(403);
      expect(await status("/pedagogie", null)).toBe(303);
      expect(await status("/admin", w.ped)).toBe(403);
      expect(await status("/admin", w.superadmin)).toBe(403);
    });
  });

  describe("read views of the pages", () => {
    it("revision: computed coverage 22 + 22, latest vs superseded, lessons with activity counts, the owner's own presentation only", async () => {
      const w = box.w;
      const { r1, r2 } = box.s;
      const asPed = await editorialPageAccess(cookieHeaders(w.ped), ({ tx, actor }) => revisionView(tx, r2.revisionId, { userId: actor.userId, sessionId: actor.sessionId }));
      const v = asPed.kind === "ok" ? asPed.data : null;
      expect(v && [v.latest, v.revisionNo, v.lessons.length, v.state]).toEqual([true, 2, 44, "published_local"]);
      const tech = v!.gates.filter((g) => g.gate === "technical").at(-1)!;
      expect([tech.method, tech.report?.expectedPerLevel, tech.report?.presentPerLevel, tech.report?.pass]).toEqual(["computed", { PS: 22, GS: 22 }, { PS: 22, GS: 22 }, true]);
      expect(v!.lessons.every((l) => l.activityCount === (l.level === "PS" ? 4 : 3))).toBe(true);
      expect(v!.assets.map((a) => [a.altFr, a.provenanceReference, a.mediaSha256])).toEqual([[NEW_ALT, NEW_PROV, ASSET.mediaSha256]]);
      expect(v!.decision?.ownerWords.startsWith("[FICTIF] ")).toBe(true);
      expect(v!.decision?.decisionKind).toBe("fixture_authorization");
      // The pedagogical admin never sees the owner's presentation; the owner sees the one of ITS session.
      expect(v!.presentation).toBeNull();
      const asOwner = await editorialPageAccess(cookieHeaders(w.owner), ({ tx, actor }) => revisionView(tx, r2.revisionId, { userId: actor.userId, sessionId: actor.sessionId }));
      const o = asOwner.kind === "ok" ? asOwner.data : null;
      expect(o?.presentation?.summary.manifestSha256).toBe(r2.sha);
      expect(o?.presentation?.summary.reviewEvidenceSha256).toMatch(/^[0-9a-f]{64}$/);
      const old = await editorialPageAccess(cookieHeaders(w.ped), ({ tx, actor }) => revisionView(tx, r1.revisionId, { userId: actor.userId, sessionId: actor.sessionId }));
      expect(old.kind === "ok" ? [old.data?.latest, old.data?.assets[0]?.altFr] : null).toEqual([false, ASSET.altFr]);
    });

    it("lesson preview: full content, competency traceability with French objectives, the slot plan, revision-bound illustrations", async () => {
      const w = box.w;
      const { r1, r2 } = box.s;
      const read = (rev: string) => editorialPageAccess(cookieHeaders(w.owner), ({ tx }) => editorialLesson(tx, rev, "PS", "2026-09-03"));
      const a = await read(r2.revisionId);
      const l = a.kind === "ok" ? a.data : null;
      expect(l?.traceability.length).toBeGreaterThan(0);
      expect(l!.traceability.every((t) => typeof t.objectiveFr === "string" && t.objectiveFr.length > 0)).toBe(true);
      expect(l!.slot.tags.length).toBeGreaterThan(0);
      expect(l!.illustrations.map((i) => i.altFr)).toEqual([NEW_ALT]);
      const b = await read(r1.revisionId);
      expect(b.kind === "ok" ? b.data?.illustrations.map((i) => i.altFr) : null).toEqual([ASSET.altFr]);
    });
  });

  describe("CRITICAL: parents' illustrations bound to each lesson's OWN package revision", () => {
    it("same bytes, new descriptor: the current lesson shows the new alt / provenance; the pinned session and its pinned catch-up source keep the original", async () => {
      const w = box.w;
      const { r1, r2, sessionId } = box.s;
      const cur = await api.lesson(w.parentA, "PS", "2026-09-03");
      expect(cur.status).toBe(200);
      const current = await json<LessonView>(cur);
      expect(current.illustrations).toHaveLength(1);
      expect(current.illustrations[0]).toMatchObject({ mediaSha256: ASSET.mediaSha256, activityIndex: null, altFr: NEW_ALT, provenanceKind: "codex_generated", provenanceReference: NEW_PROV, licence: null, mediaType: "image/webp" });
      const sres = await api.session(w.parentA, sessionId);
      expect(sres.status).toBe(200);
      const detail = await json<SessionDetail>(sres);
      // The pinned lesson: unchanged identity and content hash, its historical descriptor.
      expect(detail.lesson.lessonRevisionId).not.toBe(current.lessonRevisionId);
      expect(detail.lesson.illustrations.map((i) => [i.mediaSha256, i.altFr, i.provenanceReference])).toEqual([[ASSET.mediaSha256, ASSET.altFr, ASSET.provenanceReference]]);
      expect(detail.lesson.illustrations[0]!.descriptorSha256).not.toBe(current.illustrations[0]!.descriptorSha256);
      // The pinned catch-up source (2026-09-02 of revision 1): its own historical descriptor too.
      expect(detail.catchUpSources.map((s) => [s.date, s.illustrations.map((i) => i.altFr)])).toEqual([["2026-09-02", [ASSET.altFr]]]);
      // Revision ids: the pinned lesson belongs to r1, the current one to r2 (ground truth).
      expect(r1.revisionId).not.toBe(r2.revisionId);
    });

    it("the image bytes stay child-scoped and identical; another household gets 404; a lesson without illustrations stays valid", async () => {
      const w = box.w;
      const { sessionId } = box.s;
      const ok = await ed.illustration(w.parentA, w.psA, ASSET.mediaSha256);
      expect([ok.status, ok.headers.get("cache-control"), ok.headers.get("x-content-type-options"), ok.headers.get("content-security-policy")]).toEqual([
        200,
        "no-store, max-age=0",
        "nosniff",
        "default-src 'none'; sandbox",
      ]);
      expect(Buffer.from(await ok.arrayBuffer()).equals(ASSET.bytes)).toBe(true);
      expect((await ed.illustration(w.parentB, w.psA, ASSET.mediaSha256)).status).toBe(404);
      expect((await api.session(w.parentB, sessionId)).status).toBe(404);
      const gs = await json<LessonView>(await api.lesson(w.parentA, "GS", "2026-09-03"));
      expect([gs.illustrations, (gs.content as { illustrations?: unknown }).illustrations]).toEqual([[], undefined]);
      // A staff session holds no household: the parent route answers as for any adult without the child.
      expect((await ed.illustration(asAdult(w.owner), w.psA, ASSET.mediaSha256)).status).toBe(404);
    });
  });
});

/*
 * Root finding D3-EFFECTIVE-PUBLICATION-COUNT: the frozen withdrawal appends safety events and
 * KEEPS the published_lesson pointers; a newer unaccepted revision leaves the old pointers too; but
 * a LATER accepted publication of a date REPLACES its pointer (0018, ON CONFLICT UPDATE). The views
 * therefore report three numbers: the raw current pointers, the history (distinct lessons ever
 * published, from the append-only events) and what a new session can start now
 * (teka_lesson_revision_is_publishable). Never « available » because a pointer remains, and never
 * « history » from a raw pointer count. Each triple: [raw pointers, ever published, available].
 */
describe("views: raw publication pointers vs publication history vs effective availability", () => {
  const PKG = "TK-PKG-2026-09-FICTIF";

  async function counts(w: { ped: { cookie: string } }) {
    const r = await editorialPageAccess(cookieHeaders(w.ped), async ({ tx }) => ({ cards: await packageCards(tx), pkg: await packageView(tx, PKG) }));
    if (r.kind !== "ok") throw new Error("editorial page refused");
    const card = r.data.cards.find((c) => c.packageId === PKG)!.latest!;
    const byNo = Object.fromEntries(r.data.pkg!.revisions.map((x) => [x.revisionNo, [x.publicationPointers, x.everPublished, x.availableNow]]));
    return { card: [card.revisionNo, card.publicationPointers, card.everPublished, card.availableNow], byNo };
  }

  async function revisionLessons(w: { ped: { cookie: string } }, rev: string) {
    const r = await editorialPageAccess(cookieHeaders(w.ped), ({ tx, actor }) => revisionView(tx, rev, { userId: actor.userId, sessionId: actor.sessionId }));
    return r.kind === "ok" ? r.data : null;
  }

  describe("withdrawal, restore and an unaccepted newer revision", () => {
    const box = isolatedWorld("edavail", (w) => acceptedMonth(w, "2026-09"));

    it("publish 44 -> withdraw 1 -> 44 pointers / 43 available -> withdraw the rest -> 44 / 0 -> restore -> 44 / 44 -> an unaccepted newer revision -> old pointers kept, 0 available", async () => {
      const w = box.w;
      const r1 = box.s;
      expect(await counts(w)).toEqual({ card: [1, 44, 44, 44], byNo: { 1: [44, 44, 44] } });

      await stepUp(w, w.ped);
      const one = await ed.post(w.ped, `/revisions/${r1.revisionId}/withdrawals`, { manifestSha256: r1.sha, lessons: [{ level: "PS", date: "2026-09-03" }], reason: "[FICTIF] Retrait de sécurité de test" });
      expect(one.status).toBe(200);
      expect(await counts(w)).toEqual({ card: [1, 44, 44, 43], byNo: { 1: [44, 44, 43] } });

      await stepUp(w, w.ped);
      expect((await ed.post(w.ped, `/revisions/${r1.revisionId}/withdrawals`, { manifestSha256: r1.sha, lessons: null, reason: "[FICTIF] Retrait de tout le mois (test)" })).status).toBe(200);
      expect(await counts(w)).toEqual({ card: [1, 44, 44, 0], byNo: { 1: [44, 44, 0] } });

      await stepUp(w, w.owner);
      expect((await ed.post(w.owner, `/revisions/${r1.revisionId}/restorations`, { manifestSha256: r1.sha, lessons: null })).status).toBe(200);
      expect(await counts(w)).toEqual({ card: [1, 44, 44, 44], byNo: { 1: [44, 44, 44] } });

      // A newer revision, imported but not decided: the old pointers stay, nothing is available.
      const r2 = await importMonth(w, "2026-09", { create: false, expected: 1, variant: "r2" });
      expect(r2.revisionNo).toBe(2);
      expect(await counts(w)).toEqual({ card: [2, 0, 0, 0], byNo: { 1: [44, 44, 0], 2: [0, 0, 0] } });
      // The pinned history of revision 1 stays readable as accepted.
      const v = await revisionLessons(w, r1.revisionId);
      expect([v?.latest, v?.decision?.decision, v?.lessons.filter((l) => l.published).length, v?.lessons.filter((l) => l.pointer).length, v?.lessons.filter((l) => l.available).length]).toEqual([
        false,
        "accepted",
        44,
        44,
        0,
      ]);
    });
  });

  describe("a LATER accepted subset replaces one pointer: raw pointers are not history", () => {
    const box = isolatedWorld("edsubset", (w) => acceptedMonth(w, "2026-09"));

    it("r1 published 44 -> r2 accepted_subset of 1 lesson -> r1: 43 raw pointers, 44 ever published, 0 available; r2: 1 / 1 / 1", async () => {
      const w = box.w;
      const r1 = box.s;
      expect(await counts(w)).toEqual({ card: [1, 44, 44, 44], byNo: { 1: [44, 44, 44] } });
      const r2 = await importMonth(w, "2026-09", { create: false, expected: 1, variant: "r2" });
      await makeReady(w, r2);
      const d = await decide(w, r2, { decision: "accepted_subset", scope: [{ level: "PS", date: "2026-09-03" }] });
      expect(d.status).toBe(201);
      expect((await json<{ publishedLessons: number }>(d)).publishedLessons).toBe(1);
      expect(await counts(w)).toEqual({ card: [2, 1, 1, 1], byNo: { 1: [43, 44, 0], 2: [1, 1, 1] } });
      // Revision 1's lesson rows: 44 in its history, 43 still named by a pointer (the withdrawal
      // control acts on those), none available; the replaced date belongs to revision 2 now.
      const v1 = await revisionLessons(w, r1.revisionId);
      const row = (v: typeof v1, date: string) => v?.lessons.find((l) => l.level === "PS" && l.date === date);
      expect([v1?.lessons.filter((l) => l.published).length, v1?.lessons.filter((l) => l.pointer).length, v1?.lessons.filter((l) => l.available).length]).toEqual([44, 43, 0]);
      expect([row(v1, "2026-09-03")?.published, row(v1, "2026-09-03")?.pointer, row(v1, "2026-09-04")?.pointer]).toEqual([true, false, true]);
      const v2 = await revisionLessons(w, r2.revisionId);
      expect([v2?.lessons.filter((l) => l.published).length, row(v2, "2026-09-03")?.available, row(v2, "2026-09-04")?.published]).toEqual([1, true, false]);
    });
  });
});

/*
 * Root finding D3-REPLAY-AFTER-ACCOUNT-SWITCH on real PostgreSQL through the REAL route handler,
 * with an ordinary append-only FINDING (allowed to both roles, so no presentation binds it to its
 * author). The idempotency record is scoped to the actor; the /pedagogie forms therefore name the
 * adult each request was prepared for (EDITORIAL_ACTOR_HEADER), and the route refuses a request
 * whose validated actor differs BEFORE the action and its idempotency record. Real MFA staff
 * sessions only (a NEW session of the original adult comes from the real MFA sign-in route).
 */
describe("expected-actor binding of editorial requests (account switch)", () => {
  const box = isolatedWorld("edactor", (w) => importMonth(w, "2026-09"));
  const H = "x-teka-editorial-actor";
  const findings = async (w: { t: Parameters<typeof fx>[0] }, rev: string) =>
    (await fx<{ n: number }>(w.t, "select count(*)::int as n from editorial_finding where package_revision_id = $1", [rev]))[0]!.n;
  const records = async (w: { t: Parameters<typeof fx>[0] }, key: string) =>
    (await fx<{ actor: string }>(w.t, "select actor_user_id::text as actor from idempotency_record where idempotency_key = $1 order by actor_user_id", [key])).map((x) => x.actor);
  const steps = async (w: { t: Parameters<typeof fx>[0] }) => (await fx<{ n: number }>(w.t, "select count(*)::int as n from auth_step_up"))[0]!.n;

  /** A NEW password_totp session of the same staff adult (real MFA sign-in route). */
  async function newSession(w: { h: Parameters<typeof resolutionFor>[0] }, s: Staff): Promise<Staff> {
    advanceTotp(1);
    const s2 = await mfaSignIn(w.h, s.email, s.secret, 1);
    expect(s2.res.status).toBe(200);
    const r = await resolutionFor(w.h, s2.cookie);
    if (r.kind !== "actor") throw new Error("new session expected");
    return { ...s, cookie: s2.cookie, sessionId: r.actor.sessionId };
  }

  it("A's finding committed (answer lost) -> exact replay with B signed in: 409, nothing new; A again in a NEW session: A's stored answer; B's own new request: created", async () => {
    const w = box.w;
    const rev = box.s;
    const a = w.ped;
    const b = w.owner;
    const path = `/revisions/${rev.revisionId}/findings`;
    const body = { manifestSha256: rev.sha, severity: "minor", category: "content", level: "PS", date: "2026-09-03", activityIndex: 2, body: "[FICTIF] Remarque de A (réponse perdue)" };
    const key = randomUUID();
    const proofs = await steps(w);
    // A's first send commits; the answer is "lost" (the test only keeps it for comparison).
    const first = await ed.post(a, path, body, key, { [H]: a.userId });
    expect(first.status).toBe(201);
    const stored = await json(first);
    expect([await findings(w, rev.revisionId), await records(w, key)]).toEqual([1, [a.userId]]);
    // Another tab signed in as B (a valid editorial role); the old page replays A's exact request.
    const switched = await unchangedEditorial(w.t, () => ed.post(b, path, body, key, { [H]: a.userId }));
    expect(await code(switched)).toEqual([409, "editorial_actor_mismatch"]);
    expect(switched.headers.get("idempotent-replay")).toBeNull();
    expect(await switched.clone().text()).not.toContain(String(stored.findingId));
    expect([await findings(w, rev.revisionId), await records(w, key)]).toEqual([1, [a.userId]]);
    // The ORIGINAL adult signs in again (a new session): the same key, body and adult get A's stored answer.
    const a2 = await newSession(w, a);
    expect(a2.sessionId).not.toBe(a.sessionId);
    const resolved = await ed.post(a2, path, body, key, { [H]: a.userId });
    expect([resolved.status, resolved.headers.get("idempotent-replay"), await json(resolved)]).toEqual([201, "true", stored]);
    expect([await findings(w, rev.revisionId), await records(w, key)]).toEqual([1, [a.userId]]);
    // B explicitly starts its OWN request (its own page: its own key, its own adult): created normally.
    const own = await ed.post(b, path, { ...body, body: "[FICTIF] Remarque de B" }, randomUUID(), { [H]: b.userId });
    expect(own.status).toBe(201);
    expect(await findings(w, rev.revisionId)).toBe(2);
    // No identity confirmation was created or consumed by any of this.
    expect(await steps(w)).toBe(proofs);
  });

  it("strict header: a malformed value is refused (400) before anything; refusals keep their order (parent 403 forbidden, anonymous 401); without the header the accepted actor-scoped idempotency is unchanged", async () => {
    const w = box.w;
    const rev = box.s;
    const path = `/revisions/${rev.revisionId}/findings`;
    const body = { manifestSha256: rev.sha, severity: "minor", category: "other", body: "[FICTIF] Remarque sans en-tête (appel direct)" };
    await unchangedEditorial(w.t, async () => {
      // (Surrounding whitespace is not part of an HTTP field value: Headers strips it, so it is not listed here.)
      for (const bad of ["", "not-a-uuid", w.ped.userId.toUpperCase(), `${w.ped.userId}0`, `${w.ped.userId},${w.owner.userId}`]) {
        expect(await code(await ed.post(w.ped, path, body, randomUUID(), { [H]: bad }))).toEqual([400, "editorial_actor_mismatch"]);
      }
      // The binding never grants anything: a parent naming a staff adult stays forbidden; no session stays 401.
      expect(await code(await ed.post(w.parentA, path, body, randomUUID(), { [H]: w.ped.userId }))).toEqual([403, "forbidden"]);
      expect(await code(await ed.post(null, path, body, randomUUID(), { [H]: w.ped.userId }))).toEqual([401, "unauthenticated"]);
    });
    // Header absent (direct API caller): unchanged. The idempotency scope is the actor's, as accepted
    // in D2: the same key is a separate operation of each adult (which is why the UI binds its requests).
    const key = randomUUID();
    const before = await findings(w, rev.revisionId);
    expect((await ed.post(w.ped, path, body, key)).status).toBe(201);
    expect((await ed.post(w.ped, path, body, key)).headers.get("idempotent-replay")).toBe("true");
    expect((await ed.post(w.owner, path, body, key)).status).toBe(201);
    expect([await findings(w, rev.revisionId), await records(w, key)]).toEqual([before + 2, [w.ped.userId, w.owner.userId].sort()]);
    // Matching header: an ordinary success.
    expect((await ed.post(w.owner, path, body, randomUUID(), { [H]: w.owner.userId })).status).toBe(201);
    expect(await findings(w, rev.revisionId)).toBe(before + 3);
  });
});

/*
 * Root finding D3-DROPPED-ILLUSTRATION-REFERENCES: two DIFFERENT images at the same place are valid
 * (only a duplicate (media, place) pair is not). Every reference travels complete, with its own
 * revision-bound descriptor, to the current lesson, the pinned session lesson, its pinned catch-up
 * source and the editorial preview; both images stay child-scoped.
 */
describe("several illustrations at one place: every reference with its own descriptor", () => {
  const SECOND = secondFixtureAsset();
  const second = () => {
    const { bytes: _b, ...a } = SECOND;
    void _b;
    return a;
  };
  const PLACES = [
    { mediaSha256: ASSET.mediaSha256, activityIndex: null },
    { mediaSha256: SECOND.mediaSha256, activityIndex: null },
    { mediaSha256: ASSET.mediaSha256, activityIndex: 2 },
    { mediaSha256: SECOND.mediaSha256, activityIndex: 2 },
  ];
  const expected = [
    [ASSET.mediaSha256, null, ASSET.altFr],
    [SECOND.mediaSha256, null, SECOND.altFr],
    [ASSET.mediaSha256, 2, ASSET.altFr],
    [SECOND.mediaSha256, 2, SECOND.altFr],
  ];
  const box = isolatedWorld("edmulti", async (w) => {
    expect((await ed.post(w.ped, "/packages", { month: "2026-09", levels: ["PS", "GS"] })).status).toBe(201);
    const lessons = (await monthLessons(w.t, "2026-09")).map((l) => (l.level === "PS" && (l.date === "2026-09-02" || l.date === "2026-09-03") ? { ...l, illustrations: PLACES } : l));
    const imp = await ed.post(w.ped, "/packages/TK-PKG-2026-09-FICTIF/revisions", { expectedLatestRevisionNo: 0, lessons, assets: [assetBody(), second()] });
    expect(imp.status).toBe(201);
    const b = await json<{ packageRevisionId: string; manifestSha256: string; revisionNo: number }>(imp);
    const rev: Revision = { packageId: "TK-PKG-2026-09-FICTIF", revisionId: b.packageRevisionId, sha: b.manifestSha256, revisionNo: b.revisionNo };
    await makeReady(w, rev);
    expect((await decide(w, rev)).status).toBe(201);
    const s = await api.start(w.parentA, w.psA, { plannedLesson: { level: "PS", date: "2026-09-03" }, actualDate: "2026-09-03" });
    expect(s.status).toBe(201);
    const sessionId = (await json<{ sessionId: string }>(s)).sessionId;
    const cu = await api.event(w.parentA, sessionId, { kind: "activity_done", activityIndex: 2, actualDate: "2026-09-03", catchUp: { plannedLesson: { level: "PS", date: "2026-09-02" }, activityIndex: 2 } });
    expect(cu.status).toBeLessThan(300);
    return { rev, sessionId };
  });
  const triple = (list: { mediaSha256: string; activityIndex: number | null; altFr: string }[]) => list.map((i) => [i.mediaSha256, i.activityIndex, i.altFr]);

  it("current lesson, pinned session lesson and pinned catch-up source: all four references, in order, with their own alt text", async () => {
    const w = box.w;
    const current = await json<LessonView>(await api.lesson(w.parentA, "PS", "2026-09-03"));
    expect(triple(current.illustrations)).toEqual(expected);
    expect(new Set(current.illustrations.map((i) => i.descriptorSha256)).size).toBe(2);
    const detail = await json<SessionDetail>(await api.session(w.parentA, box.s.sessionId));
    expect(triple(detail.lesson.illustrations)).toEqual(expected);
    expect(detail.catchUpSources.map((s) => [s.date, triple(s.illustrations)])).toEqual([["2026-09-02", expected]]);
  });

  it("editorial preview carries all four; both images are child-scoped (200 for the child's adult, 404 for another household)", async () => {
    const w = box.w;
    const l = await editorialPageAccess(cookieHeaders(w.owner), ({ tx }) => editorialLesson(tx, box.s.rev.revisionId, "PS", "2026-09-03"));
    expect(l.kind === "ok" ? triple(l.data!.illustrations) : null).toEqual(expected);
    for (const a of [ASSET, SECOND]) {
      const ok = await ed.illustration(w.parentA, w.psA, a.mediaSha256);
      expect(ok.status).toBe(200);
      expect(Buffer.from(await ok.arrayBuffer()).equals(a.bytes)).toBe(true);
      expect((await ed.illustration(w.parentB, w.psA, a.mediaSha256)).status).toBe(404);
    }
    // Lessons without illustrations stay valid next to them.
    expect((await json<LessonView>(await api.lesson(w.parentA, "PS", "2026-09-04"))).illustrations).toEqual([]);
  });
});

/*
 * Admin UX (Workstream B): the dashboard card's new read fields (lessons per level, the LATEST row
 * of each gate, lineage findings still open relative to the latest revision) equal what the
 * revision page computes, and the guide's « no blocker » matches what SQL actually allows
 * (mark_ready_for_owner refused while the guide lists a blocker, accepted once it lists none).
 * Read-only views; the mutations are the ordinary fixture-world API calls.
 */
describe("admin UX: dashboard card facts equal the revision view; the guide's blockers match SQL", () => {
  const PKG = "TK-PKG-2026-09-FICTIF";
  const box = isolatedWorld("eddash", () => Promise.resolve(true));
  const read = async (w: { ped: { cookie: string } }, rev: string) => {
    const r = await editorialPageAccess(cookieHeaders(w.ped), async ({ tx, actor }) => ({
      card: (await packageCards(tx)).find((c) => c.packageId === PKG)!,
      view: (await revisionView(tx, rev, { userId: actor.userId, sessionId: actor.sessionId }))!,
    }));
    if (r.kind !== "ok") throw new Error("editorial page refused");
    return r.data;
  };
  const consistent = ({ card, view }: Awaited<ReturnType<typeof read>>) => {
    const l = card.latest!;
    const latestGate = Object.fromEntries(view.gates.map((g) => [g.gate, { outcome: g.outcome, attribution: g.attribution }]));
    const open = view.findings.filter((f) => f.open);
    expect([l.revisionId, l.state]).toEqual([view.packageRevisionId, view.state]);
    expect(l.lessonCount).toEqual({ PS: view.lessons.filter((x) => x.level === "PS").length, GS: view.lessons.filter((x) => x.level === "GS").length });
    expect(l.gates).toEqual(latestGate);
    expect([l.openFindings, l.openBlocking]).toEqual([open.length, open.filter((f) => f.severity === "blocking").length]);
  };
  const t = (w: { ped: Staff }, rev: Revision, action: string) => ed.post(w.ped, `/revisions/${rev.revisionId}/transitions`, { manifestSha256: rev.sha, action });
  const declare = (w: { ped: Staff }, rev: Revision, gate: string) =>
    ed.post(w.ped, `/revisions/${rev.revisionId}/gates`, {
      manifestSha256: rev.sha,
      gate,
      outcome: "pass",
      evidenceSha256: "0".repeat(63) + "1",
      evidenceReference: "[FICTIF] Rapport de test",
      declaration: `[FICTIF] Déclaration de test (${gate}) ; aucune validation réelle.`,
    });

  it("r1 with a blocking and a minor finding -> changes requested -> r2 (carried findings, four gates) -> resolution bound to r2: card = view at each step; blocker listed <=> SQL refuses", async () => {
    const w = box.w;
    const r1 = await importMonth(w, "2026-09");
    expect((await t(w, r1, "submit_for_review")).status).toBe(200);
    const fb = await ed.post(w.owner, `/revisions/${r1.revisionId}/findings`, { manifestSha256: r1.sha, severity: "blocking", category: "content", body: "[FICTIF] Bloquante (tableau de bord)" });
    expect(fb.status).toBe(201);
    const blockingId = (await json<{ findingId: string }>(fb)).findingId;
    expect((await ed.post(w.ped, `/revisions/${r1.revisionId}/findings`, { manifestSha256: r1.sha, severity: "minor", category: "language", body: "[FICTIF] Mineure (tableau de bord)" })).status).toBe(201);

    const s1 = await read(w, r1.revisionId);
    consistent(s1);
    expect([s1.card.latest!.lessonCount, s1.card.latest!.openFindings, s1.card.latest!.openBlocking, Object.keys(s1.card.latest!.gates)]).toEqual([{ PS: 22, GS: 22 }, 2, 1, ["technical"]]);
    const g1 = guideOfCard(s1.card, ["pedagogical_admin"]);
    expect(g1.blockers.length).toBe(4); // three declarations missing + one blocking finding
    expect(await code(await t(w, r1, "mark_ready_for_owner"))).toEqual([409, "gates_not_passed"]);
    expect((await t(w, r1, "request_changes")).status).toBe(200);
    expect(guideOfCard((await read(w, r1.revisionId)).card, ["pedagogical_admin"]).next).toMatchObject({ actor: "you", stage: "import" });

    // r2: findings carried (read, never copied), four gates passed: the guide still lists the blocking finding, SQL agrees.
    const imp = await ed.post(w.ped, `/packages/${PKG}/revisions`, { expectedLatestRevisionNo: 1, lessons: await monthLessons(w.t, "2026-09"), assets: [] });
    expect(imp.status).toBe(201);
    const b = await json<{ packageRevisionId: string; manifestSha256: string; revisionNo: number }>(imp);
    const r2: Revision = { packageId: PKG, revisionId: b.packageRevisionId, sha: b.manifestSha256, revisionNo: b.revisionNo };
    expect((await t(w, r2, "submit_for_review")).status).toBe(200);
    for (const g of ["pedagogical", "linguistic", "media"]) expect((await declare(w, r2, g)).status).toBe(201);
    const s2 = await read(w, r2.revisionId);
    consistent(s2);
    expect([s2.card.latest!.revisionNo, s2.card.latest!.openFindings, s2.card.latest!.openBlocking]).toEqual([2, 2, 1]);
    expect(guideOfCard(s2.card, ["pedagogical_admin"]).blockers.map((x) => x.stage)).toEqual(["review"]);
    expect(await code(await t(w, r2, "mark_ready_for_owner"))).toEqual([409, "open_blocking_findings"]);

    // The blocking finding resolved in r2: no blocker listed, and SQL now accepts the transition.
    expect((await ed.post(w.ped, `/findings/${blockingId}/resolution`, { resolution: "resolved", note: "[FICTIF] Corrigé en r2", resolvedInPackageRevisionId: r2.revisionId })).status).toBe(200);
    const s3 = await read(w, r2.revisionId);
    consistent(s3);
    expect([s3.card.latest!.openFindings, s3.card.latest!.openBlocking]).toEqual([1, 0]);
    const g3 = guideOfCard(s3.card, ["pedagogical_admin"]);
    expect([g3.blockers, g3.next.title]).toEqual([[], "Marquer la révision prête pour la décision"]);
    expect((await t(w, r2, "mark_ready_for_owner")).status).toBe(200);
    // Ready: only the owner acts; nothing is accepted or published by the checks themselves.
    const s4 = await read(w, r2.revisionId);
    consistent(s4);
    expect([guideOfCard(s4.card, ["editorial_owner"]).next.actor, guideOfCard(s4.card, ["pedagogical_admin"]).next.actor, s4.card.latest!.decision, s4.card.latest!.availableNow]).toEqual(["you", "other", null, 0]);
  });
});
