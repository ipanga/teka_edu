# Phase 07-B.1 · Site identity (owner §6)

Stream: admin/identity · branch `claude/v2-p07b1-admin` · local only (nothing deployed, pushed or activated).

## The discrepancy (before)

| Build | Where the Oka identity applied |
|---|---|
| Local fixture build (`canUseV2Foundations()`: `TEKA_ENV` test/ci + `TEKA_V2_FOUNDATION=fixture` + disposable local DB) | **every page**, implicitly (`<html data-theme="oka">` set by `src/app/layout.tsx`) |
| Release deployment (`canUseV2Release()`, and V1 production) | only V2 family pages (`.app[data-family="v2"]`, per household) and child screens (`.teka-phase01`) |

So the owner preview showed a whole-site look that no release deployment could produce, and nothing named that
choice.

## The setting (after)

`TEKA_V2_SITE_IDENTITY=oka` — `src/server/config/site-identity.ts`, read by `src/app/layout.tsx`.

| Value | Effect |
|---|---|
| absent / anything else (**default**) | per household: Oka on V2 family pages and child screens only; V1 households, public visitors and staff keep the V1 « Atelier clair ». Same in every build, fixture or release. |
| exactly `oka` | every page (public, sign-in, registration, password reset, family, account, editorial, administration) uses the approved Phase 01 Oka identity. |

- Exact value only (no trimming or case folding); pure, never throws; presentational only (no route, permission or
  data depends on it). Unit test: `tests/unit/site-identity.test.ts` (exact value, fixture build no longer implies it,
  layout no longer reads `canUseV2Foundations`, production deploy files do not set it).
- **Production**: not set. `deploy/ovh/compose.v2-release.yaml` does not pass it, and the release tool
  (`deploy/ovh/web/teka-release.sh`, `ctr_v2_state`) classifies any unrecorded `TEKA_V2_*` variable in the running
  container as `other`, so it cannot slip into production unnoticed. Turning it on in production replaces the V1 look
  for every visitor: a **separate owner authorization** (with a release-tool change) is required.
- **Owner preview (coordinator action)**: after merging, the preview at 4500 shows the whole-site look only if
  `TEKA_V2_SITE_IDENTITY=oka` is added to `teka_edu-owner-preview/private/app-env.json`; without it the preview shows
  the per-household behaviour (same as a release deployment).

## Visual corrections under the Oka identity

Identity unchanged (palette, type, components, illustrations from `oka-tokens.css`); child screens not touched.

| Defect (Brave, observed in `before-oka-on`) | Fix |
|---|---|
| Public header/footer kept the V1 off-white band and hairline on the cream page | `.pub-head` cream + soft brown outline; `.pub-foot` outline (`oka-theme.css`) |
| Family/account sidebar column: V1 warm-white strip below the cream sidebar on long pages (staff « Mon compte ») | `.app` column gradient uses the sidebar cream and the soft outline |
| `/pedagogie/pilote` draft editor: bare unlabelled-looking inputs running into their labels (« Version attendue1 ») | `DraftEditor.tsx` uses the existing `.field` / `.input` / `.select` classes; `.ed-form-row` aligns inputs |
| `/pedagogie/pilote/tableau` phone: status tags broken inside words (« com / plet ») | `.ed .data-table .tag` nowrap (the editorial `.ed .tag` rule allowed breaking anywhere) |
| `/pedagogie/pilote/edition/…` phone: 263 px horizontal overflow (64-hex digest in the event reason) | `.ed-events { overflow-wrap: anywhere }` |

Noted, not changed (needs an owner decision, not a style fix): a staff-only account opening « Mon compte » sees the
family navigation (« ESPACE FAMILLE », Aujourd'hui…) — same in V1. The `/admin` « Espace en préparation » state uses
the danger-tinted icon although it is a status, not an error (V1 component, unchanged).

## Evidence

Instance: own standalone `NODE_ENV=production` build of this branch, port 4631, DB `teka_test_p07b1_admin` (clone of
the owner preview DB by `pg_dump`), fixture day 2026-10-14. Scripts: `/Users/Apple/.codex/worktrees/teka-v2-p07b1-admin/run/{build.sh,instance.sh,shots.cjs}`.
Screenshots (Brave, 1280×800, 820×1180, 390×844; full page) and `log.json` (status, final URL, `data-theme`,
body colour, horizontal overflow, axe) under `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b1/admin/shots/`:

- `before-oka-on/` — build 1d333d0 (setting only), setting ON: 87 shots.
- `after-oka-on/` — final build, setting ON (public, auth incl. two-step page, family, child, editorial, admin).
- `after-off/` — final build, setting OFF (V1 look for public/staff; Oka only on V2 family + child screens).
- Intermediate runs kept (append-only): `before-oka-on.partial-run1/2`, `after-oka-on.bcf0eae`, `after-oka-on.dd1f663`.

Results (final build 1d6608d): setting ON — 99 shots, `data-theme="oka"` on all, 0 horizontal overflow, axe 0
violations on public home, sign-in, editorial pilote, tableau, journal (2 filters), edition. Setting OFF — 96 shots:
public, sign-in, new parent (no household), editorial and admin pages have no `data-theme` and the V1 background
(rgb 250,248,242); the V2 family's 8 pages (incl. child screen and library) keep Oka per household (rgb 255,247,232);
0 overflow. Not verified here: a V1 (non-admitted) household with the setting OFF — the fixture DB has none; the
per-household rule itself is unchanged from 07-B, where it was verified on a V2-off instance.
