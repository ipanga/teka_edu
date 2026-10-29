/**
 * Phase 3D.3: which editorial controls a revision page OFFERS to the current roles, from the state
 * the page read. A UI convenience only (no dead or misleading control): the authoritative SQL
 * function of each action re-derives the actor, the capability and every state rule, and its
 * refusal is shown honestly. Mirrors 0018 (transition, gates, findings, presentation, decision,
 * visibility, withdrawal, restore) and the capability map of src/server/authz/policy.ts.
 */
import type { WorkflowState } from "./contracts/editorial";

export type OfferInput = {
  roles: readonly ("pedagogical_admin" | "editorial_owner")[];
  latest: boolean;
  state: WorkflowState | null;
  hasOpenFinding: boolean;
  decision: { decision: "accepted" | "rejected" | "accepted_subset"; visibility: "family_app" | "hidden"; madeVisible: boolean } | null;
  /** Lessons whose published pointer is this revision and whose latest safety event is not a withdrawal. */
  publishedCount: number;
  withdrawnCount: number;
  /** The presentation shown to THIS adult in THIS session binds the current manifest. */
  presentationCurrent: boolean;
};

export type Offers = {
  transitions: ("submit_for_review" | "request_changes" | "mark_ready_for_owner")[];
  declareGate: boolean;
  recordFinding: boolean;
  resolveFinding: boolean;
  present: boolean;
  decide: boolean;
  makeVisible: boolean;
  withdraw: boolean;
  restore: boolean;
};

export function editorialOffers(i: OfferInput): Offers {
  const admin = i.roles.includes("pedagogical_admin");
  const owner = i.roles.includes("editorial_owner");
  const transitions: Offers["transitions"] = [];
  if (i.latest && admin && i.state === "draft") transitions.push("submit_for_review");
  if (i.latest && admin && i.state === "in_review") transitions.push("mark_ready_for_owner");
  if (i.latest && (admin || owner) && (i.state === "in_review" || i.state === "ready_for_owner") && i.hasOpenFinding) transitions.push("request_changes");
  const accepted = !!i.decision && i.decision.decision !== "rejected";
  const visible = accepted && (i.decision!.visibility === "family_app" || i.decision!.madeVisible);
  const readyUndecided = i.latest && i.state === "ready_for_owner" && !i.decision;
  return {
    transitions,
    declareGate: i.latest && admin && (i.state === "draft" || i.state === "in_review"),
    recordFinding: i.latest && (admin || owner),
    resolveFinding: admin || owner,
    present: owner && readyUndecided,
    decide: owner && readyUndecided && i.presentationCurrent,
    makeVisible: owner && i.latest && accepted && i.decision!.visibility === "hidden" && !i.decision!.madeVisible,
    withdraw: (admin || owner) && i.publishedCount > 0,
    restore: owner && i.latest && visible && i.withdrawnCount > 0,
  };
}
