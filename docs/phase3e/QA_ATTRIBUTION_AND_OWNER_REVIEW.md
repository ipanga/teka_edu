# Phase 3E — Practical QA attribution and owner review (Workstream D)

Status (2026-10-30, authored in Native05 (quota-interrupted) and corrected in Native05b under Root's source gate): **source
AUTHORED; not exercised on a real database yet.** No genuine QA declaration, finding, presentation or decision exists; nothing here is
pedagogical approval.

**Update 2026-10-30 (Native06b, Native07): ACTUALLY exercised with SYNTHETIC data only.** The real-PostgreSQL integration suite and
the canonical-rehearsal E2E ran on disposable databases (Native06b, `TESTING.md` §1c), and Native07 prepared a retained synthetic
rehearsal browser database through the real UI: three gate declarations forced to `synthetic_simulation` with server-stored review
documents, one minor finding resolved « sans suite », revision 1 ready for a SIMULATED decision with zero decisions (`TESTING.md`
§1d). Every attribution there is `synthetic_simulation` or `computed_system`. Genuine declarations, findings and decisions by real
people remain **PENDING HUMAN PARTICIPATION**; no synthetic record is pedagogical approval.

**Update 2026-10-30 (Root gate Native08):** Root's actual review of that rehearsal (four widths) completed the SIMULATED path: the
owner overview of the 44 guides by PS / GS and date with summaries, full previews, media and stored evidence, a natural-language
decision bound to revision 1 (no hash to type), local publication, scoped withdrawal / restoration, and a revision-2 import that
starts a fresh technical-only gate with no inherited declaration or decision. Root's read-only database review counted 1 simulated
`rehearsal_authorization`, **0 genuine owner acceptances and 0 human QA attestations** ([`TESTING.md`](TESTING.md) §1e). The canonical
`teka_dev` holds no declaration, finding, presentation or decision.

**Update 2026-10-30 (Root gate Native09):** the canonical app now RUNS locally on `http://localhost:3006` against that EMPTY
`teka_dev`, with an environment notice that names the owner's own adult account and fictional children's data. This makes genuine
work technically possible later; it records nothing. `teka_dev` still holds **0 accounts, 0 staff roles, 0 declarations, findings,
presentations or decisions, 0 genuine owner acceptances and 0 human QA attestations**; the genuine owner's account / MFA / grant,
any human QA and every genuine decision remain PENDING HUMAN PARTICIPATION. Genuine monthly authoring is out of Phase 3E.

**Update 2026-10-31 (Root gate Native10):** the attribution, stored-evidence and owner-review implementation is committed
(`2e54e736b8eda29ac9abf211839b85a51e8487eb`) and its exact implementation-head CI succeeded (run 41173792144, including the
canonical-rehearsal E2E: overview by level and date, synthetic attribution, simulated decision bound to the presented revision). That
is technical verification on synthetic data only: no rehearsal decision, server score, automated test or AI QA is genuine human or
pedagogical approval. `teka_dev` still holds 0 declarations, findings, presentations, decisions, genuine owner acceptances and human QA
attestations.

## 1. Who does what (accepted protocol, unchanged)

- **Codex** performs independent supervisory QA/QC (pedagogical, linguistic, technical, media) and produces structured findings.
- **Claude Code** implements corrections and runs the technical tests.
- **The owner** reviews the actual lessons and makes the final, explicit decision. No second human reviewer is required.
- An AI review or an automated test never stands for human pedagogical approval.

## 2. Structured, attributed evidence (D7)

Every NEW gate declaration and finding states its **attribution** (migration 0022):

| Attribution | Meaning | Where it can occur |
|---|---|---|
| `computed_system` | the technical gate computed by SQL | every scope |
| `ai_supervisory` | Codex's supervisory QA, recorded by the declaring account | canonical_local (chosen explicitly) |
| `human_self_attested` | work the AUTHENTICATED declarer states they performed personally | canonical_local (chosen explicitly) |
| `synthetic_simulation` | forced in the fixture and rehearsal scopes, whatever is requested | fixture, canonical_rehearsal |
| *(none)* | rows written before 0022: « historique non attribué » | history; never relabelled |

The declarer is always the authenticated adult SQL derives; no field can name another person. A self-attestation is a statement of
that person, not a proof of identity, expertise or that the work happened (R95); the UI shows this limit next to every choice. A
canonical_local declaration or finding without an attribution is refused (422 `attribution_required`). The review evidence digest the
presentation is bound to (`teka-review-evidence/2`) includes each attribution, so any later record makes a presentation stale.

### Stored supporting evidence — no hash to type (Native05b)

Chosen shape: a nullable `editorial_qa_gate.evidence_document` (jsonb), distinct from the computed technical `report` (the existing
method / report pairing and the 13-definer inventory are kept).

- **Genuine (canonical_local) and rehearsal (canonical_rehearsal) declarations** send NO digest. The declarer chooses the gate and the
  outcome, writes the declaration and describes **the work actually done** (« Travail de contrôle effectué »); an external reference
  is optional. The SQL definer, after its locks and the actor check, builds the immutable document `teka-declared-review/1`: package,
  revision and manifest, scope, month and levels, gate, outcome, declaration (verbatim), the **resolved attribution** (a rehearsal is
  forced to `synthetic_simulation` BEFORE hashing), the authenticated declarer (pseudonymous id and role, derived by SQL), the
  described work, the external reference **marked unverified**, the technical gate's outcome and report digest, and every structured
  finding of the lineage with its resolution as it stands at that moment. SQL computes the document's SHA-256 (stored as
  `evidence_sha256`; the reference is `stored:teka-declared-review/1`). The guard re-checks the binding of the document to its row.
  Nobody can name another person, choose the scope or supply the digest.
