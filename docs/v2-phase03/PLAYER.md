# TEKA V2 Phase 03: child player « Le jardin d’Oka »

Status: **components written, not yet run.** No route renders the player yet. The unit tests
(`tests/unit/v2-pilot-player.test.ts`), typecheck and lint have **not** been run in the session
that wrote them (no shell). Nothing is committed.

Scope: `src/components/v2/pilot/**` (components, pure modules, `pilot.module.css`), this document
and the unit test file. Nothing touches the database, V1 paths, routes or the shared contract.

The player renders one immutable lesson version described by the shared pilot descriptor
`teka-v2-pilot/1` (`src/shared/contracts/v2/pilot.ts`, owned by the sibling P03-A work). It
imports that module's **types** only, so zod and `checkPilotAnswer` stay out of the child bundle.
The one exception is the server-side reference `transitions.ts`, which is not re-exported from the
barrel.

## 1. Files

| File | Role |
| --- | --- |
| `types.ts` | Stable serialisable interface: lesson, media, run snapshot, transition request and outcome |
| `PilotPlayer.tsx` | Orchestrator: snapshot adoption, transitions, focus, auto audio, live region |
| `PilotContext.tsx` | Provider: resolved media, the single audio channel, `announce` |
| `PilotIntro.tsx` | Illustrated introduction / demonstration |
| `PilotPractice.tsx` | Prompt, help, mechanic, feedback of the last answer |
| `ListenAndChoose.tsx`, `SortByGroup.tsx`, `CompareQuantities.tsx` | The three mechanics (`mechanics.ts` props) |
| `PilotFeedback.tsx` | Positive / retry / invalid feedback (visual + audio) |
| `PilotCompletion.tsx` | End of lesson: child celebration + parent summary |
| `PilotAudioButton.tsx`, `audio.ts` | Speaker control and the single-channel audio controller |
| `PilotImage.tsx`, `PilotIcon.tsx` | Illustration with text fallback; decorative icons |
| `layout.ts` | Deterministic quantity layout |
| `sortState.ts` | Pure sort selection reducer |
| `snapshot.ts` | Client-side snapshot checks (pinning, coherence, ordering) |
| `transitions.ts` | Reference transition table (server or preview use), re-checks answers |
| `copy.ts` | Every French interface string |
| `pilot.module.css` | Visual design |

## 2. Props

```tsx
<PilotPlayer
  lesson={{ lessonId, version, content }}   // PilotPlayerLesson: content is a parsed PilotLesson
  snapshot={run}                              // PilotRunSnapshot, as stored by the server
  media={{ illustrations, audio }}            // PilotMediaAssets, keyed by mediaRefKey(ref)
  onTransition={saveTransition}               // (PilotTransitionRequest) => Promise<PilotTransitionOutcome>
  onSnapshotChange={(s) => …}                 // optional
  completionActions={<Link …>…</Link>}        // optional, rendered in the parent part of the end screen
  titleLevel={1}                              // optional: 1 when the player is the page, 2 inside a page
/>
```

Every prop except the callbacks is plain JSON, so a Server Component can load and validate it and
pass it to the client player. `onTransition` can be a Server Action (serialisable) or a client
wrapper around an API route.

### 2.1 Media

`media.illustrations[mediaRefKey(ref)] = { src, altFr, widthPx, heightPx }` and
`media.audio[mediaRefKey(ref)] = { src, transcriptFr }`, for every entry of
`pilotMediaUses(content)`. The server resolves and checks each media (existence, digest, kind,
review, scope) **before** rendering. `src` must be same-origin: the CSP allows `img-src 'self' data:`
and no inline style. A missing entry never breaks the player. An illustration falls back to its
French label in a dashed frame. An audio clip shows « Pas de son pour ce passage. Le texte est
affiché. », and the text is always on screen.

### 2.2 Run snapshot: key, revision, sequence, transition

