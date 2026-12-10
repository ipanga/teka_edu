# Phase 08.2: debt register

Carries forward the Phase 07-D.1 and Phase 08 registers. Only new or changed items are listed here.

| Id | Item | Status | Where |
|---|---|---|---|
| TD-42 | The voice model (siwis) adds a spurious [s] after final /y/ in « plus », both phrase-final and mid-phrase. This is stochastic and context-dependent | Mitigated: plyː on regenerated items only (planner option, off by default). A global rule change would touch 125 stored items (1 in 07-D), so it is deferred until the owner hears the pairs | `AUDIO-CORRECTION-REPORT.md` |
| TD-43 | [plyz] (and [z] vs [s] voicing in general) is not acoustically separable by the verifier (1/15) | Liaison stays human-routed. A [plyz] realised where [plys] is expected passes as [plys] outside vowel contexts (documented residual risk) | `CALIBRATION-RESULTS.md` §10 |
| TD-44 | Automated listening reduction is 0.4 % measured. The 90–95 % target depends on an owner-approved sampling plan whose per-stratum defect rates are unknown | Proposal written; nothing applied | `MANUAL-REVIEW-REDUCTION.md` |
| TD-45 | Numbers, obligatory/forbidden liaisons, glides, tous/fils/sens/est have no validated acoustic verifier. The final-[s]/[z] probe is promising (held-out 17/21) but n is small and labels are synthetic | Human-routed | `CALIBRATION-RESULTS.md` |
| TD-46 | Recurring character names (Oka, Sara, Nino, Malia…) have no approved reference pronunciation, so 665 items stay « human form » | Owner decision: dictionary entries would move 433 items to sampling | `MANUAL-REVIEW-REDUCTION.md` §5 |
| TD-47 | Prosody presets PS/MS/GS exist, but none was shown to be objectively better | Not applied; 12 owner samples | `config/prosody-presets.json` |
| TD-48 | Three 07-B probe scripts (`seed_probe.py`, `piper_capabilities.py`, `experiments.py`) send phoneme IDs without the assertion | Diagnostics only; never used for lesson rendering | `tools/audio-prep/probe/` |
| TD-49 | The recovery broker switches every V2 runtime toggle off after a restore. This is a design choice pending owner confirmation | Implemented and tested in the lab; the owner confirms | `deploy/ovh/backup/RECOVERY_RUNBOOK.md` §7a |
| TD-50 | The LOST-SOURCE and total-loss recovery labs have not run on the V2 tree. The lost-source pinned node image is not present locally | Unit tests and pinned plan hash only | `RELEASE-READINESS.md` |
| TD-51 | R45 was rehearsed with a faked GitHub compare API and web host; it is not installed | Owner authorization for installation and key use | `deploy/ovh/RUNBOOK.md` §6b |
| TD-52 | Legacy 110 id@version collisions (two byte sets under one ref) from 08.1 correction loops | New loop allocates unique versions; legacy refs raise AmbiguousRef on resolve | `teka_audio/versions.py` |
| TD-53 | The listening pace (51 s/decision) comes from one owner session of 55 decisions | Re-measure on the next session | `MANUAL-REVIEW-REDUCTION.md` |
| TD-54 | The Académie française site was not reachable; the « plus » policy cites OQLF and TLFi only | Recorded | `PLUS-INVENTORY.md` |
