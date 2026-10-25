# TEKA EDU - PROJECT CONTEXT / SOURCE OF TRUTH

Version: 2.4 (concise rewrite authorised by the owner, prepared 2026-10-25 by Claude Code CLI under Codex supervision; 2.1 applied the Codex Phase 1 review corrections; 2.2 records the Codex independent review and the final Phase 1 editorial corrections; 2.3 records the Codex-directed EVAR all-notions correction; 2.4 records the owner's Phase 1 acceptance, the Phase 2 authorisation and the versioned baseline; v2.3 SHA-256 `e476bada...3da6c0`; v1.0 backup: `/private/tmp/teka-phase1-audit/PROJECT_CONTEXT.v1.0.backup.md`, SHA-256 `0d05323c...9d5665`)
Canonical working directory: `/Users/Apple/Documents/AppDev/Flutter/teka_edu` · Private repository: `https://github.com/ipanga/teka_edu.git` · Public domain: `https://edu.tootiye.com`

> **Mandatory handoff rule.** Any agent joining this project must first read this file **completely**, then `CODEX_KICKOFF_PROMPT.md` completely, then the latest owner instruction and the latest phase report(s), before acting. Facts about servers, repositories or data in this file are dated observations, not proof of current state; verify before relying on them. Update this file only through Codex-supervised Claude Code change sets after each accepted phase.

## 1. Phase status (as of 2026-10-25)

| Phase | Status |
|---|---|
| 0 - Discovery (read-only) | **Accepted by the owner** on 2026-10-25 |
| 1 - Pedagogical blueprint | **Accepted by the owner** on 2026-10-25: the authoritative educational baseline. Delivered in `docs/pedagogy/` and `TEKA_EDU_PHASE1_PEDAGOGICAL_BLUEPRINT_REPORT.md`, preserved byte-for-byte (their "acceptance pending" banners describe delivery-time status; current status: `docs/PHASE_STATUS.md`). Codex independent review 35/35 (`docs/pedagogy/CODEX_INDEPENDENT_REVIEW.json`), Codex verdict PASS; Claude self-validation 57/57 (`QA_EVIDENCE_PHASE1.json`) |
| 2 - Product design and UI/UX prototyping | **Authorised by the owner** on 2026-10-25; **in progress**. Isolated design prototypes only: no application, authentication, database, deployment or monthly lessons. First task done: baseline preservation and initial Git commit/push (`docs/preservation/BASELINE_PRESERVATION.md`). Not approved; only the owner can approve it |
| 3 - Local MVP foundation and later phases | **Not authorised** |

No application code, database, dependency installation, deployment or production change was made in Phases 0-1. Git was first initialised in Phase 2 (owner-authorised baseline commit and push only).

**Versioned baseline tooling:** the Phase 1 generator, the Claude self-validator and the Codex independent checker now live in `tools/pedagogy/`. Run `python3 tools/pedagogy/pedagogy.py check`; it is read-only and never writes to `docs/`. Continuity ledgers: `docs/PHASE_STATUS.md`, `docs/DECISIONS.md`, `docs/RISKS.md`, `docs/CURRICULUM_SOURCES.md`.

## 2. Binding owner decisions (2026-10-25)

1. **Claude Code CLI uses only the owner's existing Claude Max subscription.** Never the Anthropic API, `ANTHROPIC_API_KEY`, API-based SDK inference, paid API fallback or alternate providers. If subscription access fails, stop and report.
   - **VERIFIED 2026-10-25 (by the Codex supervisor, sanitized):** native `claude` status run outside the sandbox reported `claude.ai` / `max` (first-party); the runtime of the delegated Phase 1 sessions reported `apiKeySource: none`; a discrepancy between the sandboxed and unsandboxed status output was resolved without resetting or changing credentials. Later sessions need not repeat these diagnostics unless access fails.
2. **Codex Desktop** is principal orchestrator, supervisor, independent reviewer, QA lead and the **only illustration generator**. Codex does not modify application source code. **Claude Code CLI** performs implementation, tests and documentation under Codex instructions. All agent prompts are in English.
3. **Codex review never replaces owner approval.** The owner alone accepts phases and monthly packages.
4. **Intentional from-scratch rebuild.** The previous app was deliberately discarded. Do not restore, import or recover old code, schemas, branches, worktrees or lessons; their absence is not a blocker.
5. **Scope: PS and GS only** (1re and 3e maternelle in the DRC). MS and primary are future phases.
6. **The official French 2026-2027 cycle-1 programme and the separate EVAR maternelle programme govern educational content** (`docs/pedagogy/SOURCES.md`).
7. **Lessons are authored one month at a time, PS and GS together**, and the next month starts only after explicit owner acceptance (`docs/pedagogy/MONTHLY_APPROVAL_PROTOCOL.md`). An unambiguous natural-language acceptance suffices (Codex/the system binds it to the presented manifest hash; the owner never types a hash) and records the local visibility scope in the same decision; production execution always needs a separate, fresh explicit authorisation.
8. **Production destructive operations require separate, explicit execution approval** (§9).

## 3. Purpose and learners

French-language, parent-guided supplementary home learning for two English-speaking children newly enrolled in French-medium preschool in the DRC: a PS child (~3) and a GS child (~5, who previously attended two English-medium preschool years in Uganda). About 45 minutes of flexible engagement per child on eligible weekday evenings; for PS only 10-15 minutes of focused adult instruction in short blocks. Teka supplements school, never replaces it, makes no official-endorsement or outcome claims, and stores no children's identifiers in Git, prompts, artifacts or logs.

## 4. Pedagogical baseline (Phase 1 blueprint, accepted by the owner on 2026-10-25)

- Sources: `SRC-CUR-2026` consolidated *Programme d'enseignement - École maternelle* (BO n°41 of 31 Oct 2024 and BO n°19 of 7 May 2026) and `SRC-EVAR-2025` EVAR maternelle programme (February 2025; direct Ministry PDF URL verified by Codex, pinned SHA-256 `7090b6e2...a9a97`). Six domains plus EVAR; PS = every before-4 objective row, GS = every from-5 row (+2 terminal from-4 diversity rows), other from-4 rows = GS readiness bridges (no MS programme).
- Inventory: 446 source objective rows -> 123 PS targets, 173 GS targets, 150 GS bridges (`docs/pedagogy/competencies.json`).
- French first; English only as selective parent support and brief comprehension/safety/comfort support that fades with observed understanding; the family's own English use outside Teka is unaffected (`docs/pedagogy/LANGUAGE_TRANSITION.md`). The children's actual French baseline is UNKNOWN until observed. No forced phoneme/reading acceleration (no CP-style decoding drills; PS stays play and oral language; the GS plosive exemption concerns only the isolated letter-sound correspondence benchmark, not articulation or transparent-word encoding), no screen-heavy activity, no worksheet-centred lessons.
- EVAR: three specific sessions per level per year which, as the source requires (EVAR PDF pp.10, 12, 14), together address every notion of the band (PS 7/7, GS 9/9), plus integrated EVAR moments through the year.
- The 7-day spacing applies only to planned formal matrix checkpoints; parents may record spontaneous observations at any time, with actual dates.
- Source coverage is not attainment: context-limited objectives (aquatic, meeting artists, collective-only elements) are prepared at home but never marked demonstrated from home proxies.

## 5. Calendar rules

2026-09-01 to 2027-07-02 inclusive, Africa/Kinshasa local dates. One PS and one GS slot on every Monday-Friday except RDC legal holidays (month-day 01-01, 01-04, 01-16, 01-17, 04-06, 05-01, 05-17, 06-30, 08-01, 12-25; Ordinance 23-042 of 30 March 2023); a Sunday holiday is observed on the previous Saturday, never moved to Monday automatically. Teaching continues during ordinary school breaks. Result: **213 dates per level, 426 slots** (monthly 22, 22, 21, 22, 19, 20, 23, 21, 20, 21, 2), intentionally more than the 192 official preschool class days. Late start: each child's actual Teka entry date is owner-chosen and UNKNOWN until set (never assumed to be the next day); in the worked example of an entry on 2026-10-26, 39 eligible dates per level have elapsed, and elapsed dates are never failures (`docs/pedagogy/LATE_START_CATCH_UP.md`). `Africa/Kinshasa` is the date convention only; the family's city and climate are not assumed. Holiday rules are versioned; statutory changes require verified manual updates.

## 6. Product requirements (to design in Phase 2; nothing built)

Parent-first French UI: Aujourd'hui, Calendrier (status per date incl. excluded/unpublished), Programme annuel, Mes enfants / Progression (qualitative observations: not yet seen / developing / demonstrated, French comprehension recorded separately from concept), Bibliothèque, Administration pédagogique (draft/review/approve/publish with audit trail), Paramètres. Mobile-first, WCAG 2.2 AA target, fast on slow connections, A4 printing, visual QA in real browsers with screenshots. Lesson identity unique per `(academic_year, level, local_date)`; completion recorded separately; immutable observations; no duplicate publication.

## 7. Technology recommendation (not yet approved)

Node.js 24 LTS + TypeScript + Next.js App Router (single container), React, Tailwind CSS, shadcn/ui + Radix, Zod, Drizzle ORM with SQL migrations, PostgreSQL; Vitest, Testing Library, Playwright, axe-core. Local development with Docker Compose and an isolated local PostgreSQL. No Redis, Kubernetes, heavyweight CMS or permanent Teka staging environment unless justified and approved. Audio optional, only via free local/offline tools or browser speech synthesis with verified licences.

## 8. Privacy and security

No children's names, photos, birthdates, private progress or credentials in Git, CI artifacts or unrestricted logs. Parent authentication and server-side access control for non-public content. Secrets only from approved stores; never copied into this file.

## 9. Intended production end state (requires separate execution approval - not authorised now)

At an approved cutover the old Teka Edu application at `edu.tootiye.com` is **completely retired**: its containers and dedicated deployment artifacts and its dedicated data stores are removed from active production after **verified encrypted backups, an isolated restore rehearsal and a rollback plan**; the new application runs on the existing OVHcloud Web VPS with a **new clean PostgreSQL** database on the existing DB VPS; **no legacy data is migrated** and the old app is **not kept as an active fallback** after an accepted cutover. If legacy browser storage could interfere, a **versioned legacy-storage retirement mechanism** runs at cutover. Only resources verified to belong exclusively to the old Teka Edu app are affected. **Protected:** shared PostgreSQL system databases, unrelated databases and fixtures, other applications' data, shared reverse proxy/Traefik, networks, certificates, **unrelated or shared DNS/Cloudflare records**, `tootiye.com` and `www.tootiye.com` (and FootRDC, SportRDC, ActuRDC). The routing/DNS of `edu.tootiye.com` itself may change only inside a separately approved production operation. If no dedicated Teka database exists, none is invented and nothing unrelated is deleted. A backup is never permission to import old data. GitHub Actions deploy to production only through manual, gated, reviewed workflows (GHCR image by digest), never automatically on every `main` push.

## 10. Infrastructure observations (dated; NOT re-audited in Phase 1)

**VERIFIED in the Phase 0 read-only audit (2026-10-25, accepted by the owner; exact evidence in the Codex Phase 0 report).** These were true when observed; the current, later state has not been re-audited and must be re-verified before any operation:
- GitHub repository `ipanga/teka_edu` was empty (owner states it was cleared). The owner states the previous local implementation was deleted. (Re-verified private and empty on 2026-10-25 immediately before the Phase 2 initial baseline push; see `docs/preservation/BASELINE_PRESERVATION.md`.)
- Web VPS (`51.222.220.78`): the running Web container serving the current app (`tootiye-prod-web`, image `tootiye-web:81b759ff`) was healthy and bound for the public site; the public URL is fronted by Cloudflare and an existing reverse proxy.
- DB VPS (`51.222.220.79`): PostgreSQL 17.11; **no dedicated Teka Edu database or role was found**.

**Historical / unverified (older inventories, never confirmed):** a Supabase project `teka-edu-prod` was mentioned as a possible datastore of the old app. Treat it as an open question for the later production phase; do not assume it is or is not in use.

No production audit was performed in Phase 1.

## 11. Phases, reporting and acceptance

Phases: 0 Discovery -> 1 Pedagogical blueprint -> 2 Product design (prototypes, parent visual approval) -> 3 Local MVP foundation -> 4 Monthly content batches -> 5 Security/operations and CI/CD -> 6 Approved production replacement. After each phase Codex reports in English: scope, baseline, delegated work, changed files and commit hashes, tests with exact counts, evidence, curriculum coverage, findings by severity, risks, open decisions, GO/NO-GO, next single phase. Any ambiguous production or curriculum fact is recorded as UNKNOWN. First-edition acceptance requires: two complete dated annual sequences (one slot per eligible date), traceable coverage of every applicable official objective with EVAR, practical French parent guidance, approved monthly packages, verified responsive UI, private parent access with zero published child PII, tested schema/migrations/backup restore, passing CI, and production deployment only after separate approval.

## 12. Source hygiene

Official primary sources outrank secondary summaries and old chats. Recheck programme versions each new school year; never silently modify approved historical lessons. Dates are ISO-8601. Maintain `docs/DECISIONS.md`, `docs/RISKS.md`, `docs/PHASE_STATUS.md` and `docs/CURRICULUM_SOURCES.md` (created in Phase 2; the full source register stays `docs/pedagogy/SOURCES.md`). Accepted pedagogy files are changed only by regenerating through `tools/pedagogy/` after an approved curriculum decision, never by hand.
