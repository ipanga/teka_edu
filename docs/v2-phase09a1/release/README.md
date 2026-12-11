# Phase 09-A.2 RELEASE stream: gated pilot rehearsal (LOCAL ONLY)

Status: Claude Code RELEASE stream, 2026-12-11. Self-review only (not independent). Local test cluster, disposable
database `teka_test_p09a2_rh`, app on `localhost:4455`, synthetic Ed25519 test key. **Nothing touches production**; no
owner key, no push.

## What it proves

The TD-72 binding (`AUDIO-CORRECTION-RELEASE-PATH.md` §1b) on the exact frozen pilot candidate, through the REAL operator
CLI `scripts/operator/v2-release.ts publish --execute` (typed confirmation through a pseudo-terminal):

1. the freeze folder matches its `FREEZE.SHA256SUMS`; the gate runs on it;
2. canonical packages are assembled from each slot's intended document and the frozen audio (`tools/pilot-packages.ts`,
   re-hashed; validated by `loadPackage`);
3. refusals, nothing written: publish envelope without `audioGateSha256`, envelope naming another gate, a not-eligible
   lesson (when the freeze has one), an injected `REGENERATION_REQUIRED` file, a state that is not the gate's, a manifest
   sha mismatch and a tampered `SHA256SUMS` (gate tool), a tampered `FREEZE.SHA256SUMS`, a missing state (gate tool and
   operator), a missing gate;
4. publication of every eligible lesson, repeat = unchanged, switches on (signed);
5. Chromium + WebKit: household, invitation, PS + GS children, day 1 lessons open, every served audio and picture fetched
   and SHA-256-verified against URL digest and pinned ref, both lessons played to the end;
6. content-only correction (@2) of the target lesson; browsers: plan = @2, @1 still completed and openable, its media
   still served and verified; @2 played;
7. rollback to the target's replaced (pre-regeneration) audio refused (« eligible in the CURRENT gate »); rollback @3 =
   @1 content published; browsers again.

## Command (one per freeze)

```
cd /Users/Apple/.codex/worktrees/teka-v2-p09a-app/teka_edu
bash docs/v2-phase09a/tools/rig-app.sh build <abs new build dir>        # once per app commit (src unchanged since e8058ff7)
bash docs/v2-phase09a1/release/rehearse.sh <abs freeze dir> <abs new out dir> <abs build dir>
```

Receipt `<out>/exit` (`exit=0` = every step as expected), steps `<out>/steps.tsv` (expected, actual, PASS/FAIL), facts
`<out>/facts-*.json`, browser results `<out>/<engine>-<phase>-result.json`. `KEEP_DB=1` keeps the database.
Takes the heavy lock `phase09a1/locks/heavy`.

Version numbers in the rehearsal (@1, @2, @3) are the rehearsal's own (first release on an empty database).

## Production-path variant (09-A.2 TASK 2): `rehearse-builder.sh`

`rehearse.sh` publishes packages assembled by `tools/pilot-packages.ts` (lab only). `rehearse-builder.sh` publishes ONLY
packages built by the production builder (`cli.ts build-pilot`): first release of every audio-eligible lesson, builder
and operator refusals, the content-only correction built from a local commit object holding the revised document (never
on a branch) with a derived manifest and the gate re-run on it, the rollback built again from the approved @1 document
(refused under a CURRENT gate with the target's audio REGENERATION_REQUIRED, published under the real gate), and a
`gaps` browser phase: for each date with an excluded lesson, a household whose invitation is backdated so that its pilot
day is that date (Chromium + WebKit).

```
cd /Users/Apple/.codex/worktrees/teka-v2-p09a-app/teka_edu      # clean checkout: the builder refuses local changes
bash docs/v2-phase09a1/release/rehearse-builder.sh <abs freeze dir> <abs new out dir> <abs build dir>
```
