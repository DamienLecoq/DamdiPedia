# Plan de travail et avancement

Ce fichier suit l'avancement, lot par lot. Le contenu de chaque étape et ses critères de fin sont dans la spec (`spec-v2.md`, partie 14). Les choix faits pendant chaque lot sont dans `decisions.md`.

Un lot est codé, testé et déployé, puis validé par l'utilisateur avant le suivant.

**Dernière mise à jour** : 2027-01-01.

## Ordre de travail

L'étape 2 est passée avant la fin de l'étape 1 : saisir chaque fiche à la main était trop lourd (décision du 2026-12-13).

| Ordre | Lot | État |
|---|---|---|
| 1 | Étape 0 : fondations | Fait. Reste : se connecter depuis le portable |
| 2 | Étape 1, lot 1 : espaces, types et fiches | Fait |
| 3 | Étape 2, lot 1 : capture, séances, Journal et « À ranger » | Fait |
| 4 | Étape 2, lot 2 : le Bibliothécaire | Fait |
| 5 | Étape 2, lot 3 : création guidée d'un espace | Fait |
| 6 | Étape 2, lot 4 : Étoffer, profil IA, réglages de l'IA | Fait : l'étape 2 est finie |
| 7 | Étape 1, lot 2 : relations, liens entrants, mentions @ | Fait |
| 8 | Étape 1, lot 4 : recherche plein texte, palette Ctrl+K | Fait |
| 9 | Étape 1, lot 6 : historique des versions, corbeille | Fait |
| 10 | Étape 1, lot 3 : vues tableau et galerie, champ « Lien vers une fiche » | Fait |
| 11 | Étape 1, lot 5 : fichiers (PDF, TXT, images) et liens YouTube et GitHub | Fait |
| 12 | Étape 1, lot 7 : export ZIP et sauvegarde hebdomadaire | Fait (première sauvegarde le 2026-12-15) |
| 13 | Étape 1, lot 8 : PWA installable | Fait : l'étape 1 est finie |
| 14 | Étape 2, lot 5 : l'IA connaît les vues et le champ « Lien vers une fiche » | Fait (validé le 2026-12-15) |
| 15 | Importer une sauvegarde | Fait (validé le 2026-12-16) |
| 16 | Étape 3, lot 1 : compétences, choses à savoir, niveaux | Fait (validé le 2026-12-16) |
| 17 | Étape 3, lot 2 : prérequis, arbre et chemin, objectifs | Fait (validé le 2026-12-16) |
| 18 | Étape 3, lot 3 : l'IA et les compétences (création guidée, preuves, cases cochées) | Fait (validé le 2026-12-16) |
| 19 | Étape 3, lot 4 : la prochaine étape, dans le panneau et sur « Aujourd'hui » | Fait (validé le 2026-12-17) |
| 20 | Étape 3, lot 5 : parcours proposé par l'IA | Fait (validé le 2026-12-17) |
| 21 | Étape 4, lot 1 : la Mémoire, questions avec sources | Fait (validé le 2026-12-17) |
| 22 | Étape 4, lot 2 : le connecteur pour Claude (MCP et OAuth) | Fait (validé le 2026-12-17) |
| 23 | Étape 4, lot 3 : sources (PPTX, texte, repos GitHub, playlist YouTube) | Fait (validé le 2026-12-20) |
| 24 | Étape 4, lot ajouté : un parcours de compétences construit depuis une source | Fait (validé le 2026-12-21) |
| 25 | Étape 4, lot ajouté : plusieurs ressources par chose à savoir, un parcours étendu par une autre source | Fait (validé le 2026-12-21) |
| 26 | Étape 4, lot 4 : transcription des cours MP4 | Fait (validé le 2026-12-21) |
| 27 | Étape 4, lot 5 : pont vers Gemini Notebook | Fait (validé le 2026-12-21) : l'étape 4 est finie |
| 28 | Étape 5, lot 1 : l'écran d'entraînement, la reconnaissance des kana sans IA, le bilan | Fait (validé le 2026-12-31) |
| 29 | Lot ajouté : transcription des vidéos YouTube, choisie à l’import (et import d’une vidéo seule) | Fait (validé le 2026-12-31) |
| 30 | Étape 5, lot 2 : entraînements générés par l'IA, formats de l'espace, défis pratiques | Validé le 2026-12-31, sauf les citations et les cartes, corrigées à la ligne 65 |
| 31 | Étape 5, lot 3 : correction par l'IA, réponses ouvertes et photos | Fait (validé le 2026-12-31) |
| 32 | Étape 5, lot 4 : entraînements à partir d'exercices importés en PDF | Fait (validé le 2026-12-31) |
| 33 | Étape 6, lot 1 : vues en colonnes et tier lists (glisser-déposer), note /20 en étoiles | Fait (validé le 2026-12-31) |
| 34 | Étape 6, lot 2 : morceaux de guitare (accords en diagrammes, grattage, grille de morceau, tablature) | Déployé, remplacé par les lots 35 à 37 (trop propre à la guitare) |
| 35 | Étape 6, lot 3 : modèles de fiche et blocs généraux (tableau, sections, étapes), proposés par la création guidée ; champs et blocs réunis en une liste « Ce que contient une fiche » | Validé le 2026-12-31, sauf l’accès au type, corrigé à la ligne 65 |
| 36 | Étape 6, lot 4 : bloc Grille, avec un son (rythmes, grattage, semaines) | Fait (validé le 2026-12-31) |
| 37 | Étape 6, lot 5 : bloc Notation (partition, formule, schéma, accords en diagrammes, texte à chasse fixe) | Fait (validé le 2026-12-31) |
| 38 | Étape 6, lot 6 : frise, calendrier, grille des kana | Fait (validé le 2026-12-31) |
| 39 | Étape 6, lot 7 : tableaux de bord à widgets (global et par espace) | Fait (validé le 2026-12-31) |
| 40 | Étape 6, lot 8 : complétion web (durée, prix, note globale, avec sources), par Claude | Fait (validé le 2026-12-31) |
| 41 | Étape 7, lot 1 : actions IA perso sur une fiche, réponse affichée, « Résumer » fourni | Fait (validé le 2026-12-31) |
| 42 | Étape 7, lot 2 : sorties « nouvelle fiche » (« Fiche de révision » fournie) et « propositions » | Fait (validé le 2026-12-31) |
| 43 | Étape 7, lot 3 : actions sur un espace (« Bilan du mois »), proposées par la création guidée | Fait (validé le 2026-12-31) |
| 44 | Étape 7, lot 4 : automatisations « quand… alors… » (une compétence travaillée passe « En cours »), proposées par la création guidée | Fait (validé le 2026-12-31) |
| 45 | Étape 8, lot 1 : navigation au téléphone (barre en bas avec un + pour raconter, fenêtres en feuilles du bas, encoche) | Fait (validé le 2026-12-31) |
| 46 | Étape 8, lot 2 : écrans resserrés et toucher (tableaux en liste, colonnes qui défilent, « Déplacer vers… » au doigt) | Fait (validé le 2026-12-31) |
| 47 | Étape 8, lot 3 : partager vers DamdiPedia depuis une autre app (un lien, un texte, une vidéo YouTube) | Fait (validé le 2026-12-25) |
| 48 | Étape 9, lot 1 : raconter sans réseau (le récit attend sur l'appareil, part et se range au retour du réseau) | Fait (validé le 2026-12-31) |
| 49 | Étape 9, lot 2 : lire sans réseau ce qui a déjà été ouvert sur l'appareil | Fait (validé le 2026-12-31) |
| 50 | Étape 10 : repos GitHub privés (un jeton GitHub en lecture seule, donné dans Réglages) | Fait (validé le 2026-12-29) |
| 51 | Étape 11, lot 1 : les fiches trouvées par le sens (Mémoire, Claude, écran de recherche) | Fait (validé le 2026-12-29) |
| 52 | Étape 11, lot 2 : les sources trouvées par le sens (pages des fichiers, moments des cours enregistrés) | À faire, quand il y aura des PDF à l'usage |
| 53 | Lot ajouté : les fichiers joints sur Cloudflare R2 (10 Go gratuits au lieu de 1 Go) | Fait (validé le 2026-12-29) |
| 54 | Lot ajouté : un texte venu d'une autre app (Hevy, par exemple) reconnu et rangé : plusieurs types de séance, un type par app, le résumé de la page d'un lien | Fait (validé le 2026-12-29) |
| 55 | Lot ajouté : une logique simple à l'écran : un espace montre ses dernières séances, une fiche montre à part les séances qui parlent d'elle | Fait (validé le 2026-12-29) |
| 56 | Lot ajouté : les fiches d'un espace en dernier, une vue ouverte par défaut, « Afficher plus » après 24 fiches | Fait (validé le 2026-12-29) |
| 57 | Étape 12, lot 1 : joindre des photos et des fichiers à un récit, lus par le Bibliothécaire et gardés avec la séance | Fait (validé le 2026-12-30) |
| 58 | Étape 12, lot 2 : partager une photo ou un fichier vers DamdiPedia depuis une autre app (Android) | Fait (validé le 2026-12-31) |
| 59 | Étape 13, lot 1 : modifier une fiche sans réseau (titre, champs, texte), envoyée au retour du réseau, ce qui a changé ailleurs gardé | Fait (validé le 2027-01-01) |
| 60 | Étape 13, lot 2 : cocher une chose à savoir, changer un niveau, marquer une leçon vue, déplacer une carte sans réseau | Fait (validé le 2027-01-01) |
| 61 | Étape 13, lot 3 : créer une fiche sans réseau | À faire |
| 62 | Étape 14, lot 1 (passé avant 60 et 61) : le calendrier de tes journées : pour chaque jour, ses séances et ses avancées, une note sur 5 étoiles et un mot | Fait (validé le 2027-01-01) |
| 63 | Étape 14, lot 2 : l'année en un écran, le récap d'un mois et d'une année ; les journées lues par Claude et la Mémoire | Fait (validé le 2027-01-01) |
| 64 | Lot ajouté (passé avant 60) : demander à l'IA depuis l'écran « Chercher », donc aussi au téléphone | Fait (validé le 2027-01-01) |
| 65 | Lot ajouté : ce que le test des lots en attente a montré : photos HEIC, citations au bon moment de la vidéo, cartes justes, un type ouvert depuis les réglages de son espace | Fait (validé le 2027-01-01), sauf la vidéo ouverte au bon moment, reprise à la ligne 67 |
| 66 | Étape 15, lot 1 : les objectifs d'une année, dans le calendrier ; lus par Claude et la Mémoire | Fait (validé le 2027-01-01) |
| 67 | Lot ajouté : ce que le deuxième passage du test a montré : une vidéo ouverte à la phrase citée et « Transcrire de nouveau », une flèche de retour sur PC, un objectif écrit avant son espace, les objectifs en petit dans les espaces et un rappel sur « Aujourd'hui » | Déployé, à valider |

## Étape 3 : compétences

Découpée le 2026-12-16 (spec 6.4, 6.7, 8.7 et partie 14). L'étape est finie quand l'arbre de japonais A2 se crée et s'affiche, qu'une séance coche une chose à savoir après validation, et qu'« Aujourd'hui » propose une idée tirée de la règle 6.7.

1. **Compétences, choses à savoir, niveaux.** On crée une compétence dans un espace. Elle s'ouvre dans un panneau à côté de la liste des compétences (6.4) :
   - les choses à savoir : on les ajoute, on les renomme, on les range et on les coche ;
   - le niveau choisi, sur 5 paliers, avec la suggestion de l'app (règle 8.7) quand elle diffère.

   Le profil IA reprend les niveaux, et l'export comme l'import gardent les choses à savoir.
2. **Prérequis, arbre et chemin, objectifs.**
   - Les prérequis entre compétences et l'arbre de l'espace (React Flow).
   - Une suite linéaire s'affiche en chemin, avec la bulle « Tu en es là ».
   - Les compétences partagées entre espaces (A5).
   - Les objectifs liés.
   - L'écran d'un espace est réorganisé (spec 7) : le chemin ou l'arbre en tête, le reste dans « Plus ».
3. **L'IA et les compétences.**
   - La création guidée propose des compétences, avec leurs choses à savoir et leurs prérequis : l'arbre A2 doit se créer ainsi.
   - Le Bibliothécaire propose des preuves et des cases à cocher (A1), à valider.
   - Les preuves s'affichent sur une frise dans le panneau.
   - Les difficultés notées dans une séance sont gardées pour la règle 6.7.
4. **La prochaine étape (6.7).**
   - Une seule idée à la fois, dans le panneau et en haut d'« Aujourd'hui ».
   - « Autre idée », « Pas maintenant », et un réglage pour la désactiver.
5. **Parcours proposé par l'IA** (rôle Coach, mode `base_general`), à la demande depuis le panneau d'une compétence.

## Étape 4 : mémoire et connecteur

Découpée le 2026-12-17 (spec 6.3, 8.6, 8.8, 8.9 et partie 9). L'étape est finie quand une séance racontée dans l'application Claude est rangée dans DamdiPedia après confirmation, que « Qu'est-ce que je n'ai pas encore vu en katakana ? » obtient une réponse juste avec ses sources, et qu'un cours MP4 d'une heure est transcrit avec ses horaires.

1. **La Mémoire : questions avec sources** (6.3, 8.6).
   - Dans la palette « Chercher » (Ctrl+K), « Demander à l'IA » pose la question.
   - Le Worker fait tourner une boucle d'outils (6 étapes au plus) : chercher des fiches, lire une fiche, lister les séances, lire l'arbre d'un espace, chercher dans les sources (pages de PDF pour l'instant).
   - La réponse arrive au fil de l'eau, en mode « 📚 Ta base », avec des sources cliquables. « Élargir » passe à la connaissance générale ; le web viendra plus tard (ancrage Google Search à vérifier en gratuit).
