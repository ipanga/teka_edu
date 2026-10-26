# Current batch: 3B.2 — invitations, members, per-child caregiver grants, multi-household display

> **Verified by Codex (2026-10-26T17:05Z): `BATCH_3B2_PASS_TO_PROCEED_3B3`** on the frozen source `aaee38d4…` (213 files). Codex ran Claude's suites itself (unit 222, integration 252, full local E2E 47, 0 skipped/flaky, 140 axe/layout audits with 0 violations) plus its own HTTP (31 + 36), transport (9), catalog, runtime-hardening, preservation and browser checks. Its edge probe includes two lock-stage 401 rollbacks of acceptances whose session was revoked while waiting, with nothing written, and a controlled time-only expiry fixture on one fictional row (no real 7-day wait). Evidence: [`evidence/INDEX.md`](evidence/INDEX.md). Internal review, not owner acceptance; 3B.3 pending; staged for index review, not committed or pushed, no remote CI. The "self-verified, pending" notes below are the batch history.
>
> **Implemented and self-verified by Claude Code CLI (batch2-01, 2026-10-26); pending Codex independent review.** Not owner-accepted; Phase 3B not complete (3B.3 not started); not committed or pushed; no remote CI run for 3B (the workflow change is only a file until an actual run on a pushed commit). Handoff receipt: `/private/tmp/teka-phase3b-audit/batch2-01-result.json`. Batch 3B.1 was verified by Codex before this batch started (record below).
>
> **Correction batch2-fix-02 (2026-10-26), self-verified, pending Codex review:** Codex's source review of the frozen 3B.2 found B2-UNCERTAIN-ACCEPT-UI (P2, confirmed source logic). It is corrected in the invitation page only (no backend, schema or permission change), with new real-server regressions, red on the pre-fix build — §5. E2E total at that point **44/44**, 3B.2 accessibility audits **56**. The task was interrupted after its final E2E run and 3B app rebuild, before its handoff: no `batch2-fix-02-result.json` exists (logs: `/private/tmp/teka-phase3b-audit/batch2-fix-02/`); its final state is recovered in the batch2-fix-03 receipt.
>
> **Correction batch2-fix-03 (2026-10-26), self-verified, pending Codex review and independent full-suite run:** Codex's B2-UNUSABLE-SUCCESS-BODY (P2, reproduced at helper level over a real local HTTP transport — not an app/browser claim) corrected in the shared browser JSON helper, response shapes and the invitation page — §6. Current totals: unit **221/221**, E2E **47/47**, 3B.2 accessibility audits **60**. Receipt: `/private/tmp/teka-phase3b-audit/batch2-fix-03-result.json`.
>
> **Correction batch2-fix-04 (2026-10-26), self-verified, pending Codex full-suite run and browser review:** Codex's P3 items B2-SHAPED-204 and B2-DIALOG-POSITION — §7. Current totals: unit **222/222**; E2E still 47 tests (assertions added to an existing test; this batch ran only the impacted invitations + children specs, 21/21); 3B.2 accessibility audits **60**. Receipt: `/private/tmp/teka-phase3b-audit/batch2-fix-04-result.json`.

## 1. Delivered

