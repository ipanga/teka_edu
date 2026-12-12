# Phase 09-B: immediate controlled production release, household only (2026-12-11)

Owner directive 2026-12-11 « Phase 09-B: immediate controlled production release ». Teka Edu has no active users.
Scope: V2 for the owner's household only, at https://edu.tootiye.com. Public V2 stays off.

Targets: FIRST-RELEASE-PROCEDURE § Production targets. DB is `vps-34a67c11`, W is `vps-fd370808`. Never `teka-rdc-*`.

## 1. Facts verified on 2026-12-11 (read-only, evidence `teka_edu-evidence/phase09a2-prod/`)

**Database (`teka_production`)**
- Purpose `canonical_production`, owner `teka_migrator`.
- 24 migrations applied (head `0023_production_purpose`).
- PostgreSQL 17.11, no restart since 2026-12-10 06:44Z.

**Backups**
- `teka-db-snapshot.timer` is ALREADY running every 15 min, with `TEKA_SNAPSHOT_OK` receipts. They are encrypted
  (age), go to the existing bucket under `postgresql/teka_production/snap15/`, and are retained 2 days.
- The nightly `ovh-db-backup.sh` has `POSTGRES_DATABASES=()`, so Teka is NOT in the nightly.

**AUTH-ROLE**
- Executed. The password is set (`rolpassword` not null).
- The owner's connection test is unproven, because `log_connections=off`; no auth failure was logged.

**Other services**
- V1 answers 200.
- MariaDB (FootRDC, ActuRDC, SportRDC) runs in Docker and was untouched.

**Counting decision**
- The owner recorded « correct » for both reference files after a full play (ledger `counting/decisions.jsonl`, 17:03Z).
- Policy 2.4 and freeze-final-12 are in progress.

## 2. Gate classification for a household-only private pilot

| Gate | Class | Reason / treatment |
|---|---|---|
| AUTH-ROLE completion (password + connection test) | before deployment | Needed by every read-only check |
| AUTH-RO-1 (state of W, preflight GO, backups) | before deployment | Facts for P1 `replaces`, the GO check and free space |
| Real restore drill from a real Teka archive (R49, AUTH-DRILL) | before deployment (before the migration) | The migration is forward-only. A snap15 archive exists now |
| AUTH-GH (push + `quality` + `release-candidate`) | before deployment | The only build route for signed images (same as V1) |
| AUTH-P1 + AUTH-SIGN (owner key, MAC) | before deployment | Signature control: never delegated |
| AUTH-TOOL, AUTH-SNAP, AUTH-LOAD, AUTH-RO-2, AUTH-MIGRATE, AUTH-GRANT, AUTH-RO-3, AUTH-DEPLOY, AUTH-RO-4 | before deployment | The deployment chain itself, each step with stop lines |
| AUTH-BACKUP-SNAP | done | Already installed and running; RO-1 confirms the units |
| AUTH-SMOKE (owner plays a V1 day) | deferrable | No active V1 users; RO-4 covers health |
| AUTH-PUBLISH (calendar + pilot package, signed envelopes), AUTH-RO-5 | before activation | Content must exist |
| AUTH-PROGRAMME + AUTH-RO-6 | before activation | Maps pilot days to lesson dates |
| AUTH-S1-INVITE, AUTH-S1-OVERLAY, AUTH-S1-READONLY → AUTH-S1-ON | activation | `read-only` then `on` can follow within minutes once the owner sees the pilot |
| Audio gate (policy 2.3/2.4, automated) | before activation | Met for each published lesson by construction (builder + operator) |
| Educator validation of the pilot lessons | before wider activation | Owner decision: the owner's own household uses them as the parent-supervised first test. « fruits » (09-02 MS) stays pending |
| Rights (original Oka art, local TTS voice) | before wider activation | Owner decision for private family use; to be closed before inviting another household |
| Supervised device check | at activation | The owner's own session in Brave/Chromium is the first device check |
| R50 14-day capture + R51 capacity decision | before wider activation (**exception for stage 1**, §3) | |
| AUTH-BACKUP-a (Teka in nightly) | before wider activation (recommended soon) | snap15 already covers Teka with 2-day retention |
| AUTH-BACKUP-c (V2 media off-site) | before wider activation | The pilot media are reproducible: package + derived root kept on MAC with sha256 |
| TD-80..84, Firefox, Sept–Jan corrections | deferrable | Continue after release |

