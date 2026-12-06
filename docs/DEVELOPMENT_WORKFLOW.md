# Teka Edu: accelerated development workflow (owner-approved policy)

Adopted 2026-11-16 by owner directive (« Accelerated development workflow with strict quality gates »). This file
changes how work is run. It does not relax any security, pedagogical, privacy or production safeguard. If this file
conflicts with an accepted decision in [`DECISIONS.md`](DECISIONS.md), the decision wins until the owner amends it.

> **Dated note (2026-11-17).** The 2026-11-16 statements in §5 item 1 are out of date: September was a `draft` and October had not started. A read-only canonical check on 2026-11-17 found September revision 1 (`598c0dfe…`) and October revision 1 (`8f02022a…`) both `published_local` with one recorded decision each and 44 lessons each. October's decision is a genuine owner acceptance. See the opening note of [`PROJECT_CONTEXT.md`](../PROJECT_CONTEXT.md). §6 adds clarifications for the admin UX and authentication remediation.

## Development ownership transfer · 2026-12-06 (supersedes Codex supervision)

Owner directive of 2026-12-06 (« Development ownership transfer and Phase 05-C recovery »). **Permanent.** It
supersedes every earlier statement that Codex supervises, orchestrates, reviews or approves development, including
§0 (roles table, §0.3 cycle, §0.4 illustration steps, §0.6 Codex items), §1, the 2026-12-03 orchestration amendment,
the Codex parts of the resource-efficiency amendment below, `TEKA_EDU_V2_CODEX_CLAUDE_ORCHESTRATION_WORKFLOW.md` and
older `DECISIONS.md` role entries. Earlier text stays as written for history.

> **Claude Code CLI = primary development, review and QA/QC agent, and issuer of technical phase verdicts.**
> **Codex / ChatGPT = specialized support, primarily original educational illustration generation.**
> **Owner = final decision-maker.**

| Actor | Responsibility |
| --- | --- |
| Claude Code CLI | Architecture and technical direction; planning and execution; application, frontend, backend; database design and migrations; curriculum and educational content production; code review and refactoring; QA/QC and regression; security, accessibility and performance reviews; DevOps, deployment and rollback *preparation*; documentation and project status; French audio production and integration; illustration briefs, processing, integration and QA; final **technical** phase verdicts. |
| Codex / ChatGPT | Generates original illustrations from Claude Code's self-contained briefs (procedure: [`TEKA_EDU_V2_MEDIA_ASSET_STRATEGY.md`](../TEKA_EDU_V2_MEDIA_ASSET_STRATEGY.md) § Illustration production). Optional specialized tasks the owner chooses to route there. Not a mandatory supervisor, reviewer or approver. |
| Owner | Final decisions; every §0.5 approval; production deployment, migration and activation; spending; artistic and voice acceptance; arranging qualified educator, French-listening, rights and supervised child reviews. |

