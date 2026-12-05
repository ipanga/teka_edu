# stage-local-media (local fixture only)

Stages one batch's candidate media into a private pilot media root. No network, server, database or credentials.
Staging makes bytes available for isolated evaluation. **No human or owner has approved them.**

```sh
S=/private/tmp/teka-v2-phase04.XXXXXX     # existing private directory, resolved path
python3 -I docs/v2-phase04/tools/stage-local-media.py \
  --batch 1 \
  --scratch  "$S" \
  --manifest "$S/media/manifest.json" \
  --receipt  "$S/batch-1-staging-receipt.json"   # new file each run
```

Inputs, read from `$S/batch-N/`: `media-requests.json`, `staged-illustrations.json`,
`missing-illustrations.json` (must be `[]`), `pilot/pilot-audio.json` and `pilot/<sha256>.wav`.
Illustration bytes are read from each entry's absolute `path`, which may be outside scratch.

- The media root (the manifest's directory) must already exist.
- Every audio request needs one entry with the identical transcript. Every illustration request must be met by a
  staged or previous entry with the identical `altFr`.
- Size, SHA-256 and WebP dimensions are checked before anything is written. WAV `durationMs` is not measured.
- Previous manifest entries keep their values and order. Different metadata for a known `mediaId@version` is refused.
- Media files are added without overwriting; the manifest is replaced atomically. Run batches against the same
  manifest to accumulate them.
- Provenance goes to the receipt only. If a run fails after writing the receipt, rerun with a new receipt path.
- The checks of previous entries are partial. `publish-batch` (plan mode) validates the whole manifest with the
  runtime schema.
