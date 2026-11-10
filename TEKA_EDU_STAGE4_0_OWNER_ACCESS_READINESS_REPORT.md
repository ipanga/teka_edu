# Teka Edu — Phase 4 Stage 4.0 Owner Access Readiness (Report A)

Date: 2026-11-06. Author: Claude Code CLI (task native02) under Codex Root supervision. For Root review.

## Verdict: **NOT READY — genuine September authoring BLOCKED**

> **Current status (2026-11-09; this report's verdict and evidence stay unchanged as dated history).** Stage 4.0 is now
> **GO for LOCAL September 2026 draft authoring only**, and the owner accepted the A2 implementation within the verified
> local scope. See the [Stage 4.0 final verification report](TEKA_EDU_STAGE4_0_FINAL_VERIFICATION_REPORT.md).

> **Supersession note (2026-11-08; narrowly scoped, this report's 2026-11-06 verdict and evidence are kept unchanged as
> history).** Item 4.0.2's "awaits owner review" and the §"What the owner reviews now" are superseded.
>
> | Level | Status |
> |---|---|
> | Owner decision | **APPROVED A2** on 2026-11-08 (B1 future direction only; all-factor loss stays DISABLED) |
> | Source | A2 implemented in commit `1406527` (`codex/phase4-a2-recovery`) |
> | Local technical QA | **PASS** (Codex Root) |
> | Exact-head CI | **PASS** (Codex Root verified run 42503725501, all 26 steps, on exact `14065276…`) |
> | Canonical local app | **Refreshed, app only** (2026-11-08); Root's read-only post-refresh review **PASS** |
> | Technical readiness for the owner's personal steps | **PASS**: the owner may begin [`docs/phase3e/OWNER_ACCESS_PROCEDURE.md`](docs/phase3e/OWNER_ACCESS_PROCEDURE.md) §2; nothing has been performed |
> | Owner acceptance of the implementation | **PENDING** |
> | R54 | Technically mitigated for the defined cases, **not fully resolved** |
>
> **Stage 4.0 remains NOT READY** until the existing human gates are complete: owner registration, MFA enrolment,
> provisioning participation, and Codex's readiness assessment. Current record:
> [recovery architecture §0](docs/phase4/RECOVERY_ARCHITECTURE_PROPOSAL.md) and the
> [A2 implementation report](TEKA_EDU_STAGE4_0_A2_RECOVERY_IMPLEMENTATION_REPORT.md), issued after Root verified the
> source exact-head CI. *(Updated 2026-11-08, final A2 documentation gate a2-native09; the earlier rows "CI pending /
> not refreshed" were true when written.)*

Report B (`TEKA_EDU_PHASE4_SEPTEMBER_2026_CONTENT_REPORT.md`) is **not** created: it is due only after Stage 4.0 passes.

| Stage 4.0 item | Status |
|---|---|
| 4.0.1 Local environment | **PASS as of the dated preflights** (below) |
| 4.0.2 R54 recovery for genuine staff | **NOT READY.** A normal-recovery proposal (A2, later B1) awaits owner review, then implementation and tests by Claude Code and independent verification by Codex Root ([staff MFA recovery architecture proposal](docs/phase4/RECOVERY_ARCHITECTURE_PROPOSAL.md)). Recovery after loss of all factors and codes stays **DISABLED** by owner decision |
| 4.0.3 Genuine account, grant, factor | **0 / 0 / 0** in `teka_dev` as of the preflight. This proves no account exists; it says nothing about who is signed in elsewhere. R96 personal steps **PENDING** |
| Owner MFA enrolment, `editorial_owner` grant, protected sign-in | Not performed; the owner's personal steps are deferred until recovery readiness is verified |
| No genuine-owner credential exposure / no unauthorised staff privilege | The genuine owner's password, TOTP codes and recovery codes were never requested, typed, entered or used by any agent; 0 grants. This is not a claim that no secret was handled: the approved local development secrets of the existing `.env` files were loaded in memory by the tools containers and read by Root's privacy scan |
| Curriculum and database integrity | Unchanged (below) |

## Evidence, by kind

**Automated technical evidence (dated).**
- Phase 3E head `fd57f3fe59fde84757092bfe276e08069d5bfe89` preserved (this work branches from it as
  `codex/phase4-september-2026`); its final CI run 41350114178 was verified by Root through GitHub (26 steps, success,
  exact head binding).
- Root read-only preflight of `teka_dev`, 2026-11-06 17:19 UTC: sealed `canonical_local`, PostgreSQL 17.11, 59 table counts
  as expected, 48 application tables empty (0 accounts, factors, grants, packages, lessons), frozen 23-entry journal.
  2026-11-06 17:44 UTC: the full curriculum projection recomputed equal to the stored one. Both read-only, rolled back.
- Native01 CLI privacy corrections (address only from the masked TTY; allow-listed failure output), local, existing E tools
  image: typecheck and lint exit 0; unit **33 files / 766 tests PASS**; focused file 18 / 18 after one kept failure caused
  by the test's own sample.
- Native02 (this task): non-TTY refusal probes of the operator CLI with fictional values — `--email` / `--confirm` in all
  forms, unknown address-bearing flags, a positional address and address-bearing metadata all exit 2 with one static
  line and no echo; otherwise valid arguments without a terminal exit 2 `tty_required`. The 22 probe runs invoked the CLI
  **directly** (no terminal); they **do not** exercise the `npm run` wrapper, a database or a human terminal. The privacy
  claim covers the supported masked flow and the CLI's own error output only: an address wrongly typed as an argument can
  already be in the shell history or process list, and the `npm run` wrapper may echo its command banner before the CLI
  refuses; nothing here removes such traces retroactively. `npm audit` on the exact lock: production tree 4 moderate / 0 high-critical
  (GHSA-67mh-4wv8-2f99); full tree 14 moderate / 0 high-critical (adds GHSA-g3hv-75wg-m249); both exit 1, not green.
  Pedagogy baseline check with the pinned PDFs: PASS. All 47 frozen migration-directory files and the accepted pedagogy
  files byte-identical.
- **Not yet available:** the exact-head CI of the commit carrying this work. Root records it out of band; its result is
  not predicted here.

**Codex Root review.** Root accepted the native01 source and test at exact hashes, verified the environment (same app /
db / Mailpit containers healthy; canonical app on `http://localhost:3006`; Mailpit local only; no fictional package in
`teka_dev`) and rejected native01's uncorrected architecture recommendation; this proposal applies Root's ten corrections.
Root review is not owner acceptance.

**Actual human work.** The owner has made genuine, binding decisions in chat (2026-11-06: Phase 3E acceptance, the
conditional Phase 4 authorization including Stage 4.0, and the recovery steering). No **personal** account, MFA, grant,
editorial-content or QA action has been performed in the canonical database: as of Root's preflight there is no owner
account, factor or grant.

## What the owner reviews now

Only the **proposal**: whether to amend the accepted staff recovery policy so that a staff account holding a new
high-entropy, hash-only code set may self-recover with password + code + a new TOTP (A2), and later whether to add a
second independently enrolled TOTP (B1). The current staff policy stays in force until that decision. The owner is
**not** asked to register or enrol now.

## What comes after (not now)

1. Owner decision on the proposal (G1).
2. Implementation and test execution by Claude Code on disposable databases with fictional accounts; independent review
   and verification by Codex Root; exact-head CI (G2); any migration 0023 only after Root's exact SQL review.
3. Only then, the owner's **personal** steps of the [owner access procedure](docs/phase3e/OWNER_ACCESS_PROCEDURE.md) §2: register at
   `http://localhost:3006`, confirm through Mailpit, take part in the operator dry run / execute, enrol their own TOTP,
   store their recovery codes offline, sign in to `/pedagogie`. Passwords, codes and recovery codes are never requested in
   chat; no agent performs these steps.
4. Codex's Stage 4.0 readiness assessment; only then September drafting.

## Scope still closed

September 2026 is the only authorised month (44 guides: 22 PS + 22 GS), **conditional on Stage 4.0; none authored**.
October and later months, publication, the owner's acceptance of September content (Phase 3E acceptance was already
given), production deployment, production database / VPS / DNS / TLS,
and Resend activation or real sends remain blocked.
