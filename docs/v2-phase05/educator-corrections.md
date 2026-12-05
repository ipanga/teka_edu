# September 2026: proposed educator corrections (draft, not approved)

Checked against the source files on 2026-12-05. This is a text and data check: no picture was seen, no audio heard, no lesson played. No lesson, media request or audio file was changed.

## Rules for any correction

- Accepted v1 lessons and their audio stay byte-for-byte as they are. The three pilots are pinned by `SEPTEMBER_BASELINE` ([september.ts](../../scripts/v2/september.ts#L49-L52)).
- A correction is a new lesson `version: 2` with the same `lessonId`. Each changed picture or recording gets `@2` or a new media ID. Unchanged refs stay `@1`.
- Not designed here: where a v2 file lives (the validator allows one file per slot and pins the pilots), and repinning. Both need an owner decision and a new accepted checkpoint.
- Objectives are provisional grade intent. In MS 10 Sept, *rond* is a vocabulary attribute under `LAN.VOC` and is not evidence of shape attainment ([CURRICULUM.md](../v2-phase04/CURRICULUM.md)).
- All observations are practice observations only, not clinical or developmental criteria.

## A. Accepted defects: the demonstration shows a later scored answer

The rule is "practice exemplars must differ from the demonstration". A1 and A2 leak within one activity. A3 to A7 leak into a later activity of the same lesson.

| # | Lesson (v1) | Demonstration | Scored later |
| --- | --- | --- | --- |
| A1 | PS 03, `LSN2-PS-9001`, [pilot](../../content/v2/pilot/ps-les-mots-du-jardin.json#L14-L35) | `ecoute-pomme` intro says *la pomme* | same activity: *Touche la pomme* |
| A2 | MS 03, `LSN2-MS-9001`, [pilot](../../content/v2/pilot/ms-le-panier-d-oka.json#L17-L37) | `tri-1` intro sorts apple and cat; `tri-2` intro sorts banana | `tri-1` apple and cat; `tri-3` banana |
| A3 | MS 07, `LSN2-MS-9005`, [source](../../content/v2/september/2026-09-07/MS.json#L22-L65) | `ms0907-1` intro: `HOME-DUSK` is evening | `ms0907-2` item `retour`, same picture |
| A4 | MS 09, `LSN2-MS-9013`, [source](../../content/v2/september/2026-09-09/MS.json#L22-L61) | `ms0909-1` intro: *la fille dort sur la natte* | `ms0909-2` same sentence and picture |
| A5 | MS 14, `LSN2-MS-9016`, [source](../../content/v2/september/2026-09-14/MS.json#L22-L94) | `ms0914-1` intro pot; `ms0914-2` intro dress | `ms0914-3` items pot and dress |
| A6 | GS 08, `LSN2-GS-9012`, [source](../../content/v2/september/2026-09-08/GS.json#L22-L71) | `gs-b2-0908-1` intro mango | `gs-b2-0908-2` item mango |
| A7 | PS 08, `LSN2-PS-9012`, [source](../../content/v2/september/2026-09-08/PS.json#L22-L94) | `d0908-tomate-banane` intro apple is red | `d0908-marche` item apple |

Earlier items reused as examples after they were scored are not listed.

### Wording and briefs

Each intro below is a new recording (`…-INTRO@2`) with matching `introFr`. Prompts, keys and choices stay unchanged.

| Activity | Proposed `introFr` | Intro picture brief |
| --- | --- | --- |
| `ecoute-pomme` | Bienvenue dans le jardin d’Oka ! Écoute le mot, puis touche l’image qui va avec. Un exemple : j’entends « la chaise ». Voilà la chaise. Maintenant, écoute bien. | New: one chair alone. Replaces `MED2-PILOT-GARDEN` on this intro |
| `tri-1` | Oka range ses images. Les fruits vont dans le panier. Les animaux vont avec la tortue. Regarde : l’orange est un fruit, je la mets dans le panier. La chèvre est un animal, je la mets avec la tortue. À toi de ranger ! | `MED2-PILOT-ART-DEMO-MS-GROUPING@2`: same layout, orange by the basket, goat by the turtle |
| `tri-2` | Nouveau tour ! Rappelle-toi : un fruit va dans le panier, un animal va avec la tortue. Par exemple, l’ananas est un fruit : il irait dans le panier. Range maintenant les nouvelles images. | New: one whole pineapple |
| `ms0907-1` | Voici le ciel du matin et le ciel du soir. Un exemple : il fait nuit, on allume la lampe. Cette image va avec le soir. | New: an adult lights a lamp, dark window with moon. No child coming home, eating, dressing or sleeping |
| `ms0909-1` | Exemple : la fille regarde un livre sur la natte. La phrase dit ce qu’elle fait, regarder un livre, et où elle est, sur la natte. Écoute bien la phrase suivante. | Existing `MED2-P04-ART-B2-MS-GIRL-READ-MAT@1` (never a correct answer in this lesson) |
| `ms0914-1` | Voici la famille de la cuisine et la famille des habits. Exemple : la louche sert à servir le repas. Elle va avec la cuisine. | New: one ladle |
| `ms0914-2` | Un autre exemple : on met les chaussettes aux pieds. Les chaussettes sont des habits. Maintenant, quatre objets attendent leur famille. | New: one pair of socks |
| `gs-b2-0908-1` | Oka range les mots par familles. Regarde : le pain, cela se mange. Alors le pain va dans la famille des aliments. | New: one loaf of bread |
| `d0908-tomate-banane` | Regarde comment je fais. Voici un tissu. Il est rouge. Alors je le mets avec le panier rouge. | New: one plain red cloth |

PS 08 `d0908-poivron-citron` intro also names the apple. To keep the lesson consistent, record: *D’autres choses arrivent du marché. Je regarde d’abord le tissu : rouge. Écoute, puis regarde bien chaque couleur.* Use the same red cloth picture.

## B. Accepted defects: the cue does not require what the lesson states

### B1. MS 22, `ms0922-2` and `ms0922-3`: one clue is enough

[Source](../../content/v2/september/2026-09-22/MS.json#L43-L89), `LSN2-MS-9022`, objective `LAN.SYN.MS.01`. In `ms0922-2` only one picture has a boy. In `ms0922-3` only one has the house. `ms0922-1` is sound.

Proposal: add one picture so that each child appears at each place. Prompts and audio stay `@1`.

| Activity | Order of four choices (correct in bold) |
| --- | --- |
| `ms0922-2` | **boy, tree** / girl, tree / girl, house / boy, house |
| `ms0922-3` | girl, tree / **girl, house** / boy, tree / boy, house |

- Picture brief, `BOY-RUN-HOUSE` (new ID): same boy and running pose as `MED2-P04-ART-B4-MS-BOY-RUN-TREE`, same house and framing as `…-GIRL-RUN-HOUSE`. No tree.
- Add keys `garcon-maison`, labelled *quatrième image*; relabel by position.
- The action is *courir* in every choice here, so these two items test who and where. Only `ms0922-1` also tests the action. A reviewer should decide whether that is enough for "who, action and place".

### B2. GS 16, `gs-b3-0916-1` and `-2`: order of mention gives the answer

[Source](../../content/v2/september/2026-09-16/GS.json#L19-L64), `LSN2-GS-9018`. In both, the actions are spoken in the same order as the correct left-to-right picture. *Avant* and *après* can be ignored.

| Activity | New `promptFr` (new prompt recording `@2`) |
| --- | --- |
| `gs-b3-0916-1` | Avant de manger, l’enfant se lave les mains. Touche la bonne suite d’images. |
| `gs-b3-0916-2` | L’enfant range son bol après le repas. Touche la bonne suite. |

Choices, keys and pictures stay. Each correct picture now reverses the order of mention. `gs-b3-0916-3` is unchanged.

### B3. GS 10, `gs-b2-0910-3`: every picture is Moïse

[Source](../../content/v2/september/2026-09-10/GS.json#L66-L89), `LSN2-GS-9014`. The briefs show the same boy in all three pictures, yet the prompt says *Touche Moïse*.

- `promptFr` `@2`: *Moïse n’a rien mangé depuis le matin. Il est affamé. Quelle image le montre ?*
- `retryFr` `@2`: *Pas encore. Réécoute : Moïse n’a rien mangé. Regarde chaque image.*
- Choices and pictures stay.

`-1` and `-2` (*Touche l’éventail*, *Touche le sol glissant*) are **not** accepted as defects. Naming the target word is how a vocabulary item works; whether the context should carry more of the load is a preference. Optional wording if an educator wants it: *… Quelle image montre un éventail ?* and *… Où peut-on glisser ?* The help of `-2` names water and soap, which gives the answer, but only when help is requested.

## C. Accepted defects that are not answer cues

| Lesson | Problem | Minimal v2 change |
| --- | --- | --- |
| MS 10 `ms0910-1`, [source](../../content/v2/september/2026-09-10/MS.json#L25) | *le ballon ou la boîte qui est grand et rond* does not agree with *la boîte* | Prompt `@2`: *Touche l’objet qui est grand et rond.* |
| MS 04, [source](../../content/v2/september/2026-09-04/MS.json#L22-L47) | Intros name Nino and Sara; the intro pictures are requested as Oka and a friend | Keep audio. Intro pictures: `ms0904-1` use `MED2-P04-ART-WAIT-TURN@1`, `ms0904-2` use `MED2-P04-ART-ASK-PENCIL@1` (two children). Check the delivered files first |

## D. Preference or reviewer decision, no v2 proposed

- **Visible card labels.** The player prints each choice's `labelFr` under its picture ([ListenAndChoose.tsx](../../src/components/v2/pilot/ListenAndChoose.tsx#L42), [CompareQuantities.tsx](../../src/components/v2/pilot/CompareQuantities.tsx#L82)). Vocabulary labels such as *la pomme* repeat the target word, so a reader, a helping adult or a screen-reader user can match words without the picture. Ordinal labels avoid this but give non-visual users nothing to choose by. This is a player and accessibility decision, not a content fix.
- **Enrichment inside success feedback** (for example GS 01, 02, 08, 10, MS 01, PS 01, 14): it follows the task but cannot be skipped as a separate moment. MS 30 is not an example.
- **MS 23 nager / voler / marcher:** birds also walk; the prompts omit *d’habitude*.
- **PS 15:** all three items are 1 against 3, *le plus*. The intro describes top and bottom; the on-screen layout was not checked.
- **PS 17:** with two pictures the start order is always reversed, so one swap solves it.
- **GS 18:** title says trades, task sorts by activity; the colour invitation has no control.

## Review rubric (to be applied by someone other than the author)

Status of every item above: **not reviewed**. For each v2 activity:

1. No demonstrated picture, word or sentence is scored in the same or a later activity.
2. Every clue the objective names is needed: removing one leaves at least two matching choices.
3. Correct answers vary in position and do not follow order of mention.
4. French is natural, agrees in gender and number, and matches the new recording.
5. Delivered pictures match the brief: same character, size and framing across choices.
6. v1 lesson files and v1 audio digests are unchanged.

Reviewer: ______  Date: ______  Decision per item: keep / revise / reject
