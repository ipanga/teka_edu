/**
 * Admin UX (Workstream B): the guided monthly workflow is a PRESENTATION of recorded state.
 * - the readiness blockers mirror 0018 mark_ready_for_owner exactly (latest row of the four gates
 *   pass; no open blocking finding of the lineage);
 * - the next action follows the role that may act (the same roles as editorialOffers / 0018);
 * - acceptance is read only from the recorded state and decision, never inferred from checks;
 *   local publication is a separate step;
 * - the date navigation pairs PS and GS per date, and the rendered guide offers no control (only links).
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DatePairs, pairByDate } from "@/components/editorial/DatePairs";
import { guideOfCard, WorkflowGuide } from "@/components/editorial/WorkflowGuide";
import type { PackageCard, ReviewLesson } from "@/server/editorial/views";
import { editorialGuide, readinessBlockers, type GuideInput } from "@/shared/editorial-guide";
import { editorialOffers } from "@/shared/editorial-offers";

const pass = { outcome: "pass" as const, attribution: "ai_supervisory" as const };
const fail = { outcome: "fail" as const, attribution: "human_self_attested" as const };
const tech = { outcome: "pass" as const, attribution: "computed_system" as const };
const allPass = { technical: tech, pedagogical: pass, linguistic: pass, media: pass };
const base: GuideInput = {
  roles: ["pedagogical_admin"],
  hasRevision: true,
  latest: true,
  state: "in_review",
  gates: { technical: tech, pedagogical: null, linguistic: null, media: null },
  openFindings: 0,
  openBlocking: 0,
  decision: null,
  availableNow: 0,
  presentationCurrent: false,
};
const ADMIN = ["pedagogical_admin"] as const;
const OWNER = ["editorial_owner"] as const;

describe("readinessBlockers mirrors 0018 mark_ready_for_owner", () => {
  it("missing declarations, a failed gate and an open blocking finding each block; four passes and no blocking finding do not", () => {
    expect(readinessBlockers(base).map((b) => b.text)).toEqual([
      "Contrôle « Pédagogique » : pas encore déclaré.",
      "Contrôle « Langue française » : pas encore déclaré.",
      "Contrôle « Illustrations et médias » : pas encore déclaré.",
    ]);
    expect(readinessBlockers({ gates: { ...allPass, linguistic: fail }, openBlocking: 0 }).map((b) => b.text)).toEqual(["Contrôle « Langue française » : déclaré échoué."]);
    expect(readinessBlockers({ gates: { ...allPass, technical: { outcome: "fail", attribution: "computed_system" } }, openBlocking: 0 })[0]!.stage).toBe("qa");
    expect(readinessBlockers({ gates: { ...allPass, technical: null }, openBlocking: 0 }).length).toBe(1);
    expect(readinessBlockers({ gates: allPass, openBlocking: 2 }).map((b) => [b.stage, b.text])).toEqual([["review", "2 remarque(s) bloquante(s) ouverte(s) dans l’historique du paquet."]]);
    expect(readinessBlockers({ gates: allPass, openBlocking: 0 })).toEqual([]);
  });
});

describe("editorialGuide: the next action of THIS role, never a shortcut", () => {
  it("no revision: the pedagogical administration imports; the owner waits", () => {
    const g = editorialGuide({ ...base, hasRevision: false, state: null });
    expect([g.next.actor, g.next.stage, g.tone]).toEqual(["you", "import", "none"]);
    expect(editorialGuide({ ...base, roles: OWNER, hasRevision: false, state: null }).next.actor).toBe("other");
    expect(g.stages.map((s) => s.status)).toEqual(["current", "todo", "todo", "todo", "todo", "todo"]);
  });

  it("draft / in review: the admin submits, declares, then marks ready only without blockers (the exact offer of editorialOffers)", () => {
    expect(editorialGuide({ ...base, state: "draft" }).next).toMatchObject({ actor: "you", stage: "prepare" });
    const blocked = editorialGuide(base);
    expect([blocked.next.actor, blocked.next.title, blocked.blockers.length]).toEqual(["you", "Lever les points bloquants", 3]);
    const ready = editorialGuide({ ...base, gates: allPass });
    expect([ready.next.title, ready.blockers.length, ready.stages.find((s) => s.key === "prepare")!.status]).toEqual(["Marquer la révision prête pour la décision", 0, "current"]);
    // The guide never offers a transition editorialOffers does not offer.
    expect(editorialOffers({ roles: ADMIN, latest: true, state: "in_review", hasOpenFinding: false, decision: null, publishedCount: 0, withdrawnCount: 0, presentationCurrent: false }).transitions).toContain(
      "mark_ready_for_owner",
    );
    // The owner never acts on readiness: it waits (and may record findings).
    expect(editorialGuide({ ...base, roles: OWNER, gates: allPass }).next.actor).toBe("other");
    // An open blocking finding blocks and turns the tone to « Bloqué ».
    const f = editorialGuide({ ...base, gates: allPass, openFindings: 1, openBlocking: 1 });
    expect([f.tone, f.blockers[0]!.stage, f.stages.find((s) => s.key === "review")!.status]).toEqual(["blocked", "review", "blocked"]);
  });

  it("ready for the owner: only the owner acts; the presentation comes before the decision", () => {
    const r: GuideInput = { ...base, roles: OWNER, state: "ready_for_owner", gates: allPass };
    expect(editorialGuide(r).next).toMatchObject({ actor: "you", title: "Ouvrir la présentation pour décision", stage: "decision" });
    expect(editorialGuide({ ...r, presentationCurrent: true }).next).toMatchObject({ actor: "you", title: "Enregistrer votre décision" });
    expect(editorialGuide({ ...r, roles: ADMIN, presentationCurrent: true }).next).toMatchObject({ actor: "other", title: "En attente de la décision" });
    expect(editorialGuide(r).tone).toBe("pending");
  });

  it("acceptance is never inferred from passing checks; publication is a separate step", () => {
    // Four passing gates, no decision: not accepted, publication still to come.
    const g = editorialGuide({ ...base, gates: allPass });
    expect(g.tone).toBe("pending");
    expect(g.stages.find((s) => s.key === "decision")!.status).toBe("todo");
    expect(g.stages.find((s) => s.key === "publication")!.status).toBe("todo");
    // Hidden acceptance: accepted, nothing visible; the owner may make it visible, the admin waits.
    const hidden: GuideInput = { ...base, roles: OWNER, state: "owner_accepted", gates: allPass, decision: { decision: "accepted", visibility: "hidden", madeVisible: false } };
    const h = editorialGuide(hidden);
    expect([h.tone, h.next.actor, h.next.stage, h.stages.find((s) => s.key === "publication")!.status]).toEqual(["accepted", "you", "publication", "current"]);
    expect(editorialGuide({ ...hidden, roles: ADMIN }).next.actor).toBe("other");
    // Published: nothing required; the count shown is the effective availability.
    const p = editorialGuide({ ...hidden, state: "published_local", decision: { decision: "accepted", visibility: "family_app", madeVisible: false }, availableNow: 44 });
    expect([p.tone, p.next.actor, p.stages.at(-1)!.status, p.stages.at(-1)!.summary]).toEqual(["published", "none", "done", "44 leçon(s) disponible(s) maintenant pour les familles de cet environnement."]);
    // Refused: publication is « sans objet »; the admin imports a new revision.
    const rej = editorialGuide({ ...base, state: "owner_rejected", gates: allPass, decision: { decision: "rejected", visibility: "hidden", madeVisible: false } });
    expect([rej.tone, rej.next.actor, rej.next.stage, rej.stages.at(-1)!.status]).toEqual(["rejected", "you", "import", "skipped"]);
  });

  it("integration review: « publié » follows EFFECTIVE availability (withdrawn / superseded are never shown published)", () => {
    const pub: GuideInput = { ...base, roles: OWNER, state: "published_local", gates: allPass, decision: { decision: "accepted", visibility: "family_app", madeVisible: false }, availableNow: 0 };
    // Latest revision, every lesson withdrawn: warning tone, the owner (restore role) is guided, the admin waits.
    const w = editorialGuide(pub);
    expect([w.tone, w.next.actor, w.next.stage, w.stages.at(-1)!.status]).toEqual(["withdrawn", "you", "publication", "blocked"]);
    expect(w.stages.at(-1)!.summary).toContain("retirée par sécurité");
    expect(editorialGuide({ ...pub, roles: ADMIN }).next).toMatchObject({ actor: "other", title: "Retiré par sécurité" });
    expect(editorialOffers({ roles: ADMIN, latest: true, state: "published_local", hasOpenFinding: false, decision: { decision: "accepted", visibility: "family_app", madeVisible: false }, publishedCount: 44, withdrawnCount: 44, presentationCurrent: false }).restore).toBe(false);
    // A hidden acceptance later made visible, then withdrawn: same.
    expect(editorialGuide({ ...pub, state: "owner_accepted", decision: { decision: "accepted", visibility: "hidden", madeVisible: true } }).tone).toBe("withdrawn");
    // Superseded published revision: history only, never « publié », no action.
    const sup = editorialGuide({ ...pub, latest: false });
    expect([sup.tone, sup.next.actor, sup.stages.at(-1)!.status]).toEqual(["accepted", "none", "done"]);
    expect(sup.stages.at(-1)!.summary).toContain("Révision remplacée");
    // Partially withdrawn but some lessons still available: published, with the effective count.
    expect(editorialGuide({ ...pub, availableNow: 3 }).stages.at(-1)!.summary).toBe("3 leçon(s) disponible(s) maintenant pour les familles de cet environnement.");
    expect(editorialGuide({ ...pub, availableNow: 3 }).tone).toBe("published");
  });

  it("integration review: failed and missing gates are marked distinctly (fail blocks QA; missing is work in progress)", () => {
    const missing = editorialGuide({ ...base, gates: { technical: null, pedagogical: null, linguistic: null, media: null } });
    expect(missing.stages.find((s) => s.key === "qa")).toMatchObject({ status: "current", summary: "Technique : absent · déclarations réussies : 0 / 3." });
    expect(missing.blockers[0]!.text).toBe("Le contrôle technique n’a pas été calculé sur cette révision.");
    const failed = editorialGuide({ ...base, gates: { ...allPass, media: fail } });
    expect([failed.tone, failed.stages.find((s) => s.key === "qa")!.status]).toEqual(["blocked", "blocked"]);
    expect(failed.blockers.map((b) => b.text)).toEqual(["Contrôle « Illustrations et médias » : déclaré échoué."]);
    const techFail = editorialGuide({ ...base, gates: { ...allPass, technical: { outcome: "fail", attribution: "computed_system" } } });
    expect(techFail.stages.find((s) => s.key === "qa")!.summary).toContain("Technique : échoué");
  });

  it("changes requested: a corrected revision is imported by the admin; a superseded revision offers no action", () => {
    expect(editorialGuide({ ...base, state: "changes_requested" }).next).toMatchObject({ actor: "you", stage: "import" });
    expect(editorialGuide({ ...base, state: "changes_requested" }).tone).toBe("blocked");
    expect(editorialGuide({ ...base, latest: false }).next.actor).toBe("none");
    expect(editorialGuide({ ...base, roles: ["pedagogical_admin", "editorial_owner"], latest: false, state: "ready_for_owner" }).next.actor).toBe("none");
  });
});

describe("dashboard card and rendered guide", () => {
  const card: PackageCard = {
    packageId: "TK-PKG-2026-09-FICTIF",
    month: "2026-09",
    levels: ["PS", "GS"],
    contentOrigin: "fictional_fixture",
    executionScope: "fictional_fixture",
    revisionCount: 1,
    latest: {
      revisionId: "7c3a9e10-1b2c-4d5e-8f90-a1b2c3d4e5f6",
      revisionNo: 1,
      manifestSha256: "a".repeat(64),
      state: "in_review",
      decision: null,
      visibility: null,
      madeVisible: false,
      publicationPointers: 0,
      everPublished: 0,
      availableNow: 0,
      lessonCount: { PS: 22, GS: 22 },
      gates: { technical: tech, pedagogical: pass },
      openFindings: 1,
      openBlocking: 1,
    },
  };

  it("guideOfCard reads the latest revision's gates and lineage findings (never a presentation)", () => {
    const g = guideOfCard(card, ADMIN);
    expect(g.blockers.map((b) => b.text)).toEqual([
      "Contrôle « Langue française » : pas encore déclaré.",
      "Contrôle « Illustrations et médias » : pas encore déclaré.",
      "1 remarque(s) bloquante(s) ouverte(s) dans l’historique du paquet.",
    ]);
    expect(guideOfCard({ ...card, latest: { ...card.latest!, state: "ready_for_owner" } }, OWNER).next.title).toBe("Ouvrir la présentation pour décision");
    expect(guideOfCard({ ...card, revisionCount: 0, latest: null }, ADMIN).next.stage).toBe("import");
  });

  it("the rendered guide has links only (no button, form or input) and exactly one current step", () => {
    const links = { import: "/i", review: "#par-date", qa: "#controles", prepare: "#circuit", decision: "#decision", publication: "#publication" };
    const html = renderToStaticMarkup(createElement(WorkflowGuide, { guide: guideOfCard(card, ADMIN), links }));
    expect(html).not.toMatch(/<(button|form|input|select|textarea)\b/);
    expect(html.match(/aria-current="step"/g)).toHaveLength(1);
    expect(html).toContain("Prochaine étape");
    expect(html).toContain('href="#controles"');
    // Owner view of the same card: no « Aller à l’étape » action link (another role acts).
    expect(renderToStaticMarkup(createElement(WorkflowGuide, { guide: guideOfCard(card, OWNER), links }))).not.toContain("Aller à l’étape");
  });
});

describe("DatePairs: PS and GS side by side per date", () => {
  const l = (level: "PS" | "GS", date: string, extra: Partial<ReviewLesson> = {}): ReviewLesson => ({
    level,
    date,
    title: `${level} ${date}`,
    goals: [],
    childSentence: "",
    activities: [],
    totalMinutes: 45,
    focus: [],
    review: [],
    observe: [],
    priorities: [],
    consolidation: false,
    illustrations: 0,
    findings: { open: 0, openBlocking: 0, total: 0 },
    available: false,
    lastSafetyEvent: null,
    ...extra,
  });
  const overview = { PS: [l("PS", "2026-09-02"), l("PS", "2026-09-03")], GS: [l("GS", "2026-09-03", { findings: { open: 1, openBlocking: 1, total: 1 } })] };

  it("every date once, sorted, with each level's lesson or none", () => {
    expect(pairByDate(overview, ["PS", "GS"]).map((r) => [r.date, r.cells.map((c) => c.lesson?.title ?? null)])).toEqual([
      ["2026-09-02", ["PS 2026-09-02", null]],
      ["2026-09-03", ["PS 2026-09-03", "GS 2026-09-03"]],
    ]);
  });

  it("links open the preview at its main content, so existing preview-link selectors stay unique", () => {
    const html = renderToStaticMarkup(createElement(DatePairs, { revisionId: "r", overview, levels: ["PS", "GS"] }));
    expect([...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1])).toEqual(["/pedagogie/revision/r/lecon/PS/2026-09-02#main", "/pedagogie/revision/r/lecon/PS/2026-09-03#main", "/pedagogie/revision/r/lecon/GS/2026-09-03#main"]);
    expect(html).toContain("Pas de leçon ce jour");
    expect(html).toContain("1 bloquante(s)");
  });
});
