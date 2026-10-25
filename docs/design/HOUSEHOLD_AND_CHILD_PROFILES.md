# Households and child profiles (Phase 2B, draft)

> Draft for Codex review and owner acceptance. Data model: [DATABASE_CONCEPTUAL_MODEL.md](../architecture/DATABASE_CONCEPTUAL_MODEL.md). Permissions: [RBAC_AND_PERMISSION_MATRIX.md](../architecture/RBAC_AND_PERMISSION_MATRIX.md). Isolation: [MULTI_TENANT_DATA_ISOLATION.md](../architecture/MULTI_TENANT_DATA_ISOLATION.md).

## 1. Concepts

| Concept | Meaning | Identity |
|---|---|---|
| Adult account | One person who signs in | `user_id` |
| Household | An isolated, private family workspace | `household_id` |
| Membership | An adult's role in one household: `owner` or `caregiver` | `membership_id`, unique per (household, adult) while active |
| Child profile | A child of one household; never an account | `child_id`, stable for life |
| Enrollment | The child's level and academic year, with an optional start date | `enrollment_id`; one active per child at a time |
| Child grant | A caregiver's permission on one child: `read` or `record` | (membership, child) |
| Session (learning) | One lesson session of one child | `session_id`; bound to actual dates |

A level is **never** an identity. Two PS children in one household are two `child_id`s, each with its own enrollment and history. A rule keyed on (household, level) or (level, date) to find "the" child is a defect.

## 2. Household lifecycle

1. **Creation:** a verified adult creates a household during onboarding (optional private name, e.g. « Notre famille ») and becomes its owner.
2. **Exactly one owner:** a household always has exactly one active owner. The owner cannot leave or delete their account without first transferring ownership or scheduling the household's deletion. **Ownership transfer is a production proposal, not prototyped** (the prototype only explains it in the account-deletion dialog): the owner, with fresh re-authentication, proposes it to an existing active caregiver of the household whose account is active and verified, and chooses what the former owner keeps (leave, or caregiver with read or read + record on all children); only the named recipient can accept, with their own re-authentication, within 7 days; acceptance changes both memberships in one transaction that never leaves zero or two owners, grants no global role, and is audited ([ADMIN_API_CONTRACTS.md §4](../architecture/ADMIN_API_CONTRACTS.md#4-households-members-invitations)). Without a caregiver to receive it, the usable alternative is to export and then delete the household.
3. **Multiple households per adult:** an adult may own one household and be a caregiver in another (fictional « Aidant·e A »). The top-bar household switcher is a **display context only**. Every server request re-checks membership; switching clears in-memory state and announcements. When the adult opens a child (e.g. a direct link to Noé while household C is displayed), the server authorises the child against **its own** household. The display then follows that household, with a notice (« Foyer affiché : Foyer A, celui de ce profil »); the household switcher, the child selector (« Noé · PS ») and the page all show household A, and transient in-memory state is cleared, so nothing is recorded under a wrongly perceived family (Codex SCOPE-03). A child the adult may not read gives the same « Profil introuvable » page as an unknown child, names nobody and leaves the displayed household unchanged. The same applies to profile management, observation and archive actions, which are opened from the authorised child. API paths that name both a household and a child must match (`404` otherwise).
4. **Deletion:** owner only, with fresh re-authentication and typed confirmation. The household is hidden at once (no normal read or write for anyone; caregivers lose access immediately) and leaves the statistics population. During a 7-day grace period (proposal) only the owner can withdraw it (production route; the prototype shows the dialog but does not change the fictional household), then all children's data are purged. Suspension of an adult is not a household state: it never hides the household from its other adults. Encrypted backups expire within 35 days (proposal; see [MULTI_TENANT_DATA_ISOLATION.md](../architecture/MULTI_TENANT_DATA_ISOLATION.md#6-deletion-export-retention-and-backups-proposals)).

## 3. Child profiles

| Field | Rule |
|---|---|
| Preferred name / nickname | Required, ≤ 40 characters, private to authorised adults. No surname. Duplicates within a household are allowed (IDs differ) with a gentle notice |
| Level | PS or GS via the active enrollment (MS later) |
| Academic year | 2026-2027 (only active year; 2027-2028 appears when its calendar is verified) |
| Start date | Optional, owner-chosen, within the academic year. Earlier eligible dates are **never** shown as missed (Phase 1 late-start policy) |
| English-support step | Optional (S1–S4), chosen from observation, never from the calendar |

Never collected: surname, birthdate, photo, school, address, health data.

### Edit, enrollment change, archive, delete

