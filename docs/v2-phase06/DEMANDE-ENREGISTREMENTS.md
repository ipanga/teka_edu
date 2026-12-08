# Demande consolidée d’enregistrements sonores (V2, septembre 2026 à janvier 2027), 2026-12-07

Pour l’owner. Rien n’est commandé, acheté ni téléchargé. Cette page liste les sons qu’une voix de synthèse ne peut pas
remplacer sans changer l’objectif pédagogique : sons isolés (phonèmes), paires de mots qui ne diffèrent que d’un son,
et vrais sons d’instruments ou d’animaux. Source : le registre des sons (`SOUND-REGISTRY.md`, fichier
`sound-registry/sound-registry.summary.json`, rubrique `requests`). Les décisions restent à l’owner (porte G5c pour
toute source extérieure). Un contrôle automatique n’est jamais une validation d’écoute.

Comptes rapprochés le 2026-12-08 avec le registre engagé (septembre 2026 à janvier 2027) : 4 499 fichiers audio
distincts, 230 clips sensibles, **27 demandes d’enregistrement, dont 18 bloquantes** (8 en décision de l’owner,
1 amélioration). Détail du rapprochement : `docs/v2-phase07a/SOUND-RECONCILIATION.md`.

## Priorités

1. **Bloquant** : l’activité ne peut pas atteindre son objectif tant que le son n’existe pas. Ces activités restent
   « candidates » et ne peuvent pas être publiées pour la partie concernée.
2. **Décision de l’owner** : l’activité fonctionne aujourd’hui avec l’imitation par la voix (onomatopée), mais
   l’objectif « reconnaître un son réel » n’est couvert qu’avec un vrai son.
3. **Amélioration** : souhaitée, l’activité notée reste valable avec la voix.

Les 230 clips « sensibles » du registre (187 de septembre à décembre, 43 nouveaux en janvier) (syllabes, onomatopées, lettres, phonèmes) doivent tous être
écoutés par un francophone qualifié ; seuls ceux listés ci-dessous demandent en plus un enregistrement.

## Spécification commune d’enregistrement

| Point | Exigence |
| --- | --- |
| Format de prise | WAV PCM, 48 kHz, 24 bits (16 bits accepté), **mono** |
| Pièce | pièce meublée et calme, porte et fenêtres fermées, ventilateur et climatisation arrêtés, pas de carrelage nu ; bruit de fond inaudible au casque |
| Micro | à 20–30 cm de la bouche, légèrement de côté (pas de souffle) ; téléphone récent accepté en mode enregistreur WAV sans traitement |
| Prises | 3 prises par élément, nommées `REQ-…_prise1.wav`, etc. ; 0,5 à 1 s de silence avant et après chaque prise brute |
| Niveau | crêtes entre −12 et −6 dBFS à la prise, jamais saturé |
| Traitement (fait ensuite par l’équipe) | découpe, 120 ms de silence en tête et 210 ms en queue, normalisation à −19 dBFS RMS avec crête ≤ −1,5 dBFS, export WAV 22,05 kHz 16 bits mono comme les autres clips ; enregistrement du SHA-256 de la prise brute et du fichier livré |
| Voix | adulte francophone, débit posé, prononciation standard ; pour un son isolé, **aucune voyelle ajoutée** (pas de « seu », « meu », « peu ») |
| Droits | consentement écrit de la personne enregistrée (usage dans Teka, sans limite de durée, modification autorisée, pas d’entraînement de modèle) ; pour un objet ou un animal, preuve que l’équipe l’a enregistré elle-même |
| Validation | écoute par un francophone qualifié dans la leçon (porte « écoute »), puis relecture éducative ; un nouveau fichier = nouvelle version, nouvelle écoute |

## 1. Sons isolés (phonèmes) : bloquant

