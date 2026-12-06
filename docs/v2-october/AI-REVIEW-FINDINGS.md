# October 2026: AI review findings (2026-12-07)

This was a fresh-context AI review by a separate Claude session. It is not independent of the authoring sessions,
and no human did it. The reviewer read all 198 activities, judged pictures from their ids, captions and briefs,
and opened about 25 library pictures. Fixes are in commit `5d4a285`. The GS mechanic rebalance is in `b8c0eb0`.

## Fixed
- **Blocker, answer in the intro.** ms1028-1: the intro named the cart. It now describes only the piece.
- **Blocker, answer was the only group with a different layout** (compact against spread).
  - ms1014-1: fish 3 is now spread.
  - ms1014-2: shells 6 are now spread.
  - ms1030-1: pebbles 4 spread became 7 compact.
  - gs1002-3: pennants 8 are now compact.
  - gs1023-3: pennants 8 are now spread.
- **Blocker, help or prompt gave away the order.** In gs1014-1, gs1014-3, gs1029-1 and gs1029-2 the prompts are now
  neutral, and the help and retry texts ask about the order instead of telling it.
- **Help or retry did part of the task.** Rewritten in ms1008-2, ps1021-2, gs1001-1, ms1013-3 and gs1005-2.
- **ps1023-3.** The group « les carrés » held a book, which is a rectangle. It is now « avec des coins ».
- **Intro text described something the intro picture does not show.** Reworded in ps1009-2, ps1027-1, ps1028-1,
  ps1013-2, ms1022-2 and gs1021-3.
- **GS letter sorts** (gs1015-3, gs1026-1, gs1026-2, gs1026-3, gs1030-3). The item labels named the letter
  (« h minuscule »). They are now positional (« première lettre »).
- **Minor fixes.**
  - Removed the « … » ellipses in the TTS text of gs1013-3, gs1023-2 and gs1029-3.
  - ms1020-1: « pou, sin ».
  - ms1029-3: the help is now « le morceau qui change ».
  - ps1022-2: the intro is new.
  - ps1007-1: « anse » became « poignée ».
  - gs1030-1: the rhyme oiseau became marteau.
- **GS listen_and_choose was 47 of 66.** Seven items were converted to sort and order activities, so it is now 40 of 66 (61 %).

## Not fixed (needs an educator or owner decision)
- **GS letter-sort baskets.** They are told apart only by their printed label « la lettre E ». A basket marked with
  its letter would need new art.
- **TEM.TIME.GS.01 progression.** It reuses the PS and MS morning and evening logic, and nothing covers dates, days
  or the week.
- **« Sara » is drawn as three different girls:** the GS garden series, the MS tap series and the library girl in gs1009.
- **Minor items:**
  - ps1015-1 and ps1015-2 use the same balle/pelle pair one after the other.
  - ps1029-2 is close to ps1002-3.
  - The goat-follows-dog distractor in gs1028-2 is easy to rule out.
  - In ms1021-2 the beach ball stands out among wooden solids, but it is a distractor.
  - The help texts in ps1030-3 and ms1008-3 mention a window. Check that the pictures show one.
- **Rebalance doubts:**
  - gs1019-3: AI top views sit next to library side views, so a child could sort by drawing style.
  - gs1020-3: the order labels say the numbers aloud.
  - gs1012-1: « poussin » is easy because of its meaning as well as its sound.
  - gs1005-1: seau and oiseau count as rhymes of bateau because they share the final /o/.
  - gs1014-2: it repeats the same lesson's pictures.
