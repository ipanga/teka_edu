# Enregistrements d’une voix adulte : liste, exigences techniques et modèle de consentement (Phase 07-D, reprise de 07-C)

Mise à jour 07-D (2026-12-09) : liste et modèle **inchangés** sur le fond, gardés en vigueur. **Toujours aucun consentement** et aucun enregistrement. Les sons réels d’animaux acceptés le 9 décembre (chat-c3, poule-c1, poussin-c1, coq-c2) sont des enregistrements d’animaux sous licence libre, pas des voix : ils ne remplacent pas les phonèmes tenus [s:], [ʃ:], [m:] ni les paires minimales, qui demandent toujours une voix adulte consentante (ou restent des placeholders d’évaluation locale). Dans la page 07-D, l’activité GS 1203-3 contient encore ces placeholders synthétiques, clairement marqués.

Texte de 07-C conservé ci-dessous.

---

# (07-C) Enregistrements d’une voix adulte : liste, exigences techniques et modèle de consentement

Décision de l’owner (07-C, 2026-12-08) : les enregistrements d’une voix personnelle **ne sont pas obligatoires**. Cette
page prépare la liste et un modèle de consentement pour **un adulte francophone qui accepterait** d’enregistrer.
**Personne n’a consenti à ce jour** ; aucun enregistrement n’existe. Le nom « Valery » écrit sur trois fiches en 07-B
reste une proposition à confirmer, pas un consentement.

En attendant, les sons tenus [s:], [ʃ:], [m:] de la page d’écoute sont **synthétiques** (DSP local) et restent des
« **placeholders d’évaluation locale** » : jamais des fichiers de production, même s’ils ont été « acceptés » à l’écoute
le 8 décembre (acceptation limitée à l’évaluation locale).

Source des demandes : registre des sons (`docs/v2-phase06/sound-registry/sound-registry.summary.json`, rubrique
`requests`) et `docs/v2-phase06/DEMANDE-ENREGISTREMENTS.md`.

## 1. Exigences techniques (toutes les prises)

| Point | Exigence |
| --- | --- |
| Fichier | WAV PCM **48 kHz, 24 bits** (16 bits accepté), **mono**, sans traitement (ni réduction de bruit, ni compression, ni égaliseur) |
| Nom | `<ID>_prise<n>.wav` (ex. `REQ-PHON-S_prise1.wav`), **3 prises** par élément |
| Silence | 0,5 à 1 s de silence de la pièce avant et après chaque prise |
| Niveau | crêtes entre −12 et −6 dBFS, jamais saturé ; même réglage pour toute la séance |
| Pièce | pièce meublée et calme (rideaux, tapis, canapé), porte et fenêtres fermées, ventilateur, climatisation et frigo éloignés ou arrêtés ; bruit de fond inaudible au casque (≈ −60 dBFS) |
| Micro | 15 à 30 cm de la bouche, légèrement de côté (pas de souffle sur [s], [ʃ], [p]) ; un téléphone récent en mode enregistreur WAV sans traitement convient pour un premier essai |
| Voix | adulte, prononciation française standard, débit posé, voix calme et chaleureuse ; **aucune voyelle ajoutée** après un son isolé (pas de « seu », « meu », « peu », jamais « ès ») |
| Livraison | envoyer les prises telles quelles ; l’équipe découpe, normalise, garde la prise brute (empreinte SHA-256) et le fichier livré ; chaque fichier repasse par l’écoute (porte G5b) |

## 2. Liste à enregistrer (par priorité)

### 2.1 Sons isolés (phonèmes) : bloquants

| ID | À dire | Durée | Consigne | Leçons |
| --- | --- | --- | --- | --- |
| REQ-PHON-S | [s:] tenu, « sssss » (le serpent) | 1,2 à 1,5 s | son régulier, ni voyelle avant ni après, fin sans [t] | GS 12-03 (gs1203-1..3), GS 12-15, GS 01-26 et 13 clips de remplacement |
| REQ-PHON-CH | [ʃ:] tenu, « chhhh » (« chut » sans « ut ») | 1,2 à 1,5 s | lèvres arrondies, sans voyelle | GS 12-03, GS 12-15 |
| REQ-PHON-M | [m:] tenu, « mmmm », bouche fermée | 0,6 à 1,5 s, 2 fois | hauteur stable, pas de « eu » à la fin | GS 10-12, GS 10-30 |
| REQ-PHON-P | /p/ seul, 3 fois (environ 400 ms d’écart) | 1,2 à 2 s | explosion des lèvres, sans « peu » | GS 10-12 |

### 2.2 Paires minimales et mots modèles : bloquants