```ts
interface PilotRunSnapshot {
  key: string;              // opaque run key (never a child id or name)
  lessonId: string; lessonVersion: number;   // the pinned lesson version
  revision: number;         // server write version; ANY write increments it
  sequence: number;         // count of child transitions applied
  activityIndex: number;    // 0..n-1, or n when complete
  stage: "intro" | "practice" | "solved" | "complete";
  lastResult: "correct" | "retry" | "invalid" | null;
  transition: "start" | "answer" | "advance" | null;   // what produced this snapshot
}
```

Coherence (checked by the player, and by `applyPilotTransition` on the server side):

- `intro` has `lastResult` null;
- `practice` has `lastResult` null, retry or invalid;
- `solved` has `lastResult` correct;
- `complete` has `activityIndex === activities.length`.

If the run is pinned to another lesson version, the player shows « Cette leçon a été mise à jour.
Recharge la page pour continuer. ». An incoherent run shows « Cette leçon ne peut pas être reprise
pour le moment. ». Neither case renders controls.

### 2.3 Transitions

The player sends `{ key, revision, sequence: snapshot.sequence + 1, transition }` where
`transition` is one of:

| transition | allowed from | result |
| --- | --- | --- |
| `{ type: "start", activityKey }` | intro | practice, `lastResult` null |
| `{ type: "answer", activityKey, answer: PilotAnswer }` | practice | solved (correct) or practice (retry / invalid) |
| `{ type: "advance", activityKey }` | solved | intro of the next activity, or complete |

The handler answers:

- `{ status: "applied", snapshot }`: stored. An identical resend (same key, revision, sequence and
  transition) must return the stored snapshot, not apply twice.
- `{ status: "conflict", snapshot }`: stale revision or sequence, wrong activity or wrong stage. The
  player adopts the snapshot and announces « La leçon a repris là où elle en était. ».
- `{ status: "unavailable" }`, or a thrown error: nothing stored. The player shows a notice with
  « Réessayer l’envoi », which resends **the same request**.

The server must re-check every answer with `checkPilotAnswer` against the pinned version. The
player never decides correctness, even though the descriptor it holds contains `correctKey`.
`transitions.ts` (`applyPilotTransition`, `initialPilotSnapshot`) implements this table purely.
A route can call it after authorising the caller and loading the run; previews and tests call it
directly. Sort placements before « Vérifier », the open help panel and audio state are
**not** persisted: a reload resumes at the stored stage.

### 2.4 Snapshot adoption

A `snapshot` prop is adopted when its `key` differs or its `revision` is higher, for example after
`router.refresh()`. A response snapshot is adopted unless it is older than the one shown. Only one
request is in flight at a time; a response that arrives after unmount, or after a newer request,
is dropped.

## 3. Rendering

```
region « Lecteur d’activités »
  header: brand « Le jardin d’Oka » · lesson title (h1|h2) · progress dots (+ « Activité i sur n » for AT)
  [notice: save failed + « Réessayer l’envoi »]
  stage:
    intro    → h2 « Découverte » · figure (illustration + introFr) · speaker « Écouter » · « Commencer »
    practice → h2 « À toi ! » · prompt (large speaker + promptFr) · « Aide » · [help panel]
               [retry/invalid feedback] · mechanic
    solved   → same practice view (mechanic inert, the child's answer still visible) + « Bravo ! » feedback · « Continuer » / « Terminer »
    complete → child: badge + « Séance terminée » + « Bravo pour ta séance ! »
               parent: lead, lesson summary, activities done (prompts), note, completionActions
  live region (role=status, polite)
```

- **Children do not need to read.** Every control is a large round icon: speaker, arrow, check,
  circular arrows, question mark. A short caption under the icon is also the accessible name, for
  the adult and for assistive technology.
- **listen_and_choose**: 2 to 4 illustrated buttons in descriptor order. One tap answers. The
  image is decorative (`alt=""`) because the button is named by the French label.
