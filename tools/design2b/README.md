# tools/design2b: Phase 2B prototype tooling (local, standard library + existing runtime)

Nothing here is installed or downloaded. The browser scripts use the Playwright package bundled in the Codex runtime and the local Google Chrome, located by `../design/lib/browser.mjs` (unchanged). Run everything from the repository root.

| Script | What it does | Writes |
|---|---|---|
| `serve.py` | Local-only static server for `prototypes/` (so `/phase2b/` and the historical `/phase2/` both resolve). Binds 127.0.0.1; refuses dot-paths, encoded traversal and directory listings; `Cache-Control: no-store`; **stops itself** after `--expires-in` seconds; optional `--pidfile`, `--metadata` | the pid/metadata files you name |
| `qa.mjs` | Claude self-QA: 18 views × 4 fixed viewports (viewport-only, DPR 1, per-image metadata), separate full-page frames, state captures, audits (overflow, h1/main, lang, names, alt, rendered contrast, 24 px targets, bounds, prototype strip, console) and interactive flow checks, including an actual CSV download saved under its suggested name | `docs/design/evidence/phase2b/self/{screens,screens-full,states,downloads,qa-results.json}` (recreated on each run) |
| `model_check.mjs` | Consistency checks of the reference model `prototypes/phase2b/shared/model.js` against the fictional fixtures (authorisation, invitations, step-up assurance, statistics and corrections, day binding, idempotency, joint aggregate release and audit gate, CSV). **Not** a backend or security test | `docs/design/evidence/phase2b/self/model-check.json` |
| `phase2_regression.mjs` | Adapted copy of `tools/design/qa.mjs` (which stays unchanged): the same 90 Phase 2 checks against the unchanged `/phase2/` build | **only** `docs/design/evidence/phase2b/self/phase2-regression/` (guarded); never `docs/design/evidence/self/` |

```sh
python3 tools/design2b/serve.py --port 8766 --expires-in 7200 &
node tools/design2b/model_check.mjs
node tools/design2b/qa.mjs                 # --base http://127.0.0.1:8766/phase2b/  or  --self-serve (in-process loopback server for the run only)
node tools/design2b/phase2_regression.mjs  # --base http://127.0.0.1:8766/phase2/
```
