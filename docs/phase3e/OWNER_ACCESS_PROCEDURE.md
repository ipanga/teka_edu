# Phase 3E — Secure editorial owner access (Workstream C)

Status (2026-10-30, Native05 authoring interrupted by the Claude Max quota, completed and corrected under Root's Native05b
source gate): **procedure and tools AUTHORED; nothing executed for a real person.** No agent created, chose or used the owner's
address, password, account, authenticator, recovery codes or role. The owner's identity verification, enrolment and grant are
**PENDING the owner's own participation** (R96). No secret is ever requested in chat.

**Update 2026-10-30 (Native06b, Native07): the tools were ACTUALLY exercised with FICTIONAL `.test` accounts only**, never for a real
person: the operator-provisioning integration suite ran on disposable databases (Native06b, see `TESTING.md` §1c), the rehearsal E2E
provisioned fictional editorial staff through the reviewed library, and Native07 used the same reviewed provisioner, real TOTP
enrolment and MFA sign-in, and (after a lost in-memory key) the real password-reset page plus the reviewed lost-factor replacement
authorisation on the retained synthetic rehearsal browser database (`TESTING.md` §1d). Every such grant is audited as a « synthetic
simulation ». The genuine owner's identity, account, MFA enrolment and grant, and every genuine declaration or decision, remain
**PENDING HUMAN PARTICIPATION**.

**Update 2026-10-30 (Root gate Native08):** Root's actual browser review on the synthetic rehearsal (127.0.0.1:3007) exercised this
access model with fictional accounts: password + TOTP staff sign-in, refusal of a decision without fresh password / code, an expired
staff session sent back to sign-in, and the closed editorial area (403) for a parent and for an MFA-signed-in Superadmin-only adult.
The canonical local database `teka_dev` now exists EMPTY and SEALED `canonical_local` (zero accounts, grants or factors); the
canonical app on `http://localhost:3006` is authored (`compose.phase3e.canonical.yaml`) but NOT started. The procedure below was
tested synthetically only; **no genuine provisioning has ever happened**, and the owner's own steps remain PENDING HUMAN
PARTICIPATION.

**Update 2026-10-30 (Root gate Native09): the canonical app is RUNNING locally at `http://localhost:3006`** (built and started with
the exact three-file command of `OPERATOR_COMMANDS.md`; `canonical_local`, the EMPTY sealed `teka_dev`, Mailpit only). Only anonymous
pages and refusals were checked; **nothing was created**: no account, address, password, factor, role, grant, session, outbox
message or content. The environment notice was corrected for this procedure (Root finding E-CANONICAL-OWNER-NOTICE): in this mode
the top strip reads « Préparation éditoriale locale · compte adulte personnel · données d’enfants fictives uniquement » (the owner
uses their OWN adult account; any child data stays fictional), and the draft legal notice says this local version is for editorial
preparation and family trials with fictional children's data. That is environment copy, not authority (the sealed SQL purpose and
the role / MFA checks decide) and not a legal approval. The default, test and rehearsal apps keep the original fictional-only notice.
The steps below are now possible; they remain **PENDING HUMAN PARTICIPATION** and nobody has performed them.

**Update 2026-10-31 (Root gate Native10):** the tooling described here is committed (`2e54e736b8eda29ac9abf211839b85a51e8487eb`) and
its exact implementation-head CI succeeded (run 41173792144; fictional `.test` accounts on disposable databases only). After an
overnight Docker stop the canonical app on `http://localhost:3006` was restored in the same container; Root's read-only probe found
`teka_dev` still EMPTY (0 accounts, roles, factors or grants). The procedure, the commands and the identity / MFA / participation
requirements below are unchanged. Genuine owner registration, mailbox verification, password, MFA enrolment, offline recovery codes
and the role grant remain **PENDING HUMAN ACTION**; no agent assumed the owner's identity, accepted consent, created a real account
or granted a genuine role.

## 1. Principles

- The owner creates and verifies **their own** account with **their own** address and password, and enrols **their own**
  authenticator (TOTP) and recovery codes through the existing staff MFA flow. Nothing is created on their behalf.
- A local operator grants the `editorial_owner` role (and, only if operationally needed, `pedagogical_admin`) to that EXISTING,
  active, verified account, **while the owner is present and chose the account**, with the reviewed command below. The grant starts
  unusable (`pending_mfa_enrollment`); the owner's security epoch is bumped and every session revoked, so the next sign-in requires
  MFA enrolment (or, for an adult who already enrolled, the EXISTING factor) and a password + TOTP staff session; each decision then
  requires a fresh step-up (password + new code, ≤ 10 min, one use).
- Superadmin alone never carries an editorial capability; multi-role grants follow the accepted RBAC; ordinary registration cannot
  escalate (no runtime path writes grants). The accepted protocol does not require a second human reviewer.
- **Local mail only.** The local stack delivers every message to Mailpit, a private inbox on this computer; nothing reaches an external
  mailbox. Confirming the address through Mailpit is NOT proof that the person owns an external mailbox: the identity of the person is
  established by the trusted operator's own verification while the person is present (an operator self-attestation, see §2 step 2).

## 2. Exact human actions (placeholders in angle brackets; type them, never paste secrets into a chat)