Dire chaque mot entier, naturellement, avec 1 s de silence entre les mots (sauf indication).

| ID | À dire | Leçons |
| --- | --- | --- |
| REQ-PAIR-PAIN-BAIN | « un pain » … « un bain » ([p] sourd, [b] voisé) | GS 11-13 |
| REQ-UNMATCHED-B65DF1B7 | « pain » … « main » (3 prises chacun) | PS 01-15 |
| REQ-PAIR-BALLE-POMME | « balle » … « pomme » | GS 11-27 |
| REQ-PAIR-B-MODELES | « balle » … « bébé » … « bateau » ([b] bien voisé) | GS 11-04 |
| REQ-PAIR-BOIS-POSE | « Je bois. » … « Je pose. » | GS 11-13 |
| REQ-PAIR-BOUCHON-BOUTON | « bouchon » … « bouton » | MS 11-11 |
| REQ-PAIR-POISSON-POUSSIN | « poisson » … « poussin » | MS 11-11 |
| REQ-UNMATCHED-E2E70B87 | « poule » / « boule », « poussin » / « coussin », chaque mot deux fois | MS 01-28 |
| REQ-UNMATCHED-C6E0559C | « chat », « chapeau », « chaussettes » | PS 01-15 |
| REQ-UNMATCHED-80E6B6B4 | « seau », « scie », « râteau », « oiseau », « chapeau », « parapluie », « pluie » (fin de mot nette) | GS 01-08 |
| REQ-UNMATCHED-902D47C1 | « tomate », « table », « tasse », « tortue », « mangue », « chien » ([t] sourd, pas [d]) ; 400 ms entre les mots | GS 01-26 |
| (gs0126-1, rattaché à REQ-PHON-S) | « maman », « moto », « soleil », « salade », « marteau », « seau », « mains », « sifflet », « mangue », « scie » ; 400 ms entre les mots | GS 01-26 |
| REQ-PHON-S-WORDS (facultatif) | « sac », « seau », « scie », « sable », « sandales », [s] initial un peu allongé | GS 12-03 |

Les autres paires du registre (octobre à décembre) ne demandent un enregistrement que si l’écoute entend une confusion
(`DEMANDE-ENREGISTREMENTS.md`, fin de la section 2).

### 2.3 Hors voix (rappel)

Les sons d’animaux sont des **enregistrements réels d’animaux** (page d’écoute 07-C, section H ; sources et licences dans
`SOURCES-AND-LICENSES-07C.md`), jamais une voix qui imite. Instruments et percussions corporelles : voir
`DEMANDE-ENREGISTREMENTS.md` § 3.

## 3. Modèle de consentement (à remplir et signer ; un exemplaire par personne)

> Ce modèle n’est pas rempli. Il ne vaut consentement qu’une fois complété, daté et signé par la personne enregistrée.
> À faire relire par la personne responsable des droits avant usage (porte G4).

**Autorisation d’enregistrement et d’utilisation de la voix — Teka Edu**

Je soussigné·e, ______________________________ (nom et prénom), adulte, né·e le ____ / ____ / ________,
demeurant ______________________________________________,

1. accepte d’être enregistré·e en lisant les éléments de la liste « Enregistrements d’une voix adulte » (Phase 07-C)
   que j’ai cochés ou listés ici : ____________________________________________ ;
2. autorise ______________________________ (éditeur de Teka Edu) à utiliser ces enregistrements **dans l’application
   Teka Edu et ses leçons** (écoute par les enfants, les familles et les enseignant·es), **sans limite de durée** ;
3. autorise les **modifications techniques** nécessaires (découpe, niveau sonore, format de fichier, suppression de
   silences), sans changer le sens de ce qui est dit ;
4. **n’autorise pas** l’utilisation de ma voix pour entraîner, créer ou ajuster un modèle de synthèse vocale ou de
   clonage de voix, ni la vente des enregistrements en tant que tels, ni leur usage hors de Teka Edu ;
5. accepte / n’accepte pas (rayer la mention inutile) que mon nom figure dans les crédits ;
6. rémunération : ☐ bénévole ☐ autre : ________________________ ;
7. peux demander le retrait de mes enregistrements des versions futures de l’application ; les copies déjà
   distribuées dans des versions antérieures ne peuvent pas toujours être retirées ;
8. j’ai reçu une copie de ce document.

Fait à ______________________, le ____ / ____ / ________

Signature de la personne enregistrée : ____________________

Pour Teka Edu (nom, fonction, signature) : ____________________

*Réservé à l’équipe : identifiants des prises livrées, empreintes SHA-256 des prises brutes, date de réception, lieu de
conservation de l’original signé.*
