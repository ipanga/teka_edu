# publish-batch (local fixture only)

Plans or publishes one September batch through `/api/v2/pilot/editorial` at exactly `http://localhost:4368`.

```sh
node_modules/.bin/tsx docs/v2-phase04/tools/publish-batch.mjs \
  --batch 1 \
  --session  /abs/private/owner-session.json \
  --manifest /abs/cloned-media-root/manifest.json \
  --receipt  /abs/private/batch-1-plan.json          # new file each run
  # add --publish to write
```

The app must already run on that origin (`APP_ORIGIN` the same) with the fixture setup of `docs/v2-phase03/EDITORIAL.md`. Its `TEKA_V2_PILOT_MEDIA_ROOT` should be the directory of `--manifest`.

Session file (outside the repository, mode 600, never printed):

```json
{ "fictional": true, "role": "editorial_owner", "mfa": true, "cookie": "<session cookie value>", "userId": "<optional uuid>" }
```

The three flags are your declaration. The server decides the session, MFA and roles.

## Behaviour

- **Offline first:** the shared `batch N` validator must pass. Each lesson is pinned in memory to the manifest entry of the same `mediaId@version`; kind, text and bytes are verified. Candidate files are not modified.
- **Plan (default):** reads plus `POST /validate`, which stores nothing. All rows are checked before any write.
- **Publish:** creates all drafts (revision 1, slot 1), re-reads each, then publishes with the stored digest and an expected visible edition of `null`.
- **Rerun:** an identical published edition is skipped and an identical draft is published. Different content, another lesson on the day and grade, a revision, or a withdrawn or superseded edition is a conflict. Nothing is superseded or withdrawn.
- **Baseline:** 3 September is never written; its editions are compared before and after publishing.
- **Receipt:** grade, date, digests and status only.

## Limits

- No human or owner has approved the curriculum or the local media. The `editorial_owner` session is a fictional fixture account, and the stored `ownerWords` are tool-written text, not a person's statement.
- `--publish` sends `contentReviewed: true` because the API requires it. It does not record a human review. Run it only if the real owner has asked for this batch to be published to the local fixture.
- Publication is one request per lesson, not atomic. After a failure, rerun with a new receipt path.
- The checks assume no concurrent editor. The server still enforces versions and the visible pointer per route and slot; the one-lesson-per-day rule is checked only by this tool.
- It refuses when the edition list reaches the API's 200-row cap.
