# Phase 09-A.2: final owner acceptance and production priority — readiness

Owner directive: 2026-12-11, « final owner acceptance directive and immediate production priority ». It is condensed in
`teka_edu-evidence/phase09a1/ORDER-09A2.md`. The decision record is `docs/v2-phase09a2/OWNER-GENERAL-APPROVAL-2026-12-11.json`,
sha256 `ee9395f9…181b`.

**Technical verdict (Claude Code):** PASS WITH BLOCKERS for the phase work.

- Production: **NO-GO until each specific owner authorization.**
- Next authorization: **AUTH-ROLE** (`docs/v2-phase09a1/AUTHORIZATIONS.md`).
- Nothing was deployed, published, migrated or pushed, and no production system was read.

## Audio acceptance

The audio acceptance policy is now `teka-audio-acceptance/2.3.0`. Section 0 of `docs/v2-phase09a1/AUDIO-ACCEPTANCE-POLICY.md` describes it.

**The owner's general approval:**

- Files it covers get the state `OWNER_POLICY_ACCEPTED`. This is a policy decision. It is never recorded as a listening event, a human slot or educational approval.
- It covers only uncorroborated recognition disagreements on ordinary words that persisted after bounded regeneration.
- It also covers inconclusive warnings and critical content, when their automated evidence is clean.
- It never covers:
  - confirmed or corroborated word errors;
  - number and quantity words;
  - « plus », liaisons and homographs;
  - names and sensitive words;
  - assessment sounds automation cannot judge;
  - isolated sound tracks;
  - human doubts or refusals;
  - missing evidence;
  - open reports;
  - integrity failures.
- **Numbers, version 2.3:** an identity-changing phone edit on a counted cardinal is a defect even on the automatic path, for example « deux » [də] or « un » [ɑ̃] or a deleted « un ».

**Reviews (fresh-context agent sessions, not human reviews):**

| Review | Result | File |
|---|---|---|
| Policy 2.0 and the TD-72 binding | 2 BLOCKER and 2 MAJOR in the policy, fixed in 2.1; no finding in the binding | `phase09a1/review/REVIEW-09A2.md` |
| Fix-check 1 | 1 BLOCKER and 1 MAJOR, fixed in 2.2 | `FIXCHECK-09A2.md` |
| Fix-check 2 | Owner-approval path clean (5 real-data counts all 0); 1 MAJOR on the automatic path, fixed in 2.3 | `FIXCHECK2-09A2.md` |

The 2.3 delta is covered by tests only (TD-76 note). Tests: autoaccept 55, audio-qa 199, audio-prep 214 in the container, release-candidate 43.

## Corrections (no listening by any agent)

| Task | What it did | Result |
|---|---|---|
| TASK 3 | Re-used correct regeneration attempts (re-rendered byte-identical) and targeted corrections | 142 of 228 cleared |
| TASK 3 version fix | TASK 2 had given the same id@version to different bytes (725 refs, 157 of them shipped) | Every shipped row renumbered, `audio/task3/versions.jsonl`; 0 refs now name two files |
| TASK 4 | 6 pilot files | 3 of 6 cleared |
| TASK 5, pilot | Number words | 2 of 10 cleared |
| TASK 5, Sept–Jan | Number words | Running |

Every attempt is in the correction register for its task.

**Pilot text change, for the educator:** in 2026-09-02 MS, the retry wording « les mangues » became « les fruits ». See `pilot-edition-r2/TEXT-CHANGES.md`. That lesson is isolated for other reasons in any case.

## Freeze `teka_edu-evidence/phase09a1/freeze-final-10/`

**Pilot (2026-09-01…11 PS/MS/GS): 24 of 27 lessons are audio-eligible.**

- Audio gate: `audio-gate-pilot.json`.
- Pilot documents: `docs/v2-phase09a2/pilot-edition-r2…r4`.

Three lessons are isolated:

- 2026-09-02 MS
- 2026-09-09 GS
- 2026-09-09 PS

They are held back by 8 counting lines. In all 24 corrected attempts:

- the requested phonemes were correct ([œ̃], [dø]);
- the phone recogniser still heard « un » as [a/ɔ/ɑ̃] and « deux » as [ə];
- the transcriber sometimes heard « un, deux » exactly.

Automation cannot tell whether this voice really says counted « un » and « deux » wrongly, or whether the recogniser misreads this voice. This is an essential human-only question; see the French report.

**Sept–Jan:** the state predates TASK 5 Sept–Jan, so the numbers below will change.

- 152 of 318 lessons are eligible.
- 85 have exceptions to resolve.
- 65 need regeneration or are blocked, mostly number words under 2.3.
- 16 lessons are missing assets.