| Id | À enregistrer (texte exact) | Durée cible | Leçons qui l’utilisent | Remplace / accompagne |
| --- | --- | --- | --- | --- |
| REQ-PHON-S | [s:] tenu, « le serpent », sans voyelle après | 1 à 1,5 s | GS 2026-12-03 (gs1203-1, -2, -3), GS 2026-12-15 (gs1215-3) ; le registre y rattache aussi GS 2027-01-26 (gs0126-1, mots modèles, voir section 5) | 13 clips où la synthèse dit « sss » (la synthèse lit en fait les noms de lettres « S S S ») |
| REQ-PHON-CH | [ʃ:] tenu (« chut » sans « ut »), sans voyelle après | 1 à 1,5 s | GS 2026-12-03 (gs1203-3), GS 2026-12-15 (gs1215-3) | 4 clips où la synthèse dit « ch » (lu comme les lettres « C H ») |
| REQ-PHON-M | [m:] tenu, lèvres fermées, 2 fois à 400 ms d’écart | 0,6 à 1,5 s | GS 2026-10-12 (gs1012-3), GS 2026-10-30 (gs1030-2), GS 2026-12-30 (gs1230-3) | 6 clips (dont « mmm » dit par la synthèse) |
| REQ-PHON-P | /p/ seul (explosion des lèvres, pas de « peu »), 3 fois à 400 ms d’écart | 1,2 à 2 s | GS 2026-10-12 (gs1012-1), joué après le mot « poule » | 1 clip d’introduction |

## 2. Paires de mots et mots modèles /b/–/p/ (novembre en priorité) : bloquant

| Id | À enregistrer (texte exact) | Durée cible | Leçons | Pourquoi |
| --- | --- | --- | --- | --- |
| REQ-PAIR-B-MODELES | « balle » … « bébé » … « bateau » | 3,5 à 6 s | GS 2026-11-04 (gs1104-1, introduction) | la synthèse peut brouiller [b]/[p] |
| REQ-PAIR-BALLE-POMME | « balle » … « pomme » (mots entiers) | 2,5 à 4 s | GS 2026-11-27 (gs1127-3) | contraste d’attaque [b]/[p] |
| REQ-PAIR-BOIS-POSE | « Je bois. » … « Je pose. » | 2,5 à 4 s | GS 2026-11-13 (gs1113-3, modèle pour l’adulte) | [b]/[p] dans une phrase |
| REQ-PAIR-PAIN-BAIN | « un pain » … « un bain » | 2,5 à 4 s | GS 2026-11-13 (gs1113-3) | [p]/[b] |
| REQ-PAIR-POISSON-POUSSIN | « poisson » … « poussin » (lentement) | 2,5 à 4 s | MS 2026-11-11 (ms1111-3) | voyelle du milieu |
| REQ-PAIR-BOUCHON-BOUTON | « bouchon » … « bouton » (lentement) | 2,5 à 4 s | MS 2026-11-11 (ms1111-3) | [ʃ]/[t] |

Une seconde de silence entre les deux mots ; ton neutre, même intonation pour les deux (l’intonation ne doit pas
donner la réponse).

**Seulement si l’écoute refuse la synthèse** (pas encore une demande) : les clips classés « paire minimale » par le
registre sans enregistrement demandé, à écouter en priorité : octobre GS 10-05 (gs1005-1), MS 10-13 (ms1013-1),
PS 10-15 (ps1015-1, « bol » / « sol »), GS 10-16 (gs1016-1, « poisson » / « poussin »), GS 10-22 (gs1022-1, gs1022-3,
« les bols » / « les balles »), MS 10-29 (ms1029-3, « pain » / « main »), GS 10-30 (gs1030-1) ; novembre GS 11-04
(gs1104-2), PS 11-10 (ps1110-1 à -3), PS 11-25 (ps1125-2), GS 11-27 (gs1127-3) ; décembre PS 12-03 (ps1203-1, -3),
MS 12-04 (ms1204-3, « natte » / « patte »). Si l’écouteur entend une confusion, ajoutez la paire à la section 2.

## 3. Instruments et sons d’objets

