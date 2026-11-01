# Phase 3E — Operator commands (local only)

Every command runs in the isolated E tools container with the fixed explicit prefix (never another project, file or service). Type
each command in FULL, on one line (it works as-is in zsh and bash; do not store the prefix in a shell variable: zsh does not
word-split an unquoted `$VAR`, so a variable holding the whole prefix fails):

```
docker compose -p teka-edu-phase3e --env-file .env.phase3e -f compose.yaml -f compose.phase3e.yaml --profile tools run --rm tools <command>
```

If a shortcut is wanted in an interactive zsh session, a function keeps the words intact:

```
e3() { docker compose -p teka-edu-phase3e --env-file .env.phase3e -f compose.yaml -f compose.phase3e.yaml "$@"; }
e3 --profile tools run --rm tools <command>
```

`.env.phase3e` exists (0600, git-ignored); it is reused, never regenerated, and its values are never printed. **State 2026-10-30
(Native06b):** migration 0022 is applied and frozen; the seal library behind `operator:seal-purpose` sealed the retained Root QA
database and each rehearsal E2E database `canonical_rehearsal` (dry run, then execute, then idempotent re-check), and the rehearsal
E2E ran (`npm run test:e2e:rehearsal`). `operator:prepare-rehearsal-db`, `operator:provision-editorial` for a real person and the
rehearsal app have NOT been run; each needs Root's explicit runtime authorisation. **Update (Native07, Root gate 07):** the labelled
rehearsal database `teka_e2e_editorial_rehearsal` was prepared with the same guarded library steps as `operator:prepare-rehearsal-db`
but without its `ensureRoles` call (the gate forbids editing roles; that call re-issues ALTER ROLE … PASSWORD), so the command itself
was still not run; the rehearsal app was built (`--profile rehearsal build rehearsal-app`) and started with the command below plus
`--no-build`, and is running on 127.0.0.1:3007 with fictional `.test`
accounts only. `operator:provision-editorial` has still never been run for a real person. **Update (Native08, Root gate Native08):**
the isolated local `teka_dev` was created on the E cluster, EMPTY, and sealed `canonical_local` by a private Root-authorised helper
calling the reviewed libraries behind these commands (`ensureDatabase`, `runMigrations`, `importCurriculum`, `sealDatabasePurpose`;
dry run → execute → idempotent re-check), WITHOUT `ensureRoles`, `db:bootstrap` or the migrate service. The interactive
`operator:seal-purpose -- --purpose canonical_local --execute` command was NOT run (no terminal was simulated; its TTY + typed-name
guard is unchanged); `teka_dev` is now sealed, so that command would only report `already_sealed`. Nothing else was provisioned.

| Purpose | `<command>` (inside the tools container) | Notes |
|---|---|---|
| Seal a fresh database (dry run) | `npm run operator:seal-purpose -- --purpose canonical_rehearsal` | prints the database, the current class, `eligibleNow` and the name of every failing precondition of the SQL seal guard as observed NOW (sealed curriculum, staff guard singleton, every table that must be empty); a dry run reserves nothing; changes nothing |
| Seal (permanent) | `npm run operator:seal-purpose -- --purpose canonical_rehearsal --execute` | inserts ONLY (id, purpose); refused unless fresh and the name is strictly disposable; canonical_local additionally needs an interactive terminal and the database name typed. An existing seal is reported only if the class SQL computes now is that purpose; a present seal that reads closed (copied / restored elsewhere) is refused, never repaired |
| Prepare the labelled rehearsal database | `npm run operator:prepare-rehearsal-db -- --execute` | creates `teka_e2e_editorial_rehearsal` if missing, migrates, imports the curriculum, seals canonical_rehearsal; dry run without `--execute` |
| Grant an editorial role | `npm run operator:provision-editorial -- --role editorial_owner --reason "<raison>" --operator "<opérateur>" [--execute]` | interactive terminal only; the address is typed MASKED, re-typed masked, then the participation statement; Ctrl+C cancels; see `OWNER_ACCESS_PROCEDURE.md` |
| Run the rehearsal E2E | `npm run test:e2e:rehearsal` | own disposable database sealed before any account, server on 3102, own reports |