- **sort_by_group**: a tray of items, 2 to 3 group targets, then « Vérifier ». See §4.
- **compare_quantities**: each group is drawn in the same 100 × 100 SVG canvas, repeating the
  group's illustration `quantity` times at the same size (18 units). Positions come from
  `groupLayout`:
  - With a configured `distribution` (`"compact"` | `"spread"`, optional on each compare group),
    `distributionLayout(distribution, quantity)` uses **fixed anchor tables**, with no seed or
    hash. Every item stays inside a 6-unit safe margin, the anchors are distinct, and items never
    overlap. *compact* is a hexagonal cluster centred on the canvas, neighbours 20 units apart.
    *spread* is staggered rows across the canvas, neighbours at least 28 units apart. Anchors lie
    on a 2.5-unit lattice, so they are integer cells of a 40 × 40 grid (`distributionCells`), the
    same cells the media request index records.
  - Without one, the legacy `quantityLayout("<activityKey>:<groupKey>", quantity)` places items
    in distinct cells of a 4 × 4 grid with a seeded jitter.

  The target (*most* / *fewest*) never reaches the drawing. No colour, scale or position depends
  on it, and the markup for both targets is byte-identical (tested). The button is named by the
  label and described by « *n* fois la même image : *alt* », the non-visual equivalent of
  counting. If the illustration is unresolved, identical neutral discs are drawn and stay
  countable.
  - **Identical item across groups:** `uniqueOptions` refuses two groups sharing one ref, so each
    group keeps its own id (`MED2-PILOT-ART-GROUP-…`). The ids are **aliases**: the media manifest
    maps them all to the one shell sprite digest (aliases sharing a digest must agree on the file
    data; see `media.ts`). They therefore resolve to the same `src` and the same alt text, and the
    shell is byte-identical in every group.
- **Feedback** is visual (colour, icon, a short bloom/arrive motion) **and** acoustic (the
  activity's own French clip, replayable). It never shows a score, a cross or red. A retry message
  is ochre/wood with circular arrows, and « Réessayer » returns focus to the activity. Sort
  placements are kept so the child moves only what they want.
- **Completion** says the activities were done. It never claims mastery, acquisition or a score,
  and it notes « Ce n’est ni une note ni une évaluation ».
- **Design.** It uses the account area's tokens and fonts (serif titles, system sans body; no web
  font). The ground is warm cream `#FBF6EC` on paper `#FFFDF8`, with sage green (`--primary`,
  `--sage-tint`) for actions and success. Warm wood `#B07A4F` is used for frames and dots only;
  its text tone is `#6F4A2A`. Touch targets are ≥ 64 px, choices ≥ 140 px. Motion is removed under
  `prefers-reduced-motion`, and `forced-colors` keeps the picked or chosen state visible.

## 4. Keyboard, focus and announcements

General: every control is a native `<button>`, so Tab / Shift+Tab move, and Enter and Space
activate. While a save is pending, controls stay focusable but are `aria-disabled="true"` and
inert, so focus is never lost to a disabled element. The player region has `aria-busy`.

Focus management:

- On the first render (a fresh page load), focus is **not** moved.
- After every stored transition, focus goes to the new stage's `[data-pilot-focus]` heading:
  « Découverte », « À toi ! », the « Bravo ! » or « On essaie encore » feedback heading, or
  « Séance terminée ». The headings are `tabIndex=-1`.
- « Réessayer » in a retry message closes it and focuses the activity's first control.

Sort (`SortByGroup`), tab order:

1. tray items, in descriptor order;
2. « Remettre avec les images à ranger », shown only while a placed item is picked;
3. for each group: its target button (`aria-label="Ranger dans <groupe>"`), then the items already
   in that group;
4. « Vérifier ».

- Item press: picks it (`aria-pressed="true"`, lifted with a green frame and sage halo; the groups
  turn dashed to invite a tap). Pressing it again puts it down. Escape anywhere on the board also
  puts it down.
- Group press with an item picked: places it. Focus moves to the next item still in the tray, or
  to « Vérifier » once all are placed. With nothing picked it announces « Choisis d’abord une
  image. ».
- A placed item can be picked again and moved to another group or back to the tray.
- « Vérifier » is `aria-disabled` until every item is placed. Pressing it early announces « Range
  d’abord toutes les images. ».
- Nothing requires drag. Images are `draggable=false`.