Only after Root authorises the canonical preparation of `teka_dev` (done EMPTY in Native08) and the canonical app is
enabled locally at `http://localhost:3006` (done at Root gate Native09, see `OPERATOR_COMMANDS.md`; always this host name; the
rehearsal app is `http://127.0.0.1:3007`, a different host so the two never share a cookie). Check first that the top strip shows
« Préparation éditoriale locale · compte adulte personnel · … »: if it shows « Version locale de test … », you are not on the
canonical app; stop. The operator command of step 2 targets `teka_dev` (verified in memory at Native09) and its dry run must report
`canonical_local`.

1. **Owner, alone, in their browser** at `http://localhost:3006`: « Créer un compte » with `<votre adresse>` and
   `<votre mot de passe>`. **Then, on the same computer, open the private local inbox Mailpit at `http://127.0.0.1:8029`** (bound to
   this computer only), open the message « Confirmez votre adresse » sent to `<votre adresse>` and follow its link. This confirms the
   local flow only; it is not a check of an external mailbox. The password is typed by the owner only and never shown to anyone.
2. **Owner and operator together, at the operator's terminal** (the owner present; the operator never sees the password). The full
   command, on one line (it works as-is in zsh and bash):
   ```
   docker compose -p teka-edu-phase3e --env-file .env.phase3e -f compose.yaml -f compose.phase3e.yaml --profile tools run --rm tools npm run operator:provision-editorial -- --role editorial_owner --reason "<raison>" --operator "<nom de l'opérateur>"
   ```
   The command asks for the address in the terminal; **the typed address is not displayed** (masked entry), and it is never an
   argument, so it is never in the shell history or the process list. Ctrl+C cancels before anything is sent to the database. It is
   a DRY RUN: check the reported purpose (`canonical_local`) and that exactly one account matched. Then repeat with `--execute` at the
   end of the same command: re-type the address (masked again) and copy the participation statement exactly, only because the owner
   is present and chose this account:
   « La personne titulaire de ce compte participe maintenant et a choisi elle-même ce compte. »
   A refusal prints only a short code and a fixed explanation (never the address or any database detail).
3. **Owner, alone**: sign in; the site asks to enrol the authenticator: scan the code with **your own** application, enter a code,
   and store the recovery codes **offline, yourself** (never in chat, e-mail or a shared document).
4. **Owner, alone**: open `/pedagogie`; every decision asks again for your password and a new code (step-up).

The audit log records the operator label, the reason, the role, the database purpose, the counts and the participation: « attested
by the operator » in the genuine canonical_local database only (a self-attestation of the trusted operator, not an automated identity
proof); in a rehearsal database it is always recorded as a « synthetic simulation » (fictional `.test` accounts). Never the address.

## 3. Recovery and lost factor (R54)

> **Correction 2026-11-06 (Phase 4 Stage 4.0, native02 / native02c; corrects the prior wording of the first two bullets
> below, which said that your own recovery codes work without an operator and described an operator flow as if it were
> available for genuine accounts).** The registration, provisioning and MFA steps of §2 are unchanged and remain pending
> until recovery readiness is verified. A staff recovery amendment is only **PROPOSED**
> ([staff MFA recovery architecture proposal](../phase4/RECOVERY_ARCHITECTURE_PROPOSAL.md)); it is not implemented and not
> accepted policy.

- **Adult without a staff role, with a recovery code:** password, then one recovery code, opens a restricted replacement
  step only (the code **never opens a session**); a new TOTP is set up and its first code verified, then the user signs in
  again. **Account holding any staff role — including `editorial_owner`:** a recovery code is **not** enough; the server
  requires a valid operator authorisation **even with a valid code** (the
  [MFA service](../../src/server/mfa/service.ts) `mfaRecovery` answers 409 `mfa_replacement_requires_authorization`). That
  operator command accepts fictional `.test` accounts only, so **genuine staff recovery is currently unavailable**: any
  factor loss on the genuine owner account, even with intact codes, would be a lockout.
- **FICTIONAL `.test` accounts only:** a lost factor without recovery codes is handled in rehearsals and tests by a
  simulated out-of-band identity check followed by the reviewed operator authorisation of a replacement (deliberately not
  widened in Phase 3E). For a genuine account, recovery after loss of every factor and code is **DISABLED** by owner
  decision (2026-11-06): no genuine emergency procedure exists and no fallback is enabled (R54).
- Revoking a grant (operator) bumps the epoch and ends every session at once.

## 4. Tests (fictional accounts only; prepared in Native05b, ACTUALLY RUN since Native06b)

Executed on disposable databases in the Native06b full real-PostgreSQL run (`TESTING.md` §1c; part of its 695 passed tests) and
exercised again end to end with fictional accounts in the rehearsal E2E and the Native07 rehearsal browser fixture (§1d). Synthetic
testing only: no real person, address or authenticator was involved. What the suite covers:


`tests/integration/operator-provisioning.test.ts`: refused on an unsealed database; `.test` only in a rehearsal database; unknown /
unverified account; non-editorial role; dry run writes nothing; execute: one pending grant, sessions revoked, epoch bumped, audit
without address and with a SYNTHETIC participation, idempotent replay, multi-role; next sign-in requires enrolment; a role added to an
adult who already enrolled ends every session and reuses the existing factor; ordinary registration cannot escalate; adult-first lock
order. The legacy Superadmin provisioner keeps its fictional-only scope and takes the adult row BEFORE staff_guard (no 40P01 against
the 0008 qualification trigger). Unit (actually run, see `TESTING.md`): the failure output never contains a sentinel address,
password-like URL or Drizzle parameter; the address entry is not echoed; Ctrl+C cancels.
