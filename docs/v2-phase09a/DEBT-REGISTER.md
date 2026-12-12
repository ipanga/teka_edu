# Phase 09-A: debt register

Carries forward `docs/v2-phase08.3/DEBT-REGISTER.md`; lists new items and changed statuses only.

| Id | Item | Status | Where |
|---|---|---|---|
| TD-44 | Risk-based sampling | Still a **proposal** for future ordinary narration only (simultaneous control, qualified reviewer). Not used for the pilot (complete listening). The evaluator now counts only decisions with recorded playback, per role | `docs/v2-phase08.3/RISK-BASED-AUDIO-ACCEPTANCE.md`, `AUDIO-CORRECTIONS-09A.md` |
| TD-52 | Legacy id@version collisions | The two blocked owner-accepted files are re-registered byte-identical: PS-0915-A1-INTRO@3 (bound), MS-0921-1-POS@4 (bound) / @5 (registered, owner choice) | `AUDIO-CORRECTIONS-09A.md` |
| TD-59 | Listening identity and playback evidence are client-side | Narrowed: playback gate (≥ 95 % in one pass while the card is current, not muted), e.repeat ignored, burst flag, one active tab, import provenance, schema-strict `played()`. **Limit:** an internally consistent hand-edited export cannot be detected in a browser; the owner's own export is the control | `PILOT-LISTENING.md` |
| TD-60 | Monitoring queries | SQL verified locally; PromQL names corrected to recorded `ovh_container_*`; LogQL / p95 and live labels need an owner read-only session; R50 not before 2026-12-12T15:40Z; `testMode` is a label, not a protection | `PRODUCTION-READINESS.md` row 8 |
| TD-61 | Corrected editions played in Chromium only | Pilot editions now played in Chromium, WebKit and Firefox 162 (local rig). Real devices still open (`CHECKLIST-APPAREILS.md`) | `PILOT-BROWSER-VERIFICATION.md` |
| TD-62 | **1,861 owner « accepter » decisions of 2026-12-10 without recorded playback** (held key + auto-advance on the 08.3 page) | Recorded as `unplayed_decision`, attributed and kept; never counted as heard anywhere (evaluator, adjudication, ledger, names, reconciliation, pilot manifest). The 08.3 page defect is superseded by the 09-A page | `PILOT-MANIFEST.md`, review #8 |
| TD-63 | 3 of the 37 08.3 adoptions had no recorded playback (NOV PS-1124-3-POS@3, P04 MS-0921-2-POS@3, NOV MS-1126-3-POS@3) | Moved back to listening (r6); lesson dispositions unchanged 223/78/17; outside the pilot | `AUDIO-CORRECTIONS-09A.md` |
| TD-64 | 8 pilot slots carry a documented 07-D.1 content defect with an unapproved corrected edition | Owner/educator decision; choosing the corrected editions adds 11 never-heard clips (0.16 h); 09-08 GS and 09-10 GS would need an edition combining r5 audio and the text fix | `PILOT-MANIFEST.md` |
| TD-65 | The pilot programme row is a manual production write | Wrapper `deploy/ovh/db/teka_pilot_programme.py` (dry run by default, migrator only, refuses while a switch is on) + steps [AUTH-PROGRAMME] / [AUTH-PROGRAMME-REMOVE]; no signed operator action yet | `FIRST-RELEASE-PROCEDURE.md` 13b |
| TD-66 | Closed programme state shows the generic « jeux non disponibles » notice, no start date | Owner UX point | `PILOT-ACCESS.md` |
| TD-67 | Day-3 media counter 0 in WebKit/Firefox on the rig (lesson completed); unsettled axe contrast pass; WebKit aborted-prefetch logs; Firefox CSP inline-style messages | Minor, not pilot-blocking; real-device run will show | `PILOT-BROWSER-VERIFICATION.md` |
| TD-68 | Preflight data check cannot see INSERT/UPDATE in retained V1 tables (by design under live traffic) | Documented; catalog/privilege/settings fingerprint is the hard stop line | `PRODUCTION-READINESS.md` |
| TD-69 | Docker labs use the substitute tools image (`teka-p06c-rh-tools`), pinned image absent | Carried from 08.3 (TD-50) | `PRODUCTION-READINESS.md` |
| TD-70 | Heavy-lock incidents on the shared machine (app stream removed the ops lock once; one later overlap) | No result affected (both runs passed); wrappers now remove only their own lock | `QA-QC.md` |
| TD-71 | `test_plusverify` needs numpy (venv / Docker only) | Unchanged, environment | `PRODUCTION-READINESS.md` |
| TD-72 | Audio gate not enforced inside the publication operator (`v2-release.ts`); procedure step only (FIRST-RELEASE-PROCEDURE §13) | **Resolved in code (09-A.2, RELEASE stream, commit e8058ff7)**: `v2-release.ts publish` requires `--audio-gate` + `--audio-state`; `release-lib.verifyAudioBinding` (exact per-lesson audio, eligible states only, state sha = gate, verdicts re-checked, corrections/rollbacks against the CURRENT gate); publish envelopes (rehearsal + production) must carry `audioGateSha256`; `publishPackage` / `publishProduction` fail closed without the binding; event reason records the gate digest. Tests: unit `release-audio-binding` 13/13, integration A7 + 46 others 47/47 (`phase09a1/release/int-r1`), selftest OK; gated rehearsal `docs/v2-phase09a1/release/rehearse.sh`. **Remains**: fresh-context review 09A2 read the binding and ran its 13 unit tests: no finding (`phase09a1/review/REVIEW-09A2.md`; an agent session, not a human); local gated rehearsals passed on freeze-final-3/5/6/7 (31–32 steps, 0 fail); the owner's envelope must add `audioGateSha256` (template `docs/v2-phase09a2/release/publish-envelope-production.TEMPLATE.json`, 09-A.2 TASK 2); **pilot-subset packages now come from the production builder** (`cli.ts build-pilot`, `scripts/v2/package-builder/pilot-release.ts`, 09-A.2 TASK 2: unit 10 + integration 3, builder-path rehearsal `docs/v2-phase09a1/release/rehearse-builder.sh`); the rehearsal assembler is for the lab only | `docs/v2-phase09a1/AUDIO-CORRECTION-RELEASE-PATH.md` §1b |
| TD-73 | Residual auto-acceptance risk: 130/515 injected single defects still auto-accepted (vowels, prosody, some liaisons); corrected after release via the corrections page | Accepted by owner directive (minor imperfections); measured | `docs/v2-phase09a1/AUDIO-ACCEPTANCE-POLICY.md` §5 |
| TD-74 | Review minors open: gate `--lessons` mode not bound to its source (m3); conflicting withdrawal applied in the corrections ledger (m4); pilot manifest drops unknown non-audio refs silently (m5); « never writes into content/ » not path-enforced (m9); inherited items keep the older text (N4); colon/letter rules over-route some generic instructions (N5, fails closed) | Open (09-A.1) | `phase09a1/review/FIXCHECK-09A1.md` |
| TD-75 | 12 December GS units need a human recording (planner refuses synthesis); 5 files failed critically on every regeneration attempt (BLOCKED) | Open (09-A.1) | `phase09a1/audio/regen/regen-state.json` |
| TD-76 | 1.2.1 delta after the fix check not re-checked by a fresh session (tests only) | **Superseded (09-A.2)**: policy 2.x had a fresh review + two fresh fix-checks (`phase09a1/review/REVIEW-09A2.md`, `FIXCHECK-09A2.md`, `FIXCHECK2-09A2.md`); the 2.3.0 delta (number words on the AUTO path, lexicon, gate minimum) is tests-only so far | `docs/v2-phase09a2/READINESS.md` |
| TD-77 | Name protection depends on the six approved names in `acceptance_state_09a1.py`; glides on other names or on a word tagged sensitive elsewhere in the file can be covered by the owner approval (0 real cases) | Open (09-A.2, fix-check 2 N3/NEW-4) | `phase09a1/review/FIXCHECK2-09A2.md` |
| TD-78 | `decide()` trusts the owner-record sha string it receives (only the builder hashes the file) | Open (09-A.2, minor) | `phase09a1/review/FIXCHECK2-09A2.md` |
| TD-79 | Activity-level exclusion is not possible without a content edit: eligibility is per lesson, so one failing recording withholds the whole lesson | Open (09-A.2) | `docs/v2-phase09a2/READINESS.md` |