Help: « Aide » has `aria-expanded` and `aria-controls`. Opening it plays the help clip; the text
follows the button in reading order, so the panel is not also announced over the audio.

Live region (`role=status`, polite) carries:

- sort actions: « Image choisie : la pomme. Choisis maintenant où la ranger. », « Image rangée
  dans les fruits : la pomme. »;
- the chosen answer: « Réponse choisie : le chat. »;
- save failure and conflict messages.

Labels carry their own article, so agreement is made on « image ». Feedback is not duplicated in
the live region, because focus moves to its heading. Repeating the same sentence re-announces it.

## 5. Audio

- **One channel** (`createPilotAudioController`): one lazily created `Audio` element for the
  whole player. It is never created during server rendering, and no `<audio>` or `autoplay`
  appears in the markup.
- **Replay cancels stale audio**: any `play` cancels the previous clip, and each play carries a
  token, so a late `play()` promise or event from a cancelled clip is ignored. Every transition
  stops the current clip before saving, so a clip never talks over the next stage.
- **Explicit play is always possible**: every passage (intro, prompt, help, feedback) has its own
  speaker. Pressing a speaker toggles play, pause and resume (resume keeps the position).
  « Réécouter » restarts from the beginning.
- **Automatic play only after a gesture in this page**: after a stored transition (the child's tap)
  the player plays the next clip. That is the prompt after « Commencer », the positive or retry
  clip after an answer, or the next intro after « Continuer ». **Nothing autoplays on a fresh page
  load**, and the design never depends on autoplay.
- **Errors are states, not exceptions.** A `play()` refused by the browser (`NotAllowedError`)
  becomes `blocked`: the speaker pulses and says « Touche le haut-parleur pour entendre. ». A load
  or decode failure becomes `error`: « Le son ne marche pas pour le moment. Le texte est affiché. ».
  It is announced when it follows a press.
- Unmounting (leaving the page) stops the sound. The controller survives a Strict Mode remount.
- Audio transcripts (`transcriptFr`) are carried in the media map for later use, for example a
  parent-side transcript. The on-screen French text is the descriptor's own text alternative.

## 6. Integration sketch (not built)

```tsx
// app/(child)/…/page.tsx: Server Component
const { lesson, run, media } = await loadPilotRun(...);          // authorised, validated, resolved
return <PilotPlayer lesson={lesson} snapshot={run} media={media} onTransition={savePilotTransition} />;

// "use server"
export async function savePilotTransition(req: PilotTransitionRequest): Promise<PilotTransitionOutcome> {
  // authorise the household/child for req.key, load run + pinned lesson + last request in a transaction,
  // out = applyPilotTransition(lesson, run, req, lastRequest); persist when applied and new; return out.
}
```

Building blocks (`PilotIntro`, `PilotPractice`, the mechanics, `PilotFeedback`, `PilotCompletion`,
`PilotAudioButton`) can be composed differently under `<PilotPlayerProvider media announce>`. The
mechanics only need `{ activity, disabled, lastResult, onAnswer }`.

## 7. Tests (`tests/unit/v2-pilot-player.test.ts`, not yet run)

- **Transition table:** a full run; invalid answers; conflicts (stale revision or sequence,
  foreign key, wrong activity, wrong stage, other version); idempotent resend.
- **Snapshot coherence and ordering.**
- **Quantity layout:** deterministic, in-canvas, overlap-free for 1 to 10, varies between groups,
  refuses bad quantities.
- **Audio controller with a fake element:** lazy creation, cancel-on-replay with a stale
  rejection ignored, blocked versus error, pause/resume/replay, stop, dispose/reuse, and no
  element available.
- **Sort reducer.**
- **Server-rendered markup:** French controls, no `<audio>` or autoplay, `aria-pressed` items,
  labelled group targets, disabled « Vérifier », compare canvases with exact item counts and
  descriptions, missing-media fallbacks, a completion with no mastery or score wording, and
  mismatch or incoherent runs.

Not covered here: real browser interaction, meaning focus movement, keyboard flow, audio in
Safari/Chrome and axe. That belongs in a Playwright spec once a route renders the player.