| Id | À enregistrer | Durée cible | Effet | Leçons |
| --- | --- | --- | --- | --- |
| REQ-INST-TAMTAM | tam-tam / djembé : un coup grave isolé, puis deux coups (« boum, boum ») | 0,8 à 2 s | **bloquant** pour GS 12-14 (gs1214-1, grave/aigu) ; ailleurs amélioration ou décision | MS 11-05, GS 11-06, PS 11-12, MS 11-18, GS 11-20, MS 11-27, GS 12-14 ; janvier : MS 01-08, PS 01-08, GS 01-21 |
| REQ-INST-CLOCHE | petite clochette à main : un tintement, puis deux (« ding, ding ») | 0,8 à 2 s | **bloquant** pour GS 12-14 ; ailleurs amélioration ou décision | MS 11-05, GS 11-06, PS 11-12, MS 11-18, GS 11-20, MS 11-27, GS 12-14 ; janvier : MS 01-08, PS 01-08, MS 01-19, GS 01-21 |
| REQ-INST-SIFFLET | sifflet : un coup court (« tuut ») et un coup long (« tuuut », environ 1 s) | 0,4 à 1,5 s | **bloquant** pour GS 12-14 (gs1214-1) | GS 12-14 ; janvier : MS 01-08, PS 01-08 |
| REQ-INST-MARACAS | maracas : une secousse courte, puis deux (« tchic, tchic ») | 0,5 à 2 s | décision de l’owner | MS 11-05, GS 11-06, PS 11-12, MS 11-18, GS 11-20, MS 11-27 ; janvier : MS 01-19 |
| REQ-INST-QUALITES | un même instrument joué fort puis doux ; un son grave (tam-tam) puis aigu (clochette) ; chaque son isolé | 1 à 2 s chacun | décision de l’owner (objectif ART.SND.GS.01 « qualités contrastées » non couvert en novembre) | GS 11-06, GS 11-20 |
| REQ-CORPS-PERCUSSIONS | mains : trois frappes fortes puis trois douces ; rapides puis lentes ; deux frappes de mains et une tape sur les genoux | 3 à 8 s | décision de l’owner (pratique guidée par l’adulte) | MS 11-05 (ms1105-3), GS 11-06 (gs1106-3) ; janvier : MS 01-08 (ms0108-3), MS 01-19 (ms0119-3), GS 01-21 (gs0121-3) |

Les suites (« boum, ding, tchic… ») seront montées par l’équipe à partir des coups isolés, avec la même durée entre
les sons, puis écoutées ; il n’est pas nécessaire d’enregistrer chaque suite.

## 4. Animaux et ambiance

| Id | À enregistrer | Durée cible | Effet | Leçons |
| --- | --- | --- | --- | --- |
| REQ-ANIM-OISEAU | petit oiseau : pépiements courts | 2 à 3 s | décision de l’owner | PS 11-02 (ps1102-1) |
| REQ-ANIM-CHEVRE | chèvre : un bêlement | 1,5 à 2,5 s | décision de l’owner | PS 11-02 (ps1102-2), PS 01-25 (ps0125-1) |
| REQ-ANIM-CHIEN | chien : deux aboiements, ton non agressif | 1,5 à 2,5 s | décision de l’owner | PS 11-02 (ps1102-3), PS 01-25 (ps0125-2) |
| REQ-AMB-COUR | ambiance de cour le matin : poule, chèvre, oiseau, sans voix humaine ni moteur | 6 à 8 s | amélioration (niveau bas sous la narration) | PS 11-26 (ps1126-1) |

Facultatifs, déjà cités dans `AUDIO-SOUND-CATEGORIES.md` : chat, poule (« cot-cot »), mouton, pour les leçons PS de
décembre (12-14) qui utilisent aujourd’hui l’imitation par la voix, acceptable pour l’objectif « convention ».

## 5. Janvier 2027 : besoins ajoutés (17 lignes, docs/v2-january/media/needs-sound-asset.tsv)