2. **Le connecteur pour Claude** (partie 9).
   - Un serveur MCP distant sur Cloudflare Workers, avec OAuth 2.1 sur le compte DamdiPedia.
   - Les outils de lecture, puis `log_session`, `propose_changes` et `apply_proposals` (après accord dans la conversation), sans suppression.
   - Ce qu'écrit Claude est tracé (acteur `ai_mcp`) ; les accès se révoquent dans les Réglages.
   - À faire par l'utilisateur : ajouter le connecteur dans claude.ai.
3. **Sources** (8.8).
   - PPTX : texte des diapositives et des notes, une diapositive par page. TXT et Markdown indexés tels quels.
   - Repos GitHub publics : README et arborescence, et lecture d'un fichier sur demande par la Mémoire.
   - Playlist YouTube : une fiche « Leçon vidéo » par vidéo, dans l'ordre, vue ou pas vue ; la prochaine étape propose la leçon suivante. À faire par l'utilisateur : créer une clé de l'API YouTube Data.
4. **Transcription des cours MP4** (8.8).
   - L'audio est extrait dans le navigateur (à prototyper), découpé en morceaux d'environ 10 minutes, puis transcrit avec ses horaires ; la vidéo n'est ni envoyée ni stockée.
   - Les segments sont cherchables, et la Mémoire les cite à l'horaire près.
5. **Pont vers Gemini Notebook** (8.9).
   - Un champ « Lien Gemini Notebook » sur un espace ou une fiche.
   - « Exporter pour Gemini Notebook » : les fiches choisies en un fichier à ajouter comme source.

## Étape 5 : entraînement

Découpée le 2026-12-21 (spec 6.6, 8.10 et annexe A7). L'étape est finie quand un entraînement de reconnaissance de katakana est généré et corrigé sans aucun appel IA, que « 10 phrases à traduire » est généré en mode `base` à partir des seules leçons vues, avec des citations, et qu'une photo de réponses manuscrites est corrigée, et qu'un défi de guitare auto-évalué devient une preuve pour « Changements d'accords » après validation.

1. **L'écran d'entraînement, la reconnaissance des kana sans IA, le bilan.**
   - « S'entraîner » dans le panneau d'une compétence dont les choses à savoir contiennent des kana : on choisit le nombre d'exercices, en visant d'abord ce qui n'est pas coché.
   - L'écran plein : un exercice à la fois, réponse au clavier, correction immédiate et sans IA, avec les variantes du romaji (« shi » ou « si »).
   - Le bilan : le score, une séance créée d'office, puis en lignes cochées par défaut une preuve pour la compétence et les choses à savoir réussies, et une idée pour la suite.
   - L'entraînement et ses exercices sont gardés (table `training_items`) ; la séance apparaît dans le Journal avec son score.
2. **Entraînements générés par l'IA, formats de l'espace, défis pratiques.**
   - Les formats d'entraînement d'un espace, dans ses réglages ; la création guidée les propose.
   - « S'entraîner » depuis une compétence, une fiche ou la prochaine étape, avec le format, le nombre, la difficulté ou une demande libre.
   - Génération en un appel, en mode `base` (notions de la base, citées) ou `base_general` (signalé) ; QCM et flashcards corrigés sans IA ; défis pratiques auto-évalués (Réussi, Presque, Pas encore), avec une note, un lien ou une capture d'écran.
   - Le connecteur pour Claude gagne `list_trainings`.
   - Fait : formats de l’espace dans ses réglages et dans la relecture de la création guidée ; « S’entraîner » dans le panneau d’une compétence, le menu « Plus » d’une fiche et la prochaine étape (sur la chose à savoir proposée) ; QCM, flashcards et défis pratiques écrits par l’IA en un appel, avec les leçons, les moments des transcriptions et les pages des fichiers liés ; citations cliquables ; capture d’un défi gardée comme fichier de l’entraînement ; `list_trainings` ; une évaluation de la CI sur le vrai Gemini.
3. **Correction par l'IA : réponses ouvertes et photos.**
   - Traductions, questions ouvertes, code, explication inverse : corrigés par lot à la fin, en un appel (`correct`, `partial` ou `wrong`, un retour court et la notion citée).
   - Réponses manuscrites en photo, lues par l'IA (à tester tôt sur des kana).
   - Fait : questions ouvertes, traductions, code, explication inverse et écriture à la main écrits par l’IA, avec une réponse modèle et ce qui compte (`rubric`) ; réponse au clavier, ou « Sur papier » avec le numéro de l’exercice ; à la fin, « Corriger mes réponses » : jusqu’à 5 photos de la feuille, puis un seul appel qui corrige tout (juste, presque, faux, un retour court, ce qu’elle a lu sur la photo), la notion citée en lien ; une réponse tapée identique à l’attendue est juste sans appel ; « Corriger moi-même » quand l’IA ne peut pas ; tous les formats sont proposés (« Bientôt » retiré) ; deux évaluations de la CI sur le vrai Gemini (phrases à traduire en mode `base`, correction d’une feuille de kana en photo).