**Review independence.** Claude Code self-review is never presented as independent or as Codex verification. For
critical security, migration, release and phase-verdict changes, Claude Code uses deterministic tests plus a
separate fresh-context reviewer session (a new `claude -p` session or subagent that receives the diff and acceptance
criteria, not the implementer's conclusions). Each verdict states exactly what was verified, by which test or
reviewer session, and what was not verified. Human gates (educator, French listening, rights, child and device tests,
owner acceptance) are never closed by any agent.

**No Codex gate.** Routine implementation, testing and QA/QC continue without Codex approval. Phase verdicts are
PASS, PASS WITH BLOCKERS or FAIL per [`TEKA_EDU_V2_QAQC_ACCEPTANCE_CRITERIA.md`](../TEKA_EDU_V2_QAQC_ACCEPTANCE_CRITERIA.md).

**Unchanged.** §0.2 (Claude Max only, never API keys or paid fallback), §0.5 owner approvals, §4 fixed boundaries,
§6, and every security, privacy, accessibility and production safeguard. Authorization scope is still set per phase
by the owner; this transfer grants no deployment, migration, activation or spending.

**Efficiency.** Repository documents are the project memory; read targeted sections, not whole histories. Verbose
output goes to local log files. Long jobs run detached (`nohup`) with a persistent log and an exit-receipt file, and
are checked by receipt rather than re-run. Do not launch a duplicate while an equivalent job is alive. Make an
honest local Git checkpoint early and often; pending or failed items are recorded as such, never filled in.
Use subagents or extra sessions only when they buy real parallelism or independence.

**Illustrations.** §0.4 steps 2–4 and 7 now belong to Claude Code (need assessment, brief, visual/pedagogical QA,
final rendered review). Codex/ChatGPT only generates. If its allowance is exhausted: notify the owner, record the
batch as `WAITING_FOR_ILLUSTRATIONS` with prompts and references preserved, do not retry, do not buy credits, do not
ship placeholders, continue unrelated work.

**Audio.** Claude Code produces French audio with the local TTS pipeline (approved voice, rights permitting), reuses
approved clips, regenerates only missing or rejected ones, and records hashes. Automated checks never replace
qualified French listening ([`TEKA_EDU_V2_FRENCH_AUDIO_QUALITY_STANDARD.md`](../TEKA_EDU_V2_FRENCH_AUDIO_QUALITY_STANDARD.md)).

## Resource-efficiency amendment · 2026-12-06

> *Superseded in part (same day) by the ownership transfer above: Codex no longer supervises, delegates or verifies.
> The efficiency, media and no-paid-fallback rules below still apply.*

Owner directive of 2026-12-06 (« Resource-efficient Codex and Claude Code orchestration policy »). It lowers
Codex subscription use without lowering implementation, educational, security, accessibility or QA/QC standards.
It applies to future authorized phases only. It adds no scope, authority or spending, and it bypasses no release
gate, owner approval (§0.5) or fixed boundary (§4). Acceptance criteria are never reduced to save model usage.

**What it supersedes.** Where older roles and checklists differ (§0, §0.1, §0.4, §0.6, §1, the 2026-12-03
amendment and `DECISIONS.md` entries), this amendment wins on these points only:
- **Rereads.** The mandatory complete rereads in §0.6 (`PROJECT_CONTEXT.md`, `CODEX_KICKOFF_PROMPT.md`) become
  targeted reads of the relevant files, sections and Git changes. Do not reload unchanged files or whole
  historical reports. Dated facts are still re-verified before use (§0.6 item 5).
- **Inspection-only QA.** Statements that Codex only inspects and never runs anything no longer exclude
  independent, targeted verification of critical acceptance criteria. Routine changes get focused checks; full
  regression suites run at phase and release gates. Codex does not take over implementation, builds or Git.
- **Audio.** Local French text-to-speech by Claude Code with an approved voice comes first, reusing approved clips
  and regenerating only missing or rejected ones. Codex generates audio only as a fallback when that is not
  possible. Original illustrations stay with Codex (§0.4).
- **Delegation.** Codex launches and manages Claude Code sessions directly from the right repository or worktree.
  The owner does not hand over routine work orders.

**Execution.** Claude Code runs only through the existing Claude Max subscription (§0.2) and Codex through the
existing ChatGPT subscription. There is no paid fallback: no metered API billing, purchased credits, quota resets,
new subscriptions or recurring costs without explicit owner authorization. When a usage limit nears, keep the Git
checkpoint, status, evidence and next actions so work resumes without repeating completed steps.

**Models.** Recommend economical settings by task: Sol Medium for supervision, planning and independent QA; Sol
Low or Luna for routine orchestration, inventories and deterministic checks; Terra Medium for visual comparison;
Sol High or Astra only for exceptional investigations. Use Standard speed. Avoid Max, Ultra, Fast and needless
parallel agents. If a model cannot be switched programmatically, recommend it at the next task boundary and
disclose any fallback. Never claim a switch that did not happen.

**Context and logs.** Repository documents are the project memory. Keep `AGENTS.md`, `CLAUDE.md`,
`PROJECT_STATUS.md`, `PROJECT_DECISIONS.md`, `CURRENT_PHASE.md` and `HANDOFF.md` lean by using the existing
equivalents (`PROJECT_CONTEXT.md`, `DECISIONS.md`, `PHASE_STATUS.md`, `CODEX_KICKOFF_PROMPT.md`) rather than
creating duplicates. Send verbose Claude Code and test output to bounded local log files. Do not follow
intermediate output continuously, and open logs only when needed. Group related corrections into one work order.
Each Claude Code report, checkpoint and implementation report states the commit SHA, changed files, test
results, unresolved issues, deviations and evidence paths, and nothing more.

**Reusable QA.** Only in the next authorized development scope, establish or improve deterministic validation
with machine-readable results and short summaries: unit and integration, browser and accessibility, curriculum and
lesson schema, media integrity and provenance, visual regression, security and access control, and performance.
This amendment does not authorize building them now.

**Media.** Before generating anything, inventory approved assets, identify missing variants, deduplicate, write one
consolidated manifest and generate only what is required. Keep hashes, provenance, rights and review decisions in
the versioned registry, and never regenerate identical media. Claude Code does resizing, conversion, compression,
sprites, deterministic SVG and integration. The owner-approved Phase 01 interface, Oka mascot and illustration
direction stay preserved. Automated checks never replace qualified human listening, educational review or rights
clearance.

**History.** Earlier text, dated notes and owner approvals are kept as written and not rewritten.

## Codex–Claude Code orchestration amendment · 2026-12-03

The product owner directs Codex to dispatch authorized implementation and corrections directly through
Claude Code CLI, monitor execution, independently verify the resulting diff and reproduce bounded QA checks.
Codex may write review and governance documentation and generate original illustrations. Claude Code owns
routine implementation, tests, multimedia integration, corrections and implementation evidence. This
amendment updates the earlier read-only and prompt handoff model in §0. Existing security, human acceptance,
subscription-only usage, and production approval boundaries apply. The owner retains product and artistic
direction, voice acceptance, physical testing, spending and production authorization.

Use the [verified orchestration workflow](../TEKA_EDU_V2_CODEX_CLAUDE_ORCHESTRATION_WORKFLOW.md)
for permissions, sessions, evidence and retries. Phase 01-R2 authorizes isolated prototype review and corrections.
Phase 02 requires separate owner authorization.

## 0. Agent responsibilities (canonical)

> **Superseded 2026-12-06** for agent roles by [§ Development ownership transfer](#development-ownership-transfer--2026-12-06): Claude Code is the primary development, review and QA/QC agent and issues technical verdicts; Codex/ChatGPT is a supporting tool, mainly for illustration generation. The text below is kept as dated history; its owner-approval, credential and no-API-key rules still apply.

Owner directive of 2026-11-17 (« Permanent AI agent responsibilities »), binding for all current and future phases.
This section is the **single canonical statement** of agent roles. [`PROJECT_CONTEXT.md`](../PROJECT_CONTEXT.md) §2
item 19 and [`CODEX_KICKOFF_PROMPT.md`](../CODEX_KICKOFF_PROMPT.md) point here. It is an owner amendment, so where older
role wording elsewhere (including dated entries in [`DECISIONS.md`](DECISIONS.md)) differs, this section wins. Dated
history is kept as it was and is not rewritten.

> **Codex = Supervisor + Independent QA/QC + Original Image Generation.**
> **Claude Code CLI = All Coding + Implementation + Testing + Technical Execution.**

### 0.1 Roles

| Actor | Does | Never |
|---|---|---|
| Owner | Genuine sign-in, credentials and MFA; personal pedagogical QA declarations; monthly acceptance and family visibility; material product and architecture decisions; every approval listed in §0.5. | Shares passwords, MFA codes, recovery codes or session cookies with an agent. |
| Codex Desktop (Root) | Reads `PROJECT_CONTEXT.md` completely at the start of every task; sets scope, requirements and acceptance criteria; writes actionable briefs for Claude Code and supervises them; independently reviews source changes and architecture, test reports, CI evidence, security findings and real UI screenshots; independent pedagogical and linguistic QA; **generates original educational illustrations** (§0.4); requests corrections and reviews the corrected result; writes one concise consolidated QA/QC report; escalates only genuine owner decisions or critical blockers. Uses read-only capabilities only: it may inspect files, diffs, logs, screenshots and CI evidence. | Writes or modifies application code, test code or repository documentation; implements features or fixes; runs the application's automated test suites; runs builds or deployments; applies migrations; makes Git commits, pushes or other Git writes; changes containers, databases or production systems. Independent QA does not mean duplicating Claude Code's development and testing. If Codex finds an issue, Claude Code fixes and tests it, then Codex reviews the new evidence. |
| Claude Code CLI | **All** technical execution: frontend, backend, Next.js / PWA, PostgreSQL, SQL migrations and RLS, authentication / MFA / session fixes, UI/UX, APIs, educational content files, processing and integration of Codex-generated illustrations, unit / integration / browser / accessibility / security / performance tests, builds, Git (commits, branches, pushes, CI operations), local environment maintenance, explicitly authorised deployments, documentation updates, bug and regression fixes. Works only inside the brief. | Generates original educational illustrations with any image model; records or imitates an owner decision or human declaration; performs an action listed in §0.5 without the owner's explicit approval. |

No agent automates or impersonates genuine owner approval, uses the owner's session or handles owner secrets.

### 0.2 Subscription and session limits (Claude Code CLI)

- Claude Code CLI runs **only** through the owner's existing Claude Max subscription, with native CLI authentication.
- **Never** the Anthropic API, paid API inference, Anthropic SDK API calls, `ANTHROPIC_API_KEY` or any API-key fallback.
  Never an alternate provider or model as a substitute.
- If subscription access is lost or fails, Claude Code **stops and reports**. This includes an authentication failure,
  a plan change and a session or usage limit. Work resumes only through the native Max CLI once access returns.
- Codex does not take over interrupted implementation, testing, build or Git work. It may inspect the partial state
  read-only and send a fresh brief once access returns. Partial output is never counted as a delivery.

### 0.3 Collaboration cycle (every task)

1. **Codex, analyse and plan:** current context, authorised scope, existing evidence, acceptance criteria.
2. **Codex, delegate:** an actionable technical brief to Claude Code CLI.
3. **Claude Code, implement and test:** all coding, tests, corrections and technical validation.
4. **Codex, independent review:** code changes, reports, screenshots, test evidence and GitHub Actions results.
5. **Claude Code, correct:** resolve Codex's findings and rerun the required tests.
6. **Codex, final QA/QC:** confirm the acceptance criteria and send the owner one concise consolidated report.

No unnecessary intermediate phases. Risk-based verification follows §2.

### 0.4 Original educational illustrations

Codex alone generates original educational images (its integrated image generation, including Imagen when available).

1. Claude Code identifies the pedagogical need and writes a detailed asset specification.
2. Codex judges its educational value. Only useful images are made; nothing merely decorative.
3. Codex generates the original image.
4. Codex checks visual quality, consistency, suitability and correctness.
5. Claude Code processes, optimises and integrates the delivered image.
6. Claude Code runs the relevant image, browser, accessibility and print tests.
7. Codex independently reviews the final rendered result.

Characters, proportions, visual identity and style stay consistent across the school year. Provenance,
accessibility, copyright and media-integrity rules apply
([`design/ILLUSTRATION_GUIDELINES.md`](design/ILLUSTRATION_GUIDELINES.md)). If an image is needed, Claude Code waits for
Codex's image. It never substitutes its own.

### 0.5 Owner approval boundaries

Each agent action below needs the owner's explicit approval for that specific action. An approval given in one
context does not carry over to another:
- production deployment or any production operation (OVHcloud, production databases, Cloudflare, DNS, Resend);
- destructive or out-of-scope operations on the canonical PostgreSQL `teka_dev`: any reset, deletion, migration, seed,
  schema change or direct data change that the accepted workflow does not already allow;
- rebuilding, refreshing or restarting the canonical local app `http://localhost:3006` (procedure: Appendix A);
- material product, architecture or curriculum changes.

Monthly content acceptance, family visibility, withdrawal and restoration are the owner's own decisions, made by the
owner in person in the application with step-up. Agents never perform them. The owner's own product use through the
application (sign-in, MFA, QA declarations, decisions, family use) is not an agent operation on `teka_dev` and needs
no further blanket authorisation beyond the application's own checks. *(Clarified 2026-11-17: the earlier list could
be read as requiring extra approval for already approved owner and family product activity.)*

Codex QA never replaces owner acceptance. Agent evidence is never a human declaration (§6 item 4). MFA, RBAC, RLS,
privacy, the 30 min idle and 8 h absolute staff limits, and sensitive-action step-up are never weakened (§4, §6).

### 0.6 Mandatory kickoff checklist (every session, every agent)

> **Superseded 2026-12-06** by the targeted session start in [`CLAUDE.md`](../CLAUDE.md) and § Development ownership transfer: read `docs/PHASE_STATUS.md`, the phase folder, then only the sections of `PROJECT_CONTEXT.md` and this file the task needs. Items 3–5 (subscription-only, §0.5 approvals, read-only re-verification) still apply.

Complete it before acting. Each entry point repeats this requirement: the `PROJECT_CONTEXT.md` handoff rule,
`CODEX_KICKOFF_PROMPT.md` and this file.

1. Read, in this order (the single canonical read order; the `PROJECT_CONTEXT.md` handoff rule and the
   `CODEX_KICKOFF_PROMPT.md` checklist repeat it verbatim):
   1. `PROJECT_CONTEXT.md` **completely**, in sequential chunks if needed;
   2. `docs/DEVELOPMENT_WORKFLOW.md` (this file), at least §0 and any section the task touches;
   3. `CODEX_KICKOFF_PROMPT.md` completely;
   4. the latest owner instruction;
   5. the latest report(s) for the task.
2. Apply §0.1. Codex plans, delegates, reviews and generates images. Claude Code implements, tests and executes only
   within the brief.
3. Claude Code confirms native Claude Max CLI authentication without displaying credentials. No API key may be in use.
   Otherwise stop (§0.2).
4. Identify which planned actions need owner approval (§0.5). Never assume an earlier approval applies.
5. Re-verify dated facts read-only before relying on them: branch, exact SHA, worktree, CI, running image.
6. Illustrations follow §0.4 only.
7. Claude Code reports exact evidence. Codex reviews it independently and sends one consolidated report.

## 1. Authority

Summary only; §0 is canonical. *(Roles superseded 2026-12-06, see § Development ownership transfer: the Root/Codex review duties below now belong to Claude Code with fresh-context reviewer sessions; Codex is illustration support.)*

| Actor | Responsibility |
|---|---|
| Owner | Genuine sign-in, credential and MFA steps; pedagogical QA declarations; monthly content acceptance; material architecture and product decisions; production deployment authorization; explicit approval of destructive operations (§0.5). |
| Codex Desktop (Root) | Orchestrator and independent QA/QC: sets objectives and acceptance criteria, delegates to Claude Code, reviews diffs and evidence (read-only), independently reviews the evidence for high-risk behaviour, reviews pedagogy, and is the **only** agent that generates original educational images. *(Clarified 2026-11-17: « independently verifies » never meant running suites, builds or Git itself; §0.1.)* |
| Claude Code CLI | **Only** agent that implements: code, tests, migrations, UI, documentation, builds, authorized Git operations and authorized deployments. It runs only through the owner's Claude Max subscription with native CLI authentication. **No Anthropic API, paid API inference or API-key fallback, ever** (§0.2). |

No agent automates or impersonates genuine owner approval, uses the owner's session or handles owner secrets.

## 2. Execution rules

1. **Batching.** Group related changes into coherent batches. Do not ask the owner about routine corrections, styling,
   test fixes or non-destructive local details that an approved scope already covers. Root may send corrections back to
   Claude Code until the acceptance criteria are met.
2. **Layered testing** (Claude Code runs every test; Codex reviews the results, §0.1).
   - While implementing: run focused tests on the modified code and its dependencies.
   - Before accepting a batch: run the relevant integration, authorization, regression and UI tests.
   - Before accepting a phase or release candidate: run the full quality pipeline and verify GitHub Actions on the
     exact commit.
   - Do not rerun checks unrelated to what changed (for example, expensive suites for a CSS or documentation-only
     change).
   - **Mandatory security gates, never skipped:** any change that touches authentication, authorization/RBAC, RLS,
     MFA/recovery, financial operations, personal data or publication controls runs its security and real-PostgreSQL
     tests before acceptance.
3. **Evidence reuse.**
   - Bind evidence to commit SHAs, SHA-256 manifests and reproducible test receipts.
   - Earlier evidence may be reused only where it applies to the exact code, data and environment under review and
     the inputs relevant to it are unchanged (confirmed, for data, by hash and manifest checks).
   - Never attribute earlier evidence to changed behaviour; changed behaviour needs fresh evidence.
   - Keep synthetic or fixture evidence clearly separate from genuine canonical evidence.
4. **Isolated parallelism.**
   - Independent tasks may run at the same time, for example content validation and UI review, or unit tests and
     accessibility checks.
   - Never write concurrently to the same canonical database, Git worktree, immutable content package or shared
     deployment state.
   - Use separate worktrees and disposable databases where appropriate, and keep file ownership clear for each
     parallel task so changes integrate without conflict.
5. **Concise reporting.** One consolidated report per meaningful milestone (work done, verified results, defects
   fixed, blockers, owner decisions needed, next action). Raw logs stay as supporting evidence; no duplicate reports.
6. **Material blockers only.**
   - Critical: unsafe security flaws; broken tenant isolation or authentication; missing or altered content; wrong
     curriculum alignment; invalid publication or approval controls; unrecoverable data loss.
   - Non-critical issues do not block; record them in [`RISKS.md`](RISKS.md) only when they are material residual
     risks.
   - Never downgrade a genuine security issue to save time.

## 3. Monthly content production (reusable, gated)

- **Reusable assets.** Each month reuses the lesson specification
  ([`pedagogy/DAILY_LESSON_SPECIFICATION.md`](pedagogy/DAILY_LESSON_SPECIFICATION.md)), the pinned validator and
  assembler (`tools/content/`), curriculum references, activity patterns, linguistic QA criteria, the illustration
  specification ([`design/ILLUSTRATION_GUIDELINES.md`](design/ILLUSTRATION_GUIDELINES.md)), coverage checks and the A4
  print layout. Do not reduce activities to repetitive templates to save time. Add images only when they help teaching.
- **Package.** Claude Code prepares one controlled PS + GS package per month. Automated checks catch structural
  problems. Root then performs an independent semantic and pedagogical review. *(V1 history. V2 monthly packages follow [`TEKA_EDU_V2_MONTHLY_CONTENT_PRODUCTION_WORKFLOW.md`](../TEKA_EDU_V2_MONTHLY_CONTENT_PRODUCTION_WORKFLOW.md); review by Claude Code plus a fresh-context reviewer and the human gates.)*
- **Acceptance gate.** The owner accepts each month explicitly, under
  [`pedagogy/MONTHLY_APPROVAL_PROTOCOL.md`](pedagogy/MONTHLY_APPROVAL_PROTOCOL.md).
- **Strict order.** No lesson for month N+1 is generated before the owner has accepted month N. **October is not
  started until September is accepted.**
- **Allowed before acceptance.** Non-destructive technical preparation for later months (tooling, validators,
  templates, CI) may proceed inside the approved scope, as long as it bypasses no gate and changes no curriculum.

## 4. Fixed boundaries

Without a separate explicit owner authorization, no agent may:
- modify the production OVHcloud servers, deploy, or delete production data;
- activate Resend or access production credentials;
- change the accepted curriculum.

Always, with no exception available under this workflow:
- MFA, RLS, staff permissions and privacy protections are kept intact, never weakened;
- the canonical `teka_dev` database is written only by operations the existing accepted workflow expressly allows.

## 5. Priorities (2026-11-16)

> **Dated history (V1, 2026-11-16).** Current status: [`docs/PHASE_STATUS.md`](PHASE_STATUS.md); V2 phase state: `docs/v2-phase05c/READINESS.md` on branch `codex/v2-phase05c`.

This list states priorities, not a strict sequence: independent workstreams may advance in parallel within §3 and §4.
It adds no prerequisite beyond those in accepted documents ([`DECISIONS.md`](DECISIONS.md), [`RISKS.md`](RISKS.md)).

1. **September 2026 acceptance, first priority** (`TK-PKG-2026-09` revision 1, `draft`, manifest `598c0dfe…`, print
   fix `f03bd9c`).
   - Done: canonical A4 print QA for the four sampled lessons is closed (PASS), see the
     [final canonical print report](../TEKA_EDU_SEPTEMBER_REV1_CANONICAL_PRINT_VERIFICATION_REPORT.md): GS 03/09 and
     GS 07/09 at 9 pages each (first export), PS 08/09 and PS 21/09 at 10 pages each (re-export after image preload).
     This is not human QA, approval or publication.
   - Next, owner: the personal pedagogical review, QA declarations and monthly acceptance decision. September remains
     an unapproved `draft` until then. Publication is a separate, later step.
2. **Monthly cycles, October 2026 onward**, per §3.
3. **Superadmin completion**, building on
   [`design/SUPERADMIN_PRODUCT_REQUIREMENTS.md`](design/SUPERADMIN_PRODUCT_REQUIREMENTS.md) and
   [`architecture/ADMIN_API_CONTRACTS.md`](architecture/ADMIN_API_CONTRACTS.md), with the §2 security gates.
4. **PWA readiness**, per [`architecture/API_FIRST_AND_PWA_STRATEGY.md`](architecture/API_FIRST_AND_PWA_STRATEGY.md),
   including accessibility and responsive QA at 360, 390, 768 and 1440 px.
5. **Pre-production privacy and security**: owner-validated legal notice, child-data and retention policy, staff MFA
   recovery (R54), dependency advisories (R28), and any external review only where accepted documents already
   require it.
6. **Production deployment**, under the owner's authorization and the prerequisites already set in accepted
   documents. Resend remains separately gated by its own owner decision.

Avoid new phases, repeated discovery and speculative architecture work.

## 6. Admin UX and authentication remediation: clarifications (2026-11-17)

These clarifications come from the owner directive of 2026-11-17. They change no security policy.

1. **One configured local host.** The canonical app is used only at `http://localhost:3006`. Session cookies are
   host-only, so `127.0.0.1:3006` is a different site with no session. Rehearsal (`127.0.0.1:3007`) and isolated test
   hosts stay separate. A sign-in prompt after switching hosts is not evidence of a session defect.
2. **Full authentication vs action-specific confirmation.** Full authentication means password + MFA, which opens a
   staff session (8 h absolute, 30 min idle, both unchanged). Action-specific confirmation is the fresh, server-checked
   step-up that owner acceptance, publication, withdrawal and restoration require. Navigating between pages must not
   trigger full authentication within a valid session. Sensitive actions keep their step-up. Reports must say which of
   the two was observed.
3. **Acceptance and local visibility are separate choices.** An owner acceptance records a decision bound to one
   revision and manifest. *(Refined 2026-11-17: the earlier wording said every acceptance is hidden. That was too
   strong.)* In the decision form, family visibility is a **required explicit choice with no default**:
   - « Acceptée mais masquée aux familles » records the acceptance only. Making it visible later is a separate owner
     action with the owner's own words and a new step-up.
   - « Visible dans l'application des familles » keeps the existing `family_app` combination. One clearly labelled,
     step-up-confirmed action records the acceptance **and** the local publication, as two separate recorded
     transitions (`owner_accepted`, then `published_local`). October was recorded this way.

   Withdrawal and restoration remain separate step-up actions. The UI shows acceptance and visibility separately and
   never infers one from the other, nor acceptance from passing tests.
4. **Evidence vs personal decisions.** Agent evidence (computed gates, `ai_supervisory` reviews, read-only checks,
   synthetic rehearsals) is never a human personal declaration or owner decision. The UI may prefill only safe derived
   context (month, level, revision, manifest), never declarations or decisions. Synthetic and canonical evidence stay
   separate. Canonical checks are read-only and end in ROLLBACK.
5. **Verified state and remaining gates.** Verified (read-only, 2026-11-17): October revision 1 `8f02022a…`, 44 / 44
   hashes, the manifest matches the import, a genuine owner acceptance with fresh confirmation, and 44 lessons
   available through local publication. September is preserved as recorded. Remaining: combined build, screens, Codex
   final QA, exact-commit CI, then owner review. See
   [`TEKA_EDU_ADMIN_UX_AND_AUTH_REMEDIATION_REPORT.md`](../TEKA_EDU_ADMIN_UX_AND_AUTH_REMEDIATION_REPORT.md).
6. **Addendum (2026-11-17, combined build verified locally by Codex).** Item 5's combined build, screens and
   canonical recheck are done. The recheck matched in every field except the run tag. Still open: the final exact
   source commit, its CI and owner review.
   - **Admin pages:** a loopback alias host is redirected (307) to the configured host. An expired `/pedagogie` page
     says why and returns there after sign-in. A new sign-in replaces its MFA history entry. Public pages no longer
     count as staff activity.
   - **Not claimed cured:** the owner's same-host symptom was not reproduced.
   - **Browser coverage:** Chromium only. Mobile widths come from viewport emulation, not physical devices.
   - **Policy:** fresh password + MFA sign-in and step-up are unchanged.
   - **Delivery update (2026-11-17).**
     - **Delivered:** the exact source is `18dcb2fd908965a6882c1d99e17cc9cdcf140fb9`
       (`codex/phase4-admin-ux-auth-remediation`). Typecheck, lint and unit 849 passed locally on it.
     - **Scoped runs:** the E2E, real-PostgreSQL and visual/a11y runs were on the parent integration build.
     - **Exact-commit CI: SUCCESS** (was `PENDING` at delivery). All 29 steps of
       [run 44066810528](https://github.com/ipanga/teka_edu/actions/runs/44066810528) succeeded on exact `18dcb2fd…`,
       including the real-PostgreSQL and the three E2E suites. Remaining gate: owner review.
     - **Not yet in use:** the canonical `localhost:3006` still serves the prior build until a rebuild is separately
       authorised. *(Precision, read-only 2026-11-17: the prior build is `5e3350dc`, image `78b521c2…`. The prepared,
       unexecuted refresh is Appendix A.)*

   Details: report §2–§11.

## Appendix A. Canonical local app: Web-only refresh to `18dcb2fd` (prepared 2026-11-17, NOT executed)

**Status: the execution phase (A.3 and, if needed, A.4: the mutating tag, build and swap steps) needs the owner's
explicit approval before it starts.** The approved read-only preflight (A.1) is done. Its immediate re-check before
execution and the read-only receipts of A.3 step 0 are part of that approved execution run. Claude Code CLI executes
it. Codex reviews the receipts and inspects the resulting application. Nothing here touches the database, migrations,
seeds, volumes, Mailpit, the rehearsal app or production.

**No schema or data modification in this task.** No migration, seed, DDL, DML, `db:*` command, volume operation or
direct data change, before, during or after the swap. The only database contacts are the planned read-only probes
(REPEATABLE READ READ ONLY, then ROLLBACK).

**A.1 Verified read-only on 2026-11-17 (re-check every item immediately before execution; any difference = stop):**
- **Source:** `18dcb2fd908965a6882c1d99e17cc9cdcf140fb9` is the head of `origin/codex/phase4-admin-ux-auth-remediation`.
  CI [run 44066810528](https://github.com/ipanga/teka_edu/actions/runs/44066810528) (push, attempt 1, job
  133982480010): success, 29 / 29 steps on that exact SHA. Its tree has 1 334 files.
- **Delta:** 3 commits on top of the running source `5e3350dc…`, 32 paths, all under `src/` and `tests/`. No change to
  the compose files, `Dockerfile`, `.dockerignore`, `package*.json`, migrations, `scripts/` or `tools/`. So no
  migration and no dependency step is needed.
- **Running app:** container `4476a6fe…` with image `sha256:78b521c22ae884a4f335c98be6d59fa023d81a5a596d0d50c503206c6bf63ce8`
  (`5e3350dc`), built by the 2026-11-16 isolated-context refresh. It is healthy, with restart count 0, read-only
  root, tmpfs `/tmp`, `cap_drop ALL`, `no-new-privileges`, user `node`, `unless-stopped`, 0 mounts and
  `127.0.0.1:3006` only. Compose `config-hash` is `577b716c…`, from the three repository compose files with the
  working directory set to the repository.
- **Image tags:** `teka-edu-phase3e-app:latest` points to `78b521c2…`. Kept rollback tags:
  `rollback-f03bd9c-f63cec9f` and `rollback-a2-1e347176`. The second is also the image of the running rehearsal
  app (3007), so never remove it. **No rollback tag exists yet for `78b521c2…`.**
- **Anonymous HTTP:** `/connexion` 200 with no `Set-Cookie`. `/pedagogie` 303 to `/connexion`. The alias host
  `127.0.0.1:3006/pedagogie` currently returns **303** (the delivered build answers 307).
- **Marker:** « Prochaine étape » is in the `18dcb2fd` source and absent from `5e3350dc`.

**A.2 Risks this procedure controls:**
- **Worktree risk.** The repository checkout is on `codex/phase4-september-2026-content` at `f03bd9c` and holds the
  owner's pending document edits. The delivered head lives in a separate worktree. The October worktree holds the
  uncommitted, tested monthly-exporter fix (`tools/content/assemble-upload.ts`). Never run checkout, switch, stash,
  reset, clean or any other Git write. Build only from `git archive` of the exact SHA, so no working-tree file enters
  the image. The exporter fix is not part of `18dcb2fd`, and the refresh leaves it untouched.
- **`latest`-tag risk.** `compose build app` moves `teka-edu-phase3e-app:latest` as soon as it finishes, before the
  swap. Any recreate of `app` after that starts the new image. So: tag the rollback first, swap right after the
  marker scan, and run no other compose command in between. If you stop after the build, point `latest` back
  (A.4) before leaving.

**A.3 Steps** (zsh, one shell session for A.3 and A.4. Claude Code sets `RUN` itself in the first lines below: a
new, empty, private `0700` directory outside Git. Stop if it is not empty or not `0700`):

```sh
REPO=/Users/Apple/Documents/AppDev/Flutter/teka_edu
SHA=18dcb2fd908965a6882c1d99e17cc9cdcf140fb9
OLD=sha256:78b521c22ae884a4f335c98be6d59fa023d81a5a596d0d50c503206c6bf63ce8
RUN=$(mktemp -d "${TMPDIR:-/tmp}/teka-refresh-18dcb2fd.XXXXXX")   # mktemp -d creates it 0700
[ -d "$RUN" ] && [ -z "$(ls -A "$RUN")" ] && [ "$(stat -f %Lp "$RUN")" = 700 ] || { echo "RUN not safe"; exit 1; }
# 0. Before-receipts: allow-listed container/volume/image facts (no env values), Git HEAD/status/index plus the hashes
#    of the owner's pending files and of the October exporter file, the .env.phase3e stat (never read), anonymous HTTP,
#    and the approved read-only canonical probe (REPEATABLE READ READ ONLY, then ROLLBACK; must be all_valid).
# 1. Isolated exact export, verified blob by blob against `git ls-tree -r $SHA` (expect 1334 / 0 mismatches / 0 extras)
git -C "$REPO" archive --format=tar -o "$RUN/ctx.tar" "$SHA"
mkdir "$RUN/ctx" && tar -xf "$RUN/ctx.tar" -C "$RUN/ctx"
# 2. Preserve the exact prior image (add a tag only; never rmi or prune)
docker image tag "$OLD" teka-edu-phase3e-app:rollback-5e3350dc-78b521c2
# 3. Clean build of the app service only, from the isolated context
docker compose -p teka-edu-phase3e --project-directory "$RUN/ctx" --env-file "$REPO/.env.phase3e" \
  -f "$RUN/ctx/compose.yaml" -f "$RUN/ctx/compose.phase3e.yaml" -f "$RUN/ctx/compose.phase3e.canonical.yaml" \
  --profile app build app
# 3b. Record the candidate image ID once (stop if it is empty or still equals OLD)
NEW=$(docker image inspect --format '{{.Id}}' teka-edu-phase3e-app:latest)
[ -n "$NEW" ] && [ "$NEW" != "$OLD" ] || { echo "no new candidate image"; exit 1; }
# 4. Offline marker scan of that exact candidate ID (must print a count > 0 and exit 0)
docker run --rm --pull never --network none --read-only --cap-drop ALL --security-opt no-new-privileges:true \
  --user node --entrypoint node "$NEW" -e "const f=require('fs'),p=require('path');let n=0; \
  const w=d=>{for(const e of f.readdirSync(d,{withFileTypes:true})){const q=p.join(d,e.name);if(e.isDirectory())w(q); \
  else if(['.js','.html','.rsc'].includes(p.extname(q))&&f.readFileSync(q,'utf8').includes('Prochaine étape'))n++}}; \
  w('/app/.next'); \
  console.log(n);process.exit(n?0:1)"
# 4b. Directly before the swap: `latest` must still be the scanned candidate. A different ID means an unexpected
#     external retag: STOP, do not swap, run the A.4 retag, and report both IDs.
[ "$(docker image inspect --format '{{.Id}}' teka-edu-phase3e-app:latest)" = "$NEW" ] || { echo "latest moved"; exit 1; }
# 5. Web-only swap: the exact documented command, from the repository (no build, no dependencies)
cd "$REPO" && docker compose -p teka-edu-phase3e --env-file .env.phase3e -f compose.yaml -f compose.phase3e.yaml \
  -f compose.phase3e.canonical.yaml --profile app up -d --no-build --no-deps app
```

Never run any of these: `up` without the `app` service name (it would start the one-shot `migrate` service, whose
`db:bootstrap` re-asserts role passwords), `--build`, `down`, `-v`, `rm`, `pull`, `prune`, `restart` of another
service, `migrate`, `db:*`, seeds, or any volume command.

**After the swap (all must hold):**
- **App container:** a new container on image `$NEW` (the scanned candidate ID), healthy within 120 s, restart count 0.
- **Configuration:** hardening, port, `config-hash` `577b716c…` and the env key set (key names and booleans only)
  are unchanged.
- **Other state:** every other container record and the volume list are identical. Git state, the owner-file hashes
  and the exporter-file hash are unchanged.
- **Anonymous HTTP:** `/connexion` 200 with no cookie. `/pedagogie` 303 to `/connexion`. The alias host
  `127.0.0.1:3006/pedagogie` now returns **307** to `http://localhost:3006/pedagogie`.
- **Database:** the same read-only probe equals the before-run in every field except the run tag. If the owner's own
  concurrent use of the application causes a genuine record delta, do **not** reverse or alter the data: stop, keep
  both probe receipts, and report the delta for Codex and the owner. Never fix data to make the probe match.

**A.4 Rollback.** Roll back when any of these happens:
- the build fails, or the marker is missing;
- the swap exits non-zero;
- the app is not healthy within 120 s;
- any after-check above fails;
- the owner reports a blocking regression.

```sh
docker image tag teka-edu-phase3e-app:rollback-5e3350dc-78b521c2 teka-edu-phase3e-app:latest
cd "$REPO" && docker compose -p teka-edu-phase3e --env-file .env.phase3e -f compose.yaml -f compose.phase3e.yaml \
  -f compose.phase3e.canonical.yaml --profile app up -d --no-build --no-deps app
```

Then repeat the after-checks against the old build, with these **old-build** assertions in place of the candidate
ones (all other after-checks unchanged):
- **Image:** `latest` and the new app container are on `$OLD` (`78b521c2…`), healthy within 120 s, restart count 0.
- **Anonymous HTTP:** `localhost:3006/connexion` 200 with no cookie. `localhost:3006/pedagogie` **303** to
  `/connexion` (sign-in). `127.0.0.1:3006/pedagogie` **303** to `/connexion` (sign-in), **not** the candidate's 307 to
  `http://localhost:3006/pedagogie`.
- **Database:** as above. A genuine delta from the owner's concurrent use is reported, never reversed.

If the build failed or you stopped before the swap, only the retag is needed (then confirm `latest` is `$OLD`).
Never roll back by rebuilding, never remove the candidate image or any rollback tag, and never touch the database.

**A.5 Owner manual QA** (the owner alone, in their own browser, at `http://localhost:3006` only):
- Sign in with password and MFA, then open at least 10 `/pedagogie` pages.
- Check the dashboard, the six-step guide, the paired PS/GS navigation and the explicit visibility choice. Submit
  nothing unless you intend that decision.
- If a sign-in prompt appears, report only the address bar, the page shown and the approximate idle time.
- Never give an agent passwords, codes, cookies or screenshots that show secrets.

Codex then reviews the receipts and inspects the application independently. The repeated sign-in problem is not
claimed fixed until the owner's real-world use confirms it. September, October, November and production are untouched.