Les fiches de janvier indiquent que les activités notées restent sur l’imitation vocale ou des contrastes de mots
entiers. **Le registre n’est pas d’accord pour 6 lignes** : les 5 lignes « mots modèles » sans cible existante
(gs0108-3, ps0115-1, ps0115-2, gs0126-2, ms0128-3) y deviennent des demandes `REQ-UNMATCHED-…` de catégorie
« phonème », donc **bloquantes**, et gs0126-1 est rattachée à REQ-PHON-S (bloquante). Règle prudente : ces items
notés restent bloqués jusqu’à la décision de l’owner et la relecture éducative (enregistrement humain, ou
confirmation que l’item se juge sur la voix de synthèse après écoute). Les lignes « son réel » s’ajoutent aux demandes
existantes (colonne « Demande du registre ») ; le poussin et le chat n’ont pas de demande existante. Même
spécification commune que ci-dessus. Spécifications détaillées (anglais) dans le fichier TSV.

| Jour / niveau | Activité | Type | Demande du registre | Ce qu’il faut enregistrer (extrait) |
| --- | --- | --- | --- | --- |
| 2027-01-08/GS | gs0108-3 | mots modèles (voix humaine) | REQ-UNMATCHED-80E6B6B4 (bloquante) | Human recording of the model words « seau » and « scie » and of the item names « râteau », « oiseau », « chapeau », « parapluie », « pluie », with clear word endings (rhyme on the final vowel [o] / [i]), 3 takes each; li… |
| 2027-01-08/MS | ms0108-1 | son réel | REQ-INST-CLOCHE, REQ-INST-SIFFLET | Real bell and whistle played as the pattern « ding, ding, tuiit, tuiit » three times (about 7 s), to play after the voice imitation; the scored item stays on the voice imitation |
| 2027-01-08/MS | ms0108-2 | son réel | REQ-INST-TAMTAM, REQ-INST-CLOCHE | Real tam-tam and bell played as « boum, boum, ding » twice (about 5 s), after the voice imitation |
| 2027-01-08/MS | ms0108-3 | son réel | REQ-CORPS-PERCUSSIONS | Human hand claps: four loud claps then four soft claps (about 5 s), model for the guided practice only |
| 2027-01-08/PS | ps0108-1 | son réel | REQ-UNMATCHED-98C03F41 (décision) | Real chick peeping (short « piou-piou » cheeps), 2 s, to play after the voice imitation |
| 2027-01-08/PS | ps0108-2 | son réel | REQ-UNMATCHED-B103AC28 (décision) | Real cat meow (two calm meows), 2 s |
| 2027-01-15/PS | ps0115-1 | mots modèles (voix humaine) | REQ-UNMATCHED-B65DF1B7 (bloquante) | Human recording of the whole words « pain » and « main », clear initial [p] / [m], 3 takes each; the item is judged on whole words, not on a single sound |
| 2027-01-15/PS | ps0115-2 | mots modèles (voix humaine) | REQ-UNMATCHED-C6E0559C (bloquante) | Human recording of the whole words « chat », « chapeau », « chaussettes », natural pace, 3 takes each (same start, different length) |
| 2027-01-19/MS | ms0119-2 | son réel | REQ-INST-CLOCHE, REQ-INST-MARACAS | Real bell and maracas played as « ding, tchic, tchic, ding, tchic, tchic, ding, tchic » (stops before the last tchic), matching the prompt (about 7 s), after the voice imitation |
| 2027-01-19/MS | ms0119-3 | son réel | REQ-CORPS-PERCUSSIONS | Human hand claps: four slow claps (about 1 s apart) then four fast claps, model for the guided practice only |
| 2027-01-21/GS | gs0121-1 | son réel | REQ-INST-TAMTAM, REQ-INST-CLOCHE | Real sound pattern AAB: two tam-tam strokes then one small bell « ding », repeated twice (boum, boum, ding; boum, boum, ding), 4–5 s, steady tempo, to play after the voice imitation |
| 2027-01-21/GS | gs0121-3 | son réel | REQ-CORPS-PERCUSSIONS | Body-percussion model for the adult: two hand claps then one short sung « ding », repeated three times, then the same pattern loud then soft, 8–10 s (guided practice only) |
| 2027-01-25/PS | ps0125-1 | son réel | REQ-ANIM-CHEVRE | Real goat bleat (« bêê »), 2–3 s, calm, to play after the voice imitation |
| 2027-01-25/PS | ps0125-2 | son réel | REQ-ANIM-CHIEN | Real dog bark (two barks), 2 s, not aggressive |
| 2027-01-26/GS | gs0126-1 | mots modèles (voix humaine) | REQ-PHON-S (bloquante) | Human recording of « maman », « moto », « soleil », « salade » and of the item names « marteau », « seau », « mains », « sifflet », « mangue », « scie », with clear initial [m] and [s]; 400 ms between words |
| 2027-01-26/GS | gs0126-2 | mots modèles (voix humaine) | REQ-UNMATCHED-902D47C1 (bloquante) | Human recording of the model words « tomate », « table », « tasse » and of « tortue », « mangue », « chien », with a clear initial [t] (unvoiced, not [d]); 400 ms between words |
| 2027-01-28/MS | ms0128-3 | mots modèles (voix humaine) | REQ-UNMATCHED-E2E70B87 (bloquante) | Human recording of the close word pairs « poule » / « boule » and « poussin » / « coussin », clear initial [p] / [b] / [k], each word said twice; Piper may blur [p]/[b] |