4. **Entraînements à partir d'exercices importés en PDF.** L'IA extrait les exercices d'une fiche d'exercices en PDF, puis l'entraînement suit le même chemin, correction sur photo comprise.
   - Fait : dans « S’entraîner » d’une fiche qui a un fichier lu (PDF, PowerPoint, texte), « Les exercices » : « Écrits par l’IA » ou « Tirés de <fichier> », avec les pages (facultatif) et le nombre au plus ; l’IA recopie les exercices dans les mots du document, un par question, avec leur numéro et leur page, et choisit leur forme (QCM, question ouverte, traduction, code, explication, écriture à la main) ; la réponse vient du corrigé du document s’il en a un (cherché aussi hors des pages choisies), sinon de l’IA, et l’écran le dit (« Réponse proposée par l’IA ») ; les exercices pas encore faits d’abord ; la correction, sur photo comprise, est celle du lot 3 ; une évaluation de la CI sur le vrai Gemini (une fiche de particules avec son corrigé en page 2).

## Étape 6 : vues et blocs spéciaux

Découpée le 2026-12-23 (spec 10.1, 10.3, 10.4, partie 14 et annexes A3, A4, A8), puis revue le même jour : le lot 2 était propre à la guitare, avec trop d'actions et d'affichage ; il est remplacé par des blocs généraux que l'IA règle pour chaque domaine (lots 3 à 5). L'étape est finie quand la création guidée d'un espace Guitare donne une fiche Wonderwall (A3) complète et lisible, celle d'un autre domaine des blocs adaptés, sans rien construire à la main, et qu'une tier list de jeux Switch 2 se réordonne à la souris. L'import de playlist YouTube, prévu ici par la spec, est fait depuis l'étape 4 (lot 3).

1. **Vues en colonnes et tier lists, note /20 en étoiles.**
   - Vue en colonnes : une colonne par option d'un champ « Statut » ou « Choix » ; glisser une carte dans une autre colonne change ce champ de la fiche.
   - Tier lists : plusieurs par espace (chacune est une vue, avec ses filtres : « Switch 2 », « Tous les temps ») ; paliers S, A, B, C, D au départ, qu'on renomme, ajoute, retire et recolore ; les fiches pas encore classées attendent en bas ; glisser-déposer entre paliers et dans un palier.
   - Au clavier, un menu « Déplacer » par carte fait la même chose que la souris.
   - Note /20 affichée en étoiles (20 = 5 étoiles, demi-étoiles) dans les fiches et les vues.
   - Le classement des tier lists est gardé (table `tierlist_placements`) ; les sauvegardes (export et import) le gardent.
   - Fait : « Colonnes » et « Tier list » dans « Nouvelle vue » ; colonnes selon un champ « Statut » ou « Choix » (choisi à la création, modifiable), la carte glissée change le champ de sa fiche ; tier list en paliers S à D au départ, renommés, recolorés, déplacés, ajoutés (jusqu’à 10) ou retirés dans « Modifier la vue », avec la couverture des cartes et les filtres de la vue ; une carte se glisse entre deux autres, à la fin d’un palier ou dans « À classer » ; menu « Déplacer » sur chaque carte (Ranger en…, Avancer, Reculer, Remettre dans « À classer ») ; note /20 en étoiles dans le tableau, la galerie, les colonnes et la fiche.
