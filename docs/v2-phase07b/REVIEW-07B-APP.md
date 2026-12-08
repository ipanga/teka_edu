# Phase 07-B: fresh-context review of the application changes (AI review, 2026-12-08)

Reviewer: a separate Claude agent with no conversation context, given only the diff `ed2f167..47e10ed -- src tests
playwright.pilot.config.ts`. Read-only: it ran no code, no browser and no database query. **An AI review is not an
independent human review and approves nothing.**

Result reported: no BLOCKER, no IDOR, no gate bypass, no new grant or SECURITY DEFINER function, no redirect loop.
Verified by reading: child picked only among the displayed household's readable active children; `?foyer=` strictly
validated; V2 pages `notFound` when V2 is off or the household is not V2; enrollment through the existing owner-only
route; `edition_closed`/`run_ended` message matches the server; one clock (`pilotClock`).

## Findings and dispositions (fixes in c8e6eb8, built into preview build 7)

| # | Finding | Disposition | Verification |
|---|---|---|---|
| MAJOR-1 | Oka theme and V2 landing copy keyed on the deployment (`canUseV2()`, true in a release deployment), so V1 households, visitors and staff would get them | **Fixed.** Release: theme only on pages rendering a V2 family shell (`.app[data-family="v2"]`) or a child screen (`.teka-phase01`), via `html:has(...)`. Whole-site theme and V2 landing copy only in the local fixture build (`canUseV2Foundations`) | 2nd instance with V2 OFF: no `data-theme`, V1 copy, V1 nav, `/app/pilote*` 404, tableau 403 (`phase07b-qa/final/v2-off/`) |
| MINOR-2 | V1-visible changes not gated on V2: onboarding next step, narrow-screen sign-out, `<p>`→`<div>` hydration fix, `/app/enfants` reads before redirect | **Kept, declared** for owner acceptance: all are defect fixes that also help V1 users (no data or permission change) | Listed in QA-QC.md § V1 changes |
| MINOR-3 | Progress: « jours proposés » counted editions and included catch-up/history; run aggregates mixed enrollments | **Fixed.** Distinct days of the current class from the start date; all run aggregates on the current enrollment | Unit + e2e green; walkthrough screenshots 11–12 |
| MINOR-4 | V2 caregivers had no « Mon foyer » on phones | **Fixed.** « Mon foyer » button on Mes enfants for non-owner adults of a V2 household | Code; caregiver walkthrough not run (no caregiver fixture account) |
| MINOR-5 | Programme dashboard counts not on the same calendar version | **Fixed.** Editions and visibility filtered to the latest published calendar version | Staff screenshot `staff-tableau.png` (106/106/106) |
| NOTE-6 | `pilotChildView` refusal not caught on calendar/progress pages (500 instead of friendly state) | Open, low (child comes from the same transaction's readable list) | Debt TD-13 |
| NOTE-7 | Fixture disclaimers removed from the child page | **Kept deliberately**: the gateway banner « MODE TEST · données fictives » is on every page of the preview | Screenshots |
| NOTE-8 | `decideFamilyMode` adds queries per family page in release deployments | Open, measure before production | Debt TD-14 |
| NOTE-9 | `feature.ts` header stale; calendar redirect dropped `?mois`; dead branch; archived child « Changer de classe » | `?mois` **fixed**; archived children return early (no class section, checked); header/dead branch left (cosmetic) | Code |
| NOTE-10 | e2e does not cover calendar/progress pages, redirects, isolation, AddChild V2, corrected-run message | Partly covered by walkthrough scripts and the isolation probe (not in the e2e suite) | Debt TD-15 |

## Second fresh-context review of the fixes (2026-12-08)
Confirmed: theme selector cannot reach V1 pages (`data-family="v2"` only from AppShell's per-household mode;
`.teka-phase01` only in V2 components); `?mois` redirect anchored, no open redirect; programme SQL handles a null
calendar; no authorization change. Found and fixed in 5d2c91c:
- MAJOR-B: the MINOR-3 fix filtered `runsOf` by the current enrollment for the **calendar** too, on the false
  premise that RLS hides earlier enrollments (it does not); lessons completed in an earlier class would show « new »
  in the calendar while the library said « terminé ». Now only the progress page filters by enrollment.
- MINOR-C: « Mon foyer » sat in a row rendered only for owners or archived profiles; the row now renders for every
  V2 household.
Verified after: unit 1663/1663, e2e Chromium/WebKit 16/16 and Firefox 3/3 on build 8, walkthroughs (progress:
« 7 jeux terminés sur 32 jours d’école proposés » for Bisi on 14 Oct = 22 Sept + 10 Oct school days).
