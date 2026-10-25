# Administration UX: Superadmin and pedagogical shells (Phase 2B, draft)

> Draft for Codex review and owner acceptance. Extends the Direction A tokens ([DESIGN_SYSTEM.md](DESIGN_SYSTEM.md), unchanged). Requirements: [SUPERADMIN_PRODUCT_REQUIREMENTS.md](SUPERADMIN_PRODUCT_REQUIREMENTS.md). The prototypes reuse `prototypes/phase2/a/tokens.css` and `app.css` by relative link and add `prototypes/phase2b/shared/phase2b.css`.

## 1. Three distinct experiences

| Shell | Route (this iteration) | Character |
|---|---|---|
| Family / public | `/`, `/app/*` | Warm, task-first, mobile-first (Direction A) |
| Superadmin | `/admin` | Professional, compact, information-dense: dark forest sidebar (`#18302A`), light work area, 14–15 px tables, KPI tiles with coloured top rules (learning sage, operations ochre, security danger) |
| Pedagogical administration | `/pedagogie` | Editorial, ochre header band; package workflow, illustration provenance, role capabilities |

The Phase 2 prototype keeps its historical `#/admin/paquet/2026-09` simulation unchanged. In Phase 2B, `/admin` means Superadmin and `/pedagogie` means editorial. A pedagogical administrator opening `/admin`, or a Superadmin opening `/pedagogie`, gets a refusal page with **no data** rendered. The refusal links to the space that account can use.

## 2. Superadmin patterns

