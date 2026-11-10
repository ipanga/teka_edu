# Teka Edu — Phase 4 Stage 4.0 — Final verification report

Date: 2026-11-09. Author: Claude Code CLI (native Claude Max login; no Anthropic API, SDK inference or subagent), task
stage41_native02, with Root's four precision corrections applied in task stage41_native03, under Codex Root supervision. Written from Root's actual private receipts and the owner's own words.
Codex Root's decisions and checks are attributed to Root; nothing Root did is presented as Claude's execution.

## 1. Verdict

**Stage 4.0: GO for LOCAL September 2026 draft authoring only (22 PS + 22 GS guides).**

- Root's decision `PASS_FOR_AUTHORIZED_LOCAL_SEPTEMBER_DRAFT_AUTHORING` (2026-11-09 08:57 UTC): 15 of 15 checks true.
- **Not** owner acceptance of any lesson, **not** publication, **not** October, **not** production.
- Earlier reports keep their own dated verdicts: the [Stage 4.0 readiness report](TEKA_EDU_STAGE4_0_OWNER_ACCESS_READINESS_REPORT.md)
  (2026-11-06, NOT READY) and the [A2 implementation report](TEKA_EDU_STAGE4_0_A2_RECOVERY_IMPLEMENTATION_REPORT.md)
  (2026-11-08, PASS WITH BLOCKERS). This report supersedes their *current* status only.

## 2. Owner decisions in force

| Decision | Scope |
|---|---|
| A2 implementation **ACCEPTED** (2026-11-09) | Within the verified local scope only |
| Phase 4 authorisation (2026-11-06), conditional | September 2026 only: 22 PS + 22 GS on the accepted projection |
| R54 | Accepted for the implemented and verified A2 cases only; **not** fully resolved |
| B1 (secondary authenticator) | **DEFERRED** (future direction) |
| Recovery after loss of every factor and code | **DISABLED** (intentional lockout) |

Not authorised: owner acceptance or publication of any content, October or later months, production, OVHcloud, SSH,
DNS, TLS, Resend activation or any real send.

## 3. What was verified, and how