## 3. R50/R51 exception for stage 1 (PROPOSED: needs the owner's sentence)

R50 requires 14 days of shared-host monitoring (not before 2026-12-12T15:40Z), and R51 is the capacity decision
derived from it. Both are internal release-policy gates meant to protect FootRDC from a V2 load increase.

**Proposal.**
- For stage 1 only (the owner's household, ≤ 1 household, ≤ 4 child profiles), R50/R51 are replaced by:
  - a point-in-time capacity check during AUTH-RO-1 and AUTH-RO-4 (W/DB free memory, load, Teka container limits
    unchanged at 512 MiB);
  - post-activation stop lines: any FootRDC/ActuRDC/SportRDC non-200, W available memory < 15 %, an `oom_kill`, or DB
    load sustained > 2 → `switches --state off` and `v2-disable`, without a new authorization.
- R50/R51 stay mandatory before stage 2 (any second household). Nothing is marked completed. The R50 capture is still
  taken when the window opens.

**Owner sentence:** « J'approuve l'exception R50/R51 pour l'étape 1 (mon foyer uniquement) : contrôle de capacité
ponctuel et lignes d'arrêt après activation ; R50/R51 restent obligatoires avant tout autre foyer. »

## 4. Authorization batches

- **Batch 1 (now).**
  - Owner Terminal: `.pgpass` for `teka_preflight` on DB, plus a connection test.
  - AUTH-RO-1 (read-only).
  - AUTH-DRILL (the owner decrypts on MAC).
  - AUTH-GH for commit `<sha>`.
  - The R50 exception (§3).
- **Batch 2 (after batch 1, values filled in).**
  - AUTH-P1 + AUTH-SIGN (owner, MAC).
  - AUTH-TOOL → AUTH-SNAP → AUTH-LOAD → AUTH-RO-2 + AUTH-MIGRATE → AUTH-GRANT → AUTH-RO-3 → AUTH-DEPLOY → AUTH-RO-4.
  - Each step stops on its stop line and reports before the next.
- **Batch 3.**
  - AUTH-PUBLISH (owner-signed envelopes, filled in by Claude).
  - AUTH-RO-5.
  - AUTH-PROGRAMME + AUTH-RO-6.
  - AUTH-S1-INVITE + AUTH-S1-OVERLAY + AUTH-S1-READONLY, then AUTH-S1-ON.

## 5. Counting decision applied (2026-12-11, policy 2.4.0, freeze-final-12, commit 84f59cce)

**Owner evidence.** The two reference files are now HUMAN_ACCEPTED on the owner's evidence (ledger sha pinned).

**Narrow rule OWNER_COUNTING_VOICE.**
- Covers « un » (counting forms only) and « deux », for the same piper siwis voice at lengthScale 1.1, with canonical
  requests.
- Covers only the confusion classes un → ɑ̃ / a / ɔ / deleted, and deux → ə.
- Does not apply when the transcriber reports a different number.
- TD-80 phrases are now number contexts.

**Results.**
- Pilot: still 24/27. The same 24 lessons with byte-identical audio as freeze-final-11, so the pilot package
  `e164344b…` (gate freeze-final-11) stays the release package.
- The 3 excluded lessons stay excluded:
  - article « un » in the same text;
  - other lengthScale renders;
  - `{ipa}` overrides;
  - one TD-80 regeneration.
- Sept–Jan: 162 → 177 eligible lessons; 26 lessons are still blocked only by numbers.
- Open owner choice: accept every lengthScale of this voice checkpoint (+20 files, Sept–Jan 185; the pilot is unchanged).

## 6. Counting rule extended to other lengthScales (policy 2.5.0, freeze-final-13, aa4fd667)

- **Owner approval:** 2026-12-11. The extension applies only with a per-file automated acoustic confirmation.
- **Confirmation rule:** each « un »/« deux » occurrence must be aligned to a whisper token heard as exactly that word,
  with word probability ≥ 0.80. The coordinator accepted 0.80: it can only reduce coverage.
- **Results:**
  - Sept–Jan: 177 → 178 eligible lessons, +8 files.
  - Pilot: unchanged (same 24 lessons, byte-identical audio). The package `e164344b…` stays.
