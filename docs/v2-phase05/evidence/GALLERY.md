# Rebuild the local media review gallery

Use the immutable Phase 04 media archive and the Phase 05 fixture runtime media manifest. The exact synthetic lesson pins are in [fixture-edition-use.json](fixture-edition-use.json). The gallery is a local review copy. The pinned editions served by the application are read separately.

From the Phase 05 checkout, use fresh local paths for the review output. Replace the two absolute input placeholders with the existing archive `docs/v2-phase04` and the isolated fixture `media/manifest.json`. The runtime media bytes must remain next to its manifest.

```sh
python3 -I -B docs/v2-phase05/build-media-catalog.py \
  --archive /path/to/archive/docs/v2-phase04 \
  --runtime-manifest /path/to/fixture/media/manifest.json \
  --edition-use docs/v2-phase05/evidence/fixture-edition-use.json \
  --out /tmp/teka-phase05-local-review

python3 -I -m http.server 4382 --bind 127.0.0.1 --directory /tmp/teka-phase05-local-review
```

Open [the gallery](http://127.0.0.1:4382/media-review.html). Use the grade, lesson, type and status filters. Export JSON by exact digest to carry decisions to a different browser or workstation. The currently served gallery can import the prior Phase 04 export. Its generic reviewed status remains a legacy-reviewed status. Reject and regenerate decisions and attached notes carry forward by digest. Export only at the end of a focused review pass to retain a backup of the browser state.

The browser suite used a disposable context. Its decisions were discarded. Reviewers can use the report's rights and pedagogy sections to prioritize their assessments.