| Item | Evidence kind | Who | Result |
|---|---|---|---|
| Owner registration, local e-mail confirmation, provisioning participation, TOTP enrolment, fresh password + new-TOTP sign-in, `/pedagogie` opened, 10 recovery codes stored apart from the phone | **Owner-reported** human result (owner's words: « Editorial page opens; recovery codes stored separately ») | The owner | Reported complete. No agent saw, typed or recorded any secret |
| Database corroboration (aggregate counts and booleans only) | One approved read-only verifier run (`BEGIN READ ONLY` … `ROLLBACK`, 2026-11-09 08:52 UTC) | Executed once by Claude Code (stage40_native01) with Root's prior approval; reviewed by Root | 13 of 13 hard predicates true |
| Curriculum projection | Root's own independent read-only recomputation (08:53:58 UTC) | Root | PASS: accepted projection exact |
| Source preservation, **before the Stage 4.1 documentation and content edits** | Root's file-hash check at its 08:57 UTC gate | Root | All 1 221 expected worktree files exact; index empty. The Stage 4.1 documents written afterwards change some of those bytes by design |
| Exact-head CI of `58260f33…` | Root's read of the actual GitHub job and artifact | Root | Run 42514176137, all 26 steps success |

**Database facts (aggregates only; local `teka_dev`, sealed `canonical_local`).**
- One active, verified adult; one `editorial_owner` grant; 0 other staff roles; 0 operator authorisations.
- One verified, unlocked TOTP factor; the account-wide MFA failure count (`auth_mfa_state`) is 0. One A2 code bank
  with strictly valid shape and 10 unused codes.
  Only the server-computed shape and count were read: never a code, digest or bank.
- Audit: 12 events. The sign-up, e-mail verification, MFA enrolment and 2 password + TOTP sign-ins correlate with the
  sole adult account. The `editorial_owner` provisioning event is **attested by the operator**, as the procedure
  requires; it is not an independent identity proof. 0 denied, 0 failures, 0 recovery or replacement events.
  *(Correction: the stage40_native01 delivery said « all 12 events by the owner ». That was too broad: the grant
  carries the operator's attestation. No raw actor label, reason or identifier was inspected.)*
- Catalog: 59-table inventory, 23-entry journal, accepted curriculum projection, 12 FORCE RLS tables, 13 editorial
  definers, 10 deployed security function bodies equal to the frozen SQL, role catalogue exact.
- Mail: 3 outbox rows, all local Mailpit and template v2; 0 Resend rows; nothing pending.

**Informational, reviewed by Root, not a blocker.**
- One household, one membership and one idempotency record: consistent with the sole adult's own initial workspace
  (`createInitialHousehold`). 0 children, 0 learning sessions, 0 observations.
- 2 unexpired staff sessions at the current version and epoch, 0 usable at the snapshot: normal idle / 8 h expiry.
  No session was refreshed or bypassed by an agent.
- The old challenge-based « session after enrolment » diagnostic reads false by design: completing enrolment deletes
  the challenge rows. It is therefore **not used as proof either way**: neither of a missing sign-in, nor of a
  successful one, nor of their order. The evidence used is the verified factor, the current-epoch password + TOTP
  session records, the successful audit counts and the owner's own explicit manual reply (owner-attributed).

## 4. CI and checks, bound to their source

- **CI** 42514176137 (job 128833454528) ran on exact `58260f33ed8acabf40be3ef7b688b7f813350f2d`, the documentation head
  whose application source equals A2 commit `14065276…`. Root's artifact read: unit 810, real PostgreSQL 721, browser
  77 (73 + 2 + 2), 268 accessibility rows. Earlier source CI 42503725501 ran on `14065276…` itself.
- **The 2026-11-09 checks are read-only.** They ran no test and changed no source, so no new CI applies to them.
- **Branch `codex/phase4-september-2026-content` currently points at the already CI-verified `58260f33…`** and carries
  no commit of its own yet. Its uncommitted Stage 4.1 changes (these documents, the September drafts and the content
  validator) are **not** covered by that CI; they need their own commit and exact-head CI later.

## 5. Limits stated honestly (not verified)

- Ownership of an external mailbox: Mailpit confirmation is a local workflow only.
- Contents and location of the offline recovery-code backup: owner report only.
- Whether the operator dry run preceded `--execute`: not observable read-only.
- The live browser state: not observed by any agent; the owner chose the manual check.
- External production state: not inspected. No claim about global production absence is made.

## 6. Risks after Stage 4.0

- **R96** — the owner's local personal setup is verified, within the limits of §5.
- **R54** — accepted for the implemented A2 cases only; not fully resolved. All-factor loss stays a DISABLED lockout.
- **R98** — the A2 residual limits are accepted in local scope and still tracked.
- **R28, R90, R93–R95** and every production gate stay open.

## 7. Consequence for September authoring

- **RBAC.** The sole `editorial_owner` may read, review and decide. Under the accepted RBAC, creating or importing
  drafts and declaring QA need `pedagogical_admin`. That role is **not** granted, and no agent grants roles, creates
  accounts, uses the owner's credentials or imports directly into the database.
- **File drafts are authorised now.** A canonical import is a later step: it needs the owner's participation and a
  reviewed normal procedure.
- **Plan.** [`docs/phase4/SEPTEMBER_2026_AUTHORING_PLAN.md`](docs/phase4/SEPTEMBER_2026_AUTHORING_PLAN.md).
- **Monthly gates still apply.** Human QA, acceptance and publication need the actual owner. Codex QA is recorded as
  `ai_supervisory`, never as human work.
- **Report B** (`TEKA_EDU_PHASE4_SEPTEMBER_2026_CONTENT_REPORT.md`) is prepared after all 44 guides are written and
  reviewed, and **before** the owner's decision: it presents the package with human QA and owner acceptance marked
  PENDING.