## REVIEW-FINAL-09A2 (2026-12-11), follow-up

Review: `teka_edu-evidence/phase09a1/review/REVIEW-FINAL-09A2.md`. No BLOCKER. The final package audio was recomputed
independently: every file is eligible in the gate.

Fixed:
- **MAJOR-1:** the release floor is now policy 2.3 on every state, in the Python gate (8e65b080) and in the TS reader
  (d0ddbb8c). The TS reader also checks the pinned owner record.
- **MAJOR-2:** the counting page measures coverage from `audio.played` (16878dc3).
- **MINOR-8:** the counting page refuses a POST without a same origin.

Open:
- **TD-80 (MINOR-1):** the « un/une » article heuristic misses counting phrases such as « une seule », « un à un »,
  « qu'un », « chacun » and « l'un après l'autre ». About 5 Nov–Jan files are affected, none in the pilot package.
  Fix before Nov–Jan content ships.
- **TD-81 (MINOR-2/3):** insertion-only edits and findings without phone operations on a number escape the number
  rule. A transcriber-only substitution (« six » → « Messi ») stays cosmetic. No pilot case.
- **TD-82 (MINOR-4):** SHA256SUMS only guard against accidents. The only real control is the owner's signature on
  `audioGateSha256`.
- **TD-83 (MINOR-7):** a whole-month September build over the pilot ledger could supersede the pilot editions with
  older content. It is forbidden until it is reconciled.
- **TD-84 (MINOR-10):** editions already published are not re-checked against a newer gate.
- **TD-85 (09-B, essential before wider activation):** `teka_db_recovery.py` ROLES = (teka_app, teka_authz,
  teka_editor, teka_migrator) does not include `teka_preflight`. Every archive taken since AUTH-ROLE (2026-12-11 16:40Z)
  carries GRANTs to it, so a real recovery would stop at the first such GRANT, exactly as the drill did before 621eaff4+1.
  Fix it together with a fresh-context review of the broker. The drill tool is fixed and passes.
  **Resolved locally 2026-12-12 (Phase 10-A, branch `claude/v2-p10a-td85`; evidence `docs/v2-phase10a/TD-85.md`).**
  Actual failure mode (reproduced in the lab with the unchanged broker): `build-bundle` HOLD
  `hold_catalog_differs_from_reference` (the role's ACLs and settings are in the catalog digest; the broker never replays
  the archive's GRANTs). Fix: three fixed reference overlays (absent / base / base_v2) with the exact digest gate
  unchanged, a NOLOGIN password-less target role (`deploy/ovh/db/provision-teka-recovery-preflight-role.sql`), and live
  role / reach checks in prepare-target, adopt (before consumption), verify and both open checks. **Pending:** install the
  new broker file on the owner Mac / target procedure (no source-host install needed: fence and snapshot records are
  unchanged); a real-archive dry run (build-bundle on a production snapshot, owner Mac, offline) is not yet done.
