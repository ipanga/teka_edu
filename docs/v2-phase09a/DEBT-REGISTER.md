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