- **Layout:** sidebar navigation (Tableau de bord, Comptes adultes, Foyers, Analyses agrégées, Sécurité et audit, Configuration) with `aria-current`. The top bar shows MFA status, pseudonymous id, e-mail, session limits and logout. Below 900 px the sidebar becomes an off-canvas menu: « Menu » button with `aria-expanded`/`aria-controls`, focus moves into the menu, Escape closes it and returns focus. Below 560 px the e-mail and session text are hidden from the top bar.
- **Tables:** `table.data` with a caption (visually hidden), `th scope`, uppercase column headers (row headers not uppercased), tabular numerals, and pills for status (always text + colour). Wide tables scroll inside `.table-wrap`; when they overflow they become a focusable region named after the caption (`tabindex=0`, `role=region`) with a right-edge scroll shadow (Codex A11Y-TABLE-01).
- **Filters:** a `form role=search`. Fields submit to the URL (`#/utilisateurs?q=…&statut=…`), so every state is linkable and the back button works. « Réinitialiser » clears them. Result counts are announced in a polite live region ("128 compte(s) · page 1 sur 7").
- **Pagination:** previous/next plus numbered pages with `aria-current="page"` and `aria-label="Page n"`; ellipses when long.
- **Empty states:** a dashed panel with a helpful sentence and a reset action (e.g. « Aucun compte ne correspond »).
- **Charts:** described in [SUPERADMIN_DASHBOARD_AND_ANALYTICS.md](SUPERADMIN_DASHBOARD_AND_ANALYTICS.md#7-dashboard-layout-v11-and-analytics-v15). Never colour alone; masked cells are hatched and named.
- **Definitions:** every KPI has a « Définition » disclosure stating its exact rule.

### Actions and confirmations

Every state-changing action follows one sequence, implemented once (`adminAction` in the prototype):
1. **Server check** (reference model): a refusal (`self_suspension_forbidden`, `last_superadmin`, `mfa_required`…) opens an explanation dialog and is audited as `refusé`.
2. **Recent re-authentication** if older than 10 minutes: password + 6-digit code (or passkey later). Fields are cleared on submit.
3. **Confirmation dialog**: precise consequences as a list, a **required reason** (stored in the audit log, "no child data" hint), a danger style for destructive actions, and typed confirmation for irreversible ones.
4. **Optimistic concurrency**: a stale version returns « Modification refusée : version périmée » (409) and nothing is applied.
5. **Outcome**: page re-rendered, polite announcement, audit entry with the reason.

Actions that are not possible are **disabled with a visible reason**, never silently hidden: own account suspend/demote, deletion before the end of the withdrawal period, disabling the second factor of a staff account. Unsupported capabilities, such as support access to a household, open a policy explanation instead of a dead control.

**Refusal and step-up copy is honest about the prototype.** Denial and second-factor screens use a generic product message plus one annotation (`P.serverNote`): « Réponse simulée : 403 … Exigence de production : le serveur devra refuser cette requête lui-même… Ce prototype statique ne fait aucun contrôle réel et charge toutes ses données fictives dans le navigateur. » No screen says that data « n'a pas été envoyée » or that a check « a lieu » on a server. The persistent prototype strip (« aucune authentification, aucun e-mail ni serveur réels ») stays on every page (Codex SECURITY-COPY-01).

**Release line and masks.** Dashboard and analytics show the aggregate release id, its cutoff and the gate result. Every masked cell, in charts, tables and the CSV, reads « masqué (confidentialité) » without any reason. Each analytics block states which filters apply to it (weeks: période, niveau, cohorte; months: niveau only; snapshots: none).

**Content visibility (Configuration).** « Visibilité des contenus » lists only revisions that already carry the editorial owner's acceptance; each can be « Masquer en urgence » or « Rétablir » after re-authentication with second factor and a reason, audited. It never accepts, edits or publishes; with no accepted revision the panel explains how to obtain one in the fictional editorial scenario, and states that the real project has no published content.

## 3. Pedagogical administration (`/pedagogie`)

- **Paquets mensuels:** September 2026 → July 2027 with state, revision and planned slots. Only September carries a fictional simulation; the real project has no package. October says it starts only on explicit instruction after September's acceptance, and nothing is generated automatically.
- **Package detail:** a state flow (Brouillon → En revue → Corrections demandées → Prêt pour le responsable → Accepté → Publié localement; « Production : autorisation séparée » as a dashed, separate step), the manifest (simulated hash, PS 22 + GS 22 slots, **0 lessons authored**), the four QA gates, the Codex recommendation labelled "a recommendation, never an acceptance", and the revision history.
- **Pedagogical admin actions:** request corrections (non-blank text), submit to the owner, create a new revision. A new revision **invalidates** any recorded acceptance and returns the package to review. The acceptance block reads « Acceptation finale : non disponible pour ce rôle ».
- **Editorial owner decision:** the owner writes the decision **in their own words** (no imposed phrase, no hash to copy). Decision (accepted/refused) and visibility scope (default: available in the family app; narrower: accepted but not shown) are part of the same decision. The final step requires fresh re-authentication. The system binds the record to the presented revision hash and states « Exécution en production : NON autorisée par cet enregistrement ». Production always needs a separate, fresh, explicit authorisation outside this interface (Phase 1 protocol).
- **Illustrations:** the three Codex originals with sizes and provenance pointers; Claude draws none.
- **Rôles et capacités:** a matrix distinguishing pedagogical admin, Superadmin, editorial owner and household owner.

## 4. Accessibility and responsiveness (both admin shells)

- One `h1` and one `main` per view; the skip link is the first Tab stop on load; route changes move focus to the `h1`. The filtered household detail focuses its heading.
- Focus ring: 3 px `--focus`, inner white ring on filled buttons. Self-QA checks that every focused control is visible, ringed and not covered by sticky bars.
- AA 24 px target minimum everywhere. The compact `btn-sm` (36 px) is used only in dense admin rows: below the 44 px family preference, above the AA minimum.
- Reflow verified at 320 CSS px; layout zoom-equivalent at 720×450 CSS px with DPR 2 (labelled as an emulation, not native zoom).
- Not verified: screen readers, real devices, Safari/Firefox, native zoom, Windows high contrast ([RISKS](../RISKS.md)).