Starting the rehearsal app (outside the tools container, needs the prepared database and Root's gate):

```
docker compose -p teka-edu-phase3e --env-file .env.phase3e -f compose.yaml -f compose.phase3e.yaml --profile rehearsal up -d rehearsal-app
```

Every failure of the three operator commands prints ONE line: an allow-listed refusal code with a fixed explanation, or
`unexpected_error` (plus at most a 5-character SQLSTATE). An error's own message, cause, detail, stack, query, parameters or URL is
never printed (it can contain the typed address or connection data).

**Host names and cookies.** The canonical app is always opened as `http://localhost:3006` and the rehearsal app as
`http://127.0.0.1:3007`. Both use the same fixed `teka3e` cookie names; cookies are host-only and keyed by host name, not port, so
these two different host names never share a cookie. Do not open either app under the other host name.

The canonical local enablement (sealing `teka_dev` canonical_local on a fresh, empty database and starting the canonical app with
`TEKA_EDITORIAL_FEATURE=canonical_local` and `TEKA_EDITORIAL_CANONICAL_CONFIRM=local-canonical-teka_dev`) is a separate operator step,
authorised only after the disposable rehearsal suites pass under reviewed source. It is a still-required later Phase 3E step (the
EMPTY canonical preparation), not out of phase. It is not defined in `compose.phase3e.yaml`.

*Update 2026-10-30 (Native08):* the seal part is done (above). The app part is defined ONLY in the third override
`compose.phase3e.canonical.yaml` (AUTHORED, NOT STARTED; its start needs Root's separate activation gate). When Root authorises it,
the full commands, each on one line, name the project, the env file and ALL THREE files (never a partial prefix, never the two-file
model, whose app stays OFF):

```
docker compose -p teka-edu-phase3e --env-file .env.phase3e -f compose.yaml -f compose.phase3e.yaml -f compose.phase3e.canonical.yaml --profile app build app
docker compose -p teka-edu-phase3e --env-file .env.phase3e -f compose.yaml -f compose.phase3e.yaml -f compose.phase3e.canonical.yaml --profile app up -d --no-build --no-deps app
```

Always name the `app` service: an `up` without a service name also starts the unprofiled one-shot `migrate` service, whose
`db:bootstrap` re-asserts the role passwords (in every model, as before). The override itself makes `app` depend on the running
db and Mailpit only. Open the canonical app only as `http://localhost:3006`. This is local only: there is no production TEKA_ENV.

*Update 2026-10-30 (Native09, Root gate Native09): the canonical app was ACTUALLY built and started with exactly these two
commands* (`--no-deps`: db and Mailpit were already running and were not recreated). Image `teka-edu-phase3e-app` `9bc2343f…`
built from the dirty working tree on `5522075` (A, local) + the unstaged B / C / D + the Native09 notice correction (not a
commit-only image); container `6343cf1b…` running and healthy on 127.0.0.1:3006 only, read-only root, tmpfs `/tmp`, cap_drop ALL,
no-new-privileges, user `node`, restart unless-stopped. Only anonymous GETs were made (sign-in page, public / legal pages, the
redirect of `/pedagogie`, the 401 of the editorial API); `teka_dev` stayed EMPTY with an identical fingerprint. It stays RUNNING
for the owner's own steps (`OWNER_ACCESS_PROCEDURE.md` §2, PENDING HUMAN PARTICIPATION). To stop it later (only on a reviewed
decision): the same three-file prefix with `--profile app stop app`. It enables local preparation only, never production or
actual monthly authoring.

*Update 2026-10-31 (Native09r / Native09s / Native10; status only, no command changed):* after an overnight Docker stop (cause
unestablished) the canonical app, db and Mailpit came back in the same containers under their own restart policy; the E tools image
and its two cache volumes were rebuilt fresh from the exact lock (image `883446f…`), so the tools container is available again (Native09s ran only its read-only checks through it);
the rehearsal app was restarted in its same container. The commands are committed in `2e54e736b8eda29ac9abf211839b85a51e8487eb`, whose
exact CI succeeded (run 41173792144). `operator:provision-editorial` has still never been run for a real person.