- **The owner reads it** on the revision page (« Compte rendu enregistré de ce contrôle »): the work described, the attribution,
  role and time, the technical gate then, the external reference « non vérifiée », and the findings with their treatment; the digest is
  shown only as an audit detail (nothing to copy).
- **Trust limits.** The document proves what was DECLARED, by which authenticated account, about which exact revision, and which
  findings existed then; it does not prove the work happened or its quality (R95). An external reference was named by the declarer:
  no bytes were uploaded or hashed, and it is never presented as verified.
- **Legacy and fixtures.** Fixture declarations keep the Phase 3D citation of external evidence (SHA-256 + reference, required; its
  bytes are not verified by the server, as the page states). Rows written before 0022 are unchanged (no stored document).
- Any later gate, finding or resolution changes the review-evidence digest, so an older presentation is refused as stale.

## 3. The owner's review of a month (D8)

The revision page (`/pedagogie/revision/<id>`) organises the month by **level (PS, then GS) and date**: for each of the 22 + 22
September guides a readable card with the title, goals, the child's sentence, the activities and their minutes (~45 min in total),
the slot's objectives in French (worked, revised; consolidation sessions marked), **the guide's actual observation priorities**
(Native05b: the 1–2 stored priorities with the competency's French objective, what the adult watches for and where the evidence is
gathered; on the 19 consolidation sessions these are revisited competencies, per TK-PED-ADD-0001), the matrix's planned observe tags
under their own label (« Repères d’observation de la matrice annuelle », absent on consolidation sessions), illustrations, the
lesson's findings and its current availability, with ONE link to the complete read-only guide (illustrations with their alt text
and provenance, and the A4 print). Neither list creates a formal checkpoint or marks anything mastered. The same page shows provenance (fixture / rehearsal / genuine), the lesson rules of the manifest, the curriculum reference,
the workflow history, the four gates with method and attribution, the finding lineage with resolutions, the publication history,
and whether the revision is the latest or superseded (with a link to the latest).

- **No hash to type.** The server computes and binds the manifest, presentation and evidence digests; the hashes shown are for
  verification only; a stale presentation is refused.
- **Natural words, verbatim.** The decision is an explicit choice (accept, accept a subset, refuse) plus the owner's own words,
  stored exactly as typed. A rehearsal prefills the visible `[ESSAI SYNTHÉTIQUE] ` label (simulated authorisation); genuine words
  carry no reserved marker.
- **Refusal without a false claim.** Refusing never requires declaring an exhaustive review: the form says so.
- **Optional « Lue » boxes** are a reading aid of the page only: plain unstored checkboxes, nothing saved locally or sent, and they
  prove nothing about the review.
- The client forms keep the hydration / native POST / frozen-request safeguards of Phase 3D (`ClientForm`, `useEditorialAction`).
- French labels, keyboard focus and error summaries as in Phase 3D; responsive at 360 / 390 / 768 / 1440 by design. **The actual
  four-width browser and axe checks run at the next gate** (rehearsal E2E and Root's review). *Update 2026-10-30:* the rehearsal E2E
  ran its four-width axe audits on the editorial and family views (Native06b run 4 and Native07, both 2 / 2 PASS); Root's own
  independent four-width review on the retained rehearsal app 127.0.0.1:3007 is still pending. *Update (Native08 gate):* Root's
  actual four-width review is done: measured and viewed at 360 / 390 / 768 / 1440, keyboard French validation focus, no overflow,
  duplicate ids or unlabelled visible inputs (`TESTING.md` §1e).

## 4. Rehearsal versus genuine work

In a rehearsal database every declaration is a synthetic simulation and every decision a SIMULATED `rehearsal_authorization`,
labelled on screen, in print and in the stored words. Genuine work happens only in a sealed canonical_local database, by the genuine
owner signed in with their own account and MFA; no agent ever records a genuine acceptance.