## Alternatives (par ordre de préférence)

- **Voix (sections 1 et 2)** : 1) un adulte francophone de l’équipe enregistre (sans coût, consentement écrit) ;
  2) un·e enseignant·e partenaire enregistre dans une classe vide avec un téléphone en WAV ; 3) à défaut, garder
  seulement le mot entier dit par la synthèse et retirer le son isolé de l’objectif noté (décision de l’owner). Aucune
  source gratuite vérifiée ne propose de phonèmes français en CC0 (voir plus bas).
- **Objets et animaux (sections 3 et 4)** : 1) enregistrement local de l’objet ou de l’animal réel (tam-tam,
  clochette, maracas, sifflet, chèvre, poule, chien, oiseaux sont courants en RDC) ; 2) fichier gratuit d’une
  bibliothèque autorisée, choisi par l’owner, avec la page de licence archivée ; 3) à défaut, garder l’imitation par
  la voix et requalifier l’objectif.

## Sources gratuites : vérification des licences (2026-12-07)

Pages de licence lues en ligne le 2026-12-07, rien n’a été téléchargé ni approuvé. Certaines pages n’ont pas pu être
ouvertes par l’outil (BBC, xeno-canto, OpenGameArt, Lingua Libre, Common Voice) : pour celles-ci l’information vient de
sources secondaires et reste **à vérifier** dans un navigateur. Ce n’est pas un avis juridique.