Every exception carries its reason, expected form, evidence and proposed correction (`exceptions-final.jsonl` in the earlier freezes, regenerated after TASK 5).

## TD-72: audio gate inside the signed publication

TD-72 is resolved in code (commit `e8058ff7`, merged).

- `v2-release.ts publish` requires `--audio-gate` and `--audio-state`.
- The publish envelope must carry `audioGateSha256`.
- Each lesson's audio must exactly match the gate list, and its states must be eligible in the CURRENT state.
- Corrections and rollbacks are checked against the current gate.
- Everything is checked before any database access.

Local gated rehearsal, `docs/v2-phase09a1/release/rehearse.sh`, on the test cluster with the synthetic key only:

- refusal tests passed;
- eligible lessons published; isolated lessons refused with `audio_not_eligible`;
- the refusals wrote nothing;
- Chromium and WebKit played day 1, before and after a content-only correction and a rollback;
- the completed history was preserved.

Runs: freeze-final-3, -5, -6 and -7 passed with 31–32 steps and 0 failures; the freeze-final-10 run is in `release/rh-final10-r1`.

**Owner signing change:** publish envelopes must now include `"audioGateSha256"`, so earlier publish envelopes must be re-signed.

## Not done or open

- Production operations: **none**.
  - The next authorization is AUTH-ROLE.
  - The R50 export session is possible only from 2026-12-12T15:40Z.
  - R51 needs actual R50 evidence.
- TD-77 to TD-79: name list, owner-record sha trust, lesson-level (not activity-level) eligibility.
- Human gates are not closed by any agent: educator, French listening, rights, supervised child and device tests, owner acceptance.
- February 2027 is not started.

## Update after the tag: TASK 5 Sept–Jan finished (freeze-final-11)

- TASK 5 tried 237 attempts; 26 of 98 files cleared (pilot 2 of 10, Sept–Jan 24 of 88). The other 72 are exceptions,
  almost all counted « deux » and « un ».
- Across all attempts on those exceptions, the phone recogniser heard:
  - « deux » as [ə], 198 times;
  - « un » as [ɔ] 47 times, [a] 44 times and [ɑ̃] 19 times, and deleted it 6 times.
- The requested phonemes were correct every time, and the transcriber often heard the number right. The disagreement
  is systematic for this voice: only a person can tell whether the voice or the recogniser is wrong.
- Pilot: 24 of 27, unchanged. **Sept–Jan: 162 of 318 eligible.**
  - 133 lessons have exceptions to resolve; for **42 of them the only blockers are counted numbers**, which the owner's
    counting-voice decision settles.
  - 7 lessons need regeneration or are blocked.
  - 16 lessons are missing assets.
- Evidence: `teka_edu-evidence/phase09a1/freeze-final-11/` (FREEZE.SHA256SUMS `745f4380…`) and `audio/task5/`.

## Final release candidate (2026-12-11): tag `v2-phase09a2-final-candidate`

- Integration commit 6ef37880, app builder bd220d6a. Audio policy 2.3.0, freeze-final-11.
- Pilot package: `teka_edu-evidence/phase09a1/release/pilot-package-bd220d6a/`
  - 24 editions and 443 assets. The excluded lessons are 2026-09-02-MS, 2026-09-09-GS and 2026-09-09-PS.

  | Digest | sha256 |
  |---|---|
  | packageSha256 | e164344b8049997292addb316d56b872ad4333a5e2ad2588fc9cea89ec5791a1 |
  | mediaManifestSha256 | 758206a9e8495afb3c141ad42d12e64024f5da1b64f58598a0f4ad3cf69fc8c4 |
  | releaseManifestSha256 | a843972fce41ec97f5080d60e55c63be5201742bda358b8b234473429720a829 |
  | audioGateSha256 | 5410343c0b24bf9af290fb3fc6e5235b9c0dc01b6a155b4fcf1fddd764d73ff5 |
  | acceptanceStateSha256 | 01290627f4ffd16b931ba26ad63a4bd90ed49a28833259f89cff2efeae03017e |
- Fresh-context review: REVIEW-FINAL-09A2 found 0 BLOCKER. MAJOR-1 and MAJOR-2 and MINORs 4, 5, 8 and 9 are fixed;
  TD-80 to TD-84 stay open.
- Verification:
  - Builder rehearsal rb-ff11-t3-r1: exit 0, 55 of 55 steps, Chromium and WebKit.
  - Integration: 29 of 29.
  - Python: gate 44, audio-qa 204.
  - Unit: 1887 of 1889. The 2 failures predate this work, are unrelated and are documented.
- Production: none performed. AUTH-ROLE is authorized but waiting for the owner's SSH session (the key is unlocked by
  the macOS keychain).
