# Teka V2 Phase 05-B: production readiness artifacts

2026-12-05. **Proposals only.** This is not a readiness verdict.

| File | Content |
| --- | --- |
| [compose.v2-release.proposal.yaml](compose.v2-release.proposal.yaml) | Default-disabled, opt-in overlay: read-only private media mount |
| [apply-rollback.md](apply-rollback.md) | Gates, 0026, media install, later apply, enable, rollback with V2 off |
| [monitoring.md](monitoring.md) | Draft panels and queries for `ovh-containers`; Better Stack criteria |
| [evidence-2026-12-05.md](evidence-2026-12-05.md) | Archived 5 Dec instant; 28 Nov FootRDC event; follow-up not started |

## Capacity position

- **Retain SportRDC at 1.0 CPU and 736 MiB.** Its cgroup records **17 OOM kills** (54 `oom` events) and a lifetime peak
  of 772,845,568 bytes (about 737 MiB) against a 771,751,936-byte limit. The kills are undated.
- Its low instant reading (301.9 MiB) is not spare capacity.
- **No redistribution is recommended.** That needs monitoring history (including SportRDC over at least 14 days and a
  FootRDC peak) **and** an accepted constrained validation. Neither exists in the evidence used here.
- No change to FootRDC, ActuRDC or Teka limits is proposed here. The conditional Teka memory candidate in
  [../rollout.md](../rollout.md) stays unapproved and unproven.

## What was and was not done

Done: read the supplied captures and records, the base Compose file, `teka-release.sh`, migration 0026 and the V2 source
settings; wrote these files in this folder.

Not done: no production or Grafana or Better Stack call, no SSH, no database connection, no migration, no Docker or
Compose command, no test or build. No application code or live or active Compose file was edited. Copying the raw
captures was refused for lack of permission; they are transcribed instead.

Reading production, installing files, migrating, restarting, enabling V2, changing monitoring and each pilot stage all
need **separate, explicit production authorization**. Having a command written here grants none, and this session held no
such permission.

## Source settings used by the overlay

| Variable | Rule (`src/server/v2/feature.ts`, `src/server/v2/pilot/media.ts`) |
| --- | --- |
| `TEKA_V2_RELEASE` | exactly `canonical_pilot` |
| `TEKA_V2_RELEASE_CONFIRM` | exactly `invited_households_only` |
| `TEKA_V2_FOUNDATION` | must be unset |
| `TEKA_V2_RELEASE_MEDIA_ROOT` | absolute normalised directory, not under the app's `public/` or `.next/` |
| `TEKA_V2_RELEASE_COMMON_MANIFEST_SHA256` | 64 lowercase hex: exact digest of the shared bundle manifest (mascot, chooser, mouse, tutorial), read from `<root>/<digest>/manifest.json` with the same bounded read and hash check as per-edition manifests. Unset or invalid = no common assets. Mount and set it only after human clearance of the signed digest; production stays disabled until then |

The environment flags are only one layer: database class, switches and household invitation (0026) also apply.

## Main blockers

See [apply-rollback.md](apply-rollback.md) §0. The most important: the tutorial, mouse page, chooser and mascot art
now read the shared bundle only through `TEKA_V2_RELEASE_COMMON_MANIFEST_SHA256` (unset: no common assets; the signed digest still needs human clearance); no production publishing or switch route exists; previous-image
compatibility with the migrated database is unverified; the media root has no backup. The worktree was being edited
during authoring, so recheck source statements against the final commit.