| Action | Who | Effect | Reversible |
|---|---|---|---|
| Edit name, start date, English step | Owner | New profile version; optimistic concurrency (`If-Match`; a 409 conflict shows « modifié par un autre adulte », nothing overwritten) | Yes |
| Change level or year | Owner | Closes the current enrollment and opens a new one. Sessions and observations stay attached to the old enrollment and remain visible ("Inscriptions précédentes") | By another change |
| Archive | Owner | Hidden from Aujourd'hui; no new sessions; history read-only; counted separately | **Yes**, « Restaurer » |
| Delete child data | Owner, fresh re-auth, typed name | Profile, enrollments, sessions, events and observations are removed after a 7-day grace period; export offered first | No (after grace) |

Archive and deletion are deliberately different words, buttons and sections.

## 4. Caregivers, invitations and child grants

- **Invite:** the owner enters an e-mail address, ticks the children (**none ticked by default**) and chooses « Lire les progrès » or « Lire et enregistrer séances et observations ». The invitation is valid 7 days and single-use, and is bound to the invited address.
- **Landing:** the link page is generic until the invited address is signed in and verified. It shows no child name, id, household label or grant detail. Only then does a minimal preview show which children are shared and how; learning records become visible only after acceptance.
- **Accept:** the invitee must sign in with the invited address, verified. A different signed-in account sees « Cette invitation ne correspond pas à ce compte » (no masked address, no detail); an unverified address is asked to verify first; expired and revoked invitations explain themselves without detail. Acceptance is atomic: one caregiver membership with exactly the invited grants (fictional review: Tante A accepts and sees only Imani, read only); a replay by the same adult changes nothing. The page is decided by the reference model from the actor and the invitation, never by a URL parameter. An invitation is never a password or account-creation shortcut.
- **States** in the owner's list: pending (cancel), accepted, revoked, expired (resend creates a new invitation; the old one stays expired).
- **Grants** are edited per child (none / read / read + record). A revocation takes effect at that adult's next request. What they already recorded stays in the child's history, attributed to them.
- **Caregiver limits:** cannot edit profiles, change enrollments, archive, delete, invite, manage members or delete the household. Can leave the household.
- **Household roles are not generic organisation roles.** A caregiver with no grant sees no child, and a non-granted child answers exactly like a non-existent one.

## 5. Same-level siblings (view V07)

The fictional household A has **Mila (PS)**, **Noé (PS)** and **Imani (GS)**, plus **Kito**, archived. Mila and Noé share the same planned PS lesson for 26 October but have materially different histories:

| | Mila (PS, start 19 Oct) | Noé (PS, start 21 Oct) |
|---|---|---|
| 21 Oct lesson | Done on 21 Oct (activity 2 recorded twice: counted once) | Used **instead of** the 22 Oct lesson, done **on 22 Oct**, activity 4 skipped; recorded afterwards (**ingested 24 Oct**) by the caregiver |
| 22 Oct lesson | Paused on 22 Oct after 2 activities, **resumed 23 Oct**, completed | Used instead of today's lesson on 26 Oct; paused after activity 1 |
| 26 Oct | Today's lesson completed (activity 3 replaced by a short catch-up block from 21 Oct) | Session open (paused); « Reprendre » |
| Statistics | 4 learning days, 3 completed sessions, 12 activities, 75 min declared | 2 learning days, 0 completed, 1 ended partially, 1 paused, 4 activities, 25 min declared |

Household B has **Sami (PS)**, used only to show that a same-level child of another household is invisible.

**UX decisions (Codex finding UX-03):**
- On phones, the Today page shows a compact chooser (one 44 px pill per child, status icon with text for screen readers, `aria-pressed`). Only the chosen child's card is shown, so the next action sits above the tab bar at 360×800 and 390×844. The default is the first child with something to do.
- On wider screens all cards show side by side.
- The "same class" reassurance note sits **after** the cards: task first.
- One session per child per actual day. A second attempt for the same child gets « Une seule séance par jour » (server 409), while a sibling can still start.

## 6. Prototype coverage

| View | Link |
|---|---|
| V05 Onboarding | `famille/index.html#/bienvenue/1` (scenario « Nouveau parent ») |
| V06 Add / edit child | `#/app/enfants/ajouter`, `#/app/enfants/chd_9PX2/modifier`; Imani's closed PS enrollment; Kito archived |
| V07 Same-level siblings | `#/app/aujourdhui` (+ `?demo=deuxieme-seance`, caregiver view) |
| V10 Invitations | `#/app/foyer`, invitee page `#/invitation?jeton=inv_1` (pending), `inv_4` (expired), `inv_5` (revoked), viewed under the scenarios visitor, « Tante A · invitée, adresse vérifiée », « Tante A · adresse non vérifiée », Parent B |
