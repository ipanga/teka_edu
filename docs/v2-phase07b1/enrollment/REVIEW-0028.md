# Fresh-context review of migration 0028 and the 07-B.1 enrollment/admin changes (AI review, 2026-12-08)

Scope `07dcf15..a4f3075 -- src tests`. Reviewer: separate Claude agent, read-only on the repo; applied 0028 on its own
disposable DB through the repo's own `createTestDb`/`runMigrations`, probed catalog/ACL/behaviour, ran the rollback
script, re-applied, dropped the DB. **An AI review is not human approval; 0028 is prepared only, never applied
outside disposable local databases.**

Result: no BLOCKER, no MAJOR.

| # | Finding | Disposition |
|---|---|---|
| MINOR-1 | A closed in-progress run on a slot with **no** visible edition (withdrawn, no successor) was no longer offered, so nothing ever ended it | **Fixed**: such a run is still offered and the guard ends it as-is. Regression test « withdrawn, closed, no successor » fails before / passes after (`tests/integration/v2-pilot-family.test.ts`, 27/27) |
| MINOR-2 | Duplicate React key possible in « Classes précédentes » (same date and title) | **Fixed**: key by edition id |
| NOTE-1 | `edition_resumable` answers one yes/no per supplied edition UUID to any `teka_app` session while the gate is open (no context check) | Accepted as negligible (random v4 UUIDs, no household data); optional hardening `teka_ctx_user() IS NULL → NULL` listed for the owner's decision on 0028 |
| NOTE-2 | Fixture history policy keeps editions readable through the child's own attempts (incl. withdrawn) | By design, mirrors canonical 0026; verified it cannot apply on canonical/production DBs nor cross households |
| NOTE-3 | V1 guard compares grade only; a V1 session in progress when the V2 class changes can no longer record | Intended; V1-only households unaffected (verified by reading) |
| NOTE-4 | A few new CSS selectors outside the theme scope (`label.field`, `textarea.mono`, `.ed-*`, `.jr-*`) | Used only in V2 editorial components today; no V1 effect |

Verified by the reviewer: unit 1676/1676; 8 targeted integration files 173/173; function owner, SECURITY DEFINER,
STABLE, pinned search_path, ACL (migrator + teka_app, PUBLIC revoked), NULL when gate closed, `edition_event` 0 rows
for teka_app, rollback hash, rollback refusals, clean re-apply. Not verified: canonical-purpose behaviour at run time
(established from catalog text), browser rendering.