- **Invitations** (owner): invite an adult by address with, per child, no access (default, nothing pre-selected) / « Lire les progrès » / « Lire et enregistrer séances et observations »; 7-day expiry set by the database; pending, accepted, revoked, expired states (expired derived, retired before a resend); cancel; resend of an expired one (a new invitation); 20 per household per 24 h; e-mail (local Mailpit) after the commit with no child name, household label or inviter, delivery reported honestly.
- **Invitee flow**: link with the token in the fragment → one-shot handoff into a private HttpOnly cookie on the single path `/api/v1/invitations` → generic page until the verified addressee is signed in (sign-in / sign-up / verification keep the handoff and return to the invitation through a fixed allowlist) → minimal preview (preferred names + permissions + expiry) → atomic acceptance (one caregiver membership, exactly the proposed grants) → « Ouvrir mon espace » on that household. Wrong account, unverified, expired, revoked, invalid, already accepted and « Pas maintenant » states. Same-recipient replay returns the same membership id and restores nothing.
- **Members and grants**: members list (owner: addresses and every caregiver's grants; caregiver: masked addresses, own grants only), grant replacement per child with versions (read ≠ record; record is a permission only until 3C — said in the UI), removal by the owner and leave by the caregiver (history kept, grants revoked, effective on the next request). The owner cannot be removed or leave; no path changes a role.
- **Database**: migrations 0005 (generated) + 0006 (hand-written) — [`DATABASE.md`](DATABASE.md) §6; security model — [`SECURITY.md`](SECURITY.md) §8; contracts — [`API.md`](API.md).
- **R44 (mandatory) corrected**: no best-effort display request remains; family links carry the displayed household (`?foyer=`, re-validated, non-member = 404); the display cookie is written only by the acknowledged switcher; stale answers ignored.
- **UI** (Direction A, existing tokens/components): « Mon foyer » (information, members, grants dialog, removal / leave confirmations, invite form, invitation list), `/invitation/ouvrir`, `/invitation`; 4-width checks below.
- **Review fixture** on the running 3B stack (:3001) created through the real HTTP API and the real Mailpit invitation flow: a new fictional caregiver with its own household, invited by the batch-1 review owner A (Mila, read) and accepted; one pending and one revoked invitation. Batch-1 fixtures and Codex's race fixtures untouched. Credentials only in a 0600 scratch file (path in the receipt).

## 2. Self-verification (3B tools container, Node 24.22.1, PostgreSQL 17.11, Mailpit, Chromium)

| Check | Result |
|---|---|
| Typecheck, lint (`--max-warnings=0`) | pass, 0 warnings |
| Unit (8 files) | **207/207** (190 + 17: tokens, cookie rules, contracts, copy, display hint, links, source invariants) |
| Integration (13 files, real PostgreSQL 17, restricted runtime role) | **252/252** — new `invitations` 32 (real route handlers), `rls/invitations` 14 (direct SQL as `teka_app`: token binding, addressee-only visibility, exact grants, constraints, triggers, record predicate); `migrations` 6 → 10 (0004 → latest upgrade with 3B.1 data, atomicity); exact inventories extended in `rls/roles`, `database`, `rls/isolation`; every earlier file count unchanged. Race-sensitive files repeated 3× (60/60 each) |
| E2E (real production server, disposable DB under FORCE RLS, real Mailpit, Chromium) | **40/40**, 0 skipped / 0 flaky — new `invitations.spec` 7 (end-to-end invitation with sign-up/verification/sign-in, refused states, owner management incl. version conflict, **R44 multi-household runtime test** with counted/delayed/failed display requests, HTTP security, HTTP acceptance race, 4-width audits) + the 33 earlier specs (4 exact-URL assertions updated for the display hint) |
| Accessibility (axe-core WCAG 2.x A/AA, overflow, structure, targets) | 3B.2: **44 audits** — 11 screens × 4 widths (360×800, 390×844, 768×1024, 1440×900): owner « Mon foyer », invite-form error, grants dialog, removal dialog, caregiver « Mon foyer », invitation generic / wrong account / preview / joined / invalid / expired; 0 violations, 0 page overflow, dialogs checked for internal overflow; keyboard: Escape closes the grants dialog and focus returns to its opener, error summary focused. 3B.1 children audits unchanged (40, 0 violations) |
| Production build | pass (every new route dynamic) |
| Schema drift | "No schema changes" |
| Migrations | clean apply + idempotent re-run (database suite), 0002 → latest and 0004 → latest upgrades with data, failure atomicity on clean / 0002 / 0004 databases; running 3B dev DB upgraded (2 applied, 7 recorded, hashes equal in order) |
| Pedagogy `check --require-sources` | PASS (19/19, 3/3 PDFs, 57/57, 35/35) |
| Dependencies | unchanged (`package.json`, `package-lock.json` identical) — the existing audit result stands (0 critical, 0 high, 4 moderate, accepted tooling chain); no `audit fix` |
| Running 3B app on :3001 | rebuilt after the migration (`up -d --build --no-deps migrate`, then `app`); host probes on the new fixture (statuses only) |
| Accepted 3A stack | Docker inventory before/after (only the 3B app/migrate containers and images changed); `.env` hash/mode, containers and the 12 table fingerprints equal to Codex's after-batch1-fix snapshot |

## 3. Findings during the batch (all corrected, with red/green evidence)

1. **False success on a no-op grant replacement** (R43 class): with the owner's session revoked while the request waited for the membership lock, the post-lock grant read came back empty (RLS) and the "nothing to change" path answered `200`. Corrected: reads that decide an outcome are confirmed on the live context on a later statement (also applied to invitation creation, which waits on its advisory lock). Found by the new lock-based regression (first run: `expected [200, undefined] to deeply equal [401, 'unauthenticated']`).
2. **R44 soft-navigation drift**: the first implementation of the acknowledged switcher still pulled a page back to another household when an old, delayed acknowledgement arrived after a client-side navigation (Next keeps the component instance). Corrected: one switcher instance per page location, answers ignored once superseded or after the page changed. Found by the R44 runtime test (pre-fix run: the household select showed the other household after navigating to « Mon compte »).
3. **Dialog overflow at narrow widths**: a long address in the grants dialog title widened the dialog content, clipping text and the save button at 360/390 px (the page-level overflow check could not see it). Corrected in CSS; the E2E audit now also measures the dialogs (pre-fix build: 123 px).

## 4. Open points for Codex

- Acceptance needs no Idempotency-Key (the invitation row is the record); the plan listed one.
- `DELETE …/members/{mid}` carries a JSON body `{ expectedVersion }` (same-origin JSON guard).
- `teka_authz` now reads `auth_user.email`, `child_profile.preferred_name` and the invitation token hash for the purpose-bound invitation helpers only (column-level; inventory test).
- Pre-3B.2 fixture caregiver memberships have no `invitation_id` (R47).
- Rate limits are local-grade (R48); the 30-minute handoff (R45); failed e-mail delivery (R46).
- The 3B.1 E2E isolation test asserted the old background cookie write (the R44 defect); it now asserts that no write happens and that navigation keeps the household, plus the acknowledged switch writes the cookie.

## 5. Correction batch2-fix-02 — Codex B2-UNCERTAIN-ACCEPT-UI (R50)

**Finding (Codex source review, P2).** On `/invitation`, an acceptance whose answer was lost kept the preview and still offered « Pas maintenant », and « Pas maintenant » always rendered « Rien n’a été accepté », even when the clear request failed. Neither is known locally: the acceptance may have committed with its response lost, or the same account may have accepted in another browser. Clearing a handoff cookie does not read the invitation's state.

**Correction** (`src/components/invitations/InvitationLanding.tsx`; no backend, schema, permission or endpoint change): see [`SECURITY.md`](SECURITY.md) §8 "Unknown outcomes are never asserted". An unknown accept outcome (network failure or 5xx) triggers one authoritative re-read through the preview (accept never re-sent automatically): accepted → « Vous avez rejoint le foyer » (the server confirms); pending → preview kept with an announced "au dernier contrôle … encore en attente"; no cookie left / check failing → « Acceptation non confirmée » (warn card; « Ouvrir mon espace », « Vérifier de nouveau » with an announced status). « Pas maintenant » now says only what it did: this browser no longer keeps the invitation, nothing refused or changed in the household, and where to look. A failed clear keeps the preview with an announced error, busy reset, the cookie kept. Truthfulness edits in the same pass: invite form / invitation list notices and the API comment for an SMTP failure (R46: failed **or unconfirmed**), the handoff cookie comment (R45), the preview comment (the token travels in the e-mailed fragment and the handoff POST body; preview/accept read only the cookie).

**Regressions** (`tests/e2e/invitations.spec.ts`, real production server, disposable PostgreSQL under FORCE RLS, real Mailpit, Chromium; failure injection only at the Playwright network layer, labelled in the test):

| Test | Injection | Proves |
|---|---|---|
| acceptance COMMITTED, response lost (2 variants) | `route.fetch()` forwards the browser's accept to the real server (201, asserted), then `route.abort("connectionreset")`. `route.fetch` shares the context's cookie jar and applies the 201's clearing Set-Cookie (recorded as a test annotation), so the jar is put explicitly in the variant's state: handoff cookie restored as before the request, or left cleared | Database ground truth: one caregiver membership from the invitation, exactly the read grant on Mila, invitation accepted. Cookie retained → joined (server confirmed), cookie cleared; cookie cleared → « Acceptation non confirmée », re-check announced; both: accept sent once, no « Pas maintenant », no "nothing accepted", « Ouvrir mon espace » shows Mila |
| unknown outcome, controls | (a) `route.abort("failed")`: request never reaches the server; (b) `route.fetch()` real 201, then `route.fulfill({ status: 502 })` in its place (gateway) | (a) nothing committed (DB: no membership, pending): preview kept, "encore en attente" alert, real retry → 201 joined; (b) committed → joined, never a failure |
| « Pas maintenant » after the SAME account accepted in another real context | none (second real browser context accepts) | Local view: "Ce navigateur ne garde plus cette invitation … ne refuse pas l’invitation", no "nothing accepted"; cookie cleared; DB unchanged (one membership, accepted) |
| clear request fails | `route.abort("failed")`, then `route.fulfill({ status: 503 })` | Preview stays, error announced (`role="alert"`), buttons enabled, cookie kept; positive control: real `204`, neutral view, cookie cleared, invitation still pending |

Red proof: the 4 tests run against the unchanged pre-fix production build: **4 failed**, each at the new behaviour (in the committed case only after the upstream 201 and the database ground truth had passed). Green: 4/4, then 12/12 with `--repeat-each=3`; full suite **44/44** (invitations 11, children 7, feedback-states 4, journey 4, security 6, visual-a11y 12), 0 skipped / 0 flaky; 3B.2 audits **56** (44 + uncertain, clear-error and set-aside screens × 4 widths), 0 axe violations, 0 overflow; 3B.1 children audits 40, 0 violations. Unit and integration not re-run: no server, contract or test change in their scope since the batch2-01 self-verification (207 / 252).

(The clear-failure copy recorded above, « « Pas maintenant » n’a pas abouti : ce navigateur garde encore l’invitation », was replaced in batch2-fix-03 by a neutral one — §6.)

## 6. Correction batch2-fix-03 — Codex B2-UNUSABLE-SUCCESS-BODY (R51)

**Finding (Codex, P2; helper-level runtime proof).** Codex ran the exported `postJson` against a real local HTTP server (`/private/tmp/teka-phase3b-audit/codex-client-protocol-probe.json`, source hash `3ed30268…` = the pre-fix helper): HTTP 201 with an empty, malformed or truncated body and HTTP 200 with JSON `null` all returned `ok: true, data: null`; the acceptance operator (`"replay" in r.data`) throws. The invitation page dereferenced such results in the acceptance, the initial preview and the uncertainty re-check; a valid `{}` could also invent a direct success. Valid 200 objects and expected empty 204s were correct.

**Correction** (no backend, schema, permission or endpoint change):
- `src/components/forms/api.ts`: only `204` is a success without a body. Any other 2xx must carry a JSON object (non-null, non-array), and match the caller's Zod `shape` when one is passed; otherwise `{ ok: false, status: <original>, problem: null, unusable: true }`. Bodies are read as text then parsed, so an interrupted body or invalid JSON never throws to the page. Error answers keep their parsed problem (objects only).
- Response shapes (`src/shared/contracts/invitations.ts`, `children.ts`): `invitationPreviewResponse` (pending with grants and a valid instant, or accepted), `invitationAcceptResponse` (new membership or replay; UUIDs), `invitationCreatedResponse`, `childCreatedResponse` — passed by the invitation page, the invite form, the invitation list's resend and the add-child form, the callers that dereference success data.
- `src/components/invitations/InvitationLanding.tsx`: `outcomeUnknown` also covers `unusable` and an error status without a readable problem (found by the first green run below); an unusable initial preview renders « Invitation impossible à vérifier pour le moment » (warn card, focused heading, « Réessayer » reloads with the same private cookie, « Accueil »); copy for lost/unreadable answers generalised; failed clear: « Impossible de confirmer que ce navigateur a oublié l’invitation. Réessayez dans un instant. » (a clear applied with its answer lost cannot be ruled out).
- Older forms (sign-in, sign-up, onboarding, member grants/removal, …) show their existing generic retry message on an unusable answer instead of throwing or claiming success; keyed creations replay on retry. They do not yet say "may have taken effect" (R51).

**Regressions.**

| Test | Injection | Proves |
|---|---|---|
| `tests/unit/api-client.test.ts` (14) | none: a real `node:http` server on 127.0.0.1 and the real fetch transport; a genuinely interrupted body (Content-Length 1000, socket destroyed mid-body) | 200/201 objects usable; 204 success without data for POST/PUT/PATCH/DELETE (also with a shape); empty, malformed, null, array, string, HTML and truncated 2xx → `unusable` with the original status; `{}` with a shape → `unusable`; problem 409 parsed; empty 503 / truncated 500 → no problem; refused connection → `network`; the four response shapes accept real DTOs and reject wrong ones |
| E2E: acceptance COMMITTED, then an unusable success body (empty, malformed, null, `{}`) | `route.fetch()` forwards to the real server (201 asserted), then `route.fulfill()` with the real status and a replaced body — a corrupted body delivered whole, **not** a transport truncation (Playwright cannot deliver a partial body; that case is the unit test). Jar put in the variant's state (cookie retained / cleared), as in §5 | PostgreSQL ground truth: exactly one caregiver membership with the read grant, invitation accepted, unchanged after the UI settles; retained → joined via the server re-check; cleared → « Acceptation non confirmée », re-check button enabled; accept sent once; no page error, no direct-success copy, no failure card, no "nothing accepted"; URL `/invitation`, web storage empty |
| E2E: initial preview with an unusable body (empty, malformed, null, `{"status":"pending"}`) | `route.fetch()` to the real preview (200), replaced body | Focused « Invitation impossible à vérifier pour le moment », no loading text, no preview, no child name, no page error, web storage empty; 4-width audit; positive control: « Réessayer » shows the real preview (Mila, lecture seule), invitation still pending |
| E2E: uncertainty re-check with an unusable body (null, `{"status":"pending","grants":[]}`) and with a proxy HTML 404 | (1) real commit, connection reset; (2) real preview, replaced body, jar kept as the browser would have it (the replaced answer has no Set-Cookie); (3) `route.fulfill` 404 HTML, request never reaches the server | Stays « Acceptation non confirmée », « Toujours impossible de confirmer » announced, button enabled, no failure card; positive control: real re-check → joined (server confirmed); accept sent once; one membership |

Red proof: the 3 E2E tests against the unchanged pre-fix production build (batch2-fix-02 final): **3 failed** — in each, the expected safe state was never rendered (first case of each: empty accept body, empty initial preview, null re-check; acceptance ground truth had already passed in the first test). Helper-level red: Codex's probe on the identical pre-fix `api.ts`. The first build of the correction then failed the re-check test: a 4xx without a readable problem showed « L’invitation ne peut pas être ouverte » after a committed acceptance — corrected (`outcomeUnknown`) and covered by injection (3). Green: 4/4 targeted (incl. the updated clear-failure test), 9/9 with `--repeat-each=3`; full suite **47/47** (invitations 14, children 7, feedback-states 4, journey 4, security 6, visual-a11y 12), 0 skipped / 0 flaky; 3B.2 audits **60** (56 + « impossible à vérifier » × 4 widths), 0 axe violations, 0 overflow; children audits 40, 0 violations; unit **221/221** (207 + 14). Integration not re-run (no server change). Codex's independent full-suite run on the frozen source is pending.

## 7. Correction batch2-fix-04 — Codex P3 B2-SHAPED-204 and B2-DIALOG-POSITION

**B2-SHAPED-204** (helper-contract proof `codex-client-protocol-shape204-probe.json`: the exported `postJson` with `invitationAcceptResponse` over a real local HTTP 204 returned `ok: true, data: null` before the shape ran; the app's shaped endpoints answer 201/200, so no app failure was observed). `src/components/forms/api.ts`: when a caller supplies a shape, a 204's null is validated against it like any body — object shapes give `unusable` with status 204, an explicit null shape succeeds; unshaped 204s (handoff, clear, removal, leave) are unchanged. `tests/unit/api-client.test.ts`: the §6 assertion "a shape never turns a 204 into a failure" (which encoded the finding) is replaced by one real-HTTP regression — accept/preview shapes on 204 → `unusable`; `z.null()` on 204 → success; controls: a valid 201 with the same shape and an unshaped 204 stay successes.

**B2-DIALOG-POSITION** (Codex browser review: open modal at x 0 / y 0 at all four widths — the Tailwind reset's `margin: 0` removed the browser's centring). `src/app/globals.css`: `dialog.dialog` gets explicit `inset: 0; margin: auto` (shared by the grants dialog, confirmations and the privacy dialog); width, max-height, internal scrolling, title wrapping and buttons unchanged. The existing four-width test (« household and invitation screens… ») now asserts on the grants dialog and the narrow removal confirmation: ≥ 15.5 px gap on every side, horizontal and vertical centring within 1 px, the primary action reachable in the viewport. Codex's 14 earlier captures remain dated evidence of the pre-fix CSS.

Self-tests (3B tools container): typecheck, lint (0 warnings), unit **222/222**, build; impacted E2E `invitations.spec.ts` + `children.spec.ts` **21/21**. Integration and the full E2E suite not re-run (no server change; Codex runs the full suite). 3B app rebuilt; its CSS bundle carries the new rule.

---

# Batch 3B.1 record — child profiles, enrollments, tenant constraints, RLS (verified by Codex: `BATCH_3B1_PASS_TO_PROCEED_3B2`)

> **Corrected after Codex's review (batch1-fix-02) and self-verified by Claude Code CLI (2026-10-26); pending Codex independent verification.** Not owner-accepted; Phase 3B not complete; not committed or pushed; no remote CI run for 3B yet (the workflow change is only a file until an actual run on a pushed commit). Batch 3B.2 starts only after Codex's verification. Handoff receipts: `/private/tmp/teka-phase3b-audit/batch1-01-result.json` (implementation), `/private/tmp/teka-phase3b-audit/batch1-fix-02-result.json` (correction). Sections 2–3 record the first self-test; section 5 records the correction and the current counts.

## 1. Delivered

- **Children and enrollments**: add (preferred name, PS/GS, academic year 2026-2027 = 2026-09-01..2027-07-02 from the accepted calendar, optional start date within the year), list, profile with active and previous enrollments, edit permitted fields (name, English-support step, open enrollment's start date) with optimistic versions, level transition (closes the old enrollment, opens the new one, history kept and immutable), archive/restore, exact idempotency of creation, audit with ids only. Stable server-generated UUIDs; duplicate names allowed; same-level siblings always separate rows.
- **Tenant constraints and RLS**: migrations 0003 (generated, reviewed) and 0004 (hand-written): composite FKs, NOT NULL tenant keys, invariant triggers, `teka_authz` definer helpers, `teka_ctx_user()` context validation, ENABLE + FORCE RLS on the six household-zone tables. Details: [`DATABASE.md`](DATABASE.md), [`SECURITY.md`](SECURITY.md).
- **Request context**: one transaction per request unit, transaction-local `set_config` of session id, user id and transaction id from the library-validated session; Phase 3A actor/household paths moved into it.
- **API**: [`API.md`](API.md). **UI** (Direction A, French, existing tokens/components): « Mes enfants » (cards, phone chooser, same-class note, archived link, honest empty states), add form, profile (enrollment, previous enrollments, honest « Aucune séance enregistrée pour l'instant »), manage page (edit, level change, archive dialog, restore, deferred-deletion notice), archived list, « Profil introuvable » (404), read-only caregiver views, household switcher/pill and « Foyer affiché : …, celui de ce profil ».
- **Isolated stack** `teka-edu-phase3b` on 3001/5434/8026/1026 (running) and the `teka3b` cookie namespace; the 3A stack untouched (before/after inventory: same container ids, states, ports, mounts, image ids; volumes present).
- **CI**: `codex/phase3b*` push trigger; integration suites picked up automatically; `children.spec.ts` added to the E2E list. Quality only, no deployment or secret.

## 2. Self-test results (local, 3B tools container, Node 24.22.1, PostgreSQL 17.11)

| Check | Result |
|---|---|
| Typecheck, lint (`--max-warnings=0`) | pass, 0 warnings |
| Unit (6 files) | **176/176** |
| Integration (10 files, real PostgreSQL 17, disposable DBs) | **188/188** — new: `rls/context` 22, `rls/roles` 11, `rls/isolation` 19, `children` 37, `migrations` 6; Phase 3A suites adapted: `database` 14, `households` 8, `staff-provisioning` 11, `auth-flows` 58, `auth-schema` 2 |
| E2E (real production Next server, disposable DB under FORCE RLS, real Mailpit, Chromium) | **32/32** — `children.spec` 6 (incl. axe-core + structure at 360/390/768/1440 on 10 screens: owner list/add/profile/manage/archived-manage/archived list/not found, caregiver list/profile/manage-denied) + all 26 Phase 3A specs |
| Production build | pass (all new routes dynamic) |
| `npm audit` / `npm audit --omit=dev` | 0 critical, 0 high, 4 moderate in both — the same drizzle-kit → @esbuild-kit → esbuild ≤ 0.24.2 chain (GHSA-67mh-4wv8-2f99) as accepted in 3A; no dependency added or changed; no `audit fix --force` |
| Schema drift (`drizzle-kit generate`) | "No schema changes" |
| Pedagogy baseline `check --require-sources` | PASS (19/19 files, 3/3 pinned PDFs, 57/57, 35/35) |
| Preservation vs Codex's 493-file baseline | 446 identical, 47 changed = 5 living documents + 42 intentional 3B.1 source/config/test files; 0 missing; **0 protected files changed** (pedagogy, design, prototypes, illustrations, historical reports, Phase 3A docs/evidence, architecture, tools, migrations 0000–0002 and their snapshots); journal entries 0–2 unchanged |
| Running 3B app, host probes on <http://localhost:3001> | anonymous `/app` 303, child API 401; owner pages/API 200 with `no-store`; other-household child page 404 « Profil introuvable » without the name; `/admin` 403 through the proxy rewrite; stale PATCH 409; missing Origin 403; read-only caregiver 200 read-only / 404 sibling / 403 PATCH; no-grant caregiver empty list / 404; only `teka3b.*` cookies; 3A app on :3000 still serving and ignoring 3B cookies |
| Secret scan (values loaded programmatically, 164 files: logs, reports, test results, sources, docs) | 0 files with a secret value; Playwright report `webServer.env` 11/11 redacted |

## 3. Self-review corrections made during the batch

1. drizzle-kit emitted the composite FK `child_grant → household_membership(id, household_id, role)` before its unique key (rejected by PostgreSQL): statement reordered in 0003 (documented in its header).
2. **Cross-tenant oracle (BEFORE trigger):** the archived-child enrollment guard ran before the RLS WITH CHECK, so the error for another household's child depended on its archive state → AFTER trigger.
3. **Cross-tenant oracle (unique index):** the one-open-enrollment index on `child_id` alone answered `23505` before the composite FK for another household's child → keyed on `(child_id, household_id)` (equivalent constraint). Regression test added.
4. UI: after « Ajouter un autre enfant » the same-name notice ignored the child just created (stale list) → the form keeps the names it created.
5. CI portability: the route-handler suite needed `MAIL_FROM`, which the CI job does not define → explicit fictional default and full env restoration in the test.
6. Icon paths: the four new interface icons use the prototype's own paths (the file states they are copied from the prototypes).

## 4. Open points for Codex's review

- Read-only caregiver on `/app/enfants/{id}/modifier`: in-page denial with HTTP 200 (Next `forbidden()` requires an experimental flag; not enabled); the write API answers 403.
- `DisplayAlign` remembers the child's household by calling the validated route from the browser after an authorised child page renders (RSC cannot set cookies); best effort, non-authoritative. **Codex review: a failed or delayed POST must not silently let the next page display another household — tracked as a mandatory 3B.2 fix with a multi-household runtime test (R44); not resolved in 3B.1.**
- 0004 grants `CREATE` on schema `public` to `teka_authz` for the ownership transfer and revokes it at the end (asserted). Future migrations that replace a helper must `SET ROLE teka_authz` with the same temporary grant.
- Caregiver states exist only as labelled fixtures until 3B.2; the `record` permission is tested as a predicate only (no learning table in 3B).
- Shared working tree (R40): the 3B tools container writes the ignored `.next/`, `test-results/`; the Phase 3A visual spec (re-run as a regression) rewrites its own ignored `docs/phase3a/evidence/local/` screenshots; no tracked 3A file changed.
- The headless browser renders native date inputs in the OS locale (month/day order in screenshots); the app sends ISO dates.

## 5. Correction batch1-fix-02 (Codex review `codex-batch1-review.json`: CORRECTIONS_REQUIRED)

| Finding | Status before | Correction |
|---|---|---|
| **B1-MUTATION-REVOCATION-01 (P2)** — Codex reproduced twice over real HTTP + PostgreSQL: a PATCH/archive waiting in `lockChild` while its session is deleted answered **200 with an invented version** (row still v4, success audited) | confirmed runtime | Every protected write now checks its outcome: UPDATEs use `RETURNING` and must write exactly one row; INSERTs run in a savepoint so an RLS refusal (42501) can be diagnosed. A mismatch is diagnosed on **current** facts (context first → 401; then the same decision a fresh request gets → hidden child = the same bare 404 as an unknown id, read-only caregiver 403, archive state 409; then version 409) and **thrown** (`MutationAborted`, `src/server/services/mutation.ts`), so the whole request transaction rolls back: no partial enrollment history, no success audit, no idempotency record. Only that typed error is mapped at the transaction boundary (`withActor`); any other SQL error stays 500. Versions and `archivedAt` returned are the ones PostgreSQL wrote. Applies to `createChild`, `updateChild`, `changeEnrollment`, `setArchived` and the Phase 3A `createInitialHousehold` (household, owner membership, idempotency record). Reads after the lock that come back empty (open enrollment, locked row) are diagnosed too — the new suite found that a revoked PATCH with `startDate` answered an invented `409 version_conflict`. |
| FAMILY-RESOURCE-FALLBACK (source invariant) | source review | `loadFamilyContext`: a resource household absent from the earlier membership snapshot is re-read in the same transaction; still absent → 404. Never the remembered household instead (`pickDisplayedHousehold`, `src/server/pages/display.ts`). Unit + source regression; not a runtime reproduction. |
| DISPLAY-ALIGN-PERSISTENCE | source review | **Not resolved in 3B.1**: mandatory 3B.2 fix + multi-household runtime test (R44). |
| UI-TECHNICAL-HEADER (P3) | confirmed visually | « Profil XXXX · version N » replaced by « Petite Section · année 2026-2027 · profil privé de votre foyer » (profile and manage pages); the version stays internal for concurrency. |
| UI-YEAR-LABEL (P3) | confirmed visually (360/390) | Option « 2026-2027 »; bounds in a wrapping hint « Du 1er septembre 2026 au 2 juillet 2027. » linked by `aria-describedby`. |
| Enrollment helpers filtered only by child id | review note (no security finding: global UUIDs + RLS) | Explicit household predicate added to the enrollment reads and to every child/enrollment UPDATE. |

New regressions (all with positive controls on the same routes):
- `tests/integration/mutation-revocation.test.ts` (14, real PostgreSQL, restricted runtime role, real route handlers): a privileged fixture connection holds the child row (request blocked in `lockChild`, before any write) or the `academic_year` row (request blocked inside the enrollment INSERT's FK check, i.e. **after** its first writes); the test waits on `pg_stat_activity` (condition, not a sleep), revokes, releases. PATCH, PATCH+startDate, archive, restore, enrollment change → 401 with nothing changed; enrollment change after closing the old enrollment and inserting the new one → 401, all rolled back; creation after the profile + enrollment inserts → 401 (idempotency INSERT refused), no profile/enrollment/audit/idempotency record; household no longer active → the same bare 404 as an unknown id. Repeated 3× green.
- `tests/e2e/children.spec.ts`: the same race over real HTTP (production server): PATCH and archive 401, nothing written, no success audit, `/api/v1/me` then 401; same lock without revocation → 200 with the written version. **Run against the pre-fix build it fails with the reproduced `200`** (red proof), green on the corrected build.
- `tests/unit/mutation-guard.test.ts` (14): typed abort vs plain 500, 42501 detection (incl. wrapped cause), no diagnosis of unrelated SQL errors, refusal responses, a source check that no direct `tx.insert/update` remains in the household-zone services, and the display-household invariant.

| Check (after correction) | Result |
|---|---|
| Typecheck, lint | pass, 0 warnings |
| Unit | **190/190** (176 + 14) |
| Integration (real PostgreSQL 17) | **202/202** (188 + 14; every earlier file count unchanged) |
| E2E | **33/33**, 0 skipped/flaky (32 + 1); children a11y: 40 audits, 0 axe violations, 0 overflow at 360/390/768/1440 |
| Production build | pass |
| Migrations | 0000–0004, snapshots and journal byte-identical to batch1 (no schema change) |
| Pedagogy `check --require-sources` | PASS |
| Running 3B app | rebuilt (`up -d --build --no-deps app`); host probes unchanged; new header/year option served |
| Accepted 3A stack | `.env` hash/mode, container metadata and 12 table fingerprints equal to Codex's after-batch1 snapshot |
