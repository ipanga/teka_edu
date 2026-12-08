# Fresh-context reviews of the Phase 07-C streams (AI reviews, 2026-12-08)

Three read-only Claude reviewer sessions, fresh context, on the merged branch at 13e17d5. They ran nothing. AI
reviews are not human approval and not independent of the model that wrote the code.

## 0029 security (staff revocation, restricted audit, pilot step-up, edition_resumable hardening)
No BLOCKER, no MAJOR. Merge fidelity checked (security sources byte-identical to the stream branch).
| # | Finding | Disposition |
|---|---|---|
| M1 | Audit filter offset > ±15:59 parsed by JS, refused by PostgreSQL (22009) → 500 | **Fixed**: offset limited in the filter regex; any 22xxx cast error → 400; unit test |
| M2 | Denied audit/staff-grant reads each write an audit row, unbounded | **Fixed**: per-adult read rate limit (120 / 10 min) on both GET routes |
| N1 | Step-up trigger bypass is role-based (`current_user <> 'teka_app'`) | Recorded invariant: no future definer reachable by teka_app may insert published/withdrawn events |
| N2 | Step-up proofs are not bound to an action (as V1) | Owner decision (guide) |
| N3 | After rollback-0029, pilot publication needs no step-up | Stated in the rollback header |
| N4 | Self-revocation ends the current session | Intended; UI handles it |

## 0030 Superadmin console
No BLOCKER, no MAJOR.
| # | Finding | Disposition |
|---|---|---|
| 1 | Transaction-setting guard settable by the migrator role itself | **Documented** (README: the boundary is EXECUTE for teka_migrator only; not a new escalation) |
| 2 | rollback-0030.sql had no guards and no rehearsal | **Fixed**: migrator-only, exactly-at-0030, journal hash, no outside dependants; integration rehearsal (refusals, exact 0029 catalog, 0029 down accepted after it, clean re-apply) |
| 3 | Impossible history cursor date (02-30) → 500 | **Fixed**: `validHistoryAt` (calendar, hour, offset); unit test |
| 4 | API `/backups` skipped the SQL session check | **Fixed**: `adminSessionOk` first, as the page |
| 5 | `/api/v1/admin/security/*` gated by the V2 foundation flag, not the console flag | Recorded: both flags are fixture-only and refused in production; split documented |
| 6 | Refused console writes are not audited (rollback) | Owner decision (guide) |
| 7 | Review POST not bound to the actor | **Fixed**: actor header sent by the form and checked (same rule as revocation) |

## Content (decision 6, baseline edition 2) and ops (off-site, systemd, rehearsal)
No BLOCKER; 2 MAJOR.
| # | Finding | Disposition |
|---|---|---|
| MAJOR-1 | A September build without `--baseline-edition 2` could emit @3 with edition-1 content after edition 2 is recorded | Fixed in branch `claude/v2-p07c-builder-fix` (see its report) |
| MAJOR-2 | Off-site job: 3 aws processes per file per day → reaches the 6 h unit timeout as the repository grows; snapshot pushed last | Fixed in branch `claude/v2-p07c-ops-fix` (see its report) |
| MINOR-1 | Replay resend answered history including earlier-class runs | **Fixed** (`sessionOf(..., ws.route.enrollmentId)`) |
| MINOR-2..4 | Credentials profile mismatch; `pull` accepts objects without digest; COMPLIANCE lock never checked | Fixed in `claude/v2-p07c-ops-fix` |
| MINOR-5 | The 0028 rehearsal evidence does not cover the 0030 head | Debt: rerun the production-shaped rehearsal on the final head with the 0030→0029→0028 down chain before any release decision |
| NOTE | Daily view shows no `doneEarlier` marker (only a fresh run) | Owner decision 6 as written; confirm in the guide |

## Second fresh review: the review-fix branch (`git diff 5f2f274 claude/v2-p07c-fixes`)
One read-only reviewer session (AI; ran the off-site unit tests only). No BLOCKER; builder MAJOR-1 fix confirmed fail-closed.
| # | Finding | Disposition |
|---|---|---|
| M-1 | Off-site: bytes replaced with size and digest metadata kept are never detected (check compares size + metadata only) | Fixed in `claude/v2-p07c-ops-fix` (VersionId/ETag in the ledger, compared by check; pull by version); see its report |
| m-1 | Off-site: a failed object-lock read-back clears itself on the next run | Fixed in `claude/v2-p07c-ops-fix` |
| m-2 | rollback-0030 dependency guard saw functions only | **Fixed**: every dependent class (schema of triggers/policies/rules/defaults/constraints via their table; unresolved = refused); negative integration test (an outside view blocks the rollback) |
| m-3 | History cursor seconds > 59 → 500 | **Fixed** (seconds ≤ 59; unit test) |
| m-4 | Every 22xxx mapped to 400 on all security routes | **Fixed**: only 22007/22008/22009, only on the audit route |
| m-5 | Builder: an ordinary build without `--ledger` re-emits baselines at @1 with edition-1 content | Fixed in `claude/v2-p07c-builder-fix` (`ledger_required`) |
| NOTE | Media-history step 4 lost the "v5-only store gives no audio" check (the closed run is no longer offered, 0028 TD-3) | Accepted; history-path media coverage remains in steps 4–5 |

## Third and fourth fresh reviews (off-site tool, builder)
Third (on 20be153): no BLOCKER; 2 MAJOR in the off-site adoption path, reproduced on the stand-in (a short provider
lock accepted on the next run; a replaced version adopted into the ledger) — **fixed** in e1bc175 (pending ledger
lines with the requested retain-until; adoption requires ETag = local MD5 and the requested lock; one HEAD;
re-upload of a missing object is a failure; pull by recorded VersionId over every ledger name; `remote_not_in_ledger`;
weekly rehash rotation); builder m-4 (wrong-month / baseline-less ledger) **fixed** in ae0234f.
Fourth (on 363c6e4): **no BLOCKER**, builder confirmed; off-site m-1 (a torn ledger line swallowed the next entry)
**fixed** with a fail-before test; the remaining MINOR/NOTE items are TD-30 and TD-31 in `DEBT-REGISTER.md`. The
off-site tool is a proposal: it is installed nowhere and has never met real OVH S3.