2. **Morceaux de guitare.**
   - Champ « Accords » rendu en diagrammes (base de positions d'accords), champ « Grattage » (↓, ↑, silence, étouffé).
   - Dans le contenu, un bloc « Grille de morceau » (sections, accords, répétitions, paroles à côté) et un bloc « Tablature » en texte à chasse fixe.
   - La fiche Wonderwall (A3) se saisit en entier et se lit d'un coup d'œil.
   - Fait : champs « Accords » (les noms séparés par des espaces, leurs diagrammes dessous) et « Motif de grattage » (boutons ↓ ↑ · ✕ et temps suivant, ou lettres D, U, x, . au clavier), proposés dans l’éditeur de types, la création guidée et le Bibliothécaire ; dans la barre du contenu, « Grille de morceau » (sections avec nom, accords, répétitions et paroles, modifiées dans une fenêtre ; diagrammes de tous ses accords ; paroles à côté, repliées sous les accords sur écran étroit) et « Tablature » (texte à chasse fixe, modèle de six cordes) ; les deux sont cherchables et exportées en Markdown.
   - Remplacé par les lots 3 à 5 : les champs « Accords » et « Motif de grattage » ne sont plus proposés (leurs valeurs restent, en texte) ; la grille de morceau devient un bloc Sections, la tablature un bloc Notation à chasse fixe, le grattage un bloc Grille, les diagrammes un format du bloc Notation.
3. **Modèles de fiche et blocs généraux.**
   - Chaque type a un modèle de fiche (`entry_types.template`) : le contenu de départ de ses fiches, avec ses blocs réglés. Il se modifie dans l'éditeur de types ; une nouvelle fiche part d'une copie.
   - Trois blocs généraux (spec 10.4) : Tableau (colonnes typées), Sections (parties nommées, ligne courte, texte, répétitions), Étapes (liste ordonnée, durées facultatives, total). Chacun garde ses réglages et ce qui est rempli ; affichage sobre, une seule action « Modifier ».
   - Un seul menu « Ajouter un bloc » dans la barre du contenu remplace les boutons « Grille de morceau » et « Tablature ».
   - La création guidée propose le modèle de fiche de chaque type, à valider élément par élément ; l'éditeur de types a « Proposer des blocs » pour un type déjà créé. La consigne de la création guidée est revue (dont l'arbre de compétences de l'évaluation A2, instable).
   - Les grilles de morceau déjà saisies deviennent des blocs Sections ; les tablatures restent lisibles.
   - Fait : modèle de fiche dans l’éditeur de types (carte « Modèle de fiche », le même éditeur que les fiches), copié dans chaque nouvelle fiche du type, y compris celles que l’IA crée depuis une capture (le texte capté d’abord, puis les blocs) ; bouton « Proposer des blocs » (l’IA ajoute des blocs au modèle, gardés en enregistrant) ; blocs Tableau (colonnes texte, nombre avec unité, case à cocher), Sections (nom, ligne courte, texte, répétitions, chacun nommé ou absent selon le bloc) et Étapes (durées facultatives, total, cases cochées depuis la fiche) ; un bloc montre ce qu’il contient et un bouton « Modifier », sa fenêtre a ses réglages repliés en bas ; menu « Ajouter un bloc » (Tableau, Sections, Étapes, Texte à chasse fixe) à la place des boutons « Grille de morceau » et « Tablature » ; la création guidée propose le modèle de chaque type, chaque bloc à garder ou non et à renommer ; sa consigne demande la compétence qui regroupe (« Kana ») ; les grilles de morceau s’ouvrent en Sections, les champs « Accords » et « Motif de grattage » ne sont plus proposés ; recherche, Mémoire et export Markdown lisent les blocs ; deux évaluations de la CI (une recette, un morceau de batterie).
   - Revu après critique (« pourquoi distinguer les blocs des champs ? ») : la distinction reste dans les données, plus à l’écran. L’éditeur de types a une seule carte « Ce que contient une fiche » : les champs puis les blocs, dans l’ordre de la fiche ; « Ajouter à la fiche » propose les genres de champ et les trois blocs ; un bloc s’y renomme, se règle (« Régler », réglages dépliés), se déplace ou se retire. Un seul bouton « Proposer avec l’IA » (route `/types/contents`) ajoute les champs et les blocs qui manquent. La revue de la création guidée montre une seule liste par type (« Contient : … »).
4. **Bloc Grille.**
   - Lignes × cases, regroupées par temps ou par jours ; cocher une case d'un clic.
   - Avec un son : « Écouter » joue la grille en boucle au tempo du bloc (un son par ligne, synthétisé dans le navigateur).
   - La création guidée le propose (rythme de batterie, grattage, semaine d'entraînement).
   - Fait : bloc Grille (lignes nommées, chacune avec un son ou muette ; nombre de cases ; cases par temps ; compté par temps « 1 2 3 4 » ou par jours « Lun… Dim ») ; dans la fiche, chaque case se coche d’un clic ; « Écouter » / « Arrêter » joue les cases cochées en boucle au tempo du bloc (un temps = un groupe de cases), la case jouée est entourée ; quatre sons synthétisés en Web Audio, sans fichier (Grave, Claqué, Aigu, Note) ; tempo dans la fenêtre « Modifier » (30 à 300 bpm), réglages repliés ; recherche et Mémoire lisent « Charleston : x-x- x-x- » ou « Squat : Lun, Mer », l’export Markdown un bloc de code aligné ; la création guidée et « Proposer avec l’IA » proposent une grille (rythme, grattage, semaine) ; l’évaluation de la batterie demande une grille avec au moins deux sons.
5. **Bloc Notation.**
   - Un texte affiché selon son format : partition (notation ABC, essayée d'abord sur une portée de batterie), formule (KaTeX), schéma (Mermaid), accords en diagrammes (guitare, ukulélé, clavier), texte à chasse fixe.
   - Les lecteurs lourds se chargent seulement quand un bloc en a besoin.
   - Fait : bloc Notation (titre, format, instrument pour les accords, un texte) dans « Ajouter un bloc », l’éditeur de types et les propositions de l’IA ; formats Partition (ABC, abcjs, y compris une portée de batterie `K:C clef=perc`), Formule (LaTeX, KaTeX, une formule par paragraphe), Schéma (Mermaid), Accords en diagrammes (guitare, ukulélé, clavier ; les diagrammes repliés sous les noms) et Texte à chasse fixe ; aperçu dans la fenêtre « Modifier » ; une formule ou un schéma mal écrit s’affiche tel quel sous un message ambre ; abcjs, KaTeX et Mermaid se chargent au premier bloc qui en a besoin, et l’app installée ne les télécharge pas d’avance ; les anciennes tablatures s’ouvrent en Notation à chasse fixe, le bouton « Texte à chasse fixe » du menu est remplacé par le bloc ; recherche et Mémoire lisent le texte, l’export Markdown l’écrit en `abc`, `$$…$$` ou `mermaid` ; la création guidée propose une notation « Accords » pour un instrument à accords et « Formules » pour un chapitre de maths ; une évaluation de la CI (un morceau de ukulélé).
6. **Frise, calendrier, grille des kana.**
   - Vue frise et vue calendrier sur un champ date (ou la date de création).
   - Grille des kana : les choses à savoir de « Hiragana » et de « Katakana » en grille, un caractère par case, cochée ou non.
   - Fait : dispositions « Frise » et « Calendrier » dans « Nouvelle vue », placées selon un champ « Date » du type, ou la date de création ou de modification (« Placer selon », modifiable dans « Modifier la vue ») ; frise mois par mois, jour par jour, les plus anciennes d’abord ou les plus récentes (« Ordre ») ; calendrier d’un mois en semaines du lundi, flèches mois précédent / suivant, « Aujourd’hui », trois titres par jour puis « + N », un jour choisi liste ses fiches dessous (sur téléphone, les jours ne montrent que leur nombre de fiches) ; les fiches sans date sont comptées sous la vue ; la création guidée peut proposer une frise ou un calendrier sur un champ date ; les choses à savoir d’une compétence s’affichent en grille quand il y en a au moins 4 de 10 caractères au plus (des kana, des accords), une case cochée d’un clic, « Liste » pour renommer, déplacer ou retirer.
7. **Tableaux de bord à widgets.**
   - Par espace (menu « Plus ») et global (replié dans le Journal) : des widgets à choisir (compteurs, progression des compétences, dernières séances, fiches d'une vue…). La liste des widgets du tableau de bord global (question ouverte 6) est fixée au début du lot.
   - Fait : cinq sortes de widgets, les mêmes partout : Chiffre (combien de séances ou de fiches d’un type, le temps passé, ou le total d’un champ nombre ou durée, ce mois-ci, cette année ou depuis toujours), Au fil des mois (le même nombre sur 6 ou 12 mois, en barres), Compétences (en cours, avec leur progression), Dernières fiches (séances, fiches d’un type ou d’une vue) et Objectifs (en cours, avec leur date) ; « Tableau de bord » dans le menu « Plus » d’un espace, et le tableau global replié en haut du Journal ; chaque widget se règle, se déplace (Avant, Après) ou se retire, « Ajouter un widget » en ajoute un ; tant qu’un tableau n’est pas modifié, l’app montre celui de départ (espace : temps de séance du mois, compétences en cours, dernières séances ; global : temps du mois par espace, temps mois par mois, compétences en cours, objectifs) ; la création guidée propose les widgets de l’espace, à garder ou non ; les tableaux sont dans la sauvegarde ; une évaluation de la CI (jeux et japonais).
8. **Complétion web des jeux.**
   - Un champ marqué « complétable depuis le web » (`web_fillable`) : durée moyenne, prix moyen, note globale. Étoffer propose une valeur trouvée sur le web, avec sa source (`fields._sources`), à valider.
   - Fait, autrement que prévu (le 2026-12-24) : la recherche Google de Gemini n’est pas gratuite sur les modèles Gemini 3 ; avec l’accord de l’utilisateur, c’est Claude (abonnement Pro, connecteur DamdiPedia) qui cherche sur le web. Case « Se trouve sur le web » d’un champ (éditeur de types, création guidée) ; « Compléter depuis le web » dans le menu « Plus » d’une fiche ouvre Claude avec la demande ; Claude propose chaque valeur avec la page qui la donne (`sources` de propose_changes), l’utilisateur accepte dans la conversation ; la fiche affiche « Source : site » sous la valeur, et une valeur modifiée à la main perd sa source.

## Étape 7 : actions perso et automatisations

Découpée le 2026-12-24 avec l'utilisateur (spec 8.11, partie 14, annexe A6). Une action perso est un bouton qu'il crée : un nom, une consigne, sur un type de fiche ou un espace, un mode de connaissance (sa base, ou sa base et la connaissance générale ; le web passe par Claude, voir le lot 8 de l'étape 6). L'étape est finie quand les exemples A6 marchent : « Fiche mémo » sur une leçon de japonais (une page, avec des exemples tirés de ses fiches et leurs citations), « Comparer à mes favoris » sur un jeu, « Exemple en Blueprints » sur une note UE5, et « Bilan du mois » sur un espace.

1. **Actions sur une fiche, réponse affichée.**
   - Réglages → « Actions IA » : créer, modifier, retirer une action (nom, consigne, sur toutes les fiches, un type ou les fiches d'un espace, connaissance).
   - « Résumer » fournie d'office, modifiable.
   - Sur une fiche, les actions qui s'y appliquent sont dans le menu « Plus » ; la réponse s'affiche sur la fiche, avec ses citations, comme celle de la Mémoire (qui fait le travail, centrée sur la fiche).
   - Fait : carte « Actions IA » dans Réglages (liste, « Nouvelle action », menu ⋯ Modifier / Retirer ; Nom, Consigne, Sur : toutes les fiches, les fiches d’un type ou d’un espace, et « L’IA s’appuie sur » : ta base seulement, ou ta base et sa connaissance générale) ; « Résumer » fournie (marquée « Fournie »), modifiable, et retirée elle reste masquée ; dans le menu « Plus » d’une fiche, les actions qui s’y appliquent ; la Mémoire lit d’abord la fiche (e1), suit la consigne (réponse jusqu’à une page), lit le reste de la base si besoin ; la réponse s’affiche en haut de la fiche avec ses citations, « Élargir à la connaissance générale » pour une réponse de la base seule, « Fermer » ; les actions sont dans la sauvegarde et partent avec leur type ou leur espace ; l’usage est compté à part (« Actions IA ») dans Réglages. Au passage : la Mémoire gardait mal l’espace avant « : ; ! ? » (« Il te reste: »), corrigé.
2. **Sorties « nouvelle fiche » et « propositions ».**
   - Une action peut créer une fiche (reliée à celle d'où elle part) ou proposer des changements à valider.
   - « Fiche de révision » fournie d'office.
   - Fait : « Ce que fait l’IA » dans le formulaire d’une action (Répondre sur la fiche, Créer une fiche avec sa réponse, Proposer des changements à la fiche) et, pour une fiche créée, « Type de la nouvelle fiche » (par défaut celui de la fiche, ou un type de son espace si c’est une compétence ou une autre fiche du système). Créer : la réponse s’affiche, puis « Créer la fiche » crée « <action> : <titre> » dans les mêmes espaces, reliée à la fiche de départ, les fiches citées devenant des mentions, et l’ouvre. Proposer : la Mémoire dit ce qu’elle changerait, puis ses changements (valeur de n’importe quel champ, l’ancienne affichée, ou lien vers une fiche lue) arrivent dans le panneau de validation habituel, titré du nom de l’action ; les réglages « L’IA applique seule » valent aussi pour eux. « Fiche de révision » fournie : l’essentiel à retenir, puis 5 questions avec leurs réponses.
3. **Actions sur un espace, proposées par la création guidée.**
   - Une action lancée depuis un espace, sur une période (« Bilan du mois »).
   - La création guidée propose des actions adaptées à l'espace, à garder ou non.
   - Fait : « Sur » d’une action offre aussi « Un espace entier » (chaque espace, ou un espace), avec « Sur la période » (7 derniers jours, 30 derniers jours, 12 derniers mois, depuis toujours) ; sur un espace, pas de propositions. Ces actions sont dans le menu « Plus » de l’espace ; la Mémoire lit d’abord l’espace (ses séances de la période, leur nombre, le temps noté, ses compétences), puis suit la consigne ; la réponse s’affiche en haut de l’espace, et « Créer la fiche » la garde comme fiche de l’espace (« Bilan du mois : Guitare (24 décembre 2026) »). « Bilan du mois » fournie (30 jours). La création guidée propose 1 à 3 actions (sur l’espace, sur un type proposé, ou sur toutes les fiches de l’espace), cochées, à garder ou non ; une action sur un type décoché part avec lui ; une évaluation de la CI (japonais : au moins une action, pas « Résumer »).

4. **Automatisations.** Reportées d'abord (choix de l'utilisateur, le 2026-12-24), puis reprises le même jour, après le lot 3, pour le besoin déjà ressenti : quand il commence une compétence, qu'elle passe d'elle-même « en cours ».
   - Une règle « quand… alors… » sur les fiches d'un type change un de leurs champs à choix (liste, statut, case à cocher, niveau d'une compétence) : quand il y travaille, ou quand un autre de leurs champs prend une valeur. Jamais de notification.
   - Une règle fournie : une compétence travaillée passe de « Pas commencé » à « En cours ». La création guidée en propose d'autres pour l'espace.
   - Fait : carte « Automatisations » dans Réglages (liste des règles en une phrase, « Nouvelle règle », menu ⋯ Modifier / Retirer ; formulaire : Sur les fiches, Quand « J'y travaille » ou « « Champ » devient « Valeur » », Alors « « Champ » passe à « Valeur » », Seulement si le champ vaut une valeur ou peu importe) ; « Compétence · quand j'y travaille : « Niveau » passe à « En cours », s'il vaut « Pas commencé » », marquée « Fournie », modifiable, retirée elle reste masquée. La base fait tourner les règles, quoi qui fasse le changement (l'app, le Bibliothécaire, Claude) : « j'y travaille », c'est une séance ou un entraînement qui cite la fiche (mention, preuve) ou une de ses choses à savoir cochée. Un changement garde une version (« Avant une automatisation » dans l'historique) et peut en déclencher un autre ; une fiche ouverte montre aussitôt ce qu'une règle a changé, sans perdre ce qui est en train d'être saisi. L'import d'une sauvegarde n'en fait tourner aucune. La création guidée propose 0 à 2 règles (4 au plus) sur les types de l'espace, cochées dans la revue, qui suivent les champs et les choix renommés ; une règle part avec son type. Les règles sont dans la sauvegarde.

## Étape 8 : téléphone

Choisie le 2026-12-24 par l'utilisateur, après l'étape 7 (la feuille de route de la spec était finie ; la spec gardait l'optimisation pour le téléphone « pour plus tard »). Le PC reste l'appareil principal ; le téléphone sert surtout à raconter une séance juste après, à consulter une fiche et à cocher ce qu'on a vu. Les écrans ont été regardés à 390 px de large avant de découper : ils sont lisibles, sans débordement ; ce qui manquait, c'est un accès rapide à la capture, des fenêtres à portée de pouce, et le glisser-déposer au doigt.

1. **Navigation au téléphone.**
   - Une barre en bas (spec 11) : Aujourd'hui, Journal, un + au milieu qui ouvre « Qu'as-tu fait ? », Chercher, Menu (le reste de la navigation, qui glisse depuis la gauche). Elle remplace la barre du haut.
   - Les fenêtres montent du bas de l'écran au lieu de s'ouvrir au milieu ; sur PC, rien ne change.
   - L'encoche et la barre de gestes du téléphone ne cachent rien dans l'app installée ; le clavier réduit la page au lieu de la recouvrir.
   - Fait : barre « Raccourcis » sous 768 px (le + met le curseur dans la zone de capture sur « Aujourd'hui », ouvre la capture ailleurs, comme la touche N) ; toutes les fenêtres en feuilles du bas sous 640 px ; marges de l'encoche et de la barre de gestes (viewport-fit=cover) ; bandeau « Mettre à jour » au-dessus de la barre ; le nom d'un espace passe à la ligne au lieu d'être coupé (« Gui… »), ses boutons dessous ; « Ctrl K » caché sur un écran tactile.
2. **Écrans resserrés et toucher.**
   - Les tableaux deviennent une liste de cartes au téléphone ; les colonnes défilent une par une.
   - Au doigt, « Déplacer vers… » remplace le glisser-déposer des colonnes et des tier lists.
   - La barre d'outils de l'éditeur tient sur une ligne qui défile.
   - Fait : sous 640 px, une vue Tableau devient une liste de cartes (le titre, qui ouvre la fiche, puis jusqu'à 4 valeurs, avec les groupes) ; les colonnes s'arrêtent une par une en défilant, la suivante dépasse au bord ; « Déplacer » existait déjà sur chaque carte des colonnes, et celui des tier lists, qui n'apparaissait qu'au survol de la souris, reste visible sur un écran tactile ; barre d'outils de l'éditeur sur une ligne qui défile ; le panneau d'une compétence laisse la place de la barre du bas et de l'encoche ; cases à cocher un peu plus grandes au doigt.
3. **Partager vers DamdiPedia.**
   - Depuis une autre app (YouTube, le navigateur, les notes), « Partager » → DamdiPedia : un texte ou un lien devient un récit à ranger ; une vidéo YouTube propose « Importer la vidéo » dans un espace.
   - Android seulement : Safari sur iPhone ne laisse pas une app web recevoir un partage. L'utilisateur a un Android (dit le 2026-12-24).
   - Fait : l'app installée est une cible de partage (`share_target` du manifeste, page `/partager`). Un texte ou un lien s'ajoute à ce qui est en train d'être écrit dans « Qu'as-tu fait ? » d'« Aujourd'hui », qui s'ouvre ; le titre, le texte et l'adresse partagés n'y sont écrits qu'une fois chacun. Une vidéo YouTube : « Lien YouTube partagé », choix de l'espace, « Importer la vidéo » ouvre l'import habituel avec l'adresse remplie ; une playlist, de même avec « Importer la playlist » ; « En faire un récit » l'envoie dans la capture. Sans compte ouvert, la connexion ramène au partage.

## Étape 9 : hors ligne

Choisie le 2026-12-25 par l'utilisateur, après l'étape 8 (parmi capture hors ligne, repos GitHub privés et pages publiques). La spec gardait « Hors ligne (capture et édition) » pour plus tard. Le besoin : raconter une séance là où le réseau manque (métro, train, salle de sport), sans perdre le texte ni devoir y repenser.

1. **Raconter sans réseau.**
   - Sans réseau, « Ranger avec l'IA » ou « Ranger moi-même » garde le récit sur l'appareil ; il part tout seul au retour du réseau, puis l'IA le range si c'était demandé. Ses propositions attendent dans « À ranger ».
   - L'app installée s'ouvre sans réseau sur le compte connecté, même longtemps après la dernière connexion.
   - L'édition des fiches hors ligne reste pour plus tard (deux appareils pourraient changer la même fiche).
   - Fait : écran « Gardé sur cet appareil » (« Raconter autre chose » ou « Terminé ») ; ligne « 1 récit gardé sur cet appareil : il partira au retour du réseau » en haut des pages tant qu'il attend ; le bandeau « Pas de connexion » dit qu'on peut quand même raconter. Le récit est gardé aussi quand le réseau tombe pendant l'envoi (Wi-Fi sans Internet, train). Au retour du réseau, les récits partent du plus ancien au plus récent, une seule fois chacun même avec deux onglets ou une réponse perdue ; « Ranger avec l'IA » lance le Bibliothécaire, « Ranger moi-même » laisse le récit dans « À ranger », où l'on choisit son espace. Sans réponse du serveur, nouvel essai toutes les 30 secondes. L'app installée ouvre aussitôt le compte gardé dans le navigateur au lieu de l'écran de connexion quand le jeton a expiré sans réseau.
2. **Lire sans réseau.** Choisi le 2026-12-25 par l'utilisateur après le lot 1 (parmi lecture hors ligne, repos GitHub privés et pages publiques).
   - Les fiches, espaces, vues, compétences, séances et tableaux de bord déjà ouverts sur l'appareil restent lisibles sans réseau.
   - Les modifier hors ligne reste pour plus tard.
   - Fait : ce que les écrans lisent est gardé sur l'appareil (IndexedDB) une semaine, pour le compte connecté, et revient à l'ouverture de l'app ; avec le réseau, tout est relu aussitôt. Un écran jamais ouvert sur l'appareil dit « Pas encore ouvert sur cet appareil : cela s'affichera au retour du réseau. » ; le bandeau « Pas de connexion » dit qu'on voit ce qui a déjà été ouvert. Pas gardés : les liens des fichiers et des images (ils expirent en une heure), les recherches, l'historique des versions, les lignes des transcriptions. La déconnexion efface ce qui était gardé ; une mise à jour de l'app aussi (la forme des données peut changer).

## Étape 10 : repos GitHub privés

Choisie le 2026-12-28 par l'utilisateur, après l'étape 9 (parmi repos GitHub privés, pages publiques et édition hors ligne). La spec gardait « Repos GitHub privés » pour plus tard. Le besoin : les projets UE5 et les projets d'école sont dans des repos privés ; la Mémoire et Claude doivent les lire comme les repos publics. Un seul lot.

1. **Un jeton GitHub en lecture seule, donné dans Réglages.**
   - Réglages → carte « GitHub » : un lien ouvre le formulaire de jeton de GitHub déjà rempli (nom « DamdiPedia », lecture du contenu seulement, un an) ; l'utilisateur choisit ses repos, copie le jeton et le colle. Seule action de sa part.
   - Le Worker vérifie le jeton auprès de GitHub, puis le garde chiffré dans la base : ni l'app ni une sauvegarde ne peuvent le lire. La carte montre le compte GitHub et la date de fin du jeton ; « Remplacer le jeton », « Retirer ».
   - Avec un jeton, le Worker lit les repos (détails, README, arborescence), privés compris ; la Mémoire et Claude lisent leurs fichiers à la demande. Un repo « introuvable » lu avant le jeton est relu.
   - Fait : carte « GitHub » dans Réglages (sous « Connecteur Claude ») : « Créer le jeton sur GitHub » (formulaire prérempli, contenu en lecture, 366 jours), puis « Jeton GitHub » (masqué) et « Enregistrer le jeton » ; GitHub répond qui est le propriétaire et jusqu'à quand le jeton marche (« Relié à GitHub : damien… », « Le jeton marche jusqu'au… ») ; un jeton refusé le dit, sans rien garder ; un jeton expiré le dit et redemande un jeton. « Retirer » oublie le jeton (ce qui a été lu reste) et donne le lien vers les jetons de GitHub pour le supprimer aussi là-bas. Sous un champ « Repo GitHub », un repo privé dit « privé » ; sans jeton, un repo introuvable dit comment lire les repos privés ; si GitHub refuse le jeton, ce qui avait été lu reste et l'app dit de le remplacer. La Mémoire et Claude lisent les fichiers avec le jeton ; s'il ne marche plus, ils le disent. Clé de chiffrement `REPO_TOKEN_KEY` (secret du Worker), créée et rangée dans les secrets de GitHub.
   - Retour de test (2026-12-29) : la Mémoire ne trouvait pas « mon repo tank-game » (une adresse n'est pas cherchable par ses mots). Corrigé : elle reçoit la liste des repos de la base avec leur fiche, `read_repo` accepte le nom seul et rend la fiche à citer ; pour Claude aussi.

## Étape 11 : recherche par le sens

Choisie le 2026-12-29 par l'utilisateur, après l'étape 10 (parmi recherche par le sens, édition hors ligne, pages publiques, bloc dessin). La spec gardait la recherche sémantique « si le plein texte et l'IA ne suffisent pas » : la Mémoire ne trouvait pas « mon repo tank-game », et une question posée avec d'autres mots que ceux de la fiche ne trouve rien. Deux lots.

1. **Les fiches trouvées par le sens.**
   - Chaque fiche (titre, type, champs, contenu) reçoit une empreinte de sens (embedding `gemini-embedding-2`, gratuit, 768 nombres), rangée dans la base avec pgvector. Une fiche changée est relue à la recherche suivante ; rien à faire de la part de l'utilisateur.
   - La recherche de la Mémoire et de Claude mêle les deux : les fiches qui contiennent les mots, et celles qui en parlent avec d'autres mots (« régler la caméra qui suit le joueur » trouve « Spring Arm »).
   - Écran de recherche : sous les résultats par les mots, « Proches par le sens » ; la palette Ctrl+K reste instantanée, par les mots.
   - Si Gemini ne répond pas ou si le quota est atteint, la recherche par les mots reste seule, sans erreur.
2. **Les sources trouvées par le sens.** Les pages des PDF et PowerPoint, et les moments des cours enregistrés, reçoivent aussi leur empreinte : la Mémoire et Claude retrouvent un passage de cours par une question en d'autres mots.

## Étape 12 : photos et fichiers dans un récit

Choisie le 2026-12-29 par l'utilisateur, après l'étape 11 (parmi photos dans un récit, pages publiques, édition hors ligne et validation des lots en attente). La spec le prévoyait dès le geste central (6.1) : on joint s'il veut des photos ou des fichiers à ce qu'on raconte. Seul le texte était pris (« Pièces jointes des captures », plus bas, attendait). Le besoin, à l'usage : une page de cahier de kana, une capture d'écran d'UE5, le résumé d'une séance de sport, gardés avec la séance et lus par l'IA. Deux lots.

1. **Joindre des photos et des fichiers à un récit.**
   - Dans « Qu'as-tu fait ? », « Joindre » ajoute des photos (l'appareil photo ou la galerie, au téléphone) et des fichiers, ceux qu'une fiche prend (PDF, PowerPoint, texte, images) ; dix au plus par récit. Les photos partent allégées (2000 px au plus de côté), comme celles d'un entraînement. Un récit peut n'être qu'une photo, sans texte.
   - Les fichiers sont gardés avec le récit et ne se perdent jamais : rangé, ils passent à sa séance (sa page, « Fichiers ») ; « Annuler » les rend au récit, qui attend avec eux dans « À ranger ». « Jeter » un récit les jette avec lui.
   - Le Bibliothécaire lit les photos, cinq au plus, dans l'ordre : ce qu'elles montrent compte comme le texte, pour la séance (son résumé) comme pour les propositions. Des autres fichiers, il ne voit que le nom.
   - Le Journal et les dernières séances d'un espace montrent la première photo d'une séance ; « À ranger » et les étapes du rangement montrent celles du récit.
   - Sans réseau, les fichiers attendent avec le récit sur l'appareil et partent avec lui. Un brouillon garde aussi les siens.
   - L'export et la sauvegarde gardent les fichiers d'un récit pas encore rangé (dossier « à ranger »).
2. **Partager une photo ou un fichier vers DamdiPedia depuis une autre app** (Android, comme le partage d'un texte à l'étape 8) : le partage ouvre « Qu'as-tu fait ? », le fichier joint et le texte partagé à côté. De la part de l'utilisateur, peut-être : réinstaller l'app sur le téléphone, pour que DamdiPedia apparaisse dans le partage des photos.
   - Plusieurs photos ou fichiers d'un coup, dix au plus comme avec « Joindre », allégés de même. Ceux que l'app ne prend pas (une vidéo, une archive) sont nommés sur la page du partage, le reste rangé dans le récit.
   - Le partage d'un texte ou d'un lien (étape 8) ne change pas : une vidéo ou une playlist YouTube propose toujours l'import.
   - Tant que l'app installée n'est pas mise à jour (« Mettre à jour »), un partage garde son texte et dit que les fichiers ne sont pas arrivés.

## Étape 13 : modifier sans réseau

Choisie le 2026-12-30 par l'utilisateur, après l'étape 12 (parmi validation des lots en attente, édition hors ligne, pages publiques et bloc dessin ; la validation se fait en parallèle, avec le parcours de test publié le même jour). La spec gardait « Hors ligne (capture et édition) » pour plus tard ; l'étape 9 a fait le récit et la lecture. Le besoin : au téléphone, sans réseau (train, salle de sport), compléter une fiche et cocher ce qu'on a vu, sans rien perdre. Trois lots.

1. **Modifier une fiche sans réseau.**
   - Une fiche déjà ouverte sur l'appareil (elle s'y lit depuis l'étape 9) se modifie comme d'habitude : titre, champs, texte et blocs. Sans réseau, ou quand il tombe pendant l'envoi, l'indicateur dit « Gardé sur cet appareil » et une ligne en haut des pages dit quelle fiche attend.
   - Les changements restent sur l'appareil, même app fermée, et la fiche rouverte les montre. Au retour du réseau, ils partent d'eux-mêmes.
   - Si la fiche a changé ailleurs entre-temps : un champ changé seulement ailleurs (une automatisation, Claude, le PC) garde sa valeur ; le titre et le texte changés sans réseau l'emportent, et l'état qu'ils remplacent reste dans l'historique (« Avant tes modifications faites sans réseau »). L'app le dit, avec un lien vers la fiche.
   - Une fiche supprimée pour de bon entre-temps : l'app le dit, les changements sont perdus.
2. **Cocher et déplacer sans réseau.** Une chose à savoir cochée, le niveau d'une compétence, une carte déplacée dans des colonnes ou une tier list : gardés sur l'appareil, envoyés au retour du réseau.
3. **Créer une fiche sans réseau**, dans un espace déjà ouvert, avec un type connu de l'appareil ; elle part au retour du réseau, avec ce qui y a été écrit.

## Étape 14 : le calendrier de tes journées

Demandée par l'utilisateur le 2026-12-31, pendant ses tests des lots en attente : « une vue principale globale d'un calendrier m'affichant pour chaque jour les séances, et avancées que j'ai effectué ces jours là, j'ai aussi la possibilité de donner une note sur 5 étoiles et un petit mot sur chaque jour. L'idée est ensuite d'aider pour avoir un recap de chaque jour et de mon année au global ». Deux lots, passés avant les lots 2 et 3 de l'étape 13.

1. **Le mois, jour par jour.**
   - « Calendrier » dans la barre latérale, sous Journal (dans le Menu, au téléphone). Un mois en semaines ; chaque jour montre sa note, les espaces de ses séances, le début de son mot, le nombre de ses avancées et son temps. Au-dessus, le mois en une ligne : séances, temps, avancées, note moyenne.
   - Le jour choisi, aujourd'hui au départ, s'ouvre à côté : sa note, son mot, ses séances, « Ce qui a avancé », « Fiches ajoutées ». Un jour passé se note aussi, à tout moment.
   - Une avancée : un niveau de compétence qui monte, une chose à savoir cochée, un objectif atteint, un statut choisi, une case cochée, un nombre ou une durée qui a grandi. Ce qu'une séance a fait avancer est au jour de cette séance, même validé plus tard. Rien de ce qui recule n'est montré, et aucun jour vide n'est signalé.
   - Le passé y est : ce qui a changé avant ce lot est retrouvé dans l'historique des fiches.
   - La note et le mot s'enregistrent en les donnant, même sans réseau : ils partent à son retour.
   - L'export et la sauvegarde les gardent, avec un fichier « Journées 2026.md » lisible sans l'app.
2. **L'année et les récaps.**
   - « Mois | Année » : douze petits mois sur un écran, chaque jour coloré par sa note. Un clic sur un jour l'ouvre ; au doigt, c'est le mois qui s'ouvre.
   - Le récap d'une année, et le même pour un mois quand aucun jour n'est choisi (« ‹ Récap du mois ») : le temps par espace, les objectifs atteints, les compétences qui ont monté, les fiches qui ont avancé, regroupées par état, et les meilleures journées avec leur mot. Au-dessus, la période en une ligne : séances, temps, avancées, note moyenne.
   - Claude (connecteur) et la Mémoire (Ctrl+K) lisent les journées d'une période, jusqu'à un an : « Raconte-moi mon mois de décembre ». Une journée citée par la Mémoire est une puce qui l'ouvre dans le calendrier.

## Étape 15 : les objectifs d'une année

Demandée par l'utilisateur le 2027-01-01 : « Je veux pouvoir maintenant pour une année rentrer des objectifs divers que j'essaierai de respecter. Des objectifs de compétence, des envies, des choses à apprendre à obtenir, juste histoire d'avoir comme une idée de fil conducteur de chose que j'aimerai faire pendant l'année. Cela pourrait s'imbriquer avec la page de calendrier ».

1. **Les écrire, les cocher, les retrouver.**
   - Calendrier, « Année » : « Ce que tu aimerais faire en 2027 », à droite des douze mois ; dessous sur un écran étroit, avec un raccourci « Objectifs » en haut.
   - Une ligne par objectif : Entrée l'ajoute et la zone attend le suivant, une liste collée en ajoute plusieurs. Un espace se choisit si on veut ; sans espace, l'objectif vit dans le calendrier.
   - La case le marque atteint, avec le jour. Son titre ouvre sa fiche (notes, date visée, compétences liées, dont la ligne dit l'avancée). Le menu le passe à l'année suivante ou le met à la corbeille.
   - « Reprendre un objectif » : ceux encore ouverts d'une année passée, ou sans année, s'ajoutent à cette année en un clic.
   - Une année passée montre ce qu'on voulait y faire ; un objectif atteint pendant l'année y est aussi, même prévu pour une autre.
   - Dans un espace, « Nouvel objectif » est pour l'année en cours, sauf si on décoche. Les objectifs ouverts y passent devant les autres. Le widget « Objectifs » du Journal mène à ceux de l'année.
   - Cocher, passer à une autre année et reprendre marchent sans réseau ; ajouter l'attend.
   - Claude et la Mémoire les lisent : « Où en sont mes objectifs de 2027 ? ». Le récap d'une année raconté par l'IA part aussi d'eux.
2. **La suite, à décider** : une séance qui fait avancer un objectif, un objectif comme « Une idée pour la suite », les envies dictées à Claude.

## Lots ajoutés en cours de route

### Étape 2, lot 5 : l'IA connaît les vues et le champ « Lien vers une fiche »

Demandé par l'utilisateur le 2026-12-14, après le lot 3 de l'étape 1. Ce lot comble l'écart avec la spec (6.2 et P4) :
- la création guidée propose aussi des vues (tableau, galerie) avec leurs réglages : tri, filtres, regroupement, champs affichés, couverture ;
- elle peut proposer des champs « Lien vers une fiche », avec le type des fiches proposées ;
- le Bibliothécaire remplit ces champs (« Tears of the Kingdom » → série « The Legend of Zelda ») quand la fiche visée existe, sans jamais l'inventer ;
- plus tard, l'IA peut proposer d'ajouter une vue (`create_view`), toujours soumis à validation (spec 8.4) : pas dans ce lot (voir `decisions.md`).

Les évaluations sur le vrai Gemini consomment le quota gratuit, partagé avec l'app.

### Importer une sauvegarde

Demandé par l'utilisateur le 2026-12-15, après le lot 7 : la spec (13) prévoit l'export et la restauration manuelle, pas d'import dans l'app.
- Dans Réglages, « Importer une sauvegarde », à côté de « Tout exporter ». L'import accepte un ZIP de l'app ou le dossier `export/<compte>/` du dépôt de sauvegarde (même format : `data.json` et fichiers joints).
- Deux modes :
  - « Remplacer tout » : le compte revient à l'état de la sauvegarde. Avant d'effacer quoi que ce soit, l'app fait un export automatique de l'état actuel ;
  - « Ajouter ce qui manque » : seuls les espaces, types, fiches et fichiers absents reviennent, rien n'est écrasé. Utile pour une fiche sortie de la corbeille depuis plus de 30 jours.
- Testé sur la vraie base locale dans les deux modes, et isolé par compte.

### Pièces jointes des captures

Les photos et les fichiers joints à une capture, puis rattachés à la séance, ne font pas partie du lot 5 : le lot 5 couvre les fichiers des fiches. Ils viendront avec le Bibliothécaire qui sait lire les photos (étape 4 ou 5), ou plus tôt si le besoin se fait sentir à l'usage. Choisis le 2026-12-29 : étape 12.

### Étape 4 : un parcours de compétences construit depuis une source

Demandé par l'utilisateur le 2026-12-20, après le lot 3. Une source importée (PDF, PowerPoint, playlist YouTube, plus tard un cours MP4 transcrit) sert surtout à ce que l'app en tire un parcours d'apprentissage. Exemple : une playlist « apprendre le japonais » en 60 leçons donne un arbre de compétences, avec leurs choses à savoir, et chaque chose à savoir renvoie à la vidéo qui l'enseigne. Passé avant le lot 4 : les transcriptions s'y brancheront.

- **Point de départ** : « Construire un parcours » sur la fiche d'une source (une playlist, ou une fiche avec un PDF ou un PowerPoint).
- **Ce que lit l'IA** :
  - les pages et diapositives des fichiers, ou les titres et descriptions des vidéos d'une playlist (descriptions gardées à l'import) ;
  - les compétences déjà là dans l'espace, pour compléter l'arbre au lieu d'en faire un second.

  Une source longue est lue par morceaux, puis les propositions sont réunies.
- **Ce qu'elle propose** : des compétences (unités et parties), leurs prérequis, des choses à savoir dans l'ordre de la source. Chaque chose à savoir renvoie à sa ressource : une leçon vidéo, ou une page ou une diapositive d'un fichier. Ce qui ne vient pas de la source est marqué « hors source ».
- **Relecture** : l'arbre proposé s'affiche comme dans la création guidée. Tu retires ou renommes avant d'accepter ; tu déplaces ensuite dans l'arbre de l'espace. Rien n'est créé sans ton accord.
- **Ensuite, dans l'app** :
  - le panneau d'une compétence montre la ressource de chaque chose à savoir (la leçon, ou « cours.pdf, p. 34 ») ;
  - la prochaine étape propose la ressource avec la chose à savoir ;
  - une leçon marquée vue propose de cocher les choses à savoir qu'elle enseigne, sans les cocher toute seule.
- **Limite** : pour une playlist, l'IA ne voit que les titres et les descriptions. Faire regarder les vidéos par Gemini à partir de leur lien est possible ; ce que ça coûte sur le quota gratuit est à mesurer avant de compter dessus.

### Étape 4 : plusieurs ressources par chose à savoir

Demandé par l'utilisateur le 2026-12-21. Après une playlist, il ajoutera des PDF d'exercices ou de leçons complémentaires, et veut étendre le parcours déjà là plutôt qu'en faire un second. Passé avant le lot 4 : les transcriptions MP4 s'y brancheront aussi.

- **Une chose à savoir a plusieurs ressources** : la vidéo qui l'enseigne, la page d'exercices qui la fait pratiquer, une page d'un autre cours. Le panneau d'une compétence et la prochaine étape les montrent toutes.
- **« Construire un parcours » sur une nouvelle source étend le parcours** : l'IA voit les choses à savoir déjà notées, chacune avec une référence. Quand une page de la nouvelle source enseigne ou fait pratiquer l'une d'elles, elle y ajoute la ressource au lieu d'écrire une chose à savoir presque en double. Le reste devient de nouvelles choses à savoir, dans les compétences déjà là ou dans de nouvelles.
- **Relecture** : « Ajouter « exercices.pdf, p. 4 » à « La particule は » » est une ligne qu'on garde ou qu'on décoche, comme le reste.
- **Les sauvegardes** (export et import) gardent les ressources.
- **Hors lot** : un exercice reste une ressource, sans suivi des réussites ; c'est l'étape 5 (entraînement).

### Transcription des vidéos YouTube, choisie à l’import

Demandé par l’utilisateur le 2026-12-21, placé avant l’étape 5, lot 2 : les exercices générés par l’IA s’appuieront aussi sur ce que disent les leçons vidéo, comme les parcours et la Mémoire.

- Gemini regarde une vidéo YouTube publique à partir de son lien et la transcrit avec ses temps. L’API YouTube ne donne pas les sous-titres d’une vidéo dont on n’est pas l’auteur, et lire youtube.com depuis le Worker est bloqué : c’est la seule voie fiable. Un essai sur une vraie vidéo vérifie d’abord que le modèle de l’app l’accepte, ce que coûte une minute en jetons, et comment se comptent les temps d’un extrait.
- À l’import d’une vidéo seule ou d’une playlist, une case « Transcrire » par vidéo, avec « Tout cocher » ; on décoche vidéo par vidéo. Sur une fiche « Leçon vidéo » déjà là, un bouton fait la même chose plus tard.
- Les transcriptions vont dans les tables des MP4 (genre « youtube ») : elles sont cherchables, la Mémoire les cite au temps près, et « Construire un parcours » les lit. Elles avancent par extraits de 10 minutes, reprennent là où elles s’étaient arrêtées, et attendent le lendemain quand le quota du jour est atteint.
- Hors lot : les vidéos privées ou non répertoriées, que Gemini ne peut pas regarder.
- Fait : l’essai a réussi (Flash Lite accepte le lien, environ 85 jetons par seconde de vidéo en basse résolution). Cases à cocher à l’import d’une playlist ; sur toute fiche qui contient un lien YouTube (champ ou texte), « Transcrire la vidéo » ; reprise sans fichier ; le quota du jour arrête les vidéos en attente. « Construire un parcours » sur une playlist lit aussi la transcription de chaque leçon, ses moments placés après elle.
- Ajouté le 2026-12-22 (demandé par l’utilisateur) : « Importer une vidéo YouTube » dans le menu « Plus » d’un espace. Le lien d’une vidéo (youtube.com ou youtu.be) donne une « Leçon vidéo » de l’espace, sa description en notes, avec « Transcrire la vidéo » cochée d’office quand elle est publique ; la leçon s’ouvre ensuite.

### Fichiers joints sur Cloudflare R2

Demandé par l'utilisateur le 2026-12-29, en passant à l'usage de tous les jours : le stockage gratuit de Supabase s'arrête à 1 Go, que les PDF et les photos rempliront vite (les vidéos MP4 ne sont pas gardées, seulement transcrites). Cloudflare R2 en donne 10 Go gratuits, sans frais de sortie. Un lot.

- Les fichiers vont dans un bucket R2, `damdipedia-fichiers`, par le Worker `api` ; la base garde leurs lignes comme avant. Le Worker n'accepte un fichier que si sa ligne est au compte. Les images et les téléchargements passent par des liens signés par le Worker, valables une heure au moins.
- Les fichiers déjà dans Supabase passent sur R2 à l'ouverture de l'app, par paquets, sans rien faire ; tant qu'un fichier n'est pas passé, l'app le lit encore dans Supabase. Rien ne change à l'écran.
- La sauvegarde quotidienne lit R2 avec un jeton en lecture seule ; la restauration remet les fichiers dans R2.
- De la part de l'utilisateur : activer R2 sur Cloudflare, créer le bucket et un jeton de lecture, donner ce jeton au dépôt de sauvegarde (`setup.md`, partie 12).
- Hors lot : supprimer le bucket `files` de Supabase une fois vide (plus tard, quand tout est passé) ; des fichiers de plus de 50 Mo.

### Textes venus d'une autre app

Demandé par l'utilisateur le 2026-12-29, à l'usage : un texte copié depuis une autre app, quelle qu'elle soit (le détail d'une séance de musculation dans Hevy, par exemple), doit être reconnu et rangé toujours de la même façon. Un lot.

- Ce que Hevy donne : une image (titre, durée, volume, nombre d'exercices, records), un lien vers une page publique (titre, date, volume, nombre de séries, records ; le site charge le détail ensuite) et un texte (titre, date et heure de début, chaque exercice et chaque série, le lien).
- Le texte suffit, l'utilisateur est d'accord : collé dans « Qu'as-tu fait ? » ou partagé vers DamdiPedia, il est déjà reçu. Ce qui manque, c'est la structure.

Le lot (ligne 54) :

- Plusieurs types de séance : « Séance » reste le type par défaut, d'autres s'y ajoutent (« Séance Hevy »). Tous comptent comme des séances : Journal, temps passé, tableaux de bord, « j'y travaille » des compétences et des automatisations.
- Un type par app, qui porte son nom (demande de l'utilisateur : jamais un second type « Sport » aux données différentes). Le Bibliothécaire reconnaît un texte venu d'une app, quelle qu'elle soit. La première fois, il propose le type (son nom, ses champs, son tableau), que l'utilisateur valide ou renomme ; ensuite, il le réutilise et le remplit à chaque fois.
- Pour Hevy, par exemple : date et heure de début, durée, volume, records, lien, et un tableau Exercice | Séries | Charge max.
- Un lien dans le texte : le Worker lit le résumé public de sa page (titre, description), quelle que soit l'app. Pour Hevy, le volume se prend là : recalculé depuis le texte, il diffère, car Hevy compte le poids du corps sur les exercices au poids du corps.
- La durée n'est ni dans le texte ni sur la page : elle est proposée d'après l'heure de début et l'heure du récit, à corriger si besoin.
- Hors lot : recevoir des images partagées (celle de Hevy n'a que le résumé ; « Pièces jointes des captures » reste en attente) ; l'API de Hevy, réservée à son abonnement payant ; l'adresse interne d'où le site de Hevy charge le détail, qui n'est pas documentée ; l'historique d'une app importé en CSV, écarté par l'utilisateur le 2026-12-29 (pas utile).
- Fait : la première fois qu'un texte vient d'une app, la séance est rangée avec son tableau (une ligne par exercice, pour Hevy) et une ligne « Ranger tes séances Hevy dans le type « Séance Hevy » » attend l'accord, le nom et les valeurs modifiables ; validée, elle crée le type (les champs de « Séance », puis ceux de l'app, et le tableau en modèle) et y range la séance ; « Annuler » rend la séance d'avant et retire le type s'il ne sert à rien d'autre. Ensuite, chaque texte de la même app est rangé dans son type d'emblée, ses champs remplis. Un type refusé n'est plus reproposé pour cette app. Le type se voit dans Réglages → Types (champs et blocs modifiables, pas de suppression ni de « Proposer avec l'IA »). Les liens du texte (deux au plus) sont lus par le Worker : titre et description de la page, pour le volume de Hevy. Sans durée dans le texte, l'heure de début d'une séance du jour et l'heure du récit la donnent (entre 5 min et 4 h), avec une note qui le dit.

### Une logique simple à l'écran

Demandé par l'utilisateur le 2026-12-29, en testant la ligne 54 : la séance Hevy n'apparaissait que dans le Journal, sans qu'on voie quand elle apparaîtrait dans les fiches. « Il faut une logique assez simple pour m'y retrouver dans l'app. » La règle retenue :

- Tu racontes ce que tu as fait : ça devient une séance, datée, dans le Journal.
- Un espace montre deux choses : ce que tu y as fait (ses séances) et ce que tu y suis (ses fiches).
- L'IA relie les deux : une fiche montre les séances qui parlent d'elle.
- Le reste (compétences, objectifs, entraînements, tableaux de bord) est en plus, pour suivre une progression.

Le lot (ligne 55), pour que l'écran montre cette règle :

- La page d'un espace montre ses dernières séances, avant ses fiches, avec un lien vers toutes ses séances dans le Journal. Le bouton « Séances » de l'en-tête, qui ouvrait le Journal, disparaît.
- Une fiche montre les séances qui parlent d'elle dans une section à elle, ouverte, au lieu de les ranger dans « Liens », fermée au départ.
- Pour le sport, rien de plus pour l'instant (avis donné à l'utilisateur, qui n'avait pas d'idée arrêtée) : le Journal et le type « Séance Hevy » suffisent ; des fiches d'exercice ou un objectif viendront si le besoin apparaît à l'usage.
- Fait : la page d'un espace montre ses trois dernières séances (« Dernières séances », la même carte que dans le Journal, son jour à la place de l'espace) avant ses fiches, désormais sous leur titre « Fiches » dans tous les espaces, avec « Voir dans le Journal » ou « Les N dans le Journal » ; rien tant que l'espace n'a pas de séance. Le bouton « Séances » de l'en-tête est retiré. Un espace sans compétence finit par l'encart « Compétences et objectifs ». Sur une fiche, une section « Séances (N) », ouverte, liste les séances reliées dans un sens ou dans l'autre, cinq d'abord puis « Voir les N autres séances », chacune avec son jour, sa durée et son début ; un lien se retire comme avant. « Liens » ne compte plus les séances.

### Des fiches nombreuses dans un espace

Demandé par l'utilisateur le 2026-12-29, en validant la logique de la ligne 55 (« la logique me paraît claire ») : dans un espace sans compétence, l'encart « Compétences et objectifs » était passé sous les fiches, au bout d'un long défilement quand elles sont nombreuses ; une vue gagnerait à être filtrée ou paginée, et une vue par défaut autre que « Toutes les fiches » serait utile. Un lot (ligne 56) :

- Les fiches toujours en dernier sur la page d'un espace : seule partie qui peut être longue ; l'encart remonte au-dessus.
- Une vue par défaut : dans « Modifier la vue », « Ouvrir cette vue en premier ». Son onglet passe devant « Toutes les fiches », et l'espace s'ouvre dessus. Une vue sait déjà filtrer : avec une vue filtrée par défaut, l'espace s'ouvre sur une liste courte.
- « Afficher plus » : un tableau ou une galerie montre les 24 premières fiches, puis la suite à la demande. Les colonnes, les tier lists, le calendrier et la frise restent entiers.
- Fait : la vue par défaut se range dans les réglages de l'espace (colonne `settings`, déjà là : pas de migration) ; « Toutes les fiches » garde son onglet, son adresse devient `?vue=toutes` quand une autre vue s'ouvre en premier ; une vue supprimée qui s'ouvrait en premier laisse l'espace s'ouvrir sur « Toutes les fiches ». « Afficher plus (N autres) » ajoute 24 fiches ; changer de vue revient aux 24 premières ; un groupe coupé garde son nombre total en titre.

### Ce que le test des lots en attente a montré

L'utilisateur a passé le tuto de test le 2026-12-31 : 20 lots validés sur 21, et quatre points à reprendre. Un lot (ligne 65) :

- **Photos HEIC** : le format des photos de son téléphone, que l'app refusait. Elles sont acceptées partout où l'app prend une photo, sans réseau aussi.
- **Citations** : celle d'un exercice menait à la fiche de la leçon, pas au moment de la vidéo. Elle ouvre maintenant la transcription à ce moment, avec un lien vers la vidéo au même endroit.
- **Cartes fausses** : « Quel caractère vient immédiatement avant し ? », avec une réponse fausse. Ce que la base n'explique pas est étiqueté « Connaissance générale » et reste simple : une chose et ce qu'elle veut dire. Ce qui s'affiche sous une réponse vient d'un passage de la base, ou ne s'affiche pas.
- **Ouvrir un type depuis les réglages de son espace** : le tuto disait de passer par une carte qui n'existe que dans les Réglages généraux. Chaque type proposé dans l'espace a maintenant son lien « Modifier », et la page du type revient à l'espace.