| Source | Licence (page lue) | Usage commercial dans l’app | Attribution | Verdict |
| --- | --- | --- | --- | --- |
| Freesound, filtre CC0 seulement ([FAQ](https://freesound.org/help/faq/), [conditions](https://freesound.org/help/tos_web/)) | licence choisie par fichier : CC0, CC BY, CC BY-NC | CC0 et CC BY : oui ; CC BY-NC : non | CC0 : non | **Recommandé** pour animaux, clochette, maracas, sifflet, mains, ambiance ; vérifier chaque fichier (recherche avec `f=license:"Creative Commons 0"`), éviter les fichiers avec voix ou musique |
| Sonniss GameAudioGDC ([licence v2.0 du 2026-08-27](https://sonniss.com/gdc-bundle-license/)) | licence libre de redevance, usage commercial | oui, dans une app finie ; interdit de redistribuer les sons comme sons, interdit pour l’entraînement d’IA | non | **Recommandé** pour instruments ; archiver la version de licence du jour du téléchargement |
| Kenney ([support](https://kenney.nl/support)) | CC0 (« public domain licensed (CC0) ») | oui | non | Possible pour sons d’objets ; peu ou pas d’animaux |
| Service des parcs nationaux des États-Unis ([galerie](https://www.nps.gov/subjects/sound/gallery.htm)) | domaine public (crédit demandé) | oui | demandée, pas exigée | Possible pour ambiances naturelles ; vérifier les crédits tiers par fichier |
| Pixabay ([résumé](https://pixabay.com/service/license-summary/), [conditions](https://pixabay.com/service/terms/)) | licence Pixabay (pas CC0) | oui dans une œuvre nouvelle ; pas de redistribution « autonome » | non | Second choix : provenance des déposants plus faible |
| Wikimedia Commons, fichiers API des phonèmes ([politique](https://commons.wikimedia.org/wiki/Commons:Licensing)) | les 4 fichiers vérifiés ([s], [ʃ], [m], [p]) : GFDL 1.2+ / CC BY-SA 3.0, voix de Peter Isotalo | oui | **oui + partage à l’identique** (le fichier modifié reste CC BY-SA) | Utilisable seulement avec crédit et CC BY-SA ; pas une voix française ; préférer un enregistrement maison |
| Lingua Libre (mots français, via Commons) | CC BY-SA 4.0 (vérifié sur un fichier, « pomme ») | oui | oui + partage à l’identique | Voix identifiables de bénévoles ; même réserve |
| OpenGameArt | variable selon l’œuvre (page non ouverte, 403) | selon l’œuvre | selon l’œuvre | Seulement CC0 sans fichier de licence contradictoire |
| xeno-canto (oiseaux) | une licence CC par enregistrement, souvent NC (page non ouverte) | souvent non | oui | À éviter sauf CC BY / CC BY-SA vérifié sur la page |
| Mozilla Common Voice | CC0 selon sources secondaires (page non lisible) | oui | non | Inadapté : phrases entières, qualité inégale, voix réelles |
| BBC Sound Effects (RemArc) | usage personnel, éducatif, recherche (page non ouverte) | **non** sans licence payante | oui | **Exclu** |

**Recommandation** : enregistrer nous-mêmes les phonèmes, les paires de mots et, si possible, les instruments et
animaux (sans coût, droits clairs). Si l’owner préfère une bibliothèque pour les objets et animaux : Freesound filtré
CC0 en premier, Sonniss GameAudioGDC pour les instruments, Kenney en complément. Exclure BBC RemArc et toute licence NC.

**Preuves à archiver pour chaque fichier extérieur** (à côté du fichier, jamais dans un paquet média avant décision) :
URL de la page du fichier et identifiant ; nom du déposant, titre, date de dépôt ; nom et URL de la licence affichée,
copie de la page du fichier et de la page de licence avec date d’accès ; SHA-256 du fichier téléchargé et du fichier
traité, étapes de traitement ; présence ou non d’une voix ou d’une personne identifiable (objectif : aucune) ; pour
Sonniss : année du lot, date de téléchargement, texte de la licence en vigueur ; pour CC BY / CC BY-SA : la ligne de
crédit et la mention « modifié ».

## Questions pour l’owner

1. Qui enregistre les sons isolés et les paires de mots (sections 1 et 2), et le consentement écrit est-il signé ?
2. Politique « effets sonores » : le guide d’écriture interdit aujourd’hui les bruitages dans les leçons. Autorisez-vous
   les vrais sons uniquement quand l’objectif est la reconnaissance d’un son (≤ 2 s, normalisés, consigne parlée avant
   et après), comme proposé dans `AUDIO-SOUND-CATEGORIES.md` ?
3. Pour les sections 3 et 4 : enregistrement local, bibliothèque gratuite (laquelle), ou maintien de l’imitation par la
   voix ? Chaque ligne « décision de l’owner » attend ce choix (porte G5c pour toute source extérieure).
4. Acceptez-vous une licence avec attribution et partage à l’identique (CC BY-SA, Wikimedia / Lingua Libre) dans
   l’application, ou seulement CC0 / domaine public / enregistrement maison ?
5. GS 10-12, 10-30, 12-03, 12-14, 12-15 et 12-30 (et les paires de novembre) restent non publiables pour leurs items
   phonème / paire / grave-aigu tant que les sons n’existent pas : confirmez-vous ce blocage, ou faut-il réécrire ces
   items ?
6. Janvier : les 6 items que le registre classe bloquants (section 5) doivent-ils attendre un enregistrement humain,
   ou l’owner accepte-t-il après écoute qu’ils se jugent sur la voix de synthèse ?
