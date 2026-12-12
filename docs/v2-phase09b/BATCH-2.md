# Phase 09-B, batch 2: signature, migration, deployment with V2 OFF (values of 2026-12-11)

## Release values

| | Value |
|---|---|
| Release | `91922b753d8dac55d56b9dba1085733b1e2eaada` (head of `release/ovh-production`) |
| Quality | run 48843227196, attempt 1, green |
| Candidate | run 48852140318, attempt 1 |
| Artifact | 16558792378, `sha256:df11b25d…` (verified by `unpack-candidate`) |
| Web image | `sha256:39091bb644f3ef4cc733232ff48373e2a86bb6a0b754d334c20f9bd07e5150e1`, archive `f3050c76…` |
| Migrator image | `sha256:3c8e5a0d363d535b64ad5f83218f5e7e3267d445b03312c9565f814809eb9ced`, archive `fc40a1b1…` |
| Replaces | `17d3b785…`, image `sha256:f3000c6b…` |
| Final migration tag | `0032_v2_pilot_programme` (9 migrations, 0024 → 0032) |
| Signer | `SHA256:hk1sHIVJ…` (= key pinned on WEB, `allowed_signers` sha `1b43b0d1…`) |

Note (2026-12-12, after AUTH-LOAD): on WEB, Docker image IDs are MANIFEST digests. `releases/approved/91922b75….env` records:
- WEB_IMAGE_ID `sha256:0ee507805f5c…e643`, whose config is `39091bb6…`;
- MIGRATOR_IMAGE_ID `sha256:2a5830ee7b31…c5f5`, whose config is `3c8e5a0d…`.

The mapping is verified from the bundle (manifest hash, then config digest). Confirm values are taken from the image ID:
`db-2a5830ee7b31` (migrator) and `0ee507805f5c` (deploy).

## Steps

Every step has a stop line. Any failure stops the chain, is reported, and goes to rollback where one is defined.

1. **AUTH-P1:** `docs/v2-phase09b/P1-AMENDMENT-2026-12-11.md`.
2. **AUTH-SIGN:** the owner runs `docs/v2-phase09b/owner-sign-and-transfer.sh` in Terminal. It writes, signs, verifies
   and copies to `W:/home/ubuntu/teka-incoming/91922b75…`.
3. **AUTH-TOOL:** copy the six files at 91922b75 into `$ROOT/kit-teka/` (root, exact modes), after keeping a copy of the
   current kit. Verify each sha256 and run the self-test:

   | sha256 | File |
   |---|---|
   | 773dc041… | teka-release.sh |
   | b8e9890e… | teka_release.py |
   | 51150d3d… | compose.production.yaml (unchanged) |
   | 93bb0c4d… | compose.v2-release.yaml |
   | 322ba32c… | compose.migrator-v2.yaml |
   | 95b5bcf9… | teka-dbops.sh |
4. **AUTH-SNAP:** `systemctl start teka-db-snapshot.service` (outside 01:45–02:15 UTC), then `teka_backup_receipt.py
   validate` → RECEIPT VALID. Record the ciphertext sha256.
5. **AUTH-LOAD:** `load … --offline-approval-sha256=<record> --dry-run`, then the real load.
6. **AUTH-RO-2 + AUTH-MIGRATE:**
   - preflight BEFORE (as `teka_preflight`: needs the owner's `.pgpass`);
   - `teka-dbops.sh migrator … verify`;
   - `migrate --backup-sha256=<step 4> --expect-final-tag 0032_v2_pilot_programme`;
   - `verify`;
   - preflight AFTER plus `--compare` → `v1Unchanged: true`.
7. **AUTH-GRANT:** the P §9a GRANTs to `teka_preflight` (V2 schemas, `media_manifest_sha256`, programme, toggles).
8. **AUTH-RO-3:** backup coverage after the migration (`covered: true`).
9. **AUTH-DEPLOY:** `deploy sha256:0ee507805f5cfb6b999cc8d814777bbb81ab06d02c76b88114225e3c2355e643 91922b753d8dac55d56b9dba1085733b1e2eaada --confirm=0ee507805f5c --dry-run`, then real.
   The argument is the WEB IMAGE ID, which is the manifest digest; its config digest is `39091bb6…`. The mapping was verified on 2026-12-12 after AUTH-LOAD (see the note under the value table). No `TEKA_V2_RELEASE*`:
   V2 stays OFF.
10. **AUTH-RO-4:** public edge, Teka plus the three neighbours at 200, `status`, 0 households, all V2 switches false,
    capacity.

**Rollback:**
- deploy → `teka-release.sh rollback --confirm=rollback` (back to V1 `f3000c6b…`);
- the migration is one transaction (a refusal changes nothing);
- after a successful migration the DB stays forward, and V1 ignores V2 tables.
