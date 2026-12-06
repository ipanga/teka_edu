# Capacity scenario: local setup (fictional households only)

**Status: written 2026-12-06. Nothing here has been executed, typechecked or linted.** Codex runs the wrapper.

Files (only these): `scripts/v2/phase05c-capacity.mjs` (the load run, unchanged), `scripts/v2/phase05c-capacity-setup.ts` (bootstrap), `scripts/v2/phase05c-capacity-run.sh` (wrapper), this note. No accepted content, source file or production resource is modified; nothing is committed.

## What the bootstrap does
1. Offline first: pins the September lessons of one day (default `2026-09-16`: PS `sort_by_group`, MS `build_collection`, GS `listen_and_choose`) to the media manifest exactly as `publish-batch.mjs` does (hash, kind and text verified). Candidate files are only read.
2. Creates `teka_test_phase05c_capacity` on `127.0.0.1:45530` (new, empty; an existing one needs `P05C_RECREATE=1`), applies the reviewed migrations and the curriculum import. The server must report class `fictional_fixture`. Roles are created only if missing; their passwords are never rewritten (other local `teka_test_*` databases share them).
3. Seeds a fictional catalog (calendar `drc-preschool-2026-2027`, one objective per grade), one published edition per grade on the day, and the four pilot toggles. This mirrors `tests/integration/v2-pilot-family.test.ts`, as the table owner.
4. Starts the built standalone app on `localhost:4394` (never 4393, which the load run owns) with a fresh random `BETTER_AUTH_SECRET`, mail to Mailpit.
5. Per household (default 4, max 5): real sign-up, verification link read from Mailpit, real sign-in, household, a PS, an MS and a GS child, V2 placement through `/api/v2/foundation/children/{id}/enrollment`. Accounts are `capacite-N-<random>@exemple.test` with random passwords; their mail is deleted from Mailpit afterwards. Each household has its own session.
6. Reads every child's plan through `/api/v2/pilot/children/{id}` with that household's cookie, stops the app, waits until no `teka-web` connection remains, writes `env` and `fixture.json` (mode 600, in the private dir).
7. Prints counts and fixed codes only.

Why 4 households: sizes 5 and 10 put one child per browser context. 3 households give 9 children, so at size 10 two contexts would drive the same child and hit `write_conflict`. 4 give 12.

## Inputs (paths; secrets stay in the files)
| Variable | Meaning |
| --- | --- |
| `P05C_ADMIN_ENV` | private file (mode 600, outside the repo): `DATABASE_ADMIN_URL=postgres://…@127.0.0.1:45530/postgres`, `TEKA_DB_MIGRATOR_PASSWORD=`, `TEKA_DB_APP_PASSWORD=` (24+ chars; the values the cluster already uses). Parsed, not sourced. |
| `P05C_BUILD_ROOT` | the baseline build (`.next/standalone`, `.next/static`, `public`, no `.env*`) |
| `P05C_MEDIA_ROOT` | pilot media root (holds `manifest.json`) |
| `P05C_WORK` | NEW directory outside the repo; created mode 700 by setup |
| optional | `P05C_DAY`, `P05C_HOUSEHOLDS` (4), `P05C_MINUTES` (20), `P05C_SIZES` (5,10), `P05C_SEED`, `P05C_MAILPIT_SMTP` (11252), `P05C_MAILPIT_API` (18052), `P05C_DB_CONTAINER`, `P05C_LABEL` |

Mailpit defaults are the running `teka-v2-phase04-mailpit-qa` container (SMTP 11252, API 18052). Loopback only.

## Private files written to `$P05C_WORK`
`env` (mode 600): `DATABASE_URL=postgres://teka_app:…@127.0.0.1:45530/teka_test_phase05c_capacity`, `BETTER_AUTH_SECRET=<64 hex>`, `TEKA_V2_PILOT_FIXTURE_DAY=<day>`. The secret must be the one the cookies were signed with, so never replace it.

`fixture.json` (mode 600):
```
{ "households": [ { "cookie": "<session token>", "children": [ {"grade":"PS","id":"<uuid>"}, {"grade":"MS","id":"<uuid>"}, {"grade":"GS","id":"<uuid>"} ] }, … ],
  "lessons":    { "PS": <pinned pilot lesson>, "MS": …, "GS": … } }
```

## Run (Codex)
```sh
export P05C_ADMIN_ENV=… P05C_BUILD_ROOT=… P05C_MEDIA_ROOT=… P05C_WORK=/private/tmp/p05c-capacity-work   # WORK must not exist yet
bash scripts/v2/phase05c-capacity-run.sh setup       # bootstrap
bash scripts/v2/phase05c-capacity-run.sh plan        # selftest + plan, reads files only
bash scripts/v2/phase05c-capacity-run.sh smoke       # 1 child, 3 min: a lesson can be played
bash scripts/v2/phase05c-capacity-run.sh sustained   # 5 then 10 children, 20 min each
bash scripts/v2/phase05c-capacity-run.sh teardown    # drop the database, delete env + fixture.json (reports kept)
```
`all` runs setup, plan, smoke, sustained. Reports (`smoke-*.json`, `sustained-*.json`) land in `$P05C_WORK`. Set `P05C_RECREATE=1` to rebuild an existing database.

## Recommendation
Run `sustained` with 5 then 10 children, 20 minutes each (about 45 minutes with start-up), 4 households, seed 5. Children play whole lessons through the UI with seeded think time (reading 8–20 s, answering 4–15 s) and every open, start, answer and advance is a real progress write. This is the only form that exercises writes; the Phase 05-B loop did not. Read `gate`, `realFailures`, `screenErrors`, `app.anonMiBMedianFirstHalf/SecondHalf` and `database.rowsWrittenPerProgressWrite`. Do not call the result production capacity: Docker on a Mac, a shared host, no TLS or proxy.

## Not verified
- Never run. First failures I expect to be: Mailpit port, the V1 child `level` value for MS/GS, the verification mail wording (the link is the first URL in the text body), a completed lesson's home button on replay (the load run would show `screenErrors`).
- The setup app runs on the host (macOS Node), the load run in the pinned Linux image: a build with native addons would work in only one.
- `ensureRoles` runs only if a role is missing; with mismatched passwords the connection as `teka_app` fails with a generic code.
- Wrapper executable bit not set; invoke with `bash`.
