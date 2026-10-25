# Authentication and onboarding UX (Phase 2B, draft)

> Draft for Codex review and owner acceptance. UI copy is French; this document is English. The prototype **simulates** every outcome: no password, code or token is checked, kept or sent. Security design: [AUTHENTICATION_SECURITY.md](../architecture/AUTHENTICATION_SECURITY.md). Contracts: [ADMIN_API_CONTRACTS.md](../architecture/ADMIN_API_CONTRACTS.md#3-account-and-authentication-domain-endpoints).

## 1. Principles

1. **One adult, one account.** Children never sign in.
2. **No account enumeration.** Registration, resend and password-reset confirmations say the same thing whether or not the address has an account ("Si cette adresse peut être utilisée…", "Si un compte existe…"). Login failures are generic.
3. **Self-service recovery.** Nobody, including administrators, sets or sees a user's password. Recovery uses single-use, expiring links.
4. **Calm, specific errors.** One focused error summary per form, linked to the fields; inline messages; nothing is lost on error.
5. **French first**, short sentences, no jargon in parent copy. Security and implementation details stay in the review hub and these docs (Codex finding UX-02).
6. **Draft legal notices are readable before consent.** The privacy and terms texts are drafts, labelled "Projet de texte, non validé juridiquement". They open from the registration form (dialog) and from the footer (`#/confidentialite`, `#/conditions`).

## 2. Flows and states

| Flow | Route (prototype → proposed production path) | States designed |
|---|---|---|
| Registration | `#/inscription` → `/inscription` | Form (e-mail, password with show/hide, live requirements, adult and privacy acknowledgements, links to draft notices); validation summary; "check your mailbox" (masked address, resend with 60 s cooldown, change address) |
| E-mail verification | `#/verification?etat=…` → `/verification?token=…` (token removed from the URL immediately) | Waiting, verified → create household, expired (resend form), already used, invalid |
| Login | `#/connexion` → `/connexion` | Form; generic wrong credentials; too many attempts (temporary lock); unverified address (resend); suspended account; second step (TOTP or recovery code); session expired; session closed elsewhere/revoked; "login required" redirect |
| Forgot password | `#/mot-de-passe-oublie` → same | Form; generic confirmation (link valid 30 min, single use) |
| Reset password | `#/reinitialisation` → `/reinitialisation?token=…` | New-password form; expired; already used; success (all sessions closed, alert e-mail) |
| Logout | Sidebar / "⋯" → dialog | Confirm with an "also sign out my other devices" option; logged-out page; in-memory state and live announcements cleared |
| Onboarding | `#/bienvenue/1..4` → `/bienvenue` | 1 household name (optional), 2 first child (+ optional others, collapsible), 3 invite later or now, 4 ready |
| Invitation (invitee) | `#/invitation?jeton=inv_…` → `/invitation/[token]` | What is shown is **decided by the reference model** (`M.invitationView`) from the signed-in adult, the verified address and the invitation status; no query parameter selects a state (a forged `etat=apercu` or `etat=acceptee` still shows the generic page). Not signed in, unverified address, other account, expired, revoked, used: generic pages with no child name, id, household label or grant detail. Only the fictional intended invitee **Tante A** (`tante.a@exemple.test`, verified) sees the minimal preview « Imani (lecture seule) » and the expiry; acceptance (`M.acceptInvitation`) atomically creates one caregiver membership with exactly that grant; a replay by the same adult returns the same membership (Codex INVITE-01). Review scenarios « Tante A · invitée, adresse vérifiée » and « Tante A · adresse non vérifiée » |
| Recent re-authentication | Dialog before sensitive actions | Password (+ code for staff); fields cleared on submit; 10-minute window |

## 3. Password rules (proposal)

- **Minimum 15 characters, maximum 128** (same numbers in the UI, the API contracts and the security document), not only spaces; length counted in Unicode code points. Parents' second factor is optional, so the account may be password-only, and NIST SP 800-63B-4 sets a 15-character minimum when a password is the only factor (Codex finding DOC-AUTH-01; primary source https://pages.nist.gov/800-63-4/sp800-63b/authenticators/, listed in [RESEARCH_SOURCES.md](evidence/phase2b/RESEARCH_SOURCES.md)). Passphrases, paste and password managers are welcome. No composition rules and no routine rotation. This is a design proposal that follows the cited requirements, **not a claim of NIST conformance**. Unicode normalisation, the library's own length counting and its minimum/maximum configuration are Phase 3 tests.
- Show/hide toggle (`aria-pressed`). `autocomplete` is `new-password` or `current-password`.
- A **local** blocklist of common and context-specific passwords (service name, the e-mail local part, repeated characters) with **no third-party breach lookup**. The prototype shows the rule « Pas un mot de passe courant, ni votre adresse e-mail » with a tiny illustrative list; production uses a maintained local list (source to be chosen in Phase 3). A third-party breached-password lookup would need a privacy review, so it is not in the MVP.
- Changing or resetting the password closes other sessions by default.

## 4. Second factor and recovery (parent side)

- Optional for parents and recommended. **Mandatory for every staff role** ([AUTHENTICATION_SECURITY.md](../architecture/AUTHENTICATION_SECURITY.md#5-multi-factor-authentication)).
- Enrolment: re-authentication → QR code and manual key → **verify one code before enabling** → recovery codes shown once with a "saved" confirmation. The prototype shows a visibly fake, non-scannable placeholder and unusable example codes.
- Lost phone: a recovery code. Lost e-mail access: a written support procedure with identity verification. Support never sets a password.
- Passkeys: planned after compatibility verification. The settings screen says so without offering a dead control.

## 5. Sessions and devices (account settings)

The account page lists **only the current adult's** sessions (coarse label "Safari · iPhone (écran d'accueil)", last activity date, approximate place). Actions: sign out one device, or sign out all others. Revocation is server-side; the next request from that device lands on « Votre session a été fermée… ».

## 6. Accessibility notes

- Route change moves focus to the new `h1`. The initial load leaves focus at the top, so the skip link is the first Tab stop.
- One error summary per form (`role=alert`, focused, linked). Fields get `aria-invalid` and `aria-describedby`.
- Dialogs use native `<dialog>`: focus moves in, Escape closes, focus returns to the opener. Chained dialogs (re-auth → confirmation) resolve only from their own close event.
- Live region (`role=status`) for outcomes. It is cleared when the actor changes (logout, scenario, household switch).

## 7. Out of scope now

Google/Apple sign-in (optional future), magic links (not needed; see the advisory note in the security doc), SMS codes, child accounts, account linking across providers.
