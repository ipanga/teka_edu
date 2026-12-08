# Fresh-context review of the 07-B.1 self-reviewed fixes (AI review, 2026-12-08)

Scope: 4481829 (player button hover strip), acc35c4 (pilot gate memo), bfa2019 (sidebar tint), c4fa2ae (SVG domain
bars), ab071d0 (canonical-class memo), 3354eee + 2b74c62 (e2e). Reviewer: separate Claude agent, read-only; unit 1713
exit 0, tsc 0, eslint 0. An AI review is not human approval.

| # | Finding | Disposition |
|---|---|---|
| M1 | The class memo made V1's re-read of the facts after the child lock wait stale (a concurrent V2 class change could start a V1 session of the wrong class) | **Fixed**: `childV2Class` always issues a fresh statement; only page loaders (`childClassesOf`) and the catalog check are memoized. Unit test (a change between two reads is seen) fails before, passes after |
| M2 | The gate memo hid a gate closed during a lock wait: insert refused by RLS, `diagnose` saw the stale gate → **HTTP 500** instead of 404 | **Fixed**: every re-read after a lock wait and `diagnose` drop the memo (`writeScope(..., fresh=true)`). **Reproduced live**: concurrent integration test (route lock held by a second connection, gate closed and committed during the wait) → before: `[500, internal_error]`; after: `404 v2_pilot_unavailable`, nothing written |
| m1 | Class-history e2e assertion could pass without « Classes précédentes » | **Fixed**: scoped to `section[aria-labelledby="p-earlier"]`. The « starts fresh » expectation is now an owner decision (07-C, decision 6) |
| m2 | Rejected promises kept in the class memo | **Fixed** (`.catch` → delete) |
| m3 | Hover strip could catch a tap on touch screens (sticky `:hover`) | **Fixed**: strip only under `@media (hover: hover) and (pointer: fine)`; CSS unit test updated |
| m4 | Registration fallback ignored the query string | **Fixed**: waits for the same path and search |
| n1 | WebKit prefetch filter: narrow; residual gap (a same-origin RSC fetch failing for another reason would also be set aside) | Kept narrow; re-checked in the 07-C QA (annotation counts reported) |
| n2 | Domain bar width not clamped below 0 | **Fixed** (`Math.max(0, …)`) |
| n3 | bfa2019 correct | — |
